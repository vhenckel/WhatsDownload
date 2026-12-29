/* global chrome, WadownloadPlanAccess, WadownloadI18n, WadownloadTelemetry */
const planAccess = WadownloadPlanAccess;
const i18n = WadownloadI18n;
const telemetry = WadownloadTelemetry;
const FREE_EXPORT_CONTACT_LIMIT = planAccess.FREE_EXPORT_CONTACT_LIMIT;
// @ts-ignore
const db = chrome.storage.local;
const DEFAULT_EXPORT_SETTINGS = {
  format: "csv",
  numberFormat: "format1",
};
const CLEARANCE_COUPON = "WA_09";
const CLEARANCE_END = new Date(2026, 10, 1, 23, 59, 59, 999);
const PLAN_REFRESH_KEYS = {
  contacts: true,
  groupName: true,
  extpay_user: true,
  free_export_used: true,
};

let currentPlanInfo = planAccess.normalizePlanInfo(null, false);
let currentGroupData = null;
let panelOpenedTracked = false;
let freeLimitTracked = false;

function t(key, substitutions) {
  return i18n.t(key, substitutions);
}

function userState() {
  return currentPlanInfo.plan || "preview";
}

function track(eventName, params) {
  telemetry.track(eventName, params || {});
}

async function setupExtraction() {
  const [groupData, extPayResponse] = await Promise.all([
    new Promise((resolve) =>
      // @ts-ignore
      chrome.storage.local.get(["contacts", "groupName"], (result) =>
        resolve(result)
      )
    ),
    getPlanInfo(),
  ]);

  currentPlanInfo =
    extPayResponse?.user || planAccess.normalizePlanInfo(null, false);
  updateClearanceBanner();

  if (!panelOpenedTracked) {
    panelOpenedTracked = true;
    track("panel_opened", { user_state: userState() });
  }

  const groupNotFoundElement = document.getElementById("groupNotFound");
  const groupFoundElement = document.getElementById("groupFound");
  const contacts = Array.isArray(groupData?.contacts) ? groupData.contacts : [];

  if (groupData?.groupName && contacts.length > 0) {
    currentGroupData = {
      groupName: groupData.groupName,
      contacts,
    };

    // @ts-ignore
    groupNotFoundElement.style.display = "none";
    // @ts-ignore
    groupFoundElement.style.display = "flex";

    // @ts-ignore
    document.getElementById("groupName").textContent = groupData.groupName;
    // @ts-ignore
    document.getElementById("numberOfContacts").textContent = contacts.length;

    updatePlanUi();
    loadSavedSelections();
  } else {
    currentGroupData = null;
    // @ts-ignore
    groupNotFoundElement.querySelector("p").textContent = t("groupNotFound");
    // @ts-ignore
    groupNotFoundElement.style.display = "block";
    // @ts-ignore
    groupFoundElement.style.display = "none";
    updateCtaCard();
  }
}

i18n.applyDocumentLocale();
i18n.applyDomMessages();
setTimeout(setupExtraction, 1);
// @ts-ignore
chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") return;
  const shouldRefresh = Object.keys(changes || {}).some(
    (key) => PLAN_REFRESH_KEYS[key]
  );
  if (shouldRefresh) {
    setupExtraction();
  }
});
// @ts-ignore
document.getElementById("formatSelect").addEventListener("change", saveSelections);
// @ts-ignore
document
  .getElementById("numberFormatSelect")
  .addEventListener("change", saveSelections);

// @ts-ignore
document.getElementById("exportFull").addEventListener("click", handleExportClick);
document.getElementById("ctaTrial").addEventListener("click", handleTrialCta);
document
  .getElementById("ctaSubscribe")
  .addEventListener("click", handleSubscribeCta);
document
  .getElementById("clearanceCoupon")
  .addEventListener("click", copyClearanceCoupon);
document
  .getElementById("clearanceSubscribe")
  .addEventListener("click", handleClearanceSubscribe);

