// Anbieterrechnung lesen: Text aus PDF, CSV oder Zwischenablage → Rechnungsnummer und Zeilen je Auftrag (2026-12-29).
//
// Alles geschieht im Browser. An den Server gehen nur Rechnungsnummer, Auftragsnummern und Beträge — die Anschriften der
// Rechnung verlassen das Gerät nicht.
//
// Ein fester Aufbau der Rechnung ist nicht belegt. Deshalb gilt ein Betrag nur, wenn die Zeile AUFGEHT: Alles, was sicher kein
// Betrag ist (Datum, Gewicht, Kennungen), fällt heraus; bleibt danach eine unerklärte Zahl, ein zweiter Betrag oder ein Hinweis
// auf Steuer, Summe oder Gutschrift, bleibt das Feld leer. Was nicht passt, wird benannt, nie geraten und nie still weggelassen.
// Zu jedem Auftrag steht die gelesene Zeile dabei (`source`), damit ein Mensch sie vergleichen kann. Und weil keine Wortliste jede
// Rechnung kennt, zählt am Ende die Kontrollsumme (`totals`, controlSum in adminProviderInvoiceView.mjs): Ergeben die Beträge nicht
// die Nettosumme der Rechnung, steht das da — auch bei allem, was hier falsch oder gar nicht gelesen wurde.
// Rein: kein Netz, keine Uhr, kein DOM.
import { CSV_DELIMITERS, parseCsv } from "./inventoryImportCsv.mjs";

// Obergrenzen gegen ungünstig gebaute Dateien. Eine Rechnungszeile ist nie so lang; sie gilt dann als nicht lesbar.
const MAX_TEXT = 3_000_000;
const MAX_ZEILE = 1000;

// Genau sieben Ziffern: „DE“ mit neun Ziffern ist eine Umsatzsteuer-Nummer.
const AUFTRAG = /(?<![A-Z0-9])DE\d{7}(?!\d)/gi;
const NUR_AUFTRAG = /^DE\d{7}$/i;
const ZAHL = "\\d{1,3}(?:[.,]\\d{3}){1,3}[.,]\\d{2}|\\d{1,9}[.,]\\d{2}";
const BETRAG = new RegExp(`(?<![\\d.,])(?:${ZAHL})(?!\\d|[.,]\\d)`, "g");
const GANZER_BETRAG = new RegExp(`^(?:${ZAHL})$`);
const WAEHRUNG = /[€£$]|(?<![A-Za-z])(?:EUR|GBP|USD|CHF|PLN|SEK|DKK|NOK|CZK|HUF|RON)(?![A-Za-z])/g;
const MONAT = "(?:jan|feb|m[aä]r|apr|ma[iy]|jun|jul|aug|sep|o[ck]t|nov|de[cz])[a-zä]{0,6}\\.?";
// Was sicher kein Betrag ist.
const BEIWERK = [
  AUFTRAG,
  /(?<![\d.,])\d{1,2}([./-])\d{1,2}\1\d{2,4}(?![\d,])|(?<!\d)\d{4}-\d{2}-\d{2}(?!\d)/g,                                     // Datum
  new RegExp(`(?<![\\d.,])\\d{1,2}(?:st|nd|rd|th|\\.)? ${MONAT},? \\d{2,4}(?![\\d.,])|(?<![a-z])${MONAT} \\d{1,2},? \\d{4}(?![\\d.,])`, "gi"),
  /(?<![\d.,])(?:0?[1-9]|[12]\d|3[01])\.(?:0?[1-9]|1[0-2])\.(?!\d)/g,                                                       // 12.01.
  /(?<!\d)\d{1,2}:\d{2}(?::\d{2})?(?!\d)|(?<![\d.,])\d{1,2}[.:]\d{2} ?uhr\b/gi,                                               // Uhrzeit
  /(?<![\d.,])\d{1,4}(?:[.,]\d{1,3})?\s{0,3}(?:%|(?:kg|g|lbs?|cm|mm|m³)(?![a-zäöü]))/gi,                                    // Satz, Gewicht, Maß
  /(?<![\d.,])\d{1,4}(?:[.,]\d{1,2})?(?: ?[x×] ?\d{1,4}(?:[.,]\d{1,2})?){2}(?![\d.,])/gi,                                   // 30x20x10
  /(?<![\d.,])\d{1,3} ?(?:[x×] ?)?(?:pakete?|packst[uü]cke?|parcels?|packages?|colli|kartons?)(?![a-zäöü])/gi,              // Stückzahl
  /(?:str\.|stra(?:ß|ss)e|street|road|weg|platz) \d{1,4} ?[a-z]?(?![\w.,])|(?<![a-z])(?:ref|nr|no|pos)\.?:? ?\d{1,12}(?![\d.,])/gi, // Hausnummer, Referenz
  /(?<![\w/-])(?=[\w/-]*[A-Za-z])(?=[\w/-]*\d)[\w/-]+/g,                                                                    // INV-0040777, 1Z999
  /(?<![\d.,])\d{5,}(?!\d|[.,]\d)/g,                                                                                        // lange Kennung, Postleitzahl
];
const POSITIONSNUMMER = /^\s*\d{1,4}[.)]?\s{1,20}(?=§)/;
const MENGE_EINS = /(?<![\d.,])1(?: ?(?:x|×|stk\.?|stück|pcs?))?(?=\s|$)(?! \d{3}[.,]\d{2})/gi;

