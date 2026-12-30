// Browser-Smokes: Hamburger, Glocke und Navigations-Drawer (Auftrag 1, P6, 2026-10-17).
//
// Betreiberentscheidung: auf mobilen Ansichten links oben wieder das Hamburger-Symbol, rechts oben
// die Glocke (vorher die Textknöpfe „Menü" und „Benachrichtigungen"). Zugleich
// behoben: Escape schließt den Drawer, der Fokus wandert hinein und kehrt zurück, ein geschlossener
// Drawer ist per Tab nicht erreichbar, aria-expanded und aria-controls sind verdrahtet.
// Der Desktop behält die Textnavigation. Seit Paket G (Betreiberentscheidung D9, 2026-10-23) steht
// die Glocke auf JEDER Seite als Symbol; ungelesene Meldungen zeigt ein roter Punkt ohne Zahl, die
// Zahl steht nur im zugänglichen Namen und im Tooltip.
//
// Echter Dev-Server und Chromium; alle Backendrufe abgefangen, kontrollierte Testdaten.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5278, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const KUNDE = {
  id: 1, email: "kunde@example.com", company_name: "Testfirma", name: "Test Kunde",
  role: "customer", status: "approved", country: "DE", zip: "10115", customer_number: "CE-K-10030",
};
const ADMIN = { ...KUNDE, id: 2, email: "admin@example.com", name: "Test Admin", role: "admin" };

let server, browser;

async function neueSeite(pfad, { user = KUNDE, breite = 390, ungelesen = 3, touch = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: breite, height: 800 }, hasTouch: touch, isMobile: touch });
  await ctx.route("**/api.confidaraexpress.de/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/kundenbereich")) return json({ user });
    if (p.includes("/notifications/unread-count")) return json({ unreadCount: ungelesen, snapshotAt: "" });
    if (p.includes("/notifications")) return json({ notifications: [], unreadCount: ungelesen, snapshotAt: "", pagination: {} });
    return json({ items: [], users: [], shipments: [], invoices: [], drafts: [], addresses: [], summary: null, pagination: { total: 0 } });
  });
  const page = await ctx.newPage();
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  await page.goto(`${BASE}${pfad}`, { waitUntil: "networkidle" });
  return { ctx, page, fehler };
}

// visibilityProperty: ein geschlossener Drawer ist per `visibility: hidden` verborgen — ohne die
// Option meldet checkVisibility() ihn als sichtbar.
const sichtbar = (page, sel) => page.locator(sel).first().evaluate((el) => el.checkVisibility({ visibilityProperty: true }));
const aktivImDrawer = (page, drawerId) => page.evaluate((id) => {
  const d = document.getElementById(id);
  return !!d && d.contains(document.activeElement);
}, drawerId);

test.before(async () => {
  server = spawn("npm", ["run", "dev", "--", "--port", String(PORT), "--strictPort"],
    { cwd: process.cwd(), stdio: ["ignore", "pipe", "pipe"], ...DEV_SERVER_SPAWN });
  await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error("Dev-Server startet nicht")), 60000);
    server.stdout.on("data", (d) => { if (String(d).includes("ready in") || String(d).includes("Local:")) { clearTimeout(t); setTimeout(res, 900); } });
  });
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  stopDevServer(server, "SIGTERM");
});

