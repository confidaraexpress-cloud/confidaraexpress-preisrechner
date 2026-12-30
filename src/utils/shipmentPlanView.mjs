// Paketvergleich und geführte Aufteilung — was der Kunde liest (Betreiberauftrag 2026-12-27).
//
// Der Server liefert jede Zahl fertig: Beträge in Cent, Anzahl, Termine, Unterschied und dessen Gewissheit. Dieses Modul
// prüft nur die Form der Antwort (alles Unerwartete ergibt `null`, die Seite zeigt dann keinen Vergleich) und wählt
// Wörter. Es addiert, subtrahiert und rundet keine Preise.
//
// Drei Regeln für die Wörter:
//   • Ein Unterschied heißt nur dann ohne Vorbehalt so, wenn der Server ihn `confirmed` nennt.
//   • Ein Termin heißt „voraussichtlich“; es zählt die Sendung, die zuletzt ankommt.
//   • Genannt werden Sendungen und Abholaufträge, nie Fahrerbesuche — die sagt kein Paketdienst zu.

import { vatDisplay, vatSuffixText } from "./vatDisplayView.mjs";
import { isoDayDE } from "./formatters.js";
import { OWN_DAILY_PICKUP } from "./ownPickupOffer.mjs";

export const OPTION_KINDS = Object.freeze(["joint", "separate", "grouped"]);
export const PART_DONE = Object.freeze(["booked", "label_ready"]);
// Womit der Server eine Möglichkeit mit Daily Pickup vergleicht — immer am selben Tag.
const OWN_PICKUP_COMPARED_TO = Object.freeze({
  joint: "gemeinsam mit regulärer Abholung am selben Tag", separate: "einzeln mit regulärer Abholung am selben Tag", jointOwnPickup: "gemeinsam mit Daily Pickup",
});

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const ganzzahl = (v) => (Number.isSafeInteger(v) ? v : null);
const anzahl = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const kennung = (v) => (typeof v === "string" && /^[0-9a-f]{32}$/.test(v) ? v : null);
const tag = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v : null);

function leseBetrag(v) {
  const o = objekt(v);
  if (!o) return null;
  const [net, vat, gross] = [ganzzahl(o.netCents), ganzzahl(o.vatCents), ganzzahl(o.grossCents)];
  return net === null || vat === null || gross === null ? null : { netCents: net, vatCents: vat, grossCents: gross };
}

function leseUnterschied(v) {
  if (v === null || v === undefined) return null;
  const o = objekt(v);
  if (!o || !["confirmed", "provisional", "unknown"].includes(o.status) || !OPTION_KINDS.includes(o.comparedKind)) return null;
  if (o.status === "unknown") return { status: "unknown", comparedKind: o.comparedKind, netCents: null, grossCents: null };
  const [net, gross] = [ganzzahl(o.netCents), ganzzahl(o.grossCents)];
  return net === null || gross === null ? null : { status: o.status, comparedKind: o.comparedKind, netCents: net, grossCents: gross };
}

function leseOption(v, kind) {
  if (v === null || v === undefined) return null;
  const o = objekt(v);
  const totals = o ? leseBetrag(o.totals) : null;
  const shipments = o ? anzahl(o.shipments) : null;
  if (!o || !totals || !shipments || !text(o.optionKey) || o.kind !== kind) return undefined;
  if (!["exact", "estimate", "unknown"].includes(o.priceStatus)) return undefined;
  const groups = [];
  for (const g of Array.isArray(o.groups) ? o.groups : []) {
    const gelesen = objekt(g) && anzahl(g.shipments) && anzahl(g.parcelsPerShipment) ? { shipments: g.shipments, parcels: g.parcelsPerShipment } : null;
    if (!gelesen) return undefined;
    groups.push(gelesen);
  }
  return {
    optionKey: o.optionKey, kind, shipments, totals, priceStatus: o.priceStatus, groups,
    needsAddressType: Array.isArray(o.openInputs) && o.openInputs.includes("deliveryIsResidential"),
    needsGoodsValues: Array.isArray(o.openInputs) && o.openInputs.includes("goodsValueSplit"),
    extrapolated: o.extrapolated === true, collectionCostKnown: o.collectionCostKnown !== false,
    lastDeliveryDateMax: tag(o.lastDeliveryDateMax), lastDeliveryDateMin: tag(o.lastDeliveryDateMin),
    sameDaySurchargeNetCents: ganzzahl(o.sameDaySurchargeNetCents), guided: o.guided === true,
  };
}

