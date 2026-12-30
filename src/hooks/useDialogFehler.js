import { useEffect, useRef } from "react";

// Rückmeldung in Dialogen mit Eingaben. Nach einem abgelehnten Versuch steht der Fokus auf dem ersten fehlerhaften Feld,
// ohne Feldbezug auf der Meldung. Der Browser holt das Ziel dabei ins Bild: Bei niedriger Fensterhöhe oder starker
// Vergrößerung läge die Meldung sonst außerhalb, und es sähe aus, als sei nichts geschehen.
//
//   felder   [[Feldname, Element-ID], …] in der Reihenfolge des Dialogs — außerhalb der Komponente festgelegt
//   errors   { Feldname: Fehlertext }
//   meldung  Fehlertext ohne Feldbezug; sein Element trägt `ref={meldungRef}` und `tabIndex={-1}`
//
// `zeigeFehler()` unmittelbar vor dem Setzen der Fehler aufrufen. Beim Korrigieren einer Angabe wandert der Fokus nicht.
export function useDialogFehler(felder, errors, meldung) {
  const offen = useRef(false);
  const meldungRef = useRef(null);
  useEffect(() => {
    if (!offen.current) return;
    offen.current = false; // gilt nur für diesen Versuch, sonst spränge der Fokus später beim Tippen
    const feld = felder.filter(([name]) => errors[name]).map(([, id]) => document.getElementById(id)).find(Boolean);
    (feld || (meldung ? meldungRef.current : null))?.focus();
  }, [felder, errors, meldung]);
  return { meldungRef, zeigeFehler: () => { offen.current = true; } };
}
