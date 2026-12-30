// Öffentlicher Preisrechner: Formular, Anfrage (15 Felder), Ordnung, Preiskennzeichnung, Kartentexte,
// Antwortzustände — dieselben Regeln wie der Kundenrechner, wo es um Tarife geht.
//
// Run: node --test src/utils/publicCalculatorView.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  HINT_TEXT, OUTCOME, OUTCOME_TEXT, PRICE_TEXT, PUBLIC_HANDOFF_URL, SORT_DEFAULT_NOTE, SORT_OPTIONS, SERVICE_FILTER_OPTIONS,
  SHIPPING_MODE_OPTIONS, availabilityFromPrepare, buildPublicQuoteRequest, carrierChoices, emptyPublicForm,
  filterOffersByCarrier, handoffUrl, localIsoDate, normalizeDecimalInput, offerCanContinue, offerDeliveryView,
  offerHints, offerPickupView, offerPriceView, offerUnavailableText, PUBLIC_NOT_DIRECT_TEXT, publicFormErrors, quoteOutcomeFromError,
  quoteInputKey, quoteOutcomeFromResponse, requestKey, requestSummary, resultAnnouncement, shippingDateAllowed, shippingDateLabel, shortDay, sortPublicOffers,
} from "./publicCalculatorView.mjs";
import { getCalculatorErrors } from "./calculatorValidation.mjs";
import { RESIDENTIAL_TEXT } from "./residentialPriceInputs.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(__dirname, "..", rel), "utf8");
const ohneKommentare = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/^\s*\/\/.*$/gm, "");

const TOKEN = "h1." + "Q".repeat(60);
// Intl setzt zwischen Betrag und Währung ein geschütztes Leerzeichen.
const NBSP = String.fromCharCode(160);
const FORM = {
  from_country: "DE", from_zip: "70173", from_city: " Stuttgart ",
  to_country: "AT", to_zip: "1010", to_city: "Wien",
  packageCount: "2", weight: "2,5", length: "30", width: "20", height: "10",
};

test("(1) Prüfung: dieselbe Funktion wie der Kundenrechner — Dezimalkomma wird zur Zahl", () => {
  const leer = publicFormErrors(emptyPublicForm());
  assert.deepEqual(leer.fieldErrors, getCalculatorErrors(emptyPublicForm()).fieldErrors);
  assert.equal(leer.firstField, "from_zip");
  assert.deepEqual(publicFormErrors(FORM).fieldErrors, {}, "2,5 kg ist gültig");
  assert.equal(normalizeDecimalInput("2,5"), "2.5");
  assert.equal(normalizeDecimalInput(" 12 "), "12");
  assert.equal(normalizeDecimalInput("1.000,5"), "1.000,5", "Tausenderpunkte werden nicht umgedeutet");
  assert.ok(publicFormErrors({ ...FORM, weight: "abc" }).fieldErrors.weight);
});

test("(2) Anfrage: genau die 15 Felder des Kundenrechners, Zahlen als Zahlen, Carrierauswahl leer", () => {
  const body = buildPublicQuoteRequest(FORM, { serviceFilter: "pickup", shippingModeFilter: "express", shippingDate: "2026-10-21" });
  assert.deepEqual(Object.keys(body).sort(), [
    "from_city", "from_country", "from_zip", "height", "length", "packageCount", "publicCarrierIds",
    "serviceFilter", "shippingDate", "shippingModeFilter", "to_city", "to_country", "to_zip", "weight", "width",
  ]);
  assert.equal(body.from_city, "Stuttgart");
  assert.equal(body.weight, 2.5);
  assert.equal(body.packageCount, 2);
  assert.deepEqual(body.publicCarrierIds, []);
  assert.equal(buildPublicQuoteRequest(FORM, { serviceFilter: "irgendwas" }).serviceFilter, "all");
  assert.equal(requestKey(body), requestKey(buildPublicQuoteRequest({ ...FORM }, {
    serviceFilter: "pickup", shippingModeFilter: "express", shippingDate: "2026-10-21",
  })), "gleiche Eingabe, gleicher Schlüssel — kein zweiter Request");
});

