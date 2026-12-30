// E2E: Daily Pickup direkt am UPS-Tarif, angemeldeter Bereich (Betreiberauftrag 2026-12-28) — echter Dev-Server, echter
// Browser, gemocktes Backend. Keine Buchung, kein Anbieter. Den Weg mit echtem Server und echter Datenbank prüft das
// Backend-Repository (tests/manual/browser-paketvergleich.js).
//
//   D1  Karte: zwei Wege, zwei Serverpreise, echter Vorteil, reguläre Abholung vorausgewählt; Netto/Brutto. Wahl →
//       Buchungsseite → ein nicht vorausgewähltes Häkchen → Buchung mit genau dieser Bestätigung.
//   D2  Gleicher Preis: wählbar ohne Ersparnis. Höherer Preis: der wirkliche Betrag, nie „günstiger“.
//   D3  Heute nicht verfügbar: ein Satz, reguläre Abholung bleibt buchbar. Ein Server ohne diesen Weg: alles wie bisher.
//   D4  Abgelehnt bei der Buchung: nichts gebucht, nichts still umgestellt; der Kunde wählt selbst die reguläre Abholung.
//   D5  Der Server verlangt eine neue Bestätigung oder nennt einen anderen Stand: erneut bestätigen, nichts gebucht.
//   D6  Zwischen Karte und Buchungsseite nicht mehr verfügbar: eine offene Wahl, erneut prüfen oder reguläre Abholung.
//   D7  Nur mit der Tastatur von der Karte bis zur Buchung.
//   D8  320, 360, 390, 768 und 1440 px: kein Querscrollen, Karte und Bestätigung bedienbar.
//   D10 Ein späterer Übergabetag (2026-12-29): gleicher Preis, wählbar, der Tag steht von der Karte bis zur Erfolgsseite da.
//   D11 Reguläre Abholung morgen, eigene Übergabe heute: beide Tage, kein Sparbetrag. Nennt der Server auf der Buchungsseite
//       einen anderen Tag als die Karte, wählt der Kunde neu.
//   D12 Ein älterer Server ohne Übergabetage: alles wie am 2026-12-28.
//   D13 Die Auswahl der Lieferadresse, während die Seite noch weich scrollt: Auslöser und Liste stehen danach im Bild.
//   D9  Angemeldeter Rechner → „Neue Sendung“ und Übernahme aus dem öffentlichen Rechner: die Wahl reist als Wunsch mit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { STANDARD_PAKET, STANDARD_SENDUNGSANGABEN, fuelleAdresse, fuelleSendungsangaben, fuelleVersandformular } from "./helpers/newShipmentForm.mjs";
import { lieferadressZustand, mockeLieferadresse, waehleLieferadresse } from "./helpers/residentialPriceInputs.mjs";
import { bestaetigungFuer, buchungsAblehnung, eigeneAbholungZustand, mockeEigeneAbholung, sperreEigeneAbholung } from "./helpers/ownPickup.mjs";
import { optionenOeffnen } from "./helpers/bookingOptions.mjs";

const PORT = 5841, BASE = `http://127.0.0.1:${PORT}`;
const HEUTE = "2026-10-21", UHR = "2026-10-21T10:00:00+02:00";   // Mittwoch
const PK = `pk1_${"U".repeat(22)}`;
const USER = { id: 1, email: "max@example.com", company_name: "Muster GmbH", name: "Max Mustermann", role: "customer", status: "approved", country: "DE", zip: "73207", customer_number: "CE-K-10995" };
// Serverbeträge (Fixturewerte): B ohne, S mit Zuschlag für die Abholung heute; P* dasselbe an eine Privatadresse.
const B = { net: 12.34, vat: 2.34, gross: 14.68 }, S = { net: 15.36, vat: 2.92, gross: 18.28 };
const PB = { net: 15.52, vat: 2.95, gross: 18.47 }, PS = { net: 18.54, vat: 3.52, gross: 22.06 };
const SD = { net: 3.02, vat: 0.58, gross: 3.6 }, RES = { net: 3.18, vat: 0.6, gross: 3.78 };
const eigener = (p, difference) => ({ available: true, shippingDate: HEUTE, netPrice: p.net, vatAmount: p.vat, finalPrice: p.gross, difference });
const TG = {
  offerId: "22aa0000000000000000000000000022", productKey: PK, publicCarrierId: "ups", publicServiceName: "Standardversand", serviceType: "pickup",
  collectionDate: HEUTE, collectionReadyFrom: "11:30", deliveryDate: null, deliveryDateMin: null, deliveryDateMax: null, transitDaysMin: 1, transitDaysMax: 2,
  deliveryTime: "1–2 Tage", netPrice: S.net, vatAmount: S.vat, finalPrice: S.gross, currency: "EUR", bookable: false, unavailableReason: "price_inputs_required",
  priceCompleteness: "indicative", requiredPriceInputs: ["deliveryIsResidential"], availableWithShipmentDetails: true, chargeableWeight: 2, labelFormats: ["PDF"],
  labelSizes: ["A4", "Thermal"], labelFormatOptions: [], insuranceAvailable: false, insuranceDetails: null, trackingAvailable: true, printerRequired: false, tariffLimits: [],
  pickupToday: true, pickupTodayUntil: "16:45", sameDaySurchargeNet: SD.net, sameDaySurchargeGross: SD.gross, ownPickup: eigener(B, { net: 3.02, gross: 3.6 }),
};
const JM = {
  id: 11, shipper_tariff_id: 3307, offerId: "ju-aa-000000000000000000000000011", productKey: `pk1_${"J".repeat(22)}`, publicCarrierId: "dhl", publicCarrierName: "DHL Express",
  publicServiceName: "Expressversand", serviceType: "pickup", pickupToday: true, pickupDate: HEUTE, netPrice: 18.65, vatAmount: 3.54, finalPrice: 22.19, currency: "EUR",
  transitDaysMin: 1, transitDaysMax: 1, trackingAvailable: true, printerRequired: false, bookable: true, requiredPriceInputs: [], availableWithShipmentDetails: true,
  labelFormatOptions: ["A4", "A6"], labelSizes: ["A4", "A6"],
};
const PRUEFUNG = {
  input: { from_country: "DE", from_zip: "73207", from_city: "Plochingen", to_country: "DE", to_zip: "10115", to_city: "Berlin", packageCount: 1, weight: 2, length: 30, width: 20, height: 15,
    serviceFilter: "all", shippingModeFilter: "all", shippingDate: HEUTE, publicCarrierIds: [] },
  selection: { productKey: PK, publicCarrierId: "ups", publicServiceName: "Standardversand", priceStatus: "from", netPrice: B.net, vatAmount: B.vat, finalPrice: B.gross, currency: "EUR", handover: "own_daily_pickup" },
  issuedAt: "2026-10-21T07:55:00.000Z", expiresAt: "2026-10-21T08:55:00.000Z",
};

