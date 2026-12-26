import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { ROLE_PRESETS } from "../extension/shared/config.js";
import {
  resolveLang,
  resolveApiLang,
  isRtlLang,
  nextCycleLang,
  setActiveLang,
  tr
} from "../extension/shared/i18n.js";
import {
  matchRoute,
  extractPlayerKeyFromElement,
  detectCurrentPlayerFromDom,
  normalizeItemKey,
  isSkinSrc,
  skinSlotFromKey
} from "../extension/shared/selectors.js";
import { TtlCache } from "../extension/shared/cache.js";
import {
  WareraApiClient,
  adaptLiveMe,
  adaptLiveCraft,
  adaptLiveFightCost,
  adaptLiveMarket,
  adaptLiveMuster,
  adaptLiveBattle,
  adaptLiveWorkforceMoves,
  adaptLiveContracts,
  adaptLiveLootRadar
} from "../extension/shared/api-client.js";
import {
  formatCraftSummary,
  resolveCraftSelection,
  expectedCraftCodes,
  resolveCraftDialogCodes,
  CraftOverlayModule
} from "../extension/content/modules/craft-overlay.js";
import { MeDrawerModule } from "../extension/content/modules/me-drawer.js";
import {
  formatWorkforceGainBadges,
  computeWorkforcePanelLayout,
  renderWorkforceCardHtml,
  WorkforceOverlayModule
} from "../extension/content/modules/workforce-overlay.js";
import { formatMarketSummary, extractTileCasePrice } from "../extension/content/modules/market-overlay.js";
import {
  getBattleGradeClass,
  formatHitProfit,
  computeSideBattleProjection,
  readBattleEquipmentSignature,
  canTriggerFreshRefresh
} from "../extension/content/modules/battle-overlay.js";
import {
  resolveScrapFloor,
  formatScrapBadge,
  resolveGearCode,
  parseCardRolls,
  sellOrScrap,
  formatVerdictBadge,
  classifyTileRarityFromRgb,
  detectInventoryTileRarity,
  resolveInventoryMarketPrice,
  ScrapOverlayModule
} from "../extension/content/modules/scrap-overlay.js";
import { createUserscriptFetch } from "../extension/content/bridge.js";
import {
  parseCompactNumber,
  computeAuctionProfit,
  matchContractRow,
  resolveAuctionBonus
} from "../extension/content/modules/auctions-overlay.js";
import {
  parseCaseOddsFromText,
  computeCaseLuck,
  classifyRarityFromRgb,
  isCaseOpenDialog,
  parseFallbackCountsFromText,
  parseCaseCountsFromDialog,
  CaseOddsOverlayModule
} from "../extension/content/modules/case-odds-overlay.js";
import {
  selectBattleLootPills,
  evaluateLootWorth,
  bestBattleLootBonusPct,
  lootPillBorderCss,
  buildLootFetchMessages,
  formatLootNeed,
  mergeDeepLootBattle,
  formatLootPayoutHint,
  extractPlayerBattleDamage,
  resolveReachedPoolTier,
  LootRadarOverlayModule
} from "../extension/content/modules/loot-radar-overlay.js";
import {
  compareSemver,
  isNewerVersion,
  fetchLatestExtensionInfo
} from "../extension/shared/update-checker.js";
import { safeHttpsUrl } from "../extension/content/styles.js";
import { buildPackages } from "../scripts/build-packages.mjs";
import { buildUserscript } from "../scripts/build-userscript.mjs";
import { verifyPackageParity } from "../scripts/verify-packages.mjs";
import { packageZips, listZipEntryNames } from "../scripts/package-zip.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

test("manifest.json ist gueltiges Manifest V3 mit minimalen Permissions", () => {
  const manifestPath = path.join(ROOT, "extension", "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.ok(!manifest.host_permissions.includes("<all_urls>"));
  assert.equal(manifest.content_security_policy?.extension_pages, "script-src 'self'; object-src 'none'");
  assert.equal(safeHttpsUrl("https://warera.unikhorne.dev/me"), "https://warera.unikhorne.dev/me");
  assert.equal(safeHttpsUrl("javascript:alert(1)"), "https://warera.unikhorne.dev");
  assert.equal(safeHttpsUrl("http://insecure.example"), "https://warera.unikhorne.dev");
  assert.equal(resolveLang("auto", "de-DE"), "de");
  assert.equal(resolveLang("auto", "en-US"), "en");
  assert.equal(resolveLang("en", "de-DE"), "en");
  setActiveLang("en");
  assert.equal(tr("Kopfgeld", "Bounty"), "Bounty");
  setActiveLang("de");
  assert.equal(tr("Kopfgeld", "Bounty"), "Kopfgeld");
  for (const iconPath of Object.values(manifest.icons)) {
    assert.ok(fs.existsSync(path.join(ROOT, "extension", iconPath)), `Icon fehlt: ${iconPath}`);
  }
});

test("matchRoute erkennt Profile, MU, Battle, Craft und Market ueber Pathname und Hash", () => {
  assert.deepEqual(matchRoute("/user/Valkyrie"), { type: "profile", key: "Valkyrie" });
  assert.deepEqual(matchRoute("/player/12345"), { type: "profile", key: "12345" });
  assert.deepEqual(matchRoute("/", "#/unit/iron-vanguard"), { type: "unit", key: "iron-vanguard" });
  assert.deepEqual(matchRoute("/mu/alpine-guard"), { type: "unit", key: "alpine-guard" });
  assert.deepEqual(matchRoute("/", "#/battle/east-front-42"), { type: "battle", key: "east-front-42" });
  assert.deepEqual(matchRoute("/craft"), { type: "craft", key: null });
  assert.deepEqual(matchRoute("/", "#/companies"), { type: "craft", key: null });
  assert.deepEqual(matchRoute("/market"), { type: "market", key: null });
  assert.deepEqual(matchRoute("/world"), { type: "other", key: null });
});

test("normalizeItemKey und extractPlayerKeyFromElement arbeiten robust", () => {
  assert.equal(normalizeItemKey("Heavy Ammo "), "heavy_ammo");
  assert.equal(normalizeItemKey("Q4 Rifle!"), "q4_rifle");

  const fakeAttrEl = {
    getAttribute: (name) => (name === "data-player-key" ? "ShadowBroker" : null)
  };
  assert.equal(extractPlayerKeyFromElement(fakeAttrEl), "ShadowBroker");

  const fakeLinkEl = {
    getAttribute: (name) => (name === "href" ? "#/user/Mercantil" : null)
  };
  assert.equal(extractPlayerKeyFromElement(fakeLinkEl), "Mercantil");
});

test("TtlCache respektiert Ablaufzeit und maxEntries-Grenze", () => {
  const cache = new TtlCache(3);
  cache.set("k", { ok: true }, 1000, 10_000);
  assert.deepEqual(cache.get("k", 10_500), { hit: true, stale: false, value: { ok: true } });
  assert.deepEqual(cache.get("k", 11_000), { hit: true, stale: true, value: { ok: true } });

  cache.set("a", 1, 5000, 12_000);
  cache.set("b", 2, 5000, 12_000);
  cache.set("c", 3, 5000, 12_000);
  assert.equal(cache.size(), 3); // "k" war abgelaufen und wurde geprunt
  cache.set("d", 4, 5000, 12_000);
  assert.equal(cache.size(), 3); // FIFO-Eviction verhindert unbegrenztes RAM-Wachstum
});

test("WareraApiClient dedupliziert und cached /api/users/batch Anfragen fuer 24-Hex-IDs", async () => {
  let batchCalls = 0;
  const id1 = "aaaaaaaaaaaaaaaaaaaaaaaa";
  const id2 = "bbbbbbbbbbbbbbbbbbbbbbbb";
  const fakeFetch = async (url, opts) => {
    if (url.endsWith("/api/countries")) {
      return { ok: true, json: async () => ([{ id: "cccccccccccccccccccccccc", name: "Germany" }]) };
    }
    if (url.endsWith("/api/mus/index")) {
      return { ok: true, json: async () => ([{ id: "dddddddddddddddddddddddd", name: "Iron Vanguard" }]) };
    }
    batchCalls += 1;
    assert.ok(url.endsWith("/api/users/batch"));
    const body = JSON.parse(opts.body);
    return {
      ok: true,
      json: async () => ({
        users: body.ids.map((id) => ({
          _id: id,
          username: id === id1 ? "DemoPlayer" : "OtherPlayer",
          country: "cccccccccccccccccccccccc",
          mu: "dddddddddddddddddddddddd",
          leveling: { level: 48, prestigeLevel: 2410 },
          skills: { attack: { level: 12 }, production: { level: 2 } }
        }))
      })
    };
  };

  const client = new WareraApiClient({ fetchImpl: fakeFetch });
  const settings = { dataMode: "live", apiBaseUrl: "https://warera.unikhorne.dev" };

  const res1 = await client.getPlayersBatch([id1, id1, id2], settings);
  assert.equal(batchCalls, 1);
  assert.equal(Object.keys(res1.players).length, 2);
  assert.equal(res1.players[id1].name, "DemoPlayer");
  assert.equal(res1.players[id1].build, "war");
  assert.equal(res1.players[id1].country, "Germany");
  assert.equal(res1.players[id1].unit_name, "Iron Vanguard");

  const res2 = await client.getPlayersBatch([id1, id2], settings);
  assert.equal(batchCalls, 1);
  assert.equal(res2.cachedAll, true);
});

test("Live-Adapter mappen echte warera.unikhorne.dev Responses korrekt", () => {
  const me = adaptLiveMe(
    {
      ok: true,
      signals: {
        id: "aaaaaaaaaaaaaaaaaaaaaaaa",
        name: "DemoPlayer",
        level: 48,
        prestige: 12,
        points_free: 4,
        build: { build: "war" },
        country: { id: "c1", name: "Germany" },
        mu: { id: "m1", name: "Iron Vanguard" }
      },
      now: [{ key: "election", label_text: "Wahl offen", why_text: "Kongress laeuft" }]
    },
    "https://warera.unikhorne.dev"
  );
  assert.equal(me.player.name, "DemoPlayer");
  assert.equal(me.player.build, "war");
  assert.equal(me.alerts.length, 2);

  const craft = adaptLiveCraft(
    {
      ready: true,
      rarities: [
        {
          rarity: "epic",
          label: "Epic",
          cost: 100,
          cost_targeted: 120,
          ev_best: 124,
          margin: 24,
          margin_pct: 24.0,
          per_code: [{ code: "sniper", label: "Sniper", ev_best: 132 }]
        }
      ]
    },
    "https://warera.unikhorne.dev"
  );
  assert.equal(craft.items.epic.margin, 24);
  assert.equal(craft.items.sniper.random_margin, 32);
  assert.equal(craft.items.sniper.margin, 12);
  const sniperSum = formatCraftSummary(craft.items.sniper);
  assert.equal(sniperSum.randomShortPct, "R +32%");
  assert.equal(sniperSum.targetedShortPct, "G +10%");

  const market = adaptLiveMarket(
    { items: [{ code: "steel", label: "Steel", price: 14.2, delta_7d: -0.05 }] },
    { cases: [{ code: "case2", label: "Case 2", case_price: 80, scrap_ev: 92 }] },
    "https://warera.unikhorne.dev"
  );
  assert.equal(market.items.steel.current_price, 14.2);
  assert.equal(market.items.case2.fair_value_ev, 92);
  assert.equal(market.items.case2.sale_value_ev, null);

  const muster = adaptLiveMuster(
    {
      id: "m1",
      name: "Iron Vanguard",
      stats: { total: 20, active_count: 14, battle_ready_count: 9, hungry_count: 2, total_burst_active: 150000, total_sustained_active: 500000 }
    },
    "m1",
    "https://warera.unikhorne.dev"
  );
  assert.equal(muster.damage.burst, 150000);
  assert.equal(muster.readiness.pill_ready, 9);

  const battle = adaptLiveBattle(
    {
      attackerCountry: "Germany",
      defenderCountry: "Poland",
      attackerCountryId: "c-de",
      defenderCountryId: "c-pl",
      attackerPoints: 600,
      defenderPoints: 400
    },
    "b1",
    "https://warera.unikhorne.dev",
    { bounties: [{ battleId: "b1", side: "defender", perK: 0.02, pool: 61 }] },
    { auctions: [{ battle: "b1", forCountry: "c-de", currentPerK: 0.45 }] }
  );
  assert.equal(battle.matchup.win_prob_attacker, 60);
  assert.equal(battle.sides.defender.bounty_per_1k, 0.02);
  assert.equal(battle.sides.defender.bounty_pool, 61);
  assert.equal(battle.sides.attacker.contract_per_1k, 0.45);
});

test("WareraApiClient meldet Fehler statt Demo-Daten (kein Hybrid-Fallback, 404/429 Workforce)", async () => {
  const failingFetch = async () => {
    throw new Error("network down");
  };
  const client = new WareraApiClient({ fetchImpl: failingFetch });
  // Selbst wenn alte Einstellungen noch dataMode: "hybrid" enthalten, wird live erzwungen
  const settings = { dataMode: "hybrid", playerName: "" };

  await assert.rejects(() => client.getMe("", settings), /Kein Spieler/);
  await assert.rejects(() => client.getMe("TestUser", settings), /network down/);
  await assert.rejects(() => client.getPlayersBatch(["aaaaaaaaaaaaaaaaaaaaaaaa"], settings), /network down/);
  await assert.rejects(() => client.getCraft(settings), /network down/);
  await assert.rejects(() => client.getMuster("iron-vanguard", settings), /network down/);
  await assert.rejects(() => client.getMarket(settings), /network down/);
  await assert.rejects(() => client.getBattle("east-front-42", settings), /network down/);
  await assert.rejects(() => client.getFightCost("aaaaaaaaaaaaaaaaaaaaaaaa", settings), /network down/);
  await assert.rejects(() => client.getWorkforceMoves("", settings), /Kein Spieler/);
  await assert.rejects(() => client.getWorkforceMoves("TestUser", settings), /network down/);
  await assert.rejects(() => client.getLootRadar(settings), /network down/);

  // Explizite 404 no_employees und 429 Zustaende fuer /api/wirtschaft/moves
  const client404 = new WareraApiClient({
    fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({ ready: false, error: "no_employees" }) })
  });
  const wf404 = await client404.getWorkforceMoves("TestUser", { dataMode: "live" });
  assert.equal(wf404.status, "no_employees");

  const client429 = new WareraApiClient({
    fetchImpl: async () => ({ ok: false, status: 429, json: async () => ({ ready: false, refresh_wait_s: 22 }) })
  });
  const wf429 = await client429.getWorkforceMoves("TestUser", { dataMode: "live" });
  assert.equal(wf429.status, "rate_limited");
  assert.equal(wf429.retryAfter, 22);
});

test("formatCraftSummary formatiert positive und negative Margen korrekt", () => {
  const pos = formatCraftSummary({
    craft_cost: 11.8,
    market_price: 14.2,
    margin: 2.4,
    margin_pct: 20.3,
    trend_7d_pct: 4.2
  });
  assert.equal(pos.positive, true);
  assert.equal(pos.marginText, "+2.4 (+20.3%)");
  assert.equal(pos.trendText, "7d +4.2%");

  const neg = formatCraftSummary({
    craft_cost: 7.6,
    market_price: 7.1,
    margin: -0.5,
    margin_pct: -6.6,
    trend_7d_pct: -8.4
  });
  assert.equal(neg.positive, false);
  assert.equal(neg.marginText, "-0.5 (-6.6%)");
});

test("formatMarketSummary bewertet Rohstoffe (7d-Diff) und Cases (EV)", () => {
  const cheapSteel = formatMarketSummary({
    kind: "resource",
    avg_7d: 15.0,
    current_price: 13.5
  });
  assert.equal(cheapSteel.isCase, false);
  assert.equal(cheapSteel.isGoodDeal, true);
  assert.equal(cheapSteel.badgeText, "7d -10.0%");

  const goodCase = formatMarketSummary({
    kind: "case",
    avg_7d: 88.0,
    current_price: 80.0,
    fair_value_ev: 92.0
  });
  assert.equal(goodCase.isCase, true);
  assert.equal(goodCase.isGoodDeal, true);
  assert.equal(goodCase.badgeText, "Zerlegewert 92.00 BTC (+15.0% zum Preis)");
});

test("getBattleGradeClass und ROLE_PRESETS sind konsistent", () => {
  assert.equal(getBattleGradeClass("A"), "we-badge--pos");
  assert.equal(getBattleGradeClass("B"), "we-badge--info");
  assert.equal(getBattleGradeClass("C"), "we-badge--warn");
  assert.equal(getBattleGradeClass("D"), "we-badge--neg");

  assert.equal(ROLE_PRESETS.soldier.modules.musterOverlay, true);
  assert.equal(ROLE_PRESETS.soldier.modules.battleOverlay, true);
  assert.equal(ROLE_PRESETS.soldier.modules.craftOverlay, false);
  assert.equal(ROLE_PRESETS.trader.modules.craftOverlay, true);
  assert.equal(ROLE_PRESETS.trader.modules.marketOverlay, true);
});

test("matchRoute erkennt echte app.warera.io Routen inkl. Inventory-Subroute und 24-Hex-IDs", () => {
  assert.deepEqual(matchRoute("/user/aaaaaaaaaaaaaaaaaaaaaaaa"), {
    type: "profile",
    key: "aaaaaaaaaaaaaaaaaaaaaaaa"
  });
  assert.deepEqual(matchRoute("/user/aaaaaaaaaaaaaaaaaaaaaaaa/inventory"), {
    type: "inventory",
    key: "aaaaaaaaaaaaaaaaaaaaaaaa"
  });
  assert.deepEqual(matchRoute("/mu/bbbbbbbbbbbbbbbbbbbbbbbb/contracts"), {
    type: "unit",
    key: "bbbbbbbbbbbbbbbbbbbbbbbb"
  });
  assert.deepEqual(matchRoute("/battle/cccccccccccccccccccccccc"), {
    type: "battle",
    key: "cccccccccccccccccccccccc"
  });
  assert.deepEqual(matchRoute("/market/equipments"), { type: "market", key: null });
  assert.deepEqual(matchRoute("/company/dddddddddddddddddddddddd"), { type: "craft", key: null });
});

