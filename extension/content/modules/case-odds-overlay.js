// Modul 10: Kistenoeffnungs-Bilanz (Case Luck / Odds vs. Actual)
// Erkennt den "ÖFFNEN" / "OPEN"-Dialog im Inventar, liest die angezeigten Drop-Chancen
// sowie deine geoeffneten Kisten & Ziehungen direkt aus dem DOM (0 API-Requests!)
// und zeigt pro Seltenheit an, wo du besser oder schlechter als die Lootchance liegst.

import { createShadowHost, escapeHtml } from "../styles.js";
import { DOM_SELECTORS } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

const RARITY_ORDER = [
  { key: "common", label: "Common", color: "#94a3b8", higherIsLucky: false },
  { key: "uncommon", label: "Uncommon", color: "#4ade80", higherIsLucky: true },
  { key: "rare", label: "Rare", color: "#60a5fa", higherIsLucky: true },
  { key: "epic", label: "Epic", color: "#c084fc", higherIsLucky: true },
  { key: "legendary", label: "Legendary", color: "#fbbf24", higherIsLucky: true },
  { key: "mythic", label: "Mythic", color: "#f87171", higherIsLucky: true }
];

/**
 * Parst die Lootchancen (z.B. "0.01% Mythic", "62% Common") aus dem Dialog-Text.
 * Exportiert fuer direkte Unit-Tests.
 */
