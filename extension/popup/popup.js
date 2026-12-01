// Popup-Steuerung: Rollen-Presets, Modul-Toggles, Debug-Modus und Cache-Reset.

import { ROLE_PRESETS } from "../shared/config.js";

const MODULE_KEYS = [
  "meDrawer",
  "playerOverlay",
  "hoverCards",
  "craftOverlay",
  "marketOverlay",
  "scrapOverlay",
  "workforceOverlay",
  "musterOverlay",
  "battleOverlay",
  "lootRadarOverlay"
];

function setStatus(text, isError = false) {
  const el = document.getElementById("status");
  if (!el) return;
  el.textContent = text;
  el.style.color = isError ? "#fca5a5" : "#6ee7b7";
}

async function send(message) {
  const res = await chrome.runtime.sendMessage(message);
  if (!res?.ok) throw new Error(res?.error || "Fehler");
  return res.data;
}

function applyModulesToUi(modules) {
  for (const key of MODULE_KEYS) {
    const box = document.getElementById(`mod-${key}`);
    if (box) box.checked = Boolean(modules?.[key]);
  }
}

async function init() {
  try {
    const settings = await send({ type: "GET_SETTINGS" });
    document.getElementById("playerName").value = settings.playerName || "";
    document.getElementById("dataMode").value = settings.dataMode || "hybrid";
    document.getElementById("debugMode").checked = Boolean(settings.debugMode);
    applyModulesToUi(settings.modules);
  } catch (err) {
    setStatus(`Ladefehler: ${err.message}`, true);
  }
}

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const presetKey = btn.getAttribute("data-preset");
    const preset = ROLE_PRESETS[presetKey];
    if (!preset) return;
    applyModulesToUi(preset.modules);
    setStatus(`Preset "${preset.label}" ausgewaehlt (noch speichern).`);
  });
});

document.getElementById("saveBtn")?.addEventListener("click", async () => {
  const modules = {};
  for (const key of MODULE_KEYS) {
    modules[key] = Boolean(document.getElementById(`mod-${key}`)?.checked);
  }
  const payload = {
    playerName: document.getElementById("playerName").value.trim() || "Unikhorne",
    dataMode: document.getElementById("dataMode").value,
    debugMode: Boolean(document.getElementById("debugMode")?.checked),
    modules
  };
  try {
    await send({ type: "SAVE_SETTINGS", payload });
    setStatus("Einstellungen gespeichert.");
  } catch (err) {
    setStatus(`Fehler: ${err.message}`, true);
  }
});

document.getElementById("clearCacheBtn")?.addEventListener("click", async () => {
  try {
    await send({ type: "CLEAR_CACHE" });
    setStatus("Cache geleert.");
  } catch (err) {
    setStatus(`Fehler: ${err.message}`, true);
  }
});

init();
