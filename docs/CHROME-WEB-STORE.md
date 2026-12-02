# Chrome Web Store & Firefox AMO: Upload-Checkliste

## 1. Fertige Pakete bauen
```powershell
npm test
npm run package
```
Danach liegen die fertigen Archive unter:
- `dist/khorneflake-chrome-v<version>.zip` (Chrome, Opera GX, Edge, Brave)
- `dist/khorneflake-firefox-v<version>.zip` (Firefox Add-ons / AMO)

## 2. Store-Beschreibung (Copy & Paste)
**Kurzbeschreibung (max. 132 Zeichen):**
> Read-only War Era overlay powered by warera.unikhorne.dev: battle payout & damage, scrap values, SNIPE, craft margins, auctions & /me.

**Ausfuehrliche Beschreibung:**
> Khorneflake brings the public community analytics of warera.unikhorne.dev directly into War Era (app.warera.io) as clean, Shadow-DOM-isolated overlays, with zero setup and no API key required.
>
> Features:
> - Battle Attack/Defend Hover: DPH, Burst, 24h potential, side bonus, bounty, contract payout and net BTC/Hit
> - Mercenary Auctions: Personal BTC/Hit, burst net profit and Break-Even / 1M (including Alliance, SR and Full Order bonuses)
> - Equipment Scrap Value & SNIPE: Scrap floor in BTC on inventory items and green SNIPE highlight on underpriced market offers
> - Craft Modal: Two-line Random vs. Targeted craft margins and live selection summary
> - Market & Cases: 7d price deltas, Case EV valuation, and Case Opening luck balance (actual vs. expected)
> - Workforce: Employee redistribution suggestions inside the Workforce dialog
> - Global /me Drawer (Alt+W), Player Hover-Cards, Profile Intel & MU Muster header
>
> Strict Fair-Play & Read-Only: Khorneflake never automates clicks, trades or gameplay, never reads game session cookies, and only fetches public statistics from warera.unikhorne.dev.

## 3. Tab "Datenschutz" (Berechtigungs-Begruendungen)
- **Einzelzweck (Single Purpose):**
  `Displays read-only game analytics overlays from warera.unikhorne.dev inside app.warera.io.`
- **`storage`:**
  `Stores user-configured overlay module toggles, role presets, and data mode locally in the browser.`
- **Host-Berechtigungen (`app.warera.io`, `warera.io`, `warera.unikhorne.dev`):**
  `Renders read-only Shadow-DOM UI overlays on War Era pages and fetches public JSON statistics from warera.unikhorne.dev.`
- **Remote Code:** `Nein` (alles ist lokal im Paket enthalten).
- **Datennutzung:** Keine personenbezogenen Daten, kein Verkauf, kein Tracking.
- **Datenschutz-URL:** Link auf `PRIVACY.md` im GitHub-Repository.
