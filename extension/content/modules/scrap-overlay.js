// Modul 7: Ausruestungs-Schrottwert & Markt-Referenzpreis (in BTC) ausschliesslich im eigenen Inventar (/user/<id>/inventory).
// Alle Werte stammen aus GET /api/craft (warera.unikhorne.dev). Keine Interaktion mit dem Equipment-Markt (/market/equipments).

import { callBackground } from "../bridge.js";
import { pruneDisconnected } from "../styles.js";
import { DOM_SELECTORS, normalizeItemKey } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";
import { classifyRarityFromRgb } from "./case-odds-overlay.js";

const SCRAP_BADGE_BASE =
  "display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;width:100%;max-width:100%;box-sizing:border-box;padding:2px 3px;margin-top:2px;border-radius:4px;font-size:9px;line-height:1.15;font-weight:700;letter-spacing:-0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.35);color:#cbd5e1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";

const TIER_TO_RARITY = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];
const WEAPON_TO_RARITY = {
  knife: "common",
  gun: "uncommon",
  rifle: "rare",
  sniper: "epic",
  tank: "legendary",
  jet: "mythic"
};

const CONSUMABLE_KEYS = new Set([
  "cocain",
  "cocaine",
  "pill",
  "steak",
  "bread",
  "cookedfish",
  "fish",
  "lightammo",
  "ammo",
  "heavyammo",
  "case",
  "case1",
  "case2",
  "scraps",
  "scrap"
]);

