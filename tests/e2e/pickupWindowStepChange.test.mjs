// E2E: Abholtermin — der Wechsel auf „Schritt 2" darf die Buchung nicht dauerhaft sperren. Echter Dev-Server,
// echter Browser, gemocktes Backend.
//
// Bei einem verstellbaren Abholfenster lädt der Abschnitt „Abholtermin" (Schritt 1) das gespeicherte Fenster;
// solange es lädt, ist „Kostenpflichtig buchen" gesperrt. „Weiter" baut den Abschnitt ab. Kam die Antwort erst
// danach, wurde sie verworfen, und die Sperre blieb ohne Hinweis stehen (premiumParityApp D2 war deshalb
// sporadisch rot: die Demo antwortet nach 120 ms, der Test klickt „Weiter" sofort).
//
// Gemessen wird deterministisch: die Antwort des Abholfensters wird zurückgehalten, bis der Test sie freigibt.
//   • A — Antwort nach „Weiter": bis dahin gesperrt, danach frei; die Buchung geht genau einmal hinaus.
//   • B — ein gespeichertes Fenster, das erst nach „Weiter" eintrifft, steht danach in der Zusammenfassung.
//   • C — ein Ladefehler nach „Weiter" hält die Sperre (fail-closed), es wird nicht gebucht.
//   • D — zurück auf Schritt 1, während noch geladen wird: kein zweiter Abruf, die eine Antwort gilt.
//
// Angezeigt = gewählt = gebucht (Befund 2026-12-23): „Weiter" kurz nach einer Änderung verlor die Auswahl, gebucht wurde
// ein anderes Fenster als angezeigt. Die Buchung nennt dem Server jetzt das angezeigte Fenster.
//   • E — DER BEFUND: Regler bewegen und sofort „Weiter": Zusammenfassung, Entwurf und Buchung tragen dasselbe Fenster.
//   • F — das Speichern scheitert: es wird nicht gebucht; der nächste Klick speichert und bucht dann.
//   • G — in Schritt 2 eine andere Seite öffnen und zurück: das gespeicherte Fenster steht wieder da und wird gebucht.
//   • H — zurück auf das volle Fenster, solange noch gespeichert wird: die Rückkehr auf Schritt 1 holt nichts Altes zurück.
//   • I — der Entwurf ist kein Entwurf mehr (404): die Antwort der Buchung entscheidet, nicht das Speichern.
//   • J — Schließen, während gebucht wird: der Browser fragt nach; danach nicht mehr.
//
// Kein echtes Backend, keine Bestellung.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";
import { fuelleVersandformular, STANDARD_PAKET } from "./helpers/newShipmentForm.mjs";

const PORT = 5693, BASE = `http://127.0.0.1:${PORT}`;
const CE_SHIPMENT_ID = 4734;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const ABHOLTAG = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

const USER = {
  id: 1, email: "max@example.com", company_name: "Muster GmbH", name: "Max Mustermann",
  role: "customer", status: "approved", country: "DE", zip: "73207", customer_number: "CE-K-10030",
};
// Ein verstellbares Abholfenster: genau dann lädt der Abschnitt das gespeicherte Fenster.
const TARIF = {
  offerId: "a1b2c3d4e5f60718293a4b5c6d7e8f90", publicCarrierId: "dhl", publicServiceName: "Paket",
  serviceType: "pickup", pickupDate: `${ABHOLTAG}T00:00:00Z`, pickupTimeFrom: "09:00", pickupTimeUntil: "17:00",
  pickupWindowAdjustable: true, pickupWindowMinMinutes: 120,
  transitDaysMin: 1, transitDaysMax: 2, deliveryTime: "1–2 Tage",
  netPrice: 9.31, vatAmount: 1.77, finalPrice: 11.08, currency: "EUR",
  bookable: true, unavailableReason: null, priceCompleteness: "complete", requiredPriceInputs: [],
  chargeableWeight: 2, labelFormats: ["PDF"], labelSizes: ["A4"],
  insuranceAvailable: false, trackingAvailable: true, printerRequired: true,
  tariffLimits: [{ operant: "packages_count", operator: "<=", value: 1 }],
};

