// Spätere Anbieterrechnung in der Buchungsklärung: Lesen im Browser, Anfragekörper, Antwort (2026-12-29).
//   node --test src/utils/providerInvoice.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ROW_NOTE, netCentsOfLine, readProviderInvoiceText } from "./providerInvoiceText.mjs";
import { PROVIDER_INVOICE_TEXT as T, controlSum, invoiceRowView, providerInvoicePayload, readProviderInvoiceResult, readingNotes, sourceText } from "./adminProviderInvoiceView.mjs";

const kurz = (r) => r.rows.map((z) => [z.orderReference, z.amount, z.collectionCharged]);

test("(1) Betrag einer Zeile: eindeutig, sonst nichts", () => {
  for (const [zeile, cent] of [
    ["DE1234567 UPS Standard 20,00", 2000], ["DE1234567 UPS 1.234,56 €", 123456], ["DE1234567 UPS 1,234.56", 123456],
    ["DE1234567  12.01.2027  5,00 kg  20.00", 2000], ["DE1234567  20,00  3,80  23,80", 2000], ["DE1234567  19%  20.00  3.80  23.80", 2000],
    ["DE1234567  20,00  0,00  20,00", 2000], ["DE1234567  0,00", 0],
    // Nicht eindeutig: zwei fremde Beträge, Gutschrift, Menge oder Tausenderabstand, gar kein Betrag.
    ["DE1234567 8,10 3,20", null], ["DE1234567 Gutschrift -5,00", null], ["DE1234567 (5.00)", null], ["DE1234567 2 100,00", null], ["DE1234567 UPS", null],
  ]) assert.equal(netCentsOfLine(zeile), cent, zeile);
});

test("(2) Sammelrechnung als Text: Nummer, Aufträge, Abholgebühr; Umsatzsteuer-Nummer und Fremdzeilen bleiben draußen", () => {
  const r = readProviderInvoiceText(`Transglobal Express GmbH, Musterstraße 1, 12345 Musterstadt
Rechnungsnummer: MON-2027/01   Datum 31.01.2027   USt-IdNr. DE123456789
DE1234567  UPS Standard  12.01.2027  20,00
DE1234568  UPS Express Saver  12,00
DE1234568  Collection fee  5,00
DE1234569  UPS Standard  Collection 13.01.2027  9,99
Summe netto 47,00`);
  assert.equal(r.invoiceNumber, "MON-2027/01");
  assert.equal(r.currency, "EUR");
  // Ein Abholtermin ist keine Abholgebühr.
  assert.deepEqual(kurz(r), [["DE1234567", "20,00", false], ["DE1234568", "17,00", true], ["DE1234569", "9,99", false]]);
  assert.deepEqual(r.rows.map((z) => z.note), [null, ROW_NOTE.SUM, null]);
});

test("(3) CSV: Nur die Nettospalte zählt — auch mit Titelzeilen, Komma-Trennung und Anführungszeichen", () => {
  const semikolon = readProviderInvoiceText("Invoice No.;R-77\nOrder;Service;Weight;Net amount;VAT;Total\nDE1234567;UPS;5,00;20,00;3,80;23,80\nDE1234568;UPS;2,50;8,00;1,52;9,52\n");
  assert.deepEqual([semikolon.invoiceNumber, kurz(semikolon)], ["R-77", [["DE1234567", "20,00", false], ["DE1234568", "8,00", false]]]);
  const komma = readProviderInvoiceText('Order,Service,Net,VAT\n"DE1234567","UPS, Standard","1,234.50","234.56"\n');
  assert.deepEqual(kurz(komma), [["DE1234567", "1234,50", false]]);
  const tab = readProviderInvoiceText("Auftrag\tLeistung\tNetto\nDE1234567\tAbholgebühr\t5,00");
  assert.deepEqual(kurz(tab), [["DE1234567", "5,00", true]]);
});

test("(4) Unklares bleibt leer statt geraten: Dublette, mehrere Aufträge je Zeile, zwei Rechnungsnummern, Fremdwährung", () => {
  const doppelt = readProviderInvoiceText("DE1234567 UPS 20,00\nÜbertrag\nDE1234567 UPS 20,00");
  assert.deepEqual(doppelt.rows.map((z) => [z.amount, z.note]), [["", ROW_NOTE.REPEATED]]);
  const zwei = readProviderInvoiceText("DE1234567 DE1234568 zusammen 20,00");
  assert.deepEqual(zwei.rows.map((z) => [z.amount, z.note]), [["", ROW_NOTE.UNCLEAR], ["", ROW_NOTE.UNCLEAR]]);
  assert.equal(readProviderInvoiceText("Invoice No. A-100\nInvoice No. A-200\nDE1234567 1,00").invoiceNumber, "");
  assert.equal(readProviderInvoiceText("INV-0040777\nDE1234567 1,00").invoiceNumber, "INV-0040777");
  assert.equal(readProviderInvoiceText("INV-0040777 DE1234567 1,00\nINV-0040778 DE1234568 1,00").invoiceNumber, "");
  assert.equal(readProviderInvoiceText("Invoice number: A-100\nDE1234567 £20.00").currency, "GBP");
  assert.deepEqual(readProviderInvoiceText("Nur Text ohne Auftrag 20,00").rows, []);
  assert.deepEqual(readProviderInvoiceText(null).rows, []);
});