const norm = (s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
const inhalt = async (loc) => norm(await loc.first().innerText());
const kurz = (ms) => new Promise((r) => setTimeout(r, ms));
const EIGENE = 'input[type="radio"][value="own_daily_pickup"]', REGULAER = 'input[type="radio"][value="collection"]';
let server, browser;

const BESTAETIGUNG = bestaetigungFuer(HEUTE, HEUTE);

async function seite({ tarife = [TG, JM], breite = 1440, status = 200, buche = null, tag = HEUTE, note = null, alterServer = false } = {}) {
  const page = await browser.newPage({ viewport: { width: breite, height: 1000 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const p = { page, fehler: [], book: [], calc: [], anfragen: [], pfade: [] };
  page.on("pageerror", (e) => p.fehler.push(String(e)));
  await page.clock.setFixedTime(new Date(UHR));
  p.lz = lieferadressZustand({ offerId: TG.offerId, geschaeft: S, privat: PS, zuschlag: RES,
    sameDay: { basis: B, zuschlag: SD, block: { pickupTodayUntil: "16:45", collectionDate: HEUTE, collectionReadyFrom: "11:45" } } });
  p.uebergabe = eigeneAbholungZustand({ lz: p.lz, eigen: { geschaeft: B, privat: PB }, heute: HEUTE, tag, note, alterServer });
  p.uebergabe.statusStatus = status;
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request(), pfad = new URL(req.url()).pathname;
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) }).catch(() => {});
    p.pfade.push(pfad);
    if (pfad.endsWith("/kundenbereich")) return json({ user: USER });
    if (pfad.endsWith("/api/shipping/launch-scope")) return json({ countries: ["AT", "BE", "DE", "FR", "IT", "NL"], originCountries: ["DE"] });
    if (pfad.endsWith("/api/legal/booking-context")) return json({ enabled: false });
    if (pfad === "/api/price-quote/handoff/verify") return json(PRUEFUNG);
    if (pfad.endsWith("/kunde/shipments")) return json({ shipments: [], nextCursor: null });
    if (pfad.includes("/kunde/invoices")) return json({ invoices: [], summary: null });
    if (pfad.includes("/kunde/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    if (pfad.includes("/api/kunde/addresses")) return json({ addresses: [], pagination: { total: 0 } });
    if (pfad.includes("/api/kunde/")) return json({ items: [], drafts: [], nextCursor: null });
    if (pfad.includes("/api/jumingo/calculate-price")) {
      p.calc.push(req.postDataJSON()); p.vertrag = new URL(req.url()).searchParams.get("ownPickupContract");
      return json({ ceShipmentId: 4995, tariffs: tarife, availableShippingModes: ["standard", "express"], publicCarriers: [{ id: "ups", name: "UPS" }, { id: "dhl", name: "DHL Express" }],
        customsRequired: false, fromCountryCode: "DE", toCountryCode: "DE", exportDeclaration: null });
    }
    if (pfad.includes("/api/jumingo/book")) {
      const body = req.postDataJSON();
      p.book.push(body);
      const a = (buche && buche(p, body)) || buchungsAblehnung(p.uebergabe, body);
      if (a) return json(a.json, a.status);
      const preis = p.lz.bound ? p.lz.privat : p.lz.geschaeft;
      return json({ message: "Sendung gebucht", ceShipmentId: 4995, invoiceNumber: "CE-RE26-00995", businessOrderNumber: "CE-BS26-00995", dueDate: null, amount: preis.gross, billingMode: "single",
        testBooking: false, voucherCode: null, deliveryNote: null, orderConfirmation: { number: "CE-AB26-00995", issuedAt: `${HEUTE}T08:00:00Z` }, shippingDocuments: [], priceComponents: null,
        ...(p.uebergabe.selected ? { handoverMode: "own_daily_pickup", handoverDate: tag } : {}) });
    }
    return json({});
  });
  await mockeLieferadresse(page, p.lz, p.anfragen);
  await mockeEigeneAbholung(page, p.uebergabe);
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));

  p.karte = (t = TG) => page.locator(`.offer-card:has(button[aria-controls="offer-details-${t.offerId}"])`);
  p.zuDenAngeboten = async () => {
    await page.goto(`${BASE}/dashboard?page=new`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".offers-form-section", { timeout: 20000 });
    await fuelleVersandformular(page, { paket: { ...STANDARD_PAKET, packageCount: "1" } });
    await page.locator(".offers-calc-cta button").first().click();
    await page.waitForSelector(".offer-card", { timeout: 20000 });
  };
  p.waehle = async (t = TG) => { await p.karte(t).locator("button.offer-cta-btn").click(); await optionenOeffnen(page); await page.waitForSelector("#booking-reference-toggle", { timeout: 20000 }); };
  p.weiter = async () => { await page.getByRole("button", { name: /^Weiter/ }).first().click(); await page.waitForSelector(".booking-confirm-panel", { timeout: 20000 }); };
  // Bis zur letzten Bestätigung mit gewählter eigener Tagesabholung und Geschäftsadresse.
  p.bisZurBestaetigung = async () => {
    await p.zuDenAngeboten(); await p.karte().locator(EIGENE).check(); await p.waehle();
    await page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
    await waehleLieferadresse(page, false); await p.weiter();
    await page.waitForSelector("#own-pickup-bestaetigung", { timeout: 20000 });
  };
  p.zustimmen = async () => { await page.locator(".booking-agb-checkbox").first().check(); await page.check("#booking-prohibited-goods"); };
  p.buchen = () => page.getByRole("button", { name: /Kostenpflichtig buchen/ }).click();
  p.ohneQuerlauf = async (wo) => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, `${wo}: Querscrollen`);
  p.beleg = async (name) => {
    const ordner = path.join(process.cwd(), "tests", "e2e", "screenshots"); mkdirSync(ordner, { recursive: true });
    await page.screenshot({ path: path.join(ordner, `daily-${name}.png`) });
  };
  p.ende = async () => {
    const text = norm(await page.evaluate(() => document.body.innerText));
    assert.doesNotMatch(text, /transglobal|jumingo|colfee|own_daily_pickup|OWN_PICKUP/i, "ein interner Name steht auf der Seite");
    assert.deepEqual(p.fehler, []); await page.close();
  };
  return p;
}

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "ignore", ...DEV_SERVER_SPAWN });
  for (let i = 0; i < 180; i++) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* startet noch */ }
    await kurz(500);
  }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  browser = await chromium.launch({ headless: true, executablePath: root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined });
});
test.after(async () => { await browser?.close(); await stopDevServer(server, "SIGKILL"); });