async function handleExportClick() {
  clearActionFeedback();
  clearPaymentError();

  if (currentPlanInfo.paid || currentPlanInfo.plan === "trial") {
    await runExport(null);
    return;
  }

  if (currentPlanInfo.plan === "preview" && currentPlanInfo.freeExportAvailable) {
    const exported = await runExport(FREE_EXPORT_CONTACT_LIMIT);
    if (exported) {
      const recordResponse = await sendRuntimeMessage({
        action: "recordFreeExport",
      });
      if (!recordResponse?.ok) {
        showPaymentError(t("recordExportFailed"));
      } else {
        track("free_export_used", {
          contact_count_bucket: planAccess.contactCountBucket(
            Math.min(
              currentGroupData?.contacts?.length || 0,
              FREE_EXPORT_CONTACT_LIMIT
            )
          ),
        });
        track("free_limit_reached");
        freeLimitTracked = true;
      }
      await refreshPlanInfo();
      updatePlanUi();
      showActionFeedback(t("exportSuccess"), "success");
    }
    return;
  }

  if (
    currentPlanInfo.plan === "preview_exhausted" ||
    currentPlanInfo.registrationRequired
  ) {
    if (!freeLimitTracked) {
      track("free_limit_reached");
      freeLimitTracked = true;
    }
    await handleTrialCta();
    return;
  }

  await handleSubscribeCta();
}

async function handleTrialCta() {
  track("trial_cta_clicked");
  const response = await sendRuntimeMessage({ action: "extpayOpenTrialPage" });
  if (!response?.ok) {
    showPaymentError(t("trialOpenFailed"));
  }
}

async function handleSubscribeCta() {
  track("upgrade_cta_clicked", {
    plan: "yearly",
    currency: currentPlanInfo.checkoutCurrency || planAccess.checkoutCurrency(),
  });
  const response = await sendRuntimeMessage({ action: "extpayOpenPaymentPage" });
  if (!response?.ok) {
    showPaymentError(t("paymentOpenFailed"));
  }
}

async function getPlanInfo() {
  try {
    const response = await sendRuntimeMessage({ action: "extpayGetUser" });
    return response || null;
  } catch (_) {
    return null;
  }
}

async function refreshPlanInfo() {
  const extPayResponse = await getPlanInfo();
  currentPlanInfo = extPayResponse?.user || currentPlanInfo;
}

function formatTrialTimeRemaining(trialEndsAt) {
  if (!trialEndsAt) return "";

  const remainingMs = new Date(trialEndsAt).getTime() - Date.now();
  if (remainingMs <= 0) return t("trialExpired");

  const days = Math.floor(remainingMs / (24 * 60 * 60 * 1000));
  const hours = Math.floor(
    (remainingMs % (24 * 60 * 60 * 1000)) / (60 * 60 * 1000)
  );
  const minutes = Math.floor((remainingMs % (60 * 60 * 1000)) / (60 * 1000));

  if (days > 0) {
    return t("trialRemainingDaysHours", [String(days), String(hours)]);
  }
  if (hours > 0) {
    return t("trialRemainingHoursMinutes", [String(hours), String(minutes)]);
  }
  return t("trialRemainingMinutes", [String(minutes)]);
}

function isClearanceCampaignActive() {
  return Date.now() <= CLEARANCE_END.getTime();
}

function updateClearanceBanner() {
  const banner = document.getElementById("clearanceBanner");
  const visible = isClearanceCampaignActive() && currentPlanInfo.paid !== true;
  banner.hidden = !visible;
}

async function writeClearanceCoupon() {
  try {
    await navigator.clipboard.writeText(CLEARANCE_COUPON);
    return true;
  } catch (_) {
    return false;
  }
}

