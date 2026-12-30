// ─────────────────────────────────────────────────────────────────────────────
// Kunden-Rechnungs-View-Model — reine, framework-freie Fachlogik (.mjs, wie
// invoiceView/adminInvoiceView). Bündelt Zahlungsstatus, Dokumentstatus,
// E-Mail-Status, Zusammenfassung, Filter und Leerzustände an EINEM Ort statt
// verstreuter Bedingungen in InvoicesList.jsx. Kein React, kein Netzwerk, kein
// State.
//
// ── Go-live: ausschließlich produktiver Kundenbetrieb ───────────────────────
// GET /kunde/invoices liefert seit dem Go-live NUR produktive Rechnungen — die
// Trennung passiert serverseitig in der WHERE-Klausel (routes/kunde.js, zentrale
// Klassifizierung aus lib/invoiceReceivable.js). Dieses Modul kennt deshalb
// KEINE Test-, Vorschau-, Legacy- oder Modus-Zustände mehr:
//
//   • kein „Nicht zahlungswirksam", kein „Interne Vorschau", kein „Testdokument"
//   • kein „Dokumentbetrag", kein „Kein Kundenversand"
//   • kein Modus-Badge, kein „Test & Vorschau"-Filter
//
// Das ist bewusst KEINE Ausblendung: Solche Datensätze erreichen das Frontend
// gar nicht mehr. Eine erneute Produktivitätsprüfung hier wäre eine zweite,
// konkurrierende Wahrheit — genau die Doppellogik, die die Architektur
// vermeidet. Die Serverfelder bleiben die einzige Quelle.
//
// PDF-Vorschau/-Download bleiben ausschließlich in invoiceView.mjs (unverändert,
// dort bereits zentral und getestet) — dieses Modul komponiert damit, dupliziert
// es nicht. Die Downloadberechtigung kommt weiterhin allein aus dem
// serverseitigen download_available.
// ─────────────────────────────────────────────────────────────────────────────

// ── Premium-Statussystem — vier Familien, ausschließlich für Rechnungen ─────
// (inv-status--neutral/positive/attention/critical in dashboard.css). KEINE
// globale .badge-*-Migration — bewusst auf dieses Modul begrenzt.
// Unbekannte Werte erscheinen nach der projektweiten Regel nie roh (docs/frontend-vertraege.md, Fehlerdarstellung).
import { UNBEKANNTER_STATUS, STATUS_LEER } from "./statusFallback.mjs";
import { calendarDay } from "./businessDate.mjs";
import { invoiceBalance } from "./invoiceBalance.mjs";

export const TONE = Object.freeze({
  NEUTRAL: "neutral",
  POSITIVE: "positive",
  ATTENTION: "attention",
  CRITICAL: "critical",
});

// ── Überfälligkeit — AUSSCHLIESSLICH aus dem Serverfeld ─────────────────────
// Strikter Vergleich auf `true`: undefined/null/jeder andere Wert gilt als NICHT
// überfällig. Das Fälligkeitsdatum wird hier NIE selbst mit dem Tagesdatum
// verglichen — is_overdue kommt kanonisch aus derselben zentralen SQL-Definition
// wie im Adminbereich, damit Anzeige und Kennzahlen an Tagesrändern nicht
// auseinanderlaufen.
export function isOverdueInvoice(inv) {
  return !!inv && inv.is_overdue === true;
}

// ── Testrechnung einer eigenen Testbuchung ─────────────────────────────────
// `is_test_booking` kommt aus der Sendung (shipments.is_test_booking) und wird vom
// Server geliefert — das Frontend leitet es NICHT ab. Strikt `=== true`: ein fehlendes
// Feld (Backend vor dem Testrechnungspaket) ist keine Testrechnung.
export function isTestInvoice(inv) {
  return !!inv && (inv.is_test_booking === true || isTestPhaseInvoice(inv));
}