test("D1 — zwei Wege mit zwei Preisen am Tarif, eine Bestätigung, eine Buchung", async () => {
  const p = await seite();
  await p.zuDenAngeboten();
  const karte = p.karte();
  const wege = karte.locator(".uebergabe-weg");
  assert.equal(await wege.count(), 2);
  assert.match(await inhalt(wege.nth(0)), /^Reguläre Abholung heute, 21\.10\.2026 15,36 €$/);
  assert.match(await inhalt(wege.nth(1)), /Daily Pickup · eigene UPS-Tagesabholung heute, 21\.10\.2026 12,34 € Für Ihre bereits bestehende feste UPS-Tagesabholung\. 3,02 € günstiger/);
  assert.equal(await karte.locator(REGULAER).isChecked(), true, "die günstigere Übergabe wählt sich nie von selbst");
  assert.equal(await inhalt(karte.locator(".offer-price")), "15,36 €");
  assert.equal(await p.page.locator(".uebergabe-wahl").count(), 1, "nur der eine Tarif trägt die Wahl");
  // Brutto: beide Beträge und der Vorteil wechseln gemeinsam.
  await p.page.getByRole("button", { name: "inkl. MwSt.", exact: true }).click();
  assert.match(await inhalt(wege.nth(0)), /18,28 €/); assert.match(await inhalt(wege.nth(1)), /14,68 €.*3,60 € günstiger/);
  await p.page.getByRole("button", { name: "exkl. MwSt.", exact: true }).click();

  await karte.locator(EIGENE).check();
  assert.equal(await inhalt(karte.locator(".offer-price")), "12,34 €", "der Kartenpreis folgt der Wahl");
  assert.match(await inhalt(karte.locator(".offer-tl-node--start")), /Übergabe.*21\.10\./);
  assert.equal(p.vertrag, "2", "die Oberfläche kennt Übergabetage");
  assert.equal(await karte.locator(".offer-price-hint").count(), 0, "kein Zuschlag für eine Abholung, die niemand beauftragt");
  await p.beleg("karte-1440");
  assert.equal(p.uebergabe.selectCalls.length, 0, "vor der Buchungsseite geht keine Wahl an den Server");
  assert.deepEqual([await p.page.locator(".steps-bar").count(), await inhalt(p.karte(JM).locator(".offer-price"))], [0, "18,65 €"], "die Wahl öffnet nichts und ändert nur diese Karte");

  await p.waehle();
  await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
  assert.deepEqual(p.uebergabe.selectCalls, [{ offerId: TG.offerId, offerRevision: 0, selected: true, confirmAtBooking: true }]);
  assert.equal(await p.page.locator("#own-pickup-eigene").isChecked(), true);
  await waehleLieferadresse(p.page, false);
  await p.weiter();
  const haken = p.page.locator("#own-pickup-bestaetigung");
  await haken.waitFor();
  assert.equal(await haken.isChecked(), false, "nie vorausgewählt");
  assert.equal(await p.page.locator("#own-pickup-confirmation input").count(), 1, "genau eine Bestätigung");
  assert.equal(await inhalt(p.page.locator("#own-pickup-confirmation .booking-agb-text")), BESTAETIGUNG.text);
  assert.equal(await inhalt(p.page.locator("#own-pickup-hinweis")), BESTAETIGUNG.hint);
  assert.match(await inhalt(p.page.locator(".booking-confirm-panel")), /14,68 €/);

  await p.zustimmen(); await p.buchen();
  await p.page.waitForSelector("#own-pickup-fehlt");
  assert.equal(p.book.length, 0, "ohne Bestätigung geht nichts hinaus");
  assert.equal(await p.page.evaluate(() => document.activeElement.id), "own-pickup-bestaetigung");
  await p.beleg("bestaetigung-1440");
  await haken.check();
  assert.equal(await p.page.locator("#own-pickup-fehlt").count(), 0);
  await p.buchen();
  await p.page.getByText("Geben Sie Ihre Sendung am 21.10.2026 Ihrer eigenen UPS-Tagesabholung mit.").first().waitFor({ timeout: 20000 });
  assert.equal(p.book.length, 1);
  assert.deepEqual(p.book[0].ownPickupConfirmation, { confirmed: true, version: BESTAETIGUNG.version });
  assert.equal(p.book[0].offerRevision, p.lz.revision);
  await p.ende();
});