test("extractPlayerKeyFromElement ignoriert /inventory-Links und detectCurrentPlayerFromDom erkennt Spieler", () => {
  const invLink = {
    getAttribute: (name) => (name === "href" ? "/user/aaaaaaaaaaaaaaaaaaaaaaaa/inventory" : null)
  };
  assert.equal(extractPlayerKeyFromElement(invLink), null);

  const liveHitLink = {
    getAttribute: (name) => (name === "data-href" ? "/user/bbbbbbbbbbbbbbbbbbbbbbbb" : null)
  };
  assert.equal(extractPlayerKeyFromElement(liveHitLink), "bbbbbbbbbbbbbbbbbbbbbbbb");

  const fakeDoc = {
    querySelector: (sel) => {
      if (sel.includes("/inventory")) return invLink;
      if (sel.includes('avatar"')) {
        return { getAttribute: (n) => (n === "alt" ? "DemoPlayer avatar" : null) };
      }
      return null;
    }
  };
  assert.deepEqual(detectCurrentPlayerFromDom(fakeDoc), {
    id: "aaaaaaaaaaaaaaaaaaaaaaaa",
    name: "DemoPlayer"
  });
});

test("adaptLiveFightCost und formatHitProfit berechnen DPH, Burst, 24h und +/- pro Hit", () => {
  const fc = adaptLiveFightCost(
    {
      ready: true,
      user_id: "aaaaaaaaaaaaaaaaaaaaaaaa",
      default_food: "steak",
      loadout: { ammo: "green", pill: "active", weapon: "rifle" },
      foods: {
        steak: {
          pass: { hits: 20, damage: 30000, profit: 8.0, cost: 40.0, income: 48.0 },
          day: { hits: 140, damage: 210000, profit: 42.0, cost: 280.0, income: 322.0 }
        }
      }
    },
    "aaaaaaaaaaaaaaaaaaaaaaaa"
  );
  assert.equal(fc.dph, 1500);
  assert.equal(fc.pass.damage, 30000);
  assert.equal(fc.day.damage, 210000);
  assert.equal(fc.pass.profit_per_hit, 0.4);

  const badge = formatHitProfit(fc);
  assert.equal(badge.positive, true);
  assert.equal(badge.text, "+0.40 BTC/Hit");
});

test("resolveScrapFloor und formatScrapBadge berechnen reinen Inventar-Schrottwert ohne SNIPE/Markt", () => {
  const floors = {
    common: { rarity: "common", label: "Common", dismantle_yield: 6, floor_btc: 2.52 },
    rare: { rarity: "rare", label: "Rare", dismantle_yield: 54, floor_btc: 22.68 }
  };

  const helmet3 = resolveScrapFloor("helmet3", floors);
  assert.equal(helmet3.floor_btc, 22.68);
  const rifle = resolveScrapFloor("rifle", floors);
  assert.equal(rifle.rarity, "rare");

  const invBadge = formatScrapBadge(helmet3);
  assert.equal(invBadge.badgeText, "Schrott 22.68 BTC");
  assert.equal(invBadge.compactText, "♻ 22.68");
  assert.ok(!invBadge.badgeText.includes("SNIPE"));

  const scrapSrc = fs.readFileSync(
    path.join(ROOT, "extension", "content", "modules", "scrap-overlay.js"),
    "utf8"
  );
  const mainSrc = fs.readFileSync(path.join(ROOT, "extension", "content", "main.js"), "utf8");
  assert.ok(!/\bsnipe\b/i.test(scrapSrc), "SNIPE darf nicht mehr in scrap-overlay.js stehen");
  assert.ok(scrapSrc.includes("/inventory"), "scrap-overlay.js muss auf /inventory begrenzt sein");
  assert.ok(!mainSrc.includes('route.type === "market") && m.scrapOverlay'));
});

test("resolveCraftSelection wechselt sauber zwischen Random und gezieltem Item", () => {
  const craftData = {
    items: {
      mythic: { name: "Mythic", craft_cost: 486, market_price: 503.5, margin: 17.5, margin_pct: 3.6 },
      jet: { name: "Jet", craft_cost: 520, market_price: 562.1, margin: 42.1, margin_pct: 8.1 }
    },
    floors: {
      mythic: { rarity: "mythic", label: "Mythic", dismantle_yield: 1458, floor_btc: 370.84 }
    }
  };

  const rnd = resolveCraftSelection(craftData, "mythic", null);
  assert.equal(rnd.mode, "random");
  assert.equal(rnd.item.margin, 17.5);
  assert.equal(rnd.floorEntry.floor_btc, 370.84);

  const targeted = resolveCraftSelection(craftData, "mythic", "jet");
  assert.equal(targeted.mode, "targeted");
  assert.equal(targeted.item.margin, 42.1);
  assert.ok(targeted.title.includes("GEZIELT: JET"));
});

test("computeSideBattleProjection rechnet Seiten-Bonus, Kopfgeld, Vertrag und BTC/Hit korrekt", () => {
  const fightCost = {
    dph: 1000,
    pass: { hits: 20, damage: 20000, cost_per_hit: 2.0, btc: { cases: 4.0, spoils: 0 } },
    day: { hits: 100, damage: 100000 }
  };
  const battleData = {
    battle: { attacker: "Mexico", defender: "Costa Rica" },
    sides: {
      defender: { country: "Costa Rica", bounty_per_1k: 1.5, bounty_pool: 30, contract_per_1k: 0.5, contract_winner_mu: "mu-1" },
      attacker: { country: "Mexico", bounty_per_1k: 0, bounty_pool: 0, contract_per_1k: 0 }
    }
  };

  const defProj = computeSideBattleProjection(fightCost, battleData, "defender", 35, "mu-1");
  assert.equal(defProj.effectiveDph, 1350);
  assert.equal(defProj.effectiveBurst, 27000);
  assert.equal(defProj.effective24h, 135000);
  // Kopfgeld 1.35 * 1.5 = 2.025, Vertrag 1.35 * 0.5 = 0.675, Loot 4/20 = 0.2 -> Erloes 2.90 - Kosten 2.00 = +0.90
  assert.equal(Number(defProj.profitPerHit.toFixed(2)), 0.9);
  assert.equal(defProj.positive, true);
  // Burst-Kopfgeld 27 * 1.5 = 40.5, gedeckelt auf Pool 30
  assert.equal(defProj.burstBounty, 30);

  const atkProj = computeSideBattleProjection(fightCost, battleData, "attacker", 20);
  assert.equal(atkProj.effectiveDph, 1200);
  assert.equal(atkProj.bountyPer1k, 0);
  assert.equal(atkProj.positive, false);
});

test("adaptLiveWorkforceMoves mappt /api/wirtschaft/moves korrekt", () => {
  const wf = adaptLiveWorkforceMoves(
    {
      ready: true,
      moves: {
        horizon_days: 14,
        gain_day_first: 2.27,
        gain_horizon: 31.78,
        employees: 9,
        moves: [
          { name: "Alieu", from_name: "Dicks Fishsticks", to_name: "Cedrics Coca", value_day: 1.45 }
        ]
      }
    },
    "Khorne",
    "https://warera.unikhorne.dev"
  );
  assert.equal(wf.gain_day, 2.27);
  assert.equal(wf.moves.length, 1);
  assert.equal(wf.moves[0].to_name, "Cedrics Coca");
});

test("parseCompactNumber und computeAuctionProfit berechnen persoenlichen Ausschreibungsertrag", () => {
  assert.equal(parseCompactNumber("3M"), 3_000_000);
  assert.equal(parseCompactNumber("1.65k"), 1650);
  assert.deepEqual(matchRoute("/battles"), { type: "battlesList", key: null });

  const fightCost = {
    dph: 1000,
    pass: { hits: 100, damage: 100_000, cost_per_hit: 0.13, btc: { cases: 0, spoils: 0 } }
  };
  // Mit Full Order (+30%): effectiveDph = 1300 -> Kosten/1M = 100, Break-Even = 100/1M
  // Bei Preis 110/1M: Netto/1M = +10, Burst (130k = 0.13M) = +1.3 BTC
  const res = computeAuctionProfit(fightCost, {
    targetDamage: 15_000_000,
    pricePer1M: 110,
    bidPer1M: 100
  });
  assert.equal(res.orderBonusPct, 30);
  assert.equal(res.effectiveDph, 1300);
  assert.equal(res.positive, true);
  assert.equal(Math.round(res.breakEvenPer1M), 100);
  assert.equal(Number(res.netPer1M.toFixed(1)), 10);
  assert.equal(Number(res.burstNet.toFixed(1)), 1.3);
  assert.equal(Number(res.bidNetPer1M.toFixed(1)), 0);
});

test("parseCaseOddsFromText und computeCaseLuck berechnen Ist vs. Erwartet fuer geoeffnete Kisten", () => {
  const odds = parseCaseOddsFromText(
    "0.01% Mythic 0.04% Legendary 0.85% Epic 7.1% Rare 30% Uncommon 62% Common"
  );
  assert.equal(odds.epic, 0.85);
  assert.equal(odds.common, 62);

  const rows = computeCaseLuck(5314, odds, {
    common: 3292,
    uncommon: 1585,
    rare: 384,
    epic: 53,
    legendary: 0,
    mythic: 0
  });
  const epic = rows.find((r) => r.key === "epic");
  const legendary = rows.find((r) => r.key === "legendary");
  assert.equal(epic.status, "lucky"); // 53 vs ~45.2
  assert.equal(legendary.status, "unlucky"); // 0 vs ~2.1

  assert.equal(classifyRarityFromRgb(148, 163, 184), "common");
  assert.equal(classifyRarityFromRgb(74, 222, 128), "uncommon");
  assert.equal(classifyRarityFromRgb(96, 165, 250), "rare");
  assert.equal(classifyRarityFromRgb(192, 132, 252), "epic");
  assert.equal(classifyRarityFromRgb(251, 191, 36), "legendary");
  assert.equal(classifyRarityFromRgb(248, 113, 113), "mythic");
});

test("adaptLiveContracts und matchContractRow matchen Allianz-, SR- und Full-Order-Boni exakt", () => {
  const adapted = adaptLiveContracts({
    sim: { sr_effective: "actual" },
    rows: [
      {
        battle: "b-sicily",
        side: "attacker",
        country: "Libya",
        opponent: "Italy",
        region: "Sicily",
        cap_pct: 60,
        default: "none|none",
        combos: {
          "none|none": { m: [[100000, 15, 0.1, 0, 0, 2, 100000, 0.1, 100000, 15]], contract: { min_per_k: 0.14 } },
          "high|high": { m: [[145000, 45, 0.08, 0, 0, 2, 145000, 0.08, 145000, 45]], contract: { min_per_k: 0.095 } }
        }
      }
    ]
  });
  assert.equal(adapted.rows.length, 1);
  assert.equal(adapted.rows[0].bonus_pct, 45);
  assert.equal(adapted.rows[0].min_per_k, 0.095);

  const hit = matchContractRow(adapted.rows, {
    country: "Libya",
    cardText: "Kämpfe für Libyen in Kampf um Sicily Schaden 10M Preis 50 / 1M"
  });
  assert.ok(hit);
  assert.equal(hit.battle, "b-sicily");
  assert.equal(hit.bonus_pct, 45);
});

test("adaptLiveLootRadar und selectBattleLootPills aggregieren guenstigsten DMG je Tier (Gruen bis Mythic)", () => {
  const adapted = adaptLiveLootRadar({
    updated_at: "2026-12-01T19:00:00Z",
    total_battles: 1,
    min_tier: 2,
    items: [
      { battle: "b1", pool: "round", tier: 4, code: "sniper", need: 80_000, price: 25 },
      { battle: "b1", pool: "battle", tier: 4, code: "helmet", need: 30_000, price: 22 },
      { battle: "b1", pool: "round", tier: 3, code: "boots", need: 10_000, price: 6 },
      { battle: "b1", pool: "round", tier: 2, code: "gloves", need: 6_000, price: 2 },
      { battle: "b1", pool: "battle", tier: 5, code: "tank", need: 600_000, price: 180 }
    ]
  });

  const tiers = adapted.byBattle.b1;
  assert.ok(tiers);
  assert.equal(tiers[4].need, 30_000);
  assert.equal(tiers[4].code, "helmet");
  assert.equal(tiers[3].need, 10_000);
  assert.equal(tiers[2].need, 6_000);
  assert.equal(tiers[5].need, 600_000);

  // Epic (30k <= 50k), Rare (10k <= 15k), Uncommon (6k <= 8k) sind Schnaeppchen;
  // Legendary (600k > 250k) ist kein Schnaeppchen -> Top-3 Pills sind Epic, Rare, Uncommon
  const pills = selectBattleLootPills(tiers, 3);
  assert.equal(pills.length, 3);
  assert.deepEqual(
    pills.map((p) => [p.tier, p.need, p.isBargain]),
    [
      [4, 30_000, true],
      [3, 10_000, true],
      [2, 6_000, true]
    ]
  );
});

test("update-checker vergleicht SemVer sauber und erkennt neue Versionen von /extension/latest.json", async () => {
  assert.equal(compareSemver("0.3.0", "0.2.0"), 1);
  assert.equal(compareSemver("v0.2.0", "0.2.0"), 0);
  assert.equal(compareSemver("0.2.0", "0.10.0"), -1);
  assert.equal(isNewerVersion("0.2.0", "0.2.1"), true);
  assert.equal(isNewerVersion("0.2.0", "0.2.0"), false);

  const info = await fetchLatestExtensionInfo(
    "https://warera.unikhorne.dev",
    "0.2.0",
    async (url) => {
      assert.equal(url, "https://warera.unikhorne.dev/api/extension/latest");
      return {
        ok: true,
        json: async () => ({
          version: "0.3.0",
          download_url: "https://warera.unikhorne.dev/extension",
          notes: "Loot-Radar + Update-Checker"
        })
      };
    }
  );
  assert.equal(info.updateAvailable, true);
  assert.equal(info.latestVersion, "0.3.0");
  assert.equal(info.downloadUrl, "https://warera.unikhorne.dev/extension");
});

