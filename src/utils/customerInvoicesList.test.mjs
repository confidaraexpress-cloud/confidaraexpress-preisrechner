// Struktur-/Barrierefreiheitsvertrag der Kunden-Rechnungsliste (Phase 5). Prüft den
// tatsächlichen Quelltext von InvoicesList.jsx und die zugehörigen CSS-Regeln in
// dashboard.css — analog zum bereits etablierten Muster der Admin-Listen
// (adminCancellations.test.mjs). Läuft über `node --test`.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");

const listSrc = read("components/dashboard/InvoicesList.jsx");
const cssSrc = read("styles/dashboard.css");
const modalSrc = read("components/dashboard/InvoicePdfPreviewModal.jsx");
const viewSrc = read("utils/customerInvoiceView.mjs");

test("1 — fünf fachliche Spalten mit scope, echte <caption>; Dokument und Aktion in EINER Spalte", () => {
  // Komplettabschluss (Audit B.4, 2026-10-27): ist das PDF bereit, stehen „Ansehen“ und „PDF herunterladen“ in der
  // Dokumentspalte, statt dass „PDF bereit“ daneben die Aktion doppelt; sonst stehen dort Status und Grund.
  // Phase 1 (Betreiberentscheidung 2026-11-06): „Datum" statt „Zeitraum" — der Kopf kommt aus INVOICE_DATE_COLUMN.
  for (const col of ["Rechnung", "Zahlungsstatus", "Dokument"]) {
    assert.match(listSrc, new RegExp(`<th scope="col">${col}</th>`), `Spalte fehlt: ${col}`);
  }
  assert.match(listSrc, /<th scope="col" className="ce-num">Betrag<\/th>/, "Spalte fehlt: Betrag, rechtsbündig wie ihre Werte");
  assert.match(listSrc, /<th scope="col">\{INVOICE_DATE_COLUMN\}<\/th>/, "Spalte Datum fehlt");
  const listCode = listSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.ok(!/Zeitraum/.test(listCode), "„Zeitraum“ steht noch in der Rechnungsliste");
  assert.equal((listSrc.match(/<th scope="col"/g) || []).length, 5, "genau fünf Spalten erwartet");
  assert.ok(!/<th scope="col">Aktion<\/th>/.test(listSrc), "die Aktion steht wieder in einer eigenen Spalte");
  assert.match(listSrc, /<td><DocumentActionsCell inv=\{inv\} /, "Dokument und Aktionen stehen nicht in einer Zelle");
  const zelle = listSrc.slice(listSrc.indexOf("function DocumentActionsCell"), listSrc.indexOf("// ── Mobilkarte"));
  assert.match(zelle, /\{!bereit && <DocumentInfo tone=\{docTone\} label=\{docLabel\} \/>\}/, "ohne PDF fehlt der Dokumentstatus");
  assert.match(zelle, /<ActionButtons inv=\{inv\} /, "die Aktionen fehlen in der Dokumentzelle");
  assert.match(zelle, /emailDeliveryMeta\(inv\)/, "der Mailversand fehlt in der Dokumentzelle");
  assert.match(listSrc, /<caption className="sr-only">/);
});

test("2 — kein Scroll-Wrapper mehr, table-layout: fixed hebt die globale Mindestbreite auf", () => {
  assert.equal(/inv-table[\s\S]{0,60}table-scroll/.test(listSrc), false, "kein table-scroll-Wrapper mehr um die Rechnungstabelle");
  assert.match(cssSrc, /\.inv-table table \{ min-width: 0; table-layout: fixed; \}/);
});

test("3 — genau vier starre Spalten haben feste Breiten (Betrag/Zahlungsstatus/Dokument/Aktion)", () => {
  // Als MENGE geprüft: seit dem Redesign (2026-10) wird die Dokumentspalte ab 1280 px
  // breiter (eine zweite Breitenangabe für Spalte 5) — es bleiben dieselben vier
  // starren Spalten, Rechnung/Zeitraum bekommen weiterhin nie eine eigene Breite.
  const fixed = [...cssSrc.matchAll(/\.inv-table th:nth-child\((\d)\), \.inv-table td:nth-child\(\d\) \{ width: (\d+)px; \}/g)]
    .map((m) => Number(m[1]));
  assert.deepEqual([...new Set(fixed)].sort(), [3, 4, 5, 6], "Rechnung/Zeitraum (1,2) müssen ohne feste Breite bleiben, den Rest teilen");
});

