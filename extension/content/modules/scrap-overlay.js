// Modul 7: Ausruestungs-Schrottwert (in BTC) ausschliesslich im eigenen Inventar (/user/<id>/inventory).
// Seit #321 dazu der erwartete Verkaufserloes aus der Wurfkurve von /api/craft und
// das Urteil Verkaufen oder Zerlegen nach derselben Regel wie /market (craft-panel.jsx).
// Ein Urteil gibt es nur bei 100 % Haltbarkeit, weil die Kurve keinen Zustand kennt
// (Entscheidung warera-tools#325). Nur lesen, keine Interaktion mit dem Equipment-Markt.

import { callBackground } from "../bridge.js";
import { pruneDisconnected } from "../styles.js";
import { DOM_SELECTORS, normalizeItemKey } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

const SCRAP_BADGE_BASE =
  "display:inline-flex;align-items:center;justify-content:center;width:100%;max-width:100%;box-sizing:border-box;padding:1px 4px;margin-top:2px;border-radius:4px;font-size:9.5px;line-height:1.15;font-weight:700;letter-spacing:-0.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.35);color:#cbd5e1;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";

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
 * Bestimmt den Schrottwert-Eintrag ausschliesslich fuer echte Ausruestung
 * anhand des Item-Codes (alt/data-gear-code) oder der Bildquelle (src-Dateiname).
 * Verbrauchsgueter (Pille, Essen, Munition, Kisten) liefern immer null.
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveScrapFloor(itemCode, floors = {}, srcHint = "") {
  if (!floors) return null;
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

  for (const key of candidates) {
    if (floors[key]) return floors[key];
    if (WEAPON_TO_RARITY[key] && floors[WEAPON_TO_RARITY[key]]) {
      return floors[WEAPON_TO_RARITY[key]];
    }
    const wMatch = key.match(/(knife|gun|rifle|sniper|tank|jet)$/);
    if (wMatch && floors[WEAPON_TO_RARITY[wMatch[1]]]) {
      return floors[WEAPON_TO_RARITY[wMatch[1]]];
    }
    const aMatch = key.match(/(?:^|_)(?:helmet|chest|pants|gloves|boots)([1-6])$/);
    if (aMatch) {
      const rarity = TIER_TO_RARITY[Number(aMatch[1]) - 1];
      if (rarity && floors[rarity]) return floors[rarity];
    }
  }

  return null;
}

/**
 * Formatiert den reinen Inventar-Schrottwert in BTC.
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatScrapBadge(floorEntry) {
  if (!floorEntry || floorEntry.floor_btc == null) return null;
  const scrapBtc = Number(floorEntry.floor_btc);
  const yieldN = Number(floorEntry.dismantle_yield || 0);
  const compactVal = scrapBtc >= 100 ? Math.round(scrapBtc).toString() : scrapBtc.toFixed(2);

  return {
    badgeText: `${tr("Schrott", "Scrap", "الخردة")} ${scrapBtc.toFixed(2)} BTC`,
    compactText: `♻ ${compactVal}`,
    tooltip: `${tr("Zerlegewert", "Scrap value", "قيمة التفكيك")} (${floorEntry.label || floorEntry.rarity}): ${scrapBtc.toFixed(2)} BTC (${yieldN} Scraps)`
  };
}

const WEAPON_CODES = ["knife", "gun", "rifle", "sniper", "tank", "jet"];

/**
 * Code der Wurfkurve (/api/craft curves) zu einer Inventarkarte, etwa "rifle"
 * oder "chest4". Skins ohne erkennbare Stufe (pumpkinHead) liefern null.
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveGearCode(itemCode, srcHint = "") {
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
  for (const key of candidates) {
    if (WEAPON_CODES.includes(key)) return key;
    const wMatch = key.match(/(knife|gun|rifle|sniper|tank|jet)$/);
    if (wMatch) return wMatch[1];
    const aMatch = key.match(/(?:^|_)(helmet|chest|pants|gloves|boots)([1-6])$/);
    if (aMatch) return `${aMatch[1]}${aMatch[2]}`;
  }
  return null;
}

/**
 * Liest die Wuerfe einer Inventarkarte aus ihrem Text, etwa "73|14%|100%"
 * (Waffe: Attack, Crit Chance, Haltbarkeit) oder "23|40%" (Ruestung: Wert,
 * Haltbarkeit). Die letzte Zahl ist die Haltbarkeit, wenn mehr als ein Wert
 * dasteht. Exportiert fuer direkte Unit-Tests.
 */
export function parseCardRolls(text, isWeapon) {
  const nums = String(text || "")
    .split(/\n|\|/)
    .map((t) => t.trim())
    .filter((t) => /^\d+(?:[.,]\d+)?%?$/.test(t))
    .map((t) => Number(t.replace("%", "").replace(",", ".")));
  const need = isWeapon ? 3 : 2;
  if (nums.length < need) return null;
  const [stat, second, third] = nums;
  if (isWeapon) return { stat: Math.round(stat), crit: Math.round(second), durability: third };
  return { stat: Math.round(stat), crit: null, durability: second };
}

/**
 * Verkaufen oder Zerlegen fuer ein Stueck, nach der Regel von /market:
 * Preis = Kurvenpreis des Wurfs mal Critfaktor, verkaufen wenn Preis >= Zerlegewert.
 * Unter 100 % Haltbarkeit kein Urteil (warera-tools#325).
 * Exportiert fuer direkte Unit-Tests.
 */
