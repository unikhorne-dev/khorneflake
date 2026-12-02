// Haupt-Orchestrator im Content-Script:
// SPA-Router-Hook + gedrosselter MutationObserver (fuer asynchrones Rendering) + Debug-Helper.

import { callBackground } from "./bridge.js";
import { createShadowHost, escapeHtml } from "./styles.js";
import { setActiveLang } from "../shared/i18n.js";
import { matchRoute } from "../shared/selectors.js";
import { MeDrawerModule } from "./modules/me-drawer.js";
import { PlayerOverlayModule } from "./modules/player-overlay.js";
import { CraftOverlayModule } from "./modules/craft-overlay.js";
import { MarketOverlayModule } from "./modules/market-overlay.js";
import { ScrapOverlayModule } from "./modules/scrap-overlay.js";
import { WorkforceOverlayModule } from "./modules/workforce-overlay.js";
import { MusterOverlayModule } from "./modules/muster-overlay.js";
import { BattleOverlayModule } from "./modules/battle-overlay.js";
import { AuctionsOverlayModule } from "./modules/auctions-overlay.js";
import { CaseOddsOverlayModule } from "./modules/case-odds-overlay.js";
import { LootRadarOverlayModule } from "./modules/loot-radar-overlay.js";

class WareraOverlayController {
  constructor() {
    this.settings = null;
    this.meDrawer = new MeDrawerModule();
    this.playerOverlay = new PlayerOverlayModule();
    this.craftOverlay = new CraftOverlayModule();
    this.marketOverlay = new MarketOverlayModule();
    this.scrapOverlay = new ScrapOverlayModule();
    this.workforceOverlay = new WorkforceOverlayModule();
    this.musterOverlay = new MusterOverlayModule();
    this.battleOverlay = new BattleOverlayModule();
    this.auctionsOverlay = new AuctionsOverlayModule();
    this.caseOddsOverlay = new CaseOddsOverlayModule();
    this.lootRadarOverlay = new LootRadarOverlayModule();
    this.debugHost = null;
    this.observer = null;
    this._lastLocation = "";
    this._syncTimer = null;
    this._domTimer = null;
    this._started = false;
  }

  async start() {
    if (this._started) return;
    this._started = true;

    this.settings = await callBackground({ type: "GET_SETTINGS" });
    setActiveLang(this.settings?.language || "auto");
    this._applyGlobalModules();
    this._hookHistory();
    this._startMutationObserver();
    this._listenSettingsUpdates();
    await this.syncRoute(true);
  }

  async reloadSettings() {
    this.settings = await callBackground({ type: "GET_SETTINGS" });
    setActiveLang(this.settings?.language || "auto");
    this._applyGlobalModules();
    await this.syncRoute(true);
  }

  _applyGlobalModules() {
    const m = this.settings?.modules || {};
    if (m.meDrawer) {
      this.meDrawer.mount(this.settings);
    } else {
      this.meDrawer.unmount();
    }

    if (m.hoverCards) {
      this.playerOverlay.enableHoverCards();
    } else {
      this.playerOverlay.disableHoverCards();
    }

    if (!this.settings?.debugMode && this.debugHost) {
      this.debugHost.remove();
      this.debugHost = null;
    }
  }

  _hookHistory() {
    const notify = () => {
      clearTimeout(this._syncTimer);
      this._syncTimer = setTimeout(() => this.syncRoute(false), 60);
    };

    const origPush = history.pushState;
    const origReplace = history.replaceState;
    history.pushState = function (...args) {
      const ret = origPush.apply(this, args);
      notify();
      return ret;
    };
    history.replaceState = function (...args) {
      const ret = origReplace.apply(this, args);
      notify();
      return ret;
    };

    // Chrome/Opera/Edge Navigation API funktioniert auch ueber MV3 Isolated World hinweg!
    if (typeof window.navigation?.addEventListener === "function") {
      window.navigation.addEventListener("navigatesuccess", notify);
    }

    // Ultraleichter Fallback fuer Browser/Router-Wechsel in der Main World (z.B. Next.js)
    this._urlWatcher = setInterval(() => {
      if (document.hidden) return;
      const locKey = `${location.pathname}|${location.hash}`;
      if (locKey !== this._lastLocation) {
        notify();
      }
    }, 600);

    window.addEventListener("popstate", notify);
    window.addEventListener("hashchange", notify);
    window.addEventListener("warera:route-change", notify);
    window.addEventListener("warera:settings-changed", () => this.reloadSettings());
  }

