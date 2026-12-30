// E2E: Buchungsantworten, bei denen NICHTS beauftragt wurde — die sichtbare Meldung und die angebotene nächste
// Handlung (TG-Abschluss, 2026-10-12). Echter Dev-Server, nachgebildeter Server, kein Anbieter, keine Bestellung.
//
//   E1  409 INSUFFICIENT_STOCK (Artikelname): Lagertext, „Bestand prüfen" + „Angebote neu berechnen",
//       kein „Zu meinen Sendungen", kein Bestellknopf, kein zweiter /book; der Korrekturweg führt zum Bestand
//   E2  409 RESERVATION_CLAIMED bei versicherter Buchung: „Aufträge prüfen", keine wirkungslose Neubepreisung
//   E3  400 PRICE_INPUTS_MISSING (Art der Lieferadresse) bei einem Angebot mit Adressart: zurück an die Auswahl,
//       Optionen neu geladen, keine Adressfehlerfläche
//   E4  400 PRICE_INPUTS_MISSING (andere Angabe): Neuberechnung mit benannter Ursache, keine Adressfehlerfläche
//   E5b 503 BOOKING_CAPACITY_REACHED (kein Buchungsplatz frei): die Seite wartet und sendet DIESELBE Buchung selbst erneut,
//       bis ein Platz frei ist; genau eine Buchung, danach der Erfolgsbildschirm
//   E5c „Nicht weiter warten“, eine zurückgenommene Bestätigung und das Verlassen der Seite: kein weiterer Aufruf
//   E5f ohne Verbindung geht schon die erste Anfrage nicht hinaus
//   E5e ohne Verbindung wird nicht gesendet; ein Abbruch nach dem Warten heißt nicht „entgegengenommen“
//   E5d nach dem Warten gilt jede andere Antwort wie sonst: 503 ohne Code bleibt ein offener Ausgang ohne neuen Versuch
//   E5  503 LEGAL_DOCUMENTS_NOT_CONFIGURED: „Buchung derzeit nicht möglich", nichts beauftragt, Bestellknopf bleibt,
//       keine Klärung, kein automatisches Wiederholen — für beide Angebotsarten
//   E6  Gegenprobe: 503 OHNE Code bleibt ein offener Ausgang („Buchungsstatus wird geprüft", „Zu meinen Sendungen")
//   E7  Gegenprobe: 202 BOOKING_PENDING bleibt ein offener Ausgang
//   E8  Paket F: 409 CREDIT_LIMIT_EXCEEDED — Beträge aus der Antwort, „Zu meinen Rechnungen", kein Bestellknopf,
//       kein „Zu meinen Sendungen", keine Neuberechnung, kein zweiter /book
//   E9  Paket F: Vorab-Hinweis zum Rahmen (reine Anzeige) — der Bestellknopf bleibt; ohne Rahmen kein Hinweis
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  adressvorschlaegeAbgeschlossen, fuelleVersandformular, STANDARD_PAKET, STANDARD_SENDUNGSANGABEN,
} from "./helpers/newShipmentForm.mjs";
import { lieferadressZustand, mockeLieferadresse, waehleLieferadresse } from "./helpers/residentialPriceInputs.mjs";
import { waehleOption } from "./helpers/auswahlMenue.mjs";
import { optionenOeffnen } from "./helpers/bookingOptions.mjs";

const PORT = 5491, BASE = `http://127.0.0.1:${PORT}`;
const CE_ID = 4991;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

// Berliner Geschäftstag — ausschließlich als FIXTUREWERT des nachgebildeten Servers.
const berlin = (ms) => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date(ms));
const MORGEN = berlin(Date.now() + 36 * 60 * 60 * 1000);
const kennung = (kopf, fuss) => `${kopf}${fuss.padStart(32 - kopf.length, "0")}`;

const USER = {
  id: 1, email: "max@example.com", company_name: "Muster GmbH", name: "Max Mustermann",
  role: "customer", status: "approved", country: "DE", zip: "73207", customer_number: "CE-K-10991",
};

const WARENWERT = Number(STANDARD_SENDUNGSANGABEN.declaredGoodsValue);
const COVER_DETAILS = {
  isInsurable: true, selectionModel: "cover_value", excessValue: 20,
  requiresGoodsAreNew: true, requiresGoodsAreFragile: true, priceOnSelection: true,
  coverValueSource: "goods_value", coverState: "available", coverValue: WARENWERT,
  basicCoverMaxGoodsValue: 50, maxCoverValue: 2500,
};