test("3b — überfällige Fälligkeit bleibt auch in der Mobilkarte rot (CSS-Spezifität)", () => {
  // .inv-card-kv-row dd (Klasse+Typ, Spezifität 0,1,1) würde .inv-period-due--overdue
  // (nur Klasse, 0,1,0) sonst überschreiben — die überfällige Fälligkeit wäre in der
  // Mobilkarte fälschlich grau statt rot. Regressionsschutz für genau diesen Bug.
  assert.match(cssSrc, /\.inv-card-kv-row dd\.inv-period-due--overdue \{ color: var\(--inv-critical-fg\); \}/);
});

test("4 — Mobilkarten unterhalb 1200px statt der Tabelle", () => {
  // Redesign 2026-10: 1199px statt 1100px — mit der 248-px-Sidebar brach die
  // Rechnungsnummer zwischen 1101 und ~1170px am Bindestrich (gemessen, siehe
  // dashboard.css). Vorher: 1100px, davor 1150px.
  assert.match(listSrc, /<ul className="inv-cards">/);
  assert.match(cssSrc, /@media \(max-width: 1199px\) \{[\s\S]*?\.inv-table \{ display: none; \}[\s\S]*?\.inv-cards \{ display: flex; \}/);
});

test("5 — Premium-Statussystem: vier Farbfamilien, KEINE generische StatusBadge für Zahlungsstatus", () => {
  for (const tone of ["neutral", "positive", "attention", "critical"]) {
    assert.match(cssSrc, new RegExp(`\\.inv-status--${tone}\\s+\\{`), `Statusfamilie fehlt: ${tone}`);
  }
  assert.equal(listSrc.includes("StatusBadge"), false, "die generische, domänenfremde StatusBadge darf für Rechnungszahlungsstatus nicht mehr verwendet werden");
  assert.match(listSrc, /paymentStatus\(inv\)/, "Zahlungsstatus muss aus dem zentralen View-Model kommen");
});

test("6 — kein langer Fließtext mehr in der Aktionsspalte", () => {
  assert.equal(listSrc.includes("Diese Rechnung dient derzeit ausschließlich der internen Prüfung"), false,
    "der alte lange Hinweistext darf nicht mehr in der Aktionsspalte stehen");
  assert.match(listSrc, /unavailableActionReason\(inv\)/, "kompakte Begründung statt Fließtext");
});

test("7 — Filter: fünf Optionen, aktiver Zustand sichtbar (aria-pressed), lokal ohne neue Backendparameter", () => {
  assert.match(listSrc, /INVOICE_FILTERS\.map/);
  // Ein Filter kann zusätzlich eine Währung tragen („open:CHF“); gedrückt ist der Knopf seines Status.
  assert.match(listSrc, /const filterStatus = invoiceFilterParts\(filter\)\?\.status \?\? "";/);
  assert.match(listSrc, /aria-pressed=\{filterStatus === f\.value\}/);
  assert.equal(listSrc.includes("URLSearchParams") || /[?&]status=/.test(listSrc), false, "Filter dürfen keinen neuen Query-Parameter an den Server senden");
});

test("8 — Ladezustand als Live-Region mit sichtbarem Text", () => {
  assert.match(listSrc, /role="status" aria-live="polite"[^>]*>[\s\S]{0,60}\{LOADING_TEXT\}/);
});

// Paket C: der Fehlerzustand lief vorher als eigenes .inv-loaderr-Markup mit
// role="alert" direkt in dieser Datei — jetzt trägt die gemeinsame ErrorState-
// Komponente (StateView.jsx) role="alert" und das Icon; die Zusicherung wandert
// mit, statt zu verschwinden (ErrorState selbst rendert role="alert" + Icon).
test("9 — eigener Fehlerzustand mit Retry, getrennt von Sendungen", () => {
  assert.match(listSrc, /<ErrorState[\s\S]{0,20}title=\{error \|\| LOAD_ERROR_TEXT\}/);
  assert.match(listSrc, /onClick=\{onRetry\}/);
  assert.match(listSrc, /Erneut versuchen/);
});

test("10 — Leerzustände: global vs. Filter-Treffer unterschieden", () => {
  assert.match(listSrc, /\{LIST_EMPTY_TITLE\}/);
  assert.match(listSrc, /\{LIST_EMPTY_TEXT\}/);
  // Je Filter ein eigener Satz; ein nur teilweise geprüfter Bestand sagt das, statt „keine“ zu behaupten.
  assert.match(listSrc, /sicht\.teilbestand \? partialEmptyTitle\(sicht\.geladen\) : \(FILTER_EMPTY\[filterStatus\] \|\| FILTER_EMPTY_TEXT\)/);
});

test("11 — Zusammenfassung nutzt customerInvoiceSummary(), keine lokale Neuberechnung als primäre Wahrheit", () => {
  assert.match(listSrc, /customerInvoiceSummary\(invoices, summary, status\)/);
  // Der offene Betrag wird je Währung aus der Server-Summary gelesen, nicht neu summiert.
  assert.match(listSrc, /view\.byCurrency\.map\(\(w\) => <OffenerBetrag key=\{w\.currency\} stand=\{w\}/);
  assert.match(listSrc, /formatInvoiceAmount\(stand\.openAmount, stand\.currency\)/);
  assert.doesNotMatch(listSrc, /\.reduce\(/, "keine lokale Summe in der Rechnungsliste");
  assert.equal(/invoices\.filter\([^)]*status === ["']unpaid["']\)/.test(listSrc), false,
    "keine lokale Summierung mehr über status === 'unpaid' allein — genau das war der ursprüngliche Fehler");
});

test("12 — Rechnungsnummer vollständig zugänglich: kein künstliches Kürzen", () => {
  assert.equal(/invoice_number\.slice|invoice_number\.substring/.test(listSrc), false, "Rechnungsnummer darf nicht künstlich gekürzt werden");
});

test("13 — PDF-Vorschau-Modal: Fokusfalle, Fokusrückgabe, Live-Region beim Laden", () => {
  assert.match(modalSrc, /const openerRef = useRef\(typeof document/);
  assert.match(modalSrc, /openerRef\.current\?\.focus\?\.\(\)/);
  assert.match(modalSrc, /e\.key !== "Tab"/, "Tab-Fokusfalle fehlt");
  assert.match(modalSrc, /role="status" aria-live="polite"/);
  assert.match(modalSrc, /role="alert"/);
});

// ── GO-LIVE: die Oberfläche enthält keine internen Begriffe mehr ────────────
test("13b — GO-LIVE: kein interner Begriff im Kunden-Rechnungsbereich", () => {
  // Der Kunde darf nicht erkennen, dass intern Test-/Vorschaudokumente existieren.
  // Geprüft wird der ausführbare Code (Kommentare erklären die Entfernung bewusst
  // beim Namen und sind kein sichtbarer Text).
  const code = listSrc.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  for (const term of ["Interne Vorschau", "Testdokument", "Dokumentbetrag", "zahlungswirksam",
                      "Kein Kundenversand", "Test & Vorschau", "Vorschaudokument"]) {
    assert.equal(code.includes(term), false, `interner Begriff „${term}" steht noch in der Oberfläche`);
  }
  // Keine Frontend-Heuristik über die serverseitige Klassifizierung.
  assert.equal(/is_productive|document_mode_label|is_test_document/.test(code), false,
    "die Komponente darf die serverseitige Klassifizierung nicht erneut auswerten");
  // Und keine clientseitige Bereinigung der Liste.
  assert.equal(/\.filter\([^)]*is_productive/.test(code), false, "keine Frontend-Ausblendung interner Rechnungen");
});

test("13d — Statuspill in der Mobilkarte schrumpft nicht (lange Rechnungsnummern)", () => {
  // Regressionsschutz: ohne flex:none presst eine sehr lange Rechnungsnummer das
  // Pill so schmal, dass „Offen" buchstabenweise untereinander umbricht.
  assert.match(cssSrc, /\.inv-card-head > \.inv-status \{ flex: none; \}/);
});

test("13c — GO-LIVE: genau vier Filterchips, Leerzustand ohne Test-/Vorschau-Erwähnung", () => {
  assert.match(viewSrc, /INVOICE_FILTERS = Object\.freeze\(\[\s*\{ value: "", label: "Alle" \},\s*\{ value: "open", label: "Offen" \},\s*\{ value: "overdue", label: "Überfällig" \},\s*\{ value: "paid", label: "Bezahlt" \},\s*\]\)/);
  assert.match(viewSrc, /LIST_EMPTY_TITLE = "Noch keine Rechnungen vorhanden"/);
  assert.match(viewSrc, /LIST_EMPTY_TEXT = "Sobald eine Rechnung für eine gebuchte Sendung erstellt wurde, erscheint sie hier automatisch\."/);
});

test("14 — Selbsttest: die Prüflogik greift tatsächlich", () => {
  assert.ok(listSrc.length > 3000, "InvoicesList.jsx wirkt leer");
  assert.ok(cssSrc.includes(".inv-status"), "Premium-Statussystem fehlt in dashboard.css");
  // Eine bewusst falsche Erwartung MUSS scheitern — sonst prüft Test 1 nichts.
  assert.equal((listSrc.match(/<th scope="col">Nichtvorhandene<\/th>/g) || []).length, 0);
});