const MINUS = new RegExp(`[-(]\\s{0,8}(?:${ZAHL})(?!\\d)|(?<![\\d.,])(?:${ZAHL})\\s{0,8}(?:-|\\)|CR(?![a-z]))`, "i");
const GUTSCHRIFTWORT = /gutschrift|gutgeschrieben|\bcredited|erstatt|storn(?!obeding|oway)|r[uü]e?ckzahl|verg[uü]e?t|korrekturrechnung|rechnungskorrektur|refund|\brevers(?:al|ed)|\bcancel|\bcredit(?!\w| ?(?:card|account|limit|term|control))|\bcredits\b/i;
// Nur in einer Auftragszeile eine Entlastung; im Tabellenkopf („Rabatt“) ist es bloß eine Spalte.
const NACHLASS = /guthaben|rabatt|nachlass|discount|rebate|r[uü]e?ckbuch|[uü]e?berzahl|abzgl|abz[uü]e?glich|zu ihren gunsten/i;
const WERTANGABE = /warenwert|versicherungswert|versicherungssumme|(?:goods|declared|insured|customs) value|versichert bis/i;
const STEUER = "(?:mwst|ust|umsatzsteuer|mehrwertsteuer|steuer|vat|tax)(?![a-zäöü])";
// „5,00 zzgl. MwSt“ ist ein Nettobetrag; jede andere Nennung von Steuer oder Brutto macht einen einzelnen Betrag unklar.
const NETTOZUSATZ = new RegExp(`(?:excl|exkl|ohne|zzgl|plus)\\w{0,6}\\.? ?§? ?${STEUER}\\.?`, "gi");
const STEUERZUSATZ = new RegExp(`(?:excl|exkl|ohne|zzgl|inkl|incl|plus)\\w{0,6}\\.? ?§? ?${STEUER}\\.?`, "gi");
const STEUER_ODER_BRUTTO = new RegExp(`(?<![a-zäöü])${STEUER}|(?:brutto|gross)(?! ?(?:§|weight|gewicht))`, "i");
// Sagt der Kopf „Brutto“, „inkl. MwSt“ oder „Haben“ und keine Nettospalte, ist ein einzelner Betrag der Zeile nicht der Nettobetrag.
const KEIN_NETTO = new RegExp(`brutto(?! ?(?:§|gewicht))|\\bgross(?! ?(?:§|weight))|\\bin[kc]l?\\w{0,6}\\.? ?(?:\\d{1,2} ?% ?)?${STEUER}|\\bhaben\\b`, "i");
const NETTOKOPF = /netto(?!gewicht)|\bnet\b(?! ?weight)|excl|\bex\.? ?vat/i;
const ZAHLUNGSZIEL = /zahlbar|f[aä]llig|\btage?n?\b|\bdays?\b|\bterms?\b/i;   // „zahlbar 14 Tage netto“ nennt keine Nettosumme
const ZWISCHENTEXT = new RegExp(`${STEUER}|netto|\\bnet\\b|brutto|gross|gesamt|total|zzgl|plus|in[kc]l`, "gi");
// Eine Zeile MIT Auftragsnummer, die eine Summe oder eine Zahlung nennt, ist keine Position.
const SUMME = /summe|\bsub-?total|\btotal|gesamt(?!gewicht|l[aä]nge|ma[sß])|(?:rechnungs|zahl|end)betrag|[uü]berweis|zu zahlen|zahlbar|verwendungszweck|unter angabe|amount due|\bbalance|\bpay(?:able|ment)?\b/i;
// Eine Zeile OHNE Auftragsnummer, die mit einer Summe, Steuer oder Zahlungsangabe beginnt, ist keine Belastung.
const ZAHLUNGSZEILE = /^(?:(?:der|die|das|ihr|the|your|bitte|please) )?(?:rechnungsbetrag|iban|bic|bank|konto(?:nummer|inhaber|nr)?|zahlbar|zu zahlen|[uü]berweis\w*|pay|payable|skonto|zahlungsziel|stammkapital|share capital|seite|page)(?![a-zäöüß])/i;
const SUMMENZEILE = new RegExp("^(?:(?:zwischen|gesamt|end|netto|brutto|rechnungs|zahl|net|gross|invoice|sub|grand|amount|balance|total|summe)[- ]?){0,3}"
  + "(?:summe|betrag|gesamt|netto|brutto|total|net|gross|amount|balance|due|[uü]e?bertrag|carried|brought|mwst|ust|(?:umsatz|mehrwert)?steuer(?:betrag)?|value added|sales tax|vat|tax|zzgl|inkl|incl|excl|plus|f[aä]llig\\w*)(?![a-zäöüß])", "i");
// Bleibt neben diesen Wörtern noch eines übrig („Summe Maut“, „zzgl. Abholung“), ist es keine bloße Summe.
const SUMMENWORT = new RegExp("(?<![a-zäöüß])(?:(?:zwischen|gesamt|end|netto|brutto|rechnungs|zahl|mwst|ust|steuer)[- ]?)?(?:summen?|betrag|betr[aä]ge|gesamt|netto|brutto|sub-?total|sub|grand|total|net|gross|amount|balance|due|[uü]e?bertrag"
  + "|carried|brought|forward|over|mwst|ust|(?:umsatz|mehrwert)?steuer(?:betrag)?|value|added|sales|vat|tax|zzgl|inkl|incl|inc|ex|excl|exkl|ohne|plus|zu|zahlen|zahlbar|f[aä]llig\\w*|der|die|das|den|the|of|von|vom|aus|am|on|bis|by|in|f[uü]r|for|und|and|dieser?|this"
  + "|positionen|items|rechnung|invoice|seite|page|satz|rate|at|auf|januar|februar|m[aä]rz|april|mai|juni|juli|august|september|oktober|november|dezember|january|february|march|may|june|july|october|december)(?![a-zäöüß])", "gi");
