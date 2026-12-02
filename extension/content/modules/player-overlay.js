// Modul 2: Spielerprofil-Info-Leiste + globale Hover-Cards fuer Spieler-Links

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, formatNumber, safeHttpsUrl } from "../styles.js";
import { tr } from "../../shared/i18n.js";
import {
  DOM_SELECTORS,
  extractPlayerKeyFromElement,
  findFirstAnchor
} from "../../shared/selectors.js";

export class PlayerOverlayModule {
  constructor() {
    this.profileHost = null;
    this.hoverHost = null;
    this.hoverShadow = null;
    this.hoverTimer = null;
    this.activeTarget = null;
    this.boundListeners = false;
    this._onPointerOver = this._onPointerOver.bind(this);
    this._onPointerOut = this._onPointerOut.bind(this);
  }

  async renderProfileBar(playerKey) {
    this.clearProfileBar();
    if (!playerKey) return;

    const anchor = findFirstAnchor(document, DOM_SELECTORS.profileHeaderAnchor);
    if (!anchor) return;

    try {
      const res = await callBackground({ type: "GET_PLAYERS_BATCH", keys: [playerKey] });
      const p = res?.players?.[playerKey];
      if (!p) return;

      const { host, shadow } = createShadowHost("profile-bar");
      this.profileHost = host;

      const officesHtml = (p.offices || [])
        .map((o) => `<span class="we-badge we-badge--info">${escapeHtml(o)}</span>`)
        .join("");

      const sanctionHtml =
        p.active_sanctions > 0
          ? `<span class="we-badge we-badge--neg">${escapeHtml(tr("Sanktionen", "Sanctions"))}: ${escapeHtml(p.active_sanctions)}</span>`
          : `<span class="we-badge we-badge--pos">${escapeHtml(tr("Keine Sanktionen", "No sanctions"))}</span>`;

      const bar = document.createElement("div");
      bar.className = "we-bar";
      bar.innerHTML = `
        <div class="we-bar__group">
          <span class="we-bar__brand">Unikhorne Intel</span>
          <span class="we-badge we-badge--${escapeHtml(p.build || "hybrid")}">Build: ${escapeHtml((p.build || "hybrid").toUpperCase())}</span>
          <span class="we-badge">Lvl ${escapeHtml(p.level)}</span>
          <span class="we-badge">Prestige ${formatNumber(p.prestige)}</span>
          ${p.unit_name ? `<span class="we-badge">MU: ${escapeHtml(p.unit_name)}</span>` : ""}
          ${officesHtml}
          ${sanctionHtml}
          ${p.source === "demo" ? `<span class="we-badge we-badge--demo">DEMO</span>` : ""}
        </div>
        <div class="we-bar__group">
          <a class="we-link" href="${escapeHtml(safeHttpsUrl(p.profile_url, "https://warera.unikhorne.dev/player"))}" target="_blank" rel="noopener">${escapeHtml(tr("Volles Profil →", "Full Profile →"))}</a>
        </div>
      `;

      shadow.appendChild(bar);
      if (anchor.getAttribute("style")?.includes("padding-top: calc(56px")) {
        anchor.prepend(host);
      } else {
        anchor.insertAdjacentElement("afterend", host);
      }
    } catch (err) {
      console.warn("[WarEra Overlay] Profil-Leiste Fehler:", err);
    }
  }

  clearProfileBar() {
    if (this.profileHost) {
      this.profileHost.remove();
      this.profileHost = null;
    }
  }

  enableHoverCards() {
    if (this.boundListeners) return;
    this.boundListeners = true;

    const { host, shadow } = createShadowHost("hover-card");
    this.hoverHost = host;
    this.hoverShadow = shadow;

    const card = document.createElement("div");
    card.className = "we-hover-card";
    shadow.appendChild(card);
    document.documentElement.appendChild(host);

    document.addEventListener("pointerover", this._onPointerOver, true);
    document.addEventListener("pointerout", this._onPointerOut, true);
  }

  disableHoverCards() {
    if (!this.boundListeners) return;
    this.boundListeners = false;
    document.removeEventListener("pointerover", this._onPointerOver, true);
    document.removeEventListener("pointerout", this._onPointerOut, true);
    clearTimeout(this.hoverTimer);
    if (this.hoverHost) {
      this.hoverHost.remove();
      this.hoverHost = null;
      this.hoverShadow = null;
    }
  }

  async preloadVisiblePlayers() {
    const links = document.querySelectorAll(DOM_SELECTORS.playerLinks);
    const keys = [];
    for (const el of links) {
      const k = extractPlayerKeyFromElement(el);
      if (k) keys.push(k);
      if (keys.length >= 30) break;
    }
    if (keys.length > 0) {
      try {
        await callBackground({ type: "GET_PLAYERS_BATCH", keys });
      } catch {
        // silent preload
      }
    }
  }

  _onPointerOver(ev) {
    if (ev.pointerType === "touch") return;
    const target = ev.target?.closest?.(DOM_SELECTORS.playerLinks);
    if (!target) return;
    const key = extractPlayerKeyFromElement(target);
    if (!key) return;

    this.activeTarget = target;
    clearTimeout(this.hoverTimer);
    this.hoverTimer = setTimeout(() => this._showHoverCard(target, key), 180);
  }

  _onPointerOut(ev) {
    if (!this.activeTarget) return;
    const related = ev.relatedTarget;
    if (related && this.activeTarget.contains(related)) return;
    clearTimeout(this.hoverTimer);
    this.activeTarget = null;
    this.hoverShadow?.querySelector(".we-hover-card")?.classList.remove("is-visible");
  }

  async _showHoverCard(targetEl, playerKey) {
    const card = this.hoverShadow?.querySelector(".we-hover-card");
    if (!card || this.activeTarget !== targetEl) return;

    const rect = targetEl.getBoundingClientRect();
    const left = Math.min(window.innerWidth - 280, Math.max(10, rect.left));
    const top = rect.bottom + 8 + 150 > window.innerHeight ? Math.max(10, rect.top - 150) : rect.bottom + 8;

    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
    card.innerHTML = `<div style="color:#94a3b8;font-size:12px;">Lade ${escapeHtml(playerKey)}...</div>`;
    card.classList.add("is-visible");

    try {
      const res = await callBackground({ type: "GET_PLAYERS_BATCH", keys: [playerKey] });
      if (this.activeTarget !== targetEl) return;
      const p = res?.players?.[playerKey];
      if (!p) {
        card.classList.remove("is-visible");
        return;
      }

      card.innerHTML = `
        <div class="we-hover-card__top">
          <span class="we-hover-card__name">${escapeHtml(p.name)}</span>
          <span class="we-badge we-badge--${escapeHtml(p.build || "hybrid")}">${escapeHtml((p.build || "hybrid").toUpperCase())}</span>
        </div>
        <div class="we-hover-card__grid">
          <div class="we-metric">
            <span class="we-metric__label">Level · Prestige</span>
            <span class="we-metric__value">Lvl ${escapeHtml(p.level)} · P${formatNumber(p.prestige)}</span>
          </div>
          <div class="we-metric">
            <span class="we-metric__label">Land</span>
            <span class="we-metric__value">${escapeHtml(p.country || "–")}</span>
          </div>
        </div>
        <div class="we-hover-card__footer">
          <span>MU: ${escapeHtml(p.unit_name || "Keine")}</span>
          <span>${p.active_sanctions > 0 ? `⚠️ ${p.active_sanctions} Sankt.` : "✓ Sauber"}</span>
        </div>
      `;
    } catch {
      card.classList.remove("is-visible");
    }
  }
}
