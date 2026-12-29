// Zwei Übergabewege an EINEM Tarif: die gewöhnliche Abholung und die eigene UPS-Tagesabholung („Daily Pickup“)
// (Betreiberauftrag 2026-12-28; Vertrag: docs/frontend-vertraege.md „Eigene UPS-Tagesabholung“).
//
// Der Server legt den zweiten Preis als `ownPickup` an das Angebot. Hier wird er nur gelesen und benannt — kein Betrag
// wird gebildet, und ohne lesbare Angabe gibt es keine Auswahl. Die Wahl des Kunden steht als `handoverChoice` am
// Angebot: ein Wunsch. Gebunden (`handoverMode`) ist sie erst, wenn der Server sie bestätigt hat.
//
// Der Übergabetag ist der Versandtag der Sendung (Betreiberauftrag 2026-12-29). Beide Wege nennen ihren Tag, und die beiden
// Tage können sich unterscheiden: heute selbst übergeben, reguläre Abholung erst morgen.
//
// Bewusst klein und ohne Abhängigkeit vom Kundenbereich: Der öffentliche Rechner benutzt dasselbe Modul.
import { money, isoDayDE } from "./formatters.js";
import { vatDisplay } from "./vatDisplayView.mjs";

/**
 * Der Vertrag, den diese Oberfläche versteht: Übergabe an einem späteren Tag und mehrere Pakete je Sendung. Der Server liefert
 * beides nur, wenn die Anfrage ihn nennt; eine ältere Seite beschriftete jeden Tag als „heute“. Ein älterer Server übergeht die
 * Angabe. Als Parameter der Adresse, damit der Körper der Anfragen und die Vorabprüfung des Browsers bleiben, wie sie sind.
 */
export const OWN_PICKUP_CONTRACT = "ownPickupContract=2";
export const withOwnPickupContract = (pfad) => `${pfad}${pfad.includes("?") ? "&" : "?"}${OWN_PICKUP_CONTRACT}`;

export const OWN_DAILY_PICKUP = "own_daily_pickup";
export const COLLECTION = "collection";

export const HANDOVER_CHOICE_TEXT = Object.freeze({
  title: "Übergabe an UPS",
  own: "Daily Pickup · eigene UPS-Tagesabholung",
  ownHint: "Für Ihre bereits bestehende feste UPS-Tagesabholung.",
  collection: "Reguläre Abholung",
  ownPill: "Eigene UPS-Tagesabholung",
  handover: "Übergabe",
  handoverDay: "Übergabetag",
  toDriver: "an Ihre UPS-Tagesabholung",
});

/** Der gewählte Weg fehlt nach einer neuen Berechnung: Es wird nichts still umgestellt. */
export const OWN_PICKUP_NOT_FOUND_NOTICE = "Daily Pickup steht für das gewählte Angebot an diesem Versandtag nicht zur Verfügung. Bitte wählen Sie ein Angebot aus der Liste.";

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const betrag = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const tag = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/**
 * Der zweite Preis des Angebots — `null`, wenn es ihn für diesen Tarif nicht gibt oder die Angabe unvollständig ist.
 * `available: false` mit Text: Den Weg gibt es, aber an diesem Tag nicht. `difference`: gewöhnliche Abholung minus eigene
 * Tagesabholung am selben Tag, vom Server; `null`, wenn es nichts Vergleichbares gibt. `note`: ein Hinweis des Servers zum
 * Tag (regionaler Feiertag, verkürzter Betrieb).
 */
export function readOwnPickupOffer(tariff) {
  const o = objekt((objekt(tariff) || {}).ownPickup);
  if (!o) return null;
  if (o.available !== true) return text(o.message) ? { available: false, message: text(o.message) } : null;
  const [netPrice, vatAmount, finalPrice] = [betrag(o.netPrice), betrag(o.vatAmount), betrag(o.finalPrice)];
  if (netPrice === null || vatAmount === null || finalPrice === null || !(netPrice > 0) || !tag(o.shippingDate)) return null;
  const d = objekt(o.difference);
  const [net, gross] = d ? [betrag(d.net), betrag(d.gross)] : [null, null];
  return {
    available: true, shippingDate: o.shippingDate, netPrice, vatAmount, finalPrice,
    difference: net === null || gross === null ? null : { net, gross }, note: text(o.note), handoffToken: text(o.handoffToken),
  };
}

/** Der Tag, an dem der Kunde selbst übergibt: der gebundene, sonst der des zweiten Preises. */
export function ownPickupDayOf(tariff) {
  const t = objekt(tariff) || {};
  return tag(t.handoverDate) || (readOwnPickupOffer(t) || {}).shippingDate || null;
}

/** Heißt dieser Tag „heute“? Nur nach der Serverzeit der Liste (`todayISO`), nie nach der Geräteuhr und nie nach ihrem Ablauf. */
export const isListToday = (day, { todayISO = null, expired = false } = {}) => expired !== true && tag(day) !== null && day === todayISO;

