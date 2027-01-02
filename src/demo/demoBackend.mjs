// Die Datenquelle der Kundenbereich-Demo: beantwortet jede Anfrage der echten Kundenseiten im Browser — mit
// Beispieldaten eines erfundenen Kontos und simulierten Aktionen. Kein Netz, kein Server, keine Provideraktion.
//
// Die Antworten folgen den Verträgen der echten API (dieselben Felder wie die Browser-E2E-Attrappen), damit die
// Seiten unverändert arbeiten. Änderungen (Adresse anlegen, Supportanfrage, Buchung) wirken in dieser Seitenladung
// weiter und sind beim nächsten Öffnen der Demo wieder auf dem Ausgangsstand. Alle Nummern tragen „SIM" bzw.
// „DEMO", jedes Dokument den Aufdruck „SIMULATION".
import { DEMO_TEXTE } from "./demoModus.mjs";
import { demoPdf } from "./demoPdf.mjs";
import { geschehen, isoDatum, tagVerschoben, uhrzeit, werktag, werktagStempel, werktagZuvor, zeitstempel } from "./demoZeit.mjs";
import {
  artikelListe, auftragAnlegen, auftragStornieren, auftragZu, auftragsDetail, auftragsListe, auftragsmengen, bestandBuchen,
  bestandsListe, bewegungsListe, lagerAnlegen, lagerUebersicht, versandAbgang, versandVorlage,
} from "./demoLager.mjs";

