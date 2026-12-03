// Modul 1: Globaler /me Slide-Over-Drawer mit Shortcut (Alt+W),
// automatischer Spieler-Erkennung, Action-Alerts und Schnellsuche.

import { callBackground } from "../bridge.js";
import { createShadowHost, escapeHtml, formatNumber, safeHttpsUrl } from "../styles.js";
import { EXT_VERSION } from "../../shared/config.js";
import { detectCurrentPlayerFromDom } from "../../shared/selectors.js";
import { getActiveLang, isRtlLang, setActiveLang, tr } from "../../shared/i18n.js";

function getDrawerVersion() {
  try {
    const mv = typeof chrome !== "undefined" ? chrome.runtime?.getManifest?.()?.version : null;
    if (mv) return mv;
  } catch {
    // ignore outside extension runtime
  }
  return globalThis.__KHORNEFLAKE_VERSION__ || EXT_VERSION;
}

const LANG_OPTIONS = [
  { code: "de", label: "DE", title: "Deutsch" },
  { code: "en", label: "EN", title: "English" },
  { code: "ar", label: "AR", title: "العربية" }
];

export class MeDrawerModule {
  constructor() {
    this.host = null;
    this.shadow = null;
    this.isOpen = false;
    this.currentData = null;
    this._onKeyDown = this._onKeyDown.bind(this);
  }

  detectLoggedInPlayer(fallbackName) {
    const detected = detectCurrentPlayerFromDom(document);
    // Primär die eindeutige 24-Hex-Spieler-ID aus /user/<id>/inventory verwenden,
    // Name als lesbares Label und optionaler Fallback (niemals fremder Default-Name).
    const key = detected.id || detected.name || fallbackName || "";
    const displayName = detected.name || fallbackName || detected.id || "";
    return { key, displayName };
  }

