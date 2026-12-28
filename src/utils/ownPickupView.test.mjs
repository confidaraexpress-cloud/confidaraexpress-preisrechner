// Eigene UPS-Tagesabholung — Antwortprüfung, Texte und die Trennung von der beauftragten Abholung.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  OWN_PICKUP_TEXT as T, isOwnPickupTariff, ownPickupDayText, ownPickupErrorText, ownPickupShipmentText, readOwnPickupStatus, tariffWithHandover,
} from "./ownPickupView.mjs";
import { pickupWindowForBooking } from "./pickupContractView.mjs";
import { sameDayOfferView } from "./sameDayCollectionView.mjs";
import {
  ADMIN_OWN_PICKUP_TEXT, EMPTY_OWN_PICKUP, ownPickupFindingTexts, ownPickupPayload, readAdminOwnPickups, readPlanOperations, releaseText, saveErrorOf,
} from "./adminOwnPickupView.mjs";
import { selectOperations } from "./adminShipmentOperations.mjs";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");
const adresse = { company: "Beispiel GmbH", streetAndNumber: "Lagerweg 1", postalCode: "10115", city: "Berlin" };
const status = (extra = {}) => ({ offered: true, available: true, selected: false, bound: false, senderAddress: adresse, shippingDate: "2026-12-28", selectableUntil: "16:15",
  additionalCollectionOrdered: false, offerRevision: 4, ...extra });
const klar = (s) => s.replace(/\u00a0/g, " ");

test("1 — nur ein ausdrückliches Angebot des Servers zeigt die Wahl", () => {
  assert.equal(readOwnPickupStatus(null), null);
  assert.equal(readOwnPickupStatus({ offered: "true" }), null);
  assert.equal(readOwnPickupStatus({ offered: false, available: true }), null);
  const s = readOwnPickupStatus(status());
  assert.deepEqual([s.available, s.selected, s.address, s.selectableUntil], [true, false, ["Beispiel GmbH", "Lagerweg 1", "10115 Berlin"], "16:15"]);
  assert.equal(readOwnPickupStatus(status({ shippingDate: "heute" })).available, false, "ohne Versandtag nicht wählbar");
  assert.equal(readOwnPickupStatus(status({ senderAddress: {} })).available, false, "ohne Absenderadresse nicht wählbar");
});

test("2 — gesperrt, aber noch gebunden: Die Wahl lässt sich zurücknehmen", () => {
  const s = readOwnPickupStatus(status({ available: false, bound: true, message: "Der Fahrer war heute schon da." }));
  assert.deepEqual([s.available, s.selected, s.bound, s.message], [false, false, true, "Der Fahrer war heute schon da."]);
  assert.match(lies("components", "booking", "OwnPickupPanel.jsx"), /status\.bound/);
});

test("3 — Texte des Zielablaufs, getrennt von Smart Pickup und der beauftragten Abholung", () => {
  assert.equal(T.own, "Eigene UPS-Tagesabholung");
  assert.equal(T.noCollection, "Wir beauftragen keine zusätzliche Abholung.");
  assert.match(ownPickupDayText("2026-12-28"), /^Versandtag heute, 28\.12\.2026$/);
  assert.match(T.notSmart, /Smart Pickup/);
  assert.doesNotMatch(Object.values(T).join(" "), /garantiert|kostenlos|spart|jumingo|transglobal/i);
});

