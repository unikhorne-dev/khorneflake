// Modul 7: Ausruestungs-Schrottwert (in BTC) ausschliesslich im eigenen Inventar (/user/<id>/inventory).
// Seit #321 dazu der erwartete Verkaufserloes aus der Wurfkurve von /api/craft und
// das Urteil Verkaufen oder Zerlegen nach derselben Regel wie /market (craft-panel.jsx).
// Ein Urteil gibt es nur bei 100 % Haltbarkeit, weil die Kurve keinen Zustand kennt
// (Entscheidung warera-tools#325). Nur lesen, keine Interaktion mit dem Equipment-Markt.

import { callBackground } from "../bridge.js";
import { pruneDisconnected } from "../styles.js";
import {
  DOM_SELECTORS,
  SKIN_IMG_SELECTOR,
  isSkinSrc,
  normalizeItemKey,
  skinSlotFromKey
} from "../../shared/selectors.js";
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
const WEAPON_CODES = ["knife", "gun", "rifle", "sniper", "tank", "jet"];

const SCRAP_NON_EQUIPMENT_KEYS = new Set([
  "cocain",
  "coca",
  "steak",
  "bread",
  "cooked_fish",
  "cookedfish",
  "fish",
  "livestock",
  "grain",
  "ammo",
  "light_ammo",
  "lightammo",
  "heavy_ammo",
  "heavyammo",
  "case1",
  "case2",
  "wooden",
  "wooden_case",
  "woodencase",
  "iron",
  "steel",
  "limestone",
  "concrete",
  "petroleum",
  "oil",
  "lead",
  "wood",
  "paper",
  "scraps",
  "scrap",
  "toolbox",
  "btc",
  "money",
  "gold",
  "gem",
  "gems"
]);

// Munitions-Skins enden auf "ammo" (rudolphLightAmmo). Einzige Ausnahme in WarEras Skin-Liste: wc2026.
const AMMO_SKIN_RE = /(?:ammo\d*|^wc2026)$/;

const SCRAP_RARITY_WORD_RE = /(?:^|[^a-z])(uncommon|common|rare|epic|legendary|mythic)(?:[^a-z]|$)/i;
// Vanilla-Extract-Border-Klassen von WarEras ItemFrame (2rnlxxhs7998r.css);
// falls Klassenhashes rotieren, greift direkt der Computed-Style-Check (backgroundImage / borderColor).
const SCRAP_WARERA_CLASS_RARITY = {
  _1dnmndy18i: "common",
  _1dnmndy11p: "uncommon",
  _1dnmndy19v: "rare",
  _1dnmndy1dy: "epic",
  _1dnmndy1fb: "epic", // Farbblind-Schema (pink800)
  _1dnmndyuw: "legendary",
  _1dnmndyld: "mythic"
};
const SCRAP_CLASS_COLOR_RULES = [
  [/(?:^|\s)(?:border|ring|shadow|outline|rarity|tier)-(?:green|emerald)(?:-|\b)/i, "uncommon"],
  [/(?:^|\s)(?:border|ring|shadow|outline|rarity|tier)-(?:blue|sky)(?:-|\b)/i, "rare"],
  [/(?:^|\s)(?:border|ring|shadow|outline|rarity|tier)-(?:purple|violet|fuchsia)(?:-|\b)/i, "epic"],
  [/(?:^|\s)(?:border|ring|shadow|outline|rarity|tier)-(?:amber|yellow|gold|orange)(?:-|\b)/i, "legendary"],
  [/(?:^|\s)(?:border|ring|shadow|outline|rarity|tier)-(?:red|rose|crimson)(?:-|\b)/i, "mythic"]
];

