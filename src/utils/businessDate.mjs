// TG22 Paket B — der Geschäftstag in Europe/Berlin als "YYYY-MM-DD".
//
// „Heute" des Browsers ist die lokale Zeitzone des Geräts. Ob ein gespeichertes Versanddatum
// in der Vergangenheit liegt, ist aber eine Frage des GESCHÄFTSTAGS, an dem Abholung und
// Buchung stattfinden — und der liegt in Europe/Berlin. Dieselbe Zone und dieselbe
// Intl-Technik wie die Monatskennzahl (utils/kpis.mjs).
import { BUSINESS_TIME_ZONE } from "./kpis.mjs";

const KALENDERTAG = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "YYYY-MM-DD" → Mitternacht UTC desselben Kalendertags; `null`, wenn es den Tag nicht gibt (z. B. 2026-02-31). */
function kalendertagUtc(iso) {
  const m = typeof iso === "string" ? KALENDERTAG.exec(iso) : null;
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === iso ? d : null;
}

/** Gibt es diesen Kalendertag? */
export function isCalendarDay(iso) {
  return kalendertagUtc(iso) !== null;
}

/** Ein Kalendertag plus `tage` — reine Kalenderrechnung ohne Uhr und Zeitzone. `null` ohne gültigen Tag. */
export function addDaysToISO(iso, tage) {
  const d = kalendertagUtc(iso);
  if (!d) return null;
  d.setUTCDate(d.getUTCDate() + tage);
  return d.toISOString().slice(0, 10);
}

const WOCHENTAG = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

/** Kurzer Wochentag eines Kalendertags („Mo“); leer ohne gültigen Tag. */
export function weekdayShortDE(iso) {
  const d = kalendertagUtc(iso);
  return d ? WOCHENTAG[d.getUTCDay()] : "";
}

/** Der Berliner Geschäftstag zum Zeitpunkt `now`. `null` bei ungültigem Zeitpunkt. */
export function businessTodayISO(now = new Date()) {
  const zeitpunkt = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(zeitpunkt.getTime())) return null;
  const teile = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(zeitpunkt);
  const hole = (typ) => (teile.find((t) => t.type === typ) || {}).value;
  const y = hole("year"), m = hole("month"), d = hole("day");
  return y && m && d ? `${y}-${m}-${d}` : null;
}

/** Das Jahr des Berliner Geschäftstags („2027“) — für das Copyright im Seitenfuß. */
export const businessYear = (now = new Date()) => (businessTodayISO(now) || "").slice(0, 4);

/**
 * Der Kalendertag eines Serverwerts als "YYYY-MM-DD", sonst `null` — die eine Regel für jede Datumsanzeige.
 * Ein reines Kalenderdatum bleibt unverändert: `new Date("2026-07-31")` ist UTC-Mitternacht und fiele westlich davon
 * auf den Vortag. Ein Zeitpunkt bekommt den Tag in Europe/Berlin, unabhängig von der Zeitzone des Geräts; dieselbe
 * Sendung und dieselbe Rechnung tragen damit überall das Datum, das auch auf dem Beleg steht.
 */
export function calendarDay(value) {
  if (value == null || value === "") return null;
  if (typeof value === "string" && KALENDERTAG.test(value)) return value;
  return businessTodayISO(value);
}
