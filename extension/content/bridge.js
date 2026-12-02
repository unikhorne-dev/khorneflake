// Kommunikationsbruecke zwischen Overlay-UI und Daten-Layer.
// In der Browser-Extension geht alles ueber chrome.runtime.sendMessage (Background Service Worker).
// In der lokalen Demo-Sandbox (ohne Extension-Kontext) wird direkt der WareraApiClient genutzt.

import { DEFAULT_SETTINGS, EXT_VERSION } from "../shared/config.js";
import { WareraApiClient } from "../shared/api-client.js";
import { fetchLatestExtensionInfo } from "../shared/update-checker.js";

const LOCAL_STORAGE_KEY = "warera_overlay_demo_settings";
const USERSCRIPT_STORAGE_KEY = "khorneflake_userscript_settings";
let localClient = null;
let cachedUserscriptUpdate = null;

function isExtensionContext() {
  return typeof chrome !== "undefined" && Boolean(chrome.runtime?.sendMessage);
}

function isUserscriptMode() {
  return Boolean(globalThis.__KHORNEFLAKE_USERSCRIPT__);
}

function getLocalSettings() {
  const defaultMode = isUserscriptMode() ? "live" : "demo";
  const storageKey = isUserscriptMode() ? USERSCRIPT_STORAGE_KEY : LOCAL_STORAGE_KEY;
  try {
    const raw = localStorage.getItem(storageKey);
    const saved = raw ? JSON.parse(raw) : {};
    const rawMode = saved.dataMode || defaultMode;
    return {
      ...DEFAULT_SETTINGS,
      ...saved,
      dataMode: rawMode === "demo" ? "demo" : "live",
      modules: {
        ...DEFAULT_SETTINGS.modules,
        ...(saved.modules || {})
      }
    };
  } catch {
    return { ...DEFAULT_SETTINGS, dataMode: defaultMode };
  }
}

function saveLocalSettings(partial) {
  const storageKey = isUserscriptMode() ? USERSCRIPT_STORAGE_KEY : LOCAL_STORAGE_KEY;
  const current = getLocalSettings();
  const next = {
    ...current,
    ...partial,
    modules: {
      ...current.modules,
      ...(partial.modules || {})
    }
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // ignore storage quota issues in sandbox
  }
  return next;
}

export async function callBackground(message) {
  if (isExtensionContext()) {
    const response = await chrome.runtime.sendMessage(message);
    if (!response?.ok) {
      throw new Error(response?.error || "Unbekannter Extension-Fehler");
    }
    return response.data;
  }

  // Fallback fuer lokale Demo-Sandbox
  if (!localClient) localClient = new WareraApiClient();
  const settings = getLocalSettings();

  switch (message?.type) {
    case "GET_SETTINGS":
      return settings;
    case "SAVE_SETTINGS":
      return saveLocalSettings(message.payload || {});
    case "CLEAR_CACHE":
      localClient.clearCache();
      return { cleared: true };
    case "GET_ME":
      return localClient.getMe(message.playerKey, settings, message.displayName);
    case "GET_PLAYERS_BATCH":
      return localClient.getPlayersBatch(message.keys, settings);
    case "GET_CRAFT":
      return localClient.getCraft(settings);
    case "GET_MUSTER":
      return localClient.getMuster(message.unitKey, settings);
    case "GET_MARKET":
      return localClient.getMarket(settings);
    case "GET_BATTLE":
      return localClient.getBattle(message.battleId, settings);
    case "GET_FIGHT_COST":
      return localClient.getFightCost(message.userId, settings, Boolean(message.forceRefresh));
    case "GET_WORKFORCE_MOVES":
      return localClient.getWorkforceMoves(message.playerQuery, settings);
    case "GET_PLAYER_CONTRACTS":
      return localClient.getPlayerContracts(message.userId, settings);
    case "GET_LOOT_RADAR":
      return localClient.getLootRadar(settings);
    case "GET_LOOT_RADAR_DEEP":
      return localClient.getLootRadarBattleDeep(message.battleId, settings);
    case "GET_UPDATE_STATUS": {
      if (!isUserscriptMode()) return { updateAvailable: false };
      if (!cachedUserscriptUpdate || Date.now() - cachedUserscriptUpdate.checkedAt > 6 * 60 * 60 * 1000) {
        try {
          cachedUserscriptUpdate = await fetchLatestExtensionInfo(
            settings.apiBaseUrl,
            globalThis.__KHORNEFLAKE_VERSION__ || EXT_VERSION
          );
        } catch {
          return { updateAvailable: false };
        }
      }
      return cachedUserscriptUpdate;
    }
    default:
      throw new Error(`Unbekannter Nachrichtentyp: ${message?.type}`);
  }
}
