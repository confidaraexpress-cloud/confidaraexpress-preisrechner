// Gutschriften, Zahlungen und Erstattungen einer Rechnung im Adminbereich — Stand, Formular, Nutzdaten, Fehler, Vertrag der Seite.
//
// Run: node --test src/utils/adminInvoiceLedgerView.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  LEDGER_TEXT, VORGANG, gutschriftVersicherung, ledgerError, ledgerView, leeresFormular, manualSourceView, vorgangBody,
} from "./adminInvoiceLedgerView.mjs";
import { belegStatus, payability, paymentStatus, payErrorMessage } from "./adminInvoiceView.mjs";
import { berlinToday, reversalError } from "./manualInvoiceView.mjs";

const wurzel = join(dirname(fileURLToPath(import.meta.url)), "..");
const lies = (pfad) => readFileSync(join(wurzel, pfad), "utf8").replace(/\r\n/g, "\n");
const glatt = (s) => String(s).replaceAll("\u00a0", " ");
const KEY = "3f1c0c1e-0000-4000-8000-000000000001";

const rechnung = (mehr = {}) => ({
  id: 7, invoice_number: "CE-RE26-00007", status: "unpaid", is_productive: true, is_payable: true, is_cancelled: false, currency: "EUR",
  amount: "23.50", gross_amount: "23.50", insurance_gross: null, billing_mode: "single",
  open_amount: "23.50", credited_amount: "0", paid_amount: "0", refund_due: "0", is_fully_credited: false,
  shipments: [], shipments_total: 0, manual_source: null, credit_notes: [], payments: [], ...mehr,
});
const sammel = (mehr = {}) => rechnung({
  billing_mode: "consolidated_7d", amount: "60.00", gross_amount: "60.00", open_amount: "60.00", shipments_total: 3,
  shipments: [
    { id: 11, order_confirmation_number: "CE-AB26-00011", amount: "20.00", insurance: null },
    { id: 12, order_confirmation_number: "CE-AB26-00012", amount: "25.00", insurance: "5.00" },
    { id: 13, order_confirmation_number: null, amount: "15.00", insurance: "0.00" },
  ], ...mehr,
});

test("L1 — ein Backend ohne Zahlungen und Gutschriften ergibt keinen Stand und keine neuen Aktionen", () => {
  const alt = rechnung();
  for (const feld of ["open_amount", "payments", "credit_notes"]) {
    const r = { ...alt }; delete r[feld];
    assert.equal(ledgerView(r), null, feld);
  }
  assert.equal(ledgerView(null), null);
});

test("L2 — der Stand übernimmt die Beträge des Servers in der Währung der Rechnung", () => {
  const l = ledgerView(rechnung({ open_amount: "18.50", credited_amount: "5.00" }));
  assert.deepEqual(l.stand.map(([k, v]) => [k, glatt(v)]), [["Noch offen", "18,50 €"], ["Bezahlt", "0,00 €"], ["Gutgeschrieben", "5,00 €"]]);
  assert.equal(l.abweichend, true);
  assert.equal(ledgerView(rechnung()).abweichend, false, "ohne Gutschrift und Zahlung steht nur der Rechnungsbetrag");
  const chf = ledgerView(rechnung({ currency: "CHF" }));
  assert.deepEqual([glatt(chf.openText), chf.einheit], ["23,50 CHF", "CHF"]);
});

test("L3 — angeboten wird nur, was der Stand zulässt", () => {
  const wege = (r) => { const l = ledgerView(r); return [l.kannZahlung, l.kannErstattung, l.kannGutschrift]; };
  assert.deepEqual(wege(rechnung()), [true, false, true]);
  assert.deepEqual(wege(rechnung({ status: "paid", open_amount: "0", paid_amount: "23.50" })), [false, false, true]);
  assert.deepEqual(wege(rechnung({ status: "paid", open_amount: "0", paid_amount: "23.50", credited_amount: "5", refund_due: "5.00" })), [false, true, true]);
  assert.deepEqual(wege(rechnung({ is_cancelled: true, open_amount: "0", paid_amount: "10", refund_due: "10.00" })), [false, true, false], "storniert: nur noch die Erstattung");
  assert.deepEqual(wege(rechnung({ open_amount: "0", credited_amount: "23.50", is_fully_credited: true })), [false, false, false]);
  assert.deepEqual(wege(rechnung({ is_productive: false })), [false, false, false], "ein Testbeleg ist keine Forderung");
});