test("1 — Kunde 390 px: Hamburger links, Glocke rechts, Punkt an der Glocke, Namen unverändert", async () => {
  const { ctx, page, fehler } = await neueSeite("/dashboard");
  const menue = page.locator('.mobile-topbar button[aria-label="Menü – Navigation öffnen"]');
  const glocke = page.locator('.mobile-topbar button.ntf-bell');
  await menue.waitFor({ state: "visible", timeout: 20000 });
  assert.equal((await menue.innerText()).trim(), "", "der Menüknopf zeigt Text statt des Symbols");
  assert.equal(await menue.locator("svg").count(), 1, "kein Hamburger-Symbol");
  assert.equal(await glocke.getAttribute("aria-label"), "Benachrichtigungen, 3 ungelesen");
  assert.equal(await glocke.locator("svg").count(), 1, "keine Glocke");
  assert.equal(await glocke.locator(".ntf-dot").count(), 1, "der Punkt fehlt");
  assert.equal((await glocke.innerText()).trim(), "", "an der Glocke steht sichtbarer Text oder eine Zahl");
  assert.equal(await glocke.getAttribute("title"), "Benachrichtigungen, 3 ungelesen", "der Tooltip nennt die Zahl nicht");
  const lage = await page.evaluate(() => {
    const m = document.querySelector(".mobile-topbar .hamburger-btn").getBoundingClientRect();
    const g = document.querySelector(".mobile-topbar .ntf-bell").getBoundingClientRect();
    const z = document.querySelector(".mobile-topbar .ntf-dot").getBoundingClientRect();
    return { mLinks: m.left, gRechts: window.innerWidth - g.right, mW: m.width, mH: m.height, gW: g.width, gH: g.height,
             zImKnopf: z.left >= g.left - 1 && z.right <= g.right + 1 && z.top >= g.top - 1 };
  });
  assert.ok(lage.mLinks < 60 && lage.gRechts < 60, "Menü und Glocke stehen nicht in den Ecken");
  for (const [n, w] of [["Menü", lage.mW], ["Menü", lage.mH], ["Glocke", lage.gW], ["Glocke", lage.gH]]) assert.ok(w >= 44, `${n}: ${w} px`);
  assert.ok(lage.zImKnopf, "der Punkt sitzt nicht an der Glocke");
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("2 — Kunde: Drawer mit aria-expanded/aria-controls, Fokus hinein, Escape schließt, Fokus zurück", async () => {
  const { ctx, page } = await neueSeite("/dashboard");
  const menue = page.locator('.mobile-topbar button[aria-label="Menü – Navigation öffnen"]');
  await menue.waitFor({ state: "visible", timeout: 20000 });
  const ziel = await menue.getAttribute("aria-controls");
  assert.equal(ziel, "ce-kundennavigation");
  assert.equal(await menue.getAttribute("aria-expanded"), "false");
  // Geschlossen: der Drawer ist unsichtbar und per Tab nicht erreichbar.
  assert.equal(await sichtbar(page, `#${ziel}`), false, "der geschlossene Drawer ist sichtbar");
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    assert.equal(await aktivImDrawer(page, ziel), false, "Tab erreicht den geschlossenen Drawer");
  }
  await menue.click();
  await page.waitForFunction((id) => document.getElementById(id).contains(document.activeElement), ziel, { timeout: 3000 });
  assert.equal(await menue.getAttribute("aria-expanded"), "true");
  // Tab bleibt im geöffneten Drawer.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press("Tab");
    assert.equal(await aktivImDrawer(page, ziel), true, "der Fokus verlässt den geöffneten Drawer");
  }
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.classList.contains("hamburger-btn"), null, { timeout: 3000 });
  assert.equal(await menue.getAttribute("aria-expanded"), "false");
  await page.waitForTimeout(500);
  assert.equal(await sichtbar(page, `#${ziel}`), false, "Escape schließt den Drawer nicht");
  await ctx.close();
});