test("(5) Anfragekörper: nur Nummern und Beträge; leere Zeilen fallen weg, Fehler nennen ihr Feld", () => {
  const zeile = { orderReference: " de1234567 ", amount: "20,00", collectionCharged: false, billing: "", note: "x" };
  assert.deepEqual(providerInvoicePayload({ invoiceNumber: " R-1 ", currency: "EUR", rows: [zeile, { orderReference: "", amount: "" }] }).body,
    { invoiceNumber: "R-1", rows: [{ orderReference: "DE1234567", amountNet: 20.00, collectionCharged: false }] });
  assert.deepEqual(providerInvoicePayload({ invoiceNumber: "R-1", currency: "GBP", rows: [{ ...zeile, amount: "", billing: "additional" }] }).body.rows,
    [{ orderReference: "DE1234567", amountNet: null, collectionCharged: false, currency: "GBP", billing: "additional" }]);
  assert.equal(providerInvoicePayload({ invoiceNumber: "", currency: "EUR", rows: [zeile] }).field, "number");
  assert.deepEqual([providerInvoicePayload({ invoiceNumber: "R", currency: "EUR", rows: [{ orderReference: "", amount: "" }] }).field,
    providerInvoicePayload({ invoiceNumber: "R", currency: "EUR", rows: [zeile, { orderReference: "??", amount: "1,00" }] }).index,
    providerInvoicePayload({ invoiceNumber: "R", currency: "EUR", rows: [{ ...zeile, amount: "zehn" }] }).field], ["order", 1, "amount"]);
});

test("(6) Ergebnisse als Satz; ein Bruttobetrag fällt auf", () => {
  const n = (s) => s.replace(/\u00a0/g, " ");
  const r = (status, expectedNet = null, totalNet = null) => ({ status, expectedNet, totalNet, deltaNet: totalNet === null ? null : Math.round((totalNet - expectedNet) * 100) / 100 });
  assert.equal(n(invoiceRowView(r("matches", 20.00, 20.00)).text), "Stimmt mit dem erwarteten Einkauf überein. Erwartet 20,00 €, berechnet 20,00 €.");
  assert.deepEqual(invoiceRowView({ status: "matches", opens: true }), { tone: "warn", text: "Stimmt mit dem erwarteten Einkauf überein. Ein früherer Befund zu diesem Auftrag ist noch offen." });
  assert.equal(n(invoiceRowView(r("collection_charged", 20.00, 25.00)).text), "Abholung berechnet. 5,00 € mehr als erwartet. Erwartet 20,00 €, berechnet 25,00 €.");
  assert.match(n(invoiceRowView(r("lower", 20.00, 19.00)).text), /^1,00 € weniger als erwartet\./);
  assert.match(invoiceRowView(r("higher", 20.00, 23.80)).text, /plus 19 % Umsatzsteuer\. Ist der Betrag netto\?$/);
  assert.doesNotMatch(invoiceRowView(r("higher", 20.00, 25.00)).text, /Umsatzsteuer/);
  for (const s of ["already_recorded", "decision_needed", "conflicting_entry", "base_unknown", "expected_unknown", "not_found", "ambiguous_order", "not_booked", "amount_missing", "currency_unsupported"]) {
    assert.ok(!/Nicht zuordenbar/.test(invoiceRowView({ status: s }).text), s);
  }
  assert.deepEqual(invoiceRowView({ status: "neu_unbekannt" }).tone, "open");
});

test("(7) Antwort: Vorschau, Übernahme, Fehler — nie „übernommen“ ohne Bestätigung des Servers", () => {
  const rows = [{ orderReference: "DE1234567", status: "matches", recorded: true }, { orderReference: "DE1234568", status: "higher", recorded: true, opens: true },
    { orderReference: "DE1234569", status: "decision_needed", recorded: false }, { orderReference: "DE1234560", status: "already_recorded", recorded: false }];
  const a = readProviderInvoiceResult(200, { status: "recorded", rows });
  assert.deepEqual([a.ok, a.recorded, a.savable, a.summary], [true, true, 2, "2 Aufträge übernommen. Abweichungen stehen jetzt in der Betriebssicht zur Prüfung. 1 Auftrag ist noch offen."]);
  assert.equal(readProviderInvoiceResult(200, { status: "checked", rows }).recorded, false);
  // Ob ein Fall offen ist und Daily Pickup anhält, sagt der Server; ein schon geprüfter Befund wird nicht als neu angekündigt.
  assert.equal(readProviderInvoiceResult(200, { status: "recorded", rows: [{ ...rows[1], opens: false }] }).summary, "1 Auftrag übernommen.");
  assert.deepEqual([true, false, undefined].map((holds) => readProviderInvoiceResult(200, { status: "checked", rows: [{ ...rows[1], holds }] }).holds), [true, false, false]);
  // Beim Speichern ohne klare Antwort ist der Ausgang offen — nie „nichts gespeichert“.
  for (const status of [500, 502, 504, 200]) assert.equal(readProviderInvoiceResult(status, null, { saving: true }).text, T.saveUnclear);
  assert.deepEqual([400, 409, 429].map((s) => readProviderInvoiceResult(s, {}, { saving: true }).text), [T.invalid, T.busy, T.limited]);
  assert.doesNotMatch(T.saveUnclear, /nichts gespeichert/);
  for (const [status, text] of [[400, T.invalid], [409, T.busy], [429, T.limited], [500, T.failed], [404, T.failed]]) assert.equal(readProviderInvoiceResult(status, {}).text, text);
  assert.equal(readProviderInvoiceResult(200, { status: "ok" }).ok, false);
});

test("(9) Gutschriften, Erstattungen und Minuszeichen sind nie eine Belastung", () => {
  for (const zeile of ["DE1234567 -€5.00", "DE1234567 - 5,00", "DE1234567 5,00-", "DE1234567 5,00 € -", "DE1234567 \u22125,00", "DE1234567 Refund 5.00", "DE1234567 Credit 5.00",
    "DE1234567 Gutschrift 5,00", "DE1234567 Erstattung Abholgebühr 5,00", "DE1234567 Storno 5,00", "DE1234567 (€5.00)"]) {
    assert.deepEqual(kurz(readProviderInvoiceText(zeile)), [["DE1234567", "", false]], zeile);
  }
  assert.deepEqual(kurz(readProviderInvoiceText("Credit note CN-100\nDE1234567 UPS 5.00")), [["DE1234567", "", false]], "ein Gutschriftbeleg");
  assert.deepEqual(kurz(readProviderInvoiceText("Order;Service;Net\nDE1234567;Refund;5.00\nDE1234568;UPS;-5.00\nDE1234569;UPS;5.00")),
    [["DE1234567", "", false], ["DE1234568", "", false], ["DE1234569", "5,00", false]]);
});

