// Modul 5: Markt- & Case-Valuation-Overlay
// - Filtert kleine Inventar-Mini-Icons (< 30px) in der oberen Leiste von /market heraus.
// - Nutzt in den 54px-HANDEL-Kacheln ultrakompakte Micro-Badges (wie im Inventar & Craft-Modal):
//   - Rohstoffe: "+1.2%" / "-4.4%" (7d-Trend im Tooltip)
//   - Cases: zweizeilig "EV 17.8" + "-41%" (Fair Value vs. Preis)

import { callBackground } from "../bridge.js";
import { pruneDisconnected } from "../styles.js";
import { DOM_SELECTORS, normalizeItemKey } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

const MICRO_BASE_CSS =
  "display:inline-flex;align-items:center;justify-content:center;width:100%;max-width:100%;box-sizing:border-box;padding:1px 3px;margin-top:2px;border-radius:4px;font-size:9.5px;line-height:1.15;font-weight:700;letter-spacing:-0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.35);color:#cbd5e1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
const MICRO_POS_CSS =
  "color:#6ee7b7;border-color:rgba(16,185,129,0.55);background:rgba(6,78,59,0.85);";
const MICRO_NEG_CSS =
  "color:#fca5a5;border-color:rgba(239,68,68,0.55);background:rgba(127,29,29,0.85);";
const MICRO_DEMO_CSS =
  "color:#fde68a;border-color:rgba(245,158,11,0.55);background:rgba(120,53,15,0.88);";

/**
 * Liest den aktuell im Spiel angezeigten Kistenpreis direkt aus der Markt-Kachel (z.B. "32.49"),
 * damit der EV-Vergleich nicht gegen einen veralteten Backend-Preis rechnet (Punkt 21).
 */
export function extractTileCasePrice(tileEl) {
  if (!tileEl) return null;
  const text = String(tileEl.textContent || "").replace(/\s+/g, " ");
  const m = text.match(/\b(\d{1,4}\.\d{1,3})\b/);
  if (!m) return null;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : null;
}

