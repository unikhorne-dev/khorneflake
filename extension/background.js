// Background Service Worker (Manifest V3):
// Zentraler Daten-Layer, Settings-Store und gemeinsamer Cache ueber alle WarEra-Tabs.

import { DEFAULT_SETTINGS } from "./shared/config.js";
import { WareraApiClient } from "./shared/api-client.js";

const api = new WareraApiClient();

async function getSettings() {
  const stored = await chrome.storage.local.get("wareraSettings");
  const saved = stored?.wareraSettings || {};
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    modules: {
      ...DEFAULT_SETTINGS.modules,
      ...(saved.modules || {})
    }
  };
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = {
    ...current,
    ...partial,
    modules: {
      ...current.modules,
      ...(partial.modules || {})
    }
  };
  await chrome.storage.local.set({ wareraSettings: next });
  return next;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    const settings = await getSettings();
    switch (message?.type) {
      case "GET_SETTINGS":
        return { ok: true, data: settings };

      case "SAVE_SETTINGS": {
        const updated = await saveSettings(message.payload || {});
        return { ok: true, data: updated };
      }

      case "CLEAR_CACHE":
        api.clearCache();
        return { ok: true, data: { cleared: true } };

      case "GET_ME": {
        const data = await api.getMe(message.playerKey, settings, message.displayName);
        return { ok: true, data };
      }

      case "GET_PLAYERS_BATCH": {
        const data = await api.getPlayersBatch(message.keys, settings);
        return { ok: true, data };
      }

      case "GET_CRAFT": {
        const data = await api.getCraft(settings);
        return { ok: true, data };
      }

      case "GET_MUSTER": {
        const data = await api.getMuster(message.unitKey, settings);
        return { ok: true, data };
      }

      case "GET_MARKET": {
        const data = await api.getMarket(settings);
        return { ok: true, data };
      }

      case "GET_BATTLE": {
        const data = await api.getBattle(message.battleId, settings);
        return { ok: true, data };
      }

      case "GET_FIGHT_COST": {
        const data = await api.getFightCost(message.userId, settings, Boolean(message.forceRefresh));
        return { ok: true, data };
      }

      case "GET_WORKFORCE_MOVES": {
        const data = await api.getWorkforceMoves(message.playerQuery, settings);
        return { ok: true, data };
      }

      case "GET_PLAYER_CONTRACTS": {
        const data = await api.getPlayerContracts(message.userId, settings);
        return { ok: true, data };
      }

      case "GET_LOOT_RADAR": {
        const data = await api.getLootRadar(settings);
        return { ok: true, data };
      }

      default:
        return { ok: false, error: `Unbekannter Nachrichtentyp: ${message?.type}` };
    }
  })()
    .then(sendResponse)
    .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));

  return true; // Async response offen halten
});
