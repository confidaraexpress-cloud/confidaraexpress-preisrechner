// Paketvergleich und geführte Aufteilung — was der Kunde liest. Die Zahlen sind feste Testwerte (Modellreihe T01).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  COMPARE_REASON_TEXT, JOINT_OWN_PICKUP_HINT, comparisonGroups, comparisonSummaryText, compositionText, confirmButtonText, coverageText, differenceText, handoverText, lastDeliveryText, needsParcelValues,
  parcelRows, parseGoodsValue, planErrorText, planHeadline, planPhase, priceCaveatText, readShipmentComparison, readShipmentPlan, offersSeparateOwnPickup,
  optionTitle, ownPickupDifferenceText, ownPickupGroupTitle, readShipmentPlanList, rejectionText, sameDayText, splitComparisons, timeLimitText, totalsText,
} from "./shipmentPlanView.mjs";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");
const ID = "ab".repeat(16);
const klar = (s) => s.replace(/\u00a0/g, " ");
const betrag = (netCents, vatCents) => ({ netCents, vatCents, grossCents: netCents + vatCents });
const option = (kind, shipments, totals, extra = {}) => ({
  optionKey: `${kind}-1`, kind, shipments, totals, priceStatus: "exact", extrapolated: false, collectionCostKnown: true, openInputs: [],
  lastDeliveryDateMin: "2026-12-29", lastDeliveryDateMax: "2026-12-30", deliveryEstimated: true, sameDaySurchargeNetCents: null,
  groups: [{ shipments, parcelsPerShipment: kind === "joint" ? 2 : 1 }], guided: kind !== "joint", ...extra,
});
const vergleich = (extra = {}) => ({
  available: true, comparisonId: ID, expiresAt: "2026-12-27T10:00:00Z",
  parcels: { count: 2, types: [{ weight: 6, length: 30, width: 20, height: 15, count: 2, positions: [1, 2] }] },
  coverage: { status: "complete", quotedGroups: 2, possibleGroups: 2, failedGroups: 0 },
  booking: { enabled: true, needsDetails: false, maxShipments: 5 },
  comparisons: [{
    key: "ups|pickup|2026-12-28", serviceLabel: "UPS Standard", publicCarrierId: "ups", fulfillmentMode: "pickup", collectionDate: "2026-12-28", currency: "EUR",
    deviatesFromDate: false, recommended: "separate", difference: { status: "confirmed", comparedKind: "separate", netCents: 1840, grossCents: 2189 },
    joint: option("joint", 1, betrag(4656, 885)), separate: option("separate", 2, betrag(2816, 536)), grouped: null,
  }], ...extra,
});
const teil = (position, status, extra = {}) => ({ position, status, parcels: 1, packages: [], goodsValue: 25, totals: betrag(1408, 268), deliveryDateMin: null,
  deliveryDateMax: null, shipmentId: 10 + position, trackingNumber: null, orderConfirmationNumber: null, labelReady: false, ...extra });
const plan = (stati, extra = {}) => {
  const parts = stati.map((s, i) => (typeof s === "string" ? teil(i + 1, s) : teil(i + 1, s.status, s)));
  const n = (...s) => parts.filter((p) => s.includes(p.status)).length;
  return {
    planId: ID, revision: 3, state: "confirmed", kind: "separate", serviceLabel: "UPS Standard", publicCarrierId: "ups", fulfillmentMode: "pickup",
    collectionDate: "2026-12-28", handoverMode: null, handoverDate: null, currency: "EUR", deliveryIsResidential: false, createdAt: "2026-12-27T10:00:00Z",
    totals: betrag(4224, 804), openTotals: betrag(1408, 268), bookedTotals: betrag(1408, 268), joint: null, difference: null, lastDeliveryDateMax: "2026-12-30",
    counts: { shipments: parts.length, booked: n("booked", "label_ready"), unclear: n("unclear"), running: n("running"), open: n("open"), rejected: n("rejected", "missing") },
    bookingEnabled: true, parts, ...extra,
  };
};
const gelesen = (stati, extra) => readShipmentPlan(plan(stati, extra));

test("1 — der Vergleich übernimmt jede Zahl vom Server unverändert", () => {
  const v = readShipmentComparison(vergleich());
  assert.equal(v.comparisons[0].separate.totals.netCents, 2816);
  const { primary, secondary } = totalsText(v.comparisons[0].separate.totals, "net");
  assert.equal(klar(primary.amount), "28,16 €");
  assert.equal(klar(secondary.amount), "33,52 €");
  assert.equal(klar(totalsText(v.comparisons[0].separate.totals, "gross").primary.amount), "33,52 €");
});