/** „2,10 € günstiger“ — nur bei einem echten Vorteil im gezeigten Preismodus. Sonst nichts, auch kein „0,00 €“. */
export function ownPickupSavingText(offer, vatMode) {
  if (!offer || !offer.available || !offer.difference) return "";
  const { amount } = vatDisplay(offer.difference, vatMode).primary;
  return amount > 0 ? `${money(amount)} günstiger` : "";
}

/* Jeder Weg nennt vor der Wahl seinen Tag. „heute“ nur auf Aussage des Servers, und auch dann mit Datum. */
const mitTag = (name, { today = false, day = null } = {}) => {
  if (!tag(day)) return today === true ? `${name} heute` : name;
  return today === true ? `${name} heute, ${isoDayDE(day)}` : `${name} am ${isoDayDE(day)}`;
};
export const collectionChoiceText = (angaben) => mitTag(HANDOVER_CHOICE_TEXT.collection, angaben);
export const ownChoiceText = (angaben) => mitTag(HANDOVER_CHOICE_TEXT.own, angaben);

export const handoverChoiceOf = (tariff) => {
  const w = (objekt(tariff) || {}).handoverChoice;
  return w === OWN_DAILY_PICKUP || w === COLLECTION ? w : null;
};

/** Steht dieses Angebot für die eigene Tagesabholung — vom Server gebunden oder vom Kunden gewählt? */
export const showsOwnPickup = (tariff) => (objekt(tariff) || {}).handoverMode === OWN_DAILY_PICKUP || handoverChoiceOf(tariff) === OWN_DAILY_PICKUP;

const preisOf = (t) => ({ netPrice: t.netPrice, vatAmount: t.vatAmount, finalPrice: t.finalPrice });

/**
 * Das Angebot in der gewählten Übergabe: Anzeige der Karte und zugleich das, was in die Buchung reist. Die Liste selbst
 * bleibt unverändert — Sortierung, Filter und Auszeichnungen lesen weiter die gewöhnliche Abholung.
 */
export function offerForHandover(tariff, choice) {
  const t = objekt(tariff);
  if (!t) return tariff;
  const regulaer = collectionQuoteOf(t);
  if (choice === COLLECTION) return { ...t, ...(regulaer || {}), handoverChoice: COLLECTION };
  const eigen = choice === OWN_DAILY_PICKUP ? readOwnPickupOffer(t) : null;
  if (!eigen || !eigen.available) return tariff;
  return {
    ...t, netPrice: eigen.netPrice, vatAmount: eigen.vatAmount, finalPrice: eigen.finalPrice,
    handoverChoice: OWN_DAILY_PICKUP, ...(regulaer ? { collectionQuote: regulaer } : {}),
    // Öffentlicher Rechner: Die Übernahme trägt das Token genau dieses Weges — nie das der gewöhnlichen Abholung.
    ...("handoffToken" in t ? { handoffToken: eigen.handoffToken } : {}),
  };
}

/** Das Angebot, wie die Liste es bewertet (Frist, Gruppe „Zu spät“): ohne die Wahl der Übergabe. */
export function withoutHandoverChoice(tariff) {
  const { handoverChoice: _wahl, handoverMode: _modus, ...rest } = tariff;   // eslint-disable-line no-unused-vars
  return rest;
}

/** Der Preis der gewöhnlichen Abholung, auch wenn das Angebot gerade die eigene Tagesabholung trägt. */
export function collectionQuoteOf(tariff) {
  const t = objekt(tariff) || {};
  const q = objekt(t.collectionQuote);
  if (q && betrag(q.netPrice) !== null && betrag(q.vatAmount) !== null && betrag(q.finalPrice) !== null) return preisOf(q);
  return showsOwnPickup(t) ? null : preisOf(t);
}

/**
 * Der Listeneintrag eines Angebots nach einer Änderung auf der Buchungsseite. Trägt es beide Wege, behält der Eintrag beide
 * Preise des Vergleichs und übernimmt nur den neuen Preisstand: Ein gebundener Preis (etwa mit Zuschlag für eine
 * Privatadresse) neben dem ungebundenen des anderen Weges ergäbe einen falschen Unterschied. `handoverBound` merkt, dass
 * der Server für dieses Angebot die eigene Tagesabholung führt — die Karte zeigt nach der Rückkehr dieselbe Wahl. Jedes
 * andere Angebot wird wie bisher ganz ersetzt.
 */
export function listEntryAfterBooking(eintrag, neu) {
  if (!readOwnPickupOffer(eintrag) || showsOwnPickup(eintrag)) return neu;
  const { handoverBound: _alt, ...rest } = eintrag;   // eslint-disable-line no-unused-vars
  return { ...rest, offerRevision: neu.offerRevision, ...(showsOwnPickup(neu) ? { handoverBound: OWN_DAILY_PICKUP } : {}) };
}
