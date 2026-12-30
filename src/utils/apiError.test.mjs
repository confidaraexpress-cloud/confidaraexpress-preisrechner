// Fehlernormalisierung + Preisrechner-Feldvalidierung.
//
// Deckt die Fälle ab, an denen bisher eine konkrete Ursache verloren ging und
// als „Fehler bei Preisberechnung" beim Kunden ankam.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  customerText, normalizeApiError, normalizeThrownError, mapServerField, summaryMessage,
  ERROR_TYPE, GENERIC_FALLBACK,
} from "./apiError.mjs";
import {
  getCalculatorErrors, firstErrorField, postalCodeTexts, countryName,
  CALCULATOR_FIELD_MAP, CALCULATOR_FIELD_ORDER, CITY_MAX_LENGTH,
} from "./calculatorValidation.mjs";
import { describePostalFormat } from "./postalCode.mjs";

const basisForm = {
  from_country: "DE", from_zip: "70173", from_city: "Stuttgart",
  to_country: "DE", to_zip: "10115", to_city: "Berlin",
  // Maße sind seit dem Paket „verpflichtende Paketmaße" Pflicht — die
  // Basisform ist deshalb vollständig, damit jeder Test nur den EINEN Fehler
  // prüft, den er meint. Zuvor standen hier leere Maße, weil das Backend sie
  // still durch 30/20/15 ersetzte.
  packageCount: "1", weight: "2", length: "30", width: "20", height: "15",
};
const mit = (over) => ({ ...basisForm, ...over });

// ══════════ Der gemeldete Fall ══════════

test("1 — DE + vierstellige PLZ „4444“ wird clientseitig erkannt und erklärt", () => {
  const { fieldErrors, banner } = getCalculatorErrors(mit({ to_zip: "4444" }));
  assert.equal(firstErrorField(fieldErrors), "to_zip", "der Fehler muss am Ziel-PLZ-Feld hängen");
  // Genau die drei geforderten Bestandteile: Wert, Land, Korrekturanweisung.
  assert.equal(banner.title, "Postleitzahl prüfen");
  assert.match(banner.message, /4444/, "der eingegebene Wert muss zitiert werden");
  assert.match(banner.message, /Deutschland/, "das Land muss benannt werden");
  assert.match(banner.message, /fünfstellige/, "die erwartete Länge muss genannt werden");
  assert.equal(fieldErrors.to_zip, "Bitte geben Sie eine fünfstellige deutsche Postleitzahl ein.");
});

test("2 — die ungültige PLZ wird gar nicht erst gesendet (Vorprüfung greift)", () => {
  const { fieldErrors } = getCalculatorErrors(mit({ to_zip: "4444" }));
  assert.ok(Object.keys(fieldErrors).length > 0,
    "die Vorprüfung muss anschlagen — sonst geht die Eingabe unnötig ans Backend");
});

test("3 — fünfstellige DE-PLZ ist gültig", () => {
  const { fieldErrors, banner } = getCalculatorErrors(mit({ to_zip: "10115" }));
  assert.deepEqual(fieldErrors, {});
  assert.equal(banner, null);
});

test("4 — Buchstaben in einer DE-PLZ werden abgelehnt", () => {
  const { fieldErrors } = getCalculatorErrors(mit({ to_zip: "1011A" }));
  assert.ok(fieldErrors.to_zip, "Buchstaben dürfen nicht durchgehen");
});

test("5 — leere Herkunfts- und Ziel-PLZ werden je eigenständig gemeldet", () => {
  const leerZiel = getCalculatorErrors(mit({ to_zip: "" }));
  assert.ok(leerZiel.fieldErrors.to_zip);
  assert.equal(leerZiel.banner.title, "Postleitzahl fehlt");

  const leerHerkunft = getCalculatorErrors(mit({ from_zip: "" }));
  assert.ok(leerHerkunft.fieldErrors.from_zip);
  assert.ok(!leerHerkunft.fieldErrors.to_zip, "der Fehler darf nicht am falschen Feld hängen");
});

