// Background Service Worker (Manifest V3):
// Zentraler Daten-Layer, Settings-Store und gemeinsamer Cache ueber alle WarEra-Tabs.

import { DEFAULT_SETTINGS } from "./shared/config.js";
import { WareraApiClient } from "./shared/api-client.js";
import {
  UPDATE_CHECK_INTERVAL_MS,
  fetchLatestExtensionInfo,
  isNewerVersion
} from "./shared/update-checker.js";

const api = new WareraApiClient();
let cachedUpdateInfo = null;

function getCurrentVersion() {
  try {
    return chrome.runtime.getManifest()?.version || "0.0.0";
  } catch {
    return "0.0.0";
  }
}

// Both packages ship the same files, only manifest.json differs. The URL scheme is the fallback.
function isFirefoxPackage() {
  try {
    return (
      Boolean(chrome.runtime.getManifest()?.browser_specific_settings?.gecko) ||
      chrome.runtime.getURL("").startsWith("moz-extension://")
    );
  } catch {
    return false;
  }
}

async function applyActionBadge(info) {
  try {
    if (!chrome.action?.setBadgeText) return;
    if (info?.updateAvailable) {
      await chrome.action.setBadgeText({ text: "NEW" });
      await chrome.action.setBadgeBackgroundColor({ color: "#ef4444" });
    } else {
      await chrome.action.setBadgeText({ text: "" });
    }
  } catch {
    // Ignorieren, falls Browser Action-Badge nicht unterstuetzt
  }
}

async function getUpdateStatus(settings, force = false) {
  const currentVersion = getCurrentVersion();
  const now = Date.now();

  if (!force && !cachedUpdateInfo) {
    try {
      const stored = await chrome.storage.local.get("wareraUpdateInfo");
      if (stored?.wareraUpdateInfo?.checkedAt) {
        cachedUpdateInfo = {
          ...stored.wareraUpdateInfo,
          currentVersion,
          updateAvailable: isNewerVersion(currentVersion, stored.wareraUpdateInfo.latestVersion)
        };
      }
    } catch {
      // ignore storage read error
    }
  }

  if (
    !force &&
    cachedUpdateInfo &&
    now - (cachedUpdateInfo.checkedAt || 0) < UPDATE_CHECK_INTERVAL_MS
  ) {
    await applyActionBadge(cachedUpdateInfo);
    return cachedUpdateInfo;
  }

  try {
    const info = await fetchLatestExtensionInfo(settings.apiBaseUrl, currentVersion, fetch, {
      firefox: isFirefoxPackage()
    });
    cachedUpdateInfo = info;
    await chrome.storage.local.set({ wareraUpdateInfo: info });
    await applyActionBadge(info);
    return info;
  } catch {
    return (
      cachedUpdateInfo || {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        downloadUrl: `${(settings.apiBaseUrl || "https://warera.unikhorne.dev").replace(/\/$/, "")}/extension`,
        notes: "",
        checkedAt: 0
      }
    );
  }
}

// Beim Start und nach Update/Install still auf neue Version pruefen
chrome.runtime.onInstalled?.addListener(() => {
  getSettings().then((s) => getUpdateStatus(s, true)).catch(() => {});
});
chrome.runtime.onStartup?.addListener(() => {
  getSettings().then((s) => getUpdateStatus(s, false)).catch(() => {});
});

async function getSettings() {
  const stored = await chrome.storage.local.get("wareraSettings");
  const saved = stored?.wareraSettings || {};
  const dataMode = saved.dataMode === "demo" ? "demo" : "live";
  return {
    ...DEFAULT_SETTINGS,
    ...saved,
    dataMode,
    modules: {
      ...DEFAULT_SETTINGS.modules,
      ...(saved.modules || {})
    }
  };
}

async function saveSettings(partial) {
  const current = await getSettings();
  const rawMode = partial.dataMode !== undefined ? partial.dataMode : current.dataMode;
  const next = {
    ...current,
    ...partial,
    dataMode: rawMode === "demo" ? "demo" : "live",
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

      case "GET_LOOT_RADAR_DEEP": {
        const data = await api.getLootRadarBattleDeep(message.battleId, settings);
        return { ok: true, data };
      }

      case "GET_UPDATE_STATUS": {
        const data = await getUpdateStatus(settings, Boolean(message.force));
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