test("1b — „einzeln mit Daily Pickup“: eigene Möglichkeit, nie empfohlen; unlesbar heißt nur, dass sie fehlt", () => {
  const mit = (eigen) => { const v = structuredClone(vergleich()); v.comparisons[0].separateOwnPickup = eigen; return readShipmentComparison(v).comparisons[0]; };
  const roh = { ...option("separate", 2, betrag(2410, 458)), handover: "own_daily_pickup", shippingDate: "2026-12-28", comparedTo: "separate",
    difference: { status: "confirmed", comparedKind: "separate", netCents: 406, grossCents: 483 } };
  const e = mit(roh).separateOwnPickup;
  assert.deepEqual([optionTitle(e), e.totals.netCents, e.optionKey], ["Einzeln mit Daily Pickup", 2410, "separate-1"]);
  assert.equal(klar(ownPickupDifferenceText(e, "net")), "4,06 € günstiger als einzeln mit regulärer Abholung am selben Tag.");
  assert.equal(klar(ownPickupDifferenceText({ ...e, difference: { ...e.difference, netCents: -100, grossCents: -119 }, comparedTo: "joint" }, "gross")), "1,19 € teurer als gemeinsam mit regulärer Abholung am selben Tag.");
  assert.equal(ownPickupDifferenceText({ ...e, difference: { ...e.difference, netCents: 0, grossCents: 0 } }, "net"), "Gleicher Preis wie einzeln mit regulärer Abholung am selben Tag.");
  assert.equal(ownPickupDifferenceText({ ...e, difference: { ...e.difference, status: "unknown", netCents: null, grossCents: null } }, "net"), "");
  for (const kaputt of [null, { ...roh, handover: "smart" }, { ...roh, shippingDate: null }, { ...roh, kind: "joint" }]) {
    const c = mit(kaputt);
    assert.deepEqual([c.separateOwnPickup, c.separate.totals.netCents], [null, 2816]);
  }
  // Der Hinweis aus dem Preisrechner fragt den ganzen Vergleich, nicht eine einzelne Zeile.
  const ganz = (eigen) => { const v = structuredClone(vergleich()); v.comparisons.push({ ...v.comparisons[0], key: "zweiter", separateOwnPickup: eigen }); return readShipmentComparison(v); };
  assert.deepEqual([offersSeparateOwnPickup(ganz(roh)), offersSeparateOwnPickup(ganz(null)), offersSeparateOwnPickup(null)], [true, false, null]);
});

test("1c — gemeinsam mit Daily Pickup: eigene Gruppe mit eigenem Tag, nie als Aufteilung wählbar", () => {
  const eigen = (kind, shipments, t, extra) => ({ ...option(kind, shipments, t), handover: "own_daily_pickup", shippingDate: "2027-01-08", note: "Regionaler Feiertag möglich.", difference: null, comparedTo: null, ...extra });
  const mit = (extra) => readShipmentComparison(vergleich({ comparisons: [{ ...vergleich().comparisons[0], ...extra }] })).comparisons[0];
  const v = mit({ jointOwnPickup: eigen("joint", 1, betrag(4050, 770)), separateOwnPickup: eigen("separate", 2, betrag(2816, 536), { comparedTo: "jointOwnPickup",
    difference: { status: "confirmed", comparedKind: "separate", netCents: 1234, grossCents: 1468 } }) });
  const { regular, own } = comparisonGroups(v);
  assert.deepEqual([regular.map(optionTitle), own.map(optionTitle)], [["Gemeinsam versenden", "Einzeln versenden"], ["Gemeinsam mit Daily Pickup", "Einzeln mit Daily Pickup"]]);
  assert.equal(ownPickupGroupTitle(own[0]), "Mit Daily Pickup, Übergabe am 08.01.2027");
  assert.equal(own[0].guided, false, "gebucht wird sie an der Tarifkarte");
  assert.match(JOINT_OWN_PICKUP_HINT, /am Angebot/);
  assert.equal(klar(ownPickupDifferenceText(own[1], "net")), "12,34 € günstiger als gemeinsam mit Daily Pickup.");
  // Ohne reguläre Möglichkeit steht kein Satz über sie da; ohne Einzelsendungen wird keine fehlende gemeinsame Sendung behauptet.
  assert.equal(comparisonSummaryText(mit({ joint: null, separate: null, difference: null, jointOwnPickup: eigen("joint", 1, betrag(4050, 770)) }), "net"), "");
  assert.match(comparisonSummaryText(mit({ separate: null, difference: null }), "net"), /keine Einzelsendungen/);
  assert.match(comparisonSummaryText(mit({ joint: null, difference: null, jointOwnPickup: eigen("joint", 1, betrag(4050, 770)) }), "net"), /^Mit regulärer Abholung wird .*keine gemeinsame Sendung/);
  assert.match(comparisonSummaryText(v, "net"), /^Einzeln versenden/);
  const split = splitComparisons({ comparisons: [mit({}), mit({ jointOwnPickup: eigen("joint", 1, betrag(4050, 770)) })] });
  assert.ok(split.daily && split.daily.jointOwnPickup, "auch die gemeinsame Möglichkeit bleibt neben einer anderen Leistung sichtbar");
});