test("L4 — Verlauf: aufgehobene Buchungen bleiben stehen und lassen sich nicht erneut aufheben", () => {
  const l = ledgerView(rechnung({ payments: [
    { id: 1, kind: "payment", amount: "10.00", paid_on: "2026-08-02", reference: "Kontoauszug 14", source: "recorded", recorded_by: "Erika", reversed: true },
    { id: 2, kind: "reversal", amount: "-10.00", paid_on: "2026-08-03", reference: "Rücklastschrift", source: "recorded", recorded_by: "Erika", reversed: false },
    { id: 3, kind: "refund", amount: "-4.00", paid_on: "2026-08-04", reference: null, source: "recorded", recorded_by: null, reversed: false },
  ] }));
  assert.deepEqual(l.zahlungen.map((z) => [z.titel, glatt(z.betrag), z.datum, z.aufgehoben, z.aufhebbar]), [
    ["Zahlung", "10,00 €", "02.08.2026", true, false], ["Aufhebung", "10,00 €", "03.08.2026", false, false], ["Erstattung", "4,00 €", "04.08.2026", false, true],
  ]);
  assert.equal(l.altzahlung, false);
  assert.equal(ledgerView(rechnung({ status: "paid", open_amount: "0", paid_amount: "23.50" })).altzahlung, true, "bezahlt ohne Eintrag: früherer Bestand");
});

test("L5 — Teilzahlung und Erstattung: Betrag in Cent, Datum heute in Berlin, Schlüssel und Bestätigung", () => {
  const l = ledgerView(rechnung());
  assert.equal(leeresFormular("zahlung").paidOn, berlinToday());
  const ok = vorgangBody("zahlung", { ...leeresFormular("zahlung"), amount: "1.010,5", paidOn: "2026-08-02", reference: " Auszug 3 " }, l, { key: KEY });
  assert.deepEqual(ok.body, { amountCents: 101050, paidOn: "2026-08-02", reference: "Auszug 3", idempotencyKey: KEY, confirm: true });
  for (const amount of ["", "0", "-5", "abc", "1,234"]) {
    const r = vorgangBody("erstattung", { ...leeresFormular("erstattung"), amount }, l, { key: KEY });
    assert.equal(r.ok, false, amount);
    assert.ok(r.errors.amount, amount);
  }
  assert.deepEqual(vorgangBody("aufhebung", { ...leeresFormular("aufhebung"), reason: "Rücklastschrift" }, l, { key: KEY, ziel: null }).body,
    { paymentId: null, reason: "Rücklastschrift", idempotencyKey: KEY, confirm: true }, "frühere Zahlung ohne eigenen Eintrag");
});

test("L6 — Gutschrift: Begründung und Freigabe sind Pflicht, Versicherung nur als Teil des Betrags", () => {
  const l = ledgerView(rechnung({ insurance_gross: "5.00" }));
  assert.equal(glatt(l.versicherung), "5,00 €");
  const form = { ...leeresFormular("gutschrift"), amount: "5,00", reason: "Falsch berechnet", approvedBy: "Erika Nordmann" };
  assert.deepEqual(vorgangBody("gutschrift", form, l, { key: KEY }).body,
    { reason: "Falsch berechnet", approvedBy: "Erika Nordmann", grossCents: 500, acknowledgeRefund: false, idempotencyKey: KEY, confirm: true });
  assert.equal(vorgangBody("gutschrift", { ...form, insurance: "2,00" }, l, { key: KEY }).body.insuranceCents, 200);
  assert.match(vorgangBody("gutschrift", { ...form, insurance: "6,00" }, l, { key: KEY }).errors.insurance, /nicht höher/);
  const leer = vorgangBody("gutschrift", leeresFormular("gutschrift"), l, { key: KEY });
  assert.deepEqual(Object.keys(leer.errors).sort(), ["amount", "approvedBy", "reason"]);
});

