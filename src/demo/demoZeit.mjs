// Zeitpunkte der Kundendemo: Kalendertage in der Zeitzone des Browsers.
//
// Die Beispieldaten beziehen sich auf „heute“. Was bereits geschehen ist (gebucht, abgeholt, zugestellt, bezahlt), darf
// zu keiner Uhrzeit in der Zukunft liegen — auch nicht kurz nach Mitternacht; dafür steht `geschehen`.
const zwei = (n) => String(n).padStart(2, "0");

/** Kalendertag JJJJ-MM-TT. */
export const isoDatum = (d) => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;
/** Uhrzeit HH:MM. */
export const uhrzeit = (d) => `${zwei(d.getHours())}:${zwei(d.getMinutes())}`;

export function tagVerschoben(tage, stunde = 10, minute = 0) {
  const d = new Date();
  d.setHours(stunde, minute, 0, 0);
  d.setDate(d.getDate() + tage);
  return d;
}

const istWochenende = (d) => d.getDay() === 0 || d.getDay() === 6;

/** Der nächste Werktag ab heute + `ab` Tagen. */
export function werktag(ab = 0) {
  const d = tagVerschoben(ab);
  while (istWochenende(d)) d.setDate(d.getDate() + 1);
  return d;
}

/** Der n-te Werktag vor heute (n ≥ 1) — nie der heutige Tag. */
export function werktagZuvor(n, stunde = 10, minute = 0) {
  const d = tagVerschoben(0, stunde, minute);
  for (let offen = n; offen > 0;) {
    d.setDate(d.getDate() - 1);
    if (!istWochenende(d)) offen -= 1;
  }
  return d;
}

const ABSTAND_MS = 5 * 60 * 1000;

/** Ein vergangener Zeitpunkt: höchstens fünf Minuten vor jetzt. */
export const geschehen = (d) => new Date(Math.min(d.getTime(), Date.now() - ABSTAND_MS));

/** Zeitstempel eines Ereignisses vor `-tage` Tagen (heute: 0). */
export const zeitstempel = (tage, stunde = 10, minute = 0) => geschehen(tagVerschoben(tage, stunde, minute)).toISOString();
/** Zeitstempel eines Ereignisses am n-ten Werktag vor heute. */
export const werktagStempel = (n, stunde = 10, minute = 0) => geschehen(werktagZuvor(n, stunde, minute)).toISOString();
