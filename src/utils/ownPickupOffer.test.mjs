// Ein Tarif, zwei Übergabewege: gelesen, gewählt, an die Buchung gegeben (Betreiberauftrag 2026-12-28).
// Beträge sind feste Testwerte ohne Bezug zu echten Preisen.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  COLLECTION, HANDOVER_CHOICE_TEXT, OWN_DAILY_PICKUP, collectionChoiceText, collectionQuoteOf, handoverChoiceOf, isListToday, listEntryAfterBooking,
  offerForHandover, ownChoiceText, ownPickupDayOf, ownPickupSavingText, readOwnPickupOffer, showsOwnPickup, withOwnPickupContract,
} from "./ownPickupOffer.mjs";
import { replaceOffer } from "./acceptedOfferPrice.mjs";
import { sameDayDeadlineText, sameDayOfferView, sameDayPriceNote } from "./sameDayCollectionView.mjs";
import { handoverInfo } from "./bookingSummaryView.mjs";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");
const klar = (s) => s.replace(/\u00a0/g, " ");
const EIGEN = Object.freeze({ available: true, shippingDate: "2026-12-28", netPrice: 10, vatAmount: 1.9, finalPrice: 11.9, difference: { net: 2, gross: 2.38 } });
const angebot = (ownPickup = EIGEN, extra = {}) => ({
  offerId: "a".repeat(32), offerRevision: 0, serviceType: "pickup", netPrice: 12, vatAmount: 2.28, finalPrice: 14.28, pickupToday: true, pickupTodayUntil: "14:00",
  sameDaySurchargeNet: 2, sameDaySurchargeGross: 2.38, ownPickup, ...extra,
});

test("1 — der zweite Preis erscheint nur vollständig; nichts wird ergänzt", () => {
  assert.equal(readOwnPickupOffer(angebot(null)), null);
  assert.equal(readOwnPickupOffer({}), null);
  assert.equal(readOwnPickupOffer(null), null);
  for (const kaputt of [{ netPrice: null }, { netPrice: "10" }, { netPrice: 0 }, { finalPrice: undefined }, { vatAmount: NaN }, { shippingDate: "heute" }, { available: "true" }]) {
    assert.equal(readOwnPickupOffer(angebot({ ...EIGEN, ...kaputt })), null, JSON.stringify(kaputt));
  }
  assert.deepEqual(readOwnPickupOffer(angebot({ available: false, message: "Heute ist es dafür zu spät." })), { available: false, message: "Heute ist es dafür zu spät." });
  assert.equal(readOwnPickupOffer(angebot({ available: false, reason: "paused" })), null, "ohne Kundentext kein Hinweis");
  assert.equal(readOwnPickupOffer(angebot()).finalPrice, 11.9);
});

test("2 — „günstiger“ steht nur bei einem echten Vorteil", () => {
  const satz = (difference, modus = "net") => klar(ownPickupSavingText(readOwnPickupOffer(angebot({ ...EIGEN, difference })), modus));
  assert.equal(satz({ net: 2, gross: 2.38 }), "2,00 € günstiger");
  assert.equal(satz({ net: 2, gross: 2.38 }, "gross"), "2,38 € günstiger");
  assert.equal(satz({ net: 0, gross: 0 }), "", "gleicher Preis");
  assert.equal(satz({ net: -1, gross: -1.19 }), "", "teurer");
  assert.equal(satz(null), "", "nichts Vergleichbares am selben Tag");
  assert.equal(satz({ net: 2 }), "", "unvollständig");
});

