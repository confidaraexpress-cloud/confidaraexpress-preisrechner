// Spätere Anbieterrechnungen in der Buchungsklärung: Texte, Anfragekörper und Antwort (2026-12-29).
// Zuordnung, Vergleich und Speicherung entscheidet der Server (lib/booking/providerInvoiceIntake.js).
import { parseMoneyInput } from "./productFormNumbers.mjs";
import { centsText } from "./shipmentPlanView.mjs";

export const PROVIDER_INVOICE_TEXT = Object.freeze({
  title: "Anbieterrechnung abgleichen",
  sub: "Die Rechnung der Buchung prüft das System selbst. Legen Sie hier Rechnungen ab, die später eingehen: Sammelrechnungen und Nachberechnungen.",
  open: "Rechnung abgleichen", close: "Schließen",
  file: "Datei auswählen", reading: "Datei wird gelesen …", fileHint: "PDF, CSV oder Text, höchstens 10 MB. Die Datei bleibt auf diesem Gerät; übertragen werden nur Rechnungsnummer, Auftragsnummern und Beträge.",
  paste: "Oder Rechnungstext einfügen", number: "Rechnungsnummer", currency: "Währung",
  order: "Auftrag", amount: "Betrag netto", collection: "Abholung berechnet", billing: "Der Betrag ist", result: "Ergebnis",
  addRow: "Zeile hinzufügen", removeRow: "Entfernen", check: "Prüfen", checking: "Wird geprüft …", save: "Übernehmen", saving: "Wird übernommen …",
  saveHint: "Abweichungen erscheinen in der Betriebssicht. Kundenpreis und Kundenrechnung ändern sich nicht.",
  holdHint: "Neue Daily-Pickup-Buchungen dieses Tarifs werden angehalten, bis der Fall geprüft ist.",
  nothingRead: "In der Datei steht keine Auftragsnummer, die das System lesen kann. Bitte tragen Sie die Zeilen von Hand ein.",
  fileTooLarge: "Die Datei ist größer als 10 MB.", tooManyPages: "Die Datei hat mehr als 100 Seiten. Bitte teilen Sie sie auf oder fügen Sie den Text ein.", fileUnreadable: "Die Datei konnte nicht gelesen werden. Bitte fügen Sie den Text ein oder tragen Sie die Zeilen von Hand ein.",
  textTooLong: "Der Text ist zu lang für eine Rechnung. Bitte teilen Sie ihn auf oder tragen Sie die Zeilen von Hand ein.",
  numberMissing: "Bitte geben Sie die Rechnungsnummer ein.", rowsMissing: "Bitte tragen Sie mindestens einen Auftrag ein.",
  orderInvalid: "Bitte geben Sie die Auftragsnummer des Anbieters ein, zum Beispiel DE1234567.",
  amountInvalid: "Bitte geben Sie den Betrag wie 12,34 ein.",
  invalid: "Der Server konnte die Angaben nicht lesen. Bitte prüfen Sie Rechnungsnummer, Aufträge und Beträge.",
  busy: "Ein Auftrag wird gerade bearbeitet. Es wurde nichts gespeichert. Bitte versuchen Sie es erneut.",
  limited: "Zu viele Anfragen in kurzer Zeit. Bitte warten Sie einen Moment.",
  failed: "Die Rechnung konnte nicht verarbeitet werden. Es wurde nichts gespeichert. Bitte versuchen Sie es erneut.",
  saveUnclear: "Es kam keine Bestätigung vom Server. Bitte klicken Sie auf „Prüfen“: Was schon gespeichert ist, steht dort als „Bereits übernommen“.",
});

export const BILLING_OPTIONS = Object.freeze([["total", "der Gesamtbetrag des Auftrags"], ["additional", "eine Nachberechnung"]]);
const SPEICHERBAR = Object.freeze(["matches", "higher", "lower", "collection_charged"]);
const FEST = Object.freeze({
  already_recorded: "Bereits übernommen",
  decision_needed: "Gesamtbetrag oder Nachberechnung? Bitte wählen Sie.",
  conflicting_entry: "Diese Rechnungsnummer ist für den Auftrag schon mit anderen Angaben übernommen. Bitte prüfen Sie den Fall an der Sendung.",
  base_unknown: "Für eine Nachberechnung fehlt der ursprüngliche Betrag. Bitte übernehmen Sie zuerst den Gesamtbetrag des Auftrags.",
  expected_unknown: "Zu diesem Auftrag ist kein erwarteter Einkauf gespeichert. Bitte prüfen Sie ihn von Hand.",
  not_found: "Kein Auftrag mit dieser Nummer",
  ambiguous_order: "Die Nummer gehört zu mehreren Buchungen. Bitte prüfen Sie den Fall von Hand.",
  not_booked: "Diese Sendung ist nicht als gebucht geführt. Bitte klären Sie zuerst die Buchung.",
  amount_missing: "Betrag fehlt",
  currency_unsupported: "Fremdwährung. Bitte prüfen Sie den Betrag von Hand.",
});

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const zahl = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const euro = (v) => centsText(Math.round(Math.abs(v) * 100));