  mount(settings) {
    this._settings = settings;
    if (this.host) {
      const drawer = this.shadow?.querySelector(".we-drawer");
      if (drawer) {
        drawer.dir = isRtlLang() ? "rtl" : "ltr";
        this._syncLangButtons(drawer);
        const closeBtn = drawer.querySelector("#we-drawer-close-btn");
        if (closeBtn) closeBtn.textContent = tr("Schließen", "Close", "إغلاق");
      }
      if (this.isOpen) {
        this.refresh();
      }
      return;
    }
    const { host, shadow } = createShadowHost("me-drawer");
    this.host = host;
    this.shadow = shadow;

    const trigger = document.createElement("button");
    trigger.className = "we-drawer-trigger";
    trigger.type = "button";
    trigger.title = tr("Khorneflake Drawer öffnen (Alt+W)", "Open Khorneflake Drawer (Alt+W)", "فتح لوحة Khorneflake (Alt+W)");
    trigger.innerHTML = `<span class="we-drawer-trigger__dot"></span><span>KF</span>`;
    trigger.addEventListener("click", () => this.toggle(this._settings));

    const langBtnsHtml = LANG_OPTIONS.map(
      (opt) =>
        `<button type="button" class="we-drawer__close" data-we-lang="${opt.code}" title="${opt.title}" style="padding:3px 6px;min-width:26px;">${opt.label}</button>`
    ).join("");

    const drawer = document.createElement("aside");
    drawer.className = "we-drawer";
    drawer.dir = isRtlLang() ? "rtl" : "ltr";
    const versionLabel = `v${getDrawerVersion()}`;
    drawer.innerHTML = `
      <div class="we-drawer__header">
        <div class="we-drawer__title">Khorneflake <span id="we-drawer-version" style="font-size:11px;font-weight:500;opacity:0.7;">${escapeHtml(versionLabel)}</span> · /me</div>
        <div style="display:flex;align-items:center;gap:4px;">
          <div id="we-lang-group" role="group" aria-label="Language" style="display:inline-flex;align-items:center;gap:2px;">${langBtnsHtml}</div>
          <button type="button" class="we-drawer__close" id="we-drawer-close-btn">${escapeHtml(tr("Schließen", "Close", "إغلاق"))}</button>
        </div>
      </div>
      <div class="we-drawer__body" id="we-drawer-body">
        <div class="we-card">${escapeHtml(tr("Lade /me-Daten...", "Loading /me data...", "جاري تحميل بيانات /me..."))}</div>
      </div>
      <div class="we-drawer__footer">
        <span id="we-drawer-source">warera.unikhorne.dev</span>
        <span>Shortcut: Alt+W</span>
      </div>
    `;

    this._syncLangButtons(drawer);
    drawer.querySelector("#we-drawer-close-btn").addEventListener("click", () => this.close());
    drawer.querySelectorAll("[data-we-lang]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const nextLang = btn.getAttribute("data-we-lang");
        if (!nextLang || nextLang === getActiveLang()) return;
        setActiveLang(nextLang);
        await callBackground({ type: "SAVE_SETTINGS", payload: { language: nextLang } });
        drawer.dir = isRtlLang(nextLang) ? "rtl" : "ltr";
        this._syncLangButtons(drawer);
        drawer.querySelector("#we-drawer-close-btn").textContent = tr("Schließen", "Close", "إغلاق");
        window.dispatchEvent(new CustomEvent("warera:settings-changed"));
        await this.refresh();
      });
    });

    shadow.appendChild(trigger);
    shadow.appendChild(drawer);
    document.documentElement.appendChild(host);

    window.addEventListener("keydown", this._onKeyDown);
    this._settings = settings;
  }

  _syncLangButtons(drawer) {
    if (!drawer || typeof drawer.querySelectorAll !== "function") return;
    const active = getActiveLang();
    drawer.querySelectorAll("[data-we-lang]").forEach((btn) => {
      const isActive = btn.getAttribute("data-we-lang") === active;
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
      btn.style.background = isActive ? "rgba(56,189,248,0.28)" : "";
      btn.style.borderColor = isActive ? "rgba(56,189,248,0.75)" : "";
      btn.style.color = isActive ? "#e0f2fe" : "";
    });
  }

  unmount() {
    window.removeEventListener("keydown", this._onKeyDown);
    if (this.host) {
      this.host.remove();
      this.host = null;
      this.shadow = null;
      this.isOpen = false;
    }
  }

  _onKeyDown(ev) {
    if (ev.altKey && (ev.key === "w" || ev.key === "W")) {
      ev.preventDefault();
      this.toggle(this._settings);
    } else if (ev.key === "Escape" && this.isOpen) {
      this.close();
    }
  }

  async toggle(settings) {
    if (this.isOpen) {
      this.close();
    } else {
      await this.open(settings);
    }
  }

  close() {
    this.isOpen = false;
    this.shadow?.querySelector(".we-drawer")?.classList.remove("is-open");
  }

  async open(settings) {
    this._settings = settings || this._settings;
    this.isOpen = true;
    const drawer = this.shadow?.querySelector(".we-drawer");
    drawer?.classList.add("is-open");
    await this.refresh();
  }

  async refresh() {
    const body = this.shadow?.querySelector("#we-drawer-body");
    const sourceEl = this.shadow?.querySelector("#we-drawer-source");
    if (!body) return;

    const { key: playerKey, displayName } = this.detectLoggedInPlayer(this._settings?.playerName);
    if (!playerKey) {
      body.innerHTML = `<div class="we-card"><div class="we-alert we-alert--info">${escapeHtml(tr("Kein Spieler erkannt. Bitte im Spiel anmelden oder Namen im Popup eintragen.", "No player detected. Please sign in or set your name in the popup.", "لم يتم التعرف على اللاعب. يرجى تسجيل الدخول أو إدخال الاسم في الإعدادات."))}</div></div>`;
      return;
    }
    body.innerHTML = `<div class="we-card">${escapeHtml(tr("Lade Daten für", "Loading data for", "جاري تحميل البيانات لـ"))} <strong>${escapeHtml(displayName)}</strong>...</div>`;

    try {
      const [data, updateInfo] = await Promise.all([
        callBackground({ type: "GET_ME", playerKey, displayName }),
        callBackground({ type: "GET_UPDATE_STATUS" }).catch(() => null)
      ]);
      if (data?.player && !data.player.name) {
        data.player.name = displayName;
      }
      this.currentData = data;
      this._render(data, body, sourceEl, updateInfo);
    } catch (err) {
      body.innerHTML = `<div class="we-card"><div class="we-alert we-alert--danger">Fehler beim Laden: ${escapeHtml(err.message)}</div></div>`;
    }
  }

  _render(data, body, sourceEl, updateInfo = null) {
    const p = data.player || {};
    const buildClass = `we-badge--${escapeHtml(p.build || "hybrid")}`;
    const arrow = isRtlLang() ? "←" : "→";
    const alertsHtml = (data.alerts || [])
      .map(
        (a) =>
          `<div class="we-alert we-alert--${escapeHtml(a.severity || "info")}" dir="auto">${escapeHtml(a.label)}</div>`
      )
      .join("") || `<div class="we-alert we-alert--ok" dir="auto">${escapeHtml(tr("Keine offenen Hinweise", "No open alerts", "لا توجد تنبيهات مفتوحة"))}</div>`;

    const updateHtml = updateInfo?.updateAvailable
      ? `
        <div class="we-card" style="border-color:rgba(245,158,11,0.65);background:rgba(245,158,11,0.14);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
            <strong style="color:#fde68a;font-size:12.5px;">${escapeHtml(tr(`Update v${updateInfo.latestVersion} verfügbar`, `Update v${updateInfo.latestVersion} available`, `التحديث v${updateInfo.latestVersion} متاح`))}</strong>
            <a class="we-link" style="font-size:11.5px;font-weight:700;" href="${escapeHtml(safeHttpsUrl(updateInfo.downloadUrl, "https://warera.unikhorne.dev/extension"))}" target="_blank" rel="noopener">${escapeHtml(tr(`Download ${arrow}`, `Download ${arrow}`, `تنزيل ${arrow}`))}</a>
          </div>
          ${updateInfo.notes ? `<div style="font-size:11.5px;color:#e2e8f0;" dir="auto">${escapeHtml(updateInfo.notes)}</div>` : ""}
        </div>
      `
      : "";

    body.innerHTML = `
      ${updateHtml}
      <div class="we-card">
        <div class="we-card__title">${escapeHtml(tr("Dein Status", "Your Status", "حالتك"))}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;">
          <strong style="font-size:15px;color:#f8fafc;">${escapeHtml(p.name)}</strong>
          <span class="we-badge ${buildClass}">${escapeHtml((p.build || "hybrid").toUpperCase())}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;">
          <span class="we-badge">Lvl ${escapeHtml(p.level)}</span>
          <span class="we-badge">Prestige ${formatNumber(p.prestige)}</span>
          <span class="we-badge">${escapeHtml(p.country || "–")}</span>
          ${p.unit?.name ? `<span class="we-badge">${escapeHtml(p.unit.name)}</span>` : ""}
        </div>
        <div style="display:flex;gap:12px;font-size:12px;">
          <a class="we-link" href="${escapeHtml(safeHttpsUrl(data.links?.me, "https://warera.unikhorne.dev/me"))}" target="_blank" rel="noopener">${escapeHtml(tr(`Volles /me ${arrow}`, `Full /me ${arrow}`, `عرض /me كامل ${arrow}`))}</a>
          <a class="we-link" href="${escapeHtml(safeHttpsUrl(data.links?.muster, "https://warera.unikhorne.dev/muster"))}" target="_blank" rel="noopener">${escapeHtml(tr(`MU Muster ${arrow}`, `MU Muster ${arrow}`, `حشد الوحدة ${arrow}`))}</a>
          <a class="we-link" href="${escapeHtml(safeHttpsUrl(data.links?.craft, "https://warera.unikhorne.dev/craft"))}" target="_blank" rel="noopener">${escapeHtml(tr(`Craft ${arrow}`, `Craft ${arrow}`, `التصنيع ${arrow}`))}</a>
        </div>
      </div>

      <div class="we-card">
        <div class="we-card__title">${escapeHtml(tr("Hinweise & Aktionen", "Alerts & Actions", "التنبيهات والإجراءات"))}</div>
        ${alertsHtml}
      </div>

      <div class="we-card">
        <div class="we-card__title">${escapeHtml(tr("Schnellsuche (Spieler)", "Quick Search (Player)", "بحث سريع (لاعب)"))}</div>
        <form class="we-search-row" id="we-quick-search">
          <input class="we-input" id="we-search-input" type="text" placeholder="${escapeHtml(tr("Spielername eingeben...", "Enter player name...", "أدخل اسم اللاعب..."))}" />
          <button class="we-btn" type="submit">${escapeHtml(tr("Prüfen", "Check", "فحص"))}</button>
        </form>
        <div id="we-search-result" style="margin-top:8px;"></div>
      </div>
    `;

    if (sourceEl) {
      sourceEl.innerHTML =
        data.source === "demo"
          ? `<span class="we-badge we-badge--demo">DEMO-DATEN</span>`
          : `<span class="we-badge we-badge--pos">LIVE</span>`;
    }

    const form = body.querySelector("#we-quick-search");
    const input = body.querySelector("#we-search-input");
    const resBox = body.querySelector("#we-search-result");
    form?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      resBox.innerHTML = `<span style="color:#94a3b8;font-size:12px;">Suche ${escapeHtml(q)}...</span>`;
      try {
        const batch = await callBackground({ type: "GET_PLAYERS_BATCH", keys: [q] });
        const found = batch?.players?.[q];
        if (!found) {
          resBox.innerHTML = `<span style="color:#fca5a5;font-size:12px;">Nicht gefunden.</span>`;
          return;
        }
        resBox.innerHTML = `
          <div style="padding:8px;border-radius:7px;background:#020617;border:1px solid rgba(148,163,184,0.2);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <strong>${escapeHtml(found.name)}</strong>
              <span class="we-badge we-badge--${escapeHtml(found.build)}">${escapeHtml(found.build.toUpperCase())}</span>
            </div>
            <div style="font-size:11.5px;color:#94a3b8;margin-bottom:4px;">
              Lvl ${escapeHtml(found.level)} · Prestige ${formatNumber(found.prestige)} · ${escapeHtml(found.country)} · ${escapeHtml(found.unit_name || "Keine MU")}
            </div>
            <a class="we-link" style="font-size:11.5px;" href="${escapeHtml(found.profile_url)}" target="_blank" rel="noopener">${escapeHtml(tr("Auf Unikhorne öffnen →", "Open on Unikhorne →", "فتح في Unikhorne →"))}</a>
          </div>
        `;
      } catch (err) {
        resBox.innerHTML = `<span style="color:#fca5a5;font-size:12px;">Fehler: ${escapeHtml(err.message)}</span>`;
      }
    });
  }
}
