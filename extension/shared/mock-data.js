// Realistische Demo-Daten im exakten /api/ext/v1/*-Schema
// fuer sofortige Vorfuehrung und als Fallback im Hybrid-Modus.

import { tr } from "./i18n.js";

const nowIso = () => new Date().toISOString();

export const MOCK_PLAYERS = {
  unikhorne: {
    id: "unikhorne",
    name: "Unikhorne",
    level: 48,
    build: "hybrid",
    prestige: 2410,
    country: "DE",
    unit_id: "iron-vanguard",
    unit_name: "Iron Vanguard",
    offices: ["Minister of Economy"],
    active_sanctions: 0,
    profile_url: "https://warera.unikhorne.dev/me?player=Unikhorne"
  },
  valkyrie: {
    id: "valkyrie",
    name: "Valkyrie",
    level: 54,
    build: "war",
    prestige: 3890,
    country: "DE",
    unit_id: "iron-vanguard",
    unit_name: "Iron Vanguard",
    offices: ["MU Commander"],
    active_sanctions: 0,
    profile_url: "https://warera.unikhorne.dev/me?player=Valkyrie"
  },
  mercantil: {
    id: "mercantil",
    name: "Mercantil",
    level: 41,
    build: "eco",
    prestige: 1520,
    country: "AT",
    unit_id: "alpine-guard",
    unit_name: "Alpine Guard",
    offices: ["Congress Member"],
    active_sanctions: 0,
    profile_url: "https://warera.unikhorne.dev/me?player=Mercantil"
  },
  shadowbroker: {
    id: "shadowbroker",
    name: "ShadowBroker",
    level: 37,
    build: "loot",
    prestige: 790,
    country: "PL",
    unit_id: "night-owls",
    unit_name: "Night Owls",
    offices: [],
    active_sanctions: 1,
    profile_url: "https://warera.unikhorne.dev/me?player=ShadowBroker"
  }
};

export const MOCK_CRAFT = {
  updated_at: nowIso(),
  craft_url: "https://warera.unikhorne.dev/craft",
  items: {
    steel: {
      name: "Steel",
      market_price: 14.2,
      craft_cost: 11.8,
      margin: 2.4,
      margin_pct: 20.3,
      trend_7d_pct: 4.2,
      inputs: "2x Iron + 1x Coal"
    },
    concrete: {
      name: "Concrete",
      market_price: 9.5,
      craft_cost: 8.9,
      margin: 0.6,
      margin_pct: 6.7,
      trend_7d_pct: -1.8,
      inputs: "3x Limestone"
    },
    ammo_heavy: {
      name: "Heavy Ammo",
      market_price: 26.0,
      craft_cost: 21.1,
      margin: 4.9,
      margin_pct: 23.2,
      trend_7d_pct: 11.5,
      inputs: "1x Steel + 2x Lead"
    },
    rations_q3: {
      name: "Q3 Rations",
      market_price: 7.1,
      craft_cost: 7.6,
      margin: -0.5,
      margin_pct: -6.6,
      trend_7d_pct: -8.4,
      inputs: "4x Grain"
    },
    rifle_q4: {
      name: "Q4 Rifle",
      market_price: 118.0,
      craft_cost: 101.5,
      margin: 16.5,
      margin_pct: 16.3,
      trend_7d_pct: 2.9,
      inputs: "5x Steel + 2x Parts"
    }
  }
};

export const MOCK_MUSTER = {
  "iron-vanguard": {
    updated_at: nowIso(),
    unit: { id: "iron-vanguard", name: "Iron Vanguard", members_total: 24 },
    damage: {
      burst: 184500,
      sustained_8h: 612000
    },
    readiness: {
      awake: 15,
      pill_ready: 9,
      low_food: 3
    },
    muster_url: "https://warera.unikhorne.dev/muster?unit=Iron%20Vanguard"
  },
  "alpine-guard": {
    updated_at: nowIso(),
    unit: { id: "alpine-guard", name: "Alpine Guard", members_total: 18 },
    damage: {
      burst: 112000,
      sustained_8h: 398000
    },
    readiness: {
      awake: 11,
      pill_ready: 6,
      low_food: 1
    },
    muster_url: "https://warera.unikhorne.dev/muster?unit=Alpine%20Guard"
  }
};

