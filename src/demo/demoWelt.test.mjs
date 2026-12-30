// Die öffentliche Kundenbereich-Demo (Premium-Redesign, Betreiberentscheidung 2026-10-27): ihre Schutzwände und ihr
// Vertrag. Die Demo darf echte Authentifizierung nie umgehen, nie echte Daten lesen, nie den Server erreichen und
// jede Buchung und jedes Dokument eindeutig als Simulation zeigen.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEMO_BASIS, DEMO_TEXTE, DEMO_ZIELE, istDemoPfad } from "./demoModus.mjs";
import { arbeitsspeicher, speicherAbschirmen } from "./demoSpeicher.mjs";
import { demoNetzErlaubt, netzSperren } from "./demoNetz.mjs";
import { demoAngebote, demoAntwort, demoVergleich, demoZuruecksetzen } from "./demoBackend.mjs";
import { readShipmentComparison } from "../utils/shipmentPlanView.mjs";
import { BOOKING_SUCCESS_TEXT } from "../utils/bookingSuccessActions.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(HIER, "..");
const lies = (...teile) => fs.readFileSync(path.join(SRC, ...teile), "utf8");
// Anker auf kommentarfreiem Code: sonst prüfte der Test die Begründung statt des Programms. Blockkommentare nur am
// Zeilenanfang oder als JSX-Kommentar — ein Pfad wie "/demo/*" in einem String ist kein Kommentarbeginn.
const ohneKommentare = (text) => text
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
  .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
  .replace(/^\s*\/\/.*$/gm, "");

test("1 — nur /demo und /demo/… sind die Demo, nie ein Pfad, der nur so anfängt", () => {
  assert.equal(DEMO_BASIS, "/demo");
  for (const p of ["/demo", "/demo/", "/demo/dashboard", "/demo/booking"]) assert.equal(istDemoPfad(p), true, p);
  for (const p of ["/", "/dashboard", "/demonstration", "/demos", "/login", "", undefined, null, 42]) assert.equal(istDemoPfad(p), false, String(p));
});

test("2 — der Arbeitsspeicher verhält sich wie Storage und lebt nur im Speicher", () => {
  const s = arbeitsspeicher();
  assert.equal(s.length, 0);
  assert.equal(s.getItem("x"), null);
  s.setItem("a", 1);
  s.setItem("b", { toString: () => "zwei" });
  assert.equal(s.getItem("a"), "1");
  assert.equal(s.getItem("b"), "zwei");
  assert.equal(s.length, 2);
  assert.equal(s.key(0), "a");
  assert.equal(s.key(5), null);
  s.removeItem("a");
  assert.equal(s.getItem("a"), null);
  s.clear();
  assert.equal(s.length, 0);
});

/** Ein Fenster mit echtem Speicher, wie der Browser ihn als Eigenschaft des Fensters führt. */
function fensterMitSpeicher(konfigurierbar = true) {
  const echtLokal = arbeitsspeicher();
  const echtSitzung = arbeitsspeicher();
  echtLokal.setItem("ce_token", "ECHTES-TOKEN");
  echtSitzung.setItem("ce_shipping_flow", "{\"echt\":true}");
  const fenster = {};
  Object.defineProperty(fenster, "localStorage", { configurable: konfigurierbar, enumerable: true, get: () => echtLokal });
  Object.defineProperty(fenster, "sessionStorage", { configurable: konfigurierbar, enumerable: true, get: () => echtSitzung });
  return { fenster, echtLokal, echtSitzung };
}

test("3 — die Speicherwand: die Demo sieht weder das echte Token noch einen echten Versandvorgang und schreibt nie hinein", () => {
  const { fenster, echtLokal, echtSitzung } = fensterMitSpeicher();
  assert.equal(speicherAbschirmen(fenster), true);
  assert.equal(fenster.localStorage.getItem("ce_token"), null, "das echte Token ist in der Demo unsichtbar");
  assert.equal(fenster.sessionStorage.getItem("ce_shipping_flow"), null);
  fenster.localStorage.setItem("ce_token", "demo");
  fenster.localStorage.removeItem("ce_token");
  fenster.localStorage.clear();
  fenster.sessionStorage.clear();
  assert.equal(echtLokal.getItem("ce_token"), "ECHTES-TOKEN", "der echte Speicher bleibt unberührt");
  assert.equal(echtSitzung.getItem("ce_shipping_flow"), "{\"echt\":true}");
});

test("4 — lässt der Browser den Speicher nicht ersetzen, meldet die Wand das (die Demo startet dann nicht)", () => {
  const { fenster, echtLokal } = fensterMitSpeicher(false);
  assert.equal(speicherAbschirmen(fenster), false);
  assert.equal(fenster.localStorage, echtLokal);
  // demoStart startet nur bei true: Transport und Netzwand hängen am Ergebnis der Speicherwand.
  const start = ohneKommentare(lies("demo", "demoStart.mjs"));
  const wand = start.indexOf("DEMO_ZUSTAND.abgeschirmt = speicherAbschirmen(window);");
  const bedingung = start.indexOf("if (DEMO_ZUSTAND.abgeschirmt) {");
  assert.ok(wand > 0 && bedingung > wand, "erst die Speicherwand, dann die Bedingung");
  for (const schritt of ["demoEinschalten();", "netzSperren(window);", "setzeDemoTransport("]) {
    assert.ok(start.indexOf(schritt) > bedingung, `${schritt} nur nach gelungener Abschirmung`);
  }
  const main = ohneKommentare(lies("main.jsx"));
  assert.match(main, /DEMO_ZUSTAND\.abgeschirmt \? <DemoApp \/> : <DemoNichtVerfuegbar \/>/);
});

test("5 — die Netzwand: nur Dateien der eigenen Seite; API, Anmeldung und fremde Hosts nie", () => {
  const seite = "https://confidaraexpress.de/demo/dashboard?page=shipments";
  for (const a of ["/index.html", "/assets/index-abc.js", "/favicon-v2.svg", "https://confidaraexpress.de/assets/x.css"]) {
    assert.equal(demoNetzErlaubt(a, seite), true, a);
  }
  for (const a of [
    "/api/jumingo/book", "/api/shipments/1/label", "/kunde/shipments", "/kundenbereich", "/login", "/register", "/auth/forgot-password",
    "/API/x", "https://api.confidaraexpress.de/kundenbereich", "//api.confidaraexpress.de/kunde/invoices",
    "https://preisrechner.confidaraexpress.de/", "https://beispiel.example/", "http://[",
  ]) {
    assert.equal(demoNetzErlaubt(a, seite), false, a);
  }
});

test("6 — gesperrte Anfragen beantwortet die Wand selbst; sie verlassen den Browser nie", async () => {
  const aufrufe = [];
  const fenster = { location: { href: "https://confidaraexpress.de/demo/dashboard" }, fetch: (eingabe) => { aufrufe.push(String(eingabe)); return Promise.resolve(new Response("ok")); } };
  netzSperren(fenster);
  const gesperrt = await fenster.fetch("https://api.confidaraexpress.de/kundenbereich", { headers: { Authorization: "Bearer x" } });
  assert.equal(gesperrt.status, 503);
  assert.equal((await gesperrt.json()).error, DEMO_TEXTE.keinServer);
  await fenster.fetch(new Request("https://api.confidaraexpress.de/api/jumingo/book", { method: "POST" }));
  assert.deepEqual(aufrufe, [], "keine gesperrte Anfrage erreicht das echte fetch");
  await fenster.fetch("/index.html");
  assert.deepEqual(aufrufe, ["/index.html"]);
});

