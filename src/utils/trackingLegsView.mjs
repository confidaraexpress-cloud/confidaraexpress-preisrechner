// ─────────────────────────────────────────────────────────────────────────────
// Sendungsverfolgung mit Transportabschnitten — reine Auswertung.
//
// Kein React, kein fetch, kein Zustand. Beantwortet ausschließlich: welche Abschnitte
// („Legs") und welche Ereignisse liefert die providerneutrale Trackingantwort
// (`trackingLegs`), und wie werden sie angezeigt?
//
// ─── Der Server ist die Wahrheit ─────────────────────────────────────────────
// `trackingLegs` kommt fertig vom Server: je Abschnitt Carrier, Trackingnummer, ein bereits
// geprüfter Carrierlink und die Ereignisse mit Stand, Beschreibung, Ort und Zeitangabe. Hier
// wird nichts nachgeladen und kein Sendungsstand abgeleitet — der steht in `trackingStatus`.
// Beide Einkaufswege liefern dieselbe Form; Anbieterdiagnose (Eventcode, Rohdatum) gehört
// nicht zum Kundenvertrag und wird hier nicht gelesen.
//
// ─── Keine erfundene Zeitzone ─────────────────────────────────────────────────
// Die Zeitangabe eines Ereignisses kommt als Datum und Uhrzeit OHNE Zone. Sie wird deshalb
// NIE in ein Datumsobjekt verwandelt — das würde die Zone des Browsers behaupten. Umgestellt
// wird nur der Text: "2026-05-12" → "12.05.2026"; die Uhrzeit bleibt, wie sie geliefert wurde
// ("HH:MM" oder "HH:MM:SS"). Ohne zerlegbares Datum gibt es keine Zeitangabe — sie wird nicht geraten.
//
// ─── Keine erfundenen Paketnummern ───────────────────────────────────────────
// Mehrere Abschnitte erscheinen als Abschnitte — mit Carrier und, falls vorhanden, ihrer
// Trackingnummer. Es gibt keine Nummerierung wie „Paket 2".
// ─────────────────────────────────────────────────────────────────────────────

import { httpUrlOrNull } from "./externalLink.mjs";

export const TRACKING_LEGS_TEXT = Object.freeze({
  eventFallback: "Ereignis",
  noDate: "Ohne Datum",
  timeSuffix: "Uhr",
  liveUnavailable: "Es liegen noch keine Ereignisse vor oder sie sind gerade nicht abrufbar.",
});

// Anzeige des normalisierten Sendungsstands. Nur Werte des internen Modells — alles andere,
// ausdrücklich auch "unknown", ergibt KEIN Label: ein unbekannter Stand wird nicht benannt.
const STATUS_LABELS = Object.freeze({
  pending: "In Vorbereitung",
  in_transit: "Unterwegs",
  delivered: "Zugestellt",
  exception: "Ausnahme",
});

// Dieselbe Formregel wie für Trackingreferenzen (utils/trackingReferencesView.mjs).
const TRACKING_REFERENCE_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
// "HH:MM" oder "HH:MM:SS" — nur im Wertebereich einer Uhrzeit.
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;

const text = (w) => (typeof w === "string" && w.trim() !== "" ? w.trim() : null);

/** Label des normalisierten Sendungsstands — oder `null`. */
export function trackingStatusLabel(status) {
  const s = text(status);
  return s && Object.prototype.hasOwnProperty.call(STATUS_LABELS, s) ? STATUS_LABELS[s] : null;
}

// Ton der Statusmarke (Premium-Redesign E8, zwei Stufen): Vorbereitung neutral, Transport als Fortschritt,
// Zustellung als Erfolg — alle ruhig; hervorgehoben nur die Ausnahme, in der Warnfarbe wie ihr neuestes
// Ereignis (trackingEventTone, docs/frontend-vertraege.md). Aus dem normalisierten Stand allein, nie aus
// Beschreibungen. Ein unbekannter Stand trägt keine Marke (trackingStatusLabel liefert dann null).
const STATUS_BADGE_CLASS = Object.freeze({
  pending: "badge--neutral",
  in_transit: "badge--progress",
  delivered: "badge--success",
  exception: "badge--warning",
});
export function trackingStatusBadgeClass(status) {
  const s = text(status);
  return s && Object.prototype.hasOwnProperty.call(STATUS_BADGE_CLASS, s) ? STATUS_BADGE_CLASS[s] : "badge--neutral";
}

