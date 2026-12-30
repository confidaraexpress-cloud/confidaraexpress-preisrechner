// Persönlicher ConfidaraExpress-Ansprechpartner der Seitenleiste (Canonical 1A, v2.90) — Ansichtslogik und
// Quelltextanker der Karte, des Datenflusses (/kundenbereich → AuthContext → Seitenleiste) und der Stile.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  ANSPRECH_TEXT, ansprechpartnerAnsicht, emailTeile, fotoPasstZurVersion, initialen, KARTE_SPEICHER_SCHLUESSEL, PLATZ_FUER_KARTE,
  karteOffen, karteWahl, karteWahlMerken,
} from "./accountManagerView.mjs";
import * as ansichtsmodul from "./accountManagerView.mjs";

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(SRC, rel), "utf8");
const ohneKommentare = (q) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const PATRICK = {
  key: "patrick", name: "Patrick Werner", phone: { display: "0175 4167701", href: "tel:+491754167701" },
  email: "p.werner@confidaraexpress.de", photo: { version: "f2f3d6da025d" },
};

test("1 — Person: Anzeige nur aus dem Serverfeld, Links fertig, Initialen, Fotoversion", () => {
  const a = ansprechpartnerAnsicht(PATRICK);
  assert.equal(a.art, "person");
  assert.deepEqual([a.name, a.rolle, a.initialen, a.fotoVersion], ["Patrick Werner", "Ihr persönlicher Ansprechpartner", "PW", "f2f3d6da025d"]);
  assert.deepEqual(a.telefon, { anzeige: "0175 4167701", href: "tel:+491754167701" });
  assert.deepEqual(a.email, { adresse: "p.werner@confidaraexpress.de", href: "mailto:p.werner@confidaraexpress.de", lokal: "p.werner", domain: "@confidaraexpress.de" });
  assert.equal(ansprechpartnerAnsicht({ ...PATRICK, photo: null }).fotoVersion, null, "ohne Foto Initialen");
});

test("2 — ohne oder mit unvollständiger Zuordnung: Kundenservice, nie eine geratene oder halbe Person", () => {
  const faelle = [
    null, undefined, {}, "miguel",
    { ...PATRICK, name: " " }, { ...PATRICK, phone: null }, { ...PATRICK, phone: { display: "0175", href: "tel:01754167701" } },
    { ...PATRICK, email: "kein-postfach" }, { ...PATRICK, key: "Patrick" }, { ...PATRICK, phone: { display: "", href: "tel:+491754167701" } },
  ];
  for (const f of faelle) {
    const a = ansprechpartnerAnsicht(f);
    assert.deepEqual([a.art, a.name, a.rolle, a.telefon, a.email, a.fotoVersion], ["service", "ConfidaraExpress", "Kundenservice", null, null, null], JSON.stringify(f));
  }
  assert.equal(ansprechpartnerAnsicht({ ...PATRICK, photo: { version: "../x" } }).fotoVersion, null, "Version nur als Hash");
});

test("3 — Hilfen: Initialen aus erstem und letztem Wort, E-Mail an der Umbruchstelle vor dem @", () => {
  assert.deepEqual(["Miguel Vance", "Anna Maria Berger", "Cher", "", null].map(initialen), ["MV", "AB", "C", "", ""]);
  assert.deepEqual(emailTeile("m.vance@confidaraexpress.de"), { lokal: "m.vance", domain: "@confidaraexpress.de" });
});

test("3b — Foto und Version: nur Bytes, deren Prüfsumme mit der Version beginnt; ohne WebCrypto entfällt die Probe", async () => {
  const foto = (key) => readFileSync(path.join(SRC, "assets", "kontakte", `${key}.webp`));
  const version = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  assert.equal(version(foto("patrick")), PATRICK.photo.version, "die Beispielversion ist die des ausgelieferten Fotos");
  assert.equal(await fotoPasstZurVersion(foto("patrick"), PATRICK.photo.version), true);
  assert.equal(await fotoPasstZurVersion(foto("miguel"), PATRICK.photo.version), false, "das Foto der anderen Person");
  assert.equal(await fotoPasstZurVersion(foto("patrick").subarray(0, 4000), PATRICK.photo.version), false, "abgeschnittene Antwort");
  assert.equal(await fotoPasstZurVersion(foto("miguel"), PATRICK.photo.version, null), true);
});