test("background.js: update hint uses firefox_version in Firefox and version in Chrome", async () => {
  const chromeManifest = JSON.parse(fs.readFileSync(path.join(ROOT, "extension", "manifest.json"), "utf8"));
  const geckoManifest = { ...chromeManifest, browser_specific_settings: { gecko: { id: "khorneflake@unikhorne.dev" } } };
  const chromeUrl = "chrome-extension://abc/";
  const mozUrl = "moz-extension://abc/";
  const split = { version: "0.2.14", firefox_version: "0.2.13" };
  const same = { version: "0.2.14", firefox_version: "0.2.14" };
  const cases = [
    // label, manifest, base URL, installed, latest.json, hint, reported version
    ["Firefox, unsigned release", geckoManifest, mozUrl, "0.2.13", split, false, "0.2.13"],
    ["Firefox, signed release", geckoManifest, mozUrl, "0.2.13", same, true, "0.2.14"],
    ["Firefox, two versions behind", geckoManifest, mozUrl, "0.2.12", split, true, "0.2.13"],
    ["Firefox, field missing", geckoManifest, mozUrl, "0.2.13", { version: "0.2.14" }, true, "0.2.14"],
    ["Firefox, detected by manifest only", geckoManifest, chromeUrl, "0.2.13", split, false, "0.2.13"],
    ["Firefox, detected by URL only", chromeManifest, mozUrl, "0.2.13", split, false, "0.2.13"],
    ["Chrome, unsigned Firefox release", chromeManifest, chromeUrl, "0.2.13", split, true, "0.2.14"],
    ["Chrome, signed Firefox release", chromeManifest, chromeUrl, "0.2.13", same, true, "0.2.14"],
    ["Chrome, up to date", chromeManifest, chromeUrl, "0.2.14", split, false, "0.2.14"]
  ];

  const origChrome = globalThis.chrome;
  const origFetch = globalThis.fetch;
  try {
    for (const [i, [label, manifest, baseUrl, installed, latest, hint, reported]] of cases.entries()) {
      let onMessage = null;
      let badge = null;
      globalThis.fetch = async () => ({ ok: true, json: async () => latest });
      globalThis.chrome = {
        runtime: {
          getManifest: () => ({ ...manifest, version: installed }),
          getURL: (p) => baseUrl + p,
          onMessage: { addListener: (fn) => (onMessage = fn) }
        },
        storage: { local: { get: async () => ({}), set: async () => {} } },
        action: {
          setBadgeText: async ({ text }) => (badge = text),
          setBadgeBackgroundColor: async () => {}
        }
      };
      await import(`../extension/background.js?update-hint=${i}`);
      const res = await new Promise((resolve) => onMessage({ type: "GET_UPDATE_STATUS", force: true }, {}, resolve));
      assert.equal(res.ok, true, label);
      assert.equal(res.data.updateAvailable, hint, label);
      assert.equal(res.data.latestVersion, reported, label);
      assert.equal(badge, hint ? "NEW" : "", label);
    }
  } finally {
    if (origChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = origChrome;
    globalThis.fetch = origFetch;
  }
});

test("CraftOverlayModule arbeitet mit geschlossenem Shadow Root (shadowRoot === null)", () => {
  const origDoc = globalThis.document;
  const createdChildren = [];
  const makeNode = (tag) => {
    const node = {
      tagName: tag.toUpperCase(),
      dataset: {},
      className: "",
      innerHTML: "",
      textContent: "",
      style: {},
      children: [],
      shadowRoot: null, // mode: "closed"
      appendChild(c) {
        this.children.push(c);
        return c;
      },
      attachShadow({ mode }) {
        assert.equal(mode, "closed");
        const sr = {
          adoptedStyleSheets: [],
          children: [],
          appendChild(c) {
            this.children.push(c);
            return c;
          }
        };
        return sr;
      }
    };
    return node;
  };
  globalThis.document = { createElement: makeNode };
  try {
    const fakeDialog = {
      textContent: "Herstellen Legendary",
      querySelectorAll: () => [],
      contains: (c) => createdChildren.includes(c),
      appendChild: (c) => createdChildren.push(c)
    };
    const mod = new CraftOverlayModule();
    mod._renderOrUpdateDialogSummary(fakeDialog, {
      items: { legendary: { name: "Legendary", craft_cost: 100, market_price: 120, margin: 20, margin_pct: 20 } },
      floors: { legendary: { floor_btc: 80 } }
    });
    assert.ok(mod.dialogSummaryBar);
    assert.ok(mod.dialogSummaryBar.innerHTML.includes("LEGENDARY"));
    assert.equal(mod.dialogSummaryHost.shadowRoot, null);
  } finally {
    globalThis.document = origDoc;
  }
});

test("Skin-Erkennung: Pfade und Slot aus dem Skin-Schluessel (#7)", () => {
  // Pfade wie in WarEras Bundle (Modul 18828): /images/skinsv2/<key>.webp und /skin-studio/skinsv2/<key>.png
  assert.equal(isSkinSrc("https://app.warera.io/images/skinsv2/rudolphHelmet.webp?v=5"), true);
  assert.equal(isSkinSrc("https://cdn.warera.io/skin-studio/skinsv2/rudolphTank.png?v=3"), true);
  assert.equal(isSkinSrc("https://app.warera.io/images/itemsv2/helmet5.webp?v=4"), false);
  assert.equal(skinSlotFromKey("rudolphHelmet"), "helmet");
  assert.equal(skinSlotFromKey("rudolphChest"), "chest");
  assert.equal(skinSlotFromKey("rudolphPants"), "pants");
  assert.equal(skinSlotFromKey("rudolphGloves"), "gloves");
  assert.equal(skinSlotFromKey("rudolphBoots"), "boots");
  assert.equal(skinSlotFromKey("rudolphTank"), "tank");
  assert.equal(skinSlotFromKey("rudolphJet"), "jet");
  assert.equal(skinSlotFromKey("pumpkinHead"), null);
  assert.equal(skinSlotFromKey("rudolphHeavyAmmo"), null);
});

test("resolveCraftDialogCodes ordnet Skins im Craft-Dialog ihren Item-Codes zu (#7)", () => {
  assert.deepEqual(expectedCraftCodes("legendary"), ["tank", "helmet5", "chest5", "pants5", "gloves5", "boots5"]);
  assert.deepEqual(expectedCraftCodes("mythic"), ["jet", "helmet6", "chest6", "pants6", "gloves6", "boots6"]);
  assert.deepEqual(expectedCraftCodes(null), []);

  const sv = (key) => `/images/skinsv2/${key}.webp?v=5`;
  const iv = (code) => `/images/itemsv2/${code}.webp?v=4`;

  // Matthias' Fall: Waffe, Helm und Brust mit Rentier-Skin, der Rest ohne Skin
  assert.deepEqual(
    resolveCraftDialogCodes(
      [
        { alt: "rudolphJet", src: sv("rudolphJet") },
        { alt: "rudolphHelmet", src: sv("rudolphHelmet") },
        { alt: "rudolphChest", src: sv("rudolphChest") },
        { alt: "boots6", src: iv("boots6") },
        { alt: "gloves6", src: iv("gloves6") },
        { alt: "pants6", src: iv("pants6") }
      ],
      "mythic"
    ),
    ["jet", "helmet6", "chest6", "boots6", "gloves6", "pants6"]
  );

  // Skin ohne Slot im Schluessel: bekommt den einzigen fehlenden Code der Stufe
  assert.deepEqual(
    resolveCraftDialogCodes(
      [
        { alt: "tank", src: iv("tank") },
        { alt: "pumpkinHead", src: "/skin-studio/skinsv2/pumpkinHead.png?v=2" },
        { alt: "chest5", src: iv("chest5") },
        { alt: "boots5", src: iv("boots5") },
        { alt: "gloves5", src: iv("gloves5") },
        { alt: "pants5", src: iv("pants5") }
      ],
      "legendary"
    ),
    ["tank", "helmet5", "chest5", "boots5", "gloves5", "pants5"]
  );

  // Zwei Skins ohne Slot: keine Zuordnung geraten
  assert.deepEqual(
    resolveCraftDialogCodes(
      [
        { alt: "tank", src: iv("tank") },
        { alt: "pumpkinHead", src: sv("pumpkinHead") },
        { alt: "mysteryCoat", src: sv("mysteryCoat") },
        { alt: "boots5", src: iv("boots5") }
      ],
      "legendary"
    ),
    ["tank", null, null, "boots5"]
  );

  // Ohne bekannte Stufe bleibt ein Ruestungs-Skin offen
  assert.deepEqual(resolveCraftDialogCodes([{ alt: "rudolphHelmet", src: sv("rudolphHelmet") }], null), [null]);
});

test("CraftOverlayModule zeigt im Craft-Dialog ein Badge je Item, auch bei Skins und fuer das ? (#7)", async () => {
  const origDoc = globalThis.document;
  const origLoc = globalThis.location;
  const origChrome = globalThis.chrome;

  const makeNode = (tag, { attrs = {}, text = "" } = {}) => {
    const node = {
      tagName: tag.toUpperCase(),
      dataset: {},
      attrs: { ...attrs },
      style: {},
      className: "",
      textContent: text,
      children: [],
      parentElement: null,
      isConnected: true,
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      appendChild(c) {
        c.parentElement = this;
        this.children.push(c);
        return c;
      },
      querySelector(sel) {
        return sel === "img" ? this.children.find((c) => c.tagName === "IMG") || null : null;
      },
      attachShadow() {
        const sr = {
          adoptedStyleSheets: [],
          children: [],
          appendChild(c) {
            this.children.push(c);
            return c;
          }
        };
        node._shadow = sr;
        return sr;
      }
    };
    return node;
  };

  // Aufbau wie WarEras Craft-Dialog: Item (ItemFrame) > Box > img, daneben RandomItemOption mit "?"
  const sv = (key) => `https://app.warera.io/images/skinsv2/${key}.webp?v=5`;
  const iv = (code) => `https://app.warera.io/images/itemsv2/${code}.webp?v=4`;
  const icons = [
    ["rudolphTank", sv("rudolphTank")],
    ["rudolphHelmet", sv("rudolphHelmet")],
    ["rudolphChest", sv("rudolphChest")],
    ["boots5", iv("boots5")],
    ["gloves5", iv("gloves5")],
    ["pants5", iv("pants5")]
  ];
  const frames = [];
  const imgs = [];
  for (const [alt, src] of icons) {
    const frame = makeNode("div");
    const box = makeNode("div");
    const img = makeNode("img", { attrs: { alt, src } });
    box.appendChild(img);
    frame.appendChild(box);
    frames.push(frame);
    imgs.push(img);
  }
  const randomTile = makeNode("div");
  const indicator = makeNode("div");
  const qMark = makeNode("p", { text: "?" });
  randomTile.appendChild(indicator);
  randomTile.appendChild(qMark);
  randomTile.textContent = "?";
  const allNodes = [...frames, ...frames.map((f) => f.children[0]), randomTile, indicator, qMark];

  const dialog = {
    textContent: "Herstellen Legendary Mythic ?",
    listeners: [],
    addEventListener(type, fn) {
      this.listeners.push(fn);
    },
    contains: () => true,
    appendChild() {},
    querySelector(sel) {
      return sel.includes("/skinsv2/") ? imgs[0] : null;
    },
    querySelectorAll(sel) {
      if (sel.includes("/skinsv2/")) return imgs;
      if (sel.includes("/images/itemsv2/")) return imgs.filter((i) => i.attrs.src.includes("/itemsv2/"));
      if (sel === "div, span, p") return allNodes;
      return [];
    }
  };

  const item = (name, pct, rndPct) => ({
    name,
    craft_cost: 100,
    market_price: 100 + pct,
    margin: pct,
    margin_pct: pct,
    random_margin: rndPct,
    random_margin_pct: rndPct,
    random_cost: 90
  });
  const craft = {
    source: "live",
    floors: { legendary: { floor_btc: 80 } },
    items: {
      legendary: { name: "Legendary", craft_cost: 100, market_price: 96, margin: -4, margin_pct: -4 },
      tank: item("Tank", 12, 3),
      helmet5: item("Helmet", -8, -15),
      chest5: item("Chest", 5, -2),
      boots5: item("Boots", 1, -6),
      gloves5: item("Gloves", -3, -9),
      pants5: item("Pants", 7, 0)
    }
  };

  globalThis.document = {
    createElement: (tag) => makeNode(tag),
    querySelector: (sel) => (sel === 'div[role="dialog"]' ? dialog : null),
    querySelectorAll: () => []
  };
  globalThis.location = { pathname: "/user/aaaaaaaaaaaaaaaaaaaaaaaa/inventory" };
  globalThis.chrome = { runtime: { sendMessage: async () => ({ ok: true, data: craft }) } };

  const badgeTexts = (card) => {
    const host = card.children.find((c) => c.dataset?.wareraOverlayId?.startsWith("craft-dlg-"));
    if (!host) return null;
    const wrap = host._shadow.children.find((c) => c.tagName === "DIV");
    return wrap.children.map((c) => c.textContent);
  };

  try {
    const mod = new CraftOverlayModule();
    await mod.render();

    // Jede der sechs Item-Kacheln hat ihr Badge, auch die drei mit Rentier-Skin
    assert.deepEqual(badgeTexts(frames[0]), ["R +3%", "G +12%"]); // rudolphTank -> tank
    assert.deepEqual(badgeTexts(frames[1]), ["R -15%", "G -8%"]); // rudolphHelmet -> helmet5
    assert.deepEqual(badgeTexts(frames[2]), ["R -2%", "G +5%"]); // rudolphChest -> chest5
    assert.deepEqual(badgeTexts(frames[3]), ["R -6%", "G +1%"]);
    assert.deepEqual(badgeTexts(frames[4]), ["R -9%", "G -3%"]);
    assert.deepEqual(badgeTexts(frames[5]), ["R +0%", "G +7%"]);
    // Das "?" zeigt die Marge des Random-Crafts der Stufe
    assert.deepEqual(badgeTexts(randomTile), ["-4%"]);
    assert.equal(randomTile.attrs["data-warera-craft-enhanced"], "1");

    // Klick auf einen Skin waehlt das gezielte Item
    dialog.listeners[0]({ target: imgs[1] });
    assert.equal(mod.selectedCode, "helmet5");
  } finally {
    globalThis.document = origDoc;
    if (origLoc === undefined) delete globalThis.location;
    else globalThis.location = origLoc;
    if (origChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = origChrome;
  }
});

test("Craft-Dialog erkennt die Stufe an der Ueberschrift ueber der Liste, nicht am ersten Reiter (alle Kacheln mit Skin)", () => {
  // Aufbau wie WarEra: Reiter-Raster mit allen sechs Stufennamen, darunter ein Block mit
  // Ueberschrift ("Epic") und der Item-Liste. Alle sechs Kacheln tragen einen Skin.
  const all = [];
  const node = (tag, { text = "", attrs = {} } = {}) => {
    const n = {
      tagName: tag.toUpperCase(),
      textContent: text,
      attrs,
      children: [],
      parentElement: null,
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
      appendChild(c) {
        c.parentElement = this;
        this.children.push(c);
        return c;
      },
      contains(o) {
        return o === this || this.children.some((c) => c.contains(o));
      },
      closest() {
        return null;
      }
    };
    all.push(n);
    return n;
  };
  const dialog = node("div");
  const tabsGrid = dialog.appendChild(node("div"));
  for (const r of ["Mythic", "Legendary", "Epic", "Rare", "Uncommon", "Common"]) {
    const tab = tabsGrid.appendChild(node("div"));
    const stack = tab.appendChild(node("div"));
    stack.appendChild(node("span", { text: r }));
    // Jeder Reiter zeigt Schrott- und Stahl-Kosten mit Icons aus /images/itemsv2/ (#15)
    const costs = stack.appendChild(node("div"));
    for (const c of ["scraps", "steel"]) costs.appendChild(node("img", { attrs: { alt: c, src: `/images/itemsv2/${c}.webp` } }));
  }
  const block = dialog.appendChild(node("div"));
  block.appendChild(node("span", { text: "Epic" }));
  const list = block.appendChild(node("div"));
  const imgs = [];
  for (const key of ["rudolphSniper", "rudolphHelmet", "rudolphChest", "rudolphBoots", "rudolphGloves", "rudolphPants"]) {
    const frame = list.appendChild(node("div"));
    const box = frame.appendChild(node("div"));
    imgs.push(box.appendChild(node("img", { attrs: { alt: key, src: `/images/skinsv2/${key}.webp?v=5` } })));
  }
  const randomTile = list.appendChild(node("div"));
  randomTile.appendChild(node("span", { text: "?" }));
  dialog.textContent = "Craft Mythic Legendary Epic Rare Uncommon Common Epic ?";
  // Antwortet wie das DOM: alle passenden Knoten in Dokumentreihenfolge.
  const isImg = (n) => n.tagName === "IMG";
  const descendants = (root) => root.children.flatMap((c) => [c, ...descendants(c)]);
  for (const n of all) n.querySelector = (sel) => (sel === "img" ? descendants(n).find(isImg) || null : null);
  dialog.querySelectorAll = (sel) => {
    const nodes = descendants(dialog);
    if (sel.startsWith("h1") || sel === "div, span, p") return nodes.filter((n) => !isImg(n));
    return nodes.filter((n) => {
      if (!isImg(n)) return false;
      const src = n.getAttribute("src");
      return (sel.includes("/images/itemsv2/") && src.includes("/images/itemsv2/")) || (sel.includes("/skinsv2/") && src.includes("/skinsv2/"));
    });
  };
  dialog.querySelector = (sel) => dialog.querySelectorAll(sel)[0] || null;

  const mod = new CraftOverlayModule();
  assert.equal(mod._detectDialogRarity(dialog), "epic");
  assert.equal(mod._itemListAnchor(dialog), randomTile);
  const listCodes = [...mod._dialogItemCodes(dialog)].filter(([img]) => imgs.includes(img)).map(([, code]) => code);
  assert.deepEqual(listCodes, ["sniper", "helmet4", "chest4", "boots4", "gloves4", "pants4"]);
});

test("computeSideBattleProjection zaehlt Vertrag nur bei eigener MU in BTC/Hit, sonst moeglich", () => {
  const fightCost = {
    dph: 1000,
    pass: { hits: 10, damage: 10000, cost_per_hit: 1.0, btc: { cases: 0, spoils: 0 } },
    day: { hits: 100, damage: 100000 }
  };
  const battle = adaptLiveBattle(
    { attackerCountry: "Germany", defenderCountry: "Poland", attackerCountryId: "c1", defenderCountryId: "c2" },
    "b1",
    "https://warera.unikhorne.dev",
    { bounties: [{ battleId: "b1", side: "attacker", perK: 0.2, pool: 50 }] },
    { auctions: [{ battle: "b1", forCountrySide: "attacker", finalPerK: 0.5, finalWinner: "mu-own" }] }
  );

  // Fremde oder unbekannte MU: Vertrag fliesst NICHT in profitPerHit ein (0.2 - 1.0 = -0.8)
  const foreign = computeSideBattleProjection(fightCost, battle, "attacker", 0, "mu-other");
  assert.equal(foreign.contractConfirmed, false);
  assert.equal(foreign.contractPer1k, 0.5);
  assert.equal(Number(foreign.profitPerHit.toFixed(2)), -0.8);

  // Eigene MU: Vertrag zaehlt voll mit (0.2 + 0.5 - 1.0 = -0.3)
  const own = computeSideBattleProjection(fightCost, battle, "attacker", 0, "mu-own");
  assert.equal(own.contractConfirmed, true);
  assert.equal(Number(own.profitPerHit.toFixed(2)), -0.3);
});

test("resolveAuctionBonus uebernimmt Server-Werte unter 30 % unveraendert und kennzeichnet Ersatz-Combos", () => {
  const adapted = adaptLiveContracts({
    rows: [
      {
        battle: "b-low",
        country: "Libya",
        region: "Tripoli",
        default: "none|high",
        combos: {
          "none|high": { m: [[100000, 15, 0.1, 0, 0, 2, 100000, 0.1, 100000, 15]] }
        }
      }
    ]
  });
  const row = adapted.rows[0];
  assert.equal(row.combo_key, "none|high");
  assert.equal(row.is_full_order, false);
  const exact = resolveAuctionBonus(row);
  assert.equal(exact.bonusPct, 15);
  assert.ok(!exact.label.includes("volle Orders"));

  const fallback = resolveAuctionBonus(null);
  assert.equal(fallback.bonusPct, 30);
  assert.equal(fallback.label, "Annahme: volle Orders +30 %");
});

test("adaptLiveBattle erkennt Fehler-Payloads mit HTTP 200 bei /api/bounties und /api/auctions", () => {
  const errBattle = adaptLiveBattle(
    { attackerCountry: "A", defenderCountry: "B" },
    "b1",
    "https://warera.unikhorne.dev",
    { error: "upstream timeout", bounties: [] },
    { error: "upstream timeout", auctions: [] }
  );
  assert.equal(errBattle.bounties_loaded, false);
  assert.equal(errBattle.auctions_loaded, false);

  const okBattle = adaptLiveBattle(
    { attackerCountry: "A", defenderCountry: "B" },
    "b1",
    "https://warera.unikhorne.dev",
    { bounties: [] },
    { auctions: [] }
  );
  assert.equal(okBattle.bounties_loaded, true);
  assert.equal(okBattle.auctions_loaded, true);
});

test("Kein Spieler-Vorladen und PRIVACY.md beschreibt Verhalten ohne Em-Dashes", () => {
  const playerSrc = fs.readFileSync(path.join(ROOT, "extension", "content", "modules", "player-overlay.js"), "utf8");
  const mainSrc = fs.readFileSync(path.join(ROOT, "extension", "content", "main.js"), "utf8");
  assert.ok(!playerSrc.includes("preloadVisiblePlayers"));
  assert.ok(!mainSrc.includes("preloadVisiblePlayers"));

  const privacy = fs.readFileSync(path.join(ROOT, "PRIVACY.md"), "utf8");
  assert.ok(privacy.includes("X-Warera-Ext"));
  assert.ok(privacy.includes("/api/extension/latest"));
  assert.ok(privacy.includes("khorneflake_userscript_settings"));
  assert.ok(!privacy.includes("\u2014"), "PRIVACY.md darf keine Em-Dashes enthalten");
});

test("readBattleEquipmentSignature filtert nur Gear/Ammo und canTriggerFreshRefresh drosselt auf 60s", () => {
  const fakeDoc = {
    querySelector: () => null,
    querySelectorAll: () => [
      { getAttribute: (a) => (a === "alt" ? "steak" : "/images/itemsv2/steak.png") },
      { getAttribute: (a) => (a === "alt" ? "sniper" : "/images/itemsv2/sniper.png") },
      { getAttribute: (a) => (a === "alt" ? "case2" : "/images/itemsv2/case2.png") },
      { getAttribute: (a) => (a === "alt" ? "helmet5" : "/images/itemsv2/helmet5.png") },
      { getAttribute: (a) => (a === "alt" ? "heavyAmmo" : "/images/itemsv2/heavyAmmo.png") }
    ]
  };
  assert.equal(readBattleEquipmentSignature(fakeDoc), "heavyammo|helmet5|sniper");
  assert.equal(canTriggerFreshRefresh(0, 100_000), true);
  assert.equal(canTriggerFreshRefresh(100_000, 130_000), false);
  assert.equal(canTriggerFreshRefresh(100_000, 160_000), true);
});

test("web-ext ist fest gepinnt (devDependency + Lockfile) und sign-firefox.mjs nutzt kein npx --yes", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  assert.ok(pkg.devDependencies?.["web-ext"]);
  assert.match(pkg.devDependencies["web-ext"], /^\d+\.\d+\.\d+$/);
  assert.ok(fs.existsSync(path.join(ROOT, "package-lock.json")));
  const signSrc = fs.readFileSync(path.join(ROOT, "scripts", "sign-firefox.mjs"), "utf8");
  assert.ok(!signSrc.includes("npx"));
  assert.ok(signSrc.includes("node_modules"));
});

test("CI-Workflow pinnt alle Actions auf volle 40-Hex-SHAs und enthaelt kein doppeltes gitleaks-action", () => {
  const ci = fs.readFileSync(path.join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  assert.ok(!ci.includes("gitleaks-action"));
  const usesLines = ci.match(/^\s*-?\s*uses:\s*([^\s#]+)/gm) || [];
  assert.ok(usesLines.length >= 5);
  for (const line of usesLines) {
    assert.match(line, /@[0-9a-f]{40}/, `Action nicht auf Commit-SHA gepinnt: ${line}`);
  }
});

test("packageZips schreibt ausschliesslich POSIX-Schraegstriche (/) ohne Backslashes", () => {
  const { chromeZip, firefoxZip } = packageZips();
  for (const zipPath of [chromeZip, firefoxZip]) {
    const names = listZipEntryNames(zipPath);
    assert.ok(names.includes("manifest.json"), `manifest.json fehlt im Root von ${zipPath}`);
    assert.ok(names.includes("content/main.js"), `content/main.js fehlt in ${zipPath}`);
    for (const n of names) {
      assert.ok(!n.includes("\\"), `Backslash im ZIP-Pfad gefunden: ${n}`);
    }
  }
});

test("i18n unterstuetzt DE/EN/AR inkl. RTL vollstaendig ohne ASCII-Umlaute und uebergibt lang an /api/me", async () => {
  assert.equal(resolveLang("auto", "de-DE"), "de");
  assert.equal(resolveLang("auto", "ar-EG"), "ar");
  assert.equal(resolveLang("auto", "fr-FR"), "en");
  assert.equal(isRtlLang("ar"), true);
  assert.equal(isRtlLang("de"), false);
  assert.equal(nextCycleLang("de"), "en");
  assert.equal(nextCycleLang("en"), "ar");
  assert.equal(nextCycleLang("ar"), "de");
  assert.equal(resolveApiLang("ar"), "en");
  assert.equal(resolveApiLang("de"), "de");

  setActiveLang("ar");
  assert.equal(tr("Schließen", "Close", "إغلاق"), "إغلاق");
  assert.equal(formatMarketSummary({ name: "Case", kind: "case", current_price: 20, avg_7d: 20, fair_value_ev: 25 }).metaText, "Scrap value: every drop is dismantled.");
  assert.ok(resolveAuctionBonus(null).label.includes("أوامر كاملة"));
  setActiveLang("en");
  assert.equal(tr("Schließen", "Close", "إغلاق"), "Close");
  assert.equal(formatMarketSummary({ name: "Case", kind: "case", current_price: 20, avg_7d: 20, fair_value_ev: 25 }).metaText, "Scrap value: every drop is dismantled.");
  assert.ok(resolveAuctionBonus(null).label.includes("Assumed: full orders"));
  setActiveLang("de");
  assert.equal(tr("Schließen", "Close", "إغلاق"), "Schließen");
  assert.equal(formatMarketSummary({ name: "Case", kind: "case", current_price: 20, avg_7d: 20, fair_value_ev: 25 }).metaText, "Zerlegewert: jeder Drop wird zerlegt.");

  const popupHtml = fs.readFileSync(path.join(ROOT, "extension", "popup", "popup.html"), "utf8");
  assert.ok(popupHtml.includes('<option value="ar">العربية</option>'));
  assert.ok(!/\b(verfuegbar|fuer|Vorfuehrung|Haendler|Kampf-Uebersicht)\b/.test(popupHtml));

  const seenUrls = [];
  const client = new WareraApiClient({
    fetchImpl: async (url) => {
      seenUrls.push(url);
      return { ok: true, json: async () => ({ ok: true, signals: { name: "TestPlayer" }, now: [] }) };
    }
  });
  await client.getMe("TestPlayer", { dataMode: "live", language: "en" });
  await client.getMe("TestPlayer", { dataMode: "live", language: "de" });
  assert.ok(seenUrls[0].includes("lang=en"), `erwartete lang=en, bekam ${seenUrls[0]}`);
  assert.ok(seenUrls[1].includes("lang=de"), `erwartete lang=de, bekam ${seenUrls[1]}`);
});

test("adaptLiveBattle loest attackerCountryId und defenderCountryId ueber lookups.countries auf", () => {
  const adapted = adaptLiveBattle(
    {
      attackerCountryId: "c-de",
      defenderCountryId: "c-fr",
      currentRoundNumber: 2
    },
    "battle-42",
    "https://warera.unikhorne.dev",
    [],
    [],
    { countries: { "c-de": "Germany", "c-fr": "France" } }
  );
  assert.equal(adapted.battle.attacker, "Germany");
  assert.equal(adapted.battle.defender, "France");
  assert.equal(adapted.battle.title, "Germany vs France");
  assert.equal(adapted.sides.attacker.country, "Germany");
  assert.equal(adapted.sides.defender.country, "France");
});

test("popup.html und Docs enthalten keine fest codierten Altversionen v0.2.0/v0.2.1 und keine Em-Dashes", () => {
  const targets = [
    path.join(ROOT, "extension", "popup", "popup.html"),
    path.join(ROOT, "README.md"),
    path.join(ROOT, "docs", "CHROME-WEB-STORE.md"),
    path.join(ROOT, "docs", "FIREFOX-ANDROID.md")
  ];
  for (const file of targets) {
    const content = fs.readFileSync(file, "utf8");
    assert.ok(!/v?0\.2\.[01]\b/.test(content), `Veraltete Versionsnummer in ${file}`);
    assert.ok(!content.includes("\u2014"), `Em-Dash gefunden in ${file}`);
  }
});

test("adaptLiveMarket behandelt delta_7d immer als Verhaeltnis (auch > 200 %)", () => {
  const m = adaptLiveMarket(
    {
      items: [
        { code: "rare_spike", label: "Spike", price: 3.5, delta_7d: 2.5 },
        { code: "iron", label: "Iron", price: 0.95, delta_7d: -0.05 }
      ]
    },
    { cases: [] },
    "https://warera.unikhorne.dev"
  );
  assert.ok(Math.abs(m.items.rare_spike.avg_7d - 1.0) < 0.001);
  assert.ok(Math.abs(m.items.iron.avg_7d - 1.0) < 0.001);
});

test("MeDrawerModule aktualisiert this._settings auch wenn der Drawer bereits gemountet ist", () => {
  const drawer = new MeDrawerModule();
  drawer.host = { remove() {} };
  const makeLangBtn = (code) => ({
    attrs: { "data-we-lang": code },
    style: {},
    getAttribute(k) { return this.attrs[k] ?? null; },
    setAttribute(k, v) { this.attrs[k] = v; }
  });
  const langBtns = [makeLangBtn("de"), makeLangBtn("en"), makeLangBtn("ar")];
  const closeBtn = { textContent: "Schließen" };
  const fakeDrawerEl = {
    dir: "ltr",
    querySelector: (sel) => (sel === "#we-drawer-close-btn" ? closeBtn : null),
    querySelectorAll: (sel) => (sel === "[data-we-lang]" ? langBtns : [])
  };
  drawer.shadow = {
    querySelector: (sel) => (sel === ".we-drawer" ? fakeDrawerEl : null)
  };
  drawer._settings = { playerName: "OldName", dataMode: "demo" };
  setActiveLang("ar");
  drawer.mount({ playerName: "NewName", dataMode: "live", language: "ar" });
  assert.equal(drawer._settings.playerName, "NewName");
  assert.equal(drawer._settings.dataMode, "live");
  assert.equal(fakeDrawerEl.dir, "rtl");
  assert.equal(langBtns[0].attrs["aria-pressed"], "false");
  assert.equal(langBtns[2].attrs["aria-pressed"], "true");
  assert.equal(closeBtn.textContent, "إغلاق");
  setActiveLang("de");
});

test("buildUserscript ruft bootWareraOverlay() auf und erzeugt valides Bundle", () => {
  const { outPath } = buildUserscript();
  const src = fs.readFileSync(outPath, "utf8");
  assert.ok(src.includes("==UserScript=="));
  assert.ok(/bootWareraOverlay\(\);/.test(src), "Userscript muss bootWareraOverlay() aufrufen");
});

test("buildPackages erzeugt valide Chrome- und Firefox-Pakete in dist/", () => {
  const { chromeDir, firefoxDir } = buildPackages();
  const chromeManifest = JSON.parse(fs.readFileSync(path.join(chromeDir, "manifest.json"), "utf8"));
  const ffManifest = JSON.parse(fs.readFileSync(path.join(firefoxDir, "manifest.json"), "utf8"));

  assert.equal(chromeManifest.background.service_worker, "background.js");
  assert.deepEqual(ffManifest.background.scripts, ["background.js"]);
  assert.equal(ffManifest.browser_specific_settings.gecko.id, "khorneflake@unikhorne.dev");
  assert.equal(ffManifest.browser_specific_settings.gecko_android.strict_min_version, "120.0");

  // Punkt 6: Alle Dateien ausser manifest.json und META-INF muessen identisch sein
  const parity = verifyPackageParity(chromeDir, firefoxDir);
  assert.equal(parity.ok, true);
  assert.ok(parity.fileCount > 15);
});

test("Loot-Radar bewertet Wirtschaftlichkeit (gruener vs. roter Pillen-Rahmen) aus it.value und Kampfkosten", () => {
  const adapted = adaptLiveLootRadar({
    as_of: 1_700_000_000,
    items: [
      { battle: "b-worth", pool: "round", tier: 4, code: "sniper", need: 20_000, value: 35.0 },
      { battle: "b-worth", pool: "battle", tier: 3, code: "boots3", need: 15_000, value: 10.0 },
      { battle: "b-worth", pool: "round", tier: 2, code: "gloves2", need: 5_000, value: null }
    ]
  });
  const tiers = adapted.byBattle["b-worth"];
  assert.equal(tiers[4].price, 35.0);
  assert.equal(tiers[4].value, 35.0);
  assert.equal(tiers[2].value, 0);

  const contracts = adaptLiveContracts({
    rows: [
      {
        battle: "b-worth",
        side: "attacker",
        default: "none|none",
        combos: {
          "none|none": { m: [[100_000, 25, 0.1, 0, 0, 2, 100_000, 0.1, 100_000, 25]] },
          "high|high": { m: [[130_000, 55, 0.1, 0, 0, 2, 130_000, 0.1, 130_000, 55]] }
        }
      }
    ]
  });
  // Basis-Bonus ohne hypothetische Orders ist +25% (nicht +55%)
  const bonusPct = bestBattleLootBonusPct(contracts.rows, "b-worth");
  assert.equal(bonusPct, 25);

  // Basis-Kosten 1.25 BTC/1k; mit +25% Bonus effektiv 1.00 BTC/1k
  const fightCost = {
    dph: 1000,
    pass: { hits: 20, damage: 20_000, cost_per_hit: 1.25, cost_per_1k: 1.25 }
  };

  // Epic Sniper: 20k * 1.00 = 20 BTC Kosten < 35 BTC Wert -> lohnt sich (gruen)
  const good = evaluateLootWorth(tiers[4], fightCost, bonusPct);
  assert.equal(good.known, true);
  assert.equal(good.worth, true);
  assert.equal(Number(good.damageCost.toFixed(2)), 20.0);
  assert.equal(Number(good.net.toFixed(2)), 15.0);
  assert.ok(lootPillBorderCss(good).includes("#22c55e"));

  // Rare Boots: 15k * 1.00 = 15 BTC Kosten >= 10 BTC Wert -> lohnt sich nicht (rot)
  const bad = evaluateLootWorth(tiers[3], fightCost, bonusPct);
  assert.equal(bad.known, true);
  assert.equal(bad.worth, false);
  assert.equal(Number(bad.damageCost.toFixed(2)), 15.0);
  assert.equal(Number(bad.net.toFixed(2)), -5.0);
  assert.ok(lootPillBorderCss(bad).includes("#ef4444"));

  // Ohne Preis -> neutraler Rahmen
  const unknown = evaluateLootWorth(tiers[2], fightCost, bonusPct);
  assert.equal(unknown.known, false);
  assert.equal(unknown.worth, null);

  // Sortierung bevorzugt lohnende Deals vor unrentablen
  const pills = selectBattleLootPills(tiers, 3, fightCost, bonusPct);
  assert.equal(pills[0].tier, 4);
  assert.equal(pills[0].worth, true);
  assert.equal(pills[1].worth, false);
});
test("Loot-Radar sendet userId (nicht detectedId) an background.js und formatiert Auszahlungszeit", () => {
  const uid = "69b91b8f0000000000000001";
  const msgs = buildLootFetchMessages(uid);
  assert.equal(msgs.length, 3);
  assert.deepEqual(msgs[1], { type: "GET_FIGHT_COST", userId: uid });
  assert.deepEqual(msgs[2], { type: "GET_PLAYER_CONTRACTS", userId: uid });
  assert.equal(buildLootFetchMessages("").length, 1);

  const bgSrc = fs.readFileSync(path.join(ROOT, "extension", "background.js"), "utf8");
  assert.ok(bgSrc.includes("api.getFightCost(message.userId"));
  assert.ok(bgSrc.includes("api.getPlayerContracts(message.userId"));

  const now = 1_700_000_000_000;
  setActiveLang("de");
  assert.equal(formatLootPayoutHint(now + 45 * 60_000, now), "Auszahlung in ~45m");
  setActiveLang("en");
  assert.equal(formatLootPayoutHint(now + 90 * 60_000, now), "payout in ~1h 30m");
  setActiveLang("de");
});

test("WareraApiClient merkt Serverfehler (503) und Workforce 404/429 mindestens 30s ohne Dauer-Retries", async () => {
  let craftCalls = 0;
  let marketCalls = 0;
  let wfCalls = 0;
  const client = new WareraApiClient({
    fetchImpl: async (url) => {
      if (url.includes("/api/craft")) {
        craftCalls += 1;
        return { ok: false, status: 503, json: async () => ({ error: "upstream down" }) };
      }
      if (url.includes("/api/market/board") || url.includes("/api/cases/ev")) {
        marketCalls += 1;
        return { ok: false, status: 503, json: async () => ({ error: "upstream down" }) };
      }
      if (url.includes("/api/wirtschaft/moves")) {
        wfCalls += 1;
        return { ok: false, status: 404, json: async () => ({ error: "no_employees" }) };
      }
      return { ok: false, status: 503, json: async () => ({ error: "down" }) };
    }
  });
  const live = { dataMode: "live" };
  for (let i = 0; i < 5; i += 1) {
    await assert.rejects(() => client.getCraft(live));
    await assert.rejects(() => client.getMarket(live));
    const wf = await client.getWorkforceMoves("SoloPlayer", live);
    assert.equal(wf.status, "no_employees");
  }
  assert.equal(craftCalls, 1);
  assert.equal(marketCalls, 2); // 1x board + 1x cases/ev beim ersten Versuch, danach 0
  assert.equal(wfCalls, 1);
});

test("Punkte 19-23: kein 7d aus delta_24h, kein +0.0 Schrott, Live-Kistenpreis, Saison-Skins und DEMO-Marken", () => {
  // Punkt 19: nur delta_24h -> avg_7d ist null -> keine 7d-Angabe
  const mOnly24 = adaptLiveMarket(
    { items: [{ code: "oil", label: "Oil", price: 1.1, delta_24h: 0.1 }] },
    { cases: [] },
    "https://warera.unikhorne.dev"
  );
  assert.equal(mOnly24.items.oil.avg_7d, null);
  assert.equal(formatMarketSummary(mOnly24.items.oil), null);

  // Punkt 20: Schrott 20.04 bei Preis 20 -> kein "+0.0"
  const tinyScrap = formatScrapBadge({ floor_btc: 20.04, dismantle_yield: 80, rarity: "epic" }, 20);
  assert.ok(!tinyScrap.compactText.includes("+0.0"), `unerwartetes +0.0: ${tinyScrap.compactText}`);
  assert.equal(tinyScrap.compactText, "♻ 20.04");

  // Punkt 21: Case-EV gegen Live-Preis der Kachel (auch bei getrennten Spans ohne Leerzeichen und Komma)
  const fakeCaseTile = {
    nodeType: 1,
    hasAttribute: () => false,
    childNodes: [
      { nodeType: 1, hasAttribute: () => false, childNodes: [{ nodeType: 3, nodeValue: "32.49" }] },
      { nodeType: 1, hasAttribute: () => false, childNodes: [{ nodeType: 3, nodeValue: "2" }] }
    ]
  };
  const liveTilePrice = extractTileCasePrice(fakeCaseTile);
  assert.equal(liveTilePrice, 32.49);
  assert.equal(extractTileCasePrice({ textContent: "32,49 -" }), 32.49);
  const caseSum = formatMarketSummary(
    { name: "Case 2", kind: "case", current_price: 31.85, avg_7d: 31.85, fair_value_ev: 17.8 },
    liveTilePrice
  );
  assert.equal(caseSum.compactLine2, "-45%");
  assert.equal(caseSum.badgeText, "Zerlegewert 17.80 BTC (-45.2% zum Preis)");

  // Punkt 22: Nur echte Ausruestung (Code/srcHint), niemals Pille ("60%"), Essen oder Munition
  const floors = {
    uncommon: { floor_btc: 4.6, dismantle_yield: 18, rarity: "uncommon" },
    epic: { floor_btc: 41.2, dismantle_yield: 162, rarity: "epic" }
  };
  assert.equal(resolveScrapFloor("rudolph_skin", floors, "/images/skins/xmas_sniper.png")?.floor_btc, 41.2);
  assert.equal(resolveScrapFloor("cocain", floors, "/images/itemsv2/cocain.png"), null);
  assert.equal(resolveScrapFloor("steak", floors, "/images/itemsv2/steak.png"), null);
  assert.equal(resolveScrapFloor("bread", floors, "/images/itemsv2/bread.png"), null);
  assert.equal(resolveScrapFloor("cookedFish", floors, "/images/itemsv2/cookedFish.png"), null);
  assert.equal(resolveScrapFloor("lightAmmo", floors, "/images/itemsv2/lightAmmo.png"), null);

  // Punkt 23: DEMO-Marke in allen Overlays vorhanden
  const overlayFiles = [
    "battle-overlay.js",
    "market-overlay.js",
    "scrap-overlay.js",
    "loot-radar-overlay.js",
    "auctions-overlay.js",
    "player-overlay.js",
    "craft-overlay.js"
  ];
  for (const f of overlayFiles) {
    const src = fs.readFileSync(path.join(ROOT, "extension", "content", "modules", f), "utf8");
    assert.ok(src.includes('=== "demo"') && src.includes("DEMO"), `DEMO-Marke fehlt in ${f}`);
  }
});

test("Offene Auktion (nur currentWinner) gilt nicht als sicherer Vertrag, nur finalWinner", () => {
  const openBattle = adaptLiveBattle(
    { attackerCountry: "DE", defenderCountry: "FR" },
    "b-open",
    "https://warera.unikhorne.dev",
    [],
    [{ battle: "b-open", forCountrySide: "attacker", currentPerK: 0.4, currentWinner: "mu-mine" }]
  );
  const fc = {
    dph: 1000,
    player_mu_id: "mu-mine",
    pass: { hits: 10, cost_per_hit: 0.5 },
    day: { hits: 100 }
  };
  const projOpen = computeSideBattleProjection(fc, openBattle, "attacker", 0, "mu-mine");
  assert.equal(projOpen.contractConfirmed, false);

  const settledBattle = adaptLiveBattle(
    { attackerCountry: "DE", defenderCountry: "FR" },
    "b-settled",
    "https://warera.unikhorne.dev",
    [],
    [{ battle: "b-settled", forCountrySide: "attacker", finalPerK: 0.4, finalWinner: "mu-mine" }]
  );
  const projSettled = computeSideBattleProjection(fc, settledBattle, "attacker", 0, "mu-mine");
  assert.equal(projSettled.contractConfirmed, true);
});

test("In-Battle Loot-Radar (Punkt B): holder_damage, getrennte Pools, 1-Zahl-Schutz, Restkosten und clear()", () => {
  // B1: need = holder_damage + 1 -> Schaden 300000 bei need 300001 gilt als gehalten/erreicht
  const adapted = adaptLiveLootRadar({
    as_of: 1_700_000_000,
    stale: true,
    battles: { b1: { round_end_at: 1_700_001_800, battle_end_at: 1_700_010_800 } },
    items: [
      { battle: "b1", pool: "round", tier: 4, code: "sniper", holder_damage: 300_000, need: 300_001, value: 45 },
      { battle: "b1", pool: "battle", tier: 4, code: "helmet4", holder_damage: 500_000, need: 500_001, value: 40 }
    ]
  });
  // B2 + B4: Pools getrennt + Auszahlungszeit aus battles-Meta + stale erhalten
  assert.equal(adapted.stale, true);
  assert.equal(adapted.byBattleByPool.b1.round[4].ends_at, 1_700_001_800);
  assert.equal(adapted.byBattleByPool.b1.battle[4].ends_at, 1_700_010_800);

  const reached = resolveReachedPoolTier(adapted.byBattleByPool.b1.round, 300_000);
  assert.equal(reached.highest?.code, "sniper");
  assert.equal(reached.remainingToNext, 0);

  // B3: Einzelne Zahl in der Leiste (z.B. 12 Treffer) gilt NICHT als Schaden
  const oneNumBar = {
    nodeType: 1,
    hasAttribute: () => false,
    childNodes: [{ nodeType: 1, hasAttribute: () => false, childNodes: [{ nodeType: 3, nodeValue: "12" }] }]
  };
  assert.equal(extractPlayerBattleDamage(oneNumBar), null);

  // B6: Restkosten bei bereits geleistetem Schaden (100k von 300k -> nur 200k Restkosten)
  const fc = { dph: 1000, pass: { hits: 10, cost_per_hit: 0.2, cost_per_1k: 0.2 } };
  const totalEval = evaluateLootWorth(adapted.byBattleByPool.b1.round[4], fc, 0, 0);
  const remEval = evaluateLootWorth(adapted.byBattleByPool.b1.round[4], fc, 0, 100_001);
  assert.equal(totalEval.worth, false); // ~60 BTC > 45 BTC
  assert.equal(remEval.worth, true); // ~40 BTC < 45 BTC

  // Klein: clear() stellt barEl.style sauber wieder her
  const mod = new LootRadarOverlayModule();
  const fakeBar = { isConnected: true, style: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: "6px" } };
  mod._battleBarEl = fakeBar;
  mod._savedBarStyle = { display: "block", alignItems: "", flexWrap: "", gap: "" };
  globalThis.document = { querySelectorAll: () => [] };
  mod.clear();
  assert.equal(fakeBar.style.display, "block");
  assert.equal(fakeBar.style.gap, "");
  delete globalThis.document;
});

test("Kisten-Bilanz erkennt rote Kisten ohne Common und liest echte Zaehler statt Prozentwerte", () => {
  // Rote Kiste (Case 2 / Elite): kein Common, startet bei Uncommon 50%
  const redText =
    "ÖFFNEN Waffe 30%, Ausrüstung 70% 0.5% Mythic 2.5% Legendary 15% Epic 32% Rare 50% Uncommon " +
    "Schnelle Animation 292 Geöffnete Kisten insgesamt 145 107 31 7 2 ÖFFNEN SCHLIESSEN";
  assert.equal(isCaseOpenDialog({ textContent: redText }), true);
  const redOdds = parseCaseOddsFromText(redText);
  assert.equal(redOdds.common, undefined);
  assert.equal(redOdds.uncommon, 50);
  assert.equal(redOdds.mythic, 0.5);
  const redCounts = parseFallbackCountsFromText(redText, redOdds);
  assert.deepEqual(redCounts, {
    common: 0,
    uncommon: 145,
    rare: 107,
    epic: 31,
    legendary: 7,
    mythic: 2
  });
  const redRows = computeCaseLuck(292, redOdds, redCounts);
  assert.equal(redRows.length, 5);
  assert.equal(redRows[0].key, "uncommon");
  assert.equal(redRows[0].actual, 145);
  // 145 < 146 erwartet -> bei der niedrigsten Stufe einer roten Kiste ist weniger = lucky
  assert.equal(redRows[0].status, "lucky");

  // Werkzeug-Kiste (48): 13 16 9 8 1 1 (nicht 35 37 20 aus den Prozenten!)
  const toolText =
    "ÖFFNEN 0.2% Mythic 1.3% Legendary 6.5% Epic 20% Rare 37% Uncommon 35% Common " +
    "48 Geöffnete Kisten insgesamt 13 16 9 8 1 1 ÖFFNEN SCHLIESSEN";
  const toolOdds = parseCaseOddsFromText(toolText);
  const toolCounts = parseFallbackCountsFromText(toolText, toolOdds);
  assert.deepEqual(toolCounts, {
    common: 13,
    uncommon: 16,
    rare: 9,
    epic: 8,
    legendary: 1,
    mythic: 1
  });

  // Gruene Kiste (5356): 3318 1597 387 54 (0 Legendary, 0 Mythic) vor "ALLE ÖFFNEN"
  const greenText =
    "ÖFFNEN 0.01% Mythic 0.04% Legendary 0.85% Epic 7.1% Rare 30% Uncommon 62% Common " +
    "5356 Geöffnete Kisten insgesamt 3318 1597 387 54 ALLE ÖFFNEN 5 ÖFFNEN 5 SCHLIESSEN";
  const greenOdds = parseCaseOddsFromText(greenText);
  const greenCounts = parseFallbackCountsFromText(greenText, greenOdds);
  assert.deepEqual(greenCounts, {
    common: 3318,
    uncommon: 1597,
    rare: 387,
    epic: 54,
    legendary: 0,
    mythic: 0
  });

  // Punkt 1 (0.2.7): Wenn Summe der gelesenen Zaehler != Gesamtzahl (z.B. 100 Kisten, gelesen 5 und 7) -> null
  const mismatchDialog = {
    textContent:
      "ÖFFNEN 0.5% Mythic 2.5% Legendary 15% Epic 32% Rare 50% Uncommon " +
      "100 Geöffnete Kisten insgesamt 5 7 ÖFFNEN SCHLIESSEN",
    querySelectorAll: () => []
  };
  assert.equal(parseCaseCountsFromDialog(mismatchDialog, redOdds), null);

  // Rest von Punkt 1: Bestehende Anzeige wird bei nachfolgend falscher Summe per clear() entfernt
  const mod = new CaseOddsOverlayModule();
  let removed = false;
  mod.host = { remove() { removed = true; } };
  mod.box = {};
  mod.lastDialog = mismatchDialog;
  mod.lastSignature = "old-sig";
  globalThis.document = { querySelector: () => mismatchDialog };
  try {
    mod.render();
    assert.equal(removed, true);
    assert.equal(mod.host, null);
  } finally {
    delete globalThis.document;
  }
});

test("WareraApiClient errorCache begrenzt Eintraege und loescht abgelaufene Eintraege", async () => {
  const client = new WareraApiClient({
    maxErrorEntries: 50,
    errorTtlMs: 30_000,
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({ error: "down" }) })
  });
  for (let i = 0; i < 120; i += 1) {
    await assert.rejects(() => client.getBattle(`battle-${i}`, { dataMode: "live" }));
  }
  assert.ok(client.errorCache.size <= 50, `erwartete <= 50, bekam ${client.errorCache.size}`);
  // Abgelaufene Eintraege werden beim naechsten Fehler entfernt
  for (const [, entry] of client.errorCache.entries()) {
    entry.expiresAt = Date.now() - 1;
  }
  await assert.rejects(() => client.getBattle("battle-fresh", { dataMode: "live" }));
  assert.equal(client.errorCache.size, 1);
});

test("Workforce Punkte 7-9: /economy Link, alle 8 inkl. negativer/0-Wechsel, Tag 1 und X Tage ohne gain_day_last Fallback", () => {
  // Punkt 7 & 9: /economy statt /wirtschaft, kein Fallback auf gain_day_last wenn gain_day_first fehlt
  const noFirst = adaptLiveWorkforceMoves(
    { moves: { horizon_days: 30, gain_day_last: 4.5, gain_horizon: 40.4, moves: [] } },
    "Kronenbacher",
    "https://warera.unikhorne.dev"
  );
  assert.equal(noFirst.url, "https://warera.unikhorne.dev/economy");
  assert.equal(noFirst.gain_day, null);
  assert.equal(noFirst.gain_horizon, 40.4);

  setActiveLang("de");
  assert.deepEqual(
    formatWorkforceGainBadges(noFirst).map((b) => b.text),
    ["30 Tage: +40.4 BTC"]
  );

  const withFirst = adaptLiveWorkforceMoves(
    { moves: { horizon_days: 30, gain_day_first: 0.59, gain_horizon: 40.4, moves: [] } },
    "Kronenbacher",
    "https://warera.unikhorne.dev"
  );
  assert.deepEqual(
    formatWorkforceGainBadges(withFirst).map((b) => b.text),
    ["Tag 1: +0.59 BTC", "30 Tage: +40.4 BTC"]
  );
  setActiveLang("en");
  assert.deepEqual(
    formatWorkforceGainBadges(withFirst).map((b) => b.text),
    ["Day 1: +0.59 BTC", "30 days: +40.4 BTC"]
  );
  setActiveLang("ar");
  assert.deepEqual(
    formatWorkforceGainBadges(withFirst).map((b) => b.text),
    ["اليوم 1: +0.59 BTC", "30 يومًا: +40.4 BTC"]
  );
  setActiveLang("de");

  // Punkt 8: 8 Wechsel inkl. negativ (-0.25) und 0.00 -> alle 8 sichtbar, scrollbar, NICHT "bereits optimal"
  const eightMoves = [
    { name: "W1", from_name: "A", to_name: "B", value_day: 1.2 },
    { name: "W2", from_name: "B", to_name: "A", value_day: -0.25 },
    { name: "W3", from_name: "C", to_name: "D", value_day: 0 },
    { name: "W4", from_name: "D", to_name: "C", value_day: 0.4 },
    { name: "W5", from_name: "E", to_name: "F", value_day: 0.3 },
    { name: "W6", from_name: "F", to_name: "E", value_day: 0.2 },
    { name: "W7", from_name: "G", to_name: "H", value_day: 0.1 },
    { name: "W8", from_name: "H", to_name: "G", value_day: 0.05 }
  ];
  const html8 = renderWorkforceCardHtml({
    status: "ok",
    horizon_days: 30,
    gain_day: 0.59,
    gain_horizon: 40.4,
    moves: eightMoves,
    url: "https://warera.unikhorne.dev/economy"
  });
  for (let i = 1; i <= 8; i += 1) {
    assert.ok(html8.includes(`W${i}`), `Wechsel W${i} fehlt`);
  }
  assert.ok(html8.includes("-0.25/d"), "Negativer Wechsel fehlt");
  assert.ok(html8.includes("0.00/d"), "Null-Wechsel fehlt");
  assert.ok(html8.includes("overflow-y:auto"), "Scroll-Container fehlt");
  assert.ok(html8.includes('href="https://warera.unikhorne.dev/economy"'));
  assert.ok(!html8.includes("bereits optimal"));

  // "bereits optimal" nur bei wirklich leerer Server-Liste
  const htmlEmpty = renderWorkforceCardHtml({
    status: "ok",
    moves: [],
    url: "https://warera.unikhorne.dev/economy"
  });
  assert.ok(htmlEmpty.includes("bereits optimal"));
});

test("Loot-Radar wertet cut_tier je Pool und je Schlacht aus und markiert abgeschnittene Stufen mit ≤", () => {
  const adapted = adaptLiveLootRadar({
    as_of: 1_700_000_000,
    stale: false,
    battles: {
      "b-cut": {
        pools: {
          round: { damage: 12_000_000, cut_tier: null },
          battle: { damage: 229_000_000, cut_tier: 4 }
        }
      }
    },
    items: [
      { battle: "b-cut", pool: "battle", tier: 6, code: "jet", slot: "weapon", need: 2_820_000, value: 400 },
      { battle: "b-cut", pool: "battle", tier: 5, code: "tank", slot: "weapon", need: 1_470_000, value: 180 },
      { battle: "b-cut", pool: "battle", tier: 4, code: "sniper", slot: "weapon", need: 980_800, value: 70 },
      { battle: "b-cut", pool: "round", tier: 4, code: "helmet4", slot: "helmet", need: 600_000, value: 55 },
      { battle: "b-cut", pool: "battle", tier: 3, code: "rifle", slot: "weapon", need: 950_000, value: 20 }
    ]
  });

  // Ueber cut_tier (Mythic 6, Legendary 5): exakte Untergrenze
  assert.equal(adapted.byBattle["b-cut"][6].cut, false);
  assert.equal(adapted.byBattle["b-cut"][5].cut, false);
  assert.equal(adapted.byBattleByPool["b-cut"].battle[6].cut, false);
  assert.equal(adapted.byBattleByPool["b-cut"].battle[5].cut, false);

  // Auf cut_tier (Epic 4): battle-Pool abgeschnitten, round-Pool vollstaendig, Gesamt-Minimum potentiell abgeschnitten
  assert.equal(adapted.byBattleByPool["b-cut"].battle[4].cut, true);
  assert.equal(adapted.byBattleByPool["b-cut"].round[4].cut, false);
  assert.equal(adapted.byBattle["b-cut"][4].cut, true);

  // Unter cut_tier (Rare 3): ebenfalls abgeschnitten
  assert.equal(adapted.byBattleByPool["b-cut"].battle[3].cut, true);
  assert.equal(adapted.byBattle["b-cut"][3].cut, true);

  // Anzeigeformatierung mit <= nur bei cut === true
  assert.equal(formatLootNeed({ need: 980_800, cut: true }), "≤ 980.8k");
  assert.equal(formatLootNeed({ need: 980_800, cut: false }), "980.8k");
});

test("Loot-Radar On-Demand Deep-Scan ruft /api/loot/battle/<id> auf, cached 120s und merged nur diese Schlacht", async () => {
  let calls = 0;
  const bid = "6900000000000000000000aa";
  const otherBid = "6900000000000000000000bb";
  const client = new WareraApiClient({
    fetchImpl: async (url) => {
      calls += 1;
      assert.ok(url.endsWith(`/api/loot/battle/${bid}`), `unerwartete URL: ${url}`);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          battle_id: bid,
          as_of: 1_700_000_120,
          stale: false,
          deep: true,
          cached: false,
          max_pages: 25,
          battles: {
            [bid]: {
              pools: {
                round: { cut_tier: null, ranks_read: 40 },
                battle: { cut_tier: null, ranks_read: 160 }
              }
            }
          },
          items: [
            { battle: bid, pool: "battle", tier: 4, code: "sniper", slot: "weapon", need: 285_111, value: 65 }
          ]
        })
      };
    }
  });

  const live = { dataMode: "live", apiBaseUrl: "https://warera.unikhorne.dev" };
  const deep1 = await client.getLootRadarBattleDeep(bid, live);
  const deep2 = await client.getLootRadarBattleDeep(bid, live);
  assert.equal(calls, 1);
  assert.equal(deep1.deep, true);
  assert.equal(deep2.byBattle[bid][4].need, 285_111);
  assert.equal(deep2.byBattle[bid][4].cut, false);

  const base = {
    byBattle: {
      [bid]: { 4: { battle: bid, tier: 4, need: 980_800, cut: true } },
      [otherBid]: { 4: { battle: otherBid, tier: 4, need: 500_000, cut: true } }
    },
    byBattleByPool: {
      [bid]: { round: {}, battle: { 4: { battle: bid, tier: 4, need: 980_800, cut: true } } },
      [otherBid]: { round: {}, battle: { 4: { battle: otherBid, tier: 4, need: 500_000, cut: true } } }
    }
  };
  const merged = mergeDeepLootBattle(base, bid, deep1);
  assert.equal(merged.byBattle[bid][4].need, 285_111);
  assert.equal(merged.byBattle[bid][4].cut, false);
  assert.equal(merged.byBattle[otherBid][4].need, 500_000);
  assert.equal(merged.byBattle[otherBid][4].cut, true);

  const bgSrc = fs.readFileSync(path.join(ROOT, "extension", "background.js"), "utf8");
  const bridgeSrc = fs.readFileSync(path.join(ROOT, "extension", "content", "bridge.js"), "utf8");
  assert.ok(bgSrc.includes("GET_LOOT_RADAR_DEEP"));
  assert.ok(bridgeSrc.includes("GET_LOOT_RADAR_DEEP"));
});

