#!/usr/bin/env node
/**
 * Copies the official @wppconnect/wa-js bundle to wa.js and exposes the API
 * as WPPMP, matching the format the extension already injects.
 *
 * Usage: node scripts/copy-wajs.js [--if-present]
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const pkgDir = path.join(root, "node_modules", "@wppconnect", "wa-js");
const sourceJs = path.join(pkgDir, "dist", "wppconnect-wa.js");
const sourceLicense = path.join(pkgDir, "dist", "wppconnect-wa.js.LICENSE.txt");
const destJs = path.join(root, "wa.js");
const destLicense = path.join(root, "wa.js.LICENSE.txt");
const ifPresent = process.argv.includes("--if-present");

if (!fs.existsSync(sourceJs)) {
  if (ifPresent) {
    console.warn("copy-wajs: @wppconnect/wa-js ainda nao instalado; pulando.");
    process.exit(0);
  }
  console.error("Nao encontrei", sourceJs);
  console.error("Rode: npm install");
  process.exit(1);
}

let bundle = fs.readFileSync(sourceJs, "utf8");
const officialExport = "self.WPP=__webpack_exports__";
const extensionExport = "self.WPPMP=__webpack_exports__";

if (!bundle.includes(officialExport)) {
  console.error("O bundle oficial nao exporta self.WPP como esperado. Abortando.");
  process.exit(1);
}

bundle = bundle.replace(officialExport, extensionExport);
bundle = bundle.replaceAll("wppconnect-wa.js.LICENSE.txt", "wa.js.LICENSE.txt");

const indented = bundle
  .replace(/\n$/, "")
  .split("\n")
  .map((line) => `  ${line}`)
  .join("\n");
const wrapped = `if(!self.WPPMP){\n${indented}\n}\n`;
fs.writeFileSync(destJs, wrapped);

if (fs.existsSync(sourceLicense)) {
  fs.copyFileSync(sourceLicense, destLicense);
}

const version = JSON.parse(
  fs.readFileSync(path.join(pkgDir, "package.json"), "utf8")
).version;
console.log(`wa.js atualizado para @wppconnect/wa-js v${version}`);