test("L7 — Sammelrechnung: ohne Auswahl der Sendung keine Gutschrift; jede Sendung nennt ihren Anteil", () => {
  const l = ledgerView(sammel());
  assert.deepEqual(l.sendungen.map((s) => [s.nummer, glatt(s.betrag), s.versicherung && glatt(s.versicherung)]),
    [["CE-AB26-00011", "20,00 €", null], ["CE-AB26-00012", "25,00 €", "5,00 €"], ["Sendung #13", "15,00 €", null]]);
  const form = { ...leeresFormular("gutschrift"), amount: "20", reason: "Sendung storniert", approvedBy: "Erika Nordmann" };
  assert.match(vorgangBody("gutschrift", form, l, { key: KEY }).errors.shipmentId, /Sendung auswählen/);
  assert.equal(vorgangBody("gutschrift", { ...form, shipmentId: "11" }, l, { key: KEY }).body.shipmentId, 11);
  // Der Versicherungsanteil gehört zur gewählten Sendung: Ohne Eingabefeld zählt ein stehen gebliebener Rest nicht.
  assert.deepEqual(["", "11", "12", "13"].map((id) => Boolean(gutschriftVersicherung(l, id))), [false, false, true, false]);
  const rest = { ...form, amount: "4,00", insurance: "5,00" };
  assert.match(vorgangBody("gutschrift", { ...rest, shipmentId: "12" }, l, { key: KEY }).errors.insurance, /nicht höher/);
  const ohne = vorgangBody("gutschrift", { ...rest, shipmentId: "11" }, l, { key: KEY });
  assert.deepEqual([ohne.ok, ohne.body.grossCents, "insuranceCents" in ohne.body], [true, 400, false]);
  const mitBeleg = ledgerView(sammel({ credit_notes: [{ id: 4, number: "CE-RK26-00004", kind: "credit", amount: "-20.00", currency: "EUR", issued_on: "2026-08-02", shipment_id: 11, reversed: false, reason: "Storno", approved_by: "Erika" }] }));
  assert.ok(mitBeleg.gutschriften[0].angaben.includes("Sendung CE-AB26-00011"));
  assert.equal(ledgerView(sammel({ shipments: [], shipments_total: 0 })).sammel, true, "auch ohne Liste bleibt es eine Sammelrechnung");
});

test("L8 — Ablehnungen stehen am passenden Feld; ein unbekannter Fehler erscheint nie roh", () => {
  const hoch = ledgerError(409, { code: "CREDIT_NOTE_EXCEEDS", error: "Der Betrag ist zu hoch. Möglich sind noch 18,50 EUR." });
  assert.deepEqual(hoch, { text: "", errors: { amount: "Der Betrag ist zu hoch. Möglich sind noch 18,50 EUR." } });
  assert.ok(ledgerError(409, { code: "CREDIT_NOTE_REFUND_ACK_REQUIRED", error: "Bitte bestätigen." }).errors.acknowledgeRefund);
  assert.deepEqual(ledgerError(400, { code: "VALIDATION_FAILED", error: "Bitte prüfen.", errors: [{ field: "grossCents", message: "Bitte einen Betrag angeben." }, { field: "confirm", message: "x" }] }).errors,
    { amount: "Bitte einen Betrag angeben." });
  assert.equal(ledgerError(409, { code: "INVOICE_SETTLED", error: "Zu dieser Rechnung ist kein Betrag mehr offen." }).text, "Zu dieser Rechnung ist kein Betrag mehr offen.");
  assert.match(ledgerError(409, { code: "CREDIT_NOTE_ISSUE_BLOCKED", error: "Gesperrt.", blockers: [{ message: "Die Ausstellerdaten sind unvollständig." }] }).text, /Ausstellerdaten/);
  for (const [status, body] of [[500, { error: "relation invoice_payments does not exist" }], [404, {}], [409, { code: "NEU", error: "interner Text" }]]) {
    assert.deepEqual(ledgerError(status, body), { text: LEDGER_TEXT.fehlgeschlagen, errors: {} });
  }
});