test("(3) Optionen: dieselben Kennungen wie der Kundenrechner, ohne wertende Texte", () => {
  assert.deepEqual(SERVICE_FILTER_OPTIONS.map((o) => o.id), ["all", "pickup", "dropoff", "pickup_today"]);
  // Gesamtauftrag F (2026-10-24): ohne „Economy" — Economy-Produkte erscheinen unter „Alle Versandarten".
  assert.deepEqual(SHIPPING_MODE_OPTIONS.map((o) => o.id), ["all", "standard", "express"]);
  assert.deepEqual(SORT_OPTIONS.map((o) => o.id), ["recommended", "cheapest", "priciest", "fastest"]);
  // Die Standardreihenfolge erklärt sich in einem Satz und wertet nicht.
  assert.match(SORT_DEFAULT_NOTE, /^Die Standardreihenfolge /);
  assert.match(SORT_DEFAULT_NOTE, /keine Empfehlung\.$/);
  assert.ok(SORT_DEFAULT_NOTE.length <= 100, "der Hinweis ist kein kurzer Satz");
  const texte = JSON.stringify([SERVICE_FILTER_OPTIONS, SHIPPING_MODE_OPTIONS, SORT_OPTIONS]);
  assert.doesNotMatch(texte, /günstigst|empfehl|beste/i);
});

test("(4) Versanddatum: heute ist die Vorgabe, Vergangenheit nicht zulässig", () => {
  assert.equal(localIsoDate(new Date(2026, 9, 21, 9, 30)), "2026-10-21");
  const heute = "2026-10-21";
  assert.equal(shippingDateAllowed("2026-10-21", heute), true);
  assert.equal(shippingDateAllowed("2026-10-20", heute), false);
  assert.equal(shippingDateAllowed("21.10.2026", heute), false);
  // Kein Höchstdatum: weder fünf noch sieben Tage, auch über den Jahreswechsel und an Feiertagen (die verschiebt der Server).
  for (const tag of ["2026-10-22", "2026-10-29", "2026-12-25", "2027-01-01", "2028-02-29"]) assert.equal(shippingDateAllowed(tag, heute), true, tag);
  // Tage, die es nicht gibt, und alles andere.
  for (const tag of ["2027-02-29", "2026-11-31", "2026-13-01", "", null, undefined, 20261022, "2026-10-22T10:00:00Z"]) assert.equal(shippingDateAllowed(tag, heute), false, String(tag));
});

test("(4a) Versanddatum: Beschriftung und Tag beim Aktualisieren", () => {
  assert.equal(shippingDateLabel("2026-12-31", "2026-12-31"), "Heute, 31.12.2026");
  assert.equal(shippingDateLabel("2027-01-01", "2026-12-31"), "Morgen, 01.01.2027");
  assert.equal(shippingDateLabel("2027-01-04", "2026-12-31"), "Mo., 04.01.2027");
  assert.equal(shippingDateLabel("2026-12-30", "2026-12-31"), "Mi., 30.12.2026", "ein vergangener Tag heißt nie heute");
  assert.equal(shippingDateLabel(null, "2026-12-31"), "Bitte Datum wählen");
  // „Angebote aktualisieren“ behält einen späteren Tag; nur ein vergangener wird zu heute.
});

