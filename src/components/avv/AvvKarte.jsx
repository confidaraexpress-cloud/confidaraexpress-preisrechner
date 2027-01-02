import React, { useCallback, useEffect, useRef, useState } from "react";
import { SettingsSection } from "../dashboard/ProfileCardHead";
import { ErrorState } from "../ui/StateView";
import { avvOeffnen, getAvvStand } from "../../api/avvApi";
import { AvvPdfKnopf } from "./AvvPdfKnopf";
import { AVV_TEXTE as T, avvAbschlussText, avvFruehere, avvKarteSichtbar, normalizeAvvStand } from "../../utils/avvView.mjs";

/* ── Konto: Vereinbarung zur Auftragsverarbeitung ────────────────────────────
   Die bestätigte Fassung mit Zeitpunkt und PDF, eine angebotene Fassung zum Bestätigen und der Verlauf. Solange es nichts
   anzubieten und nichts nachzuweisen gibt, erscheint keine Karte. */
export function AvvKarte() {
  const [stand, setStand] = useState(null);
  const [fehler, setFehler] = useState(false);
  const [nichtGeoeffnet, setNichtGeoeffnet] = useState(false);
  const aktiv = useRef(true);

  const laden = useCallback(async () => {
    setFehler(false);
    try {
      const r = await getAvvStand();
      // Ein Server ohne diesen Weg (404) kennt keine Vereinbarung.
      const d = r.ok ? normalizeAvvStand(await r.json()) : null;
      if (!aktiv.current) return;
      setStand(d);
      setFehler(r.status >= 500);
    } catch {
      if (aktiv.current) setFehler(true);
    }
  }, []);
  useEffect(() => {
    aktiv.current = true;
    laden();
    return () => { aktiv.current = false; };
  }, [laden]);

  const ansehen = async () => {
    setNichtGeoeffnet(false);
    const ergebnis = await avvOeffnen();
    if (ergebnis) await laden();
    else if (ergebnis === null && aktiv.current) setNichtGeoeffnet(true);
  };

  if (fehler && !stand) {
    return (
      <SettingsSection title={T.karte} subtitle={T.karteText}>
        <ErrorState title={T.kartenFehler}
          action={<button type="button" className="btn btn-outline btn-sm" onClick={laden}>Erneut versuchen</button>} />
      </SettingsSection>
    );
  }
  if (!avvKarteSichtbar(stand)) return null;
  const { offered, inForce } = stand;
  const fruehere = avvFruehere(stand);
  return (
    <SettingsSection title={T.karte} subtitle={T.karteText} id="konto-auftragsverarbeitung">
      <div className="profile-section-body avv-karte">
        {offered && (
          <div className="kon-block" data-avv="angebot">
            <div className="kon-kopf">
              <h3 className="kon-titel">{inForce ? T.neueFassung : T.titel}</h3>
              <span className="badge badge-yellow">{offered.test ? T.test : T.offen}</span>
            </div>
            <p className="kon-text">{`Fassung ${offered.version}. ${inForce
              ? `Ihre bestätigte Fassung ${inForce.version} bleibt gespeichert.`
              : "Sie brauchen sie, bevor Sie Aufträge, eigene Lieferscheine oder Kontakte zu Empfängern speichern."}`}</p>
            <div className="kon-aktionen">
              <button type="button" className="btn btn-primary btn-sm" onClick={ansehen}>{T.ansehen}</button>
            </div>
            {nichtGeoeffnet && <p className="kon-text" role="alert">{T.nichtGeoeffnet}</p>}
          </div>
        )}
        {inForce && (
          <div className="kon-block" data-avv="bestaetigt">
            <div className="kon-kopf">
              <h3 className="kon-titel">{T.titel}</h3>
              <span className={`badge ${inForce.test ? "badge-yellow" : "badge-green"}`}>{inForce.test ? T.test : T.gilt}</span>
            </div>
            <p className="kon-text">{avvAbschlussText(inForce)}</p>
            <div className="kon-aktionen"><AvvPdfKnopf pfad={inForce.pdfPath} version={inForce.version} mitFassung /></div>
          </div>
        )}
        {fruehere.length > 0 && (
          <div className="kon-block" data-avv="verlauf">
            <h3 className="kon-titel">{T.verlauf}</h3>
            <ul className="kon-verlauf">
              {fruehere.map((h) => (
                <li key={`${h.version}-${h.acceptedAt}`} className="kon-kopf">
                  <span className="kon-text">{avvAbschlussText(h)}</span>
                  {h.test && <span className="badge badge-yellow">{T.test}</span>}
                  <AvvPdfKnopf pfad={h.pdfPath} version={h.version} mitFassung />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </SettingsSection>
  );
}

export default AvvKarte;
