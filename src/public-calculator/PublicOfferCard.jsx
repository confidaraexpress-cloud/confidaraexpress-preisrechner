import React, { useMemo, useState } from "react";
import { publicCarrierName, publicServiceName } from "../utils/publicCarrierNames.mjs";
import { Werte } from "../components/ui/Werte.jsx";
import { AnbieterName } from "../components/ui/AnbieterName.jsx";
import { RaumSymbol } from "../components/ui/RaumSymbol.jsx";
import { abholung as abholungSymbol, paketshop as paketshopSymbol, tagesabholung as tagesabholungSymbol } from "../components/ui/raumsymbole.mjs";
import {
  PRICE_TEXT, handoffUrl, offerCanContinue, offerDeliveryView, offerHints, offerPickupView, offerPriceView,
  offerUnavailableText,
} from "../utils/publicCalculatorView.mjs";
import { OFFER_REFRESH_TEXT, offerDayIsToday } from "../utils/offerRefresh.mjs";
import {
  collectionChoiceText, collectionQuoteOf, isListToday, offerForHandover, ownChoiceText, readOwnPickupOffer, showsOwnPickup,
} from "../utils/ownPickupOffer.mjs";
import { HandoverChoice } from "../components/offers/HandoverChoice.jsx";

// ── Tarifkarte des öffentlichen Preisrechners ────────────────────────────────
// Eine Karte je Zeile (Betreiberentscheidung 2026-10-27, UX-Korrektur B), aufgebaut wie die Tarifkarte des
// Kundenbereichs: Identität (Carrier, Service, Übergabeart als Kennzeichnung, darunter die Hinweise) · Ablauf
// (Achse von der Abholung bzw. Abgabe zur Laufzeit „laut Versanddienstleister") · Preisspalte. Der Preis steht
// netto groß, darunter klein „zzgl. MwSt." (Betreiberentscheidung 2026-10-16: öffentlich nur der Nettopreis),
// bei nicht exaktem Preis darunter „ab" mit Erklärung. Wo die Zonen stehen, entscheidet allein die Breite der
// Karte (public-calculator.css, Container pc-karte). „Angebot auswählen" nur, wenn der Server das Angebot mit
// vollständigen Sendungsangaben als buchbar kennzeichnet; sie führt über die Übernahmeseite der Hauptdomain
// direkt in die Registrierung (angemeldete Kundinnen und Kunden direkt in „Neue Sendung"). Sonst bleibt die Karte
// sichtbar wie im Portal — an der Stelle der Aktion steht ihr Grund, nie eine leere Fläche. Keine Auszeichnung,
// kein Rang. Kein Carrier-Logo (Betreiberentscheidung 2026-11-02): Der Carrier steht als farbiger Name in der eigenen
// Schrift, der Service als Text; das Portal zeigt seine Logos unverändert weiter. Das Symbol neben der Übergabeart
// wiederholt nur, was das Wort sagt — nach derselben Regel wie die Angebotskarte im Kundenbereich.

