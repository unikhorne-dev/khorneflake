// Leichtgewichtiges DE/EN i18n-Modul für Khorneflake (Extension + Userscript).
// Standard: "auto" (liest Browser-/Systemsprache: de* -> Deutsch, sonst Englisch).

export const SUPPORTED_LANGS = ["de", "en"];

let activeLang = "en";

export function detectBrowserLang(navLang = "") {
  const raw =
    navLang ||
    (typeof chrome !== "undefined" && typeof chrome.i18n?.getUILanguage === "function"
      ? chrome.i18n.getUILanguage()
      : "") ||
    (typeof navigator !== "undefined" ? navigator.language || navigator.languages?.[0] || "" : "");
  return String(raw).toLowerCase().startsWith("de") ? "de" : "en";
}

export function resolveLang(settingValue = "auto", navLang = "") {
  if (SUPPORTED_LANGS.includes(settingValue)) return settingValue;
  return detectBrowserLang(navLang);
}

export function resolveApiLang(settingValue = "auto", navLang = "") {
  return resolveLang(settingValue, navLang) === "de" ? "de" : "en";
}

export function nextCycleLang(current = activeLang) {
  return current === "de" ? "en" : "de";
}

export function setActiveLang(settingValue = "auto", navLang = "") {
  activeLang = resolveLang(settingValue, navLang);
  return activeLang;
}

export function getActiveLang() {
  return activeLang;
}

/**
 * Gibt je nach aktiver Sprache den deutschen oder englischen Text zurück.
 */
export function tr(deText, enText) {
  return activeLang === "de" ? deText : enText;
}
