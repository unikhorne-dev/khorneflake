// Modul 11: Loot-Radar in der Kampf-Uebersicht (/battles) und direkt in der Schlacht (/battle/<id>)
// Zeigt die guenstigsten Loot-Einstiege je Seltenheit (Gruen bis Mythic) aus GET /api/loot
// sowie in der Schlacht das aktuell erreichte Loot-Item anhand des eigenen Schadens.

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
 * Parst kompakte Schadenszahlen wie "30.55k", "1.2M", "850" oder "12,4k".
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
 * Liest den eigenen Schlacht-Schaden aus der Fortschrittsleiste unter dem Angriff/Verteidigen-Button.
 * Die Leiste zeigt typischerweise: [Hits] [Schaden, z.B. 30.55k] [Kisten].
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
  if (nums.length >= 2) return nums[1];
  if (nums.length === 1) return nums[0];
  return null;
}

/**
 * Bestimmt anhand des eigenen Schadens, welche Loot-Stufe aktuell erreicht ist und was als naechstes fehlt.
 */
export function resolveReachedLootTier(tierMap, playerDamage) {
  if (!tierMap || typeof tierMap !== "object") {
    return { reached: [], highest: null, next: null, remainingToNext: 0 };
  }
  const entries = Object.values(tierMap)
    .filter((it) => it && LOOT_TIERS[it.tier] && Number(it.need) > 0)
    .map((it) => ({ ...it, meta: LOOT_TIERS[it.tier] }));

  if (playerDamage == null || !Number.isFinite(Number(playerDamage)) || Number(playerDamage) < 0) {
    const next = entries.slice().sort((a, b) => a.need - b.need)[0] || null;
    return { reached: [], highest: null, next, remainingToNext: next ? next.need : 0 };
  }

  const dmg = Number(playerDamage);
  const reached = entries
    .filter((it) => dmg >= Number(it.need))
    .sort((a, b) => b.tier - a.tier || a.need - b.need);
  const highest = reached[0] || null;
  const unreached = entries
    .filter((it) => dmg < Number(it.need))
    .sort((a, b) => a.need - b.need || b.tier - a.tier);
  const next = unreached[0] || null;
  const remainingToNext = next ? Math.max(0, Number(next.need) - dmg) : 0;

  return { reached, highest, next, remainingToNext };
}

/**
 * Findet in /battle/<id> die kompakte Fortschrittsleiste direkt unter den Angriff/Verteidigen-Buttons.
 */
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

    const dmg = extractPlayerBattleDamage(el);
    if (dmg === null) continue;
    // Bevorzuge den breiten Zeilen-Container direkt unter den Buttons (nahe btnBottom, volle Breite)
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