let server, browser;

/** `speichern(n, body)` antwortet auf die n-te Speicherung (Status), `buchen(n)` auf die n-te Buchung ({status, json}).
 *  Jede Anfrage des Abholfensters bekommt der Reihe nach ihre Antwort aus `antworten`; eine Antwort mit
 *  `halten: true` wartet, bis der Test sie mit `freigeben(i)` freigibt. */
async function setupRoutes(page, antworten, { speichern = () => 200, buchen = () => null } = {}) {
  const protokoll = { abholGet: 0, gespeichert: [], book: [], reihenfolge: [] };
  const halte = antworten.map(() => { let frei; const warte = new Promise((r) => { frei = r; }); return { warte, frei }; });
  const freigeben = (i = 0) => halte[i].frei();
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/kundenbereich")) return json({ user: USER });
    if (p.endsWith("/api/legal/booking-context")) return json({ enabled: false });
    if (p.endsWith("/kunde/shipments")) return json({ shipments: [], nextCursor: null });
    if (p.endsWith("/kunde/invoices")) return json({ invoices: [], summary: null });
    if (p.includes("/kunde/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    if (p.includes("/api/kunde/form-drafts")) return json({ drafts: [], nextCursor: null });
    if (p.includes("/api/kunde/drafts")) return json({ items: [], nextCursor: null });
    if (p.includes("/api/kunde/addresses")) return json({ addresses: [], pagination: { total: 0 } });
    if (p.includes("/api/jumingo/calculate-price")) return json({
      ceShipmentId: CE_SHIPMENT_ID, tariffs: [TARIF], availableShippingModes: [],
      publicCarriers: [{ id: "dhl", name: "DHL" }], customsRequired: false,
      fromCountryCode: "DE", toCountryCode: "DE", exportDeclaration: null,
    });
    if (p.includes("/api/jumingo/draft/pickup-window") && req.method() === "GET") {
      const i = Math.min(protokoll.abholGet++, antworten.length - 1);
      if (antworten[i].halten) await halte[i].warte;
      return json(antworten[i].body, antworten[i].status ?? 200);
    }
    if (p.includes("/api/jumingo/draft/pickup-window")) {
      const { pickupTimeFrom, pickupTimeUntil, offerId } = req.postDataJSON();
      protokoll.gespeichert.push({ pickupTimeFrom, pickupTimeUntil, offerId });
      protokoll.reihenfolge.push("speichern");
      const status = await speichern(protokoll.gespeichert.length, { pickupTimeFrom, pickupTimeUntil });
      return json(status === 200 ? { ok: true, pickupTimeFrom, pickupTimeUntil } : { error: "abgelehnt" }, status);
    }
    if (p.includes("/api/jumingo/book")) {
      protokoll.book.push(req.postDataJSON());
      protokoll.reihenfolge.push("buchen");
      const antwort = await buchen(protokoll.book.length);
      if (antwort) return json(antwort.json, antwort.status);
      return json({
        message: "Sendung gebucht", ceShipmentId: CE_SHIPMENT_ID, invoiceNumber: "CE-RE26-00034",
        businessOrderNumber: "CE-BS26-00034", dueDate: null, amount: 11.08, billingMode: "single",
        testBooking: false, voucherCode: null, deliveryNote: null,
        orderConfirmation: { number: "CE-AB26-00034", issuedAt: "2026-09-11T10:00:00Z" }, shippingDocuments: [],
      });
    }
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  return { protokoll, freigeben };
}

async function bestaetigeAlles(page) {
  await page.waitForSelector(".booking-blatt--buchung", { timeout: 20000 });
  for (const feld of await page.locator(".booking-blatt input[type=checkbox]").all()) {
    if (!(await feld.isChecked())) await feld.check();
  }
}

/** Bis Schritt 1 — die Anfrage des Abholfensters ist hinausgegangen. */
async function bisSchritt1(page, protokoll) {
  await page.goto(`${BASE}/dashboard?page=new`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".offers-form-section", { timeout: 20000 });
  await fuelleVersandformular(page, { paket: { ...STANDARD_PAKET, packageCount: "1" } });
  await page.locator(".offers-calc-cta button").first().click();
  await page.waitForSelector(".offer-card", { timeout: 20000 });
  await page.locator(".offer-card:not(.offer-card--unavailable)").first().locator("button.offer-cta-btn").click();
  await page.waitForSelector(".steps-bar", { timeout: 20000 });
  for (let i = 0; i < 100 && protokoll.abholGet === 0; i++) await page.waitForTimeout(50);
  assert.equal(protokoll.abholGet, 1, "Schritt 1 hat das gespeicherte Abholfenster nicht angefragt");
}

/** Bis Schritt 2 mit beiden Bestätigungen — „Weiter" kommt, während das Abholfenster noch lädt. */
async function weiterVorDerAntwort(page, protokoll) {
  await bisSchritt1(page, protokoll);
  await page.getByRole("button", { name: /^Weiter/ }).first().click();
  await bestaetigeAlles(page);
}

const LEER = { body: { pickupTimeFrom: null, pickupTimeUntil: null } };
/** Den Regler setzen und im SELBEN Zug „Weiter" drücken — schneller als jede Speicheruhr. */
const setzeRegler = (page, { von, bis, weiter = false }) => page.evaluate(([v, b, w]) => {
  const setze = (sel, zeit) => {
    if (!zeit) return;
    const el = document.querySelector(sel);
    const [h, m] = zeit.split(":").map(Number);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, String(h * 60 + m));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  setze(".pw-range--from", v); setze(".pw-range--until", b);
  if (w) [...document.querySelectorAll("button")].find((k) => /^Weiter/.test(k.textContent.trim())).click();
}, [von, bis, weiter]);
const zusammenfassung = (page) => page.locator(".booking-side").innerText();
const wartetAufText = (page, text) => page.waitForFunction((t) => document.querySelector(".booking-side")?.innerText.includes(t), text, { timeout: 10000 });

const buchenKnopf = (page) => page.locator(".booking-book-btn");
const wirdFrei = (page) => page.waitForFunction(() => document.querySelector(".booking-book-btn")?.disabled === false, null, { timeout: 10000 });

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", ...DEV_SERVER_SPAWN });
  const frist = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht da */ }
    if (Date.now() > frist) throw new Error("Vite-Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) {
    stopDevServer(server, "SIGKILL");
  }
});

