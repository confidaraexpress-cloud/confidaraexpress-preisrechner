import React, { useSyncExternalStore } from "react";
import { useBewegungSchalter } from "../../hooks/useLebendig";

const ABFRAGE = "(prefers-reduced-motion: reduce)";
const abonniere = (h) => {
  const liste = window.matchMedia?.(ABFRAGE);
  liste?.addEventListener?.("change", h);
  return () => liste?.removeEventListener?.("change", h);
};
const reduziert = () => Boolean(window.matchMedia?.(ABFRAGE)?.matches);

/* Hält die wiederkehrende dekorative Bewegung des Bereichs an (WCAG 2.2.2). Bei reduzierter Bewegung läuft nichts von
   selbst — dann braucht es den Schalter nicht. Der Text nennt die Handlung, deshalb kein aria-pressed. */
export function BewegungSchalter({ className = "" }) {
  const [angehalten, umschalten] = useBewegungSchalter();
  const ruhig = useSyncExternalStore(abonniere, reduziert, () => false);
  if (ruhig) return null;
  return (
    <button type="button" className={`ce-bewegung-schalter${className ? ` ${className}` : ""}`} onClick={umschalten}>
      <span className="ce-bewegung-zeichen" data-angehalten={angehalten ? "" : undefined} aria-hidden="true" />
      {angehalten ? "Bewegung starten" : "Bewegung anhalten"}
    </button>
  );
}