test("(5) Ordnung wie im Portal, ohne Eingabe zu verändern; Carrierauswahl im Browser", () => {
  const liste = [
    { productKey: "a", publicCarrierId: "ups", netPrice: 12, transitDaysMin: 1, transitDaysMax: 2 },
    { productKey: "b", publicCarrierId: "dhl", netPrice: 9, transitDaysMin: 2, transitDaysMax: 3 },
    { productKey: "c", publicCarrierId: "dpd", netPrice: null, transitDaysMin: 1, transitDaysMax: 1 },
  ];
  const kopie = JSON.stringify(liste);
  assert.deepEqual(sortPublicOffers(liste, "recommended").map((o) => o.productKey), ["a", "b", "c"]);
  assert.deepEqual(sortPublicOffers(liste, "cheapest").map((o) => o.productKey), ["b", "a", "c"]);
  assert.deepEqual(sortPublicOffers(liste, "priciest").map((o) => o.productKey), ["a", "b", "c"]);
  assert.deepEqual(sortPublicOffers(liste, "fastest").map((o) => o.productKey), ["c", "a", "b"]);
  assert.equal(JSON.stringify(liste), kopie);
  assert.deepEqual(filterOffersByCarrier(liste, ["dhl", "dpd"]).map((o) => o.productKey), ["b", "c"]);
  assert.deepEqual(filterOffersByCarrier(liste, []).length, 3);
  assert.deepEqual(carrierChoices([{ id: "ups", name: "UPS" }, { id: "gls", name: "GLS" }, { id: "dhl", name: "DHL Express" }], liste),
    [{ id: "ups", label: "UPS" }, { id: "dhl", label: "DHL Express" }], "nur Carrier mit Angebot");
});

test("(6) Preis: exakt ohne Zusatz, sonst „ab“ mit Erklärung; Netto UND Brutto; nie „0,00 €“ für Unbekanntes", () => {
  const exakt = offerPriceView({ priceStatus: "exact", netPrice: 10.5, finalPrice: 12.5 });
  assert.deepEqual([exakt.net, exakt.gross, exakt.note], [`10,50${NBSP}€`, `12,50${NBSP}€`, null]);
  const ab = offerPriceView({ priceStatus: "from", netPrice: 8.4, finalPrice: 10 });
  assert.deepEqual([ab.net, ab.gross, ab.note], [`ab 8,40${NBSP}€`, `ab 10,00${NBSP}€`, PRICE_TEXT.fromNote]);
  assert.match(PRICE_TEXT.fromNote, /nach der Anmeldung mit vollständigen Sendungsangaben/);
  assert.equal(offerPriceView({ priceStatus: "weird", netPrice: 1, finalPrice: 1.19 }).status, "from", "unbekannt ist nie exakt");
  const ohne = offerPriceView({ priceStatus: "exact", netPrice: null, finalPrice: null });
  assert.equal(ohne.onRequest, true);
  assert.equal(ohne.net, null);
});

test("(7) Abholung und Zustellung aus den Portalhelfern; Laufzeit immer „laut Versanddienstleister“", () => {
  const abholung = offerPickupView({ serviceType: "pickup", pickupDate: "2026-10-21", pickupTimeFrom: "09:00", pickupTimeUntil: "17:00" });
  assert.deepEqual([abholung.title, abholung.day, abholung.time], ["Abholung", "Mi., 21.10.", "09:00–17:00 Uhr"]);
  const abgabe = offerPickupView({ serviceType: "dropoff", collectionDate: "2026-10-22", collectionDateAdjusted: true });
  assert.equal(abgabe.title, "Abgabe im Paketshop");
  assert.ok(abgabe.adjustedNote);
  const laufzeit = offerDeliveryView({ transitDaysMin: 1, transitDaysMax: 2 });
  assert.deepEqual([laufzeit.label, laufzeit.value, laufzeit.note], ["Voraussichtliche Laufzeit", "1–2 Tage", "laut Versanddienstleister"]);
  const datum = offerDeliveryView({ deliveryDate: "2026-10-23" });
  assert.deepEqual([datum.value, datum.note], ["Fr., 23.10.", "laut Versanddienstleister"]);
  assert.equal(offerDeliveryView({}).value, "Auf Anfrage");
  assert.equal(offerDeliveryView({}).note, null);
  assert.equal(shortDay("2026-02-30T00:00:00Z") !== undefined, true);
});