function showClearanceCopyFeedback(copied) {
  const action = document.getElementById("clearanceCouponAction");
  const hint = document.getElementById("clearanceHint");

  if (!copied) {
    hint.textContent = t("clearanceCopyFailed", [CLEARANCE_COUPON]);
    return;
  }

  action.textContent = t("clearanceCopied");
  hint.textContent = t("clearanceCopiedCheckout", [CLEARANCE_COUPON]);
  window.setTimeout(() => {
    action.textContent = t("clearanceCopy");
  }, 2000);
}

async function copyClearanceCoupon() {
  const copied = await writeClearanceCoupon();
  showClearanceCopyFeedback(copied);
}

async function handleClearanceSubscribe() {
  const copied = await writeClearanceCoupon();
  showClearanceCopyFeedback(copied);
  track("upgrade_cta_clicked", {
    plan: "yearly",
    currency: currentPlanInfo.checkoutCurrency || planAccess.checkoutCurrency(),
  });

  const response = await sendRuntimeMessage({ action: "extpayOpenPaymentPage" });
  if (!response?.ok) {
    document.getElementById("clearanceHint").textContent = t("clearanceOpenFailed");
  }
}

function needsConversionCta() {
  return (
    currentPlanInfo.plan === "preview_exhausted" ||
    currentPlanInfo.plan === "trial_blocked"
  );
}

function updateCtaCard() {
  const ctaCard = document.getElementById("ctaCard");
  const ctaTitle = document.getElementById("ctaTitle");
  const ctaBody = document.getElementById("ctaBody");
  const trialButton = document.getElementById("ctaTrial");
  const subscribeButton = document.getElementById("ctaSubscribe");

  if (!needsConversionCta()) {
    ctaCard.hidden = true;
    return;
  }

  ctaCard.hidden = false;

  if (currentPlanInfo.plan === "preview_exhausted") {
    ctaTitle.textContent = t("ctaPreviewTitle");
    ctaBody.textContent = t("ctaPreviewBody");
    trialButton.hidden = false;
    subscribeButton.hidden = false;
    return;
  }

  ctaTitle.textContent = t("ctaTrialEndedTitle");
  ctaBody.textContent = t("ctaTrialEndedBody");
  trialButton.hidden = true;
  subscribeButton.hidden = false;
}

function updatePlanUi() {
  updateClearanceBanner();
  updateCtaCard();
  const planCard = document.getElementById("planCard");
  const planStatusElement = document.getElementById("planStatus");
  const exportHintElement = document.getElementById("exportHint");
  const exportButton = document.getElementById("exportFull");
  const actionsElement = document.getElementById("actions");

  clearPaymentError();

  // @ts-ignore
  planCard.style.display = "block";
  // @ts-ignore
  actionsElement.classList.add("single-action");
  exportButton.hidden = false;

  if (currentPlanInfo.paid) {
    // @ts-ignore
    planCard.style.display = "none";
    // @ts-ignore
    exportButton.textContent = t("btnExport");
    return;
  }

  if (currentPlanInfo.plan === "preview" && currentPlanInfo.freeExportAvailable) {
    const exportCount = Math.min(
      currentGroupData?.contacts?.length || 0,
      FREE_EXPORT_CONTACT_LIMIT
    );
    // @ts-ignore
    planStatusElement.textContent = t("planPreview");
    // @ts-ignore
    exportHintElement.textContent = t("hintPreview", [
      String(FREE_EXPORT_CONTACT_LIMIT),
    ]);
    // @ts-ignore
    exportButton.textContent = t("btnExportFree", [String(exportCount)]);
    return;
  }

  if (currentPlanInfo.plan === "trial" && currentPlanInfo.trialActive) {
    // @ts-ignore
    planStatusElement.textContent = t("planTrial");
    // @ts-ignore
    exportHintElement.textContent = t("hintTrial", [
      formatTrialTimeRemaining(currentPlanInfo.trialEndsAt),
    ]);
    // @ts-ignore
    exportButton.textContent = t("btnExport");
    return;
  }

  // @ts-ignore
  planStatusElement.textContent =
    currentPlanInfo.plan === "preview_exhausted"
      ? t("planPreviewUsed")
      : t("planTrialEnded");
  // @ts-ignore
  exportHintElement.textContent =
    currentPlanInfo.plan === "preview_exhausted"
      ? t("hintPreviewUsed")
      : t("hintTrialExpired");
  exportButton.hidden = true;
}

