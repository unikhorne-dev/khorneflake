// Zentrale URL- und DOM-Erkennungsregeln fuer app.warera.io (Next.js + Vanilla Extract)
// sowie die lokale Demo-Sandbox.
// Alle spielseitigen Selektoren leben genau hier.

export const ROUTE_PATTERNS = {
  // Inventory-Subtab oeffnet das Craft-Modal ("Herstellen")
  inventory: [
    /^\/user\/([^/?#]+)\/inventory(?:\/|$)/i
  ],
  profile: [
    /^\/(?:user|player|profile)\/([^/?#]+)(?:\/(?:account|skills|missions))?\/?$/i
  ],
  unit: [
    /^\/(?:mu|unit|military-unit)\/([^/?#]+)(?:\/|$)/i
  ],
  battle: [
    /^\/(?:battle|war|front|fight)\/([^/?#]+)(?:\/|$)/i
  ],
  battlesList: [
    /^\/(?:battles|auctions|contracts|mercenary)(?:\/|$)/i
  ],
  craft: [
    /^\/(?:craft|crafting|companies|company|production)(?:\/|$)/i
  ],
  market: [
    /^\/(?:market|exchange|trade|cases)(?:\/|$)/i
  ]
};

export const DOM_SELECTORS = {
  // Gemeinsamer Scroll-Container des rechten Hauptpanels auf app.warera.io
  panelScrollContainer: 'div[style*="padding-top: calc(56px + var(--app-safe-top"]',

  // Ankerpunkt fuer die Profil-Info-Leiste auf /user/<id>
  profileHeaderAnchor: [
    "[data-warera-profile-header]",
    'div[style*="min-height: 200px"][style*="padding-top: 32px"]',
    'img[alt="Header"]',
    'div[style*="padding-top: calc(56px + var(--app-safe-top"]',
    "main header",
    "h1"
  ],

  // Ankerpunkt fuer die Muster-Summary-Bar auf /mu/<id>
  unitHeaderAnchor: [
    "[data-warera-unit-header]",
    'div[style*="min-height: 200px"][style*="padding-top: 32px"]',
    'img[alt="Header"]',
    'div[style*="padding-top: calc(56px + var(--app-safe-top"]',
    "main header",
    "h1"
  ],

  // Ankerpunkt fuer die Battle-Payout-Leiste auf /battle/<id>
  // Bewusst zuerst a[href^="/region/"] (eindeutig im Battle-Header), nicht generisches padding-top: 0px
  battleHeaderAnchor: [
    "[data-warera-battle-header]",
    'a[href^="/region/"]',
    'a[href^="/battle/"][href*="round="]',
    "main header",
    "h1"
  ],

  // Links auf Spieler (fuer Hover-Cards ueberall im Spiel)
  playerLinks: 'a[href^="/user/"], a[href*="#/user/"], a[href*="/player/"], a[href*="/profile/"], [data-player-key]',

  // Elemente auf Craft-/Companies-/Inventory-Seiten
  craftItemCards: '[data-craft-item], [data-item-key], [data-recipe-key], img[src*="/images/itemsv2/"][alt]',
  craftDialog: 'div[role="dialog"]',

  // Elemente auf Markt-Seiten (Angebote, Cases)
  marketItemRows: '[data-market-item], [data-case-key], [data-listing-item], img[src*="/images/itemsv2/"][alt]',

  // Erkennung des aktuell eingeloggten Spielers in Top-Bar / Bottom-Bar von app.warera.io
  loggedInInventoryLink: 'a[href^="/user/"][href$="/inventory"]',
  loggedInAvatarImg: 'img[alt$=" avatar"]',
  loggedInPlayerFallback: "[data-current-player]"
};

const USER_SUBROUTE_RE = /^\/user\/[^/?#]+\/(?:inventory|account|skills|missions)(?:\/|$)/i;

/**
 * Erkennt den aktuellen Routentyp anhand von pathname (oder Hash-Route).
 * @param {string} pathname
 * @param {string} [hash]
 * @returns {{ type: 'profile'|'inventory'|'unit'|'battle'|'craft'|'market'|'other', key: string|null }}
 */
export function matchRoute(pathname, hash = "") {
  const effectivePath = hash && hash.startsWith("#/") ? hash.slice(1) : pathname || "/";

  for (const regex of ROUTE_PATTERNS.inventory) {
    const m = effectivePath.match(regex);
    if (m) return { type: "inventory", key: decodeURIComponent(m[1]) };
  }

  for (const regex of ROUTE_PATTERNS.profile) {
    const m = effectivePath.match(regex);
    if (m) return { type: "profile", key: decodeURIComponent(m[1]) };
  }

  for (const regex of ROUTE_PATTERNS.unit) {
    const m = effectivePath.match(regex);
    if (m) return { type: "unit", key: decodeURIComponent(m[1]) };
  }

  for (const regex of ROUTE_PATTERNS.battle) {
    const m = effectivePath.match(regex);
    if (m) return { type: "battle", key: decodeURIComponent(m[1]) };
  }

  for (const regex of ROUTE_PATTERNS.battlesList) {
    if (regex.test(effectivePath)) return { type: "battlesList", key: null };
  }

  for (const regex of ROUTE_PATTERNS.craft) {
    if (regex.test(effectivePath)) return { type: "craft", key: null };
  }

  for (const regex of ROUTE_PATTERNS.market) {
    if (regex.test(effectivePath)) return { type: "market", key: null };
  }

  return { type: "other", key: null };
}

/**
 * Extrahiert einen Spieler-Key (ID oder Name) aus einem Link-Element.
 * Ignoriert Navigations-Sublinks wie /user/<id>/inventory, damit die Bottom-Bar keine Hover-Card ausloest.
 * @param {Element} el
 * @returns {string|null}
 */
export function extractPlayerKeyFromElement(el) {
  if (!el) return null;
  const direct = el.getAttribute?.("data-player-key");
  if (direct) return direct.trim();

  const href = el.getAttribute?.("href") || el.getAttribute?.("data-href") || "";
  const cleanHref = href.startsWith("#/") ? href.slice(1) : href;
  if (!cleanHref || USER_SUBROUTE_RE.test(cleanHref)) return null;

  const m = cleanHref.match(/^\/(?:user|player|profile)\/([^/?#]+)\/?$/i);
  if (m) return decodeURIComponent(m[1]);
  return null;
}

/**
 * Liest auf app.warera.io die eigene userId und den Spielernamen aus Top-/Bottom-Bar.
 * @param {Document} doc
 * @returns {{ id: string|null, name: string|null }}
 */
export function detectCurrentPlayerFromDom(doc) {
  let id = null;
  let name = null;

  const invLink = doc.querySelector(DOM_SELECTORS.loggedInInventoryLink);
  if (invLink) {
    const href = invLink.getAttribute("href") || "";
    const m = href.match(/^\/user\/([^/?#]+)\/inventory/i);
    if (m) id = decodeURIComponent(m[1]);
  }

  const avatars = doc.querySelectorAll ? [...doc.querySelectorAll(DOM_SELECTORS.loggedInAvatarImg)] : [doc.querySelector(DOM_SELECTORS.loggedInAvatarImg)].filter(Boolean);
  const avatar = avatars.find((el) => !el.closest?.('div[role="dialog"]')) || avatars[0] || null;
  if (avatar) {
    const alt = avatar.getAttribute("alt") || "";
    const stripped = alt.replace(/\s+avatar$/i, "").trim();
    if (stripped) name = stripped;
  }

  if (!name) {
    const fallback = doc.querySelector(DOM_SELECTORS.loggedInPlayerFallback);
    const attr = fallback?.getAttribute?.("data-current-player");
    if (attr && attr.trim()) name = attr.trim();
  }

  return { id, name };
}

/**
 * Sucht das erste passende DOM-Element aus einer priorisierten Selektorliste.
 * Bei <img> oder <a> als Treffer wird bei Bedarf der passende Eltern-Container gewaehlt.
 * @param {ParentNode} root
 * @param {string[]} selectors
 * @returns {Element|null}
 */
export function findFirstAnchor(root, selectors) {
  for (const sel of selectors) {
    const found = root.querySelector(sel);
    if (!found) continue;
    // Wenn ein Banner-Bild oder Region-Link gematcht wurde, lieber dessen naechsten Block-Container nehmen
    if (found.tagName === "IMG" || found.tagName === "A") {
      return found.parentElement || found;
    }
    return found;
  }
  return null;
}

// Saison-Skins: WarEra baut Skin-Bilder als /images/skinsv2/<key>.webp oder
// /skin-studio/skinsv2/<key>.png, das alt-Attribut ist der Skin-Schluessel (z. B. "rudolphHelmet").
export const SKIN_SRC_RE = /(?:\/skin-studio\/|\/skinsv2\/|\/images\/skins\/|\/skins\/)/i;
export const SKIN_IMG_SELECTOR = 'img[src*="/skinsv2/"], img[src*="/skin-studio/"], img[src*="/images/skins/"]';

// Skin-Slots wie in WarEras Item-Definitionen (skinSlot): Waffen-Codes und Ruestungsteile.
const SKIN_SLOTS = ["helmet", "chest", "pants", "gloves", "boots", "knife", "gun", "rifle", "sniper", "tank", "jet"];

/**
 * True, wenn die Bildquelle ein Saison-Skin ist.
 * @param {string} src
 */
export function isSkinSrc(src) {
  return SKIN_SRC_RE.test(String(src || ""));
}

/**
 * Slot eines Skins aus seinem Schluessel ("rudolphHelmet" -> "helmet", "rudolphTank" -> "tank").
 * Schluessel ohne Slot am Ende ("pumpkinHead") liefern null.
 * @param {string} key
 * @returns {string|null}
 */
export function skinSlotFromKey(key) {
  const k = String(key || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  return SKIN_SLOTS.find((slot) => k.endsWith(slot)) || null;
}

/**
 * Normalisiert einen Item-Namen oder itemsv2-Code (z.B. "Heavy Ammo" -> "heavy_ammo", "case2" -> "case2").
 * @param {string} text
 * @returns {string}
 */
export function normalizeItemKey(text) {
  return String(text || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
