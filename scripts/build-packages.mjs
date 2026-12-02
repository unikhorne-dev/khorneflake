// Zero-Dependency Build-Skript fuer Chrome (MV3) und Firefox (MV3 mit Gecko-Settings).
// Aufruf: node scripts/build-packages.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "extension");
const DIST = path.join(ROOT, "dist");

function copyDir(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

export function buildPackages() {
  const chromeDir = path.join(DIST, "chrome");
  const firefoxDir = path.join(DIST, "firefox");

  fs.rmSync(chromeDir, { recursive: true, force: true });
  fs.rmSync(firefoxDir, { recursive: true, force: true });

  // 1. Chrome-Paket (unveraendertes MV3-Manifest)
  copyDir(SRC, chromeDir);

  // 2. Firefox-Paket (MV3 mit browser_specific_settings + background.scripts)
  copyDir(SRC, firefoxDir);
  const ffManifestPath = path.join(firefoxDir, "manifest.json");
  const ffManifest = JSON.parse(fs.readFileSync(ffManifestPath, "utf8"));
  ffManifest.browser_specific_settings = {
    gecko: {
      id: "khorneflake@unikhorne.dev",
      strict_min_version: "121.0",
      update_url: "https://warera.unikhorne.dev/static/extension/firefox-updates.json"
    },
    gecko_android: {
      strict_min_version: "120.0"
    }
  };
  ffManifest.background = {
    scripts: ["background.js"],
    type: "module"
  };
  fs.writeFileSync(ffManifestPath, JSON.stringify(ffManifest, null, 2) + "\n", "utf8");

  return { chromeDir, firefoxDir };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromeDir, firefoxDir } = buildPackages();
  console.log("Chrome-Paket gebaut:", chromeDir);
  console.log("Firefox-Paket gebaut:", firefoxDir);
}