const EU27 = ["AT", "BE", "BG", "CY", "CZ", "DE", "DK", "EE", "ES", "FI", "FR", "GR", "HR", "HU", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PL", "PT", "RO", "SE", "SI", "SK"];

const runde = (n) => Math.round(n * 100) / 100;

// ── Das erfundene Konto ──────────────────────────────────────────────────────────────────────────────────────
function konto() {
  return {
    id: 9001,
    email: "max.mustermann@muster-logistik.example",
    company_name: "Muster Logistik GmbH",
    name: "Max Mustermann",
    contact_name: "Max Mustermann",
    contact_email: "versand@muster-logistik.example",
    contact_phone: "+49 711 0000000",
    phone: "+49 711 0000000",
    role: "customer",
    status: "approved",
    country: "DE",
    zip: "70173",
    city: "Stuttgart",
    street: "Königstraße 10",
    customer_number: "CE-K-DEMO",
    vat_id: "DE000000000",
    eori_number: null,
    delivery_note_mode: "none",
    billing_mode: "single",
    payment_term: 7,
    created_at: zeitstempel(-120),
    // Phase 1 (Canonical v2.117): die eigene Angabe zum monatlichen Versandvolumen samt Stand (Schlüssel aus
    // utils/shipmentVolume.mjs) — dieselbe Form wie GET /kundenbereich.
    monthly_shipment_volume: "51_100",
    monthly_shipment_volume_updated_at: zeitstempel(-120),
  };
}

// Adressbucheinträge in der Form der echten API (GET /api/kunde/addresses → { items, nextCursor }).
const adresse = (id, felder) => ({
  id, label: "", company: "", contactName: "", firstName: "", lastName: "", email: "", phone: "", streetAndNumber: "",
  addressAdd: "", postalCode: "", city: "", state: "", country: "DE", notes: "", role: "recipient", favorite: false,
  isDefaultSender: false, isDefaultRecipient: false, ...felder,
});
const ADRESSEN = () => [
  adresse(1, { label: "Versand Stuttgart", role: "sender", company: "Muster Logistik GmbH", firstName: "Max", lastName: "Mustermann",
    streetAndNumber: "Königstraße 10", postalCode: "70173", city: "Stuttgart", email: "versand@muster-logistik.example",
    phone: "+49 711 0000000", favorite: true, isDefaultSender: true }),
  adresse(2, { label: "Alpen Handels GmbH", company: "Alpen Handels GmbH", firstName: "Lukas", lastName: "Huber",
    streetAndNumber: "Mariahilfer Straße 88", postalCode: "1070", city: "Wien", country: "AT", email: "wareneingang@alpen-handel.example",
    phone: "+43 1 0000000", favorite: true, isDefaultRecipient: true }),
  adresse(3, { label: "Atelier Lumière", company: "Atelier Lumière SARL", firstName: "Camille", lastName: "Martin",
    streetAndNumber: "12 Rue de Rivoli", postalCode: "75004", city: "Paris", country: "FR", email: "logistique@atelier-lumiere.example",
    phone: "+33 1 00000000" }),
  adresse(4, { label: "Nordhafen Technik", company: "Nordhafen Technik GmbH", firstName: "Jana", lastName: "Petersen",
    streetAndNumber: "Am Sandtorkai 4", addressAdd: "Halle 2", postalCode: "20457", city: "Hamburg", email: "lager@nordhafen-technik.example",
    phone: "+49 40 0000000", favorite: true }),
  adresse(5, { label: "Studio Verde", role: "both", company: "Studio Verde S.r.l.", firstName: "Giulia", lastName: "Rossi",
    streetAndNumber: "Via Torino 21", postalCode: "20123", city: "Mailand", country: "IT", email: "ordini@studio-verde.example",
    phone: "+39 02 0000000" }),
];

// Formularentwürfe in der Form der echten API: Liste mit summary, „Fortsetzen“ mit formData (Fassung 1).
function formEntwurf(id, tage, absenderId, empfaengerId, paket) {
  const partei = (a) => ({ company: a.company, fullName: `${a.firstName} ${a.lastName}`, streetAndNumber: a.streetAndNumber,
    postalCode: a.postalCode, city: a.city, country: a.country, email: a.email, phone: a.phone });
  const abs = ADRESSEN().find((a) => a.id === absenderId);
  const empf = ADRESSEN().find((a) => a.id === empfaengerId);
  const versand = isoDatum(werktag(3));
  return {
    id, revision: 1, schemaVersion: 1, updatedAt: zeitstempel(tage, 16), createdAt: zeitstempel(tage, 15),
    summary: {
      sender: { company: abs.company, city: abs.city, country: abs.country },
      recipient: { company: empf.company, city: empf.city, country: empf.country },
      packages: { packageCount: paket.packageCount, weight: paket.weight }, shippingDate: versand,
    },
    formData: { sender: partei(abs), recipient: partei(empf), packages: paket, shippingDate: versand },
  };
}

function adresseAlsApi(a) {
  return { ...a, updatedAt: zeitstempel(-3) };
}

// ── Sendungen ────────────────────────────────────────────────────────────────────────────────────────────────
// Empfänger aus dem Adressbuch der Demo.
function empfaengerAus(id) {
  const a = ADRESSEN().find((x) => x.id === id);
  return { company: a.company, firstName: a.firstName, lastName: a.lastName, fullName: `${a.firstName} ${a.lastName}`, streetAndNumber: a.streetAndNumber,
    addressAddition: a.addressAdd || null, postalCode: a.postalCode, city: a.city, country: a.country, phone: a.phone, email: a.email };
}

const ereignis = (status, description, location, wann) => ({ status, description, location, wann });
const ANGEKUENDIGT = "Die Sendung wurde elektronisch angekündigt.";
const ABGEHOLT = "Die Sendung wurde vom Absender abgeholt.";
const STARTZENTRUM = "Die Sendung wurde im Start-Paketzentrum bearbeitet.";
const ZIELZENTRUM = "Die Sendung ist im Ziel-Paketzentrum eingetroffen.";
const ZUSTELLUNG = "Die Sendung wurde in das Zustellfahrzeug geladen.";
const ZUGESTELLT = "Die Sendung wurde erfolgreich zugestellt.";

/** Weg einer Beispielsendung: am Buchungstag abgeholt und bearbeitet, danach die Schritte der Zielregion. */
const unterwegs = (tag, buchung, ...weitere) => [
  ereignis("pending", ANGEKUENDIGT, "Stuttgart", buchung),
  ereignis("in_transit", ABGEHOLT, "Stuttgart", werktagZuvor(tag, 15, 20)),
  ereignis("in_transit", STARTZENTRUM, "Kornwestheim", werktagZuvor(tag, 19, 48)),
  ...weitere,
];

function sendungen() {
  // `stand` ist der Kundenstand. Die Zeile trägt dieselben Felder wie die Serverantwort; der Verlauf (_verlauf) bleibt in der
  // Demo und speist Sendungsverfolgung, Zustellzeit und Trackingstand aus einer Quelle.
  const s = (id, stand, gebucht, an, angebot, tracking, verlauf, extra = {}) => {
    const empfaenger = empfaengerAus(an);
    const weg = verlauf(gebucht);
    const zugestellt = stand === "delivered" ? weg[weg.length - 1].wann : null;
    const trackingStatus = stand === "delivered" ? "delivered" : stand === "in_transit" ? "in_transit" : "pending";
    const tarif = demoAngebote({ to_country: empfaenger.country, weight: angebot.gewicht }).tariffs.find((t) => t.publicCarrierId === angebot.carrier);
    return {
      id, status: stand === "booked" ? "booked" : "label_ready", selected_carrier: angebot.carrier, applied_tariff_display_name: tarif.publicServiceName,
      price_final: tarif.finalPrice, weight: angebot.gewicht, created_at: gebucht.toISOString(), booked_at: gebucht.toISOString(),
      order_number: null, order_confirmation_number: `SIM-AB26-${String(id - 6960).padStart(5, "0")}`, tracking_number: tracking, tracking_references: [tracking],
      tracking_status: trackingStatus, requested_shipping_date: isoDatum(gebucht), cancellation_status: null, reference_number: null, package_lines: null,
      // Zustellung: wie der Server mit Zeitpunkt und dem Kennzeichen „im laufenden Monat“.
      delivered_at: zugestellt ? zugestellt.toISOString() : null,
      delivered_this_month: Boolean(zugestellt) && zugestellt.getMonth() === new Date().getMonth(),
      delivery_date_max: null,
      // Letzter erfolgreicher Trackingabruf — nur, wo ein Trackingstand vorliegt.
      last_tracked_at: zugestellt ? zugestellt.toISOString() : trackingStatus === "in_transit" ? new Date(Date.now() - 22 * 60000).toISOString() : null,
      sender_address: empfaengerAus(1), recipient_address: empfaenger,
      customer_status: stand, is_active: stand !== "delivered", is_delayed: false, tracking_stale: false, is_test_booking: false,
      _verlauf: weg, ...extra,
    };
  };
  const nurAngekuendigt = (gebucht) => [ereignis("pending", ANGEKUENDIGT, "Stuttgart", gebucht)];
  return [
    s(7007, "label_ready", geschehen(tagVerschoben(0, 8, 10)), 2, { carrier: "ups", gewicht: 4.2 }, "1ZDEMO000000004711", nurAngekuendigt,
      { reference_number: "PO-2026-118", requested_shipping_date: isoDatum(werktag(1)), delivery_date_max: isoDatum(werktag(4)) }),
    s(7006, "in_transit", werktagZuvor(1, 11, 24), 4, { carrier: "dhl", gewicht: 2.5 }, "DEMO00340434161094041",
      (g) => unterwegs(1, g, ereignis("in_transit", ZIELZENTRUM, "Hamburg", tagVerschoben(0, 5, 35))), { delivery_date_max: isoDatum(werktag(1)) }),
    s(7005, "booked", werktagZuvor(1, 9, 12), 5, { carrier: "dpd", gewicht: 1.6 }, "DEMO01505512340", nurAngekuendigt,
      { requested_shipping_date: isoDatum(werktag(1)), delivery_date_max: isoDatum(werktag(4)) }),
    s(7004, "in_transit", werktagZuvor(3, 10, 24), 3, { carrier: "gls", gewicht: 6 }, "DEMO7120034567",
      (g) => unterwegs(3, g, ereignis("in_transit", "Die Zustellung verzögert sich. Die Sendung wird weiter befördert.", "Paris", werktagZuvor(1, 11, 40))),
      { reference_number: "Lieferschein 2231", is_delayed: true, delivery_date_max: isoDatum(werktagZuvor(1)) }),
    s(7003, "delivered", werktagZuvor(6, 9, 40), 2, { carrier: "dhl", gewicht: 1.2 }, "DEMO00340434161090001",
      (g) => unterwegs(6, g, ereignis("in_transit", ZIELZENTRUM, "Wien", werktagZuvor(4, 4, 55)), ereignis("in_transit", ZUSTELLUNG, "Wien", werktagZuvor(4, 7, 12)),
        ereignis("delivered", ZUGESTELLT, "Wien", werktagZuvor(4, 13, 26)))),
    s(7002, "delivered", werktagZuvor(8, 14, 5), 4, { carrier: "ups", gewicht: 12 }, "1ZDEMO000000004702",
      (g) => unterwegs(8, g, ereignis("in_transit", ZUSTELLUNG, "Hamburg", werktagZuvor(7, 8, 5)), ereignis("delivered", ZUGESTELLT, "Hamburg", werktagZuvor(7, 14, 38)))),
    s(7001, "delivered", werktagZuvor(11, 9, 5), 5, { carrier: "dhlexpress", gewicht: 3 }, "DEMO4501234567",
      (g) => unterwegs(11, g, ereignis("in_transit", ZUSTELLUNG, "Mailand", werktagZuvor(10, 8, 20)), ereignis("delivered", ZUGESTELLT, "Mailand", werktagZuvor(10, 10, 42)))),
  ];
}

/** Zu jeder Beispielsendung ihre Rechnung: derselbe Betrag, ausgestellt am Buchungstag, fällig nach sieben Tagen. */
const RECHNUNGSSTAND = { 7003: { bezahltVor: 3 }, 7002: { ueberfaellig: true }, 7001: { bezahltVor: 8 } };
function rechnungen(liste) {
  return liste.map((s) => {
    const stand = RECHNUNGSSTAND[s.id] || {};
    const faellig = new Date(s.booked_at);
    faellig.setDate(faellig.getDate() + 7);
    return {
      id: s.id - 7000, invoice_number: `SIM-RE26-${s.order_confirmation_number.slice(-5)}`, status: stand.bezahltVor ? "paid" : "open",
      is_overdue: stand.ueberfaellig === true, gross_amount: s.price_final, currency: "EUR", issued_at: s.booked_at, due_date: isoDatum(faellig),
      document_status: "ready", download_available: true, ...(stand.bezahltVor ? { paid_at: werktagStempel(stand.bezahltVor, 10) } : {}),
    };
  });
}

function mitteilungen(rechnungsliste) {
  const neueste = rechnungsliste[0];
  const faellig = rechnungsliste.find((r) => r.is_overdue);
  const meldung = (id, type, createdAt, extra) => ({ id, type, readAt: null, createdAt, updatedAt: createdAt, ...extra });
  return [
    meldung(31, "invoice_ready", neueste.issued_at, { invoiceId: neueste.id, invoiceNumber: neueste.invoice_number }),
    meldung(30, "invoice_overdue", zeitstempel(-1, 8), { invoiceId: faellig.id, invoiceNumber: faellig.invoice_number }),
    meldung(29, "support_reply", werktagStempel(1, 15, 40), { readAt: werktagStempel(1, 16, 5), ticketId: 12, ticketNumber: "SIM-SUP26-00012", newReplies: 1 }),
  ];
}

function tickets() {
  const frage = werktagStempel(1, 13, 5);
  const antwort = werktagStempel(1, 15, 40);
  return [
    { id: 12, ticketNumber: "SIM-SUP26-00012", subject: "Zustellung verzögert sich", category: "tracking", status: "in_progress",
      createdAt: frage, updatedAt: antwort, shipmentId: 7004,
      messages: [
        { id: 121, authorRole: "customer", body: "Guten Tag, die Sendung SIM-AB26-00044 ist verspätet. Wann ist mit der Zustellung zu rechnen?", createdAt: frage },
        { id: 122, authorRole: "admin", body: "Guten Tag Herr Mustermann, die Sendung ist wieder unterwegs. Die Zustellung ist für einen der nächsten Werktage vorgesehen. Viele Grüße", createdAt: antwort },
      ] },
    { id: 9, ticketNumber: "SIM-SUP26-00009", subject: "Rechnungskopie für die Buchhaltung", category: "invoice", status: "resolved",
      createdAt: werktagStempel(9, 10), updatedAt: werktagStempel(8, 9), shipmentId: null,
      messages: [
        { id: 91, authorRole: "customer", body: "Bitte senden Sie uns eine Kopie der Rechnung SIM-RE26-00041.", createdAt: werktagStempel(9, 10) },
        { id: 92, authorRole: "admin", body: "Die Rechnung steht im Bereich Rechnungen zum Herunterladen bereit.", createdAt: werktagStempel(8, 9) },
      ] },
  ];
}

// ── Angebote (Preisberechnung) ────────────────────────────────────────────────────────────────────────────────
function zahl(v) {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// Premium Control System 2.0 (2026-11-14): Zwei Beispielangebote zeigen die kompakten Auswahlmenüs der Buchung —
// UPS mit gestufter Zusatzversicherung (Standard/Premium), GLS mit der Angabe „Art der Lieferadresse“. Alle Beträge
// sind feste Beispielwerte dieser Demo, keine Rechenregel und kein Tarif: Die Zusatzversicherung kostet hier immer
// dasselbe („ab“-Preis = genauer Preis), der Privatzuschlag ist ein runder Beispielbetrag.
export const DEMO_ZUSATZVERSICHERUNG = Object.freeze({ standard: 3.99, premium: 7.49 });
export const DEMO_ABSICHERUNGSGRENZE = 20000;
export const DEMO_PRIVATZUSCHLAG = Object.freeze({ net: 2.94, vat: 0.56, gross: 3.5 });

/** Grenzen der Stufen wie die Tarifantwort (insuranceCover je Stufe): Warenwert in ganzen Euro bis zur Beispielgrenze. */
function demoStufengrenzen(warenwert) {
  const w = Math.floor(zahl(warenwert));
  if (w < 1) return null;
  const stufe = w <= DEMO_ABSICHERUNGSGRENZE
    ? { state: "available", coverLimit: DEMO_ABSICHERUNGSGRENZE, maxInsuredValue: w }
    : { state: "above_cover_limit", coverLimit: DEMO_ABSICHERUNGSGRENZE, maxInsuredValue: null };
  return { standard: { ...stufe }, premium: { ...stufe } };
}

/** Beispielangebote zu einer Anfrage: Preise aus Gewicht und Strecke, nachvollziehbar und klar als Beispiel. */
// Paketzeilen einer Anfrage: „Neue Sendung“ schickt sie unter `packages`, der Rechner auf oberster Ebene; eine Paketart
// kommt flach (packageCount, weight, …), mehrere als `packageLines`.
function demoPaketzeilen(b) {
  const paket = b.packages || b.package || b;
  if (Array.isArray(paket.packageLines)) return paket.packageLines;
  return [{ quantity: Number(paket.packageCount ?? paket.count) || 1, weight: paket.weight, length: paket.length, width: paket.width, height: paket.height }];
}

export function demoAngebote(body) {
  const b = body && typeof body === "object" ? body : {};
  const gewicht = demoPaketzeilen(b).reduce((s, z) => s + zahl(z.weight) * (Number(z.quantity) || 1), 0);
  const g = Math.max(1, gewicht || 2);
  const ziel = String((b.recipient && b.recipient.country) || b.to_country || b.toCountry || "DE").toUpperCase();
  const grenzen = demoStufengrenzen(b.declarations && b.declarations.goodsValue);
  const ausland = ziel !== "DE";
  const abhol = werktag(1);
  const zustellung = (tage) => werktag(1 + tage);
  const preis = (basis, jeKg) => runde((basis + jeKg * g) * (ausland ? 1.55 : 1));
  const angebot = (offerId, carrier, carrierName, service, netto, tage, extra = {}) => {
    const vat = runde(netto * 0.19);
    return {
      offerId, productKey: `demo_${offerId}`, publicCarrierId: carrier, publicCarrierName: carrierName, publicServiceName: service,
      serviceType: "pickup", currency: "EUR", netPrice: netto, vatAmount: vat, finalPrice: runde(netto + vat),
      transitDaysMin: tage[0], transitDaysMax: tage[1], bookable: true, availableForDate: true, requiredPriceInputs: [],
      surchargeFreePriceInputs: [], trackingAvailable: true, printerRequired: true, insuranceAvailable: false,
      pickupDate: `${isoDatum(abhol)}T00:00:00Z`, pickupTimeFrom: "09:00", pickupTimeUntil: "17:00", pickupWindowAdjustable: false,
      deliveryProjection: { kind: "estimated", dateMin: isoDatum(zustellung(tage[0])), dateMax: isoDatum(zustellung(tage[1])), timeUntil: null },
      // Referenzauftrag 2026-11-05: dieselbe Referenzaussage wie ein Serverangebot (Standard: übermittelt, Druck offen).
      referenceOnLabel: "transmitted", referenceLabelVerifiedLength: null,
      ...extra,
    };
  };
  const tarife = [
    angebot("DEMO0000000000000000000000000001", "dhl", "DHL", "Paket", preis(6.9, 0.38), ausland ? [2, 4] : [1, 2],
      { pickupWindowAdjustable: true }),
    angebot("DEMO0000000000000000000000000002", "ups", "UPS", "Standardversand", preis(8.4, 0.42), ausland ? [2, 3] : [1, 2],
      grenzen ? {
        insuranceAvailable: true,
        insuranceDetails: {
          isInsurable: true,
          extraInsurancePriceBruttoPreselect: DEMO_ZUSATZVERSICHERUNG.standard,
          extraInsurancePremiumPriceBruttoPreselect: DEMO_ZUSATZVERSICHERUNG.premium,
        },
        insuranceCover: grenzen,
      } : {}),
    // Die Referenzaussagen spiegeln die echten Gegenstücke: GLS/DPD übermitteln die Referenz seit dem Portal-
    // Referenzauftrag (2026-11-06), ihr Druck ist nicht belegt (Standard „übermittelt"); DHL Express mit belegtem Druck
    // (Staging-Etiketten bis 17 Zeichen). Kein echtes Angebot sagt mehr „erscheint nicht auf dem Versandlabel".
    angebot("DEMO0000000000000000000000000003", "gls", "GLS", "BusinessParcel", preis(6.4, 0.33), ausland ? [2, 4] : [1, 3],
      { bookable: false, unavailableReason: "price_inputs_required", priceCompleteness: "indicative", requiredPriceInputs: ["deliveryIsResidential"] }),
    angebot("DEMO0000000000000000000000000004", "dpd", "DPD", "Classic", preis(7.1, 0.35), ausland ? [2, 3] : [1, 2]),
    angebot("DEMO0000000000000000000000000005", "dhlexpress", "DHL Express", ausland ? "Express Worldwide" : "Domestic Express 12:00", preis(24.5, 0.9), [1, 1],
      { deliveryProjection: { kind: "estimated", dateMin: isoDatum(zustellung(1)), dateMax: isoDatum(zustellung(1)), timeUntil: ausland ? null : "12:00" },
        referenceOnLabel: "printed", referenceLabelVerifiedLength: 17 }),
  ];
  return {
    ceShipmentId: 7100 + Math.floor(g * 10) % 50,
    tariffs: tarife,
    availableShippingModes: ["standard", "express"],
    sourceCoverage: "complete",
    publicCarriers: [{ id: "dhl", name: "DHL" }, { id: "ups", name: "UPS" }, { id: "gls", name: "GLS" }, { id: "dpd", name: "DPD" }, { id: "dhlexpress", name: "DHL Express" }],
    customsRequired: false,
    fromCountryCode: "DE",
    toCountryCode: ziel,
    exportDeclaration: null,
  };
}

/** Gemeinsam oder einzeln: dieselben Beispielpreise, einmal für alle Pakete und einmal je Paket. Vorbereiten lässt sich
 *  in der Demo nichts (`guided: false`); Kennung und Beträge sind Beispielwerte. */
export function demoVergleich(anfrage) {
  const arten = demoPaketzeilen(anfrage || {}).map((p) => ({ weight: zahl(p.weight), length: zahl(p.length), width: zahl(p.width), height: zahl(p.height), count: Math.max(1, Number(p.quantity) || 1) }));
  const anzahl = arten.reduce((s, a) => s + a.count, 0);
  if (anzahl < 2) return { available: false, reason: "single_parcel" };
  const ups = (a) => demoAngebote(a).tariffs.find((t) => t.publicCarrierId === "ups");
  const alle = ups(anfrage);
  const cent = (n) => Math.round(n * 100);
  const summe = (liste) => liste.reduce((s, [t, n]) => ({ netCents: s.netCents + n * cent(t.netPrice), vatCents: s.vatCents + n * cent(t.vatAmount), grossCents: s.grossCents + n * cent(t.finalPrice) }),
    { netCents: 0, vatCents: 0, grossCents: 0 });
  const option = (kind, shipments, totals, groups) => ({
    optionKey: `demo-${kind}`, kind, shipments, totals, priceStatus: "estimate", extrapolated: kind !== "joint", collectionCostKnown: true, openInputs: [],
    lastDeliveryDateMin: alle.deliveryProjection.dateMin, lastDeliveryDateMax: alle.deliveryProjection.dateMax, deliveryEstimated: true,
    sameDaySurchargeNetCents: null, groups, guided: false,
  });
  const joint = option("joint", 1, summe([[alle, 1]]), [{ shipments: 1, parcelsPerShipment: anzahl }]);
  const separate = option("separate", anzahl, summe(arten.map((a) => [ups({ ...anfrage, packages: { packageLines: [{ ...a, quantity: 1 }] } }), a.count])),
    arten.map((a) => ({ shipments: a.count, parcelsPerShipment: 1 })));
  const netCents = joint.totals.netCents - separate.totals.netCents;
  let nr = 0;
  return {
    available: true, comparisonId: "de".repeat(16), expiresAt: new Date(Date.now() + 25 * 60000).toISOString(),
    parcels: { count: anzahl, types: arten.map((a) => ({ ...a, positions: Array.from({ length: a.count }, () => ++nr) })) },
    coverage: { status: "partial", quotedGroups: 1 + arten.length, possibleGroups: null, failedGroups: 0 },
    booking: { enabled: false, needsDetails: false, maxShipments: null },
    comparisons: [{
      key: "demo-ups", serviceLabel: "UPS Standard", publicCarrierId: "ups", fulfillmentMode: "pickup", collectionDate: alle.pickupDate.slice(0, 10), currency: "EUR",
      deviatesFromDate: false, recommended: netCents > 0 ? "separate" : "joint",
      difference: { status: "provisional", comparedKind: "separate", netCents, grossCents: joint.totals.grossCents - separate.totals.grossCents },
      joint, separate, grouped: null,
    }],
  };
}

// ── Zustand dieser Seitenladung ─────────────────────────────────────────────────────────────────────────────
let zustand = null;
function z() {
  if (!zustand) {
    const sendungsliste = sendungen();
    const rechnungsliste = rechnungen(sendungsliste);
    zustand = {
      konto: konto(),
      adressen: ADRESSEN(),
      absicherung: new Map(),
      lieferadresse: new Map(),
      sendungen: sendungsliste,
      rechnungen: rechnungsliste,
      mitteilungen: mitteilungen(rechnungsliste),
      tickets: tickets(),
      lager: lagerAnlegen(empfaengerAus),
      formEntwuerfe: [
        formEntwurf(501, -1, 1, 3, { packageCount: 2, weight: 6.5, length: 40, width: 30, height: 25 }),
        formEntwurf(502, -4, 1, 4, { packageCount: 1, weight: 12, length: 60, width: 40, height: 40 }),
      ],
      angebote: new Map(),
      naechsteNummer: 48,
    };
  }
  return zustand;
}

/** Nur für Tests: frischer Ausgangsstand. */
export function demoZuruecksetzen() {
  zustand = null;
}

// ── Antworten ────────────────────────────────────────────────────────────────────────────────────────────────
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
const ausLager = ({ status, body }) => json(body, status);
function pdf(titel, nummer, zeilen) {
  return new Response(demoPdf({ titel, nummer, zeilen }), {
    status: 200,
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${(nummer || "Demo").replace(/[^A-Za-z0-9-]/g, "_")}-SIMULATION.pdf"` },
  });
}
const nichtVerfuegbar = () => json({ error: DEMO_TEXTE.nichtVerfuegbar, code: "DEMO_NOT_AVAILABLE" }, 409);

function koerper(optionen) {
  const b = optionen && optionen.body;
  if (typeof b !== "string") return {};
  try { return JSON.parse(b) || {}; } catch { return {}; }
}

// Kennzahlen und Filter der Demo (E1–E4): aus den Feldern der Zeile — wie im Server zählen dieselben Regeln die Karte und
// filtern die Liste, damit auch hier Zahl und Liste übereinstimmen. Die Demo kennt keine Stornierung und kein altes Tracking.
const DEMO_KENNZAHLEN = {
  active: (s) => s.is_active === true,
  in_transit: (s) => s.customer_status === "in_transit",
  delivered_this_month: (s) => s.delivered_this_month === true,
  delayed: (s) => s.is_delayed === true,
};

// Dasselbe Aggregat wie der Server (stats von GET /kunde/shipments).
function statistik(liste) {
  const jetzt = Date.now();
  const zahl = (k) => liste.filter(DEMO_KENNZAHLEN[k]).length;
  return {
    total: liste.length,
    active: zahl("active"),
    in_transit: zahl("in_transit"),
    delivered_this_month: zahl("delivered_this_month"),
    delayed: zahl("delayed"),
    new_24h: liste.filter((s) => DEMO_KENNZAHLEN.active(s) && jetzt - new Date(s.created_at).getTime() < 86400000).length,
    test_bookings: 0,
  };
}

function rechnungsSumme(liste) {
  const offen = liste.filter(RECHNUNGSFILTER.open);
  const faellig = offen.map((r) => r.due_date).sort();
  return { open_count: offen.length, open_amount: runde(offen.reduce((s, r) => s + r.gross_amount, 0)),
    overdue_count: offen.filter(RECHNUNGSFILTER.overdue).length, next_due_date: faellig[0] || null, currency: "EUR" };
}

// Rechnungsfilter wie am Server: überfällig ist ein Teil von offen.
const RECHNUNGSFILTER = {
  open: (r) => r.status !== "paid",
  overdue: (r) => r.status !== "paid" && r.is_overdue,
  paid: (r) => r.status === "paid",
};

const CARRIER_NAME = { dhl: "DHL", ups: "UPS", dpd: "DPD", gls: "GLS", dhlexpress: "DHL Express" };

/** Sendungszeile ohne den internen Verlauf der Demo. */
const alsZeile = ({ _verlauf, ...zeile }) => zeile;

function trackingAntwort(sendung) {
  const ereignisse = sendung._verlauf.filter((e) => e.wann.getTime() <= Date.now())
    .map(({ wann, ...e }) => ({ ...e, dateTime: { date: isoDatum(wann), time: uhrzeit(wann) } }));
  const stand = sendung.tracking_status;
  const carrier = CARRIER_NAME[sendung.selected_carrier];
  return {
    shipmentId: sendung.id, tracking: null, trackingAvailable: true, trackingNumber: sendung.tracking_number,
    trackingReferences: [sendung.tracking_number], trackingStatus: stand, trackingStatusText: ereignisse[ereignisse.length - 1].description,
    carrier, carrierTrackingPage: null, liveTracking: true, source: "live",
    trackingLegs: [{ carrier, trackingReference: sendung.tracking_number, status: stand, carrierTrackingPage: null, events: ereignisse }],
  };
}

function dokumente(sendung) {
  const pfad = (n) => `/api/shipments/${sendung.id}/documents/${n}/download`;
  const ls = lieferscheinZeile(sendung).effective;
  return {
    shipmentId: sendung.id,
    documents: [
      { type: "LABEL", category: "SHIPPING", status: "ready", label: "Versandlabel (A4)", downloadPath: pfad(1), carrierReference: sendung.tracking_number, labelSize: "a4" },
      ...(ls ? [{ type: "DELIVERY_NOTE", category: "SHIPPING", status: "ready", label: "Lieferschein", number: ls.number, source: ls.source,
        origin: ls.origin, downloadPath: `/api/shipments/${sendung.id}/delivery-note` }] : []),
      { type: "ORDER_CONFIRMATION", category: "BUSINESS", status: "ready", label: "Auftragsbestätigung", number: sendung.order_confirmation_number, downloadPath: pfad(2) },
    ],
  };
}

// ── Lieferscheine ────────────────────────────────────────────────────────────────────────────────────────────
// Feste Beispielzustände je Sendung, damit die Übersicht jede Art zeigt: ConfidaraExpress-Lieferschein (nachträglich
// erstellt — das Demokonto steht auf „Keine Lieferscheine“), eigene Fassung hochgeladen oder aus der Vorlage, ein
// ersetzter und zurückgezogener Stand, keiner. Eine in der Demo gebuchte Sendung hat keinen. Form wie der Server
// (Backend §21: Übersicht, Verlauf, Vorlage); welcher gilt, folgt derselben Regel — neueste eigene Fassung, die nicht
// zurückgezogen ist, sonst ConfidaraExpress, sonst keiner.
const LS_BEISPIELE = {
  7007: { positionen: true, confidara: "SIM-LS26-00019" },
  7006: { positionen: true, confidara: "SIM-LS26-00018", eigen: [{ version: 1, origin: "upload", number: "LS-58421", tage: 0 }] },
  7005: { positionen: false },
  7004: { positionen: true, eigen: [{ version: 1, origin: "template", number: "SIM-LS26-00017", tage: -2 }] },
  7003: { positionen: true, confidara: "SIM-LS26-00016" },
  7002: { positionen: false, eigen: [
    { version: 1, origin: "upload", number: "LS-58390", tage: -8 },
    { version: 2, origin: "upload", number: "LS-58390-B", tage: -7, zurueckgezogen: -6 },
  ] },
  7001: { positionen: true },
};
const LS_GRENZEN = Object.freeze({ maxVersions: 20, maxBytes: 5 * 1024 * 1024, maxPages: 20, numberMaxLength: 64 });

function lieferscheinZeile(s) {
  const b = LS_BEISPIELE[s.id] || { positionen: false };
  const roh = (b.eigen || []).map((v) => ({
    version: v.version, origin: v.origin, number: v.number || null, createdAt: zeitstempel(v.tage, 11), createdVia: "customer",
    withdrawnAt: v.zurueckgezogen != null ? zeitstempel(v.zurueckgezogen, 15) : null, available: true,
    pageCount: v.origin === "upload" ? 1 : null, sizeBytes: v.origin === "upload" ? 86 * 1024 : null,
  }));
  const gilt = [...roh].reverse().find((v) => !v.withdrawnAt) || null;
  const effective = gilt
    ? { source: "own", origin: gilt.origin, version: gilt.version, number: gilt.number, date: gilt.createdAt, createdVia: gilt.createdVia }
    : b.confidara ? { source: "confidara", origin: "confidara", version: null, number: b.confidara, date: s.booked_at, createdVia: "customer" }
      : null;
  const platz = roh.length < LS_GRENZEN.maxVersions;
  return {
    b, effective,
    versionen: roh.map((v) => ({ ...v, effective: Boolean(gilt && gilt.version === v.version) })),
    actions: { canUpload: platz, canCreateConfidara: b.positionen && !b.confidara, canCreateFromTemplate: b.positionen && platz, hasItems: b.positionen },
  };
}

function lieferscheinEmpfaenger(s) {
  const a = s.recipient_address;
  return a ? { company: a.company || null, fullName: a.fullName || null, city: a.city || null, country: a.country || null } : null;
}

function lieferscheinUebersicht(query) {
  const q = String(query.get("q") || "").trim().toLowerCase();
  const quelle = String(query.get("source") || "");
  const items = z().sendungen.map((s) => {
    const zl = lieferscheinZeile(s);
    return {
      shipmentId: String(s.id), status: s.status, bookedAt: s.booked_at, orderConfirmationNumber: s.order_confirmation_number || null,
      orderNumber: null, recipient: lieferscheinEmpfaenger(s), externalDeliveryNoteNumber: null, effective: zl.effective,
      hasConfidara: Boolean(zl.b.confidara), confidaraNumber: zl.b.confidara || null, versionCount: zl.versionen.length, actions: zl.actions,
    };
  }).filter((r) => {
    if (quelle === "own" && !(r.effective && r.effective.source === "own")) return false;
    if (quelle === "confidara" && !(r.effective && r.effective.source === "confidara")) return false;
    if (quelle === "none" && r.effective) return false;
    if (!q) return true;
    const zl = LS_BEISPIELE[r.shipmentId] || {};
    const texte = [r.orderConfirmationNumber, r.confidaraNumber, r.recipient && r.recipient.company, r.recipient && r.recipient.fullName,
      r.recipient && r.recipient.city, ...(zl.eigen || []).map((v) => v.number)];
    return texte.some((t) => typeof t === "string" && t.toLowerCase().includes(q));
  });
  return { items, nextCursor: null, templateActive: true, limits: LS_GRENZEN };
}

function lieferscheinVerlauf(s) {
  const zl = lieferscheinZeile(s);
  return {
    shipment: { id: String(s.id), status: s.status, bookedAt: s.booked_at, orderConfirmationNumber: s.order_confirmation_number || null,
      orderNumber: null, recipient: lieferscheinEmpfaenger(s), externalDeliveryNoteNumber: null },
    effective: zl.effective,
    confidara: zl.b.confidara ? { number: zl.b.confidara, issuedAt: s.booked_at, createdVia: "customer",
      effective: Boolean(zl.effective && zl.effective.source === "confidara") } : null,
    versions: zl.versionen,
    actions: zl.actions,
    limits: LS_GRENZEN,
  };
}

function lieferscheinPdf(s, art, nummer) {
  return pdf(`${art} (Beispiel)`, nummer || s.order_confirmation_number, [
    `Sendung ${s.order_confirmation_number} · ${CARRIER_NAME[s.selected_carrier] || ""}`,
    "Dieses Dokument ist ein Beispiel. Es ist kein gültiger Lieferschein.",
  ]);
}

// Briefpapier-Vorlage des Demokontos: aktiv, zwei Seiten (Erst- und Folgeseite), Vorgabeabstände. Nur Metadaten.
const LS_VORLAGE = () => ({
  draft: null,
  active: { pageCount: 2, sizeBytes: 184 * 1024, areas: { topFirstMm: 45, topNextMm: 30, bottomMm: 25 }, createdAt: zeitstempel(-20, 10),
    activatedAt: zeitstempel(-20, 11), available: true },
  limits: { maxBytes: 3 * 1024 * 1024, maxPages: 2, areas: { topFirstMm: { min: 15, max: 140 }, topNextMm: { min: 15, max: 140 },
    bottomMm: { min: 10, max: 80 } }, defaults: { topFirstMm: 45, topNextMm: 30, bottomMm: 25 } },
});

// ── Zusatzversicherung und Art der Lieferadresse (nur Beispielwerte, siehe oben) ─────────────────────────────
function summen(net, vat, gross, zusatz = 0) {
  return { customerShippingNet: net, shippingVat: vat, customerShippingGross: gross, insuranceGross: zusatz,
    customerTotalNet: runde(net + zusatz), customerTotalGross: runde(gross + zusatz) };
}

/** POST /api/insurance/reprice — Stufenmodell. Kein Angebot mit Zusatzversicherung → wie der Server: abgelehnt. */
function neubepreisung(body) {
  const st = z();
  const angebot = st.angebote.get(body.offerId) || null;
  const typ = body.insuranceType;
  const zusatz = typ === "none" ? 0 : DEMO_ZUSATZVERSICHERUNG[typ];
  if (!angebot || angebot.insuranceAvailable !== true || typeof zusatz !== "number") return nichtVerfuegbar();
  st.absicherung.set(body.offerId, typ);
  return json({ selectedInsurance: typ, totals: summen(angebot.netPrice, angebot.vatAmount, angebot.finalPrice, zusatz) });
}

function lieferadressStand(st, offerId) {
  if (!st.lieferadresse.has(offerId)) st.lieferadresse.set(offerId, { revision: 0, optionsId: null, bound: null });
  return st.lieferadresse.get(offerId);
}
/** Grundpreis (vor einer Bindung der Angebotspreis) und Privatpreis = Grundpreis + Beispielzuschlag. */
function lieferadressPreise(angebot) {
  const basis = { net: angebot.basisNet ?? angebot.netPrice, vat: angebot.basisVat ?? angebot.vatAmount, gross: angebot.basisGross ?? angebot.finalPrice };
  const privat = { net: runde(basis.net + DEMO_PRIVATZUSCHLAG.net), vat: runde(basis.vat + DEMO_PRIVATZUSCHLAG.vat), gross: runde(basis.gross + DEMO_PRIVATZUSCHLAG.gross) };
  return { basis, privat };
}
const braucheLieferadresse = (angebot) => Array.isArray(angebot.requiredPriceInputs) && angebot.requiredPriceInputs.includes("deliveryIsResidential");

/** POST /api/offers/price-input-options — beide Möglichkeiten mit Zuschlag und Summen, wie der Vertrag. */
function preisangabeOptionen(body) {
  const st = z();
  const angebot = st.angebote.get(body.offerId) || null;
  if (!angebot || !braucheLieferadresse(angebot)) return json({ error: "Angebot nicht gefunden.", code: "OFFER_NOT_FOUND" }, 404);
  const stand = lieferadressStand(st, body.offerId);
  if (Number(body.offerRevision ?? 0) !== stand.revision) {
    return json({ error: "Der Preis wurde aktualisiert.", code: "OFFER_PRICE_CONFLICT", offerRevision: stand.revision }, 409);
  }
  stand.optionsId = ("demo" + String(st.naechsteNummer) + "r" + String(stand.revision)).padEnd(32, "0");
  const { basis, privat } = lieferadressPreise(angebot);
  return json({
    offerId: body.offerId, offerRevision: stand.revision, optionsId: stand.optionsId,
    expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(), priceInput: "deliveryIsResidential", boundValue: stand.bound,
    options: [
      { value: false, surcharge: { net: 0, vat: 0, gross: 0 }, totals: summen(basis.net, basis.vat, basis.gross) },
      { value: true, surcharge: { ...DEMO_PRIVATZUSCHLAG }, totals: summen(privat.net, privat.vat, privat.gross) },
    ],
  });
}

/** POST /api/offers/price-inputs — bindet die Wahl; danach ist das Angebot buchbar und trägt den gebundenen Preis. */
function preisangabeBinden(body) {
  const st = z();
  const angebot = st.angebote.get(body.offerId) || null;
  if (!angebot || !braucheLieferadresse(angebot)) return json({ error: "Angebot nicht gefunden.", code: "OFFER_NOT_FOUND" }, 404);
  const stand = lieferadressStand(st, body.offerId);
  const wert = body.deliveryIsResidential === true;
  const { basis, privat } = lieferadressPreise(angebot);
  const preis = wert ? privat : basis;
  const antwort = (idempotent) => json({
    offerId: body.offerId, offerRevision: stand.revision, priceInputs: { deliveryIsResidential: wert },
    priceCompleteness: "complete",
    components: wert
      ? [{ type: "shipping_base", taxable: true, ...basis }, { type: "residential_delivery_surcharge", taxable: true, ...DEMO_PRIVATZUSCHLAG }]
      : [{ type: "shipping_base", taxable: true, ...basis }],
    totals: summen(preis.net, preis.vat, preis.gross),
    offer: { netPrice: preis.net, vatAmount: preis.vat, finalPrice: preis.gross, bookable: true, unavailableReason: null,
      priceCompleteness: "complete", insuranceAvailable: false, insuranceDetails: null },
    insuranceReset: false, idempotent,
  });
  if (stand.bound === wert && body.optionsId === stand.optionsId) return antwort(true);
  if (Number(body.offerRevision ?? 0) !== stand.revision) {
    return json({ error: "Der Preis wurde aktualisiert.", code: "OFFER_PRICE_CONFLICT", offerRevision: stand.revision }, 409);
  }
  if (body.optionsId !== stand.optionsId) return json({ error: "Die Angaben sind abgelaufen.", code: "PRICE_INPUT_OPTIONS_EXPIRED" }, 409);
  if (body.expectedShippingGross !== preis.gross) {
    return json({ error: "Bitte bestätigen Sie den Preis erneut.", code: "PRICE_CONFIRMATION_REQUIRED" }, 409);
  }
  stand.revision += 1;
  stand.bound = wert;
  st.angebote.set(body.offerId, {
    ...angebot, basisNet: basis.net, basisVat: basis.vat, basisGross: basis.gross,
    netPrice: preis.net, vatAmount: preis.vat, finalPrice: preis.gross, bookable: true, unavailableReason: null, priceCompleteness: "complete",
  });
  return antwort(false);
}

function sendungZu(id) {
  return z().sendungen.find((s) => String(s.id) === String(id)) || null;
}

/** Kennung des Demo-Kontos — die Buchungsseite übernimmt nur Angaben des angemeldeten Kontos. */
export const demoKontoId = () => z().konto.id;

/** Beispieladresse aus dem Adressbuch (Startzustand der Demo-Ziele). */
export const demoBeispieladresse = (id) => ({ ...z().adressen.find((a) => a.id === id) });

/** Preisberechnung der Demo: merkt sich die Angebote dieser Anfrage; eine frühere Auswahl gilt damit nicht mehr. */
export function demoBerechnen(anfrage) {
  const st = z();
  const antwort = demoAngebote(anfrage);
  st.lieferadresse.clear();
  st.absicherung.clear();
  st.angebote = new Map(antwort.tariffs.map((t) => [t.offerId, t]));
  st.anfrage = anfrage;
  return antwort;
}

const DEMO_KENNUNG = /^DEMO\d{28}$/;
const istBetrag = (n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n < 100000;

/**
 * Das Angebot, das die Buchungsseite gerade zeigt, gilt auch nach dem Neuladen: die Seite trägt es in ihrem
 * Verlaufseintrag, die Beispieldaten entstehen dagegen neu. Übernommen wird es unverändert, samt gebundener Art der
 * Lieferadresse — aber nur ein stimmiges Demo-Angebot. Sonst bleibt es unbekannt und die Buchung wird abgelehnt.
 */
export function demoAngebotMerken(tarif) {
  if (!tarif || typeof tarif !== "object" || !DEMO_KENNUNG.test(String(tarif.offerId)) || !Object.hasOwn(CARRIER_NAME, String(tarif.publicCarrierId))) return false;
  if (![tarif.netPrice, tarif.vatAmount, tarif.finalPrice].every(istBetrag) || runde(tarif.netPrice + tarif.vatAmount) !== runde(tarif.finalPrice)) return false;
  const st = z();
  const bekannt = st.angebote.get(tarif.offerId);
  if (bekannt && bekannt.finalPrice === tarif.finalPrice && bekannt.publicServiceName === tarif.publicServiceName) return true;
  const grund = Array.isArray(tarif.priceComponents) ? tarif.priceComponents.find((k) => k && k.type === "shipping_base") : null;
  const wahl = tarif.priceInputs && typeof tarif.priceInputs.deliveryIsResidential === "boolean" ? tarif.priceInputs.deliveryIsResidential : null;
  st.angebote.set(tarif.offerId, { ...tarif, ...(grund ? { basisNet: grund.net, basisVat: grund.vat, basisGross: grund.gross } : {}) });
  st.lieferadresse.set(tarif.offerId, { revision: Number.isSafeInteger(tarif.offerRevision) ? tarif.offerRevision : 0, optionsId: null, bound: wahl });
  st.absicherung.delete(tarif.offerId);
  return true;
}

/** Eine Buchung nimmt immer das gewählte Angebot zum gezeigten Preis — oder sie wird abgelehnt, nie ein Ersatzpreis. */
function buchen(body) {
  const st = z();
  const angebot = st.angebote.get(body.offerId) || null;
  if (!angebot || angebot.bookable !== true) {
    return json({ error: "Dieses Angebot ist nicht mehr verfügbar. Bitte berechnen Sie die Preise erneut.", code: "OFFER_NOT_BOOKABLE" }, 409);
  }
  if (typeof body.price_final === "number" && Math.abs(body.price_final - angebot.finalPrice) >= 0.005) {
    return json({ error: "Der Preis hat sich geändert.", code: "PRICE_CHANGED", oldPrice: body.price_final, newPrice: angebot.finalPrice }, 409);
  }
  // Wie der Server: Vor der Buchung zählt der Auftrag von jetzt, nicht der von der Preisberechnung.
  if (auftragsmengen(st.lager, st.anfrage && st.anfrage.inventory).ablehnung) {
    return json({ error: "Der Auftrag hat sich seit Ihrer Auswahl geändert. Es wurde nichts beauftragt.",
      code: st.anfrage.inventory.items ? "ORDER_REMAINDER_CHANGED" : "RESERVATION_CLAIMED" }, 409);
  }
  const nr = st.naechsteNummer++;
  const id = 7000 + nr;
  const laufend = String(nr).padStart(5, "0");
  const ab = `SIM-AB26-${laufend}`;
  const tracking = `DEMO${String(Date.now()).slice(-12)}`;
  // Zusatzversicherung nur, wo das Angebot sie trägt — dieselbe Bedingung wie die Neubepreisung oben.
  const zusatzTyp = body.insuranceSelection && body.insuranceSelection.type;
  const zusatz = angebot.insuranceAvailable === true && typeof DEMO_ZUSATZVERSICHERUNG[zusatzTyp] === "number" ? DEMO_ZUSATZVERSICHERUNG[zusatzTyp] : 0;
  const brutto = runde(angebot.finalPrice + zusatz);
  const jetzt = new Date();
  const partei = (p) => (p && typeof p === "object" ? { ...p } : null);
  const sendung = {
    id, status: "label_ready", selected_carrier: angebot.publicCarrierId, applied_tariff_display_name: angebot.publicServiceName || null,
    price_final: brutto, weight: zahl(body.weight) || null, created_at: jetzt.toISOString(), booked_at: jetzt.toISOString(),
    order_number: null, order_confirmation_number: ab, tracking_number: tracking,
    tracking_references: [tracking], tracking_status: "pending", requested_shipping_date: isoDatum(werktag(1)),
    cancellation_status: null, reference_number: typeof body.referenceNumber === "string" && body.referenceNumber ? body.referenceNumber : null,
    package_lines: null, sender_address: partei(body.sender), recipient_address: partei(body.recipient),
    delivered_at: null, delivered_this_month: false, delivery_date_max: angebot.deliveryProjection ? angebot.deliveryProjection.dateMax : null, last_tracked_at: null,
    customer_status: "label_ready", is_active: true, is_delayed: false, tracking_stale: false, is_test_booking: false,
    _verlauf: [ereignis("pending", ANGEKUENDIGT, (body.sender && body.sender.city) || "Stuttgart", jetzt)],
  };
  st.sendungen.unshift(sendung);
  if (st.anfrage && st.anfrage.inventory) {
    versandAbgang(st.lager, st.anfrage.inventory, sendung);
    st.anfrage = { ...st.anfrage, inventory: null };
  }
  const rechnungsnummer = `SIM-TB26-${laufend}`;
  st.rechnungen.unshift({ id: 100 + nr, invoice_number: rechnungsnummer, status: "open", is_overdue: false, gross_amount: brutto, currency: "EUR",
    issued_at: jetzt.toISOString(), due_date: isoDatum(tagVerschoben(7)), document_status: "ready", download_available: true,
    is_test_document: true, invoice_test_phase: true });
  return json({
    message: "Sendung gebucht (Simulation)", ceShipmentId: id, trackingNumber: tracking, labelUrl: null,
    invoiceNumber: rechnungsnummer, invoicingPhase: "test_phase", amount: brutto, billingMode: "single", testBooking: true,
    labelStatus: "available", labelRetrievable: true, orderConfirmation: { number: ab },
    shippingDocuments: [
      { type: "LABEL", ordinal: 1, label: "Versandlabel (A4)", downloadPath: `/api/shipments/${id}/documents/1/download`, carrierReference: tracking, labelSize: "a4" },
    ],
  }, 201);
}

// ── Der Router ───────────────────────────────────────────────────────────────────────────────────────────────
function route(methode, pfad, query, optionen) {
  const st = z();
  const body = methode === "GET" ? {} : koerper(optionen);
  let m;

  // Konto und Anmeldung. `accountManager: null` (v2.90): Die öffentliche Demo zeigt den allgemeinen Kundenservice —
  // keine echte Person, kein Foto, keine persönlichen Kontaktdaten.
  if (pfad === "/kundenbereich") return json({ user: st.konto, bookingProfile: { complete: true, missingFields: [] }, companyLogo: null, pendingEmailChange: null, accountManager: null });
  if (pfad === "/kunde/profil") {
    if (methode === "GET") return json({ user: st.konto });
    // Wie der Server: der Stand des Versandvolumens wandert nur bei einem geänderten Wert mit.
    const neuesVolumen = typeof body.monthly_shipment_volume === "string" && body.monthly_shipment_volume !== st.konto.monthly_shipment_volume;
    Object.assign(st.konto, Object.fromEntries(Object.entries(body).filter(([k]) => typeof k === "string")));
    if (neuesVolumen) st.konto.monthly_shipment_volume_updated_at = new Date().toISOString();
    return json({ user: st.konto, message: "Gespeichert (Demo)" });
  }
  if (pfad === "/kunde/password" || pfad.startsWith("/api/kunde/email-change") || pfad === "/api/kunde/company-logo") {
    if (methode === "GET") return json({ error: "Kein Logo" }, 404);
    return nichtVerfuegbar();
  }
  // Vereinbarung zur Auftragsverarbeitung: In der Demo wird nichts gespeichert, also gibt es nichts zu bestätigen.
  if (pfad === "/api/kunde/data-processing-agreement") {
    return json({ offered: null, inForce: null, history: [], blocked: { orders: null, deliveryNotes: null, contacts: null } });
  }
  if (pfad === "/kunde/credit") {
    const offen = rechnungsSumme(st.rechnungen).open_amount;
    return json({ credit: { limit: 2000, open: offen, reserved: 0, available: runde(2000 - offen), exhausted: false, currency: "EUR" } });
  }
  // „Ihre Versanddienstleister“ (G2): Beispieldaten in der Form der Serverantwort — die Carrier der Beispielsendungen.
  if (pfad === "/kunde/carriers") {
    return json({ carriers: [
      { id: "ups", name: "UPS" }, { id: "dhl", name: "DHL Express" }, { id: "dpd", name: "DPD" },
      { id: "gls", name: "GLS" }, { id: "tnt", name: "TNT" },
    ] });
  }
  if (pfad === "/kunde/consolidated-invoice/current") return json({ active: false });
  // P5: Antrag auf Sammelrechnung — die Demo zeigt den Ausgangszustand eines Kontos ohne Antrag.
  if (pfad === "/kunde/billing-mode-requests/current" || pfad === "/kunde/billing-mode-requests") {
    if (methode !== "GET" || pfad !== "/kunde/billing-mode-requests/current") return nichtVerfuegbar();
    return json({ request: null, billingMode: st.konto.billing_mode === "consolidated_7d" ? "consolidated_7d" : "single",
      billingCapabilities: { consolidated7dAvailable: false } });
  }

  // Lieferscheine: Übersicht, Verlauf, Fassungen und Vorlage lesen; Ansehen und Herunterladen liefern SIMULATION-PDFs.
  // Hochladen, Erstellen, Zurückziehen und die Vorlage ändern gibt es in der Demo nicht — nie ein stiller Erfolg.
  if (pfad === "/api/kunde/delivery-notes") return methode === "GET" ? json(lieferscheinUebersicht(query)) : nichtVerfuegbar();
  if (pfad === "/api/kunde/delivery-note-template") return methode === "GET" ? json(LS_VORLAGE()) : nichtVerfuegbar();
  if (pfad.startsWith("/api/kunde/delivery-note-template/")) {
    if (methode === "GET" && /^\/api\/kunde\/delivery-note-template\/(active|draft)\/preview$/.test(pfad)) {
      return pdf("Lieferschein auf Briefpapier (Muster)", "SIM-LS-MUSTER", [
        "40 Musterpositionen auf dem Briefpapier des Demokontos.",
        "Dieses Dokument ist ein Beispiel. Es ist kein gültiger Lieferschein.",
      ]);
    }
    return methode === "GET" ? json({ error: DEMO_TEXTE.nichtVerfuegbar }, 404) : nichtVerfuegbar();
  }
  if ((m = pfad.match(/^\/api\/shipments\/(\d+)\/delivery-notes(\/confidara|\/versions\/\d{1,2}|\/.*)?$/))) {
    const s = sendungZu(m[1]);
    if (!s) return json({ error: "Nicht gefunden", code: "DELIVERY_NOTE_NOT_FOUND" }, 404);
    if (methode !== "GET") return nichtVerfuegbar();
    const zl = lieferscheinZeile(s);
    if (!m[2]) return json(lieferscheinVerlauf(s));
    if (m[2] === "/confidara") {
      return zl.b.confidara ? lieferscheinPdf(s, "Lieferschein", zl.b.confidara) : json({ error: "Nicht gefunden", code: "DELIVERY_NOTE_NOT_FOUND" }, 404);
    }
    const v = m[2].startsWith("/versions/") ? zl.versionen.find((x) => String(x.version) === m[2].slice("/versions/".length)) : null;
    if (!v) return json({ error: "Diese Fassung des Lieferscheins gibt es nicht.", code: "DELIVERY_NOTE_VERSION_NOT_FOUND" }, 404);
    return lieferscheinPdf(s, v.origin === "template" ? "Lieferschein auf Briefpapier" : "Eigener Lieferschein", v.number);
  }
  // Der maßgebliche Lieferschein: gibt es keinen, antwortet die Demo wie der Server mit 404.
  if ((m = pfad.match(/^\/api\/shipments\/(\d+)\/delivery-note$/))) {
    const s = sendungZu(m[1]);
    const eff = s ? lieferscheinZeile(s).effective : null;
    if (!eff) return json({ error: "Für diese Sendung liegt kein Lieferschein vor.", code: "DELIVERY_NOTE_NOT_FOUND" }, 404);
    return lieferscheinPdf(s, eff.source === "own" ? (eff.origin === "template" ? "Lieferschein auf Briefpapier" : "Eigener Lieferschein") : "Lieferschein", eff.number);
  }

  // Sendungen
  if (pfad === "/kunde/shipments") {
    // Kennzahlfilter wie im Server: nur die vier Schlüssel, sonst 400; Trefferzahl = Zahl der Karte. Die Seite hat höchstens
    // `limit` Zeilen (1–100, Standard 50) — das Detailfenster fragt mit limit=5 nur die neuesten an.
    const kpi = query.get("kpi");
    // Genau eine Sendung (Verknüpfung aus einem Auftrag): wie der Server ohne weitere Filter, unbekannt = leere Liste.
    if (query.has("id")) {
      if (!/^[1-9][0-9]{0,14}$/.test(query.get("id")) || kpi || query.get("cursor")) return json({ error: "id: ungültiger Filter", code: "SHIPMENTS_ID_INVALID" }, 400);
      const treffer = st.sendungen.filter((s) => String(s.id) === query.get("id"));
      return json({ shipments: treffer.map(alsZeile), stats: statistik(st.sendungen), nextCursor: null, filter: { id: Number(query.get("id")), total: treffer.length } });
    }
    if (kpi) {
      if (!Object.prototype.hasOwnProperty.call(DEMO_KENNZAHLEN, kpi)) return json({ error: "kpi: unbekannter Filter", code: "SHIPMENTS_KPI_INVALID" }, 400);
      // Wie der Server (lib/keysetCursor.js): fehlt `limit`, gilt 50; sonst nur eine Ganzzahl von 1 bis 100, alles andere 400.
      const roh = query.get("limit");
      const limit = roh === null || roh === "" ? 50 : /^\d{1,4}$/.test(roh) ? Number(roh) : NaN;
      if (!(limit >= 1 && limit <= 100)) return json({ error: "limit: muss zwischen 1 und 100 liegen", code: "SHIPMENTS_LIMIT_INVALID" }, 400);
      const treffer = st.sendungen.filter(DEMO_KENNZAHLEN[kpi]);
      return json({ shipments: treffer.slice(0, limit).map(alsZeile), stats: statistik(st.sendungen), nextCursor: null, filter: { kpi, total: treffer.length } });
    }
    return json({ shipments: st.sendungen.map(alsZeile), stats: statistik(st.sendungen), nextCursor: null });
  }
  if ((m = pfad.match(/^\/api\/shipments\/(\d+)\/tracking$/))) {
    const s = sendungZu(m[1]);
    return s ? json(trackingAntwort(s)) : json({ error: "Sendung nicht gefunden" }, 404);
  }
  if ((m = pfad.match(/^\/api\/tracking\/public\/(.+)$/))) {
    const s = st.sendungen.find((x) => x.tracking_number === decodeURIComponent(m[1]));
    if (!s) return json({ error: "Sendung nicht gefunden" }, 404);
    const { shipmentId, trackingReferences, ...offen } = trackingAntwort(s);
    return json(offen);
  }
  if ((m = pfad.match(/^\/api\/shipments\/(\d+)\/documents$/))) {
    const s = sendungZu(m[1]);
    return s ? json(dokumente(s)) : json({ error: "Sendung nicht gefunden" }, 404);
  }
  if ((m = pfad.match(/^\/api\/shipments\/(\d+)\/(documents\/\d+\/download|label|order-confirmation|delivery-note)$/))) {
    const s = sendungZu(m[1]);
    const art = m[2].includes("order-confirmation") || m[2].endsWith("/2/download") ? "Auftragsbestätigung"
      : m[2].includes("delivery-note") ? "Lieferschein" : "Versandlabel";
    return pdf(`${art} (Beispiel)`, s ? s.order_confirmation_number : "", [
      s ? `Sendung ${s.order_confirmation_number} · ${CARRIER_NAME[s.selected_carrier] || ""}` : "Beispielsendung",
      s ? `Trackingnummer ${s.tracking_number}` : "",
      "Dieses Dokument ist ein Beispiel. Es ist kein gültiges Versanddokument.",
    ]);
  }
  if ((m = pfad.match(/^\/api\/shipments\/(\d+)\/cancellation-request$/))) {
    const s = sendungZu(m[1]);
    if (s) s.cancellation_status = "requested";
    return json({ cancellationRequest: { id: 1, status: "requested" } }, 201);
  }
  if ((m = pfad.match(/^\/api\/shipments\/(\d+)\/commercial-invoice$/))) return json({ present: false, document: null });

  // Rechnungen
  if (pfad === "/kunde/invoices") {
    const status = query.get("status") || "";
    if (status && !Object.hasOwn(RECHNUNGSFILTER, status)) return json({ error: "status: unbekannter Filter", code: "INVOICES_STATUS_INVALID" }, 400);
    const treffer = status ? st.rechnungen.filter(RECHNUNGSFILTER[status]) : st.rechnungen;
    return json({ invoices: treffer, summary: rechnungsSumme(st.rechnungen), nextCursor: null, ...(status ? { filter: { status, total: treffer.length } } : {}) });
  }
  if ((m = pfad.match(/^\/kunde\/invoices\/(\d+)\/pdf$/))) {
    const r = st.rechnungen.find((x) => String(x.id) === m[1]);
    return pdf("Rechnung (Beispiel)", r ? r.invoice_number : "", [
      r ? `Betrag ${String(r.gross_amount.toFixed(2)).replace(".", ",")} EUR (Beispiel)` : "",
      "Diese Rechnung ist ein Beispiel. Sie begründet keine Forderung.",
    ]);
  }

  // Mitteilungen
  if (pfad === "/kunde/notifications/unread-count") return json({ unreadCount: st.mitteilungen.filter((n) => !n.readAt).length, snapshotAt: new Date().toISOString() });
  if (pfad === "/kunde/notifications/mark-read") {
    for (const n of st.mitteilungen) n.readAt = n.readAt || new Date().toISOString();
    return json({ updated: st.mitteilungen.length, unreadCount: 0 });
  }
  if (pfad === "/kunde/notifications") return json({ notifications: st.mitteilungen, unreadCount: st.mitteilungen.filter((n) => !n.readAt).length, snapshotAt: new Date().toISOString(), pagination: {} });

  // Support
  if (pfad === "/kunde/support-requests") {
    if (methode === "POST") {
      const nr = st.tickets.length + 13;
      const ticket = { id: nr, ticketNumber: `SIM-SUP26-000${nr}`, subject: body.subject || "Anfrage", category: body.category || "other", status: "open",
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), shipmentId: body.shipmentId || null,
        messages: [{ id: nr * 10, authorRole: "customer", body: body.message || "", createdAt: new Date().toISOString() }] };
      st.tickets.unshift(ticket);
      return json({ supportRequest: { id: ticket.id, ticketNumber: ticket.ticketNumber, category: ticket.category, status: "open" } }, 201);
    }
    const liste = st.tickets.map(({ messages, ...t }) => ({ ...t, messageCount: messages.length }));
    return json({ supportRequests: liste, tickets: liste, items: liste });
  }
  if ((m = pfad.match(/^\/kunde\/support-requests\/(\d+)(\/messages|\/viewed)?$/))) {
    const t = st.tickets.find((x) => String(x.id) === m[1]);
    if (!t) return json({ error: "Nicht gefunden" }, 404);
    if (m[2] === "/viewed") return json({ ok: true });
    if (m[2] === "/messages") {
      const n = { id: Date.now(), authorRole: "customer", body: body.message || "", createdAt: new Date().toISOString() };
      t.messages.push(n);
      t.updatedAt = n.createdAt;
      return json({ message: n }, 201);
    }
    const { messages, ...kopf } = t;
    return json({ supportRequest: kopf, messages });
  }

  // Adressbuch
  // Eine neue Standardadresse löst die bisherige ab.
  const standardAbloesen = () => ["isDefaultSender", "isDefaultRecipient"].forEach((feld) => {
    if (body?.[feld] === true) st.adressen.forEach((a) => { a[feld] = false; });
  });
  if (pfad === "/api/kunde/addresses") {
    if (methode === "POST") {
      standardAbloesen();
      const neu = adresse(Math.max(0, ...st.adressen.map((a) => a.id)) + 1, body);
      st.adressen.push(neu);
      return json({ address: adresseAlsApi(neu) }, 201);
    }
    const q = String(query.get("q") || "").trim().toLowerCase();
    const rolle = query.get("role");
    const felder = (a) => [a.label, a.company, a.firstName, a.lastName, a.contactName, a.city, a.postalCode, a.streetAndNumber].join(" ").toLowerCase();
    let liste = st.adressen.filter((a) => !q || felder(a).includes(q));
    if (rolle === "sender") liste = liste.filter((a) => a.role === "sender" || a.role === "both");
    if (rolle === "recipient") liste = liste.filter((a) => a.role === "recipient" || a.role === "both");
    if (query.get("favorite") === "true") liste = liste.filter((a) => a.favorite);
    if (query.get("default") === "sender") liste = liste.filter((a) => a.isDefaultSender);
    if (query.get("default") === "recipient") liste = liste.filter((a) => a.isDefaultRecipient);
    const grenze = Number(query.get("limit")) || liste.length;
    return json({ items: liste.slice(0, grenze).map(adresseAlsApi), nextCursor: null });
  }
  if ((m = pfad.match(/^\/api\/kunde\/addresses\/(\d+)$/))) {
    const i = st.adressen.findIndex((a) => String(a.id) === m[1]);
    if (i < 0) return json({ error: "Nicht gefunden" }, 404);
    if (methode === "DELETE") { st.adressen.splice(i, 1); return new Response(null, { status: 204 }); }
    if (methode === "PUT" || methode === "PATCH") { standardAbloesen(); st.adressen[i] = { ...st.adressen[i], ...body, id: st.adressen[i].id }; }
    return json({ address: adresseAlsApi(st.adressen[i]) });
  }

  // Entwürfe
  if (pfad === "/api/kunde/drafts") return json({ items: [], nextCursor: null });
  if ((m = pfad.match(/^\/api\/kunde\/drafts\/(\d+)(\/save)?$/))) {
    if (methode === "DELETE") return new Response(null, { status: 204 });
    if (m[2]) return json({ saved: true, id: Number(m[1]) });
    return json({ error: "Nicht gefunden" }, 404);
  }
  if (pfad === "/api/kunde/form-drafts") {
    if (methode === "POST") {
      const neu = { id: Date.now(), ...body, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), version: 1 };
      st.formEntwuerfe.unshift(neu);
      return json({ draft: neu }, 201);
    }
    return json({ drafts: st.formEntwuerfe, nextCursor: null });
  }
  if ((m = pfad.match(/^\/api\/kunde\/form-drafts\/(\d+)$/))) {
    const i = st.formEntwuerfe.findIndex((d) => String(d.id) === m[1]);
    if (i < 0) return json({ error: "Nicht gefunden" }, 404);
    if (methode === "DELETE") { st.formEntwuerfe.splice(i, 1); return new Response(null, { status: 204 }); }
    if (methode === "PATCH") st.formEntwuerfe[i] = { ...st.formEntwuerfe[i], ...body, updatedAt: new Date().toISOString(), version: (st.formEntwuerfe[i].version || 1) + 1 };
    return json({ draft: st.formEntwuerfe[i] });
  }

  // Lager und Aufträge
  const lg = st.lager;
  if (pfad === "/api/kunde/inventory/overview") return ausLager(lagerUebersicht(lg));
  if (pfad === "/api/kunde/warehouses") return methode === "GET" ? json({ warehouses: lg.warehouses, nextCursor: null }) : nichtVerfuegbar();
  if ((m = pfad.match(/^\/api\/kunde\/warehouses\/(\d+)(\/locations)?$/))) {
    if (m[2]) return methode === "GET" ? json({ locations: [], nextCursor: null }) : nichtVerfuegbar();
    return methode === "GET" ? json({ warehouse: lg.warehouses[0] }) : nichtVerfuegbar();
  }
  if (pfad === "/api/kunde/products") return methode === "GET" ? ausLager(artikelListe(lg, query)) : nichtVerfuegbar();
  if ((m = pfad.match(/^\/api\/kunde\/products\/(\d+)$/))) {
    const p = lg.produkte.find((x) => x.id === m[1]);
    if (!p) return json({ error: "Nicht gefunden" }, 404);
    if (methode !== "GET") return nichtVerfuegbar();
    return json({ product: p, balances: [{ warehouseId: "10", warehouseName: lg.warehouses[0].name, ...p.stock, updatedAt: p.updatedAt }],
      movements: lg.bewegungen.filter((b) => b.productId === p.id) });
  }
  // Artikel löschen (v2.91): die Prüfung beantwortet die Demo aus den Beispieldaten — nach derselben Regel wie der
  // Server (reserviert vor gesperrt vor Bestand). Das Löschen selbst ist eine Änderung und „In der Demo nicht
  // verfügbar.“ (oben, wie jede Artikeländerung) — nie ein stiller Erfolg.
  if ((m = pfad.match(/^\/api\/kunde\/products\/(\d+)\/deletion-check$/))) {
    const p = lg.produkte.find((x) => x.id === m[1]);
    if (!p) return json({ error: "Artikel nicht gefunden", code: "PRODUCT_NOT_FOUND" }, 404);
    const s = p.stock;
    const state = s.reserved > 0 ? "in_use" : s.blocked > 0 ? "blocked" : s.onHand > 0 ? "stock" : "free";
    return json({ deletion: {
      product: { id: p.id, sku: p.sku, name: p.name }, state,
      warehouses: [{ warehouseId: "10", warehouseName: lg.warehouses[0].name, onHand: s.onHand, reserved: s.reserved, blocked: s.blocked }],
      onHand: s.onHand, reserved: s.reserved, blocked: s.blocked, orders: [], shipments: 0,
    } });
  }
  if (pfad === "/api/kunde/inventory/balances") return ausLager(bestandsListe(lg, query));
  if (pfad === "/api/kunde/inventory/movements") return ausLager(bewegungsListe(lg, query));
  // Einbuchen, Korrigieren, Sperren und Freigeben wirken im Demo-Speicher — mit denselben Prüfungen wie am Server.
  if ((m = pfad.match(/^\/api\/kunde\/inventory\/(receipt|adjustment|block|unblock)$/)) && methode === "POST") return ausLager(bestandBuchen(lg, m[1], body));
  // Artikelimport: die Datei wird im Browser gelesen und zugeordnet; der Serverschritt (Prüfen,
  // Übernehmen) ist eine Lagerbuchung und in der Demo nicht verfügbar. Kein offener Vorgang.
  if (pfad === "/api/kunde/inventory/imports") return methode === "GET" ? json({ import: null, imports: [] }) : nichtVerfuegbar();
  if (pfad.startsWith("/api/kunde/inventory/imports/")) return methode === "GET" ? json({ error: "Import nicht gefunden", code: "IMPORT_NOT_FOUND" }, 404) : nichtVerfuegbar();
  if (pfad === "/api/kunde/orders") return ausLager(methode === "GET" ? auftragsListe(lg, query) : auftragAnlegen(lg, body));
  if ((m = pfad.match(/^\/api\/kunde\/orders\/(\d+)(\/cancel|\/shipping-prefill)?$/))) {
    const auftrag = auftragZu(lg, m[1]);
    if (!auftrag) return json({ error: "Auftrag nicht gefunden", code: "ORDER_NOT_FOUND" }, 404);
    if (m[2] === "/cancel") return ausLager(auftragStornieren(lg, auftrag));
    if (m[2] === "/shipping-prefill") return ausLager(versandVorlage(lg, auftrag));
    return ausLager(auftragsDetail(lg, auftrag, sendungZu, (s) => lieferscheinZeile(s).effective));
  }

  // Versand: Länder, Angebote, Buchung
  // Länderumfang (angemeldet und öffentlich): die Demo beantwortet den Endpunkt, sie ruft ihn nicht auf — aufgerufen
  // wird er weiterhin an genau einer Stelle (api/launchScopeApi.js, launchScopeUx.test.mjs B2).
  if (/^\/api\/(shipping|public)\/launch-scope$/.test(pfad)) {
    return json({ countries: EU27, destinationCountries: EU27, originCountries: ["DE"], countriesWithTerritoryExclusions: [] });
  }
  if (pfad === "/api/offers/prepare") return new Response(null, { status: 204 });
  if (pfad === "/api/jumingo/calculate-price") {
    const { ablehnung } = auftragsmengen(st.lager, body.inventory);
    return ablehnung ? ausLager(ablehnung) : json(demoBerechnen(body));
  }
  if (pfad === "/api/jumingo/draft/pickup-window") {
    if (methode === "POST") return json({ pickupWindow: { from: body.pickupTimeFrom, until: body.pickupTimeUntil } });
    const tag = isoDatum(werktag(1));
    return json({ pickupWindow: null, availableFrom: `${tag}T09:00:00`, availableUntil: `${tag}T17:00:00`, minimumMinutes: 120, adjustable: true });
  }
  // Paketvergleich (2026-12-27): Auskunft zur letzten Berechnung. Eine Auswahl vorbereiten, eigene Tagesabholung und
  // Buchung mehrerer Sendungen gibt es in der Demo nicht.
  if (pfad === "/api/shipment-plans/compare") return methode === "POST" ? json(demoVergleich(st.anfrage)) : nichtVerfuegbar();
  if (pfad === "/api/shipment-plans" && methode === "GET") return json({ plans: [] });
  if (pfad === "/api/offers/own-pickup/status") return json({ offered: false });
  if (pfad === "/api/jumingo/cart-total") return json({ voucher: { applied: false }, totals: null });
  if (pfad === "/api/jumingo/book") return buchen(body);
  if (pfad === "/api/insurance/reprice") return methode === "POST" ? neubepreisung(body) : nichtVerfuegbar();
  if (pfad === "/api/offers/price-input-options") return methode === "POST" ? preisangabeOptionen(body) : nichtVerfuegbar();
  if (pfad === "/api/offers/price-inputs") return methode === "POST" ? preisangabeBinden(body) : nichtVerfuegbar();
  if (pfad === "/api/legal/booking-context") return json({ enabled: false });
  if (pfad.startsWith("/api/legal/")) return json({ error: DEMO_TEXTE.nichtVerfuegbar }, 404);
  // Adresshilfe: die Demo prüft keine Anschriften — Antwort wie ein nicht eingerichteter Dienst (kein Hinweis am Feld).
  if (pfad === "/api/address/validate" || pfad === "/api/address/public/validate") return json({ status: "unsupported", reason: "not_configured" });
  if (pfad.startsWith("/api/address/")) return json({ items: [], suggestions: [], covered: false });
  if (pfad === "/api/dropoff/parcelshops" || pfad === "/api/jumingo/access-points-search") return json({ parcelShops: [], accessPoints: [] });
  if (pfad === "/api/sales-partner/public-config") return json({ referralsEnabled: false, registrationMode: "closed" });

  // Alles Übrige gibt es in der Demo nicht — nie ein stiller Erfolg für einen unbekannten Schreibvorgang.
  return methode === "GET" ? json({ error: DEMO_TEXTE.nichtVerfuegbar }, 404) : nichtVerfuegbar();
}

// Kurze, glaubwürdige Wartezeiten: der Angebotsvergleich zeigt seinen Ladezustand, Listen erscheinen sofort.
function wartezeit(pfad) {
  if (pfad === "/api/jumingo/calculate-price") return 1400;
  if (pfad === "/api/jumingo/book") return 1800;
  if (pfad === "/api/shipment-plans/compare") return 900;
  // Neubepreisung und Bindung brauchen einen Moment — so sind Lade- und Sperrzustand der Auswahl zu sehen.
  if (pfad === "/api/insurance/reprice" || pfad === "/api/offers/price-inputs") return 700;
  if (pfad === "/api/offers/price-input-options") return 600;
  return 120;
}

function abbruchFehler() {
  const e = new Error("Der Vorgang wurde abgebrochen.");
  e.name = "AbortError";
  return e;
}

/**
 * Beantwortet eine Anfrage der Kundenseiten in der Demo — Signatur wie apiFetch, Ergebnis eine Response.
 * @param {string} pfadOderUrl
 * @param {{ method?: string, body?: string, signal?: AbortSignal }} [optionen]
 */
export function demoAntwort(pfadOderUrl, optionen = {}) {
  const url = new URL(pfadOderUrl, "https://demo.invalid");
  const methode = String((optionen && optionen.method) || "GET").toUpperCase();
  const signal = optionen && optionen.signal;
  return new Promise((aufloesen, ablehnen) => {
    if (signal && signal.aborted) { ablehnen(abbruchFehler()); return; }
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", beiAbbruch);
      try { aufloesen(route(methode, url.pathname, url.searchParams, optionen)); } catch (e) { ablehnen(e); }
    }, wartezeit(url.pathname));
    function beiAbbruch() { clearTimeout(timer); ablehnen(abbruchFehler()); }
    if (signal) signal.addEventListener("abort", beiAbbruch, { once: true });
  });
}
