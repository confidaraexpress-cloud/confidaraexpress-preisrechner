// ─────────────────────────────────────────────────────────────────────────────
// Gemeinsame Ableitung der Anzeigewerte ALLER Buchungs-Zusammenfassungen:
// der großen Live-Leiste (BookingLiveSummary, scrollt mit), der kompakten
// Sticky-Leiste (BookingStickySummary, erscheint erst darunter) und des
// ausgewählten Angebots in Schritt 1 (OfferSummaryModule).
//
// Zweck: Übergabeart, Zustellung und der geltende Preis werden an GENAU EINER
// Stelle bestimmt. Vorher lag diese Ableitung in jeder Fläche einzeln — und lief
// auseinander: das ausgewählte Angebot zeigte nach einer bestätigten Absicherung
// weiter den Versandpreis des Tarifs, die Leiste darüber den Gesamtbetrag.
//
// WICHTIG — hier wird NICHTS gerechnet:
//   • Keine Preisberechnung, keine Netto-/Brutto-Ableitung, keine Addition von
//     Versicherung. Die Beträge stammen unverändert aus dem zentralen
//     Price-View-Model; diese Datei wählt ausschließlich AUS, welcher der
//     bereits vorhandenen Beträge gilt (Gesamt vs. Versand).
//   • Keine JUMiNGO-Rohfelder, keine Providerlogik.
//
// Framework-frei (.mjs, wie kpis.mjs / draftsView.mjs), damit die Regeln mit
// `node --test` direkt prüfbar sind. Abhängigkeiten sind formatters.js und die
// Zustellregel — beide importfrei bzw. selbst framework-frei. Die Carrier-/
// Logoauflösung bleibt bewusst draußen: carrierMap.js importiert SVG-Assets und
// ist deshalb nicht node-testbar.

import { isoDayDE, money } from "./formatters.js";
import { deliveryContractOf, DELIVERY_ON_REQUEST } from "./deliveryContractView.mjs";
import { projectedDeliveryDateText } from "./deliveryProjectionView.mjs";
import { deliveryTimeOfDayLabel } from "./deliveryTimeView.mjs";
import { INDICATIVE_PRICE_LABEL } from "./priceCompletenessView.mjs";
import { readPriceComponents, PRICE_COMPONENT_TYPE } from "./priceComponentsView.mjs";
import { OWN_PICKUP_TEXT } from "./ownPickupView.mjs";
import { showsOwnPickup } from "./ownPickupOffer.mjs";

// ── Übergabe ────────────────────────────────────────────────────────────────
// serviceType ist der belegte, providerneutrale Vertrag ("pickup" | "dropoff").
// Alles andere bleibt bewusst neutral „Übergabe" statt geraten zu werden.
export function handoverInfo(tariff) {
  // Eigene UPS-Tagesabholung (2026-12-27): wir beauftragen keine Abholung — also weder „Abholung“ noch „Shopabgabe“.
  // Das gilt schon für die Wahl an der Tarifkarte, deren Preis hier steht (2026-12-28).
  if (showsOwnPickup(tariff)) return { isPickup: false, isDropoff: false, isOwnPickup: true, label: OWN_PICKUP_TEXT.own };
  const isPickup = tariff?.serviceType === "pickup";
  const isDropoff = tariff?.serviceType === "dropoff";
  return {
    isPickup,
    isDropoff,
    label: isPickup ? "Abholung" : isDropoff ? "Shopabgabe" : "Übergabe",
  };
}

// ── Zustellung ──────────────────────────────────────────────────────────────
// Welche Aussage gilt und wie sie heißt, steht in deliveryContractView.mjs —
// dieselbe Regel wie auf der Angebotskarte: „Zustellung" mit den Daten des
// Angebots, „Voraussichtliche Zustellung" mit der Prognose des Servers (TG22 Package B,
// TG-L2), „Voraussichtliche Laufzeit" bei reiner Laufzeit, sonst „Auf Anfrage".
// Die Tageszeit darunter (`timeOfDay`) nach derselben Regel wie der Endknoten der Karte
// (P4, deliveryTimeView.mjs): „bis 12:00 Uhr", „Zustellung im Tagesverlauf" oder `null`.
// Hier entsteht nur die Schreibweise der Buchungsflächen (TT.MM.JJJJ).
export function deliveryInfo(tariff) {
  const z = deliveryContractOf(tariff);
  const value =
    z.kind === "range"    ? `${isoDayDE(z.dayFrom)} – ${isoDayDE(z.dayUntil)}` :
    z.kind === "date"     ? isoDayDE(z.day) :
    z.kind === "estimate" ? projectedDeliveryDateText(z.estimate) :
    z.kind === "transit"  ? z.transit :
    DELIVERY_ON_REQUEST;
  return { label: z.label, value, timeOfDay: deliveryTimeOfDayLabel(tariff) || null, isRange: z.kind === "range" };
}

