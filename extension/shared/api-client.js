// Zentraler API-Client fuer die ECHTEN Live-Endpunkte auf https://warera.unikhorne.dev
// mit Caching, Batch-Deduplizierung und umschaltbarem Modus (hybrid | live | demo).
//
// Angeschlossene Live-Endpunkte (aus warera-tools/warera-stats/blueprints/):
// - GET  /api/me?name=<id_or_name>
// - POST /api/users/batch        ({ ids: [24-hex-ids] })
// - GET  /api/player?name=<name> (Fallback fuer Namenssuche)
// - GET  /api/craft
// - GET  /api/market/board  +  GET /api/cases/ev
// - GET  /api/mu/<mu_id>
// - GET  /api/battle/<battle_id>

import { API_BASE_URL, CACHE_TTL_MS, EXT_VERSION } from "./config.js";
import { TtlCache } from "./cache.js";
import { resolveApiLang, tr } from "./i18n.js";
import {
  getMockBattle,
  getMockCraft,
  getMockFightCost,
  getMockMarket,
  getMockMe,
  getMockMuster,
  getMockPlayersBatch,
  getMockWorkforceMoves
} from "./mock-data.js";

const HEX_ID_RE = /^[0-9a-f]{24}$/i;

function normalizeBuild(rawBuild) {
  if (!rawBuild) return "hybrid";
  if (typeof rawBuild === "string") return rawBuild.toLowerCase();
  if (typeof rawBuild === "object" && rawBuild.build) return String(rawBuild.build).toLowerCase();
  return "hybrid";
}

function inferBuildFromSkills(skills) {
  if (!skills || typeof skills !== "object") return "hybrid";
  const warKeys = ["attack", "criticalChance", "criticalDamages", "armor", "dodge", "precision", "health", "hunger", "energy"];
  const ecoKeys = ["entrepreneurship", "production", "companies", "management"];
  const lootKeys = ["lootChance"];
  const sum = (keys) => keys.reduce((acc, k) => acc + Number(skills[k]?.level ?? skills[k] ?? 0), 0);
  const w = sum(warKeys);
  const e = sum(ecoKeys);
  const l = sum(lootKeys);
  if (l >= 5 && l >= w * 0.25) return "loot";
  if (w > e * 1.4) return "war";
  if (e > w * 1.4) return "eco";
  return "hybrid";
}

/**
 * Adapter: warera.unikhorne.dev GET /api/me -> Khorneflake /me-Schema
 */
export function adaptLiveMe(raw, baseUrl, fallbackName = null) {
  const sig = raw?.signals || {};
  const people = raw?.people || {};
  const name = sig.name || fallbackName || sig.id || tr("Spieler", "Player", "لاعب");
  const id = sig.id || "";
  const muObj = sig.mu || people.mu || null;
  const countryObj = sig.country || people.country || null;

  const nowCards = Array.isArray(raw?.now) ? raw.now : [];
  const hasPointsFreeCard = nowCards.some(
    (card) => card?.why?.k === "points_free" || card?.key === "points_free"
  );

  const alerts = [];
  const ptsFree = Number(sig.points_free || 0);
  if (ptsFree > 0 && !hasPointsFreeCard) {
    const ptsLabel =
      ptsFree === 1
        ? tr(
            "1 offener Skillpunkt verfügbar",
            "1 unspent skill point available",
            "نقطة مهارة واحدة غير مستخدمة"
          )
        : tr(
            `${ptsFree} offene Skillpunkte verfügbar`,
            `${ptsFree} unspent skill points available`,
            `${ptsFree} نقاط مهارة غير مستخدمة`
          );
    alerts.push({
      type: "skill_points",
      label: ptsLabel,
      severity: "warn"
    });
  }
  for (const card of nowCards) {
    const label = [card.label_text, card.why_text].filter(Boolean).join(": ");
    if (label) {
      alerts.push({
        type: card.key || "now",
        label,
        severity: "info"
      });
    }
  }
  if (sig.banned) {
    alerts.push({
      type: "sanction",
      label: tr("Konto als gesperrt markiert", "Account marked as banned", "الحساب محظور"),
      severity: "danger"
    });
  }

  return {
    updated_at: new Date().toISOString(),
    source: "live",
    player: {
      id,
      name,
      level: sig.level ?? "–",
      build: normalizeBuild(sig.build),
      prestige: sig.prestige ?? 0,
      country: countryObj?.name || countryObj?.code || "–",
      unit: muObj ? { id: muObj.id || "", name: muObj.name || "" } : null
    },
    alerts: alerts.slice(0, 6),
    links: {
      me: `${baseUrl}/me?name=${encodeURIComponent(id || name)}`,
      muster: muObj?.id ? `${baseUrl}/muster?mu=${encodeURIComponent(muObj.id)}` : `${baseUrl}/muster`,
      craft: `${baseUrl}/craft`
    }
  };
}

/**
 * Adapter: warera.unikhorne.dev /api/users/batch Item oder /api/player -> Khorneflake Player-Schema
 * Loest 24-Hex country-/mu-IDs ueber optionale Lookup-Maps (aus /api/countries & /api/mus/index) auf.
 */
