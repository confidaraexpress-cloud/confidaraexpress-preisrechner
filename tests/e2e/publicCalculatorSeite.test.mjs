// E2E: die Seite des öffentlichen Preisrechners (Betreiberentscheidung 2026-12-30) im echten Browser gegen ein gemocktes
// Backend. Kein echter Request: die API ist eine Attrappe, Aufrufe der Hauptdomain beantwortet eine Platzhalterseite.
//
//   S1  Erste Eingabe und Hauptaktion stehen hoch: Grenzwerte in fünf Breiten; unter 1080 px Titel, Rechner, Karte.
//   S2  Ruhige Bewegung: Lichtimpuls auf der Karte und Paket auf der Bühne; „Bewegung anhalten“ hält jede wiederkehrende
//       Bewegung der Seite an, ohne Speicher; die eingegebene Strecke bleibt dabei sichtbar.
//   S3  Reduzierte Bewegung: nichts läuft von selbst, kein Schalter, die Strecken stehen als Linien.
//   S4  Summe auch bei einer Zeile mit mehreren gleichen Paketen, neben „Paket hinzufügen“.
//   S5  Neun Zielkarten: jede als Ganzes ein Link an ihre Stelle der Demo, mit Maus und Tastatur.
//   S6  Ansprechpartner: zwei gleich große Karten, Porträts geladen; lädt eines nicht, stehen die Initialen da.
//   S7  Ergebnisse: farbige Namen der Versanddienstleister, Übergabesymbol je Art, Satz zur Standardreihenfolge.
//   S8  Das statische Formularskelett ist so hoch wie das Formular.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { ohneDemoHinweis } from "./helpers/demoHinweis.mjs";
import { DEMO_ZIEL_KARTEN, demoZielAdresse } from "../../src/demo/demoZiele.mjs";
import { SORT_DEFAULT_NOTE } from "../../src/utils/publicCalculatorView.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5729, BASE = `http://127.0.0.1:${PORT}`;
const API = "https://api.confidaraexpress.de";
const HAUPT = "https://confidaraexpress.de";

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const EU27 = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT",
  "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"];
const angebot = (kennung, felder) => ({
  productKey: `pk1_${kennung.repeat(22)}`, publicCarrierId: null, publicServiceName: null, serviceType: "pickup",
  pickupDate: "2026-11-05", pickupTimeFrom: "09:00", pickupTimeUntil: "17:00", collectionDate: null,
  collectionReadyFrom: null, collectionDateAdjusted: false, deliveryDate: null, deliveryDateMin: null,
  deliveryDateMax: null, deliveryTimeUntil: null, deliveryTimeUntilMinutes: null, deliveryProjection: null,
  deliveryTime: null, transitDaysMin: 1, transitDaysMax: 2, netPrice: 10.5, vatAmount: 2, finalPrice: 12.5,
  currency: "EUR", priceCompleteness: "complete", priceStatus: "exact", unavailableReason: null,
  availableWithShipmentDetails: true, requiredPriceInputs: [], surchargeFreePriceInputs: [], recipientRequirement: null,
  pickupToday: false, pickupTodayUntil: null, sameDaySurchargeNet: null, sameDaySurchargeGross: null,
  insuranceAvailable: false, trackingAvailable: true, printerRequired: true, labelHandling: null,
  handoffToken: `h1.${kennung.repeat(90)}`, ...felder,
});
const ANGEBOTE = [
  angebot("U", { publicCarrierId: "ups", publicServiceName: "Standard" }),
  angebot("D", { publicCarrierId: "dhl", publicServiceName: "Express", serviceType: "dropoff", pickupDate: null,
    pickupTimeFrom: null, pickupTimeUntil: null, collectionDate: "2026-11-05", netPrice: 8.4 }),
];
const CARRIER = [{ id: "dhl", name: "DHL Express" }, { id: "ups", name: "UPS" }];
const WEG = { priceStatus: "from", deliveryDateMax: "2026-11-07", sameDaySurchargeNet: null };
const VERGLEICH = { available: true, comparisons: [{
  serviceLabel: "UPS Standard", publicCarrierId: "ups", serviceType: "pickup", collectionDate: "2026-11-05", currency: "EUR",
  joint: { ...WEG, shipments: 1, netPrice: 40.1 }, separate: { ...WEG, shipments: 3, netPrice: 30.72 },
  difference: { netPrice: 9.38, lower: "separate" }, handoffToken: `h1.${"E".repeat(90)}`,
}] };

