// tests/e2e/suchdatenschutz.test.mjs — Suchtexte der Verwaltung und des Partnerportals bleiben im Tab.
//
// Ein synthetisches Suchwort läuft durch jede freie Suche. Es darf nur im Body der Suchanfrage und auf dem Bildschirm
// vorkommen — nie in einer Adresse (Seite, Verlauf, Verweis, Anfrage, Referer) und nie in einem Browserspeicher.
// Zurück aus einem Detail, Statusfilter und Seite bleiben; Neuladen und Abmelden vergessen das Wort.
// Alle Antworten kommen aus der Attrappe: kein Backend, kein Konto, keine echte Person.
// Run: node --test tests/e2e/suchdatenschutz.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";

const PORT = 5877, BASE = `http://127.0.0.1:${PORT}`;
const WORT = "zzsynth7f3k";
const HINWEIS = "Die Suche ist gerade nicht verfügbar. Sie sehen die Liste ohne Suchbegriff. Bitte versuchen Sie es später erneut.";
const KENNUNG = "s=[0-9a-f]{16}";

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const ADMIN = { id: 1, email: "admin@example.test", company_name: "Beispiel", name: "Anna Admin", role: "admin", status: "approved", country: "DE" };
const PARTNER = { id: 42, email: "partner@example.test", company_name: "Beispiel Vertrieb", name: "Petra Partner", role: "sales_partner", status: "approved" };
const KUNDEN = [
  { id: 311, role: "customer", customer_number: "CE-K-1", status: "approved", company_name: `${WORT} GmbH`, name: "Max Muster", email: "max@example.test" },
  { id: 312, role: "customer", customer_number: "CE-K-2", status: "approved", company_name: "Andere GmbH", name: "Eva Muster", email: "eva@example.test" },
];
const TICKETS = Array.from({ length: 30 }, (_, i) => ({ id: 900 + i, ticketNumber: `CE-SUP-${900 + i}`, category: "invoice", subjectPreview: `Anfrage ${i}`,
  status: "open", statusLabel: "Offen", revision: 1, createdAt: "2026-12-20T09:00:00Z", customer: { id: 311, companyName: "Beispiel GmbH" } }));
const PARTNERZEILEN = [5, 6].map((id) => ({ id, name: `Partner ${id}`, email: `p${id}@example.test`, companyName: `Vertrieb ${id}`, status: "active",
  loginStatus: "approved", activeSince: "2026-03-01", customersCount: 1, packagesLastMonth: 2, createdAt: "2026-02-20T09:30:00Z" }));
const PARTNERKUNDEN = [`${WORT} GmbH`, "Andere GmbH"].map((companyName, i) => ({ ref: `K-${i}`, companyName, assignedSince: "2026-05-02",
  accountStatus: "active", currentMonth: { shipments: 1, packages: 1 }, previousMonth: { shipments: 1, packages: 1, active: true } }));

let server, browser;

/* Attrappe und Spur einer Seite. `ohneSuche`: ein Server, der die neuen Suchwege nicht kennt (404). */
async function oeffne({ user = ADMIN, ohneSuche = false } = {}) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const spur = { adressen: [], koerper: [], gelesen: [], fehler: [] };
  page.on("pageerror", (e) => spur.fehler.push(String(e)));
  page.on("framenavigated", (f) => spur.adressen.push(f.url()));
  page.on("request", (r) => {
    spur.adressen.push(r.url());
    const referer = r.headers().referer;
    if (referer) spur.adressen.push(referer);
  });
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, m = req.method();
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) }).catch(() => {});
    if (p.endsWith("/kundenbereich")) return json({ user });
    if (p.endsWith("/admin/search") || /\/(support-requests|sales-partners|customers|sources)\/search$/.test(p)) {
      const body = m === "POST" ? req.postDataJSON() : null;
      spur.koerper.push([`${m} ${p.replace(/^.*?\/admin/, "/admin")}`, body]);
      if (ohneSuche) return json({ error: "Nicht gefunden." }, 404);
      if (p.endsWith("/admin/search")) return json({ types: ["customers"], shipments: [], invoices: [],
        customers: [{ id: 311, customerNumber: "CE-K-1", status: "approved", company: "Beispiel GmbH", name: "Max Muster", email: "max@example.test" }] });
      if (p.endsWith("/support-requests/search")) {
        const ab = Number(body.offset || 0);
        return json({ supportRequests: TICKETS.slice(ab, ab + 25), pagination: { total: TICKETS.length } });
      }
      if (p.endsWith("/sales-partners/search")) return json({ partners: PARTNERZEILEN.slice(0, 1), total: 1, limit: 25, offset: 0 });
      if (p.endsWith("/customers/search")) return json({ customers: [{ id: 311, customerNumber: "CE-K-1", status: "approved",
        recipient: { company: "Beispiel GmbH", name: "Max Muster", email: "max@example.test", street: "Weg 1", zip: "20457", city: "Hamburg", country: "DE" } }] });
      return json({ sources: [] });
    }
    if (m === "GET") spur.gelesen.push(`${p.replace(/^.*?\/admin/, "/admin")}${url.search}`);
    if (p.endsWith("/admin/support-requests")) return json({ supportRequests: TICKETS.slice(0, 25), pagination: { total: TICKETS.length } });
    if (p.endsWith("/admin/sales-partners")) return json({ partners: PARTNERZEILEN, total: 2, limit: 25, offset: 0 });
    if (p.endsWith("/admin/users")) return json({ users: KUNDEN, pagination: { total: 2 } });
    if (p.endsWith("/admin/manual-invoices/status")) return json({ issuer: { ready: true, missingFields: [], placeholderFields: [], legalFormFields: [] },
      vatRate: { ok: true, ratePercent: 19 }, taxCases: ["domestic_standard"], domesticCountry: "DE", limits: { paymentTermDefaultDays: 7, paymentTermMaxDays: 60 } });
    if (p.endsWith("/sales-partner/me/customers")) return json({ customers: PARTNERKUNDEN });
    return json({});
  });
  await page.addInitScript(() => { if (!sessionStorage.getItem("ausgeloggt")) localStorage.setItem("ce_token", "e2e-token"); });
  return { page, spur };
}

