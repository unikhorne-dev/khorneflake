# Khorneflake: War Era Overlay Extension

Read-only browser extension (Manifest V3 for **Chrome, Opera GX, Edge, Brave & Firefox**) bringing public community analytics from **[warera.unikhorne.dev](https://warera.unikhorne.dev)** directly into **[War Era](https://app.warera.io)**, with zero setup and no API key required.

## Features
- **Battle Attack/Defend Hover:** Live DPH, Burst, 24h potential, side bonus (`+35%`/`+20%`), bounty, contract payout and net `BTC/Hit` on hover over the Defend/Attack buttons (auto-refreshes on gear change).
- **Mercenary Auctions (`/battles`):** Personal `BTC/Hit`, burst net profit and Break-Even `/ 1M` using exact Alliance, SR, Bunker, Cap & Full Order bonuses from `/api/contracts`.
- **Inventory Sell or Scrap:** On your own inventory equipment, the scrap floor in BTC, the expected sale price for the exact roll and the verdict Sell or Scrap, by the same rule as /market. Items below 100% durability show the scrap value and the price for a new item, without a verdict. Read-only, no equipment market interaction.
- **Craft Modal:** Two-line Random (`R`) vs. Targeted (`G`) margins per item plus live selection summary.
- **Market & Case Odds:** Compact 7d deltas on resources, Case EV on cases, and live actual-vs-expected luck balance inside the Case Opening dialog.
- **Workforce Redistribution:** Employee move suggestions inside the Workforce dialog (`/api/wirtschaft/moves`).
- **Global `/me` Drawer (`Alt+W`), Player Hover-Cards, Profile Intel & MU Muster Header.**

## Fair Play, Security & Privacy
- **Strictly read-only:** Never automates clicks, trades, crafting, or gameplay.
- **Zero cookies / zero API keys:** Never reads War Era session cookies, auth tokens, or game `localStorage`; only fetches public read-only JSON endpoints from `warera.unikhorne.dev`.
- **Hardened MV3 architecture:** Minimal permissions (`storage` only), explicit `content_security_policy` (`script-src 'self'; object-src 'none'`), `closed` Shadow DOM isolation for panels, HTML escaping (`escapeHtml`), strict `https://` URL validation (`safeHttpsUrl`), and **zero external runtime dependencies**.
- **Self-hosted downloads & Firefox Android:** Available at [warera.unikhorne.dev/extension](https://warera.unikhorne.dev/extension) (Mozilla-signed `.xpi` for Firefox Desktop & Android + `.zip` for Chromium browsers).
- See [PRIVACY.md](PRIVACY.md) for details.

## Development & Packaging
Requires Node.js 20+ (no runtime dependencies).

```bash
npm test      # Run unit tests
npm run build # Build dist/chrome and dist/firefox
npm run package # Build store-ready ZIP archives in dist/
npm run demo  # Start local interactive demo sandbox
```

- **Chrome / Opera GX / Edge:** Load `dist/chrome` unpacked via `chrome://extensions` (or `opera://extensions`).
- **Firefox:** Load `dist/firefox/manifest.json` via `about:debugging`.
- **Store upload checklist:** See [docs/CHROME-WEB-STORE.md](docs/CHROME-WEB-STORE.md).

## License
MIT (see [LICENSE](LICENSE)).
