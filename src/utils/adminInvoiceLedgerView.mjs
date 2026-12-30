// Gutschriften, Zahlungen und Erstattungen einer Rechnung im Adminbereich: Texte, Formularprüfung, Nutzdaten und
// Fehlerabbildung. Framework-frei. Offener Rest, Höchstbeträge und die Aufteilung in Netto und Umsatzsteuer kommen immer
// vom Server; hier wird nur die Eingabe („12,50“) in Cent gelesen.
//
// Ein Backend ohne diese Felder ergibt `null`: Dann bleibt die Rechnungsseite, wie sie war, ohne die neuen Aktionen.
import { formatInvoiceAmount } from "./invoiceView.mjs";
import { invoiceBalance } from "./invoiceBalance.mjs";
import { isProductiveInvoice, amountFields } from "./adminInvoiceView.mjs";
import { berlinToday, blockerText, isCancelledInvoice, parseEuroCents } from "./manualInvoiceView.mjs";
import { dateDE } from "./formatters.js";
import { STEP_UP_OFFEN_TEXT } from "./adminSicherheit.mjs";

const text = (v) => (typeof v === "string" ? v.trim() : "");
const zahl = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

const HERKUNFT = Object.freeze({ mark_paid: "als bezahlt markiert", carried_over: "aus dem früheren Bestand übernommen" });
const ZAHLUNGSART = Object.freeze({ payment: "Zahlung", refund: "Erstattung", reversal: "Aufhebung" });

function zahlungszeile(z, currency) {
  return {
    id: z.id,
    titel: ZAHLUNGSART[z.kind] || "Buchung",
    betrag: formatInvoiceAmount(Math.abs(Number(z.amount)), currency),
    datum: z.paid_on ? dateDE(z.paid_on) : "—",
    angaben: [text(z.reference), HERKUNFT[z.source], text(z.recorded_by) && `erfasst von ${text(z.recorded_by)}`].filter(Boolean),
    aufgehoben: z.reversed === true,
    aufhebbar: (z.kind === "payment" || z.kind === "refund") && z.reversed !== true,
    kind: z.kind,
  };
}

function gutschriftzeile(g, nummerJeSendung) {
  const sendung = g.shipment_id != null ? nummerJeSendung.get(String(g.shipment_id)) : null;
  return {
    id: g.id,
    number: g.number,
    titel: g.kind === "reversal" ? `Aufhebung ${g.number}` : `Gutschrift ${g.number}`,
    betrag: formatInvoiceAmount(Math.abs(Number(g.amount)), g.currency),
    datum: g.issued_on ? dateDE(g.issued_on) : "—",
    angaben: [text(g.reason), sendung && `Sendung ${sendung}`, text(g.approved_by) && `freigegeben durch ${text(g.approved_by)}`].filter(Boolean),
    aufgehoben: g.reversed === true,
    aufhebbar: g.kind === "credit" && g.reversed !== true,
  };
}

