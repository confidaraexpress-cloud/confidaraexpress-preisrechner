// Stand einer Rechnung, wie ihn das Backend nennt: offener Rest, Gutschriften, Zahlungen und offene Erstattung.
// Hier wird kein Betrag berechnet. Ein Backend ohne diese Felder ergibt null — die Ansicht bleibt dann beim
// Rechnungsbetrag und beim bisherigen Status, statt einen Rest zu behaupten.
import { formatInvoiceAmount } from "./invoiceView.mjs";

const zahl = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

/** @returns {{ open:number, credited:number, paid:number, refundDue:number, fullyCredited:boolean, currency:string }|null} */
export function invoiceBalance(inv) {
  if (!inv || typeof inv !== "object") return null;
  const open = zahl(inv.open_amount ?? inv.openAmount);
  if (open === null) return null;
  return {
    open,
    credited: zahl(inv.credited_amount ?? inv.creditedAmount) ?? 0,
    paid: zahl(inv.paid_amount ?? inv.paidAmount) ?? 0,
    refundDue: zahl(inv.refund_due ?? inv.refundDue) ?? 0,
    fullyCredited: (inv.is_fully_credited ?? inv.isFullyCredited) === true,
    currency: typeof inv.currency === "string" && inv.currency ? inv.currency : "EUR",
  };
}

/** Der offene Rest als Text, wenn er vom Rechnungsbetrag abweicht (Gutschrift oder Teilzahlung), sonst null. */
export function openRestText(inv) {
  const b = invoiceBalance(inv);
  return b && b.open > 0 && (b.credited > 0 || b.paid > 0) ? formatInvoiceAmount(b.open, b.currency) : null;
}

/** Was nach Gutschrift oder Storno noch zurückzuzahlen ist, als Text, sonst null. */
export function refundDueText(inv) {
  const b = invoiceBalance(inv);
  return b && b.refundDue > 0 ? formatInvoiceAmount(b.refundDue, b.currency) : null;
}

/** Kundentext einer Gutschrift: Belegart und Nummer mit Betrag, ohne Vorzeichen. */
export function creditNoteText(g) {
  const betrag = formatInvoiceAmount(Math.abs(Number(g.amount)), g.currency);
  return {
    titel: g.kind === "reversal" ? "Aufhebung einer Gutschrift" : "Gutschrift (Rechnungskorrektur)",
    text: `${g.number} über ${betrag}${g.reversed === true ? ", aufgehoben" : ""}`,
  };
}

/** Gutschriften einer Rechnung in der Reihenfolge des Backends; `kind` "reversal" hebt eine Gutschrift auf. */
export function creditNotesOf(inv) {
  const liste = inv && Array.isArray(inv.credit_notes) ? inv.credit_notes : [];
  return liste.filter((g) => g && g.id != null && typeof g.number === "string" && g.number !== "");
}
