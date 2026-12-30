#!/usr/bin/env node
/**
 * Builds the Chrome Web Store ZIP with manifest.json at the archive root.
 * Excludes node_modules, package files, tests, and other development files.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "dist-zip");
const zipName = "wadownload.zip";
const zipPath = path.join(outDir, zipName);

const include = [
  "manifest.json",
  "background.js",
  "content.js",
  "wppLoader.js",
  "inject.js",
  "wa.js",
  "wa.js.LICENSE.txt",
  "popup.html",
  "popup.js",
  "style.css",
  "i18n.js",
  "plan-access.js",
  "telemetry.js",
  "ga4-config.js",
  "ExtPay.js",
  "icon.png",
  "icon16.png",
  "icon48.png",
  "icon128.png",
  "_locales",
];

for (const rel of include) {
  const full = path.join(root, rel);
  if (!fs.existsSync(full)) {
    console.error("Arquivo obrigatorio ausente:", rel);
    process.exit(1);
  }
}

fs.mkdirSync(outDir, { recursive: true });
if (fs.existsSync(zipPath)) {
  fs.unlinkSync(zipPath);
}

execFileSync("zip", ["-r", "-X", zipPath, ...include], {
  cwd: root,
  stdio: "inherit",
});

console.log("Pacote gerado em", path.relative(root, zipPath));
