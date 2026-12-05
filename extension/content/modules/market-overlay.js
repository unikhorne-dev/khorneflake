// Modul 5: Markt- & Case-Valuation-Overlay
// - Filtert kleine Inventar-Mini-Icons (< 30px) in der oberen Leiste von /market heraus.
// - Nutzt in den 54px-HANDEL-Kacheln ultrakompakte Micro-Badges (wie im Inventar & Craft-Modal):
//   - Rohstoffe: "+1.2%" / "-4.4%" (7d-Trend im Tooltip)
//   - Cases: "Verk. 21.3" (Wert zu Verkaufspreisen), "-31%" (dieser Wert gegen den
//     Preis) und "♻ 17.8" (Zerlegewert), warera-tools#327. Der Prozentwert steht
//     immer direkt unter der Zahl, auf die er sich bezieht.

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
 * Liest den aktuell im Spiel angezeigten Kistenpreis direkt aus der Markt-Kachel (z.B. "32.49" oder "32,49"),
 * indem Blatt-Textknoten getrennt gelesen werden (so wird "<span>32.49</span><span>2</span>" nie zu "32.492").
 */
export function extractTileCasePrice(tileEl) {
  const readFromNode = (root) => {
    if (!root) return null;
    const tokens = [];
    const walk = (node) => {
      if (!node) return;
      if (node.nodeType === 1) {
        if (node.hasAttribute?.("data-warera-overlay-id")) return;
        for (const c of node.childNodes || []) walk(c);
      } else if (node.nodeType === 3) {
        const parts = String(node.nodeValue || "").trim().split(/\s+/);
        for (const p of parts) {
          if (p) tokens.push(p);
        }
      }
    };
    if (root.childNodes && root.childNodes.length > 0) {
      walk(root);
    } else if (root.textContent) {
      tokens.push(...String(root.textContent).trim().split(/\s+/));
    }
    for (const tok of tokens) {
      const m = tok.match(/^(\d{1,4}[.,]\d{1,3})$/);
      if (!m) continue;
      const val = Number(m[1].replace(",", "."));
      if (Number.isFinite(val) && val > 0) return val;
    }
    return null;
  };

  const direct = readFromNode(tileEl);
  if (direct != null) return direct;

  // Falls tileEl nur den Bild-Wrapper umfasst, eine Ebene hoeher pruefen (nur wenn genau 1 Item-Bild darin liegt)
  const parent = tileEl?.parentElement;
  if (parent && typeof parent.querySelectorAll === "function") {
    const imgs = parent.querySelectorAll('img[src*="/images/itemsv2/"]');
    if (imgs.length <= 1) {
      return readFromNode(parent);
    }
  }
  return null;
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
    // fair_value_ev ist der Zerlegewert, sale_value_ev der Wert zu
    // Verkaufspreisen (warera-tools#327). Fehlt der zweite (aelterer Stand der
    // API), steht nur der Zerlegewert da.
    const scrap = Number(item.fair_value_ev);
    const sale =
      item.sale_value_ev != null && Number.isFinite(Number(item.sale_value_ev)) ? Number(item.sale_value_ev) : null;
    const best = sale ?? scrap;
    const diffPct = price > 0 ? ((best - price) / price) * 100 : 0;
    const isGoodDeal = best >= price;
    const sign = diffPct >= 0 ? "+" : "";
    const short = (v) => (v >= 100 ? Math.round(v).toString() : v.toFixed(1));
    const pctShort = `${sign}${Math.round(diffPct)}%`;
    const pctLong = `${sign}${diffPct.toFixed(1)}% ${tr("zum Preis", "vs. price")}`;
    const scrapText = `${tr("Zerlegewert", "Scrap value")} ${scrap.toFixed(2)} BTC`;
    if (sale == null) {
      return {
        isCase: true,
        isGoodDeal,
        badgeText: `${scrapText} (${pctLong})`,
        compactLine1: `♻ ${short(scrap)}`,
        compactLine2: pctShort,
        compactLine3: null,
        metaText: tr("Zerlegewert: jeder Drop wird zerlegt.", "Scrap value: every drop is dismantled.")
      };
    }
    return {
      isCase: true,
      isGoodDeal,
      badgeText: `${scrapText} · ${tr("zu Verkaufspreisen", "at sale prices")} ${sale.toFixed(2)} BTC (${pctLong})`,
      compactLine1: `${tr("Verk.", "Sell")} ${short(sale)}`,
      compactLine2: pctShort,
      compactLine3: `♻ ${short(scrap)}`,
      metaText: tr(
        "Zerlegewert: jeder Drop wird zerlegt. Zu Verkaufspreisen: jeder Drop mit dem höheren Wert aus Verkauf und Zerlegen.",
        "Scrap value: every drop is dismantled. At sale prices: every drop at the higher of selling and dismantling."
      )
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
    metaText: `Ø7d ${avg.toFixed(2)} · ${tr("Aktuell", "Now", "الحالي")} ${price.toFixed(2)}`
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

      // Zeile 2 traegt die Farbe (Preisvergleich zur Zahl darueber), Zeile 3 bleibt neutral.
      if (summary.compactLine2) {
        const line2 = document.createElement("span");
        line2.style.cssText = MICRO_BASE_CSS + toneCss;
        line2.textContent = summary.compactLine2;
        host.appendChild(line2);
      }
      if (summary.compactLine3) {
        const line3 = document.createElement("span");
        line3.style.cssText = MICRO_BASE_CSS;
        line3.textContent = summary.compactLine3;
        host.appendChild(line3);
      }

      el.setAttribute("data-warera-market-enhanced", "1");
      el.appendChild(host);
      this.mountedHosts.push(host);
    }
  }
}
