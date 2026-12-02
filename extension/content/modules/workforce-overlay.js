// Modul 8: Workforce / Mitarbeiter-Umverteilung im "MEINE BELEGSCHAFT"-Dialog (/companies)
// Speist sich direkt aus GET /api/wirtschaft/moves?q=<playerName_oder_id>.

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml } from "../styles.js";
import { DOM_SELECTORS, detectCurrentPlayerFromDom } from "../../shared/selectors.js";
import { tr } from "../../shared/i18n.js";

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

      const moves = (data?.moves || []).filter((mv) => Number(mv?.value_day || 0) >= 0.01);
      const gainDay = Number(data?.gain_day || 0);
      const gainHorizon = Number(data?.gain_horizon || 0);
      const demoTag = data?.source === "demo" ? `<span class="we-badge we-badge--demo">DEMO</span>` : "";

      let rowsHtml;
      if (data?.status === "no_employees") {
        rowsHtml = `<div style="font-size:12px;color:#94a3b8;">${escapeHtml(tr("Keine Mitarbeiter gefunden.", "No employees found.", "لم يتم العثور على موظفين."))}</div>`;
      } else if (data?.status === "rate_limited") {
        rowsHtml = `<div style="font-size:12px;color:#fde68a;">${escapeHtml(tr(`Plan wird neu berechnet, bitte in ~${data.retryAfter || 15}s erneut öffnen.`, `Plan is rebuilding, please retry in ~${data.retryAfter || 15}s.`, `جاري إعادة حساب الخطة، يرجى المحاولة بعد ~${data.retryAfter || 15} ثانية.`))}</div>`;
      } else if (moves.length > 0) {
        rowsHtml = moves
          .slice(0, 6)
          .map(
            (mv) => `
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0;border-bottom:1px solid rgba(148,163,184,0.12);font-size:11.5px;">
                <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  <strong style="color:#f8fafc;">${escapeHtml(mv.name)}</strong>:
                  <span style="color:#94a3b8;">${escapeHtml(mv.from_name)}</span> →
                  <strong style="color:#7dd3fc;">${escapeHtml(mv.to_name)}</strong>
                </span>
                <span class="we-badge we-badge--pos">+${Number(mv.value_day).toFixed(2)}/d</span>
              </div>
            `
          )
          .join("");
      } else if (data?.status === "ok") {
        rowsHtml = `<div style="font-size:12px;color:#6ee7b7;">${escapeHtml(tr("✓ Deine aktuelle Mitarbeiter-Verteilung ist bereits optimal.", "✓ Your current employee assignment is already optimal.", "✓ توزيع الموظفين الحالي مثالي بالفعل."))}</div>`;
      } else {
        rowsHtml = `<div style="font-size:12px;color:#fca5a5;">${escapeHtml(tr("Keine gültigen Daten erhalten.", "No valid data received.", "لم يتم استلام بيانات صالحة."))}</div>`;
      }

      card.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
          <span class="we-bar__brand">${escapeHtml(tr("Mitarbeiter-Umverteilung", "Workforce Redistribution", "إعادة توزيع القوى العاملة"))} ${demoTag}</span>
          <div style="display:flex;align-items:center;gap:6px;">
            ${
              gainDay > 0
                ? `<span class="we-badge we-badge--pos">+${gainDay.toFixed(2)} BTC/d (+${gainHorizon.toFixed(1)} / ${escapeHtml(data.horizon_days || 14)}d)</span>`
                : ""
            }
            <a class="we-link" style="font-size:11px;" href="${escapeHtml(data.url || "https://warera.unikhorne.dev/wirtschaft")}" target="_blank" rel="noopener">Plan →</a>
          </div>
        </div>
        <div>${rowsHtml}</div>
      `;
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
