// Modul 3: Craft-Overlay
// - Im Craft-Modal (div[role="dialog"] auf /user/<id>/inventory):
//   1) Reagiert live auf das aktuell selektierte Item (Klick auf ein Item-Icon -> Gezielt)
//      oder "?" (Random Craft) sowie auf Seltenheitswechsel.
//   2) Eine klare Summary-Leiste fuer genau diese Auswahl (Kosten, EV, Marge, Schrottwert).
//   3) Ultrakompaktes Prozent-Micro-Badge (+4% / -22%) unter jedem 56px-Item-Icon.
// - Auf normalen Inventar-Karten (ausserhalb div[role="dialog"]) bewusst NICHT aktiv.

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, pruneDisconnected } from "../styles.js";
import {
  DOM_SELECTORS,
  SKIN_IMG_SELECTOR,
  isSkinSrc,
  normalizeItemKey,
  skinSlotFromKey
} from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

const RARITIES = ["mythic", "legendary", "epic", "rare", "uncommon", "common"];
const TIER_TO_RARITY = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];
const WEAPON_BY_RARITY = {
  common: "knife",
  uncommon: "gun",
  rare: "rifle",
  epic: "sniper",
  legendary: "tank",
  mythic: "jet"
};
const ARMOR_SLOTS = ["helmet", "chest", "pants", "gloves", "boots"];
// Item-Icons im Craft-Dialog: Standardbilder (alt = Item-Code) und Saison-Skins (alt = Skin-Schluessel).
const DIALOG_ITEM_IMG_SELECTOR = `img[src*="/images/itemsv2/"][alt], ${SKIN_IMG_SELECTOR}`;

/**
 * Item-Codes, die WarEras Craft-Dialog fuer eine Seltenheit zeigt: die Waffe der Stufe
 * und die fuenf Ruestungsteile ("legendary" -> tank, helmet5, chest5, pants5, gloves5, boots5).
 * Exportiert fuer direkte Unit-Tests.
 */
export function expectedCraftCodes(rarity) {
  const tier = TIER_TO_RARITY.indexOf(normalizeItemKey(rarity)) + 1;
  if (!tier) return [];
  return [WEAPON_BY_RARITY[TIER_TO_RARITY[tier - 1]], ...ARMOR_SLOTS.map((slot) => `${slot}${tier}`)];
}

/**
 * Ordnet die Icons des Craft-Dialogs ihren Item-Codes zu, auch wenn das Spiel einen Saison-Skin zeigt.
 * icons: [{ alt, src }] in Dialog-Reihenfolge. Ein Skin bekommt seinen Code ueber den Slot am Ende
 * des Schluessels ("rudolphHelmet" -> helmet<Stufe>). Bleibt genau ein Skin ohne Slot ("pumpkinHead")
 * und fehlt genau ein Code der Stufe, gehoert er zu diesem Code. Sonst bleibt er null.
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveCraftDialogCodes(icons, rarity) {
  const expected = expectedCraftCodes(rarity);
  const tier = TIER_TO_RARITY.indexOf(normalizeItemKey(rarity)) + 1;
  const codes = (icons || []).map(({ alt, src }) => {
    if (!isSkinSrc(src)) return normalizeItemKey(alt) || null;
    const slot = skinSlotFromKey(alt);
    if (!slot || !tier) return null;
    return ARMOR_SLOTS.includes(slot) ? `${slot}${tier}` : slot;
  });
  const open = codes.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
  const missing = expected.filter((code) => !codes.includes(code));
  if (open.length === 1 && missing.length === 1 && isSkinSrc(icons[open[0]].src)) {
    codes[open[0]] = missing[0];
  }
  return codes;
}

/**
 * Formatiert eine Craft-Item-Analyse fuer die Badge-Anzeige (inkl. Random vs. Gezielt).
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatCraftSummary(item) {
  if (!item) return null;
  const margin = Number(item.margin);
  const marginPct = Number(item.margin_pct);
  const positive = margin >= 0;
  const sign = positive ? "+" : "";

  const hasRandom = item.random_margin != null && item.random_margin_pct != null;
  const rndMargin = hasRandom ? Number(item.random_margin) : null;
  const rndPct = hasRandom ? Number(item.random_margin_pct) : null;
  const rndPos = hasRandom ? rndMargin >= 0 : false;
  const rndSign = rndPos ? "+" : "";

  return {
    positive,
    marginText: `${sign}${margin.toFixed(1)} (${sign}${marginPct.toFixed(1)}%)`,
    shortPct: `${sign}${Math.round(marginPct)}%`,
    randomPositive: rndPos,
    randomShortPct: hasRandom ? `R ${rndSign}${Math.round(rndPct)}%` : null,
    targetedShortPct: `G ${sign}${Math.round(marginPct)}%`,
    randomDetail: hasRandom
      ? `Random: ${rndSign}${rndMargin.toFixed(1)} (${rndSign}${rndPct.toFixed(1)}%) bei Kosten ${Number(item.random_cost || 0).toFixed(1)}`
      : null,
    costVsPrice: `Kosten ${Number(item.craft_cost).toFixed(1)} → EV ${Number(item.market_price).toFixed(1)}`,
    trendText:
      item.trend_7d_pct != null
        ? `7d ${Number(item.trend_7d_pct) >= 0 ? "+" : ""}${Number(item.trend_7d_pct).toFixed(1)}%`
        : ""
  };
}

function buildCraftItemLookup(itemsMap) {
  const byNorm = new Map();
  for (const [k, item] of Object.entries(itemsMap || {})) {
    byNorm.set(normalizeItemKey(k), item);
    if (item?.name) byNorm.set(normalizeItemKey(item.name), item);
  }
  return byNorm;
}

/**
 * Waehlt fuer den Craft-Dialog den passenden Datensatz (Random vs. gezielt gewaehltes Item).
 * Exportiert fuer direkte Unit-Tests.
 */