// Vergebliche Abholung (`pickupIssue`, nur in angemeldeten Antworten): Der Server meldet sie, wenn der Paketdienst sie
// meldet. Wichtig ist vor allem, dass niemand dieselbe Sendung ein zweites Mal bucht. Unbekannte Werte: kein Hinweis.
const PICKUP_ISSUE_TEXT = Object.freeze({
  missed: "Die Abholung hat nicht geklappt. Bitte buchen Sie die Sendung nicht noch einmal. Unser Support klärt mit Ihnen einen neuen Termin.",
  rescheduled: "Die erste Abholung hat nicht geklappt. Eine zweite Abholung ist geplant. Bitte buchen Sie die Sendung nicht noch einmal.",
  missed_again: "Auch die zweite Abholung hat nicht geklappt. Bitte wenden Sie sich an unseren Support, bevor Sie etwas neu buchen.",
});
export function pickupIssueText(result) {
  const w = result && typeof result === "object" ? result.pickupIssue : null;
  return typeof w === "string" && Object.hasOwn(PICKUP_ISSUE_TEXT, w) ? PICKUP_ISSUE_TEXT[w] : null;
}

// Mehrere Pakete (nur in angemeldeten Antworten, nur wenn zutreffend): eine Teilzustellung (`deliveryProgress`) oder ein
// einziger Stand für mehrere Pakete (`multiPackage`). Alles andere ergibt keinen Hinweis.
export function paketstandText(result) {
  const r = result && typeof result === "object" ? result : {};
  const { delivered, total } = r.deliveryProgress || {};
  if (Number.isInteger(delivered) && Number.isInteger(total) && delivered > 0 && delivered < total) {
    return `Für ${delivered} von ${total} Trackingnummern ist die Zustellung gemeldet.`;
  }
  return r.multiPackage === true
    ? "Diese Sendung besteht aus mehreren Paketen. Der Stand gilt für die gemeldete Trackingnummer, einzelne Pakete können abweichen."
    : null;
}

/** Trägt die Antwort überhaupt Transportabschnitte? */
export function hasTrackingLegs(result) {
  return Boolean(result) && typeof result === "object" && Array.isArray(result.trackingLegs);
}

function anzeigeEreignis(roh) {
  const e = roh && typeof roh === "object" ? roh : {};
  const zeit = e.dateTime && typeof e.dateTime === "object" ? e.dateTime : {};
  const d = typeof zeit.date === "string" ? DATE_RE.exec(zeit.date) : null;
  const t = typeof zeit.time === "string" ? TIME_RE.exec(zeit.time) : null;
  const day = d ? `${d[3]}.${d[2]}.${d[1]}` : null;
  return {
    description: text(e.description) || TRACKING_LEGS_TEXT.eventFallback,
    status: text(e.status),
    location: text(e.location),
    day,
    time: t ? zeit.time : null,
    // Eine Uhrzeit ohne Sekunden sortiert wie die volle Minute.
    sortKey: d && t ? `${d[1]}${d[2]}${d[3]}${t[1]}${t[2]}${t[3] ?? "00"}` : null,
  };
}

// Älteste zuerst. Hat der Server die Reihenfolge bereits bestätigt, bleibt sie; sonst wird nur
// sortiert, wenn JEDES Ereignis ein vollständiges Datum mit Uhrzeit trägt.
function aufsteigend(events, chronological) {
  if (chronological === true) return events;
  if (events.length < 2 || events.some((e) => e.sortKey === null)) return events;
  return events
    .map((e, i) => [e, i])
    .sort((a, b) => (a[0].sortKey < b[0].sortKey ? -1 : a[0].sortKey > b[0].sortKey ? 1 : a[1] - b[1]))
    .map(([e]) => e);
}