test("(10) Mehrere Beträge in einer Zeile: nie einfach der erste, egal wie sie getrennt sind", () => {
  for (const zeile of ["DE1234567 UPS 8,10 3,20", "DE1234567\tUPS\t8,10\t3,20", "DE1234567 UPS 20 € Zuschlag 5,00", "DE1234567 2 100,00"]) assert.equal(netCentsOfLine(zeile), null, zeile);
  assert.equal(netCentsOfLine("DE1234567 20,00"), 2000);
  assert.equal(netCentsOfLine("DE1234567 12.01.2027 20,00 3,80 23,80"), 2000);
  assert.equal(netCentsOfLine("DE1234567\tUPS\t20,00"), 2000);
});

test("(11) Abholgebühr: nur mit Betrag und ohne Verneinung", () => {
  for (const [zeile, abholung] of [
    ["DE1234567 Collection fee 0,00", false], ["DE1234567 UPS Standard ohne Abholgebühr 20,00", false], ["DE1234567 UPS no collection charge 20,00", false],
    ["DE1234567 UPS excl. collection fee 20,00", false], ["DE1234567 UPS Collection fee: 0,00 20,00", false], ["DE1234567 UPS Abholgebühr entfällt 20,00", false],
    ["DE1234567 Collection fee 5,00", true], ["DE1234567 Pick-up surcharge 5,00", true], ["DE1234567 Abholzuschlag 5,00", true], ["DE1234567 zzgl. Abholgebühr 5,00", true],
  ]) assert.equal(readProviderInvoiceText(zeile).rows[0].collectionCharged, abholung, zeile);
});

test("(12) Tabellenkopf: keine Gewichtsspalte, keine Summen- oder Hinweiszeile", () => {
  for (const kopf of ["Auftrag;Nettogewicht;Betrag", "Auftrag;Netto-Gew.;Betrag", "Auftrag;Nettomasse;Betrag", "Auftrag;Gewicht (kg);Betrag (EUR)"]) {
    assert.deepEqual(kurz(readProviderInvoiceText(`${kopf}\nDE1234567;5,00;20,00`)), [["DE1234567", "20,00", false]], kopf);
    assert.deepEqual(kurz(readProviderInvoiceText(`${kopf}\nDE1234567;2,25;20`)), [["DE1234567", "", false]], `${kopf}: nie das Gewicht`);
  }
  // Eine Tabellenkalkulation füllt Titelzeilen auf dieselbe Spaltenzahl auf und lässt Nullen weg.
  for (const titel of ["Rechnung;R-77;Summe netto;28,00", "Kunde;4711;30 Tage netto;", "Zahlungsziel;30 Tage netto;;"]) {
    assert.deepEqual(kurz(readProviderInvoiceText(`${titel}\nAuftrag;Leistung;Gewicht;Nettobetrag\nDE1234567;UPS;5,00;20\nDE1234568;UPS;2,00;8,5`)),
      [["DE1234567", "20,00", false], ["DE1234568", "8,50", false]], titel);
  }
  assert.deepEqual(kurz(readProviderInvoiceText("Auftrag;Leistung;Menge;Einzelpreis netto;Gesamtpreis\nDE1234567;Zuschlag;2;5,00;10,00")), [["DE1234567", "10,00", false]]);
  assert.deepEqual(kurz(readProviderInvoiceText("Auftrag;Warenwert netto;Betrag\nDE1234567;500,00;20,00")), [["DE1234567", "20,00", false]]);
  assert.deepEqual(kurz(readProviderInvoiceText("Order;Net weight;Net amount\nDE1234567;5,00;20,00")), [["DE1234567", "20,00", false]]);
  const fuss = readProviderInvoiceText("DE1234567; UPS; 20,00\nDE1234568; UPS; 8,00\nSumme netto; ; 28,00\nDE1234569; UPS; 5,00");
  assert.deepEqual(kurz(fuss), [["DE1234567", "20,00", false], ["DE1234568", "8,00", false], ["DE1234569", "5,00", false]]);
  const hinweis = readProviderInvoiceText("Alle Preise netto, ohne USt, zahlbar sofort\nDE1234567 UPS 20,00\nDE1234568 UPS 8,00");
  assert.deepEqual(kurz(hinweis), [["DE1234567", "20,00", false], ["DE1234568", "8,00", false]]);
});