test("D2 — gleicher Preis bleibt wählbar ohne Ersparnis; ein höherer Preis steht mit seinem Betrag da", async () => {
  for (const [eigen, betrag] of [[eigener(S, { net: 0, gross: 0 }), "15,36 €"], [eigener({ net: 16.4, vat: 3.12, gross: 19.52 }, { net: -1.04, gross: -1.24 }), "16,40 €"], [eigener(B, null), "12,34 €"]]) {
    const p = await seite({ tarife: [{ ...TG, ownPickup: eigen }, JM] });
    await p.zuDenAngeboten();
    const weg = p.karte().locator(".uebergabe-weg").nth(1);
    assert.ok((await inhalt(weg)).includes(betrag));
    assert.doesNotMatch(await inhalt(p.karte().locator(".uebergabe-wahl")), /günstiger|0,00/);
    await p.karte().locator(EIGENE).check();
    assert.equal(await inhalt(p.karte().locator(".offer-price")), betrag);
    await p.ende();
  }
});

test("D3 — heute nicht verfügbar oder ein Server ohne diesen Weg: die reguläre Abholung bleibt, wie sie ist", async () => {
  const satz = "Heute kommt keine feste UPS-Tagesabholung.";
  for (const [ownPickup, status] of [[{ available: false, reason: "no_pickup_today", message: satz }, 200], [undefined, 404], [{ available: true }, 200]]) {
    const p = await seite({ tarife: [{ ...TG, ownPickup }, JM], status });
    if (status === 200) sperreEigeneAbholung(p.uebergabe, "no_pickup_today", satz);
    await p.zuDenAngeboten();
    assert.equal(await p.karte().locator(EIGENE).count(), 0);
    if (ownPickup && ownPickup.message) assert.match(await inhalt(p.karte().locator(".uebergabe-wahl--nicht-heute")), new RegExp(satz.replace(".", "\\.")));
    else assert.equal(await p.karte().locator(".uebergabe-wahl").count(), 0, "eine unlesbare Angabe zeigt nichts");
    assert.equal(await inhalt(p.karte().locator(".offer-price")), "15,36 €");
    await p.waehle(); await waehleLieferadresse(p.page, false); await p.weiter();
    assert.equal(await p.page.locator("#own-pickup-confirmation").count(), 0);
    await p.zustimmen(); await p.buchen();
    await p.page.waitForFunction(() => /CE-AB26-00995/.test(document.body.innerText), null, { timeout: 20000 });
    assert.deepEqual([p.uebergabe.selectCalls.length, p.book.length, "ownPickupConfirmation" in p.book[0]], [0, 1, false]);
    await p.ende();
  }
});

test("D4 — bei der Buchung abgelehnt: nichts gebucht, nichts still umgestellt, der Kunde wählt selbst neu", async () => {
  const p = await seite();
  await p.bisZurBestaetigung();
  await p.page.check("#own-pickup-bestaetigung"); await p.zustimmen();
  sperreEigeneAbholung(p.uebergabe, "paused", "Die Übergabe an die eigene UPS-Tagesabholung ist derzeit nicht verfügbar.");
  await p.buchen();
  await p.page.waitForSelector('[data-own-pickup="unavailable"]', { timeout: 20000 });
  assert.equal(p.book.length, 1);
  assert.equal(p.uebergabe.selectCalls.length, 1, "keine automatische Umstellung");
  assert.match(await inhalt(p.page.locator('[data-own-pickup="unavailable"]')), /derzeit nicht verfügbar/);
  await p.page.click("#own-pickup-aendern");
  await p.page.waitForFunction(() => !document.querySelector("#own-pickup-aendern"), null, { timeout: 20000 });
  assert.equal(p.uebergabe.selectCalls.at(-1).selected, false);
  await waehleLieferadresse(p.page, false); await p.weiter();
  assert.equal(await p.page.locator("#own-pickup-confirmation").count(), 0);
  assert.match(await inhalt(p.page.locator(".booking-confirm-panel")), /18,28 €/, "wieder der Preis der regulären Abholung");
  await p.buchen();
  await p.page.waitForFunction(() => /CE-AB26-00995/.test(document.body.innerText), null, { timeout: 20000 });
  assert.equal("ownPickupConfirmation" in p.book[1], false);
  await p.ende();
});

