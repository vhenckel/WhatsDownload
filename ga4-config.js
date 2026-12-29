/**
 * GA4 Measurement Protocol credentials for WADownload.
 * Same approach as DirectMessage: the measurement ID and API secret ship
 * with the extension. Telemetry stays disabled if placeholder values return.
 */
(function (root) {
  const GA4_MEASUREMENT_ID = "G-HWH5WDE9KT";
  const GA4_API_SECRET = "zJQC2B2eSxGj9fdNvNKsMA";

  const api = {
    GA4_MEASUREMENT_ID: GA4_MEASUREMENT_ID,
    GA4_API_SECRET: GA4_API_SECRET,
  };

  root.WadownloadGa4Config = api;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