// ══════════ Keine pauschale Fünfstelligkeit ══════════

test("6 — andere Länder behalten ihr eigenes Format", () => {
  // AT/CH = vier Ziffern: „4444" ist dort GÜLTIG und darf nicht abgelehnt werden.
  for (const cc of ["AT", "CH"]) {
    const r = getCalculatorErrors(mit({ to_country: cc, to_zip: "4444" }));
    assert.equal(r.fieldErrors.to_zip, undefined, `${cc}: vierstellige PLZ muss gültig sein`);
  }
  // NL braucht „1234 AB" — vier Ziffern allein reichen nicht.
  const nl = getCalculatorErrors(mit({ to_country: "NL", to_zip: "4444" }));
  assert.ok(nl.fieldErrors.to_zip, "NL: reine Ziffern sind kein gültiges NL-Format");
  assert.match(nl.fieldErrors.to_zip, /1234 AB/, "ohne ableitbare Wortform muss das Beispiel genannt werden");
});

test("7 — die Formatbeschreibung wird NUR abgeleitet, nie erfunden", () => {
  assert.equal(describePostalFormat("DE"), "fünfstellige");
  assert.equal(describePostalFormat("AT"), "vierstellige");
  // Zusammengesetzte Muster ergeben keine Wortform → null (Beispiel greift).
  for (const cc of ["NL", "GB", "US", "PL", "FR"]) {
    assert.equal(describePostalFormat(cc), null, `${cc} darf keine erfundene Wortform bekommen`);
  }
});

// ══════════ Paketdaten ══════════

test("8 — fehlendes Gewicht, Gewicht 0 und negative Maße werden je konkret gemeldet", () => {
  const fehlt = getCalculatorErrors(mit({ weight: "" }));
  assert.equal(fehlt.fieldErrors.weight, "Bitte geben Sie das Gewicht des Pakets ein.");

  const null_ = getCalculatorErrors(mit({ weight: "0" }));
  assert.match(null_.fieldErrors.weight, /größer als 0/);

  const negativ = getCalculatorErrors(mit({ length: "-5", width: "20", height: "15" }));
  assert.match(negativ.fieldErrors.length, /größer als 0/);
});

test("9 — fehlende Maße werden erkannt, auch wenn ALLE drei leer sind", () => {
  const teilweise = getCalculatorErrors(mit({ length: "30", width: "", height: "" }));
  assert.ok(teilweise.fieldErrors.width && teilweise.fieldErrors.height,
    "die fehlenden Maße müssen markiert werden");
  assert.equal(teilweise.banner.title, "Maße fehlen");

  // UMGEKEHRT gegenüber dem Vorzustand: „alle drei leer" war erlaubt, und das
  // Backend rechnete dann mit 30 × 20 × 15 cm weiter. Der Kunde bekam einen
  // Preis für ein Paket, das er nie beschrieben hat — genau das ist behoben.
  const alleLeer = getCalculatorErrors(mit({ length: "", width: "", height: "" }));
  for (const feld of ["length", "width", "height"])
    assert.ok(alleLeer.fieldErrors[feld], `${feld} wird nicht als fehlend erkannt`);
  assert.equal(alleLeer.banner.title, "Maße fehlen");
});

test("10 — mehrere Fehler: das oberste Feld wird angesprungen, Anzahl wird genannt", () => {
  const r = getCalculatorErrors(mit({ to_zip: "4444", weight: "" }));
  assert.equal(firstErrorField(r.fieldErrors), "to_zip", "PLZ steht im Formular über dem Gewicht");
  assert.equal(summaryMessage(Object.keys(r.fieldErrors).length), "Bitte korrigieren Sie die 2 markierten Angaben.");
  assert.equal(summaryMessage(1), "Bitte prüfen Sie die markierte Angabe.");
});

// ══════════ API-Antworten ══════════

