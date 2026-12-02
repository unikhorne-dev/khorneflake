// Modul 6: Battle-Overlay beim Hover ueber den jeweiligen Attack-/Defend-Button
// Beruecksichtigt live den Seiten-Bonus (+35% / +20%), das seitenabhaengige Kopfgeld (Bounty)
// sowie moegliche Vertragsertraege (MU-Contracts) fuer genau die gehoverte Seite.

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, formatNumber } from "../styles.js";
import { DOM_SELECTORS, detectCurrentPlayerFromDom } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

/**
 * Bewertet den Efficiency-Grade fuer die Farbcodierung.
 * Exportiert fuer direkte Unit-Tests.
 */
export function getBattleGradeClass(grade) {
  const g = String(grade || "").trim().toUpperCase();
  if (g === "S" || g === "A") return "we-badge--pos";
  if (g === "B") return "we-badge--info";
  if (g === "C") return "we-badge--warn";
  return "we-badge--neg";
}

/**
 * Formatiert Plus/Minus pro Hit aus /api/war/fight-cost (Basis ohne Seiten-Override).
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatHitProfit(fightCost) {
  if (!fightCost?.pass || !fightCost.pass.hits) return null;
  const val = Number(fightCost.pass.profit_per_hit ?? 0);
  const cost = Number(fightCost.pass.cost_per_hit ?? 0);
  const inc = Number(fightCost.pass.income_per_hit ?? 0);
  const positive = val >= 0;
  const sign = positive ? "+" : "";
  return {
    positive,
    text: `${sign}${val.toFixed(2)} BTC/Hit`,
    tooltip: `${tr("Erlös", "Income", "العائد")} ${inc.toFixed(2)} − ${tr("Kosten", "Cost", "التكلفة")} ${cost.toFixed(2)} BTC/Hit`
  };
}

/**
 * Berechnet DPH, Burst, 24h-Potenzial, Kopfgeld-/Vertragsertrag und Netto-BTC/Hit
 * fuer eine konkrete Battle-Seite (attacker | defender) inkl. deren DOM-Bonus (+35% / +20%).
 * Exportiert fuer direkte Unit-Tests.
 */
export function computeSideBattleProjection(fightCost, battleData, side, bonusPct = 0, playerMuId = null) {
  if (!fightCost?.pass || !fightCost.pass.hits) return null;

  const mult = 1 + Math.max(0, Number(bonusPct || 0)) / 100;
  const hitsPass = Number(fightCost.pass.hits || 0);
  const hitsDay = Number(fightCost.day?.hits || 0);
  const baseDph = Number(fightCost.dph || 0);

  const effectiveDph = Math.round(baseDph * mult);
  const effectiveBurst = Math.round(effectiveDph * hitsPass);
  const effective24h = hitsDay > 0 ? Math.round(effectiveDph * hitsDay) : Math.round(Number(fightCost.day?.damage || 0) * mult);

  const sideInfo = battleData?.sides?.[side] || {};
  const bountyPer1k = Number(sideInfo.bounty_per_1k || 0);
  const bountyPool = Number(sideInfo.bounty_pool || 0);

  // Vertrag zaehlt nur als sichere Einnahme, wenn er fuer die eigene MU laeuft/gewonnen ist.
  const muId = String(playerMuId || fightCost?.player?.mu || "").trim();
  const contracts = Array.isArray(sideInfo.contracts) ? sideInfo.contracts : [];
  let ownContractPer1k = 0;
  let possibleContractPer1k = Number(sideInfo.contract_per_1k || 0);
  if (muId && contracts.length > 0) {
    for (const c of contracts) {
      if (c?.winner_mu && String(c.winner_mu) === muId && Number(c.per_1k) > ownContractPer1k) {
        ownContractPer1k = Number(c.per_1k);
      }
    }
  } else if (muId && sideInfo.contract_winner_mu && String(sideInfo.contract_winner_mu) === muId) {
    ownContractPer1k = possibleContractPer1k;
  }

  const contractConfirmed = ownContractPer1k > 0;
  const contractPer1k = contractConfirmed ? ownContractPer1k : possibleContractPer1k;

  const costPerHit = Number(fightCost.pass.cost_per_hit || 0);
  const btc = fightCost.pass.btc || {};
  const lootPerHit =
    hitsPass > 0
      ? (Number(btc.cases || 0) + Number(btc.spoils || 0)) / hitsPass
      : 0;

  const bountyPerHit = (effectiveDph / 1000) * bountyPer1k;
  const contractPerHit = contractConfirmed ? (effectiveDph / 1000) * ownContractPer1k : 0;
  const incomePerHit = bountyPerHit + contractPerHit + lootPerHit;
  const profitPerHit = incomePerHit - costPerHit;

  const rawBurstBounty = (effectiveBurst / 1000) * bountyPer1k;
  const burstBounty = bountyPool > 0 ? Math.min(rawBurstBounty, bountyPool) : rawBurstBounty;
  const burstContract = (effectiveBurst / 1000) * contractPer1k;

  return {
    side,
    country: sideInfo.country || (side === "attacker" ? battleData?.battle?.attacker : battleData?.battle?.defender) || side,
    bonusPct: Number(bonusPct || 0),
    effectiveDph,
    hitsPass: Math.round(hitsPass),
    effectiveBurst,
    effective24h,
    bountyPer1k,
    bountyPool,
    bountiesLoaded: battleData?.bounties_loaded !== false,
    auctionsLoaded: battleData?.auctions_loaded !== false,
    contractPer1k,
    contractConfirmed,
    burstBounty,
    burstContract,
    costPerHit,
    incomePerHit,
    profitPerHit,
    positive: profitPerHit >= 0
  };
}