test("Safari/iOS Userscript nutzt GM.xmlHttpRequest mit @connect und bietet direkte DE/EN/AR-Sprachwahl im Drawer", async () => {
  const { outPath } = buildUserscript();
  const src = fs.readFileSync(outPath, "utf8");
  assert.ok(src.includes("// @grant        GM.xmlHttpRequest"));
  assert.ok(src.includes("// @grant        GM_xmlhttpRequest"));
  assert.ok(src.includes("// @connect      warera.unikhorne.dev"));
  assert.ok(!/\bsnipe\b/i.test(src), "SNIPE darf nicht mehr im Userscript-Bundle stehen");

  // createUserscriptFetch wickelt GM.xmlHttpRequest als fetch-kompatibles Response-Objekt ein
  const calls = [];
  const gmFetch = createUserscriptFetch((opts) => {
    calls.push(opts);
    opts.onload({ status: 200, statusText: "OK", responseText: '{"ok":true,"v":1}' });
  });
  const res = await gmFetch("https://warera.unikhorne.dev/api/loot", {
    method: "GET",
    headers: { Accept: "application/json" }
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://warera.unikhorne.dev/api/loot");
  assert.equal(res.ok, true);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, v: 1 });

  // Direkte DE / EN / AR Auswahl im Drawer-Header (auch ohne Extension-Popup auf iOS/Safari)
  const drawerSrc = fs.readFileSync(
    path.join(ROOT, "extension", "content", "modules", "me-drawer.js"),
    "utf8"
  );
  assert.ok(drawerSrc.includes('code: "de"'));
  assert.ok(drawerSrc.includes('code: "en"'));
  assert.ok(drawerSrc.includes('code: "ar"'));
  assert.ok(drawerSrc.includes("data-we-lang"));
  assert.ok(drawerSrc.includes("we-drawer-version"));
  assert.ok(drawerSrc.includes("EXT_VERSION"));
});

