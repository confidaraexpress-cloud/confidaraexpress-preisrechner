// Eigene UPS-Tagesabholung — Texte und Antwortprüfung (Betreiberauftrag 2026-12-27).
//
// Der Kunde hat bereits eine fest vereinbarte tägliche UPS-Abholung und gibt ihr das Paket mit. Ob das für dieses
// Angebot, diese Adresse und den Versandtag der Sendung zulässig ist, sagt allein der Server (`offered`, `available`). Eine Einrichtung ist
// nicht nötig (Betreiberauftrag 2026-12-28): Der Kunde wählt am Angebot und bestätigt genau einmal, zusammen mit der
// Buchung. Text und Fassung dieser Bestätigung kommen vom Server. Die Seite wechselt nie von selbst die Übergabe.
//
// Bewusst ein eigenes Modul: utils/pickupContractView.mjs beschreibt die von uns BEAUFTRAGTE Abholung und nennt keinen
// Paketdienst. Die Wahl an der Karte (Wunsch, zweiter Preis) steht in utils/ownPickupOffer.mjs.
import { isoDayDE } from "./formatters.js";
import { HANDOVER_CHOICE_TEXT, OWN_DAILY_PICKUP, collectionQuoteOf, readOwnPickupOffer } from "./ownPickupOffer.mjs";

export { OWN_DAILY_PICKUP };
export const OWN_PICKUP_UNAVAILABLE_CODE = "OWN_PICKUP_UNAVAILABLE";
export const OWN_PICKUP_CHANGED_CODE = "OFFER_CHANGED";   // Name des Servers (lib/ownPickup/selection.js)
export const OWN_PICKUP_CONFIRMATION_CODE = "OWN_PICKUP_CONFIRMATION_REQUIRED";

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const tag = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export const OWN_PICKUP_TEXT = Object.freeze({
  title: HANDOVER_CHOICE_TEXT.title,
  collection: HANDOVER_CHOICE_TEXT.collection,
  collectionHint: "Wir beauftragen für diese Sendung eine Abholung. Sie ist im Preis enthalten.",
  own: "Eigene UPS-Tagesabholung",
  ownChoice: HANDOVER_CHOICE_TEXT.own,
  ownHint: HANDOVER_CHOICE_TEXT.ownHint,
  notSmart: "Gilt nicht für UPS Smart Pickup.",
  noCollection: "Wir beauftragen keine zusätzliche Abholung.",
  notTaken: "Nimmt der Fahrer die Sendung nicht mit, beauftragen wir nicht von selbst einen Ersatz. Bitte melden Sie sich dann bei uns.",
  confirmMissing: "Bitte bestätigen Sie die Übergabe an Ihre eigene UPS-Tagesabholung.",
  confirmed: "Sie haben die Übergabe an Ihre eigene UPS-Tagesabholung für diese Buchung bestätigt.",
  checking: "Übergabe und Preis werden geprüft …",
  change: "Reguläre Abholung wählen",
  retry: "Erneut prüfen",
  choose: "Bitte wählen Sie zuerst die Übergabe an UPS.",
  notOffered: "Für dieses Angebot steht Daily Pickup an diesem Versandtag nicht zur Verfügung.",
  changeRest: "Für die offenen Sendungen können Sie stattdessen eine Abholung beauftragen. Tag und Preis werden dabei neu geprüft.",
  loadError: "Ob Ihre eigene UPS-Tagesabholung möglich ist, konnte gerade nicht geprüft werden.",
  failed: "Die Übergabe konnte nicht geändert werden. Bitte versuchen Sie es erneut.",
  rebind: "Bitte bestätigen Sie die Art der Lieferadresse. Der Preis gilt dann für die gewählte Übergabe.",
  dayChanged: "Der Übergabetag hat sich geändert. Bitte wählen Sie die Übergabe an UPS noch einmal.",
  underReviewText: "Bei dieser Buchung prüfen wir noch, ob keine zusätzliche Abholung beauftragt wurde. Bitte melden Sie sich bei uns, bevor Sie die Sendung übergeben.",
  noScan: "UPS hat die Sendung noch nicht erfasst. Bitte prüfen Sie, ob sie mitgenommen wurde, und melden Sie sich sonst bei uns. Eine Ersatzabholung beauftragen wir nicht von selbst.",
  badge: "Eigene UPS-Tagesabholung",
  underReview: "Übergabe wird geprüft",
});

/** Liest die Statusantwort. `null`: nichts anzeigen (nicht angeboten, unbekannte Form, Server ohne diesen Weg). */
export function readOwnPickupStatus(body) {
  const d = objekt(body);
  if (!d || d.offered !== true) return null;
  const a = objekt(d.senderAddress) || {};
  const adresse = [text(a.company), text(a.streetAndNumber), [text(a.postalCode), text(a.city)].filter(Boolean).join(" ") || null].filter(Boolean);
  const b = objekt(d.confirmation) || {};
  const confirmation = text(b.version) && text(b.text) ? { version: b.version, text: text(b.text), hint: text(b.hint) || OWN_PICKUP_TEXT.noCollection } : null;
  const available = d.available === true && tag(d.shippingDate) !== null && adresse.length > 0 && confirmation !== null;
  return {
    // `bound`: Die Wahl steht noch am Angebot, auch wenn sie nicht mehr trägt — dann muss der Kunde sie zurücknehmen können.
    // `today`: Der Übergabetag ist heute. Ein älterer Server nennt es nicht und bietet auch nur heute an.
    today: d.today === undefined || d.today === true, note: available ? text(d.note) : null,
    available, selected: available && d.selected === true, bound: d.bound === true || d.selected === true, message: available ? null : text(d.message) || OWN_PICKUP_TEXT.loadError,
    address: adresse, shippingDate: tag(d.shippingDate), confirmation,
    // Für genau diesen Preisstand hat der Kunde schon bestätigt (Neuladen nach einem abgebrochenen Versuch).
    confirmed: available && d.selected === true && d.confirmed === true,
    selectableUntil: typeof d.selectableUntil === "string" && /^\d{2}:\d{2}$/.test(d.selectableUntil) ? d.selectableUntil : null,
  };
}

