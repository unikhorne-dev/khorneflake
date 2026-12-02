// Baut Chrome- und Firefox-Pakete und packt sie als store-fertige ZIP-Archive
// mit sauberen POSIX-Schraegstrichen ('/') unabhaengig vom Betriebssystem (kein Compress-Archive).
// Aufruf: node scripts/package-zip.mjs

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { buildPackages } from "./build-packages.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DIST = path.join(ROOT, "dist");

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, base = dir, list = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, base, list);
    } else {
      const rel = path.relative(base, full).split(path.sep).join("/");
      list.push({ rel, full });
    }
  }
  return list.sort((a, b) => a.rel.localeCompare(b.rel));
}

function createPosixZip(sourceDir, outZipPath) {
  fs.rmSync(outZipPath, { force: true });
  const files = collectFiles(sourceDir);
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { rel, full } of files) {
    const nameBuf = Buffer.from(rel, "utf8");
    const raw = fs.readFileSync(full);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const crc = crc32(raw);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // Local file header signature
    local.writeUInt16LE(20, 4);         // Version needed
    local.writeUInt16LE(0x0800, 6);     // UTF-8 filename flag
    local.writeUInt16LE(8, 8);          // Deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // Central directory signature
    central.writeUInt16LE(0x0314, 4);     // Made by Unix / 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  fs.writeFileSync(outZipPath, Buffer.concat([...localParts, centralBuf, eocd]));
}

/**
 * Liest alle Dateinamen aus dem Central Directory einer ZIP-Datei (fuer Unit-Tests).
 */
export function listZipEntryNames(zipPath) {
  const buf = fs.readFileSync(zipPath);
  const names = [];
  for (let i = 0; i <= buf.length - 46; i += 1) {
    if (buf.readUInt32LE(i) === 0x02014b50) {
      const nameLen = buf.readUInt16LE(i + 28);
      const extraLen = buf.readUInt16LE(i + 30);
      const commentLen = buf.readUInt16LE(i + 32);
      names.push(buf.subarray(i + 46, i + 46 + nameLen).toString("utf8"));
      i += 45 + nameLen + extraLen + commentLen;
    }
  }
  return names;
}

export function packageZips() {
  const { chromeDir, firefoxDir } = buildPackages();
  const manifest = JSON.parse(fs.readFileSync(path.join(chromeDir, "manifest.json"), "utf8"));
  const version = manifest.version || "0.0.0";

  const chromeZip = path.join(DIST, `khorneflake-chrome-v${version}.zip`);
  const firefoxZip = path.join(DIST, `khorneflake-firefox-v${version}.zip`);

  createPosixZip(chromeDir, chromeZip);
  createPosixZip(firefoxDir, firefoxZip);

  return { version, chromeZip, firefoxZip };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { chromeZip, firefoxZip } = packageZips();
  console.log("Chrome Store ZIP:", chromeZip);
  console.log("Firefox AMO ZIP: ", firefoxZip);
}
