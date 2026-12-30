import React from "react";
import { money, betragBekannt, PREIS_OFFEN } from "../../utils/formatters";
import { vatDisplay, vatSuffixText } from "../../utils/vatDisplayView.mjs";
import { HANDOVER_CHOICE_TEXT as T, COLLECTION, OWN_DAILY_PICKUP, ownPickupSavingText } from "../../utils/ownPickupOffer.mjs";

// Zwei Übergabewege an einem Tarif, jeder mit seinem Gesamtpreis (Betreiberauftrag 2026-12-28) — EINE Darstellung für
// Angebotskarte und öffentlichen Rechner.
//
// REINE DARSTELLUNG: Beide Beträge und der Unterschied kommen vom Server, die Wahl hält der Aufrufer. Vorausgewählt ist
// immer die gewöhnliche Abholung; ein günstigerer Weg wählt sich nie von selbst. Der Klick wählt die Karte nicht aus.
// Beide Namen tragen ihren Tag (`collectionLabel`, `ownLabel`); die Tage können sich unterscheiden (2026-12-29).
// `prefix`: „ab “ im öffentlichen Rechner, wo Preise ohne vollständige Sendungsangaben stehen.
export function HandoverChoice({ name, own, ownLabel, collectionLabel, collectionPrice, chosen, onChange, vatMode, disabled = false, prefix = "" }) {
  if (!own) return null;
  if (!own.available) {
    return (
      <p className="uebergabe-wahl uebergabe-wahl--nicht-heute" data-own-pickup-offer="unavailable">
        <strong>{T.own}:</strong> {own.message}
      </p>
    );
  }
  const preis = (p) => vatDisplay({ net: p.netPrice, gross: p.finalPrice }, vatMode).primary;
  const wege = [
    { wert: COLLECTION, label: collectionLabel, betrag: collectionPrice ? preis(collectionPrice) : null },
    { wert: OWN_DAILY_PICKUP, label: ownLabel, betrag: preis(own), hinweis: T.ownHint, hinweisTag: own.note, vorteil: ownPickupSavingText(own, vatMode) },
  ];
  return (
    <fieldset className="uebergabe-wahl" disabled={disabled} data-own-pickup-offer="available" onClick={(e) => e.stopPropagation()}>
      <legend className="uebergabe-titel">{T.title} <span className="uebergabe-steuer">({vatSuffixText(preis(own).isGross)})</span></legend>
      {wege.map((w) => (
        <label key={w.wert} className="uebergabe-weg">
          <input type="radio" name={name} value={w.wert} checked={(chosen === OWN_DAILY_PICKUP ? OWN_DAILY_PICKUP : COLLECTION) === w.wert}
            onChange={() => onChange(w.wert)} />
          <span className="uebergabe-name">{w.label}</span>
          <span className="uebergabe-preis">{betragBekannt(w.betrag?.amount) ? `${prefix}${money(w.betrag.amount)}` : PREIS_OFFEN}</span>
          {(w.hinweis || w.vorteil) && (
            <span className="uebergabe-zusatz">
              {w.hinweis}{w.vorteil && <> <strong className="uebergabe-vorteil">{w.vorteil}</strong></>}
            </span>
          )}
          {w.hinweisTag && <span className="uebergabe-zusatz">{w.hinweisTag}</span>}
        </label>
      ))}
    </fieldset>
  );
}
