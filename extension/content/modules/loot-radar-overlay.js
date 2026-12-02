// Modul 11: Loot-Radar in der Kampf-Uebersicht (/battles)
// Zeigt direkt an jeder aktiven Schlacht-Karte die guenstigsten Loot-Einstiege je Seltenheit
// (z.B. Lila 30k, Blau 10k, Gruen 6k) aus GET /api/loot (0 Spiel-Requests, 100% read-only).

import { callBackground } from "../bridge.js";
import { escapeHtml, formatNumber, pruneDisconnected } from "../styles.js";
import { tr } from "../../shared/i18n.js";

export const LOOT_TIERS = {
  6: { label: "Mythic", color: "#f87171", bg: "rgba(239,68,68,0.2)", border: "rgba(239,68,68,0.5)", cheapMax: 1_000_000 },
  5: { label: "Legendary", color: "#fbbf24", bg: "rgba(245,158,11,0.2)", border: "rgba(245,158,11,0.5)", cheapMax: 250_000 },
  4: { label: "Epic", color: "#c084fc", bg: "rgba(168,85,247,0.22)", border: "rgba(168,85,247,0.5)", cheapMax: 50_000 },
  3: { label: "Rare", color: "#60a5fa", bg: "rgba(59,130,246,0.22)", border: "rgba(59,130,246,0.5)", cheapMax: 15_000 },
  2: { label: "Uncommon", color: "#4ade80", bg: "rgba(34,197,94,0.2)", border: "rgba(34,197,94,0.5)", cheapMax: 8_000 }
};

/**
 * Waehlt fuer eine Schlacht bis zu 3 kompakte Loot-Pills (hoechste/guenstigste Tiers zuerst).
 * Exportiert fuer direkte Unit-Tests.
 */
export function selectBattleLootPills(tierMap, maxPills = 3) {
  if (!tierMap || typeof tierMap !== "object") return [];
  const entries = Object.values(tierMap)
    .filter((it) => it && LOOT_TIERS[it.tier] && Number(it.need) > 0)
    .map((it) => {
      const meta = LOOT_TIERS[it.tier];
      const isBargain = Number(it.need) <= meta.cheapMax;
      return { ...it, meta, isBargain };
    });

  // Schnaeppchen zuerst, danach hoechster Tier, danach geringster Schaden
  entries.sort((a, b) => {
    if (a.isBargain !== b.isBargain) return a.isBargain ? -1 : 1;
    if (a.tier !== b.tier) return b.tier - a.tier;
    return a.need - b.need;
  });

  return entries.slice(0, maxPills);
}

export class LootRadarOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this._cachedLoot = null;
    this._cachedAt = 0;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
    this._cachedLoot = null;
    this._cachedAt = 0;
    document
      .querySelectorAll("[data-warera-loot-enhanced]")
      .forEach((el) => el.removeAttribute("data-warera-loot-enhanced"));
  }

  async render() {
    pruneDisconnected(this.mountedHosts);

    const links = [...document.querySelectorAll('a[href^="/battle/"]')];
    if (links.length === 0) return;

    let lootData = this._cachedLoot;
    if (!lootData || Date.now() - this._cachedAt > 60_000) {
      try {
        lootData = await callBackground({ type: "GET_LOOT_RADAR" });
        this._cachedLoot = lootData;
        this._cachedAt = Date.now();
      } catch (err) {
        console.warn("[Khorneflake] Loot-Radar Fehler:", err);
        return;
      }
    }

    const byBattle = lootData?.byBattle || {};

    for (const link of links) {
      const href = link.getAttribute("href") || "";
      const m = href.match(/^\/battle\/([^/?#]+)/i);
      if (!m) continue;
      const battleId = decodeURIComponent(m[1]);
      const tierMap = byBattle[battleId];
      if (!tierMap) continue;

      const pills = selectBattleLootPills(tierMap, 5);
      if (pills.length === 0) continue;

      // Passenden Karten-Container rund um den Battle-Link finden
      let card = link;
      const linkRect = link.getBoundingClientRect();
      if (linkRect.width < 180 && link.parentElement) {
        const pr = link.parentElement.getBoundingClientRect();
        if (pr.width >= 180 && pr.height <= 260) card = link.parentElement;
      }
      if (!card || card.hasAttribute("data-warera-loot-enhanced")) continue;

      const rect = card.getBoundingClientRect();
      if (rect.width < 130 || rect.height < 36) continue;

      if (getComputedStyle(card).position === "static") {
        card.style.position = "relative";
      }

      const isNarrowCard = rect.width < 260;
      const shownPills = isNarrowCard ? selectBattleLootPills(tierMap, 3) : pills;

      const tooltip = Object.values(tierMap)
        .sort((a, b) => b.tier - a.tier)
        .map((it) => {
          const meta = LOOT_TIERS[it.tier];
          const poolLabel = it.pool === "round" ? tr("Runde", "Round") : tr("Schlacht", "Battle");
          const priceStr = it.price > 0 ? ` (~${it.price.toFixed(1)} BTC)` : "";
          return `${meta?.label || it.tier} ${it.code} (${poolLabel}): ${formatNumber(it.need)} DMG${priceStr}`;
        })
        .join(" | ");

      // Strikt per left+right+overflow:hidden in die eigene Karte eingespannt ->
      // kein vertikales Quetschen in Flex-Containern und kein Ueberlaufen in Nachbarkarten!
      const wrap = document.createElement("div");
      wrap.setAttribute("data-warera-overlay-id", `loot-${battleId}`);
      wrap.style.cssText =
        "position:absolute;top:3px;left:4px;right:4px;z-index:5;pointer-events:none;display:flex;justify-content:flex-end;overflow:hidden;";

      const bar = document.createElement("div");
      bar.style.cssText =
        "pointer-events:auto;display:inline-flex;flex-wrap:nowrap;align-items:center;gap:2px;max-width:100%;overflow:hidden;padding:1.5px 4px;border-radius:7px;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.28);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
      bar.title = tooltip;
      const fontSize = isNarrowCard ? "8.5px" : "9.5px";
      const pad = isNarrowCard ? "1px 3px" : "1px 4px";
      bar.innerHTML = shownPills
        .map(
          (p) => `
          <span style="display:inline-flex;align-items:center;gap:2px;padding:${pad};border-radius:999px;font-size:${fontSize};font-weight:700;background:${p.meta.bg};border:1px solid ${p.meta.border};color:${p.meta.color};white-space:nowrap;flex-shrink:0;">
            <span style="width:4.5px;height:4.5px;border-radius:50%;background:${p.meta.color};display:inline-block;"></span>
            ${escapeHtml(formatNumber(p.need))}
          </span>
        `
        )
        .join("");

      wrap.appendChild(bar);
      card.setAttribute("data-warera-loot-enhanced", "1");
      card.appendChild(wrap);
      this.mountedHosts.push(wrap);
    }
  }
}