test("11 — der PLZ-422 des Backends wird vollständig ausgewertet (der eigentliche Defekt)", () => {
  // Genau diese Antwortform fiel bisher auf „Fehler bei Preisberechnung" zurück,
  // weil der Client nur `d.error` las — die Antwort trägt aber `message`.
  const n = normalizeApiError({
    status: 422,
    body: { code: "INVALID_POSTAL_CODE_FORMAT", field: "recipient.postalCode",
            countryCode: "DE", message: "Die Postleitzahl entspricht nicht dem Format des ausgewählten Landes.", example: "26133" },
    fieldMap: CALCULATOR_FIELD_MAP,
  });
  assert.equal(n.code, "INVALID_POSTAL_CODE_FORMAT");
  assert.equal(n.type, ERROR_TYPE.VALIDATION);
  assert.equal(n.title, "Postleitzahl prüfen");
  assert.equal(n.field, "to_zip", "das Backend-Feld muss auf das Formularfeld gemappt werden");
  assert.notEqual(n.message, GENERIC_FALLBACK.message, "die konkrete Meldung darf nicht verloren gehen");
  assert.equal(n.retryable, false);
});

test("12 — alte Antwortform ohne code/field bleibt verwertbar", () => {
  const n = normalizeApiError({ status: 400, body: { error: "weight: Pflichtfeld, muss eine positive Zahl sein (0.1–1000 kg)" } });
  assert.equal(n.type, ERROR_TYPE.VALIDATION, "eine 400 ist kein Systemfehler");
  assert.match(n.message, /weight/, "der Servertext bleibt erhalten, wenn es nichts Besseres gibt");
  assert.equal(n.field, null, "ohne field darf kein Feld erfunden werden");
});

test("13 — neue Validierungscodes tragen Feld UND kundentaugliche Korrektur", () => {
  const n = normalizeApiError({
    status: 400, body: { error: "weight: Pflichtfeld…", code: "WEIGHT_INVALID", field: "weight" },
    fieldMap: CALCULATOR_FIELD_MAP,
  });
  assert.equal(n.field, "weight");
  assert.match(n.message, /größer als 0 kg/);
  // Der entwicklergerichtete Servertext erreicht den Kunden NICHT.
  assert.ok(!/Pflichtfeld…/.test(n.message), "der technische Servertext darf nicht angezeigt werden");
});

test("14 — „keine Angebote“ ist ein Geschäftsfall, kein technischer Fehler", () => {
  const n = normalizeApiError({ status: 422, body: { error: "Keine Preise gefunden", code: "NO_RATES_FOUND" } });
  assert.equal(n.type, ERROR_TYPE.BUSINESS);
  assert.match(n.message, /Versandroute, Versanddatum und Paketdaten/);
  assert.equal(n.retryable, false, "ein erneuter Klick mit denselben Daten hilft nicht");
});

test("15 — abgelaufene Sitzung, Rate-Limit, Konflikt und 5xx werden unterschieden", () => {
  assert.equal(normalizeApiError({ status: 401, body: {} }).type, ERROR_TYPE.AUTH);
  assert.match(normalizeApiError({ status: 401, body: {} }).message, /erneut an/);
  assert.equal(normalizeApiError({ status: 429, body: {} }).type, ERROR_TYPE.RATE_LIMIT);
  assert.equal(normalizeApiError({ status: 409, body: {} }).type, ERROR_TYPE.BUSINESS);
  assert.equal(normalizeApiError({ status: 500, body: {} }).type, ERROR_TYPE.TECHNICAL);
  assert.equal(normalizeApiError({ status: 503, body: {} }).type, ERROR_TYPE.TECHNICAL);
  assert.equal(normalizeApiError({ status: 504, body: {} }).code, "TIMEOUT");
  // Ein technischer Fehler ist wiederholbar, ein Eingabefehler nicht.
  assert.equal(normalizeApiError({ status: 500, body: {} }).retryable, true);
});

