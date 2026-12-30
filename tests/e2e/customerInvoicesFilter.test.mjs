// E2E: Rechnungsliste des Kundenportals (Betreiberauftrag 2026-12-29). Echter Dev-Server, echtes Chromium, GEMOCKTES
// Backend — die Attrappe filtert und blättert wie der Server.
//
//   1  51 Rechnungen, 50 davon bezahlt, die eine offene (23,50 €) erst auf der Folgeseite: „Offen“ zeigt genau sie, ohne
//      Nachladen; der Filter überlebt Neuladen, Zurück und Vor
//   2  Server ohne Statusfilter: ein ehrlicher Teilbestand mit Weg zum Rest, nie „keine offene Rechnung“
//   3  Überholende Antworten: Es gilt der zuletzt gewählte Filter
//   4  Fehler: eine eigene Meldung mit „Erneut versuchen“, nie eine leere Liste
//   5  Weitere laden, während die Liste aktualisiert wird: keine Lücke in den Seiten
//   6  Benachrichtigung: `invoice=` öffnet genau ihre Rechnung, auch von einer Folgeseite
//   7  Lagerbewegung: die Sendungsnummer öffnet genau diese Sendung, Zurück führt zu den Bewegungen
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5861, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const KUNDE = {
  id: 7, email: "einkauf@musterkunde.example", name: "Anna Berger", company_name: "Musterkunde GmbH", role: "customer",
  status: "approved", country: "DE", zip: "70173", city: "Stuttgart", street: "Königstraße 1", vat_id: "DE123456789",
};
const tag = (i) => new Date(Date.UTC(2026, 10, 30) - i * 86400000).toISOString();
// Neueste zuerst: 50 bezahlte, danach die älteste, noch offene.
const ALLE = Array.from({ length: 51 }, (_, i) => ({
  id: 700 - i, invoice_number: `CE-RE26-00${351 - i}`, invoice_date: tag(i).slice(0, 10), issue_date: tag(i), created_at: tag(i),
  due_date: i === 50 ? "2099-01-15" : tag(i).slice(0, 10), status: i === 50 ? "unpaid" : "paid", gross_amount: i === 50 ? 23.5 : 100 + i, net_amount: 20,
  currency: "EUR", shipment_id: 900 - i, document_status: "ready", download_available: true,
}));
const OFFEN = ALLE[50];
const SUMMARY = { open_amount: 23.5, open_count: 1, overdue_count: 0, next_due_date: "2099-01-15", currency: "EUR", mixed_currency: false };
const PASST = { open: (r) => r.status !== "paid", paid: (r) => r.status === "paid", overdue: () => false };

const SENDUNG = {
  id: 912, order_confirmation_number: "CE-AB26-00912", status: "booked", customer_status: "in_transit", selected_carrier: "UPS", price_final: 18.42,
  booked_at: "2026-11-30T09:00:00Z", created_at: "2026-11-30T08:00:00Z", weight: 2, recipient_address: { company: "Nordlicht GmbH", city: "Kiel", country: "DE", zip: "24105" },
};
const BEWEGUNG = {
  id: 1, createdAt: "2026-11-30T09:05:00Z", movementType: "shipment", quantity: -2, onHandAfter: 8, productId: 5, productName: "Ventilsatz DN 15", productSku: "VT-001",
  warehouseId: 1, warehouseName: "Hauptlager", referenceType: "shipment", referenceId: "912", referenceNumber: "CE-AB26-00912", createdByName: "Anna Berger",
};

let server, browser;

