# Privacy Policy: Khorneflake

**Last updated:** 2026-12-02

## Summary
**Khorneflake** is a read-only visual overlay extension for the browser game War Era (`app.warera.io`), powered by public community analytics from `warera.unikhorne.dev`.

- **No personal data collection:** Khorneflake does not collect, sell, or share personally identifiable information, browsing history, analytics, or telemetry.
- **No cookies or game sessions:** Khorneflake never reads, modifies, or transmits War Era session cookies or authentication tokens.
- **No automation:** Khorneflake never clicks buttons, places bids, buys/sells items, crafts, or triggers any write action in the game.
- **No external third-party tracking:** No ads, no analytics scripts, no remote code execution.

## Data Processed
1. **Local Extension Preferences:**
   - In the browser extension (`chrome.storage.local`): Your chosen module toggles, role presets, language (`auto` / `de` / `en` / `ar`), data mode (`live` / `demo`), optional fallback player name, and the last update-check timestamp are stored locally in your browser only.
   - In the optional userscript build (`khorneflake.user.js`): Because userscripts do not have `chrome.storage.local`, those same extension preferences are stored in `localStorage` on `app.warera.io` under the dedicated key `khorneflake_userscript_settings`. Game keys in `localStorage` are never read or modified.
2. **Read-Only Requests to `https://warera.unikhorne.dev`:**
   - Every API request sends the header `X-Warera-Ext: <version>` so the server can identify the extension version.
   - **On-demand page lookups:** Opening a profile (`/user/<id>`), military unit (`/mu/<id>`), battle (`/battle/<id>`), battles list (`/battles`), market (`/market`), inventory, or craft/workforce dialog triggers read-only requests to `https://warera.unikhorne.dev/api/*` with the public IDs visible on that page.
   - **Hover cards:** Hovering over a player link triggers a single on-demand lookup for that player's public ID/username. Players are never preloaded in bulk on page navigation.
   - **Personal overlays:** Opening your `/me` drawer, Battle payout hover, Mercenary Auctions, or Workforce dialog sends the public in-game player ID or username visible on the page to `warera.unikhorne.dev` solely to fetch the corresponding public statistics.
   - **Update check:** On startup and at most once every 6 hours, the background service worker requests `GET https://warera.unikhorne.dev/api/extension/latest` (no player data is sent) to check whether a newer release is available.
   - Responses are cached temporarily in memory inside the extension's service worker and are never shared with third parties.

## Permissions Explained
- `storage`: Stores your extension settings locally in your browser.
- `host_permissions` (`https://app.warera.io/*`, `https://warera.io/*`): Injects isolated overlays on War Era pages.
- `host_permissions` (`https://warera.unikhorne.dev/*`): Fetches public JSON statistics and release metadata from the Unikhorne WarEra suite.

## Contact
Questions or privacy requests: via GitHub Issues on `unikhorne-dev/khorneflake` or `https://warera.unikhorne.dev`.
