// E2E: Paketvergleich und geführte Aufteilung (2026-12-27) — echter Dev-Server, echter Browser, gemocktes Backend.
// Keine Buchung, kein Anbieter. Den Weg mit echtem Server und echter Datenbank prüft das Backend-Repository
// (tests/manual/browser-paketvergleich.js); hier steht, was allein die Oberfläche entscheidet.
//
//   V1  Der Vergleich läuft nach den Angeboten und stört sie nie: Fehler, fehlender Endpunkt und eine hängende Antwort
//       lassen Liste und Auswahl unberührt; eine überholte Antwort erscheint nicht mehr.
//   V2  Ein Paket: keine Anfrage, keine Fläche. Verschiedene Pakete ohne gemeinsames Angebot: Der Vergleich erscheint.
//   V3  Vorbereiten → prüfen → einmal bestätigen → je Sendung ein Aufruf; Beträge stammen aus der Antwort.
//   V4  Teilerfolg: nach „unklar“ geht kein weiterer Buchungsaufruf hinaus, auch nicht nach Neuladen.
//   V5  Anderer Stand auf dem Server (409): nichts gebucht, Stand neu geladen, neue Zustimmung nötig.
//   V7  Angemeldeter Rechner: derselbe Vergleich, keine Vorbereitung ohne Adressen; der Wunsch reist mit den Eingaben.
//   V8  Demo: Vergleich mit Beispielpreisen, nichts vorzubereiten, kein Netzaufruf.
//   V6  320, 390, 768 und 1440 px ohne Querscrollen, auch mit langen Texten; Ziele ab 44 px.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { angebotsCta, berechneAngebote, fuelleVersandformular } from "./helpers/newShipmentForm.mjs";

