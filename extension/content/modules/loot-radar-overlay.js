// Modul 11: Loot-Radar in der Kampf-Uebersicht (/battles)
// Zeigt direkt an jeder aktiven Schlacht-Karte die guenstigsten Loot-Einstiege je Seltenheit
// (z.B. Lila 30k, Blau 10k, Gruen 6k) aus GET /api/loot (0 Spiel-Requests, 100% read-only).

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, formatNumber, pruneDisconnected } from "../styles.js";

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

      const pills = selectBattleLootPills(tierMap, 3);
      if (pills.length === 0) continue;

      // Passenden Karten-Container rund um den Battle-Link finden
      let card = link;
      const linkRect = link.getBoundingClientRect();
      if (linkRect.width < 180 && link.parentElement) {
        const pr = link.parentElement.getBoundingClientRect();
        if (pr.width >= 180 && pr.height <= 260) card = link.parentElement;
      }
      if (!card || card.getAttribute("data-warera-loot-enhanced") === "1") continue;

      const rect = card.getBoundingClientRect();
      if (rect.width < 140 || rect.height < 36) continue;

      const { host, shadow } = createShadowHost(`loot-${battleId}`);
      if (getComputedStyle(card).position === "static") {
        card.style.position = "relative";
      }
      host.style.cssText =
        "position:absolute;top:6px;right:8px;z-index:5;pointer-events:auto;";

      const tooltip = Object.values(tierMap)
        .sort((a, b) => b.tier - a.tier)
        .map((it) => {
          const meta = LOOT_TIERS[it.tier];
          const poolLabel = it.pool === "round" ? "Runde" : "Schlacht";
          const priceStr = it.price > 0 ? ` (~${it.price.toFixed(1)} BTC)` : "";
          return `${meta?.label || it.tier} ${it.code} (${poolLabel}): ${formatNumber(it.need)} DMG${priceStr}`;
        })
        .join(" | ");

      const bar = document.createElement("div");
      bar.style.cssText =
        "display:inline-flex;align-items:center;gap:4px;padding:2px 5px;border-radius:7px;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.28);";
      bar.title = tooltip;
      bar.innerHTML = pills
        .map(
          (p) => `
          <span style="display:inline-flex;align-items:center;gap:3px;padding:1px 5px;border-radius:999px;font-size:10px;font-weight:700;background:${p.meta.bg};border:1px solid ${p.meta.border};color:${p.meta.color};white-space:nowrap;">
            <span style="width:6px;height:6px;border-radius:50%;background:${p.meta.color};display:inline-block;"></span>
            ${escapeHtml(formatNumber(p.need))}
          </span>
        `
        )
        .join("");

      shadow.appendChild(bar);
      card.setAttribute("data-warera-loot-enhanced", "1");
      card.appendChild(host);
      this.mountedHosts.push(host);
    }
  }
}
