// E2E: gesperrte Sendungen (Buchungsklärung) im Adminbereich.
// Echter Dev-Server, echtes Chromium, GEMOCKTES Backend — keine Buchung, kein Konto, kein Anbieter.
//
//   S1 — Liste in drei Breiten: Zustände, Aktion nur bei freigebbarer Sendung, kein Überlauf
//   S2 — Freigabe: Bestätigung, genau EIN POST mit confirm: true, Meldung, Liste neu; Abbrechen sendet nichts
//   S3 — 409: Grund des Servers statt Code, Liste neu; 428 ohne Bestätigung: nichts ausgeführt
//   S5 — Verweis der Übersicht (#adm-stuck-claims): der Abschnitt steht im Bild, sein Titel hat den Fokus
//   S4 — leer, Fehler mit Wiederholung, älteres Backend (404) ohne Abschnitt; die Hauptliste bleibt heil
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";

const PORT = 5400, BASE = `http://127.0.0.1:${PORT}`;
function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

const ADMIN = { id: 9, email: "admin@example.test", company_name: "ConfidaraExpress", name: "Anna Admin", role: "admin", status: "approved", country: "DE" };
const Z = (shipmentId, over = {}) => ({ shipmentId, customerNumber: `CE-K-${shipmentId}`, companyName: "Muster Logistik GmbH",
  claimedAt: "2026-12-23T08:00:00Z", ageSeconds: 7200, startUnknown: false, activeInThisProcess: false, releasable: true, retryAfterSeconds: null, ...over });
const ALLE = [Z(41), Z(42, { releasable: false, retryAfterSeconds: 600, ageSeconds: 300 }), Z(43, { releasable: false, activeInThisProcess: true }),
  Z(44, { releasable: false, startUnknown: true, claimedAt: null, ageSeconds: null, companyName: null })];

let server, browser;
const fehler = [];