/* Ein direkt buchbares Angebot (Form eines JUMiNGO-Tarifs) mit kaufbarer Absicherung. Serverbeträge, nie gerechnet. */
const JM = {
  id: 21, shipper_tariff_id: 3321, offerId: kennung("erec", "21"),
  publicCarrierId: "dhl", publicCarrierName: "DHL Express", publicServiceName: "Standardversand",
  serviceType: "pickup", currency: "EUR", netPrice: 10.8, vatAmount: 2.05, finalPrice: 12.85,
  transitDaysMin: 1, transitDaysMax: 2, deliveryTime: "1–2 Tage", availableForDate: true, bookable: true,
  pickupDate: `${MORGEN}T00:00:00Z`, pickupTimeFrom: "09:00", pickupTimeUntil: "17:00",
  trackingAvailable: true, printerRequired: false, requiredPriceInputs: [],
  insuranceAvailable: true, insuranceDetails: COVER_DETAILS,
};

/* Ein Angebot mit Art der Lieferadresse nach der Auswahl (Form eines Transglobal-Angebots). */
const G = { net: 11.26, vat: 2.14, gross: 13.4 };
const P = { net: 13.36, vat: 2.54, gross: 15.9 };
const RES = { net: 2.1, vat: 0.4, gross: 2.5 };
const TG = {
  offerId: kennung("erec22", "22"), publicCarrierId: "ups", publicServiceName: "Standardversand",
  serviceType: "pickup", collectionDate: MORGEN, collectionReadyFrom: "09:00",
  deliveryDate: null, deliveryDateMin: null, deliveryDateMax: null,
  transitDaysMin: 1, transitDaysMax: 2, deliveryTime: "1–2 Tage",
  netPrice: G.net, vatAmount: G.vat, finalPrice: G.gross, currency: "EUR",
  bookable: false, unavailableReason: "price_inputs_required", priceCompleteness: "indicative",
  requiredPriceInputs: ["deliveryIsResidential"],
  chargeableWeight: 2, labelFormats: ["PDF"], labelSizes: ["A4", "Thermal"], labelFormatOptions: [],
  insuranceAvailable: false, insuranceDetails: null, trackingAvailable: true, printerRequired: true, tariffLimits: [],
};

const absicherung = (body) => ({
  selectedInsurance: "transit_cover",
  insurance: { coverValue: body.coverValue, excessValue: 20, goodsAreNew: body.goodsAreNew,
               goodsAreFragile: body.goodsAreFragile, insuranceGross: 10 },
  totals: { customerShippingNet: 10.8, shippingVat: 2.05, customerShippingGross: 12.85, insuranceGross: 10,
            customerTotalNet: 20.8, customerTotalGross: 22.85 },
  tariff: { insuranceAvailable: true, insuranceDetails: COVER_DETAILS },
  components: [
    { type: "shipping_base", taxable: true, net: 10.8, vat: 2.05, gross: 12.85 },
    { type: "transport_insurance", taxable: false, net: 10, vat: 0, gross: 10 },
  ],
});

let server, browser;