export function getMockMe(playerKey = "Unikhorne", displayName = null) {
  const norm = String(playerKey || "Unikhorne").trim().toLowerCase();
  const base = MOCK_PLAYERS[norm] || {
    ...MOCK_PLAYERS.unikhorne,
    id: norm,
    name: displayName || playerKey || "Unikhorne"
  };

  const unitData = MOCK_MUSTER[base.unit_id] || MOCK_MUSTER["iron-vanguard"];

  return {
    updated_at: nowIso(),
    source: "demo",
    player: {
      id: base.id,
      name: base.name,
      level: base.level,
      build: base.build,
      prestige: base.prestige,
      country: base.country,
      unit: { id: base.unit_id, name: base.unit_name }
    },
    alerts: [
      {
        type: "skill_points",
        label: tr(
          "3 offene Skillpunkte verfügbar",
          "3 unspent skill points available",
          "3 نقاط مهارة غير مستخدمة"
        ),
        severity: "warn"
      },
      { type: "election", label: "Kongresswahl in DE läuft noch 6h", severity: "info" },
      {
        type: "muster",
        label: `${unitData.unit.name}: ${unitData.readiness.awake}/${unitData.unit.members_total} wach (${Math.round(unitData.damage.burst / 1000)}k Burst)`,
        severity: "ok"
      }
    ],
    links: {
      me: `https://warera.unikhorne.dev/me?player=${encodeURIComponent(base.name)}`,
      muster: unitData.muster_url,
      craft: "https://warera.unikhorne.dev/craft"
    }
  };
}

export function getMockPlayersBatch(keys = []) {
  const players = {};
  for (const rawKey of keys) {
    const key = String(rawKey || "").trim();
    if (!key) continue;
    const norm = key.toLowerCase();
    if (MOCK_PLAYERS[norm]) {
      players[key] = { ...MOCK_PLAYERS[norm], source: "demo" };
    } else {
      players[key] = {
        id: norm,
        name: key,
        level: 25 + (norm.length * 3) % 30,
        build: ["war", "eco", "hybrid", "loot"][norm.length % 4],
        prestige: 400 + (norm.length * 137) % 1800,
        country: "DE",
        unit_name: "Free Militia",
        offices: [],
        active_sanctions: 0,
        profile_url: `https://warera.unikhorne.dev/me?player=${encodeURIComponent(key)}`,
        source: "demo"
      };
    }
  }
  return { players, source: "demo" };
}

export function getMockMuster(unitKey = "iron-vanguard") {
  const norm = String(unitKey || "iron-vanguard").trim().toLowerCase().replace(/\s+/g, "-");
  const found = MOCK_MUSTER[norm] || {
    ...MOCK_MUSTER["iron-vanguard"],
    unit: { id: norm, name: unitKey || "Military Unit", members_total: 16 },
    muster_url: `https://warera.unikhorne.dev/muster?unit=${encodeURIComponent(unitKey)}`
  };
  return { ...found, updated_at: nowIso(), source: "demo" };
}

export const MOCK_MARKET = {
  updated_at: nowIso(),
  market_url: "https://warera.unikhorne.dev/market",
  items: {
    steel: {
      name: "Steel",
      kind: "resource",
      avg_7d: 15.1,
      current_price: 14.2,
      volume_24h: 18400
    },
    ammo_heavy: {
      name: "Heavy Ammo",
      kind: "resource",
      avg_7d: 23.4,
      current_price: 26.0,
      volume_24h: 9200
    },
    rations_q3: {
      name: "Q3 Rations",
      kind: "resource",
      avg_7d: 7.8,
      current_price: 7.1,
      volume_24h: 24100
    },
    case1: {
      name: "Case 1",
      kind: "case",
      avg_7d: 88.0,
      current_price: 82.0,
      fair_value_ev: 92.4
    },
    case2: {
      name: "Case 2",
      kind: "case",
      avg_7d: 210.0,
      current_price: 235.0,
      fair_value_ev: 214.0
    },
    case_tactical: {
      name: "Tactical Case",
      kind: "case",
      avg_7d: 88.0,
      current_price: 82.0,
      fair_value_ev: 92.4
    },
    case_elite: {
      name: "Elite War Case",
      kind: "case",
      avg_7d: 210.0,
      current_price: 235.0,
      fair_value_ev: 214.0
    }
  }
};