async function seite(breite, hoehe, { items = ALLE, listenStatus = 200, freigabe = null } = {}) {
  const page = await browser.newPage({ viewport: { width: breite, height: hoehe } });
  page.on("pageerror", (e) => fehler.push(String(e)));
  const z = { items: [...items], listenStatus, listen: 0, posts: [] };
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/kundenbereich")) return json({ user: ADMIN });
    if (p.endsWith("/admin/reconciliation/attempts")) return json({ items: [], total: 0, limit: 25, offset: 0 });
    if (p.endsWith("/admin/reconciliation/stuck-claims")) {
      z.listen++;
      return z.listenStatus === 200 ? json({ total: z.items.length, minAgeMinutes: 15, items: z.items }) : json({ error: "Fehler" }, z.listenStatus);
    }
    const m = p.match(/\/stuck-claims\/(\d+)\/release$/);
    if (m) {
      z.posts.push({ id: Number(m[1]), body: req.postDataJSON() });
      if (freigabe) return json(freigabe.body, freigabe.status);
      z.items = z.items.filter((i) => i.shipmentId !== Number(m[1]));
      return json({ status: "released", shipmentId: Number(m[1]) });
    }
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-admin-token"));
  return { page, z };
}
const keinUeberlauf = async (page, wo) =>
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${wo}: horizontaler Überlauf`);
const oeffnen = (page, pfad) => page.goto(`${BASE}${pfad}`, { waitUntil: "domcontentloaded" });
const sichtbar = (page, sel) => page.locator(sel).filter({ visible: true });

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { ...DEV_SERVER_SPAWN, stdio: "ignore" });
  const ende = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht bereit */ }
    if (Date.now() > ende) throw new Error("Vite-Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});
test.after(async () => {
  if (browser) await browser.close();
  if (server) stopDevServer(server, "SIGKILL");
});

for (const [b, h] of [[1440, 900], [834, 1112], [390, 844]]) {
  test(`S1 — ${b}px: vier Zustände, Aktion nur bei der freigebbaren Sendung`, async () => {
    const { page } = await seite(b, h);
    await oeffnen(page, "/admin/reconciliation");
    const abschnitt = page.locator("#adm-stuck-claims");
    await sichtbar(page, "#adm-stuck-claims .badge").first().waitFor({ timeout: 20000 });
    assert.deepEqual((await sichtbar(page, "#adm-stuck-claims .badge").allInnerTexts()).map(norm),
      ["Freigabe möglich", "Wartezeit 10:00 min", "Wird gerade gebucht", "Keine Freigabe"]);
    assert.equal(await sichtbar(page, "#adm-stuck-claims button").count(), 1);
    assert.equal(await abschnitt.getByRole("button", { name: "Freigeben: Sendung #41" }).count(), 1);
    assert.match(norm(await abschnitt.innerText()), /Beginn unbekannt/);
    assert.match(norm(await abschnitt.innerText()), /Entwicklerteam/);
    await keinUeberlauf(page, `${b}px`);
    await page.close();
  });
}

test("S2 — Freigabe: Abbrechen sendet nichts; Bestätigen sendet genau einen POST und lädt neu", async () => {
  const { page, z } = await seite(1440, 900);
  await oeffnen(page, "/admin/reconciliation");
  const knopf = page.getByRole("button", { name: "Freigeben: Sendung #41" });
  await knopf.click();
  const dialog = page.getByRole("dialog");
  assert.match(norm(await dialog.innerText()), /Sendung freigeben\? Sendung #41 · Muster Logistik GmbH/);
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(z.posts, []);
  await knopf.click();
  await dialog.getByRole("button", { name: "Freigeben" }).dblclick();
  await page.locator("#adm-stuck-claims .alert-success").waitFor();
  assert.equal(norm(await page.locator("#adm-stuck-claims .alert-success").innerText()), "Sendung #41 ist freigegeben.");
  assert.deepEqual(z.posts, [{ id: 41, body: { confirm: true } }]);
  await knopf.waitFor({ state: "detached" });
  assert.equal(z.listen >= 2, true);
  await page.close();
});

test("S3 — 409 zeigt den Grund des Servers, nie den Code; 428 heißt nicht ausgeführt", async () => {
  for (const [antwort, erwartet, neu] of [
    [{ status: 409, body: { error: "open_booking_attempt", message: "Zu dieser Sendung gibt es einen offenen Buchungsversuch." } }, "Zu dieser Sendung gibt es einen offenen Buchungsversuch.", true],
    [{ status: 428, body: { error: "x", code: "ANDERER" } }, "Die Aktion wurde nicht bestätigt und deshalb nicht ausgeführt.", false],
  ]) {
    const { page, z } = await seite(390, 844, { freigabe: antwort });
    await oeffnen(page, "/admin/reconciliation");
    await page.getByRole("button", { name: "Freigeben: Sendung #41" }).click();
    const vorher = z.listen;
    await page.getByRole("dialog").getByRole("button", { name: "Freigeben" }).click();
    const meldung = page.locator("#adm-stuck-claims .alert-info");
    await meldung.waitFor();
    assert.equal(norm(await meldung.innerText()), erwartet);
    await page.waitForTimeout(300);
    assert.equal(z.listen > vorher, neu, `${antwort.status}: erneutes Laden`);
    assert.equal(z.posts.length, 1);
    await page.close();
  }
});

test("S4 — leer, Fehler mit Wiederholung, älteres Backend: die Hauptliste bleibt in jedem Fall heil", async () => {
  const leer = await seite(1440, 900, { items: [] });
  await oeffnen(leer.page, "/admin/reconciliation");
  await leer.page.getByText("Keine Sendung ist gesperrt.").waitFor({ timeout: 20000 });
  await leer.page.close();

  const kaputt = await seite(1440, 900, { listenStatus: 500 });
  await oeffnen(kaputt.page, "/admin/reconciliation");
  await kaputt.page.getByText("Die gesperrten Sendungen konnten nicht geladen werden.").waitFor({ timeout: 20000 });
  assert.equal(await kaputt.page.locator(".empty-title").count(), 1, "die Hauptliste zeigt ihren eigenen Zustand nicht");
  kaputt.z.listenStatus = 200;
  await kaputt.page.locator("#adm-stuck-claims").getByRole("button", { name: "Erneut versuchen" }).click();
  await kaputt.page.getByRole("button", { name: "Freigeben: Sendung #41" }).waitFor();
  await kaputt.page.close();

  const alt = await seite(1440, 900, { listenStatus: 404 });
  await oeffnen(alt.page, "/admin/reconciliation");
  await alt.page.locator(".empty-title").waitFor({ timeout: 20000 });
  await alt.page.locator("#adm-stuck-claims").waitFor({ state: "detached" });
  await alt.page.close();
  assert.deepEqual(fehler, [], "Seitenfehler im Browser");
});

test("S5 — Verweis der Übersicht: der Abschnitt steht unter der Kopfleiste im Bild, sein Titel hat den Fokus; ohne Anker bleibt die Seite oben", async () => {
  // Genug offene Buchungsversuche darüber, damit der Abschnitt ohne Sprung außerhalb des Fensters läge.
  const versuche = Array.from({ length: 25 }, (_, i) => ({ id: 500 + i, provider: "jumingo", state: "ambiguous", shipmentId: 900 + i,
    createdAt: "2026-12-23T08:00:00Z", actionable: false }));
  for (const [breite, hoehe] of [[1440, 900], [390, 844]]) {
    const { page } = await seite(breite, hoehe);
    await page.route("**/admin/reconciliation/attempts**", async (route) => {
      await new Promise((r) => setTimeout(r, 400)); // die Liste darüber kommt später als der Abschnitt
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: versuche, total: 25, limit: 25, offset: 0 }) });
    });
    await oeffnen(page, "/admin/reconciliation#adm-stuck-claims");
    await page.waitForFunction(() => document.activeElement?.id === "adm-stuck-claims-title", null, { timeout: 20000 });
    const lage = await page.evaluate(() => {
      const titel = document.getElementById("adm-stuck-claims-title").getBoundingClientRect();
      const oben = document.elementFromPoint(titel.left + 4, titel.top + titel.height / 2);
      return { oben: titel.top, unten: titel.bottom, hoehe: innerHeight, frei: oben?.id === "adm-stuck-claims-title" || !!oben?.closest("#adm-stuck-claims") };
    });
    assert.ok(lage.oben >= 0 && lage.unten <= lage.hoehe && lage.frei, `${breite}px: ${JSON.stringify(lage)}`);
    await keinUeberlauf(page, `Anker ${breite}px`);
    await page.close();

    const ohne = await seite(breite, hoehe);
    await oeffnen(ohne.page, "/admin/reconciliation");
    await sichtbar(ohne.page, "#adm-stuck-claims .badge").first().waitFor({ timeout: 20000 });
    assert.equal(await ohne.page.evaluate(() => scrollY), 0, `${breite}px: ohne Anker gesprungen`);
    await ohne.page.close();
  }
  assert.deepEqual(fehler, [], "Seitenfehler im Browser");
});