test("7 — apiFetch fragt in der Demo die Demo-Datenquelle, bevor es irgendetwas anderes tut", () => {
  const client = ohneKommentare(lies("api", "client.js"));
  const kopf = client.indexOf("export async function apiFetch(pathOrUrl, options = {}) {");
  assert.ok(kopf > 0);
  const rumpf = client.slice(kopf, kopf + 400).split("\n").map((z) => z.trim()).filter(Boolean);
  assert.equal(rumpf[1], "if (demoTransport) return demoTransport(pathOrUrl, options);", "erste Anweisung von apiFetch");
  // Den Transport setzt allein der Demo-Start — kein anderes Modul.
  const setzer = [];
  for (const datei of alleQuellen()) {
    if (/setzeDemoTransport\(/.test(ohneKommentare(fs.readFileSync(datei, "utf8"))) && !datei.endsWith(path.join("api", "client.js"))) setzer.push(path.relative(SRC, datei));
  }
  assert.deepEqual(setzer, [path.join("demo", "demoStart.mjs")]);
  // main.jsx: der Demo-Start ist der erste Import.
  const main = lies("main.jsx").split("\n").filter((z) => /^import\s/.test(z));
  assert.equal(main[0].trim(), 'import { DEMO_ZUSTAND } from "./demo/demoStart.mjs";');
});

function alleQuellen(ordner = SRC, liste = []) {
  for (const e of fs.readdirSync(ordner, { withFileTypes: true })) {
    const p = path.join(ordner, e.name);
    if (e.isDirectory()) alleQuellen(p, liste);
    else if (/\.(jsx?|mjs)$/.test(e.name) && !/\.test\.mjs$/.test(e.name)) liste.push(p);
  }
  return liste;
}

/** Ruft die Demo-Datenquelle mit gesperrtem globalem fetch auf: jeder Netzversuch ließe den Test scheitern. */
async function ohneNetz(arbeit) {
  const echt = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("Netzzugriff aus der Demo-Datenquelle"); };
  try { return await arbeit(); } finally { globalThis.fetch = echt; }
}
// Die nachgestellte Antwortzeit der Demo nicht abwarten: Hier zählt der Inhalt, nicht die Uhr.
const echteWartezeit = globalThis.setTimeout;
globalThis.setTimeout = (arbeit, _ms, ...werte) => echteWartezeit(arbeit, 0, ...werte);
const anfrage = async (pfad, optionen) => {
  const r = await demoAntwort(pfad, optionen);
  const typ = r.headers.get("Content-Type") || "";
  return { status: r.status, typ, daten: typ.includes("json") ? await r.json() : new Uint8Array(await r.arrayBuffer()) };
};

test("8 — die Demo-Datenquelle: ein erfundenes Kundenkonto, alle Nummern als Simulation erkennbar, kein Netz", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const konto = await anfrage("https://api.confidaraexpress.de/kundenbereich");
    assert.equal(konto.status, 200);
    assert.equal(konto.daten.user.role, "customer");
    assert.match(konto.daten.user.email, /\.example$/);
    const sendungen = await anfrage("/kunde/shipments");
    assert.ok(sendungen.daten.shipments.length >= 3);
    for (const s of sendungen.daten.shipments) {
      if (s.order_confirmation_number) assert.match(s.order_confirmation_number, /^SIM-/);
      if (s.tracking_number) assert.match(s.tracking_number, /DEMO/);
    }
    const rechnungen = await anfrage("/kunde/invoices");
    for (const r of rechnungen.daten.invoices) assert.match(r.invoice_number, /^SIM-/);
    const pdf = await anfrage(`/kunde/invoices/${rechnungen.daten.invoices[0].id}/pdf`);
    assert.equal(pdf.typ, "application/pdf");
    assert.ok(Buffer.from(pdf.daten).toString("latin1").includes("SIMULATION"), "jedes Dokument trägt den Aufdruck SIMULATION");
  });
});

test("9 — Buchen ist eine Simulation: Testbeleg, SIM-Nummern, wirkt nur in dieser Seitenladung", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const preis = await anfrage("/api/jumingo/calculate-price", { method: "POST", body: JSON.stringify({ recipient: { country: "AT" }, packages: { packageLines: [{ quantity: 1, weight: 4 }] } }) });
    const angebot = preis.daten.tariffs[0];
    assert.match(angebot.offerId, /^DEMO/);
    const buchung = await anfrage("/api/jumingo/book", { method: "POST", body: JSON.stringify({ offerId: angebot.offerId }) });
    assert.equal(buchung.status, 201);
    assert.equal(buchung.daten.testBooking, true);
    assert.equal(buchung.daten.invoicingPhase, "test_phase");
    assert.match(buchung.daten.orderConfirmation.number, /^SIM-AB/);
    assert.match(buchung.daten.invoiceNumber, /^SIM-TB/);
    assert.equal(buchung.daten.amount, angebot.finalPrice);
    const sendungen = await anfrage("/kunde/shipments");
    assert.equal(sendungen.daten.shipments[0].order_confirmation_number, buchung.daten.orderConfirmation.number);
    const rechnungen = await anfrage("/kunde/invoices");
    assert.equal(rechnungen.daten.invoices[0].is_test_document, true);
  });
  demoZuruecksetzen();
  const neu = await anfrage("/kunde/shipments");
  assert.ok(neu.daten.shipments.every((s) => !/^SIM-AB26-0004[89]/.test(s.order_confirmation_number || "")), "Zurücksetzen verwirft die Simulation");
});

test("10 — Unbekanntes und Nichtsimuliertes: nie ein stiller Erfolg", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const schreiben = await anfrage("/api/kunde/zahlungen", { method: "POST", body: "{}" });
    assert.equal(schreiben.status, 409);
    assert.equal(schreiben.daten.code, "DEMO_NOT_AVAILABLE");
    assert.equal((await anfrage("/admin/users")).status, 404);
    assert.equal((await anfrage("/kunde/password", { method: "PATCH", body: "{}" })).status, 409, "Passwortwechsel gibt es in der Demo nicht");
    assert.equal((await anfrage("/api/kunde/email-change", { method: "POST", body: "{}" })).status, 409);
  });
  const abbruch = new AbortController();
  abbruch.abort();
  await assert.rejects(demoAntwort("/kunde/shipments", { signal: abbruch.signal }), { name: "AbortError" });
});