/* Szenario: `buchung(body)` → `{ status, body }` der /book-Antwort. Jeder /book-Request landet in `p.book`. */
async function setup(page, szenario) {
  const p = { book: [], reprice: [], anfragen: [] };
  const lz = lieferadressZustand({ offerId: TG.offerId, geschaeft: G, privat: P, zuschlag: RES });
  p.lz = lz;
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const pfad = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (pfad.endsWith("/kundenbereich")) return json({ user: USER });
    if (pfad.endsWith("/kunde/credit")) return szenario.kredit ? json({ credit: szenario.kredit }) : json({ error: "Nicht gefunden" }, 404);
    if (pfad.endsWith("/api/legal/booking-context")) return json({ enabled: false });
    if (pfad.endsWith("/kunde/shipments")) return json({ shipments: [], nextCursor: null });
    if (pfad.includes("/kunde/invoices")) return json({ invoices: [], summary: null });
    if (pfad.includes("/kunde/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    if (pfad.includes("/api/kunde/form-drafts")) return json({ drafts: [], nextCursor: null });
    if (pfad.includes("/api/kunde/drafts")) return json({ items: [], nextCursor: null });
    if (pfad.includes("/api/kunde/addresses")) return json({ addresses: [], pagination: { total: 0 } });
    if (pfad.includes("/api/shipping/launch-scope")) return json({ countries: ["DE"], partialCountries: [] });
    if (pfad.includes("/api/jumingo/calculate-price")) {
      return json({
        ceShipmentId: CE_ID, tariffs: [JM, TG], availableShippingModes: ["standard", "express"],
        publicCarriers: [{ id: "dhl", name: "DHL Express" }, { id: "ups", name: "UPS" }],
        customsRequired: false, fromCountryCode: "DE", toCountryCode: "DE", exportDeclaration: null,
      });
    }
    if (pfad.includes("/api/insurance/reprice")) {
      const body = req.postDataJSON();
      p.reprice.push(body);
      return json(absicherung(body));
    }
    if (pfad.includes("/api/jumingo/draft/pickup-window")) return json({
      pickupWindow: null, availableFrom: `${MORGEN}T09:00:00Z`, availableUntil: `${MORGEN}T17:00:00Z`,
      minimumMinutes: 120, adjustable: true,
    });
    if (pfad.includes("/api/jumingo/book")) {
      const body = req.postDataJSON();
      p.book.push(body);
      const a = szenario.buchung(body);
      return json(a.body, a.status);
    }
    return json({});
  });
  // NACH dem Sammel-Mock: Playwright prüft Routen in umgekehrter Reihenfolge.
  await mockeLieferadresse(page, lz, p.anfragen);
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  return p;
}

const kurz = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const karteVon = (page, t) => page.locator(`.offer-card:has(button[aria-controls="offer-details-${t.offerId}"])`);
const knopf = (page, name) => page.getByRole("button", { name, exact: true });
const buchenKnopf = (page) => page.getByRole("button", { name: "Kostenpflichtig buchen" });

async function neueSeite(viewport = { width: 1440, height: 1000 }) {
  const page = await browser.newPage({ viewport });
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  return { page, fehler };
}

async function zurBuchungsseite(page, tarif) {
  await page.goto(`${BASE}/dashboard?page=new`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".offers-form-section", { timeout: 20000 });
  const adressen = adressvorschlaegeAbgeschlossen(page);
  await fuelleVersandformular(page, { paket: { ...STANDARD_PAKET, packageCount: "1" } });
  await page.locator(".offers-calc-cta button").first().click();
  await page.waitForSelector(".offer-card", { timeout: 20000 });
  await adressen;
  await karteVon(page, tarif).locator("button.offer-cta-btn").click();
  await page.waitForSelector(".steps-bar", { timeout: 20000 });
  await optionenOeffnen(page);
  await page.waitForSelector("#booking-reference-toggle", { timeout: 20000 });
  if (tarif === TG) await waehleLieferadresse(page, false);
}

async function absichern(page) {
  await waehleOption(page, "insuranceType", "transit_cover");
  await page.locator("#ins-goodsAreNew-ja").check();
  await page.locator("#ins-goodsAreFragile-nein").check();
  await page.waitForSelector(".ins-status-ok", { timeout: 10000 });
}

async function zuSchritt2(page) {
  await page.getByRole("button", { name: /^Weiter/ }).first().click();
  await page.waitForSelector(".booking-confirm-panel", { timeout: 20000 });
}

async function bucheEinmal(page, p) {
  await bestaetigen(page);
  await buchenKnopf(page).click();
  await warteBis(async () => p.book.length === 1, "der /book-Request");
}

async function bestaetigen(page) {
  if ((await page.locator(".booking-confirm-panel").count()) === 0) await zuSchritt2(page);
  const checks = page.getByRole("checkbox"); // AGB + Gefahrgut
  await checks.nth(0).check();
  await checks.nth(1).check();
}

async function warteBis(pruefe, wo, timeout = 10000) {
  const ende = Date.now() + timeout;
  for (;;) {
    if (await pruefe()) return;
    if (Date.now() > ende) throw new Error(`Zeitlimit: ${wo}`);
    await kurz(100);
  }
}