test("Drawer & Arabisch (Punkt 8): Einzahl Skillpunkt, keine Doppelung bei points_free, AR-Hinweis und RTL-Pfeile", () => {
  const baseUrl = "https://warera.unikhorne.dev";

  // Einzahl auf DE / EN / AR
  setActiveLang("de");
  const me1De = adaptLiveMe({ signals: { id: "u1", points_free: 1 }, now: [] }, baseUrl);
  assert.equal(me1De.alerts[0].label, "1 offener Skillpunkt verfügbar");
  assert.equal(me1De.player.name, "u1");

  const meAnonDe = adaptLiveMe({ signals: {}, now: [] }, baseUrl);
  assert.equal(meAnonDe.player.name, "Spieler");

  setActiveLang("en");
  const me1En = adaptLiveMe({ signals: { points_free: 1, banned: true }, now: [] }, baseUrl);
  assert.equal(me1En.player.name, "Player");
  assert.equal(me1En.alerts[0].label, "1 unspent skill point available");
  assert.equal(me1En.alerts[1].label, "Account marked as banned");

  setActiveLang("ar");
  const me1Ar = adaptLiveMe({ signals: { points_free: 1, banned: true }, now: [] }, baseUrl);
  assert.equal(me1Ar.player.name, "لاعب");
  assert.equal(me1Ar.alerts[0].label, "نقطة مهارة واحدة غير مستخدمة");
  assert.equal(me1Ar.alerts[1].label, "الحساب محظور");

  // Keine Doppelung wenn der Server bereits eine points_free-Karte liefert (echte Server-Form: key="planner", why.k="points_free")
  const meWithServerCard = adaptLiveMe(
    {
      signals: { name: "Khorne", points_free: 2 },
      now: [
        {
          key: "planner",
          why: { k: "points_free", n: 2 },
          label_text: "Skill planner",
          why_text: "You have 2 unspent skill points."
        }
      ]
    },
    baseUrl
  );
  assert.equal(meWithServerCard.alerts.length, 1);
  assert.equal(meWithServerCard.alerts[0].type, "planner");

  // Drawer-Render auf AR: Pfeile zeigen nach links (←) und Hinweise tragen dir="auto"
  const drawer = new MeDrawerModule();
  const fakeBody = { innerHTML: "", querySelector: () => null };
  drawer._render(meWithServerCard, fakeBody, null, null);
  assert.ok(fakeBody.innerHTML.includes('dir="auto"'));
  assert.ok(fakeBody.innerHTML.includes("حشد الوحدة ←"));
  assert.ok(fakeBody.innerHTML.includes("التصنيع ←"));
  assert.ok(!fakeBody.innerHTML.includes("MU Muster →"));
  assert.ok(!fakeBody.innerHTML.includes("Craft →"));

  setActiveLang("de");
});