/**
 * Berechnet kompakte Bewertungs-Badges fuer ein Markt-Item oder Case.
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatMarketSummary(item, livePriceOverride = null) {
  if (!item) return null;
  const price =
    livePriceOverride != null && Number.isFinite(Number(livePriceOverride)) && Number(livePriceOverride) > 0
      ? Number(livePriceOverride)
      : Number(item.current_price);
  const avg = item.avg_7d != null ? Number(item.avg_7d) : null;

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
      metaText: isGoodDeal ? tr("Unter Fair Value", "Below Fair Value") : tr("Über Fair Value", "Above Fair Value")
    };
  }

  // Punkt 19: Ohne echten 7d-Wert keine 7d-Angabe erfinden
  if (avg == null || !Number.isFinite(avg) || avg <= 0) {
    return null;
  }

  const diffPct = ((price - avg) / avg) * 100;
  // Beim Kaufen ist ein Preis unter dem 7d-Schnitt guenstig (gruen)
  const isGoodDeal = diffPct <= 0;
  const sign = diffPct >= 0 ? "+" : "";
  return {
    isCase: false,
    isGoodDeal,
    badgeText: `7d ${sign}${diffPct.toFixed(1)}%`,
    compactLine1: `${sign}${diffPct.toFixed(1)}%`,
    compactLine2: null,
    metaText: `Ø7d ${avg.toFixed(2)} · ${tr("Aktuell", "Now")} ${price.toFixed(2)}`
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
    this._cachedLookup = null;
    this._cachedAt = 0;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
    this._cachedData = null;
    this._cachedLookup = null;
    this._cachedAt = 0;
    document
      .querySelectorAll("[data-warera-market-enhanced], [data-warera-market-skip]")
      .forEach((el) => {
        el.removeAttribute("data-warera-market-enhanced");
        el.removeAttribute("data-warera-market-skip");
      });
  }

  async render() {
    pruneDisconnected(this.mountedHosts);
    let marketData = this._cachedData;
    if (!marketData || Date.now() - this._cachedAt > 60_000) {
      try {
        marketData = await callBackground({ type: "GET_MARKET" });
        this._cachedData = marketData;
        this._cachedLookup = buildMarketItemLookup(marketData?.items || {});
        this._cachedAt = Date.now();
      } catch (err) {
        console.warn("[Khorneflake] Markt-Daten Fehler:", err);
        return;
      }
    }

    const lookup = this._cachedLookup || buildMarketItemLookup(marketData?.items || {});

    let targets = document.querySelectorAll(DOM_SELECTORS.marketItemRows);
    if (targets.length === 0) {
      targets = document.querySelectorAll("main tr, main article, main [role='row']");
    }

    // Phase 1: Pure Attribute/Map-Vorfilterung + Layout-Reads batchen (kein Read/Write-Thrashing)
    const pending = [];
    for (let i = 0; i < targets.length; i += 1) {
      const rawEl = targets[i];
      if (rawEl.hasAttribute("data-warera-market-skip")) continue;

      const isImg = rawEl.tagName === "IMG";
      const el = isImg ? rawEl.parentElement?.parentElement || rawEl.parentElement : rawEl;
      if (!el || el.hasAttribute("data-warera-market-enhanced")) continue;

      const attrKey = isImg
        ? rawEl.getAttribute("alt") || ""
        : el.getAttribute("data-market-item") ||
          el.getAttribute("data-case-key") ||
          el.getAttribute("data-listing-item") ||
          "";

      let item = attrKey ? lookup.get(normalizeItemKey(attrKey)) : null;
      if (!item && !isImg) {
        const heading = el.querySelector("h2, h3, h4, strong, td");
        if (heading) item = lookup.get(normalizeItemKey(heading.textContent));
      }
      if (!item) {
        rawEl.setAttribute("data-warera-market-skip", "1");
        continue;
      }

      if (isImg) {
        const w = rawEl.clientWidth || rawEl.width;
        if (w > 0 && w < 30) {
          rawEl.setAttribute("data-warera-market-skip", "1");
          continue;
        }
      }

      pending.push({ el, item, attrKey });
    }

    // Phase 2: Leichtgewichtige Inline-Badges ohne Shadow-DOM-Overhead schreiben
    for (let i = 0; i < pending.length; i += 1) {
      const { el, item, attrKey } = pending[i];
      if (el.hasAttribute("data-warera-market-enhanced")) continue;

      const liveCasePrice = item.kind === "case" ? extractTileCasePrice(el) : null;
      const summary = formatMarketSummary(item, liveCasePrice);
      if (!summary) continue;

      const isDemo = marketData?.source === "demo";
      const host = document.createElement("div");
      host.setAttribute("data-warera-overlay-id", `market-${normalizeItemKey(item.name || attrKey)}`);
      host.style.cssText = "display:flex;flex-direction:column;gap:2px;width:100%;pointer-events:auto;";
      host.title = `${isDemo ? "[DEMO] " : ""}${item.name || attrKey}: ${summary.badgeText} · ${summary.metaText}`;

      if (isDemo) {
        const demoTag = document.createElement("span");
        demoTag.style.cssText = MICRO_BASE_CSS + MICRO_DEMO_CSS;
        demoTag.textContent = "DEMO";
        host.appendChild(demoTag);
      }

      const toneCss = summary.isGoodDeal ? MICRO_POS_CSS : MICRO_NEG_CSS;
      const line1 = document.createElement("span");
      line1.style.cssText = summary.isCase ? MICRO_BASE_CSS : MICRO_BASE_CSS + toneCss;
      line1.textContent = summary.compactLine1;
      host.appendChild(line1);

      if (summary.compactLine2) {
        const line2 = document.createElement("span");
        line2.style.cssText = MICRO_BASE_CSS + toneCss;
        line2.textContent = summary.compactLine2;
        host.appendChild(line2);
      }

      el.setAttribute("data-warera-market-enhanced", "1");
      el.appendChild(host);
      this.mountedHosts.push(host);
    }
  }
}
