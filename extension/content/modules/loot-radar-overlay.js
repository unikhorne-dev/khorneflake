// Modul 11: Loot-Radar in der Kampf-Uebersicht (/battles)
// Zeigt direkt an jeder aktiven Schlacht-Karte die guenstigsten Loot-Einstiege je Seltenheit
// (z.B. Lila 30k, Blau 10k, Gruen 6k) aus GET /api/loot (0 Spiel-Requests, 100% read-only).

import { callBackground } from "../bridge.js";
import { escapeHtml, formatNumber, pruneDisconnected } from "../styles.js";
import { tr } from "../../shared/i18n.js";
import { detectCurrentPlayerFromDom } from "../../shared/selectors.js";

export const LOOT_TIERS = {
  6: { label: "Mythic", color: "#f87171", bg: "rgba(239,68,68,0.2)", border: "rgba(239,68,68,0.5)", cheapMax: 1_000_000 },
  5: { label: "Legendary", color: "#fbbf24", bg: "rgba(245,158,11,0.2)", border: "rgba(245,158,11,0.5)", cheapMax: 250_000 },
  4: { label: "Epic", color: "#c084fc", bg: "rgba(168,85,247,0.22)", border: "rgba(168,85,247,0.5)", cheapMax: 50_000 },
  3: { label: "Rare", color: "#60a5fa", bg: "rgba(59,130,246,0.22)", border: "rgba(59,130,246,0.5)", cheapMax: 15_000 },
  2: { label: "Uncommon", color: "#4ade80", bg: "rgba(34,197,94,0.2)", border: "rgba(34,197,94,0.5)", cheapMax: 8_000 }
};

/**
 * Vergleicht den Marktwert eines Loot-Items mit den persoenlichen Kampfkosten fuer `it.need` Schaden.
 */
export function evaluateLootWorth(it, fightCost, battleBonusPct = 0) {
  const itemValue = Number(it?.value ?? it?.price ?? 0);
  const need = Number(it?.need ?? 0);
  let costPer1k = null;
  if (fightCost?.pass && Number(fightCost.pass.hits) > 0 && Number(fightCost.dph) > 0) {
    const rawCpk = fightCost.pass.cost_per_1k;
    if (rawCpk != null && Number.isFinite(Number(rawCpk)) && Number(rawCpk) >= 0) {
      costPer1k = Number(rawCpk);
    } else {
      costPer1k = (Number(fightCost.pass.cost_per_hit || 0) / Number(fightCost.dph)) * 1000;
    }
  }
  const mult = 1 + Number(battleBonusPct || 0) / 100;
  if (!(itemValue > 0) || !(need > 0) || costPer1k == null || !(mult > 0.05)) {
    return {
      known: false,
      worth: null,
      itemValue: itemValue > 0 ? itemValue : null,
      damageCost: null,
      net: null
    };
  }
  const damageCost = (need / 1000) * (costPer1k / mult);
  const net = itemValue - damageCost;
  return {
    known: true,
    worth: damageCost < itemValue,
    itemValue,
    damageCost,
    net
  };
}

/**
 * Liefert den besten bereits aktiven Kampfseiten-Bonus (ohne hypothetische Orders) fuer `battleId`.
 */
export function bestBattleLootBonusPct(contractRows, battleId) {
  if (!Array.isArray(contractRows) || !battleId) return 0;
  const target = String(battleId);
  let best = null;
  for (const r of contractRows) {
    if (String(r?.battle || "") !== target) continue;
    const pct = Number(r?.base_bonus_pct ?? 0);
    if (Number.isFinite(pct) && (best === null || pct > best)) best = pct;
  }
  return best ?? 0;
}

/**
 * Liefert die Rahmen-CSS-Regeln je nach Wirtschaftlichkeit (gruen = lohnt sich, rot = teurer als Itemwert).
 */
export function lootPillBorderCss(p) {
  if (p?.worth === true) {
    return "border:1.5px solid #22c55e;box-shadow:0 0 0 1px rgba(34,197,94,0.38);";
  }
  if (p?.worth === false) {
    return "border:1.5px solid #ef4444;box-shadow:0 0 0 1px rgba(239,68,68,0.35);";
  }
  return `border:1px solid ${p?.meta?.border || "rgba(148,163,184,0.4)"};`;
}

/**
 * Waehlt fuer eine Schlacht bis zu 3 kompakte Loot-Pills (lohnende Schnaeppchen & hoechste Tiers zuerst).
 * Exportiert fuer direkte Unit-Tests.
 */
export function selectBattleLootPills(tierMap, maxPills = 3, fightCost = null, battleBonusPct = 0) {
  if (!tierMap || typeof tierMap !== "object") return [];
  const entries = Object.values(tierMap)
    .filter((it) => it && LOOT_TIERS[it.tier] && Number(it.need) > 0)
    .map((it) => {
      const meta = LOOT_TIERS[it.tier];
      const isBargain = Number(it.need) <= meta.cheapMax;
      const worthInfo = evaluateLootWorth(it, fightCost, battleBonusPct);
      return { ...it, meta, isBargain, ...worthInfo };
    });

  // Lohnende Deals zuerst (falls bekannt), danach Schnaeppchen, danach hoechster Tier, danach geringster Schaden
  entries.sort((a, b) => {
    if (a.worth !== null && b.worth !== null && a.worth !== b.worth) return a.worth ? -1 : 1;
    if (a.isBargain !== b.isBargain) return a.isBargain ? -1 : 1;
    if (a.tier !== b.tier) return b.tier - a.tier;
    return a.need - b.need;
  });

  return entries.slice(0, maxPills);
}

