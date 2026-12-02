// Isolierte CSS-Styles fuer alle Shadow-DOM-Overlays (Unikhorne Dark/Amber Theme)

export const OVERLAY_CSS = `
:host {
  all: initial;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  color: #e2e8f0;
  font-size: 13px;
  line-height: 1.4;
}

*, *::before, *::after {
  box-sizing: border-box;
}

/* --- Gemeinsame Badges & Pills --- */
.we-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.02em;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: #1e293b;
  color: #e2e8f0;
  white-space: nowrap;
}

.we-badge--war { background: rgba(239, 68, 68, 0.16); color: #fca5a5; border-color: rgba(239, 68, 68, 0.35); }
.we-badge--eco { background: rgba(34, 197, 94, 0.16); color: #86efac; border-color: rgba(34, 197, 94, 0.35); }
.we-badge--hybrid { background: rgba(245, 158, 11, 0.18); color: #fcd34d; border-color: rgba(245, 158, 11, 0.4); }
.we-badge--loot { background: rgba(168, 85, 247, 0.18); color: #d8b4fe; border-color: rgba(168, 85, 247, 0.4); }
.we-badge--pos { background: rgba(16, 185, 129, 0.18); color: #6ee7b7; border-color: rgba(16, 185, 129, 0.4); }
.we-badge--neg { background: rgba(239, 68, 68, 0.18); color: #fca5a5; border-color: rgba(239, 68, 68, 0.4); }
.we-badge--warn { background: rgba(245, 158, 11, 0.18); color: #fde68a; border-color: rgba(245, 158, 11, 0.4); }
.we-badge--info { background: rgba(56, 189, 248, 0.18); color: #7dd3fc; border-color: rgba(56, 189, 248, 0.4); }
.we-badge--demo { background: rgba(99, 102, 241, 0.2); color: #c7d2fe; border-color: rgba(99, 102, 241, 0.45); font-size: 10px; }

.we-link {
  color: #fbbf24;
  text-decoration: none;
  font-weight: 600;
}
.we-link:hover {
  text-decoration: underline;
}

/* --- Inline-Balken (Profil & Muster) --- */
.we-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin: 10px 0 14px 0;
  padding: 10px 14px;
  background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%);
  border: 1px solid rgba(245, 158, 11, 0.38);
  border-left: 4px solid #f59e0b;
  border-radius: 10px;
  box-shadow: 0 6px 20px rgba(2, 6, 23, 0.35);
}

.we-bar__group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.we-bar__brand {
  font-weight: 700;
  color: #fbbf24;
  font-size: 12px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.we-metric {
  display: inline-flex;
  flex-direction: column;
  padding: 4px 10px;
  background: rgba(15, 23, 42, 0.65);
  border: 1px solid rgba(148, 163, 184, 0.18);
  border-radius: 7px;
}
.we-metric__label {
  font-size: 10px;
  color: #94a3b8;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.we-metric__value {
  font-size: 14px;
  font-weight: 700;
  color: #f8fafc;
}

/* --- Battle Hover-Popover ueber Attack-/Defend-Buttons --- */
.we-battle-popover {
  position: fixed;
  z-index: 2147483645;
  width: 372px;
  max-width: calc(100vw - 24px);
  padding: 10px 12px;
  background: rgba(11, 17, 32, 0.96);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(245, 158, 11, 0.55);
  border-left: 4px solid #f59e0b;
  border-radius: 10px;
  box-shadow: 0 14px 36px rgba(2, 6, 23, 0.72);
  pointer-events: none;
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 110ms ease, transform 110ms ease;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.we-battle-popover.is-visible {
  opacity: 1;
  transform: translateY(0);
}
.we-battle-popover.is-pinned {
  pointer-events: auto;
}
.we-battle-touch-bar {
  display: none;
  position: fixed;
  left: 10px;
  bottom: 74px;
  z-index: 2147483644;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 999px;
  background: rgba(11, 17, 32, 0.94);
  border: 1px solid rgba(245, 158, 11, 0.55);
  box-shadow: 0 8px 22px rgba(2, 6, 23, 0.65);
  pointer-events: auto;
}
.we-battle-touch-btn {
  appearance: none;
  border: 1px solid rgba(148, 163, 184, 0.32);
  background: #1e293b;
  color: #f8fafc;
  font-size: 11px;
  font-weight: 700;
  padding: 4px 9px;
  border-radius: 999px;
  cursor: pointer;
}
.we-battle-touch-btn.is-active {
  background: rgba(245, 158, 11, 0.24);
  border-color: rgba(245, 158, 11, 0.7);
  color: #fde68a;
}
@media (hover: none), (max-width: 720px) {
  .we-battle-touch-bar {
    display: inline-flex;
    align-items: center;
  }
  .we-battle-popover {
    width: calc(100vw - 20px);
    left: 10px !important;
    bottom: 120px !important;
    top: auto !important;
  }
  .we-drawer {
    width: min(340px, 92vw);
  }
  .we-drawer-trigger {
    top: auto !important;
    bottom: 124px !important;
    height: auto !important;
    padding: 7px 6px !important;
    transform: none !important;
  }
}

/* --- Floating Battle HUD Overlay --- */
.we-battle-hud {
  position: fixed;
  top: 62px;
  right: 540px;
  z-index: 2147483643;
  width: 390px;
  max-width: calc(100vw - 28px);
  background: rgba(11, 17, 32, 0.94);
  backdrop-filter: blur(8px);
  border: 1px solid rgba(245, 158, 11, 0.48);
  border-left: 4px solid #f59e0b;
  border-radius: 11px;
  box-shadow: 0 12px 32px rgba(2, 6, 23, 0.65);
  overflow: hidden;
}
.we-battle-hud__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 7px 11px;
  background: rgba(15, 23, 42, 0.95);
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
  cursor: grab;
  user-select: none;
}
.we-battle-hud__head:active {
  cursor: grabbing;
}
.we-battle-hud__body {
  padding: 9px 11px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.we-battle-hud.is-collapsed .we-battle-hud__body {
  display: none;
}
.we-battle-hud__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.we-battle-hud__toggle {
  background: transparent;
  border: 1px solid rgba(148, 163, 184, 0.28);
  color: #cbd5e1;
  border-radius: 5px;
  padding: 1px 7px;
  font-size: 11px;
  cursor: pointer;
}

/* --- Kompaktes Inventar- & Craft-Micro-Badge (passt in 54px Kacheln!) --- */
.we-micro-badge {
  display: block;
  width: 100%;
  text-align: center;
  padding: 1px 2px;
  margin-top: 2px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(245, 158, 11, 0.38);
  color: #fde68a;
}
.we-micro-badge--pos {
  background: rgba(16, 185, 129, 0.22);
  border-color: rgba(16, 185, 129, 0.5);
  color: #6ee7b7;
}
.we-micro-badge--neg {
  background: rgba(239, 68, 68, 0.22);
  border-color: rgba(239, 68, 68, 0.5);
  color: #fca5a5;
}

/* --- Craft-Modal Summary-Bar (einmalig pro Modal, 100% lesbar) --- */
.we-craft-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin: 8px 0 6px;
  padding: 7px 10px;
  border-radius: 8px;
  background: rgba(15, 23, 42, 0.95);
  border: 1px solid rgba(245, 158, 11, 0.45);
  font-size: 11.5px;
}

/* --- Craft- & Markt-Inline-Chip --- */
.we-craft-chip {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin-top: 4px;
  padding: 3px 7px;
  border-radius: 7px;
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid rgba(148, 163, 184, 0.25);
  font-size: 11px;
  max-width: 100%;
}
.we-craft-chip--compact {
  padding: 2px 5px;
  margin-top: 3px;
  border: none;
  background: transparent;
}
.we-craft-chip__meta {
  color: #94a3b8;
  font-size: 10.5px;
}

/* --- Hover-Card --- */
.we-hover-card {
  position: fixed;
  z-index: 2147483645;
  width: 244px;
  padding: 10px 11px;
  background: rgba(15, 23, 42, 0.96);
  border: 1px solid rgba(245, 158, 11, 0.5);
  border-radius: 10px;
  box-shadow: 0 12px 30px rgba(2, 6, 23, 0.65);
  pointer-events: none;
  opacity: 0;
  transform: translateY(4px);
  transition: opacity 120ms ease, transform 120ms ease;
}
.we-hover-card.is-visible {
  opacity: 1;
  transform: translateY(0);
}
.we-hover-card__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 7px;
}
.we-hover-card__name {
  font-weight: 700;
  font-size: 13.5px;
  color: #f8fafc;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.we-hover-card__grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-bottom: 7px;
}
.we-hover-card__grid .we-metric {
  min-width: 0;
}
.we-hover-card__grid .we-metric__value {
  font-size: 12.5px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.we-hover-card__footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 11px;
  color: #94a3b8;
  border-top: 1px solid rgba(148, 163, 184, 0.15);
  padding-top: 6px;
}
.we-hover-card__footer span:first-child {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* --- Globaler /me Slide-Over Drawer --- */
.we-drawer-trigger {
  position: fixed;
  right: 0;
  top: 42%;
  z-index: 2147483644;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 8px;
  background: #0f172a;
  color: #fbbf24;
  border: 1px solid rgba(245, 158, 11, 0.55);
  border-right: none;
  border-radius: 10px 0 0 10px;
  cursor: pointer;
  font-weight: 700;
  font-size: 11px;
  box-shadow: -4px 6px 18px rgba(2, 6, 23, 0.45);
  transition: background 140ms ease, transform 140ms ease;
}
.we-drawer-trigger:hover {
  background: #1e293b;
  transform: translateX(-2px);
}
.we-drawer-trigger__dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #f59e0b;
}

.we-drawer {
  position: fixed;
  top: 0;
  right: 0;
  height: 100vh;
  width: 340px;
  max-width: 92vw;
  z-index: 2147483646;
  background: #0b1120;
  border-left: 1px solid rgba(245, 158, 11, 0.4);
  box-shadow: -12px 0 36px rgba(2, 6, 23, 0.7);
  display: flex;
  flex-direction: column;
  transform: translateX(100%);
  transition: transform 200ms ease;
}
.we-drawer.is-open {
  transform: translateX(0);
}
.we-drawer__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  background: #0f172a;
  border-bottom: 1px solid rgba(148, 163, 184, 0.16);
}
.we-drawer__title {
  font-weight: 700;
  font-size: 14px;
  color: #fbbf24;
}
.we-drawer__close {
  background: transparent;
  border: 1px solid rgba(148, 163, 184, 0.25);
  color: #cbd5e1;
  border-radius: 6px;
  padding: 3px 8px;
  cursor: pointer;
  font-size: 12px;
}
.we-drawer__close:hover {
  background: #1e293b;
  color: #fff;
}
.we-drawer__body {
  padding: 14px 16px;
  overflow-y: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.we-card {
  background: #0f172a;
  border: 1px solid rgba(148, 163, 184, 0.16);
  border-radius: 10px;
  padding: 12px;
}
.we-card__title {
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: #94a3b8;
  margin-bottom: 8px;
}
.we-alert {
  padding: 8px 10px;
  border-radius: 8px;
  font-size: 12px;
  margin-bottom: 6px;
  border: 1px solid rgba(148, 163, 184, 0.2);
  background: rgba(30, 41, 59, 0.7);
}
.we-alert--warn { border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.12); color: #fde68a; }
.we-alert--danger { border-color: rgba(239, 68, 68, 0.45); background: rgba(239, 68, 68, 0.12); color: #fecaca; }
.we-alert--info { border-color: rgba(56, 189, 248, 0.45); background: rgba(56, 189, 248, 0.12); color: #bae6fd; }
.we-alert--ok { border-color: rgba(16, 185, 129, 0.45); background: rgba(16, 185, 129, 0.12); color: #a7f3d0; }

.we-search-row {
  display: flex;
  gap: 6px;
}
.we-input {
  flex: 1;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid rgba(148, 163, 184, 0.25);
  background: #020617;
  color: #f8fafc;
  font-size: 12.5px;
}
.we-btn {
  padding: 7px 11px;
  border-radius: 7px;
  border: 1px solid rgba(245, 158, 11, 0.5);
  background: rgba(245, 158, 11, 0.18);
  color: #fde68a;
  font-weight: 600;
  font-size: 12px;
  cursor: pointer;
}
.we-btn:hover {
  background: rgba(245, 158, 11, 0.3);
}
.we-drawer__footer {
  padding: 10px 16px;
  border-top: 1px solid rgba(148, 163, 184, 0.14);
  font-size: 11px;
  color: #64748b;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
`;

