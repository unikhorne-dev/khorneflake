// Zero-Dependency Userscript-Bundler fuer Safari (macOS, iPhone, iPad) & Tampermonkey/Userscripts.
// Sammelt alle ES-Module ab extension/content/main.js in topologischer Reihenfolge
// und erzeugt eine eigenstaendige dist/khorneflake.user.js mit ==UserScript== Header.
// Aufruf: node scripts/build-userscript.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const EXT_DIR = path.join(ROOT, "extension");
const ENTRY = path.join(EXT_DIR, "content", "main.js");
const DIST = path.join(ROOT, "dist");

const IMPORT_RE = /^\s*import\s+(?:[\s\S]*?)\s+from\s+["']([^"']+)["'];?\s*$/gm;

function collectModules(entryPath, visited = new Set(), order = []) {
  const abs = path.resolve(entryPath);
  if (visited.has(abs)) return order;
  visited.add(abs);

  const src = fs.readFileSync(abs, "utf8");
  let m;
  IMPORT_RE.lastIndex = 0;
  while ((m = IMPORT_RE.exec(src)) !== null) {
    const rel = m[1];
    const dep = path.resolve(path.dirname(abs), rel);
    collectModules(dep, visited, order);
  }
  order.push(abs);
  return order;
}

function stripModuleSyntax(src, fileLabel) {
  // Entferne static import-Bloecke und fuehrende export-Schluesselwoerter
  const noImports = src.replace(/^\s*import\s+[\s\S]*?\s+from\s+["'][^"']+["'];?\s*$/gm, "");
  const noExports = noImports
    .replace(/^\s*export\s+(?=(?:async\s+)?(?:function|class|const|let|var)\b)/gm, "")
    .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, "");
  return `  // --- ${fileLabel} ---\n${noExports.trim()}\n`;
}

export function buildUserscript() {
  const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, "manifest.json"), "utf8"));
  const version = manifest.version || "0.0.0";
  const modules = collectModules(ENTRY);

  // Pruefe auf doppelte Top-Level-Bezeichner zwischen Modulen (z.B. TIER_TO_RARITY)
  // und scope jedes Modul sauber mit lokalem Prefix falls noetig. Hier vermeiden wir
  // Konflikte, indem identische modul-lokale Konstanten nur einmal deklariert werden.
  const seenLocalConsts = new Set();
  const chunks = modules.map((modPath) => {
    const rel = path.relative(EXT_DIR, modPath).replace(/\\/g, "/");
    let body = stripModuleSyntax(fs.readFileSync(modPath, "utf8"), rel);
    // Doppelte private Konstanten ueber Modul-Grenzen hinweg sicher deduplizieren
    body = body.replace(/^(\s*const\s+(TIER_TO_RARITY|WEAPON_TO_RARITY)\s*=[\s\S]*?;)/gm, (full, _g1, name) => {
      if (seenLocalConsts.has(name)) return `  // (${name} bereits deklariert)`;
      seenLocalConsts.add(name);
      return full;
    });
    return body;
  });

  const header = `// ==UserScript==
// @name         Khorneflake - War Era Overlay
// @namespace    https://warera.unikhorne.dev/
// @version      ${version}
// @description  Read-only in-game overlays for War Era (Battle HUD, Loot Radar, Mercenary Auctions, Craft Margins, Inventory Scrap, Case Luck & /me Drawer) powered by warera.unikhorne.dev.
// @author       UNIKHORNE
// @match        https://app.warera.io/*
// @match        https://warera.io/*
// @icon         https://warera.unikhorne.dev/static/extension/icon48.png
// @homepageURL  https://warera.unikhorne.dev/extension
// @downloadURL  https://warera.unikhorne.dev/static/extension/khorneflake.user.js
// @updateURL    https://warera.unikhorne.dev/static/extension/khorneflake.user.js
// @grant        GM.xmlHttpRequest
// @grant        GM_xmlhttpRequest
// @connect      warera.unikhorne.dev
// @run-at       document-idle
// ==/UserScript==

(() => {
  "use strict";
  if (globalThis.__KHORNEFLAKE_LOADED__) return;
  globalThis.__KHORNEFLAKE_LOADED__ = true;
  globalThis.__KHORNEFLAKE_USERSCRIPT__ = true;
  globalThis.__KHORNEFLAKE_VERSION__ = ${JSON.stringify(version)};

`;

  const footer = `\n  bootWareraOverlay();\n})();\n`;
  const output = header + chunks.join("\n") + footer;
  fs.mkdirSync(DIST, { recursive: true });
  const outPath = path.join(DIST, "khorneflake.user.js");
  fs.writeFileSync(outPath, output, "utf8");
  return { outPath, version, moduleCount: modules.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { outPath, version, moduleCount } = buildUserscript();
  console.log(`Safari/Userscript v${version} (${moduleCount} Module): ${outPath}`);
}