/** Das Wort steht in keiner Adresse und in keinem Speicher dieser Seite. */
async function pruefeSpur(page, spur, wo) {
  const stand = await page.evaluate(async () => {
    const lager = (s) => JSON.stringify(Object.entries(s));
    const ablagen = [];
    for (const name of await caches.keys()) for (const r of await (await caches.open(name)).keys()) ablagen.push(r.url);
    return {
      adresse: location.href, titel: document.title, verlauf: JSON.stringify(history.state), cookies: document.cookie,
      lokal: lager(localStorage), sitzung: lager(sessionStorage), ablagen: ablagen.join(" "),
      datenbanken: JSON.stringify(await indexedDB.databases()),
      verweise: [...document.querySelectorAll("a[href]")].map((a) => a.href).join(" "),
      ressourcen: performance.getEntriesByType("resource").map((e) => e.name).join(" "),
    };
  });
  for (const [ort, inhalt] of Object.entries(stand)) assert.ok(!inhalt.includes(WORT), `${wo}: Suchwort in ${ort}: ${inhalt.slice(0, 300)}`);
  const treffer = spur.adressen.filter((a) => a.includes(WORT));
  assert.deepEqual(treffer, [], `${wo}: Suchwort in einer Adresse oder im Referer`);
  assert.deepEqual(spur.fehler, [], wo);
}
const gesendet = (spur, weg) => spur.koerper.filter(([w]) => w === `POST ${weg}`).map(([, b]) => b);
const zeilen = (page, wurzel, n) => page.waitForFunction(([w, soll]) => document.querySelectorAll(`${w} tbody tr`).length === soll, [wurzel, n]);

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { ...DEV_SERVER_SPAWN, stdio: "ignore" });
  const deadline = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht bereit */ }
    if (Date.now() > deadline) throw new Error("Vite-Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) stopDevServer(server, "SIGKILL");
});

test("1 — Suche über alle Kunden, aus der Kundenliste geöffnet: Wort nur im Body, Zurück behält es", async () => {
  const { page, spur } = await oeffne();
  await page.goto(`${BASE}/admin/users`, { waitUntil: "networkidle" });
  await page.fill("#u-search", WORT);
  await page.waitForURL(new RegExp(`/admin/users\\?${KENNUNG}$`));
  await zeilen(page, ".adm-page", 1);
  await pruefeSpur(page, spur, "Kundenliste");
  // Der Weg zu allen Kunden nimmt den Begriff mit; der Verweis selbst nennt ihn nicht.
  await page.locator(".adm-page").getByRole("link", { name: "Suche", exact: true }).click();
  await page.waitForURL(new RegExp(`/admin/suche\\?${KENNUNG}$`));
  await page.locator('a.adm-suche-treffer[href="/admin/users/311"]').waitFor();
  assert.deepEqual(gesendet(spur, "/admin/search"), [{ q: WORT }]);
  await page.locator('a.adm-suche-treffer[href="/admin/users/311"]').click();
  await page.waitForURL(`${BASE}/admin/users/311`);
  await pruefeSpur(page, spur, "Kundendetail nach der Suche");
  await page.goBack();
  await page.locator("a.adm-suche-treffer").waitFor();
  assert.equal(await page.locator('form[role="search"] input').inputValue(), WORT, "Zurück zeigt nicht dieselbe Suche");
  await page.goBack();
  await zeilen(page, ".adm-page", 1);
  assert.equal(await page.inputValue("#u-search"), WORT, "Zurück zur Kundenliste verliert den Filter");
  await pruefeSpur(page, spur, "Suche nach Zurück");
  await page.close();
});

