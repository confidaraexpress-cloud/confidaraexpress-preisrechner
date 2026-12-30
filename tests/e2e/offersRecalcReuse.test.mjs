// E2E: unveränderte Preisberechnung wird wiederverwendet — echter Dev-Server.
//
// Ausgangslage (Produktions-HAR vom 25.08.2026): EIN Klick auf „Angebote
// vergleichen" kostet 2176,9 ms, davon 2049,7 ms reines Warten auf die
// Serverantwort. Wer denselben Klick bei unveränderten Eingaben wiederholte,
// zahlte diese Zeit ein zweites Mal — und erzeugte serverseitig ein zweites
// JUMiNGO-Shipment, obwohl das Ergebnis bereits auf dem Schirm stand.
//
// Diese Suite misst das, was eine Quelltextprüfung nicht erreichen kann: die
// TATSÄCHLICHE Zahl abgesetzter /calculate-price-Requests über eine Folge von
// Nutzeraktionen hinweg. Der Zähler ist die eigentliche Zusicherung.
//
// Gemocktes Backend — niemals eine echte Preisberechnung, niemals eine Buchung.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";
import { fuelleVersandformular, STANDARD_ABSENDER, STANDARD_EMPFAENGER } from "./helpers/newShipmentForm.mjs";
import { TARIFE_41, VERSANDZEITPUNKT, LIEFERFRIST_TAG }
  from "../../src/utils/offersFilterFixture.mjs";

const PORT = 5344, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const USER = {
  id: 1, email: "max@example.com", company_name: "Muster GmbH", name: "Max Mustermann",
  role: "customer", status: "approved", country: "DE", zip: "97421", customer_number: "CE-K-10030",
};

const TARIFE = TARIFE_41.map((t, i) => ({
  ...t,
  shipper_tariff_id: t.id,
  publicCarrierId: "ups",
  publicCarrierName: "Carrier " + (i + 1),
  publicServiceName: t.shippingMode === "express" ? "Expressversand" : "Standardversand",
  currency: "EUR",
  vatAmount: Number((t.netPrice * 0.19).toFixed(2)),
  finalPrice: Number((t.netPrice * 1.19).toFixed(2)),
  transitDaysMin: 1, transitDaysMax: 1,
  trackingAvailable: true, printerRequired: true, availableForDate: true,
}));

const ABSENDER = { zip: "97421", city: "Schweinfurt", street: "Musterweg 1" };

let server, browser;

// Zählt JEDEN abgesetzten /calculate-price-Request. Jede Antwort trägt eine
// eigene ceShipmentId, damit ein wiederverwendetes Ergebnis von einem neu
// berechneten unterscheidbar bleibt.
// `antwort(n)` ergänzt oder ersetzt Felder der n-ten Antwort.
function setupRoutes(page, zaehler, antwort = null) {
  return (async () => {
    // Browserzeit auf den Messzeitpunkt der Fixture fixieren. Ohne das hängt der
    // Lieferdatum-Kalender am REALEN Kalendermonat, und der Tag, den diese Suite
    // anklickt, existiert nur in Monaten mit 31 Tagen (Begründung samt Vorfall in
    // `offersFilterFixture.mjs`). Der Aufruf steht ganz oben in dieser Funktion,
    // durch die JEDE navigierende Seite dieser Datei läuft — damit vor jeder
    // Navigation und vor der Routenregistrierung.
    await page.clock.setFixedTime(new Date(VERSANDZEITPUNKT));
    await page.route("**/api.confidaraexpress.de/**", async (route) => {
      const p = new URL(route.request().url()).pathname;
      const json = (b) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(b) });
      if (p.endsWith("/kundenbereich")) return json({ user: USER });
      if (p.endsWith("/kunde/shipments")) return json({ shipments: [] });
      if (p.endsWith("/kunde/invoices")) return json({ invoices: [], summary: null });
      if (p.includes("/kunde/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
      if (p.includes("/api/kunde/form-drafts")) return json({ drafts: [], nextCursor: null });
      if (p.includes("/api/kunde/drafts")) return json({ items: [], nextCursor: null });
      if (p.includes("/api/kunde/addresses")) return json({ addresses: [], pagination: { total: 0 } });
      if (p.includes("/api/legal/booking-context")) return json({ enabled: false });
      if (p.includes("/api/jumingo/calculate-price")) {
        zaehler.n += 1;
        zaehler.letzte = route.request().postDataJSON();
        return json({
          ceShipmentId: 4700 + zaehler.n, tariffs: TARIFE,
          availableShippingModes: ["express", "standard"],
          publicCarriers: [{ id: "ups", name: "UPS" }],
          customsRequired: false, fromCountryCode: "DE", toCountryCode: "DE", exportDeclaration: null,
          ...(antwort ? antwort(zaehler.n) : null),
        });
      }
      return json({});
    });
    await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  })();
}