test("10b — Paketvergleich in der Demo: Auskunft aus denselben Beispielpreisen, vorbereiten und buchen gibt es nicht", async () => {
  demoZuruecksetzen();
  const zwei = { recipient: { country: "DE" }, packages: { packageLines: [{ quantity: 2, weight: 6, length: 30, width: 20, height: 15 }] } };
  assert.deepEqual(demoVergleich({ ...zwei, packages: { packageLines: [{ quantity: 1, weight: 6 }] } }), { available: false, reason: "single_parcel" });
  await ohneNetz(async () => {
    await anfrage("/api/jumingo/calculate-price", { method: "POST", body: JSON.stringify(zwei) });
    const r = await anfrage("/api/shipment-plans/compare", { method: "POST", body: "{}" });
    const v = readShipmentComparison(r.daten);
    assert.ok(v, "die Seite liest die Demo-Antwort wie eine echte");
    // Eine Paketart kommt flach an: aus „Neue Sendung“ unter `packages`, aus dem Rechner auf oberster Ebene.
    const flach = { packageCount: 2, weight: 6, length: 30, width: 20, height: 15 };
    for (const form of [{ recipient: { country: "DE" }, packages: flach }, { to_country: "DE", ...flach }]) {
      assert.deepEqual(demoVergleich(form).comparisons[0].separate.totals, v.comparisons[0].separate.totals);
      assert.deepEqual(demoAngebote(form).tariffs.map((t) => t.netPrice), demoAngebote(zwei).tariffs.map((t) => t.netPrice));
    }
    assert.equal(v.booking.enabled, false);
    assert.equal(v.comparisons[0].separate.guided, false);
    const ups = demoAngebote(zwei).tariffs.find((t) => t.publicCarrierId === "ups");
    assert.equal(v.comparisons[0].joint.totals.netCents, Math.round(ups.netPrice * 100), "gemeinsam = Preis der Karte darunter");
    assert.equal((await anfrage("/api/shipment-plans", { method: "POST", body: "{}" })).status, 409);
    assert.deepEqual((await anfrage("/api/shipment-plans")).daten, { plans: [] });
    assert.equal((await anfrage("/api/offers/own-pickup/status", { method: "POST", body: "{}" })).daten.offered, false);
  });
});

test("11 — Beispielangebote folgen Gewicht und Strecke, ohne Einkaufsquelle im sichtbaren Text", () => {
  const inland = demoAngebote({ recipient: { country: "DE" }, packages: { packageLines: [{ quantity: 1, weight: 2 }] } });
  const ausland = demoAngebote({ recipient: { country: "FR" }, packages: { packageLines: [{ quantity: 1, weight: 2 }] } });
  const schwer = demoAngebote({ recipient: { country: "DE" }, packages: { packageLines: [{ quantity: 2, weight: 10 }] } });
  assert.ok(ausland.tariffs[0].netPrice > inland.tariffs[0].netPrice);
  assert.ok(schwer.tariffs[0].netPrice > inland.tariffs[0].netPrice);
  for (const t of inland.tariffs) assert.equal(t.finalPrice, Math.round((t.netPrice + t.vatAmount) * 100) / 100);
  // Kein Einkaufs- oder Providername im Text der Demo (Pfadnamen der echten API ausgenommen).
  const quelle = ohneKommentare(lies("demo", "demoBackend.mjs")).replace(/"\/api\/jumingo\/[a-z/-]+"/g, '""');
  assert.doesNotMatch(quelle, /jumingo|transglobal/i);
  // Erfundene Kontaktdaten: jede E-Mail-Adresse auf .example.
  for (const m of quelle.matchAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g)) assert.match(m[0], /\.example$/, m[0]);
});