test("(7b) TG-L2: die Prognose des Servers heißt „Voraussichtliche Zustellung“ — berechnet, nicht „laut Versanddienstleister“", () => {
  const prognose = offerDeliveryView({ transitDaysMin: 1, transitDaysMax: 2,
    deliveryProjection: { kind: "estimated", dateMin: "2026-10-27", dateMax: "2026-10-28", timeUntil: null } });
  // P4: ohne belegte Uhrzeit „Zustellung im Tagesverlauf“ — dieselbe Regel wie die Karte im Portal.
  assert.deepEqual([prognose.label, prognose.value, prognose.note, prognose.time],
    ["Voraussichtliche Zustellung", "Di., 27.10. – Mi., 28.10.", "aus Versandtag und Laufzeit berechnet",
     "Zustellung im Tagesverlauf"]);
  // Eine belegte Zeitleistung (DHL 87, Laufzeit 1) steht wie eine Anbieteruhrzeit im grünen Feld.
  const zeit = offerDeliveryView({ transitDaysMin: 1, transitDaysMax: 1,
    deliveryProjection: { kind: "estimated", dateMin: "2026-10-27", dateMax: "2026-10-27", timeUntil: "12:00" } });
  assert.deepEqual([zeit.label, zeit.value, zeit.time], ["Voraussichtliche Zustellung", "Di., 27.10.", "Lieferung bis 12:00 Uhr"]);
  assert.ok(!/garant/i.test(JSON.stringify(zeit)));
});

test("(8) Hinweise: Zuschlag nur laut requiredPriceInputs, Geschäftsempfänger, Label und Drucker", () => {
  assert.deepEqual(offerHints({ requiredPriceInputs: ["deliveryIsResidential"] }), [RESIDENTIAL_TEXT.surchargeHint]);
  assert.deepEqual(offerHints({ requiredPriceInputs: ["deliveryIsResidential"], surchargeFreePriceInputs: ["deliveryIsResidential"] }),
    [RESIDENTIAL_TEXT.addressTypeHint]);
  assert.deepEqual(offerHints({ requiredPriceInputs: [] }), [], "ohne Angabe kein Zuschlagshinweis");
  assert.deepEqual(offerHints({ recipientRequirement: "business", printerRequired: true }),
    [HINT_TEXT.businessRecipient, HINT_TEXT.printerRequired]);
  assert.deepEqual(offerHints({ labelHandling: "carrier_at_pickup", printerRequired: false }), [HINT_TEXT.labelAtPickup]);
  assert.deepEqual(offerHints({ printerRequired: null }), [], "unbeantwortet sagt nichts");
});

test("(9) Aktion nur mit Serverzusage und gültigem Token; sonst Grundtext des Portals", () => {
  assert.equal(offerCanContinue({ availableWithShipmentDetails: true, handoffToken: TOKEN }), true);
  assert.equal(offerCanContinue({ availableWithShipmentDetails: true, handoffToken: null }), false);
  assert.equal(offerCanContinue({ availableWithShipmentDetails: false, handoffToken: TOKEN }), false);
  assert.equal(offerUnavailableText({ availableWithShipmentDetails: true, handoffToken: TOKEN }), null);
  assert.equal(offerUnavailableText({ availableWithShipmentDetails: false, unavailableReason: "quote_only" }), "Derzeit nicht direkt buchbar");
  assert.equal(offerUnavailableText({ availableWithShipmentDetails: false, unavailableReason: "unbekannt_xy" }), "Derzeit nicht buchbar");
  // UX-Korrektur E1 (2026-10-27): ein kundenlösbarer Grund hat im Portal keinen Sperrtext. Ohne Übernahme steht hier
  // trotzdem ein Satz — der Grund selbst oder, wenn er schon als Hinweis dasteht, der Satz der Preisauskunft.
  assert.equal(offerUnavailableText({ availableWithShipmentDetails: false, unavailableReason: "business_recipient_required",
    recipientRequirement: "business" }), PUBLIC_NOT_DIRECT_TEXT, "kein doppelter Grund neben dem Hinweis");
  assert.equal(offerUnavailableText({ availableWithShipmentDetails: false, unavailableReason: "business_recipient_required" }),
    "Nur für Geschäftsempfänger verfügbar.");
  for (const grund of [null, "quote_only", "business_recipient_required", "business_sender_required", "address_details_too_long",
    "content_description_required", "package_labels_indistinguishable", "date_unavailable", "unbekannt_xy"]) {
    for (const angebot of [{ availableWithShipmentDetails: false, unavailableReason: grund },
      { availableWithShipmentDetails: true, handoffToken: null, unavailableReason: grund }]) {
      const text = offerUnavailableText(angebot);
      assert.ok(typeof text === "string" && text.trim().length > 0, `leerer Sperrtext für ${JSON.stringify(angebot)}`);
    }
  }
  assert.equal(handoffUrl(TOKEN), `${PUBLIC_HANDOFF_URL}#t=${TOKEN}`);
  assert.equal(PUBLIC_HANDOFF_URL, "https://confidaraexpress.de/preisrechner-uebernahme");
  assert.equal(handoffUrl("javascript:alert(1)"), null);
});