test("3 — die Wahl ändert Preis und Wunsch, nie das Angebot der Liste und nie die Bindung", () => {
  const liste = angebot();
  const vorher = structuredClone(liste);
  const eigen = offerForHandover(liste, OWN_DAILY_PICKUP);
  assert.deepEqual([eigen.netPrice, eigen.vatAmount, eigen.finalPrice, eigen.handoverChoice], [10, 1.9, 11.9, OWN_DAILY_PICKUP]);
  assert.equal("handoverMode" in eigen, false, "gebunden wird nur am Server");
  assert.deepEqual(collectionQuoteOf(eigen), { netPrice: 12, vatAmount: 2.28, finalPrice: 14.28 });
  const zurueck = offerForHandover(eigen, COLLECTION);
  assert.deepEqual([zurueck.netPrice, zurueck.finalPrice, zurueck.handoverChoice, showsOwnPickup(zurueck)], [12, 14.28, COLLECTION, false]);
  assert.deepEqual(liste, vorher);
  assert.equal(offerForHandover(liste, null), liste);
  const gesperrt = angebot({ available: false, message: "Heute nicht verfügbar." });
  assert.equal(offerForHandover(gesperrt, OWN_DAILY_PICKUP), gesperrt, "ein nicht verfügbarer Weg ist nicht wählbar");
  assert.equal(handoverChoiceOf({ handoverChoice: "smart_pickup" }), null);
});

test("4 — öffentlicher Rechner: Jeder Weg trägt sein eigenes Übernahme-Token", () => {
  const mit = angebot({ ...EIGEN, handoffToken: "h1.eigen" }, { handoffToken: "h1.abholung" });
  assert.equal(offerForHandover(mit, OWN_DAILY_PICKUP).handoffToken, "h1.eigen");
  assert.equal(offerForHandover(angebot(EIGEN, { handoffToken: "h1.abholung" }), OWN_DAILY_PICKUP).handoffToken, null, "nie das Token des anderen Weges");
  assert.equal("handoffToken" in offerForHandover(angebot(), OWN_DAILY_PICKUP), false);
});

test("5 — mit eigener Tagesabholung entfallen Zuschlag, Frist und „Abholung“ der beauftragten Abholung", () => {
  const eigen = offerForHandover(angebot(), OWN_DAILY_PICKUP);
  assert.ok(sameDayOfferView(angebot()));
  assert.deepEqual([sameDayOfferView(eigen), sameDayPriceNote(eigen, "net"), sameDayDeadlineText(eigen)], [null, null, null]);
  assert.equal(handoverInfo(eigen).isOwnPickup, true);
  assert.equal(handoverInfo(angebot()).isPickup, true);
});

test("6 — nach der Buchungsseite behält die Liste beide Preise des Vergleichs; jedes andere Angebot wird ersetzt", () => {
  const gebunden = { ...angebot(), netPrice: 13, vatAmount: 2.47, finalPrice: 15.47, offerRevision: 3, handoverMode: OWN_DAILY_PICKUP };
  const [eintrag, fremd] = replaceOffer([angebot(), angebot(null, { offerId: "b".repeat(32) })], gebunden);
  assert.deepEqual([eintrag.netPrice, eintrag.offerRevision, eintrag.handoverBound, "handoverMode" in eintrag], [12, 3, OWN_DAILY_PICKUP, false]);
  assert.equal(fremd.offerId, "b".repeat(32));
  const { handoverMode: _weg, ...regulaer } = gebunden;
  assert.equal("handoverBound" in listEntryAfterBooking(eintrag, regulaer), false, "zurückgenommen heißt: die Karte zeigt wieder die Abholung");
  const ohne = angebot(null);
  assert.equal(listEntryAfterBooking(ohne, gebunden), gebunden);
});

