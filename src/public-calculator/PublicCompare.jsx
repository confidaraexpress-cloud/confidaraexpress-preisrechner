import React, { useEffect, useMemo, useState } from "react";
import { requestPublicComparison } from "../api/publicCalculatorApi.js";
import { handoffUrl } from "../utils/publicCalculatorView.mjs";
import { PUBLIC_COMPARE_TEXT as T, anbieterImLabel, readPublicComparison } from "../utils/publicCompareView.mjs";
import { AnbieterName } from "../components/ui/AnbieterName.jsx";
import { OFFER_REFRESH_TEXT } from "../utils/offerRefresh.mjs";
import { useOfferRefresh } from "../hooks/useOfferRefresh";

// Anbieter und Leistung stehen in einem Text des Servers; farbig wird nur der Name des Versanddienstleisters.
function Leistung({ label }) {
  const { name, rest } = anbieterImLabel(label);
  return <>{name && <AnbieterName name={name} farbig />}{rest}</>;
}

// Stabile leere Liste für useOfferRefresh (wie in PublicResults.jsx).
const OHNE_FRIST = [];

// ── Gemeinsam oder einzeln (öffentlicher Preisrechner, 2026-12-27) ───────────
// Eine Zusatzfläche über den Karten: Sie fragt genau einmal je Berechnung nach und blockiert die Angebote nie. Ohne
// Vergleich (Limit, Ausfall, nichts Vergleichbares) verschwindet sie ohne Meldung. Gebucht wird hier nichts.
export function PublicCompare({ token, quotedAt = null, receivedAtMs = null, onRefresh = null }) {
  const [stand, setStand] = useState({ status: "loading", vergleich: null });
  useEffect(() => {
    const abbruch = new AbortController();
    setStand({ status: "loading", vergleich: null });
    (async () => {
      let vergleich = null;
      try {
        const r = await requestPublicComparison(token, { signal: abbruch.signal });
        vergleich = r.ok ? readPublicComparison(await r.json()) : null;
      } catch { vergleich = null; }
      if (!abbruch.signal.aborted) setStand({ status: vergleich ? "ready" : "none", vergleich });
    })();
    return () => abbruch.abort();
  }, [token]);

  // Dieselbe Uhr wie die Karten. Nach der Frist bleibt der Vergleich lesbar, ist aber nicht mehr wählbar.
  const v = stand.vergleich;
  const befristet = useMemo(() => (v && v.refreshRequiredAt ? [v] : OHNE_FRIST), [v]);
  const abgelaufen = useOfferRefresh(befristet, { quotedAt, receivedAtMs }).anyExpired;

  if (stand.status === "none") return null;
  const ziel = v ? handoffUrl(v.handoffToken) : null;
  const daily = v ? v.daily : null;
  // Reguläre Abholung und Daily Pickup stehen getrennt: Jede Gruppe hat ihren eigenen Tag (2026-12-29).
  const mitDaily = daily || v;
  const eigene = mitDaily ? [["jointOwnPickup", mitDaily.jointOwnPickup], ["separateOwnPickup", mitDaily.separateOwnPickup]].filter(([, o]) => o) : [];
  const einzeln = mitDaily ? mitDaily.separateOwnPickup : null;
  const zielEigen = einzeln ? handoffUrl(einzeln.handoffToken) : null;
  // Eine bleibende Hülle: Beim Wechsel von „wird verglichen“ zum Ergebnis behält der Bereich seine Oberkante.
  return (
    <div>
      <p className="pc-sr-only" aria-live="polite" id="pc-compare-status">{!v ? "" : v.joint ? T.announced : T.announcedSeparate}</p>
      {!v ? <p className="pc-compare-laden" id="pc-compare-loading">{T.loading}</p> : (
        <section className="pc-compare" id="pc-compare" aria-labelledby="pc-compare-title">
          <h3 className="pc-compare-title" id="pc-compare-title">{v.joint ? T.title : T.titleSeparate}</h3>
          <p className="pc-compare-leistung"><Leistung label={v.label} />, {v.handover}</p>
          <ul className="pc-compare-liste">
            {[["joint", v.joint], ["separate", v.separate]].filter(([, o]) => o).map(([art, o]) => (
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
          <p className="pc-compare-unterschied" id="pc-compare-difference">{v.joint ? v.difference : T.noJoint}</p>
          {eigene.length > 0 && (
            <div className="pc-compare-daily" id="pc-compare-daily">
              <p className="pc-compare-name" id="pc-compare-daily-titel">Mit Daily Pickup, {eigene[0][1].handover}</p>
              {daily && <p className="pc-compare-leistung"><Leistung label={daily.label} /></p>}
              <ul className="pc-compare-liste" aria-labelledby="pc-compare-daily-titel">
                {eigene.map(([art, o]) => (
                  <li className="pc-compare-weg" key={art} id={`pc-compare-${art}`}>
                    <h4 className="pc-compare-name">{T[art]}</h4>
                    <p className="pc-compare-anzahl">{o.count}</p>
                    <p className="pc-compare-preis"><span className="pc-compare-betrag">{o.price}</span> netto</p>
                    <p className="pc-compare-termin">{o.delivery}</p>
                    {o.difference && <p className="pc-compare-termin" data-own-difference>{o.difference}</p>}
                    {art === "jointOwnPickup" && <p className="pc-compare-termin">{T.jointOwnPickupHint}</p>}
                    {art === "separateOwnPickup" && !o.exact && <p className="pc-compare-termin">{T.estimate}</p>}
                  </li>
                ))}
              </ul>
              {daily && <p className="pc-compare-termin" id="pc-compare-own-regular">{daily.regular}</p>}
              <p className="pc-compare-termin">{T.ownPickupHint}{eigene[0][1].note ? ` ${eigene[0][1].note}` : ""}</p>
            </div>
          )}
          {v.joint && <p className="pc-compare-umfang">{T.scope}</p>}
          {abgelaufen && (
            <div className="pc-notice pc-notice--info" role="status" id="pc-compare-expired">
              <p className="pc-notice-title">{T.expired}</p>
              {typeof onRefresh === "function" && <button type="button" className="pc-button pc-button--secondary" id="pc-compare-refresh" onClick={onRefresh}>{OFFER_REFRESH_TEXT.action}</button>}
            </div>
          )}
          {!abgelaufen && (ziel || zielEigen) && (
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
