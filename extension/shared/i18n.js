// Leichtgewichtiges DE/EN/AR i18n-Modul für Khorneflake (Extension + Userscript).
// Standard: "auto" (liest Browser-/Systemsprache: de* -> Deutsch, ar* -> Arabisch, sonst Englisch).

export const SUPPORTED_LANGS = ["de", "en", "ar"];

let activeLang = "en";

export function detectBrowserLang(navLang = "") {
  const raw =
    navLang ||
    (typeof chrome !== "undefined" && typeof chrome.i18n?.getUILanguage === "function"
      ? chrome.i18n.getUILanguage()
      : "") ||
    (typeof navigator !== "undefined" ? navigator.language || navigator.languages?.[0] || "" : "");
  const lower = String(raw).toLowerCase();
  if (lower.startsWith("de")) return "de";
  if (lower.startsWith("ar")) return "ar";
  return "en";
}

export function resolveLang(settingValue = "auto", navLang = "") {
  if (SUPPORTED_LANGS.includes(settingValue)) return settingValue;
  return detectBrowserLang(navLang);
}

export function resolveApiLang(settingValue = "auto", navLang = "") {
  // warera.unikhorne.dev /api/me liefert DE und EN; AR nutzt EN als API-Sprache.
  return resolveLang(settingValue, navLang) === "de" ? "de" : "en";
}

export function isRtlLang(lang = activeLang) {
  return lang === "ar";
}

export function nextCycleLang(current = activeLang) {
  const idx = SUPPORTED_LANGS.indexOf(current);
  return SUPPORTED_LANGS[(idx + 1) % SUPPORTED_LANGS.length];
}

export function setActiveLang(settingValue = "auto", navLang = "") {
  activeLang = resolveLang(settingValue, navLang);
  return activeLang;
}

export function getActiveLang() {
  return activeLang;
}

/**
 * Gibt je nach aktiver Sprache den deutschen, englischen oder arabischen Text zurück.
 */
export function tr(deText, enText, arText = null) {
  if (activeLang === "de") return deText;
  if (activeLang === "ar") return arText != null ? arText : enText;
  return enText;
}