test("(13) Was keinem Auftrag gehört oder nicht passt, wird genannt statt verschluckt", () => {
  const lose = readProviderInvoiceText("DE1234567  UPS Standard  20,00\nCollection fee  5,00\nSumme netto 25,00");
  assert.deepEqual([kurz(lose), lose.loose], [[["DE1234567", "20,00", false]], ["Collection fee 5,00"]]);
  assert.deepEqual(readingNotes(lose, 200), ["Ohne Auftragsnummer steht in der Rechnung: „Collection fee 5,00“. Bitte ergänzen Sie den Betrag beim richtigen Auftrag."]);
  assert.deepEqual(readProviderInvoiceText("DE1234567  UPS  20,00\nAdresskorrektur  11,00\nZoll und Steuern  7,00\nSumme netto  38,00\nMwSt 19 %  7,22\nGesamtbetrag  45,22\nZahlbar bis 12.01.2027\nIBAN DE12 3456").loose,
    ["Adresskorrektur 11,00", "Zoll und Steuern 7,00"]);
  assert.deepEqual(readProviderInvoiceText("DE1234567  UPS  20,00\nCollection fee  0,00\nCollection fees apply").loose, []);
  assert.deepEqual(readProviderInvoiceText("Order;Service;Net\nDE1234567;UPS;20,00\n;Collection fee;5,00").loose, ["Collection fee 5,00"]);
  assert.equal(readingNotes({ loose: ["a 1,00", "b 1,00", "c 1,00", "d 1,00", "e 1,00"] }, 200)[0].includes("und 2 weitere"), true);
  const viele = readProviderInvoiceText(Array.from({ length: 201 }, (_, i) => `DE${1000000 + i} 1,00`).join("\n"));
  assert.deepEqual(readingNotes(viele, 200), ["Die Rechnung nennt 201 Aufträge. Hier stehen die ersten 200. Bitte übernehmen Sie die übrigen danach mit derselben Rechnungsnummer."]);
  assert.deepEqual(readingNotes(readProviderInvoiceText("DE1234567 1,00"), 200), []);
  // Ein Betrag in fremder Währung bleibt leer, wenn der Rest der Rechnung in Euro ist.
  const gemischt = readProviderInvoiceText("DE1234567 UPS £20.00\nDE1234568 UPS €8.00");
  assert.deepEqual([gemischt.currency, kurz(gemischt)], ["EUR", [["DE1234567", "", false], ["DE1234568", "8,00", false]]]);
});

test("(15) Gutschriftbeleg: im Titel, in einer Spalte, mit Währungskürzel — nie eine Belastung", () => {
  for (const text of ["Gutschrift Nr. 4711;;\nAuftrag;Leistung;Netto\nDE1234567;Abholgebühr;5,00", "Credit note CN-100\nOrder;Service;Net\nDE1234567;UPS;5.00",
    "Musteranbieter GmbH  Gutschrift\nDE1234567  UPS  5,00", "SALES CREDIT NOTE\nDE1234567 UPS 5.00", "Korrekturrechnung 12\nDE1234567 UPS 5,00"]) {
    const r = readProviderInvoiceText(text);
    assert.deepEqual([kurz(r), r.rows[0].note, r.creditDocument], [[["DE1234567", "", false]], ROW_NOTE.CREDIT, true], text);
    assert.match(readingNotes(r, 200)[0], /möglicherweise eine Gutschrift/);
  }
  assert.deepEqual(kurz(readProviderInvoiceText("DE1234567 UPS 20,00\nErstattungen\nDE1234568 UPS 5,00")), [["DE1234567", "20,00", false], ["DE1234568", "", false]]);
  assert.deepEqual(kurz(readProviderInvoiceText("Auftrag;Leistung;Soll;Haben\nDE1234567;UPS;20,00;\nDE1234568;UPS;;5,00")), [["DE1234567", "20,00", false], ["DE1234568", "", false]]);
  for (const s of ["-EUR 5,00", "- EUR 5,00", "5,00 EUR-", "(5,00 EUR)", "(EUR 5,00)", "5.00 CR", "-  €  5,00", "5,00  €  -", "Stornierung 5,00", "Rückzahlung 5,00", "Rückvergütung 5,00", "Gutgeschrieben 5,00", "Reversed 5.00", "Cancelled 5.00"]) {
    assert.deepEqual(kurz(readProviderInvoiceText(`DE1234567 Abholgebühr ${s}`)), [["DE1234567", "", false]], s);
  }
});

test("(16) Abholung: eindeutig berechnet, sonst erwähnt — nie still falsch", () => {
  const stand = (zeile) => { const r = readProviderInvoiceText(zeile).rows[0]; return r.collectionCharged ? "berechnet" : r.collectionNote ? "prüfen" : "nein"; };
  for (const [zeile, soll] of [
    ["DE1234567  Collection  2.00", "prüfen"], ["DE1234567 Same day collection fee 2.00", "berechnet"], ["DE1234567 COLFEE 5.00", "berechnet"], ["DE1234567 Abholung 5,00", "prüfen"],
    ["DE1234567 Abhol-Gebühr 5,00", "berechnet"], ["DE1234567 Gebühr für Abholung 5,00", "berechnet"], ["DE1234567 UPS ohne Versicherung, Abholgebühr 5,00", "berechnet"],
    ["DE1234567  Residential: No  Collection fee  5.00", "berechnet"], ["DE1234567 Abholgebühr 5,00 zzgl. MwSt", "berechnet"], ["DE1234567 Abholgebühr für 12.01.2027 5,00", "berechnet"],
    ["DE1234567 UPS Abholgebühr nicht berechnet 20,00", "prüfen"], ["DE1234567 UPS Standard 20,00 Collection fee not charged", "prüfen"], ["DE1234567 Collection fee: No 20.00", "prüfen"],
    ["DE1234567 Collection fee N/A 20.00", "prüfen"], ["DE1234567 Abholgebühr: nein 20,00", "prüfen"], ["DE1234567 Abholgebühr inkl. 20,00", "prüfen"], ["DE1234567 Abholgebühr enthalten 20,00", "prüfen"],
    ["DE1234567 exkl. Abholgebühr 20,00", "prüfen"], ["DE1234567 w/o collection fee 20.00", "prüfen"], ["DE1234567 COD collection charge 5.00", "prüfen"], ["DE1234567 UPS On-Demand Pickup 12/01/2027 5.00", "prüfen"], ["DE1234567 Abholgebühr 0 EUR 20,00", "prüfen"], ["DE1234567 Collection fee 5.00 waived 0.00", "prüfen"],
    // Ein Empfänger dieses Namens und ein Abholtermin sind keine Abholgebühr.
    ["DE1234567 Muster Collection GmbH 20,00", "prüfen"], ["DE1234567 UPS Standard Collection 13.01.2027 20,00", "nein"], ["DE1234567 UPS 20,00", "nein"],
    // Ohne Gebührenwort entscheidet ein Mensch: Leistung, Termin und Übergabeart sehen gleich aus.
    ["DE1234567  Abholung  12.01.2027  5,00", "prüfen"], ["DE1234567 Abholung am 12.01.2027 5,00", "prüfen"], ["DE1234567 UPS Collection 13.01.2027 20,00", "prüfen"], ["DE1234567 Abholtermin 13.01.2027 20,00", "prüfen"],
  ]) assert.equal(stand(zeile), soll, zeile);
  assert.deepEqual(kurz(readProviderInvoiceText("Order;Insured;Service;Net\nDE1234567;No;Collection fee;5.00\nDE1234568;No;UPS;8.00")), [["DE1234567", "5,00", true], ["DE1234568", "8,00", false]]);
  assert.deepEqual(kurz(readProviderInvoiceText("Auftrag;Leistung;Fracht;Abholgebühr;Netto\nDE1234567;UPS;20,00;5,00;25,00\nDE1234568;UPS;8,00;0,00;8,00")), [["DE1234567", "25,00", true], ["DE1234568", "8,00", false]]);
  assert.deepEqual(kurz(readProviderInvoiceText("Order;Collection date;Net\nDE1234567;13.01.2027;20,00")), [["DE1234567", "20,00", false]]);
});

