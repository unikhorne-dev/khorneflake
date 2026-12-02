// Prueft Byte-fuer-Byte-Gleichheit zwischen Chrome- und Firefox-Paket (ausser manifest.json und META-INF).
// Aufruf: node scripts/verify-packages.mjs

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function walkFiles(dir, base = dir, out = {}) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).replace(/\\/g, "/");
    if (rel === "manifest.json" || rel === "META-INF" || rel.startsWith("META-INF/")) continue;
    if (entry.isDirectory()) {
      walkFiles(full, base, out);
    } else {
      const hash = crypto.createHash("sha256").update(fs.readFileSync(full)).digest("hex");
      out[rel] = hash;
    }
  }
  return out;
}

export function verifyPackageParity(dirA = path.join(ROOT, "dist", "chrome"), dirB = path.join(ROOT, "dist", "firefox")) {
  const mapA = walkFiles(dirA);
  const mapB = walkFiles(dirB);
  const keysA = Object.keys(mapA).sort();
  const keysB = Object.keys(mapB).sort();

  const diffs = [];
  for (const k of keysA) {
    if (!(k in mapB)) diffs.push(`Fehlt in Paket B: ${k}`);
    else if (mapA[k] !== mapB[k]) diffs.push(`Abweichung in ${k}`);
  }
  for (const k of keysB) {
    if (!(k in mapA)) diffs.push(`Fehlt in Paket A: ${k}`);
  }

  if (diffs.length > 0) {
    throw new Error(`Paket-Abweichung erkannt:\n${diffs.join("\n")}`);
  }
  return { ok: true, fileCount: keysA.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = verifyPackageParity();
  console.log(`Paket-Paritaet OK (${res.fileCount} Dateien identisch).`);
}
