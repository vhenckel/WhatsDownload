/**
 * Anonymous GA4 Measurement Protocol telemetry for WADownload.
 * POSTs run only in the background service worker. UI pages send event names
 * through chrome.runtime.sendMessage. Failures never throw to callers.
 */
(function (root) {
  const COLLECT_URL = "https://www.google-analytics.com/mp/collect";
  const CLIENT_ID_KEY = "ga4_client_id";
  const SESSION_ID_KEY = "ga4_session_id";
  const SESSION_LAST_KEY = "ga4_session_last_activity";
  const SESSION_TIMEOUT_MS = 30 * 60 * 1000;
  const ENGAGEMENT_TIME_MSEC = 100;
  const MESSAGE_ACTION = "ga4Event";

  const EVENT_PARAM_ALLOWLIST = {
    extension_installed: ["reason", "previous_version"],
    panel_opened: ["user_state"],
    free_export_used: ["contact_count_bucket"],
    free_limit_reached: [],
    trial_cta_clicked: [],
    upgrade_cta_clicked: ["plan", "currency"],
    export_completed: ["format", "contact_count_bucket", "user_state"],
    export_failed: ["format", "user_state"],
  };

  const USER_STATES = {
    preview: true,
    preview_exhausted: true,
    trial: true,
    paid: true,
    trial_blocked: true,
  };

  const INSTALL_REASONS = {
    install: true,
    update: true,
  };

  const EXPORT_FORMATS = {
    csv: true,
    txt: true,
    xls: true,
  };

  const CONTACT_BUCKETS = {
    "0": true,
    "1_10": true,
    "11_50": true,
    "51_100": true,
    "101_250": true,
    "251_500": true,
    "501_plus": true,
  };

  const UPGRADE_PLANS = {
    yearly: true,
  };

  const UPGRADE_CURRENCIES = {
    BRL: true,
    USD: true,
  };

  function readConfig() {
    if (root.WadownloadGa4Config) {
      return root.WadownloadGa4Config;
    }
    try {
      if (typeof require === "function") {
        return require("./ga4-config.js");
      }
    } catch (error) {
      // Config is optional in isolated tests that inject credentials.
    }
    return {
      GA4_MEASUREMENT_ID: "",
      GA4_API_SECRET: "",
    };
  }

  function isPlaceholderValue(value) {
    const raw = String(value || "").trim();
    if (!raw) return true;
    return /x{4,}|your_api_secret|placeholder|changeme|example/i.test(raw);
  }

  function isTelemetryConfigured(config) {
    const source = config || readConfig();
    const measurementId = String(source.GA4_MEASUREMENT_ID || "").trim();
    const apiSecret = String(source.GA4_API_SECRET || "").trim();
    if (isPlaceholderValue(measurementId) || isPlaceholderValue(apiSecret)) {
      return false;
    }
    return /^G-[A-Z0-9]+$/.test(measurementId);
  }

  function isBackgroundContext() {
    try {
      return (
        typeof ServiceWorkerGlobalScope !== "undefined" &&
        self instanceof ServiceWorkerGlobalScope
      );
    } catch (error) {
      return false;
    }
  }

  function randomClientId() {
    // GA4 recommends client_id in <number>.<number> form.
    const randomPart = Math.floor(Math.random() * 1e10);
    const timestampPart = Math.floor(Date.now() / 1000);
    return String(randomPart) + "." + String(timestampPart);
  }

  function normalizeCurrency(value) {
    const raw = String(value || "").trim().toUpperCase();
    if (raw === "US") {
      return "USD";
    }
    return raw;
  }

  function normalizePlan(value) {
    const raw = String(value || "").trim().toLowerCase();
    if (raw === "year" || raw === "y" || raw === "annual" || raw === "yearly") {
      return "yearly";
    }
    return raw;
  }

  function sanitizeParam(key, value) {
    if (key === "reason") {
      const reason = String(value || "");
      return INSTALL_REASONS[reason] ? reason : null;
    }
    if (key === "previous_version") {
      const version = String(value || "").trim();
      return /^\d+(\.\d+){0,3}$/.test(version) ? version : null;
    }
    if (key === "user_state") {
      const state = String(value || "");
      return USER_STATES[state] ? state : null;
    }
    if (key === "plan") {
      const plan = normalizePlan(value);
      return UPGRADE_PLANS[plan] ? plan : null;
    }
    if (key === "currency") {
      const currency = normalizeCurrency(value);
      return UPGRADE_CURRENCIES[currency] ? currency : null;
    }
    if (key === "format") {
      const format = String(value || "").trim().toLowerCase();
      return EXPORT_FORMATS[format] ? format : null;
    }
    if (key === "contact_count_bucket") {
      const bucket = String(value || "");
      return CONTACT_BUCKETS[bucket] ? bucket : null;
    }
    return null;
  }

  function sanitizeEventParams(eventName, params) {
    const allowed = EVENT_PARAM_ALLOWLIST[eventName];
    if (!allowed) {
      return null;
    }
    const clean = {};
    const source = params && typeof params === "object" ? params : {};
    allowed.forEach(function (key) {
      if (!Object.prototype.hasOwnProperty.call(source, key)) {
        return;
      }
      const sanitized = sanitizeParam(key, source[key]);
      if (sanitized !== null && sanitized !== undefined) {
        clean[key] = sanitized;
      }
    });
    return clean;
  }

  function buildCollectPayload(options) {
    const eventName = options.eventName;
    const cleanParams = sanitizeEventParams(eventName, options.params);
    if (!cleanParams) {
      return null;
    }
    const params = Object.assign({}, cleanParams, {
      session_id: options.sessionId,
      engagement_time_msec: ENGAGEMENT_TIME_MSEC,
      extension_version: String(options.extensionVersion || ""),
      ui_locale: String(options.uiLocale || ""),
    });
    return {
      client_id: options.clientId,
      events: [
        {
          name: eventName,
          params: params,
        },
      ],
    };
  }

  async function getOrCreateClientId(chromeApi) {
    const stored = await chromeApi.storage.local.get({ [CLIENT_ID_KEY]: null });
    if (stored[CLIENT_ID_KEY]) {
      return stored[CLIENT_ID_KEY];
    }
    const clientId = randomClientId();
    await chromeApi.storage.local.set({ [CLIENT_ID_KEY]: clientId });
    return clientId;
  }

  async function getOrCreateSessionId(chromeApi, now) {
    const timestamp = typeof now === "number" ? now : Date.now();
    const stored = await chromeApi.storage.local.get({
      [SESSION_ID_KEY]: null,
      [SESSION_LAST_KEY]: 0,
    });
    const lastActivity = Number(stored[SESSION_LAST_KEY]) || 0;
    const existingId = stored[SESSION_ID_KEY];
    const stillActive =
      existingId && timestamp - lastActivity < SESSION_TIMEOUT_MS;
    let sessionId = existingId;
    if (!stillActive) {
      sessionId = timestamp;
    }
    await chromeApi.storage.local.set({
      [SESSION_ID_KEY]: sessionId,
      [SESSION_LAST_KEY]: timestamp,
    });
    return sessionId;
  }

  function readExtensionVersion(chromeApi) {
    try {
      return chromeApi.runtime.getManifest().version;
    } catch (error) {
      return "";
    }
  }

  function readUiLocale(chromeApi) {
    try {
      return chromeApi.i18n.getUILanguage();
    } catch (error) {
      return "";
    }
  }

  function collectUrl(config) {
    const source = config || readConfig();
    return (
      COLLECT_URL +
      "?measurement_id=" +
      encodeURIComponent(source.GA4_MEASUREMENT_ID) +
      "&api_secret=" +
      encodeURIComponent(source.GA4_API_SECRET)
    );
  }

  async function sendEvent(eventName, params, chromeApi, fetchImpl, config) {
    try {
      const credentials = config || readConfig();
      if (!isTelemetryConfigured(credentials)) {
        return false;
      }
      const api = chromeApi || (typeof chrome !== "undefined" ? chrome : null);
      if (!api) {
        return false;
      }
      const payload = buildCollectPayload({
        eventName: eventName,
        params: params,
        clientId: await getOrCreateClientId(api),
        sessionId: await getOrCreateSessionId(api),
        extensionVersion: readExtensionVersion(api),
        uiLocale: readUiLocale(api),
      });
      if (!payload) {
        return false;
      }
      const doFetch = fetchImpl || fetch;
      await doFetch(collectUrl(credentials), {
        method: "POST",
        headers: {
          "Content-Type": "text/plain;charset=UTF-8",
        },
        body: JSON.stringify(payload),
        keepalive: true,
      });
      return true;
    } catch (error) {
      return false;
    }
  }

  function track(eventName, params) {
    try {
      if (isBackgroundContext()) {
        sendEvent(eventName, params);
        return;
      }
      if (typeof chrome === "undefined" || !chrome.runtime || !chrome.runtime.sendMessage) {
        return;
      }
      const maybePromise = chrome.runtime.sendMessage({
        action: MESSAGE_ACTION,
        name: eventName,
        params: params || {},
      });
      if (maybePromise && typeof maybePromise.catch === "function") {
        maybePromise.catch(function () {});
      }
    } catch (error) {
      // Telemetry must never affect extension behavior.
    }
  }

  const api = {
    COLLECT_URL: COLLECT_URL,
    SESSION_TIMEOUT_MS: SESSION_TIMEOUT_MS,
    MESSAGE_ACTION: MESSAGE_ACTION,
    EVENT_PARAM_ALLOWLIST: EVENT_PARAM_ALLOWLIST,
    isPlaceholderValue: isPlaceholderValue,
    isTelemetryConfigured: isTelemetryConfigured,
    sanitizeEventParams: sanitizeEventParams,
    buildCollectPayload: buildCollectPayload,
    getOrCreateClientId: getOrCreateClientId,
    getOrCreateSessionId: getOrCreateSessionId,
    sendEvent: sendEvent,
    track: track,
    isBackgroundContext: isBackgroundContext,
  };

  root.WadownloadTelemetry = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