export class LootRadarOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this._cachedLoot = null;
    this._cachedFightCost = null;
    this._cachedContracts = null;
    this._cachedAt = 0;
    this._battleBarEl = null;
    this._battleStripEl = null;
    this._battleId = null;
    this._lastBattleDmg = undefined;
    this._battlePollTimer = null;
  }

  clear() {
    if (this._battlePollTimer) {
      clearInterval(this._battlePollTimer);
      this._battlePollTimer = null;
    }
    if (this._battleStripEl) {
      this._battleStripEl.remove();
      this._battleStripEl = null;
    }
    this._battleBarEl = null;
    this._battleId = null;
    this._lastBattleDmg = undefined;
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
      const [freshLoot, freshCost, freshContracts] = await Promise.all([
        callBackground({ type: "GET_LOOT_RADAR" }),
        callBackground({ type: "GET_FIGHT_COST", detectedId }).catch(() => null),
        callBackground({ type: "GET_PLAYER_CONTRACTS", detectedId }).catch(() => null)
      ]);
      this._cachedLoot = freshLoot;
      this._cachedFightCost = freshCost && !freshCost.error ? freshCost : null;
      this._cachedContracts = freshContracts && !freshContracts.error ? freshContracts : null;
      this._cachedAt = Date.now();
      return freshLoot;
    } catch (err) {
      console.warn("[Khorneflake] Loot-Radar Fehler:", err);
      return null;
    }
  }

  _buildTooltip(tierMap, bonusPct, playerDamage = null) {
    return Object.values(tierMap)
      .sort((a, b) => b.tier - a.tier)
      .map((it) => {
        const meta = LOOT_TIERS[it.tier];
        const poolLabel = it.pool === "round" ? tr("Runde", "Round", "جولة") : tr("Schlacht", "Battle", "معركة");
        const reached = playerDamage != null && playerDamage >= Number(it.need);
        const reachPrefix = reached ? "[✓] " : "";
        const missingStr =
          playerDamage != null && !reached
            ? ` (${tr("noch", "need", "متبقي")} +${formatNumber(Math.max(0, Number(it.need) - playerDamage))})`
            : "";
        const w = evaluateLootWorth(it, this._cachedFightCost, bonusPct);
        if (w.known) {
          const mark = w.worth ? "✓ " : "✕ ";
          const netSign = w.net >= 0 ? "+" : "";
          const worthStr = ` (${tr("Wert", "val", "القيمة")} ~${w.itemValue.toFixed(1)} vs. ${tr("Kosten", "cost", "التكلفة")} ~${w.damageCost.toFixed(1)} BTC, ${netSign}${w.net.toFixed(1)} BTC)`;
          return `${reachPrefix}${mark}${meta?.label || it.tier} ${it.code} (${poolLabel}): ${formatNumber(it.need)} DMG${missingStr}${worthStr}`;
        }
        const val = Number(it.value ?? it.price ?? 0);
        const priceStr = val > 0 ? ` (~${val.toFixed(1)} BTC)` : "";
        return `${reachPrefix}${meta?.label || it.tier} ${it.code} (${poolLabel}): ${formatNumber(it.need)} DMG${missingStr}${priceStr}`;
      })
      .join(" | ");
  }

  /**
   * Rendert den Loot-Radar direkt in der aktiven Schlacht (/battle/<id>)
   * in der Fortschrittsleiste unter dem Angriff/Verteidigen-Button inkl. aktuell erreichtem Item.
   */
  async renderInBattle(battleId) {
    if (!battleId) return;
    const lootData = await this._ensureLootData();
    const tierMap = lootData?.byBattle?.[battleId];
    if (!tierMap) {
      if (this._battleStripEl) {
        this._battleStripEl.remove();
        this._battleStripEl = null;
      }
      return;
    }

    const barEl = findBattleProgressBar(document);
    if (!barEl) return;

    this._battleId = battleId;
    this._battleBarEl = barEl;
    const playerDamage = extractPlayerBattleDamage(barEl);

    if (
      this._battleStripEl &&
      this._battleStripEl.isConnected &&
      this._lastBattleDmg === playerDamage
    ) {
      return;
    }
    this._lastBattleDmg = playerDamage;

    const bonusPct = bestBattleLootBonusPct(this._cachedContracts?.rows, battleId);
    const pills = selectBattleLootPills(tierMap, 5, this._cachedFightCost, bonusPct)
      .sort((a, b) => b.tier - a.tier);
    if (pills.length === 0) return;

    const progress = resolveReachedLootTier(tierMap, playerDamage);
    const tooltip = this._buildTooltip(tierMap, bonusPct, playerDamage);

    if (!this._battleStripEl || !this._battleStripEl.isConnected) {
      const strip = document.createElement("div");
      strip.setAttribute("data-warera-overlay-id", `loot-battle-${battleId}`);
      strip.style.cssText =
        "margin-left:auto;display:inline-flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px;max-width:100%;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
      if (getComputedStyle(barEl).display === "block") {
        barEl.style.display = "flex";
        barEl.style.alignItems = "center";
        barEl.style.flexWrap = "wrap";
        barEl.style.gap = "6px";
      }
      barEl.appendChild(strip);
      this._battleStripEl = strip;
      this.mountedHosts.push(strip);
    }

    let statusHtml = "";
    if (progress.highest) {
      const hm = progress.highest.meta;
      const itemLabel = progress.highest.code ? `${hm.label} · ${progress.highest.code}` : hm.label;
      statusHtml = `<span style="display:inline-flex;align-items:center;gap:3px;padding:1.5px 6px;border-radius:999px;font-size:10px;font-weight:800;background:${hm.bg};border:1px solid ${hm.color};color:${hm.color};white-space:nowrap;">✓ ${escapeHtml(itemLabel)}</span>`;
    } else if (playerDamage != null && playerDamage > 0 && progress.next) {
      const nm = progress.next.meta;
      statusHtml = `<span style="display:inline-flex;align-items:center;gap:3px;padding:1.5px 6px;border-radius:999px;font-size:10px;font-weight:700;background:rgba(15,23,42,0.85);border:1px solid rgba(148,163,184,0.35);color:#cbd5e1;white-space:nowrap;">${escapeHtml(tr("Nächstes", "Next", "التالي"))}: <span style="color:${nm.color};">${escapeHtml(nm.label)}</span> +${escapeHtml(formatNumber(progress.remainingToNext))}</span>`;
    }

    const pillsHtml = pills
      .map((p) => {
        const isReached = playerDamage != null && playerDamage >= Number(p.need);
        const dot = isReached
          ? `<span style="font-size:9px;line-height:1;color:${p.meta.color};">✓</span>`
          : `<span style="width:4.5px;height:4.5px;border-radius:50%;background:${p.meta.color};display:inline-block;"></span>`;
        const extraGlow = isReached ? "filter:brightness(1.18);" : "opacity:0.9;";
        return `
          <span style="display:inline-flex;align-items:center;gap:2.5px;padding:1.5px 5px;border-radius:999px;font-size:10px;font-weight:700;background:${p.meta.bg};${lootPillBorderCss(p)}color:${p.meta.color};white-space:nowrap;flex-shrink:0;${extraGlow}">
            ${dot}
            ${escapeHtml(formatNumber(p.need))}
          </span>
        `;
      })
      .join("");

    this._battleStripEl.title = tooltip;
    this._battleStripEl.innerHTML = `${statusHtml}${pillsHtml}`;

    if (!this._battlePollTimer) {
      this._battlePollTimer = setInterval(() => {
        if (document.hidden || !this._battleId || !this._battleBarEl?.isConnected) return;
        const dmgNow = extractPlayerBattleDamage(this._battleBarEl);
        if (dmgNow !== this._lastBattleDmg) {
          this.renderInBattle(this._battleId);
        }
      }, 2_000);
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
          const w = evaluateLootWorth(it, this._cachedFightCost, bonusPct);
          if (w.known) {
            const mark = w.worth ? "✓ " : "✕ ";
            const netSign = w.net >= 0 ? "+" : "";
            const worthStr = ` (${tr("Wert", "val", "القيمة")} ~${w.itemValue.toFixed(1)} vs. ${tr("Kosten", "cost", "التكلفة")} ~${w.damageCost.toFixed(1)} BTC, ${netSign}${w.net.toFixed(1)} BTC)`;
            return `${mark}${meta?.label || it.tier} ${it.code} (${poolLabel}): ${formatNumber(it.need)} DMG${worthStr}`;
          }
          const val = Number(it.value ?? it.price ?? 0);
          const priceStr = val > 0 ? ` (~${val.toFixed(1)} BTC)` : "";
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
        "pointer-events:auto;display:inline-flex;flex-wrap:nowrap;align-items:center;gap:3px;max-width:100%;overflow:hidden;padding:2px 4px;border-radius:7px;background:rgba(11,17,32,0.92);border:1px solid rgba(148,163,184,0.28);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
      bar.title = tooltip;
      const fontSize = isNarrowCard ? "8.5px" : "9.5px";
      const pad = isNarrowCard ? "1px 3px" : "1px 4px";
      bar.innerHTML = shownPills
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