test("4 — ein Wechsel der Übergabe verwirft die Preisbindung; nur das Nachtragen desselben Stands behält sie", () => {
  const t = { offerId: "x", offerRevision: 3, priceInputs: { deliveryIsResidential: false }, priceComponents: { a: 1 }, finalPrice: 16.76 };
  const neu = tariffWithHandover(t, { selected: true, offerRevision: 4, shippingDate: "2026-12-28" });
  assert.deepEqual([neu.offerRevision, neu.handoverMode, neu.handoverDate, "priceInputs" in neu], [4, "own_daily_pickup", "2026-12-28", false]);
  assert.equal(isOwnPickupTariff(neu), true);
  const zurueck = tariffWithHandover(neu, { selected: false, offerRevision: 5 });
  assert.equal(isOwnPickupTariff(zurueck), false);
  assert.equal("handoverDate" in zurueck, false);
  assert.deepEqual(tariffWithHandover(t, { selected: true, offerRevision: 3, shippingDate: "2026-12-28" }, { samePrice: true }).priceInputs, t.priceInputs);
  assert.equal(tariffWithHandover(t, { selected: true, offerRevision: 4 }), null, "ohne Versandtag kein Wechsel");
  assert.equal(tariffWithHandover(t, { selected: "ja", offerRevision: 4 }), null);
});

test("5 — mit eigener Abholung gibt es kein Abholfenster und keinen Zuschlag „Abholung heute“", () => {
  const t = { serviceType: "pickup", handoverMode: "own_daily_pickup", pickupDate: "2026-12-28", pickupTimeFrom: "10:00", pickupTimeUntil: "16:00", pickupToday: true,
    sameDaySurchargeNet: 5.29, sameDaySurchargeGross: 6.3 };
  assert.equal(pickupWindowForBooking(t), null);
  assert.equal(sameDayOfferView(t), null);
});

test("6 — gebuchte Sendung: Kennzeichen, Klärung und fehlender Scan", () => {
  assert.equal(ownPickupShipmentText({ handover_mode: null }), null);
  assert.equal(ownPickupShipmentText({ handover_mode: "own_daily_pickup", customer_status: "booked", handover_day_passed: false }), T.badge);
  assert.match(ownPickupShipmentText({ handover_mode: "own_daily_pickup", handover_under_review: true }), /prüfen wir noch/);
  assert.match(ownPickupShipmentText({ handover_mode: "own_daily_pickup", customer_status: "label_ready", handover_day_passed: true }), /noch nicht erfasst.*Ersatzabholung beauftragen wir nicht von selbst/);
  assert.equal(ownPickupShipmentText({ handover_mode: "own_daily_pickup", customer_status: "in_transit", handover_day_passed: true }), T.badge);
});

test("7 — Fehlertexte nur aus dem eigenen Vertrag", () => {
  assert.equal(ownPickupErrorText(409, { code: "OWN_PICKUP_UNAVAILABLE", error: "Heute ist es dafür zu spät." }), "Heute ist es dafür zu spät.");
  assert.equal(ownPickupErrorText(500, { code: "OWN_PICKUP_UNAVAILABLE", error: "x" }), T.failed);
  assert.equal(ownPickupErrorText(409, { code: "FREMD", error: "provider said no" }), T.failed);
});

// ── Verwaltung ──────────────────────────────────────────────────────────────────────────────────────────────────
const release = (extra = {}) => ({ enabled: false, providerConfirmed: false, testOnly: false, accountKnown: true, missingFacts: ["acceptedWithoutCollection", "noCollectionFee"], ...extra });

