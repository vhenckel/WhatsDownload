/* global ExtPay, importScripts, chrome, WadownloadPlanAccess, WadownloadTelemetry */

importScripts("ExtPay.js", "ga4-config.js", "plan-access.js", "telemetry.js");

// O clique no ícone abre o side panel (popup.html) em vez do popup.
// @ts-ignore
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  // @ts-ignore
  chrome.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((error) =>
      console.error("[WhatsDownload] sidePanel.setPanelBehavior:", error)
    );
}

const EXTPAY_EXTENSION_ID = "whatsdownload";
const planAccess = WadownloadPlanAccess;
const telemetry = WadownloadTelemetry;
// @ts-ignore
const extpay = ExtPay(EXTPAY_EXTENSION_ID);

extpay.startBackground();

function getStorage(keys) {
  return new Promise((resolve) => {
    // @ts-ignore
    chrome.storage.local.get(keys, (data) => {
      resolve(data || {});
    });
  });
}

function setStorage(items) {
  return new Promise((resolve) => {
    // @ts-ignore
    chrome.storage.local.set(items, () => resolve());
  });
}

function checkoutHints() {
  let uiLanguage = "";
  try {
    // @ts-ignore
    uiLanguage = chrome.i18n.getUILanguage() || "";
  } catch (error) {
    uiLanguage = "";
  }
  return { uiLanguage: uiLanguage };
}

async function readFreeExportUsed() {
  const storage = await getStorage({
    [planAccess.FREE_EXPORT_USED_KEY]: false,
  });
  return Boolean(storage[planAccess.FREE_EXPORT_USED_KEY]);
}

async function buildPlanInfo(rawUser) {
  const freeExportUsed = await readFreeExportUsed();
  return planAccess.normalizePlanInfo(
    rawUser || null,
    freeExportUsed,
    checkoutHints()
  );
}

function saveCachedUser(user, callback) {
  // @ts-ignore
  chrome.storage.local.set({ extpay_user: user }, () => {
    if (typeof callback === "function") {
      callback(user);
    }
  });
}

function refreshExtPayUserAndSave(callback) {
  extpay
    .getUser()
    .then(async (user) => {
      const planInfo = await buildPlanInfo(user || null);
      saveCachedUser(planInfo, callback);
    })
    .catch(async () => {
      const data = await getStorage({ extpay_user: null });
      const planInfo = await buildPlanInfo(data.extpay_user);
      saveCachedUser(planInfo, callback);
    });
}

async function getCachedUser() {
  const data = await getStorage({ extpay_user: null });
  return buildPlanInfo(data.extpay_user);
}

function toBase64Utf8(value) {
  const utf8Bytes = new TextEncoder().encode(String(value || ""));
  let binary = "";

  utf8Bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return btoa(binary);
}

async function recordFreeExport() {
  const planInfo = await getCachedUser();

  if (planInfo.plan !== "preview" || !planInfo.freeExportAvailable) {
    return { ok: false, error: "free_export_unavailable" };
  }

  await setStorage({ [planAccess.FREE_EXPORT_USED_KEY]: true });
  const updatedPlanInfo = await buildPlanInfo(
    (await getStorage({ extpay_user: null })).extpay_user
  );
  saveCachedUser(updatedPlanInfo);

  return { ok: true, user: updatedPlanInfo };
}

function trackEvent(name, params) {
  try {
    telemetry.sendEvent(name, params);
  } catch (error) {
    // Telemetry must never affect extension behavior.
  }
}

refreshExtPayUserAndSave();

// @ts-ignore
chrome.runtime.onStartup.addListener(() => {
  refreshExtPayUserAndSave();
});