export function adaptLiveUser(u, baseUrl, lookups = {}) {
  if (!u || typeof u !== "object") return null;
  const src = u.player && typeof u.player === "object" ? u.player : u;
  const id = src._id || src.id || "";
  const name = src.username || src.name || id;
  const lev = src.leveling || {};
  const level = src.level ?? lev.level ?? "–";
  const prestige = src.prestige ?? lev.prestigeLevel ?? 0;
  const build = src.build ? normalizeBuild(src.build) : inferBuildFromSkills(src.skills);
  const offices = [];
  if (src.office_text) offices.push(src.office_text);
  else if (src.office) offices.push(String(src.office));

  const rawCountry =
    src.countryName ||
    src.country_name ||
    (typeof src.country === "object" ? src.country?.name || src.country?._id : src.country) ||
    "";
  const countryResolved =
    (lookups.countries && lookups.countries[String(rawCountry)]) ||
    (HEX_ID_RE.test(String(rawCountry)) ? "–" : String(rawCountry) || "–");

  const rawMu =
    src.muName ||
    src.mu_name ||
    (typeof src.mu === "object" ? src.mu?.name || src.mu?._id : src.mu) ||
    "";
  const muResolved =
    (lookups.mus && lookups.mus[String(rawMu)]) ||
    (HEX_ID_RE.test(String(rawMu)) ? "" : String(rawMu));

  return {
    id,
    name,
    level,
    build,
    prestige,
    country: countryResolved,
    unit_name: muResolved,
    offices,
    active_sanctions: src.infos?.isBanned ? 1 : Number(src.active_sanctions || 0),
    profile_url: `${baseUrl}/player?name=${encodeURIComponent(id || name)}`,
    source: "live"
  };
}

/**
 * Adapter: warera.unikhorne.dev GET /api/craft -> Khorneflake Craft- & Scrap-Floor-Schema
 */
