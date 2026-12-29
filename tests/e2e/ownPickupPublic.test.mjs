// E2E: Daily Pickup im öffentlichen Preisrechner (Betreiberauftrag 2026-12-28) — zweiter Build, echter Browser, gemocktes
// Backend. Kein echter Request, keine Buchung, kein Konto.
//
//   O1  Ohne Anmeldung: beide Preise am UPS-Tarif, echter Vorteil, reguläre Abholung vorausgewählt. Die Wahl ändert Preis,
//       Übergabe und das Token der Übernahme — und löst keine neue Anfrage aus.
//   O2  Gleichpreis, höherer Preis, kein Vergleichspreis, heute nicht verfügbar, unlesbare Angabe: nie erfunden.
//   O3  Mehrere Pakete: „Einzeln mit Daily Pickup“ als eigene Möglichkeit mit Summe, Unterschied und eigenem Token.
//   O4  Nur mit der Tastatur; 320, 390 und 1440 px ohne Querscrollen.
//   O5  Übergabetage (2026-12-29): reguläre Abholung morgen neben eigener Übergabe heute ohne Sparbetrag; ein späterer Tag bei
//       gleichem Preis. Jede Anfrage nennt die Fassung mit Übergabetagen.
//   O6  „Gemeinsam mit Daily Pickup“ neben „Einzeln mit Daily Pickup“ an einem späteren Tag.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { ohneDemoHinweis } from "./helpers/demoHinweis.mjs";

const PORT = 5843, BASE = `http://127.0.0.1:${PORT}`, API = "https://api.confidaraexpress.de";
const HEUTE = "2026-10-21";
const T_REGULAER = `h1.${"R".repeat(90)}`, T_DAILY = `h1.${"D".repeat(90)}`, T_EINZELN = `h1.${"E".repeat(90)}`, T_EINZELN_DAILY = `h1.${"F".repeat(90)}`;
const angebot = (felder) => ({
  productKey: `pk1_${"U".repeat(22)}`, publicCarrierId: "ups", publicServiceName: "Standard", serviceType: "pickup", pickupDate: null, pickupTimeFrom: null, pickupTimeUntil: null,
  collectionDate: HEUTE, collectionReadyFrom: "11:30", collectionDateAdjusted: false, deliveryDate: null, deliveryDateMin: null, deliveryDateMax: null, deliveryTimeUntil: null,
  deliveryTimeUntilMinutes: null, deliveryProjection: null, deliveryTime: "1–2 Tage", transitDaysMin: 1, transitDaysMax: 2, netPrice: 15.36, vatAmount: 2.92, finalPrice: 18.28, currency: "EUR",
  priceCompleteness: "indicative", priceStatus: "from", unavailableReason: null, availableWithShipmentDetails: true, requiredPriceInputs: ["deliveryIsResidential"], surchargeFreePriceInputs: [],
  recipientRequirement: null, pickupToday: true, pickupTodayUntil: "16:45", sameDaySurchargeNet: 3.02, sameDaySurchargeGross: 3.6, insuranceAvailable: false, trackingAvailable: true,
  printerRequired: false, labelHandling: null, handoffToken: T_REGULAER, ownPickup: null, ...felder,
});
const eigener = (net, difference, extra = {}) => ({ available: true, shippingDate: HEUTE, netPrice: net, vatAmount: 2.34, finalPrice: net + 2.34, difference, handoffToken: T_DAILY, ...extra });
const DHL = angebot({ productKey: `pk1_${"H".repeat(22)}`, publicCarrierId: "dhl", publicServiceName: "Express", priceStatus: "exact", priceCompleteness: "complete", requiredPriceInputs: [], netPrice: 18.65,
  pickupToday: false, sameDaySurchargeNet: null, sameDaySurchargeGross: null, handoffToken: `h1.${"H".repeat(90)}` });
const VERGLEICH = { available: true, comparisons: [{
  serviceLabel: "UPS Standard", publicCarrierId: "ups", serviceType: "pickup", collectionDate: HEUTE, currency: "EUR",
  joint: { shipments: 1, netPrice: 40.1, priceStatus: "from", deliveryDateMax: "2026-10-23", sameDaySurchargeNet: 3.02 }, separate: { shipments: 2, netPrice: 30.72, priceStatus: "from", deliveryDateMax: "2026-10-23", sameDaySurchargeNet: 6.04 },
  difference: { netPrice: 9.38, lower: "separate" }, handoffToken: T_EINZELN,
  separateOwnPickup: { shipments: 2, netPrice: 24.68, priceStatus: "from", deliveryDateMax: "2026-10-23", sameDaySurchargeNet: null, shippingDate: HEUTE, difference: { netPrice: 6.04, lower: "ownPickup", comparedTo: "separate" }, handoffToken: T_EINZELN_DAILY },
}] };

