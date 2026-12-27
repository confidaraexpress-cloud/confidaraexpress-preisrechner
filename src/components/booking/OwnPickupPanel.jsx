import React, { useEffect, useId, useState } from "react";
import { OWN_PICKUP_TEXT as T, ownPickupDayText, ownPickupDeadlineText } from "../../utils/ownPickupView.mjs";

// Übergabe an die eigene UPS-Tagesabholung — EINE Darstellung für Buchungsseite und Versandauswahl.
//
// REINE DARSTELLUNG: `status` kommt geprüft aus readOwnPickupStatus, gespeichert wird beim Aufrufer. Die beiden
// Bestätigungen leben nur hier und nur bis zum Absenden; der Server verlangt und prüft sie erneut.
export function OwnPickupPanel({ status, collectionText, busy = false, error = "", onSelect, onDeselect, onPendingChange = null }) {
  const id = useId();
  const [eigene, setEigene] = useState(status.selected);
  const [heute, setHeute] = useState(false);
  const [steht, setSteht] = useState(false);
  const [fehlt, setFehlt] = useState(false);
  // Gewählt, aber noch nicht übernommen: Die Seite darf so nicht weitergehen — sonst würde doch eine Abholung beauftragt.
  const offen = eigene && status.available && !status.selected;
  useEffect(() => {
    if (!onPendingChange) return undefined;
    onPendingChange(offen);
    return () => onPendingChange(false);
  }, [offen, onPendingChange]);

  if (!status.available) {
    return (
      <div className="own-pickup own-pickup--gesperrt" data-own-pickup="unavailable">
        <p className="own-pickup-zeile"><strong>{T.own}:</strong> {status.message}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        {status.bound && (
          <button type="button" className="btn btn-outline btn-sm" id="own-pickup-aendern" onClick={onDeselect} disabled={busy}>
            {busy ? <><span className="spinner spinner-dark" /> Wird geändert …</> : T.change}
          </button>
        )}
      </div>
    );
  }

  if (status.selected) {
    return (
      <div className="own-pickup own-pickup--gewaehlt" data-own-pickup="selected">
        <p className="own-pickup-titel">{T.own}</p>
        <p className="own-pickup-zeile"><strong>{ownPickupDayText(status.shippingDate)}</strong></p>
        <p className="own-pickup-zeile"><strong>{T.noCollection}</strong></p>
        <p className="own-pickup-zeile">Übergabe an: {status.address.join(", ")}</p>
        <p className="own-pickup-hinweis">{T.notTaken}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <button type="button" className="btn btn-outline btn-sm" id="own-pickup-aendern" onClick={onDeselect} disabled={busy}>
          {busy ? <><span className="spinner spinner-dark" /> Wird geändert …</> : T.change}
        </button>
      </div>
    );
  }

  const uebernehmen = () => {
    if (!heute || !steht) {
      setFehlt(true);
      document.getElementById(heute ? `${id}-steht` : `${id}-heute`)?.focus();
      return;
    }
    setFehlt(false);
    onSelect({ confirmedPickupToday: true, confirmedHandoverPending: true });
  };

  return (
    <fieldset className="own-pickup" data-own-pickup="available" disabled={busy}>
      <legend className="own-pickup-titel">{T.title}</legend>
      <label className="own-pickup-wahl" htmlFor={`${id}-abholung`}>
        <input type="radio" id={`${id}-abholung`} name={`${id}-uebergabe`} checked={!eigene} onChange={() => { setEigene(false); setFehlt(false); }} />
        <span><span className="own-pickup-wahl-name">{T.collection}</span>
          <span className="own-pickup-hinweis">{collectionText || T.collectionHint}</span></span>
      </label>
      <label className="own-pickup-wahl" htmlFor={`${id}-eigene`}>
        <input type="radio" id={`${id}-eigene`} name={`${id}-uebergabe`} checked={eigene} onChange={() => setEigene(true)} />
        <span><span className="own-pickup-wahl-name">{T.own}</span>
          <span className="own-pickup-hinweis">{T.ownHint} {T.notSmart}</span></span>
      </label>
      {eigene && (
        <div className="own-pickup-bestaetigung">
          <p className="own-pickup-zeile">Ihre Abholadresse: <strong>{status.address.join(", ")}</strong></p>
          <p className="own-pickup-zeile"><strong>{ownPickupDayText(status.shippingDate)}.</strong> {T.noCollection} {ownPickupDeadlineText(status)}</p>
          <label className="booking-agb-label" htmlFor={`${id}-heute`}>
            <input type="checkbox" className="booking-agb-checkbox" id={`${id}-heute`} checked={heute} onChange={(e) => setHeute(e.target.checked)}
              aria-describedby={fehlt ? `${id}-fehlt` : undefined} aria-invalid={fehlt && !heute ? "true" : undefined} />
            <span className="booking-agb-text">{T.confirmToday}</span>
          </label>
          <label className="booking-agb-label" htmlFor={`${id}-steht`}>
            <input type="checkbox" className="booking-agb-checkbox" id={`${id}-steht`} checked={steht} onChange={(e) => setSteht(e.target.checked)}
              aria-describedby={fehlt ? `${id}-fehlt` : undefined} aria-invalid={fehlt && !steht ? "true" : undefined} />
            <span className="booking-agb-text">{T.confirmPending}</span>
          </label>
          {fehlt && (!heute || !steht) && <p className="field-error" id={`${id}-fehlt`} role="alert">{T.confirmBoth}</p>}
          <p className="own-pickup-hinweis">{T.notTaken}</p>
          <button type="button" className="btn btn-primary btn-sm" id="own-pickup-uebernehmen" onClick={uebernehmen}>
            {busy ? <><span className="spinner" /> Preis wird geprüft …</> : T.apply}
          </button>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </fieldset>
  );
}