async function runExport(limit) {
  if (!currentPlanInfo.canExport && !currentPlanInfo.paid) {
    showActionFeedback(t("exportUnavailable"), "error");
    track("export_failed", {
      format: document.getElementById("formatSelect").value,
      user_state: userState(),
    });
    return false;
  }

  // @ts-ignore
  const format = document.getElementById("formatSelect").value;
  // @ts-ignore
  const numberFormat = document.getElementById("numberFormatSelect").value;

  db.set({
    format,
    numberFormat,
  });

  setExportButtonDisabled(true);
  showActionFeedback(t("exporting"), "loading");
  clearPaymentError();

  let mimeType = "text/plain";
  if (format === "csv") {
    mimeType = "text/csv";
  } else if (format === "xls") {
    mimeType = "application/vnd.ms-excel";
  }

  if (!currentGroupData?.contacts?.length || !currentGroupData?.groupName) {
    setExportButtonDisabled(false);
    showActionFeedback(t("noGroupData"), "error");
    track("export_failed", { format: format, user_state: userState() });
    return false;
  }

  const exportContactsList =
    typeof limit === "number"
      ? currentGroupData.contacts.slice(0, limit)
      : currentGroupData.contacts;
  let documentCSV = `First Name; Phone
  `;
  const cleanContacts = handleContacts(exportContactsList, numberFormat);

  for (const item of cleanContacts) {
    documentCSV += `${item.name}; ${item.phone}
  `;
  }

  const filename = `${sanitizeFilename(currentGroupData.groupName)}.${format}`;
  const blob = new Blob([documentCSV], {
    type: `${mimeType};charset=utf-8`,
  });
  const objectUrl = URL.createObjectURL(blob);
  const downloadLink = document.createElement("a");

  downloadLink.href = objectUrl;
  downloadLink.download = filename;
  downloadLink.style.display = "none";

  document.body.appendChild(downloadLink);

  try {
    downloadLink.click();
    showActionFeedback(t("exportSuccess"), "success");
    track("export_completed", {
      format: format,
      contact_count_bucket: planAccess.contactCountBucket(
        cleanContacts.length
      ),
      user_state: userState(),
    });
    return true;
  } catch (error) {
    showActionFeedback(t("downloadFailed"), "error");
    track("export_failed", { format: format, user_state: userState() });
    return false;
  } finally {
    setExportButtonDisabled(false);
    window.setTimeout(() => {
      URL.revokeObjectURL(objectUrl);
      downloadLink.remove();
    }, 1000);
  }
}

function handleContacts(contacts, format) {
  return contacts.map((item, index) => ({
    name: getContactName(item, index),
    phone: formatPhoneByPreset(String(item?.phone || ""), format),
  }));
}

function getContactName(contact, index) {
  const name = String(contact?.name || "").trim();
  if (name) {
    return name.replace(/;/g, ",");
  }

  return t("contactFallback", [String(index + 1)]) || `Contact ${index + 1}`;
}

function sanitizeFilename(name) {
  return String(name || "contacts")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ");
}