test("A — Antwort nach „Weiter“: bis dahin gesperrt, danach frei; genau eine Buchung", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  const { protokoll, freigeben } = await setupRoutes(page, [{
    halten: true,
    body: { pickupWindow: null, availableFrom: `${ABHOLTAG}T09:00:00`, availableUntil: `${ABHOLTAG}T17:00:00`, minimumMinutes: 120, adjustable: true },
  }]);
  await weiterVorDerAntwort(page, protokoll);
  assert.equal(await buchenKnopf(page).isDisabled(), true, "solange das Abholfenster lädt, darf nicht gebucht werden");

  freigeben();
  await wirdFrei(page);
  await buchenKnopf(page).click();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.equal(protokoll.book.length, 1);
  assert.equal(protokoll.abholGet, 1, "das Abholfenster wurde erneut angefragt");
  assert.deepEqual(fehler, []);
  await page.close();
});

test("B — ein gespeichertes Fenster, das erst nach „Weiter“ eintrifft, steht danach in der Zusammenfassung", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const { protokoll, freigeben } = await setupRoutes(page, [{
    halten: true, body: { pickupTimeFrom: "10:00:00", pickupTimeUntil: "14:00:00", adjustable: true },
  }]);
  await weiterVorDerAntwort(page, protokoll);
  const seite = page.locator(".booking-side");
  assert.ok(!(await seite.innerText()).includes("10:00–14:00"), "das gespeicherte Fenster stand vor der Antwort da");

  freigeben();
  await wirdFrei(page);
  await page.waitForFunction(() => document.querySelector(".booking-side")?.innerText.includes("10:00–14:00"), null, { timeout: 5000 });
  assert.equal(protokoll.book.length, 0);
  await page.close();
});