test("D5 — neue Bestätigung verlangt oder anderer Stand: nichts gebucht, erneut bestätigen", async () => {
  const p = await seite({ buche: (q) => (q.book.length === 1 ? { status: 422, json: { error: "Bitte bestätigen Sie die Übergabe an Ihre eigene UPS-Tagesabholung.", code: "OWN_PICKUP_CONFIRMATION_REQUIRED" } }
    : q.book.length === 2 ? { status: 409, json: { error: "Das Angebot wurde zwischenzeitlich geändert.", code: "OFFER_CHANGED" } } : null) });
  await p.bisZurBestaetigung();
  await p.page.check("#own-pickup-bestaetigung"); await p.zustimmen(); await p.buchen();
  await p.page.waitForSelector("#own-pickup-fehlt", { timeout: 20000 });
  assert.equal(await p.page.locator("#own-pickup-bestaetigung").isChecked(), false, "die alte Bestätigung gilt nicht weiter");
  await p.page.check("#own-pickup-bestaetigung"); await p.buchen();
  // Anderer Stand: zurück zur Lieferadresse, neue Bindung, neue Bestätigung.
  await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
  assert.equal(p.book.length, 2);
  await waehleLieferadresse(p.page, true); await p.weiter();
  await p.page.waitForSelector("#own-pickup-bestaetigung");
  assert.equal(await p.page.locator("#own-pickup-bestaetigung").isChecked(), false, "neuer Preis, neue Bestätigung");
  assert.match(await inhalt(p.page.locator(".booking-confirm-panel")), /18,47 €/);
  await p.page.check("#own-pickup-bestaetigung"); await p.buchen();
  await p.page.waitForFunction(() => /CE-AB26-00995/.test(document.body.innerText), null, { timeout: 20000 });
  assert.equal(p.book.length, 3);
  await p.ende();
});

test("D6 — nach der Wahl an der Karte nicht mehr verfügbar: die Wahl bleibt offen, bis der Kunde entscheidet", async () => {
  const p = await seite();
  await p.zuDenAngeboten(); await p.karte().locator(EIGENE).check();
  sperreEigeneAbholung(p.uebergabe, "not_available", "Die Übergabe an die eigene UPS-Tagesabholung ist derzeit nicht verfügbar.");
  await p.waehle();
  await p.page.waitForSelector("#own-pickup-aendern", { timeout: 20000 });
  assert.equal(p.uebergabe.selectCalls.length, 0);
  await p.page.getByRole("button", { name: /^Weiter/ }).first().click();
  await kurz(300);
  assert.equal(await p.page.locator(".booking-confirm-panel").count(), 0, "ohne Entscheidung geht es nicht weiter");
  // Erneut prüfen: Der Weg ist wieder frei, der Wunsch wird übernommen.
  p.uebergabe.gesperrt = null;
  await p.page.click("#own-pickup-erneut");
  await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
  // Und bewusst zurück zur regulären Abholung.
  await p.page.click("#own-pickup-regulaer");   // springt erst mit der Antwort des Servers um
  await p.page.waitForSelector('[data-own-pickup="available"]', { timeout: 20000 });
  assert.equal(p.uebergabe.selectCalls.at(-1).selected, false);
  await waehleLieferadresse(p.page, false); await p.weiter();
  assert.equal(await p.page.locator("#own-pickup-confirmation").count(), 0);
  assert.match(await inhalt(p.page.locator(".booking-confirm-panel")), /18,28 €/);
  await p.ende();
});

test("D6b — zurück, während der Server die Wahl noch übernimmt: Die späte Antwort holt den Kunden nicht zurück", async () => {
  const p = await seite();
  await p.zuDenAngeboten(); await p.karte().locator(EIGENE).check();
  let weiter; p.uebergabe.halten = new Promise((r) => { weiter = r; });
  await p.waehle();
  for (let i = 0; i < 100 && p.uebergabe.selectCalls.length === 0; i++) await kurz(50);
  assert.equal(p.uebergabe.selectCalls.length, 1);
  await p.page.goBack();
  await p.page.waitForSelector(".offer-card", { timeout: 20000 });
  const vorher = p.page.url();
  weiter(); p.uebergabe.halten = null;
  await kurz(600);
  assert.equal(p.page.url(), vorher);
  assert.equal(await p.page.locator("#booking-reference-toggle").count(), 0, "die Buchungsseite öffnet sich nicht von selbst");
  assert.equal(p.book.length, 0);
  // Erneut öffnen: Der Server führt die Wahl bereits, sie wird übernommen.
  await p.karte().locator(EIGENE).check(); await p.waehle();
  await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
  assert.equal(p.uebergabe.selectCalls.length, 1, "keine zweite Wahl");
  await p.ende();
});