async function seite({ ziel = "/dashboard?page=invoices", kenntFilter = true, eingriff = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const zustand = { abrufe: [], fehler: [], eingriff };
  page.on("pageerror", (e) => zustand.fehler.push(String(e)));
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const url = new URL(route.request().url());
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (url.pathname.endsWith("/kundenbereich")) return json({ user: KUNDE, pendingEmailChange: null, companyLogo: null, accountManager: null });
    if (url.pathname.endsWith("/kunde/invoices")) {
      const status = url.searchParams.get("status"), limit = Number(url.searchParams.get("limit") || 50);
      const ab = Number(url.searchParams.get("cursor") || 0);
      zustand.abrufe.push(url.search);
      const antwort = zustand.eingriff ? await zustand.eingriff({ status, cursor: ab, nr: zustand.abrufe.length }) : null;
      if (antwort) return json({ error: "Interner Fehler" }, antwort).catch(() => {});
      const bestand = kenntFilter && status ? ALLE.filter(PASST[status]) : ALLE;
      return json({
        invoices: bestand.slice(ab, ab + limit), summary: SUMMARY, nextCursor: bestand.length > ab + limit ? String(ab + limit) : null,
        ...(kenntFilter && status ? { filter: { status, total: bestand.length } } : {}),
      }).catch(() => {});
    }
    if (url.pathname.endsWith("/inventory/movements")) return json({ movements: [BEWEGUNG], nextCursor: null });
    if (url.pathname.endsWith("/kunde/shipments") && url.searchParams.has("id")) {
      zustand.abrufe.push(url.search);
      const id = Number(url.searchParams.get("id"));
      return json({ shipments: id === SENDUNG.id ? [SENDUNG] : [], nextCursor: null, filter: { id, total: id === SENDUNG.id ? 1 : 0 } });
    }
    if (url.pathname.includes("/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    return json({ items: [], users: [], shipments: [], stats: {}, drafts: [], addresses: [], summary: null, nextCursor: null, pagination: { total: 0 } });
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  await page.goto(`${BASE}${ziel}`, { waitUntil: "domcontentloaded" });
  return { context, page, zustand };
}

const filter = (page, name) => page.getByRole("group", { name: "Rechnungen filtern" }).getByRole("button", { name, exact: true });
const zeilen = (page) => page.locator(".inv-table tbody tr");
const nummern = (page) => zeilen(page).evaluateAll((trs) => trs.map((t) => (t.innerText.match(/CE-RE26-\d+/) || [])[0]));
const stand = (page) => page.locator(".inv-filter-stand");

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { ...DEV_SERVER_SPAWN, stdio: "ignore" });
  const frist = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht bereit */ }
    if (Date.now() > frist) throw new Error("Vite-Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) stopDevServer(server, "SIGKILL");
});

test("1 — 51 Rechnungen: „Offen“ zeigt die eine offene von der Folgeseite; Neuladen und Zurück behalten den Filter", async () => {
  const { context, page, zustand } = await seite();
  await zeilen(page).first().waitFor({ timeout: 30000 });
  assert.equal(await zeilen(page).count(), 50);
  assert.ok(!(await nummern(page)).includes(OFFEN.invoice_number), "Vorbedingung: die offene Rechnung liegt nicht auf der ersten Seite");
  await filter(page, "Offen").click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  assert.deepEqual(await nummern(page), [OFFEN.invoice_number]);
  assert.match((await zeilen(page).first().innerText()).replace(/\s+/g, " "), /23,50 €/);
  assert.equal(await stand(page).innerText(), "1 Rechnung");
  assert.equal(await filter(page, "Offen").getAttribute("aria-pressed"), "true");
  assert.equal(zustand.abrufe.filter((a) => a.includes("status=open")).length, 1);
  assert.ok(!zustand.abrufe.some((a) => a.includes("cursor=")), "der Kunde musste nichts nachladen");
  await filter(page, "Überfällig").click();
  await page.getByText("Aktuell ist keine Rechnung überfällig.").waitFor();
  await filter(page, "Offen").click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1, null, { timeout: 30000 });
  assert.equal(await filter(page, "Offen").getAttribute("aria-pressed"), "true", "Neuladen behält den Filter");
  await filter(page, "Bezahlt").click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 50);
  assert.equal(await stand(page).innerText(), "50 Rechnungen");
  await filter(page, "Alle").click();
  assert.equal(await filter(page, "Alle").getAttribute("aria-pressed"), "true");
  assert.equal(await zeilen(page).count(), 50);
  assert.deepEqual(zustand.fehler, []);
  await context.close();
});

test("1b — die offene Summe der Übersicht führt zu genau diesen Rechnungen; Zurück und Vor behalten den Filter", async () => {
  const { context, page, zustand } = await seite({ ziel: "/dashboard" });
  const sprung = page.locator(".main-content").getByRole("button", { name: /23,50\u00a0€|1 offene Rechnung/ }).first();
  await sprung.waitFor({ timeout: 30000 });
  await sprung.click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  assert.deepEqual(await nummern(page), [OFFEN.invoice_number]);
  await page.goBack();
  await page.locator(".ov-kpis").waitFor({ timeout: 10000 });
  await page.goForward();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  assert.equal(await filter(page, "Offen").getAttribute("aria-pressed"), "true");
  assert.deepEqual(zustand.fehler, []);
  await context.close();
});

