// E2E: der öffentliche Preisrechner (preisrechner/, zweiter Build) im echten Browser gegen ein gemocktes Backend.
// Kein echter Request, kein Anbieter, keine Buchung.
//
//   A  1440 und 390 px: prepare ist die ERSTE API-Anfrage und hängt 30 s — das Formular bleibt bedienbar,
//      die Preisabfrage läuft trotzdem; genau die 15 Felder; Karten mit Netto und Brutto, „ab“ samt
//      Erklärung, Zuschlagshinweis nur laut requiredPriceInputs, Aktion nur bei availableWithShipmentDetails,
//      Fokus auf der Ergebnisüberschrift, kein horizontales Scrollen, keine Einkaufsquelle im DOM, kein Storage.
//   B  Zustände partial, leer, 422, 429, 503, Netzfehler; nach einer Teilantwort rechnet genau ein Klick genau einmal neu.
//   C  Laden: ehrliche Wartezeit, ab 10 s der Hinweis; keine feste Dauer.
//   D  prepare meldet „available: false“: Hinweis statt Absenden, keine Preisabfrage.
//   D2 die erste Meldung geht verloren: nichts ist gesperrt; die nächste Meldung nach einer Ruhephase holt den Hinweis nach.
//   E  Tastatur: Skip-Link, Pflichtfelder mit Fehlern am Feld, Absenden per Enter, Fokus auf die Ergebnisse.
//   F  Übergabe: „Mit diesem Tarif fortfahren“ öffnet die feste Adresse der Hauptdomain mit dem Token im Fragment.
//   G  1366×768, reduzierte Bewegung: vor der ersten Berechnung kein Ergebnisbereich, Absenden ohne Scrollen
//      erreichbar; danach Zusammenfassung der Anfrage und Ergebnisse im Blick; Carrierauswahl filtert und setzt
//      zurück, ohne neuen Request; „Angaben ändern“ führt sofort zur Rechnerkarte zurück, Eingaben bleiben.
//   L  Versanddatum (Betreiberentscheidung 2026-12-29): heute vorausgewählt; Schnellwahl und Kalender ohne Höchstdatum,
//      Vergangenheit gesperrt; die Wahl fragt nichts ab, verwirft aber die alten Angebote und bricht eine laufende
//      Berechnung ab; der gewählte Tag steht in Anfrage und Zusammenfassung und bleibt beim erneuten Versuch.
//   M  Berliner Geschäftstag statt Gerätezeit, Mitternacht am Jahreswechsel, ein inzwischen vergangener Tag, Serverfehler
//      am Datumsfeld.
//   N  Kalender mit Tastatur, auf 360 px und auf 1366 px: ganz sichtbar, ohne Querscrollen, Fokus zurück am Feld.
//   P  Veraltete Angebote: Jede wirksame Änderung verwirft Angebote, Vergleich und laufende Anfrage sofort, mit Hinweis beim
//      Knopf und ohne neue Abfrage; späte Antworten, A → B → A, Ablauf, Browser-Zurück, unlesbare Antwort, Feldfehler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { DEMO_HINWEIS_SCHLUESSEL, ohneDemoHinweis } from "./helpers/demoHinweis.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5564, BASE = `http://127.0.0.1:${PORT}`;
const API = "https://api.confidaraexpress.de";

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const EU27 = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT",
  "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"];
const pk = (z) => `pk1_${z.repeat(22)}`;
const TOKEN_UPS = `h1.${"U".repeat(90)}`;
const angebot = (felder) => ({
  productKey: null, publicCarrierId: null, publicServiceName: null, serviceType: "pickup",
  pickupDate: "2026-10-21", pickupTimeFrom: "09:00", pickupTimeUntil: "17:00", collectionDate: null,
  collectionReadyFrom: null, collectionDateAdjusted: false, deliveryDate: null, deliveryDateMin: null,
  deliveryDateMax: null, deliveryTimeUntil: null, deliveryTimeUntilMinutes: null, deliveryProjection: null,
  deliveryTime: null, transitDaysMin: 1, transitDaysMax: 2, netPrice: 10.5, vatAmount: 2, finalPrice: 12.5,
  currency: "EUR", priceCompleteness: "complete", priceStatus: "exact", unavailableReason: null,
  availableWithShipmentDetails: true, requiredPriceInputs: [], surchargeFreePriceInputs: [], recipientRequirement: null,
  pickupToday: false, pickupTodayUntil: null, sameDaySurchargeNet: null, sameDaySurchargeGross: null,
  insuranceAvailable: false, trackingAvailable: true, printerRequired: true, labelHandling: null, handoffToken: null,
  ...felder,
});
const ANGEBOTE = [
  angebot({ productKey: pk("U"), publicCarrierId: "ups", publicServiceName: "Standard", handoffToken: TOKEN_UPS }),
  angebot({ productKey: pk("D"), publicCarrierId: "dhl", publicServiceName: "Express", serviceType: "dropoff",
    collectionDate: "2026-10-21", pickupDate: null, pickupTimeFrom: null, pickupTimeUntil: null,
    priceCompleteness: "indicative", priceStatus: "from", netPrice: 8.4, vatAmount: 1.6, finalPrice: 10,
    requiredPriceInputs: ["deliveryIsResidential"], unavailableReason: "quote_only", handoffToken: `h1.${"D".repeat(90)}` }),
  angebot({ productKey: pk("P"), publicCarrierId: "dpd", publicServiceName: "Classic", availableWithShipmentDetails: false,
    unavailableReason: "quote_only", netPrice: 7.1, vatAmount: 1.35, finalPrice: 8.45, labelHandling: "carrier_at_pickup",
    recipientRequirement: "business" }),
];
const CARRIER = [{ id: "dhl", name: "DHL Express" }, { id: "dpd", name: "DPD" }, { id: "ups", name: "UPS" }];

let server, browser;
const kurz = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

async function setup(page, { prepare = { delayMs: 0, body: { available: true } }, quote, compare = null } = {}) {
  const p = { reihenfolge: [], quotes: [], prepareBeantwortet: false };
  page.on("request", (req) => {
    if (req.url().startsWith(API)) p.reihenfolge.push(`${req.method()} ${new URL(req.url()).pathname}`);
  });
  await page.route(`${API}/**`, async (route) => {
    const req = route.request();
    const pfad = new URL(req.url()).pathname;
    const json = (b, status = 200, headers = {}) => route.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(b) });
    if (pfad === "/api/public/price-quote/prepare") {
      if (prepare.verloren > 0) { prepare.verloren -= 1; return route.abort("failed"); }
      if (prepare.delayMs) await kurz(prepare.delayMs);
      p.prepareBeantwortet = true;
      try { return await json(prepare.body); } catch { return undefined; }
    }
    if (pfad === "/api/public/launch-scope") return json({ countries: EU27, destinationCountries: EU27, originCountries: ["DE"] });
    if (pfad === "/api/public/price-quote/compare") return json(compare || { available: false });
    if (pfad === "/api/public/price-quote") {
      let body = {};
      try { body = JSON.parse(req.postData() || "{}"); } catch { /* leer */ }
      p.quotes.push({ body, prepareBeantwortet: p.prepareBeantwortet });
      const antwort = typeof quote === "function" ? quote(p.quotes.length, body) : null;
      if (antwort && antwort.delayMs) await kurz(antwort.delayMs);
      if (antwort && antwort.abort) return route.abort("failed");
      if (antwort && antwort.status) return json(antwort.body || {}, antwort.status, antwort.headers || {});
      return json({ status: "ok", quotedAt: "2026-10-21T08:00:00.000Z", publicCarriers: CARRIER,
        availableShippingModes: ["express", "standard"], offers: ANGEBOTE });
    }
    return json({ error: "unerwartet" }, 404);
  });
  return p;
}

// Der Demo-Hinweis ist in jedem Tab dieser Suite schon beantwortet (helpers/demoHinweis.mjs; eigene Suite).
async function neueSeite(viewport) {
  const page = await browser.newPage({ viewport });
  await ohneDemoHinweis(page);
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  return { page, fehler };
}

async function fuelle(page, { gewicht = "2,5" } = {}) {
  await page.fill("#pc-from-zip", "70173");
  await page.fill("#pc-from-city", "Stuttgart");
  await page.fill("#pc-to-zip", "10115");
  await page.fill("#pc-to-city", "Berlin");
  await page.fill("#pc-weight", gewicht);
  await page.fill("#pc-length", "30");
  await page.fill("#pc-width", "20");
  await page.fill("#pc-height", "10");
}

async function oeffne(page) {
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pc-submit", { timeout: 30000 });
}

