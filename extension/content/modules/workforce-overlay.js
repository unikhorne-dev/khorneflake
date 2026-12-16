// Modul 8: Workforce / Mitarbeiter-Umverteilung im "MEINE BELEGSCHAFT"-Dialog (/companies)
// Speist sich direkt aus GET /api/wirtschaft/moves?q=<playerName_oder_id>.

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml } from "../styles.js";
import { DOM_SELECTORS, detectCurrentPlayerFromDom } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

/**
 * Formatiert die Kopf-Kennzahlen fuer Tag 1 und den Gesamthorizont (Punkt 9).
 * Exportiert fuer direkte Unit-Tests.
 */
export function formatWorkforceGainBadges(data) {
  const badges = [];
  if (data?.gain_day != null && Number.isFinite(Number(data.gain_day))) {
    const d1 = Number(data.gain_day);
    const s1 = d1 > 0 ? "+" : "";
    const tone1 = d1 > 0 ? "we-badge--pos" : d1 < 0 ? "we-badge--neg" : "";
    const text1 = tr(
      `Tag 1: ${s1}${d1.toFixed(2)} BTC`,
      `Day 1: ${s1}${d1.toFixed(2)} BTC`,
      `اليوم 1: ${s1}${d1.toFixed(2)} BTC`
    );
    badges.push({ text: text1, tone: tone1 });
  }
  if (data?.gain_horizon != null && Number.isFinite(Number(data.gain_horizon))) {
    const gh = Number(data.gain_horizon);
    const sh = gh > 0 ? "+" : "";
    const days = Number(data?.horizon_days || 14);
    const toneH = gh > 0 ? "we-badge--pos" : gh < 0 ? "we-badge--neg" : "";
    const textH = tr(
      `${days} Tage: ${sh}${gh.toFixed(1)} BTC`,
      `${days} days: ${sh}${gh.toFixed(1)} BTC`,
      `${days} يومًا: ${sh}${gh.toFixed(1)} BTC`
    );
    badges.push({ text: textH, tone: toneH });
  }
  return badges;
}

/**
 * Berechnet, ob die Workforce-Karte neben dem Dialog (rechts, sonst links) Platz hat
 * oder auf schmalen Viewports als Fallback im Dialog bleibt (#1).
 * Exportiert fuer direkte Unit-Tests.
 */
export function computeWorkforcePanelLayout(dialogRect, viewportWidth, viewportHeight) {
  const minSideWidth = 280;
  const maxSideWidth = 360;
  const gap = 12;
  const margin = 12;
  if (!dialogRect || !Number.isFinite(viewportWidth) || !Number.isFinite(viewportHeight)) {
    return { mode: "inline" };
  }
  const top = Math.max(margin, Math.min(Math.round(dialogRect.top || margin), Math.max(margin, viewportHeight - 260)));
  const maxHeight = Math.max(240, Math.round(viewportHeight - top - margin));

  const rightSpace = Math.floor(viewportWidth - dialogRect.right - gap - margin);
  if (rightSpace >= minSideWidth) {
    const width = Math.min(maxSideWidth, rightSpace);
    return { mode: "side", side: "right", left: Math.round(dialogRect.right + gap), top, width, maxHeight };
  }
  const leftSpace = Math.floor(dialogRect.left - gap - margin);
  if (leftSpace >= minSideWidth) {
    const width = Math.min(maxSideWidth, leftSpace);
    return { mode: "side", side: "left", left: Math.max(margin, Math.round(dialogRect.left - width - gap)), top, width, maxHeight };
  }
  return { mode: "inline" };
}

/**
 * Rendert den Karten-Inhalt fuer die Mitarbeiter-Umverteilung (Punkte 7, 8, 9):
 * - Alle Wechsel ohne Filterung und ohne 6er-Kappung, scrollbar
 * - "Bereits optimal" nur wenn der Server wirklich keine Wechsel liefert
 * - Plan-Link auf /economy
 */
