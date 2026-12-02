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
 * Vergleicht den Marktwert eines Loot-Items mit den persoenlichen Kampfkosten.
 * Ist bereits geleisteter Schaden im selben Pool bekannt (`alreadyDealtDamage`),
 * werden nur die Restkosten bis `need` bewertet (Punkt B6).
 */
export function evaluateLootWorth(it, fightCost, battleBonusPct = 0, alreadyDealtDamage = 0) {
  const itemValue = Number(it?.value ?? it?.price ?? 0);
  const need = Number(it?.need ?? 0);
  const dealt = Math.max(0, Number(alreadyDealtDamage || 0));
  const remainingNeed = Math.max(0, need - dealt);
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
      remainingNeed,
      net: null
    };
  }
  const damageCost = (remainingNeed / 1000) * (costPer1k / mult);
  const net = itemValue - damageCost;
  return {
    known: true,
    worth: damageCost < itemValue,
    itemValue,
    damageCost,
    remainingNeed,
    net
  };
}

/**
 * Parst kompakte Schadenszahlen wie "30.55k", "1.2M" oder "850".
 */
export function parseCompactDamage(raw) {
  const s = String(raw || "").trim().replace(/\s+/g, "");
  const m = s.match(/^(\d+(?:[.,]\d+)?)([kKmMbB])?$/);
  if (!m) return null;
  const num = Number(m[1].replace(",", "."));
  if (!Number.isFinite(num) || num < 0) return null;
  const unit = (m[2] || "").toLowerCase();
  if (unit === "k") return num * 1_000;
  if (unit === "m") return num * 1_000_000;
  if (unit === "b") return num * 1_000_000_000;
  return num;
}

/**
 * Liest den eigenen Schaden aus der Fortschrittsleiste ([Hits] [Schaden] [Kisten]).
 * Punkt B3: Bei nur einer Zahl in der Leiste wird null geliefert (koennte die Trefferzahl sein).
 */
export function extractPlayerBattleDamage(barEl) {
  if (!barEl) return null;
  const tokens = [];
  const walk = (node) => {
    if (!node) return;
    if (node.nodeType === 1) {
      if (node.hasAttribute?.("data-warera-overlay-id")) return;
      for (const child of node.childNodes || []) walk(child);
    } else if (node.nodeType === 3) {
      const parts = String(node.nodeValue || "").trim().split(/\s+/);
      for (const part of parts) {
        if (part) tokens.push(part);
      }
    }
  };
  walk(barEl);

  const nums = [];
  for (const tok of tokens) {
    const val = parseCompactDamage(tok);
    if (val !== null) nums.push(val);
  }
  return nums.length >= 2 ? nums[1] : null;
}

/**
 * Prueft fuer einen eindeutig bekannten Pool, ob ein Item vom Spieler erreicht/gehalten wird.
 * Punkt B1: `need` ist `holder_damage + 1`, daher gilt `playerDamage >= holder_damage` als erreicht.
 */
export function resolveReachedPoolTier(poolTierMap, playerDamage) {
  if (!poolTierMap || typeof poolTierMap !== "object") {
    return { reached: [], highest: null, next: null, remainingToNext: 0 };
  }
  const entries = Object.values(poolTierMap)
    .filter((it) => it && LOOT_TIERS[it.tier] && Number(it.need) > 0)
    .map((it) => {
      const holderDmg = Number(it.holder_damage ?? Math.max(0, Number(it.need) - 1));
      return { ...it, holder_damage: holderDmg, meta: LOOT_TIERS[it.tier] };
    });

  if (playerDamage == null || !Number.isFinite(Number(playerDamage)) || Number(playerDamage) < 0) {
    const next = entries.slice().sort((a, b) => a.need - b.need)[0] || null;
    return { reached: [], highest: null, next, remainingToNext: next ? next.need : 0 };
  }

  const dmg = Number(playerDamage);
  const reached = entries
    .filter((it) => dmg >= it.holder_damage)
    .sort((a, b) => b.tier - a.tier || a.need - b.need);
  const highest = reached[0] || null;
  const unreached = entries
    .filter((it) => dmg < it.holder_damage)
    .sort((a, b) => a.need - b.need || b.tier - a.tier);
  const next = unreached[0] || null;
  const remainingToNext = next ? Math.max(0, Number(next.need) - dmg) : 0;

  return { reached, highest, next, remainingToNext };
}