test.before(async () => {
  server = spawn("npx", ["vite", "--config", "vite.preisrechner.config.js", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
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
  try { await browser?.close(); } catch { /* egal */ }
  if (server) stopDevServer(server, "SIGKILL");
});

for (const [breite, hoehe] of [[1440, 900], [390, 844]]) {
  test(`A ${breite}px — prepare zuerst und hängend, Formular bedienbar, Karten, Fokus, kein Querscrollen, keine Einkaufsquelle`, async () => {
    const { page, fehler } = await neueSeite({ width: breite, height: hoehe });
    const p = await setup(page, { prepare: { delayMs: 30000, body: { available: true } } });
    await oeffne(page);
    assert.equal(await page.locator("#pc-submit").isDisabled(), false, "das Absenden wartet auf prepare");
    await fuelle(page);
    await page.click("#pc-submit");
    await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });

    assert.match(p.reihenfolge[0] || "", /^POST \/api\/public\/price-quote\/prepare$/, `erste Anfrage: ${p.reihenfolge.join(", ")}`);
    assert.equal(p.quotes.length, 1);
    assert.equal(p.quotes[0].prepareBeantwortet, false, "die Preisabfrage lief, während prepare noch hing");
    assert.deepEqual(Object.keys(p.quotes[0].body).sort(), ["from_city", "from_country", "from_zip", "height", "length",
      "packageCount", "publicCarrierIds", "serviceFilter", "shippingDate", "shippingModeFilter", "to_city", "to_country", "to_zip",
      "weight", "width"]);
    assert.equal(p.quotes[0].body.weight, 2.5, "Dezimalkomma als Zahl");
    // Schmale Maske: keine Abholung/Abgabe, keine Versandart; gerechnet wird mit allen Dienstleistungen und Versandarten.
    // Das Versanddatum (seit 2026-12-29) steht ohne Zutun auf dem heutigen Geschäftstag (Europe/Berlin).
    assert.equal(await page.locator("#pc-service-filter, #pc-shipping-mode, input[type=date]").count(), 0);
    assert.equal(await page.locator("#pc-calculator input, #pc-calculator select").count(), 11, "genau elf Eingabefelder und das Versanddatum");
    const berlin = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    assert.equal(p.quotes[0].body.shippingDate, berlin);
    assert.equal(await page.locator("#pc-shipping-date").innerText(), `Heute, ${berlin.split("-").reverse().join(".")}`);
    assert.deepEqual([p.quotes[0].body.serviceFilter, p.quotes[0].body.shippingModeFilter, p.quotes[0].body.packageCount], ["all", "all", 1]);

    const karten = page.locator("#pc-offers .pc-offer");
    assert.equal(await karten.count(), 3);
    const ups = norm(await karten.nth(0).innerText());
    assert.match(ups, /UPS/);
    // Öffentlich nur der Nettopreis, darunter „zzgl. MwSt.“ — kein Bruttopreis.
    assert.match(ups, /10,50\s*€\s*zzgl\. MwSt\./);
    assert.doesNotMatch(ups, /brutto|12,50/);
    assert.match(ups, /laut Versanddienstleister/);
    assert.ok(!/\bab\b 10,50/.test(ups), "ein exakter Preis trägt kein „ab“");
    const dhl = norm(await karten.nth(1).innerText());
    assert.match(dhl, /ab 8,40\s*€\s*zzgl\. MwSt\./);
    assert.match(dhl, /nach der Anmeldung mit vollständigen Sendungsangaben/);
    assert.match(dhl, /Bei einer privaten Lieferadresse kann ein Zuschlag anfallen\./);
    const dpd = norm(await karten.nth(2).innerText());
    assert.match(dpd, /Derzeit nicht direkt buchbar/);
    assert.match(dpd, /Nur für Geschäftsempfänger verfügbar\./);
    assert.equal(await karten.nth(2).locator("button").count(), 0, "ohne availableWithShipmentDetails keine Aktion");
    assert.equal(await karten.nth(0).getByRole("button", { name: "Angebot auswählen" }).count(), 1);
    assert.equal(await page.locator(".pc-badge, .offer-badge").count(), 0, "keine Bestwahl-Markierung");

    // Eine Tarifkarte je Zeile — auf jedem Gerät (Betreiberentscheidung 2026-10-27, UX-Korrektur B; vorher bis zu drei
    // Spalten). Breit steht die Preisspalte rechts: Preise und Aktionen aller Karten liegen bündig in einer Spalte.
    const lage = await karten.evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      const box = (sel) => { const t = el.querySelector(sel); if (!t) return null; const b = t.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top) }; };
      return { links: Math.round(r.left), rechts: Math.round(r.right), oben: Math.round(r.top), unten: Math.round(r.bottom),
        preis: box(".pc-offer-price"), aktion: box(".pc-offer-action"), ablauf: box(".pc-offer-ablauf") };
    }));
    assert.equal(new Set(lage.map((k) => k.oben)).size, lage.length, `mehrere Karten in einer Reihe: ${JSON.stringify(lage)}`);
    assert.equal(new Set(lage.map((k) => k.links)).size, 1, "die Karten stehen nicht bündig untereinander");
    for (let i = 1; i < lage.length; i++) assert.ok(lage[i].oben >= lage[i - 1].unten, "Karten überlappen");
    if (breite >= 1100) {
      assert.equal(new Set(lage.map((k) => k.preis.r)).size, 1, `Preise nicht in einer Spalte: ${JSON.stringify(lage.map((k) => k.preis))}`);
      assert.equal(new Set(lage.map((k) => k.aktion.l)).size, 1, "Aktionen nicht in einer Spalte");
      for (const k of lage) assert.ok(k.preis.l > k.ablauf.r, "die Preisspalte steht nicht rechts vom Ablauf");
    }

    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), "pc-results-title");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "horizontales Scrollen");
    // Der gerenderte Körper — im Entwicklungsserver steht das Stylesheet samt Kommentaren inline im Kopf.
    assert.doesNotMatch(await page.evaluate(() => document.body.outerHTML), /jumingo|transglobal/i);
    assert.deepEqual(await page.evaluate(() => Object.keys(localStorage)), []);
    // Im sessionStorage steht allein der Merker des Demo-Hinweises (P2), ohne Daten.
    assert.deepEqual(await page.evaluate(() => ({ ...sessionStorage })), { [DEMO_HINWEIS_SCHLUESSEL]: "1" });
    // Die Seite zeigt die Marke und ruft keine Ressource einer anderen Domain außer der API.
    assert.ok(await page.locator(".pc-brand-img").evaluate((img) => img.complete && img.naturalWidth > 0), "Marken-Lockup nicht geladen");
    assert.deepEqual(fehler, []);
    await page.close();
  });
}

// H — Smartphone und große Schrift (UX-Korrektur A, 2026-10-27): das Navy-Band trägt die ganze Rechnerkarte, das Logo
// wird nie gequetscht, der Kopf bricht um statt abzuschneiden, das Paket steht in einem Dreierraster.
for (const [breite, hoehe, schrift] of [[320, 568, 100], [360, 780, 100], [390, 844, 100], [390, 844, 200]]) {
  test(`H ${breite}px, Schrift ${schrift} % — Band trägt die Karte, Logo und Kopf vollständig, Paketraster`, async () => {
    const { page, fehler } = await neueSeite({ width: breite, height: hoehe });
    await setup(page);
    await oeffne(page);
    if (schrift !== 100) await page.addStyleTag({ content: `html { font-size: ${schrift}% !important; }` });
    await page.waitForFunction(() => document.fonts.status === "loaded");
    const m = await page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const band = getComputedStyle(document.querySelector(".pc-hero-grid"), "::before");
      const kopf = [...document.querySelectorAll(".pc-header .pc-brand-img, .pc-header-nav a")].filter((e) => e.offsetParent);
      const feld = (id) => box(document.getElementById(id).closest(".field"));
      return {
        bandZeilen: `${band.gridRowStart} / ${band.gridRowEnd}`,
        bandUnten: parseFloat(band.marginBottom),
        heroInnenUnten: parseFloat(getComputedStyle(document.querySelector(".pc-hero")).paddingBottom),
        logo: Math.round(box(document.querySelector(".pc-brand-img")).width),
        kopfRechts: Math.max(...kopf.map((e) => box(e).right)),
        kopfLinks: Math.min(...kopf.map((e) => box(e).left)),
        kopfHoehe: Math.round(box(document.querySelector(".pc-header-inner")).height),
        ueberlauf: document.documentElement.scrollWidth - innerWidth,
        abgeschnitten: [...document.querySelectorAll("#pc-calculator .field-label")].filter((l) => l.scrollWidth > l.clientWidth + 1).map((l) => l.textContent.trim()),
        anzahl: feld("pc-package-count"), gewicht: feld("pc-weight"), laenge: feld("pc-length"), breiteF: feld("pc-width"), hoehe: feld("pc-height"),
        hinweisOben: Math.round(box(document.getElementById("pc-package-hint")).top),
      };
    });
    // Das Band trägt die ganze Karte: es spannt alle Zeilen des Heros und endet an dessen unterem Rand.
    assert.equal(m.bandZeilen, "1 / -1", "das Band endet nicht mit dem Hero");
    assert.equal(m.bandUnten, -m.heroInnenUnten, "das Band reicht nicht bis an den unteren Rand des Heros");
    // Das Logo wird nie gequetscht; nichts im Kopf läuft über den Rand.
    assert.ok(m.logo >= (breite < 340 ? 80 : 88), `Logo ${m.logo} px`);
    assert.ok(m.kopfRechts <= breite && m.kopfLinks >= 0, `Kopf über den Rand: ${m.kopfLinks}…${m.kopfRechts}`);
    if (schrift === 100) assert.ok(m.kopfHoehe <= 80, `der Kopf bricht schon bei normaler Schrift um (${m.kopfHoehe} px)`);
    assert.equal(m.ueberlauf, 0, "horizontales Scrollen");
    assert.deepEqual(m.abgeschnitten, [], "abgeschnittene Feldbeschriftungen");
    // „Gewicht und Maße je Paket.“ steht über den Paketfeldern.
    assert.ok(m.hinweisOben < m.anzahl.top, "der Paket-Hinweis steht nicht beim Paketabschnitt");
    if (schrift === 100) {
      // Ein Dreierraster: Anzahl über der Länge, Gewicht über Breite und Höhe.
      const r = (x) => Math.round(x);
      assert.equal(r(m.anzahl.left), r(m.laenge.left), "Anzahl steht nicht über der Länge");
      assert.equal(r(m.gewicht.left), r(m.breiteF.left), "Gewicht beginnt nicht über der Breite");
      assert.equal(r(m.gewicht.right), r(m.hoehe.right), "Gewicht endet nicht über der Höhe");
      assert.ok(m.anzahl.width < m.gewicht.width, "Anzahl ist nicht schmaler als Gewicht");
    } else {
      // Große Schrift auf dem Telefon: jedes Paketfeld in eigener Zeile statt abgeschnittener Beschriftungen.
      assert.ok(m.gewicht.top > m.anzahl.top && m.laenge.top > m.gewicht.top, "die Paketfelder brechen nicht um");
    }
    assert.deepEqual(fehler, []);
    await page.close();
  });
}