test("(10) Antwortzustände: ok, partial, no_offers, 400 am Feld, 422, 429, 503, 502, Netz, Zeitlimit, Abbruch", () => {
  const ok = quoteOutcomeFromResponse(200, { status: "ok", offers: [{ productKey: "x" }], publicCarriers: [] });
  assert.equal(ok.outcome, OUTCOME.OK);
  assert.equal(quoteOutcomeFromResponse(200, { status: "partial", offers: [{}] }).outcome, OUTCOME.PARTIAL);
  assert.equal(quoteOutcomeFromResponse(200, { status: "no_offers", offers: [] }).outcome, OUTCOME.NO_OFFERS);
  assert.equal(quoteOutcomeFromResponse(200, { status: "partial", offers: [] }).outcome, OUTCOME.PARTIAL);
  const feld = quoteOutcomeFromResponse(400, { error: "Bitte geben Sie eine gültige Postleitzahl ein.", code: "INVALID_POSTAL_CODE", field: "to_zip" });
  assert.deepEqual([feld.outcome, feld.field], [OUTCOME.INVALID, "to_zip"]);
  const datum = quoteOutcomeFromResponse(400, { error: "Das Versanddatum liegt in der Vergangenheit.", code: "SHIPPING_DATE_IN_PAST", field: "shippingDate" });
  assert.deepEqual([datum.outcome, datum.field, datum.fieldMessage], [OUTCOME.INVALID, "shippingDate", "Das Versanddatum liegt in der Vergangenheit."]);
  assert.equal(quoteOutcomeFromResponse(400, { error: "x", code: "UNKNOWN_FIELD", field: "sender" }).field, null, "fremde Felder nie markieren");
  assert.equal(quoteOutcomeFromResponse(422, { code: "ROUTE_NOT_SUPPORTED" }).outcome, OUTCOME.ROUTE);
  // Unterschiedliche Pakete ohne Angebot: Leerzustand, kein Eingabefehler ohne markiertes Feld.
  const kombi = quoteOutcomeFromResponse(422, { error: "x", code: "PACKAGE_COMBINATION_UNAVAILABLE" });
  assert.deepEqual([kombi.outcome, kombi.result.offers, kombi.field], [OUTCOME.NO_OFFERS, [], undefined]);
  assert.equal(quoteOutcomeFromResponse(422, { error: "x", code: "PACKAGE_LINES_INVALID" }).outcome, OUTCOME.INVALID);
  assert.equal(quoteOutcomeFromResponse(429, {}).outcome, OUTCOME.RATE_LIMITED);
  assert.equal(quoteOutcomeFromResponse(503, { code: "PUBLIC_CALCULATOR_UNAVAILABLE" }).outcome, OUTCOME.UNAVAILABLE);
  assert.equal(quoteOutcomeFromResponse(502, {}).outcome, OUTCOME.UPSTREAM);
  assert.equal(quoteOutcomeFromResponse(500, {}).outcome, OUTCOME.SERVER);
  assert.equal(quoteOutcomeFromError({ name: "ApiTimeoutError" }).outcome, OUTCOME.TIMEOUT);
  assert.equal(quoteOutcomeFromError(new TypeError("Failed to fetch")).outcome, OUTCOME.NETWORK);
  assert.equal(quoteOutcomeFromError({ name: "AbortError" }), null);
  assert.equal(resultAnnouncement(OUTCOME.OK, 3), "3 Angebote gefunden.");
  assert.equal(resultAnnouncement(OUTCOME.NO_OFFERS, 0), OUTCOME_TEXT[OUTCOME.NO_OFFERS].title);
  assert.equal(availabilityFromPrepare({ available: false }), false);
  assert.equal(availabilityFromPrepare(null), null);
});