test("C — ein Ladefehler nach „Weiter“ hält die Sperre, nennt den Grund und lässt sich dort beheben", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const { protokoll, freigeben } = await setupRoutes(page, [{ halten: true, status: 503, body: { error: "nicht verfügbar" } }, { body: { pickupTimeFrom: "10:00", pickupTimeUntil: "14:00" } }]);
  await weiterVorDerAntwort(page, protokoll);
  await page.getByText("Das Abholzeitfenster wird geladen…").waitFor({ timeout: 5000 });
  freigeben();
  const erneut = page.getByRole("button", { name: "Abholzeitfenster erneut laden" });
  await erneut.waitFor({ timeout: 10000 });
  assert.equal(await buchenKnopf(page).isDisabled(), true, "nach einem Ladefehler ist die Buchung freigegeben");
  assert.equal(protokoll.book.length, 0);
  await erneut.click();
  await wirdFrei(page);
  await buchenKnopf(page).click();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.deepEqual(protokoll.book.map((b) => b.pickupWindow), [{ from: "10:00", until: "14:00", full: false }]);
  await page.close();
});

test("D — zurück auf Schritt 1, während noch geladen wird: kein zweiter Abruf, die eine Antwort gilt", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const { protokoll, freigeben } = await setupRoutes(page, [{ halten: true, body: { pickupTimeFrom: "10:00:00", pickupTimeUntil: "14:00:00", adjustable: true } }]);
  await weiterVorDerAntwort(page, protokoll);
  await page.locator(".booking-blatt-zurueck").click();
  await page.getByText("Abholzeitfenster wird geladen").waitFor({ timeout: 10000 });
  freigeben(0);
  await wartetAufText(page, "10:00–14:00");
  assert.match(await page.locator(".pw-time-val").innerText(), /10:00–14:00 Uhr/);
  assert.equal(protokoll.abholGet, 1);
  assert.equal(protokoll.book.length, 0);
  await page.close();
});

test("E — DER BEFUND: Regler bewegen und sofort „Weiter“ — angezeigt, gespeichert und gebucht ist dasselbe Fenster", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  const { protokoll } = await setupRoutes(page, [LEER]);
  await bisSchritt1(page, protokoll);
  await page.waitForSelector(".pw-range--from", { timeout: 10000 });
  await setzeRegler(page, { von: "12:00", bis: "15:00", weiter: true });
  await bestaetigeAlles(page);
  assert.ok((await zusammenfassung(page)).includes("12:00–15:00"), "die Zusammenfassung zeigt nicht das gewählte Fenster");
  await buchenKnopf(page).click();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.deepEqual(protokoll.gespeichert, [{ pickupTimeFrom: "12:00", pickupTimeUntil: "15:00", offerId: TARIF.offerId }]);
  assert.deepEqual(protokoll.reihenfolge, ["speichern", "buchen"], "erst der Entwurf, dann die Buchung");
  assert.deepEqual(protokoll.book.map((b) => b.pickupWindow), [{ from: "12:00", until: "15:00", full: false }]);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("F — das Speichern scheitert: es wird nicht gebucht; der nächste Klick speichert und bucht dann", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  let gesund = false;
  const { protokoll } = await setupRoutes(page, [LEER], { speichern: () => (gesund ? 200 : 503) });
  await bisSchritt1(page, protokoll);
  await page.waitForSelector(".pw-range--from", { timeout: 10000 });
  await setzeRegler(page, { von: "12:00", bis: "15:00", weiter: true });
  await bestaetigeAlles(page);
  await buchenKnopf(page).click();
  await page.getByText("Ihr Abholzeitfenster konnte nicht gespeichert werden.").first().waitFor({ timeout: 10000 });
  assert.equal(protokoll.book.length, 0, "gebucht, obwohl der Entwurf ein anderes Fenster trägt");
  gesund = true;
  await buchenKnopf(page).click();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.deepEqual(protokoll.book.map((b) => b.pickupWindow), [{ from: "12:00", until: "15:00", full: false }]);
  await page.close();
});

