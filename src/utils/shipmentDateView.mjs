// Welches Datum eine Sendung trägt. Der Server legt den Datensatz schon beim Berechnen der Preise an (created_at) und
// setzt den Buchungszeitpunkt (booked_at) erst mit der Buchung: am Montag gerechnet, am Mittwoch gebucht. „Gebucht am“
// steht deshalb nur mit diesem Zeitpunkt; ohne ihn heißt das vorhandene Datum „Angelegt am“.
import { dateDE } from "./formatters.js";

/** @returns {{ gebucht: boolean, label: string, wert: string, zeitpunkt: string } | null} */
export function sendungsdatum(s) {
  const gebucht = s ? (s.booked_at ?? s.bookedAt ?? null) : null;
  const zeitpunkt = gebucht || (s ? (s.created_at ?? s.createdAt ?? null) : null);
  if (!zeitpunkt) return null;
  return { gebucht: !!gebucht, label: gebucht ? "Gebucht am" : "Angelegt am", wert: dateDE(zeitpunkt), zeitpunkt };
}