test("2 — Supportanfragen: Status, Suche und Seite überstehen Detail und Zurück; Neuladen behält nur den Status", async () => {
  const { page, spur } = await oeffne();
  await page.goto(`${BASE}/admin/support-requests?status=open`, { waitUntil: "networkidle" });
  await page.fill("#f-sup-q", WORT);
  await page.press("#f-sup-q", "Enter");
  await page.waitForURL(new RegExp(`/admin/support-requests\\?status=open&${KENNUNG}$`));
  await page.locator('.adm-chip[data-filter="q"]').waitFor();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.waitForURL(new RegExp(`/admin/support-requests\\?status=open&${KENNUNG}&seite=2$`));
  await zeilen(page, ".adm-sup-table", 5);
  const [erste, zweite] = gesendet(spur, "/admin/support-requests/search");
  assert.equal(erste.q, WORT); assert.equal(erste.status, "open"); assert.equal(erste.limit, "25");
  assert.equal(zweite.q, WORT); assert.equal(zweite.offset, "25");
  await page.locator(".adm-sup-table").getByRole("link", { name: "Details" }).first().click();
  await page.waitForURL(/\/admin\/support-requests\/\d+$/);
  await pruefeSpur(page, spur, "Supportdetail");
  await page.goBack();
  await zeilen(page, ".adm-sup-table", 5);
  assert.equal(await page.inputValue("#f-sup-q"), WORT);
  await pruefeSpur(page, spur, "Support nach Zurück");

  await page.reload({ waitUntil: "networkidle" });
  await page.waitForURL(`${BASE}/admin/support-requests?status=open&seite=2`);
  assert.equal(await page.inputValue("#f-sup-q"), "");
  assert.match(spur.gelesen.filter((a) => a.startsWith("/admin/support-requests?")).at(-1), /status=open/, "der Statusfilter ging beim Neuladen verloren");
  await pruefeSpur(page, spur, "Support nach dem Neuladen");
  await page.close();
});

test("3 — Partnerverwaltung und Rechnungseditor: Wort nur im Body", async () => {
  const { page, spur } = await oeffne();
  await page.goto(`${BASE}/admin/partners?status=active`, { waitUntil: "networkidle" });
  await page.fill("#sp-filter-q", WORT);
  await page.locator("#sp-filter-apply").click();
  await page.waitForURL(new RegExp(`/admin/partners\\?status=active&${KENNUNG}$`));
  await zeilen(page, ".adm-sp-table", 1);
  assert.deepEqual(gesendet(spur, "/admin/sales-partners/search"), [{ status: "active", limit: "25", offset: "0", q: WORT }]);
  await pruefeSpur(page, spur, "Partnerliste");
  await page.locator('.adm-sp-table a[href="/admin/partners/5"]').first().click();
  await page.waitForURL(`${BASE}/admin/partners/5`);
  await page.goBack();
  await zeilen(page, ".adm-sp-table", 1);
  assert.equal(await page.inputValue("#sp-filter-q"), WORT);
  await pruefeSpur(page, spur, "Partnerliste nach Zurück");

  await page.goto(`${BASE}/admin/invoices/manual/new`, { waitUntil: "networkidle" });
  await page.locator("#mi-kind-customer").check();
  await page.fill("#mi-customer-search", WORT);
  await page.locator(".adm-mi-hits button").first().click();
  assert.deepEqual(gesendet(spur, "/admin/manual-invoices/customers/search"), [{ q: WORT }]);
  await page.locator("#mi-source-shipment").check();
  await page.fill("#mi-source-search", WORT);
  await page.locator("#mi-source-empty").waitFor();
  await page.waitForFunction(() => document.querySelector("#mi-source-search")?.value.length > 0);
  await pruefeSpur(page, spur, "Rechnungseditor");
  assert.deepEqual(gesendet(spur, "/admin/manual-invoices/sources/search").at(-1), { kind: "shipment", userId: "311", q: WORT });
  await page.close();
});

test("4 — Partnerportal: gefiltert wird im Browser, keine Anfrage und keine Adresse trägt das Wort", async () => {
  const { page, spur } = await oeffne({ user: PARTNER });
  await page.goto(`${BASE}/partner?page=customers&status=active`, { waitUntil: "networkidle" });
  await page.fill("#spp-customers-filter-q", WORT);
  await page.waitForURL(new RegExp(`/partner\\?page=customers&${KENNUNG}&status=active$`));
  await zeilen(page, "#spp-customers-table", 1);
  await pruefeSpur(page, spur, "Partnerportal");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForURL(`${BASE}/partner?page=customers&status=active`);
  await zeilen(page, "#spp-customers-table", 2);
  assert.equal(await page.inputValue("#spp-customers-filter-q"), "");
  await pruefeSpur(page, spur, "Partnerportal nach dem Neuladen");
  await page.close();
});