/** Was beim Lesen aufgefallen ist und kein Feld zeigt: Gutschrift, Währung, Positionen ohne Auftrag, abgeschnittene Listen. */
export function readingNotes({ creditDocument = false, mixedCurrency = false, loose = [], rows = [] }, maxRows) {
  const genannt = loose.slice(0, 3).map((z) => `„${z}“`).join(", ");
  return [
    creditDocument ? "Der Beleg ist möglicherweise eine Gutschrift oder Korrektur. Die Beträge bleiben deshalb leer." : "",
    mixedCurrency ? "Die Rechnung nennt mehrere Währungen. Bitte prüfen Sie die Währung." : "",
    loose.length === 0 ? "" : `Ohne Auftragsnummer ${loose.length === 1 ? "steht" : "stehen"} in der Rechnung: ${genannt}${loose.length > 3 ? ` und ${loose.length - 3} weitere` : ""}. Bitte ergänzen Sie den Betrag beim richtigen Auftrag.`,
    rows.length <= maxRows ? "" : `Die Rechnung nennt ${rows.length} Aufträge. Hier stehen die ersten ${maxRows}. Bitte übernehmen Sie die übrigen danach mit derselben Rechnungsnummer.`,
  ].filter(Boolean);
}

/**
 * Kontrollsumme: Ergeben die Beträge der Zeilen die Nettosumme der Rechnung? Rechnet mit den Feldern, wie sie jetzt dastehen.
 * Es stimmt nur in drei Fällen: Mit der ausgewiesenen Steuer ergeben sie den größten Betrag; die Rechnung nennt sie als größte
 * Nettosumme unter dem Brutto; oder sie sind selbst der größte Betrag, und nirgends steht
 * eine Steuer oder „brutto“. Im Zweifel
 * stimmt es nicht. `null`, solange kein Betrag dasteht.
 */
export function controlSum(rows, totals, currency = "EUR") {
  const betraege = rows.map((z) => parseMoneyInput(z.amount)).filter((b) => !b.empty && !b.invalid);
  const summe = betraege.reduce((s, b) => s + Math.round(b.value * 100), 0), groesster = (liste) => liste.reduce((a, b) => Math.max(a, b), 0);
  const { all, tax, net, gross, taxMentioned } = totals, hoechster = groesster(all), steuer = hoechster - summe;
  if (betraege.length === 0 || (summe === 0 && hoechster === 0)) return null;
  const plausibel = steuer > 0 && steuer <= summe * 0.27;
  const ok = (plausibel && tax.includes(steuer)) || (plausibel && gross.includes(hoechster) && summe === groesster(net))
    || (steuer === 0 && !taxMentioned);
  const text = `${centsText(summe).replace("€", currency === "EUR" ? "€" : currency)}`;
  return { ok, text: ok ? `Kontrollsumme stimmt: Die Beträge ergeben zusammen ${text}, wie in der Rechnung.`
    : all.includes(summe) ? `Die Beträge ergeben zusammen ${text}. Dieser Betrag steht in der Rechnung. Bitte prüfen Sie, ob es die Nettosumme ist.`
      : `Die Beträge ergeben zusammen ${text}. Diese Nettosumme wurde in der Rechnung nicht gefunden. Bitte vergleichen Sie die Beträge mit der Rechnung.` };
}

/** Die gelesenen Zeilen eines Auftrags zum Vergleichen; sie bleiben auf diesem Gerät. */
export const sourceText = (zeilen) => (!zeilen?.length ? null
  : `In der Rechnung: ${zeilen.slice(0, 3).map((z) => `„${z}“`).join(", ")}${zeilen.length > 3 ? ` und ${zeilen.length - 3} weitere` : ""}`);

export const emptyInvoiceRow = () => ({ orderReference: "", amount: "", collectionCharged: false, billing: "", note: null, collectionNote: null, source: null });
export const orderKey = (ref) => String(ref ?? "").trim().toUpperCase();