export function resolveCraftSelection(craftData, rarity, selectedCode) {
  const rKey = normalizeItemKey(rarity);
  const floorEntry = craftData?.floors?.[rKey] || null;
  if (selectedCode) {
    const cKey = normalizeItemKey(selectedCode);
    const item = craftData?.items?.[cKey] || null;
    if (item) {
      return {
        mode: "targeted",
        title: `${(rKey || "").toUpperCase()} · GEZIELT: ${(item.name || selectedCode).toUpperCase()}`,
        item,
        floorEntry: craftData?.floors?.[cKey] || floorEntry
      };
    }
  }
  const rarityItem = craftData?.items?.[rKey] || null;
  return {
    mode: "random",
    title: `${(rarityItem?.name || rKey || "CRAFT").toUpperCase()} · RANDOM`,
    item: rarityItem,
    floorEntry
  };
}

export class CraftOverlayModule {
  constructor() {
    /** @type {HTMLElement[]} */
    this.mountedHosts = [];
    this.dialogSummaryHost = null;
    this.dialogSummaryBar = null;
    this.boundDialog = null;
    this.selectedCode = null;
    this.lastRarity = null;
    this.lastCraftData = null;
  }

  clear() {
    for (const h of this.mountedHosts) h.remove();
    this.mountedHosts = [];
    if (this.dialogSummaryHost) {
      this.dialogSummaryHost.remove();
      this.dialogSummaryHost = null;
      this.dialogSummaryBar = null;
    }
    this.boundDialog = null;
    this.selectedCode = null;
    this.lastRarity = null;
    document
      .querySelectorAll("[data-warera-craft-enhanced]")
      .forEach((el) => el.removeAttribute("data-warera-craft-enhanced"));
  }

  _isCraftDialog(dialog) {
    if (!dialog) return false;
    const textLower = (dialog.textContent || "").toLowerCase();
    // Andere Dialoge (Mitarbeiter-Training, Belegschaft, etc.) explizit ausschliessen
    if (
      textLower.includes("trainieren") ||
      textLower.includes("meine belegschaft") ||
      textLower.includes("my workforce") ||
      textLower.includes("wähle eine karte") ||
      textLower.includes("pick one")
    ) {
      return false;
    }
    const hasCraftKeyword = textLower.includes("herstellen") || textLower.includes("craft");
    const hasItems = Boolean(dialog.querySelector(DIALOG_ITEM_IMG_SELECTOR));
    return hasCraftKeyword && hasItems;
  }