function extractCandidates(itemCode, srcHint = "") {
  const candidates = [];
  const code = normalizeItemKey(itemCode);
  if (code) candidates.push(code);

  if (srcHint) {
    const fileMatch = String(srcHint).match(/\/([^/?#]+?)(?:\.[a-z0-9]+)?(?:[?#].*)?$/i);
    if (fileMatch) {
      const base = normalizeItemKey(fileMatch[1]);
      if (base && !candidates.includes(base)) candidates.push(base);
    }
  }
  return candidates;
}

/**
 * Bestimmt den Schrottwert-Eintrag ausschliesslich fuer echte Ausruestung
 * anhand des Item-Codes (alt/data-gear-code), der Bildquelle (src-Dateiname)
 * oder fuer Saison-Skins (/images/skins/) ueber `fallbackRarity`.
 * Verbrauchsgueter (Pille, Essen, Munition, Kisten) liefern immer null.
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveScrapFloor(itemCode, floors = {}, srcHint = "", fallbackRarity = null) {
  if (!floors) return null;
  const candidates = extractCandidates(itemCode, srcHint);
  if (candidates.some((k) => CONSUMABLE_KEYS.has(k))) return null;

  for (const key of candidates) {
    if (floors[key]) return floors[key];
    if (WEAPON_TO_RARITY[key] && floors[WEAPON_TO_RARITY[key]]) {
      return floors[WEAPON_TO_RARITY[key]];
    }
    const wMatch = key.match(/(?:^|_)(knife|gun|rifle|sniper|tank|jet)$/);
    if (wMatch && floors[WEAPON_TO_RARITY[wMatch[1]]]) {
      return floors[WEAPON_TO_RARITY[wMatch[1]]];
    }
    const aMatch = key.match(/(?:^|_)(?:helmet|chest|pants|gloves|boots)([1-6])$/);
    if (aMatch) {
      const rarity = TIER_TO_RARITY[Number(aMatch[1]) - 1];
      if (rarity && floors[rarity]) return floors[rarity];
    }
  }

  // Saison-Skins (/images/skins/..., z. B. Rentier-Sniper, Halloween-Kuerbis-Helm):
  // ueber die erkannte Seltenheitsfarbe der Inventar-Kachel aufloesen.
  if (fallbackRarity && floors[fallbackRarity] && /\/images\/skins\//i.test(String(srcHint || ""))) {
    return floors[fallbackRarity];
  }

  return null;
}

/**
 * Sucht den passenden Markt-/Referenzpreis-Eintrag aus `/api/craft` (`craftData.items`)
 * fuer ein Inventar-Ausruestungsstueck (bevorzugt exakter Item-Code, sonst Seltenheit).
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveInventoryMarketEntry(itemCode, craftItems = {}, srcHint = "", fallbackRarity = null) {
  if (!craftItems || typeof craftItems !== "object") return null;
  const candidates = extractCandidates(itemCode, srcHint);
  if (candidates.some((k) => CONSUMABLE_KEYS.has(k))) return null;

  for (const key of candidates) {
    if (craftItems[key]) return craftItems[key];
    const wMatch = key.match(/(?:^|_)(knife|gun|rifle|sniper|tank|jet)$/);
    if (wMatch && craftItems[wMatch[1]]) return craftItems[wMatch[1]];
    const aMatch = key.match(/(?:^|_)(helmet|chest|pants|gloves|boots)([1-6])$/);
    if (aMatch) {
      const exact = `${aMatch[1]}${aMatch[2]}`;
      if (craftItems[exact]) return craftItems[exact];
      const rarity = TIER_TO_RARITY[Number(aMatch[2]) - 1];
      if (rarity && craftItems[rarity]) return craftItems[rarity];
    }
    if (WEAPON_TO_RARITY[key] && craftItems[WEAPON_TO_RARITY[key]]) {
      return craftItems[WEAPON_TO_RARITY[key]];
    }
  }

  if (fallbackRarity && craftItems[fallbackRarity]) {
    return craftItems[fallbackRarity];
  }
  return null;
}

function parseRgbCss(cssColor) {
  const m = String(cssColor || "").match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/i);
  if (!m) return null;
  if (m[4] != null && Number(m[4]) === 0) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/**
 * Liest die Seltenheitsfarbe (z. B. Lila=epic, Blau=rare, Gruen=uncommon, Rot=mythic)
 * aus der Haltbarkeits-/Seltenheitsleiste einer Inventar-Kachel fuer Saison-Skins.
 */
function detectTileRarityFromDom(card) {
  if (!card || typeof getComputedStyle !== "function") return null;
  const nodes = [card, ...(card.querySelectorAll ? card.querySelectorAll("*") : [])];
  for (const node of nodes) {
    if (node.hasAttribute?.("data-warera-overlay-id")) continue;
    const cs = getComputedStyle(node);
    for (const prop of [cs.backgroundColor, cs.borderColor]) {
      const rgb = parseRgbCss(prop);
      if (!rgb) continue;
      // Dunkle Karten-Hintergruende ueberspringen
      if (rgb[0] < 55 && rgb[1] < 55 && rgb[2] < 55) continue;
      const r = classifyRarityFromRgb(rgb[0], rgb[1], rgb[2]);
      if (r && r !== "common") return r;
    }
  }
  // Zweiter Durchgang erlaubt auch Common (graue Leiste), wenn keine farbige gefunden wurde
  for (const node of nodes) {
    if (node.hasAttribute?.("data-warera-overlay-id")) continue;
    const txt = (node.textContent || "").trim();
    if (!/^\d{1,3}%$/.test(txt)) continue;
    const cs = getComputedStyle(node);
    const rgb = parseRgbCss(cs.backgroundColor);
    if (rgb && !(rgb[0] < 45 && rgb[1] < 45 && rgb[2] < 45)) {
      const r = classifyRarityFromRgb(rgb[0], rgb[1], rgb[2]);
      if (r) return r;
    }
  }
  return null;
}

function formatCompactBtc(val) {
  return val >= 100 ? Math.round(val).toString() : val.toFixed(2);
}

/**
 * Formatiert Inventar-Schrottwert und (falls vorhanden) den aktuellen Markt-/Referenzpreis in BTC.
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatScrapBadge(floorEntry, marketEntry = null) {
  if (!floorEntry || floorEntry.floor_btc == null) return null;
  const scrapBtc = Number(floorEntry.floor_btc);
  const yieldN = Number(floorEntry.dismantle_yield || 0);
  const compactVal = formatCompactBtc(scrapBtc);

  const rawMarket = marketEntry ? Number(marketEntry.sell_price ?? marketEntry.market_price ?? 0) : 0;
  const marketPrice = Number.isFinite(rawMarket) && rawMarket > 0 ? rawMarket : null;
  const marketCompactText = marketPrice != null ? `🏷 ${formatCompactBtc(marketPrice)}` : null;
  const recommendSell = marketPrice != null && marketPrice > scrapBtc + 0.01;

  const baseTip = `${tr("Zerlegewert", "Scrap value", "قيمة التفكيك")} (${floorEntry.label || floorEntry.rarity}): ${scrapBtc.toFixed(2)} BTC (${yieldN} Scraps)`;
  const marketTip =
    marketPrice != null
      ? ` · ${tr("Markt", "Market", "السوق")}: ~${marketPrice.toFixed(2)} BTC (${
          recommendSell
            ? tr("Verkaufen lohnt sich", "Sell beats scrap", "البيع أفضل من التفكيك")
            : tr("Zerlegen lohnt sich", "Scrap beats sell", "التفكيك أفضل من البيع")
        })`
      : "";

  return {
    badgeText: `${tr("Schrott", "Scrap", "الخردة")} ${scrapBtc.toFixed(2)} BTC`,
    compactText: `♻ ${compactVal}`,
    marketPrice,
    marketCompactText,
    recommendSell,
    tooltip: `${baseTip}${marketTip}`
  };
}

export class ScrapOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this._cachedCraft = null;
    this._cachedAt = 0;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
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
    // Strikt nur im eigenen Inventar, niemals auf dem Equipment-Markt.
    if (!/\/inventory(?:\/|$)/i.test(location.pathname || "")) return;

    pruneDisconnected(this.mountedHosts);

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
    const craftItems = craftData?.items || {};
    const isDemo = craftData?.source === "demo";
    const imgs = document.querySelectorAll(
      'img[src*="/images/itemsv2/"][alt], img[src*="/images/skins/"][alt], img[src*="/images/items/"][alt], [data-gear-code]'
    );

    for (let i = 0; i < imgs.length; i += 1) {
      const rawEl = imgs[i];
      if (rawEl.hasAttribute("data-warera-scrap-skip")) continue;
      if (rawEl.closest?.(DOM_SELECTORS.craftDialog)) continue;

      const isImg = rawEl.tagName === "IMG";
      const code = isImg ? rawEl.getAttribute("alt") : rawEl.getAttribute("data-gear-code");
      const srcHint = isImg ? rawEl.getAttribute("src") || "" : "";
      const card = isImg ? rawEl.parentElement?.parentElement || rawEl.parentElement : rawEl;
      if (!card || card.hasAttribute("data-warera-scrap-enhanced")) continue;

      let floorEntry = resolveScrapFloor(code, floors, srcHint);
      let skinRarity = null;
      if (!floorEntry && /\/images\/skins\//i.test(srcHint)) {
        skinRarity = detectTileRarityFromDom(card);
        floorEntry = resolveScrapFloor(code, floors, srcHint, skinRarity);
      }
      if (!floorEntry) {
        rawEl.setAttribute("data-warera-scrap-skip", "1");
        continue;
      }

      const marketEntry = resolveInventoryMarketEntry(code, craftItems, srcHint, skinRarity || floorEntry.rarity);
      const badge = formatScrapBadge(floorEntry, marketEntry);
      if (!badge) continue;

      const el = document.createElement("div");
      el.setAttribute("data-warera-overlay-id", `scrap-${normalizeItemKey(code) || floorEntry.rarity}`);
      el.style.cssText = SCRAP_BADGE_BASE;
      el.title = `${isDemo ? "[DEMO] " : ""}${badge.tooltip}`;

      const line1 = document.createElement("span");
      line1.textContent = isDemo ? `DEMO ${badge.compactText}` : badge.compactText;
      el.appendChild(line1);

      if (badge.marketCompactText) {
        const line2 = document.createElement("span");
        line2.style.cssText = badge.recommendSell ? "color:#6ee7b7;" : "color:#94a3b8;font-weight:600;";
        line2.textContent = badge.marketCompactText;
        el.appendChild(line2);
      }

      card.setAttribute("data-warera-scrap-enhanced", "1");
      card.appendChild(el);
      this.mountedHosts.push(el);
    }
  }
}