test("(17) Bleibt eine andere Zahl übrig, bleibt der Betrag leer; gewöhnliche Zeilen sind lesbar", () => {
  for (const zeile of ["DE1234567 UPS 2,25 EUR 20", "DE1234567 Zuschlag 2 x 5,00", "DE1234567 Warenwert 500,00 Versicherung 0,00", "DE1234567 vom 12.01. UPS", "DE1234567 Abholgebühr 5,00 100% Rabatt 0,00",
    "DE1234567 85,00 PLN und 20,00 EUR", "DE1234567 1 234,56"]) assert.equal(netCentsOfLine(zeile), null, zeile);
  for (const zeile of ["DE1234567 €20.00", "DE1234567 2027-01-12 €20.00", "DE1234567 DHL Express 12:00 20,00", "DE1234567 12/01/27 20.00", "DE1234567 UPS 1 20,00 3,80 23,80", "3  DE1234567  UPS  20,00",
    "DE1234567  1Z999AA10123456784  UPS  12345 Musterstadt  30x20x10 cm  5 kg  20,00", "DE1234567 2 Pakete 20,00", "DE1234567 20,00EUR"]) assert.equal(netCentsOfLine(zeile), 2000, zeile);
  assert.equal(readProviderInvoiceText("DE1234567 UPS 85,00 PLN\nDE1234568 UPS 20,00 EUR").rows[0].amount, "");
});

test("(18) Zwischensummen verdoppeln nichts; eine bloße Nennung des Auftrags ist keine Position", () => {
  for (const text of ["DE1234567  UPS  18,00\nDE1234567  Privatadresse  2,00\nSumme DE1234567  20,00", "DE1234567  UPS  18,00\nDE1234567  Privatadresse  2,00\nDE1234567  20,00"]) {
    assert.deepEqual(readProviderInvoiceText(text).rows.map((z) => [z.amount, z.note]), [["", ROW_NOTE.SUBTOTAL]], text);
  }
  assert.deepEqual(kurz(readProviderInvoiceText("Auftrag DE1234567 vom 12.01.2027\nDE1234567  UPS  20,00")), [["DE1234567", "20,00", false]]);
});

test("(19) Rechnungsnummer ganz oder gar nicht; gemischte Währungen werden genannt", () => {
  const nr = (s) => readProviderInvoiceText(`${s}\nDE1234567 1,00`).invoiceNumber;
  assert.deepEqual([nr("Rechnungsnummer: 2027.0001"), nr("Rechnungsnummer: 2027 / 0001"), nr("Invoice Number\n12/01/2027"), nr("Rechnung Nr. MON-2027/01."), nr("Invoice No.: INV-0040777")],
    ["2027.0001", "", "", "MON-2027/01", "INV-0040777"]);
  const r = readProviderInvoiceText("Currency: GBP\nDE1234567  UPS  20.00\nBank: EUR account");
  assert.deepEqual([r.currency, r.mixedCurrency], ["EUR", true]);
  assert.match(readingNotes(r, 200)[0], /mehrere Währungen/);
  assert.equal(readProviderInvoiceText("DE1234567 UPS 20,00 €").mixedCurrency, false);
});

test("(14) Auch eine sehr lange Zeile ist zügig gelesen", () => {
  const start = performance.now();
  for (const s of ["abhol".repeat(60000), "invoice" + " ".repeat(300000), "collection" + " ".repeat(300000), "1,00 ".repeat(60000), "1.111".repeat(60000), "-1".repeat(150000), "no ".repeat(100000), "DE1234567 ".repeat(30000), "netto;".repeat(50000), "a-1/".repeat(80000), "(".repeat(300000),
    `${"Auftrag;Leistung;Netto\n".repeat(20)}DE1234567;UPS;1,00\n${"x;y;1,00\n".repeat(30000)}DE1234568;UPS`]) readProviderInvoiceText(s);
  // Gemessen unter 0,5 s für alle zusammen; quadratische Muster bräuchten Minuten.
  assert.ok(performance.now() - start < 5000, `${Math.round(performance.now() - start)} ms`);
});

test("(8) Kein Anbietername in der Oberfläche, kein Rechnungstext an den Server", () => {
  const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.doesNotMatch(JSON.stringify(T), /transglobal|jumingo/i);
  const quelle = lies("../components/admin/ProviderInvoiceSection.jsx");
  assert.match(quelle, /providerInvoicePayload\(stand\)/);
  assert.doesNotMatch(quelle, /localStorage|sessionStorage|FormData/);
});