/**
 * Dieselben Pakete der eigenen UPS-Tagesabholung mitgegeben: einzeln (`separateOwnPickup`, 2026-12-28) oder in einer
 * gemeinsamen Sendung (`jointOwnPickup`, 2026-12-29). Eigene Möglichkeiten neben den dreien, nie empfohlen. Unlesbar oder
 * nicht vorhanden heißt nur: Dieser Weg fehlt.
 */
function leseEigeneAbholung(v, kind) {
  const o = objekt(v);
  const option = o && o.handover === OWN_DAILY_PICKUP ? leseOption(o, kind) : null;
  if (!option || !tag(o.shippingDate)) return null;
  return { ...option, handover: OWN_DAILY_PICKUP, shippingDate: o.shippingDate, note: text(o.note), difference: leseUnterschied(o.difference),
    comparedTo: Object.hasOwn(OWN_PICKUP_COMPARED_TO, o.comparedTo) ? o.comparedTo : null };
}

/** Liest die Antwort des Vergleichs. `null`: nichts zu zeigen (kein Vergleich oder eine unbekannte Form). */
export function readShipmentComparison(body) {
  const d = objekt(body);
  if (!d || d.available !== true) return null;
  const comparisonId = kennung(d.comparisonId);
  const parcels = objekt(d.parcels);
  const count = parcels ? anzahl(parcels.count) : null;
  if (!comparisonId || !count || !Array.isArray(d.comparisons)) return null;
  // Verschiedene Pakete brauchen später einen Warenwert je Paket: Die Positionen müssen jedes Paket genau einmal nennen.
  const parcelTypes = (Array.isArray(parcels.types) ? parcels.types : []).filter(objekt)
    .map((t) => ({ label: parcelLabel(t), positions: (Array.isArray(t.positions) ? t.positions : []).filter((n) => anzahl(n)) }));
  const comparisons = [];
  for (const v of d.comparisons) {
    const o = objekt(v);
    if (!o || !text(o.key) || !text(o.serviceLabel) || !["pickup", "dropoff"].includes(o.fulfillmentMode)) return null;
    const [joint, separate, grouped] = OPTION_KINDS.map((k) => leseOption(o[k], k));
    if ([joint, separate, grouped].includes(undefined)) return null;
    const difference = leseUnterschied(o.difference);
    comparisons.push({
      key: o.key, serviceLabel: o.serviceLabel, publicCarrierId: text(o.publicCarrierId), fulfillmentMode: o.fulfillmentMode,
      collectionDate: tag(o.collectionDate), deviatesFromDate: o.deviatesFromDate === true,
      recommended: OPTION_KINDS.includes(o.recommended) ? o.recommended : null, difference, joint, separate, grouped,
      jointOwnPickup: leseEigeneAbholung(o.jointOwnPickup, "joint"), separateOwnPickup: leseEigeneAbholung(o.separateOwnPickup, "separate"),
    });
  }
  const coverage = objekt(d.coverage) || {};
  const booking = objekt(d.booking) || {};
  return {
    comparisonId, expiresAt: text(d.expiresAt), parcelCount: count,
    // Mit dieser spätesten Lieferung hat der Server verglichen; sie geht beim Vorbereiten unverändert zurück.
    deliverBy: tag((objekt(d.terms) || {}).deliverBy),
    parcelTypes,
    coverage: { complete: coverage.status === "complete", quotedGroups: ganzzahl(coverage.quotedGroups), possibleGroups: ganzzahl(coverage.possibleGroups) },
    booking: { enabled: booking.enabled === true, needsDetails: booking.needsDetails === true, maxShipments: anzahl(booking.maxShipments) },
    comparisons,
  };
}