test("3 — Glocke: öffnet das Mitteilungsfenster mit aria-controls, Escape schließt", async () => {
  const { ctx, page } = await neueSeite("/dashboard");
  const glocke = page.locator('.mobile-topbar button.ntf-bell');
  await glocke.waitFor({ state: "visible", timeout: 20000 });
  assert.equal(await glocke.getAttribute("aria-expanded"), "false");
  await glocke.click();
  const panelId = await glocke.getAttribute("aria-controls");
  assert.ok(panelId, "aria-controls fehlt am geöffneten Knopf");
  assert.equal(await page.locator(`#${panelId}[role="dialog"]`).count(), 1, "aria-controls zeigt nicht auf das Fenster");
  assert.equal(await glocke.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Escape");
  await page.waitForFunction((id) => !document.getElementById(id), panelId, { timeout: 3000 });
  await ctx.close();
});

// Bewusste Ankeränderung (Admin-App 2026-11-22, D4): den Drawer öffnet „Mehr“ in der unteren Leiste; oben steht die Suche.
test("4 — Admin 390 px: „Mehr“ mit Zustand, Drawer schließt per Escape und gibt den Fokus zurück", async () => {
  const { ctx, page, fehler } = await neueSeite("/admin", { user: ADMIN });
  const menue = page.locator(".adm-tabs button.adm-tab-mehr");
  await menue.waitFor({ state: "visible", timeout: 20000 });
  assert.equal((await menue.innerText()).trim(), "Mehr");
  assert.equal(await menue.locator("svg").count(), 1, "kein Symbol");
  assert.equal(await page.locator(".adm-topbar a.adm-topbar-suche[aria-label]").count(), 1, "keine Suche in der Kopfleiste");
  assert.equal(await menue.getAttribute("aria-controls"), "ce-adminnavigation");
  assert.equal(await sichtbar(page, "#ce-adminnavigation"), false, "die geschlossene Adminsidebar ist sichtbar");
  await menue.click();
  await page.waitForFunction(() => document.getElementById("ce-adminnavigation").contains(document.activeElement), null, { timeout: 3000 });
  assert.equal(await menue.getAttribute("aria-expanded"), "true");
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.classList.contains("adm-tab-mehr"), null, { timeout: 3000 });
  assert.equal(await menue.getAttribute("aria-expanded"), "false");
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("5 — Desktop 1440 px: Textnavigation bleibt, Glocke als Symbol mit Punkt, kein Hamburger", async () => {
  const { ctx, page } = await neueSeite("/dashboard?page=shipments", { breite: 1440, touch: false });
  await page.waitForSelector("#ce-kundennavigation", { timeout: 20000 });
  assert.equal(await sichtbar(page, "#ce-kundennavigation"), true, "die Sidebar ist auf dem Desktop unsichtbar");
  assert.equal(await sichtbar(page, ".mobile-topbar .hamburger-btn"), false, "der Hamburger erscheint auf dem Desktop");
  const desktopGlocke = page.locator('button.ntf-bell:not(.ntf-bell-topbar)').first();
  await desktopGlocke.waitFor({ state: "visible", timeout: 10000 });
  assert.equal((await desktopGlocke.innerText()).trim(), "", "der Desktop zeigt Text statt des Symbols");
  assert.equal(await desktopGlocke.locator("svg").count(), 1, "keine Glocke");
  assert.equal(await desktopGlocke.locator(".ntf-dot").count(), 1, "der Punkt fehlt");
  assert.equal(await desktopGlocke.getAttribute("aria-label"), "Benachrichtigungen, 3 ungelesen");
  assert.equal(await desktopGlocke.getAttribute("title"), "Benachrichtigungen, 3 ungelesen");
  const mass = await desktopGlocke.evaluate((b) => { const r = b.getBoundingClientRect(); return { w: r.width, h: r.height }; });
  assert.deepEqual(mass, { w: 40, h: 40 }, "die Desktop-Glocke ist kein 40-px-Knopf");
  await ctx.close();
});

test("5b — keine ungelesene Meldung: kein Punkt, Name ohne Zahl; zwölf ungelesene: Punkt ohne Zahl", async () => {
  for (const breite of [1440, 390]) {
    const desktop = breite > 860;
    const sel = desktop ? "button.ntf-bell:not(.ntf-bell-topbar)" : ".mobile-topbar button.ntf-bell";
    {
      const { ctx, page, fehler } = await neueSeite("/dashboard?page=shipments", { breite, touch: !desktop, ungelesen: 0 });
      const glocke = page.locator(sel).first();
      await glocke.waitFor({ state: "visible", timeout: 20000 });
      // Der Zähler kommt per Abfrage; erst nach deren Antwort ist „kein Punkt“ eine Aussage.
      await page.waitForTimeout(600);
      assert.equal(await glocke.locator(".ntf-dot").count(), 0, `${breite} px: Punkt trotz null ungelesener Meldungen`);
      assert.equal(await glocke.getAttribute("aria-label"), "Benachrichtigungen", `${breite} px: Name ohne Zahl erwartet`);
      assert.deepEqual(fehler, []);
      await ctx.close();
    }
    {
      const { ctx, page, fehler } = await neueSeite("/dashboard?page=shipments", { breite, touch: !desktop, ungelesen: 12 });
      const glocke = page.locator(sel).first();
      await glocke.waitFor({ state: "visible", timeout: 20000 });
      await glocke.locator(".ntf-dot").waitFor({ state: "visible", timeout: 10000 });
      assert.equal(await glocke.getAttribute("aria-label"), "Benachrichtigungen, 12 ungelesen");
      assert.equal((await glocke.innerText()).trim(), "", `${breite} px: eine Zahl steht sichtbar an der Glocke`);
      assert.equal(await page.locator(".ntf-badge").count(), 0, "der alte Zähler ist zurück");
      assert.deepEqual(fehler, []);
      await ctx.close();
    }
  }
});