// @ts-ignore
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === "ga4Event") {
    Promise.resolve(telemetry.sendEvent(request.name, request.params))
      .catch(function () {})
      .then(function () {
        sendResponse({ ok: true });
      });
    return true;
  }

  if (request.action === "extpayGetUser") {
    let responded = false;

    function reply(user) {
      if (responded) return;
      responded = true;
      sendResponse({ user });
    }

    const timeoutId = setTimeout(() => {
      getCachedUser().then(reply);
    }, 8000);

    refreshExtPayUserAndSave(async () => {
      clearTimeout(timeoutId);
      const user = await getCachedUser();
      reply(user);
    });

    return true;
  }

  if (request.action === "recordFreeExport") {
    recordFreeExport()
      .then((result) => sendResponse(result))
      .catch(() => sendResponse({ ok: false, error: "free_export_unavailable" }));

    return true;
  }

  if (request.action === "extpayOpenPaymentPage") {
    getCachedUser()
      .then((planInfo) => {
        if (planInfo.paid) {
          return extpay.openPaymentPage();
        }
        return extpay.openPaymentPage(planAccess.checkoutPlanNickname(checkoutHints()));
      })
      .then(() => sendResponse({ ok: true }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error?.message || String(error),
        })
      );

    return true;
  }

  if (request.action === "extpayOpenTrialPage") {
    extpay
      .openTrialPage(planAccess.TRIAL_PERIOD_LABEL)
      .then(() => sendResponse({ ok: true }))
      .catch((error) =>
        sendResponse({
          ok: false,
          error: error?.message || String(error),
        })
      );

    return true;
  }

  if (request.action === "downloadExportFile") {
    const mimeType = String(request.mimeType || "text/plain");
    const filename = String(request.filename || "contacts.txt");
    const content = String(request.content || "");
    const base64Content = toBase64Utf8(content);
    const dataUrl = `data:${mimeType};base64,${base64Content}`;

    // @ts-ignore
    chrome.downloads.download(
      {
        url: dataUrl,
        filename,
        saveAs: false,
        conflictAction: "uniquify",
      },
      (downloadId) => {
        // @ts-ignore
        if (chrome.runtime.lastError) {
          sendResponse({
            ok: false,
            // @ts-ignore
            error: chrome.runtime.lastError.message || "Could not export the file.",
          });
          return;
        }

        const timeoutId = setTimeout(() => {
          // @ts-ignore
          chrome.downloads.onChanged.removeListener(changeListener);
          sendResponse({
            ok: false,
            error: "Download confirmation timed out.",
          });
        }, 20000);

        function finish(response) {
          clearTimeout(timeoutId);
          // @ts-ignore
          chrome.downloads.onChanged.removeListener(changeListener);
          sendResponse(response);
        }

        function changeListener(delta) {
          if (delta.id !== downloadId) {
            return;
          }

          if (delta.state?.current === "complete") {
            finish({
              ok: true,
              downloadId,
            });
            return;
          }

          if (delta.state?.current === "interrupted") {
            finish({
              ok: false,
              error: delta.error?.current || "Download was interrupted.",
            });
          }
        }

        // @ts-ignore
        chrome.downloads.onChanged.addListener(changeListener);
      }
    );

    return true;
  }

  return false;
});

const WHATSAPP_URL_PATTERN = "*://web.whatsapp.com/*";
const WHATSAPP_URL = "https://web.whatsapp.com/";

function openOrRefreshWhatsAppTab() {
  // @ts-ignore
  chrome.tabs.query({ url: WHATSAPP_URL_PATTERN }, function (tabs) {
    if (tabs.length > 0) {
      const tab = tabs.sort(
        (a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0)
      )[0];

      // @ts-ignore
      chrome.tabs.reload(tab.id);
      // @ts-ignore
      chrome.tabs.update(tab.id, { active: true });
      return;
    }

    // @ts-ignore
    chrome.tabs.create({ url: WHATSAPP_URL });
  });
}

// @ts-ignore
chrome.runtime.onInstalled.addListener(function (details) {
  refreshExtPayUserAndSave();

  try {
    if (details.reason === "install" || details.reason === "update") {
      const installedParams = { reason: details.reason };
      if (details.reason === "update" && details.previousVersion) {
        installedParams.previous_version = details.previousVersion;
      }
      trackEvent("extension_installed", installedParams);
    }
  } catch (error) {
    // Telemetry must never interfere with install or update behavior.
  }

  if (details.reason === "update") {
    // @ts-ignore
    chrome.tabs.create({
      url: "https://waxcrm.com/",
    });

    openOrRefreshWhatsAppTab();
  }
});