test("B — Zustände partial, leer, 422, 429, 503, Netzfehler; Teilantwort: genau eine Anfrage je Klick, keine von selbst", async () => {
  const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
  const teil = (offers) => ({ status: 200, body: { status: "partial", publicCarriers: CARRIER, availableShippingModes: [], offers } });
  const folge = [
    teil(ANGEBOTE.slice(0, 1)), teil(ANGEBOTE.slice(0, 2)), teil(ANGEBOTE), teil([]),
    { status: 200, body: { status: "no_offers", publicCarriers: [], availableShippingModes: [], offers: [] } },
    { status: 422, body: { error: "Diese Versandroute wird derzeit nicht unterstützt.", code: "ROUTE_NOT_SUPPORTED" } },
    { status: 429, body: { error: "Zu viele Anfragen.", code: "RATE_LIMITED" }, headers: { "Retry-After": "900" } },
    { status: 503, body: { error: "nicht verfügbar", code: "PUBLIC_CALCULATOR_UNAVAILABLE" } },
    { abort: true },
  ];
  const p = await setup(page, { quote: (n) => folge[n - 1] || null });
  await oeffne(page);
  await fuelle(page, { gewicht: "1" });
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-partial", { timeout: 20000 });
  assert.equal(await page.locator("#pc-offers .pc-offer").count(), 1, "partial zeigt die vorliegenden Angebote");
  await kurz(400);
  assert.equal(p.quotes.length, 1, "eine Teilantwort hat von selbst neu gefragt");
  // Dieselben Angaben, ausdrücklich noch einmal: über den Hauptknopf und über den Knopf am Hinweis, je genau eine Anfrage.
  await page.click("#pc-submit");
  await page.waitForFunction(() => document.querySelectorAll("#pc-offers .pc-offer").length === 2, null, { timeout: 20000 });
  assert.equal(p.quotes.length, 2);
  await page.locator("#pc-partial").getByRole("button", { name: "Erneut berechnen" }).dblclick();
  await page.waitForFunction(() => document.querySelectorAll("#pc-offers .pc-offer").length === 3, null, { timeout: 20000 });
  await kurz(400);
  assert.equal(p.quotes.length, 3, "ein Doppelklick hat mehrfach gefragt");
  // Eine Teilantwort ohne Angebote lässt sich ebenso wiederholen.
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-empty", { timeout: 20000 });
  assert.equal(await page.locator("#pc-empty").getByRole("button", { name: "Erneut berechnen" }).count(), 1);
  assert.deepEqual(new Set(p.quotes.map((q) => JSON.stringify(q.body))).size, 1);

  const erwartet = [
    ["2", "#pc-empty", /Keine direkt buchbaren Angebote/],
    ["3", "#pc-outcome-route", /Versandziel nicht verfügbar/],
    ["4", "#pc-outcome-rate_limited", /Zu viele Anfragen/],
    ["5", "#pc-outcome-unavailable", /derzeit nicht verfügbar/],
    ["6", "#pc-outcome-network", /Verbindung unterbrochen/],
  ];
  for (const [gewicht, selektor, text] of erwartet) {
    await page.fill("#pc-weight", gewicht);
    await page.click("#pc-submit");
    await page.waitForSelector(selektor, { timeout: 20000 });
    assert.match(norm(await page.locator(selektor).innerText()), text);
    assert.doesNotMatch(norm(await page.locator(selektor).innerText()), /ROUTE_NOT_SUPPORTED|RATE_LIMITED|PUBLIC_CALCULATOR/);
  }
  assert.equal(await page.locator("#pc-retry").count(), 1, "nach einem Netzfehler lässt sich die Berechnung wiederholen");
  assert.equal(p.quotes.length, 9);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("C — Laden: ehrliche Wartezeit, ab 10 s der Hinweis auf länger rechnende Versanddienstleister", async () => {
  const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
  await setup(page, { quote: () => ({ delayMs: 11500, status: 200,
    body: { status: "ok", publicCarriers: CARRIER, availableShippingModes: [], offers: ANGEBOTE } }) });
  await oeffne(page);
  await fuelle(page);
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-loading", { timeout: 5000 });
  assert.equal(await page.locator("#pc-submit").isDisabled(), true, "während der Berechnung gesperrt");
  assert.equal(await page.locator("#pc-loading-slow").count(), 0, "der Hinweis kommt erst nach 10 s");
  assert.doesNotMatch(norm(await page.locator("#pc-loading").innerText()), /dauert (höchstens|maximal)|in \d+ Sekunden fertig/);
  await page.waitForSelector("#pc-loading-slow", { timeout: 12000 });
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 15000 });
  assert.deepEqual(fehler, []);
  await page.close();
});

test("D — ausgeschaltet: Hinweis statt Absenden, keine Preisabfrage", async () => {
  const { page, fehler } = await neueSeite({ width: 390, height: 844 });
  const p = await setup(page, { prepare: { delayMs: 0, body: { available: false } } });
  // Der Hinweis hängt an genau dieser Antwort: Bleibt sie aus (etwa weil die Seite gar nicht startet), sagt das der Test.
  const meldung = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/public/price-quote/prepare", { timeout: 30000 });
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  assert.equal((await meldung).status(), 200);
  await page.waitForSelector("#pc-unavailable", { timeout: 10000 });
  assert.match(norm(await page.locator("#pc-unavailable").innerText()), /in Kürze verfügbar/);
  assert.equal(await page.locator("#pc-submit").count(), 0);
  assert.equal(p.quotes.length, 0);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("D2 — die erste Verfügbarkeitsmeldung geht verloren: nichts gesperrt, nach einer Ruhephase kommt der Hinweis", async () => {
  const { page, fehler } = await neueSeite({ width: 390, height: 844 });
  await page.clock.install({ time: new Date("2026-10-21T08:00:00Z") });
  const p = await setup(page, { prepare: { delayMs: 0, body: { available: false }, verloren: 1 } });
  await oeffne(page);
  assert.equal(await page.locator("#pc-submit").isDisabled(), false, "ein unbekannter Stand sperrt nichts");
  assert.equal(await page.locator("#pc-unavailable").count(), 0);
  // Eine Eingabe ohne Ruhephase meldet nichts erneut.
  await page.locator("#pc-from-zip").press("7");
  const meldungen = () => p.reihenfolge.filter((r) => r.endsWith("/prepare")).length;
  assert.equal(meldungen(), 1);
  await page.clock.fastForward("06:00");
  await page.locator("#pc-from-zip").press("0");
  await page.waitForSelector("#pc-unavailable", { timeout: 10000 });
  assert.equal(meldungen(), 2);
  assert.equal(await page.locator("#pc-submit").count(), 0);
  assert.equal(p.quotes.length, 0);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("E — Tastatur: Skip-Link, Fehler am Feld, Absenden per Enter, Fokus auf die Ergebnisse", async () => {
  const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
  await setup(page);
  await oeffne(page);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.className), "pc-skip");
  await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(() => document.activeElement.id), "pc-calculator-title");
  // Leeres Absenden: Fehler stehen am Feld (aria-describedby), der Fokus geht ins erste fehlerhafte Feld.
  await page.focus("#pc-submit");
  await page.keyboard.press("Enter");
  await page.waitForSelector("#pc-form-banner", { timeout: 5000 });
  assert.equal(await page.evaluate(() => document.activeElement.id), "pc-from-zip");
  const beschrieben = await page.locator("#pc-from-zip").getAttribute("aria-describedby");
  assert.ok(beschrieben && await page.locator(`#${beschrieben.split(" ")[0]}`).count() === 1, "Fehlertext ist nicht verknüpft");
  assert.equal(await page.locator("#pc-from-zip").getAttribute("aria-invalid"), "true");
  await page.keyboard.type("70173");
  for (const [id, wert] of [["#pc-from-city", "Stuttgart"], ["#pc-to-zip", "10115"], ["#pc-to-city", "Berlin"],
    ["#pc-weight", "2"], ["#pc-length", "30"], ["#pc-width", "20"], ["#pc-height", "10"]]) {
    await page.focus(id);
    await page.keyboard.type(wert);
  }
  await page.keyboard.press("Enter");
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  assert.equal(await page.evaluate(() => document.activeElement.id), "pc-results-title");
  assert.deepEqual(fehler, []);
  await page.close();
});

test("F — Übergabe: feste Adresse der Hauptdomain, Token nur im Fragment", async () => {
  const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
  await setup(page);
  await page.route("https://confidaraexpress.de/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Hauptdomain</title>" }));
  await oeffne(page);
  await fuelle(page);
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  await page.locator("#pc-offers .pc-offer").nth(0).getByRole("button", { name: "Angebot auswählen" }).click();
  await page.waitForURL(/^https:\/\/confidaraexpress\.de\/preisrechner-uebernahme/, { timeout: 10000 });
  assert.equal(page.url(), `https://confidaraexpress.de/preisrechner-uebernahme#t=${TOKEN_UPS}`);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("G — Ergebnisbereich erst nach der Berechnung, Carrierauswahl, „Angaben ändern“ zurück zum Formular", async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
  await ohneDemoHinweis(page);
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  const p = await setup(page);
  await oeffne(page);
  // Vor der ersten Berechnung belegt der Ergebnisbereich keinen Platz — keine leere Fläche, keine Überschrift.
  assert.equal(await page.locator("#pc-results-section").count(), 0);
  assert.equal(await page.locator("#pc-results").evaluate((el) => el.childElementCount), 0);
  assert.ok(await page.locator("#pc-submit").evaluate((el) => el.getBoundingClientRect().bottom <= window.innerHeight),
    "Absenden auf 1366×768 nicht ohne Scrollen erreichbar");

  await fuelle(page);
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  assert.match(norm(await page.locator("#pc-results-summary").innerText()),
    /^DE 70173 Stuttgart → DE 10115 Berlin · Versanddatum \d{2}\.\d{2}\.\d{4} · 1 Paket · 2,5 kg · 30 × 20 × 10 cm$/);
  const oben = await page.locator("#pc-results-title").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  assert.ok(oben >= 0 && oben < 120, `Ergebnisüberschrift nicht im Blick (${oben} px)`);

  // Carrierauswahl: filtert im Browser über die geladenen Angebote; „Alle anzeigen“ setzt zurück.
  await page.locator("label.pc-chip", { hasText: "DPD" }).click();
  assert.equal(await page.locator("#pc-offers .pc-offer").count(), 1);
  assert.equal(norm(await page.locator("#pc-count").innerText()), "1 Angebot von 3");
  await page.click("#pc-carrier-reset");
  assert.equal(await page.locator("#pc-offers .pc-offer").count(), 3);
  assert.equal(await page.locator(".pc-chip-input:checked").count(), 0);
  assert.equal(await page.locator("#pc-carrier-reset").count(), 0);
  assert.equal(p.quotes.length, 1, "die Auswahl hat neu gefragt");

  // „Angaben ändern“: sofort (reduzierte Bewegung) zurück zur Karte, Fokus auf ihrer Überschrift.
  await page.click("#pc-edit");
  assert.equal(await page.evaluate(() => document.activeElement.id), "pc-calculator-title");
  const karte = await page.locator("#pc-calculator-card").evaluate((el) => Math.round(el.getBoundingClientRect().top));
  assert.ok(karte >= 0 && karte <= 40, `Rechnerkarte nicht oben im Blick (${karte} px)`);
  assert.equal(await page.inputValue("#pc-from-zip"), "70173", "die Eingaben bleiben stehen");
  // Unverändert erneut absenden: kein Request, zurück zu den bestehenden Angeboten.
  await page.click("#pc-submit");
  await kurz(300);
  assert.equal(p.quotes.length, 1);
  assert.equal(await page.evaluate(() => document.activeElement.id), "pc-results-title");
  assert.deepEqual(fehler, []);
  await page.close();
});