test("D6c — zurück, bevor die nächste Seite geladen ist: Eine späte Statusantwort öffnet die Buchungsseite nicht erneut", async () => {
  const p = await seite();
  await p.zuDenAngeboten(); await p.karte().locator(EIGENE).check(); await p.waehle();
  await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
  // Neu geladen: Das Dashboard ist noch nicht im Speicher und lässt auf sich warten, ebenso die Statusantwort.
  let status, laden;
  p.uebergabe.statusHalten = new Promise((r) => { status = r; });
  const dashboard = new Promise((r) => { laden = r; });
  await p.page.route("**/src/pages/DashboardPage.jsx*", async (route) => { await dashboard; await route.continue().catch(() => {}); });
  const vorher = p.uebergabe.statusCalls.length;
  await p.page.reload({ waitUntil: "domcontentloaded" });
  await optionenOeffnen(p.page);
  await p.page.waitForSelector("#booking-reference-toggle", { timeout: 20000 });
  for (let i = 0; i < 100 && p.uebergabe.statusCalls.length === vorher; i++) await kurz(50);
  // Die Wahl wurde inzwischen in einem zweiten Tab zurückgenommen: Die Seite würde dem Serverstand folgen.
  p.uebergabe.selected = false;
  await p.page.evaluate(() => window.history.back());
  await p.page.waitForFunction(() => window.location.pathname === "/dashboard", null, { timeout: 10000 });
  assert.equal(await p.page.locator("#booking-reference-toggle").count(), 1, "die alte Seite steht noch");
  status(); p.uebergabe.statusHalten = null;
  await kurz(500);
  assert.equal(new URL(p.page.url()).pathname, "/dashboard");
  laden();
  await p.page.waitForSelector(".offers-form-section", { timeout: 20000 });
  assert.equal(new URL(p.page.url()).pathname, "/dashboard");
  assert.equal(p.book.length, 0);
  await p.ende();
});

test("D13 — Auswahl während einer weichen Scrollfahrt geöffnet: die ganze Liste steht im Bild", async () => {
  // Der Fokus per Tabulator und der Seitenwechsel scrollen weich. Endete die Fahrt erst nach dem Öffnen, stand der
  // Auslöser am unteren Rand und die Liste darunter, außerhalb des Fensters.
  const p = await seite();
  await p.zuDenAngeboten();
  await p.karte().locator(EIGENE).check(); await p.waehle();
  const knopf = p.page.locator("#residential-delivery");
  await knopf.waitFor({ state: "visible", timeout: 20000 });
  for (const wann of [0, 120]) {
    await p.page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
    await kurz(400);
    await knopf.evaluate(async (el, ms) => {
      el.scrollIntoView({ block: "end" });
      if (ms) await new Promise((r) => setTimeout(r, ms));
      el.focus({ preventScroll: true });
      el.click();
    }, wann);
    await kurz(900);
    const r = await p.page.evaluate(() => {
      const l = document.querySelector("#residential-delivery-liste")?.getBoundingClientRect(), a = document.querySelector("#residential-delivery").getBoundingClientRect();
      return { hoehe: innerHeight, ausloeser: [a.top, a.bottom], liste: l ? [l.top, l.bottom, document.querySelector("#residential-delivery-liste").scrollHeight - Math.round(l.height)] : null };
    });
    assert.ok(r.liste, `nach ${wann} ms: die Liste ist zu`);
    assert.ok(r.ausloeser[0] >= 0 && r.liste[1] <= r.hoehe && r.liste[2] <= 2, `nach ${wann} ms: die Liste steht nicht ganz im Bild ${JSON.stringify(r)}`);
    await p.page.keyboard.press("Escape");
    await p.page.locator("#residential-delivery-liste").waitFor({ state: "detached", timeout: 5000 });
  }
  await p.ende();
});

test("D7 — nur mit der Tastatur: Wahl an der Karte, Bestätigung, Buchung", async () => {
  const p = await seite();
  await p.zuDenAngeboten();
  await p.karte().locator(REGULAER).focus();
  await p.page.keyboard.press("ArrowDown");
  assert.equal(await p.karte().locator(EIGENE).isChecked(), true);
  const ring = await p.karte().locator(EIGENE).evaluate((el) => { const s = getComputedStyle(el); const w = getComputedStyle(el.closest("label")); return [s.outlineStyle, w.outlineStyle, w.boxShadow, s.boxShadow].join("|"); });
  assert.doesNotMatch(ring, /^none\|none\|none\|none$/, "der Fokus ist nicht sichtbar");
  await p.page.keyboard.press("Tab");
  assert.equal(await p.page.evaluate(() => document.activeElement.classList.contains("offer-cta-btn")), true, "nach der Wahl folgt der Knopf dieser Karte");
  await p.page.keyboard.press("Enter");
  await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
  await waehleLieferadresse(p.page, false); await p.weiter();
  await p.page.locator("#own-pickup-bestaetigung").focus();
  await p.page.keyboard.press("Space");
  assert.equal(await p.page.locator("#own-pickup-bestaetigung").isChecked(), true);
  await p.page.locator(".booking-agb-checkbox").first().focus(); await p.page.keyboard.press("Space");
  await p.page.locator("#booking-prohibited-goods").focus(); await p.page.keyboard.press("Space");
  await p.page.getByRole("button", { name: /Kostenpflichtig buchen/ }).focus(); await p.page.keyboard.press("Enter");
  await p.page.waitForFunction(() => /CE-AB26-00995/.test(document.body.innerText), null, { timeout: 20000 });
  assert.equal(p.book.length, 1);
  await p.ende();
});