test("5 — frühere Lesezeichen mit Suchtext: die Adresse wird bereinigt, Filter bleiben, das Backend sieht den Text nie", async () => {
  for (const [vorher, nachher, konto = ADMIN] of [
    [`/admin/support-requests?status=open&q=${WORT}`, "/admin/support-requests?status=open"],
    [`/admin/partners?status=active&q=${WORT}`, "/admin/partners?status=active"],
    [`/admin/users?status=approved&q=${WORT}`, "/admin/users?status=approved"],
    [`/admin/suche?q=${WORT}&bereich=kunden`, "/admin/suche?bereich=kunden"],
    [`/partner?page=customers&q=${WORT}&status=active`, "/partner?page=customers&status=active", PARTNER],
  ]) {
    const { page, spur } = await oeffne({ user: konto });
    await page.goto(`${BASE}${vorher}`, { waitUntil: "networkidle" });
    await page.waitForURL(`${BASE}${nachher}`);
    assert.deepEqual(spur.koerper, [], `${vorher}: ein Suchtext aus der Adresse löst keine Suche aus`);
    assert.ok(!spur.gelesen.some((a) => a.includes(WORT)), vorher);
    assert.equal(await page.evaluate((w) => `${location.href} ${JSON.stringify(history.state)}`.includes(w), WORT), false, vorher);
    // Die bereinigte Adresse löst keinen zweiten Abruf derselben Liste aus.
    const listen = spur.gelesen.filter((a) => /^\/admin\/(support-requests|users|sales-partners)\?.*limit=25/.test(a));
    assert.ok(listen.length <= 1, `${vorher}: ${listen.join(", ")}`);
    if (nachher.startsWith("/admin/suche")) await page.getByText("Suchbegriffe werden nicht gespeichert.").waitFor();
    await page.close();
  }
});

test("6 — neue Oberfläche, Server ohne diese Suche: Hinweis, Liste und Filter bleiben nutzbar, kein Ausweichen auf eine Adresse", async () => {
  const { page, spur } = await oeffne({ ohneSuche: true });
  await page.goto(`${BASE}/admin/support-requests?status=open`, { waitUntil: "networkidle" });
  await page.fill("#f-sup-q", WORT);
  await page.press("#f-sup-q", "Enter");
  await page.getByText(HINWEIS).waitFor();
  await zeilen(page, ".adm-sup-table", 25);
  assert.equal(new URL(page.url()).search, "?status=open");
  await page.goto(`${BASE}/admin/partners?status=active`, { waitUntil: "networkidle" });
  await page.fill("#sp-filter-q", WORT);
  await page.locator("#sp-filter-apply").click();
  await page.getByText(HINWEIS).waitFor();
  await zeilen(page, ".adm-sp-table", 2);
  assert.equal(new URL(page.url()).search, "?status=active");
  await page.goto(`${BASE}/admin/invoices/manual/new`, { waitUntil: "networkidle" });
  await page.locator("#mi-kind-customer").check();
  await page.fill("#mi-customer-search", WORT);
  await page.locator("#mi-customer-error", { hasText: "Die Kundensuche ist gerade nicht verfügbar." }).waitFor();
  assert.equal(await page.locator("#mi-customer-empty").count(), 0, "ein Fehler ist kein leeres Ergebnis");
  await pruefeSpur(page, spur, "Server ohne Suche");
  await page.close();
});

test("7 — Abmelden vergisst die Suche: weder Rücksprung noch Zurück bringen sie wieder", async () => {
  const { page, spur } = await oeffne();
  await page.goto(`${BASE}/admin/suche`, { waitUntil: "networkidle" });
  await page.locator('form[role="search"] input').fill(WORT);
  await page.keyboard.press("Enter");
  await page.locator("a.adm-suche-treffer").first().waitFor();
  await page.evaluate(() => sessionStorage.setItem("ausgeloggt", "1"));
  const anfragen = spur.koerper.length;
  await page.getByRole("button", { name: "Abmelden" }).first().click();
  await page.waitForURL(/\/admin\/login/);
  await page.goBack();
  await page.waitForURL(/\/admin\/login/);
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify(history.state)), /[?&]s=/, "der Rücksprung trägt die Kennung der alten Suche");
  assert.equal(spur.koerper.length, anfragen, "nach dem Abmelden wurde erneut gesucht");
  await pruefeSpur(page, spur, "nach dem Abmelden");
  await page.close();
});