test("12 — die Demo rendert nur Kundenseiten der echten Anwendung, nie Anmeldung, Admin oder Partner", () => {
  const demo = ohneKommentare(lies("demo", "DemoApp.jsx"));
  const app = ohneKommentare(lies("App.jsx"));
  const pfade = [...demo.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== "*");
  assert.deepEqual(pfade.sort(), ["/booking", "/calculator", "/dashboard", "/inventory/orders/:id", "/inventory/products/:id", "/login"].sort());
  for (const p of pfade) assert.ok(app.includes(`path="${p}"`), `${p} ist eine Route der echten Anwendung`);
  // /login führt in der Demo nur zum Ende der Demo — nie zur echten Anmeldung.
  assert.match(demo, /<Route path="\/login" element=\{<ContentErrorBoundary bereich="demo"><DemoEnde \/><\/ContentErrorBoundary>\} \/>/);
  const importe = [...demo.matchAll(/import\(?\s*[^"']*["']([^"']+)["']/g)].map((m) => m[1]);
  for (const i of importe) assert.doesNotMatch(i, /AuthPage|admin|Admin|partner|Partner/, i);
  // Alles außerhalb des Kundenbereichs verlässt die Demo mit einer neuen Seitenladung.
  assert.match(demo, /window\.location\.replace\(/);
  assert.match(demo, /robots\.content = "noindex";/);
  // Die echte Anwendung lädt /demo neu, statt es im angemeldeten Router zu zeigen.
  assert.match(app, /<Route path="\/demo\/\*" element=\{<DemoNeuLaden \/>\} \/>/);
});

test("13 — die Buchungsbestätigung sagt in der Demo, dass nichts beauftragt und keine E-Mail versendet wurde", () => {
  const schritt = ohneKommentare(lies("components", "booking", "BookingSuccessStep.jsx"));
  // Phase 1 (Variante A): der Bestätigungskopf ist ein eigener Baustein — die Demo-Aussagen stehen dort.
  const kopf = ohneKommentare(lies("components", "booking", "BookingSuccessHero.jsx"));
  assert.match(schritt, /const demo = istDemo\(\);/);
  assert.match(schritt, /<BookingSuccessHero\s+demo=\{demo\}/);
  assert.match(kopf, /\{DEMO_TEXTE\.buchungSimuliert\}/);
  assert.match(kopf, /\{demo \? DEMO_TEXTE\.buchungTitel : T\.title\}/);
  assert.match(schritt, /demo \? DEMO_TEXTE\.keineEmail :/);
  // Außerhalb der Demo unverändert: „Gebucht" und „Sendung erfolgreich gebucht!" — jetzt als einzige h1 der Seite.
  assert.match(kopf, /<span className="badge badge--info bsx-status">\{DEMO_TEXTE\.buchungMarke\}<\/span>/);
  assert.match(kopf, /<h1 className="booking-success-title" id="bsx-titel" tabIndex=\{-1\} ref=\{titelRef\}>/);
  assert.equal(BOOKING_SUCCESS_TEXT.status, "Gebucht");
  assert.equal(BOOKING_SUCCESS_TEXT.title, "Sendung erfolgreich gebucht!");
  assert.match(DEMO_TEXTE.buchungSimuliert, /^Simulation: /);
  assert.match(DEMO_TEXTE.buchungSimuliert, /keine Kosten/);
  assert.match(DEMO_TEXTE.buchungSimuliert, /keine E-Mail/);
});

test("14 — Router-Pfade stammen aus dem Router, nie aus window.location (sonst doppelte Basis unter /demo)", () => {
  const verstoesse = [];
  for (const datei of alleQuellen()) {
    const text = ohneKommentare(fs.readFileSync(datei, "utf8"));
    if (/navigate\(\s*window\.location\.pathname/.test(text) || /<Navigate[^>]*to=\{window\.location/.test(text)) verstoesse.push(path.relative(SRC, datei));
  }
  assert.deepEqual(verstoesse, []);
});

test("15 — Wege aus der Demo bleiben auf der eigenen Domain (kein offener Weiterleiter über „//“ oder „\“)", async () => {
  const { demoAusgangsziel } = await import("./demoModus.mjs");
  const herkunft = "https://confidaraexpress.de";
  const RS = String.fromCharCode(92); // Rückstrich
  assert.equal(demoAusgangsziel("/impressum", "?a=1", "#b", herkunft), "/impressum?a=1#b");
  assert.equal(demoAusgangsziel("//evil.example/login", "", "", herkunft), "/evil.example/login");
  assert.equal(demoAusgangsziel(`/${RS}evil.example`, "", "", herkunft), "/evil.example");
  assert.equal(demoAusgangsziel(`${RS}${RS}evil.example/x`, "?q=1", "", herkunft), "/evil.example/x?q=1");
  assert.equal(demoAusgangsziel("", "", "", herkunft), "/");
  assert.equal(demoAusgangsziel(undefined, undefined, undefined, herkunft), "/");
  // Beide Ausstiege nutzen den Helfer: der Fangweg der Demo und das Neuladen der Anwendung.
  assert.match(ohneKommentare(lies("demo", "DemoApp.jsx")), /window\.location\.replace\(demoAusgangsziel\(pathname, search, hash, window\.location\.origin\)\)/);
  assert.match(ohneKommentare(lies("App.jsx")), /window\.location\.replace\(demoAusgangsziel\(pathname, search, hash, window\.location\.origin\)\)/);
});

test("16 — „/DEMO“ ist die Demo wie „/demo“ (die Route der Anwendung unterscheidet nicht, sonst endloses Neuladen)", () => {
  for (const p of ["/DEMO", "/Demo/dashboard", "/demo/BOOKING"]) assert.equal(istDemoPfad(p), true, p);
  assert.equal(istDemoPfad("/DEMONSTRATION"), false);
});

test("17 — Lieferscheine in der Demo: jede Art sichtbar, Dokumente als SIMULATION, Ändern nie ein stiller Erfolg", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const liste = await anfrage("/api/kunde/delivery-notes?limit=25");
    assert.equal(liste.status, 200);
    const arten = new Set(liste.daten.items.map((r) => (r.effective ? `${r.effective.source}/${r.effective.origin}` : "keiner")));
    for (const art of ["confidara/confidara", "own/upload", "own/template", "keiner"]) assert.ok(arten.has(art), `Art fehlt: ${art}`);
    for (const r of liste.daten.items) {
      assert.match(r.orderConfirmationNumber, /^SIM-/);
      if (r.confidaraNumber) assert.match(r.confidaraNumber, /^SIM-/);
    }
    const eigene = await anfrage("/api/kunde/delivery-notes?source=own");
    assert.ok(eigene.daten.items.length > 0 && eigene.daten.items.every((r) => r.effective && r.effective.source === "own"));
    const suche = await anfrage("/api/kunde/delivery-notes?q=LS-58421");
    assert.equal(suche.daten.items.length, 1);

    const mitVerlauf = liste.daten.items.find((r) => r.versionCount > 1);
    const verlauf = await anfrage(`/api/shipments/${mitVerlauf.shipmentId}/delivery-notes`);
    assert.equal(verlauf.status, 200);
    assert.ok(verlauf.daten.versions.some((v) => v.withdrawnAt), "ein zurückgezogener Stand zeigt den Verlauf");
    assert.equal(verlauf.daten.versions.filter((v) => v.effective).length, 1);

    const mitLs = liste.daten.items.find((r) => r.effective);
    const dok = await anfrage(`/api/shipments/${mitLs.shipmentId}/delivery-note`);
    assert.equal(dok.typ, "application/pdf");
    assert.ok(Buffer.from(dok.daten).toString("latin1").includes("SIMULATION"), "der Lieferschein trägt den Aufdruck SIMULATION");
    const ohne = liste.daten.items.find((r) => !r.effective);
    assert.equal((await anfrage(`/api/shipments/${ohne.shipmentId}/delivery-note`)).status, 404);

    for (const [pfad, methode] of [
      [`/api/shipments/${ohne.shipmentId}/delivery-notes/uploads`, "POST"],
      [`/api/shipments/${mitLs.shipmentId}/delivery-notes/from-template`, "POST"],
      [`/api/shipments/${mitVerlauf.shipmentId}/delivery-notes/versions/1/withdraw`, "POST"],
      ["/api/kunde/delivery-note-template", "POST"],
      ["/api/kunde/delivery-note-template/draft", "PATCH"],
    ]) {
      const r = await anfrage(pfad, { method: methode, body: "{}" });
      assert.equal(r.status, 409, `${methode} ${pfad}`);
      assert.equal(r.daten.code, "DEMO_NOT_AVAILABLE");
    }
    const vorlage = await anfrage("/api/kunde/delivery-note-template");
    assert.equal(vorlage.daten.active.pageCount, 2);
    const muster = await anfrage("/api/kunde/delivery-note-template/active/preview");
    assert.ok(Buffer.from(muster.daten).toString("latin1").includes("SIMULATION"));
  });
});

test("18 — P2: die Demo ist vor dem ersten Bild gekennzeichnet, und jeder Rückweg zum Preisrechner trägt ?von=demo", () => {
  // data-ce-demo setzt der Demo-Start nach dem Einschalten, vor dem ersten Rendern (vorher erst ein Effekt von
  // DemoApp) — nur bei gelungener Abschirmung.
  const start = ohneKommentare(lies("demo", "demoStart.mjs"));
  const bedingung = start.indexOf("if (DEMO_ZUSTAND.abgeschirmt) {");
  const ein = start.indexOf("demoEinschalten();");
  const kennzeichen = start.indexOf('window.document.documentElement.setAttribute("data-ce-demo", "");');
  assert.ok(bedingung > 0 && ein > bedingung && kennzeichen > ein, "data-ce-demo erst nach dem Einschalten, nur abgeschirmt");
  assert.ok(kennzeichen < start.indexOf("setzeDemoTransport("), "die Kennzeichnung steht vor dem Transport");

  // Der Preisrechner fragt nach der Demo nicht noch einmal (public-calculator/demoHinweis.mjs).
  assert.equal(DEMO_ZIELE.preisrechner, "https://preisrechner.confidaraexpress.de/?von=demo");
  assert.match(ohneKommentare(lies("demo", "DemoLeiste.jsx")),
    /aria-label=\{DEMO_TEXTE\.beenden\} href=\{DEMO_ZIELE\.preisrechner\}>\s*<span className="demo-leiste-lang">\{DEMO_TEXTE\.beenden\}<\/span>/);
  assert.match(ohneKommentare(lies("demo", "DemoApp.jsx")), /href=\{DEMO_ZIELE\.preisrechner\}>Zum Preisrechner<\/a>/);
  assert.match(ohneKommentare(lies("main.jsx")), /href=\{DEMO_ZIELE\.preisrechner\}>Zum Preisrechner<\/a>/);
  for (const datei of [["demo", "DemoLeiste.jsx"], ["demo", "DemoApp.jsx"], ["main.jsx"]]) {
    assert.doesNotMatch(ohneKommentare(lies(...datei)), /preisrechner\.confidaraexpress\.de/, `${datei.join("/")}: Rückweg ohne ?von=demo`);
  }
});

// ── Vier Bereiche (2026-12-29): Zeiten, Buchung ohne Ersatzpreis, Filter wie am Server ───────────────────────

const POST = (body) => ({ method: "POST", body: JSON.stringify(body) });
const ANFRAGE_4KG = { from_country: "DE", from_zip: "70173", to_country: "DE", to_zip: "10115", packageCount: 1, weight: 4, length: 30, width: 20, height: 15 };

/** Alle Zeitangaben einer Antwort, die Geschehenes beschreiben (Schlüssel und Wert). */
const GESCHEHEN = new Set(["created_at", "createdAt", "booked_at", "bookedAt", "updatedAt", "updated_at", "delivered_at", "last_tracked_at",
  "issued_at", "issuedAt", "paid_at", "readAt", "withdrawnAt", "activatedAt", "monthly_shipment_volume_updated_at"]);
function geschehenes(wert, liste = [], pfad = "") {
  if (Array.isArray(wert)) wert.forEach((v, i) => geschehenes(v, liste, `${pfad}[${i}]`));
  else if (wert && typeof wert === "object") {
    for (const [k, v] of Object.entries(wert)) {
      if (GESCHEHEN.has(k) && typeof v === "string") liste.push([`${pfad}.${k}`, new Date(v).getTime()]);
      else if (k === "dateTime" && v && v.date) liste.push([`${pfad}.${k}`, new Date(`${v.date}T${v.time || "00:00:00"}`).getTime()]);
      else geschehenes(v, liste, `${pfad}.${k}`);
    }
  }
  return liste;
}

test("19 — Geschehenes liegt nie in der Zukunft, zu keiner Uhrzeit und an keinem Wochentag", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  // Kurz nach Mitternacht, am Morgen, tags und spät; Dienstag, Montag, Sonntag, Monats- und Jahreswechsel.
  const uhren = [[2026, 11, 29, 0, 10], [2026, 11, 29, 8, 30], [2026, 11, 28, 0, 10], [2026, 11, 27, 8, 30], [2027, 0, 1, 0, 10], [2026, 11, 29, 23, 50], [2026, 11, 29, 14, 5]];
  for (const uhr of uhren) {
    const jetzt = new Date(...uhr).getTime();
    t.mock.timers.setTime(jetzt);
    demoZuruecksetzen();
    const sendungen = (await anfrage("/kunde/shipments")).daten.shipments;
    const antworten = [sendungen];
    for (const pfad of ["/kunde/invoices", "/kunde/notifications", "/kunde/support-requests", "/kunde/support-requests/12", "/api/kunde/orders", "/api/kunde/orders/500",
      "/api/kunde/inventory/movements", "/api/kunde/inventory/balances", "/api/kunde/products", "/api/kunde/form-drafts", "/api/kunde/delivery-notes", "/kundenbereich"]) {
      antworten.push((await anfrage(pfad)).daten);
    }
    for (const s of sendungen) antworten.push((await anfrage(`/api/shipments/${s.id}/tracking`)).daten, (await anfrage(`/api/shipments/${s.id}/delivery-notes`)).daten);
    const spaeter = geschehenes(antworten).filter(([, ms]) => !(ms <= jetzt));
    assert.deepEqual(spaeter, [], `${new Date(jetzt)}: ${JSON.stringify(spaeter.slice(0, 4))}`);
    // Reihenfolge der Liste und des Verlaufs: neueste Sendung zuerst, Ereignisse aufsteigend.
    const zeiten = sendungen.map((s) => new Date(s.created_at).getTime());
    assert.deepEqual(zeiten, [...zeiten].sort((a, b) => b - a), "Sendungen absteigend nach Buchung");
  }
});

test("20 — der Verlauf jeder Beispielsendung ist aufsteigend, passt zum Stand und beginnt nicht vor der Buchung", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 0 });
  for (const uhr of [[2026, 11, 29, 0, 10], [2026, 11, 28, 8, 30], [2026, 11, 27, 17, 0]]) {
    t.mock.timers.setTime(new Date(...uhr).getTime());
    demoZuruecksetzen();
    for (const s of (await anfrage("/kunde/shipments")).daten.shipments) {
      const v = (await anfrage(`/api/shipments/${s.id}/tracking`)).daten;
      const events = v.trackingLegs[0].events;
      const ms = events.map((e) => new Date(`${e.dateTime.date}T${e.dateTime.time}`).getTime());
      assert.ok(events.length >= 1, String(s.id));
      assert.deepEqual(ms, [...ms].sort((a, b) => a - b), `aufsteigend: ${s.id}`);
      assert.ok(ms[0] >= Math.floor(new Date(s.booked_at).getTime() / 60000) * 60000, `nicht vor der Buchung: ${s.id}`);
      assert.equal(v.trackingStatus, s.tracking_status, `Stand der Liste = Stand des Verlaufs: ${s.id}`);
      if (s.tracking_status === "delivered") {
        assert.equal(events.at(-1).status, "delivered");
        assert.equal(new Date(s.delivered_at).getTime(), ms.at(-1), "Zustellzeit = letztes Ereignis");
      }
      const offen = (await anfrage(`/api/tracking/public/${s.tracking_number}`)).daten;
      assert.equal(offen.trackingLegs[0].events.length, events.length, "dieselbe Auskunft über die Nummer");
      assert.equal(Object.hasOwn(offen, "shipmentId"), false);
    }
  }
});