function formatPhoneByPreset(phone, format) {
  const digits = String(phone || "").replace(/[^\d]+/g, "");
  if (!digits) {
    return "";
  }

  const { countryCode, areaCode, subscriber } = splitPhoneParts(digits);
  const subscriberFormatted = formatSubscriber(subscriber);
  const compactLocalNumber = `${areaCode}${subscriber}`;
  const compactInternationalNumber = `${countryCode}${compactLocalNumber}`;

  if (format === "format2") {
    return compactInternationalNumber ? `+${compactInternationalNumber}` : `+${digits}`;
  }

  if (format === "format4") {
    return compactLocalNumber || digits;
  }

  if (format === "format3") {
    if (!areaCode) {
      return subscriberFormatted;
    }
    return `${areaCode} ${subscriberFormatted}`.trim();
  }

  if (!countryCode && !areaCode) {
    return `+${digits}`;
  }

  const countryPrefix = countryCode ? `+${countryCode}` : "+";
  if (!areaCode) {
    return `${countryPrefix} ${subscriberFormatted}`.trim();
  }

  return `${countryPrefix} ${areaCode} ${subscriberFormatted}`.trim();
}

function splitPhoneParts(digits) {
  const normalizedDigits = String(digits || "").replace(/[^\d]+/g, "");

  if (normalizedDigits.length < 8) {
    return {
      countryCode: "",
      areaCode: "",
      subscriber: normalizedDigits,
    };
  }

  const canUseNineDigitSubscriber =
    normalizedDigits.length - 9 >= 3 &&
    normalizedDigits.slice(-9, -8) === "9";
  const canUseEightDigitSubscriber = normalizedDigits.length - 8 >= 3;

  let subscriberLength = 8;
  if (canUseNineDigitSubscriber) {
    subscriberLength = 9;
  } else if (!canUseEightDigitSubscriber && normalizedDigits.length > 8) {
    subscriberLength = normalizedDigits.length - 2;
  }

  const subscriber = normalizedDigits.slice(-subscriberLength);
  const remaining = normalizedDigits.slice(0, -subscriberLength);

  let areaCode = "";
  let countryCode = remaining;

  if (remaining.length >= 2) {
    areaCode = remaining.slice(-2);
    countryCode = remaining.slice(0, -2);
  }

  return {
    countryCode,
    areaCode,
    subscriber,
  };
}

function formatSubscriber(subscriber) {
  const digits = String(subscriber || "").replace(/[^\d]+/g, "");
  if (digits.length <= 4) {
    return digits;
  }

  return `${digits.slice(0, -4)}-${digits.slice(-4)}`;
}

function sendRuntimeMessage(message) {
  return new Promise((resolve) => {
    // @ts-ignore
    chrome.runtime.sendMessage(message, (response) => {
      // @ts-ignore
      if (chrome.runtime.lastError) {
        resolve({
          ok: false,
          // @ts-ignore
          error: chrome.runtime.lastError.message,
        });
        return;
      }

      resolve(response);
    });
  });
}

function loadSavedSelections() {
  db.get(DEFAULT_EXPORT_SETTINGS, (items) => {
    // @ts-ignore
    document.getElementById("formatSelect").value = items.format;
    // @ts-ignore
    document.getElementById("numberFormatSelect").value = items.numberFormat;
  });
}

function saveSelections() {
  db.set({
    // @ts-ignore
    format: document.getElementById("formatSelect").value,
    // @ts-ignore
    numberFormat: document.getElementById("numberFormatSelect").value,
  });
}

function showPaymentError(message) {
  // @ts-ignore
  document.getElementById("paymentError").textContent = message;
}

function clearPaymentError() {
  // @ts-ignore
  document.getElementById("paymentError").textContent = "";
}

function showActionFeedback(message, type) {
  const feedbackElement = document.getElementById("actionFeedback");
  // @ts-ignore
  feedbackElement.textContent = message;
  // @ts-ignore
  feedbackElement.className = "action-feedback";

  if (type) {
    // @ts-ignore
    feedbackElement.classList.add(`is-${type}`);
  }
}

function clearActionFeedback() {
  const feedbackElement = document.getElementById("actionFeedback");
  // @ts-ignore
  feedbackElement.textContent = "";
  // @ts-ignore
  feedbackElement.className = "action-feedback";
}

function setExportButtonDisabled(disabled) {
  // @ts-ignore
  document.getElementById("exportFull").disabled = disabled;
}