test("Kisten-Bilanz findet Zaehler auch wenn Wrapper-Div Label + Zaehler-Reihe als 2 Kinder umschliest", () => {
  // Bildet das echte WarEra-DOM nach: 2-Kind-Wrapper um "48 Geöffnete Kisten insgesamt" + Zaehler-Spans ohne Leerzeichen
  const makeNode = (text, children = [], order = 0) => {
    const node = {
      textContent: text,
      children,
      parentElement: null,
      _order: order,
      closest: () => null,
      contains(other) {
        if (other === this) return true;
        return this.children.some((c) => c.contains(other));
      },
      compareDocumentPosition(other) {
        return this._order < other._order ? 4 : 2;
      }
    };
    for (const c of children) c.parentElement = node;
    return node;
  };

  const countNums = [13, 16, 9, 8, 1, 1];
  const countSpans = countNums.map((n, i) => makeNode(String(n), [], 20 + i));
  const countsRow = makeNode(countNums.join(""), countSpans, 19);
  const labelSpan = makeNode("48 Geöffnete Kisten insgesamt", [], 11);
  // Entscheidend: Wrapper hat genau 2 Kinder (Label + Zaehler-Reihe) und steht in Pre-Order VOR labelSpan!
  const statsWrapper = makeNode("48 Geöffnete Kisten insgesamt13169811", [labelSpan, countsRow], 10);
  const openAllBtn = makeNode("ALLE ÖFFNEN", [], 50);

  const allNodes = [statsWrapper, labelSpan, countsRow, ...countSpans, openAllBtn];
  const fakeDialog = {
    textContent:
      "ÖFFNEN 0.2% Mythic 1.3% Legendary 6.5% Epic 20% Rare 37% Uncommon 35% Common 48 Geöffnete Kisten insgesamt13169811ALLE ÖFFNEN",
    querySelectorAll: (sel) => (sel === "button" ? [openAllBtn] : allNodes)
  };

  const odds = parseCaseOddsFromText(fakeDialog.textContent);
  const parsed = parseCaseCountsFromDialog(fakeDialog, odds);
  assert.ok(parsed, "parseCaseCountsFromDialog darf bei 2-Kind-Wrapper nicht null liefern");
  assert.equal(parsed.total, 48);
  assert.deepEqual(parsed.actualCounts, {
    common: 13,
    uncommon: 16,
    rare: 9,
    epic: 8,
    legendary: 1,
    mythic: 1
  });
});

test("Workforce-Overlay dockt auf Desktop neben dem Dialog an (rechts/links) und faellt mobil auf inline zurueck (#1)", () => {
  // Desktop 1920x1080 mit zentriertem Dialog (Breite 560) -> rechts neben dem Dialog
  const rightLayout = computeWorkforcePanelLayout({ left: 680, right: 1240, top: 80, bottom: 900 }, 1920, 1080);
  assert.equal(rightLayout.mode, "side");
  assert.equal(rightLayout.side, "right");
  assert.equal(rightLayout.left, 1252);
  assert.equal(rightLayout.width, 360);

  // Wenig Platz rechts, genug Platz links -> links neben dem Dialog
  const leftLayout = computeWorkforcePanelLayout({ left: 500, right: 1100, top: 60, bottom: 800 }, 1200, 900);
  assert.equal(leftLayout.mode, "side");
  assert.equal(leftLayout.side, "left");
  assert.ok(leftLayout.width >= 280);
  assert.ok(leftLayout.left >= 12);

  // Schmaler Viewport (Mobile/Tablet) -> Fallback inline im Dialog
  const mobileLayout = computeWorkforcePanelLayout({ left: 20, right: 390, top: 40, bottom: 700 }, 412, 892);
  assert.equal(mobileLayout.mode, "inline");

  // Side-Modus nutzt groessere Listen-Hoehe
  const sideHtml = renderWorkforceCardHtml(
    { status: "ok", moves: [{ name: "A", from_name: "X", to_name: "Y", value_day: 1.5 }] },
    { sideMode: true }
  );
  assert.ok(sideHtml.includes("calc(72vh - 96px)"));
  assert.ok(sideHtml.includes('data-kf-wf-list="1"'));

  // Runde 1 & 2 Nacharbeit:
  // (a) Dialog-Entfernung (auch wenn ein Portal-Wrapper um den Dialog aus body entfernt wird)
  //     raeumt das Seitenpanel ueber _watchDialogRemoval sofort auf
  const origMO = globalThis.MutationObserver;
  const origWin = globalThis.window;
  const origDoc = globalThis.document;
  const observers = [];
  let moDisconnected = false;
  globalThis.MutationObserver = class {
    constructor(cb) {
      this._cb = cb;
      this._target = null;
      this._opts = null;
      observers.push(this);
    }
    observe(target, opts) {
      this._target = target;
      this._opts = opts;
    }
    disconnect() {
      moDisconnected = true;
      this._target = null;
    }
  };
  globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    addEventListener() {},
    removeEventListener() {}
  };
  const docEl = { appendChild(el) { el.parentElement = docEl; } };
  const body = {
    children: [],
    removeChild(child) {
      child.isConnected = false;
      for (const grandChild of child.children || []) grandChild.isConnected = false;
      for (const obs of observers) {
        if (obs._target === body || obs._target === docEl) obs._cb();
      }
    }
  };
  globalThis.document = { documentElement: docEl, body };

  try {
    const mod = new WorkforceOverlayModule();
    let hostRemoved = false;
    const listeners = {};
    const fakeHost = {
      style: { cssText: "" },
      parentElement: null,
      remove() { hostRemoved = true; this.parentElement = null; },
      addEventListener(type, fn) { listeners[type] = fn; }
    };
    const fakeList = { style: { maxHeight: "220px" } };
    const fakeCard = {
      style: { cssText: "" },
      querySelector: (sel) => (sel === "[data-kf-wf-list]" ? fakeList : null)
    };
    const portalWrapper = { isConnected: true, parentNode: body, children: [] };
    const fakeDialog = {
      isConnected: true,
      parentNode: portalWrapper,
      getBoundingClientRect: () =>
        globalThis.window.innerWidth < 600
          ? { left: 16, right: 396, top: 40, bottom: 700 }
          : { left: 680, right: 1240, top: 80, bottom: 900 },
      contains: () => false,
      querySelectorAll: () => [],
      appendChild(el) { el.parentElement = fakeDialog; }
    };
    portalWrapper.children.push(fakeDialog);
    body.children.push(portalWrapper);

    mod.host = fakeHost;
    mod.card = fakeCard;
    mod.lastDialog = fakeDialog;
    mod._bindOutsideClickGuard(fakeHost);
    mod._applyLayout(fakeDialog);
    mod._watchDialogRemoval(fakeDialog);

    // Observer muss auf document.body (nicht auf portalWrapper) lauschen
    assert.equal(observers.length, 1);
    assert.equal(observers[0]._target, body);
    assert.deepEqual(observers[0]._opts, { childList: true, subtree: true });

    // (b) Outside-Click-Guard stoppt Propagation fuer pointerdown/mousedown/click/touchstart
    for (const evName of ["pointerdown", "mousedown", "click", "touchstart"]) {
      let stopped = false;
      assert.equal(typeof listeners[evName], "function", `Listener fuer ${evName} fehlt`);
      listeners[evName]({ stopPropagation() { stopped = true; } });
      assert.equal(stopped, true, `stopPropagation fuer ${evName} nicht aufgerufen`);
    }
    // mouseup laeuft durch bis zum document, sonst haengt eine Drag-Bibliothek beim Loslassen ueber der Karte (#6)
    assert.equal(listeners.mouseup, undefined, "Guard darf mouseup nicht anhalten");

    // (c) Dynamische Listenhöhe beim Wechsel Desktop <-> Mobile per Resize
    assert.equal(mod.isSideMode, true);
    assert.equal(fakeList.style.maxHeight, "calc(72vh - 96px)");
    globalThis.window.innerWidth = 412;
    mod._onResize();
    assert.equal(mod.isSideMode, false);
    assert.equal(fakeList.style.maxHeight, "220px");

    // (d) Portal-Wrapper wird aus body entfernt -> Observer auf body feuert und raeumt auf
    body.removeChild(portalWrapper);
    assert.equal(fakeDialog.isConnected, false);
    assert.equal(hostRemoved, true);
    assert.equal(moDisconnected, true);
    assert.equal(mod.host, null);
    assert.equal(mod.lastDialog, null);
  } finally {
    globalThis.MutationObserver = origMO;
    globalThis.window = origWin;
    globalThis.document = origDoc;
  }
});

test("#321 Verkaufen oder Zerlegen: Wuerfe der Inventarkarte, Urteil wie /market, kein Urteil bei Abnutzung", () => {
  const raw = {
    rarities: [{ rarity: "rare", label: "Rare", dismantle_yield: 54, floor: 13.72, per_code: [{ code: "rifle" }, { code: "chest3" }] }],
    curves: {
      rifle: {
        code: "rifle", label: "Rifle", stat_key: "attack",
        points: [{ stat: 73, price: 13.96 }, { stat: 80, price: 15.0 }],
        crit: [{ crit: 14, factor: 0.9834 }, { crit: 15, factor: 1.0424 }]
      },
      chest3: { code: "chest3", label: "Chest", stat_key: "armor", points: [{ stat: 15, price: 12.0 }], crit: null }
    }
  };
  const craft = adaptLiveCraft(raw, "https://warera.unikhorne.dev");
  assert.equal(craft.curves.rifle.prices[73], 13.96);
  assert.equal(craft.curves.rifle.crit[14], 0.9834);
  assert.equal(craft.curves.chest3.crit, null);

  // Codes wie im Spiel: Basiscode, Skin mit Waffe im Namen, Skin ohne Stufe, Verbrauchsgut
  assert.equal(resolveGearCode("rifle"), "rifle");
  assert.equal(resolveGearCode("chest4"), "chest4");
  assert.equal(resolveGearCode("rudolphSniper", "/skin-studio/skinsv2/rudolphSniper.png?v=1"), "sniper");
  assert.equal(resolveGearCode("pumpkinHead", "/skin-studio/skinsv2/pumpkinHead.png"), null);
  assert.equal(resolveGearCode("steak", "/images/itemsv2/steak.webp?v=4"), null);
  assert.equal(resolveScrapFloor("rudolphSniper", { epic: { floor_btc: 41.2 } }, "/skin-studio/skinsv2/rudolphSniper.png")?.floor_btc, 41.2);

  // Kartentext wie am 2026-12-05 im Inventar gelesen
  assert.deepEqual(parseCardRolls("73\n14%\n100%", true), { stat: 73, crit: 14, durability: 100 });
  assert.deepEqual(parseCardRolls("23\n40%", false), { stat: 23, crit: null, durability: 40 });
  assert.deepEqual(parseCardRolls("25%\n46%", false), { stat: 25, crit: null, durability: 46 });
  assert.equal(parseCardRolls("13%", false), null);

  const floor = craft.floors.rifle;
  // 73 Attack, 14 % Crit: 13.96 * 0.9834 = 13.728 >= 13.72 -> verkaufen, wie craft-panel.jsx
  const sell = sellOrScrap({ stat: 73, crit: 14, durability: 100 }, craft.curves.rifle, floor);
  assert.equal(sell.verdict, "sell");
  assert.ok(Math.abs(sell.price - 13.96 * 0.9834) < 1e-9);
  // Unbekannter Crit zaehlt mit Faktor 1 wie auf /market
  assert.equal(sellOrScrap({ stat: 73, crit: 11, durability: 100 }, craft.curves.rifle, floor).price, 13.96);
  // Unter dem Zerlegewert -> zerlegen
  const scrap = sellOrScrap({ stat: 15, crit: null, durability: 100 }, craft.curves.chest3, floor);
  assert.equal(scrap.verdict, "scrap");
  // Abgenutzt: Preis und Zerlegewert, aber kein Urteil (warera-tools#325)
  const worn = sellOrScrap({ stat: 73, crit: 14, durability: 32 }, craft.curves.rifle, floor);
  assert.equal(worn.verdict, null);
  // Wurf ohne Kurvenpunkt -> nichts erfinden
  assert.equal(sellOrScrap({ stat: 99, crit: 14, durability: 100 }, craft.curves.rifle, floor), null);

  assert.equal(formatVerdictBadge(sell).tone, "sell");
  assert.equal(formatVerdictBadge(sell).line2, "13.7");
  assert.ok(formatVerdictBadge(sell).tooltip.includes("13.73"));
  assert.equal(formatVerdictBadge(scrap).line2, "♻ 13.7");
  const wornBadge = formatVerdictBadge(worn);
  assert.equal(wornBadge.tone, "worn");
  assert.equal(wornBadge.line1, "♻ 13.7");
  assert.ok(/(new|neu) 13.7$/.test(wornBadge.line2), wornBadge.line2);
  assert.ok(/new item|neues St/.test(wornBadge.tooltip), wornBadge.tooltip);
  assert.equal(formatVerdictBadge(null), null);
});

