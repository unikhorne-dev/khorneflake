// Popup-Steuerung: Rollen-Presets, Modul-Toggles, Debug-Modus und Cache-Reset.

import { ROLE_PRESETS } from "../shared/config.js";
import { setActiveLang, tr } from "../shared/i18n.js";

export const POPUP_STRINGS = {
  langLabel: ["Sprache / Language", "Language / Sprache"],
  langAuto: ["Auto (Systemsprache)", "Auto (System language)"],
  playerLabel: ["Eigener Spielername (Fallback für /me)", "Player name (fallback for /me)"],
  modeLabel: ["Datenmodus", "Data mode"],
  modeDemo: ["Demo-Daten (Vorführung)", "Demo data (preview)"],
  modeLive: ["Live-API", "Live API"],
  presetsTitle: ["Rollen-Presets", "Role presets"],
  presetAll: ["Alle", "All"],
  presetSoldier: ["Soldat", "Soldier"],
  presetTrader: ["Händler", "Trader"],
  presetPolitician: ["Politik", "Politics"],
  modulesTitle: ["Overlay-Module", "Overlay modules"],
  modMe: ["/me Slide-Over-Drawer (Alt+W)", "/me Slide-over drawer (Alt+W)"],
  modPlayer: ["Spielerprofil-Leiste", "Player profile bar"],
  modHover: ["Spieler-Hover-Cards", "Player hover cards"],
  modCraft: ["Craft-Margen Inline", "Craft margins inline"],
  modMarket: ["Markt & Case-Valuation", "Market & Case valuation"],
  modScrap: ["Schrottwert in BTC (Gear)", "Scrap floor in BTC (Gear)"],
  modWorkforce: ["Workforce-Umverteilung", "Workforce redistribution"],
  modMuster: ["MU-Muster Header", "MU Muster header"],
  modBattle: ["Battle: Payout, DMG & +/- pro Hit", "Battle: Payout, DMG & +/- per hit"],
  modLoot: ["Loot-Radar in Kampf-Übersicht", "Loot Radar in Battles list"],
  debugLabel: ["Debug-Pill (Route & Modus anzeigen)", "Debug pill (show route & mode)"],
  saveBtn: ["Speichern", "Save"],
  clearBtn: ["Cache leeren", "Clear cache"]
};

function applyPopupLanguage(langSetting) {
  const lang = setActiveLang(langSetting);
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const entry = POPUP_STRINGS[el.getAttribute("data-i18n")];
    if (entry) {
      el.textContent = lang === "de" ? entry[0] : entry[1];
    }
  });
}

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
    const versionEl = document.getElementById("extVersion");
    const ver = chrome.runtime.getManifest?.()?.version;
    if (versionEl && ver) versionEl.textContent = `v${ver}`;

    const settings = await send({ type: "GET_SETTINGS" });
    document.getElementById("language").value = settings.language || "auto";
    applyPopupLanguage(settings.language || "auto");
    document.getElementById("playerName").value = settings.playerName || "";
    document.getElementById("dataMode").value = settings.dataMode === "demo" ? "demo" : "live";
    document.getElementById("debugMode").checked = Boolean(settings.debugMode);
    applyModulesToUi(settings.modules);

    // Update-Status asynchron pruefen (blockiert das Popup nicht)
    send({ type: "GET_UPDATE_STATUS" })
      .then((upd) => {
        if (!upd?.updateAvailable) return;
        const banner = document.getElementById("updateBanner");
        const title = document.getElementById("updateTitle");
        const notes = document.getElementById("updateNotes");
        const link = document.getElementById("updateLink");
        if (title) {
          title.textContent = tr(
            `Update v${upd.latestVersion} verfügbar`,
            `Update v${upd.latestVersion} available`,
            `التحديث v${upd.latestVersion} متاح`
          );
        }
        if (notes) {
          notes.textContent =
            upd.notes ||
            tr(
              "Neue Version auf warera.unikhorne.dev bereit.",
              "New release ready on warera.unikhorne.dev.",
              "إصدار جديد متاح على warera.unikhorne.dev."
            );
        }
        if (link && upd.downloadUrl) link.href = upd.downloadUrl;
        if (banner) banner.hidden = false;
      })
      .catch(() => {});
  } catch (err) {
    setStatus(`${tr("Ladefehler", "Load error", "خطأ في التحميل")}: ${err.message}`, true);
  }
}

document.getElementById("language")?.addEventListener("change", (ev) => {
  applyPopupLanguage(ev.target.value);
});

document.querySelectorAll("[data-preset]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const presetKey = btn.getAttribute("data-preset");
    const preset = ROLE_PRESETS[presetKey];
    if (!preset) return;
    applyModulesToUi(preset.modules);
    setStatus(
      tr(
        `Preset "${preset.label}" ausgewählt (noch speichern).`,
        `Preset "${preset.label}" selected (click Save).`,
        `تم اختيار "${preset.label}" (اضغط حفظ).`
      )
    );
  });
});

document.getElementById("saveBtn")?.addEventListener("click", async () => {
  const modules = {};
  for (const key of MODULE_KEYS) {
    modules[key] = Boolean(document.getElementById(`mod-${key}`)?.checked);
  }
  const payload = {
    language: document.getElementById("language")?.value || "auto",
    playerName: document.getElementById("playerName").value.trim(),
    dataMode: document.getElementById("dataMode").value,
    debugMode: Boolean(document.getElementById("debugMode")?.checked),
    modules
  };
  try {
    await send({ type: "SAVE_SETTINGS", payload });
    applyPopupLanguage(payload.language);
    setStatus(tr("Einstellungen gespeichert.", "Settings saved.", "تم حفظ الإعدادات."));
  } catch (err) {
    setStatus(`${tr("Fehler", "Error", "خطأ")}: ${err.message}`, true);
  }
});

document.getElementById("clearCacheBtn")?.addEventListener("click", async () => {
  try {
    await send({ type: "CLEAR_CACHE" });
    setStatus(tr("Cache geleert.", "Cache cleared.", "تم مسح الذاكرة المؤقتة."));
  } catch (err) {
    setStatus(`${tr("Fehler", "Error", "خطأ")}: ${err.message}`, true);
  }
});

if (typeof document !== "undefined" && document.getElementById("saveBtn")) {
  init();
}