// ── Testdokument der internen Testphase (Canonical v2.60) ────────────────────
// `invoice_test_phase` leitet der Server aus der Rechnungszeile ab (document_mode 'test' + eingefrorener
// Aussteller mit Testphasen-Kennzeichen): die Buchung entstand vor der UG-Gründung, der Versandauftrag ist
// echt, der Beleg ist ein Testdokument — KEINE Rechnung und keine Forderung. Strikt `=== true`.
export function isTestPhaseInvoice(inv) {
  return !!inv && inv.invoice_test_phase === true;
}
// Die EINE Beschriftung dieses Zustands — Betreiberentscheidung 2026-10-21: „TESTDOKUMENT – KEINE RECHNUNG".
export const TEST_PHASE_INVOICE_LABEL = "Testdokument – keine Rechnung";

// ── Zahlungsstatus — vier Kundenzustände ────────────────────────────────────
//   Testrechnung      → „Testrechnung" (neutral, KEINE Forderung)
//   paid              → „Bezahlt" (positiv)
//   unpaid + overdue  → „Überfällig" (kritisch)
//   unpaid            → „Offen" (Aufmerksamkeit)
//
// ─── Warum es den Testzustand wieder gibt ──────────────────────────────────
// Bis zum Testrechnungspaket lieferte GET /kunde/invoices ausschließlich produktive
// Forderungen — ein Produktivitätscheck im Frontend wäre eine zweite, konkurrierende
// Wahrheit gewesen. Diese Voraussetzung gilt nicht mehr: die Liste enthält jetzt
// zusätzlich die EIGENEN Testrechnungen des Kunden, damit sein Testvorgang vollständig
// ist.
//
// Sie sind ausdrücklich KEINE Forderungen (`is_productive` ist für sie false, und die
// serverseitige Zusammenfassung zählt sie nicht mit). Stünde dort trotzdem „Offen",
// sähe eine Testrechnung wie eine offene Zahlungspflicht aus — genau der Fehler, den
// dieses Paket an anderer Stelle beseitigt. Der Zustand steht deshalb ZUERST: er
// beschreibt die Art des Belegs, nicht seinen Zahlungsstand.
//
// Das bleibt keine Doppellogik: entschieden wird weiterhin serverseitig, hier wird ein
// geliefertes Feld angezeigt.
// → [tone, label]
export function paymentStatus(inv) {
  if (isTestPhaseInvoice(inv)) return [TONE.NEUTRAL, TEST_PHASE_INVOICE_LABEL];
  if (isTestInvoice(inv)) return [TONE.NEUTRAL, "Testrechnung"];
  // Auftrag 2 / P1: Storno vermerkt — keine Forderung mehr, die Rechnung bleibt als Beleg abrufbar.
  if (inv && inv.is_cancelled === true) return [TONE.NEUTRAL, "Storniert"];
  if (inv && inv.status === "paid") return [TONE.POSITIVE, "Bezahlt"];
  // Unbezahlt und vollständig gutgeschrieben: es bleibt nichts zu zahlen. „Offen“ wäre eine Forderung, „Bezahlt“ falsch.
  if (istVollGutgeschrieben(inv)) return [TONE.NEUTRAL, "Gutgeschrieben"];
  if (isOverdueInvoice(inv)) return [TONE.CRITICAL, "Überfällig"];
  return [TONE.ATTENTION, "Offen"];
}
const istVollGutgeschrieben = (inv) => invoiceBalance(inv)?.fullyCredited === true;

// ── Dokumentstatus (PDF-Erzeugung) — kompakt, ohne Fließtext ────────────────
const DOCUMENT_STATUS_META = {
  ready: [TONE.POSITIVE, "PDF bereit"],
  pending_document: [TONE.NEUTRAL, "PDF wird erstellt"],
  generating: [TONE.NEUTRAL, "PDF wird erstellt"],
  document_failed: [TONE.CRITICAL, "PDF-Erstellung fehlgeschlagen"],
};
export function documentStatusMeta(inv) {
  const s = inv && inv.document_status;
  // Ein unbekannter Wert erscheint nie roh (F2): der Wortlaut der zentralen Regel (statusFallback.mjs).
  return DOCUMENT_STATUS_META[s] || [TONE.NEUTRAL, s ? UNBEKANNTER_STATUS : STATUS_LEER];
}