export function renderWorkforceCardHtml(data, opts = {}) {
  const moves = Array.isArray(data?.moves) ? data.moves : [];
  const demoTag = data?.source === "demo" ? `<span class="we-badge we-badge--demo">DEMO</span>` : "";
  const listMaxHeight = opts?.sideMode ? "calc(72vh - 96px)" : "220px";

  let rowsHtml;
  if (data?.status === "no_employees") {
    rowsHtml = `<div style="font-size:12px;color:#94a3b8;">${escapeHtml(tr("Keine Mitarbeiter gefunden.", "No employees found.", "لم يتم العثور على موظفين."))}</div>`;
  } else if (data?.status === "rate_limited") {
    rowsHtml = `<div style="font-size:12px;color:#fde68a;">${escapeHtml(tr(`Plan wird neu berechnet, bitte in ~${data.retryAfter || 15}s erneut öffnen.`, `Plan is rebuilding, please retry in ~${data.retryAfter || 15}s.`, `جاري إعادة حساب الخطة، يرجى المحاولة بعد ~${data.retryAfter || 15} ثانية.`))}</div>`;
  } else if (moves.length > 0) {
    rowsHtml = `<div data-kf-wf-list="1" style="max-height:${listMaxHeight};overflow-y:auto;padding-right:2px;">${moves
      .map((mv) => {
        const val = Number(mv?.value_day ?? 0);
        const sign = val > 0 ? "+" : "";
        const tone = val > 0 ? "we-badge--pos" : val < 0 ? "we-badge--neg" : "";
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid rgba(148,163,184,0.12);font-size:11.5px;">
            <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              <strong style="color:#f8fafc;">${escapeHtml(mv.name)}</strong>:
              <span style="color:#94a3b8;">${escapeHtml(mv.from_name)}</span> →
              <strong style="color:#7dd3fc;">${escapeHtml(mv.to_name)}</strong>
            </span>
            <span class="we-badge ${tone}" style="flex-shrink:0;">${sign}${val.toFixed(2)}/d</span>
          </div>
        `;
      })
      .join("")}</div>`;
  } else if (data?.status === "ok") {
    rowsHtml = `<div style="font-size:12px;color:#6ee7b7;">${escapeHtml(tr("✓ Deine aktuelle Mitarbeiter-Verteilung ist bereits optimal.", "✓ Your current employee assignment is already optimal.", "✓ توزيع الموظفين الحالي مثالي بالفعل."))}</div>`;
  } else {
    rowsHtml = `<div style="font-size:12px;color:#fca5a5;">${escapeHtml(tr("Keine gültigen Daten erhalten.", "No valid data received.", "لم يتم استلام بيانات صالحة."))}</div>`;
  }

  const gainBadgesHtml =
    moves.length > 0
      ? formatWorkforceGainBadges(data)
          .map((b) => `<span class="we-badge ${b.tone}">${escapeHtml(b.text)}</span>`)
          .join("")
      : "";

  return `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:6px;">
      <span class="we-bar__brand">${escapeHtml(tr("Mitarbeiter-Umverteilung", "Workforce Redistribution", "إعادة توزيع القوى العاملة"))} ${demoTag}</span>
      <div style="display:flex;align-items:center;flex-wrap:wrap;gap:5px;">
        ${gainBadgesHtml}
        <a class="we-link" style="font-size:11px;" href="${escapeHtml(data?.url || "https://warera.unikhorne.dev/economy")}" target="_blank" rel="noopener">Plan →</a>
      </div>
    </div>
    <div>${rowsHtml}</div>
  `;
}

function isWorkforceDialog(dialog) {
  if (!dialog) return false;
  const text = (dialog.textContent || "").toLowerCase();
  return (
    text.includes("meine belegschaft") ||
    text.includes("my workforce") ||
    (text.includes("nach firma") && text.includes("mitarbeiter")) ||
    (text.includes("by company") && text.includes("employees"))
  );
}

export class WorkforceOverlayModule {
  constructor() {
    this.host = null;
    this.card = null;
    this.lastDialog = null;
    this.isSideMode = false;
    this._dialogObserver = null;
    this._onResize = this._onResize.bind(this);
  }

  clear() {
    if (typeof window !== "undefined") {
      window.removeEventListener("resize", this._onResize);
    }
    if (this._dialogObserver) {
      this._dialogObserver.disconnect();
      this._dialogObserver = null;
    }
    if (this.host) {
      this.host.remove();
      this.host = null;
    }
    this.card = null;
    this.lastDialog = null;
    this.isSideMode = false;
  }

  _checkDialogConnected() {
    if (!this.lastDialog || !this.lastDialog.isConnected) {
      this.clear();
      return false;
    }
    return true;
  }

  _watchDialogRemoval(dialog) {
    if (this._dialogObserver) {
      this._dialogObserver.disconnect();
      this._dialogObserver = null;
    }
    if (typeof MutationObserver === "undefined" || !dialog) return;
    const observeTarget = document.body || document.documentElement;
    if (!observeTarget) return;
    this._dialogObserver = new MutationObserver(() => {
      this._checkDialogConnected();
    });
    this._dialogObserver.observe(observeTarget, { childList: true, subtree: true });
  }

  _bindOutsideClickGuard(host) {
    if (!host || typeof host.addEventListener !== "function") return;
    const stop = (ev) => ev.stopPropagation();
    // mouseup bleibt offen: Der Outside-Click-Schutz braucht es nicht, und eine Drag-Bibliothek
    // am document muss das Loslassen ueber der Karte sehen, sonst haengt das Ziehen (#6).
    for (const type of ["pointerdown", "mousedown", "click", "touchstart"]) {
      host.addEventListener(type, stop);
    }
  }

  _applyLayout(dialog) {
    if (!this.host || !this.card || !dialog?.isConnected) return;
    const rect = typeof dialog.getBoundingClientRect === "function" ? dialog.getBoundingClientRect() : null;
    const vw = typeof window !== "undefined" ? window.innerWidth : 0;
    const vh = typeof window !== "undefined" ? window.innerHeight : 0;
    const layout = computeWorkforcePanelLayout(rect, vw, vh);

    if (layout.mode === "side") {
      this.isSideMode = true;
      this.host.style.cssText = `position:fixed;z-index:2147483642;left:${layout.left}px;top:${layout.top}px;width:${layout.width}px;max-height:${layout.maxHeight}px;pointer-events:auto;`;
      this.card.style.cssText =
        "margin:0;border-color:rgba(245,158,11,0.55);border-left:4px solid #f59e0b;box-shadow:0 12px 32px rgba(2,6,23,0.65);";
      if (this.host.parentElement !== document.documentElement) {
        document.documentElement.appendChild(this.host);
      }
    } else {
      this.isSideMode = false;
      this.host.style.cssText = "";
      this.card.style.cssText =
        "margin:10px 12px 6px;border-color:rgba(245,158,11,0.45);border-left:4px solid #f59e0b;";
      if (!dialog.contains(this.host)) {
        const closeBtn = [...dialog.querySelectorAll("button")].find((b) =>
          /schliessen|close/i.test(b.textContent || "")
        );
        if (closeBtn?.parentElement) {
          closeBtn.parentElement.insertBefore(this.host, closeBtn);
        } else {
          dialog.appendChild(this.host);
        }
      }
    }

    const listEl = typeof this.card.querySelector === "function" ? this.card.querySelector("[data-kf-wf-list]") : null;
    if (listEl) {
      listEl.style.maxHeight = this.isSideMode ? "calc(72vh - 96px)" : "220px";
    }
  }

  _onResize() {
    if (!this._checkDialogConnected()) return;
    this._applyLayout(this.lastDialog);
  }

  async render(settings) {
    const dialogs =
      typeof document.querySelectorAll === "function"
        ? [...document.querySelectorAll(DOM_SELECTORS.craftDialog)]
        : [document.querySelector?.(DOM_SELECTORS.craftDialog)].filter(Boolean);
    const dialog = dialogs.find((d) => isWorkforceDialog(d)) || null;
    if (!dialog) {
      this.clear();
      return;
    }

    if (this.host && this.lastDialog === dialog && this.host.isConnected) {
      this._applyLayout(dialog);
      return;
    }
    this.clear();

    const detected = detectCurrentPlayerFromDom(document);
    // Immer zuerst die eindeutige 24-Hex-ID aus dem eigenen Inventar-Link verwenden!
    const playerQuery = detected.id || detected.name || settings?.playerName || "";
    const displayLabel = detected.name || settings?.playerName || "dich";
    if (!playerQuery) return;

    const { host, shadow } = createShadowHost("workforce-moves");
    this._bindOutsideClickGuard(host);
    this.host = host;
    this.lastDialog = dialog;

    const card = document.createElement("div");
    card.className = "we-card";
    card.innerHTML = `<div class="we-card__title">${escapeHtml(tr("Khorneflake · Mitarbeiter-Umverteilung", "Khorneflake · Workforce Redistribution", "Khorneflake · إعادة توزيع القوى العاملة"))}</div><div style="font-size:12px;color:#94a3b8;">${escapeHtml(tr(`Berechne optimale Besetzung für ${displayLabel}...`, `Calculating optimal placement for ${displayLabel}...`, `جاري حساب التوزيع الأمثل لـ ${displayLabel}...`))}</div>`;
    shadow.appendChild(card);
    this.card = card;

    this._applyLayout(dialog);
    this._watchDialogRemoval(dialog);
    if (typeof window !== "undefined") {
      window.addEventListener("resize", this._onResize);
    }

    try {
      const data = await callBackground({ type: "GET_WORKFORCE_MOVES", playerQuery });
      if (!this.host?.isConnected || this.lastDialog !== dialog) return;
      card.innerHTML = renderWorkforceCardHtml(data, { sideMode: this.isSideMode });
      this._applyLayout(dialog);
    } catch (err) {
      if (!this.host?.isConnected || this.lastDialog !== dialog) return;
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="we-bar__brand">${escapeHtml(tr("Mitarbeiter-Umverteilung", "Workforce Redistribution", "إعادة توزيع القوى العاملة"))}</span>
          <span style="font-size:11px;color:#fca5a5;">${escapeHtml(err.message)}</span>
        </div>
      `;
    }
  }
}