test("16 — 5xx zeigt niemals den rohen Servertext", () => {
  const n = normalizeApiError({ status: 500, body: { error: "ER_DUP_ENTRY: Duplicate key 'shipments.PRIMARY'" } });
  assert.ok(!/ER_DUP_ENTRY|PRIMARY/.test(n.message), "Datenbankinterna dürfen den Kunden nie erreichen");
});

test("17 — Netzwerkabbruch und Zeitüberschreitung sind unterscheidbar", () => {
  const netz = normalizeThrownError(new TypeError("Failed to fetch"));
  assert.equal(netz.type, ERROR_TYPE.NETWORK);
  assert.match(netz.message, /Internetverbindung/);
  assert.ok(!/Failed to fetch/.test(netz.message), "der rohe Technikertext darf nicht angezeigt werden");

  const abbruch = normalizeThrownError(Object.assign(new Error("x"), { name: "AbortError" }));
  assert.equal(abbruch.code, "ABORTED");

  const timeout = normalizeThrownError(Object.assign(new Error("x"), { name: "TimeoutError" }));
  assert.equal(timeout.code, "TIMEOUT");
});

test("18 — unbekannter Code/Status fällt auf den sicheren Text zurück", () => {
  const n = normalizeApiError({ status: 418, body: { code: "VOELLIG_NEU" } });
  assert.equal(n.code, "UNKNOWN_ERROR");
  assert.match(n.message, /Support/, "der Auffangtext nennt den Support");
  assert.equal(normalizeApiError({}).code, "UNKNOWN_ERROR", "leere Eingabe darf nicht werfen");
  assert.equal(normalizeApiError({ status: 500, body: null }).type, ERROR_TYPE.TECHNICAL);
});

test("19 — Feldzuordnung: bekannter Pfad, Kurzform, unbekanntes Feld", () => {
  assert.equal(mapServerField("recipient.postalCode", CALCULATOR_FIELD_MAP), "to_zip");
  assert.equal(mapServerField("weight", CALCULATOR_FIELD_MAP), "weight");
  assert.equal(mapServerField("voellig.unbekannt", CALCULATOR_FIELD_MAP), null,
    "ein unbekanntes Feld darf NICHT geraten werden — sonst klebt der Fehler am falschen Eingabefeld");
  assert.equal(mapServerField(undefined, CALCULATOR_FIELD_MAP), null);
});

test("20 — Ländername und PLZ-Texte sind robust gegen unbekannte Codes", () => {
  assert.equal(countryName("DE"), "Deutschland");
  assert.equal(countryName("XX"), "XX", "unbekannter Code darf nicht werfen");
  assert.equal(postalCodeTexts("DE", "10115", "Ziel-Postleitzahl"), null, "gültige PLZ ergibt keinen Text");
});

// ══════════ Ort ist Pflicht (Preisrechner) ══════════
//
// Der Server ersetzte einen fehlenden Ort bisher still durch die Hauptstadt des
// Landes (COUNTRY_DEFAULTS). Der Kunde bekam damit einen Tarif für „Berlin",
// ohne das je gesagt zu haben — dieselbe Klasse stiller Ersatzwerte wie zuvor
// bei den Paketmaßen. Diese Prüfungen halten fest, dass es diesen Weg nicht
// mehr gibt und dass der Client den Ort NICHT aus der PLZ ableitet.

test("21 — beide Orte fehlen: je ein Feldfehler, kein geratener Ort", () => {
  const { fieldErrors, banner } = getCalculatorErrors(mit({ from_city: "", to_city: "" }));
  assert.equal(fieldErrors.from_city, "Bitte geben Sie den Ort ein.");
  assert.equal(fieldErrors.to_city, "Bitte geben Sie den Ort ein.");
  assert.equal(banner.title, "Ort fehlt");
  // Das Banner nennt die betroffene Seite — nicht bloß „Ort fehlt".
  assert.match(banner.message, /Herkunft/);
  // Nirgends darf eine Hauptstadt als Ersatz auftauchen.
  assert.doesNotMatch(JSON.stringify({ fieldErrors, banner }), /Berlin|Wien|Paris/);
});

