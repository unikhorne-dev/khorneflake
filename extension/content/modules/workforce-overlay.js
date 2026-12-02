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
 * Rendert den Karten-Inhalt fuer die Mitarbeiter-Umverteilung (Punkte 7, 8, 9):
 * - Alle Wechsel ohne Filterung und ohne 6er-Kappung, scrollbar
 * - "Bereits optimal" nur wenn der Server wirklich keine Wechsel liefert
 * - Plan-Link auf /economy
 */
export function renderWorkforceCardHtml(data) {
  const moves = Array.isArray(data?.moves) ? data.moves : [];
  const demoTag = data?.source === "demo" ? `<span class="we-badge we-badge--demo">DEMO</span>` : "";

  let rowsHtml;
  if (data?.status === "no_employees") {
    rowsHtml = `<div style="font-size:12px;color:#94a3b8;">${escapeHtml(tr("Keine Mitarbeiter gefunden.", "No employees found.", "لم يتم العثور على موظفين."))}</div>`;
  } else if (data?.status === "rate_limited") {
    rowsHtml = `<div style="font-size:12px;color:#fde68a;">${escapeHtml(tr(`Plan wird neu berechnet, bitte in ~${data.retryAfter || 15}s erneut öffnen.`, `Plan is rebuilding, please retry in ~${data.retryAfter || 15}s.`, `جاري إعادة حساب الخطة، يرجى المحاولة بعد ~${data.retryAfter || 15} ثانية.`))}</div>`;
  } else if (moves.length > 0) {
    rowsHtml = `<div style="max-height:220px;overflow-y:auto;padding-right:2px;">${moves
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
    this.lastDialog = null;
  }

  clear() {
    if (this.host) {
      this.host.remove();
      this.host = null;
    }
    this.lastDialog = null;
  }

  async render(settings) {
    const dialog = document.querySelector(DOM_SELECTORS.craftDialog);
    if (!isWorkforceDialog(dialog)) {
      this.clear();
      return;
    }

    if (this.host && this.lastDialog === dialog && dialog.contains(this.host)) {
      return;
    }
    this.clear();

    const detected = detectCurrentPlayerFromDom(document);
    // Immer zuerst die eindeutige 24-Hex-ID aus dem eigenen Inventar-Link verwenden!
    const playerQuery = detected.id || detected.name || settings?.playerName || "";
    const displayLabel = detected.name || settings?.playerName || "dich";
    if (!playerQuery) return;

    const { host, shadow } = createShadowHost("workforce-moves");
    this.host = host;
    this.lastDialog = dialog;

    const card = document.createElement("div");
    card.className = "we-card";
    card.style.cssText =
      "margin:10px 12px 6px;border-color:rgba(245,158,11,0.45);border-left:4px solid #f59e0b;";
    card.innerHTML = `<div class="we-card__title">${escapeHtml(tr("Khorneflake · Mitarbeiter-Umverteilung", "Khorneflake · Workforce Redistribution", "Khorneflake · إعادة توزيع القوى العاملة"))}</div><div style="font-size:12px;color:#94a3b8;">${escapeHtml(tr(`Berechne optimale Besetzung für ${displayLabel}...`, `Calculating optimal placement for ${displayLabel}...`, `جاري حساب التوزيع الأمثل لـ ${displayLabel}...`))}</div>`;
    shadow.appendChild(card);

    // Direkt ueber dem SCHLIESSEN-Button (oder am Ende des Dialogs) einhaengen
    const closeBtn = [...dialog.querySelectorAll("button")].find((b) =>
      /schliessen|close/i.test(b.textContent || "")
    );
    if (closeBtn?.parentElement) {
      closeBtn.parentElement.insertBefore(host, closeBtn);
    } else {
      dialog.appendChild(host);
    }

    try {
      const data = await callBackground({ type: "GET_WORKFORCE_MOVES", playerQuery });
      if (!dialog.contains(host)) return;
      card.innerHTML = renderWorkforceCardHtml(data);
    } catch (err) {
      if (!dialog.contains(host)) return;
      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="we-bar__brand">Mitarbeiter-Umverteilung</span>
          <span style="font-size:11px;color:#fca5a5;">${escapeHtml(err.message)}</span>
        </div>
      `;
    }
  }
}
