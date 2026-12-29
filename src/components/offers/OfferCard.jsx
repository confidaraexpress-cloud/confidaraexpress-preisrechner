import React, { useMemo, useState } from "react";
import { Icon } from "../ui/Icon";
import { money, fmtDelivery } from "../../utils/formatters";
import { publicCarrierDisplay, publicServiceName, publicDropoffLabel } from "../../utils/carrierMap";
import { carrierLogoAnzeige } from "../../utils/carrierLogoView.mjs";
import { ParcelShopFinderTrigger } from "./ParcelShopFinderTrigger";
import { handoverMode, handoverLabel, HANDOVER_PICKUP, HANDOVER_DROPOFF } from "../../utils/handoverMode.mjs";
import {
  offerKey, offerSelectableFor, offerBlockedLabel, offerBlockedHint,
  offerBusinessRequirement, offerBusinessConfirmId, offerCustomerCorrection,
  OFFER_BUSINESS_PARTY_TEXT, OFFER_BUSINESS_CONFIRM_LABEL, OFFER_BUSINESS_CONFIRM_ERROR,
} from "../../utils/offerIdentity.mjs";
import { offerSurchargeHint } from "../../utils/residentialPriceInputs.mjs";
import {
  HANDOVER_CHOICE_TEXT, collectionChoiceText, collectionQuoteOf, isListToday, offerForHandover, ownChoiceText, ownPickupDayOf, readOwnPickupOffer,
  showsOwnPickup,
} from "../../utils/ownPickupOffer.mjs";
import { HandoverChoice } from "./HandoverChoice";
import {
  sameDayOfferView, sameDayDetailValue, SAME_DAY_TEXT, sameDayDeadlineText, sameDayPriceNote,
} from "../../utils/sameDayCollectionView.mjs";
import { OFFER_REFRESH_TEXT, offerDayIsToday } from "../../utils/offerRefresh.mjs";
import { isIndicativePrice, INDICATIVE_PRICE_LABEL, INDICATIVE_PRICE_EXPLANATION }
  from "../../utils/priceCompletenessView.mjs";
import { isHttpUrl } from "../../utils/externalLink.mjs";
import { earlyDeliveryNote, deliveryTimeOfDay, deliveryTimeOfDayLabel } from "../../utils/deliveryTimeView.mjs";
import { serviceNameSegments } from "../../utils/serviceNameTimeView.mjs";
import { offerDebugView, offerDebugCardClass } from "../../utils/offerDebugView.mjs";
import { chargeableWeightLine, labelCapabilityLine, OFFER_METADATA_LABEL } from "../../utils/offerMetadataView.mjs";
import { offerCardInsurance } from "../../utils/coverInsuranceView.mjs";
import { COVER_INSURANCE_TEXT } from "../../utils/insuranceTerms.mjs";
import { pickupContractOf, pickupTimeText, pickupWindowDetailText, pickupDayLabel, pickupAdjustedCardNote, DROPOFF_OPENING_NOTE,
         pickupSectionTitle }
  from "../../utils/pickupContractView.mjs";
import { deliveryContractOf } from "../../utils/deliveryContractView.mjs";
import { serviceDetailsView, offerServiceLine } from "../../utils/serviceDetailsView.mjs";
import { packageRulesLines } from "../../utils/packageRulesView.mjs";
import { projectedDeliveryText, projectedDeliveryDateText, projectedDeliveryNote,
         DELIVERY_PROJECTION_TEXT } from "../../utils/deliveryProjectionView.mjs";
import { ServiceProfileDetails } from "./ServiceProfileDetails";
import { carrierAppliesLabel, LABEL_HANDLING_TEXT } from "../../utils/labelHandling.mjs";
import { vatDisplay, vatSuffixText, isGrossVatMode } from "../../utils/vatDisplayView.mjs";
import { Werte } from "../ui/Werte";

const fmtDE = (iso) => {
  if (!iso) return "";
  const d = (iso || "").split("T")[0];
  const [y, m, day] = d.split("-");
  return `${day}.${m}.${y}`;
};

// Kompaktes Premium-Datum mit Wochentag für die Timeline: "Mi., 12.06."
// Manuell zerlegt, um Zeitzonen-Verschiebungen von new Date(iso) zu vermeiden.
const fmtDay = (iso) => {
  if (!iso) return "";
  const [y, m, d] = (iso.split("T")[0] || "").split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Date(y, m - 1, d).toLocaleDateString("de-DE", {
    weekday: "short", day: "2-digit", month: "2-digit",
  });
};

// ── Zone 2: Versandablauf-Knoten aus vorhandenen Daten ableiten ──
// Es werden ausschließlich real vorhandene Felder genutzt; fehlt alles,
// fällt der Ziel-Knoten sauber auf die relative Laufzeit zurück.
// Knoten als { title, primary, secondary[] }: der Titel (Abholung/Lieferung)
// und die primäre Zeile (Datum bzw. relative Laufzeit) tragen das visuelle
// Gewicht; Hinweis und Uhrzeit bleiben sekundär und dezent.
// Konzept A (Masteranalyse Angebotskarten 2026-11-20): der Kalendertag mit „heute" davor — „heute, Fr., 20.11.".
// Restprüfung 2026-11-21: ob der Tag „heute" heißt, entscheidet `offerDayIsToday` (utils/offerRefresh.mjs) — bei einer
// Abholung allein die Serveraussage `pickupToday`, nie die Geräteuhr; eine abgelaufene Aussage heißt nie „heute".
const fmtTagMitHeute = (iso, heute) => {
  const tag = fmtDay(iso);
  if (!tag) return "";
  return heute ? `heute, ${tag}` : tag;
};

const OHNE_ABHOLUNG = pickupContractOf(null);
function buildStart(t, abgabeTag, { todayISO = null, expired = false } = {}) {
  // Eigene UPS-Tagesabholung (2026-12-28): Der Kunde übergibt an seinem Versandtag selbst. Kein Abholtag, keine Bereitzeit,
  // keine Frist — das alles gehört zu einer Abholung, die wir beauftragen.
  if (showsOwnPickup(t)) {
    const tag = ownPickupDayOf(t);
    return { title: HANDOVER_CHOICE_TEXT.handover, primary: tag ? fmtTagMitHeute(tag, isListToday(tag, { todayISO, expired })) : null,
      secondary: [HANDOVER_CHOICE_TEXT.toDriver], deadline: null };
  }
  // Die Übergabeart kommt aus dem gemeinsamen Helfer, damit Knotentitel und
  // Kennzeichnung darüber nie auseinanderlaufen können — es gibt genau eine
  // Auslegung von „Abholung" und „Shopabgabe" (utils/handoverMode.mjs).
  // Konzept A: „Früheste Abholung" bzw. „Abgabe ab" — der Tag darunter ist der früheste, nie ein zugesagter.
  const modus = handoverMode(t);
  let title;
  if (modus === HANDOVER_DROPOFF)     title = "Abgabe ab";
  else if (modus === HANDOVER_PICKUP) title = "Früheste Abholung";
  else                                title = "Versand";

  // ── Der Abholtermin — providerneutral, in der jeweils belegten Genauigkeit ──
  // Es gibt zwei Formen, und sie sind NICHT dasselbe:
  //   • ein echtes Von/Bis-Fenster  → „13:00–17:00 Uhr"
  //   • nur eine „bereit ab"-Zeit   → „bereit ab 13:00 Uhr"
  // Die zweite zu einem Fenster aufzurunden waere eine erfundene Zusage: aus „ab 13 Uhr"
  // folgt kein „bis 17 Uhr". Dass eine Einkaufsquelle das Fenster kennt und die andere
  // nicht, ist deshalb KEIN Grund, beide gleich darzustellen — providerneutral heisst,
  // dieselbe Karte zeigt die tatsaechlich verfuegbare Leistung, nicht dieselbe Fiktion.
  //
  // Es wird nirgends nach dem Provider gefragt: gezeigt wird, was DA ist. Die Regel steht
  // in utils/pickupContractView.mjs — derselbe Helfer liest den Termin im Detailbereich.
  const abholung = pickupContractOf(t);
  // FE-6 (Masteranalyse 2026-11-20): eine Abgabe nennt ihren Tag für beide Einkaufsquellen — den Tag des Angebots,
  // sonst das gewählte Versanddatum, für das gerechnet wurde („Abgabe ab heute, Fr., 20.11."). Öffnungszeiten kennt
  // die Karte nicht; der Hinweis dazu steht in den Details. Ohne jeden Tag heißt der Knoten nur „Abgabe".
  const tag = abholung.day || (modus === HANDOVER_DROPOFF && abgabeTag ? abgabeTag : null);
  const primary = tag ? fmtTagMitHeute(tag, offerDayIsToday(t, tag, { todayISO, expired })) : null;
  if (modus === HANDOVER_DROPOFF && !primary) title = "Abgabe";
  const secondary = [];
  // War der gewaehlte Versandtag fuer dieses Angebot nicht abholbar, steht hier der FRUEHESTE
  // moegliche Tag — und die Unterzeile sagt genau das. Kein Grund, kein Wunschtag, kein Anbieter:
  // ein stillschweigend verschobenes Datum waere die einzige Variante, die den Kunden taeuscht.
  // Restprüfung 2026-11-21: „später als gewählt" statt „frühester Abholtag" — der Titel sagt „Früheste Abholung" schon.
  const abholHinweis = pickupAdjustedCardNote(abholung);
  if (abholHinweis)                              secondary.push(abholHinweis);
  const abholZeit = pickupTimeText(abholung);
  if (abholZeit)                                 secondary.push(abholZeit);
  // Die Abgabestelle („DPD Paketshop") steht seit 2026-10-04 nicht mehr im Knoten: sie wiederholte
  // Carrier und Kopfzeile („Abgabe im Paketshop") und machte die schmale Startspalte zweizeilig.
  // Sie steht vollständig unter „Termin & Abgabe" (Abgabestelle).
  // FE-2: der belegte Buchungsschluss einer Abholung heute steht neben ihrem Tag — auch ohne Zuschlag.
  const deadline = modus === HANDOVER_PICKUP ? sameDayDeadlineText(t) : null;
  return { title, primary, secondary, deadline };
}