/* Weder ein offener Ausgang noch die Adressfehlerfläche — und kein zweiter /book, auch nicht verzögert. */
async function keinOffenerAusgangKeinZweiterVersuch(page, p) {
  assert.equal(await knopf(page, "Zu meinen Sendungen").count(), 0, "„Zu meinen Sendungen“ für einen Vorgang ohne Auftrag");
  assert.equal(await page.getByText("Buchungsstatus wird geprüft").count(), 0, "eine laufende Prüfung wird behauptet");
  assert.equal(await page.getByText("NICHT erneut ab").count(), 0);
  assert.equal(await knopf(page, "Adressen vervollständigen & neu berechnen").count(), 0, "falsche Ursache: Adresse");
  await kurz(1200);
  assert.equal(p.book.length, 1, "ein zweiter /book-Request ist entstanden");
}

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", ...DEV_SERVER_SPAWN });
  const frist = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht da */ }
    if (Date.now() > frist) throw new Error("Vite-Dev-Server nicht gestartet");
    await kurz(250);
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) {
    stopDevServer(server, "SIGKILL");
  }
});

test("E1 — 409 INSUFFICIENT_STOCK: Lagertext mit Artikel, Korrekturweg und Neuberechnung statt Sendungsliste", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => ({ status: 409, body: {
    error: "Nicht genügend verfügbarer Bestand für Ersatzteil A.", code: "INSUFFICIENT_STOCK",
    details: { productId: "7", sku: "ET-A", name: "Ersatzteil A", required: 3 },
  } }) });
  await zurBuchungsseite(page, JM);
  await bucheEinmal(page, p);
  const flaeche = page.locator("#booking-inventory-conflict");
  await flaeche.waitFor({ state: "visible", timeout: 10000 });
  assert.equal(norm(await flaeche.locator(".booking-conflict-text").textContent()),
    "Für „Ersatzteil A“ ist nicht genügend Bestand verfügbar. Es wurde nichts beauftragt und nichts berechnet. "
    + "Bitte prüfen Sie den Bestand und berechnen Sie die Angebote danach neu.");
  assert.equal(await flaeche.getByRole("button", { name: "Bestand prüfen", exact: true }).count(), 1);
  assert.equal(await flaeche.getByRole("button", { name: "Angebote neu berechnen", exact: true }).count(), 1);
  assert.equal(await buchenKnopf(page).count(), 0, "der Bestellknopf steht noch");
  await keinOffenerAusgangKeinZweiterVersuch(page, p);
  await flaeche.getByRole("button", { name: "Bestand prüfen", exact: true }).click();
  await page.waitForURL((u) => u.searchParams.get("page") === "stock", { timeout: 10000 });
  assert.equal(p.book.length, 1);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E2 — 409 RESERVATION_CLAIMED bei versicherter Buchung: Weg zu den Aufträgen, keine wirkungslose Neubepreisung", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => ({ status: 409, body: {
    error: "Diese Auftragsmenge wird bereits für eine andere Sendung verwendet. Bitte aktualisieren Sie den Auftrag.",
    code: "RESERVATION_CLAIMED", details: { productId: "7", sku: "ET-A", name: "Ersatzteil A" },
  } }) });
  await zurBuchungsseite(page, JM);
  await zuSchritt2(page);
  await absichern(page);
  await warteBis(async () => p.reprice.length > 0, "die Neubepreisung der Absicherung");
  const neubepreisungenVorher = p.reprice.length;
  await bucheEinmal(page, p);
  const flaeche = page.locator("#booking-inventory-conflict");
  await flaeche.waitFor({ state: "visible", timeout: 10000 });
  assert.match(norm(await flaeche.textContent()), /^Diese Auftragsmenge wird bereits für eine andere Sendung verwendet\. Es wurde nichts beauftragt/);
  assert.equal(await flaeche.getByRole("button", { name: "Aufträge prüfen", exact: true }).count(), 1);
  assert.equal(await flaeche.getByRole("button", { name: "Angebote neu berechnen", exact: true }).count(), 1);
  await keinOffenerAusgangKeinZweiterVersuch(page, p);
  assert.equal(p.reprice.length, neubepreisungenVorher, "der Lagerkonflikt hat eine Neubepreisung ausgelöst");
  await flaeche.getByRole("button", { name: "Aufträge prüfen", exact: true }).click();
  await page.waitForURL((u) => u.searchParams.get("page") === "orders", { timeout: 10000 });
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E3 — 400 PRICE_INPUTS_MISSING (Art der Lieferadresse): zurück an die Auswahl, Optionen neu, keine Adressfläche", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => ({ status: 400, body: {
    error: "Für dieses Angebot fehlen noch Angaben zur Zustelladresse.", code: "PRICE_INPUTS_MISSING",
    fields: ["deliveryIsResidential"],
  } }) });
  await zurBuchungsseite(page, TG);
  const optionenVorher = p.lz.optionsCalls.length;
  await bucheEinmal(page, p);
  await page.getByText("Bitte wählen Sie zuerst die Art der Lieferadresse.").first().waitFor({ state: "visible", timeout: 10000 });
  await warteBis(async () => p.lz.optionsCalls.length > optionenVorher, "die Optionen werden neu geladen");
  assert.equal(await page.locator(".booking-confirm-panel").count(), 0, "die Seite steht nicht wieder an der Auswahl");
  await keinOffenerAusgangKeinZweiterVersuch(page, p);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E4 — 400 PRICE_INPUTS_MISSING (andere Angabe): Neuberechnung mit benannter Ursache, keine Adressfläche", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => ({ status: 400, body: {
    error: "Für dieses Angebot fehlen noch Angaben zur Zustelladresse.", code: "PRICE_INPUTS_MISSING",
    fields: ["collectionIsResidential"],
  } }) });
  await zurBuchungsseite(page, TG);
  await bucheEinmal(page, p);
  const text = page.getByText("Für dieses Angebot fehlen preisrelevante Angaben. Es wurde nichts beauftragt und nichts berechnet.");
  await text.first().waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await knopf(page, "Angebote neu berechnen").count(), 1);
  assert.equal(await buchenKnopf(page).count(), 0);
  await keinOffenerAusgangKeinZweiterVersuch(page, p);
  assert.deepEqual(fehler, []);
  await page.close();
});

