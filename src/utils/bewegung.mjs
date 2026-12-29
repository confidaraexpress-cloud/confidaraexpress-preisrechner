// Wiederkehrende dekorative Bewegung: ein Schalter und ein Beobachter für alle Bereiche.
//
// Elemente mit dauerhafter Bewegung tragen `data-lebt`. Die Pausenregeln stehen in styles/symbole.css:
//  - `data-ruht` am Element: außerhalb des Sichtfelds,
//  - `data-ruht` an <html>: Tab im Hintergrund,
//  - `data-bewegung="aus"` an <html>: der Nutzer hat die Bewegung angehalten.
// Der Schalter gilt für den geöffneten Tab und wird bewusst nicht im Browser gespeichert; wer Bewegung grundsätzlich
// nicht möchte, stellt es im Betriebssystem ein (prefers-reduced-motion).

const hoerer = new Set();
let aus = false;

const wurzel = () => (typeof document === "undefined" ? null : document.documentElement);

export const bewegungIstAus = () => aus;

export function setzeBewegungAus(wert) {
  aus = Boolean(wert);
  const w = wurzel();
  if (w) {
    if (aus) w.setAttribute("data-bewegung", "aus");
    else w.removeAttribute("data-bewegung");
  }
  hoerer.forEach((h) => h());
}

export function abonniereBewegung(h) {
  hoerer.add(h);
  return () => hoerer.delete(h);
}

let beobachter = null;
let tabGemeldet = false;

function meldeTab() {
  if (tabGemeldet) return;
  tabGemeldet = true;
  const setze = () => wurzel()?.toggleAttribute("data-ruht", document.visibilityState === "hidden");
  document.addEventListener("visibilitychange", setze);
  setze();
}

/** Beobachtet ein Element mit `data-lebt`; liefert die Abmeldung. Ohne IntersectionObserver läuft es einfach. */
export function beobachteLebendiges(element) {
  if (!element || typeof document === "undefined") return () => {};
  meldeTab();
  if (typeof IntersectionObserver === "undefined") return () => {};
  beobachter ??= new IntersectionObserver((eintraege) => {
    for (const e of eintraege) e.target.toggleAttribute("data-ruht", !e.isIntersecting);
  }, { rootMargin: "40px" });
  beobachter.observe(element);
  return () => { beobachter.unobserve(element); element.removeAttribute("data-ruht"); };
}