export const FRESH_REFRESH_COOLDOWN_MS = 60_000;
const EQUIP_CODE_RE = /(?:knife|gun|rifle|sniper|tank|jet|helmet|chest|pants|gloves|boots|ammo)/i;

/**
 * Prueft, ob ein erneuter fresh=1-Abruf nach Ablauf der 60-Sekunden-Grenze erlaubt ist.
 * Exportiert fuer direkte Unit-Tests.
 */
export function canTriggerFreshRefresh(lastFreshAt, now = Date.now()) {
  return !lastFreshAt || now - Number(lastFreshAt) >= FRESH_REFRESH_COOLDOWN_MS;
}

/**
 * Liest eine kompakte Signatur nur der eigenen Ausruestungs-/Munitions-Icons im Battle-Panel
 * (ignoriert Food, Cases, Beute-Drops und fremde Icons).
 */
export function readBattleEquipmentSignature(doc = document) {
  const panel = doc.querySelector(DOM_SELECTORS.panelScrollContainer) || doc;
  const imgs = [...panel.querySelectorAll('img[src*="/images/itemsv2/"][alt]')];
  const codes = [];
  for (const img of imgs) {
    const alt = (img.getAttribute("alt") || "").trim().toLowerCase();
    if (!EQUIP_CODE_RE.test(alt)) continue;
    codes.push(alt);
    if (codes.length >= 8) break;
  }
  return codes.sort().join("|");
}

function formatCacheAge(asOfSec) {
  if (!asOfSec) return "";
  const ageMin = Math.max(0, Math.round((Date.now() / 1000 - Number(asOfSec)) / 60));
  return ageMin === 0 ? "gerade eben" : `vor ${ageMin}m`;
}

/**
 * Findet beide Kampf-Button-Bereiche (Defender & Attacker) geometrisch ueber dieselbe
 * horizontale Zeile wie der VERTEIDIGEN/ANGREIFEN-Button.
 * Funktioniert unabhaengig von DOM-Verschachtelung, auch fuer <button disabled> oder <div>-Buttons mit Schloss+Flagge.
 */