test("D8 — 320, 360, 390, 768 und 1440 px: kein Querscrollen, Preise und Ziele in der Karte", async () => {
  for (const breite of [320, 360, 390, 768, 1440]) {
    const p = await seite({ breite });
    await p.zuDenAngeboten();
    await p.ohneQuerlauf(`${breite} px, Liste`);
    const karte = await p.karte().boundingBox();
    for (const weg of await p.karte().locator(".uebergabe-weg").all()) {
      const w = await weg.boundingBox(), betrag = await weg.locator(".uebergabe-preis").boundingBox();
      assert.ok(w.height >= 44, `${breite} px: Ziel ${Math.round(w.height)} px`);
      assert.ok(await weg.locator(".uebergabe-name").evaluate((el) => { const r = document.createRange(), t = el.firstChild, wort = t.data.split(/[ -]/).sort((a, b) => b.length - a.length)[0], i = t.data.indexOf(wort); r.setStart(t, i); r.setEnd(t, i + wort.length); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size === 1; }), `${breite} px: ein Wort bricht mitten durch`);
      assert.ok(betrag.x >= karte.x && betrag.x + betrag.width <= karte.x + karte.width, `${breite} px: Betrag ragt aus der Karte`);
    }
    const [platz, hoehe] = await p.karte().evaluate((el) => [parseFloat(getComputedStyle(el).containIntrinsicBlockSize.replace("auto ", "")), el.getBoundingClientRect().height]);
    assert.ok(Math.abs(platz - hoehe) <= 0.12 * hoehe, `${breite} px: Platzhalter ${platz} px, Karte ${Math.round(hoehe)} px`);
    await p.karte().locator(EIGENE).check();
    await p.karte().scrollIntoViewIfNeeded(); await p.beleg(`karte-${breite}`);
    await p.waehle(); await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
    await p.ohneQuerlauf(`${breite} px, Schritt 1`);
    await p.page.locator('[data-own-pickup="selected"]').scrollIntoViewIfNeeded(); await p.beleg(`schritt1-${breite}`);
    await waehleLieferadresse(p.page, false); await p.weiter();
    await p.page.waitForSelector("#own-pickup-bestaetigung"); await p.ohneQuerlauf(`${breite} px, Bestätigung`);
    await p.page.locator("#own-pickup-confirmation").scrollIntoViewIfNeeded(); await p.beleg(`bestaetigung-${breite}`);
    await p.ende();
  }
});

test("D10 — späterer Übergabetag bei gleichem Preis: wählbar, und derselbe Tag steht bis zur Erfolgsseite da", async () => {
  const TAG = "2026-10-29", note = "In einzelnen Regionen kann Feiertag sein.";   // sechster möglicher Versandtag nach heute
  const spaet = { ...TG, collectionDate: TAG, collectionReadyFrom: "09:00", pickupToday: false, pickupTodayUntil: null, sameDaySurchargeNet: null, sameDaySurchargeGross: null, netPrice: B.net, vatAmount: B.vat, finalPrice: B.gross,
    ownPickup: { ...eigener(B, { net: 0, gross: 0 }), shippingDate: TAG, note, deliveryProjection: { kind: "estimated", dateMin: "2026-10-30", dateMax: "2026-11-02", timeUntil: null } } };
  for (const breite of [1440, 390]) {
    const p = await seite({ tarife: [spaet, JM], tag: TAG, note, breite });
    Object.assign(p.lz, { geschaeft: B, privat: PB, sameDay: null }); p.uebergabe.regulaer = { geschaeft: B, privat: PB, sameDay: null };
    await p.zuDenAngeboten();
    const wege = p.karte().locator(".uebergabe-weg");
    assert.match(await inhalt(wege.nth(0)), /^Reguläre Abholung am 29\.10\.2026 12,34 €$/);
    assert.match(await inhalt(wege.nth(1)), /Daily Pickup · eigene UPS-Tagesabholung am 29\.10\.2026 12,34 €/);
    assert.doesNotMatch(await inhalt(p.karte().locator(".uebergabe-wahl")), /günstiger|heute|0,00/);
    await p.karte().locator(EIGENE).check();
    assert.match(await inhalt(p.karte().locator(".offer-tl-node--start")), /29\.10\./);
    await p.karte().scrollIntoViewIfNeeded(); await p.beleg(`spaeter-karte-${breite}`);
    await p.waehle(); await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
    const flaeche = await inhalt(p.page.locator("#booking-own-pickup"));
    assert.match(flaeche, /Übergabe am 29\.10\.2026\./); assert.match(flaeche, /In einzelnen Regionen kann Feiertag sein\./); assert.doesNotMatch(flaeche, /heute/);
    await waehleLieferadresse(p.page, false); await p.weiter();
    await p.page.waitForSelector("#own-pickup-bestaetigung");
    assert.equal(await inhalt(p.page.locator("#own-pickup-confirmation .booking-agb-text")), "Ich übergebe das Paket am 29.10.2026 an meine bestehende UPS-Tagesabholung an dieser Absenderadresse.");
    assert.match(await inhalt(p.page.locator(".booking-confirm-panel")), /Eigene UPS-Tagesabholung, Übergabe am 29\.10\.2026/);
    await p.page.locator("#own-pickup-confirmation").scrollIntoViewIfNeeded(); await p.beleg(`spaeter-bestaetigung-${breite}`);
    await p.page.check("#own-pickup-bestaetigung"); await p.zustimmen(); await p.buchen();
    await p.page.getByText("Geben Sie Ihre Sendung am 29.10.2026 Ihrer eigenen UPS-Tagesabholung mit.").first().waitFor({ timeout: 20000 });
    assert.deepEqual(p.book[0].ownPickupConfirmation, { confirmed: true, version: "tagesabholung-tag-2026-12-29" });
    await p.beleg(`spaeter-erfolg-${breite}`);
    await p.ende();
  }
});

