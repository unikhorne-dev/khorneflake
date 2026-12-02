// Modul 9: Söldner-Ausschreibungen (Auctions) auf /battles
// Berechnet fuer jede Ausschreibungs-Karte live den persoenlichen Ertrag (Netto BTC/Hit,
// Netto im eigenen Burst, Break-Even / 1M) anhand von /api/war/fight-cost.

import { callBackground } from "../bridge.js";
import { pruneDisconnected } from "../styles.js";
import { detectCurrentPlayerFromDom } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

/**
 * Parst kompakte Zahlen wie "3M", "15M", "1.65k", "50", "110.5".
 * Exportiert fuer direkte Unit-Tests.
 */
export function parseCompactNumber(raw) {
  if (raw == null) return 0;
  const s = String(raw).trim().replace(",", ".");
  const m = s.match(/^(\d+(?:\.\d+)?)\s*([kmb])?$/i);
  if (!m) return 0;
  const val = Number(m[1]);
  const unit = (m[2] || "").toLowerCase();
  if (unit === "k") return val * 1_000;
  if (unit === "m") return val * 1_000_000;
  if (unit === "b") return val * 1_000_000_000;
  return val;
}

// Voller Order-Schadensbonus bei Söldner-Vertraegen: Land High (+15%) + MU High (+15%) = +30%
export const FULL_ORDER_BONUS_PCT = 30;

/**
 * Berechnet den persoenlichen Ertrag fuer eine Ausschreibung (Preis pro 1M Schaden + Zielschaden)
 * basierend auf dem eigenen Live-Loadout aus /api/war/fight-cost inkl. Full Order Damage Bonus (+30%).
 * Exportiert fuer direkte Unit-Tests.
 */
export function computeAuctionProfit(
  fightCost,
  { targetDamage, pricePer1M, bidPer1M = null, orderBonusPct = FULL_ORDER_BONUS_PCT }
) {
  if (!fightCost?.pass || !fightCost.dph || !fightCost.pass.hits) return null;
  const mult = 1 + Math.max(0, Number(orderBonusPct || 0)) / 100;
  const dph = Number(fightCost.dph) * mult;
  const hitsPass = Number(fightCost.pass.hits);
  const costPerHit = Number(fightCost.pass.cost_per_hit || 0);
  const btc = fightCost.pass.btc || {};
  const lootPerHit = (Number(btc.cases || 0) + Number(btc.spoils || 0)) / hitsPass;

  const costPer1M = (costPerHit / dph) * 1_000_000;
  const lootPer1M = (lootPerHit / dph) * 1_000_000;
  const breakEvenPer1M = Math.max(0, costPer1M - lootPer1M);

  const effectivePricePer1M = Number(pricePer1M || 0);
  const netPer1M = effectivePricePer1M + lootPer1M - costPer1M;
  const netPerHit = (netPer1M / 1_000_000) * dph;

  const fullBurstDmg = Number(fightCost.pass.damage || fightCost.dph * hitsPass) * mult;
  const myBurstDmg = targetDamage > 0 ? Math.min(fullBurstDmg, targetDamage) : fullBurstDmg;
  const burstNet = (myBurstDmg / 1_000_000) * netPer1M;
  const burstPayout = (myBurstDmg / 1_000_000) * effectivePricePer1M;

  const bidNetPer1M = bidPer1M != null ? Number(bidPer1M) + lootPer1M - costPer1M : null;

  return {
    positive: netPerHit >= 0,
    orderBonusPct: Number(orderBonusPct || 0),
    effectiveDph: Math.round(dph),
    netPerHit,
    netPer1M,
    burstNet,
    burstPayout,
    costPer1M,
    lootPer1M,
    breakEvenPer1M,
    bidNetPer1M
  };
}

/**
 * Extrahiert Zielschaden, aktuellen Preis (/1M), Gebotspreis (/1M), Land (aus Flaggen-alt)
 * und Region aus einer Ausschreibungs-Karte.
 */
function parseAuctionCard(card) {
  const text = (card?.textContent || "").replace(/\s+/g, " ");
  if (!/1M/i.test(text)) return null;

  const priceMatch = text.match(/(?:Preis|Price)[^\d]{0,12}(\d+(?:[.,]\d+)?)[^\d]{0,12}1M/i);
  const bidMatch = text.match(/(?:BIETEN|BID)[^\d]{0,12}(\d+(?:[.,]\d+)?)[^\d]{0,12}1M/i);
  const dmgMatch = text.match(/(?:Schaden|Damage)[^\d]{0,12}(\d+(?:[.,]\d+)?\s*[kmb]?)/i);

  const pricePer1M = priceMatch
    ? Number(priceMatch[1].replace(",", "."))
    : bidMatch
      ? Number(bidMatch[1].replace(",", "."))
      : 0;
  if (!pricePer1M) return null;

  const bidPer1M = bidMatch ? Number(bidMatch[1].replace(",", ".")) : null;
  const targetDamage = dmgMatch ? parseCompactNumber(dmgMatch[1]) : 0;

  // Erste Flagge in der Karte gehoert zu dem Land, fuer das man kaempft ("Libya flag" -> "Libya")
  const firstFlag = card.querySelector('img[alt$=" flag"]');
  const country = firstFlag ? (firstFlag.getAttribute("alt") || "").replace(/\s+flag$/i, "").trim() : "";

  return { pricePer1M, bidPer1M, targetDamage, country, cardText: text };
}

