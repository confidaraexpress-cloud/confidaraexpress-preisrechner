import { useCallback, useEffect, useState } from "react";
import { compareShipmentOptions } from "../api/shipmentPlansApi";
import { readShipmentComparison } from "../utils/shipmentPlanView.mjs";

// Der Paketvergleich zu einer fertigen Angebotsberechnung (Betreiberauftrag 2026-12-27).
//
// Er läuft NACH den Angeboten und unabhängig von ihnen: Scheitert er, bleibt die Tarifliste, wie sie ist. Gefragt wird
// je Berechnung und Frist genau einmal — nie beim Tippen, ohne Wiederholung. Eine Antwort zu einer überholten
// Berechnung wird verworfen (Abbruch im Aufräumen). Ein Server ohne diesen Weg (404) heißt: nichts anzeigen.
const LEER = Object.freeze({ status: "idle", comparison: null, reason: null });

export function useShipmentComparison({ ceShipmentId, enabled, deliverBy }) {
  const [stand, setStand] = useState(LEER);
  const [versuch, setVersuch] = useState(0);
  const aktiv = enabled === true && Number.isSafeInteger(ceShipmentId) && ceShipmentId > 0;

  useEffect(() => {
    if (!aktiv) { setStand(LEER); return undefined; }
    const abbruch = new AbortController();
    setStand({ status: "loading", comparison: null, reason: null });
    (async () => {
      try {
        const r = await compareShipmentOptions({ ceShipmentId, ...(deliverBy ? { deliverBy } : {}) }, { signal: abbruch.signal });
        let body = null;
        try { body = await r.json(); } catch { body = null; }
        if (abbruch.signal.aborted) return;
        if (r.status === 404) { setStand(LEER); return; }
        const comparison = r.ok ? readShipmentComparison(body) : null;
        if (comparison) setStand({ status: "ready", comparison, reason: null });
        else setStand({ status: "none", comparison: null, reason: r.ok && body && body.available === false ? body.reason : "quotes_failed" });
      } catch {
        if (!abbruch.signal.aborted) setStand({ status: "none", comparison: null, reason: "quotes_failed" });
      }
    })();
    return () => abbruch.abort();
  }, [aktiv, ceShipmentId, deliverBy, versuch]);

  const retry = useCallback(() => setVersuch((n) => n + 1), []);
  return { ...stand, retry };
}
