// Öffentlicher Preisrechner — Insel, Seitengerüst und Anfragevertrag.
//
//   • Einstieg: die erste Anweisung meldet den Seitenaufruf (prepare), nie abgewartet; danach die
//     gedrosselten Meldungen für Sichtbarkeit und Aktivität wie im Portal.
//   • Die Insel zieht nichts aus der Anwendung, was sie nicht braucht: kein index.css, kein Router,
//     kein Versandvorgang, kein Anmeldezustand, keine Dashboardmodule, keine Adressdienste, keine
//     Karte, kein Storage.
//   • Anfragen (ausgeführt gegen einen abgefangenen Client): prepare ohne Body und Kopfzeilen,
//     credentials "omit", keepalive; Preisabfrage mit 75 s; Länderscope ohne Cookies; die
//     Übernahmeprüfung meldet nur bei 401 ab.
//   • Seitengerüst: Reihenfolge der Abschnitte, belegte Aussagen, keine verbotenen Versprechen; der
//     Ergebnisbereich ist vor der ersten Berechnung leer, und das statische Formularskelett trägt
//     dieselben Zeilen und Felder wie die Insel (die Höhen misst tests/e2e/publicCalculator.test.mjs).
//
//   • Kundenbereich: die Vorschau trägt die Zahlen der Demo, die neun Karten führen an die Stellen aus
//     src/demo/demoZiele.mjs, die 3D-Symbole kommen beim Build aus raumsymbole.mjs.
//
// Run: node --test src/public-calculator/publicCalculatorIsland.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HIER, "..");
const WURZEL = path.join(SRC, "..");
const lies = (abs) => fs.readFileSync(abs, "utf8");
const ohneKommentare = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const MAIN = ohneKommentare(lies(path.join(HIER, "main.jsx")));
const INSEL = fs.readdirSync(HIER).filter((f) => /\.(jsx|mjs|js)$/.test(f) && !/\.test\./.test(f))
  .map((f) => [f, ohneKommentare(lies(path.join(HIER, f)))]);