test("(20) Ein Satz mit Kommas ist kein Tabellenkopf; Spalten zählen nur, wenn die Zeile aufgeht", () => {
  const betrag = (text) => readProviderInvoiceText(text).rows[0].amount;
  for (const [text, soll] of [
    ["Alle Beträge in Euro, ohne Versicherung, netto\nDE1234567  UPS  5,00 kg  12,50", "12,50"],
    ["Auftrag;Leistung;Nettowert;MwSt\nDE1234567;UPS;20,00;3,80", "20,00"], ["Order;Service;Net value;VAT\nDE1234567;UPS;20.00;3.80", "20,00"],
    ["Order;Service;Unit price;Tax\nDE1234567;UPS;20.00;3.80", ""], ["Auftrag;Leistung;Einzelpreis;Zuschlag\nDE1234567;UPS;20,00;2,50", ""],
    ["Order;Service;Net freight;Fuel surcharge;Total\nDE1234567;UPS;20.00;2.00;22.00", ""], ["Auftrag;Leistung;Brutto\nDE1234567;UPS;23,80", ""],
    ["DE1234567 UPS 23,80 inkl. MwSt", ""], ["DE1234567 UPS 20,00 zzgl. MwSt", "20,00"], ["DE1234567  Adresskorrektur  5,00  Privatadresse  5,00", ""],
    ["DE1234567 UPS 85,00 PLN", ""], ["DE1234567 DHL Express 10.30 Uhr", ""], ["DE1234567  UPS  12 Jan 2027  20.00", "20,00"], ["DE1234567 UPS 2 x Packages 20.00", "20,00"],
  ]) assert.equal(betrag(text), soll, text);
});

test("(21) Belastungen ohne Auftragsnummer werden genannt, Summen und Zahlungsangaben nicht", () => {
  const lose = (zeile) => readProviderInvoiceText(`DE1234567  UPS Standard  20,00\n${zeile}`).loose.length;
  for (const zeile of ["Kraftstoffzuschlag netto  2,50", "Einfuhrumsatzsteuer  30,40", "Late payment fee  10.00", "Bankspesen  5,00", "Abholungen gesamt  25,00", "Zuschlag Gesamtgewicht über 30 kg  15,00", "Collection fee 5 €"]) assert.equal(lose(zeile), 1, zeile);
  for (const zeile of ["Summe netto  20,00", "Zwischensumme  20,00", "Total  20.00", "MwSt 19 %  3,80", "Der Rechnungsbetrag von 23,80 EUR ist zahlbar", "Bitte überweisen Sie 23,80 EUR", "Übertrag  20,00"]) assert.equal(lose(zeile), 0, zeile);
  assert.deepEqual(readProviderInvoiceText("Portalgebühr Januar  9,90\nDE1234567  UPS  20,00").loose, ["Portalgebühr Januar 9,90"]);
  // Dieselbe Summe mit Auftragsnummer ist keine zweite Position.
  for (const zeile of ["Rechnungsbetrag DE1234567  23,80", "Bitte überweisen Sie 23,80 EUR unter Angabe von DE1234567.", "DE1234567  MwSt  3,80", "DE1234567  Balance  23.80"]) {
    assert.deepEqual(readProviderInvoiceText(`DE1234567  UPS  20,00\n${zeile}`).rows.map((z) => [z.amount, z.note]), [["", ROW_NOTE.SUBTOTAL]], zeile);
  }
});

test("(22) Rechnungsnummer: nie abgeschnitten, nie die der ursprünglichen Rechnung", () => {
  const nr = (s) => readProviderInvoiceText(`${s}\nDE1234567 1,00`).invoiceNumber;
  assert.deepEqual(["Rechnungsnummer: 2027 0001", "Rechnungsnummer: 2027 - 0001", "Rechnungsnummer: 2027 / A17", "Nachberechnung\nzu Rechnung Nr. INV-0040777", "Rechnungsnummer  Rechnungsdatum\n31.01.2027  47110"].map(nr), ["", "", "", "", ""]);
  assert.equal(nr("Nachberechnung INV-0050000\nzu Rechnung Nr. INV-0040777 vom 12.01.2027"), "INV-0050000");
  assert.equal(nr("Rechnungsnummer: MON-2027/01 31.01.2027"), "MON-2027/01");
});

test("(23) Die gelesenen Zeilen stehen je Auftrag dabei; ungünstige Dateien bleiben schnell", () => {
  const r = readProviderInvoiceText("DE1234567  UPS  18,00\nDE1234567  Privatadresse  2,00");
  assert.deepEqual(r.rows[0].source, ["DE1234567 UPS 18,00", "DE1234567 Privatadresse 2,00"]);
  assert.equal(sourceText(r.rows[0].source), "In der Rechnung: „DE1234567 UPS 18,00“, „DE1234567 Privatadresse 2,00“");
  assert.equal(sourceText(["a", "b", "c", "d"]), "In der Rechnung: „a“, „b“, „c“ und 1 weitere");
  assert.equal(sourceText(null), null);
  // Gemessen je unter 0,5 s; das Limit fängt nur quadratische Laufzeit (vorher über 40 s).
  for (const stueck of ["abholung  ", "\n", "1", "DE1234567 ", "a;"]) {
    const start = performance.now();
    readProviderInvoiceText(`DE1234567 UPS 20,00\n${stueck.repeat(Math.floor(1_000_000 / stueck.length))}`);
    assert.ok(performance.now() - start < 8000, JSON.stringify(stueck));
  }
  assert.throws(() => readProviderInvoiceText("1".repeat(3_000_001)), RangeError);
});