// ── E-Mail-Zustand — nur die abgeschlossene Tatsache, kein Betriebszustand ──
// Zuvor wurde der ROHE Versandzustand angezeigt: „Versand ausstehend",
// „Wird versendet", „Versand fehlgeschlagen". Neben einer gültigen, vollständig
// herunterladbaren Rechnung liest sich ein rotes „Versand fehlgeschlagen" wie
// ein Rechnungs- oder Zahlungsfehler — obwohl mit der Forderung alles in
// Ordnung ist und der Kunde ohnehin nichts tun kann. Ob der Mailprovider die
// Nachricht angenommen hat, ist ein interner Zustellvorgang.
//
// Der Server liefert dafür jetzt `sent_by_email` (Boolean, routes/kunde.js);
// Providerfehler, Zustellcodes und Versuchszähler bleiben im Adminbereich.
// Angezeigt wird nur der positive, abgeschlossene Fall — sonst gar nichts.
// Rückwärtskompatibel: fehlt das Feld (älteres Backend), wird ersatzweise
// email_status === "sent" ausgewertet; jeder andere Wert ergibt „kein Hinweis".
export function emailDeliveryMeta(inv) {
  if (!inv) return null;
  // Liefert der Server das Feld, ist es maßgeblich — auch wenn es false ist.
  const sent = typeof inv.sent_by_email === "boolean"
    ? inv.sent_by_email
    : inv.email_status === "sent";           // Fallback für ein älteres Backend
  return sent ? [TONE.POSITIVE, "Per E-Mail versendet"] : null;
}

// ── Zeitraum-Zelle ───────────────────────────────────────────────────────────
// Rechnungsdatum immer; Leistungsdatum NUR wenn vorhanden UND vom Rechnungs-
// datum abweichend (Kalendertag); Fälligkeit nur solange die Forderung offen
// ist — bei bezahlten Rechnungen ist sie fachlich erledigt.
//
// Kalendertag-Vergleich: service_date ist ein FACHLICHES Kalenderdatum und
// kommt seit dem DE-Härtungspaket als "YYYY-MM-DD" (routes/kunde.js nutzt
// to_char). issued_at ist dagegen ein echter Zeitpunkt. Beide werden auf einen
// kanonischen Kalendertag gebracht, bevor sie verglichen werden — der frühere
// Vergleich über toISOString() rechnete BEIDE nach UTC und ließ dadurch den
// 31.07. (als 2026-07-30T22:00:00Z geliefert) mit dem 30.07. zusammenfallen:
// das Leistungsdatum verschwand im Portal vollständig.
// Der Kalendertag eines Zeitpunkts gilt in der Zeitzone des Ausstellers, nicht des Betrachters (businessDate.mjs) —
// sonst sähe derselbe Beleg für einen Kunden auf Reisen ein anderes Datum als auf seinem PDF.
function sameCalendarDay(a, b) {
  const ca = calendarDay(a), cb = calendarDay(b);
  return ca !== null && cb !== null && ca === cb;
}
export function invoicePeriod(inv) {
  const issuedAt = (inv && (inv.issued_at || inv.created_at)) || null;
  const serviceRaw = inv && inv.service_date ? inv.service_date : null;
  const serviceAt = serviceRaw && !sameCalendarDay(serviceRaw, issuedAt) ? serviceRaw : null;
  // Canonical v2.60: ein Testbeleg (Sandbox oder Testphase) ist KEINE Forderung — er trägt keine Fälligkeit.
  const showDue = !!inv && inv.status !== "paid" && !isTestInvoice(inv);
  // Der Server nennt die Fälligkeit zusätzlich als Kalendertag: due_date behält die Uhrzeit der Ausstellung und läge
  // kurz vor Mitternacht sonst einen Tag später als auf dem PDF.
  const dueAt = showDue ? (inv.due_date_calendar || inv.due_date || null) : null;
  return {
    issuedAt,
    // Das Testdokument der Testphase ist keine Rechnung — sein Datum heißt „Beleg".
    issuedLabel: isTestPhaseInvoice(inv) ? "Beleg" : "Rechnung",
    serviceAt,
    dueAt,
    overdue: showDue && isOverdueInvoice(inv),
    // Kanonische Kalendertage für die Anzeige: alle drei Daten erscheinen im Portal exakt so
    // wie auf dem PDF — unabhängig davon, in welcher Zeitzone der Kunde gerade sitzt.
    issuedDay: calendarDay(issuedAt),
    serviceDay: calendarDay(serviceAt),
    dueDay: calendarDay(dueAt),
  };
}

