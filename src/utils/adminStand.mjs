/* Zeitpunkt der zuletzt geladenen Daten: „Stand 14:05 Uhr“, an einem anderen Tag mit Datum. Steht nur dort, wo eine
   Aktualisierung gescheitert ist und die alten Werte weiter zu sehen sind. */
const ZEITZONE = "Europe/Berlin";
const uhrzeit = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: ZEITZONE });
const tag = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", timeZone: ZEITZONE });

export function standText(zeit, jetzt = Date.now()) {
  if (!Number.isFinite(zeit)) return "";
  const heute = tag.format(new Date(jetzt)) === tag.format(new Date(zeit));
  return `Stand ${heute ? "" : `${tag.format(new Date(zeit))}, `}${uhrzeit.format(new Date(zeit))} Uhr`;
}