test("#3 Kistenbadge: Zerlegewert und Wert zu Verkaufspreisen aus /api/cases/ev", () => {
  setActiveLang("de");
  // Antwort von /api/cases/ev nach warera-tools#327, Case II vom 2026-12-05
  const m = adaptLiveMarket(
    { items: [] },
    {
      cases: [
        { code: "case2", label: "Case II", case_price: 30.74, scrap_ev: 17.8211, sale_ev: 21.2846, sale_missing: 0, reference_ev: null },
        { code: "case1", label: "Case I", case_price: 3.96, scrap_ev: 3.74, reference_ev: 3.518 },
        { code: "wooden", label: "Wooden case", case_price: null, scrap_ev: null }
      ]
    },
    "https://warera.unikhorne.dev"
  );
  // Werte kommen unveraendert aus der API, die Extension rechnet nichts nach.
  assert.equal(m.items.case2.fair_value_ev, 17.8211);
  assert.equal(m.items.case2.sale_value_ev, 21.2846);
  assert.equal(m.items.case2.sale_missing, 0);
  // Aelterer Stand ohne sale_ev: nur der Zerlegewert, und nie der Community-Wert.
  assert.equal(m.items.case1.fair_value_ev, 3.74);
  assert.equal(m.items.case1.sale_value_ev, null);
  assert.equal(m.items.wooden, undefined);

  const s = formatMarketSummary(m.items.case2, 30.74);
  // Der Prozentwert steht direkt unter der Zahl, auf die er sich bezieht.
  assert.equal(s.compactLine1, "Verk. 21.3");
  assert.equal(s.compactLine2, "-31%");
  assert.equal(s.compactLine3, "♻ 17.8");
  assert.equal(s.isGoodDeal, false);
  assert.equal(s.badgeText, "Zerlegewert 17.82 BTC · zu Verkaufspreisen 21.28 BTC (-30.8% zum Preis)");
  assert.ok(s.metaText.startsWith("Zerlegewert: jeder Drop wird zerlegt. Zu Verkaufspreisen:"));

  const alt = formatMarketSummary(m.items.case1, 3.96);
  assert.equal(alt.compactLine1, "♻ 3.7");
  assert.equal(alt.compactLine2, "-6%");
  assert.equal(alt.compactLine3, null);
  assert.equal(alt.badgeText, "Zerlegewert 3.74 BTC (-5.6% zum Preis)");

  setActiveLang("en");
  const en = formatMarketSummary(m.items.case2, 30.74);
  assert.equal(en.compactLine1, "Sell 21.3");
  assert.equal(en.badgeText, "Scrap value 17.82 BTC · at sale prices 21.28 BTC (-30.8% vs. price)");
  setActiveLang("de");
});

test("#18 Skins: Slot aus dem Namen, Ruestungsstufe nur aus der Kachel", () => {
  const src = (k) => `/skin-studio/skinsv2/${k}.png?v=1`;
  const code = (k, rarity) => resolveGearCode(k, src(k), rarity);
  const slots = { Helmet: "helmet", Chest: "chest", Pants: "pants", Gloves: "gloves", Boots: "boots" };
  for (const set of ["santa", "rudolph", "knitted"]) {
    for (const [suffix, slot] of Object.entries(slots)) {
      assert.equal(code(set + suffix, "epic"), `${slot}4`);
      assert.equal(code(set + suffix, "common"), `${slot}1`);
      assert.equal(code(set + suffix, null), null);
    }
  }
  // Eine Ziffer im Skin-Namen ist keine Stufe
  assert.equal(code("valentinePants2", "legendary"), "pants5");
  assert.equal(code("valentinePants2", null), null);
  assert.equal(resolveScrapFloor("valentine_pants2", { uncommon: { floor_btc: 5 } }, src("valentine_pants2")), null);
  // Kein Slot im Namen
  assert.equal(code("pumpkinHead", "epic"), null);
  assert.equal(code("valentineCatEars", "epic"), null);
  // Waffen haengen nicht an der Kachel
  for (const [skin, weapon] of [["santaGun2", "gun"], ["santaTank2", "tank"], ["santaJet2", "jet"], ["rudolphSniper", "sniper"]]) {
    assert.equal(code(skin, null), weapon);
  }
  assert.equal(resolveScrapFloor("santaGun2", { uncommon: { floor_btc: 5 } }, src("santaGun2"))?.floor_btc, 5);
  // Ohne Skin-Bildquelle bleibt alles beim Alten, auch mit bekannter Seltenheit
  assert.equal(resolveGearCode("santaHelmet", "/images/itemsv2/santaHelmet.png", "epic"), null);
  assert.equal(resolveGearCode("helmet3", "/images/itemsv2/helmet3.png", "epic"), "helmet3");
});