test("2 — jede unbekannte oder widersprüchliche Form ergibt keinen Vergleich", () => {
  const kaputt = (f) => { const v = structuredClone(vergleich()); f(v, v.comparisons[0]); return readShipmentComparison(v); };
  assert.equal(readShipmentComparison(null), null);
  assert.equal(readShipmentComparison({ available: false, reason: "quota" }), null);
  assert.equal(kaputt((v) => { v.comparisonId = "x"; }), null);
  assert.equal(kaputt((v, c) => { c.separate.totals.grossCents = "33,52"; }), null);
  assert.equal(kaputt((v, c) => { c.separate.priceStatus = "sicher"; }), null);
  assert.equal(kaputt((v, c) => { c.separate.kind = "joint"; }), null);
  assert.equal(kaputt((v, c) => { c.fulfillmentMode = "own_daily_pickup"; }), null);
  assert.equal(kaputt((v, c) => { c.recommended = "billigste"; }).comparisons[0].recommended, null);
});

test("3 — der Unterschied steht nur so sicher da, wie der Server ihn nennt", () => {
  const d = (status, netCents) => ({ status, comparedKind: "separate", netCents, grossCents: netCents });
  assert.equal(klar(differenceText(d("confirmed", 1840), "net")), "Einzeln versenden kostet 18,40 € (exkl. MwSt.) weniger.");
  assert.match(klar(differenceText(d("provisional", 1840), "net")), /^Einzeln versenden kostet nach jetzigem Stand 18,40 €/);
  assert.match(klar(differenceText(d("confirmed", -1061), "net")), /^Gemeinsam versenden kostet 10,61 €/);
  assert.match(differenceText(d("confirmed", 0), "net"), /gleich viel\. Gemeinsam versenden ist der einfachere Weg/);
  const offen = differenceText({ status: "unknown", comparedKind: "separate", netCents: null, grossCents: null }, "net");
  assert.doesNotMatch(offen, /\d/, "ohne belegten Unterschied steht keine Zahl da");
  assert.equal(differenceText(null, "net"), "Zu diesen Bedingungen wird keine gemeinsame Sendung angeboten.");
  assert.equal(timeLimitText("2026-12-30", "12:00"), "Verglichen wird bis zum 30.12.2026. Ihre Uhrzeit (12:00 Uhr) ist dabei nicht berücksichtigt.");
  assert.deepEqual([timeLimitText("2026-12-30", ""), timeLimitText(null, "12:00")], ["", ""]);
});

test("4 — Zusammensetzung, Übergabe, Termin und Vorbehalte in Worten", () => {
  assert.equal(compositionText({ shipments: 3, groups: [{ shipments: 2, parcels: 1 }, { shipments: 1, parcels: 3 }] }), "1 Sendung mit 3 Paketen und 2 Sendungen mit je 1 Paket");
  assert.equal(compositionText({ shipments: 2, groups: [{ shipments: 1, parcels: 1 }, { shipments: 1, parcels: 1 }] }), "2 Sendungen mit je 1 Paket",
    "zwei verschiedene Pakete, je eine Sendung");
  assert.equal(handoverText({ fulfillmentMode: "pickup", collectionDate: "2026-12-28" }), "Abholung am 28.12.2026");
  assert.equal(handoverText({ fulfillmentMode: "pickup", collectionDate: "2026-12-28", ownPickup: true }), "Übergabe an Ihre eigene UPS-Tagesabholung");
  assert.match(lastDeliveryText("2026-12-30", 3), /^Letzte Sendung voraussichtlich bis 30\.12\.2026$/);
  assert.match(lastDeliveryText(null, 3), /noch nicht bekannt/);
  assert.match(priceCaveatText({ priceStatus: "unknown", collectionCostKnown: true }), /Kosten der Abholung sind .* nicht bekannt/);
  assert.match(priceCaveatText({ priceStatus: "estimate", collectionCostKnown: true, extrapolated: true }), /Aus dem Preis einer Sendung berechnet/);
  assert.equal(priceCaveatText({ priceStatus: "exact", collectionCostKnown: true, extrapolated: false }), "");
  assert.match(klar(sameDayText({ sameDaySurchargeNetCents: 529 })), /5,29 € exkl\. MwSt\. für die Abholung heute/);
  assert.equal(sameDayText({ sameDaySurchargeNetCents: null }), "");
  assert.match(coverageText({ complete: false, quotedGroups: 4, possibleGroups: 9 }), /4 von 9 möglichen Paketgruppen/);
});

