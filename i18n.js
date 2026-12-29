/**
 * Side-panel i18n helpers. Falls back to English copy when chrome.i18n is unavailable.
 */
(function (root) {
  function t(key, substitutions) {
    try {
      if (typeof chrome !== "undefined" && chrome.i18n && chrome.i18n.getMessage) {
        const message = chrome.i18n.getMessage(key, substitutions);
        if (message) return message;
      }
    } catch (error) {
      // Fall through to the key so the UI never goes blank.
    }
    return "";
  }

  function applyDocumentLocale() {
    try {
      const uiLanguage =
        (typeof chrome !== "undefined" &&
          chrome.i18n &&
          chrome.i18n.getUILanguage &&
          chrome.i18n.getUILanguage()) ||
        "en";
      document.documentElement.lang = uiLanguage;
      const bidi =
        (chrome.i18n && chrome.i18n.getMessage && chrome.i18n.getMessage("@@bidi_dir")) ||
        "ltr";
      document.documentElement.dir = bidi === "rtl" ? "rtl" : "ltr";
    } catch (error) {
      document.documentElement.lang = "en";
      document.documentElement.dir = "ltr";
    }
  }

  function applyDomMessages(rootNode) {
    const scope = rootNode || document;
    scope.querySelectorAll("[data-i18n]").forEach(function (element) {
      const key = element.getAttribute("data-i18n");
      const message = t(key);
      if (message) {
        element.textContent = message;
      }
    });
    scope.querySelectorAll("[data-i18n-alt]").forEach(function (element) {
      const key = element.getAttribute("data-i18n-alt");
      const message = t(key);
      if (message) {
        element.setAttribute("alt", message);
      }
    });
    scope.querySelectorAll("[data-i18n-title]").forEach(function (element) {
      const key = element.getAttribute("data-i18n-title");
      const message = t(key);
      if (message) {
        document.title = message;
      }
    });
  }

  const api = {
    t: t,
    applyDocumentLocale: applyDocumentLocale,
    applyDomMessages: applyDomMessages,
  };

  root.WadownloadI18n = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