const PORT = 5821, BASE = `http://127.0.0.1:${PORT}`;
const PLAN = "ab".repeat(16), VERGLEICH = "cd".repeat(16);
const LAENDER = ["AT", "BE", "DE", "FR", "IT", "NL"];
const USER = { id: 1, email: "max@example.com", company_name: "Muster GmbH", name: "Max Mustermann", role: "customer", status: "approved", country: "DE", zip: "70173" };
const norm = (s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
const euro = (net, vat) => ({ netCents: net, vatCents: vat, grossCents: net + vat });
const TARIF = {
  id: 26, shipper_tariff_id: 26, offerId: "ef".repeat(16), publicCarrierId: "ups", publicCarrierName: "UPS", publicServiceName: "Standard", serviceType: "pickup",
  shippingMode: "standard", transitDaysMin: 1, transitDaysMax: 2, deliveryTime: "1-2 Tage", trackingAvailable: true, printerRequired: true, availableForDate: true,
  pickupDate: "2026-10-27", pickupTimeFrom: "09:00", pickupTimeUntil: "17:00", deliveryDate: "2026-10-28", bookable: true, unavailableReason: null,
  requiredPriceInputs: [], netPrice: 46.56, vatAmount: 8.85, finalPrice: 55.41, currency: "EUR",
};
const weg = (kind, shipments, parcels, totals) => ({
  optionKey: `${kind}-1`, kind, shipments, totals, priceStatus: "exact", extrapolated: false, collectionCostKnown: true, openInputs: [], lastDeliveryDateMin: "2026-10-28",
  lastDeliveryDateMax: "2026-10-29", deliveryEstimated: true, sameDaySurchargeNetCents: null, groups: [{ shipments, parcelsPerShipment: parcels }], guided: kind !== "joint",
});
const vergleich = ({ gemeinsam = true, name = "UPS Standard" } = {}) => ({
  available: true, comparisonId: VERGLEICH, expiresAt: "2099-01-01T00:00:00Z",
  parcels: { count: 2, types: [{ weight: 5.5, length: 40, width: 30, height: 20, count: 2, positions: [1, 2] }] },
  coverage: { status: "complete", quotedGroups: 2, possibleGroups: 2, failedGroups: 0 }, booking: { enabled: true, needsDetails: false, maxShipments: 5 },
  comparisons: [{
    key: "ups|pickup|2026-10-27", serviceLabel: name, publicCarrierId: "ups", fulfillmentMode: "pickup", collectionDate: "2026-10-27", currency: "EUR", deviatesFromDate: false,
    recommended: gemeinsam ? "separate" : null,
    difference: gemeinsam ? { status: "confirmed", comparedKind: "separate", netCents: 1840, grossCents: 2189 } : null,
    joint: gemeinsam ? weg("joint", 1, 2, euro(4656, 885)) : null, separate: weg("separate", 2, 1, euro(2816, 536)), grouped: null,
  }],
});
const stand = (stati, extra = {}) => {
  const fertig = (s) => s === "booked" || s === "label_ready";
  const n = (f) => stati.filter(f).length;
  return {
    planId: PLAN, revision: 1, state: "prepared", kind: "separate", serviceLabel: "UPS Standard", publicCarrierId: "ups", fulfillmentMode: "pickup", collectionDate: "2026-10-27",
    handoverMode: null, handoverDate: null, currency: "EUR", deliveryIsResidential: null, createdAt: "2026-10-26T10:00:00Z", closedAt: null, preparedAt: "2026-10-26T10:00:00Z",
    reservedUntil: extra.state === "confirmed" ? "2099-01-01T00:00:00Z" : null, totals: euro(1408 * stati.length, 268 * stati.length), openTotals: euro(1408 * n((s) => !fertig(s)), 268 * n((s) => !fertig(s))),
    bookedTotals: euro(1408 * n(fertig), 268 * n(fertig)), joint: null, difference: null, lastDeliveryDateMax: "2026-10-29", bookingEnabled: true,
    counts: { shipments: stati.length, booked: n(fertig), unclear: n((s) => s === "unclear"), running: 0, open: n((s) => s === "open"), rejected: n((s) => s === "rejected") },
    parts: stati.map((status, i) => ({
      position: i + 1, status, parcels: 1, packages: [{ weight: 5.5, length: 40, width: 30, height: 20 }], goodsValue: 125, totals: euro(1408, 268), deliveryDateMin: "2026-10-28",
      deliveryDateMax: "2026-10-29", shipmentId: 900 + i, trackingNumber: fertig(status) ? `1Z999AA1012345678${i}` : null, orderConfirmationNumber: null, labelReady: fertig(status), rejection: null,
    })), ...extra,
  };
};

let server, browser;

const RECHT = { enabled: true, setKey: "CE-B2B-2026-10", documents: [["terms", "Allgemeine Geschäftsbedingungen"], ["privacy", "Datenschutzerklärung"], ["b2b_contract_information", "B2B-Vertragsinformationen"]]
  .map(([type, label]) => ({ type, version: "2026-10", label, url: `/api/legal/${type}/2026-10` })) };

async function seite({ recht = RECHT, compare = () => ({ body: vergleich() }), plan = null, confirm = null, next = null, tarife = [TARIF], breite = 1440, refresh = null, abholung = null, abholungNach = null, anlegenMs = 0, anlegen = null } = {}) {
  const page = await browser.newPage({ viewport: { width: breite, height: 1000 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const p = { page, rufe: [], fehler: [], plan };
  page.on("pageerror", (e) => p.fehler.push(String(e)));
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request(), pfad = new URL(req.url()).pathname, methode = req.method();
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
    let body = {}; try { body = JSON.parse(req.postData() || "{}"); } catch { body = {}; }
    if (pfad.includes("/api/shipment-plans")) p.rufe.push({ methode, pfad, body });
    if (pfad === "/api/shipment-plans/compare") {
      const a = await compare(p.rufe.filter((r) => r.pfad.endsWith("/compare")).length, body);
      return a.status ? json(a.body || {}, a.status) : json(a.body);
    }
    if (pfad === "/api/shipment-plans" && methode === "POST" && anlegenMs) await new Promise((r) => setTimeout(r, anlegenMs));
    const abgelehnt = anlegen && pfad === "/api/shipment-plans" && methode === "POST" ? anlegen(body) : null;
    if (abgelehnt) return json(abgelehnt.body, abgelehnt.status);
    if (pfad === "/api/shipment-plans" && methode === "POST") { p.plan = stand(["open", "open"]); return json(p.plan, 201); }
    if (pfad === "/api/shipment-plans") return json({ plans: [] });
    if (pfad === `/api/shipment-plans/${PLAN}`) return p.plan ? json(p.plan) : json({ code: "PLAN_NOT_FOUND" }, 404);
    if (pfad.endsWith("/confirm")) {
      const a = confirm ? confirm(p, body) : { body: (p.plan = { ...p.plan, state: "confirmed", reservedUntil: "2099-01-01T00:00:00Z", revision: p.plan.revision + 1 }) };
      return json(a.body, a.status || 200);
    }
    if (pfad.endsWith("/parts/next")) {
      const a = next(p);
      if (a.status) return json(a.body, a.status);
      p.plan = a; return json(p.plan);
    }
    if (pfad.endsWith("/refresh")) { p.plan = refresh(p); return json(p.plan); }
    if (/shipment-plans\/.+\/own-pickup$/.test(pfad)) return methode === "POST" ? json(p.plan = refresh(p, body)) : json((abholungNach ? abholungNach(p) : abholung) || {});
    if (pfad.endsWith("/api/shipping/launch-scope")) return json({ countries: LAENDER, originCountries: ["DE"] });
    if (pfad.endsWith("/kundenbereich")) return json({ user: USER });
    if (pfad.endsWith("/api/legal/booking-context")) return json(recht);
    if (pfad.endsWith("/kunde/shipments")) return json({ shipments: [], nextCursor: null });
    if (pfad.includes("/kunde/invoices")) return json({ invoices: [], summary: null });
    if (pfad.includes("/kunde/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    if (pfad.includes("/api/kunde/addresses")) return json({ addresses: [], pagination: { total: 0 } });
    if (pfad.includes("/api/kunde/")) return json({ items: [], drafts: [], nextCursor: null });
    if (pfad.includes("/api/jumingo/calculate-price")) {
      p.berechnungen = (p.berechnungen || 0) + 1;
      return json({ ceShipmentId: 5800 + p.berechnungen, tariffs: tarife, availableShippingModes: ["standard"], publicCarriers: [{ id: "ups", name: "UPS" }], customsRequired: false,
        fromCountryCode: "DE", toCountryCode: "DE", exportDeclaration: null });
    }
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  p.anzahl = (endung) => p.rufe.filter((r) => r.pfad.endsWith(endung)).length;
  p.formular = async (o = {}) => { await page.goto(`${BASE}/dashboard?page=new`, { waitUntil: "domcontentloaded" }); await fuelleVersandformular(page, o); };
  p.zustimmen = async () => { await page.locator(".booking-agb-checkbox").first().check(); await page.check("#booking-prohibited-goods"); };
  p.phase = (w) => page.waitForSelector(`.vpl-seite[data-phase="${w}"]`, { timeout: 20000 });
  p.zumPlan = async () => {
    await p.formular(); await berechneAngebote(page);
    await page.click("#vpl-vorbereiten-separate"); await page.click("#vpl-anlegen"); await p.phase("confirm");
  };
  p.ende = async () => { assert.deepEqual(p.fehler, []); await page.close(); };
  return p;
}

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", ...DEV_SERVER_SPAWN });
  for (let i = 0; i < 120; i++) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* startet noch */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  browser = await chromium.launch({ headless: true, executablePath: root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined });
});
test.after(async () => { await browser?.close(); await stopDevServer(server); });

test("V1 — ein Fehler, ein fehlender Endpunkt oder eine hängende Antwort lässt die Tarifliste unberührt", async () => {
  for (const [name, compare, fläche] of [["500", () => ({ status: 500 }), true], ["404", () => ({ status: 404 }), false]]) {
    const p = await seite({ compare });
    await p.formular(); await berechneAngebote(p.page);
    if (fläche) await p.page.getByRole("button", { name: "Erneut vergleichen" }).waitFor();
    assert.equal(await p.page.locator("#paketvergleich").count(), 0, name);
    assert.equal(await p.page.locator(".offer-card button.offer-cta-btn").first().isEnabled(), true, `${name}: Angebot bleibt wählbar`);
    assert.equal(p.anzahl("/compare"), 1, `${name}: keine Wiederholung von selbst`);
    await p.ende();
  }
  // Die erste Antwort kommt erst nach der zweiten Berechnung: Sie darf nicht mehr erscheinen.
  let loese; const spaet = new Promise((r) => { loese = r; });
  const p = await seite({ compare: async (nr) => (nr === 1 ? (await spaet, { body: vergleich({ name: "Überholter Tarif" }) }) : { body: vergleich() }) });
  await p.formular(); await berechneAngebote(p.page);
  assert.equal(await p.page.locator(".offer-card button.offer-cta-btn").first().isEnabled(), true, "Angebote sind da, bevor der Vergleich antwortet");
  await p.page.fill("#ns-weight", "6"); await berechneAngebote(p.page); await p.page.waitForSelector("#paketvergleich");
  loese(); await p.page.waitForTimeout(300);
  assert.doesNotMatch(await p.page.locator("#paketvergleich").innerText(), /Überholter/);
  await p.ende();
});

test("V2 — ein Paket fragt nicht; verschiedene Pakete ohne gemeinsames Angebot zeigen den einzelnen Weg", async () => {
  const eins = await seite();
  await eins.formular({ paket: { packageCount: "1", weight: "5.5", length: "40", width: "30", height: "20" } }); await berechneAngebote(eins.page);
  await eins.page.waitForTimeout(300);
  assert.equal(eins.anzahl("/compare"), 0);
  assert.equal(await eins.page.locator("#paketvergleich, .vpl-ohne-vergleich").count(), 0);
  await eins.ende();

  const p = await seite({ tarife: [], compare: () => ({ body: vergleich({ gemeinsam: false }) }) });
  await p.formular({ paket: { packageCount: "1", weight: "2", length: "30", width: "20", height: "15" } });
  await p.page.getByRole("button", { name: "Paket hinzufügen" }).click();
  for (const [k, w] of Object.entries({ weight: "8", length: "40", width: "30", height: "20" })) await p.page.fill(`#ns-${k}-2`, w);
  await angebotsCta(p.page).click(); await p.page.waitForSelector("#paketvergleich");
  const text = norm(await p.page.locator("#paketvergleich").innerText());
  assert.match(text, /Zu diesen Bedingungen wird keine gemeinsame Sendung angeboten\./);
  assert.match(text, /2 Sendungen mit je 1 Paket/); assert.doesNotMatch(text, /Günstiger als gemeinsam|weniger/);
  await p.ende();
});

test("V2b — die späteste Lieferung, mit der verglichen wurde, geht beim Vorbereiten mit", async () => {
  const p = await seite({ compare: () => ({ body: { ...vergleich(), terms: { deliverBy: "2026-10-30" } } }) });
  await p.zumPlan();
  assert.deepEqual(p.rufe.find((r) => r.methode === "POST" && r.pfad === "/api/shipment-plans").body, { comparisonId: VERGLEICH, optionKey: "separate-1", deliverBy: "2026-10-30" });
  await p.ende();
});

test("V3 — vorbereiten, einmal bestätigen, je Sendung ein Aufruf; nichts läuft ohne Zustimmung", async () => {
  const p = await seite({ next: (s) => (s.anzahl("/parts/next") === 1 ? stand(["booked", "open"], { state: "confirmed", revision: 3 }) : stand(["booked", "booked"], { state: "completed", revision: 4 })) });
  await p.zumPlan();
  assert.deepEqual(p.rufe.find((r) => r.methode === "POST" && r.pfad === "/api/shipment-plans").body, { comparisonId: VERGLEICH, optionKey: "separate-1" }, "kein Preis und keine Tarifkennung vom Browser");
  await p.page.click("#vpl-buchen");
  assert.equal(p.anzahl("/confirm"), 0, "ohne Zustimmung geht nichts hinaus");
  await p.zustimmen(); await p.page.locator("#vpl-buchen").dblclick(); await p.phase("done");
  assert.deepEqual([p.anzahl("/confirm"), p.anzahl("/parts/next")], [1, 2], "Doppelklick bestätigt einmal");
  const c = p.rufe.find((r) => r.pfad.endsWith("/confirm")).body;
  assert.deepEqual(c, { revision: 1, confirmedTotalGrossCents: 3352, legalSetKey: RECHT.setKey, termsAccepted: true, prohibitedGoodsAccepted: true });
  assert.equal(norm(await p.page.locator("#vpl-stand-titel").innerText()), "Beide Sendungen sind gebucht");
  await p.ende();
});

test("V4 — unklarer Ausgang: kein weiterer Buchungsaufruf, auch nicht nach Neuladen", async () => {
  const p = await seite({ next: (s) => (s.anzahl("/parts/next") === 1 ? stand(["booked", "open"], { state: "confirmed", revision: 3 }) : stand(["booked", "unclear"], { state: "confirmed", revision: 4 })) });
  await p.zumPlan(); await p.zustimmen(); await p.page.click("#vpl-buchen"); await p.phase("unclear");
  assert.match(norm(await p.page.locator("#vpl-stand-titel").innerText()), /^1 von 2 Sendungen gebucht, eine wird geprüft$/);
  assert.match(norm(await p.page.locator(".vpl-daten").innerText()), /Davon gebucht 16,76 € inkl\. MwSt\. für 1 Sendung/);
  await p.page.reload({ waitUntil: "domcontentloaded" }); await p.phase("unclear");
  assert.equal(await p.page.locator("#vpl-buchen, #vpl-weiter, #vpl-pruefen").count(), 0);
  assert.equal(p.anzahl("/parts/next"), 2);
  await p.ende();
});

test("V5 — der Server hat einen neueren Stand: nichts gebucht, neu geladen, neue Zustimmung", async () => {
  const p = await seite({ next: () => { throw new Error("darf nicht buchen"); }, confirm: (s) => { s.plan = stand(["open", "open"], { revision: 2, totals: euro(3000, 570), openTotals: euro(3000, 570) }); return { status: 409, body: { code: "PLAN_REVISION_CHANGED" } }; } });
  await p.zumPlan(); await p.zustimmen(); await p.page.click("#vpl-buchen");
  await p.page.waitForFunction(() => /35,70/.test(document.querySelector(".vpl-daten")?.innerText || ""));
  assert.equal(p.anzahl("/parts/next"), 0);
  assert.equal(await p.page.locator(".booking-agb-checkbox:checked").count(), 0, "die alte Zustimmung gilt nicht für den neuen Betrag");
  await p.ende();
});

test("V7 — angemeldeter Rechner: Vergleich ohne Vorbereitung, der Wunsch reist mit den Eingaben nach „Neue Sendung“", async () => {
  const ohneAdressen = vergleich(); ohneAdressen.booking.needsDetails = true; ohneAdressen.comparisons[0].separate.guided = false;
  const p = await seite({ compare: () => ({ body: ohneAdressen }) });
  await p.page.goto(`${BASE}/calculator`, { waitUntil: "domcontentloaded" });
  for (const [id, w] of Object.entries({ "from-zip": "10115", "from-city": "Berlin", "to-zip": "80331", "to-city": "München", packageCount: "2", weight: "6", length: "30", width: "20", height: "15" })) await p.page.fill(`#calc-${id}`, w);
  await p.page.getByRole("button", { name: /Angebote vergleichen/i }).first().click();
  await p.page.waitForSelector("#paketvergleich");
  assert.equal(await p.page.locator("[id^=vpl-vorbereiten]").count(), 0);
  assert.equal(p.anzahl("/compare"), 1);
  await p.page.click("#vpl-weiter-separate"); await p.page.waitForURL(/page=new/);
  assert.deepEqual([await p.page.inputValue("#ns-weight"), await p.page.locator('[id$="r_city"], [id$="r-city"]').first().inputValue()], ["6", "München"]);
  await p.page.getByText(/Vorgemerkt aus dem Preisrechner: Pakete einzeln versenden mit UPS Standard/).first().waitFor();
  assert.equal(p.rufe.some((r) => r.methode === "POST" && r.pfad === "/api/shipment-plans"), false, "nichts angelegt");
  // Zurück: der Vergleich steht wieder da, ohne neue Berechnung.
  await p.page.goBack(); await p.page.waitForSelector("#paketvergleich"); assert.equal(p.berechnungen, 1);
  await p.ende();
});

test("V7b — Wunsch „einzeln mit Daily Pickup“: Der Hinweis nennt den Weg nur dann nicht verfügbar, wenn er im neuen Vergleich fehlt", async () => {
  const eigen = { ...weg("separate", 2, 1, euro(2468, 469)), handover: "own_daily_pickup", shippingDate: "2026-10-27", comparedTo: "separate",
    difference: { status: "confirmed", comparedKind: "separate", netCents: 348, grossCents: 415 } };
  for (const [vorhanden, erwartet, verboten] of [[true, /Den neu berechneten Vergleich finden Sie über der Angebotsliste\. Ausgewählt ist noch nichts\./, /nicht zur Verfügung/],
    [false, /Daily Pickup steht dafür mit Ihren jetzigen Angaben an diesem Versandtag nicht zur Verfügung/, /Den neu berechneten Vergleich/]]) {
    // Die erste Antwort gilt dem Rechner: Dort fehlen die Adressen, vorbereiten lässt sich noch nichts.
    const imRechner = () => { const x = vergleich(); x.booking.needsDetails = true; Object.assign(x.comparisons[0], { separate: { ...x.comparisons[0].separate, guided: false }, separateOwnPickup: { ...eigen, guided: false } }); return x; };
    const mitAdressen = () => { const x = vergleich(); if (vorhanden) x.comparisons[0].separateOwnPickup = eigen; return x; };
    const p = await seite({ compare: (nr) => ({ body: nr === 1 ? imRechner() : mitAdressen() }) });
    await p.page.goto(`${BASE}/calculator`, { waitUntil: "domcontentloaded" });
    for (const [id, w] of Object.entries({ "from-zip": "10115", "from-city": "Berlin", "to-zip": "80331", "to-city": "München", packageCount: "2", weight: "6", length: "30", width: "20", height: "15" })) await p.page.fill(`#calc-${id}`, w);
    await p.page.getByRole("button", { name: /Angebote vergleichen/i }).first().click();
    await p.page.click("#vpl-weiter-separate-daily"); await p.page.waitForURL(/page=new/); await p.page.waitForSelector("#ns-weight");
    await fuelleVersandformular(p.page, {}); await berechneAngebote(p.page); await p.page.waitForSelector("#paketvergleich");
    assert.equal(await p.page.locator("#vpl-vorbereiten-separate-daily").count(), vorhanden ? 1 : 0);
    const hinweis = norm(await p.page.locator(".ns-calculator-intent").innerText());
    assert.match(hinweis, erwartet); assert.doesNotMatch(hinweis, verboten);
    await p.ende();
  }
});

test("V8 — Demo: Vergleich mit Beispielpreisen, nichts vorzubereiten, kein Aufruf des Servers", async () => {
  const p = await seite();
  await p.page.goto(`${BASE}/demo/calculator`, { waitUntil: "domcontentloaded" });
  for (const [id, w] of Object.entries({ "from-zip": "10115", "from-city": "Berlin", "to-zip": "80331", "to-city": "München", packageCount: "2", weight: "6", length: "30", width: "20", height: "15" })) await p.page.fill(`#calc-${id}`, w);
  await p.page.getByRole("button", { name: /Angebote vergleichen/i }).first().click();
  await p.page.waitForSelector("#paketvergleich", { timeout: 20000 });
  assert.match(norm(await p.page.locator("#vpl-nicht-freigeschaltet").innerText()), /noch nicht freigeschaltet/);
  assert.equal(await p.page.locator("[id^=vpl-vorbereiten], #vpl-weiter-separate").count(), 0);
  assert.deepEqual([p.rufe.length, p.berechnungen], [0, undefined], "die Demo spricht mit keinem Server");
  await p.ende();
});

test("V6 — vier Breiten ohne Querscrollen, lange Texte, Ziele ab 44 px", async () => {
  const p = await seite({ compare: () => ({ body: vergleich({ name: "UPS Standard mit außergewöhnlich langer Leistungsbezeichnung für den Inlandsversand" }) }), next: () => stand(["booked", "unclear"], { state: "confirmed", revision: 3 }) });
  const pruefe = async (was) => {
    for (const breite of [320, 390, 768, 1440]) {
      await p.page.setViewportSize({ width: breite, height: 900 });
      await p.page.waitForTimeout(80);
      assert.ok(await p.page.evaluate(() => document.scrollingElement.scrollWidth <= document.documentElement.clientWidth), `${was}: Querscrollen bei ${breite} px`);
      const klein = await p.page.locator(".vpl-vergleich .btn:visible, .vpl-seite .btn:visible").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent));
      if (breite <= 390) assert.deepEqual(klein, [], `${was}: zu kleine Ziele bei ${breite} px`);
    }
  };
  await p.formular(); await berechneAngebote(p.page); await p.page.waitForSelector("#paketvergleich"); await pruefe("Vergleich");
  await p.page.click("#vpl-vorbereiten-separate"); await pruefe("Vorbereiten");
  await p.page.click("#vpl-anlegen"); await p.phase("confirm"); await pruefe("Bestätigen");
  await p.zustimmen(); await p.page.click("#vpl-buchen"); await p.phase("unclear"); await pruefe("Teilerfolg");
  await p.ende();
});

test("V9 — das Ergebnis erscheint im Bild, auch wenn es nach der Liste kommt; „Zurück“ aus der Buchung fragt nicht noch einmal", async () => {
  const tarife = Array.from({ length: 9 }, (_, i) => ({ ...TARIF, id: `${TARIF.id}-${i}`, offerId: String(i).repeat(32) }));
  for (const breite of [1440, 390]) {
    const p = await seite({ breite, tarife, compare: async () => { await new Promise((r) => setTimeout(r, 900)); return { body: vergleich() }; } });
    await p.formular(); await berechneAngebote(p.page); await p.page.waitForSelector("#paketvergleich");
    await p.page.waitForTimeout(400);
    const lage = await p.page.evaluate(() => { const r = document.getElementById("paketvergleich").getBoundingClientRect(); return { oben: Math.round(r.top), hoehe: window.innerHeight }; });
    assert.ok(lage.oben >= -4 && lage.oben < lage.hoehe / 2, `${breite}: Oberkante des Vergleichs bei ${lage.oben} px`);
    await p.page.locator(".offer-card button.offer-cta-btn").first().click(); await p.page.waitForURL(/\/booking/);
    await p.page.locator("button").filter({ hasText: /^Zurück$/ }).first().click(); await p.page.waitForURL(/\/dashboard/);
    await p.page.waitForSelector("#paketvergleich");
    assert.equal(p.anzahl("/compare"), 1, `${breite}: genau eine Anfrage je Berechnung`);
    await p.ende();
  }
});

test("V10 — die Reservierung ist abgelaufen: neu prüfen und neu bestätigen statt immer derselben Meldung", async () => {
  const p = await seite({
    next: () => ({ status: 409, body: { code: "PLAN_REFRESH_REQUIRED", error: "Die Preise müssen vor der Buchung neu geprüft werden." } }),
    refresh: () => stand(["booked", "open"], { revision: 5 }),
  });
  await p.zumPlan();
  p.plan = stand(["booked", "open"], { state: "confirmed", revision: 4 });
  await p.page.reload({ waitUntil: "domcontentloaded" }); await p.phase("resume");
  await p.page.click("#vpl-weiter"); await p.phase("confirm");
  assert.deepEqual([p.anzahl("/parts/next"), p.anzahl("/refresh"), p.anzahl("/confirm")], [1, 1, 0], "geprüft wird, bestätigt nicht");
  assert.match(norm(await p.page.locator(".vpl-meldung").innerText()), /Bitte bestätigen Sie die Auswahl/);
  // Schon beim Öffnen abgelaufen: gleich der richtige Knopf.
  p.plan = stand(["booked", "open"], { state: "confirmed", revision: 5, reservedUntil: null });
  await p.page.reload({ waitUntil: "domcontentloaded" }); await p.phase("refresh");
  assert.equal(await p.page.locator("#vpl-weiter").count(), 0);
  await p.page.click("#vpl-pruefen"); await p.phase("confirm");
  await p.ende();
});

test("V11 — wer während der Prüfung ein Angebot wählt, bleibt auf der Buchungsseite", async () => {
  const p = await seite({ anlegenMs: 1500 });
  await p.formular(); await berechneAngebote(p.page);
  await p.page.click("#vpl-vorbereiten-separate"); await p.page.click("#vpl-anlegen");
  await p.page.locator(".offer-card button.offer-cta-btn").first().click(); await p.page.waitForURL(/\/booking/);
  await p.page.waitForTimeout(2000);
  assert.match(p.page.url(), /\/booking/);
  await p.ende();
});

test("V12 — eigene UPS-Tagesabholung: eine Bestätigung für alle Teile; nach einem Teilerfolg bleibt der Weg zur Abholung", async () => {
  const mehrere = { version: "tagesabholung-tag-mehrere-2026-12-29", text: "Ich übergebe alle ausgewählten Pakete am 27.10.2026 an meine bestehende UPS-Tagesabholung an dieser Absenderadresse.", hint: "Wir beauftragen keine zusätzliche Abholung." };
  const status = (selected) => ({ offered: true, available: true, selected, bound: selected, confirmed: false, shippingDate: "2026-10-27", today: false, note: null, selectableUntil: null, confirmation: mehrere,
    senderAddress: { company: "Test GmbH", streetAndNumber: "Teststr. 1", postalCode: "10115", city: "Berlin" } });
  const daily = { handoverMode: "own_daily_pickup", handoverDate: "2026-10-27" };
  const p = await seite({ abholung: status(false), abholungNach: (q) => status(q.plan.handoverMode === "own_daily_pickup"),
    refresh: (q, body) => stand(q.plan.parts.map((t) => (t.status === "rejected" ? "open" : t.status)), { revision: q.plan.revision + 1, ...(body && body.selected ? daily : {}) }),
    next: (q) => stand(q.plan.counts.booked === 0 ? ["booked", "open"] : ["booked", "booked"], { ...daily, state: "confirmed", revision: q.plan.revision + 1 }) });
  await p.zumPlan();
  assert.equal(await p.page.locator("#own-pickup-confirmation").count(), 0, "reguläre Abholung: keine zusätzliche Bestätigung");
  await p.page.click("#own-pickup-eigene");
  await p.page.waitForSelector("#own-pickup-bestaetigung");
  const wahl = p.rufe.find((r) => r.methode === "POST" && r.pfad.endsWith("/own-pickup")).body;
  assert.deepEqual([wahl.selected, wahl.confirmAtBooking], [true, true]);
  assert.equal(await p.page.locator("#own-pickup-confirmation input").count(), 1, "eine Bestätigung für alle Sendungen");
  assert.equal(await p.page.locator("#own-pickup-bestaetigung").isChecked(), false);
  assert.match(norm(await p.page.locator("#own-pickup-confirmation").innerText()), /alle ausgewählten Pakete am 27\.10\.2026 .* Wir beauftragen keine zusätzliche Abholung\./);
  assert.match(norm(await p.page.locator(".vpl-uebergabe").innerText()), /Übergabe am 27\.10\.2026/);
  await p.zustimmen(); await p.page.click("#vpl-buchen");
  await p.page.waitForSelector("#own-pickup-fehlt");
  assert.equal(p.anzahl("/confirm"), 0);
  assert.equal(await p.page.evaluate(() => document.activeElement.id), "own-pickup-bestaetigung");
  await p.page.check("#own-pickup-bestaetigung"); await p.page.click("#vpl-buchen"); await p.phase("done");
  const bestaetigt = p.rufe.filter((r) => r.pfad.endsWith("/confirm"));
  assert.equal(bestaetigt.length, 1);
  assert.deepEqual(bestaetigt[0].body.ownPickupConfirmation, { confirmed: true, version: mehrere.version });
  assert.equal(p.anzahl("/parts/next"), 2, "je Sendung ein Aufruf, ohne weitere Bestätigung");
  // Teilerfolg mit abgelehntem Rest: Der Kunde kann für den Rest doch eine Abholung beauftragen — von selbst geschieht es nie.
  p.plan = stand(["booked", "rejected"], { revision: 6, ...daily });
  await p.page.reload({ waitUntil: "domcontentloaded" }); await p.phase("refresh");
  await p.page.click("#own-pickup-aendern"); await p.phase("confirm");
  assert.equal(p.rufe.filter((r) => r.methode === "POST" && r.pfad.endsWith("/own-pickup")).at(-1).body.selected, false);
  await p.ende();
});

test("V12b — ein neuer Preisstand braucht eine neue Bestätigung; abgelehnt heißt: nichts gebucht, erneut prüfen", async () => {
  const daily = { handoverMode: "own_daily_pickup", handoverDate: "2026-10-27" };
  const einmal = { version: "tagesabholung-mehrere-2026-12-28", text: "Bestätigung für alle Pakete.", hint: "Wir beauftragen keine zusätzliche Abholung." };
  const status = { offered: true, available: true, selected: true, bound: true, confirmed: false, shippingDate: "2026-10-27", selectableUntil: null, confirmation: einmal,
    senderAddress: { company: "Test GmbH", streetAndNumber: "Teststr. 1", postalCode: "10115", city: "Berlin" } };
  const p = await seite({ abholung: status, confirm: (q) => (q.plan.revision === 2
    ? (q.plan = { ...q.plan, revision: 3 }, { status: 409, body: { code: "PLAN_REVISION_CHANGED", error: "Die Auswahl wurde zwischenzeitlich geändert. Bitte prüfen Sie den aktuellen Stand.", revision: 3 } })
    : { status: 409, body: { code: "OWN_PICKUP_UNAVAILABLE", reason: "paused", error: "Die Übergabe an die eigene UPS-Tagesabholung ist derzeit nicht verfügbar." } }) });
  await p.zumPlan();
  p.plan = stand(["open", "open"], { revision: 2, ...daily });
  await p.page.reload({ waitUntil: "domcontentloaded" }); await p.phase("confirm");
  await p.page.check("#own-pickup-bestaetigung"); await p.zustimmen(); await p.page.click("#vpl-buchen");
  await p.page.locator(".vpl-meldung").waitFor();
  await p.page.waitForFunction(() => { const h = document.querySelector("#own-pickup-bestaetigung"); return !!h && !h.checked; }, null, { timeout: 10000 });
  await p.page.check("#own-pickup-bestaetigung"); await p.page.click("#vpl-buchen");
  await p.page.waitForFunction(() => /derzeit nicht verfügbar/.test(document.querySelector(".vpl-meldung")?.textContent || ""), null, { timeout: 10000 });
  assert.equal(p.anzahl("/parts/next"), 0, "nichts gebucht");
  assert.equal(p.rufe.filter((r) => r.methode === "POST" && r.pfad.endsWith("/own-pickup")).length, 0, "nichts still umgestellt");
  await p.ende();
});

test("V16 — „Einzeln mit Daily Pickup“ ist eine eigene Möglichkeit: Summe und Unterschied vom Server, nie empfohlen, ausdrücklich gewählt", async () => {
  const v = vergleich();
  v.comparisons[0].separateOwnPickup = { ...weg("separate", 2, 1, euro(2468, 469)), handover: "own_daily_pickup", shippingDate: "2026-10-27", comparedTo: "separate", difference: { status: "confirmed", comparedKind: "separate", netCents: 348, grossCents: 415 } };
  const p = await seite({ compare: () => ({ body: v }) });
  await p.formular(); await berechneAngebote(p.page);
  const text = norm(await p.page.locator("#paketvergleich").innerText());
  assert.match(text, /Mit Daily Pickup, Übergabe am 27\.10\.2026 .*Einzeln mit Daily Pickup 2 Sendungen mit je 1 Paket 24,68 €/); assert.match(text, /3,48 € günstiger als einzeln mit regulärer Abholung am selben Tag\./);
  const daily = p.page.locator(".vpl-option", { has: p.page.locator("#vpl-vorbereiten-separate-daily") });
  assert.equal(await daily.count(), 1);
  assert.doesNotMatch(norm(await daily.innerText()), /Empfohlen|Günstigste/);
  await p.page.click("#vpl-vorbereiten-separate-daily"); await p.page.click("#vpl-anlegen"); await p.phase("confirm");
  assert.equal(p.rufe.find((r) => r.methode === "POST" && r.pfad === "/api/shipment-plans").body.handover, "own_daily_pickup");
  await p.ende();
  // Ohne diese Wahl trägt die Vorbereitung keine Übergabe.
  const q = await seite({ compare: () => ({ body: v }) });
  await q.zumPlan();
  assert.equal("handover" in q.rufe.find((r) => r.methode === "POST" && r.pfad === "/api/shipment-plans").body, false);
  await q.ende();
});

test("V16c — gemeinsam mit Daily Pickup: eigene Gruppe mit eigenem Tag, ohne Knopf und mit Hinweis auf das Angebot; schmal ohne Querscrollen", async () => {
  const v = vergleich();
  const eigen = { handover: "own_daily_pickup", shippingDate: "2026-11-05", note: "In einzelnen Regionen kann Feiertag sein." };
  Object.assign(v.comparisons[0], {
    jointOwnPickup: { ...weg("joint", 1, 2, euro(4100, 779)), ...eigen, comparedTo: "joint", difference: null },
    separateOwnPickup: { ...weg("separate", 2, 1, euro(2816, 535)), ...eigen, comparedTo: "jointOwnPickup", difference: { status: "confirmed", comparedKind: "separate", netCents: 1284, grossCents: 1528 } } });
  const p = await seite({ compare: () => ({ body: v }) });
  await p.formular(); await berechneAngebote(p.page);
  const gruppe = p.page.locator("#paketvergleich [data-daily-gruppe]");
  const text = norm(await gruppe.innerText());
  assert.match(text, /^Mit Daily Pickup, Übergabe am 05\.11\.2026 Gemeinsam mit Daily Pickup 1 Sendung mit 2 Paketen 41,00 €.*Auswählbar unten am Angebot/);
  assert.match(text, /Einzeln mit Daily Pickup .*12,84 € günstiger als gemeinsam mit Daily Pickup\./);
  assert.match(text, /Wir beauftragen dafür keine Abholung\. In einzelnen Regionen kann Feiertag sein\.$/);
  assert.equal(await p.page.locator('[data-option="joint-daily"] button').count(), 0, "gebucht wird sie am Angebot selbst");
  const ordner = path.join(process.cwd(), "tests", "e2e", "screenshots"); mkdirSync(ordner, { recursive: true });
  for (const b of [1440, 768, 390, 320]) {
    await p.page.setViewportSize({ width: b, height: 900 });
    assert.equal(await p.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${b} px`);
    await p.page.locator("#paketvergleich").screenshot({ path: path.join(ordner, `daily-vergleich-gemeinsam-${b}.png`) });
  }
  await p.ende();
});

test("V16b — wie live: Steht ein anderer Vergleich vorn, ist Daily Pickup ohne Aufklappen sichtbar und lässt sich vorbereiten", async () => {
  const v = vergleich();
  const erster = v.comparisons[0];
  const mitDaily = { ...structuredClone(erster), key: "zweiter", serviceLabel: "UPS Standard",
    separateOwnPickup: { ...weg("separate", 2, 1, euro(2468, 469)), optionKey: "daily-zwei", handover: "own_daily_pickup", shippingDate: "2026-10-27", comparedTo: "separate", difference: { status: "confirmed", comparedKind: "separate", netCents: 348, grossCents: 415 } } };
  v.comparisons = [{ ...erster, fulfillmentMode: "dropoff" }, { ...structuredClone(erster), key: "dritter", serviceLabel: "UPS Express" }, mitDaily];
  const p = await seite({ compare: () => ({ body: v }) });
  await p.formular(); await berechneAngebote(p.page);
  assert.equal(await p.page.locator(".vpl-mehr").evaluate((d) => d.open), false);
  const daily = p.page.locator('[id^="vpl-vorbereiten-separate-daily"]');
  assert.equal(await daily.count(), 1); assert.equal(await daily.isVisible(), true);
  assert.equal(await p.page.locator("#paketvergleich > .vpl-weiterer").count(), 1);
  const ids = await p.page.locator("#paketvergleich [id]").evaluateAll((e) => e.map((x) => x.id));
  assert.equal(new Set(ids).size, ids.length, "jede Kennung einmal");
  const ordner = path.join(process.cwd(), "tests", "e2e", "screenshots"); mkdirSync(ordner, { recursive: true });
  for (const b of [1440, 390, 320]) {
    await p.page.setViewportSize({ width: b, height: 900 });
    assert.equal(await p.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${b} px`);
    await p.page.locator("#paketvergleich").screenshot({ path: path.join(ordner, `daily-vergleich-zweiter-${b}.png`) });
  }
  await daily.click(); await p.page.click("#vpl-anlegen"); await p.phase("confirm");
  const anlage = p.rufe.find((r) => r.methode === "POST" && r.pfad === "/api/shipment-plans").body;
  assert.deepEqual([anlage.optionKey, anlage.handover], ["daily-zwei", "own_daily_pickup"]);
  await p.ende();
});

test("V13 — „Stand aktualisieren“ ohne Verbindung sagt es; danach verschwindet die Meldung mit dem neuen Stand", async () => {
  const p = await seite();
  await p.zumPlan();
  p.plan = stand(["booked", "unclear"], { state: "confirmed", revision: 4 });
  await p.page.reload({ waitUntil: "domcontentloaded" }); await p.phase("unclear");
  const weg = (route) => route.abort();
  await p.page.route(`**/api/shipment-plans/${PLAN}`, weg);
  await p.page.click("#vpl-aktualisieren");
  await p.page.waitForSelector(".vpl-meldung");
  assert.match(norm(await p.page.locator(".vpl-meldung").innerText()), /kann veraltet sein/);
  await p.page.unroute(`**/api/shipment-plans/${PLAN}`, weg);
  p.plan = stand(["booked", "booked"], { state: "completed", revision: 4 });
  await p.page.click("#vpl-aktualisieren"); await p.phase("done");
  assert.equal(await p.page.locator(".vpl-meldung").count(), 0);
  await p.ende();
});

test("V14 — verlangt erst die Preisprüfung die Adressart, erscheint die Frage; mit der Antwort geht es weiter", async () => {
  const p = await seite({ anlegen: (b) => (typeof b.deliveryIsResidential === "boolean" ? null
    : { status: 422, body: { code: "ADDRESS_TYPE_REQUIRED", error: "Bitte geben Sie an, ob die Zustelladresse eine Privatadresse ist." } }) });
  await p.formular(); await berechneAngebote(p.page);
  await p.page.click("#vpl-vorbereiten-separate");
  assert.equal(await p.page.locator('.vpl-vorbereitung input[type="radio"]').count(), 0);
  await p.page.click("#vpl-anlegen");
  await p.page.getByRole("radio", { name: "Privatadresse" }).check();
  await p.page.click("#vpl-anlegen"); await p.phase("confirm");
  assert.equal(p.rufe.filter((r) => r.methode === "POST" && r.pfad === "/api/shipment-plans").at(-1).body.deliveryIsResidential, true);
  await p.ende();
});

test("V15 — nach „Zurück“ gilt nur ein gültiger Vergleich weiter: ein abgelaufener und eine Pause werden neu gefragt", async () => {
  for (const erste of [{ ...vergleich(), expiresAt: "2026-01-01T00:00:00Z" }, { available: false, reason: "quota" }]) {
    const p = await seite({ compare: (() => { let n = 0; return () => ({ body: n++ === 0 ? erste : vergleich() }); })() });
    await p.formular(); await berechneAngebote(p.page); await p.page.waitForSelector("#paketvergleich, .vpl-ohne-vergleich");
    await p.page.locator(".offer-card button.offer-cta-btn").first().click(); await p.page.waitForURL(/\/booking/);
    await p.page.locator("button").filter({ hasText: /^Zurück$/ }).first().click(); await p.page.waitForURL(/\/dashboard/);
    await p.page.waitForSelector("#vpl-vorbereiten-separate");
    assert.equal(p.anzahl("/compare"), 2);
    await p.ende();
  }
});
