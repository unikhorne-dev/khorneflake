# Khorneflake auf Android (Firefox für Android & Chromium-Mobile-Browser)

Khorneflake ist vollständig für Touch-Displays optimiert (`🛡 Def` / `⚔ Atk` Tap-Leiste im Kampf, mobile-taugliche Overlays ohne Hover-Zwang, responsive Drawer-Breite) und bringt im Firefox-Build `gecko_android` (`>= 120.0`) sowie Self-Hosted-Auto-Update (`update_url`) bereits mit.

---

## Weg A: Firefox für Android (1-Klick-Install + Auto-Update über `warera.unikhorne.dev`)

Mozilla erlaubt es, Add-ons **kostenlos und ohne Store-Listung** (*„On your own“ / Unlisted*) signieren zu lassen. Die signierte `.xpi`-Datei wird anschließend einfach auf `warera.unikhorne.dev/static/extension/` abgelegt. Firefox für Android installiert sie dann direkt per Antippen und aktualisiert sie automatisch.

### Einmalig signieren (ca. 2 Minuten)
1. Kostenloses Entwicklerkonto auf https://addons.mozilla.org/developers/ erstellen.
2. **„Submit a New Add-on“** → **„On your own“ (Self-distributed)** wählen.
3. Die gebaute `dist/khorneflake-firefox-vX.Y.Z.zip` hochladen (Source-Code wird automatisch geprüft; keine Review-Wartezeit für Unlisted-Builds).
4. Die fertige signierte **`khorneflake-vX.Y.Z.xpi`** herunterladen und in `warera-tools/warera-stats/static/extension/` ablegen.
5. `warera-tools/warera-stats/static/extension/firefox-updates.json` aktualisieren:
   ```json
   {
     "addons": {
       "khorneflake@unikhorne.dev": {
         "updates": [
           {
             "version": "<version>",
             "update_link": "https://warera.unikhorne.dev/static/extension/khorneflake-v<version>.xpi"
           }
         ]
       }
     }
   }
   ```

### Installation für Android-Spieler (Firefox)
1. In **Firefox für Android** auf `https://warera.unikhorne.dev/extension` gehen.
2. Auf die signierte **`.xpi`** tippen → **„Hinzufügen“** bestätigen.
3. `https://app.warera.io` öffnen und im Menü **„Zum Startbildschirm hinzufügen“** wählen. Ab sofort startet War Era wie eine App inkl. aller Khorneflake-Overlays.

---

## Weg B: Sofort ohne Signierung (Lemur Browser / Mises Browser / Edge Canary)
1. `khorneflake-chrome-vX.Y.Z.zip` von `https://warera.unikhorne.dev/extension` herunterladen.
2. Im Browser unter **Erweiterungen → Entwicklermodus → `.zip` / entpackten Ordner laden** auswählen.
3. `https://app.warera.io` öffnen, fertig.
