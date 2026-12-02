// Zentrale Defaults, Rollen-Presets & Cache-TTLs fuer WarEra Tools Overlay

export const API_BASE_URL = "https://warera.unikhorne.dev";
export const EXT_VERSION = "0.2.5";

export const ROLE_PRESETS = {
  all: {
    label: "Alle Module",
    modules: {
      meDrawer: true,
      playerOverlay: true,
      hoverCards: true,
      craftOverlay: true,
      marketOverlay: true,
      scrapOverlay: true,
      workforceOverlay: true,
      musterOverlay: true,
      battleOverlay: true,
      lootRadarOverlay: true
    }
  },
  soldier: {
    label: "Soldat / War Room",
    modules: {
      meDrawer: true,
      playerOverlay: true,
      hoverCards: true,
      craftOverlay: false,
      marketOverlay: false,
      scrapOverlay: true,
      workforceOverlay: false,
      musterOverlay: true,
      battleOverlay: true,
      lootRadarOverlay: true
    }
  },
  trader: {
    label: "Haendler / Economy",
    modules: {
      meDrawer: true,
      playerOverlay: false,
      hoverCards: true,
      craftOverlay: true,
      marketOverlay: true,
      scrapOverlay: true,
      workforceOverlay: true,
      musterOverlay: false,
      battleOverlay: false,
      lootRadarOverlay: false
    }
  },
  politician: {
    label: "Politik & Intel",
    modules: {
      meDrawer: true,
      playerOverlay: true,
      hoverCards: true,
      craftOverlay: false,
      marketOverlay: false,
      scrapOverlay: false,
      workforceOverlay: false,
      musterOverlay: false,
      battleOverlay: false,
      lootRadarOverlay: false
    }
  }
};

export const DEFAULT_SETTINGS = {
  // 'hybrid' = Live-API versuchen, bei Fehler/404 automatisch auf Demo-Daten fallen
  // 'demo'   = immer lokale Demo-Daten (ideal fuer Vorfuehrung ohne Backend-Deploy)
  // 'live'   = nur echte Daten von warera.unikhorne.dev
  dataMode: "hybrid",
  language: "auto",
  playerName: "",
  debugMode: false,
  modules: { ...ROLE_PRESETS.all.modules },
  apiBaseUrl: API_BASE_URL
};

export const CACHE_TTL_MS = {
  me: 2 * 60 * 1000,       // 2 Minuten
  player: 10 * 60 * 1000,  // 10 Minuten
  craft: 4 * 60 * 1000,    // 4 Minuten
  market: 3 * 60 * 1000,   // 3 Minuten
  muster: 90 * 1000,       // 90 Sekunden
  battle: 60 * 1000,       // 60 Sekunden
  fightCost: 2 * 60 * 1000,// 2 Minuten
  contracts: 2 * 60 * 1000,// 2 Minuten
  loot: 90 * 1000,         // 90 Sekunden
  workforce: 5 * 60 * 1000 // 5 Minuten
};