/**
 * Findet die exakt passende Zeile aus /api/contracts?q=<uid> (inkl. Allianz-, SR-, Bunker- & Full-Order-Boni).
 * Exportiert fuer direkte Unit-Tests.
 */
export function matchContractRow(contractRows, { country, cardText }) {
  if (!Array.isArray(contractRows) || contractRows.length === 0) return null;
  const normCountry = String(country || "").trim().toLowerCase();
  const normText = String(cardText || "").toLowerCase();

  // 1) Exakter Treffer auf Land + Region im Kartentext
  for (const row of contractRows) {
    const rCountry = String(row.country || "").trim().toLowerCase();
    const rRegion = String(row.region || "").trim().toLowerCase();
    if (normCountry && rCountry === normCountry && rRegion && normText.includes(rRegion)) {
      return row;
    }
  }
  // 2) Fallback: Region + Land-Name irgendwo im Text
  for (const row of contractRows) {
    const rCountry = String(row.country || "").trim().toLowerCase();
    const rRegion = String(row.region || "").trim().toLowerCase();
    if (rRegion && normText.includes(rRegion) && (!normCountry || rCountry === normCountry)) {
      return row;
    }
  }
  return null;
}

/**
 * Ermittelt Bonus % und korrekte Beschriftung fuer eine Ausschreibungs-Karte.
 * Gefundene Server-Werte werden unveraendert uebernommen (kein Hochklemmen auf +30 %).
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveAuctionBonus(matched) {
  if (matched && Number.isFinite(matched.bonus_pct)) {
    const bonusPct = Number(matched.bonus_pct);
    const orderLabel = matched.is_full_order
      ? tr("volle Orders", "full orders", "أوامر كاملة")
      : matched.combo_key
        ? `Orders (${matched.combo_key})`
        : tr("Server-Wert", "server value", "قيمة الخادم");
    return {
      bonusPct,
      isExact: true,
      label: `${tr("Exakt", "Exact", "دقيق")} (+${Math.round(bonusPct)} %: ${tr("Allianz", "Alliance", "التحالف")}, SR${matched.cap_pct ? `, Cap ${matched.cap_pct} %` : ""}, ${orderLabel})`
    };
  }
  return {
    bonusPct: FULL_ORDER_BONUS_PCT,
    isExact: false,
    label: tr(
      `Annahme: volle Orders +${FULL_ORDER_BONUS_PCT} %`,
      `Assumed: full orders +${FULL_ORDER_BONUS_PCT} %`,
      `افتراض: أوامر كاملة +${FULL_ORDER_BONUS_PCT} %`
    )
  };
}

export class AuctionsOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this._cachedFightCost = null;
    this._cachedContracts = null;
    this._cachedAt = 0;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
    this._cachedFightCost = null;
    this._cachedContracts = null;
    this._cachedAt = 0;
    document
      .querySelectorAll("[data-warera-auction-enhanced]")
      .forEach((el) => el.removeAttribute("data-warera-auction-enhanced"));
  }

  async render() {
    pruneDisconnected(this.mountedHosts);
    const bidButtons = [...document.querySelectorAll('button, [role="button"]')].filter((b) =>
      /(?:BIETEN|BID)[^\d]{0,12}\d+(?:[.,]\d+)?[^\d]{0,12}1M/i.test(
        (b.textContent || "").replace(/\s+/g, " ")
      )
    );
    if (bidButtons.length === 0) return;

    const currentPlayer = detectCurrentPlayerFromDom(document);
    let fightCost = this._cachedFightCost;
    let contractsData = this._cachedContracts;
    if (!fightCost || Date.now() - this._cachedAt > 60_000) {
      try {
        [fightCost, contractsData] = await Promise.all([
          callBackground({ type: "GET_FIGHT_COST", userId: currentPlayer.id || "" }),
          callBackground({ type: "GET_PLAYER_CONTRACTS", userId: currentPlayer.id || "" }).catch(() => null)
        ]);
        this._cachedFightCost = fightCost;
        this._cachedContracts = contractsData;
        this._cachedAt = Date.now();
      } catch (err) {
        console.warn("[Khorneflake] Auctions Daten-Fehler:", err);
        return;
      }
    }
    if (!fightCost?.pass) return;

    const contractRows = contractsData?.rows || [];

    for (const btn of bidButtons) {
      let card = btn.parentElement;
      for (let i = 0; i < 5 && card; i += 1) {
        const t = card.textContent || "";
        if (/(?:Schaden|Damage)/i.test(t) && /(?:Preis|Price)/i.test(t)) break;
        card = card.parentElement;
      }
      if (!card || card.getAttribute("data-warera-auction-enhanced") === "1") continue;

      const parsed = parseAuctionCard(card);
      if (!parsed) continue;

      const matched = matchContractRow(contractRows, parsed);
      const bonusInfo = resolveAuctionBonus(matched);
      const totalBonusPct = bonusInfo.bonusPct;

      const res = computeAuctionProfit(fightCost, {
        ...parsed,
        orderBonusPct: totalBonusPct
      });
      if (!res) continue;

      const displayBePer1M =
        matched?.min_per_k != null && Number.isFinite(matched.min_per_k)
          ? matched.min_per_k * 1000
          : res.breakEvenPer1M;

      const signHit = res.netPerHit >= 0 ? "+" : "";
      const signBurst = res.burstNet >= 0 ? "+" : "";
      const bonusSource = `${bonusInfo.label} · DPH ${res.effectiveDph}`;

      const tooltip = [
        bonusSource,
        `${tr("Bei aktuellem Preis", "At current price", "بالسعر الحالي")} (${parsed.pricePer1M}/1M): ${tr("Netto", "Net", "الصافي")} ${res.netPer1M >= 0 ? "+" : ""}${res.netPer1M.toFixed(1)} BTC/1M`,
        `${tr("Kosten", "Cost", "التكلفة")} ${res.costPer1M.toFixed(1)}/1M · Loot ${res.lootPer1M.toFixed(1)}/1M`,
        `${tr("Deine Burst-Auszahlung", "Your burst payout", "عائد الاندفاع")}: ${res.burstPayout.toFixed(1)} BTC`,
        res.bidNetPer1M != null
          ? `${tr("Bei Gebot", "At bid", "عند المزايدة")} (${parsed.bidPer1M}/1M): ${tr("Netto", "Net", "الصافي")} ${res.bidNetPer1M >= 0 ? "+" : ""}${res.bidNetPer1M.toFixed(1)} BTC/1M`
          : null
      ]
        .filter(Boolean)
        .join(" | ");

      if (getComputedStyle(card).position === "static") {
        card.style.position = "relative";
      }

      const posCss = "background:rgba(16,185,129,0.2);color:#6ee7b7;border:1px solid rgba(16,185,129,0.45);";
      const negCss = "background:rgba(239,68,68,0.2);color:#fca5a5;border:1px solid rgba(239,68,68,0.45);";
      const pillBase = "display:inline-flex;align-items:center;border-radius:999px;padding:1px 6px;font-size:10.5px;font-weight:700;white-space:nowrap;";

      const isDemo = fightCost?.source === "demo" || contractsData?.source === "demo";
      const demoPill = isDemo
        ? `<span style="${pillBase}background:rgba(120,53,15,0.88);color:#fde68a;border:1px solid rgba(245,158,11,0.6);">DEMO</span>`
        : "";
      const bar = document.createElement("div");
      bar.setAttribute("data-warera-overlay-id", "auction-profit");
      bar.style.cssText =
        "position:absolute;bottom:6px;right:8px;z-index:5;pointer-events:auto;display:inline-flex;flex-wrap:wrap;max-width:calc(100% - 16px);align-items:center;gap:5px;padding:2px 6px;border-radius:7px;background:rgba(11,17,32,0.92);border:1px solid rgba(245,158,11,0.42);font-size:10.5px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,sans-serif;";
      bar.title = tooltip;
      bar.innerHTML = `
        ${demoPill}
        <span style="${pillBase}${res.positive ? posCss : negCss}">${signHit}${res.netPerHit.toFixed(2)}/Hit</span>
        <span style="${pillBase}${res.burstNet >= 0 ? posCss : negCss}">Burst ${signBurst}${res.burstNet.toFixed(1)}</span>
        <span style="font-size:10px;color:#94a3b8;white-space:nowrap;">+${Math.round(totalBonusPct)}% · BE ${Math.round(displayBePer1M)}</span>
      `;

      card.setAttribute("data-warera-auction-enhanced", "1");
      card.appendChild(bar);
      this.mountedHosts.push(bar);
    }
  }
}