function findBattleSideTargets(doc = document) {
  const buttons = [...doc.querySelectorAll("button")];
  const primary = buttons.find((b) =>
    /verteidigen|defend|angreifen|attack/i.test((b.textContent || "").trim())
  );
  if (!primary) return [];

  const pRect = primary.getBoundingClientRect();
  if (pRect.width < 30 || pRect.height < 20) return [];

  const primaryText = (primary.textContent || "").trim();
  const primarySide = /verteidigen|defend/i.test(primaryText) ? "defender" : "attacker";
  const otherSide = primarySide === "defender" ? "attacker" : "defender";

  // Liest den zugehoerigen "+35%" / "+20%" Bonus aus dem naechsten schmalen Wrapper ueber dem Button
  const extractBonusForBox = (el, boxRect) => {
    let cur = el;
    for (let i = 0; i < 4 && cur; i += 1) {
      const cr = cur.getBoundingClientRect();
      // Nicht ueber beide Buttons gleichzeitig hinauswachsen
      if (cr.width > boxRect.width + 80) break;
      const m = (cur.textContent || "").match(/\+(\d+(?:[.,]\d+)?)\s*%/);
      if (m) return Number(m[1].replace(",", "."));
      cur = cur.parentElement;
    }
    return 0;
  };

  const targets = [
    {
      el: primary,
      btn: primary,
      side: primarySide,
      bonusPct: extractBonusForBox(primary, pRect)
    }
  ];

  // 1) Zweiten Button auf derselben horizontalen Zeile suchen (inkl. disabled Buttons)
  let otherEl = buttons.find((b) => {
    if (b === primary) return false;
    const r = b.getBoundingClientRect();
    const sameRow = Math.abs(r.top - pRect.top) < 48 && Math.abs(r.bottom - pRect.bottom) < 48;
    const beside = r.left >= pRect.right - 12 || r.right <= pRect.left + 12;
    return sameRow && beside && r.width >= 36 && r.height >= 26;
  });

  // 2) Fallback: falls der gesperrte Angriffs-Button ein <div> mit Flaggen-Bild statt <button> ist
  if (!otherEl) {
    const flags = [...doc.querySelectorAll('img[alt$=" flag"]')];
    const sideFlag = flags.find((img) => {
      if (primary.contains(img)) return false;
      const r = img.getBoundingClientRect();
      const sameRow = r.top >= pRect.top - 24 && r.bottom <= pRect.bottom + 24;
      const beside = r.left >= pRect.right - 12 || r.right <= pRect.left + 12;
      return sameRow && beside && r.width > 8;
    });
    if (sideFlag) {
      let box = sideFlag.parentElement;
      for (let i = 0; i < 3 && box; i += 1) {
        const br = box.getBoundingClientRect();
        if (br.width >= 40 && br.height >= 26 && br.width <= 260) {
          otherEl = box;
          break;
        }
        box = box.parentElement;
      }
    }
  }

  if (otherEl) {
    const oRect = otherEl.getBoundingClientRect();
    targets.push({
      el: otherEl,
      btn: otherEl,
      side: otherSide,
      bonusPct: extractBonusForBox(otherEl, oRect)
    });
  }

  return targets;
}

export class BattleOverlayModule {
  constructor() {
    this.host = null;
    this.shadow = null;
    this.lastBattleId = null;
    this.lastEquipSig = "";
    this.battleData = null;
    this.fightCost = null;
    this.projections = { attacker: null, defender: null };
    this.cachedTargets = [];
    this.activeSide = null;
    this.boundListeners = false;
    this._refreshTimer = null;
    this._lastFreshAt = 0;
    this._moveRaf = null;
    this._onPointerMove = this._onPointerMove.bind(this);
  }

  clear() {
    clearTimeout(this._refreshTimer);
    cancelAnimationFrame(this._moveRaf);
    if (this.boundListeners) {
      document.removeEventListener("pointermove", this._onPointerMove, true);
      this.boundListeners = false;
    }
    if (this.host) {
      this.host.remove();
      this.host = null;
      this.shadow = null;
    }
    this.lastBattleId = null;
    this.lastEquipSig = "";
    this.battleData = null;
    this.fightCost = null;
    this.projections = { attacker: null, defender: null };
    this.cachedTargets = [];
    this.activeSide = null;
  }