test("D11 — Abholung morgen neben Übergabe heute ohne Sparbetrag; ein anderer Tag auf der Buchungsseite verlangt eine neue Wahl", async () => {
  const morgen = { ...TG, collectionDate: "2026-10-22", pickupToday: false, pickupTodayUntil: null, sameDaySurchargeNet: null, sameDaySurchargeGross: null, netPrice: B.net, vatAmount: B.vat, finalPrice: B.gross, ownPickup: eigener(B, null) };
  const p = await seite({ tarife: [morgen, JM], tag: "2026-10-22" });
  await p.zuDenAngeboten();
  const wahl = await inhalt(p.karte().locator(".uebergabe-wahl"));
  assert.match(wahl, /Reguläre Abholung am 22\.10\.2026/); assert.match(wahl, /eigene UPS-Tagesabholung heute, 21\.10\.2026/); assert.doesNotMatch(wahl, /günstiger/);
  await p.karte().locator(EIGENE).check(); await p.waehle();
  // Der Server nennt inzwischen den 22.10.: Die Seite verschiebt nichts still, sondern fragt neu.
  await p.page.getByText("Der Übergabetag hat sich geändert. Bitte wählen Sie die Übergabe an UPS noch einmal.").first().waitFor({ timeout: 20000 });
  assert.equal(p.uebergabe.selectCalls.length, 0);
  await p.page.getByRole("button", { name: /^Weiter/ }).first().click(); await kurz(300);
  assert.equal(await p.page.locator(".booking-confirm-panel").count(), 0, "ohne neue Wahl geht es nicht weiter");
  await p.beleg("tag-geaendert");
  await p.page.click("#own-pickup-eigene");
  await p.page.waitForSelector('[data-own-pickup="selected"]', { timeout: 20000 });
  assert.match(await inhalt(p.page.locator("#booking-own-pickup")), /Übergabe am 22\.10\.2026/);
  assert.equal(p.book.length, 0);
  await p.ende();
});

test("D12 — ein älterer Server ohne Übergabetage: derselbe Weg wie bisher, mit seiner Fassung der Bestätigung", async () => {
  const p = await seite({ alterServer: true });
  await p.bisZurBestaetigung();
  assert.match(await inhalt(p.page.locator("#own-pickup-confirmation .booking-agb-text")), /heute noch vor der Abholung übergeben/);
  await p.page.check("#own-pickup-bestaetigung"); await p.zustimmen(); await p.buchen();
  await p.page.waitForFunction(() => /CE-AB26-00995/.test(document.body.innerText), null, { timeout: 20000 });
  assert.deepEqual(p.book[0].ownPickupConfirmation, { confirmed: true, version: "tagesabholung-2026-12-28" });
  await p.ende();
});

test("D9 — die Wahl reist als Wunsch: aus dem angemeldeten Rechner und aus dem öffentlichen Rechner", async () => {
  const pruefeAnkunft = async (p, wo) => {
    await p.page.waitForSelector(".ns-calculator-intent", { timeout: 20000 });
    assert.match(await inhalt(p.page.locator(".ns-calculator-intent")), /Daily Pickup/, wo);
    await fuelleAdresse(p.page, "s", { company: "Muster GmbH", firstName: "Max", lastName: "Mustermann", email: "max@example.com", phone: "+49301234567", street: "Hauptstrasse 1" });
    await fuelleAdresse(p.page, "r", { company: "Empfang AG", firstName: "Erika", lastName: "Empfaenger", email: "erika@example.com", phone: "+49891234567", street: "Bahnhofstrasse 9" });
    await fuelleSendungsangaben(p.page, STANDARD_SENDUNGSANGABEN);
    const vorher = p.calc.length;
    await p.page.locator(".offers-calc-cta button").first().click();
    await p.page.waitForSelector(".offer-card--selected", { timeout: 20000 });
    assert.equal(p.calc.length, vorher + 1, `${wo}: neu berechnet`);
    assert.equal(await p.karte().locator(EIGENE).isChecked(), true, `${wo}: Wahl übernommen`);
    assert.equal(await inhalt(p.karte().locator(".offer-price")), "12,34 €");
    assert.deepEqual([p.uebergabe.selectCalls.length, p.book.length], [0, 0], `${wo}: ein Wunsch, keine Bindung`);
    await p.ende();
  };

  const rechner = await seite();
  await rechner.page.goto(`${BASE}/calculator`, { waitUntil: "domcontentloaded" });
  await rechner.page.waitForSelector("#calc-to-zip", { timeout: 20000 });
  for (const [id, w] of Object.entries({ "from-zip": "73207", "from-city": "Plochingen", "to-zip": "10115", "to-city": "Berlin", packageCount: "1", weight: "2", length: "30", width: "20", height: "15" })) await rechner.page.fill(`#calc-${id}`, w);
  await rechner.page.getByRole("button", { name: /Angebote vergleichen/i }).first().click();
  await rechner.page.waitForSelector(".offer-card", { timeout: 20000 });
  await rechner.karte().locator(EIGENE).check(); await rechner.beleg("rechner-1440");
  await rechner.karte().locator("button.offer-cta-btn").click();
  await pruefeAnkunft(rechner, "angemeldeter Rechner");

  const uebernahme = await seite();
  await uebernahme.page.goto(`${BASE}/preisrechner-uebernahme#t=h1.${"T".repeat(120)}`, { waitUntil: "domcontentloaded" });
  await pruefeAnkunft(uebernahme, "öffentlicher Rechner");
});