const norm = (s) => String(s ?? "").replace(/[\u00a0\u202f]/g, " ").replace(/\s+/g, " ").trim();
const kurz = (ms) => new Promise((r) => setTimeout(r, ms));
const EIGENE = 'input[type="radio"][value="own_daily_pickup"]', REGULAER = 'input[type="radio"][value="collection"]';
let server, browser;

async function seite({ ups = angebot({ ownPickup: eigener(12.34, { net: 3.02, gross: 3.6 }) }), breite = 1440, vergleich = null } = {}) {
  const page = await browser.newPage({ viewport: { width: breite, height: 900 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
  await ohneDemoHinweis(page);
  await page.clock.setFixedTime(new Date(`${HEUTE}T10:00:00+02:00`));
  const p = { page, fehler: [], rufe: [] };
  page.on("pageerror", (e) => p.fehler.push(String(e)));
  await page.route("https://confidaraexpress.de/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<!doctype html><title>Hauptdomain</title>" }));
  await page.route(`${API}/**`, async (route) => {
    const req = route.request(), pfad = new URL(req.url()).pathname;
    const json = (b, s = 200) => route.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
    p.rufe.push({ pfad, kopf: req.headers(), vertrag: new URL(req.url()).searchParams.get("ownPickupContract") });
    if (pfad === "/api/public/price-quote/prepare") return json({ available: true });
    if (pfad === "/api/public/launch-scope") return json({ countries: ["AT", "DE", "FR"], destinationCountries: ["AT", "DE", "FR"], originCountries: ["DE"] });
    if (pfad === "/api/public/price-quote/compare") return json(vergleich || { available: false });
    if (pfad === "/api/public/price-quote") return json({ status: "ok", quotedAt: "2026-10-21T08:00:00.000Z", publicCarriers: [{ id: "dhl", name: "DHL Express" }, { id: "ups", name: "UPS" }],
      availableShippingModes: ["express", "standard"], offers: [ups, DHL], ...(vergleich ? { compareToken: `c1.${"C".repeat(90)}` } : {}) });
    return json({ error: "unerwartet" }, 404);
  });
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pc-submit", { timeout: 30000 });
  for (const [id, w] of Object.entries({ "from-zip": "70173", "from-city": "Stuttgart", "to-zip": "10115", "to-city": "Berlin", weight: "2,5", length: "30", width: "20", height: "10" })) await page.fill(`#pc-${id}`, w);
  await page.click("#pc-submit");
  await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
  p.karte = page.locator('#pc-offers .pc-offer[data-product-key^="pk1_U"]');
  p.preis = async () => norm(await p.karte.locator(".pc-price-amount").innerText());
  p.beleg = async (name) => { const o = path.join(process.cwd(), "tests", "e2e", "screenshots"); mkdirSync(o, { recursive: true }); await page.screenshot({ path: path.join(o, `daily-oeffentlich-${name}.png`) }); };
  p.ende = async () => {
    if (!page.url().startsWith("https://")) {
      assert.doesNotMatch(await page.evaluate(() => document.body.innerHTML), /transglobal|jumingo|colfee|serviceid|einkauf(?:spreis)?s?netto/i, "ein interner Name steht auf der Seite");
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0, "Querscrollen");
    }
    assert.ok(p.rufe.every((r) => r.pfad.startsWith("/api/public/") && !r.kopf.authorization && !r.kopf.cookie), `nur öffentliche Endpunkte: ${p.rufe.map((r) => r.pfad)}`);
    assert.deepEqual(p.fehler, []); await page.close();
  };
  return p;
}

test.before(async () => {
  server = spawn("npx", ["vite", "--config", "vite.preisrechner.config.js", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "ignore", ...DEV_SERVER_SPAWN });
  for (let i = 0; i < 180; i++) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* startet noch */ }
    await kurz(500);
  }
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  browser = await chromium.launch({ headless: true, executablePath: root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined });
});
test.after(async () => { await browser?.close(); await stopDevServer(server, "SIGKILL"); });

