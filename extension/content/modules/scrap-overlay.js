// Modul 7: Ausruestungs-Schrottwert (in BTC) & SNIPE-Highlight auf /market/equipments
// - Im Inventar (/user/<id>/inventory): ultrakompaktes Micro-Badge ("♻ 41.15") fuer 54px-Kacheln.
// - Auf /market & /market/equipments:
//   - Eigene Angebote ("Deine" / "Yours") werden uebersprungen.
//   - Angebote unter dem Schrottwert (mind. 3% ROI) bekommen ein gruenes "SNIPE +X.XX (+Y%)"-Badge
//     und einen gruenen Rahmen an der Angebotskarte.

import { callBackground } from "../bridge.js";
import { pruneDisconnected } from "../styles.js";
import { DOM_SELECTORS, normalizeItemKey } from "../../shared/selectors.js";

const SCRAP_BADGE_BASE =
  "display:inline-flex;align-items:center;justify-content:center;width:100%;max-width:100%;box-sizing:border-box;padding:1px 4px;margin-top:2px;border-radius:4px;font-size:9.5px;line-height:1.15;font-weight:700;letter-spacing:-0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.35);color:#cbd5e1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
const SCRAP_BADGE_POS =
  "color:#6ee7b7;border-color:rgba(16,185,129,0.6);background:rgba(6,78,59,0.88);";

export const DEFAULT_SNIPE_MIN_ROI_PCT = 3;

const TIER_TO_RARITY = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];
const WEAPON_TO_RARITY = {
  knife: "common",
  gun: "uncommon",
  rifle: "rare",
  sniper: "epic",
  tank: "legendary",
  jet: "mythic"
};

/**
 * Bestimmt den Schrottwert-Eintrag fuer einen Equipment-Code (z.B. "helmet3", "rifle")
 * aus der floors-Map von /api/craft. Exportiert fuer direkte Unit-Tests.
 */
export function resolveScrapFloor(itemCode, floors = {}) {
  const code = normalizeItemKey(itemCode);
  if (!code || !floors) return null;
  if (floors[code]) return floors[code];

  if (WEAPON_TO_RARITY[code] && floors[WEAPON_TO_RARITY[code]]) {
    return floors[WEAPON_TO_RARITY[code]];
  }

  // Event-/Saison-Skins (z.B. "sniper_xmas", "xmas_sniper", "halloween_helmet5")
  for (const [weaponKey, rarity] of Object.entries(WEAPON_TO_RARITY)) {
    if (code.includes(weaponKey) && floors[rarity]) {
      return floors[rarity];
    }
  }

  const armorMatch = code.match(/(?:helmet|chest|pants|gloves|boots)(\d)/);
  if (armorMatch) {
    const tierIdx = Number(armorMatch[1]) - 1;
    const rarity = TIER_TO_RARITY[tierIdx];
    if (rarity && floors[rarity]) return floors[rarity];
  }

  return null;
}

/**
 * Parst den Angebotspreis aus dem Text einer Equipment-Markt-Karte
 * (z.B. "1.531 inkl. Steuer", "21.40 incl. tax", "38.5 BTC").
 * Exportiert fuer direkte Unit-Tests.
 */
export function parseEquipmentOfferPrice(text) {
  const clean = String(text || "").replace(/\s+/g, " ");
  const m = clean.match(/(\d+(?:[.,]\d{1,3})?)\s*(?:inkl\.|incl\.|tax|steuer|btc)/i);
  if (!m) return null;
  const num = Number(m[1].replace(",", "."));
  return Number.isFinite(num) && num > 0 ? num : null;
}

/**
 * Formatiert Schrottwert in BTC + SNIPE-Bewertung (mind. minRoiPct ueber Kaufpreis).
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatScrapBadge(floorEntry, listedPrice = null, minRoiPct = DEFAULT_SNIPE_MIN_ROI_PCT) {
  if (!floorEntry || floorEntry.floor_btc == null) return null;
  const scrapBtc = Number(floorEntry.floor_btc);
  const yieldN = Number(floorEntry.dismantle_yield || 0);
  const compactVal = scrapBtc >= 100 ? Math.round(scrapBtc).toString() : scrapBtc.toFixed(2);

  if (listedPrice != null && Number.isFinite(listedPrice) && listedPrice > 0) {
    const flip = scrapBtc - listedPrice;
    const roiPct = (flip / listedPrice) * 100;
    const isSnipe = flip > 0 && roiPct >= minRoiPct;
    const isFlip = flip > 0;
    return {
      isFlip,
      isSnipe,
      roiPct,
      badgeText: isSnipe
        ? `SNIPE +${flip.toFixed(2)} (+${Math.round(roiPct)}%)`
        : isFlip
          ? `Scrap +${flip.toFixed(2)} BTC`
          : `Schrott ${scrapBtc.toFixed(2)} BTC`,
      compactText: isSnipe
        ? `SNIPE +${flip.toFixed(1)}`
        : isFlip
          ? `+${flip.toFixed(1)}`
          : `♻ ${compactVal}`,
      tooltip: `Zerlegewert: ${scrapBtc.toFixed(2)} BTC (${yieldN} Scraps) vs. Preis ${listedPrice.toFixed(2)} BTC (${roiPct >= 0 ? "+" : ""}${roiPct.toFixed(1)}% ROI)`
    };
  }

  return {
    isFlip: false,
    isSnipe: false,
    roiPct: null,
    badgeText: `Schrott ${scrapBtc.toFixed(2)} BTC`,
    compactText: `♻ ${compactVal}`,
    tooltip: `Zerlegewert (${floorEntry.label || floorEntry.rarity}): ${scrapBtc.toFixed(2)} BTC (${yieldN} Scraps)`
  };
}

function isOwnOfferCard(card) {
  const text = (card?.textContent || "").replace(/\s+/g, " ");
  return /(?:^|\s)(?:Deine|Yours)(?:\s|$)/i.test(text);
}

/**
 * Klettert bei Equipment-Angeboten auf /market bis zur vollstaendigen Angebotskarte
 * (die den Preis "inkl. Steuer" oder "incl. tax" enthaelt).
 */