test("6 — Datenfluss: AuthContext faltet accountManager und gibt das Foto beim Abmelden und bei 401/403 frei", () => {
  const ctx = lies("context/AuthContext.jsx");
  assert.match(ctx, /const accountManager = d\?\.accountManager \?\? u\.accountManager \?\? null;/);
  assert.match(ctx, /return \{ \.\.\.u, accountManager, /);
  assert.equal((ohneKommentare(ctx).match(/clearAccountManagerPhotoCache\(\)/g) || []).length, 2, "Abmelden und zentraler Auth-Fehler");
  const api = lies("api/accountManagerApi.js");
  assert.match(api, /const FOTO_PATH = "\/api\/kunde\/account-manager\/photo";/);
  assert.match(api, /apiFetch\(FOTO_PATH, \{ auth: true \}\)/);
  assert.doesNotMatch(ohneKommentare(api), /localStorage|sessionStorage|caches\./, "das Foto wird nie gespeichert");
  // Die öffentliche Demo zeigt den Kundenservice: keine Person, kein Foto.
  assert.match(lies("demo/demoBackend.mjs"), /pfad === "\/kundenbereich"\) return json\(\{[^\n]*accountManager: null \}\)/);
});

test("7 — Seitenleiste: die Karte ersetzt den festen Kontakt; keine Personen- oder Kontaktdaten im Frontend-Code", () => {
  const sidebar = ohneKommentare(lies("components/layout/DashboardSidebar.jsx"));
  assert.match(sidebar, /<AccountManagerCard \/>/);
  assert.doesNotMatch(sidebar, /COMPANY_PROFILE|contactPerson|pp-ansprech-zeichen/, "der feste Kontakt lebt noch");
  const karte = ohneKommentare(lies("components/layout/AccountManagerCard.jsx"));
  for (const verboten of ["Miguel", "Vance", "Patrick", "Werner", "016092717124", "01754167701", "confidaraexpress.de", "COMPANY_PROFILE", "support@"]) {
    assert.ok(!karte.includes(verboten), `Karte schreibt „${verboten}“ selbst`);
  }
  // Der Kundenservice ohne Zuordnung führt nicht ins Postfach: Support läuft über den Dialog darunter.
  assert.equal((karte.match(/href=\{ansicht\.email\.href\}/g) || []).length, 1);
  assert.doesNotMatch(karte, /mailto:/);
});

test("4 — Wahl auf/zu: gerätebezogen, sonst entscheidet die Fensterhöhe; gesperrter Speicher bricht nichts", () => {
  const speicher = new Map();
  const s = { getItem: (k) => (speicher.has(k) ? speicher.get(k) : null), setItem: (k, v) => speicher.set(k, v), removeItem: (k) => speicher.delete(k) };
  assert.equal(KARTE_SPEICHER_SCHLUESSEL, "ce_ansprechpartner_karte", "eine bestehende Wahl „zu“ gilt weiter");
  assert.equal(karteWahl(s), null);
  karteWahlMerken(s, "zu");
  assert.equal(karteWahl(s), "zu");
  karteWahlMerken(s, "auf");
  assert.equal(karteWahl(s), "auf");
  karteWahlMerken(s, "irgendwas");
  assert.equal(speicher.get(KARTE_SPEICHER_SCHLUESSEL), "auf", "nur „auf“ und „zu“ werden abgelegt");
  speicher.set(KARTE_SPEICHER_SCHLUESSEL, "kaputt");
  assert.equal(karteWahl(s), null);
  const wirft = { getItem: () => { throw new Error("gesperrt"); }, setItem: () => { throw new Error("gesperrt"); } };
  assert.equal(karteWahl(wirft), null);
  assert.doesNotThrow(() => karteWahlMerken(wirft, "zu"));
  assert.equal(karteWahl(null), null);
  // Die eigene Wahl gilt in jeder Fenstergröße, sonst der Platz: feste Leiste ab 861 px mit genug Höhe, nie die Schublade.
  assert.deepEqual([["zu", true], ["zu", false], ["auf", true], ["auf", false], [null, true], [null, false]].map(([wahl, platz]) => karteOffen({ wahl, platz })),
    [false, false, true, true, true, false]);
  assert.equal(PLATZ_FUER_KARTE, "(min-width: 861px) and (min-height: 60em)");
});

