import React from "react";
import { OWN_PICKUP_TEXT as T } from "../../utils/ownPickupView.mjs";

// Die EINE Bestätigung der eigenen UPS-Tagesabholung, direkt vor der Buchung (Betreiberauftrag 2026-12-28).
//
// Nie vorausgewählt. Wortlaut und Fassung kommen vom Server und gehen mit der Buchung zurück; ohne sie gibt es keine
// Bestätigung und keine Buchung. Bewusst neben, nicht in den Vertragsbestätigungen (TermsModule) — es ist keine Rechtsfassung.
// `status === undefined`: der Stand wird gerade gelesen.
export function OwnPickupConfirmation({ status, checked, onChange, error = "", onRetry, disabled = false }) {
  if (status === undefined) {
    return <p className="own-pickup-hinweis" id="own-pickup-confirmation" role="status"><span className="spinner spinner-dark" /> {T.checking}</p>;
  }
  if (!status || !status.selected || !status.confirmation) {
    return (
      <div className="own-pickup-bestaetigung" id="own-pickup-confirmation">
        <p className="own-pickup-zeile" role="status">{(status && status.message) || T.loadError}</p>
        <button type="button" className="btn btn-outline btn-sm" id="own-pickup-erneut" onClick={onRetry} disabled={disabled}>{T.retry}</button>
        {error && <p className="field-error" id="own-pickup-fehlt" role="alert">{error}</p>}
      </div>
    );
  }
  const { text, hint } = status.confirmation;
  return (
    <div className="own-pickup-bestaetigung" id="own-pickup-confirmation">
      {status.confirmed ? <p className="own-pickup-zeile">{T.confirmed}</p> : (
        <label className="booking-agb-label" htmlFor="own-pickup-bestaetigung">
          <input type="checkbox" className="own-pickup-haken" id="own-pickup-bestaetigung" checked={checked} disabled={disabled}
            onChange={(e) => onChange(e.target.checked)} aria-invalid={error ? "true" : undefined}
            aria-describedby={`own-pickup-hinweis${error ? " own-pickup-fehlt" : ""}`} />
          <span className="booking-agb-text">{text}</span>
        </label>
      )}
      <p className="own-pickup-hinweis" id="own-pickup-hinweis">{hint}</p>
      {error && <p className="field-error" id="own-pickup-fehlt" role="alert">{error}</p>}
    </div>
  );
}