// Masteranalyse Angebotskarten 2026-11-20 (§5.3): `expired` — die Aussage dieses Angebots ist abgelaufen. Die Karte führt
// dann nicht weiter, sondern bietet „Angebote aktualisieren" (`onRefresh`, dieselbe Anfrage ab dem heutigen Tag).
//
// Zwei Übergabewege (2026-12-28): Nennt der Server zu einem Tarif einen zweiten Preis für die eigene UPS-Tagesabholung,
// stehen beide mit ihrem Preis zur Wahl. Preis, Ablauf und Übernahme folgen der Wahl; sie lebt nur in dieser Karte.
export function PublicOfferCard({ offer: angebot, index, shippingDate = null, expired = false, onRefresh, todayISO = null }) {
  const [wahl, setWahl] = useState(null);
  const offer = useMemo(() => offerForHandover(angebot, wahl), [angebot, wahl]);
  const zweiterWeg = readOwnPickupOffer(angebot);
  const carrierName = publicCarrierName(offer);
  const service = publicServiceName(offer);
  const preis = offerPriceView(offer);
  const abholung = offerPickupView(offer, { shippingDate, todayISO, expired: expired === true });
  const zustellung = offerDeliveryView(offer);
  const hinweise = offerHints(offer);
  const abgelaufen = expired === true;
  const weiter = !abgelaufen && offerCanContinue(offer);
  const gesperrt = offerUnavailableText(offer);
  const abholtag = angebot.pickupDate || angebot.collectionDate;
  const titelId = `pc-offer-${index}-title`;
  const abgabe = offer.serviceType === "dropoff";

  const auswaehlen = () => {
    const ziel = handoffUrl(offer.handoffToken);
    if (ziel) window.location.assign(ziel);
  };

  return (
    <article className={`pc-offer${zweiterWeg ? " pc-offer--wahl" : ""}${weiter ? "" : " pc-offer--quiet"}${abgelaufen ? " pc-offer--expired" : ""}`} aria-labelledby={titelId}
      data-product-key={offer.productKey || undefined}>
      <header className="pc-offer-head">
        <div className="pc-offer-name">
          <h3 className="pc-offer-carrier" id={titelId}><AnbieterName name={carrierName} farbig /></h3>
          <p className="pc-offer-service">{service}</p>
        </div>
        {abholung.title && (
          <span className={`pc-offer-tag${abgabe ? " pc-offer-tag--dropoff" : ""}`}>
            <RaumSymbol m={abgabe ? paketshopSymbol : showsOwnPickup(offer) ? tagesabholungSymbol : abholungSymbol} s={20} />
            {abholung.title}
          </span>
        )}
      </header>

      <div className="pc-offer-ablauf">
        <span className="pc-offer-achse" aria-hidden="true" />
        <dl className="pc-offer-facts">
          <div className="pc-fact">
            <dt>{abholung.dayLabel}</dt>
            <dd>
              <span className="pc-fact-main"><Werte>{abholung.day || "—"}</Werte></span>
              {abholung.time && <span className="pc-fact-sub"><Werte>{abholung.time}</Werte></span>}
              {abholung.adjustedNote && <span className="pc-fact-sub"><Werte>{abholung.adjustedNote}</Werte></span>}
              {abholung.deadline && <span className="pc-fact-sub pc-fact-deadline"><Werte>{abholung.deadline}</Werte></span>}
            </dd>
          </div>
          <div className="pc-fact">
            <dt>{zustellung.label}</dt>
            <dd>
              <span className="pc-fact-main"><Werte>{zustellung.value}</Werte></span>
              {zustellung.time && <span className="pc-fact-sub"><Werte>{zustellung.time}</Werte></span>}
              {zustellung.note && <span className="pc-fact-sub pc-fact-note"><Werte>{zustellung.note}</Werte></span>}
            </dd>
          </div>
        </dl>
      </div>

      {zweiterWeg && (
        <div className="pc-offer-wahl">
          <HandoverChoice name={`pc-uebergabe-${index}`} own={zweiterWeg} chosen={wahl} onChange={setWahl} vatMode="net"
            ownLabel={ownChoiceText({ day: zweiterWeg.shippingDate, today: isListToday(zweiterWeg.shippingDate, { todayISO, expired: abgelaufen }) })}
            collectionLabel={collectionChoiceText({ today: offerDayIsToday(angebot, abholtag, { todayISO, expired: abgelaufen }), day: abholtag })}
            collectionPrice={collectionQuoteOf(angebot)} disabled={abgelaufen}
            prefix={angebot.priceStatus === "exact" ? "" : `${PRICE_TEXT.from} `} />
        </div>
      )}

      {hinweise.length > 0 && (
        <ul className="pc-offer-hints">
          {hinweise.map((h) => <li key={h}>{h}</li>)}
        </ul>
      )}

      <div className="pc-offer-abschluss">
        <div className="pc-offer-zeile">
          <div className="pc-offer-price">
            {preis.onRequest ? (
              <p className="pc-price-main">{PRICE_TEXT.onRequest}</p>
            ) : (
              <>
                <p className="pc-price-main"><span className="pc-price-amount">{preis.net}</span></p>
                <p className="pc-price-vat">{PRICE_TEXT.vatNote}</p>
                {preis.sameDayNote && <p className="pc-price-sameday">{preis.sameDayNote}</p>}
              </>
            )}
          </div>
          <div className="pc-offer-action">
            {abgelaufen ? (
              typeof onRefresh === "function"
                ? <button type="button" className="pc-button pc-button--secondary pc-offer-refresh" onClick={onRefresh}
                    aria-describedby={titelId}>{OFFER_REFRESH_TEXT.action}</button>
                : <p className="pc-offer-unavailable">{OFFER_REFRESH_TEXT.status}</p>
            ) : weiter ? (
              <button type="button" className="pc-button pc-button--offer pc-offer-continue" onClick={auswaehlen}
                aria-describedby={titelId}>
                Angebot auswählen
              </button>
            ) : (
              gesperrt && <p className="pc-offer-unavailable">{gesperrt}</p>
            )}
          </div>
        </div>
        {!preis.onRequest && preis.note && <p className="pc-price-note">{preis.note}</p>}
      </div>
    </article>
  );
}