export function buildLootFetchMessages(userId) {
  const uid = String(userId || "").trim();
  const msgs = [{ type: "GET_LOOT_RADAR" }];
  if (uid) {
    msgs.push({ type: "GET_FIGHT_COST", userId: uid });
    msgs.push({ type: "GET_PLAYER_CONTRACTS", userId: uid });
  }
  return msgs;
}

export function formatLootPayoutHint(endsAt, nowMs = Date.now()) {
  if (endsAt == null) return "";
  const ts = typeof endsAt === "number" ? (endsAt < 1e12 ? endsAt * 1000 : endsAt) : Date.parse(String(endsAt));
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.round((ts - nowMs) / 60_000);
  if (diffMin <= 0) return tr("Auszahlung fällig", "payout due");
  if (diffMin < 60) return tr(`Auszahlung in ~${diffMin}m`, `payout in ~${diffMin}m`);
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return tr(`Auszahlung in ~${h}h${m > 0 ? ` ${m}m` : ""}`, `payout in ~${h}h${m > 0 ? ` ${m}m` : ""}`);
}

export class LootRadarOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this._cachedLoot = null;
    this._cachedFightCost = null;
    this._cachedContracts = null;
    this._cachedAt = 0;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
    this._cachedLoot = null;
    this._cachedFightCost = null;
    this._cachedContracts = null;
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
        const detectedId = detectCurrentPlayerFromDom(document)?.id || "";
        const [lootMsg, costMsg, contractsMsg] = buildLootFetchMessages(detectedId);
        const [freshLoot, freshCost, freshContracts] = await Promise.all([
          callBackground(lootMsg),
          costMsg ? callBackground(costMsg).catch(() => null) : Promise.resolve(null),
          contractsMsg ? callBackground(contractsMsg).catch(() => null) : Promise.resolve(null)
        ]);
        lootData = freshLoot;
        this._cachedLoot = freshLoot;
        this._cachedFightCost = freshCost && !freshCost.error ? freshCost : null;
        this._cachedContracts = freshContracts && !freshContracts.error ? freshContracts : null;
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

      const bonusPct = bestBattleLootBonusPct(this._cachedContracts?.rows, battleId);
      const pills = selectBattleLootPills(tierMap, 5, this._cachedFightCost, bonusPct);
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
      const shownPills = isNarrowCard ? pills.slice(0, 3) : pills;

      const tooltip = Object.values(tierMap)
        .sort((a, b) => b.tier - a.tier)
        .map((it) => {
          const meta = LOOT_TIERS[it.tier];
          const poolLabel = it.pool === "round" ? tr("Runde", "Round") : tr("Schlacht", "Battle");
          const payoutHint = formatLootPayoutHint(it.ends_at);
          const payoutStr = payoutHint ? `, ${payoutHint}` : "";
          const staleStr = lootData?.stale ? ` [${tr("Cache", "stale")}]` : "";
          const w = evaluateLootWorth(it, this._cachedFightCost, bonusPct);
          if (w.known) {
            const mark = w.worth ? "✓ " : "✕ ";
            const netSign = w.net >= 0 ? "+" : "";
            const worthStr = ` (${tr("Wert", "val")} ~${w.itemValue.toFixed(1)} vs. ${tr("Kosten", "cost")} ~${w.damageCost.toFixed(1)} BTC, ${netSign}${w.net.toFixed(1)} BTC)`;
            return `${mark}${meta?.label || it.tier} ${it.code} (${poolLabel}${payoutStr}): ${formatNumber(it.need)} DMG${worthStr}${staleStr}`;
          }
          const val = Number(it.value ?? it.price ?? 0);
          const priceStr = val > 0 ? ` (~${val.toFixed(1)} BTC)` : "";
          return `${meta?.label || it.tier} ${it.code} (${poolLabel}${payoutStr}): ${formatNumber(it.need)} DMG${priceStr}${staleStr}`;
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
        "pointer-events:auto;display:inline-flex;flex-wrap:nowrap;align-items:center;gap:3px;max-width:100%;overflow:hidden;padding:2px 4px;border-radius:7px;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.28);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
      bar.title = tooltip;
      const fontSize = isNarrowCard ? "8.5px" : "9.5px";
      const pad = isNarrowCard ? "1px 3px" : "1px 4px";
      const demoPill =
        lootData?.source === "demo"
          ? `<span style="display:inline-flex;align-items:center;padding:${pad};border-radius:999px;font-size:${fontSize};font-weight:800;background:rgba(120,53,15,0.88);border:1px solid rgba(245,158,11,0.6);color:#fde68a;white-space:nowrap;flex-shrink:0;">DEMO</span>`
          : "";
      bar.innerHTML =
        demoPill +
        shownPills
        .map(
          (p) => `
          <span style="display:inline-flex;align-items:center;gap:2px;padding:${pad};border-radius:999px;font-size:${fontSize};font-weight:700;background:${p.meta.bg};${lootPillBorderCss(p)}color:${p.meta.color};white-space:nowrap;flex-shrink:0;">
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
