import React from "react";
import { Icon } from "../ui/Icon";
import { money, isoDayDE } from "../../utils/formatters";
import { publicCarrierDisplay, publicServiceName, publicDropoffLabel } from "../../utils/carrierMap";
import { carrierLogoAnzeige } from "../../utils/carrierLogoView.mjs";
import { isInsuredType } from "../../utils/bookingPriceView.mjs";
import { INSURANCE_TYPE_TRANSIT_COVER } from "../../utils/coverInsuranceView.mjs";
import { COVER_INSURANCE_TEXT } from "../../utils/insuranceTerms.mjs";
import { handoverInfo, deliveryInfo, priceInfo, PRICE_CHANGED_HINT, surchargeSummaryNote, vatIncludedNote } from "../../utils/bookingSummaryView.mjs";
import { pickupSummaryOf, pickupAdjustedNote } from "../../utils/pickupContractView.mjs";
import { OWN_PICKUP_TEXT, ownPickupDayText } from "../../utils/ownPickupView.mjs";
import { sameDaySummaryNote } from "../../utils/sameDayCollectionView.mjs";
import { isGrossVatMode, VAT_TEXT } from "../../utils/vatDisplayView.mjs";

// Permanente Live-Zusammenfassungsleiste — REINE DARSTELLUNG, sichtbar in Schritt 1
// und 2. Vier Zonen: Versandprodukt · Übergabe · Zustellung · aktueller Preis. Alle
// Werte kommen aus BELEGTEN, providerneutralen Feldern bzw. dem zentralen
// Price-View-Model — keine JUMiNGO-Rohfelder, keine lokale Preisberechnung.
//
// TG22 Golden Offer Contract: Übergabe, Zustellung und Preis stammen aus DENSELBEN
// Helfern wie Sticky-Leiste und ausgewähltes Angebot (bookingSummaryView,
// pickupContractView). Vorher leitete jede der drei Flächen selbst ab — und die
// Beschriftungen und Beträge liefen auseinander.
export function BookingLiveSummary({ tariff, priceView, pickupWindow, vatMode }) {
  if (!tariff) return null;
  const { name: carrierName, logo: carrierLogo } = publicCarrierDisplay(tariff);
  const logoAnzeige = carrierLogoAnzeige(carrierLogo);
  const handover = handoverInfo(tariff);

  // ── Übergabe ──
  // Providerneutraler Paketshop-TYP (kein gebundener konkreter Shop — der
  // Dropoff-Guard bindet keine Access-Point-ID); daher zusätzlich „frei wählbar".
  const shopLabel = handover.isDropoff ? (publicDropoffLabel(tariff) || "Paketshop") : null;
  // Tag und Zeit aus dem gemeinsamen Abholvertrag: das gewählte Fenster (nur, wo das Angebot
  // ein Fenster trägt) → das Carrier-Fenster → die reine „bereit ab"-Zeit. Die letzte Stufe
  // wird NIE zu einem Fenster ergänzt. Die Zeit gehört ausschließlich zur Abholung.
  const abholung = pickupSummaryOf(tariff, pickupWindow);
  const handoverDate = handover.isOwnPickup ? ownPickupDayText(tariff.handoverDate) : abholung.day ? isoDayDE(abholung.day) : null;
  const win = handover.isPickup ? abholung.time : null;
  // Derselbe Hinweis wie auf der Angebotskarte: der Tag ist der frueheste moegliche, nicht der gewaehlte.
  const abholHinweis = handover.isOwnPickup ? OWN_PICKUP_TEXT.noCollection : pickupAdjustedNote(abholung);

  // ── Zustellung ──
  const zustellung = deliveryInfo(tariff);

  // ── Preis (aus dem View-Model) ──
  const v = priceView || {};
  const preis = priceInfo(v);
  const insured = isInsuredType(v.selectedInsuranceType);
  const cover = v.selectedInsuranceType === INSURANCE_TYPE_TRANSIT_COVER;
  // TG22 Residential: ein bestätigter Zuschlag für die Privatadresse — Bezeichnung und Betrag vom Server.
  const zuschlagHinweis = surchargeSummaryNote(v);
  // TG22 Same-Day: der Zuschlag der Abholung am selben Tag — Bezeichnung und Betrag vom Server.
  const sameDayHinweis = sameDaySummaryNote(v, tariff);
  // G6/M9: der MwSt.-Hinweis am Preis — dieselbe Regel wie zuvor in der Karte „Ausgewähltes Angebot“.
  const vatHinweis = vatIncludedNote(v);
  // Netto/Brutto (Betreiberentscheidung 2026-10-02): der Modus bestimmt nur, welcher der beiden Beträge aus
  // priceInfo vorn steht. Beide bleiben sichtbar, keiner wird gebildet; der Bruttobetrag behält seine Klasse
  // und trägt in der Nettoanzeige den Hinweis „zahlbar". Ohne Nettobetrag bleibt die Bruttoanzeige.
  const nettoZuerst = !isGrossVatMode(vatMode) && preis.net != null;
  const bruttoZeile = (
    <span className="blsum-price-gross">
      {preis.gross != null ? money(preis.gross) : "—"}
      <span className="blsum-price-unit"> brutto</span>
    </span>
  );

  // Sekundärzeile, solange KEIN Gesamtpreis bestätigt ist: der Versicherungszustand — oder,
  // nach einer gemeldeten Preisänderung, dass der bisherige Preis nicht mehr gilt. Ein
  // „ab"-Betrag wird nie addiert. Die zusätzliche Transportabsicherung hat keinen „ab"-Preis —
  // ihr Preis entsteht erst mit den Angaben des Kunden, und die Texte nennen keine Stufe.
  let insNote = null, insNoteError = false, insNoteLoading = false;
  if (preis.changed) {
    insNote = PRICE_CHANGED_HINT; insNoteError = true;
  } else if (!preis.confirmed && insured && cover) {
    if (v.hasError)                      { insNote = COVER_INSURANCE_TEXT.liveError; insNoteError = true; }
    else if (v.isRepricing || v.isStale) { insNote = COVER_INSURANCE_TEXT.liveLoading; insNoteLoading = true; }
    else                                 { insNote = COVER_INSURANCE_TEXT.liveUnknown; }
  } else if (!preis.confirmed && insured) {
    if (v.hasError)                      { insNote = "Versicherungspreis nicht bestätigt"; insNoteError = true; }
    else if (v.isRepricing || v.isStale) { insNote = "Versicherung wird berechnet …";     insNoteLoading = true; }
    else if (v.hasInsurancePreselect)    { insNote = `Versicherung ab ${money(v.selectedInsurancePreselectGross)}`; }
    else                                 { insNote = "Versicherungspreis nach Warenwert"; }
  }

  return (
    <div className="booking-livesum" aria-label="Zusammenfassung Ihrer Sendung">
      {/* Zone 1 — Versandprodukt */}
      <div className="blsum-zone blsum-product">
        {/* Wie in der Angebotskarte: Logo oder neutrales Paket-Icon — nie ein leeres
            Element, damit die Zeile bei unbekanntem Carrier nicht springt. In der Demo
            weder Logo noch Icon: Carrier und Service stehen allein als Text. */}
        {logoAnzeige.kachel && (logoAnzeige.logo
          ? <img src={logoAnzeige.logo} alt="" aria-hidden="true" className="blsum-logo" />
          : <span className="blsum-logo blsum-logo--generic" aria-hidden="true"><Icon n="package" s={20} c="currentColor" /></span>)}
        <span className="blsum-product-txt">
          <span className="blsum-carrier">{carrierName}</span>
          <span className="blsum-service">{publicServiceName(tariff)}</span>
        </span>
      </div>

      {/* Zone 2 — Übergabe */}
      <div className="blsum-zone blsum-handover">
        <span className="blsum-label">{handover.label}</span>
        {shopLabel && <span className="blsum-val">{shopLabel}</span>}
        {handover.isDropoff && <span className="blsum-sub">frei wählbar</span>}
        {handoverDate && <span className="blsum-val">{handoverDate}</span>}
        {abholHinweis && <span className="blsum-sub">{abholHinweis}</span>}
        {win && <span className="blsum-sub">{win}</span>}
        {!shopLabel && !handoverDate && !win && !handover.isDropoff && <span className="blsum-sub">nach Auswahl</span>}
      </div>

      {/* Zone 3 — Zustellung; darunter die Tageszeit wie auf der Karte („bis 12:00 Uhr",
          „Zustellung im Tagesverlauf" oder nichts — deliveryTimeView.mjs) */}
      <div className="blsum-zone blsum-delivery">
        <span className="blsum-label">{zustellung.label}</span>
        <span className="blsum-val">{zustellung.value}</span>
        {zustellung.timeOfDay && <span className="blsum-sub">{zustellung.timeOfDay}</span>}
      </div>

      {/* Zone 4 — Preis: „Gesamt" bei bestätigtem Preis, sonst „Versand" (+ Zustandshinweis);
          nach einer gemeldeten Preisänderung ohne Betrag. Label und Beträge aus priceInfo. */}
      <div className="blsum-zone blsum-price" aria-live="polite">
        <span className="blsum-price-label">{preis.label}</span>
        {nettoZuerst ? (
          <span className="blsum-price-box blsum-price-box--net">
            <span className="blsum-price-net">{money(preis.net)}<span className="blsum-price-unit"> netto</span></span>
            <span className="blsum-price-payline">
              {bruttoZeile}
              {preis.gross != null && <span className="blsum-price-payable"> · {VAT_TEXT.payable}</span>}
            </span>
          </span>
        ) : (
          <span className="blsum-price-box">
            {bruttoZeile}
            {preis.net != null && <span className="blsum-price-net">{money(preis.net)} netto</span>}
          </span>
        )}
        {/* G6/M9 (2026-10-27): der MwSt.-Hinweis steht am Preis des Belegs — vorher nur in der Karte „Ausgewähltes
            Angebot“, die Preis und Termine doppelte. Derselbe Wortlaut (vatIncludedNote). */}
        {vatHinweis && <span className="blsum-vat-note" id="booking-live-vat-note">{vatHinweis}</span>}
        {insNote && (
          <span className={`blsum-ins-note${insNoteError ? " blsum-ins-note--error" : ""}`}>
            {insNoteLoading && <span className="spinner spinner-dark" />}
            {insNote}
          </span>
        )}
        {zuschlagHinweis && (
          <span className="blsum-ins-note" id="booking-live-surcharge-note">{zuschlagHinweis}</span>
        )}
        {sameDayHinweis && (
          <span className="blsum-ins-note" id="booking-live-sameday-note">{sameDayHinweis}</span>
        )}
      </div>
    </div>
  );
}
