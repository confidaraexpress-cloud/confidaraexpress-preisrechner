import { useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { adresseDerListe, leererFilter, listeAusAdresse } from "../../utils/adminListenAdresse.mjs";

/* Filter und Seite einer Adminliste aus der Adresse (utils/adminListenAdresse.mjs). Jede Änderung ersetzt den
   Verlaufseintrag: „Zurück“ führt aus der Liste heraus, nicht durch ihre Filter. Der Router-State (Herkunft, Kundenname)
   bleibt erhalten, außer der Aufrufer gibt einen neuen mit. */
export function useListenAdresse(liste) {
  const location = useLocation();
  const navigate = useNavigate();
  const stand = useMemo(() => listeAusAdresse(liste, location.search), [liste, location.search]);
  // Verzögerte Aufrufe (Suchfeld) schreiben auf die aktuelle Adresse, nicht auf die beim Tippen.
  const jetzt = useRef(location);
  jetzt.current = location;

  const gehe = (search, state = jetzt.current.state) => {
    if (search === jetzt.current.search && state === jetzt.current.state) return;
    navigate({ pathname: jetzt.current.pathname, search }, { replace: true, state });
  };
  // Ein neuer Filter beginnt auf Seite 1 — außer er wirkt nur auf die geladene Seite (`seiteBleibt`).
  const setzen = (aenderung, { state, seiteBleibt = false } = {}) => {
    const { search } = jetzt.current;
    gehe(adresseDerListe(liste, search, aenderung, seiteBleibt ? listeAusAdresse(liste, search).seite : 1), state);
  };
  return {
    ...stand,
    setzen,
    blaettern: (seite) => gehe(adresseDerListe(liste, jetzt.current.search, {}, seite)),
    zuruecksetzen: () => setzen(leererFilter(liste)),
  };
}