const cta = (page) => page.locator(".offers-calc-cta button").first();
const anzahlKarten = (page) => page.locator(".offer-card").count();
const ueberschrift = (page) => page.locator(".offers-result-count").textContent();

async function ersteBerechnung(page) {
  await page.goto(`${BASE}/dashboard?page=new`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".offers-form-section", { timeout: 20000 });
  await fuelleVersandformular(page, { absender: { ...STANDARD_ABSENDER, ...ABSENDER } });
  await cta(page).click();
  await page.waitForSelector(".offer-card", { timeout: 20000 });
}

// Nach einem Klick genug Zeit lassen, dass ein Request tatsächlich abgesetzt
// WÜRDE — sonst bewiese ein unveränderter Zähler nur, dass zu früh gemessen wurde.
async function klickUndAbwarten(page) {
  await cta(page).click();
  await page.waitForTimeout(1200);
}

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
  if (server) {
    // Die Prozessgruppe, nicht nur das Kind: npx startet `sh -c vite`, das
    // seinerseits node startet.
    stopDevServer(server, "SIGKILL");
  }
});

test("P1 — unveränderte Eingaben: der zweite Klick erzeugt KEINEN neuen Request", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  const z = { n: 0 };
  await setupRoutes(page, z);
  await ersteBerechnung(page);
  assert.equal(z.n, 1, "die erste Berechnung muss genau einen Request absetzen");
  assert.equal(await anzahlKarten(page), 41);

  await klickUndAbwarten(page);
  assert.equal(z.n, 1, "der wiederholte Klick hat erneut gerechnet");
  // Und die Angebote bleiben unverändert stehen — kein Flackern, kein Leerlauf.
  assert.equal(await anzahlKarten(page), 41, "die vorhandenen Angebote wurden verworfen");
  assert.equal(await page.locator(".offers-loading").count(), 0, "es lief ein Ladezustand ohne Request");
  await page.close();
});

test("P2 — preisrelevante Änderung (Gewicht): der Zähler steigt um exakt 1", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  const z = { n: 0 };
  await setupRoutes(page, z);
  await ersteBerechnung(page);
  assert.equal(z.n, 1);

  await page.fill("#ns-weight", "7");
  // Ein preisrelevantes Feld verwirft die Angebote sofort (invalidateResults).
  await page.waitForFunction(() => document.querySelectorAll(".offer-card").length === 0, null, { timeout: 10000 });
  await cta(page).click();
  await page.waitForSelector(".offer-card", { timeout: 20000 });
  assert.equal(z.n, 2, "die geänderte Sendung wurde nicht neu berechnet");
  await page.close();
});

test("P3 — reine Anzeigefilter lösen KEINE Preisberechnung aus", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  const z = { n: 0 };
  await setupRoutes(page, z);
  await ersteBerechnung(page);
  const nachErster = z.n;

  // Späteste Lieferzeit über den Chip setzen …
  await page.locator(".offers-filter-chip", { hasText: "Lieferung" }).click();
  await page.waitForSelector(".offers-delivery-dropdown", { timeout: 10000 });
  await page.locator(".offers-delivery-dropdown .dc-day", { hasText: new RegExp(`^${LIEFERFRIST_TAG}$`) }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".offer-card").length === 21, null, { timeout: 10000 });
  assert.equal(z.n, nachErster, "der Lieferzeitfilter hat eine Preisberechnung ausgelöst");

  // … und wieder zurücksetzen.
  await page.locator(".offers-filter-reset-btn").click();
  await page.waitForFunction(() => document.querySelectorAll(".offer-card").length === 41, null, { timeout: 10000 });
  assert.equal(z.n, nachErster, "das Zurücksetzen hat eine Preisberechnung ausgelöst");

  // Und danach gilt der Vorgang weiterhin als berechnet: kein Nachzügler-Request.
  await klickUndAbwarten(page);
  assert.equal(z.n, nachErster, "nach reinem Filtern wurde doch neu gerechnet");
  await page.close();
});