/** Die Abschnitte zur Anzeige — leer, wenn der Server keine liefert. */
export function trackingLegsOf(result) {
  if (!hasTrackingLegs(result)) return [];
  return result.trackingLegs
    .filter((l) => l && typeof l === "object")
    .map((l, i) => {
      const referenz = text(l.trackingReference);
      return {
        key: `leg-${i}`,
        carrier: text(l.carrier),
        trackingReference: referenz && TRACKING_REFERENCE_RE.test(referenz) ? referenz : null,
        // Der Stand DIESES Abschnitts, wie der Server ihn bestimmt hat — nicht hier abgeleitet.
        status: text(l.status),
        // Nur die Adminantwort trägt sie; ausschließlich Texte werden übernommen.
        errorMessages: (Array.isArray(l.errorMessages) ? l.errorMessages : []).map(text).filter(Boolean),
        carrierTrackingPage: httpUrlOrNull(l.carrierTrackingPage),
        events: aufsteigend((Array.isArray(l.events) ? l.events : []).map(anzeigeEreignis), l.eventsChronological),
      };
    });
}

// ─── Ton eines Ereignispunkts — chronologischer grüner Fortschritt ────────────────────────
// Betreiberentscheidung 2026-10-04 (wie vor dem Redesign): jedes gelieferte Ereignis IST
// erreicht — die früheren tragen „done", das neueste „active", beide in der Success-Familie.
// Einzige Ausnahme: steht der Abschnitt im normalisierten Stand `exception`, trägt sein
// neuestes Ereignis „problem" (Warnfarbe). Gelesen wird ausschließlich der Stand, den der
// Server für DIESEN Abschnitt bestimmt hat (`leg.status`) — kein Rohstatus eines Anbieters,
// kein Ereignistext und keine abgeleitete Stufe. Fehlt der Stand, entsteht kein Problemton.
// Eine Regel für die öffentliche Trackingseite UND die Kundenansicht der Sendungen.
export const TRACKING_EVENT_TONE = Object.freeze({ DONE: "done", CURRENT: "active", PROBLEM: "problem" });

/** Ton des Ereignisses `index` im Abschnitt `leg` — oder `null` für einen Index ohne Ereignis. */
export function trackingEventTone(leg, index) {
  const events = leg && typeof leg === "object" && Array.isArray(leg.events) ? leg.events : [];
  if (!Number.isInteger(index) || index < 0 || index >= events.length) return null;
  if (index < events.length - 1) return TRACKING_EVENT_TONE.DONE;
  return leg.status === "exception" ? TRACKING_EVENT_TONE.PROBLEM : TRACKING_EVENT_TONE.CURRENT;
}

/** Anzahl aller Ereignisse über alle Abschnitte. */
export function trackingLegEventCount(legs) {
  return (Array.isArray(legs) ? legs : []).reduce((n, l) => n + (Array.isArray(l.events) ? l.events.length : 0), 0);
}

/**
 * Das jüngste Ereignis über alle Abschnitte — nur, wenn jedes Ereignis Datum und Uhrzeit trägt.
 * Sonst `null`: welches das jüngste ist, wäre geraten.
 */
export function latestTrackingLegEvent(legs) {
  const alle = (Array.isArray(legs) ? legs : []).flatMap((l) => (Array.isArray(l.events) ? l.events : []));
  if (alle.length === 0 || alle.some((e) => e.sortKey === null)) return null;
  return alle.reduce((neu, e) => (e.sortKey > neu.sortKey ? e : neu));
}

/**
 * Die Zeitangabe eines Ereignisses als Text: "12.05.2026 · 14:46:53 Uhr" — ohne Zone. Ohne
 * zerlegbares Datum `null`.
 */
export function eventWhenText(ev, { withSuffix = true } = {}) {
  if (!ev || typeof ev !== "object" || !ev.day) return null;
  const uhrzeit = ev.time ? (withSuffix ? `${ev.time} ${TRACKING_LEGS_TEXT.timeSuffix}` : ev.time) : null;
  return [ev.day, uhrzeit].filter(Boolean).join(" · ");
}

/** Überschrift eines Abschnitts: Carrier und Trackingnummer, soweit vorhanden. */
export function trackingLegHeading(leg) {
  if (!leg || typeof leg !== "object") return null;
  return [leg.carrier, leg.trackingReference].filter(Boolean).join(" · ") || null;
}
