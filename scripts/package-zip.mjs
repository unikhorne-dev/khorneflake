// Baut Chrome- und Firefox-Pakete und packt sie als store-fertige ZIP-Archive
// (mit manifest.json direkt im Root der ZIP).
// Aufruf: node scripts/package-zip.mjs

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { buildPackages } from "./build-packages.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

function createZip(sourceDir, outZipPath) {
  fs.rmSync(outZipPath, { force: true });
  if (process.platform === "win32") {
    const psCmd = `$ProgressPreference='SilentlyContinue'; Compress-Archive -Path '${sourceDir}\\*' -DestinationPath '${outZipPath}' -Force`;
    execFileSync("powershell", ["-NoProfile", "-Command", psCmd], { stdio: "inherit" });
  } else {
    execFileSync("zip", ["-r", "-q", outZipPath, "."], { cwd: sourceDir, stdio: "inherit" });
  }
}

export function packageZips() {
  const { chromeDir, firefoxDir } = buildPackages();
  const manifest = JSON.parse(fs.readFileSync(path.join(chromeDir, "manifest.json"), "utf8"));
  const version = manifest.version || "0.0.0";

  const chromeZip = path.join(DIST, `khorneflake-chrome-v${version}.zip`);
  const firefoxZip = path.join(DIST, `khorneflake-firefox-v${version}.zip`);

  createZip(chromeDir, chromeZip);
  createZip(firefoxDir, firefoxZip);

  return { version, chromeZip, firefoxZip };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromeZip, firefoxZip } = packageZips();
  console.log("Chrome Store ZIP:", chromeZip);
  console.log("Firefox AMO ZIP: ", firefoxZip);
}
