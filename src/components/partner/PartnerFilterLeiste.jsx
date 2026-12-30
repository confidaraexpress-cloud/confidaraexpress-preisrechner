import React, { useEffect, useRef, useState } from "react";
import { Field } from "../ui/Field";
import { Icon } from "../ui/Icon";
import { FILTER_SUCHE_MAX, aktiveFilter } from "../../utils/salesPartnerFilter.mjs";

const VERZOEGERUNG_MS = 250;

/* Die Suche schreibt verzögert in die Adresse. Der Entwurf folgt der Adresse nur, wenn sie von außen geändert wurde
   (Chip entfernt, Verweis) — nie dem eigenen, gerade überholten Stand. */
function Suchfeld({ id, feld, wert, onChange }) {
  const [entwurf, setEntwurf] = useState(wert);
  const gesendet = useRef(wert);
  useEffect(() => {
    if (wert === gesendet.current) return;
    gesendet.current = wert;
    setEntwurf(wert);
  }, [wert]);
  useEffect(() => {
    const neu = entwurf.trim();
    if (neu === gesendet.current) return undefined;
    const t = setTimeout(() => { gesendet.current = neu; onChange(neu); }, VERZOEGERUNG_MS);
    return () => clearTimeout(t);
  }, [entwurf, onChange]);
  return (
    <Field id={id} label={feld.label} type="search" value={entwurf} onChange={(v) => setEntwurf(v)} className="spp-filter-suche"
      placeholder={feld.platzhalter} maxLength={FILTER_SUCHE_MAX} autoComplete="off" />
  );
}

/* ── Partnerportal · Filterleiste ────────────────────────────────────────────
   Eine Leiste für Kunden, Provisionen, Gutschriften und Team: Suche, Monat, Status. Gesetzte Filter stehen darunter
   einzeln und lassen sich dort entfernen; daneben die Trefferzahl. Felder und Werte: utils/salesPartnerFilter.mjs. */
export function PartnerFilterLeiste({ id, felder, werte, setze, zuruecksetzen, standard = {}, treffer = "", laedt = false }) {
  const aktiv = aktiveFilter(felder, werte, standard);
  const standRef = useRef(null);
  // Der entfernte Chip verschwindet mitsamt dem Fokus: er geht auf die Trefferzeile, nicht an den Seitenanfang.
  const entferne = (aktion) => { aktion(); standRef.current?.focus({ preventScroll: true }); };
  const sucheAendern = React.useCallback((q) => setze({ q }), [setze]);
  return (
    <div className="spp-filter" id={id} role="search" aria-label="Liste filtern">
      <div className="spp-toolbar">
        {felder.map((f) => (f.art === "suche"
          ? <Suchfeld key={f.key} id={`${id}-q`} feld={f} wert={werte.q} onChange={sucheAendern} />
          : (
            <Field key={f.key} as="select" id={f.id || `${id}-${f.key}`} label={f.label} value={werte[f.key] || standard[f.key] || ""}
              onChange={(v) => setze({ [f.key]: v === standard[f.key] ? "" : v })} disabled={laedt && f.art === "monat"}>
              {f.alle && <option value="">{f.alle}</option>}
              {f.optionen.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Field>
          )))}
      </div>
      <div className={aktiv.length > 0 ? "spp-filter-stand" : "spp-filter-stand spp-filter-stand--leer"} ref={standRef} tabIndex={-1}>
        <span role="status" className="spp-filter-treffer">{aktiv.length > 0 ? treffer : ""}</span>
        {aktiv.length > 0 && (
          <>
            <ul className="spp-chips" aria-label="Gesetzte Filter">
              {aktiv.map((a) => (
                <li key={a.key}>
                  <button type="button" className="spp-chip" data-filter={a.key} aria-label={`Filter entfernen: ${a.text}`}
                    onClick={() => entferne(() => setze({ [a.key]: "" }))}>
                    <span>{a.text}</span>
                    <Icon n="close" s={14} />
                  </button>
                </li>
              ))}
            </ul>
            {aktiv.length > 1 && (
              <button type="button" className="btn btn-link btn-sm spp-filter-reset" onClick={() => entferne(zuruecksetzen)}>
                Alle Filter entfernen
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export default PartnerFilterLeiste;
