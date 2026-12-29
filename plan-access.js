/**
 * Plan, trial, free-preview and checkout helpers for WADownload.
 * Shared by the service worker, the side panel, and Node tests.
 */
(function (root) {
  const TRIAL_DURATION_MS = 7 * 24 * 60 * 60 * 1000;
  const TRIAL_PERIOD_LABEL = "7 days";
  const FREE_EXPORT_CONTACT_LIMIT = 50;
  const FREE_EXPORT_USED_KEY = "free_export_used";
  const PLAN_NICKNAME_BRL = "whatsdownload-br";
  const PLAN_NICKNAME_USD = "whatsdownload-us";

  const BRAZIL_TIMEZONES = {
    "America/Sao_Paulo": true,
    "America/Fortaleza": true,
    "America/Recife": true,
    "America/Bahia": true,
    "America/Belem": true,
    "America/Manaus": true,
    "America/Cuiaba": true,
    "America/Porto_Velho": true,
    "America/Boa_Vista": true,
    "America/Rio_Branco": true,
    "America/Noronha": true,
    "America/Araguaina": true,
    "America/Maceio": true,
    "America/Campo_Grande": true,
    "America/Santarem": true,
    "America/Eirunepe": true,
  };

  function parseTrialStartedAt(value) {
    if (!value) return null;
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function normalizeLocaleTag(raw) {
    return String(raw || "")
      .trim()
      .toLowerCase()
      .replace(/_/g, "-");
  }

  function isPortugueseLanguageTag(tag) {
    const normalized = normalizeLocaleTag(tag);
    return normalized === "pt" || normalized.startsWith("pt-");
  }

  function collectLanguageTags(hints) {
    const tags = [];
    const source = hints && typeof hints === "object" ? hints : {};

    if (source.uiLanguage) tags.push(source.uiLanguage);
    if (source.language) tags.push(source.language);
    if (Array.isArray(source.languages)) {
      source.languages.forEach(function (tag) {
        tags.push(tag);
      });
    }

    try {
      if (typeof chrome !== "undefined" && chrome.i18n && chrome.i18n.getUILanguage) {
        tags.push(chrome.i18n.getUILanguage());
      }
    } catch (error) {
      // Language detection must never break checkout.
    }

    try {
      if (typeof navigator !== "undefined") {
        if (navigator.language) tags.push(navigator.language);
        if (Array.isArray(navigator.languages)) {
          navigator.languages.forEach(function (tag) {
            tags.push(tag);
          });
        }
      }
    } catch (error) {
      // Ignore navigator access issues in non-browser contexts.
    }

    return tags;
  }

  function isBrazilianTimezone(timeZone) {
    if (timeZone) {
      return Boolean(BRAZIL_TIMEZONES[timeZone]);
    }
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      return Boolean(tz && BRAZIL_TIMEZONES[tz]);
    } catch (error) {
      return false;
    }
  }

  function preferBrlCheckout(hints) {
    const tags = collectLanguageTags(hints);
    if (tags.some(isPortugueseLanguageTag)) {
      return true;
    }
    const timeZone = hints && hints.timeZone ? hints.timeZone : null;
    return isBrazilianTimezone(timeZone);
  }

  function checkoutCurrency(hints) {
    return preferBrlCheckout(hints) ? "BRL" : "USD";
  }

  function checkoutPlanNickname(hints) {
    return preferBrlCheckout(hints) ? PLAN_NICKNAME_BRL : PLAN_NICKNAME_USD;
  }

  function isRegisteredTrialUser(user) {
    return Boolean(user && user.email && user.trialStartedAt);
  }

  function emptyPlan(overrides) {
    return Object.assign(
      {
        paid: false,
        registered: false,
        registrationRequired: false,
        plan: "preview",
        trialActive: false,
        trialExportAvailable: false,
        freeExportAvailable: false,
        freeExportUsed: false,
        canExport: false,
        exportLimit: 0,
        trialEndsAt: null,
        checkoutCurrency: "USD",
        checkoutPlan: PLAN_NICKNAME_USD,
      },
      overrides || {}
    );
  }

  function withCheckout(planInfo, hints) {
    planInfo.checkoutCurrency = checkoutCurrency(hints);
    planInfo.checkoutPlan = checkoutPlanNickname(hints);
    return planInfo;
  }

  function normalizePlanInfo(user, freeExportUsed, hints) {
    const used = Boolean(freeExportUsed);

    if (user && user.paid === true) {
      return withCheckout(
        emptyPlan({
          ...user,
          paid: true,
          registered: true,
          registrationRequired: false,
          plan: "paid",
          trialActive: false,
          trialExportAvailable: false,
          freeExportAvailable: false,
          freeExportUsed: used,
          canExport: true,
          exportLimit: null,
          trialEndsAt: null,
        }),
        hints
      );
    }

    if (!isRegisteredTrialUser(user)) {
      const previewAvailable = !used;
      return withCheckout(
        emptyPlan({
          ...(user || {}),
          paid: false,
          registered: false,
          registrationRequired: !previewAvailable,
          plan: previewAvailable ? "preview" : "preview_exhausted",
          trialActive: false,
          trialExportAvailable: false,
          freeExportAvailable: previewAvailable,
          freeExportUsed: used,
          canExport: previewAvailable,
          exportLimit: previewAvailable ? FREE_EXPORT_CONTACT_LIMIT : 0,
          trialEndsAt: null,
        }),
        hints
      );
    }

    const trialStartedAt = parseTrialStartedAt(user.trialStartedAt);
    const trialEndsAt = trialStartedAt
      ? new Date(trialStartedAt.getTime() + TRIAL_DURATION_MS)
      : null;
    const trialActive = trialEndsAt ? Date.now() < trialEndsAt.getTime() : false;

    return withCheckout(
      emptyPlan({
        ...user,
        paid: false,
        registered: true,
        registrationRequired: false,
        plan: trialActive ? "trial" : "trial_blocked",
        trialActive: trialActive,
        trialExportAvailable: trialActive,
        freeExportAvailable: false,
        freeExportUsed: used,
        canExport: trialActive,
        exportLimit: trialActive ? null : 0,
        trialEndsAt: trialEndsAt ? trialEndsAt.toISOString() : null,
      }),
      hints
    );
  }

  function contactCountBucket(count) {
    const n = Number(count);
    if (!Number.isFinite(n) || n <= 0) return "0";
    if (n <= 10) return "1_10";
    if (n <= 50) return "11_50";
    if (n <= 100) return "51_100";
    if (n <= 250) return "101_250";
    if (n <= 500) return "251_500";
    return "501_plus";
  }

  const api = {
    TRIAL_DURATION_MS: TRIAL_DURATION_MS,
    TRIAL_PERIOD_LABEL: TRIAL_PERIOD_LABEL,
    FREE_EXPORT_CONTACT_LIMIT: FREE_EXPORT_CONTACT_LIMIT,
    FREE_EXPORT_USED_KEY: FREE_EXPORT_USED_KEY,
    PLAN_NICKNAME_BRL: PLAN_NICKNAME_BRL,
    PLAN_NICKNAME_USD: PLAN_NICKNAME_USD,
    parseTrialStartedAt: parseTrialStartedAt,
    isPortugueseLanguageTag: isPortugueseLanguageTag,
    preferBrlCheckout: preferBrlCheckout,
    checkoutCurrency: checkoutCurrency,
    checkoutPlanNickname: checkoutPlanNickname,
    isRegisteredTrialUser: isRegisteredTrialUser,
    normalizePlanInfo: normalizePlanInfo,
    contactCountBucket: contactCountBucket,
  };

  root.WadownloadPlanAccess = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