const HTML = lies(path.join(WURZEL, "preisrechner", "index.html"));
const HTML_OHNE = HTML.replace(/<!--[\s\S]*?-->/g, "");
// Die Seite liegt in zwei Dateien: Kopf, Hero, Rechner und Ergebnisse, dazu alles darunter (rechner-seite.css).
const seitenCss = () => ["public-calculator.css", "rechner-seite.css"]
  .map((d) => lies(path.join(SRC, "styles", d)).replace(/\/\*[\s\S]*?\*\//g, "")).join("\n");

test("1 — die erste Anweisung des Einstiegs ist die Aufwärmmeldung, nie abgewartet, vor dem Rendern", () => {
  const koerper = MAIN.replace(/^import[^;]+;\s*$/gm, "").trim();
  assert.match(koerper, /^const ersteMeldung = preparePublicCalculator\("page"\);/,
    "vor der Aufwärmmeldung darf keine Anweisung stehen");
  assert.doesNotMatch(MAIN, /await\s+(ersteMeldung|preparePublicCalculator)/, "die Seite wartet nie auf prepare");
  assert.ok(koerper.indexOf("preparePublicCalculator(\"page\")") < koerper.indexOf("createRoot("));
  assert.ok(koerper.indexOf("preparePublicCalculator(\"page\")") < koerper.indexOf("fetchPublicLaunchScope("),
    "prepare ist die erste API-Anfrage");
  assert.match(MAIN, /createShippingWarmupSignal\(\{/);
  assert.match(MAIN, /trigger === "page" \? ersteMeldung :/, "der Seitenaufruf wird nicht doppelt gemeldet");
  assert.match(MAIN, /signal\.onPageEnter\(\);/);
  assert.match(MAIN, /"visibilitychange"/);
  assert.match(MAIN, /"pointerdown", aktivitaet, \{ capture: true, passive: true \}/);
  assert.match(MAIN, /"keydown", aktivitaet, \{ capture: true, passive: true \}/);
  assert.match(MAIN, /<ContentErrorBoundary bereich="preisrechner" wrapperClassName="pc-boundary">/);
});

test("2 — die Insel bleibt klein: nichts aus Router, Vorgang, Anmeldung, Dashboard, Adressdiensten, Karte", () => {
  const STORAGE = /localStorage|sessionStorage|indexedDB|document\.cookie/;
  const verboten = [
    /styles\/index\.css/, /react-router/, /ShippingFlowContext|useShippingFlow/, /AuthContext|useAuth/,
    /components\/dashboard\//, /pages\//, /AddressSuggestInput|addressValidation|geoapify/i, /maplibre/,
    /components\/offers\/OfferCard/, STORAGE,
    /jumingo|transglobal/i, /assets\/carriers\/jumingo/,
    // Kein Modul der Demo (auch nicht die Logo-Entscheidung des Kundenbereichs, utils/carrierLogoView.mjs).
    /from "[^"]*\/demo\/[^"]*"/, /carrierLogoView/,
  ];
  for (const [datei, src] of INSEL) {
    // Einzige Ausnahme vom Storage-Verbot: der Merker des Demo-Hinweises (Test 10).
    for (const muster of verboten) {
      if (muster === STORAGE && datei === "demoHinweis.mjs") continue;
      assert.doesNotMatch(src, muster, `${datei}: ${muster}`);
    }
  }
  const api = ohneKommentare(lies(path.join(SRC, "api", "publicCalculatorApi.js")));
  assert.doesNotMatch(api, /localStorage|jumingo|transglobal/i);
  assert.doesNotMatch(lies(path.join(SRC, "utils", "carrierMap.js")), /import [^;]+jumingo\.svg/,
    "das Logo der Einkaufsquelle gehört in keinen Carrierimport");
});

test("2a — im gesamten Importbaum der Insel liegt keine Logodatei eines Versanddienstleisters und kein Demo-Backend", () => {
  // Direkte Importe allein (Test 2) übersehen, was ein Hilfsmodul nachzieht: Die Karten zeigen keine Logos, also gehört
  // auch keine Logodatei ins öffentliche Bündel (Namen: utils/publicCarrierNames.mjs).
  const besucht = new Set(), offen = [path.join(HIER, "main.jsx")];
  while (offen.length) {
    const datei = offen.pop();
    if (besucht.has(datei)) continue;
    besucht.add(datei);
    if (!/\.(jsx?|mjs)$/.test(datei)) continue;
    for (const [, ziel] of ohneKommentare(lies(datei)).matchAll(/(?:from|import)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)) {
      const basis = path.resolve(path.dirname(datei), ziel);
      const treffer = ["", ".jsx", ".mjs", ".js", "/index.js"].map((e) => basis + e).find((x) => fs.existsSync(x) && fs.statSync(x).isFile());
      assert.ok(treffer, `${path.relative(SRC, datei)}: ${ziel} ist nicht auflösbar`);
      offen.push(treffer);
    }
  }
  const pfade = [...besucht].map((x) => path.relative(SRC, x).split(path.sep).join("/"));
  assert.ok(pfade.includes("utils/publicCarrierNames.mjs") && pfade.length > 30, `Importbaum unvollständig: ${pfade.length} Dateien`);
  assert.deepEqual(pfade.filter((x) => /^assets\/carriers\/|carrierMap\.js$|^demo\/|^pages\/|^styles\/index\.css$/.test(x)), []);
});

async function ladeApi() {
  let src = lies(path.join(SRC, "api", "publicCalculatorApi.js"));
  const ersetze = (alt, neu) => {
    assert.equal(src.split(alt).length - 1, 1, `Ladeanker fehlt oder ist mehrdeutig: ${alt}`);
    src = src.replace(alt, neu);
  };
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), "ce-public-api-"));
  fs.writeFileSync(path.join(ordner, "client.mjs"), [
    "export const aufrufe = [];",
    "export let abmeldungen = 0;",
    "export let antwortStatus = 200;",
    "export const setzeStatus = (s) => { antwortStatus = s; };",
    "export const authH = () => ({ \"Content-Type\": \"application/json\", Authorization: \"Bearer t\" });",
    "export const triggerAuthError = () => { abmeldungen += 1; };",
    "export async function apiFetch(pfad, opts = {}) { aufrufe.push({ pfad, opts }); return { status: antwortStatus, ok: antwortStatus < 300, json: async () => ({ destinationCountries: [\"DE\", \"AT\"], originCountries: [\"DE\"] }) }; }",
  ].join("\n"));
  ersetze('"./client.js"', JSON.stringify(pathToFileURL(path.join(ordner, "client.mjs")).href));
  for (const modul of ["launchScopeView.mjs", "ownPickupOffer.mjs"]) {
    ersetze(`"../utils/${modul}"`, JSON.stringify(pathToFileURL(path.join(SRC, "utils", modul)).href));
  }
  const datei = path.join(ordner, "publicCalculatorApi.mjs");
  fs.writeFileSync(datei, src);
  const client = await import(pathToFileURL(path.join(ordner, "client.mjs")).href);
  const api = await import(pathToFileURL(datei).href);
  return { api, client };
}

test("3 — Anfragevertrag: prepare als Simple-Request, Preisabfrage 75 s, Scope ohne Cookies, Prüfung ohne Pauschalabmeldung", async () => {
  const { api, client } = await ladeApi();
  await api.preparePublicCalculator("page");
  assert.deepEqual(client.aufrufe.at(-1), {
    pfad: "/api/public/price-quote/prepare?trigger=page",
    opts: { method: "POST", credentials: "omit", keepalive: true, timeoutMs: 10000 },
  }, "ohne Body, ohne Kopfzeilen, ohne Cookies");
  await api.preparePublicCalculator("irgendwas");
  assert.equal(client.aufrufe.at(-1).pfad, "/api/public/price-quote/prepare?trigger=page");
  for (const t of ["visible", "activity"]) {
    await api.preparePublicCalculator(t);
    assert.equal(client.aufrufe.at(-1).pfad, `/api/public/price-quote/prepare?trigger=${t}`);
  }

  await api.requestPublicPriceQuote({ from_country: "DE" }, { signal: null });
  const quote = client.aufrufe.at(-1);
  assert.equal(quote.pfad, "/api/public/price-quote?ownPickupContract=2", "die Oberfläche kennt Übergabetage");
  await api.requestPublicComparison("c1.x");
  assert.equal(client.aufrufe.at(-1).pfad, "/api/public/price-quote/compare?ownPickupContract=2");
  assert.deepEqual([quote.opts.method, quote.opts.credentials, quote.opts.timeoutMs], ["POST", "omit", 75000]);
  assert.deepEqual(quote.opts.headers, { "Content-Type": "application/json" }, "kein Authorization-Kopf");
  assert.equal(quote.opts.auth, undefined);

  const scope = await api.fetchPublicLaunchScope();
  assert.deepEqual(client.aufrufe.at(-1), { pfad: "/api/public/launch-scope", opts: { credentials: "omit" } });
  assert.deepEqual(scope.codes, ["DE", "AT"]);

  await api.verifyPriceQuoteHandoff("h1.abc");
  const pruefung = client.aufrufe.at(-1);
  assert.equal(pruefung.pfad, "/api/price-quote/handoff/verify");
  assert.equal(pruefung.opts.auth, undefined, "ein fachliches 403 darf nicht pauschal abmelden");
  assert.equal(pruefung.opts.headers.Authorization, "Bearer t");
  assert.equal(client.abmeldungen, 0);
  client.setzeStatus(403);
  await api.verifyPriceQuoteHandoff("h1.abc");
  assert.equal(client.abmeldungen, 0, "403 meldet nicht ab");
  client.setzeStatus(401);
  await api.verifyPriceQuoteHandoff("h1.abc");
  assert.equal(client.abmeldungen, 1, "401 meldet über den zentralen Handler ab");
});

test("4 — Seitengerüst: Kopf, Hero, Ergebnisse, Kundenbereich mit Vorschau, Ablauf, FAQ mit Service, Fuß in dieser Reihenfolge", async () => {
  // Komplettabschluss 2026-10-27: unter dem Rechner zuerst der Kundenbereich (Versand und Logistik, daneben die
  // Vorschau), danach der Ablauf in drei Schritten.
  const marken = [
    'class="pc-skip"', 'class="pc-header"', 'id="pc-hero-title"', 'id="pc-calculator-card"', 'id="pc-calculator"',
    // 2026-12-30: Die Karte steht nach dem Rechner — schmal liegt die erste Eingabe damit im ersten Bild.
    'class="pc-hero-map"', 'id="pc-hero-map-canvas"', 'id="pc-bewegung"',
    'id="pc-results"', 'id="pc-platform-title"', 'class="pc-vorschau"', 'id="pc-vorschau-hinweis"', 'id="pc-gruppe-versand"',
    'id="pc-gruppe-logistik"', 'id="pc-steps-title"', 'id="pc-faq-title"', 'id="pc-service-title"', 'class="pc-footer"',
  ];
  let letzte = -1;
  for (const m of marken) {
    const i = HTML_OHNE.indexOf(m);
    assert.ok(i > letzte, `${m} fehlt oder steht an falscher Stelle`);
    letzte = i;
  }
  // G1 (Komplettabschluss 2026-10-27): ein Satz, der sagt, was das Produkt ist — wortgleich mit der Anmeldung
  // (AUTH_TEXT, das bedingte Trennzeichen dort als \u00ad, hier als &shy;). Keine Versal-Augenbraue, keine
  // Häkchenleiste; darunter die Nachtkarte mit ihrer Legende.
  const { AUTH_TEXT } = await import(pathToFileURL(path.join(SRC, "utils", "authSeitenText.mjs")).href);
  const titel = AUTH_TEXT.titel.replace("\u00ad", "&shy;");
  assert.equal(titel, "Versand- und Logistik&shy;management für Unternehmen.");
  assert.ok(HTML_OHNE.includes(`<h1 class="pc-display" id="pc-hero-title">${titel}</h1>`), "H1 weicht von der Anmeldung ab");
  assert.doesNotMatch(HTML_OHNE, /pc-eyebrow|pc-display-line|pc-hero-points|pc-hero-body/);
  // Premium-Redesign (Betreiberentscheidung 2026-10-27): die Karte trägt die Einstiegswelle der Lichter (nachtkarte.css).
  assert.match(HTML_OHNE, /<div class="pc-hero-map-canvas nk-welle" id="pc-hero-map-canvas">\s*<img class="pc-hero-map-img" src="\.\.\/src\/assets\/illustrations\/nachtkarte-eu\.svg" alt="" width="536" height="497" decoding="async" \/>/);
  assert.match(HTML_OHNE, /<figcaption class="pc-hero-map-fuss">\s*<span class="pc-hero-map-legend"><span class="pc-hero-map-dot" aria-hidden="true"><\/span>Versand innerhalb Deutschlands und in alle anderen Länder der EU<\/span>\s*<span class="pc-hero-map-schalter" id="pc-bewegung"><\/span>\s*<\/figcaption>/);
  // Die Karte ist ein eigenes Element des Hero-Rasters, kein Teil der Botschaft.
  const kopfHero = HTML_OHNE.slice(HTML_OHNE.indexOf('<div class="pc-hero-head">'), HTML_OHNE.indexOf('<div class="pc-calculator-card"'));
  assert.doesNotMatch(kopfHero, /<figure/, "die Karte steht wieder zwischen Titel und Rechner");
  assert.match(HTML_OHNE, /<p class="pc-lead">Preise mehrerer Versanddienstleister vergleichen, Sendungen buchen und verfolgen, Bestand und Aufträge Ihres Lagers führen\.<\/p>/);
  assert.match(HTML, /<title>Versand- und Logistikmanagement für Unternehmen \| ConfidaraExpress<\/title>/);
  // Bereich 2 gibt es erst nach der ersten Berechnung: vorher steht dort nichts, auch keine Überschrift.
  assert.match(HTML_OHNE, /<div id="pc-results"><\/div>/);
  assert.doesNotMatch(HTML_OHNE, /id="pc-results-title"|id="pc-results-section"/);
  for (const ziel of ["login", "register", "impressum", "datenschutz", "agb"]) {
    assert.ok(HTML_OHNE.includes(`href="https://confidaraexpress.de/${ziel}"`), `Link auf /${ziel} der Hauptdomain fehlt`);
  }
  assert.match(HTML_OHNE, /<main id="pc-main">/);
  assert.match(HTML_OHNE, /<html lang="de" data-ce-bereich="preisrechner">/);
  // Ablauf: drei Schritte im Wortlaut der Entscheidung, der letzte nennt die erneute Preisberechnung; daneben die
  // Registrierung und die Anmeldung für bestehende Kunden.
  const ablauf = HTML_OHNE.slice(HTML_OHNE.indexOf('<section class="pc-ablauf"'), HTML_OHNE.indexOf('<section class="pc-fragen"'));
  assert.deepEqual([...ablauf.matchAll(/<h3 class="pc-step-title">([^<]+)<\/h3>/g)].map((m) => m[1]),
    ["Preise vergleichen", "Angebot wählen und Geschäftskonto beantragen", "Nach Freischaltung im Konto buchen"]);
  assert.match(ablauf, /Der Preis wird dabei mit Ihren vollständigen Angaben neu berechnet\./);
  assert.match(ablauf, /<a class="pc-button pc-button--primary" href="https:\/\/confidaraexpress\.de\/register">Geschäftskonto registrieren<\/a>/);
  assert.match(ablauf, /Schon freigeschaltet\? <a href="https:\/\/confidaraexpress\.de\/login">Anmelden<\/a>/);
});

test("5 — Kopf: preconnect zur API, genau ein vorgeladener Schriftschnitt, nur Marken-Lockups", () => {
  assert.match(HTML_OHNE, /<link rel="preconnect" href="https:\/\/api\.confidaraexpress\.de" crossorigin \/>/);
  const preloads = [...HTML_OHNE.matchAll(/<link rel="preload" href="([^"]+)" as="font" type="font\/woff2" crossorigin \/>/g)].map((m) => m[1]);
  // Premium-Redesign (Betreiberentscheidung 2026-10-27): Instrument Sans trägt Headline, Text und Formular.
  assert.deepEqual(preloads, ["../src/assets/fonts/instrumentsans-var.woff2"]);
  const bilder = [...HTML_OHNE.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1]);
  // Kopf, Seitenleiste der Miniatur und Fuß liegen auf dunklem Grund: dreimal dieselbe Datei des hellen Lockups.
  // Dazwischen die Nachtkarte des Heros (Konzept A, eigene Zeichnung) — die einzige Illustration, kein Markenasset.
  // Weiter unten die beiden Porträts der Ansprechpartner (publicCalculatorKontakte.test.mjs).
  assert.deepEqual(bilder, ["../src/assets/brand/lockup-reverse.svg", "../src/assets/illustrations/nachtkarte-eu.svg",
    "../src/assets/brand/lockup-reverse.svg", "../src/assets/kontakte/miguel.webp", "../src/assets/kontakte/patrick.webp",
    "../src/assets/brand/lockup-reverse.svg"], "keine Logo-Wand der Carrier, kein Master-SVG");
  assert.doesNotMatch(HTML_OHNE, /<style|style="|\son[a-z]+="|<script(?![^>]*src="\/main\.js")/, "CSP: nichts inline");
});

