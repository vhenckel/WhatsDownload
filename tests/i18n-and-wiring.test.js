const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const LOCALES = [
  "ar",
  "de",
  "en",
  "en_GB",
  "en_US",
  "es",
  "fr",
  "hi",
  "id",
  "it",
  "pt_BR",
  "pt_PT",
  "ru",
];

function read(rel) {
  return fs.readFileSync(path.join(root, rel), "utf8");
}

function loadLocale(locale) {
  return JSON.parse(read(path.join("_locales", locale, "messages.json")));
}

describe("manifest and locales", function () {
  it("bumps the version and localizes name and description", function () {
    const manifest = JSON.parse(read("manifest.json"));
    assert.equal(manifest.version, "4.3.0.0");
    assert.equal(manifest.default_locale, "en");
    assert.equal(manifest.name, "__MSG_appName__");
    assert.equal(manifest.description, "__MSG_appDesc__");
    assert.equal(manifest.side_panel.default_path, "popup.html");
    assert.deepEqual(manifest.permissions, ["storage", "downloads", "sidePanel"]);
    assert.deepEqual(manifest.host_permissions, [
      "https://extensionpay.com/*",
      "https://web.whatsapp.com/*",
    ]);
  });

  it("keeps every required locale valid and complete", function () {
    const english = loadLocale("en");
    const englishKeys = Object.keys(english).sort();
    LOCALES.forEach(function (locale) {
      const messages = loadLocale(locale);
      assert.deepEqual(Object.keys(messages).sort(), englishKeys, locale);
      englishKeys.forEach(function (key) {
        assert.equal(typeof messages[key].message, "string", locale + " " + key);
        assert.ok(messages[key].message.length > 0, locale + " " + key);
      });
      assert.ok(messages.appName.message.length <= 75, locale + " appName");
      assert.ok(messages.appDesc.message.length <= 132, locale + " appDesc");
      assert.match(messages.appName.message, /WhatsApp/);
      assert.match(messages.appDesc.message, /WhatsApp/);
    });
    assert.equal(
      english.appName.message,
      "WADownload – Export WhatsApp Group Contacts to Excel/CSV"
    );
    assert.equal(
      english.appDesc.message,
      "Export WhatsApp group contacts and phone numbers to CSV, TXT or Excel. 1 free export, no sign-up. Works in WhatsApp Web."
    );
  });
});

describe("wiring", function () {
  it("opens the BRL or USD plan by nickname and keeps the waxcrm update tab", function () {
    const background = read("background.js");
    assert.match(background, /whatsdownload-br|checkoutPlanNickname/);
    assert.match(background, /openPaymentPage\(planAccess\.checkoutPlanNickname/);
    assert.match(background, /openTrialPage\(planAccess\.TRIAL_PERIOD_LABEL\)/);
    assert.match(background, /https:\/\/waxcrm\.com\//);
    assert.match(background, /openPanelOnActionClick: true/);
    assert.doesNotMatch(background, /promptTrialRegistration/);
    assert.doesNotMatch(background, /TRIAL_DURATION_MS = 24/);
  });

  it("does not auto-open trial signup and records one free export", function () {
    const popup = read("popup.js");
    assert.doesNotMatch(popup, /promptTrialRegistration/);
    assert.match(popup, /recordFreeExport/);
    assert.match(popup, /free_export_used/);
    assert.match(popup, /trial_cta_clicked/);
    assert.match(popup, /upgrade_cta_clicked/);
  });

  it("sends GA4 posts from the background worker only", function () {
    const background = read("background.js");
    const telemetry = read("telemetry.js");
    const popup = read("popup.js");
    assert.match(
      background,
      /importScripts\("ExtPay\.js", "ga4-config\.js", "plan-access\.js", "telemetry\.js"\)/
    );
    assert.match(background, /request\.action === "ga4Event"/);
    assert.match(telemetry, /https:\/\/www\.google-analytics\.com\/mp\/collect/);
    assert.doesNotMatch(popup, /google-analytics\.com/);
    assert.match(popup, /telemetry\.track/);
  });
});
