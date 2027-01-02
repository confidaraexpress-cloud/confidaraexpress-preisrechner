import { useCallback, useEffect, useRef, useState } from "react";

// Selbstladender Abschnitt einer Adminseite: `holen` liefert die Antwort, `lesen` macht daraus das Anzeigemodell (null = nicht
// verwertbar). Ein Fehler bleibt im Abschnitt und blockiert die Seite nie.
export function useAdminAbschnitt(holen, lesen, fehlerText, abhaengig = []) {
  const [stand, setStand] = useState({ laedt: true, fehler: "", daten: null });
  const aktiv = useRef(true);
  const laden = useCallback(async () => {
    setStand((s) => ({ ...s, laedt: true, fehler: "" }));
    let daten = null;
    try {
      const r = await holen();
      daten = r.ok ? lesen(await r.json()) : null;
    } catch { daten = null; }
    if (aktiv.current) setStand({ laedt: false, fehler: daten ? "" : fehlerText, daten });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, abhaengig);
  useEffect(() => {
    aktiv.current = true;
    laden();
    return () => { aktiv.current = false; };
  }, [laden]);
  const setzen = useCallback((daten) => setStand({ laedt: false, fehler: "", daten }), []);
  return { ...stand, laden, setzen };
}
