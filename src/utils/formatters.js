import { calendarDay } from "./businessDate.mjs";
import { BUSINESS_TIME_ZONE } from "./kpis.mjs";

export const money = (v) =>
  new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" }).format(Number(v) || 0);

// Ein Betrag, den der Server nicht (oder noch nicht) genannt hat, ist kein Nullbetrag: Nur eine bestätigte 0 heißt
// „0,00 €“, alles andere ohne Zahl „Preis noch offen“. Der eine Weg für jeden Sendungs- und Buchungspreis der Kunden.
export const PREIS_OFFEN = "Preis noch offen";
export const betragBekannt = (v) =>
  (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) && Number.isFinite(Number(v));
export const moneyOderOffen = (v) => (betragBekannt(v) ? money(v) : PREIS_OFFEN);
// Zugehörige Klasse: Ein fehlender Preis ist ein Satz und wird nicht wie eine Zahl gesetzt.
export const betragKlasse = (v) => (betragBekannt(v) ? "ce-num" : "ce-num ce-betrag-offen");

// `moneyCompact` ist mit der Karte „Ausgaben (Monat)" entfallen. Es war
// ausdrücklich die kompakte Geldanzeige DIESER KPI-Karte und hatte nach deren
// Entfernung repositoryweit keinen Verbraucher mehr. `money` bleibt die
// allgemeine Geldformatierung.

// Tagesdatum „TT.MM.JJJJ“ in der Geschäftszeitzone (businessDate.mjs, calendarDay) — nie in der Zone des Geräts.
export const dateDE = (d) => {
  const tag = calendarDay(d);
  return tag ? isoDayDE(tag) : "—";
};

// Tracking-Tagesdatum: ISO "YYYY-MM-DD" (auch mit Zeitanteil) → "DD.MM.YYYY".
// Alle anderen Formate werden unverändert durchgereicht — kein Date-Parsing,
// damit unbekannte Werte nie zu "Invalid Date" werden.
export const isoDayDE = (v) => {
  const m = typeof v === "string" ? v.trim().match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  return m ? `${m[3]}.${m[2]}.${m[1]}` : v;
};

// Ohne Sekunden: die Sekundenanzeige war reines Anzeigerauschen (kein Wert las
// je auf die Sekunde genau). Der zugrunde liegende Zeitpunkt bleibt unverändert.
export const dtDE = (d) => (d
  ? new Date(d).toLocaleString("de-DE", { timeZone: BUSINESS_TIME_ZONE, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })
  : "—");

export const fmtDelivery = (t) => {
  const { transitDaysMin, transitDaysMax, deliveryTime } = t;
  if (transitDaysMin != null && transitDaysMax != null) {
    if (transitDaysMin === transitDaysMax) {
      if (transitDaysMin === 0) return "Heute";
      return transitDaysMin === 1 ? "1 Tag" : `${transitDaysMin} Tage`;
    }
    return `${transitDaysMin}–${transitDaysMax} Tage`;
  }
  return deliveryTime || null;
};