// ── L, M, N: Versanddatum ─────────────────────────────────────────────────────────────────────────────────────────
const datum = (page) => page.locator("#pc-shipping-date");
const tagKnopf = (page, name) => page.locator("#pc-shipping-date-panel").getByRole("button", { name, exact: true });
async function seiteMitUhr(zeit, { width = 1366, height = 768, quote, compare, ...kontext } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", ...kontext });
  const page = await ctx.newPage();
  await ohneDemoHinweis(page);
  await page.clock.install({ time: new Date(zeit) });
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  const p = await setup(page, { quote, compare });
  await oeffne(page);
  return { ctx, page, p, fehler };
}

test("L — Versanddatum: heute vorausgewählt, spätere Tage ohne Höchstgrenze, neue Wahl verwirft alte Angebote", async () => {
  const { ctx, page, p, fehler } = await seiteMitUhr("2026-12-29T09:00:00+01:00", {
    quote: (nr) => (nr === 4 ? { status: 502 } : nr === 6 ? { delayMs: 4000 } : null),
  });
  const absenden = async () => { await page.click("#pc-submit"); await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 }); };
  assert.equal(await datum(page).innerText(), "Heute, 29.12.2026");
  assert.equal(await datum(page).getAttribute("aria-expanded"), "false");
  await fuelle(page);
  await absenden();

  // Morgen: keine Abfrage durch die Wahl, die Angebote von heute sind weg.
  await datum(page).click();
  assert.equal(await tagKnopf(page, "Heute").getAttribute("aria-pressed"), "true");
  assert.equal(await tagKnopf(page, "Montag, 28. Dezember 2026 auswählen").isDisabled(), true, "Vergangenheit ist wählbar");
  assert.equal(await page.getByRole("button", { name: "Vorheriger Monat" }).isDisabled(), true);
  await tagKnopf(page, "Morgen").click();
  assert.equal(await datum(page).innerText(), "Morgen, 30.12.2026");
  assert.equal(await page.locator("#pc-shipping-date-panel").count(), 0);
  assert.equal(await page.locator("#pc-results-section").count(), 0, "Angebote eines anderen Versandtags bleiben stehen");
  assert.equal(norm(await page.locator("#pc-changed").innerText()), "Versanddatum geändert. Bitte Preise neu berechnen.");
  await kurz(200);
  assert.equal(p.quotes.length, 1, "die Datumswahl hat Preise abgefragt");
  await absenden();
  assert.match(norm(await page.locator("#pc-results-summary").innerText()), / · Versanddatum 30\.12\.2026 · /);

  // Denselben Tag noch einmal wählen ändert nichts.
  await datum(page).click();
  await tagKnopf(page, "Morgen").click();
  assert.equal(await page.locator("#pc-offers .pc-offer").count(), 3);

  // Über den Jahreswechsel und weit darüber hinaus: Feiertag, Wochenende, März — keine künstliche Grenze.
  await datum(page).click();
  await page.getByRole("button", { name: "Nächster Monat" }).click();
  await tagKnopf(page, "Freitag, 1. Januar 2027 auswählen").click();
  assert.equal(await datum(page).innerText(), "Fr., 01.01.2027");
  await absenden();
  await datum(page).click();
  assert.match(await page.locator("#pc-shipping-date-panel .dc-title").innerText(), /^Januar 2027$/, "der Kalender öffnet nicht beim gewählten Tag");
  for (let i = 0; i < 14; i++) await page.getByRole("button", { name: "Nächster Monat" }).click();
  await tagKnopf(page, "Samstag, 18. März 2028 auswählen").click();
  // 4: Fehler des Anbieters — „Erneut versuchen“ behält den gewählten Tag.
  await page.click("#pc-submit");
  await page.getByRole("button", { name: "Erneut versuchen" }).click();
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  assert.deepEqual(p.quotes.map((q) => q.body.shippingDate), ["2026-12-29", "2026-12-30", "2027-01-01", "2028-03-18", "2028-03-18"]);

  // 6: Ein Datumswechsel während der Berechnung bricht sie ab; ihre späte Antwort erscheint nicht.
  await datum(page).click();
  await tagKnopf(page, "Übermorgen").click();
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-loading");
  await datum(page).click();
  await tagKnopf(page, "Heute").click();
  assert.equal(await page.locator("#pc-results-section").count(), 0);
  assert.equal(await page.locator("#pc-submit").isDisabled(), false);
  await absenden();
  await kurz(4300);
  assert.match(norm(await page.locator("#pc-results-summary").innerText()), / · Versanddatum 29\.12\.2026 · /);
  assert.deepEqual(p.quotes.slice(5).map((q) => q.body.shippingDate), ["2026-12-31", "2026-12-29"]);
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("M — Versanddatum: Berliner Tag, Mitternacht zum Jahreswechsel, vergangener Tag, Serverfehler am Feld", async () => {
  // Im Browser (Los Angeles) ist noch der 31. Dezember, in Berlin schon Neujahr.
  const west = await seiteMitUhr("2027-01-01T00:30:00+01:00", { timezoneId: "America/Los_Angeles" });
  assert.equal(await datum(west.page).innerText(), "Heute, 01.01.2027");
  await datum(west.page).click();
  assert.equal(await west.page.locator(".dc-day--today").innerText(), "1");
  assert.equal(await tagKnopf(west.page, "Freitag, 1. Januar 2027 auswählen").getAttribute("aria-pressed"), "true");
  await fuelle(west.page);
  await west.page.click("#pc-submit");
  await west.page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  assert.equal(west.p.quotes[0].body.shippingDate, "2027-01-01");
  assert.equal(await west.page.locator("#pc-shipping-date-panel").count(), 0, "der Kalender bleibt beim Absenden offen");
  await west.ctx.close();

  const { ctx, page, p, fehler } = await seiteMitUhr("2026-12-31T23:50:00+01:00", { timezoneId: "Europe/Berlin",
    quote: (nr) => (nr === 2 ? { status: 400, body: { error: "Das Versanddatum liegt in der Vergangenheit.", code: "SHIPPING_DATE_IN_PAST", field: "shippingDate" } } : null) });
  await fuelle(page);
  assert.equal(await datum(page).innerText(), "Heute, 31.12.2026");
  // „Heute“ wandert über Mitternacht mit.
  await page.clock.setFixedTime(new Date("2027-01-01T00:05:00+01:00"));
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  assert.equal(p.quotes[0].body.shippingDate, "2027-01-01");
  assert.equal(await datum(page).innerText(), "Heute, 01.01.2027");

  // Ein ausdrücklich gewählter Tag wird nie still ersetzt: Ist er vergangen, sagt es das Feld.
  await datum(page).click();
  await tagKnopf(page, "Morgen").click();
  await page.clock.setFixedTime(new Date("2027-01-03T10:00:00+01:00"));
  await page.click("#pc-submit");
  assert.match(await page.locator("#pc-shipping-date-err").innerText(), /liegt in der Vergangenheit/);
  assert.equal(await page.evaluate(() => document.activeElement.id), "pc-shipping-date");
  assert.equal(p.quotes.length, 1, "ein vergangener Tag wurde angefragt");
  await datum(page).click();
  await tagKnopf(page, "Morgen").click();
  assert.equal(await page.locator("#pc-shipping-date-err").count(), 0);

  // Lehnt der Server das Datum ab, steht die Meldung am Feld.
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-shipping-date-err");
  assert.equal(p.quotes[1].body.shippingDate, "2027-01-04");
  assert.deepEqual(fehler, []);
  await ctx.close();

  // Dasselbe beim Aktualisieren abgelaufener Angebote: Feld und Angebote nennen nie verschiedene Tage.
  const alt = await seiteMitUhr("2026-12-29T09:00:00+01:00");
  await fuelle(alt.page);
  await datum(alt.page).click();
  await tagKnopf(alt.page, "Morgen").click();
  await alt.page.click("#pc-submit");
  await alt.page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  await alt.page.clock.fastForward("48:00:00");
  await alt.page.locator("#pc-refresh-button").click();
  assert.match(await alt.page.locator("#pc-shipping-date-err").innerText(), /liegt in der Vergangenheit/);
  assert.equal(await alt.page.evaluate(() => document.activeElement.id), "pc-shipping-date");
  assert.equal(alt.p.quotes.length, 1, "ein nie gewählter Tag wurde angefragt");
  await alt.ctx.close();
});