/** Stand, Verlauf und erlaubte Vorgänge einer Rechnung; null ohne die Angaben des Servers. */
export function ledgerView(inv) {
  const stand = invoiceBalance(inv);
  if (!stand || !Array.isArray(inv.payments) || !Array.isArray(inv.credit_notes)) return null;
  const geld = (v) => formatInvoiceAmount(v, stand.currency);
  const wirksam = isProductiveInvoice(inv) && !isCancelledInvoice(inv);
  const sendungen = (Array.isArray(inv.shipments) ? inv.shipments : []).map((s) => ({
    id: s.id,
    nummer: text(s.order_confirmation_number) || `Sendung #${s.id}`,
    betrag: zahl(s.amount) === null ? "—" : geld(s.amount),
    versicherung: zahl(s.insurance) > 0 ? geld(s.insurance) : null,
  }));
  const beleg = amountFields(inv);
  return {
    currency: stand.currency, einheit: stand.currency === "EUR" ? "€" : stand.currency,
    open: stand.open, paid: stand.paid, credited: stand.credited, refundDue: stand.refundDue,
    fullyCredited: stand.fullyCredited,
    stand: [
      ["Noch offen", geld(stand.open)],
      ["Bezahlt", geld(stand.paid)],
      ["Gutgeschrieben", geld(stand.credited)],
      ...(stand.refundDue > 0 ? [["Noch zu erstatten", geld(stand.refundDue)]] : []),
    ],
    openText: geld(stand.open), refundText: geld(stand.refundDue), grossText: geld(beleg.gross),
    abweichend: stand.credited > 0 || (stand.paid > 0 && stand.open > 0),
    zahlungen: inv.payments.map((z) => zahlungszeile(z, stand.currency)),
    gutschriften: inv.credit_notes.map((g) => gutschriftzeile(g, new Map(sendungen.map((s) => [String(s.id), s.nummer])))),
    // Vor der Zahlungserfassung bezahlt: Es gibt keinen Eintrag, aufgehoben wird die eine Zahlung der Rechnung.
    altzahlung: stand.paid > 0 && inv.payments.length === 0,
    kannZahlung: wirksam && stand.open > 0,
    kannErstattung: isProductiveInvoice(inv) && stand.refundDue > 0,
    kannGutschrift: wirksam && !stand.fullyCredited,
    // Ein Gegenbeleg lebt die Forderung wieder auf; an einer stornierten Rechnung gibt es keine mehr.
    gutschriftAufhebbar: wirksam,
    sammel: inv.billing_mode === "consolidated_7d",
    sendungen,
    sendungenGesamt: Number.isInteger(inv.shipments_total) ? inv.shipments_total : sendungen.length,
    versicherung: beleg.insuranceGross > 0 ? geld(beleg.insuranceGross) : null,
  };
}

/** Wozu eine manuell erstellte Rechnung gehört, samt Prüfhinweis; null ohne Quelle. */
export function manualSourceView(inv) {
  const q = inv && inv.manual_source && typeof inv.manual_source === "object" ? inv.manual_source : null;
  if (!q) return null;
  const sendung = q.kind === "shipment";
  return {
    bezug: `${q.billing_kind === "supplementary" ? "Nachberechnung" : "Rechnung"} zu ${sendung ? "Sendung" : "Lagerauftrag"} ${text(q.number) || `#${sendung ? q.shipment_id : q.order_id}`}`,
    shipmentId: sendung ? q.shipment_id ?? null : null,
    hinweis: q.amount_differs === true
      ? `Der Rechnungsbetrag weicht vom Sendungspreis ab${zahl(q.shipment_amount) === null ? "" : ` (${formatInvoiceAmount(q.shipment_amount, "EUR")})`}. Bitte prüfen.`
      : null,
  };
}

// ── Vorgänge ─────────────────────────────────────────────────────────────────
// Je Vorgang ein Dialog. `text` sagt, was geschieht und was nicht: Kein Vorgang sendet eine E-Mail oder bewegt Geld.
export const LEDGER_TEXT = Object.freeze({
  verlaufTitel: "Zahlungsverlauf",
  verlaufLeer: "Noch keine Zahlung erfasst.",
  altzahlung: "Diese Rechnung wurde vor der Zahlungserfassung als bezahlt markiert.",
  gutschriftTitel: "Gutschriften",
  gutschriftHinweis: "Eine Gutschrift (Rechnungskorrektur) mindert die Forderung um einen Teilbetrag. Die Rechnung selbst bleibt unverändert.",
  gutschriftVoll: "Die Rechnung ist vollständig gutgeschrieben.",
  aufgehoben: "Aufgehoben",
  protokoll: "Die Aktion wird im Protokoll festgehalten.",
  fehlgeschlagen: "Die Aktion ist fehlgeschlagen. Bitte erneut versuchen.",
  netz: "Keine Antwort erhalten. Sie können es erneut versuchen, der Vorgang wird nicht doppelt gebucht.",
  pdfFehler: "Das PDF konnte nicht geladen werden.",
});