test("P4 — Doppelklick erzeugt genau EINEN Request", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  const z = { n: 0 };
  await setupRoutes(page, z);
  await page.goto(`${BASE}/dashboard?page=new`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".offers-form-section", { timeout: 20000 });
  await fuelleVersandformular(page, { absender: { ...STANDARD_ABSENDER, ...ABSENDER } });

  // Zwei Klicks im selben Tick — beide Closures sehen denselben (alten) State.
  await cta(page).click({ clickCount: 2, delay: 10 });
  await page.waitForSelector(".offer-card", { timeout: 20000 });
  await page.waitForTimeout(1200);
  assert.equal(z.n, 1, "ein Doppelklick hat zwei Provideraufrufe erzeugt");
  await page.close();
});

test("P5 — die Überschrift nennt nur die sichtbare Zahl", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  await setupRoutes(page, { n: 0 });
  await ersteBerechnung(page);
  assert.match((await ueberschrift(page)).trim(), /^41 Angebote$/);

  await page.locator(".offers-filter-chip", { hasText: "Lieferung" }).click();
  await page.waitForSelector(".offers-delivery-dropdown", { timeout: 10000 });
  await page.locator(".offers-delivery-dropdown .dc-day", { hasText: new RegExp(`^${LIEFERFRIST_TAG}$`) }).first().click();
  await page.waitForFunction(() => document.querySelectorAll(".offer-card").length === 21, null, { timeout: 10000 });

  const t = (await ueberschrift(page)).trim();
  assert.match(t, /^21 Angebote$/);
  assert.ok(!/von 41/.test(t) && !/angezeigt/.test(t) && !/gefunden/.test(t), `alte Formulierung: ${t}`);
  // Der Filter bleibt über Chip und Zurücksetzen sichtbar.
  assert.match((await page.locator(".offers-filter-chip", { hasText: "Lieferung" }).textContent()).trim(), /^Lieferung bis 31\.08\.2026$/);
  assert.equal(await page.locator(".offers-filter-reset-btn").count(), 1);
  await page.close();
});

test("P6 — der Versandkostenrechner verhält sich identisch", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
  const z = { n: 0 };
  await setupRoutes(page, z);
  await page.goto(`${BASE}/calculator`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#calc-to-zip", { timeout: 20000 });
  await page.fill("#calc-from-zip", "97421");
  await page.fill("#calc-to-zip", "63743");
  // Ort beider Seiten ist Pflicht (siehe „Ort ist Pflicht"); das Testkonto
  // dieser Datei trägt keinen Ort im Profil.
  await page.fill("#calc-from-city", "Schweinfurt");
  await page.fill("#calc-to-city", "Aschaffenburg");
  await page.fill("#calc-weight", "3");
  await page.fill("#calc-packageCount", "1");
  await page.fill("#calc-length", "10");
  await page.fill("#calc-width", "10");
  await page.fill("#calc-height", "10");
  const rechnerCta = page.getByRole("button", { name: /Angebote vergleichen/i }).first();
  await rechnerCta.click();
  await page.waitForSelector(".offer-card", { timeout: 20000 });
  assert.equal(z.n, 1);
  assert.match((await ueberschrift(page)).trim(), /^41 Angebote$/);

  await rechnerCta.click();
  await page.waitForTimeout(1200);
  assert.equal(z.n, 1, "der Rechner hat bei unveränderten Eingaben neu gerechnet");
  assert.equal(await anzahlKarten(page), 41);

  await page.fill("#calc-weight", "9");
  await page.waitForFunction(() => document.querySelectorAll(".offer-card").length === 0, null, { timeout: 10000 });
  await rechnerCta.click();
  await page.waitForSelector(".offer-card", { timeout: 20000 });
  assert.equal(z.n, 2, "die geänderte Sendung wurde nicht neu berechnet");
  await page.close();
});