/** Bietet der gelesene Vergleich „einzeln mit Daily Pickup“ an? `null` ohne Vergleich: dann ist nichts bekannt. */
export const offersSeparateOwnPickup = (comparison) =>
  (comparison && Array.isArray(comparison.comparisons) ? comparison.comparisons.some((v) => Boolean(v.separateOwnPickup)) : null);

const TEIL_STATUS = ["open", "rejected", "running", "unclear", "booked", "label_ready", "missing"];

/** Liest den Stand einer Auswahl. `null` bei jeder unbekannten Form: Die Seite bucht dann nichts. */
export function readShipmentPlan(body) {
  const d = objekt(body);
  if (!d || !kennung(d.planId) || !anzahl(d.revision)) return null;
  if (!["prepared", "confirmed", "completed", "cancelled"].includes(d.state) || !["separate", "grouped"].includes(d.kind)) return null;
  const totals = leseBetrag(d.totals);
  const openTotals = leseBetrag(d.openTotals);
  const c = objekt(d.counts);
  if (!totals || !openTotals || !c || !Array.isArray(d.parts) || d.parts.length === 0) return null;
  const counts = {};
  for (const k of ["shipments", "booked", "unclear", "running", "open", "rejected"]) {
    if (!Number.isSafeInteger(c[k]) || c[k] < 0) return null;
    counts[k] = c[k];
  }
  if (counts.shipments !== d.parts.length) return null;
  const parts = [];
  for (const p of d.parts) {
    const o = objekt(p);
    const betrag = o ? leseBetrag(o.totals) : null;
    if (!o || !anzahl(o.position) || !TEIL_STATUS.includes(o.status) || !betrag) return null;
    parts.push({
      position: o.position, status: o.status, totals: betrag, packages: (Array.isArray(o.packages) ? o.packages : []).filter(objekt),
      goodsValue: typeof o.goodsValue === "number" ? o.goodsValue : null,
      deliveryDateMax: tag(o.deliveryDateMax), shipmentId: anzahl(o.shipmentId), trackingNumber: text(o.trackingNumber),
      orderConfirmationNumber: text(o.orderConfirmationNumber), labelReady: o.labelReady === true,
      ownPickup: o.handoverMode === "own_daily_pickup", handoverUnderReview: o.handoverUnderReview === true, rejection: text(o.rejection),
    });
  }
  const joint = objekt(d.joint);
  return {
    planId: d.planId, revision: d.revision, state: d.state, kind: d.kind, serviceLabel: text(d.serviceLabel) || "Versand",
    fulfillmentMode: d.fulfillmentMode === "dropoff" ? "dropoff" : "pickup", collectionDate: tag(d.collectionDate),
    ownPickup: d.handoverMode === "own_daily_pickup", handoverDate: tag(d.handoverDate),
    deliveryIsResidential: typeof d.deliveryIsResidential === "boolean" ? d.deliveryIsResidential : null,
    createdAt: text(d.createdAt), totals, openTotals, bookedTotals: leseBetrag(d.bookedTotals), counts, parts, bookingEnabled: d.bookingEnabled === true,
    reservationExpired: d.state === "confirmed" && d.reservedUntil === null,
    joint: joint && ganzzahl(joint.netCents) !== null && ganzzahl(joint.grossCents) !== null
      ? { netCents: joint.netCents, grossCents: joint.grossCents, exact: joint.exact === true } : null,
    difference: leseUnterschied(d.difference), lastDeliveryDateMax: tag(d.lastDeliveryDateMax),
  };
}

export function readShipmentPlanList(body) {
  const d = objekt(body);
  if (!d || !Array.isArray(d.plans)) return null;
  return d.plans.map(readShipmentPlan).filter(Boolean);
}