test("(24) Kontrollsumme: stimmt nur, wenn die Beträge die Nettosumme der Rechnung ergeben", () => {
  const zeilen = "DE1234567  UPS Standard  20,00\nDE1234568  UPS Express  31,45\n";
  const kontrolle = (text) => { const r = readProviderInvoiceText(text); return controlSum(r.rows, r.totals, r.currency); };
  for (const fuss of ["Summe netto  51,45\nMwSt 19 %  9,78\nGesamtbetrag  61,23", "Net total 51.45\nVAT 19% 9.78\nTotal due 61.23", "19 % MwSt auf 51,45 €: 9,78 €\nRechnungsbetrag: 61,23 €",
    "Netto 51,45  MwSt 9,78  Brutto 61,23", "Total EUR 51.45", "Summe netto\n51,45\nMwSt 19 %\n9,78\nGesamt\n61,23"]) assert.equal(kontrolle(zeilen + fuss).ok, true, fuss);
  // Etwas fehlt, die Beträge sind brutto, eine Position steht zwischen Zwischensumme und Summe, oder es gibt keine Summe.
  for (const fuss of ["Summe netto  55,95", "Summe netto 43,24\nMwSt 8,21\nBrutto 51,45", "Zwischensumme 51,45\nMaut 0,45\nSumme netto 51,90\nMwSt 9,86\nGesamt 61,76", ""]) assert.equal(kontrolle(zeilen + fuss).ok, false, fuss);
  // Üblich benannte Steuer, Spaltensummen, Stammkapital, Nullsteuer: vollständige Rechnungen gehen auf.
  for (const text of [zeilen + "Nettobetrag 51,45\nMehrwertsteuerbetrag 9,78\nRechnungsbetrag 61,23\nStammkapital: 25.000,00 EUR", zeilen + "Net amount 51.45\nValue added tax 9.78\nTotal due 61.23",
    zeilen + "Summe netto\nMwSt 19 %\nGesamt\n51,45\n9,78\n61,23", zeilen + "Gesamtbetrag netto 51,45\nGesamtbetrag inkl. 19 % MwSt 61,23",
    "Auftrag;Leistung;Netto;MwSt;Brutto\nDE1234567;UPS;20,00;3,80;23,80\nSumme;;20,00;3,80;23,80", "Order,Service,Freight,Fuel,Total\nDE1234567,UPS,20.00,2.40,22.40\nTotal,,20.00,2.40,22.40",
    "Auftrag;Leistung;Netto\nDE1234567;UPS;20\nDE1234568;UPS;31,5\nSumme;;51,5", "Order,Service,Postage,Surcharge\nDE1234567,UPS,20.00,0.00\nTotal,,20.00,0.00"]) assert.equal(kontrolle(text).ok, true, text);
  // Bruttobeträge bestätigt sie nie, auch wenn der Kopf nur „Betrag“ sagt.
  const brutto = "Auftrag  Leistung  Betrag\nDE1234567  UPS Standard  23,80\nDE1234568  Gewichtskorrektur  4,76\n";
  for (const fuss of ["Gesamtbetrag  28,56\ninkl. 19 % MwSt  4,56", "Gesamtbetrag netto 24,00\nGesamtbetrag inkl. 19 % MwSt 28,56", "Gesamtbetrag 28,56\nIm Betrag sind 19 % MwSt enthalten."]) assert.equal(kontrolle(brutto + fuss).ok, false, fuss);
  // Jede Steuer- oder Bruttoangabe ohne passenden Betrag verhindert die Bestätigung, wo sie auch steht.
  const nur = brutto + "Rechnungsbetrag  28,56 EUR\n";
  for (const text of [...["Alle Preise einschl. 19 % MwSt.", "Alle Preise inkl. gesetzl. MwSt.", "All prices are inclusive of VAT", "Alle Beträge sind Bruttobeträge", "All amounts are gross"].map((s) => nur + s),
    "19 % MwSt im Betrag enthalten\n" + nur, nur.replace("Betrag\n", "Betrag (inkl. ges. MwSt)\n"), brutto + "Rechnungsbetrag brutto 28,56 EUR zahlbar 14 Tage netto"]) assert.notEqual(kontrolle(text)?.ok, true, text);
  assert.equal(kontrolle(zeilen + "Total ex. VAT  51.45\nTotal inc. VAT  61.74").ok, true);
  // Steht der Betrag da und ist nur offen, ob er netto ist, sagt der Hinweis genau das, auch bei 0 % und „zzgl.“.
  for (const text of [nur + "Total Paid 0,00 inkl. 19 % MwSt", nur + "Insurance is VAT exempt.\nAll prices include VAT.", nur + "Zahlbar ohne Abzug. Alle Preise inkl. MwSt.", nur + "All prices include all applicable taxes.",
    nur + "All prices include VAT. Registered in England and Wales No. 1234567", nur + "Alle Beträge inkl. Umsatzsteuer. Registergericht Musterstadt HRB 12345", nur + "inkl. 19 %", nur + "inkl. 19 % Mw.St.",
    nur + "All prices include V.A.T. at 20%", nur + "x".repeat(1200) + " Alle Preise inkl. 19 % MwSt.",
    zeilen + "Netto 51,45  MwSt 0,00  Brutto 51,45", zeilen + "Gesamt 51,45\nAlle Preise zzgl. gesetzlicher MwSt.", zeilen + "Total 51.45\nReverse charge: VAT to be accounted for by the recipient"]) {
    assert.equal(kontrolle(text).ok, false, text); assert.match(kontrolle(text).text, /Dieser Betrag steht in der Rechnung\. Bitte prüfen Sie, ob es die Nettosumme ist\.$/, text);
  }
  assert.equal(kontrolle("Auftrag  Leistung  Fracht  Diesel  Netto  MwSt  Brutto\nDE1234567  UPS  20,00  3,80  23,80  0,00  23,80\nSumme  20,00  3,80  23,80  0,00  23,80").ok, false);
  // Ein Zuschlag nahe 19 % sieht aus wie die Steuer: Die Zeile allein verrät es nicht, die Summe schon.
  assert.equal(kontrolle("Transglobal Express  Musterstadt  USt-IdNr. DE123456789\nAuftrag  Leistung  Fracht  Diesel  Netto\nDE1234567  UPS  20,00  3,80  23,80\nSumme  20,00  3,80  23,80").ok, false);
  assert.equal(kontrolle("Auftrag  Leistung  Fracht  Diesel  Netto\nDE1234567  UPS  20,00  3,80  23,80\nSumme netto  23,80").ok, false);
  const S5145 = { all: [5145], tax: [], net: [], gross: [] };
  assert.equal(controlSum([{ amount: "" }], S5145), null);
  assert.equal(controlSum([{ amount: "20,00" }, { amount: "31,45" }], S5145).text.replace(/\s/g, " "), "Kontrollsumme stimmt: Die Beträge ergeben zusammen 51,45 €, wie in der Rechnung.");
  assert.match(controlSum([{ amount: "20,00" }], S5145, "GBP").text.replace(/\s/g, " "), /^Die Beträge ergeben zusammen 20,00 GBP\. Diese Nettosumme wurde in der Rechnung nicht gefunden\./);
});

