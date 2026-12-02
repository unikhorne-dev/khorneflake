// Leichtgewichtiges DE/EN i18n-Modul fuer Khorneflake (Extension + Safari Userscript).
// Standard: "auto" (liest Browser-/Systemsprache: de* -> Deutsch, sonst Englisch).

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
  if (settingValue === "de" || settingValue === "en") return settingValue;
  return detectBrowserLang(navLang);
}

export function setActiveLang(settingValue = "auto", navLang = "") {
  activeLang = resolveLang(settingValue, navLang);
  return activeLang;
}

export function getActiveLang() {
  return activeLang;
}

/**
 * Gibt je nach aktiver Sprache den deutschen oder englischen Text zurueck.
 */
export function tr(deText, enText) {
  return activeLang === "de" ? deText : enText;
}