test("21 — buchen: ohne das gewählte Angebot nie ein Ersatzpreis, sondern eine klare Ablehnung", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const vorher = (await anfrage("/kunde/shipments")).daten.shipments.length;
    for (const body of [{}, { offerId: null }, { offerId: "DEMO0000000000000000000000000002" }, { offerId: "constructor" }]) {
      const r = await anfrage("/api/jumingo/book", POST(body));
      assert.equal(r.status, 409, JSON.stringify(body));
      assert.equal(r.daten.code, "OFFER_NOT_BOOKABLE", "die Seite bietet dafür die Neuberechnung an");
    }
    // Ein Angebot mit offener Pflichtangabe ist noch nicht buchbar.
    const liste = (await anfrage("/api/jumingo/calculate-price", POST(ANFRAGE_4KG))).daten.tariffs;
    const offen = liste.find((a) => a.bookable === false);
    assert.equal((await anfrage("/api/jumingo/book", POST({ offerId: offen.offerId }))).daten.code, "OFFER_NOT_BOOKABLE");
    // Ein anderer als der gezeigte Preis wird nie still gebucht.
    const ups = liste.find((a) => a.publicCarrierId === "ups");
    const anders = await anfrage("/api/jumingo/book", POST({ offerId: ups.offerId, price_final: 1.11 }));
    assert.equal(anders.status, 409);
    assert.deepEqual([anders.daten.code, anders.daten.oldPrice, anders.daten.newPrice], ["PRICE_CHANGED", 1.11, ups.finalPrice]);
    assert.equal((await anfrage("/kunde/shipments")).daten.shipments.length, vorher, "nichts davon ist gebucht");
  });
});

test("22 — die gebuchte Sendung trägt Anbieter, Dienst, Preis, Gewicht, Absender und Empfänger der Buchung", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const liste = (await anfrage("/api/jumingo/calculate-price", POST(ANFRAGE_4KG))).daten.tariffs;
    const dpd = liste.find((a) => a.publicCarrierId === "dpd");
    const sender = { company: "Muster Logistik GmbH", city: "Stuttgart", country: "DE" };
    const recipient = { company: "Studio Beispiel", city: "Berlin", country: "DE" };
    const r = await anfrage("/api/jumingo/book", POST({ offerId: dpd.offerId, price_final: dpd.finalPrice, weight: "4", sender, recipient, referenceNumber: "WEB-1" }));
    assert.equal(r.status, 201);
    const s = (await anfrage("/kunde/shipments")).daten.shipments[0];
    assert.deepEqual([s.selected_carrier, s.applied_tariff_display_name, s.price_final, s.weight, s.reference_number],
      ["dpd", dpd.publicServiceName, dpd.finalPrice, 4, "WEB-1"]);
    assert.equal(s.recipient_address.city, "Berlin");
    assert.equal(s.sender_address.city, "Stuttgart");
    assert.ok(s.booked_at);
    const v = (await anfrage(`/api/shipments/${s.id}/tracking`)).daten;
    assert.equal(v.trackingLegs[0].events.length, 1, "gerade gebucht: nur angekündigt");
    const rechnung = (await anfrage("/kunde/invoices")).daten.invoices[0];
    assert.equal(rechnung.gross_amount, dpd.finalPrice);
  });
  demoZuruecksetzen();
});