// ── Rechnungsliste: Spalte „Datum" und Fälligkeit im Zahlungsstatus (Phase 1, 2026-11-06, Canonical v2.117) ──
// Betreiberentscheidung: Die Spalte heißt „Datum", und in jeder Zelle steht ausschließlich ein Datum — das
// Ausstellungsdatum (issued_at, sonst created_at) als Kalendertag wie im PDF, ohne Vorsatz („Rechnung", „Beleg",
// „Leistung", „Fällig"). Das Leistungsdatum steht weiter im PDF, nicht in der Liste.
export const INVOICE_DATE_COLUMN = "Datum";
export function invoiceDateDay(inv) {
  return invoicePeriod(inv).issuedDay;
}
// Die Fälligkeit gehört in die Spalte „Zahlungsstatus": nur für eine offene oder überfällige Forderung — nie für
// bezahlte, stornierte oder Testbelege (Canonical v2.60: ein Testbeleg ist keine Forderung).
export const INVOICE_DUE_PREFIX = "Fällig am";
export function invoiceDueLine(inv) {
  if (!inv || inv.is_cancelled === true || istVollGutgeschrieben(inv)) return null;
  const p = invoicePeriod(inv);
  return p.dueDay ? { day: p.dueDay, overdue: p.overdue === true } : null;
}

// ── Nicht verfügbare Aktion — verständliche, EHRLICHE Begründung ───────────
// Rät NIE die Downloadpolicy nach: kennt das Backend keinen spezifischeren
// Grund, bleibt der Text bewusst allgemein statt eine falsche Ursache zu
// behaupten. Enthält keine internen Begriffe (Test, Vorschau, Modus).
export function unavailableActionReason(inv) {
  if (!inv || inv.download_available === true) return "";
  if (inv.document_status === "pending_document" || inv.document_status === "generating") return "Rechnung wird erstellt";
  if (inv.document_status === "document_failed") return "Rechnung konnte noch nicht erstellt werden";
  return "Derzeit nicht verfügbar";
}

// ── Filter ─────────────────────────────────────────────────────────────────
// Die Liste kommt seitenweise; gefiltert wird deshalb auf dem Server (GET /kunde/invoices?status=…). Nur so findet
// „Offen“ auch eine offene Rechnung, die hinter fünfzig bezahlten auf einer Folgeseite steht. Bestätigt eine Antwort
// den Filter nicht, gilt matchesInvoiceFilter für die geladenen Zeilen — und die Oberfläche sagt, dass es nur diese sind.
export const INVOICE_FILTERS = Object.freeze([
  { value: "", label: "Alle" },
  { value: "open", label: "Offen" },
  { value: "overdue", label: "Überfällig" },
  { value: "paid", label: "Bezahlt" },
]);

// Eine Kennzahl zählt je Währung; ihr Klick öffnet genau diese Rechnungen. Der Filter heißt dann „open:CHF“.
const FILTER_FORM = /^(open|overdue|paid)(?::([A-Z]{3}))?$/;

/** Status und Währung eines Filterwerts; ohne gültigen Filter null. */
export function invoiceFilterParts(value) {
  const m = typeof value === "string" ? FILTER_FORM.exec(value) : null;
  return m ? { status: m[1], currency: m[2] ?? null } : null;
}
export const invoiceFilterValue = (status, currency = null) => (currency ? `${status}:${currency}` : status);

