// Mini-SPA fuer die lokale Vorfuehrung des echten Extension-Overlay-Codes.

import { bootWareraOverlay } from "../extension/content/main.js";
import { callBackground } from "../extension/content/bridge.js";

const view = document.getElementById("app-view");
const navLinks = [...document.querySelectorAll("#main-nav a")];

const VIEWS = {
  "/rankings": () => `
    <h1>Woechentliche Rangliste</h1>
    <p style="color:#9ca3af;">Fahre mit der Maus ueber einen Spielernamen, um die Shadow-DOM-Hover-Card zu testen, oder klicke fuer das Profil.</p>
    <table>
      <thead>
        <tr><th>#</th><th>Spieler</th><th>Land</th><th>Einheit</th><th>Schaden (Woche)</th></tr>
      </thead>
      <tbody>
        <tr><td>1</td><td><a class="player-link" href="#/user/Valkyrie">Valkyrie</a></td><td>DE</td><td><a class="player-link" href="#/unit/iron-vanguard">Iron Vanguard</a></td><td>1.420.000</td></tr>
        <tr><td>2</td><td><a class="player-link" href="#/user/Unikhorne">Unikhorne</a></td><td>DE</td><td><a class="player-link" href="#/unit/iron-vanguard">Iron Vanguard</a></td><td>980.500</td></tr>
        <tr><td>3</td><td><a class="player-link" href="#/user/Mercantil">Mercantil</a></td><td>AT</td><td><a class="player-link" href="#/unit/alpine-guard">Alpine Guard</a></td><td>610.200</td></tr>
        <tr><td>4</td><td><a class="player-link" href="#/user/ShadowBroker">ShadowBroker</a></td><td>PL</td><td>Night Owls</td><td>488.900</td></tr>
      </tbody>
    </table>
  `,

  "/craft": () => `
    <h1>Crafting & Produktion</h1>
    <p style="color:#9ca3af;">Unter jedem Rezept blendet das Craft-Overlay automatisch Kosten, Marktpreis, Netto-Marge und 7d-Trend ein.</p>
    <div class="grid">
      <div class="item-card" data-craft-item="steel">
        <h3>Steel</h3>
        <p>Rezept: 2x Iron + 1x Coal</p>
      </div>
      <div class="item-card" data-craft-item="ammo_heavy">
        <h3>Heavy Ammo</h3>
        <p>Rezept: 1x Steel + 2x Lead</p>
      </div>
      <div class="item-card" data-craft-item="rifle_q4">
        <h3>Q4 Rifle</h3>
        <p>Rezept: 5x Steel + 2x Parts</p>
      </div>
      <div class="item-card" data-craft-item="concrete">
        <h3>Concrete</h3>
        <p>Rezept: 3x Limestone</p>
      </div>
      <div class="item-card" data-craft-item="rations_q3">
        <h3>Q3 Rations</h3>
        <p>Rezept: 4x Grain</p>
      </div>
    </div>
  `,

  "/market": () => `
    <h1>Markt & Cases</h1>
    <p style="color:#9ca3af;">An Rohstoffen zeigt das Markt-Overlay die 7d-Preisabweichung; an Cases den erwarteten Fair Value (EV) vs. Kaufpreis.</p>
    <div class="grid">
      <div class="item-card" data-market-item="steel">
        <h3>Steel</h3>
        <p>Angebot: 14.2 · 24h Vol: 18.400</p>
      </div>
      <div class="item-card" data-market-item="ammo_heavy">
        <h3>Heavy Ammo</h3>
        <p>Angebot: 26.0 · 24h Vol: 9.200</p>
      </div>
      <div class="item-card" data-market-item="rations_q3">
        <h3>Q3 Rations</h3>
        <p>Angebot: 7.1 · 24h Vol: 24.100</p>
      </div>
      <div class="item-card" data-case-key="case_tactical">
        <h3>Tactical Case</h3>
        <p>Kaufpreis: 82.0</p>
      </div>
      <div class="item-card" data-case-key="case_elite">
        <h3>Elite War Case</h3>
        <p>Kaufpreis: 235.0</p>
      </div>
    </div>
  `
};