function buildEnd(t, etaLabel, earlyNote) {
  // Welche Aussage gilt und wie der Knoten heisst, entscheidet der gemeinsame
  // Zustellvertrag (utils/deliveryContractView.mjs) — dieselbe Regel wie im
  // Detailbereich, im ausgewaehlten Angebot und in beiden Buchungsleisten:
  // Zeitraum → einzelner Tag („Zustellung") → Laufzeit („Voraussichtliche
  // Laufzeit"). Sind Min und Max derselbe Tag, steht wie bei einem Einzeldatum
  // nur ein Tag da.
  //
  // Ohne Kalenderdatum steht hier die Laufzeit — und der Knoten heisst auch so.
  // „Lieferung / 1–2 Tage" las sich wie ein Zustelltermin, ist aber eine Dauer.
  // Die Karte RECHNET daraus kein Datum. TG22 Package B / TG-L2: hat der SERVER aus Abhol-
  // bzw. Abgabetag und Laufzeit eine Prognose gerechnet, heisst der Knoten „Voraussichtliche
  // Zustellung" und zeigt ausschliesslich diese Tage. Ihre belegte Uhrzeit (nur Zeitprodukte,
  // `deliveryProjection.timeUntil`) steht wie eine Anbieteruhrzeit darunter — grau oder im
  // grünen Feld, nach derselben Frühzeit-Regel (deliveryTimeView.mjs).
  // Providerneutral: entschieden wird an den DATEN, nicht daran, von wem das Angebot stammt.
  const zustellung = deliveryContractOf(t);
  const title = zustellung.label;
  let primary;
  if (zustellung.kind === "range")         primary = `${fmtDay(zustellung.dayFrom)} – ${fmtDay(zustellung.dayUntil)}`;
  else if (zustellung.kind === "date")     primary = fmtDay(zustellung.day);
  else if (zustellung.kind === "estimate") primary = projectedDeliveryText(zustellung.estimate);
  else                                     primary = etaLabel;

  // Die NORMALE Lieferzeile bleibt neutral und zweizeilig: Datum als primäre
  // Information, Uhrzeit als sekundäre Unterzeile — für JEDEN Tarif gleich,
  // ob 10:30 oder 18:00.
  //
  // Eine Vorfassung hat beides in EINE Zeile gezogen („Mi., 26.08., bis 10:30
  // Uhr“) und die Uhrzeit darin grün eingefärbt. Im Livebild trug das nicht:
  // die Zeile wirkte gedrängt, und eine farbige Stelle mitten in einer sonst
  // neutralen Datumsangabe liest sich wie eine Markierung, nicht wie eine
  // eigene Aussage. Die Sonderinformation steht deshalb jetzt als eigenes,
  // kleines Feld unter der Timeline (`earlyNote`) — die Datumszeile bleibt
  // davon unberührt.
  // Trägt der Tarif das grüne Hinweisfeld, entfällt die graue Zeile: sie sagte
  // wörtlich dasselbe („bis 12:00 Uhr" neben „Lieferung bis 12:00 Uhr"), nur
  // schwächer. Für jeden anderen Tarif — 17:00, 18:00, alles ohne Frühzeit —
  // bleibt sie unverändert die normale Lieferinformation.
  //
  // Entschieden wird über GENAU DEN WERT, der auch das Feld rendert (`earlyNote`
  // wird hereingereicht, nicht neu berechnet). Damit können Anzeige und
  // Unterdrückung nicht auseinanderlaufen — auch nicht in dem Randfall, in dem
  // `isEarlyDelivery` zwar true ist, aber kein Zeittext entsteht.
  //
  // P4 (2026-11-04): ohne Uhrzeit steht an derselben Stelle „Zustellung im Tagesverlauf", sobald ein Zustelltag
  // oder eine Prognose vorliegt — nie neben einer Uhrzeit im Produktnamen („Express 12:00") und nie als Frist.
  // Die Regel steht einmal in deliveryTimeView.mjs (`deliveryTimeOfDay`), für Karte, Details, Buchung und Preisrechner.
  const zeitText = deliveryTimeOfDayLabel(t);
  const secondary = [];
  if (zeitText && !earlyNote) secondary.push(zeitText);
  return { title, primary, secondary };
}

// ── Versandlaufzeit als Detailzeile ──
//
// Hier stand eine lokale Variante, die dieselben Zahlen als „1–3 Arbeitstage"
// ausgab, während die Kartenfläche darüber „1–3 Tage" zeigte. Zwei Beschriftungen
// für DIESELBE Zahl auf DERSELBEN Karte — und die zweite behauptete mehr als die
// erste.
//
// Gesucht, nicht vermutet: für „Arbeitstage" gibt es bei KEINEM Provider einen
// Beleg. JUMiNGO liefert `transit_time_min/max` als blanke Zahlen, Transglobal
// einen blanken `TransitTimeEstimate`. Die Aufwertung zu Arbeitstagen war eine
// Deutung ohne Quelle — bei einer Laufzeit ist das der Unterschied zwischen
// „übermorgen" und „Dienstag".
//
// Deshalb dieselbe neutrale Formulierung wie auf der Kartenfläche. JUMiNGO
// verliert dabei NICHTS Echtes: seine kalenderbezogenen Angaben (Abholtermin,
// Zeitfenster, Liefertermin, Lieferzeitraum, Lieferung bis) stehen unverändert
// im Abschnitt „Termin & Abholung" — das ist seine reale Zusatzsemantik, und die
// bleibt. Weg fällt allein ein Wort, das keine Datenquelle deckt.
const fmtTransitDetail = (t) => fmtDelivery(t) || null;

// ── tariffLimits → natürliche, kundennahe deutsche Sätze ──
// Jeder bekannte Operant hat ein Satz-Template mit Slot für Operator-Wort + Wert.
// Das Operator-Wort steht im Satz (z. B. "max."), sodass der häufige <=-Fall
// natürlich klingt. Unbekannte Operanten/Operatoren werden bewusst übersprungen
// (keine falsche Übersetzung, keine Rohwerte). `order` steuert die fachliche
// Reihenfolge: Gewicht → Maße/Seiten → Gurtmaß → Packstücke → Gesamtgewicht.
const LIMIT_OPERATORS = { "<=": "max.", "<": "weniger als", ">=": "mindestens", ">": "größer als" };

const LIMIT_RULES = {
  weight:                    { order: 1, tpl: (op, v) => `Packstücke dürfen ${op} ${v} kg wiegen.` },
  chargeableWeight:          { order: 1, tpl: (op, v) => `Das frachtpflichtige Gewicht darf ${op} ${v} kg betragen.` },
  length:                    { order: 2, tpl: (op, v) => `Die Länge darf ${op} ${v} cm betragen.` },
  width:                     { order: 2, tpl: (op, v) => `Die Breite darf ${op} ${v} cm betragen.` },
  height:                    { order: 2, tpl: (op, v) => `Die Höhe darf ${op} ${v} cm betragen.` },
  first_length:              { order: 2, tpl: (op, v) => `Die längste Seite eines Packstücks darf ${op} ${v} cm lang sein.` },
  second_length:             { order: 2, tpl: (op, v) => `Die zweitlängste Seite eines Packstücks darf ${op} ${v} cm lang sein.` },
  shortest_and_longest_side: { order: 2, tpl: (op, v) => `Die kürzeste und die längste Seite eines Packstücks dürfen zusammen ${op} ${v} cm lang sein.` },
  girth:                     { order: 3, tpl: (op, v) => `Das Gurtmaß eines Packstücks darf ${op} ${v} cm betragen.` },
  // Auftrag 2 / P4: das Gurtmaß nach der belegten Formel des Anbieters — die Formel steht deshalb im Satz.
  length_and_girth:          { order: 3, tpl: (op, v) => `Das Gurtmaß eines Packstücks (längste Seite + 2 × die beiden anderen Seiten) darf ${op} ${v} cm betragen.` },
  // Singular nach der ZAHL (n), nicht nach dem formatierten Text (v ist seit Sofortkorrektur B ein String).
  packages_count:            { order: 4, tpl: (op, v, n) => n === 1
    ? `Mit diesem Versandtarif kann ${op} ${v} Packstück pro Sendung verschickt werden.`
    : `Mit diesem Versandtarif können ${op} ${v} Packstücke pro Sendung verschickt werden.` },
  packages_total_weight:     { order: 5, tpl: (op, v) => `Das Gesamtgewicht aller Packstücke darf ${op} ${v} kg betragen.` },
};