// ── Preis ───────────────────────────────────────────────────────────────────
// Sobald ein Gesamtpreis bestätigt ist, gilt dieser („Gesamt"); vorher der reine
// Versandpreis („Versand"). Es wird NIE ein „ab"-Betrag addiert und nie ein
// Zwischenwert gebildet — die Felder kommen unverändert aus dem Price-View-Model.
//
// TG22 Golden Offer Contract: hat der Server eine Preisänderung gemeldet, gilt
// KEIN bisher gezeigter Betrag mehr — auch nicht der Versandpreis des Angebots,
// denn genau der ist nicht mehr aktuell. Bis der Kunde den neuen Preis bestätigt
// oder neu berechnet, steht dort kein Betrag.
export const PRICE_CHANGED_LABEL = "Preis geändert";
export const PRICE_CHANGED_HINT = "Nicht mehr aktuell";
export const PRICE_CHANGED_SUMMARY =
  "Der Preis hat sich geändert. Bis Sie den neuen Preis bestätigen oder die Angebote neu berechnen, "
  + "wird kein Betrag angezeigt und nichts gebucht.";

export function priceInfo(priceView) {
  const v = priceView || {};
  if (v.isPriceChanged === true) {
    return { confirmed: false, changed: true, label: PRICE_CHANGED_LABEL, gross: null, net: null };
  }
  // TG22 Residential: solange die Art der Lieferadresse nicht gebunden ist, ist der Angebotspreis
  // vorläufig — derselbe Wortlaut wie auf der Angebotskarte, dieselben Beträge des Angebots.
  if (v.isPriceInputsRequired === true) {
    return { confirmed: false, changed: false, label: INDICATIVE_PRICE_LABEL,
             gross: v.baseShippingGross ?? null, net: v.baseShippingNet ?? null };
  }
  const confirmed = v.hasConfirmedPrice === true;
  return confirmed
    ? { confirmed: true,  changed: false, label: "Gesamt",  gross: v.totalGross ?? null,        net: v.totalNet ?? null }
    : { confirmed: false, changed: false, label: "Versand", gross: v.baseShippingGross ?? null, net: v.baseShippingNet ?? null };
}

// ── MwSt.-Hinweis am Preis (Buchung, eine Stelle seit G6/M9 2026-10-27) ─────────
// Der Satz, der bisher unter dem Preis des ausgewählten Angebots stand und jetzt im Beleg (Live-Zusammenfassung)
// steht: mit Bruttobetrag „inkl. 19 % MwSt.“ — enthält der bestätigte Gesamtbetrag eine steuerfreie Absicherung,
// „inkl. 19 % MwSt. auf Versand“ —, ohne Bruttobetrag „exkl. MwSt.“, ohne Betrag nichts. Ein Text, keine Rechnung.
export function vatIncludedNote(priceView) {
  const preis = priceInfo(priceView);
  if (preis.gross != null) {
    const mitAbsicherung = preis.confirmed && Number(priceView?.insuranceGross) > 0;
    return mitAbsicherung ? "inkl. 19 % MwSt. auf Versand" : "inkl. 19 % MwSt.";
  }
  return preis.net != null ? "exkl. MwSt." : null;
}

// ── Zuschlag Privatadresse (TG22 Residential) ────────────────────────────────
// Trägt der BESTÄTIGTE Preis einen Zuschlag für die Privatadresse, nennen die Zusammenfassungen
// ihn als kurze Zeile unter dem Preis. Bezeichnung und Betrag stammen aus dem Serverbestandteil —
// es wird nichts gerechnet. Ohne bestätigten Preis oder ohne gültige Bestandteile: keine Zeile.
export function surchargeSummaryNote(priceView) {
  const v = priceView || {};
  if (v.hasConfirmedPrice !== true || v.isPriceChanged === true) return null;
  const liste = readPriceComponents(v.components);
  const zuschlag = liste
    ? liste.find((k) => k.type === PRICE_COMPONENT_TYPE.RESIDENTIAL_DELIVERY_SURCHARGE) : null;
  return zuschlag ? `inkl. ${zuschlag.label} ${money(zuschlag.gross)} brutto` : null;
}