export const MOCK_BATTLES = {
  "east-front-42": {
    updated_at: nowIso(),
    battle: {
      id: "east-front-42",
      title: "Battle of Silesia",
      attacker: "DE",
      defender: "PL",
      round: 4
    },
    sides: {
      attacker: { country: "DE", bounty_per_1k: 1.85, bounty_pool: 420, contract_per_1k: 0.45 },
      defender: { country: "PL", bounty_per_1k: 0.95, bounty_pool: 180, contract_per_1k: 0 }
    },
    payout: {
      reward_per_1k_dmg: 1.85,
      efficiency_grade: "A",
      best_side: "DE",
      contract_bonus_pct: 18.0
    },
    matchup: {
      win_prob_attacker: 62,
      tempo: "Hoch"
    },
    battle_url: "https://warera.unikhorne.dev/battle?id=east-front-42"
  },
  "alpine-pass-19": {
    updated_at: nowIso(),
    battle: {
      id: "alpine-pass-19",
      title: "Alpine Pass Skirmish",
      attacker: "AT",
      defender: "IT",
      round: 2
    },
    payout: {
      reward_per_1k_dmg: 0.92,
      efficiency_grade: "C",
      best_side: "IT",
      contract_bonus_pct: 4.5
    },
    matchup: {
      win_prob_attacker: 44,
      tempo: "Mittel"
    },
    battle_url: "https://warera.unikhorne.dev/battle?id=alpine-pass-19"
  }
};

export function getMockCraft() {
  return {
    ...MOCK_CRAFT,
    scrap_bid: 0.42,
    floors: {
      common: { rarity: "common", label: "Common", dismantle_yield: 6, floor_btc: 2.52 },
      uncommon: { rarity: "uncommon", label: "Uncommon", dismantle_yield: 18, floor_btc: 7.56 },
      rare: { rarity: "rare", label: "Rare", dismantle_yield: 54, floor_btc: 22.68 },
      epic: { rarity: "epic", label: "Epic", dismantle_yield: 162, floor_btc: 68.04 },
      legendary: { rarity: "legendary", label: "Legendary", dismantle_yield: 486, floor_btc: 204.12 },
      mythic: { rarity: "mythic", label: "Mythic", dismantle_yield: 1458, floor_btc: 612.36 },
      helmet1: { rarity: "common", label: "Common", dismantle_yield: 6, floor_btc: 2.52 },
      helmet2: { rarity: "uncommon", label: "Uncommon", dismantle_yield: 18, floor_btc: 7.56 },
      helmet3: { rarity: "rare", label: "Rare", dismantle_yield: 54, floor_btc: 22.68 },
      helmet4: { rarity: "epic", label: "Epic", dismantle_yield: 162, floor_btc: 68.04 },
      chest3: { rarity: "rare", label: "Rare", dismantle_yield: 54, floor_btc: 22.68 },
      rifle: { rarity: "rare", label: "Rare", dismantle_yield: 54, floor_btc: 22.68 }
    },
    updated_at: nowIso(),
    source: "demo"
  };
}

export function getMockFightCost(userId = "demo") {
  return {
    updated_at: nowIso(),
    source: "demo",
    user_id: userId,
    food: "steak",
    loadout: { ammo: "green", pill: "active", weapon: "rifle" },
    dph: 1420,
    pass: {
      hits: 22,
      damage: 31240,
      profit_per_hit: 0.38,
      cost_per_hit: 1.94,
      income_per_hit: 2.32,
      profit_total: 8.36,
      cost_total: 42.68,
      cost_per_1k: 1.3662,
      btc: { ammo: 18.2, food: 12.1, wear: 12.38, bounty: 38.4, cases: 12.64, spoils: 0 }
    },
    day: {
      hits: 146,
      damage: 207320,
      profit_per_hit: 0.29,
      profit_total: 42.34
    }
  };
}

export function getMockWorkforceMoves(query = "Khorne") {
  return {
    updated_at: nowIso(),
    source: "demo",
    query,
    horizon_days: 14,
    gain_day: 2.27,
    gain_horizon: 31.78,
    employees: 9,
    moves: [
      { name: "Alieu", from_name: "Dicks Fishsticks", to_name: "Cedrics Coca", value_day: 1.45 },
      { name: "Miriam", from_name: "Dicks Fishsticks", to_name: "Dolores Cocolores", value_day: 0.82 }
    ],
    url: "https://warera.unikhorne.dev/economy"
  };
}

export function getMockMarket() {
  return { ...MOCK_MARKET, updated_at: nowIso(), source: "demo" };
}

export function getMockBattle(battleId = "east-front-42") {
  const norm = String(battleId || "east-front-42").trim().toLowerCase();
  const found = MOCK_BATTLES[norm] || {
    ...MOCK_BATTLES["east-front-42"],
    battle: {
      id: norm,
      title: `Battle ${battleId}`,
      attacker: "DE",
      defender: "FR",
      round: 1
    },
    battle_url: `https://warera.unikhorne.dev/battle?id=${encodeURIComponent(battleId)}`
  };
  return { ...found, updated_at: nowIso(), source: "demo" };
}
