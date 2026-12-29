import React from "react";
import { COLLECTION, OWN_DAILY_PICKUP, collectionChoiceText, ownChoiceText } from "../../utils/ownPickupOffer.mjs";
import { OWN_PICKUP_TEXT as T, ownPickupDayText, ownPickupDeadlineText } from "../../utils/ownPickupView.mjs";

// Übergabe an UPS — EINE Darstellung für Buchungsseite und Versandauswahl (Betreiberauftrag 2026-12-28).
//
// REINE DARSTELLUNG: `status` kommt geprüft aus readOwnPickupStatus, geändert wird beim Aufrufer und sofort. `chosen` ist
// die geltende Übergabe; `null` heißt: Der gewünschte Weg ließ sich nicht übernehmen, der Kunde wählt selbst neu. Bestätigt
// wird hier nichts — das geschieht einmal, zusammen mit der Buchung (OwnPickupConfirmation).
export function OwnPickupPanel({ status, chosen, collectionText, collectionDay = null, busy = false, error = "", onSelect, onDeselect, onRetry = null }) {
  const fehler = error && <p className="field-error" role="alert">{error}</p>;
  const prueft = busy && <p className="own-pickup-hinweis" role="status"><span className="spinner spinner-dark" /> {T.checking}</p>;

  if (!status.available) {
    return (
      <div className="own-pickup own-pickup--gesperrt" data-own-pickup="unavailable">
        <p className="own-pickup-zeile" role={chosen === null ? "alert" : undefined}><strong>{T.ownChoice}:</strong> {status.message}</p>
        {fehler}
        {(status.bound || chosen === null) && (
          <div className="own-pickup-aktionen">
            <button type="button" className="btn btn-outline btn-sm" id="own-pickup-aendern" onClick={onDeselect} disabled={busy}>{T.change}</button>
            {onRetry && <button type="button" className="btn btn-outline btn-sm" id="own-pickup-erneut" onClick={onRetry} disabled={busy}>{T.retry}</button>}
          </div>
        )}
        {prueft}
      </div>
    );
  }

  // Während einer Änderung bleiben die Felder fokussierbar; eine zweite Wahl löst nichts aus.
  const waehle = (weg) => { if (!busy) (weg === OWN_DAILY_PICKUP ? onSelect : onDeselect)(); };
  const wege = [
    { wert: COLLECTION, id: "own-pickup-regulaer", name: collectionChoiceText({ day: collectionDay }), hinweis: collectionText || T.collectionHint },
    { wert: OWN_DAILY_PICKUP, id: "own-pickup-eigene", name: ownChoiceText({ day: status.shippingDate, today: status.today }), hinweis: `${T.ownHint} ${T.notSmart}` },
  ];
  return (
    <fieldset className="own-pickup" data-own-pickup={status.selected ? "selected" : "available"} aria-busy={busy ? "true" : undefined}>
      <legend className="own-pickup-titel">{T.title}</legend>
      {wege.map((w) => (
        <label key={w.wert} className="own-pickup-wahl" htmlFor={w.id}>
          <input type="radio" id={w.id} name="own-pickup-uebergabe" checked={chosen === w.wert} onChange={() => waehle(w.wert)} />
          <span><span className="own-pickup-wahl-name">{w.name}</span><span className="own-pickup-hinweis">{w.hinweis}</span></span>
        </label>
      ))}
      {status.selected && (
        <div className="own-pickup-bestaetigung">
          <p className="own-pickup-zeile"><strong>{ownPickupDayText(status.shippingDate, status.today)}.</strong> {T.noCollection} {ownPickupDeadlineText(status)}</p>
          <p className="own-pickup-zeile">Absenderadresse: {status.address.join(", ")}</p>
          {status.note && <p className="own-pickup-hinweis">{status.note}</p>}
          <p className="own-pickup-hinweis">{T.notTaken}</p>
        </div>
      )}
      {prueft}
      {fehler}
    </fieldset>
  );
}