// Grenzwerte deutsch formatiert (Auftrag 1, Sofortkorrektur B, 2026-10-17): „31,5 kg“ statt
// „31.5 kg“, höchstens zwei Nachkommastellen, Tausenderpunkt — wie die Profilzeilen
// (serviceDetailsView.mjs). Es werden nur gelieferte Grenzen gezeigt, keine ergänzt.
const LIMIT_NUMBER = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 2 });

function buildLimitLines(tariffLimits) {
  if (!Array.isArray(tariffLimits)) return [];
  const lines = [];
  tariffLimits.forEach((lim, i) => {
    if (!lim || typeof lim !== "object") return;
    const { operant, operator, value } = lim;
    // value 0 darf nicht via || verloren gehen → explizite Zahl-Prüfung.
    // null/undefined/leer aber überspringen (Number(null) wäre 0 → kein "max. 0").
    if (value == null || value === "") return;
    const num = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(num)) return;
    // Nutzlose untere 0-Grenzen ausblenden (z. B. shortest_and_longest_side > 0).
    if (num === 0 && (operator === ">" || operator === ">=")) return;
    const rule   = LIMIT_RULES[operant];
    const opWord = LIMIT_OPERATORS[operator];
    if (!rule || !opWord) return; // unbekannte Operanten/Operatoren überspringen
    lines.push({ key: `${operant}-${operator}-${i}`, order: rule.order, text: rule.tpl(opWord, LIMIT_NUMBER.format(num), num) });
  });
  return lines.sort((a, b) => a.order - b.order);
}

// ── carrierLinks: nur valide http(s)-URLs, neutrale deutsche Labels ──
const CARRIER_LINK_DEFS = [
  { key: "agb",         label: "AGB / Versandbedingungen" },
  { key: "tracking",    label: "Sendungsverfolgung beim Carrier" },
  { key: "transitTime", label: "Laufzeitinformationen" },
];

function buildCarrierLinks(carrierLinks) {
  if (!carrierLinks || typeof carrierLinks !== "object") return [];
  return CARRIER_LINK_DEFS
    .map(d => ({ ...d, url: typeof carrierLinks[d.key] === "string" ? carrierLinks[d.key].trim() : "" }))
    .filter(d => isHttpUrl(d.url));
}

function DetailRow({ label, value, strong, subtle }) {
  return (
    <div className={`offer-detail-row${strong ? " offer-detail-row--strong" : ""}${subtle ? " offer-detail-row--subtle" : ""}`}>
      <span className="offer-detail-label">{label}</span>
      <span className="offer-detail-value">{value}</span>
    </div>
  );
}