test("23 — Rechnungen: Filter offen, überfällig, bezahlt mit Bestätigung wie am Server; Beträge wie ihre Sendungen", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const alle = (await anfrage("/kunde/invoices")).daten;
    assert.equal(alle.filter, undefined, "ohne Filter keine Bestätigung");
    const arten = { open: (r) => r.status !== "paid", overdue: (r) => r.is_overdue, paid: (r) => r.status === "paid" };
    for (const [status, gilt] of Object.entries(arten)) {
      const r = (await anfrage(`/kunde/invoices?limit=50&status=${status}`)).daten;
      assert.ok(r.invoices.length > 0 && r.invoices.length < alle.invoices.length, status);
      assert.deepEqual(r.invoices.map((x) => x.id), alle.invoices.filter(gilt).map((x) => x.id), status);
      assert.deepEqual(r.filter, { status, total: r.invoices.length });
      assert.deepEqual(r.summary, alle.summary, "die Summen gelten immer für alle Rechnungen");
    }
    const falsch = await anfrage("/kunde/invoices?status=constructor");
    assert.deepEqual([falsch.status, falsch.daten.code], [400, "INVOICES_STATUS_INVALID"]);
    // Rechnung und Sendung mit derselben laufenden Nummer nennen denselben Betrag.
    const sendungen = new Map((await anfrage("/kunde/shipments")).daten.shipments.map((s) => [s.order_confirmation_number.slice(-5), s.price_final]));
    for (const r of alle.invoices) assert.equal(r.gross_amount, sendungen.get(r.invoice_number.slice(-5)), r.invoice_number);
  });
});

test("24 — Sendungen: genau eine Sendung über ?id=, unbekannt ergibt eine leere Liste, Unsinn einen Fehler", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const eine = (await anfrage("/kunde/shipments?id=7003")).daten;
    assert.deepEqual(eine.shipments.map((s) => s.id), [7003]);
    assert.deepEqual(eine.filter, { id: 7003, total: 1 });
    const keine = (await anfrage("/kunde/shipments?id=999999")).daten;
    assert.deepEqual([keine.shipments, keine.filter], [[], { id: 999999, total: 0 }]);
    for (const q of ["id=0", "id=-1", "id=abc", "id=7003&kpi=active"]) {
      const r = await anfrage(`/kunde/shipments?${q}`);
      assert.deepEqual([r.status, r.daten.code], [400, "SHIPMENTS_ID_INVALID"], q);
    }
    for (const s of (await anfrage("/kunde/shipments")).daten.shipments) {
      assert.ok(s.booked_at, "Buchungszeitpunkt");
      assert.ok(s.applied_tariff_display_name, "Dienstname");
    }
  });
});

test("25 — Lager: Suche, Mindestbestand, Lager, Typ, Artikel und Zeitraum wirken", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const namen = async (pfad, feld, was = "sku") => (await anfrage(pfad)).daten[feld].map((x) => x[was]);
    assert.deepEqual(await namen("/api/kunde/products?q=scanner", "products"), ["ML-1001"]);
    assert.deepEqual(await namen("/api/kunde/products?q=ml-1003", "products"), ["ML-1003"]);
    assert.deepEqual(await namen("/api/kunde/products?lowStock=true", "products"), ["ML-1002"]);
    assert.equal((await namen("/api/kunde/products?status=active", "products")).length, 4);
    assert.deepEqual(await namen("/api/kunde/products?status=inactive", "products"), []);
    assert.equal((await anfrage("/api/kunde/products?status=kaputt")).status, 400);
    assert.deepEqual(await namen("/api/kunde/inventory/balances?q=etiketten", "balances"), ["ML-1002", "ML-1003"]);
    assert.deepEqual(await namen("/api/kunde/inventory/balances?lowStock=true", "balances"), ["ML-1002"]);
    assert.deepEqual(await namen("/api/kunde/inventory/balances?warehouseId=99", "balances"), []);
    assert.deepEqual(await namen("/api/kunde/inventory/balances?q=gibtesnicht", "balances"), []);

    const alle = (await anfrage("/api/kunde/inventory/movements")).daten.movements;
    assert.ok(alle.length >= 4);
    const erlaubt = ["RECEIPT", "SHIPMENT", "ADJUSTMENT_IN", "ADJUSTMENT_OUT", "DAMAGE", "RETURN", "TRANSFER_IN", "TRANSFER_OUT"];
    for (const m of alle) assert.ok(erlaubt.includes(m.type), `Bewegungstyp des Servers: ${m.type}`);
    const wareneingaenge = (await anfrage("/api/kunde/inventory/movements?type=RECEIPT")).daten.movements;
    assert.ok(wareneingaenge.length > 0 && wareneingaenge.length < alle.length && wareneingaenge.every((m) => m.type === "RECEIPT"));
    const einArtikel = (await anfrage("/api/kunde/inventory/movements?productId=102")).daten.movements;
    assert.ok(einArtikel.length > 0 && einArtikel.every((m) => m.productId === "102"));
    const tag = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
    const juengster = tag(alle[0].createdAt);
    const abTag = (await anfrage(`/api/kunde/inventory/movements?from=${juengster}&to=${juengster}`)).daten.movements;
    assert.deepEqual(abTag.map((m) => m.id), alle.filter((m) => tag(m.createdAt) === juengster).map((m) => m.id), "„bis“ schließt den Tag ein");
    assert.equal((await anfrage("/api/kunde/inventory/movements?type=CONSTRUCTOR")).status, 400);
    assert.equal((await anfrage("/api/kunde/inventory/movements?from=gestern")).status, 400);
  });
});

