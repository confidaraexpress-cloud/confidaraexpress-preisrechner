// Rechnungsstand — offener Rest, Gutschriften, Zahlungen, Erstattung und Währung in Kundenbereich und Verwaltung.
// Alle Beträge nennt das Backend; geprüft wird, dass keine Ansicht sie neu deutet, vermischt oder verschweigt, und dass
// ein Backend ohne die neuen Felder unverändert wie bisher gelesen wird.
//
// Run: node --test src/utils/rechnungsstand.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  confirmedInvoicePage, customerInvoiceSummary, invoiceDueLine, invoiceListView, isInvoiceFilter, matchesInvoiceFilter, paymentStatus,
} from "./customerInvoiceView.mjs";
import { overviewInvoiceFacts } from "./overviewModules.mjs";
import { cancellationStandView, normalizeCancellationRequest } from "./adminCancellations.mjs";

const wurzel = join(dirname(fileURLToPath(import.meta.url)), "..");
const lies = (pfad) => readFileSync(join(wurzel, pfad), "utf8").replace(/\r\n/g, "\n");
const NB = "\u00a0";
const glatt = (s) => String(s).replaceAll(NB, " ");

const eur = { currency: "EUR", open_amount: 18.5, open_count: 1, overdue_count: 0, next_due_date: "2026-08-31" };
const chf = { currency: "CHF", open_amount: 40, open_count: 2, overdue_count: 1, next_due_date: "2026-07-01" };

/* ── Kundenbereich ─────────────────────────────────────────────────────────── */

test("K1 — „Bezahlt“ enthält keine stornierte Rechnung, auch wenn nur der geladene Teil gefiltert wird", () => {
  const bezahlt = { id: 1, status: "paid" }, storniert = { id: 2, status: "paid", is_cancelled: true };
  assert.equal(matchesInvoiceFilter(bezahlt, "paid"), true);
  assert.equal(matchesInvoiceFilter(storniert, "paid"), false);
  assert.equal(paymentStatus(storniert)[1], "Storniert", "Filter und Statuswort sagen dasselbe");
  const sicht = invoiceListView({
    filter: "paid", liste: { status: "ready", invoices: [bezahlt, storniert], cursor: null },
    gefiltert: { key: "paid", status: "partial", invoices: [], cursor: null, total: null },
  });
  assert.deepEqual(sicht.invoices.map((i) => i.id), [1]);
});

test("K2 — die Kennzahl nennt jede Währung mit eigener Summe; nichts wird addiert oder verschwiegen", () => {
  const s = customerInvoiceSummary([{ id: 1 }], { ...chf, mixed_currency: true, by_currency: [chf, eur] });
  assert.equal(s.state, "open");
  assert.deepEqual(s.byCurrency, [
    { currency: "CHF", openAmount: 40, openCount: 2, overdueCount: 1, nextDueDate: "2026-07-01" },
    { currency: "EUR", openAmount: 18.5, openCount: 1, overdueCount: 0, nextDueDate: "2026-08-31" },
  ]);
  assert.equal(s.mixedCurrency, false, "der Hinweis auf fehlende Währungen entfällt, sobald jede genannt ist");
  assert.deepEqual(overviewInvoiceFacts([{ id: 1 }], { ...chf, mixed_currency: true, by_currency: [chf, eur] }).byCurrency, s.byCurrency);
});

test("K3 — ein Backend ohne Aufteilung: eine Währung wie bisher, samt Hinweis auf weitere", () => {
  const s = customerInvoiceSummary([{ id: 1 }], { ...chf, mixed_currency: true });
  assert.deepEqual(s.byCurrency, [{ currency: "CHF", openAmount: 40, openCount: 2, overdueCount: 1, nextDueDate: "2026-07-01" }]);
  assert.equal(s.mixedCurrency, true);
});