test("N — Versanddatum: Tastatur, 360 px und 1366 px — Kalender ganz sichtbar, kein Querscrollen, Fokus zurück am Feld", async () => {
  for (const [width, height] of [[360, 740], [1366, 768]]) {
    const { ctx, page, p, fehler } = await seiteMitUhr("2026-12-29T09:00:00+01:00", { width, height });
    await datum(page).focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector("#pc-shipping-date-panel");
    const lage = await page.evaluate(() => {
      const r = document.querySelector("#pc-shipping-date-panel").getBoundingClientRect();
      const k = document.querySelector("#pc-calculator-card").getBoundingClientRect();
      const tag = document.querySelector(".dc-day").getBoundingClientRect();
      return { oben: r.top, unten: r.bottom, links: r.left - k.left, rechts: k.right - r.right, kartenrand: k.bottom - r.bottom, hoehe: innerHeight,
        tag: Math.min(tag.width, tag.height), quer: document.documentElement.scrollWidth > innerWidth };
    });
    assert.ok(lage.oben >= 0 && lage.unten <= lage.hoehe, `${width}: Kalender nicht ganz im Bild ${JSON.stringify(lage)}`);
    assert.ok(lage.links > 0 && lage.rechts > 0 && lage.kartenrand > 0, `${width}: Karte beschneidet den Kalender ${JSON.stringify(lage)}`);
    assert.ok(lage.tag >= 24, `${width}: Tage zu klein ${lage.tag}`);
    assert.equal(lage.quer, false);
    // Escape schließt und gibt den Fokus zurück; Auswahl per Tastatur ebenso, ohne abzusenden.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#pc-shipping-date-panel").count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), "pc-shipping-date");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    assert.equal(await datum(page).innerText(), "Morgen, 30.12.2026");
    assert.equal(await page.evaluate(() => document.activeElement.id), "pc-shipping-date");
    assert.equal(p.quotes.length, 0);
    assert.equal(await page.locator(".field-error").count(), 0, "die Datumswahl hat das Formular abgesendet");
    assert.deepEqual(fehler, []);
    await ctx.close();
  }
});

// I — Betreiberentscheidung 2026-11-02: die Tarifkarten zeigen kein Carrier-Logo mehr (kein Bild, kein Rahmen, keine
//     Anfrage nach einer Logodatei), Carrier und Service stehen als Text. Start- und Zustellpunkt der Achse pulsieren
//     dauerhaft und zeitversetzt, nur über Schatten und Deckkraft — Achse, Punkte und Daten bleiben, wo sie sind;
//     „Pulsieren anhalten“ hält an und setzt fort (WCAG 2.2.2), Filter und Sortierung arbeiten weiter. Bei reduzierter
//     Bewegung pulsiert nichts, und der Schalter fehlt.
const LOGODATEI = /\/assets\/carriers\/|\/(ups|dhl|dpd|gls|tnt|fedex|emons|der-kurier|trans-o-flex)(-[\w-]+)?\.(svg|png|webp)(\?|$)/i;
async function puls(page) {
  return page.evaluate(() => [...document.querySelectorAll("#pc-offers .pc-offer-achse")].map((achse) => {
    const vor = getComputedStyle(achse, "::before"), nach = getComputedStyle(achse, "::after");
    // Lagen relativ zur eigenen Karte: Die Seite scrollt nach der Berechnung zu den Ergebnissen.
    const karte = achse.closest(".pc-offer").getBoundingClientRect();
    const rel = (b) => [Math.round(b.left - karte.left), Math.round(b.top - karte.top), Math.round(b.width)];
    const r = rel(achse.getBoundingClientRect());
    const fakten = [...achse.closest(".pc-offer").querySelectorAll(".pc-fact")].map((f) => rel(f.getBoundingClientRect()));
    return { start: vor.animationName, ziel: nach.animationName, wdh: vor.animationIterationCount, versatz: nach.animationDelay,
      lage: [...r, vor.left, nach.right, vor.top, nach.top, vor.width, nach.width], fakten };
  }));
}
for (const [breite, hoehe] of [[1440, 900], [390, 844]]) {
  test(`I ${breite}px — ohne Carrier-Logos; Laufzeitpunkte pulsieren anhaltbar, nichts verschiebt sich`, async () => {
    const { page, fehler } = await neueSeite({ width: breite, height: hoehe });
    // Seit 2026-12-30 zieht die Insel keine Logodatei mehr, auch nicht als Modul des Dev-Servers („?import“).
    const logoAnfragen = [];
    page.on("request", (r) => { if (LOGODATEI.test(r.url())) logoAnfragen.push(r.url()); });
    await setup(page);
    await oeffne(page);
    await fuelle(page);
    await page.click("#pc-submit");
    await page.waitForSelector("#pc-offers .pc-offer", { timeout: 30000 });
    const karten = await page.evaluate(() => ({
      bilder: document.querySelectorAll("#pc-results-section img").length,
      rahmen: document.querySelectorAll(".pc-offer-logo").length,
      carrier: [...document.querySelectorAll(".pc-offer-carrier")].map((e) => e.textContent.trim()),
      service: [...document.querySelectorAll(".pc-offer-service")].map((e) => e.textContent.trim()),
      preise: [...document.querySelectorAll(".pc-price-amount")].map((e) => e.textContent.trim()),
      ueberlauf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    }));
    assert.equal(karten.bilder, 0, "ein Bild in den Ergebnissen");
    assert.equal(karten.rahmen, 0, "ein leerer Logo-Rahmen");
    assert.deepEqual([...karten.carrier].sort(), ["DHL Express", "DPD", "UPS"], "Carriernamen fehlen oder sind verändert");
    assert.deepEqual([...karten.service].sort(), ["Classic", "Express", "Standard"], "Servicenamen fehlen oder sind verändert");
    assert.equal(karten.preise.length, 3);
    assert.equal(karten.ueberlauf, 0);

    const a = await puls(page);
    assert.equal(a.length, 3);
    for (const p of a) {
      assert.deepEqual([p.start, p.ziel, p.wdh, p.versatz], ["pc-punkt-puls", "pc-punkt-puls", "infinite", "0.4s"], "die Punkte pulsieren nicht");
    }
    assert.equal(await page.locator("#pc-puls").textContent(), "Pulsieren anhalten");
    assert.ok(await page.locator("#pc-puls").isVisible());
    // Mitten im Puls (die Hälfte eines Takts später) liegt alles wie vorher.
    await kurz(1600);
    const b = await puls(page);
    assert.deepEqual(b.map((p) => [p.lage, p.fakten]), a.map((p) => [p.lage, p.fakten]), "der Puls verschiebt Achse, Punkte oder Daten");

    await page.click("#pc-puls");
    assert.equal(await page.locator("#pc-offers").getAttribute("data-puls"), "aus");
    assert.equal(await page.locator("#pc-puls").textContent(), "Pulsieren fortsetzen");
    for (const p of await puls(page)) assert.deepEqual([p.start, p.ziel], ["none", "none"], "angehalten pulsiert noch etwas");
    // Filter und Sortierung arbeiten weiter; der Zustand des Schalters bleibt.
    if (await page.locator("#pc-carrier-ups").count()) {
      await page.locator("label.pc-chip", { has: page.locator("#pc-carrier-ups") }).click();
      assert.equal(await page.locator("#pc-offers .pc-offer").count(), 1);
      assert.equal(await page.locator("#pc-offers").getAttribute("data-puls"), "aus");
      await page.click("#pc-carrier-reset");
      assert.equal(await page.locator("#pc-offers .pc-offer").count(), 3);
    }
    await page.selectOption("#pc-sort", { index: 1 });
    assert.equal(await page.locator("#pc-offers .pc-offer").count(), 3);
    await page.click("#pc-puls");
    for (const p of await puls(page)) assert.deepEqual([p.start, p.ziel], ["pc-punkt-puls", "pc-punkt-puls"], "fortgesetzt pulsiert nichts");

    assert.deepEqual(logoAnfragen, [], `Logodateien angefragt: ${logoAnfragen.join(", ")}`);
    assert.deepEqual(fehler, []);
    await page.close();
  });
}

