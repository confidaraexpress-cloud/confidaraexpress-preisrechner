import { useCallback, useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { partnerFilterSearch, partnerFilterWerte } from "../utils/salesPartnerFilter.mjs";

/* Filter einer Ansicht des Partnerportals aus der Adresse: [werte, setze, zuruecksetzen]. Ein Wechsel ersetzt den
   Verlaufseintrag wie der Bereichswechsel. `werte` liegt zusätzlich in einem Ref: Die Suche meldet sich verzögert und
   darf eine inzwischen geänderte Auswahl nicht mit einem alten Stand überschreiben. */
export function usePartnerFilter(ansicht) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const werte = useMemo(() => partnerFilterWerte(ansicht, search), [ansicht, search]);
  const standRef = useRef(werte);
  useEffect(() => { standRef.current = werte; }, [werte]);

  const schreibe = useCallback((neu) => {
    standRef.current = neu;
    navigate({ pathname, search: partnerFilterSearch(ansicht, neu) }, { replace: true });
  }, [ansicht, pathname, navigate]);
  const setze = useCallback((aenderung) => schreibe({ ...standRef.current, ...aenderung }), [schreibe]);
  const zuruecksetzen = useCallback(() => schreibe({}), [schreibe]);
  return [werte, setze, zuruecksetzen];
}

export default usePartnerFilter;