// Mit einem Kostenwort ist auch eine Zahlungszeile eine Belastung („Bank charges“); diese Zahlungszeilen nennen nie eine Summe der Rechnung.
const KOSTENWORT = /geb[uü]e?hr|kosten|pauschale|entgelt|zuschlag|(?<![a-z])(?:sur)?(?:charge|fee|cost)s?(?![a-z])|collection|pick-?\s?up|abhol/i;
const KEINE_SUMME = /^(?:iban|bic|bank|konto|skonto|stammkapital|share capital|seite|page)/i;
const STEUERANGABE = /(?<![a-zäöü])(?:mwst|ust|(?:umsatz|mehrwert)?steuer(?:betrag)?|vat|tax)(?![a-zäöü]|[- .]{0,2}(?:id|nr|no\b|reg|nummer|number))/i;
const OHNE_STEUER = new RegExp(`(?:ex|excl|exkl|ohne)\\w{0,6}\\.? ?${STEUER}\\.?`, "gi");
// Irgendeine Nennung von Steuer oder Brutto, auch „inkl. 19 %“; Steuernummern und Bruttogewichte zählen nicht.
const STEUERWORT = /(?:m\.?w\.?-?st|(?<![a-zäöü])u\.?st(?![a-zäöü])|steuer(?!berat)|(?<!pri)vat(?![a-z])|v\.a\.t|(?<![a-z])tax(?:es|able)?(?![a-z]))(?!(?:\.?-|[ .])?(?:id|nr|no\b|reg|nummer|number))|brutto(?! ?gewicht)|gross(?! ?weight)|(?<![a-z])(?:in[kc]l?|einschl)\w{0,8}\.? ?\d{1,2}(?:[.,]\d{1,2})? ?%/i;
const WERTZEILE = /^(?:warenwert|versicherungswert|versicherungssumme|versichert bis|(?:goods|declared|insured|customs) value)(?![a-zäöüß])/i;
// Ein Betrag neben seinem Währungszeichen, in jeder Schreibweise: „5 €“, „2,5 €“, „€5.10.“, „5,- €“.
const BETRAG_MIT_ZEICHEN = /(?:€|£|EUR|GBP) ?(\d{1,9}(?:[.,]\d{1,2})?)|(?<![\d.,])(\d{1,9}(?:[.,]\d{1,2})?)(?:,-)? ?(?:€|£|EUR|GBP)/g;

const ABHOLWORT = /colfee|collection|pick-?\s?up|abhol/i;
const GEBUEHR = "(?:fee|charge|surcharge|cost|geb[uü]e?hr|zuschlag|kosten|pauschale)";
const ABHOLGEBUEHR = new RegExp(`colfee|(?:collection|pick-?\\s?up|abhol\\w{0,10})[\\s-]{0,3}(?:service[\\s-]{0,3})?${GEBUEHR}|${GEBUEHR} (?:for|f[uü]e?r|of) (?:the |die )?(?:collection|pick-?\\s?up|abhol)`, "i");
const ABHOLTERMIN = /(?:collection|pick-?\s?up|abhol(?:ung|termin|tag|datum)?)[\s:]{0,3}(?:(?:date|day|datum|tag|am|on|vom|von)[\s:]{0,3}){0,2}§/i;
const DIENSTLEISTER = /(?<![a-zäöü])(?:ups|dhl|dpd|gls|fedex|tnt|express|standard|saver|economy|classic)(?![a-zäöü])/i;
const ABHOLNAME = /(?<![a-zäöü])(?:collection|pick-?\s?up|abholung|abholauftrag|service|am|on|vom)(?![a-zäöü])/gi;
const DIENSTNAME = /(?<![a-zäöü])(?:ups|dhl|dpd|gls|fedex|tnt|express|same|next|day|demand|abholtermin|abholdatum|termin|date|datum|tag|von)(?![a-zäöü])/gi;
const VERNEINUNG = /\b(?:ohne|keine?[nrms]?|no|not|nicht|nein|without|w\/o|excl\w{0,6}|exkl\w{0,6}|zero|free|waived|n\/a|none|inkl\w{0,6}|incl\w{0,6}|rabatt|discount|bereits|already|cod|cash|nachnahme)(?![a-zäöü])|entf[aä]ll|enthalten|erlassen|kostenlos|kostenfrei|\bfrei\b/i;