function renderBattle(battleId) {
  return `
    <header data-warera-battle-header>
      <h1>Schlacht: Battle of Silesia (${battleId})</h1>
      <p style="color:#9ca3af;margin:0;">Runde 4 · DE vs. PL (darunter injiziert das Plugin die Battle-Payout-Leiste).</p>
    </header>
    <div style="margin-top:18px;color:#d1d5db;">
      <p>Aktive Top-Kaempfer: <a class="player-link" href="#/user/Valkyrie">Valkyrie</a>, <a class="player-link" href="#/user/Unikhorne">Unikhorne</a>, <a class="player-link" href="#/user/ShadowBroker">ShadowBroker</a></p>
    </div>
  `;
}

function renderProfile(name) {
  return `
    <header data-warera-profile-header>
      <h1>Spielerprofil: ${name}</h1>
      <p style="color:#9ca3af;margin:0;">Oeffentliche Uebersicht in app.warera.io (darunter injiziert das Plugin die Unikhorne-Intel-Leiste).</p>
    </header>
    <div style="margin-top:18px;color:#d1d5db;">
      <p>Letzte Aktivitaeten, Unternehmen und Schlacht-Historie stehen hier im regulaeren Spiel-Layout.</p>
      <p>Verwandte Spieler: <a class="player-link" href="#/user/Unikhorne">Unikhorne</a>, <a class="player-link" href="#/user/Mercantil">Mercantil</a>, <a class="player-link" href="#/user/Valkyrie">Valkyrie</a></p>
    </div>
  `;
}

function renderUnit(unitKey) {
  const title = unitKey === "alpine-guard" ? "Alpine Guard" : "Iron Vanguard";
  return `
    <header data-warera-unit-header>
      <h1>Military Unit: ${title}</h1>
      <p style="color:#9ca3af;margin:0;">MU-Uebersicht in app.warera.io (darunter injiziert das Plugin die Muster-Summary-Bar).</p>
    </header>
    <div style="margin-top:18px;">
      <h2>Mitglieder-Auszug</h2>
      <ul>
        <li><a class="player-link" href="#/user/Valkyrie">Valkyrie</a> (Commander)</li>
        <li><a class="player-link" href="#/user/Unikhorne">Unikhorne</a> (Officer)</li>
        <li><a class="player-link" href="#/user/Mercantil">Mercantil</a> (Member)</li>
      </ul>
    </div>
  `;
}

function renderRoute() {
  const hash = location.hash || "#/rankings";
  const path = hash.startsWith("#") ? hash.slice(1) : "/rankings";

  for (const a of navLinks) {
    a.classList.toggle("active", a.getAttribute("href") === hash);
  }

  if (VIEWS[path]) {
    view.innerHTML = VIEWS[path]();
  } else if (path.startsWith("/user/")) {
    view.innerHTML = renderProfile(decodeURIComponent(path.slice(6)));
  } else if (path.startsWith("/unit/")) {
    view.innerHTML = renderUnit(decodeURIComponent(path.slice(6)));
  } else if (path.startsWith("/battle/")) {
    view.innerHTML = renderBattle(decodeURIComponent(path.slice(8)));
  } else {
    view.innerHTML = VIEWS["/rankings"]();
  }

  window.dispatchEvent(new CustomEvent("warera:route-change"));
}

async function setupDemoToggles() {
  const container = document.getElementById("demo-toggles");
  const settings = await callBackground({ type: "GET_SETTINGS" });
  const labels = {
    meDrawer: "/me-Drawer",
    playerOverlay: "Profil",
    hoverCards: "Hover",
    craftOverlay: "Craft",
    marketOverlay: "Markt",
    musterOverlay: "Muster",
    battleOverlay: "Battle"
  };

  container.innerHTML = Object.entries(labels)
    .map(
      ([k, label]) =>
        `<label><input type="checkbox" data-mod="${k}" ${settings.modules[k] ? "checked" : ""}/> ${label}</label>`
    )
    .join("");

  container.addEventListener("change", async (ev) => {
    const key = ev.target?.dataset?.mod;
    if (!key) return;
    await callBackground({
      type: "SAVE_SETTINGS",
      payload: { modules: { [key]: ev.target.checked } }
    });
    window.dispatchEvent(new CustomEvent("warera:settings-changed"));
  });
}

window.addEventListener("hashchange", renderRoute);

(async () => {
  if (!location.hash) location.hash = "#/rankings";
  renderRoute();
  await setupDemoToggles();
  await bootWareraOverlay();
})();
