// ── Buchung, wenn gerade alle Buchungsplätze belegt sind — warten statt abweisen (Betreiberauftrag 2026-12-23) ──────
//
// Der Server führt nur eine begrenzte Zahl Buchungen GLEICHZEITIG aus. Ist kein Platz frei, antwortet er sofort mit
// `503 BOOKING_CAPACITY_REACHED` — bevor irgendetwas geschieht: keine Sperre, kein Buchungsversuch, kein Anbieter
// (Backend `lib/booking/bookingAdmission.js`). Bis hierher musste der Kunde dann selbst erneut klicken. Dieses Modul
// sendet DIESELBE Buchung nach einer kurzen, zufällig gestreuten Pause erneut, bis ein Platz frei ist.
//
// WARUM DAS KEINE DOPPELBUCHUNG AUSLÖSEN KANN: Wiederholt wird ausschließlich nach GENAU dieser einen Antwort. Jede
// andere — Zeitlimit, Verbindungsabbruch, 502, 504, ein 503 ohne diesen Code, eine unlesbare Antwort — kann nach einer
// Bestellung entstanden sein und endet hier sofort; die Buchungsseite behandelt sie unverändert als offenen Ausgang.
// Unabhängig davon beansprucht der Server jede Sendung und jedes Angebot genau einmal.
//
// DREI WEGE HINAUS: „Nicht weiter warten“ (wirkt in der Pause sofort; läuft gerade eine Anfrage, gilt erst deren
// Antwort — sie kann bereits angenommen sein), das Verlassen der Seite (kein weiterer Aufruf) und die Obergrenze: nach
// zehn Minuten wird nicht mehr gesendet, damit in einem vergessenen oder aufgeweckten Fenster keine Buchung entsteht,
// mit der niemand mehr rechnet.
//
// Der zentrale API-Client bleibt ohne Wiederholung (api/client.js): Die Regel gilt nur für diesen einen Fall.

export const KEIN_PLATZ_CODE = "BOOKING_CAPACITY_REACHED";

/** Länger wartet eine Buchung nicht auf einen Platz. */
export const WARTEN_HOECHSTENS_MS = 10 * 60 * 1000;

/** Ohne Platz antwortet der Server in Millisekunden. Läuft die Anfrage länger, ist sie angenommen und wird gebucht. */
export const ANGENOMMEN_NACH_MS = 1500;

const PAUSE_VORGABE_S = 5;

export function istKeinPlatzFrei(status, body) {
  return status === 503 && !!body && typeof body === "object" && body.code === KEIN_PLATZ_CODE;
}

/** Pause bis zum nächsten Versuch: der Hinweis des Servers ± 40 % — sonst kämen alle Wartenden im selben Moment. */
export function pauseMs(body, zufall = Math.random) {
  const s = Number(body?.retryAfterSeconds);
  const basis = Number.isFinite(s) && s >= 1 && s <= 60 ? s : PAUSE_VORGABE_S;
  return Math.round(basis * 1000 * (0.6 + 0.8 * zufall()));
}

/** Die Steuerung EINES Buchungsvorgangs. `ende` ist null, "beendet" (Kunde) oder "verlassen" (Seite verlassen). */
export function wartesteuerung() {
  let ende = null;
  let weckt = null;
  const setze = (grund) => { ende = grund; if (weckt) weckt(); };
  return {
    get ende() { return ende; },
    beenden() { if (!ende) setze("beendet"); },
    verlassen() { setze("verlassen"); },
    pause(ms) {
      return new Promise((fertig) => {
        if (ende) { fertig(); return; }
        const uhr = setTimeout(() => weckt(), ms);
        weckt = () => { clearTimeout(uhr); weckt = null; fertig(); };
      });
    },
  };
}

/**
 * Sendet die Buchung und wartet, solange kein Platz frei ist.
 *
 * `sende()` führt genau EINE Anfrage aus und liefert `{ r, d }` (Antwort und gelesener Inhalt); ein geworfener Fehler
 * geht unverändert an den Aufrufer. Ergebnis ist die letzte Antwort, dazu `ende`: null (regulär), "beendet",
 * "verlassen" oder "abgelaufen". In den drei letzten Fällen ist nachweislich nichts beauftragt.
 * `onPhase` meldet "wartet" (kein Platz) und "bucht" (Anfrage angenommen) für die Anzeige.
 */
export async function bucheSobaldPlatzFrei(sende, { steuerung, onPhase = () => {}, jetzt = Date.now, zufall = Math.random } = {}) {
  const beginn = jetzt();
  for (;;) {
    const uhr = setTimeout(() => onPhase("bucht"), ANGENOMMEN_NACH_MS);
    let antwort;
    try { antwort = await sende(); } finally { clearTimeout(uhr); }
    if (!istKeinPlatzFrei(antwort.r.status, antwort.d)) return { ...antwort, ende: null };
    if (steuerung.ende) return { ...antwort, ende: steuerung.ende };
    const pause = pauseMs(antwort.d, zufall);
    if (jetzt() - beginn + pause > WARTEN_HOECHSTENS_MS) return { ...antwort, ende: "abgelaufen" };
    onPhase("wartet");
    await steuerung.pause(pause);
    if (steuerung.ende) return { ...antwort, ende: steuerung.ende };
    // Nach der Pause erneut messen: ein zugeklapptes Gerät hält die Uhr der Pause an, nicht die Zeit.
    if (jetzt() - beginn > WARTEN_HOECHSTENS_MS) return { ...antwort, ende: "abgelaufen" };
  }
}

export const WARTEN_TEXT = Object.freeze({
  knopf: "Wartet auf einen freien Platz…",
  hinweis: "Gerade buchen sehr viele Kunden gleichzeitig. Ihre Buchung wird automatisch gesendet, sobald ein Platz frei ist. Bitte lassen Sie diese Seite geöffnet.",
  beenden: "Nicht weiter warten",
  endet: "Warten wird beendet…",
});
