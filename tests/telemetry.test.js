const { describe, it, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const telemetry = require("../telemetry.js");
const ga4Config = require("../ga4-config.js");

function createMemoryArea(initial) {
  const data = Object.assign({}, initial || {});
  return {
    data: data,
    async get(defaults) {
      const result = Object.assign({}, defaults || {});
      Object.keys(result).forEach(function (key) {
        if (Object.prototype.hasOwnProperty.call(data, key)) {
          result[key] = data[key];
        }
      });
      Object.keys(data).forEach(function (key) {
        if (!Object.prototype.hasOwnProperty.call(result, key)) {
          result[key] = data[key];
        }
      });
      return result;
    },
    async set(values) {
      Object.assign(data, values);
    },
  };
}

function createChromeMock() {
  const local = createMemoryArea();
  return {
    storage: { local: local },
    runtime: {
      getManifest: function () {
        return { version: "4.3.0.0" };
      },
    },
    i18n: {
      getUILanguage: function () {
        return "pt-BR";
      },
    },
    cryptoRandomUUID: function () {
      return "11111111-2222-4333-8444-555555555555";
    },
  };
}

describe("config", function () {
  it("ships a live measurement ID and treats placeholders as disabled", function () {
    assert.equal(ga4Config.GA4_MEASUREMENT_ID, "G-HWH5WDE9KT");
    assert.equal(telemetry.isTelemetryConfigured(ga4Config), true);
    assert.equal(
      telemetry.isTelemetryConfigured({
        GA4_MEASUREMENT_ID: "G-XXXXXXXXXX",
        GA4_API_SECRET: "YOUR_API_SECRET",
      }),
      false
    );
  });
});

describe("sanitizeEventParams", function () {
  it("drops PII and contact data", function () {
    const clean = telemetry.sanitizeEventParams("export_completed", {
      format: "csv",
      contact_count_bucket: "11_50",
      user_state: "preview",
      phone: "5511999999999",
      contacts: [{ name: "Ana", phone: "11999999999" }],
      email: "user@example.com",
      groupName: "Family",
    });
    assert.deepEqual(clean, {
      format: "csv",
      contact_count_bucket: "11_50",
      user_state: "preview",
    });
  });

  it("rejects unknown events and invalid enums", function () {
    assert.equal(telemetry.sanitizeEventParams("page_view", {}), null);
    assert.deepEqual(
      telemetry.sanitizeEventParams("upgrade_cta_clicked", {
        plan: "monthly",
        currency: "EUR",
      }),
      {}
    );
  });
});

describe("buildCollectPayload", function () {
  it("adds required GA4 session params", function () {
    const payload = telemetry.buildCollectPayload({
      eventName: "panel_opened",
      params: { user_state: "preview" },
      clientId: "1234567890.1735380000",
      sessionId: 1735380000000,
      extensionVersion: "4.3.0.0",
      uiLocale: "pt-BR",
    });
    assert.equal(payload.events[0].name, "panel_opened");
    assert.deepEqual(payload.events[0].params, {
      user_state: "preview",
      session_id: 1735380000000,
      engagement_time_msec: 100,
      extension_version: "4.3.0.0",
      ui_locale: "pt-BR",
    });
  });
});

describe("client_id and session_id", function () {
  it("persists a random client_id in local storage", async function () {
    const chromeApi = createChromeMock();
    const first = await telemetry.getOrCreateClientId(chromeApi);
    const second = await telemetry.getOrCreateClientId(chromeApi);
    assert.match(first, /^\d+\.\d+$/);
    assert.equal(second, first);
    assert.equal(chromeApi.storage.local.data.ga4_client_id, first);
  });

  it("rolls the session after 30 minutes of inactivity", async function () {
    const chromeApi = createChromeMock();
    const start = 1_700_000_000_000;
    const first = await telemetry.getOrCreateSessionId(chromeApi, start);
    const same = await telemetry.getOrCreateSessionId(
      chromeApi,
      start + 10 * 60 * 1000
    );
    const rolled = await telemetry.getOrCreateSessionId(
      chromeApi,
      start + 10 * 60 * 1000 + telemetry.SESSION_TIMEOUT_MS
    );
    assert.equal(first, start);
    assert.equal(same, start);
    assert.equal(rolled, start + 10 * 60 * 1000 + telemetry.SESSION_TIMEOUT_MS);
  });
});

describe("sendEvent", function () {
  let chromeApi;
  let requests;

  beforeEach(function () {
    chromeApi = createChromeMock();
    requests = [];
  });

  it("no-ops while placeholders are present", async function () {
    const sent = await telemetry.sendEvent(
      "panel_opened",
      { user_state: "preview" },
      chromeApi,
      async function (url, init) {
        requests.push({ url: url, init: init });
      },
      {
        GA4_MEASUREMENT_ID: "G-XXXXXXXXXX",
        GA4_API_SECRET: "YOUR_API_SECRET",
      }
    );
    assert.equal(sent, false);
    assert.equal(requests.length, 0);
  });

  it("POSTs a sanitized payload when credentials are configured", async function () {
    const sent = await telemetry.sendEvent(
      "upgrade_cta_clicked",
      { plan: "yearly", currency: "brl", email: "hidden@example.com" },
      chromeApi,
      async function (url, init) {
        requests.push({ url: url, init: init });
        return { ok: true };
      },
      {
        GA4_MEASUREMENT_ID: "G-TEST123456",
        GA4_API_SECRET: "test_secret_value",
      }
    );
    assert.equal(sent, true);
    assert.equal(requests.length, 1);
    assert.match(
      requests[0].url,
      /^https:\/\/www\.google-analytics\.com\/mp\/collect\?/
    );
    const body = JSON.parse(requests[0].init.body);
    assert.equal(body.events[0].name, "upgrade_cta_clicked");
    assert.equal(body.events[0].params.plan, "yearly");
    assert.equal(body.events[0].params.currency, "BRL");
    assert.equal(body.events[0].params.email, undefined);
  });
});