function findOfferCardContainer(rawEl, isMarketPage) {
  const isImg = rawEl.tagName === "IMG";
  const baseCard = isImg ? rawEl.parentElement?.parentElement || rawEl.parentElement : rawEl;
  if (!isMarketPage || !baseCard) return baseCard;

  let cur = baseCard;
  for (let i = 0; i < 4 && cur; i += 1) {
    const t = cur.textContent || "";
    if (/inkl\.|incl\.|steuer|tax|deine|yours/i.test(t)) {
      const r = cur.getBoundingClientRect();
      if (r.width > 0 && r.width <= 600 && r.height <= 280) {
        return cur;
      }
    }
    cur = cur.parentElement;
  }
  return baseCard;
}

export class ScrapOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    /** @type {Array<{ el: HTMLElement, outline: string, boxShadow: string }>} */
    this.highlightedCards = [];
    this._cachedCraft = null;
    this._cachedAt = 0;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
    for (const h of this.highlightedCards) {
      if (h.el?.isConnected) {
        h.el.style.outline = h.outline;
        h.el.style.boxShadow = h.boxShadow;
      }
    }
    this.highlightedCards = [];
    this._cachedCraft = null;
    this._cachedAt = 0;
    document
      .querySelectorAll("[data-warera-scrap-enhanced], [data-warera-scrap-skip]")
      .forEach((el) => {
        el.removeAttribute("data-warera-scrap-enhanced");
        el.removeAttribute("data-warera-scrap-skip");
      });
  }

  async render() {
    pruneDisconnected(this.mountedHosts);
    for (let i = this.highlightedCards.length - 1; i >= 0; i -= 1) {
      if (!this.highlightedCards[i].el?.isConnected) this.highlightedCards.splice(i, 1);
    }

    let craftData = this._cachedCraft;
    if (!craftData || Date.now() - this._cachedAt > 60_000) {
      try {
        craftData = await callBackground({ type: "GET_CRAFT" });
        this._cachedCraft = craftData;
        this._cachedAt = Date.now();
      } catch (err) {
        console.warn("[Khorneflake] Scrap-Floor Fehler:", err);
        return;
      }
    }

    const floors = craftData?.floors || {};
    const isMarketPage = /^\/market/i.test(location.pathname);
    const imgs = document.querySelectorAll('img[src*="/images/itemsv2/"][alt], [data-gear-code]');

    for (let i = 0; i < imgs.length; i += 1) {
      const rawEl = imgs[i];
      if (rawEl.hasAttribute("data-warera-scrap-skip")) continue;

      const isImg = rawEl.tagName === "IMG";
      const code = isImg ? rawEl.getAttribute("alt") : rawEl.getAttribute("data-gear-code");
      const floorEntry = resolveScrapFloor(code, floors);
      if (!floorEntry) {
        rawEl.setAttribute("data-warera-scrap-skip", "1");
        continue;
      }

      if (rawEl.closest?.(DOM_SELECTORS.craftDialog)) continue;

      if (isImg && isMarketPage) {
        const w = rawEl.clientWidth || rawEl.width;
        if (w > 0 && w < 24) {
          rawEl.setAttribute("data-warera-scrap-skip", "1");
          continue;
        }
      }

      const card = findOfferCardContainer(rawEl, isMarketPage);
      if (!card || card.hasAttribute("data-warera-scrap-enhanced")) continue;

      // Eigene Angebote auf dem Markt nicht taggen (wie bei warera-plus)
      if (isMarketPage && isOwnOfferCard(card)) {
        card.setAttribute("data-warera-scrap-enhanced", "1");
        continue;
      }

      const listedPrice = isMarketPage ? parseEquipmentOfferPrice(card.textContent || "") : null;
      const badge = formatScrapBadge(floorEntry, listedPrice);
      if (!badge) continue;

      const el = document.createElement("span");
      el.setAttribute("data-warera-overlay-id", `scrap-${normalizeItemKey(code)}`);
      el.style.cssText = badge.isSnipe || badge.isFlip ? SCRAP_BADGE_BASE + SCRAP_BADGE_POS : SCRAP_BADGE_BASE;
      el.textContent = isMarketPage && badge.isSnipe ? badge.badgeText : badge.compactText;
      el.title = badge.tooltip;

      if (isMarketPage && badge.isSnipe) {
        this.highlightedCards.push({
          el: card,
          outline: card.style.outline,
          boxShadow: card.style.boxShadow
        });
        card.style.outline = "2px solid rgba(16, 185, 129, 0.85)";
        card.style.boxShadow = "0 0 12px rgba(16, 185, 129, 0.28)";
      }

      card.setAttribute("data-warera-scrap-enhanced", "1");
      card.appendChild(el);
      this.mountedHosts.push(el);
    }
  }
}