test("G — in Schritt 2 eine andere Seite öffnen und zurück: das gespeicherte Fenster steht wieder da und wird gebucht", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const { protokoll } = await setupRoutes(page, [LEER, { body: { pickupTimeFrom: "12:00", pickupTimeUntil: "15:00" } }]);
  await bisSchritt1(page, protokoll);
  await page.waitForSelector(".pw-range--from", { timeout: 10000 });
  await setzeRegler(page, { von: "12:00", bis: "15:00", weiter: true });
  await page.waitForSelector(".booking-blatt--buchung", { timeout: 20000 });
  // Sofort weg, noch vor der Speicherpause: die Auswahl geht mit, und erst danach wird wieder geladen.
  await page.locator(".sidebar").getByRole("button", { name: "Sendungen", exact: true }).click();
  await page.locator(".booking-blatt").waitFor({ state: "detached", timeout: 10000 });
  await page.goBack();
  await bestaetigeAlles(page);
  await wartetAufText(page, "12:00–15:00");
  assert.equal(protokoll.abholGet, 2, "nach der Rückkehr in Schritt 2 wurde das gespeicherte Fenster nicht geladen");
  assert.deepEqual(protokoll.gespeichert, [{ pickupTimeFrom: "12:00", pickupTimeUntil: "15:00", offerId: TARIF.offerId }]);
  await wirdFrei(page);
  await buchenKnopf(page).click();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.deepEqual(protokoll.book.map((b) => b.pickupWindow), [{ from: "12:00", until: "15:00", full: false }]);
  await page.close();
});

test("H — zurück auf das volle Fenster, noch nicht gespeichert: die Rückkehr auf Schritt 1 holt nichts Altes zurück", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  let loslassen; const gehalten = new Promise((r) => { loslassen = r; });
  const { protokoll } = await setupRoutes(page, [{ body: { pickupTimeFrom: "12:00", pickupTimeUntil: "15:00" } }],
    { speichern: async () => { await gehalten; return 200; } });
  await bisSchritt1(page, protokoll);
  await wartetAufText(page, "12:00–15:00");
  await setzeRegler(page, { von: "09:00", bis: "17:00", weiter: true });
  await bestaetigeAlles(page);
  assert.ok((await zusammenfassung(page)).includes("09:00–17:00"));
  await page.locator(".booking-blatt-zurueck").click();
  await page.waitForSelector(".pw-range--from", { timeout: 10000 });
  await page.waitForTimeout(400);
  assert.match(await page.locator(".pw-time-val").innerText(), /09:00–17:00 Uhr/);
  assert.equal(protokoll.abholGet, 1);
  await page.getByRole("button", { name: /^Weiter/ }).first().click();
  await bestaetigeAlles(page);
  await buchenKnopf(page).click();
  await page.waitForTimeout(500);
  assert.equal(protokoll.book.length, 0, "gebucht, bevor der Entwurf das gewählte Fenster trägt");
  loslassen();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.deepEqual(protokoll.gespeichert, [{ pickupTimeFrom: null, pickupTimeUntil: null, offerId: TARIF.offerId }]);
  assert.deepEqual(protokoll.book.map((b) => b.pickupWindow), [{ from: "09:00", until: "17:00", full: true }], "auch das volle Fenster wird ausdrücklich genannt");
  await page.close();
});