// ── Beträge ───────────────────────────────────────────────────────────────────────────────────────────────────────
const EURO = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
/** Cent als Betrag. Nur die Schreibweise — gerechnet wurde auf dem Server. */
export const centsText = (cents) => (Number.isSafeInteger(cents) ? EURO.format(cents / 100) : "—");

/** Betrag und Zusatz in der gewählten Preisanzeige („exkl. MwSt.“ zuerst, der andere Betrag darunter). */
export function totalsText(totals, vatMode) {
  const { primary, secondary } = vatDisplay({ net: totals ? totals.netCents : null, gross: totals ? totals.grossCents : null }, vatMode);
  const zeile = (b) => ({ amount: centsText(b.amount), suffix: vatSuffixText(b.isGross) });
  return { primary: zeile(primary), secondary: zeile(secondary) };
}

// ── Wörter ────────────────────────────────────────────────────────────────────────────────────────────────────────
export const parcelsText = (n) => (n === 1 ? "1 Paket" : `${n} Pakete`);
export const shipmentsText = (n) => (n === 1 ? "1 Sendung" : `${n} Sendungen`);

export const OPTION_TITLE = Object.freeze({
  joint: "Gemeinsam versenden", separate: "Einzeln versenden", grouped: "In Gruppen versenden",
});

export const OWN_PICKUP_OPTION_TITLE = Object.freeze({ joint: "Gemeinsam mit Daily Pickup", separate: "Einzeln mit Daily Pickup" });
export const optionTitle = (option) => (option.handover === OWN_DAILY_PICKUP ? OWN_PICKUP_OPTION_TITLE : OPTION_TITLE)[option.kind];
/** Die gemeinsame Sendung mit Daily Pickup bucht der Kunde am Angebot selbst; hier steht sie nur zum Vergleich. */
export const JOINT_OWN_PICKUP_HINT = "Auswählbar unten am Angebot, bei „Übergabe an UPS“.";

/** Der Unterschied der eigenen Tagesabholung zur genannten Lösung am selben Tag; leer ohne belegten Vergleich. */
export function ownPickupDifferenceText(option, vatMode) {
  const d = option.difference;
  if (!d || d.status === "unknown" || !option.comparedTo) return "";
  const { primary } = vatDisplay({ net: d.netCents, gross: d.grossCents }, vatMode);
  const gegen = OWN_PICKUP_COMPARED_TO[option.comparedTo];
  if (primary.amount === 0) return `Gleicher Preis wie ${gegen}.`;
  const vorbehalt = d.status === "confirmed" ? "" : "Nach jetzigem Stand ";
  return `${vorbehalt}${centsText(Math.abs(primary.amount))} ${primary.amount > 0 ? "günstiger" : "teurer"} als ${gegen}.`;
}

/** „2 Sendungen mit je 1 Paket“, bei Gruppen „1 Sendung mit 3 Paketen und 2 Sendungen mit je 1 Paket“. */
export function compositionText(option) {
  // Verschiedene Pakete stehen beim Server in eigenen Gruppen; hier zählt nur, wie viele Pakete eine Sendung hat.
  const jeAnzahl = new Map();
  for (const g of option.groups) jeAnzahl.set(g.parcels, (jeAnzahl.get(g.parcels) || 0) + g.shipments);
  const gruppen = [...jeAnzahl].map(([parcels, shipments]) => ({ parcels, shipments }));
  const teile = gruppen.sort((a, b) => b.parcels - a.parcels).map((g) => {
    const pakete = g.parcels === 1 ? "1 Paket" : `${g.parcels} Paketen`;
    return g.shipments === 1 ? `1 Sendung mit ${pakete}` : `${g.shipments} Sendungen mit je ${pakete}`;
  });
  if (teile.length === 0) return shipmentsText(option.shipments);
  return teile.length === 1 ? teile[0] : `${teile.slice(0, -1).join(", ")} und ${teile[teile.length - 1]}`;
}

