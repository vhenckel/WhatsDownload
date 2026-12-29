const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const planAccess = require("../plan-access.js");

describe("checkout routing", function () {
  it("sends Portuguese UI language to the BRL plan", function () {
    assert.equal(
      planAccess.checkoutPlanNickname({ uiLanguage: "pt-BR" }),
      "whatsdownload-br"
    );
    assert.equal(planAccess.checkoutCurrency({ uiLanguage: "pt-PT" }), "BRL");
    assert.equal(planAccess.preferBrlCheckout({ language: "pt" }), true);
  });

  it("sends other languages to the USD plan", function () {
    assert.equal(
      planAccess.checkoutPlanNickname({ uiLanguage: "en-US", languages: ["en-US"] }),
      "whatsdownload-us"
    );
    assert.equal(planAccess.checkoutCurrency({ uiLanguage: "es-ES" }), "USD");
  });

  it("treats a Brazilian timezone as likely Brazilian", function () {
    assert.equal(
      planAccess.checkoutPlanNickname({
        uiLanguage: "en-US",
        timeZone: "America/Sao_Paulo",
      }),
      "whatsdownload-br"
    );
  });
});

describe("plan states", function () {
  it("lets an unregistered user export once for free", function () {
    const preview = planAccess.normalizePlanInfo(null, false);
    assert.equal(preview.plan, "preview");
    assert.equal(preview.canExport, true);
    assert.equal(preview.exportLimit, 50);
    assert.equal(preview.registrationRequired, false);
  });

  it("blocks a second export until trial signup", function () {
    const exhausted = planAccess.normalizePlanInfo(null, true);
    assert.equal(exhausted.plan, "preview_exhausted");
    assert.equal(exhausted.canExport, false);
    assert.equal(exhausted.registrationRequired, true);
  });

  it("gives a 7-day trial full export access", function () {
    const started = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const trial = planAccess.normalizePlanInfo(
      { email: "user@example.com", trialStartedAt: started, paid: false },
      true
    );
    assert.equal(trial.plan, "trial");
    assert.equal(trial.canExport, true);
    assert.equal(trial.exportLimit, null);
    assert.equal(trial.trialActive, true);
  });

  it("ends the trial after 7 days", function () {
    const started = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000).toISOString();
    const expired = planAccess.normalizePlanInfo(
      { email: "user@example.com", trialStartedAt: started, paid: false },
      false
    );
    assert.equal(expired.plan, "trial_blocked");
    assert.equal(expired.canExport, false);
  });

  it("keeps paid users unrestricted", function () {
    const paid = planAccess.normalizePlanInfo({ paid: true }, true);
    assert.equal(paid.plan, "paid");
    assert.equal(paid.canExport, true);
    assert.equal(paid.exportLimit, null);
  });
});

describe("contactCountBucket", function () {
  it("never returns raw contact counts", function () {
    assert.equal(planAccess.contactCountBucket(0), "0");
    assert.equal(planAccess.contactCountBucket(7), "1_10");
    assert.equal(planAccess.contactCountBucket(50), "11_50");
    assert.equal(planAccess.contactCountBucket(80), "51_100");
    assert.equal(planAccess.contactCountBucket(900), "501_plus");
  });
});