// ── Wann die vorhandenen Angebote NICHT stehen bleiben ──────────────────────────────────────────
async function ersteBerechnungRechner(page) {
  await page.goto(`${BASE}/calculator`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#calc-to-zip", { timeout: 20000 });
  for (const [feld, wert] of [["from-zip", "97421"], ["to-zip", "63743"], ["from-city", "Schweinfurt"], ["to-city", "Aschaffenburg"],
    ["weight", "3"], ["packageCount", "1"], ["length", "10"], ["width", "10"], ["height", "10"]]) await page.fill(`#calc-${feld}`, wert);
  await cta(page).click();
  await page.waitForSelector(".offer-card", { timeout: 20000 });
}
const SEITEN = [["Neue Sendung", ersteBerechnung], ["Versandkostenrechner", ersteBerechnungRechner]];

for (const [name, ersteRechnung] of SEITEN) {
  test(`P7 — ${name}: Teilantwort und abgelaufene Liste rechnen beim nächsten Klick genau einmal neu, nie von selbst`, async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
    const z = { n: 0 };
    const bis = (iso) => TARIFE.map((t) => ({ ...t, refreshRequiredAt: iso }));
    await setupRoutes(page, z, (n) => ({ quotedAt: n < 3 ? "2026-08-28T10:00:00.000Z" : "2026-08-28T13:00:00.000Z",
      tariffs: bis(n < 3 ? "2026-08-28T12:00:00.000Z" : "2026-08-28T22:00:00.000Z"), ...(n === 1 ? { sourceCoverage: "partial" } : null) }));
    await ersteRechnung(page);
    await page.waitForSelector(".offers-coverage-notice", { timeout: 5000 });
    assert.equal(z.n, 1);
    await klickUndAbwarten(page);
    assert.equal(z.n, 2, "nach einer Teilantwort bleibt die unvollständige Liste stehen");
    assert.equal(await page.locator(".offers-coverage-notice").count(), 0);
    await klickUndAbwarten(page);
    assert.equal(z.n, 2, "eine vollständige, gültige Liste wurde neu berechnet");

    await page.clock.setFixedTime(new Date("2026-08-28T15:00:00+02:00"));
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.waitForTimeout(400);
    assert.equal(z.n, 2, "der Ablauf hat von selbst neu gerechnet");
    await klickUndAbwarten(page);
    assert.equal(z.n, 3, "eine abgelaufene Liste bleibt stehen");
    await klickUndAbwarten(page);
    assert.equal(z.n, 3);
    await page.close();
  });

  test(`P8 — ${name}: ein inzwischen vergangenes Versanddatum steht am Datumsfeld, ohne Anfrage; ein neues Datum rechnet`, async () => {
    // Der Tageswechsel ist einer der Berliner Geschäftszeit; der Prüfrechner kann in einer anderen Zeitzone stehen.
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 }, timezoneId: "Europe/Berlin" });
    const z = { n: 0 };
    await setupRoutes(page, z);
    await ersteRechnung(page);
    assert.equal(z.letzte.shippingDate, "2026-08-28");
    await page.clock.setFixedTime(new Date("2026-08-29T00:05:00+02:00"));
    await klickUndAbwarten(page);
    assert.equal(z.n, 1, "mit einem vergangenen Versanddatum ging eine Anfrage hinaus");
    assert.equal(await anzahlKarten(page), 0, "die Angebote von gestern stehen noch da");
    const datum = page.locator('[data-field="shippingDate"]');
    assert.equal(await datum.getAttribute("aria-invalid"), "true");
    assert.equal(await page.locator(`#${await datum.getAttribute("aria-describedby")}`).innerText(),
      "Dieser Tag liegt in der Vergangenheit. Bitte wählen Sie ein neues Versanddatum.");
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-field")), "shippingDate", "das Datumsfeld bekommt den Fokus nicht");

    await datum.click();
    await page.locator(".date-quick-btn", { hasText: "Heute" }).first().click();
    assert.equal(await datum.getAttribute("aria-invalid"), null, "der Fehler bleibt nach der Wahl stehen");
    await cta(page).click();
    await page.waitForSelector(".offer-card", { timeout: 20000 });
    assert.equal(z.n, 2);
    assert.equal(z.letzte.shippingDate, "2026-08-29");
    await page.close();
  });
}