export function handoverText({ fulfillmentMode, collectionDate, ownPickup = false }) {
  if (ownPickup) return "Übergabe an Ihre eigene UPS-Tagesabholung";
  if (fulfillmentMode === "dropoff") return "Abgabe im Paketshop";
  return collectionDate ? `Abholung am ${isoDayDE(collectionDate)}` : "Abholung";
}

const mitgabenVon = (vergleich) => [vergleich.jointOwnPickup, vergleich.separateOwnPickup].filter(Boolean);
const regulaereVon = (vergleich) => [vergleich.joint, vergleich.separate, vergleich.grouped].filter(Boolean);
/** Die Möglichkeiten eines Vergleichs, getrennt nach Übergabe: Jede Gruppe hat ihren eigenen Tag. */
export const comparisonGroups = (vergleich) => ({ regular: regulaereVon(vergleich), own: mitgabenVon(vergleich) });

/** Die Zeile über den Möglichkeiten mit Daily Pickup. Der Tag kann vor dem Abholtag liegen, der über demselben Vergleich steht. */
export const ownPickupGroupTitle = (option) => `Mit Daily Pickup, Übergabe am ${isoDayDE(option.shippingDate)}`;

/** Der Termin der Sendung, die zuletzt ankommt. Ohne Angabe steht das ausdrücklich da. */
export function lastDeliveryText(datum, shipments) {
  if (!datum) return "Zustelltermin noch nicht bekannt";
  return shipments > 1 ? `Letzte Sendung voraussichtlich bis ${isoDayDE(datum)}` : `Zustellung voraussichtlich bis ${isoDayDE(datum)}`;
}

/** Vorbehalte zum Preis einer Variante, in einem Satz; leer, wenn keiner nötig ist. */
export function priceCaveatText(option) {
  if (option.priceStatus === "unknown" || !option.collectionCostKnown) return "Die Kosten der Abholung sind für diese Variante nicht bekannt.";
  if (option.needsAddressType) return "Preis für eine Geschäftsadresse. An eine Privatadresse kann ein Zuschlag dazukommen.";
  if (option.needsGoodsValues) return "Vorläufiger Preis. Den Warenwert je Paket geben Sie beim Vorbereiten an.";
  if (option.extrapolated) return "Aus dem Preis einer Sendung berechnet. Vor der Buchung wird jede Sendung einzeln geprüft.";
  return "";
}

export function sameDayText(option) {
  const c = option.sameDaySurchargeNetCents;
  return c ? `Enthält ${centsText(c)} exkl. MwSt. für die Abholung heute.` : "";
}

/** Der Preisunterschied zwischen „gemeinsam“ und der verglichenen Aufteilung — nur so sicher, wie der Server ihn nennt. */
export function differenceText(difference, vatMode) {
  if (!difference) return "Zu diesen Bedingungen wird keine gemeinsame Sendung angeboten.";
  if (difference.status === "unknown") return "Der Preisunterschied steht nicht fest, weil nicht alle Kosten bekannt sind.";
  const { primary } = vatDisplay({ net: difference.netCents, gross: difference.grossCents }, vatMode);
  const cent = primary.amount;
  if (cent === 0) return "Beide Wege kosten gleich viel. Gemeinsam versenden ist der einfachere Weg.";
  const wer = cent > 0 ? OPTION_TITLE[difference.comparedKind] : OPTION_TITLE.joint;
  const betrag = `${centsText(Math.abs(cent))} (${vatSuffixText(primary.isGross)})`;
  return difference.status === "confirmed"
    ? `${wer} kostet ${betrag} weniger.`
    : `${wer} kostet nach jetzigem Stand ${betrag} weniger. Fest steht der Unterschied mit der Preisprüfung vor der Buchung.`;
}

/** Der Satz unter den Möglichkeiten mit regulärer Abholung; leer, wenn es dort nichts gegenüberzustellen gibt. */
export function comparisonSummaryText(vergleich, vatMode) {
  if (vergleich.difference) return differenceText(vergleich.difference, vatMode);
  if (regulaereVon(vergleich).length === 0) return "";
  if (vergleich.joint) return vergleich.separate || vergleich.grouped ? "" : "Mit regulärer Abholung werden zu diesen Bedingungen keine Einzelsendungen angeboten.";
  return vergleich.jointOwnPickup ? "Mit regulärer Abholung wird zu diesen Bedingungen keine gemeinsame Sendung angeboten." : differenceText(null, vatMode);
}