let server, browser;
const kurz = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

async function rechner({ width = 1440, height = 900, reducedMotion = "no-preference", ohneBilder = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion, locale: "de-DE", timezoneId: "Europe/Berlin" });
  await ohneDemoHinweis(ctx);
  await ctx.route(`${API}/**`, (route) => {
    const pfad = new URL(route.request().url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (pfad === "/api/public/price-quote/prepare") return json({ available: true });
    if (pfad === "/api/public/launch-scope") return json({ countries: EU27, destinationCountries: EU27, originCountries: ["DE"] });
    if (pfad === "/api/public/price-quote/compare") return json(VERGLEICH);
    if (pfad === "/api/public/price-quote") {
      return json({ status: "ok", quotedAt: "2026-11-04T08:00:00.000Z", publicCarriers: CARRIER, availableShippingModes: ["express", "standard"],
        offers: ANGEBOTE, compareToken: `c1.${"C".repeat(90)}` });
    }
    return json({ error: "unerwartet" }, 404);
  });
  await ctx.route(`${HAUPT}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html; charset=utf-8",
    body: "<!doctype html><html lang=\"de\"><head><title>Platzhalter</title></head><body><h1>Platzhalter</h1></body></html>" }));
  if (ohneBilder) await ctx.route("**/kontakte/*.webp*", (route) => route.abort("failed"));
  const page = await ctx.newPage();
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#pc-submit", { timeout: 30000 });
  await page.waitForFunction(() => document.fonts.status === "loaded");
  return { ctx, page, fehler };
}

const strecke = async (page) => {
  await page.fill("#pc-from-zip", "70173");
  await page.fill("#pc-from-city", "Stuttgart");
  await page.fill("#pc-to-zip", "10115");
  await page.fill("#pc-to-city", "Berlin");
};

/** Wie viele endlos wiederkehrende Animationen laufen gerade auf der Seite? */
const endlos = (page) => page.evaluate(() => document.getAnimations()
  .filter((a) => a.playState === "running" && a.effect.getComputedTiming().iterations === Infinity)
  .map((a) => a.animationName));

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

// Grenzen in CSS-Pixeln ab Seitenanfang: Oberkante der ersten PLZ, Unterkante der Hauptaktion. Vor der Umstellung lagen
// sie bei 834 px auf 865/1309, bei 390 px auf 799/1602, bei 320 px auf 781/1600.
const LAGE = [[1440, 900, 340, 790], [1366, 768, 340, 768], [834, 1112, 520, 940], [390, 844, 470, 1300], [320, 690, 470, 1340]];

test("S1 — die erste Eingabe und die Hauptaktion stehen hoch; unter 1080 px Titel, Rechner, Karte", async () => {
  for (const [width, height, eingabe, aktion] of LAGE) {
    const { ctx, page, fehler } = await rechner({ width, height });
    try {
      const m = await page.evaluate(() => {
        const r = (sel) => { const b = document.querySelector(sel).getBoundingClientRect(); return { oben: b.top + scrollY, unten: b.bottom + scrollY, links: b.left, rechts: b.right }; };
        return { titel: r("#pc-hero-title"), kopf: r(".pc-hero-head"), karte: r("#pc-calculator-card"), plz: r("#pc-from-zip"), absenden: r("#pc-submit"),
          bild: r(".pc-hero-map"), quer: document.documentElement.scrollWidth - innerWidth };
      });
      assert.ok(m.plz.oben <= eingabe, `${width}px: die erste Eingabe steht bei ${Math.round(m.plz.oben)} px (höchstens ${eingabe})`);
      assert.ok(m.absenden.unten <= aktion, `${width}px: die Hauptaktion endet bei ${Math.round(m.absenden.unten)} px (höchstens ${aktion})`);
      assert.ok(m.quer <= 0, `${width}px: Querscrollen`);
      if (width < 1080) {
        assert.ok(m.titel.oben < m.karte.oben && m.karte.unten <= m.bild.oben, `${width}px: Reihenfolge Titel, Rechner, Karte`);
      } else {
        assert.ok(m.bild.oben >= m.kopf.unten && m.bild.rechts <= m.karte.links, `${width}px: die Karte steht unter dem Titel neben dem Rechner`);
      }
      assert.deepEqual(fehler, []);
    } finally { await ctx.close(); }
  }
});

test("S2 — Lichtimpuls und Paket bewegen sich in Ruhe; „Bewegung anhalten“ gilt für die ganze Seite, ohne Speicher", async () => {
  const { ctx, page, fehler } = await rechner();
  try {
    // Ohne Eingabe: Beispielstrecken mit reihum laufendem Licht, dazu das Paket.
    assert.equal(await page.locator(".pc-ruhe-linie").count(), 5);
    assert.equal(await page.locator(".pc-route-overlay").count(), 0, "eine Beispielstrecke gibt sich als eingegebene aus");
    const vorher = await endlos(page);
    for (const name of ["pc-impuls-lauf", "pc-paket-wenden"]) assert.ok(vorher.includes(name), `${name} läuft nicht: ${[...new Set(vorher)]}`);
    const einsaetze = await page.$$eval(".pc-impuls", (els) => els.map((e) => getComputedStyle(e).animationDelay));
    assert.equal(new Set(einsaetze).size, einsaetze.length, "zwei Lichter laufen gleichzeitig los");

    const schalter = page.locator("#pc-bewegung button");
    assert.equal(await schalter.count(), 1, "genau ein Schalter");
    assert.equal(norm(await schalter.innerText()), "Bewegung anhalten");
    await schalter.click();
    assert.equal(norm(await schalter.innerText()), "Bewegung starten");
    assert.deepEqual(await endlos(page), [], "nach dem Anhalten läuft noch etwas");

    // Angehalten eingegebene Strecke: Die Linie steht vollständig da, die Beispiele sind weg.
    await strecke(page);
    await page.waitForSelector(".pc-route-overlay .pc-route-line");
    await kurz(1300);
    assert.equal(await page.locator(".pc-ruhe-linie").count(), 0);
    assert.equal(await page.$eval(".pc-route-line", (l) => parseFloat(getComputedStyle(l).strokeDashoffset)), 0, "die Strecke bleibt unsichtbar");
    assert.deepEqual(await endlos(page), []);

    await schalter.click();
    assert.ok((await endlos(page)).includes("pc-impuls-lauf"), "der Impuls läuft nach dem Starten nicht über die eigene Strecke");

    // Kein Speicher: Ein neuer Aufruf beginnt mit Bewegung.
    await schalter.click();
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#pc-bewegung button", { timeout: 30000 });
    assert.equal(norm(await schalter.innerText()), "Bewegung anhalten");
    assert.deepEqual(fehler, []);
  } finally { await ctx.close(); }
});

test("S3 — reduzierte Bewegung: nichts läuft von selbst, kein Schalter, die Strecken stehen als Linien", async () => {
  const { ctx, page, fehler } = await rechner({ width: 390, height: 844, reducedMotion: "reduce" });
  try {
    assert.equal(await page.locator("#pc-bewegung button").count(), 0);
    assert.equal(await page.locator(".pc-ruhe-linie").count(), 5);
    assert.deepEqual(await endlos(page), []);
    await page.locator(".pc-steps").scrollIntoViewIfNeeded();
    await kurz(300);
    assert.deepEqual(await endlos(page), []);
    assert.deepEqual(fehler, []);
  } finally { await ctx.close(); }
});

test("S4 — Summe auch bei einer Zeile mit mehreren gleichen Paketen, ohne eigene Zeile", async () => {
  const { ctx, page, fehler } = await rechner({ width: 390, height: 844 });
  try {
    await page.fill("#pc-weight", "4");
    assert.equal(await page.locator(".pkg-lines-sum").count(), 0, "bei einem Paket keine Summe");
    const hoehe = () => page.$eval(".pkg-lines", (e) => Math.round(e.getBoundingClientRect().height));
    const vorher = await hoehe();
    await page.fill("#pc-package-count", "3");
    assert.equal(norm(await page.locator(".pkg-lines-sum").innerText()), "3 Pakete · 12 kg gesamt");
    assert.equal(await hoehe(), vorher, "die Summe verschiebt das Formular");
    await page.fill("#pc-weight", "");
    assert.equal(await page.locator(".pkg-lines-sum").count(), 0, "ohne Gewicht keine Summe");
    assert.deepEqual(fehler, []);
  } finally { await ctx.close(); }
});

test("S5 — neun Zielkarten: ganz anklickbar, mit Tastatur erreichbar, jede an ihre Stelle der Demo", async () => {
  for (const [width, height] of [[1440, 900], [390, 844]]) {
    const { ctx, page, fehler } = await rechner({ width, height });
    try {
      const karten = page.locator(".pc-ziel");
      assert.equal(await karten.count(), 9);
      assert.deepEqual(await karten.evaluateAll((els) => els.map((e) => e.getAttribute("href"))), DEMO_ZIEL_KARTEN.map((k) => demoZielAdresse(k.kennung)));
      const m = await karten.evaluateAll((els) => els.map((e) => {
        const r = e.getBoundingClientRect(), s = e.querySelector("svg.rs").getBoundingClientRect();
        return { hoehe: r.height, breite: r.width, symbol: s.width, ueber: e.scrollWidth - e.clientWidth };
      }));
      for (const [i, k] of m.entries()) {
        assert.ok(k.hoehe >= 44, `${width}px Karte ${i}: ${k.hoehe}px hoch`);
        assert.ok(k.symbol >= 48 && k.symbol <= 56, `${width}px Karte ${i}: Symbol ${k.symbol}px`);
        assert.ok(k.ueber <= 0, `${width}px Karte ${i}: Inhalt läuft über`);
      }
      // Ein Klick in die Ecke der Karte genügt, und die Tastatur kommt an dieselbe Stelle.
      const letzte = karten.nth(8);
      await letzte.scrollIntoViewIfNeeded();
      await letzte.click({ position: { x: 4, y: 40 } });
      await page.waitForURL(demoZielAdresse(DEMO_ZIEL_KARTEN[8].kennung), { timeout: 10000 });
      await page.goBack({ waitUntil: "domcontentloaded" });
      await page.waitForSelector("#pc-submit", { timeout: 30000 });
      await karten.nth(3).focus();
      await page.keyboard.press("Enter");
      await page.waitForURL(demoZielAdresse("sendungsverfolgung"), { timeout: 10000 });
      assert.deepEqual(fehler, []);
    } finally { await ctx.close(); }
  }
});

test("S6 — Ansprechpartner: zwei gleich große Karten; ohne Porträt stehen die Initialen", async () => {
  for (const [width, height, nebeneinander] of [[1440, 900, true], [834, 1112, true], [390, 844, false], [320, 690, false]]) {
    const { ctx, page, fehler } = await rechner({ width, height });
    try {
      await page.locator(".pc-kontakte").scrollIntoViewIfNeeded();
      await page.waitForFunction(() => [...document.querySelectorAll(".pc-kontakt-foto")].every((b) => b.complete && b.naturalWidth === 288 && b.naturalHeight === 288), null, { timeout: 10000 });
      const m = await page.$$eval(".pc-kontakt", (els) => els.map((e) => {
        const r = e.getBoundingClientRect(), mail = e.querySelector(".pc-kontakt-mail").getBoundingClientRect();
        return { oben: r.top, breite: r.width, hoehe: r.height, mail: mail.height, ueber: e.scrollWidth - e.clientWidth };
      }));
      assert.equal(m.length, 2);
      assert.ok(Math.abs(m[0].breite - m[1].breite) <= 1 && Math.abs(m[0].hoehe - m[1].hoehe) <= 1, `${width}px: die Karten sind nicht gleich groß`);
      assert.equal(Math.abs(m[0].oben - m[1].oben) <= 1, nebeneinander, `${width}px: Anordnung`);
      for (const k of m) assert.ok(k.mail >= 44 && k.ueber <= 0, `${width}px: E-Mail-Ziel ${k.mail}px, Überlauf ${k.ueber}px`);
      assert.deepEqual(fehler, []);
    } finally { await ctx.close(); }
  }
  const { ctx, page } = await rechner({ width: 390, height: 844, ohneBilder: true });
  try {
    await page.locator(".pc-kontakte").scrollIntoViewIfNeeded();
    await page.waitForFunction(() => [...document.querySelectorAll(".pc-kontakt-foto")].every((b) => b.complete), null, { timeout: 10000 });
    assert.deepEqual(await page.locator(".pc-kontakt-initialen").allInnerTexts(), ["MV", "PW"]);
    const frei = await page.$$eval(".pc-kontakt", (els) => els.map((e) => {
      const foto = e.querySelector(".pc-kontakt-foto"), text = e.querySelector(".pc-kontakt-initialen").getBoundingClientRect();
      return foto.naturalWidth === 0 && text.width > 0 && getComputedStyle(foto).backgroundColor === "rgba(0, 0, 0, 0)";
    }));
    assert.deepEqual(frei, [true, true], "das fehlende Porträt verdeckt die Initialen");
  } finally { await ctx.close(); }
});

test("S7 — Ergebnisse: farbige Namen, Übergabesymbol je Art, Satz zur Standardreihenfolge nur solange sie gilt", async () => {
  const { ctx, page, fehler } = await rechner();
  try {
    await strecke(page);
    for (const [id, wert] of [["weight", "4"], ["length", "30"], ["width", "20"], ["height", "15"]]) await page.fill(`#pc-${id}`, wert);
    await page.click("#pc-submit");
    await page.waitForSelector("#pc-offers .pc-offer-carrier", { timeout: 20000 });
    assert.deepEqual(await page.locator(".pc-offer-carrier").allInnerTexts(), ["UPS", "DHL Express"], "die Überschrift nennt genau den Namen");
    assert.deepEqual(await page.$$eval(".pc-offer-carrier .ce-anbieter", (e) => e.map((x) => x.dataset.anbieter)), ["ups", "dhl"]);
    assert.deepEqual(await page.$$eval(".pc-chip .ce-anbieter", (e) => e.map((x) => x.dataset.anbieter)), ["dhl", "ups"]);
    const farben = await page.$$eval(".pc-offer-carrier .ce-anbieter", (e) => e.map((x) => getComputedStyle(x).color));
    assert.equal(new Set(farben).size, 2, "beide Namen tragen dieselbe Farbe");
    assert.deepEqual(await page.$$eval(".pc-offer-tag", (e) => e.map((x) => [x.textContent.trim(), x.querySelector("svg.rs").getAttribute("class"), x.querySelector("svg.rs").getAttribute("width")])),
      [["Abholung", "rs rs--abholung", "20"], ["Abgabe im Paketshop", "rs rs--paketshop", "20"]]);
    await page.waitForSelector("#pc-compare", { timeout: 10000 });
    assert.equal(await page.locator(".pc-compare-leistung .ce-anbieter").first().innerText(), "UPS");
    assert.match(norm(await page.locator(".pc-compare-leistung").first().innerText()), /^UPS Standard, Abholung /);
    assert.equal(await page.locator("#pc-results-section img").count(), 0, "keine Logos");

    assert.equal(norm(await page.locator("#pc-sort-hinweis").innerText()), SORT_DEFAULT_NOTE);
    await page.selectOption("#pc-sort", "cheapest");
    assert.equal(await page.locator("#pc-sort-hinweis").count(), 0);
    // Der gemeinsame Schalter hält auch die Laufzeitpunkte an.
    await page.locator("#pc-bewegung button").click();
    assert.equal(await page.$eval(".pc-offer-achse", (e) => getComputedStyle(e, "::before").animationName), "none");
    assert.equal(await page.locator("#pc-puls").isVisible(), false);
    assert.deepEqual(fehler, []);
  } finally { await ctx.close(); }
});

