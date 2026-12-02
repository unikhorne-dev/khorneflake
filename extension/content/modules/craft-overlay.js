// Modul 3: Craft-Overlay
// - Im Craft-Modal (div[role="dialog"] auf /user/<id>/inventory):
//   1) Reagiert live auf das aktuell selektierte Item (Klick auf ein Item-Icon -> Gezielt)
//      oder "?" (Random Craft) sowie auf Seltenheitswechsel.
//   2) Eine klare Summary-Leiste fuer genau diese Auswahl (Kosten, EV, Marge, Schrottwert).
//   3) Ultrakompaktes Prozent-Micro-Badge (+4% / -22%) unter jedem 56px-Item-Icon.
// - Auf normalen Inventar-Karten (ausserhalb div[role="dialog"]) bewusst NICHT aktiv.

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, pruneDisconnected } from "../styles.js";
import { DOM_SELECTORS, normalizeItemKey } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

const RARITIES = ["mythic", "legendary", "epic", "rare", "uncommon", "common"];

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
    const hasItems = Boolean(dialog.querySelector('img[src*="/images/itemsv2/"]'));
    return hasCraftKeyword && hasItems;
  }

  _detectDialogRarity(dialog) {
    if (!dialog) return null;
    // 1) Zuverlaessigste Quelle: Tier-Ziffer der angezeigten Ruestungs-Icons (z.B. chest5/boots5 -> legendary)
    const TIER_TO_RARITY = ["common", "uncommon", "rare", "epic", "legendary", "mythic"];
    const imgs = dialog.querySelectorAll('img[src*="/images/itemsv2/"][alt]');
    for (const img of imgs) {
      const code = normalizeItemKey(img.getAttribute("alt") || "");
      const m = code.match(/^(?:helmet|chest|pants|gloves|boots)([1-6])$/);
      if (m) return TIER_TO_RARITY[Number(m[1]) - 1];
    }
    // 2) Fallback: Alleinstehende Ueberschrift (z.B. "Legendary") ueber den Item-Kacheln
    const headings = dialog.querySelectorAll("h1, h2, h3, h4, p, div, span");
    for (const el of headings) {
      if (el.children.length > 0) continue;
      const t = (el.textContent || "").trim().toLowerCase();
      if (RARITIES.includes(t) && !el.closest("button")) return t;
    }
    const textLower = (dialog.textContent || "").toLowerCase();
    return RARITIES.find((r) => textLower.includes(r)) || null;
  }

  _bindDialogSelectionListener(dialog) {
    if (!dialog || this.boundDialog === dialog) return;
    this.boundDialog = dialog;

    dialog.addEventListener("click", (ev) => {
      const target = ev.target;
      if (!target || target.closest?.("[data-warera-overlay-id]")) return;

      // 1) Klick auf eine Item-Kachel mit itemsv2-Bild -> gezieltes Craften dieses Items
      const img =
        target.tagName === "IMG"
          ? target
          : target.closest?.("button, div")?.querySelector?.('img[src*="/images/itemsv2/"][alt]');
      if (img && img.src?.includes("/images/itemsv2/")) {
        const code = img.getAttribute("alt") || "";
        if (code) {
          this.selectedCode = normalizeItemKey(code);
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

      const imgs = dialog.querySelectorAll('img[src*="/images/itemsv2/"][alt]');
      for (const img of imgs) {
        const card = img.parentElement?.parentElement || img.parentElement;
        if (!card || card.getAttribute("data-warera-craft-enhanced") === "1") continue;
        const code = img.getAttribute("alt") || "";
        const item = lookup.get(normalizeItemKey(code));
        const summary = formatCraftSummary(item);
        if (!summary) continue;

        const { host, shadow } = createShadowHost(`craft-dlg-${normalizeItemKey(code)}`);
        const wrap = document.createElement("div");
        wrap.style.cssText = "display:flex;flex-direction:column;gap:2px;width:100%;";
        const tooltipParts = [
          `${item.name || code}`,
          summary.randomDetail,
          `Gezielt: ${summary.marginText} (${summary.costVsPrice})`
        ].filter(Boolean);
        wrap.title = tooltipParts.join(" | ");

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