test("O1 — beide Preise ohne Anmeldung; die Wahl reist als eigenes Token, ohne neue Anfrage", async () => {
  const p = await seite();
  const wege = p.karte.locator(".uebergabe-weg");
  assert.equal(await p.page.locator(".uebergabe-wahl").count(), 1, "nur der UPS-Tarif trägt die Wahl");
  assert.match(norm(await wege.nth(0).innerText()), /^Reguläre Abholung heute, 21\.10\.2026 ab 15,36 €$/);
  assert.match(norm(await wege.nth(1).innerText()), /Daily Pickup · eigene UPS-Tagesabholung heute, 21\.10\.2026 ab 12,34 € Für Ihre bereits bestehende feste UPS-Tagesabholung\. 3,02 € günstiger/);
  assert.equal(await p.karte.locator(REGULAER).isChecked(), true);
  assert.match(await p.preis(), /15,36 €/);
  const vorher = p.rufe.length;
  await p.karte.locator(EIGENE).check();
  assert.match(await p.preis(), /12,34 €/);
  assert.match(norm(await p.karte.innerText()), /Eigene UPS-Tagesabholung/);
  assert.equal(await p.karte.locator(".pc-price-sameday, .pc-fact-deadline").count(), 0, "kein Zuschlag und kein Buchungsschluss einer Abholung, die niemand beauftragt");
  assert.equal(p.rufe.length, vorher, "die Wahl fragt nichts neu an");
  await p.beleg("1440");
  await p.karte.locator(REGULAER).check(); assert.match(await p.preis(), /15,36 €/);
  await p.karte.locator(EIGENE).check();
  await p.karte.getByRole("button", { name: "Angebot auswählen" }).click();
  await p.page.waitForURL(/^https:\/\/confidaraexpress\.de\/preisrechner-uebernahme/, { timeout: 10000 });
  assert.equal(p.page.url(), `https://confidaraexpress.de/preisrechner-uebernahme#t=${T_DAILY}`);
  await p.ende();

  const q = await seite();   // ohne Wahl reist das gewöhnliche Token
  await q.karte.getByRole("button", { name: "Angebot auswählen" }).click();
  await q.page.waitForURL(/preisrechner-uebernahme/, { timeout: 10000 });
  assert.ok(q.page.url().endsWith(T_REGULAER));
  await q.ende();
});

test("O2 — Gleichpreis, höherer Preis, nicht verfügbar, unlesbar: nie eine erfundene Ersparnis oder Auswahl", async () => {
  for (const [ownPickup, betrag] of [[eigener(15.36, { net: 0, gross: 0 }), "15,36 €"], [eigener(16.4, { net: -1.04, gross: -1.24 }), "16,40 €"], [eigener(12.34, null), "12,34 €"]]) {
    const p = await seite({ ups: angebot({ ownPickup }) });
    assert.ok(norm(await p.karte.locator(".uebergabe-weg").nth(1).innerText()).includes(betrag));
    assert.doesNotMatch(norm(await p.karte.locator(".uebergabe-wahl").innerText()), /günstiger|teurer|0,00/);
    await p.ende();
  }
  for (const [ownPickup, erwartet] of [[{ available: false, message: "Heute kommt keine feste UPS-Tagesabholung." }, 1], [{ available: true, netPrice: 3 }, 0], [undefined, 0]]) {
    const p = await seite({ ups: angebot({ ownPickup }) });
    assert.deepEqual([await p.karte.locator(EIGENE).count(), await p.karte.locator(".uebergabe-wahl--nicht-heute").count()], [0, erwartet]);
    assert.match(await p.preis(), /15,36 €/);
    assert.equal(await p.karte.getByRole("button", { name: "Angebot auswählen" }).isEnabled(), true, "die reguläre Abholung bleibt");
    await p.ende();
  }
});

