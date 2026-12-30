// src/pages/trackingView.mjs
// Seiten-lokale, REINE Anzeige-Logik für TrackingPage.jsx. Bewusst KEINE globale Tracking-Utility
// (der Bug existiert nur hier) — nur von TrackingPage.jsx und ihrem Test importiert. Kein React,
// kein I/O → direkt unit-testbar (node --test).
//
// KRITISCH (bewiesene Root Cause): Ein Rohobjekt eines Anbieters trägt einen Top-Level-`status`
// — den Request-/Gesamtstatus der Trackingabfrage (z. B. "success"), NICHT den Transportstatus.
// Seit dem neutralen Trackingvertrag liefert der Server kein Rohobjekt mehr; der Transportstatus
// steht ausschließlich in `trackingStatus`. Ein Envelope darf die Darstellung NIEMALS steuern.

// Die vier Timeline-Stufen (Index 0..3).
export const STATUS_STEPS = ["Daten übermittelt", "Unterwegs", "In Zustellung", "Zugestellt"];

// NUR echte Transport-/Carrier-Statuswerte → deutsches Label. KEIN "success"/"ok"/"completed"
// (Envelope). Belegte JUMiNGO-Enum-Werte (transit/pickup/exception/undelivered/delivered) +
// defensive Synonyme (in_transit/out_for_delivery/in_delivery). new/notfound/expired/unbekannt
// erhalten bewusst KEIN Label (→ neutraler Fallback), damit nie geraten wird.
export const STATUS_LABELS = {
  delivered:        "Zugestellt",
  out_for_delivery: "In Zustellung",
  in_delivery:      "In Zustellung",
  transit:          "Unterwegs",
  in_transit:       "Unterwegs",
  pickup:           "Sendung übernommen",
  exception:        "Ausnahme",
  undelivered:      "Nicht zustellbar",
};

// Kurze, kundenfreundliche Beschreibung je bekanntem Anzeige-Status (reine Darstellung).
export const STATUS_DESCRIPTIONS = {
  // Nur die gesuchte Nummer: Ob eine Sendung weitere Pakete hat, weiß die öffentliche Seite nicht.
  "Zugestellt":         "Zu dieser Trackingnummer ist die Zustellung gemeldet.",
  "In Zustellung":      "Ihre Sendung befindet sich in der Zustellung.",
  "Unterwegs":          "Ihre Sendung befindet sich aktuell im Transport.",
  "Sendung übernommen": "Der Versanddienstleister hat Ihre Sendung übernommen.",
  "Daten übermittelt":  "Ihre Sendungsdaten wurden übermittelt.",
  "Nicht zustellbar":   "Ihre Sendung konnte leider nicht zugestellt werden.",
  "Ausnahme":           "Bei der Zustellung Ihrer Sendung ist eine Ausnahme aufgetreten.",
  "Keine neuen Meldungen": "Der Versanddienstleister meldet zu dieser Sendung keinen neuen Stand mehr.",
  "Meldungen des Versanddienstleisters": "Die Meldungen zu Ihrer Sendung stehen unten. Ein zusammengefasster Stand liegt nicht vor.",
  "Stand derzeit nicht abrufbar": "Bitte versuchen Sie es in einigen Minuten erneut.",
};

// Neutrale Hero-Zustände, wenn (noch) kein echter Transportstatus vorliegt.
const HERO_DATA_RECEIVED = "Daten übermittelt";              // Trackingnummer vorhanden
const HERO_UNAVAILABLE   = "Tracking noch nicht verfügbar";  // keine Trackingnummer
const HERO_EXPIRED       = "Keine neuen Meldungen";          // Stand „expired“
const HERO_EVENTS_ONLY   = "Meldungen des Versanddienstleisters"; // Ereignisse, deren Stand niemand benennen kann
const HERO_NOT_REACHABLE = "Stand derzeit nicht abrufbar";   // Störung, und gespeichert ist auch nichts

// Feste Stufen-Zuordnung je exaktem Transportstatus (verhindert Substring-Fallen wie
// "undelivered" ⊃ "delivered"). Nicht gelistete Werte → 0 (sicherer Initialzustand).
const STEP_INDEX = { delivered: 3, out_for_delivery: 2, in_delivery: 2, transit: 1, in_transit: 1, pickup: 1 };

// String → getrimmt/klein oder null.
function norm(v) {
  return typeof v === "string" && v.trim() ? v.trim().toLowerCase() : null;
}

// AUTORITATIVE Transport-Statusquelle: AUSSCHLIESSLICH result.trackingStatus (serverseitig
// normalisiert, für jeden Einkaufsweg dieselbe Form). Ein Rohobjekt eines Anbieters
// (`tracking`, `data`) gehört nicht zum Kundenvertrag und wird NIE gelesen — weder sein
// Envelope ("success") noch ein darin verschachtelter Status. Ebenso NIEMALS result.status.
export function resolveTransportStatus(result) {
  const r = result && typeof result === "object" ? result : {};
  return norm(r.trackingStatus);
}