for (const [kennzeichen, tarif] of [["direkt buchbares Angebot", JM], ["Angebot mit Adressart", TG]]) {
  test(`E5 — 503 LEGAL_DOCUMENTS_NOT_CONFIGURED (${kennzeichen}): derzeit nicht möglich, nichts beauftragt, Knopf bleibt`, async () => {
    const { page, fehler } = await neueSeite();
    const p = await setup(page, { buchung: () => ({ status: 503, body: {
      error: "Die Vertragsunterlagen sind derzeit nicht abrufbar.", code: "LEGAL_DOCUMENTS_NOT_CONFIGURED",
    } }) });
    await zurBuchungsseite(page, tarif);
    await bucheEinmal(page, p);
    // Der Hinweis der Buchungsaktion (der Seitenkopf zeigt denselben Fehler zusätzlich als FormAlert).
    const banner = page.locator(".alert.alert-error[role=alert]:not(.form-alert)");
    await banner.waitFor({ state: "visible", timeout: 10000 });
    const inhalt = norm(await banner.textContent());
    assert.ok(inhalt.startsWith("Buchung derzeit nicht möglich"), inhalt);
    assert.ok(inhalt.includes("Es wurde nichts beauftragt und nichts berechnet."), inhalt);
    assert.equal(await buchenKnopf(page).count(), 1, "der Bestellknopf fehlt");
    await keinOffenerAusgangKeinZweiterVersuch(page, p);
    assert.deepEqual(fehler, []);
    await page.close();
  });
}

const KEIN_PLATZ = { status: 503, body: {
  error: "Im Moment werden sehr viele Buchungen gleichzeitig verarbeitet. Ihre Sendung wurde nicht gebucht. Bitte versuchen Sie es in wenigen Sekunden erneut.",
  code: "BOOKING_CAPACITY_REACHED", retryAfterSeconds: 1,
} };
const warteflaeche = (page) => page.locator(".booking-warte-box");
const bannerVon = (page) => page.locator(".alert.alert-error[role=alert]:not(.form-alert)");

