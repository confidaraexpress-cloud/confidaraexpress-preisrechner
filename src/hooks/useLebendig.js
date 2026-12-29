import { useCallback, useRef, useSyncExternalStore } from "react";
import { abonniereBewegung, beobachteLebendiges, bewegungIstAus, setzeBewegungAus } from "../utils/bewegung.mjs";

/** Ref-Funktion für ein Element mit `data-lebt`: pausiert dessen Bewegung außerhalb des Sichtfelds. */
export function useLebendig() {
  const ende = useRef(null);
  return useCallback((element) => {
    ende.current?.();
    ende.current = element ? beobachteLebendiges(element) : null;
  }, []);
}

/** [angehalten, umschalten] — der gemeinsame Schalter für wiederkehrende Bewegung. */
export function useBewegungSchalter() {
  const angehalten = useSyncExternalStore(abonniereBewegung, bewegungIstAus, () => false);
  return [angehalten, () => setzeBewegungAus(!bewegungIstAus())];
}