test("(11) keine Zusagen, keine Anbieter: Texte ohne Garantie, Bestpreis oder Einkaufsquelle", () => {
  const alles = JSON.stringify([OUTCOME_TEXT, PRICE_TEXT, HINT_TEXT]);
  assert.doesNotMatch(alles, /garantiert|günstigste|beste[nr]? Preis|jumingo|transglobal/i);
  const src = ohneKommentare(read("utils/publicCalculatorView.mjs"));
  assert.doesNotMatch(src, /localStorage|sessionStorage|fetch\(|Date\.now\(\)/, "rein: kein Speicher, kein Netz, keine Uhr");
});

test("(12) Zusammenfassung über den Ergebnissen: Strecke, Pakete, Gewicht, Maße und das Versanddatum", () => {
  const body = buildPublicQuoteRequest(FORM, { serviceFilter: "all", shippingModeFilter: "all", shippingDate: "2026-10-21" });
  assert.equal(requestSummary(body),
    "DE 70173 Stuttgart → AT 1010 Wien · Versanddatum 21.10.2026 · 2 Pakete · 2,5 kg je Paket · 30 × 20 × 10 cm");
  assert.equal(requestSummary({ ...body, packageCount: 1 }),
    "DE 70173 Stuttgart → AT 1010 Wien · Versanddatum 21.10.2026 · 1 Paket · 2,5 kg · 30 × 20 × 10 cm");
  assert.equal(requestSummary(null), null);
  assert.equal(requestSummary({}), null);
});

test("Paket C — der öffentliche Rechner nennt bei einer gesperrten Route das erkannte Gebiet", () => {
  const r = quoteOutcomeFromResponse(422, { code: "ROUTE_NOT_SUPPORTED", reason: "special_territory", field: "recipient", territory: "Nordzypern" });
  assert.equal(r.outcome, OUTCOME.ROUTE);
  assert.equal(r.message, "Die Empfängeradresse liegt in einem Gebiet, das ConfidaraExpress derzeit nicht bedient: Nordzypern. Bitte prüfen Sie Land und Postleitzahl.");
  assert.equal(quoteOutcomeFromResponse(422, { code: "ROUTE_NOT_SUPPORTED" }).message, OUTCOME_TEXT[OUTCOME.ROUTE].message);
  assert.equal(OUTCOME_TEXT[OUTCOME.ROUTE].title, "Versandziel nicht verfügbar");
});

test("(13) Masteranalyse Angebotskarten 2026-11-20: „heute“ aus dem Datum, Buchungsschluss und Zuschlagssatz nur aus Serverfeldern, Abgabe ab dem Versandtag", async () => {
  const { businessTodayISO } = await import("./businessDate.mjs");
  const heute = businessTodayISO();
  const [y, m, d] = heute.split("-").map(Number);
  const morgenDatum = new Date(Date.UTC(y, m - 1, d + 1));
  const morgen = morgenDatum.toISOString().slice(0, 10);
  // §5.1: das Datum entscheidet — ein Kennzeichen „heute“ des Anbieters ändert einen anderen Tag nicht (P0 der Analyse).
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: morgen, pickupToday: true }).title, "Abholung");
  // Restprüfung 2026-11-21: ein heutiger Tag allein ist keine Abholung heute — der Server muss sie auch melden. Um
  // 18:30 Uhr mit abgelaufenem Fenster 09:00–17:00 sagt er `pickupToday: false`.
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: heute, pickupToday: true }).title, "Abholung heute");
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: heute, pickupToday: false }).title, "Abholung");
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: heute }).title, "Abholung");
  // Nach Ablauf der Aussage nie „heute“; der Tag der Serverzeit gilt vor der Geräteuhr.
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: heute, pickupToday: true }, { expired: true }).title, "Abholung");
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: heute, pickupToday: true }, { todayISO: morgen }).title, "Abholung");
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: morgen, pickupToday: true }, { todayISO: morgen }).title, "Abholung heute",
    "Geräteuhr einen Tag zurück: der Servertag entscheidet");
  assert.equal(offerPickupView({ serviceType: "pickup" }).title, "Abholung");
  // E1: „buchbar bis“ nur mit belegter Uhrzeit — und nur an einer Abholung.
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: heute, pickupToday: true, pickupTodayUntil: "16:45" }).deadline,
    "buchbar bis 16:45 Uhr");
  assert.equal(offerPickupView({ serviceType: "pickup", pickupDate: heute, pickupToday: true }).deadline, null);
  assert.equal(offerPickupView({ serviceType: "dropoff", pickupToday: true, pickupTodayUntil: "16:45" }).deadline, null);
  // FE-6: eine Abgabe ohne eigenen Tag nennt den Versandtag der Anfrage; ohne ihn bleibt der Tag leer.
  assert.equal(offerPickupView({ serviceType: "dropoff" }, { shippingDate: "2026-11-23" }).day, shortDay("2026-11-23"));
  assert.equal(offerPickupView({ serviceType: "dropoff" }).day, null);
  assert.equal(offerPickupView({ serviceType: "pickup" }, { shippingDate: "2026-11-23" }).day, null, "eine Abholung erbt keinen Tag");
  // FE-2: der im Nettopreis enthaltene Zuschlag — netto wie der Preis; ohne beide Serverbeträge kein Satz.
  const sd = { serviceType: "pickup", pickupDate: heute, pickupToday: true, pickupTodayUntil: "16:45",
               sameDaySurchargeNet: 2.1, sameDaySurchargeGross: 2.5 };
  assert.equal(offerPriceView({ priceStatus: "exact", netPrice: 10, finalPrice: 11.9, ...sd }).sameDayNote,
    `inkl. 2,10${NBSP}€ für Abholung heute`);
  assert.equal(offerPriceView({ priceStatus: "exact", netPrice: 10, finalPrice: 11.9, ...sd, sameDaySurchargeGross: null }).sameDayNote, null);
  assert.equal(offerPriceView({ priceStatus: "exact", netPrice: 10, finalPrice: 11.9 }).sameDayNote, null);
});

