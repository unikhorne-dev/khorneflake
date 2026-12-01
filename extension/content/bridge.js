// Kommunikationsbruecke zwischen Overlay-UI und Daten-Layer.
// In der Browser-Extension geht alles ueber chrome.runtime.sendMessage (Background Service Worker).
// In der lokalen Demo-Sandbox (ohne Extension-Kontext) wird direkt der WareraApiClient genutzt.

import { DEFAULT_SETTINGS } from "../shared/config.js";
import { WareraApiClient } from "../shared/api-client.js";

const LOCAL_STORAGE_KEY = "warera_overlay_demo_settings";
let localClient = null;

function isExtensionContext() {
  return typeof chrome !== "undefined" && Boolean(chrome.runtime?.sendMessage);
}

function getLocalSettings() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    const saved = raw ? JSON.parse(raw) : {};
    return {
      ...DEFAULT_SETTINGS,
      dataMode: "demo",
      ...saved,
      modules: {
        ...DEFAULT_SETTINGS.modules,
        ...(saved.modules || {})
      }
    };
  } catch {
    return { ...DEFAULT_SETTINGS, dataMode: "demo" };
  }
}

function saveLocalSettings(partial) {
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
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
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
    default:
      throw new Error(`Unbekannter Nachrichtentyp: ${message?.type}`);
  }
}