test("I — der Entwurf ist kein Entwurf mehr (404): die Antwort der Buchung entscheidet, nicht das Speichern", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const { protokoll } = await setupRoutes(page, [LEER], { speichern: () => 404,
    buchen: () => ({ status: 409, json: { code: "OFFER_ALREADY_USED", error: "Dieses Angebot wurde bereits verwendet." } }) });
  await bisSchritt1(page, protokoll);
  await page.waitForSelector(".pw-range--from", { timeout: 10000 });
  await setzeRegler(page, { von: "12:00", bis: "15:00", weiter: true });
  await bestaetigeAlles(page);
  await buchenKnopf(page).click();
  await page.getByRole("button", { name: /Zu meinen Sendungen/ }).first().waitFor({ timeout: 10000 });
  assert.equal(protokoll.book.length, 1);
  assert.equal(await buchenKnopf(page).count(), 0, "die schon gebuchte Sendung lässt sich erneut absenden");
  await page.close();
});

test("K — die Buchung läuft schon, der Kunde kehrt in Schritt 2 zurück (404): der Knopf bleibt frei und führt zu den Sendungen", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const { protokoll } = await setupRoutes(page, [LEER, { status: 404, body: { error: "Kein passender Entwurf gefunden." } }],
    { buchen: () => ({ status: 409, json: { code: "OFFER_ALREADY_USED", error: "Dieses Angebot wurde bereits verwendet." } }) });
  await weiterVorDerAntwort(page, protokoll);
  await page.locator(".sidebar").getByRole("button", { name: "Sendungen", exact: true }).click();
  await page.locator(".booking-blatt").waitFor({ state: "detached", timeout: 10000 });
  await page.goBack();
  await bestaetigeAlles(page);
  assert.equal(protokoll.abholGet, 2);
  await wirdFrei(page);
  await buchenKnopf(page).click();
  await page.getByRole("button", { name: /Zu meinen Sendungen/ }).first().waitFor({ timeout: 10000 });
  assert.equal(protokoll.book.length, 1);
  await page.close();
});

test("K2 — jene Buchung wurde zurückgenommen, der Entwurf trägt wieder 12–15 Uhr: angezeigt statt still das volle Fenster gebucht", async () => {
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  const { protokoll } = await setupRoutes(page, [LEER, { status: 404, body: { error: "Kein passender Entwurf gefunden." } },
    { body: { pickupTimeFrom: "12:00", pickupTimeUntil: "15:00" } }]);
  await weiterVorDerAntwort(page, protokoll);
  await page.locator(".sidebar").getByRole("button", { name: "Sendungen", exact: true }).click();
  await page.locator(".booking-blatt").waitFor({ state: "detached", timeout: 10000 });
  await page.goBack();
  await bestaetigeAlles(page);
  await wirdFrei(page);
  await buchenKnopf(page).click();
  await page.getByText("Ihr Abholzeitfenster wurde neu geladen.").first().waitFor({ timeout: 10000 });
  await wartetAufText(page, "12:00–15:00");
  assert.equal(protokoll.book.length, 0, "gebucht, obwohl der Kunde ein anderes Fenster sah als gespeichert");
  await buchenKnopf(page).click();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.deepEqual(protokoll.book.map((b) => b.pickupWindow), [{ from: "12:00", until: "15:00", full: false }]);
  await page.close();
});

test("K3 — eine 404 ohne lesbare Antwort ist ein Ladefehler, kein fehlender Entwurf", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const { protokoll } = await setupRoutes(page, [{ status: 404, body: null }]);
  await bisSchritt1(page, protokoll);
  await page.getByRole("button", { name: "Abholzeitfenster erneut laden" }).waitFor({ timeout: 10000 });
  await page.getByRole("button", { name: /^Weiter/ }).first().click();
  await page.getByText("Bitte laden Sie es erneut, bevor Sie fortfahren.").first().waitFor({ timeout: 10000 });
  assert.equal(await page.locator(".booking-blatt--buchung").count(), 0, "trotz Ladefehler weiter zur Buchung");
  await page.close();
});