for (const [geraet, viewport] of [["Desktop", { width: 1440, height: 1000 }], ["Smartphone", { width: 390, height: 844 }]]) {
  test(`E5b — 503 BOOKING_CAPACITY_REACHED (kein Platz frei, ${geraet}): die Buchung wartet, sendet sich selbst erneut und wird genau einmal gebucht`, async () => {
    const { page, fehler } = await neueSeite(viewport);
    let frei = false, gebucht = 0;
    const p = await setup(page, { buchung: () => {
      if (!frei) return KEIN_PLATZ;
      gebucht++;
      return { status: 201, body: { shipmentId: CE_ID, status: "booked", orderConfirmationNumber: "CE-AB-2026-0001" } };
    } });
    await zurBuchungsseite(page, JM);
    await bucheEinmal(page, p);
    await warteflaeche(page).waitFor({ state: "visible", timeout: 10000 });
    const inhalt = norm(await warteflaeche(page).innerText());
    assert.match(inhalt, /automatisch gesendet, sobald ein Platz frei ist/);
    assert.doesNotMatch(inhalt, /BOOKING_|Anbieter|[0-9]/);
    const warteknopf = page.getByRole("button", { name: "Wartet auf einen freien Platz…" });
    assert.equal(await warteknopf.isDisabled(), true, "während des Wartens ist ein zweiter Klick möglich");
    assert.equal(await page.getByRole("button", { name: "Zurück zur Übersicht" }).isDisabled(), true);
    assert.equal(await page.locator(".alert.alert-error").count(), 0, "Warten ist kein Fehler");
    const masse = await page.evaluate(() => {
      const b = document.querySelector(".booking-warte-box").getBoundingClientRect();
      return { seite: document.documentElement.scrollWidth, fenster: document.documentElement.clientWidth, links: b.left, rechts: b.right };
    });
    assert.ok(masse.seite <= masse.fenster + 1, `horizontaler Überlauf: ${masse.seite} > ${masse.fenster}`);
    assert.ok(masse.links >= 0 && masse.rechts <= masse.fenster + 1, `der Hinweis ragt aus dem Sichtfeld: ${masse.links}–${masse.rechts}`);
    if (process.env.CE_E2E_SCREENSHOT_DIR) {
      await warteflaeche(page).scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(process.env.CE_E2E_SCREENSHOT_DIR, `buchung-wartet-${viewport.width}.png`) });
    }
    await warteBis(async () => p.book.length >= 3, "die Buchung sendet sich nicht selbst erneut");
    frei = true;
    await page.locator(".booking-confirm-panel").waitFor({ state: "detached", timeout: 10000 });
    const bei = p.book.length;
    await kurz(2000);
    assert.equal(p.book.length, bei, "nach der Buchung wurde erneut gesendet");
    assert.equal(gebucht, 1);
    for (const b of p.book) assert.deepEqual(b, p.book[0], "es wurde nicht dieselbe Buchung gesendet");
    assert.deepEqual(fehler, []);
    await page.close();
  });
}

test("E5c — „Nicht weiter warten“, eine zurückgenommene Bestätigung und das Verlassen der Seite: kein weiterer Aufruf", async () => {
  for (const weg of ["knopf", "bestaetigung", "verlassen"]) {
    const { page, fehler } = await neueSeite();
    const p = await setup(page, { buchung: () => ({ ...KEIN_PLATZ, body: { ...KEIN_PLATZ.body, retryAfterSeconds: 3 } }) });
    await zurBuchungsseite(page, JM);
    await bucheEinmal(page, p);
    await warteflaeche(page).waitFor({ state: "visible", timeout: 10000 });
    // Eingabetaste gehalten (Wiederholung) und danach noch einmal gedrückt: das darf nie auf dem Bestellknopf landen.
    if (weg === "knopf") {
      await knopf(page, "Nicht weiter warten").focus();
      await page.keyboard.down("Enter");
      await kurz(400);
      for (let i = 0; i < 3; i++) await page.keyboard.down("Enter");
      await page.keyboard.up("Enter");
      await page.keyboard.press("Enter");
    }
    if (weg === "bestaetigung") await page.getByRole("checkbox").nth(0).uncheck();
    if (weg === "verlassen") await page.evaluate(() => { window.history.pushState({}, "", "/dashboard?page=shipments"); window.dispatchEvent(new PopStateEvent("popstate")); });
    if (weg === "verlassen") {
      await page.locator(".booking-confirm-panel").waitFor({ state: "detached", timeout: 10000 });
    } else {
      await bannerVon(page).waitFor({ state: "visible", timeout: 5000 });
      assert.match(norm(await bannerVon(page).textContent()), /^Warten beendet Es wurde nichts beauftragt und nichts berechnet\./, weg);
      assert.equal(await warteflaeche(page).count(), 0, weg);
      assert.equal(await buchenKnopf(page).count(), 1, weg);
      assert.equal(await buchenKnopf(page).isEnabled(), weg === "knopf", weg);
      if (weg === "knopf") assert.equal(await bannerVon(page).evaluate((k) => k === document.activeElement), true, "der Tastaturfokus gehört auf die Meldung");
    }
    const bei = p.book.length;
    await kurz(4800); // länger als die längste Pause (3 s + 40 %)
    assert.equal(p.book.length, bei, `${weg}: es wurde trotzdem erneut gesendet`);
    assert.deepEqual(fehler, []);
    await page.close();
  }
});

