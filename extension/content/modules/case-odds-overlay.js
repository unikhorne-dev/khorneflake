// Modul 10: Kistenoeffnungs-Bilanz (Case Luck / Odds vs. Actual)
// Erkennt den "ÖFFNEN" / "OPEN"-Dialog im Inventar, liest die angezeigten Drop-Chancen
// sowie deine geoeffneten Kisten & Ziehungen direkt aus dem DOM (0 API-Requests!)
// und zeigt pro Seltenheit an, wo du besser oder schlechter als die Lootchance liegst.

import { createShadowHost, escapeHtml } from "../styles.js";
import { DOM_SELECTORS } from "../../shared/selectors.js";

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

  return RARITY_ORDER.filter((r) => oddsPctMap[r.key] != null).map((r) => {
    const pct = Number(oddsPctMap[r.key]);
    const expected = (total * pct) / 100;
    const actual = Number(actualCounts[r.key] || 0);
    const diff = actual - expected;
    const actualPct = (actual / total) * 100;
    const isLucky = r.higherIsLucky ? diff >= 0.05 : diff <= -0.05;
    const isUnlucky = r.higherIsLucky ? diff <= -0.05 : diff >= 0.05;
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

function isCaseOpenDialog(dialog) {
  if (!dialog) return false;
  const text = dialog.textContent || "";
  const hasOpenedLine = /geöffnete kisten|opened cases|cases opened/i.test(text);
  const hasOdds = /%\s*Common/i.test(text) && /%\s*Rare/i.test(text);
  return hasOpenedLine && hasOdds;
}

/**
 * Extrahiert Gesamtzahl geoeffneter Kisten und die einzelnen Zaehler (Common -> Mythic) aus dem Dialog.
 */
function parseCaseCountsFromDialog(dialog) {
  const text = (dialog?.textContent || "").replace(/\s+/g, " ");
  const totalMatch = text.match(/(\d[\d.,\s]*)\s*(?:Geöffnete Kisten|Opened cases|Cases opened)/i);
  if (!totalMatch) return null;
  const total = Number(totalMatch[1].replace(/[.,\s]/g, ""));
  if (!Number.isFinite(total) || total <= 0) return null;

  // Finde die Zeile direkt nach "Geoeffnete Kisten insgesamt"
  const afterIdx = text.search(/(?:Geöffnete Kisten insgesamt|Opened cases in total|Total cases opened)/i);
  const tail = afterIdx >= 0 ? text.slice(afterIdx) : text;
  // Stoppe vor dem "ÖFFNEN" / "OPEN" Button
  const beforeBtn = tail.split(/(?:ÖFFNEN|OPEN|SCHLIESSEN|CLOSE)/i)[0] || tail;
  const nums = (beforeBtn.match(/\b\d+\b/g) || []).map(Number);

  // Zuordnung von Common (Index 0) aufwaerts; fehlende hoehere Seltenheiten sind 0
  const actualCounts = {};
  for (let i = 0; i < RARITY_ORDER.length; i += 1) {
    actualCounts[RARITY_ORDER[i].key] = nums[i] ?? 0;
  }

  return { total, actualCounts };
}

export class CaseOddsOverlayModule {
  constructor() {
    this.host = null;
    this.lastDialog = null;
    this.lastTotal = -1;
  }

  clear() {
    if (this.host) {
      this.host.remove();
      this.host = null;
    }
    this.lastDialog = null;
    this.lastTotal = -1;
  }

  render() {
    const dialog = document.querySelector(DOM_SELECTORS.craftDialog);
    if (!isCaseOpenDialog(dialog)) {
      this.clear();
      return;
    }

    const parsed = parseCaseCountsFromDialog(dialog);
    if (!parsed) return;

    if (this.host && this.lastDialog === dialog && dialog.contains(this.host) && this.lastTotal === parsed.total) {
      return;
    }

    const odds = parseCaseOddsFromText(dialog.textContent || "");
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
      this.lastDialog = dialog;
    }

    this.lastTotal = parsed.total;
    const box = this.host.shadowRoot.querySelector(".we-card");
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

    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
        <span class="we-bar__brand">Kisten-Bilanz vs. Lootchance</span>
        <span style="font-size:10.5px;color:#94a3b8;">${escapeHtml(parsed.total)} Kisten · Ist / Erwartet</span>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:5px;">
        ${pillsHtml}
      </div>
    `;
  }
}
