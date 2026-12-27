import { useCallback, useEffect, useState } from "react";
import { compareShipmentOptions } from "../api/shipmentPlansApi";
import { readShipmentComparison } from "../utils/shipmentPlanView.mjs";

// Der Paketvergleich zu einer fertigen Angebotsberechnung (Betreiberauftrag 2026-12-27).
//
// Er läuft NACH den Angeboten und unabhängig von ihnen: Scheitert er, bleibt die Tarifliste, wie sie ist. Gefragt wird
// je Berechnung und Frist genau einmal — nie beim Tippen, ohne Wiederholung. Eine Antwort zu einer überholten
// Berechnung wird verworfen (Abbruch im Aufräumen). Ein Server ohne diesen Weg (404) heißt: nichts anzeigen.
//
// „Lädt“ gilt schon im selben Bild wie die neuen Angebote: Käme die Fläche erst danach dazu, hielte der Browser die Liste
// fest (Scroll Anchoring) und schöbe den Vergleich nach oben aus dem Fenster. Aus demselben Grund behält das Modul das
// letzte Ergebnis im Arbeitsspeicher — nach „Zurück“ aus der Buchung hat die Seite sofort ihre alte Höhe, die gemerkte
// Position stimmt, und es wird nicht noch einmal gefragt. Der Schlüssel ist die Sendungskennung des Servers; sie gehört zu
// genau einem Konto. In den Browser-Speicher geht nichts.
const LEER = Object.freeze({ status: "idle", comparison: null, reason: null });
const LAEDT = Object.freeze({ status: "loading", comparison: null, reason: null });
let letzter = null;
// Ohne neue Anfrage gilt weiter: ein noch nicht abgelaufener Vergleich oder „dieser Server kennt den Weg nicht“.
// Ein vorübergehender Grund (Pause, Ausfall) wird beim nächsten Öffnen neu gefragt; bis zur Antwort steht er da wie zuvor,
// sonst hätte die Seite nach „Zurück“ eine andere Höhe als beim Verlassen.
const gilt = (l) => !!l && (l.stand.status === "idle" || (l.stand.status === "ready" && Date.parse(l.stand.comparison.expiresAt || "") > Date.now()));
const zeigbar = (l) => gilt(l) || (!!l && l.stand.status === "none");

export function useShipmentComparison({ ceShipmentId, enabled, deliverBy }) {
  const aktiv = enabled === true && Number.isSafeInteger(ceShipmentId) && ceShipmentId > 0;
  const schluessel = aktiv ? `${ceShipmentId}|${deliverBy || ""}` : null;
  const [fertig, setFertig] = useState(() => (zeigbar(letzter) ? letzter : null));
  const [versuch, setVersuch] = useState(0);

  useEffect(() => {
    if (schluessel === null) return undefined;
    if (gilt(letzter) && letzter.schluessel === schluessel) { setFertig(letzter); return undefined; }
    const abbruch = new AbortController();
    const melde = (stand) => {
      if (abbruch.signal.aborted) return;
      letzter = { schluessel, stand };
      setFertig(letzter);
    };
    (async () => {
      try {
        const r = await compareShipmentOptions({ ceShipmentId, ...(deliverBy ? { deliverBy } : {}) }, { signal: abbruch.signal });
        let body = null;
        try { body = await r.json(); } catch { body = null; }
        if (r.status === 404) { melde(LEER); return; }
        const comparison = r.ok ? readShipmentComparison(body) : null;
        if (comparison) melde({ status: "ready", comparison, reason: null });
        else melde({ status: "none", comparison: null, reason: r.ok && body && body.available === false ? body.reason : "quotes_failed" });
      } catch { melde({ status: "none", comparison: null, reason: "quotes_failed" }); }
    })();
    return () => abbruch.abort();
  }, [schluessel, ceShipmentId, deliverBy, versuch]);

  const retry = useCallback(() => { letzter = null; setFertig(null); setVersuch((n) => n + 1); }, []);
  const stand = schluessel === null ? LEER : fertig && fertig.schluessel === schluessel ? fertig.stand : LAEDT;
  return { ...stand, retry };
}