/** Der Vergleich kennt nur Tage. Hat der Kunde zusätzlich eine Uhrzeit gewählt, steht das dabei. */
export const timeLimitText = (deliverBy, zeit) => (deliverBy && zeit
  ? `Verglichen wird bis zum ${isoDayDE(deliverBy)}. Ihre Uhrzeit (${zeit} Uhr) ist dabei nicht berücksichtigt.` : "");

export function coverageText(coverage) {
  if (coverage.complete) return "Verglichen wurden alle Aufteilungen Ihrer Pakete in den verfügbaren Tarifen.";
  const { quotedGroups: q, possibleGroups: p } = coverage;
  return q && p && q < p
    ? `Verglichen wurden ${q} von ${p} möglichen Paketgruppen. Weitere Aufteilungen sind nicht geprüft.`
    : "Verglichen wurde nur ein Teil der möglichen Aufteilungen, weil nicht alle Preise vorlagen.";
}

/** Welcher Vergleich zuerst steht: der erste des Servers. Geht Daily Pickup nur bei einem anderen, steht dieser als `daily` sichtbar
    darunter; die übrigen (andere Übergabe, anderer Tarif) sind eingeklappt. */
export function splitComparisons({ comparisons }) {
  const [main = null, ...weitere] = comparisons;
  const daily = main && mitgabenVon(main).length === 0 ? weitere.find((v) => mitgabenVon(v).length > 0) || null : null;
  return { main, daily, more: weitere.filter((v) => v !== daily) };
}

/** Verschiedene Pakete brauchen einen Warenwert je Paket; gleiche teilt der Server gleichmäßig auf. */
export const needsParcelValues = (vergleich) => vergleich.parcelTypes.length > 1;

/** Die einzelnen Pakete in der Reihenfolge der Eingabe — für die Felder „Warenwert je Paket“. `null`: Zuordnung unklar. */
export function parcelRows(vergleich) {
  const zeilen = vergleich.parcelTypes.flatMap((t) => t.positions.map((nr) => ({ nr, label: t.label }))).sort((a, b) => a.nr - b.nr);
  return zeilen.length === vergleich.parcelCount && zeilen.every((z, i) => z.nr === i + 1) ? zeilen : null;
}

const zahlText = (v) => String(v ?? "").trim().replace(".", ",");
export const parcelLabel = (p) => `${zahlText(p.weight)} kg, ${zahlText(p.length)} × ${zahlText(p.width)} × ${zahlText(p.height)} cm`;

