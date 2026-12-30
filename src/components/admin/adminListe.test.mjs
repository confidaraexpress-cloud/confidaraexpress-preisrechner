// Gemeinsamer Rahmen der Adminlisten: Zustände, Filter in der Adresse, Rückwege. Was hier gilt, gilt für jede Liste —
// die Tests der einzelnen Seiten prüfen nur noch ihre Spalten, Texte und Filterfelder.
//
// Run: node --test src/components/admin/adminListe.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const ohneKommentare = (s) => s.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const lies = (rel) => ohneKommentare(readFileSync(new URL(rel, import.meta.url), "utf8"));
const RAHMEN = lies("./AdminListe.jsx");
const LADEN = lies("./useAdminListe.js");
const ADRESSE = lies("./useListenAdresse.js");
const SEITEN = {
  AdminInvoicesPage: "rechnungen", AdminShipmentsPage: "sendungen", AdminUsersPage: "kunden",
  AdminSupportRequestsPage: "support", AdminCancellationRequestsPage: "stornos", AdminReconciliationPage: "klaerung",
  AdminBillingModeRequestsPage: "antraege", AdminOperationsCasesPage: "faelle",
};

test("1 — jede Liste nutzt Adresse, Laden und Rahmen gemeinsam und hält keinen eigenen Filter- oder Seitenstand", () => {
  for (const [seite, liste] of Object.entries(SEITEN)) {
    const src = lies(`../../pages/admin/${seite}.jsx`);
    assert.ok(src.includes(`useListenAdresse("${liste}")`), `${seite}: Filter und Seite kommen nicht aus der Adresse`);
    assert.match(src, /useAdminListe\(\{/, `${seite}: eigenes Laden`);
    assert.match(src, /<ListenRahmen\b/, `${seite}: eigene Zustände`);
    assert.match(src, /ladeText="[^"]+ …"/, `${seite}: Ladezustand ohne Text`);
    assert.match(src, /<AdminAktualisieren onClick=\{/, `${seite}: kein „Aktualisieren“ im Seitenkopf`);
    // Die Aktionsspalte steht in Kopf und Zeile rechtsbündig, in jeder Tabelle.
    const kopf = (src.match(/<th scope="col"[^>]*>Aktion<\/th>/g) || []);
    for (const th of kopf) assert.match(th, /className="adm-col-action"/, `${seite}: Aktionsspalte`);
    assert.equal((src.match(/<td className="adm-col-action">/g) || []).length, kopf.length, `${seite}: Aktionszelle`);
    assert.doesNotMatch(src, /useState\(1\)|setPage\(|setSearchParams|useSearchParams/, `${seite}: zweiter Stand neben der Adresse`);
    // Zustände und Seitennavigation kommen nicht ein zweites Mal vor.
    assert.doesNotMatch(src, /<ErrorState\b|<ListSkeleton\b|className="empty"/, `${seite}: eigener Zustand neben dem Rahmen`);
  }
});

test("2 — Zustände: laden, Fehler mit Wiederholung, leer und gefiltert leer sind getrennt; ein Fehler ist nie leer", () => {
  assert.match(RAHMEN, /if \(liste\.erstesLaden\) \{\s*return <div className="table-card"><ListSkeleton rows=\{6\} label=\{ladeText\} \/><\/div>;/);
  assert.match(RAHMEN, /if \(liste\.fehler\) \{[\s\S]*?<ErrorState\s+title=\{liste\.fehler\}[\s\S]*?onClick=\{liste\.neuLaden\} disabled=\{liste\.laedt\}>\s*Erneut versuchen/);
  // Reihenfolge: erst laden, dann Fehler, dann Zeilen oder Leerzustand.
  const [l, f, z] = ["liste.erstesLaden", "if (liste.fehler)", "anzahl > 0 ? children"].map((s) => RAHMEN.indexOf(s));
  assert.ok(l > 0 && l < f && f < z, "ein Fehler oder das Laden könnte als Leerzustand erscheinen");
  // Der Leerzustand trägt Titel, Satz und einen Handlungsschritt.
  assert.match(RAHMEN, /leer\.title/);
  assert.match(RAHMEN, /leer\.text/);
  assert.match(RAHMEN, /: gefiltert\s*\? <button[^>]*onClick=\{onZuruecksetzen\}>Filter zurücksetzen<\/button>\s*: leerAktion/);
  assert.match(RAHMEN, /Zur ersten Seite/);
});

test("3 — gescheiterte Aktualisierung: die Zeilen bleiben mit Stand und Wiederholung", () => {
  assert.match(LADEN, /veraltetSeit: vorhanden && fehler \? stand\.zeit : null/);
  assert.match(LADEN, /fehler: vorhanden \? "" : fehler/);
  assert.match(RAHMEN, /liste\.veraltetSeit !== null && \([\s\S]*?role="alert"[\s\S]*?standText\(liste\.veraltetSeit\)[\s\S]*?Erneut versuchen/);
  // Eine überholte Antwort überschreibt nie die neuere Seite; 401 und 403 übernimmt die Abmeldung.
  assert.match(LADEN, /const gilt = \(\) => nr === nummer\.current;/);
  assert.match(LADEN, /if \(!gilt\(\) \|\| r === null\) return;/);
  assert.match(LADEN, /if \(!gilt\(\)\) return;/);
  assert.match(LADEN, /r\.status === 401 \|\| r\.status === 403\) \{\s*return;/);
  assert.doesNotMatch(LADEN, /console\./);
});

test("4 — aktive Filter: jeder einzeln entfernbar, benannt, mit Fokus auf dem Nächsten", () => {
  assert.match(RAHMEN, /role="group" aria-label="Aktive Filter"/);
  assert.match(RAHMEN, /<button key=\{c\.key\} type="button" className="adm-chip adm-chip--weg" data-filter=\{c\.key\}\s*onClick=\{\(\) => entfernen\(c\.key\)\}/);
  assert.match(RAHMEN, /<span className="sr-only">, Filter entfernen<\/span>/);
  assert.match(RAHMEN, /chips\.length > 1 && \([\s\S]*?Filter zurücksetzen/);
  assert.match(RAHMEN, /querySelector\("button"\) \|\| document\.getElementById\(ERGEBNIS_ID\);\s*ziel\?\.focus\(\)/);
  for (const seite of Object.keys(SEITEN).filter((s) => s !== "AdminOperationsCasesPage")) {
    assert.match(lies(`../../pages/admin/${seite}.jsx`), /<AktiveFilter chips=\{chips\}/, `${seite}: aktive Filter unsichtbar`);
  }
});

test("5 — Adresse: ersetzt den Verlaufseintrag, ein neuer Filter beginnt auf Seite 1, der Router-State bleibt", () => {
  assert.match(ADRESSE, /navigate\(\{ pathname: jetzt\.current\.pathname, search \}, \{ replace: true, state \}\)/);
  assert.match(ADRESSE, /const gehe = \(search, state = jetzt\.current\.state\) =>/);
  assert.match(ADRESSE, /seiteBleibt \? listeAusAdresse\(liste, search\)\.seite : 1/);
  assert.match(ADRESSE, /blaettern: \(seite\) => gehe\(adresseDerListe\(liste, jetzt\.current\.search, \{\}, seite\)\)/);
});

test("6 — Rückweg: Links aus Listen und Details geben die Herkunft samt Filter, Suche und Seite mit", () => {
  const link = lies("./AdminDetailLink.jsx");
  assert.match(link, /state=\{\{ \.\.\.state, \.\.\.returnState\(location\) \}\}/);
  const DETAILS = ["AdminShipmentDetailPage", "AdminInvoiceDetailPage", "AdminUserDetailPage", "AdminCancellationRequestDetailPage",
    "AdminSupportRequestDetailPage", "AdminReconciliationDetailPage"];
  for (const seite of [...Object.keys(SEITEN), ...DETAILS]) {
    const src = lies(`../../pages/admin/${seite}.jsx`);
    for (const m of src.matchAll(/<Link\b[^>]*?to=(?:"([^"]*)"|\{`([^`]*)`)/g)) {
      const ziel = m[1] ?? m[2];
      assert.doesNotMatch(ziel, /^\/admin\/(users|shipments|invoices|support-requests|cancellation-requests|reconciliation)\/\$\{/,
        `${seite}: ${ziel} verliert den Rückweg`);
    }
  }
  // Rückwege in Fehlerzuständen führen dieselbe Kette zurück wie der Seitenkopf.
  assert.match(lies("./AdminBackLink.jsx"), /state=\{ziel\.state\} className=\{className\}/);
});

test("6b — „Aktualisieren“: ein Baustein, am Telefon ein Symbol mit vorlesbarem Namen", () => {
  const knopf = lies("./AdminAktualisieren.jsx");
  assert.match(knopf, /<button type="button"[^>]*disabled=\{disabled\}>/);
  assert.match(knopf, /<span className="adm-aktualisieren-text">Aktualisieren<\/span>/);
});

test("7 — Seitennavigation: gesperrt beim Laden, Stand angesagt, nur wenn es mehr als eine Seite gibt", () => {
  assert.match(RAHMEN, /if \(seite <= 1 && !liste\.hasMore\) return null;/);
  assert.match(RAHMEN, /disabled=\{liste\.laedt \|\| seite <= 1\}/);
  assert.match(RAHMEN, /disabled=\{liste\.laedt \|\| !liste\.hasMore\}/);
  assert.match(RAHMEN, /<span className="adm-page-ind" aria-live="polite">/);
});
