// Modul 4: MU-Muster-Overlay (Burst, Sustained 8h, Readiness-Zaehler + Deep-Link)

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, formatNumber } from "../styles.js";
import { DOM_SELECTORS, findFirstAnchor } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

export class MusterOverlayModule {
  constructor() {
    this.host = null;
  }

  clear() {
    if (this.host) {
      this.host.remove();
      this.host = null;
    }
  }

  async render(unitKey) {
    this.clear();
    if (!unitKey) return;

    const anchor = findFirstAnchor(document, DOM_SELECTORS.unitHeaderAnchor);
    if (!anchor) return;

    try {
      const data = await callBackground({ type: "GET_MUSTER", unitKey });
      if (!data?.unit) return;

      const { host, shadow } = createShadowHost("muster-bar");
      this.host = host;

      const r = data.readiness || {};
      const dmg = data.damage || {};

      const bar = document.createElement("div");
      bar.className = "we-bar";
      bar.innerHTML = `
        <div class="we-bar__group">
          <span class="we-bar__brand">Muster Live</span>
          <div class="we-metric">
            <span class="we-metric__label">Burst DMG</span>
            <span class="we-metric__value">${formatNumber(dmg.burst)}</span>
          </div>
          <div class="we-metric">
            <span class="we-metric__label">Sustained 8h</span>
            <span class="we-metric__value">${formatNumber(dmg.sustained_8h)}</span>
          </div>
          ${
            r.awake != null && data.unit.members_total != null
              ? `<span class="we-badge we-badge--pos">${escapeHtml(tr("Wach", "Awake", "نشط"))}: ${escapeHtml(r.awake)}/${escapeHtml(data.unit.members_total)}</span>`
              : ""
          }
          ${
            r.pill_ready != null
              ? `<span class="we-badge we-badge--info">Pill-Ready: ${escapeHtml(r.pill_ready)}</span>`
              : ""
          }
          ${
            r.low_food != null
              ? r.low_food > 0
                ? `<span class="we-badge we-badge--warn">Low Food: ${escapeHtml(r.low_food)}</span>`
                : `<span class="we-badge we-badge--pos">Food OK</span>`
              : ""
          }
          ${data.source === "demo" ? `<span class="we-badge we-badge--demo">DEMO</span>` : ""}
        </div>
        <div class="we-bar__group">
          <a class="we-link" href="${escapeHtml(data.muster_url)}" target="_blank" rel="noopener">${escapeHtml(tr("Volles /muster Roster →", "Full /muster roster →", "قائمة الحشد الكاملة →"))}</a>
        </div>
      `;

      shadow.appendChild(bar);
      // Falls wir den aeusseren Scroll-Container erwischt haben, ganz oben darin einfuegen, sonst direkt nach dem Banner
      if (anchor.getAttribute("style")?.includes("padding-top: calc(56px")) {
        anchor.prepend(host);
      } else {
        anchor.insertAdjacentElement("afterend", host);
      }
    } catch (err) {
      console.warn("[WarEra Overlay] Muster-Leiste Fehler:", err);
    }
  }
}