  _startMutationObserver() {
    if (this.observer || typeof MutationObserver === "undefined" || !document.body) return;

    this.observer = new MutationObserver((mutations) => {
      if (document.hidden) return;

      // Zuerst pruefen, ob Next.js die URL gewechselt hat
      const locKey = `${location.pathname}|${location.hash}`;
      if (locKey !== this._lastLocation) {
        clearTimeout(this._syncTimer);
        this._syncTimer = setTimeout(() => this.syncRoute(false), 80);
        return;
      }

      // Eigene Overlay-Elemente und reine Text-Ticks (Timer/Chat) ignorieren
      let hasExternalChange = false;
      for (let i = 0; i < mutations.length; i += 1) {
        const mut = mutations[i];
        const added = mut.addedNodes;
        if (!added || added.length === 0) continue;
        const target = mut.target;
        if (target?.nodeType === 1 && target.closest?.("[data-warera-overlay-id]")) continue;
        for (let j = 0; j < added.length; j += 1) {
          const node = added[j];
          if (node.nodeType !== 1) continue;
          if (node.hasAttribute?.("data-warera-overlay-id")) continue;
          hasExternalChange = true;
          break;
        }
        if (hasExternalChange) break;
      }
      if (!hasExternalChange) return;

      clearTimeout(this._domTimer);
      this._domTimer = setTimeout(() => this._rescanCurrentRoute(), 650);
    });

    this.observer.observe(document.body, { childList: true, subtree: true });
  }