  _detectDialogRarity(dialog) {
    if (!dialog) return null;
    // 1) Zuverlaessigste Quelle: Tier-Ziffer der angezeigten Ruestungs-Icons (z.B. chest5/boots5 -> legendary)
    //    oder die Waffe der Stufe (tank -> legendary). Skins tragen keine Stufe und zaehlen hier nicht.
    const imgs = dialog.querySelectorAll('img[src*="/images/itemsv2/"][alt]');
    for (const img of imgs) {
      const code = normalizeItemKey(img.getAttribute("alt") || "");
      const m = code.match(/^(?:helmet|chest|pants|gloves|boots)([1-6])$/);
      if (m) return TIER_TO_RARITY[Number(m[1]) - 1];
      const weaponRarity = Object.keys(WEAPON_BY_RARITY).find((r) => WEAPON_BY_RARITY[r] === code);
      if (weaponRarity) return weaponRarity;
    }
    // 2) Fallback: Alleinstehende Ueberschrift (z.B. "Legendary") ueber den Item-Kacheln.
    //    Die Reiter oben tragen dieselben Namen fuer alle Stufen. Es zaehlt deshalb der Text,
    //    der den Kacheln im DOM am naechsten sitzt (WarEra: Ueberschrift und Liste im selben Block).
    const anchor = this._itemListAnchor(dialog);
    let best = null;
    let bestDistance = Infinity;
    const headings = dialog.querySelectorAll("h1, h2, h3, h4, p, div, span");
    for (const el of headings) {
      if (el.children.length > 0) continue;
      const t = (el.textContent || "").trim().toLowerCase();
      if (!RARITIES.includes(t) || el.closest("button")) continue;
      if (!anchor) return t;
      let distance = 0;
      let node = el;
      while (node && node !== dialog && !node.contains?.(anchor)) {
        node = node.parentElement;
        distance += 1;
      }
      if (distance < bestDistance) {
        best = t;
        bestDistance = distance;
      }
    }
    if (best) return best;
    const textLower = (dialog.textContent || "").toLowerCase();
    return RARITIES.find((r) => textLower.includes(r)) || null;
  }

  /**
   * Ein Element aus der Item-Liste der gewaehlten Stufe. Die Reiter oben tragen eigene Icons
   * (Schrott, Stahl) unter /images/itemsv2/, deshalb zaehlen nur die "?"-Kachel, Skins und Ausruestung.
   */
  _itemListAnchor(dialog) {
    if (typeof dialog.querySelectorAll !== "function") return null;
    const tile = this._findRandomTile(dialog);
    if (tile) return tile;
    for (const img of dialog.querySelectorAll(DIALOG_ITEM_IMG_SELECTOR)) {
      const code = normalizeItemKey(img.getAttribute("alt") || "");
      if (isSkinSrc(img.getAttribute("src") || "")) return img;
      if (/^(?:helmet|chest|pants|gloves|boots)[1-6]$/.test(code)) return img;
      if (Object.values(WEAPON_BY_RARITY).includes(code)) return img;
    }
    return null;
  }

  _bindDialogSelectionListener(dialog) {
    if (!dialog || this.boundDialog === dialog) return;
    this.boundDialog = dialog;

    dialog.addEventListener("click", (ev) => {
      const target = ev.target;
      if (!target || target.closest?.("[data-warera-overlay-id]")) return;

      // 1) Klick auf eine Item-Kachel (Standardbild oder Saison-Skin) -> gezieltes Craften dieses Items
      const img =
        target.tagName === "IMG"
          ? target
          : target.closest?.("button, div")?.querySelector?.(DIALOG_ITEM_IMG_SELECTOR);
      if (img) {
        const code = this._dialogItemCodes(dialog).get(img);
        if (code) {
          this.selectedCode = code;
          this._renderOrUpdateDialogSummary(dialog, this.lastCraftData);
          return;
        }
      }

      // 2) Klick auf "?"-Kachel -> Random Craft
      const cellText = (target.closest?.("button, div")?.textContent || "").trim();
      if (cellText === "?" || /craft random/i.test(cellText)) {
        this.selectedCode = null;
        this._renderOrUpdateDialogSummary(dialog, this.lastCraftData);
      }
    });
  }

  /** Map Icon -> Item-Code fuer alle Item-Icons des Dialogs (Skins eingeschlossen). */
  _dialogItemCodes(dialog) {
    const imgs = [...dialog.querySelectorAll(DIALOG_ITEM_IMG_SELECTOR)];
    const codes = resolveCraftDialogCodes(
      imgs.map((img) => ({ alt: img.getAttribute("alt") || "", src: img.getAttribute("src") || "" })),
      this._detectDialogRarity(dialog)
    );
    const byImg = new Map();
    imgs.forEach((img, i) => {
      if (codes[i]) byImg.set(img, codes[i]);
    });
    return byImg;
  }