test("22 — reine Leerzeichen sind kein Ort", () => {
  const { fieldErrors } = getCalculatorErrors(mit({ from_city: "   " }));
  assert.equal(fieldErrors.from_city, "Bitte geben Sie den Ort ein.",
    "ein Feld voller Leerzeichen darf nicht als ausgefüllt gelten");
  assert.equal(fieldErrors.to_city, undefined, "die andere Seite bleibt unberührt");
});

test("23 — ein zu langer Ort wird als Längenfehler gemeldet, nicht als fehlend", () => {
  const zuLang = "x".repeat(CITY_MAX_LENGTH + 1);
  const { fieldErrors, banner } = getCalculatorErrors(mit({ to_city: zuLang }));
  assert.equal(fieldErrors.to_city, `Höchstens ${CITY_MAX_LENGTH} Zeichen.`);
  assert.equal(banner.title, "Ort prüfen");
  // Genau an der Grenze ist der Wert gültig.
  assert.equal(getCalculatorErrors(mit({ to_city: "x".repeat(CITY_MAX_LENGTH) })).fieldErrors.to_city, undefined);
});

test("24 — der Ort steht in der Sprungreihenfolge direkt hinter SEINER PLZ", () => {
  // Zuerst das Versanddatum: Es steht im Kundenrechner über den Adressfeldern.
  assert.deepEqual(CALCULATOR_FIELD_ORDER.slice(0, 7),
    ["shippingDate", "from_country", "from_zip", "from_city", "to_country", "to_zip", "to_city"]);
  // Fehlt beides auf derselben Seite, wird die PLZ angesprungen — sie steht darüber.
  const r = getCalculatorErrors(mit({ from_zip: "", from_city: "" }));
  assert.equal(firstErrorField(r.fieldErrors), "from_zip");
  // Fehlt nur der Herkunftsort, gewinnt er gegen einen späteren Paketfehler.
  const r2 = getCalculatorErrors(mit({ from_city: "", weight: "" }));
  assert.equal(firstErrorField(r2.fieldErrors), "from_city");
});

test("25 — ein Serverfehler am Ort landet AM Ortsfeld", () => {
  assert.equal(mapServerField("sender.city", CALCULATOR_FIELD_MAP), "from_city");
  assert.equal(mapServerField("recipient.city", CALCULATOR_FIELD_MAP), "to_city");
  assert.equal(mapServerField("from_city", CALCULATOR_FIELD_MAP), "from_city");
  assert.equal(mapServerField("to_city", CALCULATOR_FIELD_MAP), "to_city");
});

test("27 — Auftrag 2 / P5: QUOTE_SOURCES_UNAVAILABLE ist eine technische, wiederholbare Störung — kein „Keine Angebote“", () => {
  const n = normalizeApiError({ status: 503, body: { error: "…", code: "QUOTE_SOURCES_UNAVAILABLE", sourceCoverage: "partial" } });
  assert.equal(n.type, ERROR_TYPE.TECHNICAL);
  assert.equal(n.retryable, true);
  assert.equal(n.title, "Angebote derzeit nicht abrufbar");
  assert.match(n.message, /erneut/);
  assert.doesNotMatch(`${n.title} ${n.message}`, /jumingo|transglobal|anbieter/i);
});

test("26 — ein fehlendes Land verdrängt die Ortsmeldung derselben Seite nicht doppelt", () => {
  // Ohne Land bricht die Seite nach der Landmeldung ab (unveränderte Regel) —
  // es entsteht KEIN zusätzlicher Ortsfehler, der zwei Ursachen behaupten würde.
  const { fieldErrors } = getCalculatorErrors(mit({ from_country: "", from_city: "" }));
  assert.equal(fieldErrors.from_country, "Bitte wählen Sie ein Land aus.");
  assert.equal(fieldErrors.from_city, undefined);
});