test("I — reduzierte Bewegung: die Laufzeitpunkte stehen still, der Schalter fehlt", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await ohneDemoHinweis(page);
  await setup(page);
  await oeffne(page);
  await fuelle(page);
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 30000 });
  for (const p of await puls(page)) assert.deepEqual([p.start, p.ziel], ["none", "none"], "bei reduzierter Bewegung pulsiert etwas");
  assert.equal(await page.locator("#pc-puls").isVisible(), false, "der Schalter steht ohne Puls");
  await page.close();
});

// J — dieselbe Geometrieregel wie die Zeitleiste des Kundenbereichs (Betreiberentscheidung 2026-11-04, P1): Bezeichnung
//     und Wert beider Seiten auf gemeinsamen Zeilen — Abhol- und Zustelldatum auf einer Höhe, auch wenn eine Bezeichnung
//     umbricht —, Textkante = Punktkante links und rechts (bündig mit der Achse), kein Wert ragt aus seiner Spalte.
const ZEITLEISTE = [
  angebot({ productKey: pk("U"), publicCarrierId: "ups", publicServiceName: "Standard",
    deliveryProjection: { kind: "estimated", dateMin: "2026-10-22", dateMax: "2026-10-23", timeUntil: null } }),
  angebot({ productKey: pk("D"), publicCarrierId: "dhl", publicServiceName: "Express", collectionDate: "2026-10-21",
    collectionReadyFrom: "09:00", pickupDate: null, pickupTimeFrom: null, pickupTimeUntil: null,
    deliveryProjection: { kind: "estimated", dateMin: "2026-10-22", dateMax: "2026-10-22", timeUntil: "12:00" } }),
  angebot({ productKey: pk("P"), publicCarrierId: "dpd", publicServiceName: "Classic", deliveryDate: "2026-10-23",
    deliveryTimeUntil: "18:00", deliveryTimeUntilMinutes: 1080 }),
];
test("J — Zeitleiste: Daten auf einer Höhe, Textkanten an den Punkten", async () => {
  for (const [breite, hoehe] of [[1440, 900], [1024, 768], [1020, 900], [910, 900], [768, 1024], [390, 844], [360, 780]]) {
    const { page, fehler } = await neueSeite({ width: breite, height: hoehe });
    // Lange Bezeichnung („Voraussichtliche Zustellung“) mit Zeitraum, Abgabe mit Uhrzeit und Anbieterdatum mit Uhrzeit.
    await setup(page, { quote: () => ({ status: 200, body: { status: "ok", quotedAt: "2026-10-21T08:00:00.000Z",
      publicCarriers: CARRIER, availableShippingModes: ["express", "standard"], offers: ZEITLEISTE } }) });
    await oeffne(page);
    await fuelle(page);
    await page.click("#pc-submit");
    await page.waitForSelector("#pc-offers .pc-offer", { timeout: 30000 });
    const m = await page.evaluate(() => [...document.querySelectorAll("#pc-offers .pc-offer")].map((k) => {
      const r = (e) => e.getBoundingClientRect();
      const achse = k.querySelector(".pc-offer-achse"), a = r(achse);
      const [start, ziel] = k.querySelectorAll(".pc-fact");
      const ms = r(start.querySelector(".pc-fact-main")), mz = r(ziel.querySelector(".pc-fact-main"));
      const zs = start.querySelector(".pc-fact-sub"), zz = ziel.querySelector(".pc-fact-sub");
      return {
        datum: Math.abs(ms.top - mz.top),
        // Der erste Zusatz folgt direkt auf sein Datum — der Wert wird nie auf die Höhe der Nachbarspalte gestreckt.
        abstand: Math.max(zs ? Math.abs(r(zs).top - ms.bottom) : 0, zz ? Math.abs(r(zz).top - mz.bottom) : 0),
        links: Math.abs(Math.min(r(start.querySelector("dt")).left, ms.left) - (a.left + parseFloat(getComputedStyle(achse, "::before").left))),
        rechts: Math.abs(Math.max(r(ziel.querySelector("dt")).right, mz.right) - (a.right - parseFloat(getComputedStyle(achse, "::after").right))),
        // Jede Angabe bleibt in ihrer Spalte (Bezeichnung, Datum, Zusätze).
        ueberstand: Math.max(...[start, ziel].flatMap((f) => [...f.querySelectorAll("dt, .pc-fact-main, .pc-fact-sub")]
          .map((e) => Math.max(r(f).left - r(e).left, r(e).right - r(f).right)))),
      };
    }));
    assert.equal(m.length, ZEITLEISTE.length, `${breite}px: ${m.length} Karten`);
    m.forEach((k, i) => {
      assert.ok(k.ueberstand <= 1, `${breite}px Karte ${i}: eine Angabe ragt ${k.ueberstand.toFixed(1)} px aus ihrer Spalte`);
      assert.ok(k.datum <= 1, `${breite}px Karte ${i}: Abhol- und Zustelldatum ${k.datum.toFixed(1)} px versetzt`);
      assert.ok(k.abstand <= 1, `${breite}px Karte ${i}: ein Zusatz steht ${k.abstand.toFixed(1)} px abgesetzt unter seinem Datum`);
      assert.ok(k.links <= 1, `${breite}px Karte ${i}: Textkante ${k.links.toFixed(1)} px neben dem Startpunkt`);
      assert.ok(k.rechts <= 1, `${breite}px Karte ${i}: Textkante ${k.rechts.toFixed(1)} px neben dem Zustellpunkt`);
    });
    assert.deepEqual(fehler, []);
    await page.close();
  }
});