test("5 — Wortlaut: keine Aussage über Erreichbarkeit, kein Punkt und kein Puls mehr", () => {
  assert.doesNotMatch(Object.values(ANSPRECH_TEXT).join(" | "), /online|verfügbar|erreichbar|live|aktiv|anwesend|Puls/i);
  assert.deepEqual(Object.keys(ansichtsmodul).filter((n) => /puls|punkt/i.test(n)), []);
  assert.deepEqual([ANSPRECH_TEXT.zeile, ANSPRECH_TEXT.telefon, ANSPRECH_TEXT.email, ANSPRECH_TEXT.rueckruf],
    ["Ihr Ansprechpartner", "Telefon: ", "E-Mail: ", "Rückruf anfordern"]);
});

test("8 — Karte: ein Knopf für beide Zustände, Kontaktwege als Verweise, Foto ohne Alternativtext", () => {
  const karte = ohneKommentare(lies("components/layout/AccountManagerCard.jsx"));
  assert.doesNotMatch(karte, /Punkt|puls|status|dock/i, "Rest der schwebenden Karte");
  // Derselbe Knopf bleibt beim Umschalten stehen: kein Fokussprung, der Zustand steht in aria-expanded, der Name im Inhalt.
  assert.match(karte, /<button type="button" className="pp-ansprech-zeile" onClick=\{umschalten\}\s+aria-expanded=\{offen \? "true" : "false"\} aria-controls=\{DETAILS_ID\}>/);
  assert.equal((karte.match(/aria-expanded/g) || []).length, 1, "genau ein Umschalter");
  assert.match(karte, /<DetailTag ref=\{detailsRef\} id=\{DETAILS_ID\} className="pp-ansprech-wege" hidden=\{!offen\}>/);
  assert.match(karte, /const DetailTag = person \? "address" : "div";/);
  assert.match(karte, /<img className="pp-ansprech-foto" src=\{fotoUrl\} alt="" width=\{48\} height=\{48\} decoding="async" onError=\{onFehler\} \/>/);
  assert.match(karte, /<span className="pp-ansprech-initialen" aria-hidden="true">\{ansicht\.initialen\}<\/span>/);
  assert.match(karte, /<BrandLogo variant="signet" tone="reverse" alt="" \/>/);
  // Der sichtbare Text (Nummer, Adresse) steht im zugänglichen Namen; die Art davor ist nur vorgelesen (WCAG 2.5.3).
  assert.match(karte, /<a className="pp-ansprech-weg" href=\{ansicht\.telefon\.href\}>\s*<span className="sr-only">\{ANSPRECH_TEXT\.telefon\}<\/span>\{ansicht\.telefon\.anzeige\}/);
  assert.match(karte, /<a className="pp-ansprech-weg" href=\{ansicht\.email\.href\}>\s*<span className="sr-only">\{ANSPRECH_TEXT\.email\}<\/span>\{ansicht\.email\.lokal\}<wbr \/>\{ansicht\.email\.domain\}/);
  // Kontaktwege nur mit zugeordneter Person; ohne Person und ohne Rückruf ist die Zeile kein Bedienelement.
  assert.match(karte, /\{person && \(\s*<>\s*<a className="pp-ansprech-weg"/);
  assert.match(karte, /const aufklappbar = person \|\| rueckruf;/);
  assert.doesNotMatch(karte, /getDerivedStateFromError|componentDidCatch/, "keine zweite Fehlergrenze (errorBoundaryCoverage 1)");
});

test("9 — Stile: Teil der Leiste statt eigener Ebene, nichts wird unter dem Inhalt reserviert", () => {
  const stil = (datei) => readFileSync(path.join(SRC, "styles", datei), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const arbeit = stil("kunde-arbeit.css");
  const abschnitt = [...arbeit.matchAll(/([^{}]*\.pp-ansprech[^{}]*)\{([^{}]*)\}/g)].map((m) => m[2]).join("\n");
  assert.ok(abschnitt.length > 500, "Regeln der Karte fehlen");
  assert.doesNotMatch(abschnitt, /position:\s*(?:fixed|sticky|absolute)|z-index/, "die Karte löst sich wieder aus der Leiste");
  assert.doesNotMatch(abschnitt, /animation/, "kein Puls, keine Öffnungsbewegung");
  // Fingerbedienung und Schublade: jede Handlung mindestens 44 px hoch.
  const grob = arbeit.slice(arbeit.indexOf("@media (max-width: 860px), (pointer: coarse)"));
  assert.match(grob, /\.pp-ansprech-weg \{[^}]*min-height: var\(--ce-size-touch-target\);/);
  assert.match(grob, /\.pp-ansprech-rueckruf \{ min-height: var\(--ce-size-touch-target\); \}/);
  // Platzreservierung, Dock und seine Token sind überall entfallen.
  for (const datei of ["premium-editorial.css", "premium-redesign.css", "kunde-obsidian.css", "kunde-arbeit.css", "variables.css", "demo.css"]) {
    // Die Demoleiste ist eine eigene, fixierte Leiste: Nur ihre Höhe hält den Tastaturfokus frei.
    const regeln = stil(datei).replace(/scroll-padding-bottom: calc\(var\(--demo-leiste-hoehe\)[^;]*;/, "");
    assert.doesNotMatch(regeln, /pp-ansprech-(?:dock|punkt|puls)|--ce-ansprech-|--ce-pr-ed-ansprech-|scroll-padding-bottom/, datei);
  }
});

test("10 — Einbindung: genau einmal im Scrollbereich der Leiste, zwischen Navigation und Aktionen", () => {
  const seite = ohneKommentare(lies("components/layout/DashboardSidebar.jsx"));
  assert.equal((seite.match(/<AccountManagerCard \/>/g) || []).length, 1, "genau eine Einbindung");
  assert.match(seite, /<\/nav>\s*(?:\{\}\s*)?<AccountManagerCard \/>\s*(?:\{\}\s*)?<div className="pp-side-actions">/);
  assert.ok(seite.indexOf("<AccountManagerCard />") > seite.indexOf('className="pp-side-scroll"')
    && seite.indexOf("<AccountManagerCard />") < seite.indexOf("</aside>"), "nicht im Scrollbereich der Leiste");
  assert.doesNotMatch(seite, /createPortal|useEffect/, "die Seitenleiste bleibt ohne Portal und ohne Effekt");
  for (const shell of ["pages/DashboardPage.jsx", "components/layout/DashboardLayout.jsx"]) {
    assert.doesNotMatch(lies(shell), /AccountManagerCard/, `${shell}: keine zweite Einbindung`);
  }
  // Keine Seite verlangt mehr eine kleinere Form: der Kontakt kann keinen Inhalt mehr überdecken.
  for (const datei of ["components/offers/OffersList.jsx", "components/booking/BookingSuccessStep.jsx"]) {
    assert.doesNotMatch(lies(datei), /useAnsprechKarteKompakt|AccountManagerCard/, datei);
  }
});

test("11 — Rückruf: nur für Kunden außerhalb der Demo, Dialog am <body>, der Fokus fällt nie auf die Seite", () => {
  const karte = ohneKommentare(lies("components/layout/AccountManagerCard.jsx"));
  assert.match(karte, /const rueckruf = rueckrufAnbieten\(user, istDemo\(\)\);/);
  assert.match(karte, /\{rueckruf && \(\s*<button ref=\{rueckrufRef\} type="button" className="pp-ansprech-rueckruf" aria-haspopup="dialog"\s+onClick=\{\(\) => setRueckrufOffen\(true\)\}>/);
  // Außerhalb der Leiste: deren Schublade trägt ein transform und eine eigene Fokusfalle.
  assert.match(karte, /\{rueckrufOffen && createPortal\(\s*<CallbackRequestDialog user=\{user\} onClose=\{\(\) => setRueckrufOffen\(false\)\} returnFocusTo=\{rueckrufRef\} \/>,\s*document\.body,\s*\)\}/);
  assert.equal((karte.match(/<CallbackRequestDialog\b/g) || []).length, 1);
  // Verschwindet der Auslöser, solange der Dialog offen ist, übernimmt der Menüknopf.
  assert.match(karte, /if \(!aktiv \|\| aktiv === document\.body\) document\.querySelector\("\.mobile-topbar \.hamburger-btn"\)\?\.focus\(\);/);
});