test("L9 — vollständig gutgeschrieben ist weder offen noch bezahlt noch ein Testbeleg", () => {
  const voll = rechnung({ open_amount: "0", credited_amount: "23.50", is_fully_credited: true, is_payable: false });
  assert.deepEqual([paymentStatus(voll).label, belegStatus(voll).label], ["Gutgeschrieben", "Gutgeschrieben"]);
  assert.match(payability(voll).reason, /vollständig gutgeschrieben/);
  assert.equal(paymentStatus({ ...voll, status: "paid" }).label, "Bezahlt");
  assert.equal(payErrorMessage(409, "invoice_settled"), "Zu dieser Rechnung ist kein Betrag mehr offen.");
  assert.match(reversalError(409, { code: "REVERSAL_BLOCKED_BY_CREDIT_NOTE" }).text, /zuerst die Gutschrift aufheben/);
});

test("L10 — abgebrochene Passkey-Bestätigung: nicht ausgeführt statt fehlgeschlagen", () => {
  const text = "Die Aktion wurde nicht bestätigt und deshalb nicht ausgeführt.";
  assert.deepEqual(ledgerError(428, { code: "STEP_UP_REQUIRED", error: "x" }), { text, errors: {} });
  assert.equal(reversalError(428, { code: "STEP_UP_REQUIRED", error: "x" }).text, text);
});

test("L10 — Herkunft einer manuellen Rechnung mit Prüfhinweis nur auf Ansage des Servers", () => {
  assert.equal(manualSourceView(rechnung()), null);
  const q = { kind: "shipment", billing_kind: "primary", shipment_id: 11, order_id: null, number: "CE-AB26-00011", shipment_amount: "23.80", amount_differs: true };
  const v = manualSourceView(rechnung({ manual_source: q }));
  assert.deepEqual([v.bezug, v.shipmentId], ["Rechnung zu Sendung CE-AB26-00011", 11]);
  assert.equal(glatt(v.hinweis), "Der Rechnungsbetrag weicht vom Sendungspreis ab (23,80 €). Bitte prüfen.");
  assert.equal(manualSourceView(rechnung({ manual_source: { ...q, amount_differs: false } })).hinweis, null);
  assert.equal(manualSourceView(rechnung({ manual_source: { ...q, kind: "order", shipment_id: null, order_id: 5, number: null, billing_kind: "supplementary" } })).bezug, "Nachberechnung zu Lagerauftrag #5");
});

test("L11 — jeder Vorgang sagt, was er nicht tut, und die Seite zeigt ihn nur mit Serverstand", () => {
  assert.match(VORGANG.gutschrift.text(), /keine E-Mail/);
  assert.match(VORGANG.gutschrift.text(), /kein Geld/);
  assert.match(VORGANG.erstattung.text({ refundText: "5,00 €" }), /überweist nichts/);
  const seite = lies("pages/admin/AdminInvoiceDetailPage.jsx");
  assert.match(seite, /\{ledger && productive && <InvoicePayments /);
  assert.match(seite, /\{ledger && productive && \(ledger\.kannGutschrift \|\| ledger\.gutschriften\.length > 0\) && \(/);
  assert.equal((seite.match(/paid: hatZahlung/g) || []).length, 2, "beide Stornowege verlangen die Bestätigung auch nach einer Teilzahlung");
  const dialog = lies("components/admin/InvoiceLedger.jsx");
  assert.match(dialog, /const schluessel = useRef\(newIdempotencyKey\(\)\);/, "ein Schlüssel je geöffnetem Dialog");
  assert.match(dialog, /if \(busy\) return;/);
  // Kein Betrag wird hier berechnet: Rest, Höchstbetrag und Aufteilung nennt der Server.
  for (const pfad of ["utils/adminInvoiceLedgerView.mjs", "utils/invoiceBalance.mjs", "components/admin/InvoiceLedger.jsx"]) {
    assert.doesNotMatch(lies(pfad), /\b(open|credited|paid|gross|refundDue)\b\s*[-+*/]\s*(\w+\.)?(open|credited|paid|gross|refundDue)\b/, pfad);
  }
});