function buildItemKeyCandidates(itemCode, srcHint = "") {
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

function isNonEquipmentItem(itemCode, srcHint = "") {
  const candidates = buildItemKeyCandidates(itemCode, srcHint);
  for (const key of candidates) {
    if (SCRAP_NON_EQUIPMENT_KEYS.has(key)) return true;
    if (/^(?:case\d*|(?:light|heavy)_?ammo|cooked_?fish|wooden_?case)$/.test(key)) return true;
    if (isSkinSrc(srcHint) && AMMO_SKIN_RE.test(key)) return true;
  }
  return false;
}

/**
 * Slot eines Saison-Skins aus seinem Namen ("santaHelmet" -> "helmet", "santaGun2" -> "gun").
 * Ohne Skin-Bildquelle oder ohne Slot im Namen null.
 */
function skinSlot(itemCode, srcHint = "") {
  if (!isSkinSrc(srcHint)) return null;
  for (const key of buildItemKeyCandidates(itemCode, srcHint)) {
    const slot = skinSlotFromKey(key);
    if (slot) return slot;
  }
  return null;
}

/**
 * Ruestungscode mit Stufe aus einem Schluessel, etwa ["helmet", "4"]. Bei einem Skin zaehlt nur
 * der volle Item-Code: Eine Ziffer am Skin-Namen (valentinePants2) ist keine Stufe.
 */
function matchArmorCode(key, isSkin) {
  const m = key.match(
    isSkin ? /^(helmet|chest|pants|gloves|boots)([1-6])$/ : /(?:^|_)(helmet|chest|pants|gloves|boots)([1-6])$/
  );
  return m ? [m[1], m[2]] : null;
}

function positiveCraftPrice(val) {
  if (val == null) return null;
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function normalizeRarityToken(raw) {
  const cleaned = String(raw || "").trim().toLowerCase();
  if (!cleaned) return null;
  const tierNum = Number(cleaned);
  if (Number.isInteger(tierNum) && tierNum >= 1 && tierNum <= 6) {
    return TIER_TO_RARITY[tierNum - 1];
  }
  const norm = normalizeItemKey(cleaned);
  return TIER_TO_RARITY.includes(norm) ? norm : null;
}

/**
 * Ordnet eine RGB-Farbe einer Inventar-Kachel der passenden Seltenheit zu.
 * Ungesaettigte Grautoene (z. B. slate-400, weisser/grauer Text, gray925) geben immer null zurueck.
 * Exportiert fuer direkte Unit-Tests.
 */
export function classifyTileRarityFromRgb(r, g, b) {
  const nr = Number(r);
  const ng = Number(g);
  const nb = Number(b);
  if (!Number.isFinite(nr) || !Number.isFinite(ng) || !Number.isFinite(nb)) return null;
  const max = Math.max(nr, ng, nb);
  const min = Math.min(nr, ng, nb);
  const sat = max - min;
  if (max < 45 || sat < 28 || sat / max < 0.45) return null;
  if (ng >= nr + 20 && ng >= nb + 15) return "uncommon";
  if (nb >= ng + 20 && nr >= ng + 15) return "epic";
  if (nb >= nr + 35 && nb >= ng + 25) return "rare";
  if (nr >= nb + 25 && ng >= nb + 25 && (nr - ng < 85 || ng - nb > (nr - ng) * 0.5)) {
    return "legendary";
  }
  if (nr >= ng + 35 && nr >= nb + 35) return "mythic";
  return null;
}

function parseTileCssColors(cssValue) {
  const colors = [];
  const src = String(cssValue || "");
  if (!src) return colors;

  const rgbRe =
    /rgba?\(\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)\s*[,\s]\s*(\d+(?:\.\d+)?)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/gi;
  let m;
  while ((m = rgbRe.exec(src)) !== null) {
    if (m[4] != null) {
      const rawA = String(m[4]);
      const alpha = rawA.endsWith("%") ? Number(rawA.slice(0, -1)) / 100 : Number(rawA);
      if (Number.isFinite(alpha) && alpha < 0.05) continue;
    }
    colors.push([Number(m[1]), Number(m[2]), Number(m[3])]);
  }

  const hexRe = /#([0-9a-f]{3,8})\b/gi;
  while ((m = hexRe.exec(src)) !== null) {
    const hex = m[1];
    if (hex.length === 3 || hex.length === 4) {
      if (hex.length === 4 && parseInt(hex[3], 16) === 0) continue;
      colors.push([
        parseInt(hex[0] + hex[0], 16),
        parseInt(hex[1] + hex[1], 16),
        parseInt(hex[2] + hex[2], 16)
      ]);
    } else if (hex.length === 6 || hex.length === 8) {
      if (hex.length === 8 && parseInt(hex.slice(6, 8), 16) < 13) continue;
      colors.push([
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16)
      ]);
    }
  }
  return colors;
}

function isRgbNear(r, g, b, tr, tg, tb, tol = 2) {
  return Math.abs(r - tr) <= tol && Math.abs(g - tg) <= tol && Math.abs(b - tb) <= tol;
}

function hasWareraCommonFrameGradient(rawCss) {
  if (!/linear-gradient/i.test(String(rawCss || ""))) return false;
  const colors = parseTileCssColors(rawCss);
  // WarEra Common ItemFrame nutzt linear-gradient(to top, gray825 #203033 0%, gray925 #0d1416 100%)
  const hasGray825 = colors.some(([r, g, b]) => isRgbNear(r, g, b, 32, 48, 51));
  const hasGray925 = colors.some(([r, g, b]) => isRgbNear(r, g, b, 13, 20, 22));
  return hasGray825 && hasGray925;
}

function extractRarityFromElementMeta(el) {
  if (!el) return null;
  const directRarity = normalizeRarityToken(
    el.getAttribute?.("data-rarity") ?? el.dataset?.rarity ?? el.getAttribute?.("data-tier") ?? el.dataset?.tier
  );
  if (directRarity) return directRarity;

  const clsRaw = [
    typeof el.className === "string" ? el.className : el.className?.baseVal || "",
    el.getAttribute?.("class") || ""
  ]
    .filter(Boolean)
    .join(" ");
  if (!clsRaw) return null;

  for (const token of clsRaw.trim().split(/\s+/)) {
    if (SCRAP_WARERA_CLASS_RARITY[token]) return SCRAP_WARERA_CLASS_RARITY[token];
  }

  const spaced = clsRaw.replace(/([a-z])([A-Z])/g, "$1 $2");
  const wordMatch = spaced.match(SCRAP_RARITY_WORD_RE);
  if (wordMatch) return wordMatch[1].toLowerCase();

  for (const [re, rarity] of SCRAP_CLASS_COLOR_RULES) {
    if (re.test(clsRaw)) return rarity;
  }
  return null;
}

function isInheritedCurrentColor(val, prop, cs) {
  if (!val || !cs.color) return false;
  const norm = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();
  if (norm(val) !== norm(cs.color)) return false;
  if (prop === "outlineColor") {
    const outStyle = String(cs.outlineStyle || "none").toLowerCase();
    return outStyle === "none" || outStyle === "";
  }
  if (prop === "border" || prop === "borderColor") {
    const hasSideStyle = ["borderTopStyle", "borderRightStyle", "borderBottomStyle", "borderLeftStyle"].some(
      (side) => cs[side] && String(cs[side]).toLowerCase() !== "none"
    );
    return !hasSideStyle;
  }
  const sideStyleProp = prop.replace(/Color$/, "Style");
  const sideStyle = String(cs[sideStyleProp] || "none").toLowerCase();
  return sideStyle === "none" || sideStyle === "";
}

function collectStyleValues(el, camelProps, attrDeclRe, { guardCurrentColor = false } = {}) {
  const values = [];
  if (typeof getComputedStyle === "function") {
    try {
      const cs = getComputedStyle(el);
      if (cs) {
        for (const p of camelProps) {
          const val = cs[p];
          if (!val) continue;
          if (guardCurrentColor && isInheritedCurrentColor(val, p, cs)) continue;
          values.push(val);
        }
      }
    } catch {
      // Fake-DOM-Elemente in Unit-Tests sind kein echtes Element
    }
  }
  if (el?.style && typeof el.style === "object") {
    for (const p of camelProps) {
      if (el.style[p]) values.push(el.style[p]);
    }
  }
  const inlineAttr = el?.getAttribute?.("style");
  if (inlineAttr) {
    attrDeclRe.lastIndex = 0;
    let m;
    while ((m = attrDeclRe.exec(inlineAttr)) !== null) {
      if (m[1]) values.push(m[1]);
    }
  }
  return values;
}

/**
 * Erkennt die Seltenheitsstufe einer Inventar-Kachel ausschliesslich ueber das
 * Rahmen-Element selbst (data-rarity/data-tier, ItemFrame-Klasse oder Hintergrund-/Rahmenfarbe).
 * Kind-Elemente (z. B. 100%-Haltbarkeitstext oder Progress-Balken) werden nie geprueft.
 * Exportiert fuer direkte Unit-Tests.
 */
export function detectInventoryTileRarity(card, rawEl = null) {
  const frameEl = card || rawEl?.parentElement?.parentElement || rawEl?.parentElement || null;
  if (!frameEl || frameEl.hasAttribute?.("data-warera-overlay-id")) return null;

  const metaRarity = extractRarityFromElementMeta(frameEl);
  if (metaRarity) return metaRarity;

  const bgProps = ["backgroundImage", "background", "backgroundColor", "boxShadow"];
  const bgRe = /(?:^|;)\s*(?:background(?:-image|-color)?|box-shadow)\s*:\s*([^;]+)/gi;
  const borderProps = [
    "borderColor",
    "borderTopColor",
    "borderRightColor",
    "borderBottomColor",
    "borderLeftColor",
    "outlineColor",
    "border"
  ];
  const borderRe = /(?:^|;)\s*(?:border(?:-(?:top|right|bottom|left))?(?:-color)?|outline(?:-color)?)\s*:\s*([^;]+)/gi;

  let commonGradient = false;
  for (const rawCss of collectStyleValues(frameEl, bgProps, bgRe)) {
    if (hasWareraCommonFrameGradient(rawCss)) commonGradient = true;
    for (const [r, g, b] of parseTileCssColors(rawCss)) {
      const rarity = classifyTileRarityFromRgb(r, g, b);
      if (rarity) return rarity;
    }
  }

  for (const rawCss of collectStyleValues(frameEl, borderProps, borderRe, { guardCurrentColor: true })) {
    for (const [r, g, b] of parseTileCssColors(rawCss)) {
      const rarity = classifyTileRarityFromRgb(r, g, b);
      if (rarity) return rarity;
    }
  }

  return commonGradient ? "common" : null;
}

/**
 * Bestimmt den Schrottwert-Eintrag ausschliesslich fuer echte Ausruestung
 * anhand des Item-Codes (alt/data-gear-code), der Bildquelle (src-Dateiname)
 * oder einer erkannten Seltenheitsstufe (z. B. Saison-Skins).
 * Verbrauchsgueter (Pille, Essen, Munition, Kisten) liefern immer null.
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveScrapFloor(itemCode, floors = {}, srcHint = "", fallbackRarity = null) {
  if (!floors) return null;
  if (isNonEquipmentItem(itemCode, srcHint)) return null;
  const candidates = buildItemKeyCandidates(itemCode, srcHint);
  const isSkin = isSkinSrc(srcHint);

  for (const key of candidates) {
    if (floors[key]) return floors[key];
    if (WEAPON_TO_RARITY[key] && floors[WEAPON_TO_RARITY[key]]) {
      return floors[WEAPON_TO_RARITY[key]];
    }
    const wMatch = key.match(/(knife|gun|rifle|sniper|tank|jet)$/);
    if (wMatch && floors[WEAPON_TO_RARITY[wMatch[1]]]) {
      return floors[WEAPON_TO_RARITY[wMatch[1]]];
    }
    const armor = matchArmorCode(key, isSkin);
    if (armor) {
      const rarity = TIER_TO_RARITY[Number(armor[1]) - 1];
      if (rarity && floors[rarity]) return floors[rarity];
    }
  }

  const weaponFloor = floors[WEAPON_TO_RARITY[skinSlot(itemCode, srcHint)]];
  if (weaponFloor) return weaponFloor;

  const rarityFallback = normalizeRarityToken(fallbackRarity);
  if (rarityFallback && floors[rarityFallback]) {
    return floors[rarityFallback];
  }

  return null;
}

/**
 * Ermittelt den aktuellen Marktpreis aus den /api/craft-Daten (rein lesend).
 * Liefert null fuer Skins ohne zuordenbaren Item-Code (kein Stufen-Durchschnitt auf der Kachel).
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveInventoryMarketPrice(itemCode, craftData, srcHint = "") {
  if (!craftData || isNonEquipmentItem(itemCode, srcHint)) return null;
  const gearCode = resolveGearCode(itemCode, srcHint);
  const candidates = [];
  if (gearCode) candidates.push(gearCode);
  for (const key of buildItemKeyCandidates(itemCode, srcHint)) {
    if (!candidates.includes(key)) candidates.push(key);
  }

  for (const key of candidates) {
    if (TIER_TO_RARITY.includes(key)) continue;
    const price =
      positiveCraftPrice(craftData.market_prices?.[key]) ??
      positiveCraftPrice(craftData.items?.[key]?.sell_price) ??
      positiveCraftPrice(craftData.items?.[key]?.median_price) ??
      positiveCraftPrice(craftData.curves?.[key]?.ev_sell) ??
      positiveCraftPrice(craftData.curves?.[key]?.median) ??
      positiveCraftPrice(craftData.items?.[key]?.market_price) ??
      positiveCraftPrice(craftData.curves?.[key]?.ev_best);
    if (price != null) {
      return { price, source: "item", key };
    }
  }

  return null;
}

/**
 * Formatiert das Inventar-Badge mit Zerlegewert und optionalem Item-Marktpreis.
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatScrapBadge(floorEntry, marketInfo = null) {
  if (!floorEntry || floorEntry.floor_btc == null) return null;
  const scrapBtc = Number(floorEntry.floor_btc);
  const yieldN = Number(floorEntry.dismantle_yield || 0);
  const compactVal = scrapBtc >= 100 ? Math.round(scrapBtc).toString() : scrapBtc.toFixed(2);
  const rarityLabel = floorEntry.label || floorEntry.rarity || "";

  const marketPrice =
    marketInfo && typeof marketInfo === "object"
      ? positiveCraftPrice(marketInfo.price ?? marketInfo.marketPrice ?? marketInfo.market_price)
      : null;

  if (marketPrice != null) {
    const compactScrap = compactBtc(scrapBtc);
    const compactMkt = compactBtc(marketPrice);
    const mktTag = tr("Markt", "Mkt", "سوق");
    const compactLine1 = `♻ ${compactScrap}`;
    const compactLine2 = `${mktTag} ${compactMkt}`;
    const refLabel = tr("Marktpreis", "Market price", "سعر السوق");

    return {
      scrapBtc,
      marketPrice,
      priceSource: "item",
      badgeText: `${tr("Schrott", "Scrap", "الخردة")} ${scrapBtc.toFixed(2)} BTC · ${refLabel} ${marketPrice.toFixed(2)} BTC`,
      compactText: `${compactLine1} · ${compactLine2}`,
      compactLine1,
      compactLine2,
      tooltip: `${tr("Zerlegewert", "Scrap value", "قيمة التفكيك")} (${rarityLabel}): ${scrapBtc.toFixed(2)} BTC (${yieldN} Scraps) · ${refLabel}: ${marketPrice.toFixed(2)} BTC`
    };
  }

  return {
    scrapBtc,
    marketPrice: null,
    priceSource: null,
    badgeText: `${tr("Schrott", "Scrap", "الخردة")} ${scrapBtc.toFixed(2)} BTC`,
    compactText: `♻ ${compactVal}`,
    compactLine1: `♻ ${compactVal}`,
    compactLine2: null,
    tooltip: `${tr("Zerlegewert", "Scrap value", "قيمة التفكيك")} (${rarityLabel}): ${scrapBtc.toFixed(2)} BTC (${yieldN} Scraps)`
  };
}

/**
 * Code der Wurfkurve (/api/craft curves) zu einer Inventarkarte, etwa "rifle"
 * oder "chest4". Bei Skins kommt der Slot aus dem Namen (santaHelmet, santaGun2) und die
 * Stufe der Ruestung nur aus der Seltenheit der Kachel. Fehlt eines davon (pumpkinHead): null.
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveGearCode(itemCode, srcHint = "", tileRarity = null) {
  const candidates = buildItemKeyCandidates(itemCode, srcHint);
  const isSkin = isSkinSrc(srcHint);
  for (const key of candidates) {
    if (WEAPON_CODES.includes(key)) return key;
    const wMatch = key.match(/(knife|gun|rifle|sniper|tank|jet)$/);
    if (wMatch) return wMatch[1];
    const armor = matchArmorCode(key, isSkin);
    if (armor) return armor.join("");
  }

  const slot = skinSlot(itemCode, srcHint);
  if (!slot || WEAPON_CODES.includes(slot)) return slot;
  const tier = TIER_TO_RARITY.indexOf(normalizeRarityToken(tileRarity)) + 1;
  return tier > 0 ? `${slot}${tier}` : null;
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
      line3: `♻ ${scrapShort}`,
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
      line3: `${tr("Markt", "Mkt", "سوق")} ${saleShort}`,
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
    line3: null,
    tone: "worn",
    tooltip: tr(
      `Zerlegewert ${scrap} BTC. ${sale} BTC ist der Preis für ein neues Stück. Unter 100 % Haltbarkeit gibt es kein Urteil.`,
      `Scrap value ${scrap} BTC. ${sale} BTC is the price for a new item. No verdict below 100% durability.`,
      `قيمة التفكيك ${scrap} BTC. ${sale} BTC هو سعر قطعة جديدة. لا حكم دون متانة 100%.`
    )
  };
}

const TONE_STYLE = {
  sell: "border-color:rgba(74,222,128,0.7);color:#86efac;",
  scrap: "border-color:rgba(251,191,36,0.7);color:#fcd34d;",
  worn: ""
};
const SCRAP_LINE_BASE = "max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

function makeScrapBadgeLine(text, extraCss = "") {
  const span = document.createElement("span");
  span.style.cssText = `${SCRAP_LINE_BASE}${extraCss}`;
  span.textContent = text;
  return span;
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
    const isDemo = craftData?.source === "demo";
    const imgs = document.querySelectorAll(
      `img[src*="/images/itemsv2/"][alt], img[src*="/images/items/"][alt], ${SKIN_IMG_SELECTOR}, [data-gear-code]`
    );

    for (let i = 0; i < imgs.length; i += 1) {
      const rawEl = imgs[i];
      if (rawEl.hasAttribute("data-warera-scrap-skip")) continue;
      if (rawEl.closest?.(DOM_SELECTORS.craftDialog)) continue;
      if (rawEl.closest?.("[data-warera-overlay-id]")) continue;

      const isImg = rawEl.tagName === "IMG";
      const code = isImg ? rawEl.getAttribute("alt") || "" : rawEl.getAttribute("data-gear-code") || "";
      const srcHint = isImg ? rawEl.getAttribute("src") || "" : "";
      if (/\bavatar$/i.test(code.trim()) || /\/avatars?\//i.test(srcHint)) {
        rawEl.setAttribute("data-warera-scrap-skip", "1");
        continue;
      }

      const card = isImg ? rawEl.parentElement?.parentElement || rawEl.parentElement : rawEl;
      if (!card || card.hasAttribute("data-warera-scrap-enhanced")) continue;

      const cardText = card.innerText ?? card.textContent ?? "";
      let tileRarity = null;
      let floorEntry = resolveScrapFloor(code, floors, srcHint);
      if (!floorEntry && !isNonEquipmentItem(code, srcHint)) {
        const canUseFallback =
          isSkinSrc(srcHint) || (!isImg && rawEl.hasAttribute("data-gear-code"));
        if (canUseFallback) {
          tileRarity = detectInventoryTileRarity(card, rawEl);
          if (tileRarity) {
            floorEntry = resolveScrapFloor(code, floors, srcHint, tileRarity);
          }
        }
      }
      if (!floorEntry) {
        rawEl.setAttribute("data-warera-scrap-skip", "1");
        continue;
      }

      const gearCode = resolveGearCode(code, srcHint, tileRarity);
      const curve = gearCode ? craftData?.curves?.[gearCode] : null;
      const rolls = curve ? parseCardRolls(cardText, WEAPON_CODES.includes(gearCode)) : null;
      const verdict = formatVerdictBadge(sellOrScrap(rolls, curve, floorEntry));
      const marketInfo = verdict
        ? null
        : resolveInventoryMarketPrice(code, craftData, srcHint);
      const badge = formatScrapBadge(floorEntry, marketInfo);
      if (!badge) continue;
      const prefix = isDemo ? "[DEMO] " : "";

      const keyCandidates = buildItemKeyCandidates(code, srcHint);
      const overlayKey = keyCandidates[0] || normalizeItemKey(floorEntry.rarity) || "skin";

      const el = document.createElement("span");
      el.setAttribute("data-warera-overlay-id", `scrap-${overlayKey}`);
      if (verdict) {
        el.style.cssText = `${SCRAP_BADGE_BASE}flex-direction:column;white-space:normal;font-size:8.5px;padding:1px 2px;${TONE_STYLE[verdict.tone]}`;
        el.append(
          makeScrapBadgeLine(isDemo ? `DEMO ${verdict.line1}` : verdict.line1),
          makeScrapBadgeLine(verdict.line2, "font-weight:600;opacity:0.9;")
        );
        if (verdict.line3) {
          el.append(
            makeScrapBadgeLine(verdict.line3, "font-weight:600;opacity:0.85;font-size:8px;color:#cbd5e1;")
          );
        }
        el.title = `${prefix}${verdict.tooltip}`;
      } else if (badge.compactLine2) {
        el.style.cssText = `${SCRAP_BADGE_BASE}flex-direction:column;white-space:normal;font-size:8.5px;padding:1px 2px;`;
        el.append(
          makeScrapBadgeLine(isDemo ? `DEMO ${badge.compactLine1}` : badge.compactLine1),
          makeScrapBadgeLine(badge.compactLine2, "font-weight:600;opacity:0.9;color:#93c5fd;")
        );
        el.title = `${prefix}${badge.tooltip}`;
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