test("K4 — der Klick auf eine Währung führt in genau diese Rechnungen", () => {
  for (const f of ["open", "overdue", "paid", "open:CHF", "overdue:EUR"]) assert.equal(isInvoiceFilter(f), true, f);
  for (const f of ["", ":CHF", "open:", "open:chf", "open:CHFX", "alle:CHF", "open:CHF&x=1", null]) assert.equal(isInvoiceFilter(f), false, String(f));
  const inChf = { id: 1, status: "unpaid", currency: "CHF" }, inEur = { id: 2, status: "unpaid" };
  assert.deepEqual([inChf, inEur].map((i) => matchesInvoiceFilter(i, "open:CHF")), [true, false]);
  assert.deepEqual([inChf, inEur].map((i) => matchesInvoiceFilter(i, "open:EUR")), [false, true], "ohne Angabe ist die Währung Euro");
  const antwort = (filter) => ({ invoices: [inChf], nextCursor: null, filter });
  assert.equal(confirmedInvoicePage(antwort({ status: "open", currency: "CHF", total: 1 }), "open:CHF").total, 1);
  assert.equal(confirmedInvoicePage(antwort({ status: "open", total: 3 }), "open:CHF"), null, "ohne Bestätigung der Währung zählt der Server etwas anderes");
  assert.equal(confirmedInvoicePage(antwort({ status: "open", currency: "CHF", total: 1 }), "open"), null);
});

test("K5 — vollständig gutgeschrieben: keine Forderung, keine Fälligkeit und nicht „Offen“", () => {
  const voll = { id: 1, status: "unpaid", is_fully_credited: true, is_payable: false, due_date: "2026-07-01", open_amount: "0.00", credited_amount: "23.50" };
  assert.deepEqual(paymentStatus(voll), ["neutral", "Gutgeschrieben"]);
  assert.equal(invoiceDueLine(voll), null);
  assert.equal(matchesInvoiceFilter(voll, "open"), false);
  assert.equal(matchesInvoiceFilter(voll, "paid"), false);
  assert.equal(paymentStatus({ ...voll, status: "paid" })[1], "Bezahlt", "eine bezahlte Rechnung bleibt bezahlt");
});

/* ── Stornoansicht ─────────────────────────────────────────────────────────── */

const beleg = (mehr) => ({
  id: 7, invoiceNumber: "CE-RE26-00007", kind: "single", status: "unpaid", amount: "23.50", currency: "EUR", shipmentsCount: 1,
  shipmentAmount: "23.50", isProductive: true, isCancelled: false, cancellationNumber: null, cancellationDate: null,
  openAmount: "23.50", creditedAmount: "0", paidAmount: "0", refundDue: "0", refundedAmount: "0", isFullyCredited: false, creditNotes: [], ...mehr,
});
const stufen = (invoices, mehr = {}) => Object.fromEntries(cancellationStandView(normalizeCancellationRequest(
  { id: 1, status: "accepted", invoice: invoices[0] ? { id: invoices[0].id, invoiceNumber: invoices[0].invoiceNumber, status: invoices[0].status } : null, invoices, ...mehr },
)).map((s) => [s.key, s]));

test("S1 — die Stornoansicht nennt jeden Beleg der Sendung mit eigenem Weg, auch Gutschriften und Nachberechnungen", () => {
  const s = stufen([
    beleg({ creditedAmount: "5.00", openAmount: "18.50", creditNotes: [{ id: 3, number: "CE-RK26-00001", kind: "credit", amount: "-5.00", currency: "EUR", issuedOn: "2026-08-02", isReversed: false }] }),
    beleg({ id: 8, invoiceNumber: "CE-RE26-00008", kind: "supplementary", amount: "4.00", openAmount: "4.00" }),
  ]);
  assert.deepEqual(s.beleg.belege.map((b) => [b.id, b.titel]), [[7, "Rechnung CE-RE26-00007"], [8, "Nachberechnung CE-RE26-00008"]]);
  const zeilen = s.beleg.belege[0].zeilen.map(glatt);
  assert.ok(zeilen.includes("Gutschrift CE-RK26-00001 über 5,00 €"), zeilen.join(" | "));
  assert.ok(zeilen.includes("Noch offen: 18,50 €"), zeilen.join(" | "));
  assert.deepEqual([s.beleg.stand, s.beleg.label], ["belegt", "Teilweise gutgeschrieben"]);
});