export function adaptLiveCraft(raw, baseUrl) {
  const items = {};
  const floors = {};
  const marketPrices = {};
  const scrapBid = Number(raw?.prices?.scraps?.bid ?? raw?.prices?.scraps?.price ?? 0);
  const posPrice = (v) => {
    if (v == null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  const rawCurves = raw?.curves || {};

  for (const r of raw?.rarities || []) {
    const rarityKey = String(r.rarity || r.label || "").trim().toLowerCase();
    const floorEntry = {
      rarity: rarityKey,
      label: r.label || r.rarity,
      dismantle_yield: Number(r.dismantle_yield ?? 0),
      floor_btc: Number(r.floor ?? 0)
    };
    if (rarityKey) {
      floors[rarityKey] = floorEntry;
      const rarityMarket =
        posPrice(r.ev_sell) ?? posPrice(r.median) ?? posPrice(r.market_price) ?? posPrice(r.ev_best);
      if (rarityMarket != null) {
        marketPrices[rarityKey] = rarityMarket;
      }
    }

    if (rarityKey && r.cost != null) {
      items[rarityKey] = {
        name: r.label || r.rarity,
        craft_cost: Number(r.cost || 0),
        market_price: Number(r.ev_best ?? r.ev_sell ?? r.median ?? 0),
        sell_price: posPrice(r.ev_sell) ?? posPrice(r.median),
        margin: Number(r.margin ?? 0),
        margin_pct: Number(r.margin_pct ?? 0),
        trend_7d_pct: null
      };
    }
    for (const c of r.per_code || []) {
      const code = String(c.code || "").trim().toLowerCase();
      if (!code) continue;
      floors[code] = floorEntry;
      const rawCurve = rawCurves[code] || rawCurves[c.code] || null;
      const randomCost = Number(r.cost ?? 0);
      const targetedCost = Number(r.cost_targeted ?? r.cost ?? 0);
      const val = Number(
        c.ev_best ?? c.ev_sell ?? c.median ?? rawCurve?.ev_best ?? rawCurve?.ev_sell ?? rawCurve?.median ?? 0
      );
      const sellPrice =
        posPrice(c.ev_sell) ?? posPrice(c.median) ?? posPrice(rawCurve?.ev_sell) ?? posPrice(rawCurve?.median);
      const medianPrice = posPrice(c.median) ?? posPrice(rawCurve?.median);
      const refPrice =
        sellPrice ?? posPrice(c.market_price) ?? posPrice(c.ev_best) ?? posPrice(rawCurve?.ev_best);
      if (refPrice != null) {
        marketPrices[code] = refPrice;
      }
      const randomMargin = val - randomCost;
      const randomMarginPct = randomCost > 0 ? (randomMargin / randomCost) * 100 : 0;
      const targetedMargin = val - targetedCost;
      const targetedMarginPct = targetedCost > 0 ? (targetedMargin / targetedCost) * 100 : 0;
      items[code] = {
        name: c.label || c.code,
        random_cost: randomCost,
        random_margin: randomMargin,
        random_margin_pct: randomMarginPct,
        craft_cost: targetedCost,
        market_price: val,
        sell_price: sellPrice,
        median_price: medianPrice,
        margin: targetedMargin,
        margin_pct: targetedMarginPct,
        trend_7d_pct: null
      };
    }
  }
  // Wurfkurven je Code fuer Verkaufen-oder-Zerlegen im Inventar (#321):
  // Preis je Wurf und bei Waffen der Critfaktor, dieselben Zahlen wie das
  // Urteil auf /market (craft-panel.jsx).
  const curves = {};
  for (const [key, k] of Object.entries(rawCurves)) {
    const code = String(k?.code || key || "").trim().toLowerCase();
    if (!code) continue;
    const curveRef = posPrice(k?.ev_sell) ?? posPrice(k?.median) ?? posPrice(k?.ev_best);
    if (curveRef != null && marketPrices[code] == null) {
      marketPrices[code] = curveRef;
    }
    if (!Array.isArray(k?.points)) continue;
    const prices = {};
    for (const p of k.points) {
      if (Number.isFinite(Number(p?.stat)) && Number.isFinite(Number(p?.price))) {
        prices[Number(p.stat)] = Number(p.price);
      }
    }
    const crit = {};
    for (const c of k.crit || []) {
      if (Number.isFinite(Number(c?.crit)) && Number.isFinite(Number(c?.factor))) {
        crit[Number(c.crit)] = Number(c.factor);
      }
    }
    curves[code] = {
      label: k.label || code,
      stat_key: k.stat_key || null,
      ev_sell: posPrice(k?.ev_sell),
      ev_best: posPrice(k?.ev_best),
      median: posPrice(k?.median),
      prices,
      crit: Object.keys(crit).length ? crit : null
    };
  }
  return {
    updated_at: new Date().toISOString(),
    craft_url: `${baseUrl}/craft`,
    scrap_bid: scrapBid,
    floors,
    items,
    curves,
    market_prices: marketPrices,
    source: "live"
  };
}

/**
 * Adapter: warera.unikhorne.dev GET /api/war/fight-cost?id=<24-hex-uid>
 * Liefert Live-Damage-Potenzial (DPH, Burst, 24h) + exaktes Plus/Minus pro Hit in BTC.
 */
export function adaptLiveFightCost(raw, userId) {
  const foods = raw?.foods || {};
  const food = raw?.default_food && foods[raw.default_food]
    ? raw.default_food
    : Object.keys(foods)[0] || "steak";
  const winPass = foods[food]?.pass || {};
  const winDay = foods[food]?.day || {};

  const passHits = Number(winPass.hits || 0);
  const passDamage = Number(winPass.damage || 0);
  const passProfit = Number(winPass.profit ?? 0);
  const passCost = Number(winPass.cost ?? 0);
  const passIncome = Number(winPass.income ?? passProfit + passCost);

  const dayHits = Number(winDay.hits || 0);
  const dayDamage = Number(winDay.damage || 0);
  const dayProfit = Number(winDay.profit ?? 0);

  return {
    updated_at: new Date().toISOString(),
    as_of: raw?._cache?.as_of || null,
    source: "live",
    user_id: raw?.user_id || userId,
    player_mu_id: raw?.player?.mu?.id || raw?.player?.mu?._id || (typeof raw?.player?.mu === "string" ? raw.player.mu : null) || raw?.mu_id || null,
    food,
    loadout: raw?.loadout || {},
    dph: passHits > 0 ? Math.round(passDamage / passHits) : 0,
    pass: {
      hits: passHits,
      damage: Math.round(passDamage),
      profit_per_hit: passHits > 0 ? passProfit / passHits : 0,
      cost_per_hit: passHits > 0 ? passCost / passHits : 0,
      income_per_hit: passHits > 0 ? passIncome / passHits : 0,
      profit_total: passProfit,
      cost_total: passCost,
      cost_per_1k: Number(winPass.cost_per_1k ?? (passDamage > 0 ? (passCost / passDamage) * 1000 : 0)),
      btc: winPass.btc || {}
    },
    day: {
      hits: dayHits,
      damage: Math.round(dayDamage),
      profit_per_hit: dayHits > 0 ? dayProfit / dayHits : 0,
      profit_total: dayProfit
    }
  };
}

/**
 * Adapter: /api/market/board + /api/cases/ev -> Khorneflake Market-Schema
 */
export function adaptLiveMarket(boardRaw, casesRaw, baseUrl) {
  const items = {};

  for (const it of boardRaw?.items || []) {
    const code = String(it.code || "").trim().toLowerCase();
    if (!code) continue;
    const price = Number(it.price ?? 0);
    // delta_7d ist in trading_desk immer ein Verhaeltnis (z.B. -0.08 fuer -8%, 2.5 fuer +250%).
    // Punkt 19: kein Fallback auf delta_24h, sonst wird ein 24h-Wert faelschlich als 7d angezeigt.
    const rawDelta = it.delta_7d;
    let avg7d = null;
    if (rawDelta != null && !Number.isNaN(Number(rawDelta))) {
      const d = Number(rawDelta);
      if (1 + d > 0) avg7d = price / (1 + d);
    }
    items[code] = {
      name: it.label || it.code,
      kind: "resource",
      current_price: price,
      avg_7d: avg7d
    };
  }

  for (const c of casesRaw?.cases || []) {
    const code = String(c.code || "").trim().toLowerCase();
    if (!code) continue;
    const price = Number(c.case_price ?? 0);
    // warera-tools#327: Zerlegewert (scrap_ev) und Wert zu Verkaufspreisen
    // (sale_ev) wie auf /market?view=cases. Die Extension rechnet nichts nach.
    // Der fruehere Rueckgriff auf reference_ev ist weg: der ist ein fester
    // Schaetzwert der Community und kein Zerlegewert.
    if (c.scrap_ev != null && Number.isFinite(Number(c.scrap_ev))) {
      const sale = c.sale_ev != null && Number.isFinite(Number(c.sale_ev)) ? Number(c.sale_ev) : null;
      items[code] = {
        name: c.label || c.code,
        kind: "case",
        current_price: price,
        avg_7d: price,
        fair_value_ev: Number(c.scrap_ev),
        sale_value_ev: sale,
        sale_missing: sale != null && c.sale_missing != null ? Number(c.sale_missing) : null
      };
    }
  }

  return {
    updated_at: new Date().toISOString(),
    market_url: `${baseUrl}/market`,
    items,
    source: "live"
  };
}

/**
 * Adapter: warera.unikhorne.dev GET /api/mu/<mu_id> -> Khorneflake Muster-Schema
 */
export function adaptLiveMuster(raw, unitKey, baseUrl) {
  const stats = raw?.stats || {};
  const id = raw?.id || unitKey;
  const name = raw?.name || unitKey;
  return {
    updated_at: new Date().toISOString(),
    source: "live",
    unit: {
      id,
      name,
      members_total: Number(stats.total ?? (raw?.member_ids || []).length ?? 0)
    },
    damage: {
      burst: Number(stats.total_burst_active ?? stats.total_burst ?? 0),
      sustained_8h: Number(stats.total_sustained_active ?? stats.total_sustained ?? 0)
    },
    readiness: {
      awake: Number(stats.active_count ?? stats.online_count ?? 0),
      pill_ready: Number(stats.battle_ready_count ?? 0),
      low_food: Number(stats.hungry_count ?? 0)
    },
    muster_url: `${baseUrl}/muster?mu=${encodeURIComponent(id)}`
  };
}

/**
 * Adapter: warera.unikhorne.dev GET /api/battle/<battle_id> + /api/bounties + /api/auctions
 * Liefert seitenabhaengige Kopfgelder (attacker vs defender) und Vertragsertraege.
 */
export function adaptLiveBattle(raw, battleId, baseUrl, bountiesRaw = null, auctionsRaw = null, lookups = null) {
  const countries = lookups?.countries || {};
  const atkCid = String(raw?.attackerCountryId || raw?.attacker?.countryId || "");
  const defCid = String(raw?.defenderCountryId || raw?.defender?.countryId || "");
  const atk = raw?.attackerCountry || raw?.attacker?.country || (atkCid && countries[atkCid]) || "ATK";
  const def = raw?.defenderCountry || raw?.defender?.country || (defCid && countries[defCid]) || "DEF";
  const atkPts = Number(
    raw?.currentRound?.attackerPoints ?? raw?.attackerPoints ?? raw?.attackerScore ?? 0
  );
  const defPts = Number(
    raw?.currentRound?.defenderPoints ?? raw?.defenderPoints ?? raw?.defenderScore ?? 0
  );
  const totalPts = atkPts + defPts;
  const winProb = totalPts > 0 ? Math.round((atkPts / totalPts) * 100) : null;

  const sides = {
    attacker: { country: atk, bounty_per_1k: 0, bounty_pool: 0, contract_per_1k: 0, contract_winner_mu: null, contracts: [] },
    defender: { country: def, bounty_per_1k: 0, bounty_pool: 0, contract_per_1k: 0, contract_winner_mu: null, contracts: [] }
  };

  const bountiesLoaded = Boolean(bountiesRaw && !bountiesRaw.error && (Array.isArray(bountiesRaw) || Array.isArray(bountiesRaw.bounties)));
  const bList = bountiesLoaded ? (Array.isArray(bountiesRaw) ? bountiesRaw : bountiesRaw.bounties) : [];
  for (const b of bList) {
    if (String(b?.battleId || b?.battle || "") !== String(battleId)) continue;
    const s = b?.side === "attacker" ? "attacker" : b?.side === "defender" ? "defender" : null;
    if (!s) continue;
    sides[s].bounty_per_1k = Number(b.perK ?? b.moneyPer1kDamages ?? b.per_k ?? b.bountyPer1k ?? 0);
    sides[s].bounty_pool = Number(b.pool ?? b.moneyPool ?? 0);
  }

  const auctionsLoaded = Boolean(auctionsRaw && !auctionsRaw.error && (Array.isArray(auctionsRaw) || Array.isArray(auctionsRaw.auctions)));
  const aList = auctionsLoaded ? (Array.isArray(auctionsRaw) ? auctionsRaw : auctionsRaw.auctions) : [];
  for (const a of aList) {
    const aBattle = typeof a?.battle === "object" ? a.battle?._id : a?.battle;
    if (String(a?.battleId || aBattle || "") !== String(battleId)) continue;
    const rawSide = a?.forCountrySide || a?.side;
    let s = rawSide === "attacker" ? "attacker" : rawSide === "defender" ? "defender" : null;
    if (!s) {
      const fc = String(a?.forCountry || a?.country || "");
      if (fc && fc === atkCid) s = "attacker";
      else if (fc && fc === defCid) s = "defender";
    }
    if (!s) continue;
    const cPerK = Number(a.currentPerK ?? a.finalPerK ?? a.perK ?? a.per_k ?? a.rewardPer1k ?? 0);
    // Nur abgeschlossene/gewonnene Auktionen (finalWinner / winner) zaehlen als sicherer Vertrag,
    // nicht currentWinner einer noch offenen Auktion.
    const isSettled = Boolean(a.finalWinner || a.winner || a.status === "ended" || a.status === "finished" || a.isEnded === true);
    const winnerMu = isSettled ? (String(a.finalWinner || a.winner || a.currentWinner || "").trim() || null) : null;
    if (cPerK > 0) {
      sides[s].contracts.push({ per_1k: cPerK, winner_mu: winnerMu });
      if (cPerK > sides[s].contract_per_1k) {
        sides[s].contract_per_1k = cPerK;
        sides[s].contract_winner_mu = winnerMu;
      }
    }
  }

  const bestReward = Math.max(
    sides.attacker.bounty_per_1k + sides.attacker.contract_per_1k,
    sides.defender.bounty_per_1k + sides.defender.contract_per_1k,
    Number(raw?.rewardPer1k ?? raw?.payout?.reward_per_1k_dmg ?? 0)
  );
  const grade =
    raw?.payout?.efficiency_grade ||
    (bestReward >= 1.6 ? "A" : bestReward >= 1.1 ? "B" : bestReward > 0 ? "C" : "Live");

  return {
    updated_at: new Date().toISOString(),
    source: "live",
    battle: {
      id: battleId,
      title: raw?.regionName || `${atk} vs ${def}`,
      attacker: atk,
      defender: def,
      round: raw?.currentRoundNumber ?? raw?.round ?? 1
    },
    sides,
    bounties_loaded: bountiesLoaded,
    auctions_loaded: auctionsLoaded,
    payout: {
      reward_per_1k_dmg: bestReward,
      efficiency_grade: grade,
      best_side: atkPts >= defPts ? atk : def,
      contract_bonus_pct: raw?.contractBonusPct ?? null
    },
    matchup: {
      win_prob_attacker: winProb,
      tempo: raw?.eta ? `ETA ${raw.eta}` : raw?.isActive === false ? "Beendet" : "Aktiv"
    },
    battle_url: `${baseUrl}/battle-report?id=${encodeURIComponent(battleId)}`
  };
}

/**
 * Adapter: warera.unikhorne.dev GET /api/wirtschaft/moves?q=<name_or_id>
 */
export function adaptLiveWorkforceMoves(raw, query, baseUrl) {
  const m = raw?.moves || {};
  const list = Array.isArray(m.moves) ? m.moves : [];
  return {
    updated_at: new Date().toISOString(),
    source: "live",
    query,
    horizon_days: Number(m.horizon_days ?? 14),
    gain_day: m.gain_day_first != null ? Number(m.gain_day_first) : null,
    gain_horizon: m.gain_horizon != null ? Number(m.gain_horizon) : null,
    employees: Number(m.employees ?? 0),
    moves: list.map((mv) => ({
      name: mv.name || "Mitarbeiter",
      from_name: mv.from_name || "–",
      to_name: mv.to_name || "–",
      value_day: Number(mv.value_day ?? 0)
    })),
    url: `${baseUrl}/economy`
  };
}

/**
 * Adapter: warera.unikhorne.dev GET /api/contracts?q=<24-hex-uid>
 * Extrahiert je aktiver Kampfseite den exakten Gesamt-Bonus (Allianz, SR, Bunker, Cap + Full Order high|high).
 */
export function adaptLiveContracts(raw) {
  const rows = [];
  for (const z of raw?.rows || []) {
    const combos = z?.combos || {};
    let comboKey = null;
    for (const candidate of ["high|high", "none|high", "high|none", z.default]) {
      if (candidate && combos[candidate]) {
        comboKey = candidate;
        break;
      }
    }
    if (!comboKey) {
      comboKey = Object.keys(combos)[0] || null;
    }
    const combo = comboKey ? combos[comboKey] : null;
    const m0 = Array.isArray(combo?.m) && Array.isArray(combo.m[0]) ? combo.m[0] : null;
    const bonusPct = m0
      ? Number(m0[9] ?? m0[1] ?? 0)
      : Number(combo?.bonus?.lead ?? 0);
    const minPerK = combo?.contract?.min_per_k != null ? Number(combo.contract.min_per_k) : null;
    const damage = m0 ? Number(m0[8] ?? m0[0] ?? 0) : 0;

    const baseCombo = (z.default && combos[z.default]) || combos["none|none"] || combo;
    const baseM0 = Array.isArray(baseCombo?.m) && Array.isArray(baseCombo.m[0]) ? baseCombo.m[0] : null;
    const baseBonusPct = baseM0
      ? Number(baseM0[9] ?? baseM0[1] ?? 0)
      : Number(baseCombo?.bonus?.lead ?? bonusPct);

    rows.push({
      battle: String(z.battle || ""),
      side: z.side || "",
      country: String(z.country || ""),
      opponent: String(z.opponent || ""),
      region: String(z.region || ""),
      combo_key: comboKey,
      is_full_order: comboKey === "high|high",
      bonus_pct: bonusPct,
      base_bonus_pct: baseBonusPct,
      damage,
      min_per_k: minPerK,
      cap_pct: z.cap_pct ?? null,
      bonuses: Array.isArray(z.bonuses) ? z.bonuses : []
    });
  }
  return {
    updated_at: new Date().toISOString(),
    source: "live",
    sr_effective: raw?.sim?.sr_effective || "actual",
    rows
  };
}

/**
 * Adapter: warera.unikhorne.dev GET /api/loot
 * Gruppiert alle Loot-Radar-Items (Tier 2..6: Gruen bis Mythic) nach battleId
 * und behaelt je Schlacht & Tier das guenstigste Item (niedrigster noetiger Schaden `need`).
 */
export function adaptLiveLootRadar(raw) {
  const byBattle = {};
  const byBattleByPool = {};
  const battlesMeta = raw?.battles && typeof raw.battles === "object" ? raw.battles : {};

  // Pro Schlacht und Pool die Grenzstufe `cut_tier` auslesen: ab dieser Stufe und darunter
  // koennen jenseits von MAX_PAGES noch guenstigere Items in der Rangliste liegen.
  const poolCutTier = (bid, pool) => {
    const rawCut = battlesMeta[bid]?.pools?.[pool]?.cut_tier;
    if (rawCut == null || !Number.isFinite(Number(rawCut))) return null;
    return Number(rawCut);
  };
  const battleMaxCutTier = (bid) => {
    const r = poolCutTier(bid, "round");
    const b = poolCutTier(bid, "battle");
    if (r == null && b == null) return null;
    return Math.max(r ?? -1, b ?? -1);
  };

  for (const it of raw?.items || []) {
    const bid = String(it?.battle || "");
    const tier = Number(it?.tier || 0);
    const need = Number(it?.need ?? it?.holder_damage ?? 0);
    if (!bid || tier < 2 || need <= 0) continue;

    const pool = String(it.pool || "round") === "battle" ? "battle" : "round";
    const holderDamage = Number(it?.holder_damage ?? Math.max(0, need - 1));
    const val = Number(it.value ?? it.price ?? 0);
    const bMeta = battlesMeta[bid] || null;
    const endsAt =
      it.ends_at ??
      it.payout_at ??
      (pool === "round" ? (it.round_ends_at ?? bMeta?.round_end_at) : bMeta?.battle_end_at) ??
      null;

    const pCut = poolCutTier(bid, pool);
    const bCut = battleMaxCutTier(bid);

    const entry = {
      battle: bid,
      tier,
      code: String(it.code || ""),
      slot: String(it.slot || ""),
      pool,
      holder_damage: holderDamage,
      need,
      price: val,
      value: val,
      ends_at: endsAt,
      cut: pCut != null && tier <= pCut
    };

    if (!byBattle[bid]) byBattle[bid] = {};
    const existing = byBattle[bid][tier];
    if (!existing || need < existing.need) {
      byBattle[bid][tier] = {
        ...entry,
        cut: bCut != null && tier <= bCut
      };
    }

    if (!byBattleByPool[bid]) byBattleByPool[bid] = { round: {}, battle: {} };
    const existingPool = byBattleByPool[bid][pool][tier];
    if (!existingPool || need < existingPool.need) {
      byBattleByPool[bid][pool][tier] = entry;
    }
  }
  return {
    updated_at: new Date().toISOString(),
    as_of: raw?.as_of || null,
    stale: Boolean(raw?.stale),
    source: "live",
    byBattle,
    byBattleByPool
  };
}

export const ERROR_CACHE_TTL_MS = 30_000;
export const ERROR_CACHE_MAX_ENTRIES = 200;

export class WareraApiClient {
  /**
   * @param {{ fetchImpl?: typeof fetch, cache?: TtlCache, errorTtlMs?: number, maxErrorEntries?: number }} [opts]
   */
  constructor(opts = {}) {
    this.fetchImpl = opts.fetchImpl || globalThis.fetch?.bind(globalThis);
    this.cache = opts.cache || new TtlCache();
    this.errorTtlMs = Number(opts.errorTtlMs ?? ERROR_CACHE_TTL_MS);
    this.maxErrorEntries = Math.max(1, Number(opts.maxErrorEntries ?? ERROR_CACHE_MAX_ENTRIES));
    /** @type {Map<string, { error: Error, expiresAt: number }>} */
    this.errorCache = new Map();
  }

  clearCache() {
    this.cache.clear();
    this.errorCache.clear();
  }

  _pruneErrorCache(now = Date.now()) {
    for (const [k, entry] of this.errorCache.entries()) {
      if (now >= entry.expiresAt) this.errorCache.delete(k);
    }
    while (this.errorCache.size >= this.maxErrorEntries) {
      const oldestKey = this.errorCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.errorCache.delete(oldestKey);
    }
  }

  async _withErrorCache(cacheKey, fn, ttlMs = this.errorTtlMs) {
    const now = Date.now();
    const prev = this.errorCache.get(cacheKey);
    if (prev) {
      if (now < prev.expiresAt) {
        throw prev.error;
      }
      this.errorCache.delete(cacheKey);
    }
    try {
      const value = await fn();
      this.errorCache.delete(cacheKey);
      return value;
    } catch (err) {
      this._pruneErrorCache(Date.now());
      this.errorCache.set(cacheKey, { error: err, expiresAt: Date.now() + ttlMs });
      throw err;
    }
  }

  _resolveMode(settings) {
    return settings?.dataMode === "demo" ? "demo" : "live";
  }

  async _fetchJson(url, options = {}) {
    if (!this.fetchImpl) {
      throw new Error("fetch ist nicht verfügbar");
    }
    const headers = {
      Accept: "application/json",
      "X-Warera-Ext": EXT_VERSION,
      ...(options.headers || {})
    };
    const res = await this.fetchImpl(url, { ...options, headers });
    if (!res.ok) {
      let body = null;
      try {
        body = await res.json();
      } catch {
        // ignore non-JSON error body
      }
      const err = new Error(body?.error || `HTTP ${res.status} für ${url}`);
      err.status = res.status;
      err.body = body;
      throw err;
    }
    return res.json();
  }

  async getMe(playerKey, settings, displayName = null) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const key = String(playerKey || settings?.playerName || "").trim();
    if (mode !== "demo" && !key) {
      throw new Error("Kein Spieler erkannt");
    }
    const effectiveKey = key || "demo";
    const apiLang = resolveApiLang(settings?.language);
    const cacheKey = `me:${mode}:${apiLang}:${effectiveKey.toLowerCase()}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      const demo = getMockMe(effectiveKey, displayName);
      this.cache.set(cacheKey, demo, CACHE_TTL_MS.me);
      return demo;
    }

    return this._withErrorCache(cacheKey, async () => {
      const raw = await this._fetchJson(
        `${baseUrl}/api/me?name=${encodeURIComponent(effectiveKey)}&lang=${apiLang}`
      );
      if (raw?.ok === false) {
        throw new Error(raw.error || "Spieler nicht in /api/me gefunden");
      }
      const adapted = adaptLiveMe(raw, baseUrl, displayName);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.me);
      return adapted;
    });
  }

  async _getLookups(baseUrl) {
    const cacheKey = `lookups:${baseUrl}`;
    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    const lookups = { countries: {}, mus: {} };
    try {
      const [cRaw, mRaw] = await Promise.all([
        this._fetchJson(`${baseUrl}/api/countries`).catch(() => null),
        this._fetchJson(`${baseUrl}/api/mus/index`).catch(() => null)
      ]);
      const cList = Array.isArray(cRaw) ? cRaw : cRaw?.countries || cRaw?.items || [];
      for (const c of cList) {
        const cid = c?.id || c?._id;
        if (cid && c?.name) lookups.countries[String(cid)] = c.name;
      }
      const mList = Array.isArray(mRaw) ? mRaw : mRaw?.mus || mRaw?.items || [];
      for (const m of mList) {
        const mid = m?.id || m?._id;
        if (mid && m?.name) lookups.mus[String(mid)] = m.name;
      }
    } catch {
      // silent fallback
    }
    this.cache.set(cacheKey, lookups, 60 * 60 * 1000); // 1 Stunde cachen
    return lookups;
  }

  async getPlayersBatch(rawKeys, settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const uniqueKeys = [...new Set((rawKeys || []).map((k) => String(k || "").trim()).filter(Boolean))].slice(0, 30);

    const result = {};
    const missing = [];

    for (const k of uniqueKeys) {
      const cacheKey = `player:${mode}:${k.toLowerCase()}`;
      const cached = this.cache.get(cacheKey);
      if (cached.hit && !cached.stale) {
        result[k] = cached.value;
      } else {
        missing.push(k);
      }
    }

    if (missing.length === 0) {
      return { players: result, cachedAll: true };
    }

    if (mode === "demo") {
      const demo = getMockPlayersBatch(missing);
      for (const [k, val] of Object.entries(demo.players)) {
        this.cache.set(`player:${mode}:${k.toLowerCase()}`, val, CACHE_TTL_MS.player);
        result[k] = val;
      }
      return { players: result, source: "demo" };
    }

    const batchErrKey = `playersBatch:${mode}:${missing.map((k) => k.toLowerCase()).sort().join(",")}`;
    return this._withErrorCache(batchErrKey, async () => {
      const lookups = await this._getLookups(baseUrl);
      const hexIds = missing.filter((k) => HEX_ID_RE.test(k));
      const namedKeys = missing.filter((k) => !HEX_ID_RE.test(k));

      if (hexIds.length > 0) {
        const batchRaw = await this._fetchJson(`${baseUrl}/api/users/batch`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ids: hexIds })
        });
        for (const u of batchRaw?.users || []) {
          const adapted = adaptLiveUser(u, baseUrl, lookups);
          if (!adapted?.id) continue;
          this.cache.set(`player:${mode}:${adapted.id.toLowerCase()}`, adapted, CACHE_TTL_MS.player);
          result[adapted.id] = adapted;
        }
      }

      for (const nameKey of namedKeys) {
        const pRaw = await this._fetchJson(`${baseUrl}/api/player?name=${encodeURIComponent(nameKey)}`);
        if (pRaw?.ok !== false) {
          const adapted = adaptLiveUser(pRaw, baseUrl, lookups);
          if (adapted) {
            this.cache.set(`player:${mode}:${nameKey.toLowerCase()}`, adapted, CACHE_TTL_MS.player);
            result[nameKey] = adapted;
          }
        }
      }

      return { players: result, source: "live" };
    });
  }

  async getCraft(settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const cacheKey = `craft:${mode}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      const demo = getMockCraft();
      this.cache.set(cacheKey, demo, CACHE_TTL_MS.craft);
      return demo;
    }

    return this._withErrorCache(cacheKey, async () => {
      const raw = await this._fetchJson(`${baseUrl}/api/craft`);
      const adapted = adaptLiveCraft(raw, baseUrl);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.craft);
      return adapted;
    });
  }

  async getMuster(unitKey, settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const key = String(unitKey || "").trim();
    if (mode !== "demo" && !key) {
      throw new Error("Keine MU-ID angegeben");
    }
    const effectiveKey = key || "iron-vanguard";
    const cacheKey = `muster:${mode}:${effectiveKey.toLowerCase()}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      const demo = getMockMuster(effectiveKey);
      this.cache.set(cacheKey, demo, CACHE_TTL_MS.muster);
      return demo;
    }

    return this._withErrorCache(cacheKey, async () => {
      const raw = await this._fetchJson(`${baseUrl}/api/mu/${encodeURIComponent(effectiveKey)}`);
      const adapted = adaptLiveMuster(raw, effectiveKey, baseUrl);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.muster);
      return adapted;
    });
  }

  async getMarket(settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const cacheKey = `market:${mode}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      const demo = getMockMarket();
      this.cache.set(cacheKey, demo, CACHE_TTL_MS.market);
      return demo;
    }

    return this._withErrorCache(cacheKey, async () => {
      const [boardRaw, casesRaw] = await Promise.all([
        this._fetchJson(`${baseUrl}/api/market/board`),
        this._fetchJson(`${baseUrl}/api/cases/ev`).catch(() => ({ cases: [] }))
      ]);
      const adapted = adaptLiveMarket(boardRaw, casesRaw, baseUrl);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.market);
      return adapted;
    });
  }

  async getBattle(battleId, settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const key = String(battleId || "").trim();
    if (mode !== "demo" && !key) {
      throw new Error("Keine Battle-ID angegeben");
    }
    const effectiveKey = key || "east-front-42";
    const cacheKey = `battle:${mode}:${effectiveKey.toLowerCase()}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      const demo = getMockBattle(effectiveKey);
      this.cache.set(cacheKey, demo, CACHE_TTL_MS.battle);
      return demo;
    }

    return this._withErrorCache(cacheKey, async () => {
      const [raw, bountiesRaw, auctionsRaw, lookups] = await Promise.all([
        this._fetchJson(`${baseUrl}/api/battle/${encodeURIComponent(effectiveKey)}`),
        this._fetchJson(`${baseUrl}/api/bounties`).catch(() => null),
        this._fetchJson(`${baseUrl}/api/auctions`).catch(() => null),
        this._getLookups(baseUrl).catch(() => null)
      ]);
      const adapted = adaptLiveBattle(raw, effectiveKey, baseUrl, bountiesRaw, auctionsRaw, lookups);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.battle);
      return adapted;
    });
  }

  async getFightCost(userId, settings, forceRefresh = false) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const uid = String(userId || "").trim().toLowerCase();
    const cacheKey = `fightCost:${mode}:${uid}`;

    if (forceRefresh) {
      this.cache.delete(cacheKey);
    } else {
      const cached = this.cache.get(cacheKey);
      if (cached.hit && !cached.stale) return cached.value;
    }

    if (mode === "demo") {
      const demo = getMockFightCost(uid || "demo");
      this.cache.set(cacheKey, demo, CACHE_TTL_MS.fightCost);
      return demo;
    }

    if (!HEX_ID_RE.test(uid)) {
      throw new Error("24-Hex Spieler-ID für /api/war/fight-cost benötigt");
    }

    return this._withErrorCache(cacheKey, async () => {
      const freshParam = forceRefresh ? "&fresh=1" : "";
      const raw = await this._fetchJson(
        `${baseUrl}/api/war/fight-cost?id=${encodeURIComponent(uid)}${freshParam}`
      );
      if (raw?.ready === false) {
        throw new Error(raw.error || raw.reason || "Fight-Cost nicht verfügbar");
      }
      const adapted = adaptLiveFightCost(raw, uid);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.fightCost);
      return adapted;
    });
  }

  async getWorkforceMoves(playerQuery, settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const q = String(playerQuery || settings?.playerName || "").trim();
    const cacheKey = `workforce:${mode}:${q.toLowerCase()}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      const demo = { ...getMockWorkforceMoves(q || "Demo"), status: "ok" };
      this.cache.set(cacheKey, demo, CACHE_TTL_MS.workforce);
      return demo;
    }

    if (!q) {
      throw new Error("Kein Spieler erkannt");
    }

    return this._withErrorCache(cacheKey, async () => {
      try {
        const raw = await this._fetchJson(
          `${baseUrl}/api/wirtschaft/moves?q=${encodeURIComponent(q)}`
        );
        if (raw?.ready === false) {
          if (raw.error === "no_employees") {
            const noEmp = {
              source: "live",
              status: "no_employees",
              moves: [],
              gain_day: 0,
              gain_horizon: 0,
              url: `${baseUrl}/economy`
            };
            this.cache.set(cacheKey, noEmp, this.errorTtlMs);
            return noEmp;
          }
          throw new Error(raw.error || "Keine Umverteilung verfügbar");
        }
        const adapted = { ...adaptLiveWorkforceMoves(raw, q, baseUrl), status: "ok" };
        this.cache.set(cacheKey, adapted, CACHE_TTL_MS.workforce);
        return adapted;
      } catch (err) {
        if (err?.status === 404 && err?.body?.error === "no_employees") {
          const noEmp = {
            source: "live",
            status: "no_employees",
            moves: [],
            gain_day: 0,
            gain_horizon: 0,
            url: `${baseUrl}/economy`
          };
          this.cache.set(cacheKey, noEmp, this.errorTtlMs);
          return noEmp;
        }
        if (err?.status === 429) {
          const limited = {
            source: "live",
            status: "rate_limited",
            retryAfter: Number(err?.body?.refresh_wait_s || 15),
            moves: [],
            gain_day: 0,
            gain_horizon: 0,
            url: `${baseUrl}/economy`
          };
          this.cache.set(cacheKey, limited, this.errorTtlMs);
          return limited;
        }
        throw err;
      }
    });
  }

  async getPlayerContracts(userId, settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const uid = String(userId || "").trim().toLowerCase();
    const cacheKey = `contracts:${mode}:${uid}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      return { source: "demo", rows: [] };
    }
    if (!uid) {
      return { source: "live", rows: [] };
    }

    return this._withErrorCache(cacheKey, async () => {
      const raw = await this._fetchJson(
        `${baseUrl}/api/contracts?q=${encodeURIComponent(uid)}`
      );
      if (raw?.ready === false) {
        return { source: "live", rows: [] };
      }
      const adapted = adaptLiveContracts(raw);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.contracts);
      return adapted;
    });
  }

  async getLootRadar(settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const cacheKey = `loot:${mode}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      return {
        updated_at: new Date().toISOString(),
        source: "demo",
        byBattle: {
          "east-front-42": {
            4: { battle: "east-front-42", tier: 4, code: "sniper", slot: "weapon", pool: "round", need: 29500, price: 41.2 },
            3: { battle: "east-front-42", tier: 3, code: "helmet3", slot: "helmet", pool: "round", need: 9800, price: 13.7 },
            2: { battle: "east-front-42", tier: 2, code: "gun", slot: "weapon", pool: "round", need: 5900, price: 4.6 }
          }
        }
      };
    }

    return this._withErrorCache(cacheKey, async () => {
      const raw = await this._fetchJson(`${baseUrl}/api/loot`);
      if (raw?.ok === false) {
        throw new Error(raw.error || "Loot-Radar nicht verfügbar");
      }
      const adapted = adaptLiveLootRadar(raw);
      this.cache.set(cacheKey, adapted, CACHE_TTL_MS.loot);
      return adapted;
    });
  }

  async getLootRadarBattleDeep(battleId, settings) {
    const mode = this._resolveMode(settings);
    const baseUrl = (settings?.apiBaseUrl || API_BASE_URL).replace(/\/$/, "");
    const bid = String(battleId || "").trim();
    if (!bid) {
      throw new Error("Fehlende battleId für Deep-Scan");
    }
    const cacheKey = `loot-deep:${mode}:${bid}`;

    const cached = this.cache.get(cacheKey);
    if (cached.hit && !cached.stale) return cached.value;

    if (mode === "demo") {
      return {
        updated_at: new Date().toISOString(),
        source: "demo",
        deep: true,
        cached: false,
        byBattle: {},
        byBattleByPool: {}
      };
    }

    return this._withErrorCache(cacheKey, async () => {
      const raw = await this._fetchJson(`${baseUrl}/api/loot/battle/${encodeURIComponent(bid)}`);
      if (raw?.ok === false) {
        throw new Error(raw.error || "Deep-Scan nicht verfügbar");
      }
      const adapted = {
        ...adaptLiveLootRadar(raw),
        deep: true,
        cached: Boolean(raw?.cached),
        max_pages: Number(raw?.max_pages || 25)
      };
      this.cache.set(cacheKey, adapted, 120_000);
      return adapted;
    });
  }
}