test("(16) Vergleich der Eingaben: Schreibweise ist keine Änderung, jede wirksame Änderung und jede unfertige Zeile schon", () => {
  const A = { ...emptyPublicForm(), from_zip: "70173", from_city: "Stuttgart", to_zip: "10115", to_city: "Berlin", weight: "2", length: "30", width: "20", height: "10" };
  const a = quoteInputKey(A);
  // „2“ → „2,“ → „2,0“ beim Tippen, Leerraum, führende Null.
  for (const gleich of [{ weight: "2," }, { weight: "2." }, { weight: "2,0" }, { weight: " 2.00 " }, { packageCount: "01" }, { to_city: "Berlin " }, { from_zip: " 70173" }]) {
    assert.equal(quoteInputKey({ ...A, ...gleich }), a, JSON.stringify(gleich));
  }
  const zeile = { key: "z", packageCount: "1", weight: "2", length: "30", width: "20", height: "10" };
  const zwei = quoteInputKey({ ...A, extraPackageLines: [zeile] });
  for (const anders of [{ weight: "12" }, { weight: "" }, { weight: "2,1" }, { weight: "abc" }, { length: "31" }, { packageCount: "2" }, { to_country: "AT" }, { to_zip: "10117" },
    { to_city: "Berlin-Mitte" }, { from_city: "Stuttgart-Mitte" }, { from_country: "AT" },
    { extraPackageLines: [{ key: "x", packageCount: "1", weight: "", length: "", width: "", height: "" }] }, { extraPackageLines: [{ ...zeile, weight: "8" }] }]) {
    assert.notEqual(quoteInputKey({ ...A, ...anders }), a, JSON.stringify(anders));
  }
  assert.notEqual(zwei, a);
  // Der technische Zeilenschlüssel zählt nicht, der Inhalt einer unfertigen Zeile schon.
  const offen = (key, weight) => quoteInputKey({ ...A, extraPackageLines: [{ key, packageCount: "1", weight, length: "", width: "", height: "" }] });
  assert.equal(offen("a", "3"), offen("b", "3"));
  assert.notEqual(offen("a", "3"), offen("a", "4"));
  assert.equal(JSON.parse(a).shippingDate, undefined, "das Versanddatum vergleicht die Seite selbst");
});