// K — die Zeitleiste steht in der Kartenmitte (Betreiberentscheidung 2026-11-04): Achse, Bezeichnungen, Daten und Zusätze
//     als eine Einheit in jeder Stufe. Bis dahin bekam in der breiten Karte allein die Identität den Überschuss, und
//     der Ablauf stand bis 149 px rechts der Mitte (1324 px Kartenbreite). Die Preisspalte bleibt 14.5rem breit am rechten
//     Rand; die breite Stufe beginnt erst bei 58rem, damit dem mittigen Ablauf mindestens 21.875rem (350 px) bleiben und
//     seine Bezeichnungen einzeilig stehen.
test("K — Zeitleiste in der Kartenmitte, Preisspalte am rechten Rand", async () => {
  const { page, fehler } = await neueSeite({ width: 1920, height: 900 });
  await setup(page, { quote: () => ({ status: 200, body: { status: "ok", quotedAt: "2026-10-21T08:00:00.000Z",
    publicCarriers: CARRIER, availableShippingModes: ["express", "standard"], offers: ZEITLEISTE } }) });
  await oeffne(page);
  await fuelle(page);
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 30000 });
  let breiteStufe = 0;
  for (const breite of [1920, 1440, 1100, 1024, 1020, 960, 768, 390, 360]) {
    await page.setViewportSize({ width: breite, height: 900 });
    await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
    const m = await page.evaluate(() => [...document.querySelectorAll("#pc-offers .pc-offer")].map((k) => {
      const r = (e) => e.getBoundingClientRect();
      const kr = r(k), mitte = (kr.left + kr.right) / 2;
      const achse = k.querySelector(".pc-offer-achse"), a = r(achse), mitAchse = getComputedStyle(achse).display !== "none";
      const teile = [...k.querySelectorAll(".pc-fact dt, .pc-fact-main, .pc-fact-sub")].map(r).concat(mitAchse ? [a] : []);
      const links = Math.min(...teile.map((b) => b.left)), rechts = Math.max(...teile.map((b) => b.right));
      const cs = getComputedStyle(k), ab = r(k.querySelector(".pc-offer-abschluss"));
      const zeilen = (e) => Math.round(r(e).height / parseFloat(getComputedStyle(e).lineHeight));
      return {
        breite: kr.width, rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
        einheit: (links + rechts) / 2 - mitte, achse: mitAchse ? (a.left + a.right) / 2 - mitte : 0,
        preisRand: kr.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth) - ab.right,
        abschluss: ab.width, ablauf: r(k.querySelector(".pc-offer-ablauf")).width,
        titel: [...k.querySelectorAll(".pc-fact dt")].map(zeilen), werte: [...k.querySelectorAll(".pc-fact-main")].map(zeilen),
      };
    }));
    assert.equal(m.length, ZEITLEISTE.length, `${breite}px: ${m.length} Karten`);
    m.forEach((k, i) => {
      assert.ok(Math.abs(k.einheit) <= 1, `${breite}px Karte ${i}: die Zeitleiste steht ${k.einheit.toFixed(1)} px neben der Kartenmitte`);
      assert.ok(Math.abs(k.achse) <= 1, `${breite}px Karte ${i}: die Achse steht ${k.achse.toFixed(1)} px neben der Kartenmitte`);
      assert.ok(Math.abs(k.preisRand) <= 1, `${breite}px Karte ${i}: der Abschluss endet ${k.preisRand.toFixed(1)} px vor dem rechten Rand`);
      if (k.breite >= 58 * k.rem) {
        breiteStufe++;
        assert.ok(Math.abs(k.abschluss - 14.5 * k.rem) <= 0.5, `${breite}px Karte ${i}: die Preisspalte ist ${k.abschluss.toFixed(1)} px breit`);
        assert.ok(k.ablauf >= 21.875 * k.rem - 1, `${breite}px Karte ${i}: der Ablauf ist nur ${k.ablauf.toFixed(1)} px breit`);
        assert.deepEqual([...k.titel, ...k.werte], [1, 1, 1, 1], `${breite}px Karte ${i}: Bezeichnung oder Datum bricht in der breiten Karte um`);
      }
    });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${breite}px: horizontales Scrollen`);
  }
  assert.ok(breiteStufe >= 3 * ZEITLEISTE.length, `nur ${breiteStufe} Messungen in der breiten Karte`);
  assert.deepEqual(fehler, []);
  await page.close();
});

// ── P: veraltete Angebote ─────────────────────────────────────────────────────────────────────────────────────────
// Der Hinweis steht beim Absendeknopf, nie im Ergebnisbereich; gerechnet wird erst mit dem nächsten Absenden.
const HINWEIS = Object.freeze({
  paket: "Paketdaten geändert. Bitte Preise neu berechnen.",
  strecke: "Strecke geändert. Bitte Preise neu berechnen.",
  datum: "Versanddatum geändert. Bitte Preise neu berechnen.",
});
const T_EINZELN = `h1.${"E".repeat(90)}`, T_DAILY = `h1.${"Y".repeat(90)}`;
const WEG = { priceStatus: "from", deliveryDateMax: "2026-10-23", sameDaySurchargeNet: null };
const VERGLEICH = { available: true, comparisons: [{
  serviceLabel: "UPS Standard", publicCarrierId: "ups", serviceType: "pickup", collectionDate: "2026-10-21", currency: "EUR",
  joint: { ...WEG, shipments: 1, netPrice: 40.1 }, separate: { ...WEG, shipments: 2, netPrice: 30.72 },
  difference: { netPrice: 9.38, lower: "separate" }, handoffToken: T_EINZELN,
  separateOwnPickup: { ...WEG, shipments: 2, netPrice: 24.68, shippingDate: "2026-10-21",
    difference: { netPrice: 6.04, lower: "ownPickup", comparedTo: "separate" }, handoffToken: T_DAILY },
}] };
const antwortMit = (felder = {}) => ({ status: 200, body: { status: "ok", quotedAt: "2026-10-21T08:00:00.000Z", publicCarriers: CARRIER,
  availableShippingModes: ["express", "standard"], offers: ANGEBOTE, compareToken: `c1.${"C".repeat(90)}`, ...felder } });
const hinweisZeile = (page) => page.locator("#pc-changed");
const berechneNeu = async (page) => { await page.click("#pc-submit"); await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 }); };

/** Nichts von der alten Berechnung ist noch sichtbar, wählbar oder wiederholbar. */
async function nichtsAltes(page, wobei) {
  assert.equal(await page.locator("#pc-results-section, .pc-offer, .pc-offer-continue, #pc-compare, #pc-compare-weiter, #pc-refresh-button, #pc-retry").count(), 0, `${wobei}: Altes bleibt stehen`);
  assert.equal(await page.locator("#pc-submit").isDisabled(), false, `${wobei}: Absenden gesperrt`);
}
async function pruefeHinweis(page, text, wobei) {
  assert.equal(await hinweisZeile(page).count(), 1, `${wobei}: kein Hinweis`);
  assert.equal(norm(await hinweisZeile(page).innerText()), text, wobei);
  assert.equal(await hinweisZeile(page).getAttribute("role"), "status");
  assert.ok(await hinweisZeile(page).isVisible());
  assert.equal(await page.locator("#pc-calculator #pc-changed").count(), 1, `${wobei}: der Hinweis steht nicht beim Formular`);
}

test("P1 — 2 kg berechnet, 12 kg eingegeben: kein altes Angebot mehr, Hinweis beim Knopf, erst Absenden rechnet neu", async () => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const { page, fehler } = await neueSeite({ width, height });
    const p = await setup(page, { quote: () => antwortMit(), compare: VERGLEICH });
    await oeffne(page);
    await fuelle(page, { gewicht: "2" });
    await berechneNeu(page);
    await page.waitForSelector("#pc-compare-weiter", { timeout: 10000 });
    assert.equal(await hinweisZeile(page).count(), 0, "ein Hinweis ohne Änderung");

    // Das Feld steht oben im Bild, wie beim Tippen auf dem Telefon: Knopf und Platz des Hinweises liegen dann darunter.
    await page.evaluate(() => window.scrollBy({ top: document.getElementById("pc-weight").getBoundingClientRect().top - 90, behavior: "instant" }));
    await page.fill("#pc-weight", "12");
    await nichtsAltes(page, "Gewicht");
    await pruefeHinweis(page, HINWEIS.paket, "Gewicht");
    const lage = await page.evaluate(() => {
      const r = document.getElementById("pc-changed").getBoundingClientRect(), feld = document.getElementById("pc-weight").getBoundingClientRect();
      return { oben: r.top, unten: r.bottom, bild: window.innerHeight, frei: feld.bottom <= r.top || feld.top >= r.bottom };
    });
    if (width < 860) assert.ok(lage.oben >= 0 && lage.unten <= lage.bild, `Hinweis außerhalb des Bildes: ${JSON.stringify(lage)}`);
    assert.ok(lage.frei, "der Hinweis verdeckt das geänderte Feld");
    assert.equal(await page.inputValue("#pc-weight"), "12", "die neue Eingabe bleibt stehen");
    assert.equal(await page.inputValue("#pc-to-city"), "Berlin");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "Querscrollen");
    await kurz(300);
    assert.equal(p.quotes.length, 1, "die Änderung hat von selbst neu gerechnet");

    await berechneNeu(page);
    assert.deepEqual(p.quotes.map((q) => q.body.weight), [2, 12]);
    assert.equal(await hinweisZeile(page).count(), 0, "der Hinweis bleibt nach dem Absenden stehen");
    assert.match(norm(await page.locator("#pc-results-summary").innerText()), / · 12 kg · /);
    assert.deepEqual(fehler, []);
    await page.close();
  }
});

test("P2 — jede wirksame Änderung verwirft: Land, PLZ, Ort bei gleicher PLZ, Anzahl, Maß, Paketzeile; Schreibweise und Filter nicht", async () => {
  const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
  const p = await setup(page);
  await oeffne(page);
  await fuelle(page, { gewicht: "2" });
  await berechneNeu(page);

  // Dieselbe Sendung, anders geschrieben oder nur anders angezeigt.
  await page.focus("#pc-weight");
  await page.keyboard.press("End");
  for (const zeichen of ",0") {
    await page.keyboard.type(zeichen);
    assert.equal(await page.locator("#pc-offers .pc-offer").count(), 3, `„2“ → „2,0“ verwirft bei „${zeichen}“`);
  }
  assert.equal(await page.inputValue("#pc-weight"), "2,0");
  await page.fill("#pc-to-city", "Berlin ");
  await page.fill("#pc-package-count", "01");
  await page.locator("label.pc-chip", { hasText: "DPD" }).click();
  assert.equal(await page.locator("#pc-offers .pc-offer").count(), 1);
  await page.click("#pc-carrier-reset");
  await page.selectOption("#pc-sort", "cheapest");
  assert.equal(await page.locator("#pc-offers .pc-offer").count(), 3);
  assert.equal(await hinweisZeile(page).count(), 0);
  await page.click("#pc-submit");
  await kurz(300);
  assert.equal(p.quotes.length, 1, "dieselbe Sendung wurde neu angefragt");

  const aenderungen = [
    ["Land", HINWEIS.strecke, () => page.selectOption("#pc-to-country", "AT"), () => page.selectOption("#pc-to-country", "DE")],
    ["PLZ", HINWEIS.strecke, () => page.fill("#pc-to-zip", "10117")],
    ["Ort bei gleicher PLZ", HINWEIS.strecke, () => page.fill("#pc-to-city", "Berlin-Mitte")],
    ["Ort des Absenders", HINWEIS.strecke, () => page.fill("#pc-from-city", "Stuttgart-Mitte")],
    ["Anzahl", HINWEIS.paket, () => page.fill("#pc-package-count", "2")],
    ["Länge", HINWEIS.paket, () => page.fill("#pc-length", "31")],
    ["Feld geleert", HINWEIS.paket, () => page.fill("#pc-height", ""), () => page.fill("#pc-height", "10")],
    ["Paket hinzufügen", HINWEIS.paket, () => page.getByRole("button", { name: "Paket hinzufügen" }).click(), async () => {
      for (const [feld, v] of [["package-count", "1"], ["weight", "8"], ["length", "40"], ["width", "30"], ["height", "25"]]) await page.fill(`#pc-${feld}-2`, v);
    }],
    ["Paket entfernen", HINWEIS.paket, () => page.getByRole("button", { name: "Paket 2 entfernen" }).click()],
  ];
  let anfragen = 1;
  for (const [name, text, aendere, danach] of aenderungen) {
    await aendere();
    await nichtsAltes(page, name);
    await pruefeHinweis(page, text, name);
    if (danach) await danach();
    await nichtsAltes(page, `${name}, danach`);
    assert.equal(p.quotes.length, anfragen, `${name}: ohne Absenden angefragt`);
    await berechneNeu(page);
    anfragen += 1;
    assert.equal(p.quotes.length, anfragen);
    assert.equal(await hinweisZeile(page).count(), 0, name);
  }
  assert.deepEqual(fehler, []);
  await page.close();
});