const NUMMER = /(?:invoice|rechnungs?)[ -]{0,3}(?:number|no\.?|nr\.?|nummer|ref(?:erence)?\.?|#)[ \t]{0,3}[:#.;]?[ \t]{0,20}([A-Z0-9][A-Z0-9/_.-]{2,40})?/gi;
const NUMMER_ALLEIN = /^[A-Z0-9][A-Z0-9/_.-]{2,40}$/i;
const NUMMER_ZU = /(?:\bzur?|original|urspr[uü]nglich\w*|ursprungs|bezugs?|\bvor|vorherige\w?|\bf[uü]e?r|previous|related|\bfor|\bto)\s{0,3}$/i;
// Nach der Nummer geht sie weiter („2027 0001“, „2027 / A17“); ein Datum dahinter gehört nicht dazu.
const NUMMER_WEITER = /^ ?[-/] ?\w|^ (?!\d{1,2}[./-]\d)\d/;
const DATUM = /^(?:\d{1,2}[./-]\d{1,2}[./-]\d{2,4}|\d{4}-\d{2}-\d{2})$/;
const RECHNUNGSFORM = /(?<![A-Z0-9-])INV-\d{5,10}(?!\d)/gi;   // so nummeriert der Anbieter die Rechnung einer Buchung

export const MAX_INVOICE_ROWS = 200;
export const INVOICE_CURRENCIES = Object.freeze(["EUR", "GBP", "USD", "CHF"]);
export const ROW_NOTE = Object.freeze({
  UNCLEAR: "Betrag nicht eindeutig lesbar. Bitte tragen Sie ihn ein.",
  CREDIT: "Gutschrift oder Korrektur. Bitte prüfen Sie den Betrag von Hand.",
  REPEATED: "Auftrag steht mehrmals mit demselben Betrag da. Bitte tragen Sie den Betrag ein.",
  SUBTOTAL: "Mögliche Summe oder Steuer unter den Positionen. Bitte tragen Sie den Nettobetrag ein.",
  SUM: "Summe aus mehreren Positionen",
  COLLECTION: "Die Rechnung erwähnt eine Abholung, aber keine eindeutige Gebühr. Bitte prüfen Sie „Abholung berechnet“.",
});

const centVon = (s) => Number(s.replace(/\D/g, ""));
const alsText = (cent) => `${Math.floor(cent / 100)},${String(cent % 100).padStart(2, "0")}`;
const summeVon = (liste) => liste.reduce((a, b) => a + b, 0);
const auftraegeIn = (s) => [...new Set([...s.matchAll(AUFTRAG)].map((m) => m[0].toUpperCase()))];
const ZEICHEN = Object.freeze({ "€": "EUR", "£": "GBP", $: "USD" });
const waehrungenIn = (s) => new Set([...s.matchAll(WAEHRUNG)].map((m) => ZEICHEN[m[0]] || m[0]));
const kurz = (s, laenge) => s.slice(0, 400).replace(/[\s;]{2,}|\t/g, " ").replace(/^[\s,;|]+/, "").trim().slice(0, laenge);
/** Ohne Währung und Beiwerk; an deren Stelle steht „§“, damit nichts zusammenrückt. */
const bereinigt = (zeile) => BEIWERK.reduce((s, m) => s.replace(m, "§"), zeile.replace(WAEHRUNG, " ")).replace(POSITIONSNUMMER, "§ ").replace(MENGE_EINS, "§");
const steuerPasst = (netto, steuer) => Math.abs(steuer - netto * 0.19) <= 1.5;

/** Der Nettobetrag einer Zeile in Cent, oder `null`, wenn sie nicht aufgeht. */
export function netCentsOfLine(zeile) {
  if (zeile.length > MAX_ZEILE || GUTSCHRIFTWORT.test(zeile) || WERTANGABE.test(zeile)) return null;
  const rein = bereinigt(zeile);
  if (MINUS.test(rein) || /\d/.test(rein.replace(BETRAG, "§"))) return null;
  const funde = [...rein.matchAll(BETRAG)];
  if (funde.length === 0 || funde.length > 12) return null;
  // Zwei Beträge mit eigenem Text dazwischen sind zwei Positionen in einer Zeile.
  const zwischen = rein.slice(funde[0].index, funde[funde.length - 1].index).replace(ZWISCHENTEXT, " ");
  if (/[a-zäöüß]{2}/i.test(zwischen)) return null;
  const alle = funde.map((m) => centVon(m[0]));
  const ohneNull = alle.filter((c) => c > 0);
  if (ohneNull.length === 0) return 0;
  if (new Set(ohneNull).size === 1) {
    if (STEUER_ODER_BRUTTO.test(rein.replace(NETTOZUSATZ, " "))) return null;
    // „20,00  0,00  20,00“ ist eine Rechnung ohne Umsatzsteuer; „20,00  0,00“ kann ein erlassener Betrag sein.
    return ohneNull.length === alle.length || ohneNull.length > 1 ? ohneNull[0] : null;
  }
  // Netto, Steuer und Brutto in einer Zeile: genau eine Aufteilung geht auf.
  const netto = new Set();
  for (const a of ohneNull) for (const b of ohneNull) if (ohneNull.includes(a + b) && steuerPasst(a, b)) netto.add(a);
  return netto.size === 1 && new Set(ohneNull).size === 3 ? [...netto][0] : null;
}

/**
 * Abholung in einer Zeile: „charged“ (Abholgebühr mit Betrag), „mentioned“ (erwähnt, unklar) oder `null`. „charged“ hält später einen
 * Tarif an. Ohne Gebührenwort kann „Abholung“ auch Übergabeart, Termin oder ein Empfänger sein: Das entscheidet ein Mensch.
 */
function abholungIn(zeile) {
  if (zeile.length > MAX_ZEILE || !ABHOLWORT.test(zeile)) return null;
  const teile = bereinigt(zeile).replace(STEUERZUSATZ, " ").split(/\s{2,}|[;|\t]|,(?!\d)/).filter((t) => t.trim());
  let stand = null;
  for (let i = 0, treffer = 0; i < teile.length && treffer < 8; i += 1) {
    const wort = teile[i].match(ABHOLWORT);
    if (!wort) continue;
    treffer += 1;
    const gebuehr = ABHOLGEBUEHR.test(teile[i]);
    const danach = [teile[i].slice(wort.index), ...teile.slice(i + 1, i + 8)].join("  ");
    const zahl = danach.match(/\d[\d.,]*/);
    const betrag = zahl && GANZER_BETRAG.test(zahl[0].replace(/[.,]$/, "")) ? centVon(zahl[0]) : null;
    if (betrag === 0) continue;                                                   // „Collection fee 0,00“
    if (gebuehr && betrag !== null && !VERNEINUNG.test(teile[i]) && !VERNEINUNG.test(danach)) return "charged";
    // Nur ein Abholtermin neben der Leistung eines Dienstleisters sagt nichts über eine Gebühr.
    const andere = teile.join("  ").replace(ABHOLNAME, " ");
    if (!gebuehr && ABHOLTERMIN.test(teile.slice(i, i + 2).join(" ")) && DIENSTLEISTER.test(andere) && /[a-zäöüß]{2}/i.test(andere.replace(DIENSTNAME, " "))) continue;
    stand = "mentioned";
  }
  return stand;
}

// ── Tabellen ───────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Was eine Spalte laut Kopf enthält. „sonst“ ist alles Übrige: Leistung, Text, ein weiterer Betrag. */
const GELDSPALTE = /zuschlag|geb[uü]e?hr|surcharge|(?<![a-z])(?:charges?|fees?|rate)(?![a-z])|korrektur|correction|fracht|freight|postage|porto|versicherung|insurance|maut|diesel|fuel|kraftstoff|delivery/;
const NEBENSPALTE = /(?:gewicht|weight|kg|datum|date|termin|zeit|time|nummer|number|\bnr|\bno|\bid|code|plz|ort|adresse|address|city|wert|value|summe|satz|%|menge|anzahl)\W*$/;
function spaltenart(kopf) {
  const k = kopf.slice(0, 200).toLowerCase(), steuer = /mwst|\bust\b|steuer|\bvat\b|\btax\b/.test(k);
  // „Gewichtszuschlag“ ist Geld, „Frachtgewicht“ ein Gewicht.
  if (steuer || !GELDSPALTE.test(k) || NEBENSPALTE.test(k)) {
    if (/gewicht|weight|masse|maße|gew\.|\bkg\b|\bcm\b|\bdim|menge|anzahl|quantity|\bqty|st[uü]ck(?!preis)|\bpcs|pakete|packages|satz|\brate|%|date|datum|termin|zeit|(?<![a-zäöü])(?:tag|day)\b/.test(k)) return "neben";
    if (/waren|versicher\w*(?:wert|summe)|zollwert|(?:goods|declared|insured|customs) ?value/.test(k)) return "neben";
  }
  if (/einzel|\bunit|st[uü]ckpreis|listenpreis/.test(k)) return "einzelpreis";
  if (/haben|credit|gutschrift/.test(k)) return "entlastung";
  if (ABHOLWORT.test(k)) return NEBENSPALTE.test(k) ? "neben" : "abholung";
  if (/netto|\bnet\b|excl?\.? ?vat|ohne (?:mwst|ust)/.test(k)) return "netto";
  if (steuer) return "steuer";
  if (/brutto|gross|in[kc]l/.test(k)) return "brutto";
  if (/gesamt|total|summe|endbetrag/.test(k)) return "gesamt";
  return /\bnr\b|nummer|number|\bno\b|\bpos\b|refer|\bref\b|zone|plz|post(?!age)|\bzip/.test(k) ? "neben" : "sonst";
}

/** Eine Zelle einer Betragsspalte: Dort ist auch „20“ oder „8,5“ (Tabellenkalkulation) eindeutig. */
function zellenCent(zelle) {
  const s = zelle.replace(WAEHRUNG, " ").trim();
  if (/^\d{1,9}(?:[.,]\d{1,2})?$/.test(s)) return Math.round(Number(s.replace(",", ".")) * 100);
  return GANZER_BETRAG.test(s) ? centVon(s) : null;
}

/**
 * Eine Tabelle mit Kopfzeile, oder `null`. Der Kopf steht vor dem ersten Auftrag und ohne Zahlen. In jeder Zeile mit einem Auftrag
 * stehen so viele Zellen wie im Kopf (dahinter höchstens leere), und die Auftragsnummer steht allein in immer derselben Spalte. So wird ein Satz mit Kommas
 * nie zum Tabellenkopf.
 */
function tabelle(zeilen, erste) {
  for (const d of CSV_DELIMITERS) {
    for (let i = erste - 1, geprueft = 0; i >= 0 && geprueft < 20; i -= 1) {
      if (!zeilen[i].trim()) continue;
      geprueft += 1;
      const roh = zeilen[i].split(d);
      if (roh.filter((z) => z.trim()).length < 3 || /\d/.test(zeilen[i].replace(/\d{1,2} ?%|(?<=[a-zäöü] ?)\d(?![\d.,])/gi, ""))) continue;
      let gelesen;
      try { gelesen = parseCsv(zeilen.slice(i).join("\n"), d, { maxRows: 5001 }); } catch { break; }
      const [kopf, ...rest] = gelesen;
      const mitAuftrag = rest.filter((z) => auftraegeIn(z.join("  ")).length > 0);
      const spalte = mitAuftrag.length > 0 ? mitAuftrag[0].findIndex((z) => NUR_AUFTRAG.test(z.trim())) : -1;
      if (spalte >= 0 && mitAuftrag.every((z) => z.length >= kopf.length && z.slice(kopf.length).every((c) => !c.trim()) && NUR_AUFTRAG.test(z[spalte].trim()) && auftraegeIn(z.join("  ")).length === 1)) {
        return { kopf, rest, ab: i, spalte };
      }
      break;   // höchstens einmal je Trennzeichen den ganzen Text
    }
  }
  return null;
}

/** Der Nettobetrag einer Tabellenzeile in Cent, oder `null`. Jeder andere Betrag der Zeile muss erklärt sein. */
function nettoDerZeile(werte, arten, gewaehlt, mehrereNetto) {
  const von = (...art) => werte.flatMap((c, i) => (c !== null && i !== gewaehlt && art.includes(arten[i]) ? [c] : []));
  const steuer = summeVon(von("steuer")), uebrige = von("sonst", "abholung", "netto").filter((c) => c > 0);
  const endbetraege = von("brutto", "gesamt").filter((c) => c > 0);
  const endetAuf = (netto) => endbetraege.every((e) => e === netto || Math.abs(e - netto - steuer) <= 1);
  if (gewaehlt >= 0) {
    const netto = werte[gewaehlt];
    return netto !== null && [0, netto].includes(summeVon(uebrige)) && endetAuf(netto) ? netto : null;
  }
  if (mehrereNetto) return null;
  const summe = summeVon(uebrige);
  let netto = null;
  if (steuer > 0 || von("brutto").some((c) => c > 0)) netto = uebrige.length === 1 && steuer > 0 && endbetraege.length > 0 && endetAuf(summe) ? summe : null;
  else if (uebrige.length === 0) netto = endbetraege.length === 1 ? endbetraege[0] : endbetraege.length === 0 && werte.some((c, i) => c === 0 && arten[i] !== "einzelpreis") ? 0 : null;
  else if (uebrige.length === 1 || endbetraege.length > 0) netto = endetAuf(summe) ? summe : null;
  // Ein Einzelpreis muss im Betrag aufgehen; sonst fehlt etwas.
  return netto !== null && von("einzelpreis").some((c) => c > 0 && (netto === 0 || netto % c !== 0)) ? null : netto;
}

const JA_NEIN = /^(?:no|nein|yes|ja|n\/a|none|keine|true|false|x|-)$/i;

function tabellenzeilen({ kopf, rest, spalte }) {
  const arten = kopf.map((k, i) => (i === spalte ? "neben" : spaltenart(k)));
  const nettospalten = arten.flatMap((a, i) => (a === "netto" ? [i] : []));
  const gesamtnetto = nettospalten.filter((i) => /gesamt|total|summe/i.test(kopf[i]));
  const gewaehlt = nettospalten.length === 1 ? nettospalten[0] : gesamtnetto.length === 1 ? gesamtnetto[0] : -1;
  const abholgebuehr = arten.map((a, i) => a === "abholung" && new RegExp(`colfee|${GEBUEHR}`, "i").test(kopf[i]));
  const ohneRand = (zellen) => zellen.map((z) => z.trim().toLowerCase()).join(";").replace(/;+$/, "");
  let fremderKopf = false;   // Eine zweite Tabelle mit anderen Spalten: Ihre Beträge bedeuten etwas anderes.
  return rest.map((zellen) => {
    if ((zellen[spalte] ?? "").trim().toLowerCase() === kopf[spalte].trim().toLowerCase()) fremderKopf = ohneRand(zellen) !== ohneRand(kopf);
    const werte = arten.map(() => null), text = [];
    let unklar = false, entlastung = false, abholung = null;
    arten.forEach((art, i) => {
      const z = (zellen[i] ?? "").trim();
      if (!z || art === "neben") return;
      const cent = zellenCent(z);
      if (art === "entlastung") { if (cent !== 0) entlastung = true; return; }
      // Nur ein Betrag ist eine Gebühr; „Ja“ oder „1“ kann auch die Übergabeart oder eine Anzahl sein.
      if (art === "abholung" && cent !== 0 && !/^(?:no|nein|n\/a|none|keine|false|-)$/i.test(z)) abholung = cent > 0 && (abholgebuehr[i] || GANZER_BETRAG.test(z.replace(WAEHRUNG, " ").trim())) ? "charged" : "mentioned";
      if (art !== "sonst" && art !== "abholung") { werte[i] = cent; if (cent === null && /\d/.test(z)) unklar = true; return; }
      if (GANZER_BETRAG.test(z.replace(WAEHRUNG, " ").trim())) { werte[i] = cent; return; }
      const rein = bereinigt(z);
      if (cent !== null || [...rein.matchAll(BETRAG)].some((m) => centVon(m[0]) > 0)) unklar = true;   // „20“ ohne Einheit, Betrag im Text
      if (art === "sonst" && !JA_NEIN.test(z)) text.push(z);
    });
    const cent = unklar || fremderKopf ? null : nettoDerZeile(werte, arten, gewaehlt, nettospalten.length > 0 && gewaehlt < 0);
    return {
      zeile: zellen.filter((z) => z.trim()).join(" ; "), spalten: zellen.map((z, i) => [arten[i] === "neben" || arten[i] === "einzelpreis" ? null : zellenCent(z), arten[i]]), inhalt: text.join(" ; "), auftraege: auftraegeIn(zellen.join("  ")), cent, entlastung,
      waehrungstext: `${kopf.filter((_, i) => arten[i] !== "neben").join(" ")} ${zellen.join(" ")}`,
      belastet: unklar || werte.some((c, i) => c > 0 && arten[i] !== "einzelpreis"),
      abholung: abholung ?? abholungIn(`${text.join(" ; ")} ; ${cent === null ? "" : alsText(cent)}`),
    };
  });
}

// ── Rechnung ───────────────────────────────────────────────────────────────────────────────────────────────────────────

const betraegeIn = (rein) => [...rein.matchAll(BETRAG)].map((m) => centVon(m[0]));
const nenntBetrag = (zeile) => betraegeIn(bereinigt(zeile.slice(0, MAX_ZEILE))).some((c) => c > 0)
  || [...zeile.slice(0, MAX_ZEILE).matchAll(BETRAG_MIT_ZEICHEN)].some((m) => /[1-9]/.test(m[1] || m[2]));

/**
 * Die Summen der Rechnung in Cent, für die Kontrollsumme: `all` alle, `tax` ausgewiesene Steuer, `net` und `gross` so bezeichnete
 * Beträge. `taxMentioned`: Irgendwo in der Rechnung steht eine Steuer oder „brutto“. Vermutet wird nichts.
 */
function summensammler(zeilen, steuerImKopf) {
  const s = { all: new Set(), tax: new Set(), net: new Set(), gross: new Set() };
  const taxMentioned = zeilen.some((z) => STEUERWORT.test(z));
  let steuerOhneBetrag = false;
  return {
    /** „MwSt 19 %“ allein in einer Zeile: Der Betrag folgt ohne Beschriftung. */
    ohneBetrag(zeile) { if (SUMMENZEILE.test(zeile.trim().replace(/^\d{1,2}(?:[.,]\d{1,2})? ?%\s*/, "")) && STEUERANGABE.test(zeile.replace(OHNE_STEUER, " "))) steuerOhneBetrag = true; },
    zeile(zeile, spalten, nurZahlen) {
      const betraege = spalten.map(([c]) => c), mitNull = betraege.length > 1 && betraege.includes(0);
      const steuerlich = STEUERANGABE.test(zeile.replace(OHNE_STEUER, " "));
      for (const [c, art] of spalten) {
        if (!(c > 0)) continue;
        s.all.add(c);
        if (art === "steuer" || (steuerlich && !mitNull) || (nurZahlen && steuerOhneBetrag)) s.tax.add(c);
        if (art === "brutto" || KEIN_NETTO.test(zeile)) s.gross.add(c);
        if (art === "netto" || (NETTOKOPF.test(zeile) && !ZAHLUNGSZIEL.test(zeile) && new Set(betraege.filter((b) => b > 0)).size === 1)) s.net.add(c);
      }
      // „Summe  51,45  9,78  61,23“ unter einem Kopf mit einer Steuerspalte
      if (steuerImKopf && !mitNull) for (let i = 2; i < Math.min(betraege.length, 12); i += 1) if (betraege[i - 1] > 0 && betraege[i - 2] + betraege[i - 1] === betraege[i]) s.tax.add(betraege[i - 1]);
    },
    ergebnis: () => ({ all: [...s.all], tax: [...s.tax], net: [...s.net], gross: [...s.gross], taxMentioned }),
  };
}

function positionen(text, waehrung) {
  const zeilen = text.split(/\r?\n/).filter((z) => z.trim() !== "");
  const erste = zeilen.findIndex((z) => auftraegeIn(z).length > 0);
  if (erste < 0) return { funde: [], lose: [], summen: summensammler([], false).ergebnis(), gutschriftbeleg: false };
  const t = tabelle(zeilen, erste);
  const vorspann = zeilen.slice(0, t ? t.ab : erste);
  const gutschriftbeleg = vorspann.some((z) => GUTSCHRIFTWORT.test(z));
  const keinNetto = !t && vorspann.some((z) => KEIN_NETTO.test(z)) && !vorspann.some((z) => NETTOKOPF.test(z));
  const alsZeile = (roh) => {
    const zeile = roh.replace(/(^|\D),(?=\d)/g, "$1  ");   // „UPS Standard,20.00“: ein Trennzeichen, kein Dezimalkomma
    const auftraege = auftraegeIn(zeile), unklar = auftraege.length !== 1 || (keinNetto && betraegeIn(bereinigt(zeile.slice(0, MAX_ZEILE))).length < 3);
    return { zeile, inhalt: zeile, auftraege, entlastung: false, waehrungstext: zeile, cent: unklar ? null : netCentsOfLine(zeile), belastet: false, abholung: abholungIn(zeile) };
  };
  const quelle = t ? [...vorspann.map(alsZeile), ...tabellenzeilen(t)] : zeilen.map(alsZeile);
  const funde = [], lose = [];
  const summen = summensammler(zeilen, vorspann.some((z) => STEUERANGABE.test(z) && z.trim().split(/\s{2,}|\t/).length > 2));
  let abschnitt = gutschriftbeleg, begonnen = false;
  for (const q of quelle) {
    begonnen = begonnen || q.auftraege.length > 0;
    const rein = bereinigt(q.zeile.slice(0, MAX_ZEILE));
    if (q.auftraege.length === 0) {
      if (!q.belastet && !nenntBetrag(q.zeile)) {   // Überschrift eines Abschnitts
        if (begonnen && GUTSCHRIFTWORT.test(q.zeile)) abschnitt = true;
        if (begonnen) summen.ohneBetrag(q.zeile);
        continue;
      }
      // Ein Betrag ohne Auftrag wird genannt, nie zugeschlagen. Nur reine Summen, Steuer, Zahlungs- und Wertangaben fallen weg.
      const anfang = rein.replace(/^[^a-zäöüß]+/i, ""), summe = SUMMENZEILE.test(anfang);
      const zahlung = ZAHLUNGSZEILE.test(anfang) && !KOSTENWORT.test(anfang);
      const zellen = (q.spalten ?? []).filter(([c]) => c !== null), betraege = zellen.length > 0 ? zellen : betraegeIn(rein).map((c) => [c, null]);
      if ((zahlung && !KEINE_SUMME.test(anfang)) || summe || anfang === "") summen.zeile(q.zeile, betraege, anfang === "");
      if (!zahlung && !(summe && !/[a-zäöüß]{2}/i.test(anfang.replace(SUMMENWORT, " "))) && !(WERTZEILE.test(anfang) && betraege.length < 2)) lose.push(kurz(q.zeile, 60));
      continue;
    }
    const entlastung = abschnitt || q.entlastung || GUTSCHRIFTWORT.test(q.zeile) || NACHLASS.test(q.inhalt) || MINUS.test(rein);
    const fremd = !INVOICE_CURRENCIES.includes(waehrung) || [...waehrungenIn(q.waehrungstext)].some((w) => w !== waehrung);
    const cent = entlastung || fremd || q.auftraege.length > 1 || WERTANGABE.test(q.inhalt) ? null : q.cent;
    const inhalt = q.inhalt.slice(0, MAX_ZEILE);
    const fund = { cent, entlastung, quelle: kurz(q.zeile, 90), leer: !/\d/.test(rein), nurZahl: !t && !/[a-zäöüß]{2}/i.test(rein),
      summe: betraegeIn(rein).length < 3 && (SUMME.test(inhalt) || STEUER_ODER_BRUTTO.test(bereinigt(inhalt).replace(NETTOZUSATZ, " "))),
      abholung: entlastung || cent === 0 ? null : q.abholung };
    for (const orderReference of q.auftraege) funde.push({ orderReference, ...fund });
  }
  return { funde, lose, summen: summen.ergebnis(), gutschriftbeleg };
}

/** Mehrere Positionen eines Auftrags → ein Betrag oder der Grund, warum er leer bleibt. */
function zusammengefasst(alle) {
  const funde = alle.some((f) => !f.leer) ? alle.filter((f) => !f.leer) : alle;   // eine bloße Nennung ist keine Position
  const leer = (note) => ({ amount: "", note });
  const cent = funde.map((f) => f.cent);
  if (funde.some((f) => f.entlastung)) return leer(ROW_NOTE.CREDIT);
  if (funde.some((f) => f.summe)) return leer(ROW_NOTE.SUBTOTAL);
  if (cent.includes(null)) return leer(ROW_NOTE.UNCLEAR);
  if (funde.length === 1) return { amount: alsText(cent[0]), note: null };
  const betraege = cent.filter((c) => c > 0), summe = summeVon(betraege);
  if (new Set(betraege).size < betraege.length) return leer(ROW_NOTE.REPEATED);
  if (betraege.length > 1 && (new Set(funde.map((f) => f.nurZahl)).size > 1
    || betraege.some((c) => c * 2 === summe || steuerPasst(summe - c, c) || Math.abs(c - (summe - c) * 1.19) <= 1.5))) return leer(ROW_NOTE.SUBTOTAL);
  return { amount: alsText(summe), note: betraege.length > 1 ? ROW_NOTE.SUM : null };
}

/** Die Rechnungsnummer: genau eine beschriftete, sonst genau eine in der Form des Anbieters, sonst leer. */
function rechnungsnummer(text) {
  const zeilen = text.split(/\r?\n/).filter((z) => z.trim() !== "").map((z) => z.slice(0, MAX_ZEILE));
  const beschriftet = new Set(), bezug = new Set();
  zeilen.forEach((zeile, i) => {
    for (const m of zeile.matchAll(NUMMER)) {
      const folgt = zeile.slice(m.index + m[0].length);
      const allein = !m[1] && zeile.trim() === m[0].trim() && NUMMER_ALLEIN.test((zeilen[i + 1] || "").trim()) ? zeilen[i + 1].trim() : null;
      const nummer = (m[1] || allein || "").toUpperCase().replace(/[.-]+$/, "");
      if (!/\d/.test(nummer) || NUR_AUFTRAG.test(nummer) || DATUM.test(nummer)) continue;
      if (NUMMER_ZU.test(zeile.slice(0, m.index))) bezug.add(nummer); else beschriftet.add(m[1] && NUMMER_WEITER.test(folgt) ? "" : nummer);
    }
  });
  const form = new Set([...text.matchAll(RECHNUNGSFORM)].map((m) => m[0].toUpperCase()).filter((n) => !bezug.has(n)));
  if (beschriftet.size === 0) return form.size === 1 ? [...form][0] : "";
  const [nummer] = beschriftet;
  return beschriftet.size === 1 && !(form.has(nummer) && form.size > 1) ? nummer : "";
}

/**
 * @returns {{invoiceNumber: string, currency: string, mixedCurrency: boolean, creditDocument: boolean, loose: string[], totals: {all: number[], tax: number[], net: number[], gross: number[], taxMentioned: boolean},
 *   rows: Array<{orderReference, amount, collectionCharged, note, collectionNote, source: string[]}>}}
 *   `loose`: Beträge ohne Auftragsnummer · `source`: die gelesenen Zeilen dieses Auftrags · `totals`: die Summen
 *   der Rechnung in Cent (siehe summensammler)
 * @throws {RangeError} bei einem Text, der zu lang für eine Rechnung ist
 */
export function readProviderInvoiceText(eingabe) {
  if (String(eingabe ?? "").length > MAX_TEXT) throw new RangeError("provider_invoice_text_too_long");
  // Geschützte und schmale Leerzeichen, jedes Minuszeichen als „-“; „§“ ist der eigene Platzhalter.
  const text = String(eingabe ?? "").replace(/[\u00a0\u2007\u2009\u202f]/g, " ").replace(/[\u2010-\u2015\u2212\ufe63\uff0d]/g, "-").replace(/§/g, "#");
  const waehrungen = waehrungenIn(text);
  const fremd = [...waehrungen].filter((w) => w !== "EUR");
  const waehrung = waehrungen.has("EUR") || fremd.length === 0 ? "EUR" : fremd[0];

  const { funde, lose, summen, gutschriftbeleg } = positionen(text, waehrung);
  const jeAuftrag = new Map();
  for (const f of funde) {
    if (!jeAuftrag.has(f.orderReference)) jeAuftrag.set(f.orderReference, []);
    jeAuftrag.get(f.orderReference).push(f);
  }
  const rows = [...jeAuftrag].map(([orderReference, alle]) => {
    const collectionCharged = alle.some((f) => f.abholung === "charged");
    return { orderReference, ...zusammengefasst(alle), collectionCharged,
      collectionNote: !collectionCharged && alle.some((f) => f.abholung === "mentioned") ? ROW_NOTE.COLLECTION : null, source: alle.map((f) => f.quelle) };
  });
  const bekannt = INVOICE_CURRENCIES.includes(waehrung);
  return { invoiceNumber: rechnungsnummer(text), currency: bekannt ? waehrung : "EUR",
    mixedCurrency: fremd.length > 0 && (waehrungen.has("EUR") || fremd.length > 1 || !bekannt), creditDocument: gutschriftbeleg, loose: lose, totals: summen, rows };
}