// Trackingnummer (nur zur Fallback-Entscheidung Hero „Daten übermittelt" vs. „…nicht verfügbar").
export function resolveTrackingNumber(result) {
  const r = result && typeof result === "object" ? result : {};
  return typeof r.trackingNumber === "string" && r.trackingNumber.trim() ? r.trackingNumber.trim() : null;
}

// Transportstatus → deutsches Label ODER null. Unbekannt/leer/Envelope → null (kein Raten,
// niemals „Zugestellt" für unbekannte/Envelope-Werte).
export function statusLabelFor(status) {
  const s = norm(status);
  return s && Object.hasOwn(STATUS_LABELS, s) ? STATUS_LABELS[s] : null;
}

// Transportstatus → Timeline-Stufe 0..3. delivered→3, out_for_delivery→2, transit/pickup→1;
// alles andere (new/unknown/notfound/expired/undelivered/leer/Envelope) → 0 (sicher nach unten).
// Nur die exakte Tabelle: Ein Satz wie „nicht zugestellt“ enthält das Wort, sagt aber das Gegenteil.
export function resolveStepIndex(status) {
  const s = norm(status);
  return s && Object.hasOwn(STEP_INDEX, s) ? STEP_INDEX[s] : 0;
}

// Die Abschnitte, deren neuestes Ereignis die Zeit im Kopf liefert. Unter „Zugestellt“ zählen nur Ereignisse, die der Server
// selbst als Zustellung ausweist: Ein späterer Scan oder ein Text mit „zugestellt“ belegt keine Zustellzeit.
export function heroTimeLegs(legs, isDelivered) {
  const alle = Array.isArray(legs) ? legs : [];
  if (!isDelivered) return alle;
  return alle.map((leg) => ({ ...leg, events: (Array.isArray(leg?.events) ? leg.events : []).filter((e) => e?.status === "delivered") }));
}

// Der Problemstand des internen Modells. Bei ihm ist im Vertrag NICHT belegt, welche normale Stufe
// zuletzt erreicht wurde: der Stand ersetzt den Fortschritt, und die Ereignisse eines Anbieters
// tragen keinen eigenen Stand. Die Leiste markiert dann KEINE Stufe — weder erreicht noch aktuell
// (`stepIndex: -1`); die Ausnahme zeigt der Hero, das neueste Ereignis trägt die Warnfarbe
// (utils/trackingLegsView.mjs, trackingEventTone). Es gibt keinen eigenen Verzögerungsstand.
const PROBLEM_STATUS = "exception";

// Der Kopf, wenn der Stand kein Label trägt. Eine Aussage über den Fortschritt („Daten übermittelt“, Stufe 0) nur, wenn nichts
// dagegen spricht: Liegen Ereignisse vor oder ist der Stand gerade nicht abrufbar, bleibt die Leiste ohne Stufe.
function kopfOhneLabel(result, transportStatus, hasEvents) {
  if (transportStatus === "expired") return { heroStatus: HERO_EXPIRED, stepIndex: -1 };
  if (transportStatus !== "pending") {
    if (hasEvents) return { heroStatus: HERO_EVENTS_ONLY, stepIndex: -1 };
    if (result?.liveTracking === false) return { heroStatus: HERO_NOT_REACHABLE, stepIndex: -1 };
  }
  return { heroStatus: resolveTrackingNumber(result) ? HERO_DATA_RECEIVED : HERO_UNAVAILABLE, stepIndex: 0 };
}

// Komponiert die reine Anzeige-Sicht. hasEvents = ob die Timeline echte Carrier-Events hat.
// Regeln:
//  - Ein benannter Stand des Servers gilt immer, auch ohne Ereignisse: Bei einer Störung nennt der Server den gespeicherten
//    Stand. Fiele er hier auf „Daten übermittelt“ zurück, liefe die Anzeige rückwärts.
//  - „Zugestellt"/Stufe 3 NUR bei explizitem Transport-„delivered".
//  - Ausnahme: keine Stufe markiert (`stepIndex: -1`, `problem: true`) — es wird keine normale Stufe geraten.
//  - Kein benannter Stand: kopfOhneLabel. Der Text eines Ereignisses wird nie zum Stand.
export function buildTrackingView(result, opts = {}) {
  const transportStatus = resolveTransportStatus(result);
  const isDelivered = transportStatus === "delivered";
  const problem = transportStatus === PROBLEM_STATUS;
  const knownLabel = statusLabelFor(transportStatus);
  const { heroStatus, stepIndex } = knownLabel
    ? { heroStatus: knownLabel, stepIndex: problem ? -1 : resolveStepIndex(transportStatus) }
    : kopfOhneLabel(result, transportStatus, Boolean(opts.hasEvents));
  const heroDesc = STATUS_DESCRIPTIONS[heroStatus] || null;
  return { transportStatus, isDelivered, problem, stepIndex, statusLabel: knownLabel, heroStatus, heroDesc };
}