// Mit `ohneAbbruch` erreicht die Antwort die Seite trotz Abbruch: Dann schützt allein der Bezug zur aktiven Anfrage.
for (const ohneAbbruch of [false, true]) {
  test(`P3 — Änderung während der Berechnung: späte Antwort, später 504 und Abbruch ändern nichts${ohneAbbruch ? " (Antwort trifft trotzdem ein)" : ""}`, async () => {
    const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
    if (ohneAbbruch) await page.addInitScript(() => { AbortController.prototype.abort = () => {}; });
    const spaet = [antwortMit(), { status: 504, body: { error: "Zeitüberschreitung" } }, { abort: true }];
    const p = await setup(page, { quote: (n) => (n <= spaet.length ? { ...spaet[n - 1], delayMs: 1500 } : antwortMit()), compare: VERGLEICH });
    await oeffne(page);
    for (let i = 0; i < spaet.length; i++) {
      await fuelle(page, { gewicht: "2" });
      await page.click("#pc-submit");
      await page.waitForSelector("#pc-loading", { timeout: 5000 });
      assert.equal(await hinweisZeile(page).count(), 0, "der Hinweis verschwindet nicht beim Absenden");
      await page.fill("#pc-weight", String(12 + i));
      await nichtsAltes(page, `Anfrage ${i + 1}`);
      await pruefeHinweis(page, HINWEIS.paket, `Anfrage ${i + 1}`);
      await kurz(1900);
      await nichtsAltes(page, `Anfrage ${i + 1}, späte Antwort`);
      assert.equal(await page.locator('[role="alert"]').count(), 0, "ein Fehler der verworfenen Anfrage erscheint");
      assert.equal(p.quotes.length, i + 1);
    }
    await berechneNeu(page);
    assert.equal(p.quotes.at(-1).body.weight, 14);
    assert.deepEqual(fehler, []);
    await page.close();
  });

  test(`P4 — A, B und wieder A: nichts Altes kehrt zurück, nur die zweite Berechnung zählt${ohneAbbruch ? " (erste Antwort trifft zuletzt ein)" : ""}`, async () => {
    const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
    if (ohneAbbruch) await page.addInitScript(() => { AbortController.prototype.abort = () => {}; });
    const p = await setup(page, { quote: (n) => (n === 2 ? { ...antwortMit(), delayMs: 1500 } : n === 3 ? antwortMit({ offers: ANGEBOTE.slice(0, 1) }) : antwortMit()) });
    await oeffne(page);
    await fuelle(page, { gewicht: "2" });
    await berechneNeu(page);
    await page.fill("#pc-weight", "12");
    await page.fill("#pc-weight", "2");
    await nichtsAltes(page, "A → B → A");
    await pruefeHinweis(page, HINWEIS.paket, "A → B → A");
    assert.equal(p.quotes.length, 1);

    await page.click("#pc-submit");
    await page.waitForSelector("#pc-loading", { timeout: 5000 });
    await page.fill("#pc-weight", "12");
    await page.fill("#pc-weight", "2");
    await berechneNeu(page);
    assert.equal(await page.locator("#pc-offers .pc-offer").count(), 1);
    await kurz(1900);
    assert.equal(await page.locator("#pc-offers .pc-offer").count(), 1, "die späte erste Antwort hat die zweite ersetzt");
    assert.deepEqual(p.quotes.map((q) => q.body.weight), [2, 2, 2]);
    assert.deepEqual(fehler, []);
    await page.close();
  });
}

test("P5 — Ablauf bei offener Seite: Vergleich und Karten nach ihrer eigenen Frist; dieselben Angaben rechnen danach neu", async () => {
  const { ctx, page, p, fehler } = await seiteMitUhr("2026-10-21T10:00:00+02:00", {
    quote: (n) => antwortMit(n === 1
      ? { offers: ANGEBOTE.map((o) => ({ ...o, refreshRequiredAt: "2026-10-21T09:00:00.000Z" })) }
      : { quotedAt: "2026-10-21T09:05:00.000Z" }),
    compare: { ...VERGLEICH, refreshRequiredAt: "2026-10-21T08:30:00.000Z" },
  });
  await fuelle(page, { gewicht: "2" });
  await berechneNeu(page);
  await page.waitForSelector("#pc-compare-weiter", { timeout: 10000 });
  assert.equal(await page.locator("#pc-compare-weiter-daily").count(), 1);
  await page.click("#pc-submit");
  await kurz(300);
  assert.equal(p.quotes.length, 1, "vor Ablauf bleibt es bei den vorhandenen Angeboten");

  await page.clock.fastForward("31:00");
  await page.waitForSelector("#pc-compare-refresh", { timeout: 5000 });
  assert.equal(await page.locator("#pc-compare-weiter, #pc-compare-weiter-daily").count(), 0, "ein abgelaufener Vergleich ist noch wählbar");
  assert.ok(await page.locator(".pc-offer-continue").count() > 0, "die Karten gelten noch");
  assert.equal(await page.locator("#pc-refresh-button").count(), 0);

  await page.clock.fastForward("30:00");
  await page.waitForSelector("#pc-refresh-button", { timeout: 5000 });
  assert.equal(await page.getByRole("button", { name: "Angebot auswählen" }).count(), 0, "eine abgelaufene Karte ist noch wählbar");
  assert.equal(p.quotes.length, 1, "der Ablauf hat von selbst neu gerechnet");
  await berechneNeu(page);
  await page.waitForSelector(".pc-offer-continue", { timeout: 10000 });
  assert.equal(p.quotes.length, 2, "nach Ablauf rechnet Absenden mit denselben Angaben nicht neu");
  assert.deepEqual(p.quotes[0].body, p.quotes[1].body);
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("P6 — Browser-Zurück nach der Auswahl: kein altes Angebot ohne gültige Frist, keine Anfrage von selbst", async () => {
  const { ctx, page, p, fehler } = await seiteMitUhr("2026-10-21T10:00:00+02:00", {
    quote: () => antwortMit({ offers: ANGEBOTE.map((o) => ({ ...o, refreshRequiredAt: "2026-10-21T09:00:00.000Z" })) }),
  });
  await page.route("https://confidaraexpress.de/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Hauptdomain</title>" }));
  await fuelle(page, { gewicht: "2" });
  await berechneNeu(page);
  // Rückkehr aus dem Seitenspeicher des Browsers: Der Stand ist noch da, die Frist wird sofort neu geprüft.
  await page.clock.setFixedTime(new Date("2026-10-21T11:01:00+02:00"));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await page.waitForSelector("#pc-refresh-button", { timeout: 5000 });
  assert.equal(await page.getByRole("button", { name: "Angebot auswählen" }).count(), 0);

  await page.clock.setFixedTime(new Date("2026-10-21T10:05:00+02:00"));
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
  await page.getByRole("button", { name: "Angebot auswählen" }).first().click();
  await page.waitForURL(/^https:\/\/confidaraexpress\.de\/preisrechner-uebernahme/, { timeout: 10000 });
  const vorher = p.quotes.length;
  await page.goBack({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pc-submit", { timeout: 30000 });
  await kurz(400);
  assert.equal(p.quotes.length, vorher, "die Rückkehr hat Preise abgefragt");
  // Neu geladen: leeres Formular ohne Angebote. Aus dem Seitenspeicher: Angebote samt ihren Eingaben.
  assert.equal(await page.locator("#pc-offers .pc-offer").count() > 0, (await page.inputValue("#pc-weight")) !== "", "Angebote ohne ihre Eingaben");
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("P7 — unlesbare Antwort ist ein Fehler mit neuem Versuch; Serverfehler zu Absender und Empfänger stehen am Feld", async () => {
  const { page, fehler } = await neueSeite({ width: 1440, height: 900 });
  const folge = [
    { status: 200, body: {} },
    { status: 422, body: { error: "Bitte prüfen Sie die Postleitzahl.", code: "INVALID_POSTAL_CODE_FORMAT", field: "recipient.postalCode" } },
    { status: 422, body: { error: "x", code: "ROUTE_NOT_SUPPORTED", field: "recipient", reason: "special_territory", territory: "Kanarische Inseln" } },
  ];
  const p = await setup(page, { quote: (n) => folge[n - 1] || null });
  await oeffne(page);
  await fuelle(page, { gewicht: "2" });
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-outcome-server", { timeout: 20000 });
  assert.equal(await page.locator("#pc-empty").count(), 0, "eine unlesbare Antwort gilt als Nulltreffer");
  await page.click("#pc-retry");
  await page.waitForSelector("#pc-to-zip-err", { timeout: 20000 });
  assert.equal(norm(await page.locator("#pc-to-zip-err").innerText()), "Bitte prüfen Sie die Postleitzahl.");
  await page.fill("#pc-to-zip", "10117");
  assert.equal(await page.locator("#pc-to-zip-err").count(), 0);
  await nichtsAltes(page, "nach einem Serverfehler");
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-outcome-route", { timeout: 20000 });
  assert.equal(await page.locator("#pc-to-zip").getAttribute("aria-invalid"), "true", "das gesperrte Gebiet ist nicht am Feld markiert");
  assert.match(norm(await page.locator("#pc-to-zip-err").innerText()), /Kanarische Inseln/);
  // Eine andere Stadt gehört zur selben Strecke: Der Fehler der alten Anfrage bleibt nicht am Feld hängen.
  await page.fill("#pc-to-city", "Potsdam");
  assert.equal(await page.locator("#pc-to-zip-err").count(), 0);
  await pruefeHinweis(page, HINWEIS.strecke, "nach dem Gebietsfehler");
  await berechneNeu(page);
  assert.equal(p.quotes.length, 4);
  assert.deepEqual(fehler, []);
  await page.close();
});
