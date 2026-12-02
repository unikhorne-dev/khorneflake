// Signiert das gebaute Firefox-Paket (Desktop + Android) automatisch ueber Mozilla AMO
// als Self-Distributed / Unlisted .xpi und erzeugt firefox-updates.json.
//
// Voraussetzung: AMO_JWT_ISSUER und AMO_JWT_SECRET in Umgebungsvariablen oder .env.local
// (erhaeltlich unter https://addons.mozilla.org/developers/addon/api/key/).
// Aufruf: npm run sign:firefox

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildPackages } from "./build-packages.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const ENV_LOCAL = path.join(ROOT, ".env.local");
const SIGNED_DIR = path.join(ROOT, "dist", "signed");

function loadDotEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim().replace(/^['"]|['"]$/g, "");
    out[key] = val;
  }
  return out;
}

function main() {
  const localEnv = loadDotEnv(ENV_LOCAL);
  let issuer = (process.env.AMO_JWT_ISSUER || localEnv.AMO_JWT_ISSUER || "").trim();
  const secret = (process.env.AMO_JWT_SECRET || localEnv.AMO_JWT_SECRET || "").trim();
  if (/^\d+:\d+$/.test(issuer)) {
    issuer = `user:${issuer}`;
  }

  if (!issuer || !secret) {
    console.error("Fehlende Mozilla-AMO-Zugangsdaten (AMO_JWT_ISSUER / AMO_JWT_SECRET).");
    console.error("Bitte .env.local anhand von .env.local.example anlegen:");
    console.error("  https://addons.mozilla.org/developers/addon/api/key/");
    process.exit(1);
  }

  const { firefoxDir } = buildPackages();
  const manifest = JSON.parse(fs.readFileSync(path.join(firefoxDir, "manifest.json"), "utf8"));
  const version = manifest.version || "0.0.0";
  const addonId = manifest.browser_specific_settings?.gecko?.id || "khorneflake@unikhorne.dev";

  fs.mkdirSync(SIGNED_DIR, { recursive: true });
  const webExtBin = path.join(
    ROOT,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "web-ext.cmd" : "web-ext"
  );
  if (!fs.existsSync(webExtBin)) {
    console.error("Lokales web-ext fehlt. Bitte zuerst `npm ci` ausfuehren.");
    process.exit(1);
  }

  console.log(`Signiere ${addonId} v${version} (channel=unlisted)...`);
  execFileSync(
    webExtBin,
    [
      "sign",
      "--channel=unlisted",
      `--source-dir=${firefoxDir}`,
      `--artifacts-dir=${SIGNED_DIR}`
    ],
    {
      stdio: "inherit",
      cwd: ROOT,
      shell: process.platform === "win32",
      env: {
        ...process.env,
        WEB_EXT_API_KEY: issuer,
        WEB_EXT_API_SECRET: secret
      }
    }
  );

  const xpiFiles = fs
    .readdirSync(SIGNED_DIR)
    .filter((f) => f.endsWith(".xpi"))
    .sort((a, b) => fs.statSync(path.join(SIGNED_DIR, b)).mtimeMs - fs.statSync(path.join(SIGNED_DIR, a)).mtimeMs);

  if (xpiFiles.length === 0) {
    console.error("Keine signierte .xpi in dist/signed gefunden.");
    process.exit(1);
  }

  const targetName = `khorneflake-v${version}.xpi`;
  const srcXpi = path.join(SIGNED_DIR, xpiFiles[0]);
  const finalXpi = path.join(SIGNED_DIR, targetName);
  if (srcXpi !== finalXpi) {
    fs.copyFileSync(srcXpi, finalXpi);
  }

  const updatesManifest = {
    addons: {
      [addonId]: {
        updates: [
          {
            version,
            update_link: `https://warera.unikhorne.dev/static/extension/${targetName}`
          }
        ]
      }
    }
  };
  const updatesPath = path.join(SIGNED_DIR, "firefox-updates.json");
  fs.writeFileSync(updatesPath, JSON.stringify(updatesManifest, null, 2) + "\n", "utf8");

  console.log("Fertige signierte XPI:", finalXpi);
  console.log("Firefox Update-Manifest:", updatesPath);
}

main();