test("S8 — das statische Formularskelett ist so hoch wie das Formular: beim Start springt nichts", async () => {
  // Am Produktionsbuild misst das publicCalculatorBuild.test.mjs (B5); hier steht der Einstieg still und lädt nur die
  // Gestaltung, damit ein Unterschied schon im Entwicklungsserver auffällt.
  for (const [width, height] of [[1440, 900], [1366, 768], [834, 1112], [768, 1024], [390, 844], [360, 800], [320, 690]]) {
    const hoehen = {};
    for (const ohneInsel of [true, false]) {
      const ctx = await browser.newContext({ viewport: { width, height }, locale: "de-DE", timezoneId: "Europe/Berlin" });
      try {
        await ohneDemoHinweis(ctx);
        await ctx.route(`${API}/**`, (route) => route.fulfill({ status: 200, contentType: "application/json",
          body: JSON.stringify(route.request().url().endsWith("/prepare") ? { available: true } : { countries: EU27, destinationCountries: EU27, originCountries: ["DE"] }) }));
        if (ohneInsel) {
          await ctx.route("**/public-calculator/main.jsx*", (route) => {
            const css = new URL(route.request().url()).pathname.replace("/public-calculator/main.jsx", "/styles/public-calculator.css");
            return route.fulfill({ status: 200, contentType: "text/javascript",
              body: `import ${JSON.stringify(css)}; document.documentElement.dataset.nurGestaltung = "1";` });
          });
        }
        const page = await ctx.newPage();
        await page.goto(`${BASE}/`, { waitUntil: "load" });
        await page.waitForSelector(ohneInsel ? "html[data-nur-gestaltung]" : "#pc-submit", { timeout: 30000, state: "attached" });
        await page.evaluate(() => document.fonts.ready);
        await kurz(200);
        hoehen[ohneInsel ? "skelett" : "formular"] = await page.$eval("#pc-calculator", (e) => e.getBoundingClientRect().height);
        assert.equal(await page.locator(".pc-form--skeleton").count(), ohneInsel ? 1 : 0, `${width}px: Skelett`);
      } finally { await ctx.close(); }
    }
    assert.ok(Math.abs(hoehen.skelett - hoehen.formular) <= 2, `${width}px: Skelett ${hoehen.skelett} px, Formular ${hoehen.formular} px`);
  }
});