test("P8b — ein Gerät in einer anderen Zeitzone sperrt den laufenden Berliner Geschäftstag nicht", async () => {
  for (const [name, ersteRechnung] of SEITEN) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 }, timezoneId: "Asia/Tokyo" });
    const z = { n: 0 };
    await setupRoutes(page, z);
    await ersteRechnung(page);
    assert.equal(z.letzte.shippingDate, "2026-08-28");
    await page.clock.setFixedTime(new Date("2026-08-28T20:00:00+02:00"));   // in Tokio bereits der 29.
    await klickUndAbwarten(page);
    assert.equal(await page.locator('[data-field="shippingDate"]').getAttribute("aria-invalid"), null, `${name}: heute gilt als vergangen`);
    assert.ok(await anzahlKarten(page) > 0, `${name}: die Angebote sind weg`);
    await page.close();
  }
});

test("P9 — Serverfehler am Versanddatum: am Datumsfeld, bis ein neues Datum gewählt ist", async () => {
  for (const [name, ersteRechnung] of SEITEN) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
    const z = { n: 0 };
    await setupRoutes(page, z);
    await ersteRechnung(page);
    await page.route("**/api/jumingo/calculate-price**", (route) => route.fulfill({ status: 400, contentType: "application/json",
      body: JSON.stringify({ error: "Versanddatum darf nicht in der Vergangenheit liegen.", code: "SHIPPING_DATE_IN_PAST", field: "shippingDate" }) }));
    const datum = page.locator('[data-field="shippingDate"]');
    await datum.click();
    await page.locator(".date-quick-btn", { hasText: "Morgen" }).first().click();
    await cta(page).click();
    await page.waitForFunction(() => document.querySelector('[data-field="shippingDate"]')?.getAttribute("aria-invalid") === "true", null, { timeout: 10000 });
    await datum.click();
    await page.locator(".date-quick-btn", { hasText: "Übermorgen" }).first().click();
    assert.equal(await datum.getAttribute("aria-invalid"), null, name);
    await page.close();
  }
});