export function sellOrScrap(rolls, curve, floorEntry) {
  const floor = floorEntry && floorEntry.floor_btc != null ? Number(floorEntry.floor_btc) : null;
  if (!rolls || !curve || floor == null) return null;
  const base = curve.prices?.[rolls.stat];
  if (base == null) return null;
  const factor = rolls.crit != null && curve.crit ? curve.crit[rolls.crit] ?? 1 : 1;
  const price = base * factor;
  const full = rolls.durability >= 100;
  return {
    price,
    floor,
    verdict: full ? (price >= floor ? "sell" : "scrap") : null,
    durability: rolls.durability
  };
}

/**
 * Text des Badges mit Urteil. Zwei Zeilen, weil die Karte 48 px breit ist.
 * Exportiert fuer direkte Unit-Tests.
 */
function compactBtc(v) {
  if (v >= 100) return String(Math.round(v));
  if (v >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

export function formatVerdictBadge(result) {
  if (!result) return null;
  const sale = result.price.toFixed(2);
  const scrap = result.floor.toFixed(2);
  const saleShort = compactBtc(result.price);
  const scrapShort = compactBtc(result.floor);
  if (result.verdict === "sell") {
    return {
      line1: tr("Verkauf", "Sell", "بيع"),
      line2: saleShort,
      tone: "sell",
      tooltip: tr(
        `Verkaufen bringt ${sale} BTC, Zerlegen nur ${scrap} BTC.`,
        `Selling brings ${sale} BTC, scrapping only ${scrap} BTC.`,
        `البيع يجلب ${sale} BTC، والتفكيك ${scrap} BTC فقط.`
      )
    };
  }
  if (result.verdict === "scrap") {
    return {
      line1: tr("Schrott", "Scrap", "تفكيك"),
      line2: `♻ ${scrapShort}`,
      tone: "scrap",
      tooltip: tr(
        `Zerlegen bringt ${scrap} BTC, Verkaufen nur ${sale} BTC.`,
        `Scrapping brings ${scrap} BTC, selling only ${sale} BTC.`,
        `التفكيك يجلب ${scrap} BTC، والبيع ${sale} BTC فقط.`
      )
    };
  }
  return {
    line1: `♻ ${scrapShort}`,
    line2: `${tr("neu", "new", "جديد")} ${saleShort}`,
    tone: "worn",
    tooltip: tr(
      `Zerlegewert ${scrap} BTC. ${sale} BTC ist der Preis für ein neues Stück. Bei ${result.durability} % Haltbarkeit gibt es kein Urteil.`,
      `Scrap value ${scrap} BTC. ${sale} BTC is the price for a new item. No verdict at ${result.durability}% durability.`,
      `قيمة التفكيك ${scrap} BTC. ${sale} BTC هو سعر قطعة جديدة. لا حكم عند متانة ${result.durability}%.`
    )
  };
}

const TONE_STYLE = {
  sell: "border-color:rgba(74,222,128,0.7);color:#86efac;",
  scrap: "border-color:rgba(251,191,36,0.7);color:#fcd34d;",
  worn: ""
};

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
      const floorEntry = resolveScrapFloor(code, floors, srcHint);
      if (!floorEntry) {
        rawEl.setAttribute("data-warera-scrap-skip", "1");
        continue;
      }

      const card = isImg ? rawEl.parentElement?.parentElement || rawEl.parentElement : rawEl;
      if (!card || card.hasAttribute("data-warera-scrap-enhanced")) continue;

      const badge = formatScrapBadge(floorEntry);
      if (!badge) continue;

      const gearCode = resolveGearCode(code, srcHint);
      const curve = gearCode ? craftData?.curves?.[gearCode] : null;
      const rolls = curve ? parseCardRolls(card.innerText, WEAPON_CODES.includes(gearCode)) : null;
      const verdict = formatVerdictBadge(sellOrScrap(rolls, curve, floorEntry));
      const prefix = isDemo ? "[DEMO] " : "";

      const el = document.createElement("span");
      el.setAttribute("data-warera-overlay-id", `scrap-${normalizeItemKey(code)}`);
      if (verdict) {
        el.style.cssText = `${SCRAP_BADGE_BASE}flex-direction:column;white-space:normal;font-size:8.5px;padding:1px 2px;${TONE_STYLE[verdict.tone]}`;
        const l1 = document.createElement("span");
        l1.style.cssText = "max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";
        l1.textContent = isDemo ? `DEMO ${verdict.line1}` : verdict.line1;
        const l2 = document.createElement("span");
        l2.style.cssText = "max-width:100%;overflow:hidden;text-overflow:ellipsis;font-weight:600;opacity:0.9;white-space:nowrap;";
        l2.textContent = verdict.line2;
        el.append(l1, l2);
        el.title = `${prefix}${verdict.tooltip}`;
      } else {
        el.style.cssText = SCRAP_BADGE_BASE;
        el.textContent = isDemo ? `DEMO ${badge.compactText}` : badge.compactText;
        el.title = `${prefix}${badge.tooltip}`;
      }

      card.setAttribute("data-warera-scrap-enhanced", "1");
      card.appendChild(el);
      this.mountedHosts.push(el);
    }
  }
}