test("S2 — Sammelrechnung: Anteil dieser Sendung statt des ganzen Belegs, und nur ihre Gutschrift zählt", () => {
  const s = stufen([beleg({ kind: "consolidated", amount: "60.00", shipmentsCount: 3, shipmentAmount: "20.00", openAmount: "60.00" })]);
  assert.equal(s.beleg.stand, "nicht_erfasst");
  assert.equal(glatt(s.beleg.belege[0].hinweis), "Sammelrechnung mit 3 Sendungen, Anteil dieser Sendung 20,00 €");
  const eigen = stufen([beleg({ kind: "consolidated", amount: "60.00", shipmentsCount: 3, shipmentAmount: "20.00", creditedAmount: "20.00", openAmount: "40.00",
    creditNotes: [{ id: 4, number: "CE-RK26-00002", kind: "credit", amount: "-20.00", currency: "EUR", issuedOn: "2026-08-02", isReversed: false }] })]).beleg;
  assert.deepEqual([eigen.stand, eigen.label], ["belegt", "Gutschrift erstellt"]);
  assert.ok(eigen.belege[0].zeilen.map(glatt).includes("Noch offen auf der ganzen Sammelrechnung: 40,00 €"));
  const fremd = stufen([beleg({ kind: "consolidated", amount: "60.00", shipmentsCount: 3, shipmentAmount: "20.00", creditedAmount: "20.00", openAmount: "40.00", creditNotes: [] })]);
  assert.equal(fremd.beleg.stand, "nicht_erfasst", "die Gutschrift einer anderen Sendung ist keine Korrektur dieser");
});

test("S3 — Erstattung: offen und geleistet sind zwei Angaben, eine Gutschrift allein ist keine Zahlung", () => {
  const offen = stufen([beleg({ status: "paid", creditedAmount: "5.00", paidAmount: "23.50", openAmount: "0", refundDue: "5.00" })]).erstattung;
  assert.deepEqual([offen.stand, offen.label], ["offen", "Offen"]);
  assert.match(glatt(offen.text), /5,00 € sind noch zu erstatten/);
  const geleistet = stufen([beleg({ status: "paid", creditedAmount: "5.00", paidAmount: "18.50", openAmount: "0", refundDue: "0", refundedAmount: "5.00" })]).erstattung;
  assert.deepEqual([geleistet.stand, geleistet.label], ["belegt", "Erfasst"]);
  assert.match(glatt(geleistet.text), /5,00 € sind als erstattet erfasst/);
  const alt = stufen([beleg({ status: "paid", isCancelled: true, openAmount: "0", paidAmount: "23.50" })]).erstattung;
  assert.equal(alt.stand, "nicht_erfasst", "eine Zahlung vor der Erfassung im System sagt nichts über das Bankkonto");
  const nichts = stufen([beleg({})]).erstattung;
  assert.deepEqual([nichts.stand, nichts.label], ["entfaellt", "Nicht nötig"]);
});

test("S4 — ein Backend ohne Belegliste: die Stornoansicht bleibt beim bisherigen Stand", () => {
  const s = Object.fromEntries(cancellationStandView(normalizeCancellationRequest(
    { id: 1, status: "accepted", invoice: { id: 9, invoiceNumber: "CE-RE26-00009", status: "paid" } })).map((x) => [x.key, x]));
  assert.equal(s.beleg.stand, "nicht_erfasst");
  assert.match(s.erstattung.text, /Ob Geld zurückgezahlt wurde, zeigt nur das Bankkonto/);
});

/* ── Verwaltung ────────────────────────────────────────────────────────────── */

test("V1 — kein Rechnungsbetrag der Verwaltung ist fest in Euro gesetzt", () => {
  for (const pfad of ["pages/admin/AdminInvoicesPage.jsx", "pages/admin/AdminInvoiceDetailPage.jsx"]) {
    assert.doesNotMatch(lies(pfad), /\bmoney\(/, `${pfad}: ein Frankenbetrag stünde als Euro da`);
  }
  assert.doesNotMatch(lies("pages/admin/AdminSuchePage.jsx"), /money\(i\.betrag\)/);
  assert.doesNotMatch(lies("pages/admin/AdminShipmentDetailPage.jsx"), /money\(firstDefined\(invoice\./);
});