/** Deutsche Eingabe eines Warenwerts → Zahl in Euro mit höchstens zwei Nachkommastellen, sonst `null`. */
export function parseGoodsValue(eingabe) {
  const t = String(eingabe ?? "").trim();
  if (!/^\d{1,3}(\.\d{3})+(,\d{1,2})?$|^\d+([.,]\d{1,2})?$/.test(t)) return null;
  const normal = /,/.test(t) || /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(normal);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// ── Stand einer Auswahl ───────────────────────────────────────────────────────────────────────────────────────────
export const PART_STATUS_VIEW = Object.freeze({
  open:        { badge: "badge-gray",   label: "Noch nicht gebucht" },
  running:     { badge: "badge-blue",   label: "Wird gebucht" },
  booked:      { badge: "badge-green",  label: "Gebucht" },
  label_ready: { badge: "badge-green",  label: "Gebucht, Versandlabel bereit" },
  unclear:     { badge: "badge-yellow", label: "Buchung wird geprüft" },
  rejected:    { badge: "badge-red",    label: "Nicht gebucht" },
  missing:     { badge: "badge-red",    label: "Nicht gebucht" },
});

const ABLEHNUNG = Object.freeze({
  price_changed: "Der Preis hat sich geändert.",
  collection_changed: "Der Abholtermin hat sich geändert.",
  credit_exceeded: "Ihr Buchungsrahmen reicht für diese Sendung nicht aus.",
  legal_changed: "Die Vertragsunterlagen wurden aktualisiert.",
  not_available: "Dieses Angebot ist nicht mehr verfügbar.",
  own_pickup: "Die Übergabe an Ihre eigene UPS-Tagesabholung ist nicht mehr möglich.",
  own_pickup_confirm: "Für die Übergabe heute fehlt noch Ihre Bestätigung.",
  not_booked: "Diese Sendung konnte nicht gebucht werden.",
});
export const rejectionText = (grund) => `${ABLEHNUNG[grund] || ABLEHNUNG.not_booked} Es wurde nichts beauftragt.`;

/**
 * Was die Seite jetzt anbietet. Reihenfolge = Vorrang: Eine ungeklärte Sendung sperrt alles Weitere, danach eine
 * laufende, dann der offene Rest.
 *   closed · done · unclear · handover · running · blocked · refresh · resume · confirm
 */
export function planPhase(plan) {
  const { counts, state } = plan;
  if (state === "completed" || counts.booked === counts.shipments) return "done";
  if (state === "cancelled") return "closed";
  if (counts.unclear > 0) return "unclear";
  if (counts.running > 0) return "running";
  if (plan.parts.some((p) => p.handoverUnderReview)) return "handover";
  if (!plan.bookingEnabled) return "blocked";
  // Nach Ablauf der Reservierung bucht der Server nichts mehr: erst neu prüfen, dann neu bestätigen.
  if (counts.rejected > 0 || plan.reservationExpired) return "refresh";
  return state === "confirmed" ? "resume" : "confirm";
}

/** Überschrift und Satz zum Stand — nie „alles gebucht“, solange eine Sendung fehlt. */
export function planHeadline(plan) {
  const { counts } = plan;
  const gebucht = `${counts.booked} von ${counts.shipments} Sendungen gebucht`;
  switch (planPhase(plan)) {
    case "done": return { tone: "success", title: counts.shipments === 1 ? "Die Sendung ist gebucht" : counts.shipments === 2 ? "Beide Sendungen sind gebucht" : `Alle ${counts.shipments} Sendungen sind gebucht`,
      text: "Jede Sendung hat ihre eigene Sendungsnummer und ihr eigenes Versandlabel." };
    case "closed": return { tone: "info", title: counts.booked > 0 ? `Auswahl beendet, ${gebucht}` : "Auswahl beendet",
      text: counts.booked > 0 ? "Die gebuchten Sendungen bleiben bestehen. Die übrigen wurden nicht beauftragt." : "Es wurde nichts beauftragt." };
    case "unclear": return { tone: "info", title: counts.booked > 0 ? `${gebucht}, eine wird geprüft` : "Eine Buchung wird geprüft",
      text: "Der Paketdienst hat den Ausgang noch nicht bestätigt. Wir klären das und melden uns. Bitte buchen Sie diese Pakete nicht noch einmal; die übrigen Sendungen warten so lange." };
    case "handover": return { tone: "info", title: `${gebucht}, eine Übergabe wird geprüft`,
      text: "Bei einer Sendung weicht die Übergabe von Ihrer Auswahl ab. Wir klären das; die übrigen Sendungen warten so lange." };
    case "running": return { tone: "info", title: "Eine Sendung wird gerade gebucht", text: "Der Stand aktualisiert sich gleich." };
    case "blocked": return { tone: "info", title: counts.booked > 0 ? `${gebucht}` : "Buchung derzeit nicht möglich",
      text: "Die gemeinsame Buchung mehrerer Einzelsendungen ist derzeit nicht freigeschaltet. Es wurde nichts Weiteres beauftragt." };
    case "refresh": return counts.rejected === 0
      ? { tone: "info", title: counts.booked > 0 ? gebucht : "Noch nichts gebucht",
        text: "Seit Ihrer Bestätigung ist zu viel Zeit vergangen. Prüfen Sie die Preise der offenen Sendungen neu und bestätigen Sie sie dann." }
      : { tone: "error", title: counts.booked > 0 ? `${gebucht}` : "Noch nichts gebucht",
      text: "Mindestens eine Sendung konnte nicht gebucht werden. Prüfen Sie die Preise der offenen Sendungen neu und bestätigen Sie sie dann." };
    case "resume": return { tone: "info", title: `${gebucht}`,
      text: "Sie haben die Auswahl bestätigt, aber noch nicht alle Sendungen sind gebucht." };
    default: return counts.booked > 0
      ? { tone: "info", title: gebucht, text: "Bitte bestätigen Sie die offenen Sendungen." }
      : { tone: null, title: "Auswahl prüfen und bestätigen", text: "Bis zu Ihrer Bestätigung wird nichts beauftragt." };
  }
}

export const confirmButtonText = (plan) => {
  const n = plan.counts.shipments - plan.counts.booked;
  return n === 1 ? "1 Sendung zahlungspflichtig buchen" : `${n} Sendungen zahlungspflichtig buchen`;
};

// ── Fehler ────────────────────────────────────────────────────────────────────────────────────────────────────────
export const PLAN_FEHLER = Object.freeze({
  netz: "Der Server ist gerade nicht erreichbar. Bitte prüfen Sie Ihre Verbindung.",
  unklar: "Wir haben keine Antwort erhalten. Der aktuelle Stand wird neu geladen; bitte buchen Sie nichts doppelt.",
  allgemein: "Das hat nicht geklappt. Bitte versuchen Sie es erneut.",
});
// Nur Antworten dieses Vertrags tragen einen Kundentext, den die Seite wörtlich zeigt. Ein 5xx ohne Kennung nie.
const EIGENE_CODES = /^(PLAN_|COMPARISON_|OPTION_|GOODS_VALUE_|ADDRESS|SOURCE_ALREADY|QUOTES_|TOO_MANY|CONTACT_|CREDIT_|OWN_PICKUP_|BUSINESS_|BILLING_|LEGAL_|TERMS_|PROHIBITED_|OFFER_)/;
export function planErrorText(status, body) {
  const d = objekt(body) || {};
  if (typeof d.code === "string" && EIGENE_CODES.test(d.code) && text(d.error)) return d.error;
  return status >= 400 && status < 500 && text(d.error) && d.error.includes(" ") ? d.error : PLAN_FEHLER.allgemein;
}
/** Nach diesen Antworten zeigt die Seite den aktuellen Stand statt des alten. */
export const planNeedsReload = (code) => ["PLAN_REVISION_CHANGED", "PLAN_REFRESH_REQUIRED", "PLAN_TOTAL_CHANGED", "PLAN_NOT_CONFIRMED",
  "PLAN_PART_UNRESOLVED", "PLAN_HANDOVER_REVIEW", "PLAN_CLOSED"].includes(code);

export const COMPARE_REASON_TEXT = Object.freeze({
  quota: "Der Vergleich mit Einzelsendungen macht eine kurze Pause. Die Angebote unten sind davon nicht betroffen.",
  expired: "Der Vergleich ist abgelaufen. Mit einer neuen Berechnung ist er wieder da.",
  quotes_failed: "Preise für Einzelsendungen liegen gerade nicht vor. Die Angebote unten sind davon nicht betroffen.",
  too_many_types: "Bei so vielen verschiedenen Paketen vergleichen wir Einzelsendungen nicht automatisch.",
  // Der Auftrag kennt Artikel und Mengen, aber nicht, was in welchem Paket liegt — eine Aufteilung wäre geraten.
  inventory: "Diese Sendung gehört zu einem Lagerauftrag. Die Pakete gehen deshalb gemeinsam auf die Reise.",
  customs: "Für diese Strecke sind Zollunterlagen nötig. Die Pakete gehen deshalb gemeinsam auf die Reise.",
});