  _refreshTargets() {
    this.cachedTargets = findBattleSideTargets(document);
    return this.cachedTargets;
  }

  _readSideBonusesFromDom() {
    const bonuses = { defender: 0, attacker: 0 };
    const targets = this._refreshTargets();
    for (const t of targets) {
      if (t.bonusPct > bonuses[t.side]) {
        bonuses[t.side] = t.bonusPct;
      }
    }
    return bonuses;
  }

  /**
   * Berechnet die Projektionen beim Oeffnen der Schlacht direkt fuer beide Parteien vorab,
   * damit beim Hovern ueber VERTEIDIGEN / ANGREIFEN nur noch die jeweilige Partei angezeigt wird.
   */
  _precomputeBothSides() {
    const bonuses = this._readSideBonusesFromDom();
    const playerMuId = this.fightCost?.player_mu_id || null;
    this.projections = {
      defender: computeSideBattleProjection(this.fightCost, this.battleData, "defender", bonuses.defender, playerMuId),
      attacker: computeSideBattleProjection(this.fightCost, this.battleData, "attacker", bonuses.attacker, playerMuId)
    };
  }

  checkEquipmentChange(battleId) {
    if (!this.host || !battleId || this.lastBattleId !== battleId) return;
    if (this.fightCost && this.battleData) {
      const bonuses = this._readSideBonusesFromDom();
      if (
        (bonuses.defender && this.projections.defender?.bonusPct !== bonuses.defender) ||
        (bonuses.attacker && this.projections.attacker?.bonusPct !== bonuses.attacker)
      ) {
        this._precomputeBothSides();
      }
    }

    const sig = readBattleEquipmentSignature(document);
    if (!sig || sig === this.lastEquipSig) return;
    // Erst nach Ablauf der 60s-Sperre die neue Signatur uebernehmen, damit ein Wechsel
    // innerhalb des Cooldowns beim naechsten Durchlauf noch nachgeholt wird.
    if (!canTriggerFreshRefresh(this._lastFreshAt)) return;
    this.lastEquipSig = sig;

    clearTimeout(this._refreshTimer);
    this._refreshTimer = setTimeout(() => {
      if (!canTriggerFreshRefresh(this._lastFreshAt)) return;
      this._lastFreshAt = Date.now();
      this.render(battleId, true);
    }, 650);
  }

  async render(battleId, forceRefresh = false) {
    if (!battleId) return;
    if (!forceRefresh && this.host && this.lastBattleId === battleId && document.contains(this.host)) return;

    const currentPlayer = detectCurrentPlayerFromDom(document);
    this.lastBattleId = battleId;
    this.lastEquipSig = readBattleEquipmentSignature(document);

    if (!this.host) {
      const { host, shadow } = createShadowHost("battle-bar");
      const popover = document.createElement("div");
      popover.className = "we-battle-popover";
      shadow.appendChild(popover);

      // Mobile/Touch-Leiste (auf Desktop per CSS ausgeblendet, auf Touch-Geraeten direkt antippbar)
      const touchBar = document.createElement("div");
      touchBar.className = "we-battle-touch-bar";
      touchBar.innerHTML = `
        <button type="button" class="we-battle-touch-btn" data-side="defender">🛡 Def</button>
        <button type="button" class="we-battle-touch-btn" data-side="attacker">⚔ Atk</button>
      `;
      touchBar.addEventListener("click", (ev) => {
        const btn = ev.target?.closest?.("[data-side]");
        if (!btn) return;
        const side = btn.getAttribute("data-side");
        this._toggleTouchSide(side);
      });
      shadow.appendChild(touchBar);

      document.documentElement.appendChild(host);
      this.host = host;
      this.shadow = shadow;
    }

    if (!this.boundListeners) {
      document.addEventListener("pointermove", this._onPointerMove, true);
      this.boundListeners = true;
    }

    try {
      const [battleData, fightCost] = await Promise.all([
        callBackground({ type: "GET_BATTLE", battleId }),
        callBackground({
          type: "GET_FIGHT_COST",
          userId: currentPlayer.id || "",
          forceRefresh
        }).catch(() => null)
      ]);
      this.battleData = battleData;
      // Bei 429/Fehler beim Nachladen (forceRefresh) die vorherigen Werte nicht verwerfen
      if (fightCost) {
        this.fightCost = fightCost;
      }
      this._precomputeBothSides();
    } catch (err) {
      console.warn("[Khorneflake] Battle-Daten Fehler:", err);
    }
  }

