import React, { useCallback, useEffect, useRef } from "react";
import { DateCalendar } from "../components/common/DateCalendar.jsx";
import { addDaysToISO } from "../utils/businessDate.mjs";
import { shippingDateLabel } from "../utils/publicCalculatorView.mjs";

// ── Versanddatum im öffentlichen Preisrechner (Betreiberentscheidung 2026-12-29) ─────────────
// Dieselbe Bedienung wie im Kundenbereich (ShipmentFilterBar): Auslöser mit dem gewählten Tag, darunter Schnellwahl
// und Kalender (components/common/DateCalendar.jsx). „Heute“ ist der Berliner Geschäftstag und kommt vom Aufrufer.
// Kein Höchstdatum und keine Sperre für Wochenenden: Das Datum ist der früheste Versandtag, den nächsten Abholtag
// bestimmt der Server je Angebot, und die Karte nennt ihn.
// Der Kalender klappt im Fluss auf — die Rechnerkarte beschneidet alles, was über ihren Rand ragt. Aus demselben
// Grund schließt ihn kein Klick daneben: Der Absendeknopf darunter spränge unter dem Finger weg.

const SCHNELLWAHL = Object.freeze([["Heute", 0], ["Morgen", 1], ["Übermorgen", 2]]);

export function VersanddatumFeld({ id, value, today, offen, onOffen, onSelect, error }) {
  const ausloeser = useRef(null);
  const panel = useRef(null);

  // Der aufgeklappte Kalender kommt in den Blick, auch wenn das Feld am unteren Bildrand steht.
  useEffect(() => {
    if (offen && panel.current) panel.current.scrollIntoView({ block: "nearest" });
  }, [offen]);

  const schliesse = useCallback(() => {
    const fokusImPanel = panel.current && panel.current.contains(document.activeElement);
    onOffen(false);
    if (fokusImPanel && ausloeser.current) ausloeser.current.focus();
  }, [onOffen]);

  const waehle = (iso) => {
    onSelect(iso);
    schliesse();
  };

  return (
    <div className="field pc-date">
      <label className="field-label" id={`${id}-label`} htmlFor={id}>Versanddatum</label>
      <button
        type="button"
        ref={ausloeser}
        id={id}
        className={`field-input pc-date-trigger${error ? " field-input-error" : ""}`}
        data-field="shippingDate"
        aria-labelledby={`${id}-label ${id}`}
        aria-expanded={offen}
        aria-describedby={error ? `${id}-err` : undefined}
        onClick={() => onOffen(!offen)}
      >
        {shippingDateLabel(value, today)}
      </button>
      {error && <span className="field-error" id={`${id}-err`}>{error}</span>}
      {offen && (
        <div className="pc-date-panel" id={`${id}-panel`} ref={panel}>
          <div className="date-quick-options" role="group" aria-label="Schnellwahl">
            {SCHNELLWAHL.map(([name, tage]) => {
              const iso = addDaysToISO(today, tage);
              return (
                <button key={name} type="button" className={`date-quick-btn${iso === value ? " active" : ""}`}
                  aria-pressed={iso === value} onClick={() => waehle(iso)}>{name}</button>
              );
            })}
          </div>
          <DateCalendar value={value} today={today} minDate={today} onSelect={waehle} onClose={schliesse} />
        </div>
      )}
    </div>
  );
}