test("5 — Warenwert je Paket nur bei verschiedenen Paketen und nur mit vollständiger Zuordnung", () => {
  const gleich = readShipmentComparison(vergleich());
  assert.equal(needsParcelValues(gleich), false);
  const typen = [{ weight: 2, length: 30, width: 20, height: 15, count: 1, positions: [2] }, { weight: 8, length: 30, width: 20, height: 15, count: 1, positions: [1] }];
  const zwei = readShipmentComparison(vergleich({ parcels: { count: 2, types: typen } }));
  assert.equal(needsParcelValues(zwei), true);
  assert.deepEqual(parcelRows(zwei).map((z) => [z.nr, z.label]), [[1, "8 kg, 30 × 20 × 15 cm"], [2, "2 kg, 30 × 20 × 15 cm"]]);
  assert.equal(parcelRows(readShipmentComparison(vergleich({ parcels: { count: 2, types: [typen[0], { ...typen[1], positions: [2] }] } }))), null);
  assert.deepEqual(["49,90", "49.90", "1.200", "1.200,50", "0", "-3", "abc", "", "1,234"].map(parseGoodsValue), [49.9, 49.9, 1200, 1200.5, null, null, null, null, null]);
});

test("5b — nur die offene Adressart fragt nach der Adressart; der Warenwert je Paket hat einen eigenen Hinweis", () => {
  const mit = (openInputs) => {
    const basis = vergleich();
    return readShipmentComparison({ ...basis, comparisons: [{ ...basis.comparisons[0], separate: option("separate", 2, betrag(2816, 536), { priceStatus: "estimate", extrapolated: true, openInputs }) }] });
  };
  const sep = (c) => c.comparisons[0].separate;
  assert.deepEqual([sep(mit(["goodsValueSplit"])).needsAddressType, priceCaveatText(sep(mit(["goodsValueSplit"])))], [false, "Vorläufiger Preis. Den Warenwert je Paket geben Sie beim Vorbereiten an."]);
  assert.deepEqual([sep(mit(["goodsValueSplit", "deliveryIsResidential"])).needsAddressType, /Geschäftsadresse/.test(priceCaveatText(sep(mit(["deliveryIsResidential"]))))], [true, true]);
});

test("6 — der Stand einer Auswahl: Teilerfolg heißt nie „alles gebucht“, Unklares sperrt den Rest", () => {
  const faelle = [
    [["booked", "label_ready", "booked"], {}, "done", /^Alle 3 Sendungen sind gebucht$/],
    [["booked", "booked"], {}, "done", /^Beide Sendungen sind gebucht$/],
    [["booked", "booked", "unclear"], {}, "unclear", /^2 von 3 Sendungen gebucht, eine wird geprüft$/],
    [["booked", "running", "open"], {}, "running", /wird gerade gebucht/],
    [["booked", "rejected", "open"], {}, "refresh", /^1 von 3 Sendungen gebucht$/],
    [["booked", "open", "open"], {}, "resume", /^1 von 3 Sendungen gebucht$/],
    [["booked", "open", "open"], { reservedUntil: null }, "refresh", /^1 von 3 Sendungen gebucht$/],
    [["open", "open"], { reservedUntil: null }, "refresh", /^Noch nichts gebucht$/],
    [["open", "open", "open"], { state: "prepared" }, "confirm", /prüfen und bestätigen/],
    [["booked", "open", "open"], { bookingEnabled: false }, "blocked", /^1 von 3 Sendungen gebucht$/],
    [[{ status: "booked", handoverMode: "own_daily_pickup", handoverUnderReview: true }, "open"], {}, "handover", /eine Übergabe wird geprüft/],
    [["booked", "open"], { state: "cancelled" }, "closed", /Auswahl beendet, 1 von 2/],
  ];
  for (const [stati, extra, phase, titel] of faelle) {
    const p = gelesen(stati, extra);
    assert.equal(planPhase(p), phase, JSON.stringify(stati));
    assert.match(planHeadline(p).title, titel);
    if (phase !== "done") assert.doesNotMatch(`${planHeadline(p).title} ${planHeadline(p).text}`, /^Alle|erfolgreich/);
  }
  assert.match(planHeadline(gelesen(["booked", "unclear"])).text, /buchen Sie diese Pakete nicht noch einmal/);
  assert.equal(confirmButtonText(gelesen(["booked", "open", "open"])), "2 Sendungen zahlungspflichtig buchen");
});