test("28 — Paket C: eine gesperrte Route nennt das erkannte Gebiet und die Seite — keine Begründung, kein Anbieter", () => {
  const kanaren = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "special_territory", field: "recipient",
    territory: "Kanarische Inseln", error: "Dieses Versandziel wird derzeit von ConfidaraExpress nicht unterstützt." } });
  assert.equal(kanaren.title, "Versandziel nicht verfügbar");
  assert.equal(kanaren.message, "Die Empfängeradresse liegt in einem Gebiet, das ConfidaraExpress derzeit nicht bedient: Kanarische Inseln. Bitte prüfen Sie Land und Postleitzahl.");
  assert.equal(kanaren.type, ERROR_TYPE.BUSINESS);
  assert.equal(kanaren.retryable, false);
  assert.doesNotMatch(kanaren.message, /zoll|drittland|jumingo|transglobal/i);
  // Mit der Feldzuordnung des Formulars steht ein kurzer Satz am Feld der genannten Seite: PLZ, beim Land das Land.
  const amFeld = (body, fieldMap) => { const n = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", ...body }, fieldMap }); return [n.field, n.fieldMessage]; };
  const NEU = { to_zip: "r_zip", from_zip: "s_zip", to_country: "r_country", from_country: "s_country" };
  const gebiet = { reason: "special_territory", field: "recipient", territory: "Kanarische Inseln" };
  assert.deepEqual(amFeld(gebiet, NEU), ["r_zip", "Kanarische Inseln: Versand derzeit nicht möglich."]);
  assert.deepEqual(amFeld(gebiet, CALCULATOR_FIELD_MAP), ["to_zip", "Kanarische Inseln: Versand derzeit nicht möglich."]);
  assert.deepEqual(amFeld({ ...gebiet, territory: "<b>x</b>" }, NEU), ["r_zip", "Für dieses Gebiet ist derzeit kein Versand möglich."]);
  assert.deepEqual(amFeld({ reason: "country_not_supported", field: "recipient" }, NEU), ["r_country", "Für dieses Land ist derzeit kein Versand möglich."]);
  assert.deepEqual(amFeld({ reason: "origin_not_supported", field: "sender" }, NEU), ["s_country", "Versand ist derzeit nur ab Deutschland möglich."]);
  assert.deepEqual(amFeld(gebiet, null), [null, null], "ohne Formular kein Feld");
  assert.deepEqual(amFeld({ reason: "special_territory" }, NEU), [null, null], "ohne Seite kein Feld");
  const absender = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "special_territory", field: "sender", territory: "Helgoland" } });
  assert.match(absender.message, /^Die Absenderadresse liegt .*: Helgoland\./);
  const land = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "country_not_supported", field: "recipient", territory: null } });
  assert.match(land.message, /^Das Land der Empfängeradresse wird von ConfidaraExpress derzeit nicht bedient\./);
  assert.match(land.message, /Mitgliedstaaten der Europäischen Union/);
  const ursprung = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "origin_not_supported", field: "sender" } });
  assert.match(ursprung.message, /nur ab Deutschland/);
  const plz = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "missing_postal_code", field: "recipient" } });
  assert.match(plz.message, /Postleitzahl der Empfängeradresse/);
  // Ohne Grund (älterer Server): der neutrale Rückfall — und nie mehr der Rat, Versanddatum oder Paketdaten zu prüfen.
  const alt = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", error: "…" } });
  assert.equal(alt.message, "Für diese Versandroute sind derzeit keine Angebote verfügbar. Bitte prüfen Sie Land und Postleitzahl von Absender und Empfänger.");
  assert.doesNotMatch(alt.message, /Versanddatum|Paketdaten/);
});