  _toggleTouchSide(side) {
    const pop = this.shadow?.querySelector(".we-battle-popover");
    const btns = this.shadow?.querySelectorAll(".we-battle-touch-btn") || [];
    if (!pop) return;

    if (this.activeSide === side && pop.classList.contains("is-pinned")) {
      this.activeSide = null;
      pop.classList.remove("is-visible", "is-pinned");
      btns.forEach((b) => b.classList.remove("is-active"));
      return;
    }

    this.activeSide = side;
    btns.forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-side") === side));
    const target = this.cachedTargets.find((t) => t.side === side);
    this._showPopover({
      btn: target?.btn || null,
      side,
      bonusPct: target?.bonusPct || 0,
      pinned: true
    });
  }

  _onPointerMove(ev) {
    if (document.hidden || ev.pointerType === "touch") return;
    const x = ev.clientX;
    const y = ev.clientY;
    if (this._moveRaf) return;
    this._moveRaf = requestAnimationFrame(() => {
      this._moveRaf = null;
      // Gecachte Button-Elemente nutzen; nur neu suchen, falls noch leer oder aus DOM entfernt
      if (
        this.cachedTargets.length === 0 ||
        this.cachedTargets.some((t) => !t.el?.isConnected)
      ) {
        this._refreshTargets();
      }
      let hit = null;
      for (const t of this.cachedTargets) {
        const r = t.el.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
          hit = t;
          break;
        }
      }
      if (hit) {
        if (this.activeSide !== hit.side) {
          this.activeSide = hit.side;
          this._showPopover(hit);
        }
      } else if (this.activeSide) {
        this.activeSide = null;
        this.shadow?.querySelector(".we-battle-popover")?.classList.remove("is-visible");
      }
    });
  }

  _showPopover({ btn, side, bonusPct, pinned = false }) {
    const pop = this.shadow?.querySelector(".we-battle-popover");
    if (!pop) return;

    // Vorberechnete Projektion fuer diese Partei verwenden (nur bei Bonus-Abweichung aktualisieren)
    let proj = this.projections[side];
    if (!proj || (bonusPct && proj.bonusPct !== bonusPct)) {
      proj = computeSideBattleProjection(
        this.fightCost,
        this.battleData,
        side,
        bonusPct,
        this.fightCost?.player_mu_id || null
      );
      this.projections[side] = proj;
    }
    const sideLabel =
      side === "defender" ? tr("VERTEIDIGEN", "DEFEND", "دفاع") : tr("ANGREIFEN", "ATTACK", "هجوم");

    if (!proj) {
      pop.innerHTML = `<div style="color:#94a3b8;font-size:12px;">${escapeHtml(tr(`Lade Schadenspotenzial für ${sideLabel}...`, `Loading damage projection for ${sideLabel}...`, `جاري تحميل توقعات الضرر لـ ${sideLabel}...`))}</div>`;
    } else {
      const sign = proj.positive ? "+" : "";
      const bountyText =
        proj.bountyPer1k > 0
          ? `${proj.bountyPer1k.toFixed(2)} /1k (Burst ~${proj.burstBounty.toFixed(1)} BTC)`
          : proj.bountiesLoaded
            ? tr("Kein Kopfgeld", "No bounty", "لا توجد مكافأة")
            : tr("Kopfgeld nicht geladen", "Bounty unavailable", "المكافأة غير متاحة");
      const contractText =
        proj.contractPer1k > 0
          ? `${proj.contractPer1k.toFixed(2)} /1k (Burst ~${proj.burstContract.toFixed(1)} BTC)`
          : null;

      const isDemo = this.battleData?.source === "demo" || this.fightCost?.source === "demo";
      pop.innerHTML = `
        <div class="we-battle-hud__row" style="justify-content:space-between;">
          <div class="we-battle-hud__row">
            <span class="we-bar__brand">${escapeHtml(sideLabel)} · ${escapeHtml(proj.country)}</span>
            ${isDemo ? `<span class="we-badge we-badge--demo">DEMO</span>` : ""}
            ${proj.bonusPct > 0 ? `<span class="we-badge we-badge--pos">+${escapeHtml(proj.bonusPct)}% Bonus</span>` : ""}
          </div>
          <span class="we-badge ${proj.positive ? "we-badge--pos" : "we-badge--neg"}">
            ${sign}${proj.profitPerHit.toFixed(2)} BTC/Hit
          </span>
        </div>

        <div class="we-battle-hud__row">
          <div class="we-metric">
            <span class="we-metric__label">${escapeHtml(tr("DPH (inkl. Bonus)", "DPH (incl. bonus)", "الضرر/ضربة (شامل المكافأة)"))}</span>
            <span class="we-metric__value">${formatNumber(proj.effectiveDph)}</span>
          </div>
          <div class="we-metric">
            <span class="we-metric__label">Burst (${escapeHtml(proj.hitsPass)} Hits)</span>
            <span class="we-metric__value">${formatNumber(proj.effectiveBurst)}</span>
          </div>
          <div class="we-metric">
            <span class="we-metric__label">${escapeHtml(tr("24h Potenzial", "24h Potential", "إمكانات 24 ساعة"))}</span>
            <span class="we-metric__value">${formatNumber(proj.effective24h)}</span>
          </div>
        </div>

        <div class="we-battle-hud__row" style="justify-content:space-between;font-size:11px;color:#cbd5e1;border-top:1px solid rgba(148,163,184,0.16);padding-top:6px;">
          <span>${escapeHtml(tr("Kopfgeld", "Bounty", "المكافأة"))}: <strong>${escapeHtml(bountyText)}</strong></span>
          ${
            contractText
              ? `<span>${escapeHtml(proj.contractConfirmed ? tr("Vertrag", "Contract", "العقد") : tr("Vertrag (möglich)", "Contract (possible)", "العقد (محتمل)"))}: <strong style="color:#7dd3fc;">${escapeHtml(contractText)}</strong></span>`
              : ""
          }
        </div>

        <div class="we-battle-hud__row" style="justify-content:space-between;font-size:10.5px;color:#94a3b8;">
          <span>${escapeHtml(tr("Erlös", "Income", "العائد"))} ${proj.incomePerHit.toFixed(2)} − ${escapeHtml(tr("Kosten", "Cost", "التكلفة"))} ${proj.costPerHit.toFixed(2)} · ${escapeHtml(this.fightCost?.loadout?.weapon || "–")}</span>
          <span>${escapeHtml(formatCacheAge(this.fightCost?.as_of))}</span>
        </div>
      `;
    }

    if (btn && !pinned) {
      const rect = btn.getBoundingClientRect();
      const popWidth = 372;
      const popHeight = 175;
      const left = Math.max(12, Math.min(window.innerWidth - popWidth - 12, rect.left + rect.width / 2 - popWidth / 2));
      const top = rect.top - popHeight - 10 > 12 ? rect.top - popHeight - 10 : Math.min(window.innerHeight - popHeight - 12, rect.bottom + 10);
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }
    pop.classList.toggle("is-pinned", Boolean(pinned));
    pop.classList.add("is-visible");
  }
}