test("6 — keine Versprechen ohne Beleg und keine Einkaufsquelle", () => {
  const text = HTML_OHNE.replace(/<[^>]+>/g, " ");
  const verboten = [
    /garantier|Garantie/i, /günstigst|billigst|Bestpreis|Tiefpreis/i, /Ersparnis|sparen Sie|\d+\s*%/i,
    /Bewertung|Sterne|Siegel|Auszeichnung|zertifiziert|TÜV/i, /offizieller? Partner/i,
    /\d[\d.]*\s*(\+\s*)?(Kunden|Unternehmen|Sendungen|Pakete)\b/, /seit \d{4}|\d+\s*Jahre/i,
    /in \d+\s*(Minuten|Stunden|Sekunden)|innerhalb von/i, /Vertriebspartner|Partnerprogramm|Provision/i,
    /jumingo|transglobal/i,
  ];
  for (const muster of verboten) assert.doesNotMatch(text, muster, String(muster));
  // Die sechs Plattformvorteile stehen in Canonical §2; dazu die Logistik (G1, D7: Lager- und Auftragsverwaltung
  // sind aktiv, Canonical §12). In genau dieser Reihenfolge, je Gruppe unter ihrem Titel.
  const titel = [...HTML_OHNE.matchAll(/<h3 class="pc-ziel-titel">([^<]+)<\/h3>/g)].map((m) => m[1]);
  assert.deepEqual(titel, ["Tarifvergleich", "Buchung", "Versanddokumente", "Sendungsverfolgung", "Rechnungen", "Adressbuch",
    "Artikel und Bestand", "Einbuchungen und Korrekturen", "Aufträge"]);
  assert.ok(HTML_OHNE.indexOf('id="pc-gruppe-logistik"') > HTML_OHNE.indexOf("<h3 class=\"pc-ziel-titel\">Adressbuch</h3>"));
  assert.doesNotMatch(text, /Tracking|Kundinnen/, "ein Begriff je Sache: Sendungsverfolgung, Geschäftskonto, Unternehmen");
  // Ehrlichkeitsgrenze (D6): Lager meint die Software für den EIGENEN Bestand — ConfidaraExpress lagert nicht ein.
  assert.doesNotMatch(text, /Fulfillment|einlager|Einlagerung|Lagerhaltung für|lagern für Sie|wir lagern|Kommissionier/i);
  assert.match(text, /Bestand Ihres eigenen Lagers/);
  // Die allgemeine Adresse aus der bestehenden Quelle (src/config/companyProfile.js, die das Impressum liest) steht im
  // Fuß. Telefonnummern nennt die Seite nicht mehr (2026-12-30); die Ansprechpartner prüft publicCalculatorKontakte.
  const profil = lies(path.join(SRC, "config", "companyProfile.js"));
  const fuss = HTML_OHNE.slice(HTML_OHNE.indexOf('<footer class="pc-footer">'));
  assert.ok(profil.includes("support@confidaraexpress.de") && fuss.includes('<a href="mailto:support@confidaraexpress.de"><span>support@<wbr>confidaraexpress.de</span></a>'));
  assert.doesNotMatch(HTML_OHNE, /href="tel:|016092717124|015118003775/, "eine Telefonnummer steht auf der Seite");
  assert.doesNotMatch(HTML_OHNE, /Geschäftsführ/);
  assert.match(fuss, /Angebote ausschließlich für Unternehmen\. Nettopreise zuzüglich Umsatzsteuer\./);
});

function skelettVorab() {
  const start = HTML_OHNE.indexOf('<div class="pc-form pc-form--skeleton" aria-hidden="true" inert>');
  return HTML_OHNE.slice(start, HTML_OHNE.indexOf('<figure class="pc-hero-map">'));
}

test("7 — Formularskelett: dieselben Zeilen und Felder wie die Insel, nicht bedienbar, ohne reservierte Höhe", () => {
  const app = lies(path.join(HIER, "PublicCalculatorApp.jsx"));
  const start = HTML_OHNE.indexOf('<div class="pc-form pc-form--skeleton" aria-hidden="true" inert>');
  assert.ok(start > HTML_OHNE.indexOf('id="pc-calculator"'), "Skelett fehlt oder steht nicht in #pc-calculator");
  const skelett = skelettVorab();
  // Zeilen und Feldbeschriftungen in derselben Reihenfolge.
  const zeilen = (src, re) => [...src.matchAll(re)].map((m) => m[1]);
  const appZeilen = zeilen(app, /<span className="pc-row-label" id="[^"]+">([^<]+)<\/span>/g);
  // Die Ortsfelder baut `ortFelder` — einmal für den Absender, einmal für den Empfänger.
  const hilfe = app.slice(app.indexOf("const ortFelder = "), app.indexOf("return (", app.indexOf("const ortFelder = ") + 40) + 2000);
  const ort = zeilen(hilfe.slice(0, hilfe.indexOf("</div>")), /<Field [^>]*?label="([^"]+)"/g);
  // Die Paketfelder baut seit Canonical v2.79 der gemeinsame Paketeditor (Variante „public“).
  assert.match(app, /<PackageLinesEditor\s+variant="public"/, "der Paketeditor fehlt in der Insel");
  const editor = lies(path.join(SRC, "components", "shipping", "PackageLinesEditor.jsx"));
  const oeffentlich = editor.slice(editor.indexOf("public: Object.freeze(["),
    editor.indexOf("]),", editor.indexOf("public: Object.freeze([")));
  const paket = zeilen(oeffentlich, /label: "([^"]+)"/g);
  assert.deepEqual(app.match(/\{ortFelder\("(from|to)"\)\}/g), ['{ortFelder("from")}', '{ortFelder("to")}']);
  const appFelder = [...ort, ...ort, ...paket];
  assert.deepEqual(appZeilen, ["Absender", "Empfänger", "Paket"], "Anker in PublicCalculatorApp.jsx nicht gefunden");
  assert.deepEqual(ort, ["Land", "PLZ", "Stadt"], "Ortsfelder: nur Land, PLZ und Stadt");
  assert.deepEqual(paket, ["Anzahl", "Gewicht", "Länge", "Breite", "Höhe"], "Paket: Anzahl, Gewicht und Maße");
  // Keine Abholung/Abgabe, keine Versandart (Betreiberentscheidung 2026-10-16). Das Versanddatum gibt es seit der
  // Betreiberentscheidung 2026-12-29 wieder — mit dem Kalender des Kundenbereichs, nicht als natives Datumsfeld.
  assert.doesNotMatch(app, /pc-service-filter|pc-shipping-mode|type="date"/);
  assert.doesNotMatch(skelettVorab(), /Abholung \/ Abgabe|Versandart|type="date"/);
  const datum = lies(path.join(HIER, "VersanddatumFeld.jsx"));
  const datumFelder = zeilen(datum, /<label className="field-label"[^>]*>([^<]+)<\/label>/g);
  assert.deepEqual(datumFelder, ["Versanddatum"]);
  assert.match(app, /<div className="pc-submit-row">\s*\{!ausgeschaltet && \(\s*<VersanddatumFeld id=\{FELD_ID\.shippingDate\}/, "das Versanddatum steht vor dem Absenden");
  assert.match(skelett, /<div class="pc-submit-row">\s*<div class="field pc-date"><label class="field-label">Versanddatum<\/label><span class="field-input pc-date-trigger">Heute<\/span><\/div>/);
  assert.match(datum, /className="field pc-date"/);
  assert.match(datum, /field-input pc-date-trigger/);
  // Jeder Knopf im Formular, der nicht absendet, sagt das ausdrücklich — sonst löste die Datumswahl eine Preisabfrage aus.
  for (const quelle of [datum, lies(path.join(SRC, "components", "common", "DateCalendar.jsx"))]) {
    const knoepfe = quelle.match(/<button\b[\s\S]*?>/g) || [];
    assert.ok(knoepfe.length >= 2);
    for (const k of knoepfe) assert.match(k, /type="button"/, k);
    assert.doesNotMatch(quelle, /^import .*ui\/Icon/m, "der Symbolsatz gehört nicht in das öffentliche Bündel");
  }
  assert.deepEqual(zeilen(skelett, /<span class="pc-row-label">([^<]+)<\/span>/g), appZeilen);
  assert.deepEqual(zeilen(skelett, /<label class="field-label">([^<]+?)(?:<span> \*<\/span>)?<\/label>/g), [...appFelder, ...datumFelder]);
  assert.deepEqual(zeilen(skelett, /class="pc-row-fields (pc-row-fields--\w+)"/g),
    ["pc-row-fields--place", "pc-row-fields--place", "pc-row-fields--package"]);
  assert.deepEqual(zeilen(app, /className="pc-row-fields (pc-row-fields--\w+)"/g), ["pc-row-fields--place"]);
  assert.match(editor, /public: \{ row: "pc-row-fields pc-row-fields--package"/, "die Paketreihe des Editors trägt andere Klassen");
  // Einheiten an denselben Feldern.
  assert.deepEqual(zeilen(skelett, /<span class="ce-field-unit">(\w+)<\/span>/g),
    [...zeilen(app, /unit="(\w+)"/g), ...zeilen(oeffentlich, /unit: "(\w+)"/g)]);
  // „Paket hinzufügen“ steht in der Startansicht — das Skelett trägt dieselbe Aktion (nicht bedienbar)
  // in derselben Klasse, damit beide gleich hoch bleiben (B5 in publicCalculatorBuild).
  assert.match(skelett, /<div class="pkg-lines-foot"><span class="pc-line-action pc-line-action--add">Paket hinzufügen<\/span><\/div>/);
  assert.match(editor, /add: "pc-line-action pc-line-action--add"/);
  // Die Paketbühne (Konzept B) steht in Insel und Skelett an derselben Stelle, im Skelett als Beispielpaket mit
  // derselben Hülle und Unterzeile — sonst spränge die Karte beim Austausch (B5 in publicCalculatorBuild).
  // Beide in derselben Hülle: In der Insel wendet sich das Paket auch in Ruhe leicht (data-lebt, anhaltbar).
  assert.match(app, /<div className="pc-paket-leben" data-lebt="" ref=\{paketLebt\}>\s*<Paketbuehne variant="public" lines=\{paketzeilen\}/, "die Paketbühne fehlt in der Insel");
  assert.match(skelett, /<div class="pc-paket-leben">\s*<figure class="ce-paket /);
  assert.match(skelett, /<figure class="ce-paket ce-paket--public" data-paket-zustand="beispiel" aria-hidden="true">\s*<svg class="ce-paket-svg" viewBox="0 0 320 232" focusable="false">/);
  assert.match(skelett, /<span class="ce-paket-titel">Maße eingeben – das Paket nimmt Form an<\/span><span class="ce-paket-hinweis">Beispielpaket<\/span>/);
  assert.match(editor, />\s*Paket hinzufügen\s*</);
  // „Gewicht und Maße je Paket.“ steht direkt nach der Zeilenbeschriftung „Paket“, vor den Feldern — in Insel und
  // Skelett an derselben Stelle, seit 2026-12-30 in derselben Zeile (Klasse pc-row--paket an beiden).
  assert.match(skelett, /<div class="pc-row pc-row--paket">/);
  assert.match(app, /<div className="pc-row pc-row--paket" role="group"/);
  assert.match(skelett, /<span class="pc-row-label">Paket<\/span>\s*<p class="pc-row-hint">Gewicht und Maße je Paket\.<\/p>\s*<div class="pkg-lines">/);
  assert.match(app, /<span className="pc-row-label" id="pc-row-package">Paket<\/span>\s*<p className="pc-row-hint" id="pc-package-hint">Gewicht und Maße je Paket\.<\/p>\s*<PackageLinesEditor/);
  // Nicht bedienbar: keine ids (keine Doppelungen mit der Insel), keine Namen, nichts im Tabulatorweg.
  assert.doesNotMatch(skelett, /\sid="|\sname="|<form|<button/);
  for (const feld of skelett.match(/<(input|select)[^>]*>/g)) assert.match(feld, /tabindex="-1"/, feld);
  // Die frühere feste Mindesthöhe der Wurzel ist entfallen — das Skelett gibt die Höhe vor.
  const css = lies(path.join(SRC, "styles", "public-calculator.css")).replace(/\/\*[\s\S]*?\*\//g, "");
  const wurzel = css.match(/\.pc-calculator-root \{([^}]*)\}/);
  assert.ok(wurzel, ".pc-calculator-root fehlt");
  assert.doesNotMatch(wurzel[1], /min-height|height:/);
  assert.doesNotMatch(css, /\.pc-calculator-root \{[^}]*min-height/);
});

test("8 — Kundenbereich-Vorschau: ein Link auf die Demo mit den Zahlen der Demo, innen aria-hidden, ohne Bild und Skript", async () => {
  const start = HTML_OHNE.indexOf('<figure class="pc-vorschau-figur">');
  const ende = HTML_OHNE.indexOf("</figure>", start);
  assert.ok(start > 0 && ende > start, "Vorschau fehlt");
  const figur = HTML_OHNE.slice(start, ende);
  // Genau ein Link, auf die bestehende Demo der Hauptdomain — keine zweite Demo. Sein Name ist der sichtbare Text der
  // Aktion (WCAG 2.5.3), der Hinweis auf erfundene Daten beschreibt ihn.
  assert.deepEqual([...figur.matchAll(/<a [^>]*href="([^"]+)"/g)].map((m) => m[1]), ["https://confidaraexpress.de/demo"]);
  assert.match(figur, /<a class="pc-vorschau" href="https:\/\/confidaraexpress\.de\/demo" aria-labelledby="pc-vorschau-name" aria-describedby="pc-vorschau-hinweis">\s*<span class="pcv" aria-hidden="true">/);
  assert.match(figur, /<span class="pc-vorschau-hinweis" id="pc-vorschau-hinweis">Beispielansicht mit erfundenen Daten\. Ohne Anmeldung, es wird nichts gebucht\.<\/span>/);
  assert.match(figur, /<span class="pc-vorschau-oeffnen" id="pc-vorschau-name">Dashboard testen<\/span>/);
  // Ein Ziel, ein Name: Kopf, Vorschau und Dialog sagen „Dashboard testen“ — keine zweite Bezeichnung.
  assert.doesNotMatch(HTML_OHNE, /Demo ansehen|Demo öffnen|Kundenbereich ausprobieren|pc-demo-cta/);
  assert.match(HTML_OHNE, /<a class="pc-header-demo" href="https:\/\/confidaraexpress\.de\/demo">Dashboard testen<\/a>/);
  assert.equal([...HTML_OHNE.matchAll(/href="https:\/\/confidaraexpress\.de\/demo"/g)].length, 2, "genau Kopf-Link und Vorschau führen an den Anfang der Demo");
  // Kein Bild außer der Marke (dieselbe Datei wie im Seitenkopf, also ohne eigene Anfrage), keine Bedienelemente, keine
  // Inline-Stile, keine Einkaufsquelle in der Miniatur.
  const marke = '<img class="pcv-marke" src="../src/assets/brand/lockup-reverse.svg" alt="" width="128" height="67" />';
  assert.equal(figur.split(marke).length - 1, 1, "die Marke fehlt in der Miniatur");
  assert.doesNotMatch(figur.replace(marke, ""), /<img|<svg|<button|<input|style=|tabindex/);
  assert.doesNotMatch(figur, /jumingo|transglobal/i);

  // Jede Zahl der Miniatur kommt aus der Demo selbst: Kennzahlen, Sendungen, offene Rechnungen, Aufträge, Bestand.
  const { demoAntwort } = await import(pathToFileURL(path.join(SRC, "demo", "demoBackend.mjs")).href);
  const ausDemo = async (pfad) => (await demoAntwort(pfad)).json();
  const { shipments: sendungen } = await ausDemo("/kunde/shipments");
  const kpi = (art) => Number(figur.match(new RegExp(`pcv-kpi--${art}">[\\s\\S]*?class="pcv-kpi-wert">(\\d+)<`))?.[1]);
  const zahl = (f) => sendungen.filter(f).length;
  assert.equal(kpi("aktiv"), zahl((x) => x.is_active));
  assert.equal(kpi("unterwegs"), zahl((x) => x.customer_status === "in_transit"));
  assert.equal(kpi("zugestellt"), zahl((x) => x.customer_status === "delivered"));
  assert.equal(kpi("verzoegert"), zahl((x) => x.is_delayed));
  const euro = (v) => `${v.toFixed(2).replace(".", ",")}&nbsp;€`;
  const zeilen = [...figur.matchAll(/class="pcv-zeile">([\s\S]*?)<\/span><span class="pcv-betrag">([^<]+)</g)];
  assert.equal(zeilen.length, 4);
  for (const [i, [, inhalt, betrag]] of zeilen.entries()) {
    const x = sendungen[i];
    assert.ok(inhalt.includes(`>${x.order_confirmation_number}<`) && inhalt.includes(`>${x.recipient_address.company}<`), `Zeile ${i + 1}: Nummer oder Empfänger`);
    assert.ok(inhalt.includes(`data-anbieter="${x.selected_carrier}"`), `Zeile ${i + 1}: Versanddienstleister`);
    assert.equal(betrag, euro(x.price_final), `Zeile ${i + 1}: Betrag`);
  }
  const { summary: offen } = await ausDemo("/kunde/invoices");
  assert.ok(figur.includes(`<span class="pcv-summe">${euro(offen.open_amount)}</span>`), "offener Rechnungsbetrag");
  assert.ok(figur.includes(`${offen.open_count} offen, davon ${offen.overdue_count} überfällig`));
  const lager = await ausDemo("/api/kunde/inventory/overview");
  assert.match(figur, new RegExp(`<span>Offene Aufträge</span><span class="pcv-fakt-wert">${lager.openOrders}</span>`));
  assert.match(figur, new RegExp(`<span>Unter Mindestbestand</span><span class="pcv-fakt-wert[^"]*">${lager.lowStockCount}</span>`));

  // Die Miniatur skaliert als Ganzes mit ihrer Breite (cqw) — kein Bild, das nachlädt, kein Layoutsprung.
  const css = seitenCss();
  assert.match(css, /\.pc-vorschau \{[^}]*container: pc-vorschau \/ inline-size;/);
  assert.match(css, /\.pcv \{[^}]*font-size: [\d.]+cqw;/);
  // In der Miniatur bewegt sich nichts von selbst; sie antwortet nur auf Zeigen und Fokus.
  assert.doesNotMatch(css, /\.pcv[\w-]* \{[^}]*animation/);
});

test("8a — neun Zielkarten: je EIN Link an die Stelle der Demo, Texte und Symbole aus demoZiele.mjs", async () => {
  const { DEMO_ZIEL_KARTEN, demoZielAdresse } = await import(pathToFileURL(path.join(SRC, "demo", "demoZiele.mjs")).href);
  const { setzeSymboleEin } = await import(pathToFileURL(path.join(WURZEL, "preisrechner", "symbolPlatzhalter.mjs")).href);
  const karten = [...HTML.matchAll(/<li><a class="pc-ziel" href="([^"]+)"><!-- symbol: (\w+) (\d+) -->([\s\S]*?)<\/a><\/li>/g)];
  assert.equal(karten.length, 9);
  for (const [i, [, href, motiv, px, innen]] of karten.entries()) {
    const k = DEMO_ZIEL_KARTEN[i];
    assert.equal(href, demoZielAdresse(k.kennung));
    assert.match(href, /^https:\/\/confidaraexpress\.de\/demo\?ziel=[a-z]+$/);
    assert.equal(motiv, k.motiv);
    assert.ok(Number(px) >= 48 && Number(px) <= 56, "Kartensymbol 48–56 px");
    assert.ok(innen.includes(`<h3 class="pc-ziel-titel">${k.titel}</h3><p class="pc-ziel-satz">${k.text}</p>`), k.kennung);
    assert.doesNotMatch(innen, /<a |<button|öffnen<|testen</i, "kein zweites Ziel und kein Knopftext in der Karte");
  }
  assert.equal(new Set(karten.map((k) => k[2])).size, 9, "jede Karte trägt ihr eigenes Motiv");
  const versand = HTML.slice(HTML.indexOf('id="pc-gruppe-versand"'), HTML.indexOf('id="pc-gruppe-logistik"'));
  assert.equal((versand.match(/class="pc-ziel"/g) || []).length, DEMO_ZIEL_KARTEN.filter((k) => k.gruppe === "versand").length);

  // Der Build setzt die Zeichnung aus raumsymbole.mjs ein: kein Platzhalter bleibt, nichts Inline-Stiliges, alles
  // dekorativ. Ein unbekanntes Motiv bricht ab statt eine leere Stelle auszuliefern.
  const { symbolMarkup, ...motive } = await import(pathToFileURL(path.join(SRC, "components", "ui", "raumsymbole.mjs")).href);
  const fertig = setzeSymboleEin(HTML);
  assert.doesNotMatch(fertig, /<!--\s*symbol/);
  assert.ok(fertig.includes(symbolMarkup(motive.tarifvergleich, 56)));
  for (const svg of fertig.match(/<svg class="rs [^>]*>/g)) assert.match(svg, /aria-hidden="true"/);
  assert.doesNotMatch(fertig.replace(/<!--[\s\S]*?-->/g, ""), /style="|<style/, "CSP: nichts inline");
  assert.throws(() => setzeSymboleEin("<!-- symbol: gibtesnicht 56 -->"), /gibt es nicht/);
  assert.throws(() => setzeSymboleEin("<!-- symbol: paket gross -->"), /unlesbarer/);
  assert.match(lies(path.join(WURZEL, "vite.preisrechner.config.js")), /plugins: \[repoAssetsImDevServer, symboleImSeitengeruest\]/);
});

test("8b — Zeigen nur mit echtem Zeiger: auf Touch bleibt nach dem Tippen kein Zeige-Zustand stehen (UX-Korrektur E2)", () => {
  // Jede :hover-Regel des Preisrechners steht in @media (hover: hover) — außer den Eingabefeldern, deren Fokus ohnehin
  // gewinnt. Fokus und Drücken bleiben außerhalb und zeigen den Zustand auf jedem Gerät.
  const css = seitenCss();
  const ausserhalb = [];
  let tiefe = 0;
  let inHover = [];
  for (const zeile of css.split(/\r?\n/)) {
    if (/@media \(hover: hover\)/.test(zeile)) inHover.push(tiefe);
    const vorher = tiefe;
    tiefe += (zeile.match(/\{/g) || []).length - (zeile.match(/\}/g) || []).length;
    if (/:hover/.test(zeile) && !/field-input/.test(zeile) && inHover.length === 0) ausserhalb.push(zeile.trim());
    while (inHover.length && tiefe <= inHover[inHover.length - 1] && vorher > tiefe) inHover.pop();
  }
  assert.deepEqual(ausserhalb, [], `:hover außerhalb von @media (hover: hover): ${ausserhalb.join(" | ")}`);
  assert.match(css, /\.pc-page \.pc-button--offer:focus-visible,\s*\.pc-page \.pc-button--offer:active \{/, "Fokus und Drücken füllen die Kartenaktion");
});

// ══════════ 9 — Tarifkarte ohne Carrier-Logo, pulsierende Laufzeitpunkte (Betreiberentscheidung 2026-11-02) ══════════
//   • Die Tarifkarte des öffentlichen Rechners zeigt kein Carrier-Logo und keinen leeren Rahmen dafür — Carrier und
//     Service stehen als Text. Das Portal (OfferCard) zeigt seine Logos unverändert weiter.
//   • Start- und Zustellpunkt der Achse pulsieren dauerhaft, nur über Schatten und Deckkraft (nichts verschiebt sich),
//     nur ohne reduzierte Bewegung, anhaltbar über einen Schalter in der Werkzeugleiste (WCAG 2.2.2), der bei
//     reduzierter Bewegung entfällt.
test("9 — Tarifkarte ohne Carrier-Logo; Laufzeitpunkte pulsieren anhaltbar, nie bei reduzierter Bewegung", () => {
  const karte = ohneKommentare(lies(path.join(HIER, "PublicOfferCard.jsx")));
  assert.doesNotMatch(karte, /<img\b|\.logo\b|pc-offer-logo/, "die Tarifkarte zeigt wieder ein Carrier-Logo oder seinen Rahmen");
  // 2026-12-30: der Name in der markennahen Farbe (AnbieterName) — als Text unverändert der ganze Inhalt der Überschrift.
  assert.match(karte, /<h3 className="pc-offer-carrier" id=\{titelId\}><AnbieterName name=\{carrierName\} farbig \/><\/h3>/, "der Carriername fehlt");
  // Übergabeart mit Symbol: Paketshop nur bei Abgabe, Tagesabholung nur bei der eigenen des Servers, sonst Abholung.
  assert.match(karte, /<RaumSymbol m=\{abgabe \? paketshopSymbol : showsOwnPickup\(offer\) \? tagesabholungSymbol : abholungSymbol\} s=\{20\} \/>\s*\{abholung\.title\}/);
  assert.match(karte, /<p className="pc-offer-service">\{service\}<\/p>/, "der Service fehlt");

  const css = ohneKommentare(lies(path.join(SRC, "styles", "public-calculator.css")));
  assert.doesNotMatch(css, /pc-offer-logo/, "Regeln für das Logo der Tarifkarte stehen noch im Stylesheet");
  const kopf = css.match(/\.pc-offer-head \{([^}]*)\}/)?.[1] ?? "";
  assert.match(kopf, /grid-template-columns: minmax\(0, 1fr\);/, "der Kopf reserviert noch eine Spalte für ein Logo");
  assert.doesNotMatch(css.match(/\.pc-offer-tag \{([^}]*)\}/)?.[1] ?? "", /grid-column/, "die Kennzeichnung rückt noch hinter eine Logospalte");

  // Puls: nur Schatten und Deckkraft, nie Lage oder Größe.
  const puls = css.match(/@keyframes pc-punkt-puls \{([\s\S]*?)\n\}/)?.[1] ?? "";
  assert.ok(puls, "@keyframes pc-punkt-puls fehlt");
  assert.doesNotMatch(puls, /transform|scale|translate|left|right|top|bottom|width|height|margin|inset/, "der Puls verschiebt oder skaliert");
  assert.match(puls, /box-shadow/);
  // Die Animation hängt nur an „keine Bewegungsreduktion“ und an der eingeschalteten Liste.
  const bewegung = css.slice(css.indexOf("@media (prefers-reduced-motion: no-preference) {\n  .pc-offers:not([data-puls=\"aus\"])"));
  assert.ok(bewegung.length > 0, "die Animation hängt nicht an prefers-reduced-motion: no-preference");
  assert.match(bewegung, /^@media \(prefers-reduced-motion: no-preference\) \{\s*\.pc-offers:not\(\[data-puls="aus"\]\) \.pc-offer-achse::before,\s*\.pc-offers:not\(\[data-puls="aus"\]\) \.pc-offer-achse::after \{\s*animation: pc-punkt-puls 3\.2s ease-in-out infinite;/);
  const ausserhalb = css.replace(/@media \(prefers-reduced-motion: no-preference\) \{[\s\S]*?\n\}/g, "");
  assert.doesNotMatch(ausserhalb, /animation:\s*pc-punkt-puls/, "der Puls läuft auch bei reduzierter Bewegung");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\.pc-puls-schalter \{ display: none; \}/, "der Schalter steht auch ohne Puls");

  // Schalter: einer für die Liste, benennt die Handlung, steuert die Liste; kein Speicher (Test 2).
  const liste = ohneKommentare(lies(path.join(HIER, "PublicResults.jsx")));
  assert.match(liste, /<button type="button" className="pc-puls-schalter" id="pc-puls" aria-controls="pc-offers" onClick=\{onPuls\}>\s*\{puls \? "Pulsieren anhalten" : "Pulsieren fortsetzen"\}/);
  assert.match(liste, /<ul className="pc-offers pc-offers--list" id="pc-offers" data-puls=\{puls \? "an" : "aus"\}>/);
  assert.doesNotMatch(liste, /(?<!aria-)\blive\b|echtzeit|online/i, "der Puls behauptet Verfügbarkeit");
  // „Bewegung anhalten“ im Hero gilt für die ganze Seite, auch für die Punkte — dann entfällt ihr eigener Schalter.
  assert.match(css, /:root\[data-bewegung="aus"\] \.pc-offers \.pc-offer-achse::before,\s*:root\[data-bewegung="aus"\] \.pc-offers \.pc-offer-achse::after \{ animation: none; \}/);
  assert.match(css, /:root\[data-bewegung="aus"\] \.pc-puls-schalter \{ display: none; \}/);
  // Was „Standardreihenfolge“ heißt, steht an der Sortierung, solange sie gewählt ist.
  assert.match(liste, /\{ordnung === "recommended" && sichtbar\.length > 1 && \(\s*<p className="pc-sort-hinweis" id="pc-sort-hinweis">\{SORT_DEFAULT_NOTE\}<\/p>/);

  // Außerhalb des Preisrechners bleibt alles: die Tarifkarte des Portals zeigt ihr Logo weiter — seit P2
  // (2026-11-04) über carrierLogoAnzeige, das nur in der Demo kein Logo liefert (utils/carrierLogoView.test.mjs).
  const portal = ohneKommentare(lies(path.join(SRC, "components", "offers", "OfferCard.jsx")));
  assert.match(portal, /const logoAnzeige = carrierLogoAnzeige\(carrierLogo\);/, "die Tarifkarte des Portals verliert ihr Logo");
  assert.match(portal, /<img src=\{logoAnzeige\.logo\} alt=\{carrierName\}/, "die Tarifkarte des Portals verliert ihr Logo");
});

test("10 — Demo-Hinweis: nur in der Insel, genau ein Storage-Schlüssel in genau einer Datei, belegte Texte", async () => {
  // Die bewusste Ausnahme vom Storage-Verbot (P2, Betreiberentscheidung 2026-11-04): nur sessionStorage, nur in
  // demoHinweis.mjs, nur über den einen Schlüssel — gelesen und geschrieben im try/catch.
  const mitStorage = INSEL.filter(([, src]) => /localStorage|sessionStorage|indexedDB|document\.cookie/.test(src)).map(([d]) => d);
  assert.deepEqual(mitStorage, ["demoHinweis.mjs"]);
  const merker = Object.fromEntries(INSEL)["demoHinweis.mjs"];
  assert.doesNotMatch(merker, /localStorage|indexedDB|document\.cookie/);
  assert.equal(merker.match(/sessionStorage/g).length, 1, "sessionStorage genau einmal (die Quelle des Merkers)");
  assert.deepEqual([...merker.matchAll(/speicher\(\)\.(\w+)\(([^)]*)\)/g)].map((m) => `${m[1]}(${m[2]})`),
    ["getItem(DEMO_HINWEIS_SCHLUESSEL)", "setItem(DEMO_HINWEIS_SCHLUESSEL, \"1\")"]);
  assert.equal([...merker.matchAll(/try \{ (return )?speicher\(\)/g)].length, 2, "Lesen und Schreiben im try/catch");
  const hinweis = await import(pathToFileURL(path.join(HIER, "demoHinweis.mjs")).href);
  assert.equal(hinweis.DEMO_HINWEIS_SCHLUESSEL, "ce-preisrechner-demo-hinweis");

  // Gerendert nur im Einstieg der Insel, als Geschwister des Rechners — kein anderer Teil der Anwendung (also auch
  // nicht der angemeldete Kundenbereich) kennt den Dialog.
  assert.match(MAIN, /import \{ DemoHinweisDialog \} from "\.\/DemoHinweisDialog\.jsx";/);
  assert.match(MAIN, /<PublicCalculatorApp[\s\S]*?\/>\s*(\{\}\s*)?<DemoHinweisDialog \/>\s*<\/ContentErrorBoundary>/);
  const ausserhalb = [];
  const durchsuche = (ordner) => {
    for (const e of fs.readdirSync(ordner, { withFileTypes: true })) {
      const p = path.join(ordner, e.name);
      if (e.isDirectory()) { if (p !== HIER) durchsuche(p); continue; }
      if (/\.(jsx|js|mjs)$/.test(e.name) && /DemoHinweis|demoHinweis/.test(ohneKommentare(lies(p)))) ausserhalb.push(path.relative(SRC, p));
    }
  };
  durchsuche(SRC);
  assert.deepEqual(ausserhalb, [], "der Demo-Hinweis gehört allein in die Insel des Preisrechners");

  // Dialog: gemeinsames Dialogverhalten, Portal an <body>, zwei Aktionen, kein Schließen-Symbol, kein Speicherzugriff.
  const dialog = Object.fromEntries(INSEL)["DemoHinweisDialog.jsx"];
  assert.match(dialog, /const ref = useDialog\(\{ open: offen, onClose: zumRechner, returnFocusTo: rechnerTitel \}\);/);
  assert.match(dialog, /createPortal\(/);
  assert.match(dialog, /document\.body,\s*\);/);
  assert.match(dialog, /role="dialog" aria-modal="true"\s+aria-labelledby="pc-demo-hinweis-titel" aria-describedby="pc-demo-hinweis-text"/);
  // 2026-12-30: „Dashboard testen“ ist die Hauptaktion — zuerst im Blatt, gefüllt, mit dem ersten Fokus.
  assert.equal([...dialog.matchAll(/<(a|button)\b/g)].length, 2, "genau zwei Aktionen");
  assert.match(dialog, /<a className="pc-button pc-button--primary" id="pc-demo-hinweis-demo" href=\{DEMO_URL\} ref=\{demo\}>\{TEXT\.demo\}<\/a>\s*<button type="button" className="pc-button pc-button--secondary" id="pc-demo-hinweis-rechner" onClick=\{zumRechner\}>/);
  assert.match(dialog, /if \(demo\.current\) demo\.current\.focus\(\);/);
  // Die Bühne: Seitenleiste, vier Kennzahlen wie in der Vorschau, eine Strecke und ein bewegtes 3D-Symbol in 64 px —
  // dekorativ, ohne Bilddatei und ohne Style-Attribut.
  assert.match(dialog, /<div className="pc-mini" aria-hidden="true">/);
  assert.match(dialog, /<RaumSymbol m=\{sendungsverfolgung\} s=\{64\} lebt \/>/);
  assert.doesNotMatch(dialog, /<img\b|style=|\.(webp|png|svg|jpg)"/);
  const vorschauZahlen = [...HTML_OHNE.matchAll(/class="pcv-kpi-wert">(\d+)</g)].map((m) => m[1]);
  assert.deepEqual([...dialog.matchAll(/\["[^"]+", (\d+)\]/g)].map((m) => m[1]), vorschauZahlen, "Dialog und Vorschau zeigen verschiedene Zahlen");
  assert.equal(hinweis.DEMO_URL, "https://confidaraexpress.de/demo");
  assert.ok(HTML_OHNE.includes(`<a class="pc-header-demo" href="${hinweis.DEMO_URL}">${hinweis.DEMO_HINWEIS_TEXTE.demo}</a>`), "dieselbe Demo wie im Kopf");

  // Texte im Wortlaut der Betreiberentscheidung.
  assert.deepEqual({ ...hinweis.DEMO_HINWEIS_TEXTE }, {
    titel: "Kunden-Dashboard kostenlos testen",
    text: "Probieren Sie Versand, Sendungsverfolgung und Lager mit Beispieldaten aus. Ohne Anmeldung. Es wird nichts gebucht.",
    demo: "Dashboard testen",
    rechner: "Zum Preisrechner",
  });
  assert.match(dialog, /<p className="pc-dialog-text" id="pc-demo-hinweis-text">\{TEXT\.text\}<\/p>/);

  // Stil: fest über der Seite, ohne Animation und ohne Übergang; solange er offen ist, ruht die Seite dahinter.
  const css = seitenCss();
  assert.match(css, /\.pc-page:has\(> \.pc-dialog-schleier\) #pc-main \[data-lebt\],\s*\.pc-page:has\(> \.pc-dialog-schleier\) #pc-main \[data-lebt\] \* \{\s*animation-play-state: paused;/);
  // Die gemeinsamen Ruheregeln treffen nur echte Elemente: Eine Bewegung an ::before oder ::after liefe nach dem Anhalten
  // weiter (die Laufzeitpunkte der Tarifkarte haben dafür ihre eigenen Regeln).
  assert.doesNotMatch(css, /\[data-lebt\][^{},]*::(before|after)\s*[,{]/);
  const regel = (sel) => css.match(new RegExp(`${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`))?.[1] ?? "";
  assert.match(regel(".pc-page .pc-dialog-schleier"), /position: fixed;[\s\S]*z-index: var\(--ce-z-dialog\);/);
  assert.match(regel(".pc-page .pc-dialog-schleier[hidden]"), /display: none;/);
  // Ausgenommen ist nur die Regel, die die Seite dahinter ANHÄLT.
  const dialogRegeln = css.match(/\.pc-dialog[\w-]*[^{]*\{[^}]*\}/g).filter((r) => !/#pc-main/.test(r));
  assert.ok(dialogRegeln.length >= 8);
  assert.doesNotMatch(dialogRegeln.join("\n"), /animation|transition/, "der Dialog bewegt sich");
});
