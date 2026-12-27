// Eigene UPS-Tagesabholung — Texte und Antwortprüfung (Betreiberauftrag 2026-12-27).
//
// Der Kunde hat bereits eine fest vereinbarte tägliche UPS-Abholung und gibt ihr das Paket mit. Ob das für dieses
// Angebot, diese Adresse und heute zulässig ist, sagt allein der Server (`offered`, `available`). Die Seite zeigt ohne
// `offered` gar nichts und schlägt nie von selbst eine andere Übergabe vor.
//
// Bewusst ein eigenes Modul: utils/pickupContractView.mjs beschreibt die von uns BEAUFTRAGTE Abholung und nennt keinen
// Paketdienst.
import { isoDayDE } from "./formatters.js";

export const OWN_DAILY_PICKUP = "own_daily_pickup";
export const OWN_PICKUP_UNAVAILABLE_CODE = "OWN_PICKUP_UNAVAILABLE";

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const tag = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export const OWN_PICKUP_TEXT = Object.freeze({
  title: "Übergabe an UPS",
  collection: "Abholung beauftragen",
  collectionHint: "Wir beauftragen für diese Sendung eine Abholung. Sie ist im Preis enthalten.",
  own: "Eigene UPS-Tagesabholung",
  ownHint: "Sie haben an dieser Adresse bereits eine fest vereinbarte tägliche UPS-Abholung und geben das Paket dort mit.",
  notSmart: "Gilt nicht für UPS Smart Pickup.",
  confirmToday: "An dieser Adresse kommt heute unsere fest vereinbarte UPS-Abholung.",
  confirmPending: "Der Fahrer war heute noch nicht da. Wir geben das Paket bei dieser Abholung mit.",
  shippingToday: "Versandtag heute",
  noCollection: "Wir beauftragen keine zusätzliche Abholung.",
  notTaken: "Nimmt der Fahrer das Paket heute nicht mit, beauftragen wir nicht von selbst einen Ersatz. Bitte melden Sie sich dann bei uns.",
  confirmBoth: "Bitte bestätigen Sie beide Angaben.",
  apply: "Übergabe übernehmen",
  change: "Doch Abholung beauftragen",
  pending: "Sie haben die eigene UPS-Tagesabholung gewählt, aber noch nicht übernommen. Bitte übernehmen Sie sie oder wählen Sie „Abholung beauftragen“.",
  changeRest: "Für die offenen Sendungen können Sie stattdessen eine Abholung beauftragen. Tag und Preis werden dabei neu geprüft.",
  loadError: "Ob Ihre eigene UPS-Tagesabholung möglich ist, konnte gerade nicht geprüft werden.",
  failed: "Die Übergabe konnte nicht geändert werden. Bitte versuchen Sie es erneut.",
  rebind: "Bitte bestätigen Sie die Art der Lieferadresse. Der Preis gilt dann für die gewählte Übergabe.",
  nextStep: "Paket heute Ihrer eigenen UPS-Tagesabholung mitgeben. Wir haben keine zusätzliche Abholung beauftragt.",
  underReviewText: "Bei dieser Buchung prüfen wir noch, ob keine zusätzliche Abholung beauftragt wurde. Bitte melden Sie sich bei uns, bevor Sie das Paket übergeben.",
  noScan: "UPS hat das Paket noch nicht erfasst. Bitte prüfen Sie, ob es mitgenommen wurde, und melden Sie sich sonst bei uns. Eine Ersatzabholung beauftragen wir nicht von selbst.",
  badge: "Eigene UPS-Tagesabholung",
  underReview: "Übergabe wird geprüft",
});

/** Liest die Statusantwort. `null`: nichts anzeigen (nicht angeboten, unbekannte Form, Server ohne diesen Weg). */
export function readOwnPickupStatus(body) {
  const d = objekt(body);
  if (!d || d.offered !== true) return null;
  const a = objekt(d.senderAddress) || {};
  const adresse = [text(a.company), text(a.streetAndNumber), [text(a.postalCode), text(a.city)].filter(Boolean).join(" ") || null].filter(Boolean);
  const available = d.available === true && tag(d.shippingDate) !== null && adresse.length > 0;
  return {
    // `bound`: Die Wahl steht noch am Angebot, auch wenn sie nicht mehr trägt — dann muss der Kunde sie zurücknehmen können.
    available, selected: available && d.selected === true, bound: d.bound === true || d.selected === true, message: available ? null : text(d.message) || OWN_PICKUP_TEXT.loadError,
    address: adresse, shippingDate: tag(d.shippingDate),
    selectableUntil: typeof d.selectableUntil === "string" && /^\d{2}:\d{2}$/.test(d.selectableUntil) ? d.selectableUntil : null,
  };
}

/** Die Übergabezeile einer gebuchten Sendung — `null` für jede andere Übergabe. */
export function ownPickupShipmentText(s) {
  const z = objekt(s) || {};
  if (z.handover_mode !== OWN_DAILY_PICKUP) return null;
  if (z.handover_under_review === true) return `${OWN_PICKUP_TEXT.badge}. ${OWN_PICKUP_TEXT.underReviewText}`;
  if (z.handover_day_passed === true && ["booked", "label_ready"].includes(z.customer_status)) return `${OWN_PICKUP_TEXT.badge}. ${OWN_PICKUP_TEXT.noScan}`;
  return OWN_PICKUP_TEXT.badge;
}

/** Trägt dieses Angebot die Übergabe an die eigene Tagesabholung? */
export const isOwnPickupTariff = (tariff) => (objekt(tariff) || {}).handoverMode === OWN_DAILY_PICKUP;

/**
 * Das Angebot nach einem Wechsel der Übergabe: neuer Preisstand, und die bisherige Preisbindung gilt nicht mehr — der
 * Kunde bestätigt die Art der Lieferadresse neu und sieht dabei den Preis der gewählten Übergabe. `samePrice`: nur der Modus wird nachgetragen, der Preisstand ist derselbe
 * (Neuladen). `null` bei fremder Form.
 */
export function tariffWithHandover(tariff, body, { samePrice = false } = {}) {
  const t = objekt(tariff), d = objekt(body);
  if (!t || !d || typeof d.selected !== "boolean" || !Number.isSafeInteger(d.offerRevision) || d.offerRevision < 0) return null;
  if (d.selected && !tag(d.shippingDate)) return null;
  const { handoverMode: _modus, handoverDate: _tag, priceInputs, priceComponents, ...rest } = t;   // eslint-disable-line no-unused-vars
  return { ...rest, ...(samePrice ? { priceInputs, priceComponents } : {}), offerRevision: d.offerRevision, ...(d.selected ? { handoverMode: OWN_DAILY_PICKUP, handoverDate: d.shippingDate } : {}) };
}

export const ownPickupDeadlineText = (status) => (status.selectableUntil ? `Heute wählbar bis ${status.selectableUntil} Uhr.` : "");
export const ownPickupDayText = (datum) => (datum ? `${OWN_PICKUP_TEXT.shippingToday}, ${isoDayDE(datum)}` : OWN_PICKUP_TEXT.shippingToday);

/** Der Text einer Ablehnung: Der Server liefert ihn fertig, ein 5xx oder eine fremde Form nie. */
export function ownPickupErrorText(status, body) {
  const d = objekt(body) || {};
  const eigen = typeof d.code === "string" && /^(OWN_PICKUP_|OFFER_|PLAN_)/.test(d.code) && text(d.error);
  return status >= 400 && status < 500 && eigen ? d.error : OWN_PICKUP_TEXT.failed;
}
