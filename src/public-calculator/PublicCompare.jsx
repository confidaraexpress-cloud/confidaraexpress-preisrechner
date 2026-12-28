import React, { useEffect, useState } from "react";
import { requestPublicComparison } from "../api/publicCalculatorApi.js";
import { handoffUrl } from "../utils/publicCalculatorView.mjs";
import { PUBLIC_COMPARE_TEXT as T, readPublicComparison } from "../utils/publicCompareView.mjs";

// ── Gemeinsam oder einzeln (öffentlicher Preisrechner, 2026-12-27) ───────────
// Eine Zusatzfläche über den Karten: Sie fragt genau einmal je Berechnung nach und blockiert die Angebote nie. Ohne
// Vergleich (Limit, Ausfall, nichts Vergleichbares) verschwindet sie ohne Meldung. Gebucht wird hier nichts.
export function PublicCompare({ token }) {
  const [stand, setStand] = useState({ status: "loading", paar: null });
  useEffect(() => {
    const abbruch = new AbortController();
    setStand({ status: "loading", paar: null });
    (async () => {
      let paare = null;
      try {
        const r = await requestPublicComparison(token, { signal: abbruch.signal });
        paare = r.ok ? readPublicComparison(await r.json()) : null;
      } catch { paare = null; }
      if (!abbruch.signal.aborted) setStand({ status: paare ? "ready" : "none", paar: paare ? paare[0] : null });
    })();
    return () => abbruch.abort();
  }, [token]);

  if (stand.status === "none") return null;
  const v = stand.paar;
  const ziel = v ? handoffUrl(v.handoffToken) : null;
  const eigen = v ? v.separateOwnPickup : null;
  const zielEigen = eigen ? handoffUrl(eigen.handoffToken) : null;
  // Eine bleibende Hülle: Beim Wechsel von „wird verglichen“ zum Ergebnis behält der Bereich seine Oberkante.
  return (
    <div>
      <p className="pc-sr-only" aria-live="polite" id="pc-compare-status">{v ? T.announced : ""}</p>
      {!v ? <p className="pc-compare-laden" id="pc-compare-loading">{T.loading}</p> : (
        <section className="pc-compare" id="pc-compare" aria-labelledby="pc-compare-title">
          <h3 className="pc-compare-title" id="pc-compare-title">{T.title}</h3>
          <p className="pc-compare-leistung">{v.label}, {v.handover}</p>
          <ul className="pc-compare-liste">
            {[["joint", v.joint], ["separate", v.separate]].map(([art, o]) => (
              <li className="pc-compare-weg" key={art} id={`pc-compare-${art}`}>
                <h4 className="pc-compare-name">{T[art]}</h4>
                <p className="pc-compare-anzahl">{o.count}</p>
                <p className="pc-compare-preis"><span className="pc-compare-betrag">{o.price}</span> netto</p>
                <p className="pc-compare-termin">{o.delivery}</p>
                {o.surcharge && <p className="pc-compare-termin">{o.surcharge}</p>}
                {art === "separate" && !o.exact && <p className="pc-compare-termin">{T.estimate}</p>}
              </li>
            ))}
          </ul>
          <p className="pc-compare-unterschied" id="pc-compare-difference">{v.difference}</p>
          {eigen && (
            <div className="pc-compare-weg pc-compare-weg--eigen" id="pc-compare-separateOwnPickup">
              <h4 className="pc-compare-name">{T.separateOwnPickup}</h4>
              <p className="pc-compare-anzahl">{eigen.count}, {eigen.handover}</p>
              <p className="pc-compare-preis"><span className="pc-compare-betrag">{eigen.price}</span> netto</p>
              {eigen.difference && <p className="pc-compare-termin" id="pc-compare-own-difference">{eigen.difference}</p>}
              <p className="pc-compare-termin">{T.ownPickupHint}</p>
            </div>
          )}
          <p className="pc-compare-umfang">{T.scope}</p>
          {(ziel || zielEigen) && (
            <div className="pc-compare-aktionen">
              {ziel && <button type="button" className="pc-button pc-button--secondary" id="pc-compare-weiter" onClick={() => window.location.assign(ziel)}>{T.action}</button>}
              {zielEigen && <button type="button" className="pc-button pc-button--secondary" id="pc-compare-weiter-daily" onClick={() => window.location.assign(zielEigen)}>{T.ownPickupAction}</button>}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