  _listenSettingsUpdates() {
    if (typeof chrome !== "undefined" && chrome.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.wareraSettings) {
          this.reloadSettings();
        }
      });
    }
  }

  _updateDebugBadge(route) {
    if (!this.settings?.debugMode) return;
    if (!this.debugHost) {
      const { host, shadow } = createShadowHost("debug-pill");
      const pill = document.createElement("div");
      pill.style.cssText =
        "position:fixed;left:12px;bottom:12px;z-index:2147483644;padding:6px 10px;border-radius:8px;background:#0f172a;border:1px solid rgba(56,189,248,0.5);color:#bae6fd;font-size:11px;box-shadow:0 6px 18px rgba(0,0,0,0.45);";
      shadow.appendChild(pill);
      document.documentElement.appendChild(host);
      this.debugHost = host;
      this.debugPill = pill;
    }
    this.debugPill.innerHTML = `<strong>Khorneflake Debug</strong> · Route: <code>${escapeHtml(route.type)}</code>${
      route.key ? ` (${escapeHtml(route.key)})` : ""
    } · Mode: <code>${escapeHtml(this.settings.dataMode)}</code>`;
  }

  async _safeRun(label, fn) {
    try {
      await fn();
    } catch (err) {
      console.warn(`[Khorneflake] Modul ${label} Fehler:`, err);
    }
  }

  async _rescanCurrentRoute() {
    if (this._rescanning || document.hidden) return;
    this._rescanning = true;
    try {
      const route = matchRoute(location.pathname, location.hash);
      const m = this.settings?.modules || {};

      if ((route.type === "craft" || route.type === "inventory") && m.craftOverlay) {
        await this._safeRun("craft", () => this.craftOverlay.render());
      }
      if (route.type === "craft" && m.workforceOverlay) {
        await this._safeRun("workforce", () => this.workforceOverlay.render(this.settings));
      }
      if ((route.type === "inventory" || route.type === "market") && m.scrapOverlay) {
        await this._safeRun("scrap", () => this.scrapOverlay.render());
      }
      if (m.marketOverlay && document.querySelector('div[role="dialog"]')) {
        await this._safeRun("caseOdds", () => this.caseOddsOverlay.render());
      }
      if (m.battleOverlay && route.type === "battlesList") {
        await this._safeRun("auctions", () => this.auctionsOverlay.render());
      }
      if (m.lootRadarOverlay && route.type === "battlesList") {
        await this._safeRun("lootRadar", () => this.lootRadarOverlay.render());
      }
      if (route.type === "market" && m.marketOverlay) {
        await this._safeRun("market", () => this.marketOverlay.render());
      } else if (route.type === "battle") {
        if (m.battleOverlay) {
          if (!this.battleOverlay.host) {
            await this._safeRun("battle", () => this.battleOverlay.render(route.key));
          } else {
            await this._safeRun("battleEquip", () => this.battleOverlay.checkEquipmentChange(route.key));
          }
        }
        if (m.lootRadarOverlay) {
          await this._safeRun("lootRadarBattle", () => this.lootRadarOverlay.renderInBattle(route.key));
        }
      } else if (route.type === "unit" && m.musterOverlay && !this.musterOverlay.host) {
        await this._safeRun("muster", () => this.musterOverlay.render(route.key));
      } else if (route.type === "profile" && m.playerOverlay && !this.playerOverlay.profileHost) {
        await this._safeRun("profile", () => this.playerOverlay.renderProfileBar(route.key));
      }
    } finally {
      this._rescanning = false;
    }
  }

  async syncRoute(force = false) {
    const locKey = `${location.pathname}|${location.hash}`;
    if (!force && locKey === this._lastLocation) return;
    this._lastLocation = locKey;

    const route = matchRoute(location.pathname, location.hash);
    const m = this.settings?.modules || {};

    this.playerOverlay.clearProfileBar();
    this.craftOverlay.clear();
    this.marketOverlay.clear();
    this.scrapOverlay.clear();
    this.workforceOverlay.clear();
    this.musterOverlay.clear();
    this.battleOverlay.clear();
    this.auctionsOverlay.clear();
    this.caseOddsOverlay.clear();
    this.lootRadarOverlay.clear();

    this._updateDebugBadge(route);

    if (route.type === "profile" && m.playerOverlay) {
      await this._safeRun("profile", () => this.playerOverlay.renderProfileBar(route.key));
    } else if (route.type === "inventory") {
      if (m.craftOverlay) await this._safeRun("craft", () => this.craftOverlay.render());
      if (m.scrapOverlay) await this._safeRun("scrap", () => this.scrapOverlay.render());
    } else if (route.type === "unit" && m.musterOverlay) {
      await this._safeRun("muster", () => this.musterOverlay.render(route.key));
    } else if (route.type === "battle") {
      if (m.battleOverlay) await this._safeRun("battle", () => this.battleOverlay.render(route.key));
      if (m.lootRadarOverlay) await this._safeRun("lootRadarBattle", () => this.lootRadarOverlay.renderInBattle(route.key));
    } else if (route.type === "battlesList") {
      if (m.battleOverlay) await this._safeRun("auctions", () => this.auctionsOverlay.render());
      if (m.lootRadarOverlay) await this._safeRun("lootRadar", () => this.lootRadarOverlay.render());
    } else if (route.type === "craft") {
      if (m.craftOverlay) await this._safeRun("craft", () => this.craftOverlay.render());
      if (m.workforceOverlay) await this._safeRun("workforce", () => this.workforceOverlay.render(this.settings));
    } else if (route.type === "market") {
      if (m.marketOverlay) await this._safeRun("market", () => this.marketOverlay.render());
      if (m.scrapOverlay) await this._safeRun("scrap", () => this.scrapOverlay.render());
    }
  }
}

let singleton = null;

export async function bootWareraOverlay() {
  if (!singleton) {
    singleton = new WareraOverlayController();
  }
  await singleton.start();
  return singleton;
}