test("#2 Inventar-Marktpreise aus /api/craft, Fallback ohne Marktpreis und Saison-Skins ueber Seltenheitsfarbe", async () => {
  setActiveLang("de");

  // 1) adaptLiveCraft extrahiert reine Verkaufspreise (ev_sell / median) sowie ev_best-Fallback in market_prices
  const craft = adaptLiveCraft(
    {
      ready: true,
      rarities: [
        {
          rarity: "rare",
          label: "Rare",
          dismantle_yield: 54,
          floor: 13.72,
          ev_sell: 15.1,
          ev_best: 15.9,
          per_code: [
            { code: "helmet3", label: "Advanced Helmet", ev_sell: 16.4, ev_best: 17.0 },
            { code: "chest3", label: "Advanced Chest", ev_best: 14.8 }
          ]
        },
        {
          rarity: "common",
          label: "Common",
          dismantle_yield: 4,
          floor: 1.0,
          ev_sell: 1.1,
          median: 0.9,
          cost: 2.0,
          ev_best: 1.2,
          per_code: [{ code: "knife", label: "Knife", ev_best: 1.25 }]
        },
        {
          rarity: "epic",
          label: "Epic",
          dismantle_yield: 162,
          floor: 41.2,
          ev_sell: 52.4,
          median: 51.0,
          cost: 60,
          ev_best: 54.0,
          per_code: [{ code: "sniper", label: "Sniper", ev_sell: 48.6, ev_best: 50.2 }]
        },
        {
          rarity: "legendary",
          label: "Legendary",
          dismantle_yield: 486,
          floor: 123.6,
          ev_sell: 145.0,
          ev_best: 150.0,
          per_code: []
        }
      ],
      curves: {
        knife: {
          code: "knife",
          label: "Knife",
          stat_key: "attack",
          ev_sell: 1.05,
          ev_best: 1.15,
          median: 0.95
        },
        rifle: {
          code: "rifle",
          label: "Rifle",
          stat_key: "attack",
          ev_sell: 14.5,
          ev_best: 15.2,
          median: 14.2,
          points: [{ stat: 73, price: 14.6 }],
          crit: [{ crit: 14, factor: 1.0 }]
        },
        sniper: {
          code: "sniper",
          label: "Sniper",
          stat_key: "attack",
          ev_sell: 48.6,
          ev_best: 50.2,
          median: 47.9,
          points: [{ stat: 120, price: 55.0 }],
          crit: [{ crit: 18, factor: 1.05 }]
        }
      }
    },
    "https://warera.unikhorne.dev"
  );

  // Bestehende Craft-EV-Felder bleiben unberuehrt, market_prices bevorzugt ev_sell vor ev_best
  assert.equal(craft.items.epic.market_price, 54.0);
  assert.equal(craft.items.common.market_price, 1.2);
  assert.equal(craft.items.knife.market_price, 1.25);
  assert.equal(craft.items.sniper.market_price, 50.2);
  assert.equal(craft.market_prices.sniper, 48.6);
  assert.equal(craft.market_prices.helmet3, 16.4);
  assert.equal(craft.market_prices.chest3, 14.8);
  assert.equal(craft.market_prices.rifle, 14.5);
  // Stufen-Schluessel bekommen keinen Marktpreis: die Kachel zeigt nur Item-Preise
  assert.equal(craft.market_prices.rare, undefined);
  assert.equal(craft.market_prices.epic, undefined);
  assert.equal(craft.items.epic.sell_price, undefined);
  assert.equal(craft.curves.sniper.median, 47.9);

  // 2) resolveInventoryMarketPrice + formatScrapBadge (nur Item-spezifischer Marktpreis, sonst nur Zerlegewert)
  const h3Price = resolveInventoryMarketPrice("helmet3", craft, "/images/itemsv2/helmet3.png");
  assert.deepEqual(h3Price, { price: 16.4, source: "item", key: "helmet3" });
  const rudolphPrice = resolveInventoryMarketPrice(
    "rudolphSniper",
    craft,
    "/skin-studio/skinsv2/rudolphSniper.png?v=1"
  );
  assert.deepEqual(rudolphPrice, { price: 48.6, source: "item", key: "sniper" });

  // Unbekannter Saison-Skin ohne zuordenbaren Gear-Code zeigt KEINEN Stufen-Durchschnitt auf der Kachel
  const pumpkinPrice = resolveInventoryMarketPrice(
    "pumpkinHead",
    craft,
    "/skin-studio/skinsv2/pumpkinHead.png",
    craft.floors.epic
  );
  assert.equal(pumpkinPrice, null);

  // Verbrauchsgueter bekommen niemals einen Markt-/Schrottpreis im Inventar-Badge
  assert.equal(resolveInventoryMarketPrice("cocain", craft, "/images/itemsv2/cocain.png"), null);
  assert.equal(resolveInventoryMarketPrice("steak", craft, "/images/itemsv2/steak.png"), null);

  const badgeWithMarket = formatScrapBadge(craft.floors.helmet3, h3Price);
  assert.equal(badgeWithMarket.compactLine1, "♻ 13.7");
  assert.equal(badgeWithMarket.compactLine2, "Markt 16.4");
  assert.ok(badgeWithMarket.badgeText.includes("Schrott 13.72 BTC"));
  assert.ok(badgeWithMarket.badgeText.includes("Marktpreis 16.40 BTC"));
  assert.ok(badgeWithMarket.tooltip.includes("16.40 BTC"));

  const badgeSkinScrapOnly = formatScrapBadge(craft.floors.epic, pumpkinPrice);
  assert.equal(badgeSkinScrapOnly.compactText, "♻ 41.20");
  assert.equal(badgeSkinScrapOnly.compactLine2, null);
  assert.equal(badgeSkinScrapOnly.badgeText, "Schrott 41.20 BTC");

  // Ohne Marktpreis: sauberer Fallback nur Zerlegewert
  const floorsOnly = { floors: { rare: { rarity: "rare", label: "Rare", dismantle_yield: 54, floor_btc: 13.72 } } };
  assert.equal(resolveInventoryMarketPrice("helmet3", floorsOnly, ""), null);
  const badgeFallback = formatScrapBadge(floorsOnly.floors.rare, null);
  assert.equal(badgeFallback.compactText, "♻ 13.72");
  assert.equal(badgeFallback.compactLine2, null);
  assert.equal(badgeFallback.badgeText, "Schrott 13.72 BTC");

  // EN / AR Labels fuer Marktpreis und Verdict-Zeile 3
  setActiveLang("en");
  assert.equal(formatScrapBadge(craft.floors.helmet3, h3Price).compactLine2, "Mkt 16.4");
  setActiveLang("ar");
  assert.equal(formatScrapBadge(craft.floors.helmet3, h3Price).compactLine2, "سوق 16.4");
  setActiveLang("de");

  const sellVerdict = formatVerdictBadge({ price: 57.75, floor: 41.2, verdict: "sell", durability: 100 });
  assert.equal(sellVerdict.line3, "♻ 41.2");
  const scrapVerdict = formatVerdictBadge({ price: 12.0, floor: 13.72, verdict: "scrap", durability: 100 });
  assert.equal(scrapVerdict.line3, "Markt 12.0");

  // 3) Saison-Skins ueber WarEra ItemFrame-Farben/Klassen erkennen (kein Grau-Fallback, kein Kind-Text-Leak)
  const origGcsRgb = globalThis.getComputedStyle;
  try {
    // Grautoene ohne Saettigung (z. B. slate-400, gray-400, gray825/925) zaehlen NIE als Seltenheit
    assert.equal(classifyTileRarityFromRgb(148, 163, 184), null);
    assert.equal(classifyTileRarityFromRgb(156, 163, 175), null);
    assert.equal(classifyTileRarityFromRgb(32, 48, 51), null);
    assert.equal(classifyTileRarityFromRgb(13, 20, 22), null);
    assert.equal(classifyTileRarityFromRgb(15, 23, 42), null);
    assert.equal(classifyTileRarityFromRgb(55, 65, 81), null);
    assert.equal(classifyTileRarityFromRgb(255, 255, 255), null);

    // Echte WarEra ItemFrame-Tokens aus Produktions-CSS (254163 / 2rnlxxhs7998r.css)
    assert.equal(classifyTileRarityFromRgb(14, 53, 36), "uncommon"); // emerald825 #0e3524
    assert.equal(classifyTileRarityFromRgb(22, 43, 86), "rare"); // blue825 #162b56
    assert.equal(classifyTileRarityFromRgb(52, 33, 82), "epic"); // purple825 #342152
    assert.equal(classifyTileRarityFromRgb(66, 30, 61), "epic"); // pink825 #421e3d (colorblind)
    assert.equal(classifyTileRarityFromRgb(46, 47, 17), "legendary"); // yellow825 #2e2f11
    assert.equal(classifyTileRarityFromRgb(52, 53, 19), "legendary"); // yellow800 #343513
    assert.equal(classifyTileRarityFromRgb(76, 27, 28), "mythic"); // red825 #4c1b1c

    // Klassische helle Tailwind-Farben fuer explizite Rahmen funktionieren weiter
    assert.equal(classifyTileRarityFromRgb(74, 222, 128), "uncommon");
    assert.equal(classifyTileRarityFromRgb(96, 165, 250), "rare");
    assert.equal(classifyTileRarityFromRgb(192, 132, 252), "epic");
    assert.equal(classifyTileRarityFromRgb(251, 191, 36), "legendary");
    assert.equal(classifyTileRarityFromRgb(245, 158, 11), "legendary");
    assert.equal(classifyTileRarityFromRgb(248, 113, 113), "mythic");

    assert.equal(detectInventoryTileRarity({ style: { borderColor: "rgb(192, 132, 252)" } }), "epic");
    assert.equal(detectInventoryTileRarity({ style: { border: "1px solid #fbbf24" } }), "legendary");
    assert.equal(detectInventoryTileRarity({ className: "inv-slot rarity-mythic" }), "mythic");
    assert.equal(detectInventoryTileRarity({ className: "border-emerald-500" }), "uncommon");
    // Text-/Bg-/Grau-Hilfsklassen auf der Kachel sind KEIN sicheres Seltenheitsmerkmal
    assert.equal(detectInventoryTileRarity({ className: "text-emerald-400 bg-green-500" }), null);
    assert.equal(detectInventoryTileRarity({ className: "text-slate-400 border-slate-400" }), null);
    assert.equal(
      detectInventoryTileRarity({ getAttribute: (k) => (k === "data-rarity" ? "rare" : null) }),
      "rare"
    );

    // Realistische Browser-getComputedStyle-Simulation (borderColor faellt auf currentcolor = color zurueck)
    globalThis.getComputedStyle = (node) => ({
      color: node?._csColor || "rgb(210, 218, 223)",
      borderTopStyle: node?._csBorderStyle || "none",
      borderColor: node?._csBorderColor || node?._csColor || "rgb(210, 218, 223)",
      backgroundImage: node?._csBgImage || node?.style?.background || "none",
      backgroundColor: node?._csBgColor || "rgba(0, 0, 0, 0)"
    });
    // Gruene Schrift ("100%") auf ungerahmter Kachel mit currentcolor-Leak darf NICHT uncommon liefern
    assert.equal(
      detectInventoryTileRarity({
        _csColor: "rgb(74, 222, 128)",
        children: [{ _csColor: "rgb(74, 222, 128)", textContent: "100%" }]
      }),
      null
    );
    // Unbekannte graue Kachel ohne ItemFrame-Signatur liefert null
    assert.equal(
      detectInventoryTileRarity({
        _csBorderColor: "rgb(148, 163, 184)",
        _csBorderStyle: "solid",
        children: [{ _csColor: "rgb(74, 222, 128)", textContent: "100%" }]
      }),
      null
    );
    // Echter WarEra Common-Gradient (gray825 -> gray925) ohne Klassen-Hash wird sicher als common erkannt
    assert.equal(
      detectInventoryTileRarity({
        _csBgImage: "linear-gradient(to top, rgb(32, 48, 51) 0%, rgb(13, 20, 22) 100%)",
        children: [{ _csColor: "rgb(251, 146, 60)", textContent: "15%" }]
      }),
      "common"
    );
    // WarEra Epic ItemFrame darf bei abgenutztem Zustand (15% orange Progress-Balken) nicht ueberschrieben werden
    assert.equal(
      detectInventoryTileRarity({
        className: "_1dnmndy274 _1dnmndy1jc _1dnmndy1dy",
        _csBgImage: "linear-gradient(to top, rgb(52, 33, 82) 0%, rgb(13, 20, 22) 100%)",
        _csBorderColor: "rgb(59, 37, 93)",
        children: [{ _csColor: "rgb(251, 146, 60)", textContent: "15%" }]
      }),
      "epic"
    );
  } finally {
    if (origGcsRgb === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = origGcsRgb;
  }

  // resolveScrapFloor: Saison-Skin mit fallbackRarity vs. Verbrauchsgut trotz fallbackRarity
  assert.equal(
    resolveScrapFloor("pumpkinHead", craft.floors, "/skin-studio/skinsv2/pumpkinHead.png", "epic")?.floor_btc,
    41.2
  );
  assert.equal(
    resolveScrapFloor("cocain", craft.floors, "/images/itemsv2/cocain.png", "epic"),
    null
  );
  assert.equal(
    resolveScrapFloor("case2", craft.floors, "/images/itemsv2/case2.png", "rare"),
    null
  );

  // 4) End-to-End DOM-Render von ScrapOverlayModule auf /user/<id>/inventory
  // Rekonstruierte Produktions-Fixture aus oeffentlichem app.warera.io JS/CSS-Bundle
  // (Module 212788 ItemFrame, 873325 Item, 770549 ItemImage, 722513 Progress, 11611, 254163, 2rnlxxhs7998r.css);
  // kein Mitschnitt aus einer eingeloggten Live-Sitzung.
  const origDoc = globalThis.document;
  const origLoc = globalThis.location;
  const origChrome = globalThis.chrome;
  const origGcs = globalThis.getComputedStyle;

  const WARERA_CSS_THEME = {
    gray825: "rgb(32, 48, 51)",
    gray800: "rgb(37, 55, 58)",
    gray925: "rgb(13, 20, 22)",
    emerald825: "rgb(14, 53, 36)",
    emerald800: "rgb(15, 60, 41)",
    blue825: "rgb(22, 43, 86)",
    blue800: "rgb(25, 48, 98)",
    purple825: "rgb(52, 33, 82)",
    purple800: "rgb(59, 37, 93)",
    yellow825: "rgb(46, 47, 17)",
    yellow800: "rgb(52, 53, 19)",
    red825: "rgb(76, 27, 28)",
    red800: "rgb(86, 30, 31)"
  };
  const WARERA_BORDER_CLASS_RGB = {
    _1dnmndy18i: WARERA_CSS_THEME.gray800,
    _1dnmndy11p: WARERA_CSS_THEME.emerald800,
    _1dnmndy19v: WARERA_CSS_THEME.blue800,
    _1dnmndy1dy: WARERA_CSS_THEME.purple800,
    _1dnmndy1fb: "rgb(74, 33, 69)",
    _1dnmndyuw: WARERA_CSS_THEME.yellow800,
    _1dnmndyld: WARERA_CSS_THEME.red800
  };
  const RARITY_COLOR_SCHEME = {
    common: "gray",
    uncommon: "emerald",
    rare: "blue",
    epic: "purple",
    legendary: "yellow",
    mythic: "red"
  };
  const COLOR_SCHEME_BORDER_CLASS = {
    gray: "_1dnmndy18i",
    emerald: "_1dnmndy11p",
    blue: "_1dnmndy19v",
    purple: "_1dnmndy1dy",
    yellow: "_1dnmndyuw",
    red: "_1dnmndyld"
  };

  const makeEl = (tag, attrs = {}, opts = {}) => {
    const attrMap = { ...attrs };
    const el = {
      tagName: tag.toUpperCase(),
      attrs: attrMap,
      style: opts.style ? { ...opts.style } : {},
      className: opts.className || "",
      textContent: opts.textContent || "",
      innerText: opts.innerText,
      children: [],
      parentElement: null,
      _appended: [],
      _csColor: opts.csColor || null,
      _csBorderColor: opts.csBorderColor || null,
      _csBorderStyle: opts.csBorderStyle || null,
      isConnected: true,
      getAttribute(k) {
        if (k === "class" && this.className) return this.className;
        return this.attrs[k] ?? null;
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      removeAttribute(k) {
        delete this.attrs[k];
      },
      hasAttribute(k) {
        return Object.prototype.hasOwnProperty.call(this.attrs, k);
      },
      closest(sel) {
        if (sel.includes('role="dialog"') && opts.inDialog) return {};
        if (sel.includes("data-warera-overlay-id") && this.hasAttribute("data-warera-overlay-id")) return this;
        return null;
      },
      contains(other) {
        if (other === this) return true;
        return this.children.some((c) => c.contains?.(other));
      },
      appendChild(c) {
        c.parentElement = this;
        this.children.push(c);
        this._appended.push(c);
        return c;
      },
      append(...nodes) {
        for (const n of nodes) this.appendChild(n);
      },
      remove() {
        this.isConnected = false;
      }
    };
    return el;
  };

  // Baut ein Inventar-Tile exakt in der Verschachtelung von WarEra Item (873325) -> ItemFrame (212788) -> Box(48px) -> img
  const makeWareraTile = ({
    src,
    alt,
    rarity = null,
    omitBorderClass = false,
    innerText = "100%",
    durabilityColor = "rgb(74, 222, 128)",
    csColor,
    csBorderColor,
    csBorderStyle,
    className,
    inDialog = false
  }) => {
    const scheme = rarity ? RARITY_COLOR_SCHEME[rarity] : null;
    const cls =
      className !== undefined
        ? className
        : ["_1dnmndy274", "_1dnmndy1jc", !omitBorderClass && scheme ? COLOR_SCHEME_BORDER_CLASS[scheme] : ""]
            .filter(Boolean)
            .join(" ");
    const bgGradient = scheme
      ? `linear-gradient(to top, ${WARERA_CSS_THEME[`${scheme}825`]} 0%, ${WARERA_CSS_THEME.gray925} 100%)`
      : undefined;
    const tile = makeEl("div", {}, {
      className: cls,
      style: {
        width: "48px",
        minHeight: "48px",
        boxSizing: "border-box",
        ...(bgGradient ? { background: bgGradient } : {})
      },
      innerText,
      csColor,
      csBorderColor,
      csBorderStyle
    });
    const imgBox = makeEl("div", {}, { style: { height: "48px" } });
    const imgAttrs = { src };
    if (alt !== undefined) imgAttrs.alt = alt;
    const img = makeEl("img", imgAttrs, { inDialog });
    imgBox.appendChild(img);
    tile.appendChild(imgBox);
    // Progress-Kindelement (722513) mit gruener / oranger / roter Haltbarkeitsfarbe
    const statsFlex = makeEl("div", {}, {});
    const progressEl = makeEl(
      "div",
      {},
      { textContent: innerText.split("\n").pop() || "100%", csColor: durabilityColor }
    );
    statsFlex.appendChild(progressEl);
    tile.appendChild(statsFlex);
    return { tile, img };
  };

  try {
    // (a) Standard-Item ohne Rolls (Rare ItemFrame): Zerlegewert + Item-Marktpreis (16.4)
    const helmetTile = makeWareraTile({
      src: "/images/itemsv2/helmet3.png",
      alt: "helmet3",
      rarity: "rare"
    });
    // (b) Saison-Skin (Epic ItemFrame) in abgenutztem Zustand (15% orange Progress-Balken) -> NUR ♻ 41.20 (kein Markt 52.4!)
    const pumpkinTile = makeWareraTile({
      src: "/skin-studio/skinsv2/pumpkinHead.png",
      rarity: "epic",
      innerText: "15%",
      durabilityColor: "rgb(251, 146, 60)"
    });
    // (c) Legendary Saison-Skin ohne rotierte Border-Klasse (nur yellow825/gray925 Gradient) -> ♻ 123.60
    const crownTile = makeWareraTile({
      src: "/skinsv2/goldCrown.webp?v=5",
      rarity: "legendary",
      omitBorderClass: true
    });
    // (d) Common Saison-Skin ohne Border-Klasse (nur WarEra gray825/gray925 Gradient) -> ♻ 1.00
    const commonSkinTile = makeWareraTile({
      src: "/skinsv2/starterCap.webp?v=5",
      rarity: "common",
      omitBorderClass: true
    });
    // (e) Waffen-Skin mit Wuerfen -> Urteil + Verkaufspreis + Zerlegewert
    const rudolphTile = makeWareraTile({
      src: "/skin-studio/skinsv2/rudolphSniper.png?v=1",
      alt: "rudolphSniper",
      rarity: "epic",
      innerText: "120\n18%\n100%"
    });
    // (f) Unbekannter Skin auf ungerahmter Kachel mit gruener "100%" Schrift (currentcolor-Leak) -> KEIN Badge!
    const unstyledGreenTextSkin = makeWareraTile({
      src: "/skin-studio/skinsv2/mysterySkin.png",
      innerText: "100%",
      csColor: "rgb(74, 222, 128)"
    });
    // (g) Unbekannter Skin mit neutralgrauem slate-400 Rahmen/Klasse -> KEIN Badge!
    const grayUnknownSkin = makeWareraTile({
      src: "/skin-studio/skinsv2/graySkin.png",
      className: "text-slate-400 border-slate-400",
      csBorderColor: "rgb(148, 163, 184)",
      csBorderStyle: "solid"
    });
    // (h) Unbekanntes Event-Item unter /images/itemsv2/ trotz farbigem ItemFrame & Prozenttext -> KEIN Badge (Finding 4)!
    const unknownItemWithFrame = makeWareraTile({
      src: "/images/itemsv2/eventToken.png",
      alt: "eventToken",
      rarity: "epic",
      innerText: "120\n18%\n100%"
    });
    // (i) Pille ("60%") mit Epic-Rahmen darf KEIN Badge erhalten
    const pillTile = makeWareraTile({
      src: "/images/itemsv2/cocain.png",
      alt: "cocain",
      rarity: "epic",
      innerText: "60%"
    });
    // (j) Im Craft-Dialog ignoriert
    const dialogTile = makeWareraTile({
      src: "/images/itemsv2/helmet3.png",
      alt: "helmet3",
      rarity: "rare",
      inDialog: true
    });

    const queryTargets = [
      helmetTile.img,
      pumpkinTile.img,
      crownTile.img,
      commonSkinTile.img,
      rudolphTile.img,
      unstyledGreenTextSkin.img,
      grayUnknownSkin.img,
      unknownItemWithFrame.img,
      pillTile.img,
      dialogTile.img
    ];
    globalThis.location = { pathname: "/user/aaaaaaaaaaaaaaaaaaaaaaaa/inventory" };
    globalThis.getComputedStyle = (node) => {
      const clsTokens = String(node?.className || "").split(/\s+/);
      const classBorder = clsTokens.map((t) => WARERA_BORDER_CLASS_RGB[t]).find(Boolean) || "";
      const color = node?._csColor || "rgb(210, 218, 223)";
      const hasGradient = /linear-gradient/i.test(String(node?.style?.background || ""));
      return {
        color,
        borderTopStyle: node?._csBorderStyle || "none",
        // Simuliert echtes CSS: ohne border-color erbt borderColor = currentcolor (= color)
        borderColor: node?._csBorderColor || classBorder || color,
        // Chromium liefert backgroundColor=rgba(0,0,0,0) wenn background linear-gradient nutzt
        backgroundImage: hasGradient ? node.style.background : "none",
        backgroundColor: hasGradient ? "rgba(0, 0, 0, 0)" : "rgb(13, 20, 22)"
      };
    };
    globalThis.chrome = {
      runtime: {
        sendMessage: async (msg) => {
          assert.equal(msg.type, "GET_CRAFT");
          return { ok: true, data: craft };
        }
      }
    };
    globalThis.document = {
      createElement: (tag) => makeEl(tag),
      querySelectorAll: (sel) => {
        if (sel.includes("/skin-studio/")) return queryTargets;
        return [];
      }
    };

    const mod = new ScrapOverlayModule();
    await mod.render();

    // helmet3: Zerlegewert + Item-Marktpreis (16.4)
    assert.equal(helmetTile.tile.attrs["data-warera-scrap-enhanced"], "1");
    assert.equal(helmetTile.tile._appended.length, 3); // imgBox + statsFlex + badge
    const helmetBadge = helmetTile.tile._appended[2];
    assert.equal(helmetBadge.children[0].textContent, "♻ 13.7");
    assert.equal(helmetBadge.children[1].textContent, "Markt 16.4");

    // pumpkinHead: Epic-Zerlegewert (41.20), KEINE Stufen-Referenz Markt 52.4
    assert.equal(pumpkinTile.tile.attrs["data-warera-scrap-enhanced"], "1");
    const pumpkinBadge = pumpkinTile.tile._appended[2];
    assert.equal(pumpkinBadge.attrs["data-warera-overlay-id"], "scrap-pumpkinhead");
    assert.equal(pumpkinBadge.textContent, "♻ 41.20");
    assert.equal(pumpkinBadge.children.length, 0);

    // goldCrown (Legendary via yellow825 Gradient) & starterCap (Common via gray825 Gradient)
    assert.equal(crownTile.tile._appended[2].textContent, "♻ 124");
    assert.equal(commonSkinTile.tile._appended[2].textContent, "♻ 1.00");

    // rudolphSniper: Wurfkurve -> Verkauf 57.8 + Zerlegewert 41.2
    assert.equal(rudolphTile.tile.attrs["data-warera-scrap-enhanced"], "1");
    const rudolphBadge = rudolphTile.tile._appended[2];
    assert.equal(rudolphBadge.children[0].textContent, "Verkauf");
    assert.equal(rudolphBadge.children[1].textContent, "57.8");
    assert.equal(rudolphBadge.children[2].textContent, "♻ 41.2");

    // Ungerahmter Skin mit gruener Schrift, grauer Skin, unbekanntes Event-Item, Pille und Dialog werden uebersprungen
    assert.equal(unstyledGreenTextSkin.img.attrs["data-warera-scrap-skip"], "1");
    assert.equal(unstyledGreenTextSkin.tile._appended.length, 2);
    assert.equal(grayUnknownSkin.img.attrs["data-warera-scrap-skip"], "1");
    assert.equal(grayUnknownSkin.tile._appended.length, 2);
    assert.equal(unknownItemWithFrame.img.attrs["data-warera-scrap-skip"], "1");
    assert.equal(unknownItemWithFrame.tile._appended.length, 2);
    assert.equal(pillTile.img.attrs["data-warera-scrap-skip"], "1");
    assert.equal(pillTile.tile._appended.length, 2);
    assert.equal(dialogTile.tile._appended.length, 2);

    // Fallback-Render ohne Marktpreis: nur einzeiliges ♻-Badge
    const noPriceTile = makeWareraTile({ src: "/images/itemsv2/helmet3.png", alt: "helmet3", rarity: "rare" });
    globalThis.document.querySelectorAll = (sel) => (sel.includes("/skin-studio/") ? [noPriceTile.img] : []);
    mod._cachedCraft = floorsOnly;
    mod._cachedAt = Date.now();
    await mod.render();
    assert.equal(noPriceTile.tile._appended[2].textContent, "♻ 13.72");

    // #18: Ruestungs-Skins mit Slot aus dem Namen und Stufe aus der Kachel
    const armorCurve = (price) => ({ prices: { 23: price }, crit: null, ev_sell: 77, median: 77, ev_best: 77 });
    mod._cachedCraft = {
      floors: { ...craft.floors, uncommon: { rarity: "uncommon", label: "Uncommon", dismantle_yield: 18, floor_btc: 5 } },
      market_prices: { helmet4: 77, helmet5: 77, gun: 77 },
      curves: {
        helmet4: armorCurve(53.1),
        chest3: armorCurve(12.0),
        pants4: armorCurve(60.2),
        gun: { prices: { 45: 6.5 }, crit: { 10: 1 } }
      }
    };
    const skinBadge = async (alt, rarity, innerText) => {
      const t = makeWareraTile({ src: `/skin-studio/skinsv2/${alt}.png?v=1`, alt, rarity, innerText });
      globalThis.document.querySelectorAll = (sel) => (sel.includes("/skin-studio/") ? [t.img] : []);
      await mod.render();
      const badge = t.tile._appended[2];
      if (!badge) return null;
      return badge.children.length ? badge.children.map((c) => c.textContent) : [badge.textContent];
    };
    // 100 %: Preis, Zerlegewert und Urteil in beide Richtungen
    assert.deepEqual(await skinBadge("santaHelmet", "epic", "23\n100%"), ["Verkauf", "53.1", "♻ 41.2"]);
    assert.deepEqual(await skinBadge("rudolphChest", "rare", "23\n100%"), ["Schrott", "♻ 13.7", "Markt 12.0"]);
    // Unter 100 %: kein Urteil
    assert.deepEqual(await skinBadge("santaHelmet", "epic", "23\n40%"), ["♻ 41.2", "neu 53.1"]);
    // Die Ziffer im Namen ist keine Stufe: lila Kachel ergibt pants4
    assert.deepEqual(await skinBadge("valentinePants2", "epic", "23\n100%"), ["Verkauf", "60.2", "♻ 41.2"]);
    // Kein Slot, keine Kurve, Wurf nicht lesbar oder nicht in der Kurve: nur Zerlegewert, kein Durchschnitt
    assert.deepEqual(await skinBadge("pumpkinHead", "epic", "23\n100%"), ["♻ 41.20"]);
    assert.deepEqual(await skinBadge("santaHelmet", "legendary", "23\n100%"), ["♻ 124"]);
    assert.deepEqual(await skinBadge("santaHelmet", "epic", "100%"), ["♻ 41.20"]);
    assert.deepEqual(await skinBadge("santaHelmet", "epic", "99\n100%"), ["♻ 41.20"]);
    // Ohne erkennbare Seltenheit kein Badge
    assert.equal(await skinBadge("santaHelmet", null, "23\n100%"), null);
    // Waffen-Skin mit Ziffer am Ende
    assert.deepEqual(await skinBadge("santaGun2", "uncommon", "45\n10%\n100%"), ["Verkauf", "6.50", "♻ 5.00"]);
    // Munition mit Skin zeigt nichts
    for (const ammo of ["rudolphAmmo", "rudolphLightAmmo", "rudolphHeavyAmmo", "wc2026"]) {
      assert.equal(await skinBadge(ammo, "rare", "120"), null, ammo);
    }
  } finally {
    setActiveLang("de");
    if (origDoc === undefined) delete globalThis.document;
    else globalThis.document = origDoc;
    if (origLoc === undefined) delete globalThis.location;
    else globalThis.location = origLoc;
    if (origChrome === undefined) delete globalThis.chrome;
    else globalThis.chrome = origChrome;
    if (origGcs === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = origGcs;
  }
});