export const VORGANG = Object.freeze({
  zahlung: {
    oeffnen: "Zahlung erfassen", titel: "Zahlung erfassen", bestaetigen: "Zahlung buchen", laeuft: "Wird gebucht…", fertig: "Zahlung erfasst.",
    text: (l) => `Erfasst einen Zahlungseingang. Offen sind ${l.openText}. Erst wenn nichts mehr offen ist, gilt die Rechnung als bezahlt.`,
  },
  erstattung: {
    oeffnen: "Erstattung erfassen", titel: "Erstattung erfassen", bestaetigen: "Erstattung buchen", laeuft: "Wird gebucht…", fertig: "Erstattung erfasst.",
    text: (l) => `Erfasst eine bereits ausgeführte Rückzahlung. Offen sind ${l.refundText}. Das System überweist nichts.`,
  },
  aufhebung: {
    oeffnen: "Aufheben", titel: "Buchung aufheben", bestaetigen: "Buchung aufheben", laeuft: "Wird aufgehoben…", fertig: "Buchung aufgehoben.",
    text: () => "Die Buchung bleibt im Verlauf stehen und wird durch eine Gegenbuchung ausgeglichen. Der offene Betrag ändert sich sofort.",
  },
  gutschrift: {
    oeffnen: "Gutschrift erstellen", titel: "Gutschrift erstellen", bestaetigen: "Gutschrift ausstellen", laeuft: "Wird ausgestellt…", fertig: "Gutschrift ausgestellt.",
    text: () => "Stellt eine Rechnungskorrektur mit eigener Nummer und PDF aus. Der Kunde sieht sie bei seiner Rechnung. Es wird keine E-Mail versendet und kein Geld zurückgezahlt.",
  },
  gutschriftAufheben: {
    oeffnen: "Gutschrift aufheben", titel: "Gutschrift aufheben", bestaetigen: "Aufhebung ausstellen", laeuft: "Wird ausgestellt…", fertig: "Gutschrift aufgehoben.",
    text: () => "Stellt einen Gegenbeleg mit eigener Nummer aus. Die gutgeschriebene Summe ist danach wieder offen.",
  },
});

export const leeresFormular = (art) => ({
  amount: "", insurance: "", shipmentId: "", reason: "", approvedBy: "", reference: "", acknowledgeRefund: false,
  paidOn: art === "zahlung" || art === "erstattung" ? berlinToday() : "",
});

const PFLICHT_BETRAG = "Bitte einen Betrag größer als 0 angeben.";

/** Zusatzversicherung, die sich gutschreiben lässt: bei einer Sammelrechnung die der gewählten Sendung. `null` = kein Eingabefeld. */
export function gutschriftVersicherung(ledger, shipmentId) {
  if (!ledger.sammel) return ledger.versicherung ?? null;
  return ledger.sendungen.find((s) => String(s.id) === String(shipmentId))?.versicherung ?? null;
}