  /**
   * Die "?"-Kachel (Random Craft): ein Element ohne Bild, dessen einziger Text "?" ist.
   * WarEra rendert sie als RandomItemOption neben den Item-Kacheln.
   */
  _findRandomTile(dialog) {
    for (const el of dialog.querySelectorAll("div, span, p")) {
      if (el.children.length > 0 || (el.textContent || "").trim() !== "?") continue;
      const tile = el.parentElement;
      if (!tile || tile.querySelector?.("img")) continue;
      return tile;
    }
    return null;
  }

  _mountDialogBadge(card, key, summary, tooltipParts, { below = false } = {}) {
    const { host, shadow } = createShadowHost(`craft-dlg-${key}`);
    // Die "?"-Kachel ist eine Flex-Zeile mit fester Hoehe: das Badge haengt darunter wie bei den Items.
    if (below) host.style.cssText = "position:absolute;top:100%;left:0;width:100%;margin-top:2px;";
    const wrap = document.createElement("div");
    wrap.style.cssText = "display:flex;flex-direction:column;gap:2px;width:100%;";
    wrap.title = tooltipParts.filter(Boolean).join(" | ");

    if (summary.randomShortPct) {
      const topBadge = document.createElement("span");
      topBadge.className = `we-micro-badge ${summary.randomPositive ? "we-micro-badge--pos" : "we-micro-badge--neg"}`;
      topBadge.textContent = summary.randomShortPct;
      wrap.appendChild(topBadge);
    }

    const bottomBadge = document.createElement("span");
    bottomBadge.className = `we-micro-badge ${summary.positive ? "we-micro-badge--pos" : "we-micro-badge--neg"}`;
    bottomBadge.textContent = summary.randomShortPct ? summary.targetedShortPct : summary.shortPct;
    wrap.appendChild(bottomBadge);

    shadow.appendChild(wrap);
    card.setAttribute("data-warera-craft-enhanced", "1");
    card.appendChild(host);
    this.mountedHosts.push(host);
  }

  _renderOrUpdateDialogSummary(dialog, craftData) {
    if (!dialog || !craftData) return;
    const rarity = this._detectDialogRarity(dialog);
    if (!rarity) return;

    // Wenn Seltenheit gewechselt wurde, alte Item-Selektion zuruecksetzen
    if (this.lastRarity && this.lastRarity !== rarity) {
      this.selectedCode = null;
    }
    this.lastRarity = rarity;

    const sel = resolveCraftSelection(craftData, rarity, this.selectedCode);
    const summary = sel.item ? formatCraftSummary(sel.item) : null;
    if (!summary && !sel.floorEntry) return;

    if (!this.dialogSummaryHost || !dialog.contains(this.dialogSummaryHost)) {
      const { host, shadow } = createShadowHost("craft-summary");
      const bar = document.createElement("div");
      bar.className = "we-craft-summary";
      shadow.appendChild(bar);
      dialog.appendChild(host);
      this.dialogSummaryHost = host;
      this.dialogSummaryBar = bar;
    }

    const bar = this.dialogSummaryBar;
    if (!bar) return;
    const isDemo = craftData?.source === "demo";
    bar.innerHTML = `
      <span class="we-bar__brand">${escapeHtml(sel.title)}</span>
      ${isDemo ? `<span class="we-badge we-badge--demo">DEMO</span>` : ""}
      ${
        summary
          ? `<span class="we-badge ${summary.positive ? "we-badge--pos" : "we-badge--neg"}">${escapeHtml(tr("Marge", "Margin", "الهامش"))} ${escapeHtml(summary.marginText)}</span>
             <span class="we-craft-chip__meta">${escapeHtml(summary.costVsPrice)}</span>`
          : ""
      }
      ${
        sel.floorEntry?.floor_btc != null
          ? `<span class="we-badge we-badge--warn">${escapeHtml(tr("Schrott", "Scrap", "الخردة"))} ${Number(sel.floorEntry.floor_btc).toFixed(1)} BTC</span>`
          : ""
      }
    `;
  }