test("E5d — nach dem Warten bleibt eine 503 OHNE Code ein offener Ausgang: kein neuer Versuch", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => (p.book.length < 2 ? KEIN_PLATZ : { status: 503, body: { error: "Service Unavailable" } }) });
  await zurBuchungsseite(page, JM);
  await bucheEinmal(page, p);
  await knopf(page, "Zu meinen Sendungen").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await buchenKnopf(page).count(), 0);
  assert.equal(await warteflaeche(page).count(), 0);
  await kurz(2000);
  assert.equal(p.book.length, 2, "nach einem unklaren Ausgang wurde erneut gesendet");
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E5e — Verbindung weg während des Wartens: offline wird nichts gesendet; bricht eine Anfrage ab, sagt die Seite genau das", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => KEIN_PLATZ });
  await zurBuchungsseite(page, JM);
  await bucheEinmal(page, p);
  await warteflaeche(page).waitFor({ state: "visible", timeout: 10000 });
  await page.context().setOffline(true);
  await kurz(300); // eine gerade laufende Anfrage auslaufen lassen
  const bei = p.book.length;
  await kurz(3500);
  assert.equal(p.book.length, bei, "ohne Verbindung wurde gesendet");
  assert.equal(await warteflaeche(page).count(), 1, "ohne Verbindung wartet die Buchung weiter");
  await page.route("**/api/jumingo/book", (r) => r.abort("connectionreset"));
  await page.context().setOffline(false);
  await knopf(page, "Zu meinen Sendungen").waitFor({ state: "visible", timeout: 10000 });
  const text = norm(await page.locator(".booking-conflict-text").first().textContent());
  assert.match(text, /^Die Verbindung wurde unterbrochen, während Ihre Buchung auf einen freien Platz wartete\./);
  assert.doesNotMatch(text, /entgegengenommen/);
  assert.equal(await buchenKnopf(page).count(), 0);
  assert.match(text, /NICHT erneut ab, auch nicht über ein neues Angebot/);
  assert.equal(p.book.length, bei);
  assert.deepEqual(fehler.filter((f) => !/ERR_CONNECTION_RESET|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(String(f))), []);
  await page.close();
});

test("E5f — ohne Verbindung geht schon die erste Anfrage nicht hinaus: klare Meldung, nichts beauftragt, Knopf bleibt", async () => {
  const { page, fehler } = await neueSeite();
  let zaehle = 0;
  const p = await setup(page, { buchung: () => { zaehle++; return { status: 201, body: { shipmentId: CE_ID, status: "booked" } }; } });
  await zurBuchungsseite(page, JM);
  await bestaetigen(page);
  await page.context().setOffline(true);
  await buchenKnopf(page).click();
  await bannerVon(page).waitFor({ state: "visible", timeout: 5000 });
  assert.match(norm(await bannerVon(page).textContent()), /^Keine Internetverbindung Es wurde nichts beauftragt und nichts berechnet\./);
  assert.deepEqual([zaehle, p.book.length], [0, 0]);
  assert.equal(await buchenKnopf(page).isEnabled(), true);
  await page.context().setOffline(false);
  assert.deepEqual(fehler.filter((f) => !/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(String(f))), []);
  await page.close();
});