test("(17) unlesbare Antwort und Feldnamen des Servers: Fehlerzustand statt Nulltreffer, Meldung am richtigen Feld", () => {
  for (const body of [null, {}, { status: "ok" }, { offers: null }, { status: "no_offers", offers: "x" }]) {
    assert.deepEqual(quoteOutcomeFromResponse(200, body), { outcome: OUTCOME.SERVER }, JSON.stringify(body));
  }
  const am = (field, status = 422) => quoteOutcomeFromResponse(status, { error: "Bitte prüfen.", code: "X", field });
  for (const [server, feld] of [["sender.postalCode", "from_zip"], ["recipient.postalCode", "to_zip"], ["sender.city", "from_city"], ["recipient.city", "to_city"],
    ["sender.country", "from_country"], ["recipient.country", "to_country"], ["to_city", "to_city"], ["shippingDate", "shippingDate"]]) {
    assert.deepEqual([am(server).field, am(server).fieldMessage], [feld, "Bitte prüfen."], server);
  }
  for (const fremd of ["sender", "recipient", "constructor", "toString", "sender.name", 7]) assert.deepEqual([am(fremd).field, am(fremd).fieldMessage], [null, null], String(fremd));
  // Gesperrte Strecke: der ganze Satz als Meldung, ein kurzer am Feld der genannten Seite; ohne Seite kein Feld.
  const strecke = (felder) => { const r = quoteOutcomeFromResponse(422, { code: "ROUTE_NOT_SUPPORTED", ...felder }); assert.equal(r.outcome, OUTCOME.ROUTE); assert.ok(r.message.length > 0); return [r.field, r.fieldMessage]; };
  assert.deepEqual(strecke({ field: "recipient", reason: "special_territory", territory: "Nordzypern" }), ["to_zip", "Nordzypern: Versand derzeit nicht möglich."]);
  assert.deepEqual(strecke({ field: "sender", reason: "invalid_postal_code" }), ["from_zip", "Bitte prüfen Sie die Postleitzahl."]);
  assert.deepEqual(strecke({ field: "sender", reason: "origin_not_supported" }), ["from_country", "Versand ist derzeit nur ab Deutschland möglich."]);
  for (const [r, satz] of [["country_not_supported", "Für dieses Land ist derzeit kein Versand möglich."], ["missing_country", "Bitte wählen Sie das Land aus."], ["invalid_country", "Bitte wählen Sie das Land aus."]])
    assert.deepEqual(strecke({ field: "recipient", reason: r }), ["to_country", satz], r);
  for (const f of [undefined, "constructor", "route"]) assert.deepEqual(strecke({ field: f }), [null, null], String(f));
});