function findBattleProgressBar(doc = document) {
  if (!doc?.querySelectorAll) return null;
  const buttons = [...doc.querySelectorAll("button")];
  const fightBtns = buttons.filter((b) => {
    const t = (b.textContent || "").trim();
    return /\b(verteidigen|defend|angreifen|angriff|attack|widersetzen|resist)\b/i.test(t);
  });
  if (fightBtns.length === 0) return null;

  const btnBottom = Math.max(...fightBtns.map((b) => b.getBoundingClientRect().bottom));
  const btnLeft = Math.min(...fightBtns.map((b) => b.getBoundingClientRect().left));
  const btnRight = Math.max(...fightBtns.map((b) => b.getBoundingClientRect().right));

  let best = null;
  let bestScore = Infinity;
  const candidates = [...doc.querySelectorAll("div, section")];
  for (const el of candidates) {
    if (el.closest?.("[data-warera-overlay-id]")) continue;
    if (fightBtns.some((b) => el.contains(b) || b.contains(el))) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 180 || r.height < 20 || r.height > 72) continue;
    const dy = r.top - btnBottom;
    if (dy < -4 || dy > 95) continue;
    if (r.right < btnLeft + 60 || r.left > btnRight - 60) continue;

    if (extractPlayerBattleDamage(el) === null) continue;
    const widthDelta = Math.abs(r.width - (btnRight - btnLeft));
    const score = Math.max(0, dy) * 3 + widthDelta * 0.25 + r.height * 0.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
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

export function formatLootNeed(entry) {
  const formatted = formatNumber(entry?.need);
  return entry?.cut ? `≤ ${formatted}` : formatted;
}

/**
 * Uebernimmt das Ergebnis eines gezielten On-Demand Deep-Scans fuer genau eine Schlacht
 * in den bestehenden Loot-Radar-Snapshot, ohne andere Schlachten zu veraendern.
 */
export function mergeDeepLootBattle(baseLoot, battleId, deepLoot) {
  if (!baseLoot || !battleId || !deepLoot) return baseLoot;
  const bid = String(battleId);
  const nextByBattle = { ...(baseLoot.byBattle || {}) };
  if (deepLoot.byBattle && deepLoot.byBattle[bid]) {
    nextByBattle[bid] = deepLoot.byBattle[bid];
  }
  const nextByPool = { ...(baseLoot.byBattleByPool || {}) };
  if (deepLoot.byBattleByPool && deepLoot.byBattleByPool[bid]) {
    nextByPool[bid] = deepLoot.byBattleByPool[bid];
  }
  return {
    ...baseLoot,
    byBattle: nextByBattle,
    byBattleByPool: nextByPool
  };
}

export function formatLootPayoutHint(endsAt, nowMs = Date.now()) {
  if (endsAt == null) return "";
  const ts = typeof endsAt === "number" ? (endsAt < 1e12 ? endsAt * 1000 : endsAt) : Date.parse(String(endsAt));
  if (!Number.isFinite(ts)) return "";
  const diffMin = Math.round((ts - nowMs) / 60_000);
  if (diffMin <= 0) return tr("Auszahlung fällig", "payout due", "استحقاق التوزيع");
  if (diffMin < 60) return tr(`Auszahlung in ~${diffMin}m`, `payout in ~${diffMin}m`, `التوزيع خلال ~${diffMin} د`);
  const h = Math.floor(diffMin / 60);
  const m = diffMin % 60;
  return tr(
    `Auszahlung in ~${h}h${m > 0 ? ` ${m}m` : ""}`,
    `payout in ~${h}h${m > 0 ? ` ${m}m` : ""}`,
    `التوزيع خلال ~${h} س${m > 0 ? ` ${m} د` : ""}`
  );
}

export class LootRadarOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this._cachedLoot = null;
    this._cachedFightCost = null;
    this._cachedContracts = null;
    this._cachedAt = 0;
    this._battleBarEl = null;
    this._savedBarStyle = null;
    this._battleStripEl = null;
    this._battleId = null;
    this._lastBattleSig = "";
    /** @type {Map<string, { data: any, ts: number }>} */
    this._deepByBattle = new Map();
    /** @type {Set<string>} */
    this._deepInFlight = new Set();
  }

  clear() {
    if (this._battleStripEl) {
      this._battleStripEl.remove();
      this._battleStripEl = null;
    }
    if (this._battleBarEl && this._savedBarStyle && this._battleBarEl.isConnected) {
      this._battleBarEl.style.display = this._savedBarStyle.display;
      this._battleBarEl.style.alignItems = this._savedBarStyle.alignItems;
      this._battleBarEl.style.flexWrap = this._savedBarStyle.flexWrap;
      this._battleBarEl.style.gap = this._savedBarStyle.gap;
    }
    this._battleBarEl = null;
    this._savedBarStyle = null;
    this._battleId = null;
    this._lastBattleSig = "";
    this._deepByBattle.clear();
    this._deepInFlight.clear();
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

  async _ensureLootData() {
    if (this._cachedLoot && Date.now() - this._cachedAt <= 60_000) {
      return this._cachedLoot;
    }
    try {
      const detectedId = detectCurrentPlayerFromDom(document)?.id || "";
      const [lootMsg, costMsg, contractsMsg] = buildLootFetchMessages(detectedId);
      const [freshLoot, freshCost, freshContracts] = await Promise.all([
        callBackground(lootMsg),
        costMsg ? callBackground(costMsg).catch(() => null) : Promise.resolve(null),
        contractsMsg ? callBackground(contractsMsg).catch(() => null) : Promise.resolve(null)
      ]);
      let mergedLoot = freshLoot;
      const now = Date.now();
      for (const [bid, entry] of this._deepByBattle.entries()) {
        if (now - entry.ts <= 120_000) {
          mergedLoot = mergeDeepLootBattle(mergedLoot, bid, entry.data);
        } else {
          this._deepByBattle.delete(bid);
        }
      }
      this._cachedLoot = mergedLoot;
      this._cachedFightCost = freshCost && !freshCost.error ? freshCost : null;
      this._cachedContracts = freshContracts && !freshContracts.error ? freshContracts : null;
      this._cachedAt = now;
      return mergedLoot;
    } catch (err) {
      console.warn("[Khorneflake] Loot-Radar Fehler:", err);
      return null;
    }
  }

  async _triggerDeepScan(battleId, btn, onDone) {
    const bid = String(battleId || "").trim();
    if (!bid || this._deepInFlight.has(bid)) return;
    this._deepInFlight.add(bid);
    if (btn) {
      btn.disabled = true;
      btn.textContent = "…";
    }
    try {
      const deepData = await callBackground({ type: "GET_LOOT_RADAR_DEEP", battleId: bid });
      if (deepData) {
        this._deepByBattle.set(bid, { data: deepData, ts: Date.now() });
        if (this._cachedLoot) {
          this._cachedLoot = mergeDeepLootBattle(this._cachedLoot, bid, deepData);
        }
      }
      if (typeof onDone === "function") onDone();
    } catch (err) {
      console.warn("[Khorneflake] Loot Deep-Scan Fehler:", err);
      if (btn && btn.isConnected) {
        btn.disabled = false;
        btn.textContent = "!";
        btn.title = err?.message || tr("Deep-Scan fehlgeschlagen", "Deep scan failed", "فشل الفحص الأعمق");
      }
    } finally {
      this._deepInFlight.delete(bid);
    }
  }

  /**
   * Rendert den Loot-Radar direkt in der aktiven Schlacht (/battle/<id>) in der Fortschrittsleiste.
   * Trennt Runden- und Schlacht-Pool (R/S), zeigt Auszahlungszeit und stale-Hinweis und
   * macht ohne belegten Pool-Abgleich bewusst keine ungesicherte "erreicht"-Aussage (Punkt B).
   */
  async renderInBattle(battleId) {
    if (!battleId) return;
    const lootData = await this._ensureLootData();
    if (!lootData) return;

    const poolMaps = lootData?.byBattleByPool?.[battleId];
    const combinedEntries = [];
    if (poolMaps) {
      for (const poolKey of ["round", "battle"]) {
        for (const it of Object.values(poolMaps[poolKey] || {})) {
          combinedEntries.push(it);
        }
      }
    } else if (lootData?.byBattle?.[battleId]) {
      combinedEntries.push(...Object.values(lootData.byBattle[battleId]));
    }

    if (combinedEntries.length === 0) {
      if (this._battleStripEl) {
        this._battleStripEl.remove();
        this._battleStripEl = null;
      }
      return;
    }

    // Gecachte Fortschrittsleiste weiterverwenden statt bei jedem Rescan alle div/section zu messen
    const barEl = this._battleBarEl?.isConnected ? this._battleBarEl : findBattleProgressBar(document);
    if (!barEl) return;
    this._battleId = battleId;
    this._battleBarEl = barEl;

    const bonusPct = bestBattleLootBonusPct(this._cachedContracts?.rows, battleId);
    const pills = combinedEntries
      .filter((it) => it && LOOT_TIERS[it.tier] && Number(it.need) > 0)
      .map((it) => {
        const meta = LOOT_TIERS[it.tier];
        const worthInfo = evaluateLootWorth(it, this._cachedFightCost, bonusPct, 0);
        return { ...it, meta, ...worthInfo };
      })
      .sort((a, b) => b.tier - a.tier || a.need - b.need)
      .slice(0, 6);
    if (pills.length === 0) return;

    // Punkt B5: Signatur enthaelt as_of, stale und alle Pillen-Werte -> frische Daten rendern immer neu
    const sig = `${lootData.as_of || ""}|${Boolean(lootData.stale)}|${lootData.source || ""}|${pills
      .map((p) => `${p.pool}:${p.tier}:${p.need}:${p.worth}:${Boolean(p.cut)}`)
      .join(",")}`;
    if (this._battleStripEl?.isConnected && this._lastBattleSig === sig) return;
    this._lastBattleSig = sig;

    if (!this._battleStripEl || !this._battleStripEl.isConnected) {
      const strip = document.createElement("div");
      strip.setAttribute("data-warera-overlay-id", `loot-battle-${battleId}`);
      strip.style.cssText =
        "margin-left:auto;display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px;max-width:100%;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
      if (getComputedStyle(barEl).display === "block") {
        this._savedBarStyle = {
          display: barEl.style.display,
          alignItems: barEl.style.alignItems,
          flexWrap: barEl.style.flexWrap,
          gap: barEl.style.gap
        };
        barEl.style.display = "flex";
        barEl.style.alignItems = "center";
        barEl.style.flexWrap = "wrap";
        barEl.style.gap = "6px";
      }
      barEl.appendChild(strip);
      this._battleStripEl = strip;
      this.mountedHosts.push(strip);
    }

    const earliestEnd = pills
      .map((p) => p.ends_at)
      .filter((v) => v != null)
      .sort((a, b) => Number(a) - Number(b))[0];
    const payoutText = formatLootPayoutHint(earliestEnd);

    const tooltip = pills
      .map((p) => {
        const poolLabel = p.pool === "round" ? tr("Runde", "Round", "جولة") : tr("Schlacht", "Battle", "معركة");
        const pHint = formatLootPayoutHint(p.ends_at);
        const pStr = pHint ? `, ${pHint}` : "";
        const cutStr = p.cut
          ? ` (${tr("Obergrenze, Rangliste läuft weiter", "upper bound, ranking continues below", "حد أقصى، الترتيب يستمر أدناه")})`
          : "";
        const worthStr = p.known
          ? ` (${tr("Wert", "val", "القيمة")} ~${p.itemValue.toFixed(1)} vs. ${tr("Gesamtkosten", "total cost", "التكلفة الإجمالية")} ~${p.damageCost.toFixed(1)} BTC)`
          : "";
        return `${p.meta.label} ${p.code} (${poolLabel}${pStr}): ${formatLootNeed(p)} DMG${cutStr}${worthStr}`;
      })
      .join(" | ");

    const demoPill =
      lootData.source === "demo"
        ? `<span style="display:inline-flex;align-items:center;padding:1.5px 5px;border-radius:999px;font-size:9.5px;font-weight:800;background:rgba(120,53,15,0.88);border:1px solid rgba(245,158,11,0.6);color:#fde68a;white-space:nowrap;">DEMO</span>`
        : "";
    const stalePill = lootData.stale
      ? `<span style="display:inline-flex;align-items:center;padding:1.5px 5px;border-radius:999px;font-size:9.5px;font-weight:700;background:rgba(120,53,15,0.75);border:1px solid rgba(245,158,11,0.45);color:#fde68a;white-space:nowrap;">${escapeHtml(tr("Cache", "Stale", "مؤقت"))}</span>`
      : "";
    const payoutBadge = payoutText
      ? `<span style="font-size:9.5px;color:#94a3b8;white-space:nowrap;">⏱ ${escapeHtml(payoutText)}</span>`
      : "";

    const pillsHtml = pills
      .map((p) => {
        const poolTag = p.pool === "round" ? tr("R", "R", "ج") : tr("S", "B", "م");
        return `
          <span style="display:inline-flex;align-items:center;gap:2.5px;padding:1.5px 5px;border-radius:999px;font-size:10px;font-weight:700;background:${p.meta.bg};${lootPillBorderCss(p)}color:${p.meta.color};white-space:nowrap;flex-shrink:0;">
            <span style="font-size:8.5px;opacity:0.85;">${escapeHtml(poolTag)}</span>
            ${escapeHtml(formatLootNeed(p))}
          </span>
        `;
      })
      .join("");

    const hasCut = lootData?.source !== "demo" && pills.some((p) => p.cut);
    const deepTitle = tr(
      "Tiefer lesen (bis ~500 Ränge)",
      "Deep scan (up to ~500 ranks)",
      "فحص أعمق (حتى ~500 مرتبة)"
    );
    const deepBtnHtml = hasCut
      ? `<button type="button" data-kf-loot-deep="${escapeHtml(battleId)}" title="${escapeHtml(deepTitle)}" style="display:inline-flex;align-items:center;justify-content:center;padding:1.5px 5px;border-radius:999px;font-size:9.5px;font-weight:700;background:rgba(30,41,59,0.92);border:1px solid rgba(148,163,184,0.45);color:#e2e8f0;cursor:pointer;white-space:nowrap;flex-shrink:0;">🔍</button>`
      : "";

    this._battleStripEl.title = tooltip;
    this._battleStripEl.innerHTML = `${demoPill}${stalePill}${payoutBadge}${pillsHtml}${deepBtnHtml}`;
    const deepBtn = this._battleStripEl.querySelector("[data-kf-loot-deep]");
    if (deepBtn) {
      deepBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        this._triggerDeepScan(battleId, deepBtn, () => {
          this._lastBattleSig = "";
          this.renderInBattle(battleId);
        });
      });
    }
  }

  async render() {
    pruneDisconnected(this.mountedHosts);

    const links = [...document.querySelectorAll('a[href^="/battle/"]')];
    if (links.length === 0) return;

    const lootData = await this._ensureLootData();
    if (!lootData) return;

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
          const poolLabel = it.pool === "round" ? tr("Runde", "Round", "جولة") : tr("Schlacht", "Battle", "معركة");
          const payoutHint = formatLootPayoutHint(it.ends_at);
          const payoutStr = payoutHint ? `, ${payoutHint}` : "";
          const cutStr = it.cut
            ? ` (${tr("Obergrenze, Rangliste läuft weiter", "upper bound, ranking continues below", "حد أقصى، الترتيب يستمر أدناه")})`
            : "";
          const staleStr = lootData?.stale ? ` [${tr("Cache", "stale", "مؤقت")}]` : "";
          const w = evaluateLootWorth(it, this._cachedFightCost, bonusPct);
          if (w.known) {
            const mark = w.worth ? "✓ " : "✕ ";
            const netSign = w.net >= 0 ? "+" : "";
            const worthStr = ` (${tr("Wert", "val", "القيمة")} ~${w.itemValue.toFixed(1)} vs. ${tr("Kosten", "cost", "التكلفة")} ~${w.damageCost.toFixed(1)} BTC, ${netSign}${w.net.toFixed(1)} BTC)`;
            return `${mark}${meta?.label || it.tier} ${it.code} (${poolLabel}${payoutStr}): ${formatLootNeed(it)} DMG${cutStr}${worthStr}${staleStr}`;
          }
          const val = Number(it.value ?? it.price ?? 0);
          const priceStr = val > 0 ? ` (~${val.toFixed(1)} BTC)` : "";
          return `${meta?.label || it.tier} ${it.code} (${poolLabel}${payoutStr}): ${formatLootNeed(it)} DMG${cutStr}${priceStr}${staleStr}`;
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
      const hasCut = lootData?.source !== "demo" && shownPills.some((p) => p.cut);
      const deepTitle = tr(
        "Tiefer lesen (bis ~500 Ränge)",
        "Deep scan (up to ~500 ranks)",
        "فحص أعمق (حتى ~500 مرتبة)"
      );
      const deepBtnHtml = hasCut
        ? `<button type="button" data-kf-loot-deep="${escapeHtml(battleId)}" title="${escapeHtml(deepTitle)}" style="display:inline-flex;align-items:center;justify-content:center;padding:${pad};border-radius:999px;font-size:${fontSize};font-weight:700;background:rgba(30,41,59,0.95);border:1px solid rgba(148,163,184,0.5);color:#e2e8f0;cursor:pointer;white-space:nowrap;flex-shrink:0;">🔍</button>`
        : "";
      bar.innerHTML =
        demoPill +
        shownPills
        .map(
          (p) => `
          <span style="display:inline-flex;align-items:center;gap:2px;padding:${pad};border-radius:999px;font-size:${fontSize};font-weight:700;background:${p.meta.bg};${lootPillBorderCss(p)}color:${p.meta.color};white-space:nowrap;flex-shrink:0;">
            <span style="width:4.5px;height:4.5px;border-radius:50%;background:${p.meta.color};display:inline-block;"></span>
            ${escapeHtml(formatLootNeed(p))}
          </span>
        `
        )
        .join("") +
        deepBtnHtml;

      const deepBtn = bar.querySelector("[data-kf-loot-deep]");
      if (deepBtn) {
        deepBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          this._triggerDeepScan(battleId, deepBtn, () => {
            wrap.remove();
            card.removeAttribute("data-warera-loot-enhanced");
            this.render();
          });
        });
      }

      wrap.appendChild(bar);
      card.setAttribute("data-warera-loot-enhanced", "1");
      card.appendChild(wrap);
      this.mountedHosts.push(wrap);
    }
  }
}