// ── Stuttgart → Berlin, 30 × 20 × 10 cm, 2 kg auf 12 kg und zurück ─────────────────────────────
// Ein Preis gilt nur für die Angaben, mit denen er berechnet wurde. Wer sie ändert, sieht nichts Altes mehr — auch
// nicht, wenn er zu denselben Angaben zurückkehrt: Zwischen den beiden Ständen kann sich der Preis geändert haben.
const ROUTE = {
  "Neue Sendung": {
    gewicht: "#ns-weight",
    async fuelle(page) {
      await page.goto(`${BASE}/dashboard?page=new`, { waitUntil: "domcontentloaded" });
      await fuelleVersandformular(page, {
        absender: { ...STANDARD_ABSENDER, street: "Königstraße 1", zip: "70173", city: "Stuttgart" },
        empfaenger: { ...STANDARD_EMPFAENGER, street: "Invalidenstraße 1", zip: "10115", city: "Berlin" },
        paket: { packageCount: "1", weight: "2", length: "30", width: "20", height: "10" },
      });
    },
  },
  Versandkostenrechner: {
    gewicht: "#calc-weight",
    async fuelle(page) {
      await page.goto(`${BASE}/calculator`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("#calc-to-zip", { timeout: 20000 });
      for (const [feld, wert] of [["from-zip", "70173"], ["to-zip", "10115"], ["from-city", "Stuttgart"], ["to-city", "Berlin"],
        ["weight", "2"], ["packageCount", "1"], ["length", "30"], ["width", "20"], ["height", "10"]]) await page.fill(`#calc-${feld}`, wert);
    },
  },
};
const keineAngebote = (page) => page.waitForFunction(() => document.querySelectorAll(".offer-card, .offers-result-count").length === 0, null, { timeout: 10000 });

for (const [name, { gewicht, fuelle }] of Object.entries(ROUTE)) {
  test(`P10 — ${name}: 2 kg, 12 kg und wieder 2 kg — kein altes Angebot, erst der Klick rechnet neu`, async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
    const z = { n: 0 };
    await setupRoutes(page, z);
    await fuelle(page);
    await cta(page).click();
    await page.waitForSelector(".offer-card", { timeout: 20000 });
    assert.deepEqual([z.n, Number(z.letzte.weight)], [1, 2]);

    if (name === "Neue Sendung") {
      // Ein gewähltes Angebot liegt bereits auf der Buchungsseite.
      await page.locator(".offer-card button.offer-cta-btn").first().click();
      await page.waitForSelector(".booking-wrap", { timeout: 20000 });
      await page.goBack();
      await page.waitForSelector(".offer-card", { timeout: 20000 });
    }
    await page.fill(gewicht, "12");
    await keineAngebote(page);
    await page.fill(gewicht, "2");
    await page.waitForTimeout(800);
    assert.equal(await anzahlKarten(page), 0, "mit den ersten Angaben kehren die ersten Angebote zurück");
    assert.equal(z.n, 1, "eine Eingabe hat von selbst gerechnet");

    if (name === "Neue Sendung") {
      // Auch „Vorwärts“ führt nicht mehr zum verworfenen Angebot.
      await page.goForward();
      await page.getByText("Kein Angebot ausgewählt").waitFor({ timeout: 10000 });
      await page.getByText("Die Angaben zur Sendung wurden geändert. Bitte vergleichen Sie die Angebote neu.").waitFor();
      assert.equal(await page.getByRole("button", { name: /Weiter: Buchung|Kostenpflichtig buchen/ }).count(), 0);
      await page.getByRole("button", { name: "Zu den Angaben" }).click();
      await page.waitForSelector(gewicht, { timeout: 20000 });
      assert.equal(await anzahlKarten(page), 0);
      assert.equal(await page.inputValue(gewicht), "2");
    }
    await cta(page).click();
    await page.waitForSelector(".offer-card", { timeout: 20000 });
    assert.deepEqual([z.n, Number(z.letzte.weight)], [2, 2]);
    await page.close();
  });

  test(`P11 — ${name}: Angaben wechseln während der Berechnung — weder die späte Antwort noch ein später Fehler erscheint`, async () => {
    // Die Seite ist während der Berechnung gesperrt. Browser und Hilfsprogramme können Felder trotzdem füllen; dann
    // gehört die Antwort zu Angaben, die nicht mehr dastehen.
    for (const art of ["Antwort", "Fehler", "Abbruch"]) {
      const page = await browser.newPage({ viewport: { width: 1440, height: 1200 } });
      const z = { n: 0 };
      await setupRoutes(page, z);
      await fuelle(page);
      let erste = true, freigeben;
      const gewechselt = new Promise((r) => { freigeben = r; });
      await page.route("**/api/jumingo/calculate-price**", async (route) => {
        if (!erste) return route.fallback();
        erste = false;
        await gewechselt;
        if (art === "Antwort") return route.fallback();
        if (art === "Abbruch") return route.abort("connectionreset");
        return route.fulfill({ status: 504, contentType: "application/json", body: JSON.stringify({ error: "Zeitüberschreitung" }) });
      });
      await cta(page).click();
      await page.waitForSelector(".calc-page-wrap[inert]", { timeout: 10000 });
      await page.locator(gewicht).evaluate((el) => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, "12");
        el.dispatchEvent(new Event("input", { bubbles: true }));
      });
      freigeben();
      await page.waitForSelector(".calc-page-wrap:not([inert])", { timeout: 10000 });
      await page.waitForTimeout(300);
      assert.equal(await page.inputValue(gewicht), "12");
      assert.equal(await anzahlKarten(page), 0, `${art}: Angebote für 2 kg stehen bei 12 kg`);
      assert.equal(await page.getByText(/Zeitüberschreitung|konnte nicht|nicht erreichbar|fehlgeschlagen/i).filter({ visible: true }).count(), 0, `${art}: eine fremde Fehlermeldung steht da`);
      const vorher = z.n;
      await cta(page).click();
      await page.waitForSelector(".offer-card", { timeout: 20000 });
      assert.deepEqual([z.n - vorher, Number(z.letzte.weight)], [1, 12], art);
      await page.close();
    }
  });
}