export function matchesInvoiceFilter(inv, filterValue) {
  if (!filterValue) return true;
  if (!inv) return false;
  const teile = invoiceFilterParts(filterValue);
  if (teile?.currency && (inv.currency || "EUR") !== teile.currency) return false;
  const status = teile ? teile.status : filterValue;
  if (status === "paid") return inv.status === "paid" && inv.is_cancelled !== true;   // wie der Server: storniert ist nicht bezahlt
  if (status === "overdue") return isOverdueInvoice(inv);
  if (status === "open") {
    // Eine Testrechnung trägt technisch status='unpaid', ist aber KEINE offene Forderung
    // (is_productive ist für sie false, die Zusammenfassung zählt sie nicht mit). Ohne
    // diesen Ausschluss stünde sie unter „Offen" und läse sich wie eine Zahlungspflicht.
    // „Überfällig" und „Bezahlt" schließen sie bereits von selbst aus: is_overdue kommt aus
    // derselben Forderungsdefinition, und bezahlt ist sie nie.
    if (isTestInvoice(inv)) return false;
    // Auftrag 2 / P1: eine stornierte Rechnung ist keine offene Forderung (Server: openReceivableSql).
    if (inv.is_cancelled === true || istVollGutgeschrieben(inv)) return false;
    return inv.status !== "paid"; // schließt überfällige mit ein (Teilmenge von „offen")
  }
  return true;
}

export const isInvoiceFilter = (value) => invoiceFilterParts(value) !== null;

/**
 * Bestätigt die Antwort genau diesen Filter? Nur dann ist ihre Liste die gefilterte.
 * @returns {{ invoices: object[], cursor: string|null, total: number } | null}
 */
export function confirmedInvoicePage(body, filter) {
  const teile = invoiceFilterParts(filter);
  if (!teile || !body || typeof body !== "object" || !Array.isArray(body.invoices)) return null;
  const f = body.filter;
  if (!f || typeof f !== "object" || f.status !== teile.status || (f.currency ?? null) !== teile.currency) return null;
  if (!Number.isInteger(f.total) || f.total < body.invoices.length) return null;
  return { invoices: body.invoices, cursor: body.nextCursor ?? null, total: f.total };
}

/**
 * Was die Rechnungsliste zeigt.
 *   liste      { status, invoices, cursor }              alle Rechnungen, seitenweise
 *   gefiltert  { key, status, invoices, cursor, total }  die Serverantwort des Filters; status "partial" heißt: der
 *                                                        Server hat ihn nicht bestätigt, es gilt der geladene Teil
 * `teilbestand` ist nur dann wahr, wenn ungeladene Rechnungen fehlen könnten.
 */
export function invoiceListView({ filter, liste, gefiltert }) {
  if (!isInvoiceFilter(filter)) {
    return { status: liste.status, invoices: liste.invoices, hasMore: !!liste.cursor, total: null, teilbestand: false, geladen: liste.invoices.length };
  }
  if (!gefiltert || gefiltert.key !== filter) {
    return { status: "loading", invoices: [], hasMore: false, total: null, teilbestand: false, geladen: 0 };
  }
  if (gefiltert.status === "partial") {
    const treffer = liste.invoices.filter((inv) => matchesInvoiceFilter(inv, filter));
    const teilbestand = !!liste.cursor;
    return { status: liste.status, invoices: treffer, hasMore: teilbestand, total: teilbestand ? null : treffer.length, teilbestand, geladen: liste.invoices.length };
  }
  return {
    status: gefiltert.status, invoices: gefiltert.invoices, hasMore: gefiltert.status === "ready" && !!gefiltert.cursor,
    total: gefiltert.status === "ready" ? gefiltert.total : null, teilbestand: false, geladen: gefiltert.invoices.length,
  };
}

/**
 * Frische erste Seite in eine bereits weiter geladene Liste übernehmen: geänderte Zeilen ersetzen, neue voranstellen,
 * nachgeladene Seiten behalten. Hängt die neue Seite nicht mehr mit der alten Liste zusammen, gilt nur die neue —
 * lieber weniger Zeilen als eine Lücke dazwischen.
 */
export function mergeFirstInvoicePage(alt, neu) {
  const frisch = Array.isArray(neu.invoices) ? neu.invoices : [];
  if (!neu.cursor || !alt || !Array.isArray(alt.invoices) || alt.invoices.length === 0) return { invoices: frisch, cursor: neu.cursor ?? null };
  const ids = new Set(frisch.map((r) => String(r.id)));
  const rest = alt.invoices.filter((r) => !ids.has(String(r.id)));
  const ueberlappt = rest.length < alt.invoices.length;
  if (rest.length === 0 || !ueberlappt) return { invoices: frisch, cursor: neu.cursor };
  return { invoices: [...frisch, ...rest], cursor: alt.cursor ?? null };
}