test("26 — Aufträge: Status, „versandbereit“ und Suche wirken; das Detail nennt Mengen, Sendung und Inhalt", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const status = async (q) => (await anfrage(`/api/kunde/orders?${q}`)).daten.orders.map((o) => o.status);
    assert.deepEqual(new Set(await status("")), new Set(["open", "partially_shipped", "shipped"]));
    for (const s of ["open", "partially_shipped", "shipped"]) assert.deepEqual(new Set(await status(`status=${s}`)), new Set([s]));
    assert.deepEqual(await status("status=cancelled"), []);
    assert.deepEqual(new Set(await status("status=shippable")), new Set(["open", "partially_shipped"]));
    assert.equal((await anfrage("/api/kunde/orders?status=alle")).status, 400);
    assert.equal((await status("q=web-4471")).length, 1);
    assert.equal((await status("q=nordhafen")).length, 1);
    assert.equal((await status("q=gibtesnicht")).length, 0);

    const uebersicht = (await anfrage("/api/kunde/inventory/overview")).daten;
    assert.equal(uebersicht.openOrders, (await status("status=shippable")).length, "Kennzahl = Zielliste");
    assert.equal(uebersicht.lowStockCount, (await anfrage("/api/kunde/inventory/balances?lowStock=true")).daten.balances.length);

    const produkte = new Map((await anfrage("/api/kunde/products")).daten.products.map((p) => [p.id, { reserviert: 0, stock: p.stock }]));
    for (const kopf of (await anfrage("/api/kunde/orders")).daten.orders) {
      const d = (await anfrage(`/api/kunde/orders/${kopf.id}`)).daten;
      const summe = (feld) => d.items.reduce((s, p) => s + p[feld], 0);
      assert.equal(d.items.length, kopf.itemCount, kopf.orderNumber);
      assert.deepEqual([summe("quantity"), summe("reservedQuantity"), summe("shippedQuantity")], [kopf.totalQuantity, kopf.openQuantity, kopf.shippedQuantity], kopf.orderNumber);
      for (const p of d.items) produkte.get(p.productId).reserviert += p.reservedQuantity;
      const versendet = d.shipments.flatMap((s) => s.items).reduce((s, p) => s + p.quantity, 0);
      assert.equal(versendet, kopf.shippedQuantity, "Inhalt der Sendungen = versendete Menge");
      for (const s of d.shipments) {
        const liste = (await anfrage(`/kunde/shipments?id=${s.id}`)).daten.shipments[0];
        assert.ok(liste, "die verknüpfte Sendung steht in der Sendungsliste");
        assert.deepEqual([s.customerStatus, s.orderConfirmationNumber, s.trackingNumber, s.bookedAt], [liste.customer_status, liste.order_confirmation_number, liste.tracking_number, liste.booked_at]);
      }
    }
    for (const [id, p] of produkte) assert.equal(p.stock.reserved, p.reserviert, `Reservierung von ${id} = Summe der offenen Aufträge`);
  });
});

test("27 — Einbuchen, Korrigieren und Sperren wirken im Demo-Speicher: Bestand, Verlauf und Kennzahl", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const bestand = async (id) => (await anfrage("/api/kunde/inventory/balances")).daten.balances.find((b) => b.productId === id);
    const vorher = await bestand("102");
    const ein = await anfrage("/api/kunde/inventory/receipt", POST({ productId: "102", quantity: 10, note: "Nachlieferung" }));
    assert.equal(ein.status, 201);
    assert.equal(ein.daten.balance.onHand, vorher.onHand + 10);
    const neu = (await anfrage("/api/kunde/inventory/movements")).daten.movements[0];
    assert.deepEqual([neu.type, neu.quantity, neu.onHandAfter, neu.note], ["RECEIPT", 10, vorher.onHand + 10, "Nachlieferung"]);
    assert.equal((await bestand("102")).lowStock, false, "der Mindestbestand ist wieder erreicht");

    const gleich = await anfrage("/api/kunde/inventory/adjustment", POST({ productId: "102", countedQuantity: vorher.onHand + 10, reason: "stocktake" }));
    assert.deepEqual([gleich.status, gleich.daten.unchanged, gleich.daten.movementId], [200, true, null], "keine Abweichung, keine Bewegung");
    const korrektur = await anfrage("/api/kunde/inventory/adjustment", POST({ productId: "102", countedQuantity: vorher.onHand + 7, reason: "damaged" }));
    assert.equal(korrektur.status, 201);
    const zweite = (await anfrage("/api/kunde/inventory/movements?productId=102")).daten.movements[0];
    assert.deepEqual([zweite.type, zweite.quantity, zweite.reason], ["DAMAGE", -3, "damaged"]);

    const gesperrt = await anfrage("/api/kunde/inventory/block", POST({ productId: "102", quantity: 5, reason: "inspection" }));
    assert.equal(gesperrt.daten.balance.blocked, 5);
    assert.equal(gesperrt.daten.balance.available, vorher.available + 7 - 5);
    assert.equal((await anfrage("/api/kunde/inventory/unblock", POST({ productId: "102", quantity: 6 }))).status, 409, "mehr als gesperrt geht nicht");
    assert.equal((await anfrage("/api/kunde/inventory/unblock", POST({ productId: "102", quantity: 5 }))).daten.balance.blocked, 0);

    for (const [pfad, body, code] of [
      ["receipt", { productId: "102", quantity: 0 }, "INVALID_QUANTITY"],
      ["receipt", { productId: "102", quantity: "zehn" }, "INVALID_QUANTITY"],
      ["receipt", { productId: "constructor", quantity: 1 }, "PRODUCT_NOT_FOUND"],
      ["adjustment", { productId: "102", countedQuantity: 1 }, "INSUFFICIENT_STOCK"],
      ["block", { productId: "102", quantity: 9999, reason: "inspection" }, "INSUFFICIENT_STOCK"],
    ]) {
      const r = await anfrage(`/api/kunde/inventory/${pfad}`, POST(body));
      assert.ok(r.status >= 400 && r.status < 500, `${pfad} ${JSON.stringify(body)}`);
      assert.equal(r.daten.code, code, `${pfad} ${JSON.stringify(body)}`);
    }
  });
  demoZuruecksetzen();
});