test("L — Abholung heute mit später gerücktem Beginn: die Erfolgsseite nennt die gebuchte Zeit", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const { protokoll } = await setupRoutes(page, [LEER], { buchen: () => ({ status: 200, json: {
    message: "Sendung gebucht", ceShipmentId: CE_SHIPMENT_ID, invoiceNumber: null, amount: 11.08, billingMode: "single", testBooking: false,
    orderConfirmation: { number: "CE-AB26-00034", issuedAt: "2026-09-11T10:00:00Z" }, shippingDocuments: [], pickupWindow: { from: "14:20", until: "17:00" } } }) });
  await weiterVorDerAntwort(page, protokoll);
  await wirdFrei(page);
  await buchenKnopf(page).click();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  await page.getByText("heute 14:20–17:00 Uhr (der Beginn hat sich nach hinten verschoben)").first().waitFor({ timeout: 5000 });
  await page.close();
});

test("M — neues Fenster übernehmen und dabei weggehen: die Buchungsseite holt den Kunden nicht zurück", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let loslassen; const gehalten = new Promise((r) => { loslassen = r; });
  const { protokoll } = await setupRoutes(page, [LEER, LEER], { speichern: async () => { await gehalten; return 200; },
    buchen: () => ({ status: 409, json: { code: "PICKUP_WINDOW_CHANGED", availableFrom: "11:00", availableUntil: "16:00", minimumMinutes: 120, adjustable: true } }) });
  await weiterVorDerAntwort(page, protokoll);
  await wirdFrei(page);
  await buchenKnopf(page).click();
  await page.getByRole("button", { name: "Neues Zeitfenster übernehmen" }).click();
  for (let n = 0; n < 60 && protokoll.gespeichert.length === 0; n++) await page.waitForTimeout(50);
  assert.equal(protokoll.gespeichert.length, 1, "der alte Wunsch wird nicht zurückgesetzt");
  await page.goBack();
  await page.locator(".booking-blatt").waitFor({ state: "detached", timeout: 10000 });
  const adresse = page.url();
  loslassen();
  await page.waitForTimeout(700);
  assert.equal(page.url(), adresse, "die verlassene Buchungsseite hat den Kunden zurückgeholt");
  assert.equal(await page.locator(".booking-blatt").count(), 0);
  assert.equal(protokoll.book.length, 1);
  await page.close();
});

test("N — abgemeldet: die verlassene Seite sendet keine ungespeicherte Auswahl mehr", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const { protokoll } = await setupRoutes(page, [LEER], { speichern: () => 503 });
  await bisSchritt1(page, protokoll);
  await page.waitForSelector(".pw-range--from", { timeout: 10000 });
  await setzeRegler(page, { von: "12:00", bis: "15:00" });
  await page.getByText("Ihr Abholzeitfenster konnte nicht gespeichert werden.").first().waitFor({ timeout: 10000 });
  const vorher = protokoll.gespeichert.length;
  await page.evaluate(() => localStorage.removeItem("ce_token"));
  await page.goBack();
  await page.locator(".pw-range--from").waitFor({ state: "detached", timeout: 10000 });
  await page.waitForTimeout(400);
  assert.equal(protokoll.gespeichert.length, vorher, "ohne Anmeldung ging noch eine Speicherung hinaus");
  await page.close();
});

test("J — Schließen, während gebucht wird: der Browser fragt nach; vorher und danach nicht", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  let loslassen; const gehalten = new Promise((r) => { loslassen = r; });
  const { protokoll } = await setupRoutes(page, [LEER], { buchen: async () => { await gehalten; return null; } });
  await weiterVorDerAntwort(page, protokoll);
  await wirdFrei(page);
  const fragtNach = () => page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  assert.equal(await fragtNach(), false, "vor der Buchung stört keine Rückfrage");
  await buchenKnopf(page).click();
  for (let n = 0; n < 60 && protokoll.book.length === 0; n++) await page.waitForTimeout(50);
  assert.equal(await fragtNach(), true, "ein versehentliches Schließen während der Buchung bleibt ohne Rückfrage");
  loslassen();
  await page.waitForSelector(".booking-success-title", { timeout: 20000 });
  assert.equal(await fragtNach(), false, "nach der Buchung stört keine Rückfrage");
  await page.close();
});