test("29 — Paket C, Security-Review: Seite nur über eigene Schlüssel, Gebietsname nur in Ortsnamenform", () => {
  const konstruktor = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "special_territory", field: "constructor", territory: "Åland" } });
  assert.match(konstruktor.message, /^Die Adresse liegt .*: Åland\./);
  const lang = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "special_territory", field: "recipient", territory: "x".repeat(61) } });
  assert.equal(lang.message, "Die Empfängeradresse liegt in einem Gebiet, das ConfidaraExpress derzeit nicht bedient. Bitte prüfen Sie Land und Postleitzahl.");
  for (const fremd of ["<b>Kanaren</b>", "Kanaren\nBitte rufen Sie an", "http://example.test", { name: "x" }, ["Kanaren"], 42]) {
    const n = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "special_territory", field: "recipient", territory: fremd } });
    assert.doesNotMatch(n.message, /<b>|http|rufen|object|Kanaren/, JSON.stringify(fremd));
  }
  const ok = normalizeApiError({ status: 422, body: { code: "ROUTE_NOT_SUPPORTED", reason: "special_territory", field: "sender", territory: "Campione d'Italia" } });
  assert.match(ok.message, /: Campione d'Italia\./);
});

test("29 — Paket F: 409 CREDIT_LIMIT_EXCEEDED nennt Betrag, Spielraum und Rahmen aus der Antwort — Geschäftsfall, nicht wiederholbar, kein Anbieter", () => {
  const e = normalizeApiError({ status: 409, body: { code: "CREDIT_LIMIT_EXCEEDED", error: "SERVERTEXT",
    creditLimit: { limit: 2000, open: 1500, reserved: 300, available: 200, amount: 250.5, currency: "EUR" } } });
  const t = (s) => String(s).replace(/[  ]/g, " ");
  assert.equal(e.title, "Buchungsrahmen ausgeschöpft");
  assert.equal(t(e.message), "Diese Buchung (250,50 €) überschreitet Ihren verfügbaren Buchungsrahmen (200,00 € von 2.000,00 €). "
    + "Es wurde nichts beauftragt. Bitte begleichen Sie offene Rechnungen oder wenden Sie sich an uns, wenn Sie einen höheren Rahmen benötigen.");
  assert.equal(e.type, ERROR_TYPE.BUSINESS);
  assert.equal(e.retryable, false);
  assert.doesNotMatch(e.message, /SERVERTEXT|jumingo|transglobal/i);
  const alt = normalizeApiError({ status: 409, body: { code: "CREDIT_LIMIT_EXCEEDED", error: "SERVERTEXT" } });
  assert.match(alt.message, /^Diese Buchung überschreitet Ihren verfügbaren Buchungsrahmen\./);
  assert.doesNotMatch(alt.message, /SERVERTEXT/);
});

test("Mengenwahl: 409 ORDER_REMAINDER_CHANGED behält Code und Kundentext, kein allgemeiner Konflikt", () => {
  const satz = "Der Auftrag hat sich seit Ihrer Auswahl geändert. Bitte wählen Sie die Mengen erneut.";
  const e = normalizeApiError({ status: 409, body: { code: "ORDER_REMAINDER_CHANGED", error: satz, details: { orderItemId: "5" } } });
  assert.deepEqual([e.code, e.message, e.type, e.retryable], ["ORDER_REMAINDER_CHANGED", satz, ERROR_TYPE.BUSINESS, false]);
});

test("fehlende Ausstellerangaben: kein Hinweis auf das Kundenkonto, keine Feldnamen", () => {
  const koerper = (missingFields) => ({ error: "invoice_data_incomplete", message: "Rechnung kann nicht erstellt werden.", missingFields });
  for (const felder of [["issuer.registerNumber"], ["bank.iban"], ["recipient.city", "issuer.legalName"]]) {
    const text = customerText(koerper(felder));
    assert.match(text, /derzeit nicht möglich.*nichts bestellt.*Support/);
    assert.doesNotMatch(text, /Kontoeinstellungen|issuer|bank\./);
  }
  // Angaben des Kunden bleiben bei der Handlung im Konto.
  assert.match(customerText(koerper(["recipient.city"])), /Kontoeinstellungen/);
  assert.match(customerText(koerper(undefined)), /Kontoeinstellungen/);
});