test("O3 — mehrere Pakete: „Einzeln mit Daily Pickup“ mit Summe, Unterschied und eigenem Token", async () => {
  for (const breite of [1440, 320]) {
    const p = await seite({ vergleich: VERGLEICH, breite });
    await p.page.waitForSelector("#pc-compare-separateOwnPickup", { timeout: 10000 });
    assert.match(norm(await p.page.locator("#pc-compare-separateOwnPickup").innerText()), /Einzeln mit Daily Pickup 2 Sendungen ab 24,68 € netto .*6,04 € netto günstiger als einzeln mit regulärer Abholung\./);
    assert.match(norm(await p.page.locator("#pc-compare-daily").innerText()), /^Mit Daily Pickup, Übergabe am Mi\., 21\.10\. .*Für Ihre bereits bestehende feste UPS-Tagesabholung\. Wir beauftragen dafür keine Abholung\.$/);
    await p.page.locator("#pc-compare").scrollIntoViewIfNeeded(); await p.beleg(`vergleich-${breite}`);
    assert.equal(await p.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await p.page.click("#pc-compare-weiter-daily");
    await p.page.waitForURL(/preisrechner-uebernahme/, { timeout: 10000 });
    assert.ok(p.page.url().endsWith(T_EINZELN_DAILY));
    await p.ende();
  }
  const ohne = await seite({ vergleich: { ...VERGLEICH, comparisons: [{ ...VERGLEICH.comparisons[0], separateOwnPickup: undefined }] } });
  await ohne.page.waitForSelector("#pc-compare", { timeout: 10000 });
  assert.equal(await ohne.page.locator("#pc-compare-separateOwnPickup, #pc-compare-weiter-daily").count(), 0);
  await ohne.ende();
});

test("O3b — wie live: Der Paketshop steht vorn, Daily Pickup bleibt darunter sichtbar und wählbar", async () => {
  const [mitDaily] = VERGLEICH.comparisons;
  const { separateOwnPickup: _weg, ...ohneDaily } = mitDaily;   // eslint-disable-line no-unused-vars
  const comparisons = [{ ...ohneDaily, serviceType: "dropoff" }, { ...ohneDaily, serviceLabel: "UPS Express" }, mitDaily];
  for (const breite of [1440, 390, 320]) {
    const p = await seite({ vergleich: { ...VERGLEICH, comparisons }, breite });
    await p.page.waitForSelector("#pc-compare-separateOwnPickup", { timeout: 10000 });
    assert.match(norm(await p.page.locator(".pc-compare-leistung").first().innerText()), /Abgabe im Paketshop/);
    const block = p.page.locator("#pc-compare-separateOwnPickup");
    assert.equal(await block.count(), 1);
    assert.match(norm(await p.page.locator("#pc-compare-daily").innerText()), /^Mit Daily Pickup, Übergabe am .* UPS Standard Einzeln mit Daily Pickup 2 Sendungen ab 24,68 € netto .*Dieselbe Leistung mit regulärer Abholung .*: gemeinsam .* €, einzeln .* € netto\./);
    await p.page.locator("#pc-compare").scrollIntoViewIfNeeded(); await p.beleg(`vergleich-paketshop-vorn-${breite}`);
    await p.page.click("#pc-compare-weiter-daily");
    await p.page.waitForURL(/preisrechner-uebernahme/, { timeout: 10000 });
    assert.ok(p.page.url().endsWith(T_EINZELN_DAILY));
    await p.ende();
  }
});

test("O3c — keine Leistung mit gemeinsamer Sendung: Überschrift und Hinweis sagen es, die eigenen Möglichkeiten bleiben", async () => {
  for (const breite of [1440, 320]) {
    const p = await seite({ vergleich: { ...VERGLEICH, comparisons: [{ ...VERGLEICH.comparisons[0], joint: null, difference: null }] }, breite });
    await p.page.waitForSelector("#pc-compare-separateOwnPickup", { timeout: 10000 });
    const text = norm(await p.page.locator("#pc-compare").innerText());
    assert.match(text, /^Pakete einzeln versenden /); assert.match(text, /Zu diesen Bedingungen wird keine gemeinsame Sendung angeboten\./);
    assert.doesNotMatch(text, /Gemeinsam/);
    const [liste, weg] = [await p.page.locator(".pc-compare-liste").first().boundingBox(), await p.page.locator("#pc-compare-separate").boundingBox()];
    assert.ok(Math.abs(liste.width - weg.width) < 1, "keine leere zweite Spalte");
    await p.page.locator("#pc-compare").scrollIntoViewIfNeeded(); await p.beleg(`vergleich-ohne-gemeinsam-${breite}`);
    await p.ende();
  }
});

test("O5 — jeder Weg nennt seinen Tag: andere Tage ohne Sparbetrag, gleicher Preis bleibt wählbar", async () => {
  const MORGEN = "2026-10-22", SPAETER = "2026-10-29";
  const faelle = [
    [angebot({ pickupToday: false, sameDaySurchargeNet: null, sameDaySurchargeGross: null, collectionDate: MORGEN, ownPickup: eigener(15.36, null) }), "am 22.10.2026", "heute, 21.10.2026", "anderer-tag"],
    [angebot({ pickupToday: false, sameDaySurchargeNet: null, sameDaySurchargeGross: null, collectionDate: SPAETER, ownPickup: eigener(15.36, { net: 0, gross: 0 }, { shippingDate: SPAETER, note: "In einzelnen Regionen kann Feiertag sein." }) }), "am 29.10.2026", "am 29.10.2026", "spaeter"],
  ];
  for (const [ups, regulaer, eigen, name] of faelle) {
    const p = await seite({ ups });
    const text = norm(await p.karte.locator(".uebergabe-wahl").innerText());
    assert.ok(text.includes(`Reguläre Abholung ${regulaer} ab 15,36 €`), text);
    assert.ok(text.includes(`Daily Pickup · eigene UPS-Tagesabholung ${eigen} ab 15,36 €`), text);
    assert.doesNotMatch(text, /günstiger|teurer|0,00/);
    if (name === "spaeter") assert.match(text, /In einzelnen Regionen kann Feiertag sein\./);
    assert.equal(await p.karte.locator(REGULAER).isChecked(), true, "auch bei gleichem Preis bleibt die reguläre Abholung vorgewählt");
    await p.karte.locator(EIGENE).check();
    assert.match(norm(await p.karte.innerText()), name === "spaeter" ? /Übergabetag.*29\.10\./ : /Übergabetag.*21\.10\./);
    assert.deepEqual(p.rufe.filter((r) => r.pfad === "/api/public/price-quote").map((r) => r.vertrag), ["2"]);
    await p.karte.scrollIntoViewIfNeeded(); await p.beleg(`tage-${name}`);
    await p.ende();
  }
});

test("O6 — gemeinsam und einzeln mit Daily Pickup an einem späteren Tag, untereinander verglichen", async () => {
  const T_GEMEINSAM = `h1.${"G".repeat(90)}`, SPAETER = "2026-10-29";
  const [zeile] = VERGLEICH.comparisons;
  const comparisons = [{ ...zeile, collectionDate: SPAETER,
    jointOwnPickup: { shipments: 1, netPrice: 40.1, priceStatus: "from", deliveryDateMax: "2026-10-31", sameDaySurchargeNet: null, shippingDate: SPAETER, note: null, difference: { netPrice: 0, lower: "equal", comparedTo: "joint" }, handoffToken: T_GEMEINSAM },
    separateOwnPickup: { ...zeile.separateOwnPickup, shippingDate: SPAETER, netPrice: 30.72, difference: { netPrice: 9.38, lower: "ownPickup", comparedTo: "jointOwnPickup" } } }];
  for (const breite of [1440, 390, 320]) {
    const p = await seite({ vergleich: { available: true, comparisons }, breite });
    await p.page.waitForSelector("#pc-compare-jointOwnPickup", { timeout: 10000 });
    const text = norm(await p.page.locator("#pc-compare-daily").innerText());
    assert.match(text, /^Mit Daily Pickup, Übergabe am Do\., 29\.10\. Gemeinsam mit Daily Pickup 1 Sendung ab 40,10 € netto .*Gleicher Preis wie gemeinsam mit regulärer Abholung\. Auswählbar unten am Angebot/);
    assert.match(text, /Einzeln mit Daily Pickup 2 Sendungen ab 30,72 € netto .*9,38 € netto günstiger als gemeinsam mit Daily Pickup\./);
    assert.equal(p.rufe.find((r) => r.pfad.endsWith("/compare")).vertrag, "2");
    await p.page.locator("#pc-compare-daily").scrollIntoViewIfNeeded(); await p.beleg(`vergleich-gemeinsam-${breite}`);
    await p.ende();
  }
});

test("O4 — Tastatur und schmale Breiten", async () => {
  for (const breite of [320, 390, 1440]) {
    const p = await seite({ breite });
    await p.karte.locator(REGULAER).focus(); await p.page.keyboard.press("ArrowDown");
    assert.match(await p.preis(), /12,34 €/);
    await p.page.keyboard.press("Tab");
    assert.equal(await p.page.evaluate(() => document.activeElement.classList.contains("pc-offer-continue")), true);
    for (const weg of await p.karte.locator(".uebergabe-weg").all()) assert.ok((await weg.boundingBox()).height >= 44, `${breite} px`);
    await p.karte.scrollIntoViewIfNeeded(); await p.beleg(String(breite));
    await p.ende();
  }
});