  async render() {
    pruneDisconnected(this.mountedHosts);
    let craftData = this.lastCraftData;
    if (!craftData || Date.now() - (this._craftCachedAt || 0) > 60_000) {
      try {
        craftData = await callBackground({ type: "GET_CRAFT" });
        this.lastCraftData = craftData;
        this._craftCachedAt = Date.now();
      } catch (err) {
        console.warn("[Khorneflake] Craft-Daten Fehler:", err);
        return;
      }
    }

    const itemsMap = craftData?.items || {};
    const lookup = buildCraftItemLookup(itemsMap);

    // 1) Nur innerhalb eines echten Craft-Dialogs ("Herstellen" / "Craft" + Item-Icons) rendern
    const rawDialog = document.querySelector(DOM_SELECTORS.craftDialog);
    const dialog = this._isCraftDialog(rawDialog) ? rawDialog : null;
    const isInventoryUrl = /\/user\/[^/?#]+\/inventory/i.test(location.pathname);

    if (!dialog && this.dialogSummaryHost) {
      this.dialogSummaryHost.remove();
      this.dialogSummaryHost = null;
      this.dialogSummaryBar = null;
      this.boundDialog = null;
      this.selectedCode = null;
      this.lastRarity = null;
    }

    if (dialog) {
      this._bindDialogSelectionListener(dialog);
      this._renderOrUpdateDialogSummary(dialog, craftData);

      for (const [img, code] of this._dialogItemCodes(dialog)) {
        const card = img.parentElement?.parentElement || img.parentElement;
        if (!card || card.getAttribute("data-warera-craft-enhanced") === "1") continue;
        const item = lookup.get(normalizeItemKey(code));
        const summary = formatCraftSummary(item);
        if (!summary) continue;
        this._mountDialogBadge(card, normalizeItemKey(code), summary, [
          `${item.name || code}`,
          summary.randomDetail,
          `Gezielt: ${summary.marginText} (${summary.costVsPrice})`
        ]);
      }

      // "?"-Kachel: Marge des Random-Crafts der Stufe
      const rarity = this._detectDialogRarity(dialog);
      const randomTile = rarity ? this._findRandomTile(dialog) : null;
      if (randomTile && randomTile.getAttribute("data-warera-craft-enhanced") !== "1") {
        const rarityItem = craftData?.items?.[normalizeItemKey(rarity)] || null;
        const summary = formatCraftSummary(rarityItem);
        if (summary) {
          this._mountDialogBadge(randomTile, `random-${normalizeItemKey(rarity)}`, summary, [
            `${rarityItem.name || rarity} · Random`,
            `${summary.marginText} (${summary.costVsPrice})`
          ], { below: true });
        }
      }
      return;
    }

    if (isInventoryUrl) return;

    // 2) Regulaere Craft-/Company-/Demo-Seiten
    let cards = [...document.querySelectorAll(DOM_SELECTORS.craftItemCards)];
    if (cards.length === 0) {
      cards = [...document.querySelectorAll("main article, main section > div, main tr")];
    }

    for (const rawEl of cards) {
      const isImg = rawEl.tagName === "IMG";
      const card = isImg ? rawEl.parentElement?.parentElement || rawEl.parentElement : rawEl;
      if (!card || card.getAttribute("data-warera-craft-enhanced") === "1") continue;

      const rawKey = isImg
        ? rawEl.getAttribute("alt") || ""
        : card.getAttribute("data-craft-item") ||
          card.getAttribute("data-item-key") ||
          card.getAttribute("data-recipe-key") ||
          "";

      let item = rawKey ? lookup.get(normalizeItemKey(rawKey)) : null;
      if (!item) {
        const heading = card.querySelector("h2, h3, h4, strong");
        if (heading) item = lookup.get(normalizeItemKey(heading.textContent));
      }
      if (!item) continue;

      const summary = formatCraftSummary(item);
      if (!summary) continue;

      const { host, shadow } = createShadowHost(`craft-${normalizeItemKey(item.name || rawKey)}`);
      const chip = document.createElement("div");
      chip.className = isImg ? "we-craft-chip we-craft-chip--compact" : "we-craft-chip";
      chip.title = `${item.name || rawKey}: Marge ${summary.marginText} · ${summary.costVsPrice}`;
      chip.innerHTML = isImg
        ? `<span class="we-micro-badge ${summary.positive ? "we-micro-badge--pos" : "we-micro-badge--neg"}">${escapeHtml(summary.shortPct)}</span>`
        : `
        <span class="we-badge ${summary.positive ? "we-badge--pos" : "we-badge--neg"}">
          Marge ${escapeHtml(summary.marginText)}
        </span>
        <span class="we-craft-chip__meta">${escapeHtml(summary.costVsPrice)}</span>
        ${summary.trendText ? `<span class="we-craft-chip__meta">· ${escapeHtml(summary.trendText)}</span>` : ""}
        ${craftData.source === "demo" ? `<span class="we-badge we-badge--demo">DEMO</span>` : ""}
      `;

      shadow.appendChild(chip);
      card.setAttribute("data-warera-craft-enhanced", "1");
      card.appendChild(host);
      this.mountedHosts.push(host);
    }
  }
}