export function parseCaseOddsFromText(text) {
  const odds = {};
  const src = String(text || "");
  for (const r of RARITY_ORDER) {
    const re = new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*%\\s*${r.label}`, "i");
    const m = src.match(re);
    if (m) {
      odds[r.key] = Number(m[1].replace(",", "."));
    }
  }
  return odds;
}

/**
 * Berechnet fuer jede Seltenheit Erwartungswert vs. tatsaechliche Ziehungen.
 * Exportiert fuer direkte Unit-Tests.
 */
export function computeCaseLuck(totalOpened, oddsPctMap, actualCounts) {
  const total = Number(totalOpened || 0);
  if (total <= 0) return [];

  const present = RARITY_ORDER.filter((r) => oddsPctMap[r.key] != null);
  return present.map((r, idx) => {
    const pct = Number(oddsPctMap[r.key]);
    const expected = (total * pct) / 100;
    const actual = Number(actualCounts[r.key] || 0);
    const diff = actual - expected;
    const actualPct = (actual / total) * 100;
    // Die niedrigste Seltenheit der jeweiligen Kiste (Common, bei roten Kisten Uncommon)
    // ist der "Trostpreis": weniger davon ist gluecklich, mehr davon ungluecklich.
    const higherIsLucky = idx > 0;
    const isLucky = higherIsLucky ? diff >= 0.05 : diff <= -0.05;
    const isUnlucky = higherIsLucky ? diff <= -0.05 : diff >= 0.05;
    return {
      key: r.key,
      label: r.label,
      color: r.color,
      oddsPct: pct,
      actual,
      expected,
      diff,
      actualPct,
      status: isLucky ? "lucky" : isUnlucky ? "unlucky" : "neutral"
    };
  });
}

export function isCaseOpenDialog(dialog) {
  if (!dialog) return false;
  const text = dialog.textContent || "";
  const hasOpenedLine = /geöffnete kisten|opened cases|cases opened/i.test(text);
  const oddsCount = Object.keys(parseCaseOddsFromText(text)).length;
  return hasOpenedLine && oddsCount >= 2;
}

/**
 * Ordnet eine RGB-Farbe (vom farbigen Punkt neben dem Kisten-Zaehler im Spiel)
 * eindeutig der passenden Seltenheit zu (weil War Era Seltenheiten mit 0 ausblendet!).
 * Exportiert fuer direkte Unit-Tests.
 */
export function classifyRarityFromRgb(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max - min;
  if (sat < 45) return "common";
  if (g >= r + 20 && g >= b + 15) return "uncommon";
  if (b >= g + 20 && r >= g + 15) return "epic";
  if (b >= r + 35 && b >= g) return "rare";
  if (r >= b + 35 && g >= b + 30 && Math.abs(r - g) < 85) return "legendary";
  if (r >= g + 35 && r >= b + 35) return "mythic";
  return null;
}

function parseRgbString(cssColor) {
  const m = String(cssColor || "").match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  if (m[4] != null && Number(m[4]) === 0) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function detectRarityFromElement(el) {
  if (!el || typeof getComputedStyle !== "function") return null;
  const candidates = [el, ...(el.querySelectorAll ? el.querySelectorAll("*") : [])];
  for (const node of candidates) {
    const cs = getComputedStyle(node);
    for (const prop of [cs.backgroundColor, cs.color, cs.fill, cs.stroke, cs.borderColor]) {
      const rgb = parseRgbString(prop);
      if (!rgb) continue;
      if (rgb[0] < 45 && rgb[1] < 45 && rgb[2] < 45) continue;
      const rarity = classifyRarityFromRgb(rgb[0], rgb[1], rgb[2]);
      if (rarity) return rarity;
    }
  }
  return null;
}

/**
 * Fallback-Parser: extrahiert die Zaehler-Zahlen strikt zwischen
 * "Geöffnete Kisten insgesamt" und dem ersten Button ("ALLE ÖFFNEN" / "ÖFFNEN" / "SCHLIESSEN")
 * und ordnet sie den in `odds` vorhandenen Seltenheiten zu.
 */
export function parseFallbackCountsFromText(text, odds) {
  const actualCounts = {
    common: 0,
    uncommon: 0,
    rare: 0,
    epic: 0,
    legendary: 0,
    mythic: 0
  };
  const src = String(text || "").replace(/\s+/g, " ");
  const afterMatch = src.match(/(?:Geöffnete Kisten(?:\s+insgesamt)?|Opened cases(?:\s+in total)?|Total cases opened)/i);
  if (!afterMatch || afterMatch.index == null) return actualCounts;
  const tail = src.slice(afterMatch.index + afterMatch[0].length);
  const beforeBtn = tail.split(/(?:ALLE\s+ÖFFNEN|OPEN\s+ALL|ÖFFNEN|OPEN|SCHLIESSEN|CLOSE)/i)[0] || tail;
  const nums = (beforeBtn.match(/\b\d+\b/g) || []).map(Number);
  const presentKeys = RARITY_ORDER.filter((r) => !odds || odds[r.key] != null).map((r) => r.key);
  for (let i = 0; i < presentKeys.length && i < nums.length; i += 1) {
    actualCounts[presentKeys[i]] = nums[i];
  }
  return actualCounts;
}

/**
 * Extrahiert Gesamtzahl geoeffneter Kisten, Kisten-Bezeichnung und die einzelnen
 * Seltenheits-Zaehler (anhand ihrer Punkt-Farbe im DOM!) aus dem Dialog.
 */
export function parseCaseCountsFromDialog(dialog, odds) {
  const text = (dialog?.textContent || "").replace(/\s+/g, " ");
  const totalMatch = text.match(/(\d[\d.,\s]*)\s*(?:Geöffnete Kisten|Opened cases|Cases opened)/i);
  if (!totalMatch) return null;
  const total = Number(totalMatch[1].replace(/[.,\s]/g, ""));
  if (!Number.isFinite(total) || total <= 0) return null;

  const actualCounts = {
    common: 0,
    uncommon: 0,
    rare: 0,
    epic: 0,
    legendary: 0,
    mythic: 0
  };

  // Finde das Label "Geöffnete Kisten insgesamt" (strikt die eigentliche Ueberschrift,
  // NIEMALS einen umschliessenden Container, der auch die Zaehler-Reihe enthaelt!).
  const allEls = [...dialog.querySelectorAll("*")];
  const openedLabelCandidates = allEls.filter((el) => {
    if (el.closest?.("[data-warera-overlay-id]")) return false;
    const t = (el.textContent || "").replace(/\s+/g, " ").trim();
    return /^(?:\d[\d.,\s]*)?\s*(?:Geöffnete Kisten(?:\s+insgesamt)?|Opened cases(?:\s+in total)?|Cases opened(?:\s+in total)?|Total cases opened)$/i.test(t);
  });
  // Tiefstes passendes Element waehlen (falls ein Wrapper nur die Label-Zeile umgibt, trotzdem das innerste)
  const openedLabelEl = openedLabelCandidates[openedLabelCandidates.length - 1] || null;

  // Finde den ersten Aktions-Button ("ALLE ÖFFNEN" / "ÖFFNEN" / "SCHLIESSEN") als untere Grenze
  const firstActionBtn = [...dialog.querySelectorAll("button")].find((b) =>
    /^(?:alle\s+öffnen|open\s+all|öffnen|open|schliessen|close)/i.test((b.textContent || "").trim())
  );

  // Nur Elemente nach dem "Geöffnete Kisten"-Label und vor den Buttons pruefen ->
  // schliesst die Prozent-Leiste oben (35% Common, 37% Uncommon, ...) zu 100% aus!
  const isAfterOpened = (el) => {
    if (!openedLabelEl || typeof openedLabelEl.compareDocumentPosition !== "function") return true;
    const pos = openedLabelEl.compareDocumentPosition(el);
    return Boolean(pos & 4) && !openedLabelEl.contains(el); // DOCUMENT_POSITION_FOLLOWING = 4
  };
  const isBeforeButtons = (el) => {
    if (!firstActionBtn || typeof firstActionBtn.compareDocumentPosition !== "function") return true;
    const pos = firstActionBtn.compareDocumentPosition(el);
    return Boolean(pos & 2); // DOCUMENT_POSITION_PRECEDING = 2
  };

  let matchedByColor = 0;
  const orderedDomVals = [];
  const seenChips = new Set();
  for (const el of allEls) {
    if (el.closest?.("[data-warera-overlay-id]")) continue;
    if (el.closest?.("button")) continue;
    if (!isAfterOpened(el) || !isBeforeButtons(el)) continue;

    const rawText = (el.textContent || "").trim();
    if (!/^\d{1,7}$/.test(rawText)) continue;
    // Falls ein Kind selbst schon diese Zahl traegt, auf das innerste Element warten
    const childHasNum = [...el.children].some((c) => /^\d{1,7}$/.test((c.textContent || "").trim()));
    if (childHasNum) continue;

    const val = Number(rawText);
    if (!Number.isFinite(val)) continue;
    if (val === total && /geöffnete kisten|opened cases|cases opened/i.test(el.parentElement?.textContent || "")) {
      continue;
    }

    // Bestimme den Chip-Container (enthaelt den farbigen Punkt + diese eine Zahl)
    const parent = el.parentElement;
    const parentOnlyThisNum =
      parent &&
      (parent.textContent || "").trim() === rawText &&
      !parent.closest?.("button") &&
      parent !== dialog;
    const chip = parentOnlyThisNum ? parent : el;
    if (!chip || seenChips.has(chip)) continue;
    seenChips.add(chip);
    orderedDomVals.push(val);

    const rarity = detectRarityFromElement(chip) || detectRarityFromElement(el);
    if (rarity && (!odds || odds[rarity] != null)) {
      actualCounts[rarity] = val;
      matchedByColor += 1;
    }
  }

  const presentKeys = RARITY_ORDER.filter((r) => !odds || odds[r.key] != null).map((r) => r.key);
  const colorSum = Object.values(actualCounts).reduce((acc, n) => acc + n, 0);
  if (matchedByColor === 0 || colorSum !== total) {
    const domSum = orderedDomVals.reduce((acc, n) => acc + n, 0);
    if (orderedDomVals.length > 0 && domSum === total && orderedDomVals.length <= presentKeys.length) {
      for (const k of Object.keys(actualCounts)) actualCounts[k] = 0;
      for (let i = 0; i < orderedDomVals.length; i += 1) {
        actualCounts[presentKeys[i]] = orderedDomVals[i];
      }
    } else {
      const fallback = parseFallbackCountsFromText(text, odds);
      const fbSum = Object.values(fallback).reduce((acc, n) => acc + n, 0);
      if (fbSum === total) {
        Object.assign(actualCounts, fallback);
      }
    }
  }

  // Nur anzeigen, wenn die Summe der gelesenen Zaehler exakt der Gesamtzahl entspricht
  const finalSum = Object.values(actualCounts).reduce((acc, n) => acc + n, 0);
  if (finalSum !== total) {
    return null;
  }

  const caseSubtitle =
    [...dialog.querySelectorAll("p, span, div, h2, h3")]
      .map((el) => (el.children.length === 0 ? (el.textContent || "").trim() : ""))
      .find((t) => t.length >= 6 && t.length <= 60 && /(?:zufällig|random|kiste|case|werkzeug|tool|ausrüstung|equipment)/i.test(t)) ||
    "";

  return { total, actualCounts, caseSubtitle };
}

export class CaseOddsOverlayModule {
  constructor() {
    this.host = null;
    this.box = null;
    this.lastDialog = null;
    this.lastSignature = "";
  }

  clear() {
    if (this.host) {
      this.host.remove();
      this.host = null;
    }
    this.box = null;
    this.lastDialog = null;
    this.lastSignature = "";
  }

  render() {
    const dialogs =
      typeof document.querySelectorAll === "function"
        ? [...document.querySelectorAll(DOM_SELECTORS.craftDialog)]
        : [document.querySelector?.(DOM_SELECTORS.craftDialog)].filter(Boolean);
    const dialog = dialogs.find((d) => isCaseOpenDialog(d)) || null;
    if (!dialog) {
      this.clear();
      return;
    }

    const odds = parseCaseOddsFromText(dialog.textContent || "");
    const parsed = parseCaseCountsFromDialog(dialog, odds);
    if (!parsed) {
      this.clear();
      return;
    }
    const sig = `${parsed.total}|${JSON.stringify(odds)}|${JSON.stringify(parsed.actualCounts)}`;
    if (this.host && this.lastDialog === dialog && dialog.contains(this.host) && this.lastSignature === sig) {
      return;
    }

    const rows = computeCaseLuck(parsed.total, odds, parsed.actualCounts);
    if (rows.length === 0) return;

    if (!this.host || !dialog.contains(this.host)) {
      if (this.host) this.host.remove();
      const { host, shadow } = createShadowHost("case-odds");
      const box = document.createElement("div");
      box.className = "we-card";
      box.style.cssText =
        "margin:8px 0 6px;padding:8px 10px;border-color:rgba(245,158,11,0.45);border-left:4px solid #f59e0b;";
      shadow.appendChild(box);

      const closeBtn = [...dialog.querySelectorAll("button")].find((b) =>
        /schliessen|close/i.test(b.textContent || "")
      );
      if (closeBtn?.parentElement) {
        closeBtn.parentElement.appendChild(host);
      } else {
        dialog.appendChild(host);
      }

      this.host = host;
      this.box = box;
      this.lastDialog = dialog;
    }

    this.lastSignature = sig;
    const box = this.box;
    const pillsHtml = rows
      .map((r) => {
        const expText = r.expected >= 10 ? Math.round(r.expected).toString() : r.expected.toFixed(1);
        const diffSign = r.diff >= 0 ? "+" : "";
        const diffText = Math.abs(r.diff) >= 10 ? `${diffSign}${Math.round(r.diff)}` : `${diffSign}${r.diff.toFixed(1)}`;
        const tone =
          r.status === "lucky"
            ? "we-badge--pos"
            : r.status === "unlucky"
              ? "we-badge--neg"
              : "";
        const tip = `${r.label}: ${r.actual} gezogen (${r.actualPct.toFixed(2)}%) vs. Erwartet ${r.expected.toFixed(1)} (${r.oddsPct}%) -> ${diffText}`;
        return `
          <div class="we-badge ${tone}" style="gap:4px;padding:3px 7px;" title="${escapeHtml(tip)}">
            <span style="width:7px;height:7px;border-radius:50%;background:${r.color};display:inline-block;"></span>
            <span>${escapeHtml(r.label)}: <strong>${escapeHtml(r.actual)}</strong>/${escapeHtml(expText)} (${escapeHtml(diffText)})</span>
          </div>
        `;
      })
      .join("");

    const titleText = parsed.caseSubtitle
      ? `${tr("Kisten-Bilanz", "Case Luck", "إحصائيات الصناديق")} · ${parsed.caseSubtitle}`
      : tr("Kisten-Bilanz vs. Lootchance", "Case Luck vs. Odds", "إحصائيات الصناديق مقابل الاحتمالات");

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
        <span class="we-bar__brand">${escapeHtml(titleText)}</span>
        <span style="font-size:10.5px;color:#94a3b8;">${escapeHtml(parsed.total)} ${escapeHtml(tr("Kisten · Ist / Erwartet", "cases · Actual / Expected", "صناديق · الفعلي / المتوقع"))}</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;">
        ${pillsHtml}
      </div>
    `;
  }
}