let sharedStyleSheet = null;

function getSharedStyleSheet() {
  if (sharedStyleSheet) return sharedStyleSheet;
  if (typeof CSSStyleSheet !== "undefined" && "replaceSync" in CSSStyleSheet.prototype) {
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(OVERLAY_CSS);
      sharedStyleSheet = sheet;
      return sheet;
    } catch {
      return null;
    }
  }
  return null;
}

export function createShadowHost(id, tag = "div") {
  const host = document.createElement(tag);
  host.dataset.wareraOverlayId = id;
  const shadow = host.attachShadow({ mode: "closed" });
  const sheet = getSharedStyleSheet();
  if (sheet && Array.isArray(shadow.adoptedStyleSheets)) {
    shadow.adoptedStyleSheets = [sheet];
  } else {
    const style = document.createElement("style");
    style.textContent = OVERLAY_CSS;
    shadow.appendChild(style);
  }
  return { host, shadow };
}

/**
 * Entfernt bereits von React/Next.js aus dem DOM geloeschte Overlay-Hosts aus Tracking-Arrays,
 * damit keine detached ShadowRoots im RAM haengen bleiben.
 */
export function pruneDisconnected(hosts) {
  for (let i = hosts.length - 1; i >= 0; i -= 1) {
    if (!hosts[i]?.isConnected) {
      hosts.splice(i, 1);
    }
  }
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Laesst ausschliesslich https://-URLs zu (verhindert javascript:/data:-Links aus externen Antworten).
 */
export function safeHttpsUrl(rawUrl, fallback = "https://warera.unikhorne.dev") {
  const s = String(rawUrl || "").trim();
  if (/^https:\/\/[^\s"'<>]+$/i.test(s)) return s;
  return fallback;
}

export function formatNumber(num) {
  if (num == null || Number.isNaN(Number(num))) return "–";
  const n = Number(num);
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