test("27b — Teilversand in der Demo: zehn offen, vier, dann sechs; Teilstatus, Sendungen mit ihrem Inhalt, zehn abgebucht", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const vorlage = async () => (await anfrage("/api/kunde/orders/501/shipping-prefill")).daten;
    const auftrag = async () => (await anfrage("/api/kunde/orders/501")).daten;
    const bestand = async () => { const s = (await anfrage("/api/kunde/products/101")).daten.product.stock; return [s.onHand, s.reserved]; };
    const rechne = (items) => anfrage("/api/jumingo/calculate-price", POST({ packageLines: [{ quantity: 1, weight: 4, length: 30, width: 20, height: 10 }],
      sender: { country: "DE", postalCode: "70173" }, recipient: { country: "DE", postalCode: "10115" }, inventory: { orderId: "501", ...(items ? { items } : {}) } }));
    const buche = async (items) => {
      const r = await rechne(items);
      assert.equal(r.status, 200, JSON.stringify(r.daten));
      const t = r.daten.tariffs.find((x) => x.bookable);
      return anfrage("/api/jumingo/book", POST({ offerId: t.offerId, price_final: t.finalPrice }));
    };
    const v = await vorlage();
    assert.equal(v.partialSelection, true);
    assert.deepEqual(v.items.map((p) => [p.orderItemId, p.orderedQuantity, p.shippedQuantity, p.quantity, p.inBooking]), [["5011", 10, 0, 10, false], ["5012", 2, 0, 2, false]]);
    const [start, reserviert] = await bestand();

    // Unbrauchbar, zu viel, fremde Position, veralteter Rest: abgelehnt, nichts ändert sich.
    for (const [items, status, code] of [
      [[], 400, "INVALID_QUANTITY"], [[{ orderItemId: "5011", quantity: 0 }], 400, "INVALID_QUANTITY"],
      [[{ orderItemId: "5011", quantity: 1 }, { orderItemId: "5011", quantity: 1 }], 400, "INVALID_QUANTITY"],
      [[{ orderItemId: "5011", quantity: 11 }], 409, "ORDER_REMAINDER_CHANGED"], [[{ orderItemId: "4991", quantity: 1 }], 409, "ORDER_REMAINDER_CHANGED"],
      [[{ orderItemId: "5011", quantity: 4, expectedOpen: 9 }], 409, "ORDER_REMAINDER_CHANGED"],
    ]) {
      const r = await rechne(items);
      assert.deepEqual([r.status, r.daten.code], [status, code], JSON.stringify(items));
    }
    assert.deepEqual(await bestand(), [start, reserviert]);

    assert.equal((await buche([{ orderItemId: "5011", quantity: 4, expectedOpen: 10 }])).status, 201);
    let d = await auftrag();
    assert.deepEqual([d.order.status, d.items.map((p) => [p.shippedQuantity, p.reservedQuantity])], ["partially_shipped", [[4, 6], [0, 2]]]);
    assert.deepEqual(d.shipments.map((s) => s.items.map((p) => p.quantity)), [[4]]);
    assert.deepEqual(await bestand(), [start - 4, reserviert - 4]);

    assert.equal((await buche([{ orderItemId: "5011", quantity: 6, expectedOpen: 6 }])).status, 201);
    assert.equal((await rechne([{ orderItemId: "5011", quantity: 3, expectedOpen: 6 }])).daten.code, "ORDER_REMAINDER_CHANGED");

    // Zwischen Preisberechnung und Buchung storniert: Die Buchung wird abgelehnt, nichts geht ab.
    const andere = (await anfrage("/api/kunde/orders", POST({ recipient: { streetAndNumber: "Musterweg 1", postalCode: "10115", city: "Berlin", country: "DE" }, items: [{ productId: "101", quantity: 3 }] }))).daten;
    const alt = await rechne([{ orderItemId: andere.items[0].id, quantity: 1 }]);
    assert.equal(alt.status, 409, "eine Position eines anderen Auftrags passt nicht zu diesem");
    const passend = await anfrage("/api/jumingo/calculate-price", POST({ packageLines: [{ quantity: 1, weight: 4, length: 30, width: 20, height: 10 }],
      sender: { country: "DE", postalCode: "70173" }, recipient: { country: "DE", postalCode: "10115" }, inventory: { orderId: andere.order.id, items: [{ orderItemId: andere.items[0].id, quantity: 1 }] } }));
    await anfrage(`/api/kunde/orders/${andere.order.id}/cancel`, POST({}));
    const zuSpaet = passend.daten.tariffs.find((x) => x.bookable);
    const abgelehnt = await anfrage("/api/jumingo/book", POST({ offerId: zuSpaet.offerId, price_final: zuSpaet.finalPrice }));
    assert.deepEqual([abgelehnt.status, abgelehnt.daten.code], [409, "ORDER_REMAINDER_CHANGED"]);
    // Vollversand ohne Auswahl nimmt den Rest der zweiten Position.
    assert.equal((await buche(null)).status, 201);
    d = await auftrag();
    assert.deepEqual([d.order.status, d.order.openQuantity, d.shipments.length], ["shipped", 0, 3]);
    assert.deepEqual(d.shipments.map((s) => s.items.map((p) => p.quantity)), [[2], [6], [4]], "je Sendung ihr eigener Inhalt, neueste zuerst");
    assert.deepEqual(await bestand(), [start - 10, reserviert - 10]);
    const bewegt = (await anfrage("/api/kunde/inventory/movements?productId=101&type=SHIPMENT")).daten.movements.map((m) => m.quantity);
    assert.deepEqual(bewegt.slice(0, 2), [-6, -4]);
    assert.equal((await anfrage("/api/kunde/orders/501/shipping-prefill")).status, 409);
  });
  demoZuruecksetzen();
});

test("28 — ein Auftrag reserviert Bestand, lässt sich vorbereiten und stornieren; ohne Deckung entsteht keiner", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const artikel = async (id) => (await anfrage(`/api/kunde/products/${id}`)).daten.product.stock;
    const empfaenger = { company: "Studio Beispiel GmbH", firstName: "Erika", lastName: "Beispiel", fullName: "Erika Beispiel", streetAndNumber: "Musterweg 1", postalCode: "10115", city: "Berlin", country: "DE" };
    const vorher = await artikel("104");
    const neu = await anfrage("/api/kunde/orders", POST({ recipient: empfaenger, customerReference: "WEB-9", items: [{ productId: "104", quantity: 3 }, { productId: "101", quantity: 1 }] }));
    assert.equal(neu.status, 201);
    assert.match(neu.daten.order.orderNumber, /^SIM-AU/);
    assert.deepEqual([neu.daten.order.status, neu.daten.order.itemCount, neu.daten.order.openQuantity], ["open", 2, 4]);
    assert.equal((await artikel("104")).reserved, vorher.reserved + 3);
    assert.equal((await anfrage("/api/kunde/orders")).daten.orders[0].id, neu.daten.order.id, "der neue Auftrag steht oben");
    const vorlage = (await anfrage(`/api/kunde/orders/${neu.daten.order.id}/shipping-prefill`)).daten;
    assert.equal(vorlage.recipient.lastName, "Beispiel");
    assert.equal(vorlage.suggestedWeightKg, 3 * 3.5 + 0.4);
    assert.equal(vorlage.items.length, 2);

    const zuViel = await anfrage("/api/kunde/orders", POST({ recipient: empfaenger, items: [{ productId: "104", quantity: 1 }, { productId: "102", quantity: 500 }] }));
    assert.deepEqual([zuViel.status, zuViel.daten.code], [409, "INSUFFICIENT_STOCK"]);
    assert.equal((await artikel("104")).reserved, vorher.reserved + 3, "nichts bleibt halb reserviert");

    assert.equal((await anfrage(`/api/kunde/orders/${neu.daten.order.id}/cancel`, POST({}))).status, 200);
    assert.equal((await artikel("104")).reserved, vorher.reserved);
    assert.equal((await anfrage(`/api/kunde/orders/${neu.daten.order.id}`)).daten.order.status, "cancelled");
    // Was die Demo nicht simuliert, bleibt eine Ablehnung.
    assert.equal((await anfrage("/api/kunde/products", POST({ sku: "X" }))).daten.code, "DEMO_NOT_AVAILABLE");
    assert.equal((await anfrage("/api/kunde/warehouses", POST({ name: "X" }))).daten.code, "DEMO_NOT_AVAILABLE");
  });
  demoZuruecksetzen();
});

test("29 — Adressbuch: je Richtung gibt es höchstens eine Standardadresse, auch nach Anlegen und Ändern", async () => {
  demoZuruecksetzen();
  await ohneNetz(async () => {
    const standard = async (richtung) => (await anfrage(`/api/kunde/addresses?default=${richtung}`)).daten.items.map((a) => a.id);
    assert.deepEqual([await standard("sender"), await standard("recipient")], [[1], [2]]);
    await anfrage("/api/kunde/addresses/5", { method: "PATCH", body: JSON.stringify({ isDefaultSender: true }) });
    assert.deepEqual([await standard("sender"), await standard("recipient")], [[5], [2]]);
    const neu = await anfrage("/api/kunde/addresses", POST({ company: "Studio Beispiel", role: "recipient", isDefaultRecipient: true }));
    assert.equal(neu.status, 201);
    assert.deepEqual([await standard("sender"), await standard("recipient")], [[5], [neu.daten.address.id]]);
  });
  demoZuruecksetzen();
});