test("2 — Server ohne Statusfilter: ehrlicher Teilbestand mit Weg zum Rest", async () => {
  const { context, page } = await seite({ ziel: "/dashboard?page=invoices&status=open", kenntFilter: false });
  await page.getByText("In den 50 geladenen Rechnungen ist keine passende.").first().waitFor({ timeout: 30000 });
  assert.equal(await page.getByText("Aktuell ist keine Rechnung offen.").count(), 0, "ein Teil ist kein leerer Bestand");
  await page.getByRole("button", { name: "Weitere Rechnungen laden" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  assert.deepEqual(await nummern(page), [OFFEN.invoice_number]);
  assert.equal(await page.getByRole("button", { name: "Weitere Rechnungen laden" }).count(), 0);
  await context.close();
});

test("3 — eine überholte Antwort ersetzt den zuletzt gewählten Filter nicht", async () => {
  let freigeben;
  const langsam = new Promise((r) => { freigeben = r; });
  const { context, page, zustand } = await seite({ eingriff: async ({ status }) => { if (status === "paid") await langsam; return null; } });
  await zeilen(page).first().waitFor({ timeout: 30000 });
  await filter(page, "Bezahlt").click();
  await page.getByText("Rechnungen werden geladen").first().waitFor();
  await filter(page, "Offen").click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  freigeben();
  await page.waitForTimeout(500);
  assert.deepEqual(await nummern(page), [OFFEN.invoice_number]);
  assert.equal(await filter(page, "Offen").getAttribute("aria-pressed"), "true");
  assert.deepEqual(zustand.fehler, []);
  await context.close();
});

test("4 — Fehler: eigene Meldung mit „Erneut versuchen“, nie eine leere Liste", async () => {
  const { context, page, zustand } = await seite({ ziel: "/dashboard?page=invoices&status=open", eingriff: async ({ status }) => (status === "open" ? 500 : null) });
  await page.getByText("Die Rechnungen konnten nicht geladen werden.").first().waitFor({ timeout: 30000 });
  for (const falsch of ["Aktuell ist keine Rechnung offen.", "Noch keine Rechnungen vorhanden", "Interner Fehler"]) assert.equal(await page.getByText(falsch).count(), 0, falsch);
  zustand.eingriff = null;
  await page.getByRole("button", { name: "Erneut versuchen" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  assert.deepEqual(await nummern(page), [OFFEN.invoice_number]);
  await context.close();
});

test("5 — Aktualisieren während „Weitere laden“: keine Zeile fehlt, keine steht doppelt", async () => {
  let freigeben;
  const langsam = new Promise((r) => { freigeben = r; });
  const { context, page, zustand } = await seite({ eingriff: async ({ cursor }) => { if (cursor > 0) await langsam; return null; } });
  await zeilen(page).first().waitFor({ timeout: 30000 });
  await page.getByRole("button", { name: "Weitere Rechnungen laden" }).click();
  await page.getByRole("button", { name: "Rechnungsliste aktualisieren" }).click();
  await page.waitForTimeout(300);
  freigeben();
  await page.waitForTimeout(500);
  const weitere = page.getByRole("button", { name: "Weitere Rechnungen laden" });
  if (await weitere.count()) await weitere.click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 51);
  assert.deepEqual(await nummern(page), ALLE.map((r) => r.invoice_number));
  assert.deepEqual(zustand.fehler, []);
  await context.close();
});

test("6 — aus der Benachrichtigung: die gemeinte Rechnung steht hervorgehoben da, auch von einer Folgeseite", async () => {
  const { context, page } = await seite({ ziel: `/dashboard?page=invoices&invoice=${OFFEN.id}` });
  const ziel = page.locator(".inv-table tr.ce-suche-fokus");
  await ziel.waitFor({ timeout: 30000 });
  assert.match(await ziel.innerText(), new RegExp(OFFEN.invoice_number));
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), `Rechnung ${OFFEN.invoice_number} ansehen`, "Enter öffnet die Rechnung");
  await context.close();
});

test("7 — aus der Lagerbewegung: die Sendungsnummer öffnet genau diese Sendung, Zurück führt zurück", async () => {
  const { context, page, zustand } = await seite({ ziel: "/dashboard?page=movements" });
  await page.getByRole("button", { name: "Sendung CE-AB26-00912" }).click();
  await page.locator(".shipment-table tbody tr", { hasText: "CE-AB26-00912" }).waitFor({ timeout: 30000 });
  assert.equal(await page.getByRole("heading", { level: 1 }).innerText(), "Sendungen");
  assert.deepEqual(zustand.abrufe.at(-1), "?id=912", "der Server filtert nach genau dieser Sendung");
  await page.goBack();
  await page.getByRole("button", { name: "Sendung CE-AB26-00912" }).waitFor({ timeout: 30000 });
  assert.equal(await page.getByRole("heading", { level: 1 }).innerText(), "Bewegungen");
  assert.deepEqual(zustand.fehler, []);
  await context.close();
});