test("E6 — Gegenprobe: 503 OHNE Code bleibt ein offener Ausgang — kein neuer Versuch, Weg in die Sendungen", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => ({ status: 503, body: { error: "Service Unavailable" } }) });
  await zurBuchungsseite(page, JM);
  await bucheEinmal(page, p);
  await knopf(page, "Zu meinen Sendungen").waitFor({ state: "visible", timeout: 10000 });
  assert.ok(norm(await page.locator(".booking-conflict-text").first().textContent()).includes("NICHT erneut ab"));
  assert.equal(await buchenKnopf(page).count(), 0);
  assert.equal(await page.locator("#booking-inventory-conflict").count(), 0);
  await kurz(1200);
  assert.equal(p.book.length, 1);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E7 — Gegenprobe: 202 BOOKING_PENDING bleibt ein offener Ausgang", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => ({ status: 202, body: {
    status: "pending", code: "BOOKING_PENDING", error: "Der Ausgang der Buchung wird geprüft.",
  } }) });
  await zurBuchungsseite(page, TG);
  await bucheEinmal(page, p);
  await knopf(page, "Zu meinen Sendungen").waitFor({ state: "visible", timeout: 10000 });
  assert.equal(await buchenKnopf(page).count(), 0);
  await kurz(1200);
  assert.equal(p.book.length, 1);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E8 — Paket F: 409 CREDIT_LIMIT_EXCEEDED: Beträge aus der Antwort, Weg zu den Rechnungen, nichts beauftragt, kein zweiter Versuch", async () => {
  const { page, fehler } = await neueSeite();
  const p = await setup(page, { buchung: () => ({ status: 409, body: {
    error: "SERVERTEXT", code: "CREDIT_LIMIT_EXCEEDED",
    creditLimit: { limit: 2000, open: 1500, reserved: 300, available: 200, amount: 12.85, currency: "EUR" },
  } }) });
  await zurBuchungsseite(page, JM);
  await bucheEinmal(page, p);
  const flaeche = page.locator("#booking-credit-limit");
  await flaeche.waitFor({ state: "visible", timeout: 10000 });
  const text = norm(await flaeche.locator(".booking-conflict-text").textContent()).replace(/[  ]/g, " ");
  assert.equal(text,
    "Diese Buchung (12,85 €) überschreitet Ihren verfügbaren Buchungsrahmen (200,00 € von 2.000,00 €). "
    + "Es wurde nichts beauftragt. Bitte begleichen Sie offene Rechnungen oder wenden Sie sich an uns, wenn Sie einen höheren Rahmen benötigen.");
  assert.doesNotMatch(text, /SERVERTEXT/);
  assert.equal(await flaeche.getByRole("button", { name: "Zu meinen Rechnungen", exact: true }).count(), 1);
  assert.equal(await buchenKnopf(page).count(), 0, "der Bestellknopf steht noch");
  assert.equal(await knopf(page, "Angebote neu berechnen").count(), 0, "eine Neuberechnung repariert den Rahmen nicht");
  await keinOffenerAusgangKeinZweiterVersuch(page, p);
  await flaeche.getByRole("button", { name: "Zu meinen Rechnungen", exact: true }).click();
  await page.waitForURL((u) => u.searchParams.get("page") === "invoices", { timeout: 10000 });
  assert.equal(p.book.length, 1);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E9 — Paket F: Vorab-Hinweis zum Buchungsrahmen ist reine Anzeige — der Bestellknopf bleibt; ohne Rahmen kein Hinweis", async () => {
  const { page, fehler } = await neueSeite();
  await setup(page, { buchung: () => ({ status: 200, body: {} }),
    kredit: { limit: 2000, open: 1990, reserved: 0, available: 10, exhausted: false, currency: "EUR" } });
  await zurBuchungsseite(page, JM);
  await zuSchritt2(page);
  const hinweis = page.locator("#booking-credit-hint");
  await hinweis.waitFor({ state: "visible", timeout: 10000 });
  const text = norm(await hinweis.textContent()).replace(/[  ]/g, " ");
  assert.equal(text, "Hinweis: Diese Buchung (12,85 €) übersteigt Ihren verfügbaren Buchungsrahmen (10,00 €). Der Rahmen wird beim Buchen erneut geprüft.");
  assert.equal(await buchenKnopf(page).count(), 1, "der Bestellknopf muss trotz Hinweis stehen bleiben");
  assert.deepEqual(fehler, []);
  await page.close();

  const ohne = await neueSeite();
  await setup(ohne.page, { buchung: () => ({ status: 200, body: {} }) });
  await zurBuchungsseite(ohne.page, JM);
  await zuSchritt2(ohne.page);
  await kurz(400);
  assert.equal(await ohne.page.locator("#booking-credit-hint").count(), 0, "ohne Rahmen (altes Backend) darf kein Hinweis stehen");
  assert.deepEqual(ohne.fehler, []);
  await ohne.page.close();
});