// Telefon im Querformat und Browserzoom 200 %: Der Zoom halbiert die nutzbare Breite und Höhe in CSS-Pixeln.
const NIEDRIG = [["Querformat", 844, 390], ["Querformat", 667, 375], ["200 % Zoom", 720, 450], ["200 % Zoom", 683, 384]];

test("S9 — Querformat und 200 % Zoom: jede Eingabe ist mit der Tastatur sichtbar erreichbar, kein Querscrollen bis ins Ergebnis", async () => {
  for (const [art, width, height] of NIEDRIG) {
    const ort = `${art} ${width}x${height}`;
    const { ctx, page, fehler } = await rechner({ width, height, reducedMotion: "reduce" });
    try {
      const quer = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(await quer() <= 0, `${ort}: Querscrollen`);
      await page.focus("#pc-from-zip");
      const besucht = new Set();
      for (let i = 0; i < 40 && !besucht.has("pc-submit"); i += 1) {
        const m = await page.evaluate(() => {
          const el = document.activeElement, r = el.getBoundingClientRect();
          const oben = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { id: el.id, name: el.id || el.getAttribute("aria-label") || el.textContent.trim().slice(0, 40),
            imBild: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, frei: !!oben && el.contains(oben) };
        });
        assert.ok(m.imBild && m.frei, `${ort}: „${m.name}“ ist mit Fokus nicht ganz sichtbar oder verdeckt`);
        besucht.add(m.id);
        await page.keyboard.press("Tab");
      }
      for (const id of ["pc-from-zip", "pc-to-zip", "pc-weight", "pc-length", "pc-width", "pc-height", "pc-submit"]) assert.ok(besucht.has(id), `${ort}: ${id} fehlt im Tastaturweg`);
      await strecke(page);
      for (const [id, wert] of [["weight", "2"], ["length", "30"], ["width", "20"], ["height", "10"]]) await page.fill(`#pc-${id}`, wert);
      await page.focus("#pc-submit");
      await page.keyboard.press("Enter");
      await page.waitForSelector("#pc-offers .pc-offer", { timeout: 20000 });
      assert.ok(await quer() <= 0, `${ort}: Querscrollen im Ergebnis`);
      assert.deepEqual(fehler, []);
    } finally { await ctx.close(); }
  }
});