/** Eingaben → Anfragekörper oder der erste Fehler mit seiner Zeile. Ein leerer Betrag geht mit: Der Server nennt ihn „fehlt“. */
export function providerInvoicePayload({ invoiceNumber, currency, rows }) {
  const T = PROVIDER_INVOICE_TEXT;
  const nummer = String(invoiceNumber ?? "").trim();
  if (!nummer) return { error: T.numberMissing, field: "number" };
  const belegt = rows.map((z, index) => ({ ...z, index })).filter((z) => orderKey(z.orderReference) || String(z.amount).trim());
  if (belegt.length === 0) return { error: T.rowsMissing, field: "order", index: 0 };
  const zeilen = [];
  for (const z of belegt) {
    if (!/^[A-Z0-9][A-Z0-9-]{4,63}$/.test(orderKey(z.orderReference))) return { error: T.orderInvalid, field: "order", index: z.index };
    const betrag = parseMoneyInput(z.amount);
    if (betrag.invalid) return { error: T.amountInvalid, field: "amount", index: z.index };
    zeilen.push({
      orderReference: orderKey(z.orderReference), amountNet: betrag.empty ? null : betrag.value, collectionCharged: z.collectionCharged === true,
      ...(currency && currency !== "EUR" ? { currency } : {}), ...(z.billing ? { billing: z.billing } : {}),
    });
  }
  return { body: { invoiceNumber: nummer, rows: zeilen } };
}

/** Eine Ergebniszeile als Satz. `tone`: ok, warn (Abweichung) oder open (nicht übernommen). */
export function invoiceRowView(r) {
  const erwartet = zahl(r.expectedNet), delta = zahl(r.deltaNet), summe = zahl(r.totalNet);
  const vergleich = erwartet !== null && summe !== null ? ` Erwartet ${euro(erwartet)}, berechnet ${euro(summe)}.` : "";
  if (r.status === "matches") {
    return { tone: r.opens === true ? "warn" : "ok", text: `Stimmt mit dem erwarteten Einkauf überein.${vergleich}${r.opens === true ? " Ein früherer Befund zu diesem Auftrag ist noch offen." : ""}` };
  }
  if (r.status === "higher" || r.status === "lower" || r.status === "collection_charged") {
    const mehr = delta === null || delta === 0 ? "" : `${euro(delta)} ${delta > 0 ? "mehr" : "weniger"} als erwartet. `;
    // Ein Bruttobetrag im Nettofeld wäre ein falscher Befund: genau 19 % mehr ist fast immer die Umsatzsteuer.
    const brutto = erwartet !== null && summe !== null && Math.abs(summe - erwartet * 1.19) < 0.02 ? " Das entspricht dem erwarteten Betrag plus 19 % Umsatzsteuer. Ist der Betrag netto?" : "";
    return { tone: "warn", text: `${r.status === "collection_charged" ? "Abholung berechnet. " : ""}${mehr}${vergleich.trim()}${brutto}`.trim() };
  }
  return { tone: r.status === "already_recorded" ? "ok" : "open", text: FEST[r.status] || "Nicht zuordenbar. Bitte prüfen Sie den Auftrag von Hand." };
}

/** Antwort lesen: Ergebnisse je Auftrag oder ein Fehlertext. `saving`: Ohne klare Antwort ist offen, ob gespeichert wurde. */
export function readProviderInvoiceResult(status, body, { saving = false } = {}) {
  const T = PROVIDER_INVOICE_TEXT;
  const d = objekt(body);
  if (status === 200 && d && Array.isArray(d.rows) && (d.status === "checked" || d.status === "recorded")) {
    const rows = d.rows.map(objekt).filter((r) => r && typeof r.orderReference === "string" && typeof r.status === "string");
    const uebernommen = rows.filter((r) => r.recorded === true);
    const offen = rows.filter((r) => r.recorded !== true && r.status !== "already_recorded").length;
    return {
      ok: true, recorded: d.status === "recorded", results: new Map(rows.map((r) => [orderKey(r.orderReference), r])),
      savable: rows.filter((r) => SPEICHERBAR.includes(r.status)).length,
      holds: rows.some((r) => r.holds === true),   // entscheidet der Server
      summary: [
        uebernommen.length === 1 ? "1 Auftrag übernommen." : `${uebernommen.length} Aufträge übernommen.`,
        uebernommen.some((r) => r.opens === true && r.status !== "matches") ? "Abweichungen stehen jetzt in der Betriebssicht zur Prüfung." : "",
        offen === 0 ? "" : offen === 1 ? "1 Auftrag ist noch offen." : `${offen} Aufträge sind noch offen.`,
      ].filter(Boolean).join(" "),
    };
  }
  return { ok: false, text: status === 400 ? T.invalid : status === 409 ? T.busy : status === 429 ? T.limited : saving ? T.saveUnclear : T.failed };
}