test("(25) Nichts fällt still weg: Zusatzkosten hinter Summenwörtern, Zusatztabelle, Geldspalten mit unverdächtigem Namen, Brutto im Kopf", () => {
  const lose = (zeile) => readProviderInvoiceText(`DE1234567  UPS Standard  20,00\n${zeile}`).loose.length;
  for (const zeile of ["zzgl. Abholung  5,00", "zzgl. Maut  0,45", "plus fuel 12 %  2.40", "VAT and duty  30.40", "Summe Maut Januar  12,50", "Net fuel  2.50", "Versicherung (Warenwert 500,00 EUR)  4,50", "Mautzuschlag  5,- €", "Maut  2,5 €", "Bank charges  5.00", "Pay by card surcharge  1.50", "Page 1  Collection fee  5.00", "Überweisungskosten  5,00"]) assert.equal(lose(zeile), 1, zeile);
  for (const zeile of ["zzgl. 19 % MwSt  3,80", "Warenwert  500,00", "Summe Januar  20,00", "Total excl. VAT 20.00", "Bitte überweisen Sie 20,00 EUR", "Steuerbetrag 19 %  3,80"]) assert.equal(lose(zeile), 0, zeile);
  assert.deepEqual(readProviderInvoiceText("Auftrag;Datum;Leistung;Gewicht;Netto\nDE1234567;12.01.2027;UPS;5,00;20,00\n\nBezeichnung;Betrag\nPortalentgelt;9,90\nAbholpauschale;25,00;;;").loose, ["Portalentgelt 9,90", "Abholpauschale 25,00"]);
  assert.deepEqual(readProviderInvoiceText("Order,Service,Net\nDE1234567,UPS,20.00\n,Collection fees January,25.00\nPayment reference DE1234567").loose, ["Collection fees January 25.00"]);
  const zeile = (text) => { const { amount, note, collectionCharged, collectionNote } = readProviderInvoiceText(text).rows.at(-1); return [amount, note, collectionCharged, collectionNote]; };
  const leer = ["", ROW_NOTE.UNCLEAR, false, null];
  for (const text of ["Auftrag;Leistung;Fracht;Terminzuschlag\nDE1234567;UPS;20,00;5,00", "Order,Service,Price,Saturday delivery\nDE1234567,UPS,20.00,8.00", "Order  Service  Total (inc. VAT)\nDE1234567  UPS  23.80",
    "Auftrag;Leistung;Brutto\nDE1234567;UPS;23,80;", "Auftrag;Leistung;Netto\nDE1234567;UPS;20,00\nAuftrag;Leistung;Gewicht\nDE1234568;UPS;2,50"]) assert.deepEqual(zeile(text), leer, text);
  for (const text of ["DE1234567  Guthaben aus Gewichtskorrektur  5,00", "DE1234567  Weight adjustment credited  5.00", "DE1234567  Rabatt Januar  5,00", "Auftrag;Leistung;Soll;Haben\nDE1234567;Doppelberechnung;;5,00;"]) assert.deepEqual(zeile(text), ["", ROW_NOTE.CREDIT, false, null], text);
  // Eine Spalte zur Übergabeart, Nummer oder Postleitzahl ist keine berechnete Abholung.
  for (const [text, hinweis] of [["Auftrag;Leistung;Übergabe;Netto\nDE1234567;UPS Standard;Abholung;20,00", ROW_NOTE.COLLECTION], ["Auftrag;Leistung;Abholung;Netto\nDE1234567;UPS Standard;Ja;20,00", ROW_NOTE.COLLECTION],
    ["Auftrag;Leistung;Übergabe;Netto\nDE1234567;UPS Express;Abholung;20,00", ROW_NOTE.COLLECTION], ["Auftrag;Übergabe;Netto\nDE1234567;Abholung;20,00", ROW_NOTE.COLLECTION], ["Order,Carrier,Type,Net\nDE1234567,UPS,Collection,20.00", ROW_NOTE.COLLECTION],
    ["Auftrag;Abhol-PLZ;Leistung;Netto\nDE1234567;10115;UPS Standard;20,00", null], ["Order  Service  Handover  Net\nDE1234567  UPS Standard  Collection  20.00", ROW_NOTE.COLLECTION]]) assert.deepEqual(zeile(text), ["20,00", null, false, hinweis], text);
  assert.equal(readProviderInvoiceText("Nachbelastung NB-2027-17\nUrsprungsrechnung Nr. INV-0040777\nDE1234567  Gewichtskorrektur  4,00").invoiceNumber, "");
});
