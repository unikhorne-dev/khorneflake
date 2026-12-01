# Privacy Policy — Khorneflake

**Last updated:** 2026-12-01

## Summary
**Khorneflake** is a read-only visual overlay extension for the browser game War Era (`app.warera.io`), powered by public community analytics from `warera.unikhorne.dev`.

- **No personal data collection:** Khorneflake does not collect, sell, or share personally identifiable information, browsing history, analytics, or telemetry.
- **No cookies or game sessions:** Khorneflake never reads, modifies, or transmits War Era session cookies, authentication tokens, or `localStorage` data.
- **No automation:** Khorneflake never clicks buttons, places bids, buys/sells items, crafts, or triggers any write action in the game.
- **No external third-party tracking:** No ads, no analytics scripts, no remote code execution.

## Data Processed
1. **Local Extension Preferences (`chrome.storage.local`):**
   - Your chosen module toggles, role presets, data mode (`hybrid` / `live` / `demo`), and optional fallback player name are stored locally in your browser only.
2. **Read-Only Requests to `https://warera.unikhorne.dev`:**
   - When you open pages on `app.warera.io`, the extension's background service worker requests public game statistics (e.g. craft margins, market prices, case EV, public player/MU/battle summaries) from `https://warera.unikhorne.dev/api/*`.
   - When you open your own `/me` drawer, Battle payout hover, Mercenary Auctions, or Workforce dialog, the public in-game player ID or username visible on the page is sent to `warera.unikhorne.dev` solely to fetch the corresponding public statistics.
   - Responses are cached temporarily in memory inside the extension's service worker and are never shared with third parties.

## Permissions Explained
- `storage`: Stores your extension settings locally in your browser.
- `host_permissions` (`https://app.warera.io/*`, `https://warera.io/*`): Injects isolated Shadow-DOM overlays on War Era pages.
- `host_permissions` (`https://warera.unikhorne.dev/*`): Fetches public JSON statistics from the Unikhorne WarEra suite.

## Contact
Questions or privacy requests: via GitHub Issues on `unikhorne-dev/khorneflake` or `https://warera.unikhorne.dev`.