test("7 — unvollständige oder fremde Stände werden nicht gezeigt, also auch nicht gebucht", () => {
  assert.equal(readShipmentPlan(plan(["open"], { revision: 0 })), null);
  assert.equal(readShipmentPlan(plan(["open"], { state: "neu" })), null);
  assert.equal(readShipmentPlan(plan(["vielleicht"])), null);
  const p = plan(["open", "open"]); p.counts.shipments = 3;
  assert.equal(readShipmentPlan(p), null, "Anzahl und Teile müssen zusammenpassen");
  assert.equal(readShipmentPlanList({ plans: [plan(["open"]), { planId: "x" }] }).length, 1);
  assert.equal(readShipmentPlanList({}), null);
});

test("8 — Fehlertexte: der Vertragstext des Servers, nie ein Rohfehler", () => {
  assert.equal(planErrorText(409, { code: "PLAN_TOTAL_CHANGED", error: "Der Gesamtpreis hat sich geändert." }), "Der Gesamtpreis hat sich geändert.");
  assert.doesNotMatch(planErrorText(500, { error: "duplicate key value violates unique constraint" }), /duplicate/);
  assert.match(rejectionText("credit_exceeded"), /Buchungsrahmen .* Es wurde nichts beauftragt\.$/);
  assert.match(rejectionText("own_pickup_confirm"), /heute fehlt noch Ihre Bestätigung\. Es wurde nichts beauftragt\.$/);
  assert.equal(rejectionText("irgendwas"), rejectionText("not_booked"));
  assert.equal(COMPARE_REASON_TEXT.single_parcel, undefined, "bei einem Paket erscheint nichts");
  assert.match(COMPARE_REASON_TEXT.inventory, /Lagerauftrag.*gemeinsam/);
  assert.match(COMPARE_REASON_TEXT.customs, /Zollunterlagen.*gemeinsam/);
});

test("9 — keine Preisrechnung im Browser, keine Einkaufsquelle, keine Zusage zu Fahrerbesuchen", () => {
  const dateien = [["utils", "shipmentPlanView.mjs"], ["utils", "ownPickupView.mjs"], ["components", "plans", "ShipmentCompareCard.jsx"], ["components", "plans", "OpenPlansNotice.jsx"],
    ["components", "booking", "OwnPickupPanel.jsx"], ["components", "booking", "OwnPickupConfirmation.jsx"], ["pages", "ShipmentPlanPage.jsx"], ["api", "shipmentPlansApi.js"], ["api", "ownPickupApi.js"]].map((p) => lies(...p));
  for (const q of dateien) {
    assert.doesNotMatch(q, /jumingo|transglobal/i);
    assert.doesNotMatch(q, /(netCents|vatCents|grossCents)\s*[+*]|[+*]\s*\w+\.(netCents|vatCents|grossCents)/, "Beträge werden nicht addiert oder vervielfacht");
    assert.doesNotMatch(q, /localStorage|sessionStorage|dangerouslySetInnerHTML/);
  }
  assert.doesNotMatch(dateien.join("\n"), /ein Fahrer(besuch)? für alle|nur ein Fahrer|garantiert|Bestpreis/i);
});

test("10 — Buchen: je Aufruf eine Sendung, kein automatischer Neustart, nach einem Netzfehler zuerst der Stand", () => {
  const s = lies("pages", "ShipmentPlanPage.jsx");
  assert.equal((s.match(/bookNextPlanPart\(/g) || []).length, 1, "genau eine Stelle bucht");
  assert.match(s, /while \(lebt\.current && planRef\.current && planPhase\(planRef\.current\) === "resume"\)/);
  assert.match(s, /setMeldung\(\{ ton: "error", text: PLAN_FEHLER\.unklar, unklar: true \}\);\s*try \{ await leseStand\(\); \}/);
  assert.equal((s.match(/bucheRest\(\)/g) || []).length, 2, "nur nach der Bestätigung und über „Weiter buchen“");
  assert.match(s, /confirmedTotalGrossCents: plan\.openTotals\.grossCents/, "bestätigt wird genau der gezeigte Betrag");
});