/** Eingaben → Nutzdaten. `ziel` ist der Eintrag, den ein Aufheben betrifft. */
export function vorgangBody(art, form, ledger, { key, ziel = null } = {}) {
  const errors = {};
  const pflicht = (feld, meldung) => { const s = text(form[feld]); if (!s) errors[feld] = meldung; return s; };
  const cent = (feld) => { const c = parseEuroCents(form[feld]); if (!(c > 0)) errors[feld] = PFLICHT_BETRAG; return c; };
  let body = {};
  if (art === "zahlung" || art === "erstattung") {
    body = { amountCents: cent("amount"), paidOn: pflicht("paidOn", "Bitte das Datum angeben."), ...(text(form.reference) ? { reference: text(form.reference) } : {}) };
  } else if (art === "aufhebung") {
    body = { paymentId: ziel, reason: pflicht("reason", "Bitte die Begründung angeben.") };
  } else {
    body = { reason: pflicht("reason", "Bitte die Begründung angeben."), approvedBy: pflicht("approvedBy", "Bitte die freigebende Person angeben.") };
  }
  if (art === "gutschrift") {
    body.grossCents = cent("amount");
    // Nach einem Sendungswechsel kann ein Rest aus dem inzwischen ausgeblendeten Feld stehen: Er gehört nicht zu dieser Gutschrift.
    if (text(form.insurance) && gutschriftVersicherung(ledger, form.shipmentId)) {
      const versicherung = parseEuroCents(form.insurance);
      if (versicherung === null) errors.insurance = "Bitte einen Betrag angeben oder das Feld leer lassen.";
      else if (body.grossCents > 0 && versicherung > body.grossCents) errors.insurance = "Der Versicherungsanteil darf nicht höher sein als der Betrag.";
      else body.insuranceCents = versicherung;
    }
    if (ledger.sammel) {
      if (!text(form.shipmentId)) errors.shipmentId = "Bitte die Sendung auswählen, die gutgeschrieben wird.";
      else body.shipmentId = Number(form.shipmentId);
    }
    body.acknowledgeRefund = form.acknowledgeRefund === true;
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, body: { ...body, idempotencyKey: key, confirm: true } };
}

// Feldnamen des Servers → Felder des Dialogs.
const FELD = Object.freeze({ grossCents: "amount", amountCents: "amount", insuranceCents: "insurance", paymentId: "reason" });
const FELD_JE_CODE = Object.freeze({
  CREDIT_NOTE_EXCEEDS: "amount", PAYMENT_EXCEEDS: "amount", REFUND_EXCEEDS: "amount",
  CREDIT_NOTE_REFUND_ACK_REQUIRED: "acknowledgeRefund", CREDIT_NOTE_SHIPMENT_REQUIRED: "shipmentId", CREDIT_NOTE_SHIPMENT_NOT_ON_INVOICE: "shipmentId",
});
const BEKANNT = new Set([
  "VALIDATION_FAILED", "INVOICE_NOT_FOUND", "CREDIT_NOTE_NOT_FOUND", "PAYMENT_NOT_FOUND", "CREDIT_NOTE_ISSUE_BLOCKED", "IDEMPOTENCY_CONFLICT",
  "INVOICE_NOT_RECEIVABLE", "INVOICE_CANCELLED", "INVOICE_INCOMPLETE", "NOT_REVERSIBLE", "ALREADY_REVERSED", "INVOICE_SETTLED", "NO_REFUND_DUE",
  "REFUND_FIRST", ...Object.keys(FELD_JE_CODE),
]);

/** Antwort des Servers → { text, errors }. Nur die bekannten Ablehnungen tragen ihren eigenen Text in die Oberfläche. */
export function ledgerError(status, body) {
  const b = body && typeof body === "object" ? body : {};
  if (status === 429) return { text: "Zu viele Admin-Aktionen. Bitte kurz warten.", errors: {} };
  if (b.code === "STEP_UP_REQUIRED") return { text: STEP_UP_OFFEN_TEXT, errors: {} };
  if (!BEKANNT.has(b.code) || !text(b.error)) return { text: LEDGER_TEXT.fehlgeschlagen, errors: {} };
  const errors = {};
  for (const e of Array.isArray(b.errors) ? b.errors : []) {
    const feld = e && (FELD[e.field] || e.field);
    if (["amount", "insurance", "shipmentId", "paidOn", "reference", "reason", "approvedBy"].includes(feld) && !errors[feld]) errors[feld] = text(e.message);
  }
  if (b.code === "CREDIT_NOTE_ISSUE_BLOCKED" && Array.isArray(b.blockers) && b.blockers.length > 0) {
    return { text: b.blockers.map(blockerText).join(" "), errors: {} };
  }
  if (FELD_JE_CODE[b.code]) errors[FELD_JE_CODE[b.code]] = text(b.error);
  return { text: Object.keys(errors).length ? "" : text(b.error), errors };
}