export const rechnungenAnzahl = (n) => `${n} ${n === 1 ? "Rechnung" : "Rechnungen"}`;

// Ein Leersatz je Filter. Er steht nur, wenn wirklich alle Rechnungen geprüft sind.
export const FILTER_EMPTY = Object.freeze({
  open: "Aktuell ist keine Rechnung offen.",
  overdue: "Aktuell ist keine Rechnung überfällig.",
  paid: "Es liegt noch keine bezahlte Rechnung vor.",
});
export const FILTER_EMPTY_TEXT = "Für diesen Filter wurden keine Rechnungen gefunden.";
export const partialEmptyTitle = (geladen) => `In den ${geladen} geladenen Rechnungen ist keine passende.`;
export const PARTIAL_HINT = "Ältere Rechnungen sind noch nicht geprüft. Laden Sie weitere Rechnungen, um sie einzubeziehen.";
export const LIST_EMPTY_TITLE = "Noch keine Rechnungen vorhanden";
export const LIST_EMPTY_TEXT = "Sobald eine Rechnung für eine gebuchte Sendung erstellt wurde, erscheint sie hier automatisch.";
export const LOADING_TEXT = "Rechnungen werden geladen …";
export const LOAD_ERROR_TEXT = "Die Rechnungen konnten nicht geladen werden.";
export const SUMMARY_UNKNOWN_TEXT = "Der offene Betrag ist gerade nicht verfügbar.";

// ── Zusammenfassung oberhalb der Liste ──────────────────────────────────────
// Nutzt AUSSCHLIESSLICH die serverseitige summary als Quelle für Betrag/Anzahl/
// Fälligkeit (keine lokale Neuberechnung als primäre Wahrheit — eine paginierte
// oder künftig eingeschränkte Liste dürfte sonst falsch als vollständig gelten;
// hier ist die Liste zwar aktuell unpaginiert, aber die Summary bleibt trotzdem
// die kanonische Quelle).
//
// Zustände:
//   "loading" / "error" — noch nichts bzw. nichts geladen: keine Aussage über Rechnungen, nie „keine vorhanden“
//   "empty"   — geladen, keine Rechnungen vorhanden
//   "open"    — mindestens eine offene Forderung (serverseitig)
//   "noOpen"  — Rechnungen vorhanden, und der Server meldet ausdrücklich keine offene Forderung
//   "unknown" — Rechnungen vorhanden, aber keine Summe vom Server: nicht als „nichts offen“ ausgeben
export function customerInvoiceSummary(invoices, serverSummary, status = "ready") {
  const list = Array.isArray(invoices) ? invoices : [];
  if (list.length === 0) return { state: status === "loading" || status === "error" ? status : "empty" };

  const s = serverSummary && typeof serverSummary === "object" ? serverSummary : null;
  const openCount = s && s.open_count != null && Number.isFinite(Number(s.open_count)) ? Number(s.open_count) : null;

  if (openCount === null) return { state: "unknown" };
  if (openCount <= 0) return { state: "noOpen" };
  // Beträge verschiedener Währungen werden nie addiert: Der Server nennt jede mit eigener Summe. Ohne diese Aufteilung
  // (älteres Backend) gilt seine eine Währung, und `mixedCurrency` sagt, dass weitere fehlen.
  const jeWaehrung = Array.isArray(s.by_currency) ? s.by_currency.filter((w) => w && Number(w.open_count) > 0) : [];
  const byCurrency = (jeWaehrung.length > 0 ? jeWaehrung : [s]).map(summeJeWaehrung);
  return {
    state: "open",
    ...byCurrency[0],
    byCurrency,
    mixedCurrency: s.mixed_currency === true && jeWaehrung.length === 0,
  };
}

const summeJeWaehrung = (w) => ({
  currency: typeof w.currency === "string" && w.currency ? w.currency : "EUR",
  openAmount: Number(w.open_amount) || 0,
  openCount: Number(w.open_count) || 0,
  overdueCount: Number(w.overdue_count) || 0,
  nextDueDate: w.next_due_date || null,
});
