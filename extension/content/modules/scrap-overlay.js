// Modul 7: Ausruestungs-Schrottwert (in BTC) ausschliesslich im eigenen Inventar (/user/<id>/inventory).
// Keine Interaktion mit dem Equipment-Markt (/market/equipments).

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

      const el = document.createElement("span");
      el.setAttribute("data-warera-overlay-id", `scrap-${normalizeItemKey(code)}`);
      el.style.cssText = SCRAP_BADGE_BASE;
      el.textContent = isDemo ? `DEMO ${badge.compactText}` : badge.compactText;
      el.title = `${isDemo ? "[DEMO] " : ""}${badge.tooltip}`;

      card.setAttribute("data-warera-scrap-enhanced", "1");
      card.appendChild(el);
      this.mountedHosts.push(el);
    }
  }
}
