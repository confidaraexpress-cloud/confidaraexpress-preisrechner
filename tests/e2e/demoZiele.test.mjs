// E2E: die neun Einstiege der öffentlichen Kundendemo (/demo?ziel=…) im echten Browser. Die Demo braucht kein Backend;
// jede Anfrage, die die Seite verlässt, lässt den Test scheitern. Keine Buchung, keine E-Mail.
//
//   Z1  Jedes Ziel über die Karten: Klick, Neuladen, Zurück, Tastatur und Direktaufruf im frischen Tab — vorbereiteter
//       Bereich sichtbar und in der Navigation markiert, kein Zielparameter in der Adresse, kein Logo.
//   Z2  In jedem Ziel funktioniert eine gefahrlose Funktion.
//   Z3  Beispielbuchung bis zur simulierten Bestätigung, auch nach Neuladen zum gezeigten Preis; ein Angebot, das es nicht
//       mehr gibt, wird mit Rückweg abgelehnt.
//   Z4  Unbekannte, leere, doppelte und manipulierte Werte führen ohne Echo auf die Übersicht; ?page= nur mit Bereichen.
//   Z5  Die gewollten Ausgänge: Abmelden, Registrierung, Preisrechner und eine Rechtsseite.
//   Z6  Keine Anfrage verlässt die Demo, das echte Token und der übrige Speicher bleiben unverändert.
//   Z7  Fünf Breiten: kein Querscrollen, die Demo-Leiste ist einzeilig und verdeckt am Seitenende nichts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { DEMO_ZIEL_KARTEN } from "../../src/demo/demoZiele.mjs";

const PORT = 5851, BASIS = `http://127.0.0.1:${PORT}`;
const kurz = (ms) => new Promise((r) => setTimeout(r, ms));
const FRIST = { timeout: 30000 };

let server, browser;
test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "ignore", ...DEV_SERVER_SPAWN });
  const frist = Date.now() + 120000;
  for (;;) {
    try { if ((await fetch(`${BASIS}/`)).ok) break; } catch { /* noch nicht da */ }
    if (Date.now() > frist) throw new Error("Vite-Dev-Server nicht gestartet");
    await kurz(250);
  }
  const wurzel = process.env.PLAYWRIGHT_BROWSERS_PATH;
  const eigener = wurzel && existsSync(path.join(wurzel, "chromium")) ? path.join(wurzel, "chromium") : undefined;
  browser = await chromium.launch({ executablePath: eigener });
});
test.after(async () => {
  try { await browser?.close(); } catch { /* egal */ }
  if (server) stopDevServer(server, "SIGKILL");
});

// Stellvertreter der Rechnerseite: dieselben neun Karten als echte Links auf derselben Domain.
const KARTENSEITE = `<!doctype html><meta charset="utf-8"><title>Karten</title><h1>Karten</h1>${
  DEMO_ZIEL_KARTEN.map((k) => `<a id="${k.kennung}" href="/demo?ziel=${k.kennung}">${k.titel}</a>`).join(" ")}`;

/** Ein Browser mit echter Sitzung. Jede Anfrage an eine andere Herkunft oder an einen Serverpfad wird gezählt und abgelehnt. */
async function besucher(viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 600, isMobile: viewport.width < 600, locale: "de-DE", timezoneId: "Europe/Berlin" });
  await ctx.addInitScript(() => {
    if (localStorage.getItem("e2e-vorbelegt")) return;
    localStorage.setItem("ce_token", "ECHTES-TOKEN");
    localStorage.setItem("e2e-vorbelegt", "1");
  });
  const nachDraussen = [], logos = [], fehler = [];
  await ctx.route("**/*", (route) => {
    const anfrage = route.request();
    const ziel = new URL(anfrage.url());
    if (/^(data|blob):$/.test(ziel.protocol)) return route.continue();
    if (ziel.origin === BASIS && ziel.pathname === "/karten") return route.fulfill({ status: 200, contentType: "text/html", body: KARTENSEITE });
    if (anfrage.resourceType() === "image" && /\/carriers\//.test(ziel.pathname)) logos.push(ziel.pathname);
    const fremd = ziel.origin !== BASIS || (/^\/(api|kunde|kundenbereich|login|register|auth)(\/|$)/.test(ziel.pathname) && ["fetch", "xhr"].includes(anfrage.resourceType()));
    if (!fremd) return route.continue();
    let seite = "";
    try { seite = new URL(anfrage.frame().url()).pathname; } catch { /* ohne Rahmen */ }
    if (/^\/demo(\/|$)/.test(seite)) nachDraussen.push(`${anfrage.method()} ${ziel.origin}${ziel.pathname}`);
    return route.abort();
  });
  const tab = async () => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => fehler.push(String(e)));
    return page;
  };
  return { ctx, tab, nachDraussen, logos, fehler };
}