test("7 — „heute“ nur auf Aussage des Servers; die Karte wählt nichts vor und nennt jeden Weg beim Namen", () => {
  assert.equal(collectionChoiceText({ today: true, day: "2026-12-28" }), "Reguläre Abholung heute, 28.12.2026");
  assert.equal(collectionChoiceText({ today: true }), "Reguläre Abholung heute");
  assert.equal(collectionChoiceText({ today: false, day: "2026-12-29" }), "Reguläre Abholung am 29.12.2026");
  assert.equal(collectionChoiceText(), "Reguläre Abholung");
  assert.equal(ownChoiceText({ today: true, day: "2026-12-28" }), "Daily Pickup · eigene UPS-Tagesabholung heute, 28.12.2026");
  assert.equal(ownChoiceText({ day: "2027-01-08" }), "Daily Pickup · eigene UPS-Tagesabholung am 08.01.2027");
  // „heute“ kommt vom Serverdatum der Liste — nie von der Geräteuhr und nie aus einer abgelaufenen Liste.
  assert.equal(isListToday("2026-12-28", { todayISO: "2026-12-28", expired: false }), true);
  assert.equal(isListToday("2026-12-28", { todayISO: "2026-12-28", expired: true }), false);
  for (const heute of [null, undefined, "2026-12-29"]) assert.equal(isListToday("2026-12-28", { todayISO: heute }), false);
  assert.equal(isListToday(null, { todayISO: null }), false);
  for (const karte of [["components", "offers", "OfferCard.jsx"], ["public-calculator", "PublicOfferCard.jsx"]]) {
    assert.match(lies(...karte), /ownLabel=/, "beide Karten nennen den Tag der eigenen Übergabe vor der Wahl");
    assert.doesNotMatch(lies(...karte), /handoverToday|collectionToday/);
  }
  assert.equal(HANDOVER_CHOICE_TEXT.ownHint, "Für Ihre bereits bestehende feste UPS-Tagesabholung.");
  const wahl = lies("components", "offers", "HandoverChoice.jsx");
  assert.match(wahl, /chosen === OWN_DAILY_PICKUP \? OWN_DAILY_PICKUP : COLLECTION/, "ohne Wahl steht die gewöhnliche Abholung");
  assert.doesNotMatch(`${wahl} ${lies("hooks", "useHandoverChoices.js")} ${lies("utils", "ownPickupOffer.mjs")}`, /jumingo|transglobal|localStorage|sessionStorage/i);
  assert.doesNotMatch(lies("components", "offers", "OfferCard.jsx"), /handoverMode:/, "die Karte bindet nichts");
});

test("8 — ein späterer Übergabetag: bei gleichem Preis wählbar, ohne Vorteil, mit eigenem Tag bis in die Buchung", () => {
  const gleich = angebot({ available: true, shippingDate: "2027-01-08", netPrice: 12, vatAmount: 2.28, finalPrice: 14.28, difference: { net: 0, gross: 0 }, note: "Regionaler Feiertag möglich." });
  const o = readOwnPickupOffer(gleich);
  assert.deepEqual([o.available, o.note, ownPickupSavingText(o, "net")], [true, "Regionaler Feiertag möglich.", ""]);
  assert.equal(ownPickupDayOf(gleich), "2027-01-08");
  const gewaehlt = offerForHandover(gleich, OWN_DAILY_PICKUP);
  assert.deepEqual([gewaehlt.handoverChoice, gewaehlt.finalPrice, ownPickupDayOf(gewaehlt)], [OWN_DAILY_PICKUP, 14.28, "2027-01-08"]);
  assert.equal(ownPickupDayOf({ ...gewaehlt, handoverDate: "2027-01-11" }), "2027-01-11", "der gebundene Tag geht vor");
  assert.equal(ownPickupDayOf({}), null);
  // Verschiedene Tage: Der Server nennt keinen Unterschied, dann steht auch keiner da.
  assert.equal(ownPickupSavingText(readOwnPickupOffer(angebot({ ...EIGEN, difference: null })), "net"), "");
});

test("9 — jede Anfrage dieser Oberfläche nennt die Fassung mit Übergabetagen; ein älterer Server übergeht sie", () => {
  assert.equal(withOwnPickupContract("/api/x"), "/api/x?ownPickupContract=2");
  for (const datei of [["api", "ownPickupApi.js"], ["api", "shipmentPlansApi.js"], ["api", "publicCalculatorApi.js"], ["pages", "CalculatorPage.jsx"], ["pages", "NewShipmentPage.jsx"]]) {
    assert.match(lies(...datei), /withOwnPickupContract\(/, datei.join("/"));
  }
});