function DetailsPanel({ tariff: t, senderPrefill, vatMode }) {
  // Alle Felder/Sektionen werden defensiv gerendert: Eine Zeile/Sektion erscheint
  // ausschließlich, wenn der Wert real vorhanden ist. Keine erfundenen Werte,
  // kein null/undefined, keine technischen Rohwerte.

  // Versandart als lesbares Label — über denselben Helfer wie Kopfzeile und
  // Prozessknoten, damit es im Produkt genau eine Auslegung von „Abholung" und
  // „Shopabgabe" gibt. Der Rohwert-Fallback für unklassifizierte Typen bleibt
  // unverändert bestehen (bewusst nicht in diesem Auftrag angefasst).
  const serviceModus = handoverMode(t);
  const serviceLabel =
    serviceModus === HANDOVER_PICKUP  ? "Abholung"   :
    serviceModus === HANDOVER_DROPOFF ? "Shopabgabe" :
    t.serviceType || null;

  // Keine Tarif-ID mehr in den Kundendetails (Masteranalyse 2026-11-20, FE-3): sie ist eine interne Kennung.
  // Versandlaufzeit als sachliche Detailzeile (nicht überdominant).
  const transitDetail = fmtTransitDetail(t);

  // ── Versicherung (read-only, Backend Phase 1 / commit d798534) ──────────────
  // Reine Anzeige vorhandener Backend-Felder: KEINE Auswahl, keine Buchbarkeit,
  // keine Berechnung. Jeder Wert wird defensiv geprüft und nur gerendert, wenn er
  // real vorhanden ist (Zahl > 0 bzw. nicht-leerer String) — nie null/undefined,
  // nie erfundene Preise. Geldwerte über money() formatiert ("lt. Tarifdaten" —
  // keine Haftungsgarantie).
  const ins      = t.insuranceDetails && typeof t.insuranceDetails === "object" ? t.insuranceDetails : null;
  const posNum = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);
  // Grunddeckung + indikative Zusatzversicherungspreise (brutto, vorausgewählt) —
  // ausschließlich eindeutig benannte Kunden-Preisfelder. Interne Supplier-/
  // Versichererdaten (insuranceProvider, insuranceModel) werden im Kundenfrontend
  // bewusst NICHT gelesen oder angezeigt.
  const insBaseCoverage  = posNum(ins?.insuranceValue);
  const insStandardPrice = posNum(ins?.extraInsurancePriceBruttoPreselect);
  const insPremiumPrice  = posNum(ins?.extraInsurancePremiumPriceBruttoPreselect);
  // Versicherbarkeit mit DEMSELBEN Gate wie die Buchungsseite (getBookingModules): die
  // Karte sagt „möglich" genau dann, wenn die Buchung das Modul auch anbietet. Früher
  // reichte hier schon ein „ab"-Preis — ein zweites, abweichendes Gate.
  const insOffer = offerCardInsurance(t);
  const insInsurable = insOffer.insurable;
  const insExplicitlyUnavailable = insOffer.explicitlyUnavailable;
  // TG22 Paket B: auch eine Aussage ohne kaufbaren Zusatz (Grundabsicherung, Höchstdeckung) bekommt
  // den Abschnitt — als Information, nicht als „nicht verfügbar".
  const hasInsuranceSection = insInsurable || insExplicitlyUnavailable || insOffer.notice !== null;

  // Zustellzeitraum, -termin und „bis"-Uhrzeit aus dem gemeinsamen Zustellvertrag — dieselbe
  // Vorrangregel wie der Timeline-Knoten (Zeitraum vor Einzeldatum; gleiche Tage sind ein Tag).
  const zustellung = deliveryContractOf(t);
  // TG-L2: die voraussichtliche Zustellung des Servers als eigene Zeile mit ihrem Hinweis — Tage in TT.MM.JJJJ,
  // eine belegte Uhrzeit dahinter. Ein Angebot mit Produktprofil nennt sie bereits im Abschnitt „Laufzeit"
  // (ServiceProfileDetails); dort steht sie nicht ein zweites Mal.
  const prognoseText = zustellung.kind === "estimate" ? projectedDeliveryDateText(zustellung.estimate) : null;
  // P4: die Tageszeit nach derselben Regel wie der Endknoten — „bis 12:00 Uhr", „im Tagesverlauf" oder nichts
  // (deliveryTimeView.mjs). Hinter dem Datum der Prognose bzw. als Zeile „Zustellung" bei Anbieterdaten.
  const tageszeit = deliveryTimeOfDay(t);
  const prognoseZusatz = zustellung.kind === "estimate" ? tageszeit.inline : null;

  // Abholzuschlag nur als neutraler Hinweis — niemals als zusätzlicher Preis.
  const showPickupSurcharge = t.hasPickupSurcharge === true;

  // Neue Jumingo-Felder: Einschränkungen (tariffLimits) & Carrier-Links.
  // Auftrag 2 / P4: dahinter die verbindlichen Verpackungsregeln (Codes vom Server, Sätze in packageRulesView.mjs).
  const limitLines = [...buildLimitLines(t.tariffLimits), ...packageRulesLines(t)];
  const carrierLinkItems = buildCarrierLinks(t.carrierLinks);

  // ── Hauptmerkmale als Feature-Grid: dezentes Label + starker Wert. Das
  // `icon`-Feld bleibt als fachliche Kategorie im Datensatz, wird seit dem
  // Redesign (2026-10) aber nicht mehr gezeichnet. Nur real vorhandene Felder. Infos,
  // die "Termin & Abholung" konkreter zeigt (Abgabestelle, Lieferzeit), werden
  // hier bewusst NICHT wiederholt. Der Tarifname spannt die volle Breite.
  const features = [];
  // Dieselbe Beschriftung wie der Timeline-Knoten: es ist eine Schätzung, keine Zusage.
  if (transitDetail)               features.push({ icon: "clock",   label: "Voraussichtliche Laufzeit", value: transitDetail });
  if (t.printerRequired != null)   features.push({ icon: "printer", label: "Drucker",                value: t.printerRequired ? "Erforderlich" : "Nicht erforderlich" });
  if (carrierAppliesLabel(t))       features.push({ icon: "info",    label: "Versandlabel",           value: LABEL_HANDLING_TEXT.offer });
  if (t.trackingAvailable != null) features.push({ icon: "truck",   label: "Sendungsverfolgung",     value: t.trackingAvailable ? "Inklusive" : "Nicht verfügbar" });
  // Go-Live Block B (B3): ausschließlich das belegte Providerflag (`deliveryOnSaturday === true`, vom Server nur bei
  // einem eindeutig aktiven Anbieterwert) — nie aus dem Namen gelesen. Auf der Kartenfläche trägt bereits der
  // kuratierte Tarifname die Unterscheidung; hier steht sie als eine weitere Fähigkeit unter „Hauptmerkmale".
  if (t.deliveryOnSaturday === true) features.push({ icon: "calendar", label: "Samstagszustellung",  value: "Ja" });
  if (serviceLabel)                features.push({ icon: "package", label: "Versandart",             value: serviceLabel });
  // ── Belegte Angebotsmetadaten ──────────────────────────────────────────────────
  // Beide kommen fertig vom Server und werden hier nur eingereiht — keine Rechnung,
  // keine Ableitung, keine Providerabfrage. Fehlt eine Angabe, entsteht keine Zeile:
  // deshalb `!== null` und kein Platzhalter.
  //
  // Die Labelzeile nennt FORMATE, in denen ein Label entstehen kann. Sie ist
  // ausdruecklich NICHT die Aussage „Drucker erforderlich" — die steht eine Zeile
  // hoeher, kommt aus `printerRequired` und bleibt davon unberuehrt.
  const gewichtZeile = chargeableWeightLine(t);
  const labelZeile   = labelCapabilityLine(t);
  if (gewichtZeile !== null)       features.push({ icon: "cube",    label: OFFER_METADATA_LABEL.chargeableWeight, value: gewichtZeile });
  if (labelZeile !== null)         features.push({ icon: "layers",  label: OFFER_METADATA_LABEL.labelCapability,  value: labelZeile });

  const hasPrice = t.netPrice != null || t.vatAmount != null || t.finalPrice != null;
  // TG22 Same-Day: der im Preis enthaltene Zuschlag der Abholung am selben Tag — vom Server, nicht gerechnet.
  const sameDay = sameDayOfferView(t);
  // Was bis zur Betreiberentscheidung vom 2026-10-04 unter dem CTA der Karte stand, steht nur noch hier —
  // dieselben Helfer, derselbe Wortlaut, nur der Ort ist neu: die Kartenhöhe hängt so an keinem Zusatztext.
  //   surchargeHint  „Bei einer privaten Lieferadresse kann ein Zuschlag anfallen." (solange die Angabe aussteht)
  //   blockedHint    der Handlungshinweis zu einem Sperrgrund („Bitte wählen Sie einen späteren Abholtag.")
  const surchargeHint = offerSurchargeHint(t);
  const blockedHint = offerBlockedHint(t);
  const hasMain  = features.length > 0;
  const hasLimits = limitLines.length > 0;
  const dropoffLabel = publicDropoffLabel(t);
  // Derselbe Abholvertrag wie im Startknoten der Timeline — ein Angebot mit „bereit ab"-Zeit
  // zeigt ihn damit auch hier, und ein echtes Fenster bleibt ein Fenster.
  const eigeneAbholung = showsOwnPickup(t);
  // Mit eigener Tagesabholung gibt es keinen beauftragten Abholtag und kein Zeitfenster.
  const abholung = eigeneAbholung ? OHNE_ABHOLUNG : pickupContractOf(t);
  // TG22 Package A: trägt das Angebot ein kuratiertes Produktprofil, stehen statt Hauptmerkmalen, Einschränkungen
  // und Versicherung fünf geordnete Abschnitte da — ohne zweite Laufzeit, Abholung, Druckerzeile oder
  // Sendungsverfolgung. Ohne Profil bleibt der Detailbereich unverändert.
  const profil = serviceDetailsView(t);
  const zeigtPrognose = prognoseText !== null && profil === null;
  const hasTermin = !!(eigeneAbholung || dropoffLabel || abholung.handover === HANDOVER_DROPOFF || abholung.day || abholung.windowFrom || abholung.readyFrom || sameDay
                   || zustellung.kind === "range" || zustellung.kind === "date"
                   || (zustellung.kind !== "estimate" && tageszeit.inline) || zeigtPrognose);
  const hasLinks = carrierLinkItems.length > 0;
  // Die Merkmalsmarken der Kartenfläche gibt es seit 2026-10-04 nicht mehr. Ohne Profil nennen die Hauptmerkmale
  // Drucker und Versandlabel; das Profil nennt nur „Versandlabel zum Ausdrucken" und die Sendungsverfolgung. Die
  // beiden übrigen Aussagen stehen dann in den Zusatzhinweisen — mit dem Wortlaut der Hauptmerkmale.
  const profilOhneDrucker = profil !== null && t.printerRequired === false;
  const profilLabelBeiAbholung = profil !== null && carrierAppliesLabel(t);
  const hasHinweise = showPickupSurcharge || blockedHint !== null || profilOhneDrucker || profilLabelBeiAbholung;

  return (
    <>
      {profil && <ServiceProfileDetails view={profil} />}

      {!profil && hasMain && (
        <div className="offer-details-section">
          <div className="offer-detail-section-title">Hauptmerkmale</div>
          <div className="offer-feature-grid">
            {features.map(f => (
              <div key={f.label} className={`offer-feature${f.wide ? " offer-feature--wide" : ""}`}>
                <span className="offer-feature-body">
                  <span className="offer-feature-label">{f.label}</span>
                  <span className={`offer-feature-value${f.subtle ? " offer-feature-value--subtle" : ""}`}>{f.value}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {!profil && hasLimits && (
        <div className="offer-details-section">
          <div className="offer-detail-section-title">Einschränkungen</div>
          <ul className="offer-limit-list">
            {limitLines.map(l => (
              <li key={l.key} className="offer-limit-item">{l.text}</li>
            ))}
          </ul>
        </div>
      )}

      {/* ── Versicherung: reine read-only Anzeige ──
          Keine Auswahl, keine Checkbox, kein Button. Gewählt wird auf der
          Buchungsseite — mit demselben Gate wie hier. Zwei Modelle:
          Stufen (Standard/Premium mit „ab"-Preisen) oder die zusätzliche
          Transportabsicherung bis zum Warenwert; diese nennt KEINEN Preis, weil
          er erst mit den Angaben des Kunden entsteht. Ohne kaufbaren Zusatz steht
          dort die Aussage des Servers (Grundabsicherung, Höchstdeckung). */}
      {!profil && hasInsuranceSection && (
        <div className="offer-details-section">
          <div className="offer-detail-section-title">Versicherung</div>
          {insInsurable && insOffer.coverModel ? (
            <>
              <DetailRow label={COVER_INSURANCE_TEXT.sectionTitle} value={COVER_INSURANCE_TEXT.offerAvailable} />
              {insOffer.excessValue != null && (
                <DetailRow label={COVER_INSURANCE_TEXT.excessLabel} value={money(insOffer.excessValue)} />
              )}
              <p className="offer-insurance-note">{COVER_INSURANCE_TEXT.offerPriceNote}</p>
            </>
          ) : insInsurable ? (
            <>
              {insBaseCoverage != null && (
                <DetailRow label="Grunddeckung" value={`max. ${money(insBaseCoverage)} lt. Tarifdaten`} />
              )}
              <DetailRow label="Zusatzversicherung" value="Möglich" />
              {/* E1 (2026-11-10): nur Stufen, die der Server für diesen Warenwert anbietet. */}
              {insStandardPrice != null && insOffer.tiers.includes("standard") && (
                <DetailRow label="Standard" value={`ab ${money(insStandardPrice)}`} />
              )}
              {insPremiumPrice != null && insOffer.tiers.includes("premium") && (
                <DetailRow label="Premium" value={`ab ${money(insPremiumPrice)}`} />
              )}
              <p className="offer-insurance-note">
                Die Zusatzversicherung wählen Sie bei der Buchung.
              </p>
            </>
          ) : insOffer.notice ? (
            <p className="offer-insurance-note">{insOffer.notice.text}</p>
          ) : (
            <p className="offer-insurance-note">Keine Zusatzversicherung verfügbar.</p>
          )}
        </div>
      )}

      {hasTermin && (
        <div className="offer-details-section">
          {/* Bei einer Shopabgabe „Termin & Abgabe" — die Zeile darunter heißt dann „Abgabetermin"
              (utils/pickupContractView.mjs, allein über die Übergabeart). */}
          <div className="offer-detail-section-title">{pickupSectionTitle(abholung)}</div>
          {dropoffLabel && <DetailRow label="Abgabestelle" value={dropoffLabel} />}
          {eigeneAbholung && <DetailRow label={HANDOVER_CHOICE_TEXT.handoverDay} value={`${fmtDE(ownPickupDayOf(t))}, ${HANDOVER_CHOICE_TEXT.toDriver}`} />}
          {/* FE-6: Öffnungszeiten der Abgabestelle kennt das Angebot nicht — der Hinweis sagt, was daraus folgt. */}
          {abholung.handover === HANDOVER_DROPOFF && (
            <p className="offer-detail-note offer-dropoff-note">{DROPOFF_OPENING_NOTE}</p>
          )}
          {abholung.day && <DetailRow label={pickupDayLabel(abholung)} value={fmtDE(abholung.day)} />}
          {abholung.windowFrom && (
            <DetailRow label="Zeitfenster" value={pickupWindowDetailText(abholung)} />
          )}
          {abholung.readyFrom && (
            <DetailRow label="Abholung" value={pickupTimeText(abholung)} />
          )}
          {zustellung.kind === "range" && (
            <DetailRow label="Zustellzeitraum" value={`${fmtDE(zustellung.dayFrom)} – ${fmtDE(zustellung.dayUntil)}`} />
          )}
          {zustellung.kind === "date" && <DetailRow label="Zustelltermin" value={fmtDE(zustellung.day)} />}
          {zustellung.kind !== "estimate" && tageszeit.inline && (
            <DetailRow label="Zustellung" value={tageszeit.inline} />
          )}
          {zeigtPrognose && (
            <DetailRow label={DELIVERY_PROJECTION_TEXT.label}
                       value={prognoseZusatz ? `${prognoseText}, ${prognoseZusatz}` : prognoseText} />
          )}
          {zeigtPrognose && (
            <p className="offer-detail-note offer-projection-note">
              {projectedDeliveryNote(zustellung.estimate, { dropoff: serviceModus === HANDOVER_DROPOFF, ownPickup: eigeneAbholung })}
            </p>
          )}
          {/* Der Abholschluss einer Abholung am selben Tag — der Satz des Servers, vorher unter dem CTA. */}
          {sameDay && <p className="offer-detail-note offer-sameday-until">{sameDay.untilText}</p>}
        </div>
      )}

      {hasPrice && (
        <div className="offer-details-section offer-details-section--price">
          <div className="offer-detail-section-title">Preisaufschlüsselung</div>
          {/* Beide Beträge stehen immer da; hervorgehoben ist der des gewählten Anzeigemodus. */}
          {t.netPrice  != null && <DetailRow label="Netto"  value={money(t.netPrice)} strong={!isGrossVatMode(vatMode)} />}
          {t.vatAmount != null && <DetailRow label="MwSt."  value={money(t.vatAmount)} />}
          {t.finalPrice != null && <DetailRow label="Brutto" value={money(t.finalPrice)} strong={isGrossVatMode(vatMode)} />}
          {sameDay && <DetailRow label={SAME_DAY_TEXT.surchargeLabel} value={sameDayDetailValue(sameDay)} />}
          {/* Die Erklärung zum vorläufigen Preis — hier ausführlich, auf der Karte nur als
              kurzes Etikett. Sie steht in der Preisaufschlüsselung, weil sie genau diese
              Zahlen betrifft, und erscheint AUSSCHLIESSLICH bei einem ausdrücklich
              vorläufigen Preis. Sie behauptet keine Richtung: nicht „steigt", nicht
              „mindestens", nicht „garantiert" — nur, wann der endgültige Betrag entsteht. */}
          {isIndicativePrice(t) && (
            <DetailRow label={INDICATIVE_PRICE_LABEL}
                       value={INDICATIVE_PRICE_EXPLANATION} subtle />
          )}
          {/* TG22 Residential: wovon der endgültige Betrag abhängt. Kein „ab"-Betrag, kein Anbietername. */}
          {surchargeHint && <p className="offer-detail-note offer-surcharge-hint">{surchargeHint}</p>}
        </div>
      )}

      {hasLinks && (
        <div className="offer-details-section">
          <div className="offer-detail-section-title">Links &amp; Bedingungen</div>
          <div className="offer-links-list">
            {carrierLinkItems.map(link => (
              <a
                key={link.key}
                className="offer-link-row"
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span className="offer-link-label">{link.label}</span>
                <span className="offer-link-hint">öffnet in neuem Tab</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {hasHinweise && (
        <div className="offer-details-section">
          <div className="offer-detail-section-title">Zusatzhinweise</div>
          {showPickupSurcharge && (
            <DetailRow label="Abholzuschlag" value="Im Tarif berücksichtigt" />
          )}
          {profilOhneDrucker && <DetailRow label="Drucker" value="Nicht erforderlich" />}
          {profilLabelBeiAbholung && <DetailRow label="Versandlabel" value={LABEL_HANDLING_TEXT.offer} />}
          {/* Der Grund steht im Knopf der Karte; hier, was der Kunde dagegen tun kann. */}
          {blockedHint && <p className="offer-detail-note offer-blocked-hint">{blockedHint}</p>}
        </div>
      )}

      {/* Hier stand bis zu diesem Paket die vollständige Paketshop-Suche:
          Abschnittstitel „Paketshop finden“ plus PLZ, Ort, Straße, Umkreis,
          Öffnungszeiten, Ergebniszähler und Suchknopf — eingeklappt in den
          Details, wo sie kaum jemand fand, und mit einer Adresse, die der
          Kunde längst erfasst hatte. Der Einstieg sitzt jetzt sichtbar oben
          bei den Serviceinformationen (ParcelShopFinderTrigger in Zone 1); die
          Suchfelder leben im Fenster, direkt neben den Ergebnissen. */}
    </>
  );
}

// isTop bleibt Teil des Props-Vertrags (von OffersList übergeben), löst aber
// bewusst keine visuelle Hervorhebung mehr aus — es gibt keine "Top Empfehlung".
// React.memo (Standard-Shallow-Vergleich): Eine Karte rendert nur neu, wenn sich
// eine ihrer Props referenziell ändert (tariff, badge, selected, vatMode,
// senderPrefill, onSelect, onBook, isTop, abgabeTag). Interner Zustand (Details auf/zu)
// löst weiterhin normal ein Re-Render genau dieser Karte aus. Voraussetzung für
// den Nutzen: OffersList/Pages reichen stabile Callbacks & senderPrefill herein.
// `abgabeTag` (TG-L2) ist das gewählte Versanddatum („YYYY-MM-DD") — der Tag, ab dem eine Abgabe möglich ist.
// Gesamtauftrag B (2026-10-24): `onBusinessConfirm` (stabil) schaltet das Bestätigungsfeld der Firmenpflicht ein —
// nur „Neue Sendung" reicht es herein; `businessConfirmed`/`businessConfirmError` sind Wahrheitswerte je Karte.
function OfferCardBase({
  tariff: angebot, badge, isTop, selected, onSelect, onBook, vatMode, senderPrefill, abgabeTag,
  businessConfirmed = false, businessConfirmError = false, onBusinessConfirm,
  // 2026-12-28: die Übergabe, die der Kunde an DIESER Karte gewählt hat (`null`: nichts gewählt, gewöhnliche Abholung), und
  // der stabile Rückruf der Seite. Beides wirkt nur, wo der Server einen zweiten Preis nennt.
  handoverChoice = null, onHandoverChoice,
  // 2026-10-26: die Auswahlstufe (utils/offerIdentity.mjs) — der Preisrechner wählt VOR den Sendungsangaben.
  selectionStage,
  // Masteranalyse Angebotskarten 2026-11-20 (§5.3): die Aussage dieses Angebots ist abgelaufen — die Karte ist nicht
  // mehr auswählbar, trägt keine Auszeichnung und bietet „Angebote aktualisieren" (`onRefresh`, dieselbe Abfrage erneut).
  expired = false, onRefresh,
  // Restprüfung 2026-11-21: der heutige Geschäftstag nach der Serverzeit der Liste (useOfferRefresh) — nur für „heute".
  heuteTag = null,
}) {
  // Zwei Übergabewege (2026-12-28): `t` ist das Angebot in der gewählten Übergabe — Preis, Ablauf, Details und das, was in
  // die Buchung reist. Die Liste (Sortierung, Filter, Auszeichnung) liest weiter das Angebot selbst.
  const t = useMemo(() => offerForHandover(angebot, handoverChoice), [angebot, handoverChoice]);
  const zweiterWeg = readOwnPickupOffer(t);
  const { name: carrierName, logo: carrierLogo } = publicCarrierDisplay(t);
  const logoAnzeige = carrierLogoAnzeige(carrierLogo);
  const [detailsOpen, setDetailsOpen]       = useState(false);
  const [detailsMounted, setDetailsMounted] = useState(false);

  // Gesperrt ist gesperrt — aus welchem Grund, entscheidet EINE Stelle
  // (utils/offerIdentity.mjs): entweder das Backend sagt „an diesem Datum nicht"
  // oder „nur Preisauskunft". Ein FEHLENDES Feld sperrt nichts.
  // TG22 Residential: ein Angebot, das nur noch auf die Art der Lieferadresse wartet, ist
  // AUSWÄHLBAR (Karte, Knopf, Buchungsseite) — gebucht wird erst nach der Bindung dort.
  // §5.3 (Masteranalyse Angebotskarten 2026-11-20): eine abgelaufene Angebotsaussage sperrt genauso — derselbe EINE
  // Zustand für Karte, Knopf und Folgeschritte; der Grund heißt dann „Bitte Angebote aktualisieren".
  const abgelaufen = expired === true;
  const unavailable = !offerSelectableFor(t, selectionStage) || abgelaufen;
  // Der Grund wird ÜBERSETZT, nie durchgereicht — ein roher Backendcode im
  // sichtbaren Text wäre dieselbe Fehlerklasse wie ein roher Status, und er
  // nennt den Einkaufsprovider nicht.
  const unavailableText = abgelaufen ? OFFER_REFRESH_TEXT.status : offerBlockedLabel(t);
  // Gleich hohe Karten (Betreiberentscheidung 2026-10-04): die Kartenfläche trägt nur noch, was jedes Angebot
  // trägt — Identität, Ablauf, Preis, Aktion. Handlungshinweis, Hinweis zur Art der Lieferadresse, Zuschlagszeile
  // netto/brutto, Merkmalsmarken und der zweite Betrag stehen im Detailbereich (DetailsPanel oben), mit denselben
  // Helfern und demselben Wortlaut. Ausnahme seit Konzept A / FE-2 (2026-11-20): eine Abholung heute zeigt ihren
  // belegten Buchungsschluss im Startknoten und den Zuschlag als Satz am Preis — diese Karte ist eine Zeile höher.
  //
  // Netto/Brutto (Betreiberentscheidung 2026-10-02): der Kartenpreis im gewählten Modus. Gewählt wird nur
  // zwischen `netPrice` und `finalPrice`; fehlt einer, steht „—" statt eines anderen Betrags. Beide Beträge
  // nennt die Preisaufschlüsselung — der zahlbare Bruttobetrag bleibt so auch in der Nettoanzeige erreichbar.
  const preisAnzeige = vatDisplay({ net: t.netPrice, gross: t.finalPrice }, vatMode);
  // DOM-Kennung des Detailbereichs. Über die Angebotsidentität, nicht über `id`:
  // mehrere Angebote ohne `id` trügen sonst denselben Knotennamen, und
  // `aria-controls` zeigte bei allen auf denselben Bereich.
  const detailsId = `offer-details-${offerKey(t) ?? "unbekannt"}`;
  const etaLabel    = fmtDelivery(t) || "Auf Anfrage";
  const start = buildStart(t, abgabeTag, { todayISO: heuteTag, expired: abgelaufen });
  const startZusatz = start.secondary.length > 0 ? <span className="offer-tl-sub"><Werte>{start.secondary[0]}</Werte></span> : null;
  const earlyNote = earlyDeliveryNote(t);
  const end   = buildEnd(t, etaLabel, earlyNote);
  // null, wenn das Backend die Übergabeart nicht klassifiziert hat — dann wird
  // keine behauptet.
  const uebergabe = handoverMode(t);
  const handoverText = showsOwnPickup(t) ? HANDOVER_CHOICE_TEXT.ownPill : handoverLabel(uebergabe);
  // FE-2: der im Kartenpreis enthaltene Zuschlag einer Abholung heute — aus den Serverfeldern, im Modus des Preises.
  const preisHinweis = sameDayPriceNote(t, vatMode);
  // Konzept A: die Leistungszeile unten auf der Karte — nur belegte Serverfelder (utils/serviceDetailsView.mjs).
  const dienste = offerServiceLine(t);

  // ─── VORLÄUFIGER PREIS ────────────────────────────────────────────────────────────
  // Die eine Hinweismarke, die auf der Kartenfläche bleibt: sie betrifft den Hauptpreis.
  // Sie steht als Marke neben dem Carrier, im Platz der Auszeichnung („Günstigste") —
  // beide sind kurze Etiketten, und eine Karte mit Marke ist nicht höher als eine ohne.
  // Bewusst NICHT im Preisblock: dort hängt die Anzeige am Netto-/Brutto-Umschalter, und
  // der Hinweis wäre in einer der beiden Stellungen verschwunden. Der Betrag wechselt,
  // sein Status nicht. Die Erklärung steht in der Preisaufschlüsselung.
  //
  // Das Signal ist ausschließlich `priceCompleteness === "indicative"`. NICHT `bookable`,
  // NICHT `unavailableReason`, NICHT `requiredPriceInputs`: die drei tragen bei einem
  // vorläufigen und einem vollständig berechneten Preis desselben Angebots gemessen
  // identische Werte.
  const indicativePrice = isIndicativePrice(t);

  // ─── FIRMENPFLICHT (Gesamtauftrag B) ──────────────────────────────────────────────
  // Verlangt das Produkt einen Geschäftsabsender oder -empfänger, steht die Anforderung auf der Karte — auch wenn
  // der Firmenname schon eingetragen ist — und in „Neue Sendung" ein Bestätigungsfeld. Die Karte bleibt auswählbar;
  // ob ein Firmenname fehlt, prüft die Seite beim Klick (sie führt dann zum Feld). Die Bestätigung ersetzt nie den
  // Firmennamen, und der Klick auf das Feld wählt die Karte nicht aus.
  const firmenpflicht = offerBusinessRequirement(t);
  const bestaetigungsId = offerBusinessConfirmId(t);
  const bestaetigungsFehlerId = bestaetigungsId ? `${bestaetigungsId}-fehler` : undefined;
  const mitBestaetigung = firmenpflicht.party !== null && typeof onBusinessConfirm === "function";
  // Kundenlösbare Angabe (2026-10-26): auswählbar; die kurze Notiz steht hier, der genaue Hinweis in den Details.
  const korrektur = offerCustomerCorrection(t);

  const toggleDetails = (e) => {
    e.stopPropagation();
    if (!detailsMounted) setDetailsMounted(true);
    setDetailsOpen(o => !o);
  };

  const handleSelect = () => { if (!unavailable) onSelect(t); };
  const handleBook = (e) => {
    e.stopPropagation();
    if (!unavailable) onBook(t);
  };
  // §5.3: dieselbe Abfrage erneut — gewählt oder gebucht wird damit nichts.
  const handleRefresh = (e) => {
    e.stopPropagation();
    if (typeof onRefresh === "function") onRefresh();
  };

  // Temporaerer Vergleichsmodus: `null`, solange der Server keinen Debugblock
  // beilegt — dann entsteht weder eine Zusatzklasse noch eine Kennzeichnung, und
  // die Karte ist Zeile fuer Zeile die heutige. Das Frontend entscheidet hier
  // nichts selbst (siehe utils/offerDebugView.mjs).
  const debugAnsicht = offerDebugView(t);

  // Die Auswahlaktion ist die primäre Aktion der Tarifkarte — im
  // ConfidaraExpress-Blau, gesperrt grau mit dem Grund (Feinschliff 2026-10).
  // Den ausgewählten Zustand zeigt die Karte selbst (Kante, Fläche).
  const ctaClass = unavailable ? "offer-cta-btn--disabled" : "offer-cta-btn--primary";
  // §5.3: ist die Aussage abgelaufen und kann die Seite neu abfragen, steht an der Stelle des Knopfs „Angebote
  // aktualisieren" — sonst der gesperrte Knopf mit dem Grund.
  const mitAktualisieren = abgelaufen && typeof onRefresh === "function";

  // Kein `aria-disabled` an der Karte: der Zustand vererbt sich auf jedes bedienbare Kind, und „Details anzeigen"
  // einer Preisauskunft hieße für Screenreader gesperrt, obwohl Profil, Laufzeit und Preis dort lesbar sind. Gesperrt
  // ist allein der CTA (`disabled`, Grund im `aria-label`).
  return (
    <div
      className={`offer-card${selected ? " offer-card--selected" : ""}${unavailable ? " offer-card--unavailable" : ""}${abgelaufen ? " offer-card--expired" : ""}${offerDebugCardClass(t)}`}
      onClick={handleSelect}
    >
      <div className={`offer-card-inner${zweiterWeg ? " offer-card-inner--wahl" : ""}`}>
        {/* Vergleichsmodus: die Faerbung ist die einzige SICHTBARE Aussage — die Karte
            bekommt kein Etikett, keine Zusatzzeile und keine Zusatzhoehe. Damit die
            Farbe nicht die einzige MASCHINENLESBARE Aussage bleibt, steht dieselbe
            Information unsichtbar daneben (`.sr-only`, vorhandene Projektkonvention).
            Bewusst ein Element IM Kartentext und kein `aria-label` an der Karte: das
            wuerde ihren gesamten zugaenglichen Namen ersetzen und Carrier, Laufzeit und
            Preis verschlucken. Die Gruppenkennung erscheint hier NICHT — beschrieben
            wird nur, DASS ein Gegenstueck existiert. */}
        {debugAnsicht && <span className="sr-only">{debugAnsicht.srText}</span>}
        {/* ── Zone 1: Anbieter & Hauptnutzen ── */}
        <div className={`offer-zone-1${logoAnzeige.kachel ? "" : " offer-zone-1--ohne-logo"}`}>
          {/* Logokachel: entweder das Carrierlogo oder — bei einem echten unbekannten
              Carrier (publicCarrierId "other") — ein neutrales Paket-Zeichen. NIEMALS
              Text in der Kachel: der Name ist zu lang für die Kachel und bräche
              mehrzeilig um. Der lesbare Name steht ohnehin direkt daneben in
              .offer-carrier-name. Das Paket-Zeichen ist die einzige verbliebene Grafik
              der Karte und eine bewusste funktionale Ausnahme des Redesigns (2026-10):
              es besetzt den Platz der Carrier-Identität, ist kein Dekor. Seit dem
              Feinschliff (2026-10) steht die Kachel kompakt LINKS neben dem Text.
              In der Demo (P2, 2026-11-04) entfällt die Kachel ganz: Carrier und Service
              stehen als Text wie im öffentlichen Preisrechner (utils/carrierLogoView.mjs). */}
          {logoAnzeige.kachel && (
            <div className={`offer-logo-tile${logoAnzeige.logo ? "" : " offer-logo-tile--generic"}`}>
              {logoAnzeige.logo
                ? <img src={logoAnzeige.logo} alt={carrierName} width="30" height="30" />
                : <Icon n="package" s={22} c="currentColor" />
              }
            </div>
          )}
          <div className="offer-zone-1-main">
            {/* Konzept A (Betreiberentscheidung E6, Masteranalyse Angebotskarten 2026-11-20): Carrier und Tarif
                bilden EINEN Titel — der Carrier kräftig, der Servicename daneben; reicht die Breite nicht, bricht der
                Servicename unter den Carrier. Die Laufzeit ist keine Überschrift mehr, sondern die Nebenzeile über der
                Zeitleiste (Zone 2). Die Auszeichnung steht über dem Preis (Zone 3); neben dem Titel bleibt allein
                „Vorläufiger Preis" (2026-10-04) — er betrifft den Preis, ist aber keine Auszeichnung. */}
            <div className="offer-carrier-row">
              <div className="offer-title">
                <span className="offer-carrier-name">{carrierName}</span>{" "}
                {/* Servicename. Eine darin BEREITS sichtbare frühe Uhrzeit („Express 9:00")
                    erscheint rein optisch grün (Betreiberentscheidung 2026-10-03,
                    utils/serviceNameTimeView.mjs). Der Text bleibt Zeichen für Zeichen der
                    Servername — keine Zustellzeit, keine Zusage, keine Filterwirkung. */}
                <span className="offer-service-type">
                  {serviceNameSegments(publicServiceName(t)).map((s, i) => (s.time
                    ? <span key={i} className="offer-service-time">{s.text}</span>
                    : <React.Fragment key={i}>{s.text}</React.Fragment>))}
                </span>
              </div>
              {indicativePrice && (
                <div className="offer-price-status">{INDICATIVE_PRICE_LABEL}</div>
              )}
            </div>
            {/* Übergabeart — die Antwort auf „muss ich das wegbringen oder wird es geholt?". Konzept A: als
                Kennzeichen direkt unter dem Titel, Symbol UND Text; das Symbol ist Schmuck (`aria-hidden`), die
                Aussage trägt der Text. Sie steht auf JEDEM Angebot, auch auf einem gerade nicht auswählbaren — sie
                ist eine Eigenschaft des PRODUKTS, nicht der Buchbarkeit (vorher verschwand sie mit der Hinweiszeile).
                Providerneutral — allein `serviceType`; ohne Klassifizierung wird keine Übergabeart behauptet. */}
            {handoverText && (
              <p className={`offer-handover offer-handover--${uebergabe}`}>
                <span className="offer-handover-icon" aria-hidden="true">
                  <Icon n={uebergabe === HANDOVER_DROPOFF ? "mapPin" : "truck"} s={12} c="currentColor" />
                </span>
                <span className="offer-handover-text">{handoverText}</span>
              </p>
            )}
          </div>
        </div>

        {/* ── Zone 2: Versandablauf / Timeline ── */}
        <div className="offer-zone-2">
          {/* Konzept A: die Laufzeit des Anbieters als Nebenzeile über dem Ablauf — eine Dauer, kein Termin. Den
              Termin trägt der Ablauf darunter. `.offer-eta` hält genau den Laufzeitwert (wie bisher). */}
          <p className="offer-transit">
            <span className="offer-transit-label">Laufzeit</span>{" "}
            <span className="offer-eta">{etaLabel}</span>
          </p>
          {/* Die Timeline steht auf JEDEM Angebot.
              Vorher ersetzte eine Hinweiszeile die ganze Zone, sobald das Angebot
              nicht buchbar war — und mit ihr verschwanden Uebergabeart, Laufzeit
              und Ablauf. Damit sah eine vollstaendige, korrekte Preisauskunft aus
              wie eine unfertige Karte. Der Ablauf ist eine Eigenschaft des
              PRODUKTS; ob man es gerade bestellen kann, ist eine andere Frage und
              steht dort, wo sie hingehoert: an der Aktion. */}
          {(
            <div className="offer-timeline">
              {/* Ruhige Prozesslinie: Start- und Endpunkt tragen die Ablaufstruktur,
                  ohne Symbol, ohne Puls, ohne Verlauf (Redesign 2026-10). */}
              <div className="offer-tl-rail" aria-hidden="true">
                <span className="offer-tl-dot offer-tl-dot--start" />
                <span className="offer-tl-track" />
                <span className="offer-tl-dot offer-tl-dot--end" />
              </div>
              <div className="offer-tl-labels">
                <div className={`offer-tl-node offer-tl-node--start${uebergabe === HANDOVER_PICKUP ? " offer-tl-node--pickup" : ""}`}>
                  <span className="offer-tl-title">{start.title}</span>
                  {start.primary && <span className="offer-tl-primary"><Werte>{start.primary}</Werte></span>}
                  {/* Eine Unterzeile (2026-10-04): ein verschobener Tag („frühester Abholtag") vor der Zeit; die Zeit steht
                      vollständig unter „Termin & Abholung". Konzept A (Masteranalyse F.3, Entscheidung E6): bei einer
                      Abholung heute folgt darunter der belegte Buchungsschluss („buchbar bis 16:45 Uhr", FE-2) — die
                      Bereitzeit bleibt dabei stehen, die Frist verdrängt sie nicht. Das Raster kennt genau drei gemeinsame
                      Zeilen (Titel · Datum · Zusatz): beide Zeilen stehen deshalb in EINEM Element der Zusatzzeile, sonst
                      lägen sie in derselben Zelle übereinander. */}
                  {start.deadline
                    ? <span className="offer-tl-subs">{startZusatz}<span className="offer-tl-sub offer-tl-deadline"><Werte>{start.deadline}</Werte></span></span>
                    : startZusatz}
                </div>
                <div className="offer-tl-node offer-tl-node--end">
                  <span className="offer-tl-title">{end.title}</span>
                  {end.primary && <span className="offer-tl-primary"><Werte>{end.primary}</Werte></span>}
                  {end.secondary.map((s, i) => <span key={i} className="offer-tl-sub"><Werte>{s}</Werte></span>)}
                  {/* Zusätzliches Hinweisfeld für besonders frühe Zustellzeiten — seit dem
                      Feinschliff (2026-10) IM Endknoten, direkt unter dem Lieferdatum, zu dem
                      es gehört. Vorher hing es als Geschwister unter beiden Knoten und stand
                      damit unter der längeren Startspalte, ein bis zwei Zeilen vom Datum
                      entfernt. Die Spuren sind `minmax(0, 1fr)`: ein breiteres Kind kann die
                      Spalte nicht mehr aufweiten, Timeline und Preisspalte verziehen sich
                      nicht. Ohne Symbol — die Aussage steht vollständig im Text. */}
                  {earlyNote && (
                    <p className="offer-early-note"><Werte>{earlyNote}</Werte></p>
                  )}
                  {/* Die Einordnung gegen eine gesetzte Lieferfrist steht seit TG-L2 nicht mehr auf der Karte
                      („Zustelltermin nicht bewertbar"), sondern als Gruppe der Liste mit Kopf und Satz
                      (OffersList, offersFilterView.mjs) — dieselbe Karte in jeder Gruppe. */}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* ── Übergabe: zwei Wege, zwei Preise ── Nur wo der Server beide nennt. Vor Preis und Knopf, damit die Wahl auch
            gestapelt und in der Tabreihenfolge vor der Aktion steht. */}
        {zweiterWeg && (
          <div className="offer-zone-wahl">
            <HandoverChoice name={`uebergabe-${offerKey(t) ?? "unbekannt"}`} own={zweiterWeg} chosen={handoverChoice}
              ownLabel={ownChoiceText({ day: zweiterWeg.shippingDate, today: isListToday(zweiterWeg.shippingDate, { todayISO: heuteTag, expired: abgelaufen }) })}
              collectionLabel={collectionChoiceText({ today: offerDayIsToday(t, pickupContractOf(t).day, { todayISO: heuteTag, expired: abgelaufen }), day: pickupContractOf(t).day })}
              collectionPrice={collectionQuoteOf(t)} vatMode={vatMode} disabled={unavailable}
              onChange={(wahl) => onHandoverChoice(angebot, wahl)} />
          </div>
        )}

        {/* ── Zone 3: Preis & Aktion ── */}
        <div className="offer-zone-3">
          {/* Konzept A: die Auszeichnung („Günstigste", „Schnellste") steht über dem Preis, auf den sie sich
              bezieht. Eine abgelaufene Karte trägt keine (OffersList reicht dann auch keine herein). */}
          {badge && !abgelaufen && (
            <div className={`offer-badge offer-badge-${badge.color}`}>{badge.label}</div>
          )}
          <div className="offer-price-block">
            {t.netPrice != null ? (
              <>
                {/* Preis und Steuerangabe teilen sich eine Zeile (Feinschliff 2026-10) —
                    „exkl. MwSt." steht kleiner auf der Grundlinie neben dem Betrag statt
                    als eigene Ebene darunter. Reicht die Breite nicht, bricht die Angabe
                    unter den Betrag um; die Zuordnung bleibt eindeutig. */}
                <div className="offer-price-line">
                  <div className="offer-price">
                    {preisAnzeige.primary.amount != null ? money(preisAnzeige.primary.amount) : "—"}
                  </div>
                  <div className="offer-price-sub">
                    {vatSuffixText(preisAnzeige.primary.isGross)}
                  </div>
                </div>
                {/* Kein zweiter Betrag mehr unter dem Preis (2026-10-04): Netto, MwSt. und Brutto
                    stehen in der Preisaufschlüsselung, der Zuschlag einer Abholung am selben Tag dort
                    mit beiden Beträgen. Der Kartenpreis enthält ihn — addiert wird nichts.
                    FE-2 (2026-11-20): unter dem Preis steht, welcher Anteil davon die Abholung heute ist — der
                    Serverbetrag im Modus des Preises, kein zweiter Gesamtbetrag. */}
                {preisHinweis && <p className="offer-price-hint">{preisHinweis}</p>}
              </>
            ) : (
              <div className="offer-price-na">Preis auf Anfrage</div>
            )}
          </div>
          {/* Der Grund steht AN der Aktion — und zwar IM Knopf, nicht daneben.
              Eine zusaetzliche Statuszeile darueber war der erste Versuch; im Bild
              stand derselbe Satz dann zweimal untereinander, und die Karte wurde
              25 px hoeher als eine buchbare daneben. Beides gemessen, beides
              unnoetig: der Knopf sagt es bereits. */}
          {/* Abgelaufen (§5.3): an der Stelle des Knopfs „Angebote aktualisieren" — dieselbe Abfrage erneut. Gewählt
              oder gebucht wird von hier aus nichts; ein Datum wird nicht verschoben. Ohne Rückruf bleibt der gesperrte
              Knopf mit dem Grund „Bitte Angebote aktualisieren". */}
          {mitAktualisieren ? (
            <button
              className="offer-cta-btn offer-cta-btn--refresh"
              onClick={handleRefresh}
              type="button"
              aria-label={`${carrierName}: ${OFFER_REFRESH_TEXT.status}`}
            >
              {OFFER_REFRESH_TEXT.action}
            </button>
          ) : (
            <button
              className={`offer-cta-btn ${ctaClass}`}
              onClick={handleBook}
              type="button"
              disabled={unavailable}
              aria-label={
                unavailable ? `${carrierName}: ${unavailableText}`
                : `${carrierName} Angebot auswählen`
              }
            >
              {unavailable
                ? unavailableText
                : "Angebot auswählen"}
            </button>
          )}
          {/* Unter der Aktion steht nichts mehr (2026-10-04): der Handlungshinweis zu einem
              Sperrgrund, der Hinweis zur Art der Lieferadresse und der Abholschluss einer
              Abholung am selben Tag stehen im Detailbereich. Der Grund selbst steht weiter
              genau einmal — im Knopf. */}
        </div>

        {/* ── Zone 4: Leistungen und Folgeaktionen ──
            Die Textaktionen „Details anzeigen" und — nur wo das Angebot es kann — der
            Paketshop-Einstieg (Feinschliff 2026-10). Links daneben seit Konzept A (E6, 2026-11-20) wieder eine
            ruhige Leistungszeile — nur, was der Server belegt (utils/serviceDetailsView.mjs, offerServiceLine):
            „zubuchbar" heißt zubuchbar, nicht inklusive. Sie steht in derselben Zeile wie die Aktionen; die Zeile
            ist damit auf jeder Karte gleich hoch, solange beide nebeneinander passen. */}
        <div className="offer-zone-4">
          {dienste.length > 0 && (
            <ul className="offer-services" aria-label="Leistungen">
              {dienste.map((d) => (
                <li key={d.id} className="offer-service">
                  <span className="offer-service-check" aria-hidden="true"><Icon n="check" s={12} c="currentColor" /></span>
                  {d.label}
                </li>
              ))}
            </ul>
          )}
          {firmenpflicht.party && (
            <div className="offer-business" onClick={(e) => e.stopPropagation()}>
              <p className="offer-business-note">{OFFER_BUSINESS_PARTY_TEXT[firmenpflicht.party]}</p>
              {mitBestaetigung && (
                <label className="offer-business-confirm">
                  <input
                    id={bestaetigungsId || undefined}
                    type="checkbox"
                    checked={businessConfirmed === true}
                    onChange={(e) => onBusinessConfirm(t, e.target.checked)}
                    aria-invalid={businessConfirmError ? "true" : undefined}
                    aria-describedby={businessConfirmError ? bestaetigungsFehlerId : undefined}
                  />
                  <span>{OFFER_BUSINESS_CONFIRM_LABEL[firmenpflicht.party]}</span>
                </label>
              )}
              {mitBestaetigung && businessConfirmError && (
                <p className="offer-business-error" id={bestaetigungsFehlerId}>{OFFER_BUSINESS_CONFIRM_ERROR}</p>
              )}
            </div>
          )}
          {korrektur && (
            <div className="offer-business">
              <p className="offer-business-note offer-correction-note">{korrektur.note}</p>
            </div>
          )}
          <div className="offer-actions">
            {/* Sekundärer Einstieg in den Paketshop-Finder — nur bei Angeboten, die ihn
                tatsächlich anbieten können. Bewusst eine leise Textaktion neben „Details
                anzeigen" und NICHT neben Preis oder Haupt-CTA.

                Auf einem gesperrten Angebot erscheint er nicht: die Suche führt zu
                Abgabestellen für eine Sendung, die von dieser Karte aus gar nicht
                beauftragt werden kann. Das ist kein neuer Sonderfall, sondern dieselbe
                Grenze wie beim CTA — was nicht auswählbar ist, bekommt auch keinen
                Folgeschritt. */}
            {!unavailable && <ParcelShopFinderTrigger tariff={t} senderPrefill={senderPrefill} showChosen />}
            <button
              className="offer-details-link"
              onClick={toggleDetails}
              type="button"
              aria-expanded={detailsOpen}
              aria-controls={detailsId}
            >
              {detailsOpen ? "Details ausblenden" : "Details anzeigen"}
              {/* Klappmarke rein per CSS — kein Icon (Redesign 2026-10). */}
              <span className={`offer-details-chevron${detailsOpen ? " open" : ""}`} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {/* ── Details Panel (lazy) ── */}
      {detailsMounted && (
        <div
          id={detailsId}
          className={`offer-details-panel${detailsOpen ? "--open" : "--closed"}`}
          role="region"
          aria-label={`Details für ${carrierName}`}
        >
          <DetailsPanel tariff={t} senderPrefill={senderPrefill} vatMode={vatMode} />
        </div>
      )}
    </div>
  );
}

export const OfferCard = React.memo(OfferCardBase);