const ueberschrift = (page, text) => page.waitForFunction((t) => [...document.querySelectorAll("h1")].some((h) => h.textContent.trim() === t), text, FRIST);
const zeilen = (page, auswahl) => page.locator(`${auswahl}:visible`);

// Je Ziel: Adresse, sichtbarer vorbereiteter Zustand, markierter Bereich der Navigation und eine gefahrlose Funktion.
const ZIELE = {
  tarifvergleich: {
    pfad: "/demo/calculator", navi: /Versandkostenrechner|Versand/,
    async bereit(page) {
      await page.waitForSelector(".offer-card", FRIST);
      assert.ok(await page.locator(".offer-card").count() >= 3, "mindestens drei vergleichbare Tarife");
      const werte = await page.$$eval("input", (els) => els.map((e) => e.value));
      for (const wert of ["70173", "10115", "4", "30", "20", "15"]) assert.ok(werte.includes(wert), `Beispielwert ${wert}`);
      assert.ok(await page.locator(".offer-card .ce-anbieter").count() >= 3, "Namen der Versanddienstleister in Farbe");
    },
    async funktion(page) {
      // Anderes Gewicht, neu vergleichen: der Preis folgt.
      const preise = () => page.locator(".offer-card").allInnerTexts();
      const vorher = await preise();
      const gewicht = page.locator("input").filter({ visible: true });
      for (const feld of await gewicht.all()) if (await feld.inputValue() === "4") { await feld.fill("12"); break; }
      await page.getByRole("button", { name: /Angebote vergleichen/ }).click();
      await page.waitForFunction((alt) => {
        const karten = [...document.querySelectorAll(".offer-card")].map((k) => k.innerText);
        return karten.length >= 3 && karten.join() !== alt;
      }, vorher.join(), FRIST);
    },
  },
  buchung: {
    pfad: "/demo/booking", navi: null,
    async bereit(page) {
      await page.waitForSelector(".booking-wrap", FRIST);
      const text = await page.locator("main").innerText();
      assert.match(text, /UPS/);
      assert.match(text, /Nordhafen Technik GmbH/);
      assert.match(text, /Königstraße 10/);
      assert.doesNotMatch(text, /Kein Angebot ausgewählt|unvollständig/);
    },
    async funktion(page) {
      await page.getByRole("button", { name: /^Weiter/ }).first().click();
      await page.waitForSelector(".booking-blatt--buchung", FRIST);
    },
  },
  versanddokumente: {
    pfad: "/demo/dashboard", navi: /Sendungen/,
    async bereit(page) {
      await page.waitForSelector(".sdoc-row", FRIST);
      assert.match(await page.locator(".sdoc-drawer").innerText(), /SIM-AB26-00043[\s\S]*Versandlabel/);
    },
    async funktion(page) {
      await page.locator(".sdoc-row").first().getByRole("button", { name: /ansehen/i }).click();
      await page.waitForSelector(".pdfview-frame", FRIST);
      const pdf = await page.$eval(".pdfview-frame", async (rahmen) => (await fetch(rahmen.src)).text());
      assert.match(pdf, /^%PDF-/);
      assert.match(pdf, /SIMULATION/, "das Dokument ist als Muster gekennzeichnet");
      await page.keyboard.press("Escape");
      await page.waitForSelector(".pdfview-frame", { state: "detached" });
      assert.equal(await page.locator(".sdoc-drawer").count(), 1, "Escape schließt nur die Vorschau");
      const [datei] = await Promise.all([page.waitForEvent("download"),
        page.locator(".sdoc-row").first().getByRole("button", { name: /Herunterladen/ }).click()]);
      assert.match(datei.suggestedFilename(), /\.pdf$/);
    },
  },
  sendungsverfolgung: {
    pfad: "/demo/dashboard", navi: /Sendungsverfolgung|Versand/,
    async bereit(page) {
      await page.waitForSelector(".tracking-result", FRIST);
      assert.equal(await page.inputValue("#tracking-number-input"), "DEMO00340434161090001");
      assert.match(await page.locator(".tracking-hero-status").innerText(), /Zugestellt/);
      assert.ok(await page.locator(".track-event").count() >= 5, "vollständiger Verlauf");
      assert.equal(await page.locator(".tracking-hero-meta .ce-anbieter").innerText(), "DHL");
    },
    async funktion(page) {
      await page.locator(".tracking-schnellwahl-eintrag").first().click();
      await page.waitForFunction(() => document.querySelector(".tracking-result") && !/Zugestellt/.test(document.querySelector(".tracking-hero-status")?.textContent || "Zugestellt"), null, FRIST);
    },
  },
  rechnungen: {
    pfad: "/demo/dashboard", navi: /Rechnungen/,
    async bereit(page) {
      await ueberschrift(page, "Rechnungen");
      await page.waitForFunction(() => /SIM-RE26-00047/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
    },
    async funktion(page) {
      await page.getByRole("group", { name: "Rechnungen filtern" }).getByRole("button", { name: /^Bezahlt/ }).click();
      await page.waitForFunction(() => { const t = (document.querySelector("main")?.innerText || ""); return /SIM-RE26-00043/.test(t) && !/SIM-RE26-00047/.test(t); }, null, FRIST);
    },
  },
  adressbuch: {
    pfad: "/demo/dashboard", navi: /Adressbuch/,
    async bereit(page) {
      await ueberschrift(page, "Adressbuch");
      await page.waitForFunction(() => /Versand Stuttgart[\s\S]*Königstraße 10/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
    },
    async funktion(page) {
      await page.getByRole("tab", { name: /Empfänger/ }).click();
      await page.waitForFunction(() => /Alpen Handels GmbH[\s\S]*Nordhafen Technik GmbH/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
      await page.fill("#abk-search-input", "nordhafen");
      await page.waitForFunction(() => { const t = (document.querySelector("main")?.innerText || ""); return /Nordhafen Technik GmbH/.test(t) && !/Alpen Handels GmbH/.test(t); }, null, FRIST);
    },
  },
  bestand: {
    pfad: "/demo/dashboard", navi: /Bestand|Lager/,
    async bereit(page) {
      await ueberschrift(page, "Bestand");
      await page.waitForFunction(() => /Barcode-Scanner Pro[\s\S]*Thermoetiketten/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
    },
    async funktion(page) {
      await page.fill("#inv-stock-q", "scanner");
      await page.waitForFunction(() => { const t = (document.querySelector("main")?.innerText || ""); return /Barcode-Scanner Pro/.test(t) && !/Thermoetiketten/.test(t); }, null, FRIST);
    },
  },
  bewegungen: {
    pfad: "/demo/dashboard", navi: /Bewegungen|Lager/,
    async bereit(page) {
      await ueberschrift(page, "Bewegungen");
      await page.waitForFunction(() => /Thermoetiketten[\s\S]*Barcode-Scanner Pro/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
      assert.equal(await page.getByRole("button", { name: "Bestand einbuchen" }).count(), 1, "Eingabe von hier aus erreichbar");
    },
    async funktion(page) {
      await page.getByRole("button", { name: "Bestand einbuchen" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.locator(".inv-picker-item", { hasText: "Versandkarton" }).click();
      await dialog.locator("#inv-stock-qty").fill("7");
      await dialog.getByRole("button", { name: "Einbuchen", exact: true }).click();
      await dialog.waitFor({ state: "detached" });
      await page.waitForFunction(() => /Versandkarton[\s\S]*\b55\b/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
      // Die Buchung steht als neueste Bewegung im Verlauf.
      await page.locator(".nitem, .nsub, nav button, nav a").filter({ hasText: /^Bewegungen$/ }).first().click();
      await ueberschrift(page, "Bewegungen");
      await page.waitForFunction(() => /\+\s?7\b/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
    },
  },
  auftraege: {
    pfad: "/demo/dashboard", navi: /Aufträge|Lager/,
    async bereit(page) {
      await ueberschrift(page, "Aufträge");
      await page.waitForFunction(() => /SIM-AU26-00007[\s\S]*SIM-AU26-00006/.test((document.querySelector("main")?.innerText || "")), null, FRIST);
    },
    async funktion(page) {
      await page.fill("#inv-orders-q", "studio verde");
      await page.waitForFunction(() => { const t = (document.querySelector("main")?.innerText || ""); return /SIM-AU26-00005/.test(t) && !/SIM-AU26-00007/.test(t); }, null, FRIST);
    },
  },
};

async function pruefeZiel(page, kennung, wie) {
  const ziel = ZIELE[kennung];
  await page.waitForURL((u) => u.pathname === ziel.pfad && u.search === "", FRIST);
  await ziel.bereit(page);
  assert.equal(await page.locator("html[data-ce-demo]").count(), 1, `${kennung} (${wie}): Kennzeichnung der Demo`);
  if (ziel.navi) {
    const aktiv = await page.$$eval("[aria-current=page]", (els) => els.map((e) => e.textContent.trim()).join(" "));
    assert.match(aktiv, ziel.navi, `${kennung} (${wie}): markierter Bereich`);
  }
}

test("Z0 — jede Karte des Preisrechners wird geprüft", () => {
  assert.deepEqual(Object.keys(ZIELE).sort(), DEMO_ZIEL_KARTEN.map((k) => k.kennung).sort());
});

test("Z1 — jedes Ziel: Klick, Neuladen, Zurück, Tastatur und Direktaufruf im frischen Tab", async () => {
  const b = await besucher();
  try {
    const page = await b.tab();
    await page.goto(`${BASIS}/karten`);
    for (const { kennung } of DEMO_ZIEL_KARTEN) {
      await page.click(`#${kennung}`);
      await pruefeZiel(page, kennung, "Klick");
      await page.reload({ waitUntil: "domcontentloaded" });
      await pruefeZiel(page, kennung, "Neuladen");
      await page.goBack();
      await page.waitForURL(`${BASIS}/karten`, FRIST);
      await page.focus(`#${kennung}`);
      await page.keyboard.press("Enter");
      await pruefeZiel(page, kennung, "Tastatur");
      await page.goBack();
      await page.waitForURL(`${BASIS}/karten`, FRIST);
      const frisch = await b.tab();
      await frisch.goto(`${BASIS}/demo?ziel=${kennung}`, { waitUntil: "domcontentloaded" });
      await pruefeZiel(frisch, kennung, "Direktaufruf");
      await frisch.close();
    }
    assert.deepEqual(b.nachDraussen, []);
    assert.deepEqual(b.logos, [], "die Demo lädt keine Logos der Versanddienstleister");
    assert.deepEqual(b.fehler, []);
  } finally { await b.ctx.close(); }
});

test("Z2 — jedes Ziel: eine gefahrlose Funktion wirkt", async () => {
  const b = await besucher();
  try {
    for (const { kennung } of DEMO_ZIEL_KARTEN) {
      const page = await b.tab();
      await page.goto(`${BASIS}/demo?ziel=${kennung}`, { waitUntil: "domcontentloaded" });
      await pruefeZiel(page, kennung, "Funktion");
      await ZIELE[kennung].funktion(page);
      await page.close();
    }
    assert.deepEqual(b.nachDraussen, []);
    assert.deepEqual(b.fehler, []);
  } finally { await b.ctx.close(); }
});

const buchen = async (page) => {
  await page.getByRole("button", { name: /^Weiter/ }).first().click();
  await page.waitForSelector(".booking-blatt--buchung", FRIST);
  for (const feld of await page.locator(".booking-blatt input[type=checkbox]").all()) if (!(await feld.isChecked())) await feld.check();
  await page.getByRole("button", { name: /Kostenpflichtig buchen/ }).click();
};

test("Z3 — Beispielbuchung: nach dem Neuladen zum gezeigten Preis bis zur Bestätigung; ohne gültiges Angebot mit Rückweg", async () => {
  const b = await besucher();
  try {
    const page = await b.tab();
    await page.goto(`${BASIS}/demo?ziel=buchung`, { waitUntil: "domcontentloaded" });
    await pruefeZiel(page, "buchung", "Start");
    await page.reload({ waitUntil: "domcontentloaded" });
    await pruefeZiel(page, "buchung", "Neuladen");
    const preis = await page.evaluate(() => window.history.state.usr.tariff.finalPrice);
    await buchen(page);
    await page.waitForSelector(".booking-success-title", FRIST);
    assert.equal(await page.locator(".booking-success-title").innerText(), "Simulierte Buchung abgeschlossen");
    const beleg = (await page.locator(".booking-success-wrap").innerText()).replace(/\s/g, " ");
    assert.ok(beleg.includes(preis.toFixed(2).replace(".", ",")), `gezeigter Preis ${preis} in der Bestätigung`);
    assert.equal(await page.locator(".bsx-fakten .ce-anbieter").innerText(), "UPS");

    // Ein Verlaufseintrag ohne gültiges Angebot: keine Buchung zu einem Ersatzpreis, sondern der Weg zur Neuberechnung.
    const zweite = await b.tab();
    await zweite.goto(`${BASIS}/demo?ziel=buchung`, { waitUntil: "domcontentloaded" });
    await pruefeZiel(zweite, "buchung", "Start");
    await zweite.evaluate(() => {
      const s = window.history.state;
      window.history.replaceState({ ...s, usr: { ...s.usr, tariff: { ...s.usr.tariff, offerId: "UNBEKANNT" } } }, "");
    });
    await zweite.reload({ waitUntil: "domcontentloaded" });
    await zweite.waitForSelector(".booking-wrap", FRIST);
    await buchen(zweite);
    await zweite.waitForSelector(".booking-conflict-text", FRIST);
    assert.match(await zweite.locator(".booking-conflict-text").innerText(), /kann nicht mehr gebucht werden.*nichts beauftragt.*neu berechnen/s);
    assert.equal(await zweite.locator(".booking-success-title").count(), 0);
    await zweite.getByRole("button", { name: "Angebote neu berechnen" }).click();
    await zweite.waitForFunction(() => !location.pathname.endsWith("/booking"), null, FRIST);
    assert.match(new URL(zweite.url()).pathname, /^\/demo\/(dashboard|calculator)$/, "Weg zurück zum Preisvergleich");
    assert.deepEqual(b.nachDraussen, []);
    assert.deepEqual(b.fehler, []);
  } finally { await b.ctx.close(); }
});

test("Z4 — manipulierte Werte führen ohne Echo auf die Übersicht; ?page= übernimmt nur Bereiche", async () => {
  const b = await besucher();
  try {
    const page = await b.tab();
    let dialoge = 0;
    page.on("dialog", (d) => { dialoge += 1; d.dismiss(); });
    for (const wert of ["", "gibtesnicht-7431", "buchung&ziel=buchung", "__proto__", "constructor", "%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E", "//evil.example/x", "../../admin", "BUCHUNG"]) {
      await page.goto(`${BASIS}/demo?ziel=${wert}`, { waitUntil: "domcontentloaded" });
      await page.waitForURL(`${BASIS}/demo/dashboard`, FRIST);
      await page.waitForSelector(".ov-page", FRIST);
      const spur = await page.evaluate(() => document.documentElement.outerHTML + JSON.stringify(window.history.state) + location.href);
      assert.doesNotMatch(spur, /gibtesnicht-7431|onerror|evil\.example|__proto__/, `kein Echo von „${wert}“`);
    }
    assert.equal(dialoge, 0);
    await page.goto(`${BASIS}/demo?page=stock`, { waitUntil: "domcontentloaded" });
    await ueberschrift(page, "Bestand");
    await page.goto(`${BASIS}/demo?page=admin`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".ov-page", FRIST);
    // Die Nummer einer verlinkten Sendungsverfolgung bleibt auch nach dem Bereinigen der Adresse und dem Neuladen erhalten.
    await page.goto(`${BASIS}/demo/dashboard?page=tracking&nummer=DEMO7120034567`, { waitUntil: "domcontentloaded" });
    for (const wie of ["Aufruf", "Neuladen"]) {
      await page.waitForSelector(".tracking-result", FRIST);
      assert.equal(await page.inputValue("#tracking-number-input"), "DEMO7120034567", wie);
      if (wie === "Aufruf") await page.reload({ waitUntil: "domcontentloaded" });
    }
    assert.deepEqual(b.nachDraussen, []);
    assert.deepEqual(b.fehler, []);
  } finally { await b.ctx.close(); }
});

test("Z5 — Ausgänge: Abmelden, Registrierung, Preisrechner und Rechtsseite", async () => {
  const b = await besucher();
  try {
    const page = await b.tab();
    await page.goto(`${BASIS}/demo`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".ov-page", FRIST);
    const leiste = page.locator(".demo-leiste");
    assert.equal(await leiste.getByRole("link", { name: "Demo beenden" }).getAttribute("href"), "https://preisrechner.confidaraexpress.de/?von=demo");
    assert.match(await leiste.getByRole("link", { name: "Geschäftskonto registrieren" }).getAttribute("href"), /^\/(login|register)/);
    await page.getByRole("button", { name: /Abmelden/ }).first().click();
    await page.waitForURL(`${BASIS}/demo/login`, FRIST);
    await ueberschrift(page, "Die Demo ist beendet");
    await page.goto(`${BASIS}/demo/impressum`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(`${BASIS}/impressum`, FRIST);
    assert.equal(await page.locator("html[data-ce-demo]").count(), 0, "die Rechtsseite gehört nicht zur Demo");
    assert.deepEqual(b.nachDraussen, []);
  } finally { await b.ctx.close(); }
});

test("Z6 — echter Speicher: Token und alle übrigen Werte sind nach dem Besuch unverändert, die Seite bleibt noindex", async () => {
  const b = await besucher();
  try {
    const page = await b.tab();
    const speicher = () => page.evaluate(() => JSON.stringify([Object.entries({ ...localStorage }).sort(), Object.entries({ ...sessionStorage }).sort()]));
    await page.goto(`${BASIS}/karten`);
    const vorher = await speicher();
    assert.match(vorher, /ECHTES-TOKEN/);
    for (const kennung of ["buchung", "bewegungen", "tarifvergleich"]) {
      await page.goto(`${BASIS}/demo?ziel=${kennung}`, { waitUntil: "domcontentloaded" });
      await pruefeZiel(page, kennung, "Speicher");
      assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "demo", "die Demo sieht das echte Token nicht");
      assert.equal(await page.locator('meta[name="robots"][content="noindex"]').count(), 1);
      await ZIELE[kennung].funktion(page);
    }
    await page.goto(`${BASIS}/karten`);
    assert.equal(await speicher(), vorher);
    assert.deepEqual(b.nachDraussen, []);
  } finally { await b.ctx.close(); }
});

test("Z7 — fünf Breiten: kein Querscrollen, einzeilige Leiste, freies Seitenende, Ziele mindestens 44 px auf dem Telefon", async () => {
  for (const [breite, hoehe] of [[1440, 900], [1366, 768], [834, 1112], [390, 844], [320, 690]]) {
    const b = await besucher({ width: breite, height: hoehe });
    try {
      const page = await b.tab();
      for (const kennung of ["tarifvergleich", "sendungsverfolgung", "bewegungen"]) {
        await page.goto(`${BASIS}/demo?ziel=${kennung}`, { waitUntil: "domcontentloaded" });
        await ZIELE[kennung].bereit(page);
        // Karten zeichnen erst im Bild (content-visibility): ans Ende rücken, bis die Seite nicht mehr wächst.
        for (let hoeheVorher = 0, i = 0; i < 10; i += 1) {
          const jetzt = await page.evaluate(() => { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }); return document.documentElement.scrollHeight; });
          await kurz(150);
          if (jetzt === hoeheVorher) break;
          hoeheVorher = jetzt;
        }
        const m = await page.evaluate(() => {
          const leiste = document.querySelector(".demo-leiste").getBoundingClientRect();
          const fuss = document.querySelector(".app-footer")?.getBoundingClientRect();
          const ziele = [...document.querySelectorAll(".demo-leiste a, .demo-leiste button")].map((z) => { const r = z.getBoundingClientRect(); return Math.min(r.width, r.height); });
          return { ziele, quer: document.documentElement.scrollWidth - document.documentElement.clientWidth, hoehe: leiste.height, oben: leiste.top, fuss: fuss?.bottom ?? 0 };
        });
        const ort = `${kennung} ${breite}`;
        assert.ok(m.quer <= 0, `${ort}: horizontales Scrollen um ${m.quer}px`);
        assert.ok(m.hoehe <= 56, `${ort}: Leiste ${m.hoehe}px hoch`);
        assert.ok(m.ziele.length === 2 && (breite >= 600 || m.ziele.every((z) => z >= 43.5)), `${ort}: Ziele der Leiste ${m.ziele}`);
        assert.ok(m.fuss <= m.oben + 1, `${ort}: Seitenfuß (${m.fuss}) unter der Leiste (${m.oben})`);
        // Tastaturweg von oben: Kein Ziel bleibt unter der Leiste liegen (WCAG 2.4.11).
        if (kennung === "tarifvergleich" && (breite === 1440 || breite === 390)) {
          await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo({ top: 0, behavior: "instant" }); });
          for (let i = 0; i < 40; i += 1) {
            await page.keyboard.press("Tab");
            const f = await page.evaluate(async () => {
              const e = document.activeElement;
              if (!e || e === document.body || e.closest(".demo-leiste")) return null;
              // Die Seite scrollt weich: erst messen, wenn das Ziel sechs Bilder lang steht.
              for (let alt = NaN, ruhig = 0, n = 0; ruhig < 6 && n < 240; n += 1) {
                await new Promise(requestAnimationFrame);
                const jetzt = e.getBoundingClientRect().top;
                ruhig = jetzt === alt ? ruhig + 1 : 0;
                alt = jetzt;
              }
              const r = e.getBoundingClientRect();
              return { name: (e.getAttribute("aria-label") || e.textContent || e.id).trim().slice(0, 60), oben: r.top, leiste: document.querySelector(".demo-leiste").getBoundingClientRect().top };
            });
            assert.ok(!f || f.oben < f.leiste - 1, `${ort}: „${f?.name}“ hat den Fokus unter der Leiste (${f?.oben} ≥ ${f?.leiste})`);
          }
        }
      }
      assert.deepEqual(b.nachDraussen, []);
    } finally { await b.ctx.close(); }
  }
});

test("Z8 — die Bühne der Übersicht bewegt sich von selbst; „Bewegung anhalten“ und reduzierte Bewegung stellen sie still", async () => {
  const laufende = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running"
    && a.effect?.getTiming().iterations === Infinity && a.effect.target?.closest(".ov-carrier-zeile")).length);
  const b = await besucher();
  try {
    const page = await b.tab();
    await page.goto(`${BASIS}/demo`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".ov-carrier-zeile .ce-anbieter", FRIST);
    await page.locator(".ov-carrier-zeile").scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.getAnimations().some((a) => a.playState === "running" && a.effect?.getTiming().iterations === Infinity
      && a.effect.target?.closest(".ov-carrier-zeile")), null, FRIST);
    await page.getByRole("button", { name: "Bewegung anhalten" }).click();
    await kurz(100);
    assert.equal(await laufende(page), 0, "angehalten steht alles still");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".ov-carrier-zeile .ce-anbieter", FRIST);
    await page.locator(".ov-carrier-zeile").scrollIntoViewIfNeeded();
    await kurz(300);
    assert.equal(await laufende(page), 0, "reduzierte Bewegung");
  } finally { await b.ctx.close(); }
});

test("Z9 — Kennzahlfenster und Sendungsverfolgung nennen die Versanddienstleister in ihrer Farbe", async () => {
  const b = await besucher();
  try {
    const page = await b.tab();
    await page.goto(`${BASIS}/demo`, { waitUntil: "domcontentloaded" });
    await page.locator(".ov-kpi").first().click();
    await page.waitForSelector(".kpf .ce-anbieter", FRIST);
    assert.ok(await page.locator(".kpf .ce-anbieter").count() >= 1);
    await page.goto(`${BASIS}/demo?ziel=sendungsverfolgung`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".tracking-hero-meta .ce-anbieter", FRIST);
    assert.equal(await page.locator(".tracking-schnellwahl .ce-anbieter").count(), await page.locator(".tracking-schnellwahl-eintrag").count());
    assert.deepEqual(b.logos, []);
    assert.deepEqual(b.nachDraussen, []);
  } finally { await b.ctx.close(); }
});
