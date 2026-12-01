// Modul 5: Markt- & Case-Valuation-Overlay
// - Filtert kleine Inventar-Mini-Icons (< 30px) in der oberen Leiste von /market heraus.
// - Nutzt in den 54px-HANDEL-Kacheln ultrakompakte Micro-Badges (wie im Inventar & Craft-Modal):
//   - Rohstoffe: "+1.2%" / "-4.4%" (7d-Trend im Tooltip)
//   - Cases: zweizeilig "EV 17.8" + "-41%" (Fair Value vs. Preis)

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, pruneDisconnected } from "../styles.js";
import { DOM_SELECTORS, normalizeItemKey } from "../../shared/selectors.js";

/**
 * Berechnet kompakte Bewertungs-Badges fuer ein Markt-Item oder Case.
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatMarketSummary(item) {
  if (!item) return null;
  const price = Number(item.current_price);
  const avg = Number(item.avg_7d);

  if (item.kind === "case" && item.fair_value_ev != null) {
    const ev = Number(item.fair_value_ev);
    const evDiffPct = price > 0 ? ((ev - price) / price) * 100 : 0;
    const isGoodDeal = ev >= price;
    const sign = evDiffPct >= 0 ? "+" : "";
    const evShort = ev >= 100 ? Math.round(ev).toString() : ev.toFixed(1);
    return {
      isCase: true,
      isGoodDeal,
      badgeText: `EV ${ev.toFixed(1)} (${sign}${evDiffPct.toFixed(1)}%)`,
      compactLine1: `EV ${evShort}`,
      compactLine2: `${sign}${Math.round(evDiffPct)}%`,
      metaText: isGoodDeal ? "Unter Fair Value" : "Ueber Fair Value"
    };
  }

  const diffPct = avg > 0 ? ((price - avg) / avg) * 100 : 0;
  // Beim Kaufen ist ein Preis unter dem 7d-Schnitt guenstig (gruen)
  const isGoodDeal = diffPct <= 0;
  const sign = diffPct >= 0 ? "+" : "";
  return {
    isCase: false,
    isGoodDeal,
    badgeText: `7d ${sign}${diffPct.toFixed(1)}%`,
    compactLine1: `${sign}${diffPct.toFixed(1)}%`,
    compactLine2: null,
    metaText: `Ø7d ${avg.toFixed(2)} · Aktuell ${price.toFixed(2)}`
  };
}

function buildMarketItemLookup(itemsMap) {
  const byNorm = new Map();
  for (const [k, item] of Object.entries(itemsMap || {})) {
    byNorm.set(normalizeItemKey(k), item);
    if (item?.name) byNorm.set(normalizeItemKey(item.name), item);
  }
  return byNorm;
}

export class MarketOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this._cachedData = null;
    this._cachedAt = 0;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
    this._cachedData = null;
    this._cachedAt = 0;
    document
      .querySelectorAll("[data-warera-market-enhanced]")
      .forEach((el) => el.removeAttribute("data-warera-market-enhanced"));
  }

  async render() {
    pruneDisconnected(this.mountedHosts);
    let marketData = this._cachedData;
    if (!marketData || Date.now() - this._cachedAt > 60_000) {
      try {
        marketData = await callBackground({ type: "GET_MARKET" });
        this._cachedData = marketData;
        this._cachedAt = Date.now();
      } catch (err) {
        console.warn("[Khorneflake] Markt-Daten Fehler:", err);
        return;
      }
    }

    const itemsMap = marketData?.items || {};
    const lookup = buildMarketItemLookup(itemsMap);

    let targets = [...document.querySelectorAll(DOM_SELECTORS.marketItemRows)];
    if (targets.length === 0) {
      targets = [...document.querySelectorAll("main tr, main article, main [role='row']")];
    }

    for (const rawEl of targets) {
      const isImg = rawEl.tagName === "IMG";
      if (isImg) {
        // Mini-Icons in der oberen Inventar-Vorschau (< 30px) ueberspringen
        const rect = rawEl.getBoundingClientRect();
        if (rect.width > 0 && rect.width < 30) continue;
      }

      const el = isImg ? rawEl.parentElement?.parentElement || rawEl.parentElement : rawEl;
      if (!el || el.getAttribute("data-warera-market-enhanced") === "1") continue;

      const attrKey = isImg
        ? rawEl.getAttribute("alt") || ""
        : el.getAttribute("data-market-item") ||
          el.getAttribute("data-case-key") ||
          el.getAttribute("data-listing-item") ||
          "";

      let item = attrKey ? lookup.get(normalizeItemKey(attrKey)) : null;
      if (!item) {
        const heading = el.querySelector("h2, h3, h4, strong, td");
        if (heading) {
          item = lookup.get(normalizeItemKey(heading.textContent));
        }
      }
      if (!item) continue;

      const summary = formatMarketSummary(item);
      if (!summary) continue;

      const { host, shadow } = createShadowHost(`market-${normalizeItemKey(item.name || attrKey)}`);
      const tooltip = `${item.name || attrKey}: ${summary.badgeText} · ${summary.metaText}`;

      if (isImg) {
        const wrap = document.createElement("div");
        wrap.style.cssText = "display:flex;flex-direction:column;gap:2px;width:100%;";
        wrap.title = tooltip;

        const tone = summary.isGoodDeal ? "we-micro-badge--pos" : "we-micro-badge--neg";
        const line1 = document.createElement("span");
        line1.className = `we-micro-badge ${summary.isCase ? "" : tone}`;
        line1.textContent = summary.compactLine1;
        wrap.appendChild(line1);

        if (summary.compactLine2) {
          const line2 = document.createElement("span");
          line2.className = `we-micro-badge ${tone}`;
          line2.textContent = summary.compactLine2;
          wrap.appendChild(line2);
        }
        shadow.appendChild(wrap);
      } else {
        const chip = document.createElement("div");
        chip.className = "we-craft-chip";
        chip.title = tooltip;
        chip.innerHTML = `
          <span class="we-badge ${summary.isGoodDeal ? "we-badge--pos" : "we-badge--neg"}">
            ${escapeHtml(summary.badgeText)}
          </span>
          <span class="we-craft-chip__meta">${escapeHtml(summary.metaText)}</span>
          ${marketData.source === "demo" ? `<span class="we-badge we-badge--demo">DEMO</span>` : ""}
        `;
        shadow.appendChild(chip);
      }

      el.setAttribute("data-warera-market-enhanced", "1");
      el.appendChild(host);
      this.mountedHosts.push(host);
    }
  }
}