/** Eine Übergabefläche ohne Antwort des Servers: Der gewünschte Weg steht nicht zur Verfügung, der Kunde wählt neu. */
export const ownPickupNotAvailable = (message) => ({
  available: false, selected: false, bound: false, message, address: [], shippingDate: null, today: false, note: null, confirmation: null, confirmed: false, selectableUntil: null,
});

/** Wofür die Bestätigung gilt: Angebot, Preisstand, Versandtag und Wortlaut. Ändert sich etwas davon, gilt sie nicht mehr. */
export function ownPickupConfirmationKey(kennung, revision, status) {
  return status && status.selected && status.confirmation ? [kennung, revision, status.shippingDate, status.confirmation.version].join("|") : null;
}
/** Die Bestätigung für die Buchungsanfrage — nur Fassung und Ja, nie ein Text. */
export const ownPickupConfirmationPayload = (status) => ({ ownPickupConfirmation: { confirmed: true, version: status.confirmation.version } });

/** Die Übergabezeile einer gebuchten Sendung — `null` für jede andere Übergabe. */
export function ownPickupShipmentText(s) {
  const z = objekt(s) || {};
  if (z.handover_mode !== OWN_DAILY_PICKUP) return null;
  if (z.handover_under_review === true) return `${OWN_PICKUP_TEXT.badge}. ${OWN_PICKUP_TEXT.underReviewText}`;
  if (z.handover_day_passed === true && ["booked", "label_ready"].includes(z.customer_status)) return `${OWN_PICKUP_TEXT.badge}. ${OWN_PICKUP_TEXT.noScan}`;
  // Der bestätigte Tag; ein älterer Server nennt ihn nicht.
  return tag(z.handover_date) ? `${OWN_PICKUP_TEXT.badge}, ${ownPickupDayText(z.handover_date)}` : OWN_PICKUP_TEXT.badge;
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
  const { handoverMode: _modus, handoverDate: _tag, handoverChoice: _wahl, collectionQuote: _regulaer, priceInputs, priceComponents, ...rest } = t;   // eslint-disable-line no-unused-vars
  // Nennt das Angebot beide Preise, steht sofort der des gewählten Weges da; verbindlich wird er mit der Lieferadresse.
  const regulaer = collectionQuoteOf(t);
  const eigen = readOwnPickupOffer(t);
  const preis = samePrice && priceInputs ? {} : d.selected
    ? (eigen && eigen.available ? { netPrice: eigen.netPrice, vatAmount: eigen.vatAmount, finalPrice: eigen.finalPrice } : {})
    : regulaer || {};
  return { ...rest, ...preis, ...(d.selected && eigen && regulaer ? { collectionQuote: regulaer } : {}), ...(samePrice ? { priceInputs, priceComponents } : {}), offerRevision: d.offerRevision, ...(d.selected ? { handoverMode: OWN_DAILY_PICKUP, handoverDate: d.shippingDate } : {}) };
}

/** Der Wunsch entfällt, ohne dass der Server etwas geändert hat: wieder die gewöhnliche Abholung mit ihrem Preis. */
export function tariffWithoutHandoverWish(tariff) {
  const { handoverChoice: _wahl, collectionQuote: _regulaer, ...rest } = tariff;   // eslint-disable-line no-unused-vars
  return { ...rest, ...(collectionQuoteOf(tariff) || {}) };
}

export const ownPickupDeadlineText = (status) => (status.today && status.selectableUntil ? `Heute wählbar bis ${status.selectableUntil} Uhr.` : "");
/** „Übergabe am 08.01.2027“ — `today` nur auf Aussage des Servers. */
export const ownPickupDayText = (datum, today = false) => (tag(datum) ? `Übergabe ${today === true ? "heute," : "am"} ${isoDayDE(datum)}` : "Übergabe durch Sie");
/** „So geht es weiter“ nach der Buchung, mit dem bestätigten Tag. */
export const ownPickupNextStepText = (datum) => `Geben Sie Ihre Sendung${tag(datum) ? ` am ${isoDayDE(datum)}` : ""} Ihrer eigenen UPS-Tagesabholung mit. Wir haben keine zusätzliche Abholung beauftragt.`;

/** Der Text einer Ablehnung: Der Server liefert ihn fertig, ein 5xx oder eine fremde Form nie. */
export function ownPickupErrorText(status, body) {
  const d = objekt(body) || {};
  const eigen = typeof d.code === "string" && /^(OWN_PICKUP_|OFFER_|PLAN_)/.test(d.code) && text(d.error);
  return status >= 400 && status < 500 && eigen ? d.error : OWN_PICKUP_TEXT.failed;
}