test("8 — die Karte sagt, ob der Weg freigegeben ist, und nennt die fehlenden Anbieterangaben", () => {
  const d = readAdminOwnPickups({ ownPickups: [{ id: 7, pickupType: "daily", status: "active", streetAndNumber: "Lagerweg 1", postalCode: "10115", city: "Berlin", weekdays: [1, 2], latestHandover: "16:30",
    excludedDates: ["2027-12-24"], validFrom: "2026-12-01", validUntil: null, evidenceNote: "Vertrag lag vor", accountMatches: true }], release: release() });
  assert.equal(d.pickups[0].form.excludedDates, "2027-12-24");
  assert.match(releaseText(d.release), /noch gesperrt.*Annahme ohne Abholauftrag, kein Abholzuschlag/);
  assert.match(releaseText(readAdminOwnPickups({ ownPickups: [], release: release({ testOnly: true, enabled: true }) }).release), /^Testumgebung/);
  assert.match(releaseText(readAdminOwnPickups({ ownPickups: [], release: release({ providerConfirmed: true, missingFacts: [] }) }).release), /ausgeschaltet/);
  // Freigegeben nach Unterlagen: Die Karte sagt, was noch an keiner echten Sendung geprüft ist, und behauptet nichts Bestätigtes.
  const frei = (extra) => releaseText(readAdminOwnPickups({ ownPickups: [], release: release({ enabled: true, providerConfirmed: true, missingFacts: [], ...extra }) }).release);
  assert.equal(frei({ unobservedFacts: ["labelValidSameDay", "carrierTakesParcel", "neu"] }), "Für Kunden mit hinterlegter Abholung freigegeben. Grundlage sind Unterlagen des Anbieters und von UPS. "
    + "An einer echten Sendung noch nicht geprüft: Etikett am selben Tag gültig, Mitnahme durch UPS, weitere Anbieterangabe. Bitte die erste Sendung nachverfolgen.");
  for (const extra of [{}, { unobservedFacts: [] }, { unobservedFacts: "alle" }]) assert.equal(frei(extra), "Für Kunden mit hinterlegter Abholung freigegeben.");
  assert.doesNotMatch(frei({ enabled: false, unobservedFacts: ["carrierTakesParcel"] }), /freigegeben|bestätigt/);
  assert.equal(readAdminOwnPickups({ ownPickups: [] }), null);
});

test("9 — das Formular sendet nur die Felder des Vertrags", () => {
  const p = ownPickupPayload({ ...EMPTY_OWN_PICKUP, streetAndNumber: " Lagerweg 1 ", postalCode: "10115", city: "Berlin", weekdays: [5, 1], latestHandover: "16:30", validFrom: "2026-12-01",
    excludedDates: "24.12.2027, 2027-12-31", evidenceNote: "Vertrag lag vor" });
  assert.deepEqual(p, { pickupType: "daily", status: "active", streetAndNumber: "Lagerweg 1", postalCode: "10115", city: "Berlin", weekdays: [1, 5], latestHandover: "16:30",
    validFrom: "2026-12-01", excludedDates: ["2027-12-24", "2027-12-31"], evidenceNote: "Vertrag lag vor" });
  assert.equal(saveErrorOf(400, { error: "Bitte geben Sie eine Postleitzahl mit fünf Ziffern an." }), "Bitte geben Sie eine Postleitzahl mit fünf Ziffern an.");
  assert.equal(saveErrorOf(500, { error: "syntax error" }), ADMIN_OWN_PICKUP_TEXT.saveError);
});

test("10 — Betriebssicht: Aufteilung, unbekannter Einkauf heißt „unbekannt“, Befunde in Worten", () => {
  const teile = [{ position: 1, shipmentId: 11, status: "booked", parcels: 1, netCents: 1408, purchaseNetCents: 1126, remainingNetCents: 282, isThisShipment: true },
    { position: 2, shipmentId: 12, status: "unclear", parcels: 1, netCents: 1408, purchaseNetCents: null, remainingNetCents: null, isThisShipment: false }];
  const p = readPlanOperations({ planId: "ab".repeat(16), state: "confirmed", parts: teile, totals: { netCents: 2816, purchaseNetCents: null, remainingNetCents: null }, joint: { netCents: 4656, exact: false } });
  assert.deepEqual([klar(p.netText), p.purchaseText, p.parts[1].statusText, p.parts[1].unclear], ["28,16 €", "unbekannt", "Ungeklärt", true]);
  assert.match(klar(p.jointText), /46,56 € \(vorläufig\)/);
  assert.equal(readPlanOperations(null), null);
  const ops = selectOperations({ operations: { handoverMode: "own_daily_pickup", bookingAttempts: [] } });
  assert.deepEqual([ops.ownPickup, ops.shipmentPlan], [true, null]);
  assert.equal(ownPickupFindingTexts(["collection_booked", "unbekannt"]).length, 1);
  assert.deepEqual(ownPickupFindingTexts(null), []);
});
