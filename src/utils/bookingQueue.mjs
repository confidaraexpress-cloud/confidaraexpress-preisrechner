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
// einer Stunde wird nicht mehr gesendet. Bis 2026-12-23 waren es zehn Minuten — zu wenig für Tarife, die der Server nur
// einzeln buchen kann, und für viele Buchungen zugleich. Damit in einem vergessenen, danach aufgeweckten Fenster keine
// Buchung entsteht, mit der niemand mehr rechnet, endet das Warten auch dann, wenn das Gerät geruht hat: eine Pause
// von Sekunden hat dann Minuten gedauert (UNTERBROCHEN_AB_MS). Ein Tab im Hintergrund ist keine Unterbrechung — der
// Browser weckt ihn etwa einmal je Minute.
//
// OHNE VERBINDUNG WIRD NICHT GESENDET: Nach dem Aufwecken eines Geräts endet die Pause oft, bevor das WLAN steht. Der
// Versuch scheiterte dann sofort — und ein geworfener Fehler heißt immer „Ausgang offen“. Solange der Browser keine
// Verbindung meldet, wird deshalb weiter gewartet, und die erste Anfrage geht gar nicht erst hinaus. Bricht eine erneute
// Anfrage trotzdem früh ab, trägt der Fehler `nachWarten`: ob sie angenommen wurde, ist offen (utils/bookingErrors.mjs,
// WARTEN_UNTERBROCHEN). Lief sie schon länger, war sie angenommen — dann gilt der übliche Text.
//
// Der zentrale API-Client bleibt ohne Wiederholung (api/client.js): Die Regel gilt nur für diesen einen Fall.

export const KEIN_PLATZ_CODE = "BOOKING_CAPACITY_REACHED";

/** Länger wartet eine Buchung nicht auf einen Platz. */
export const WARTEN_HOECHSTENS_MS = 60 * 60 * 1000;

/** So viel länger als geplant darf eine Pause dauern; darüber hat das Gerät geruht oder der Browser den Tab angehalten. */
export const UNTERBROCHEN_AB_MS = 5 * 60 * 1000;

/**
 * So lange nach einem erneuten Senden bleibt die Warteanzeige stehen. Ohne Platz antwortet der Server sofort — vor der
 * Zulassung liegen aber Netzlaufzeit und die Anmeldung, die im Andrang bis zu fünf Sekunden auf eine Datenbankverbindung
 * wartet. Erst danach ist belegt, dass die Buchung angenommen ist und ausgeführt wird.
 */
export const ANGENOMMEN_NACH_MS = 8000;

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
 * geht an den Aufrufer, bei frühem Abbruch nach einer Wartezeit mit dem Merkmal `nachWarten`. Ergebnis ist die letzte Antwort, dazu `ende`: null (regulär), "beendet",
 * "verlassen", "abgelaufen" oder "ohneVerbindung". Außer bei null ist nachweislich nichts beauftragt.
 * `onPhase` meldet "wartet" (kein Platz) und "bucht" (Anfrage angenommen) für die Anzeige. `online` sagt, ob der Browser
 * eine Verbindung hat; `nochDa`, ob der Kunde noch auf der Buchungsseite ist — die Adresse wechselt beim Verlassen
 * sofort, die Seite selbst wird erst abgebaut, wenn die nächste geladen ist.
 */
export async function bucheSobaldPlatzFrei(sende, {
  steuerung, onPhase = () => {}, jetzt = Date.now, zufall = Math.random, online = () => true, nochDa = () => true,
} = {}) {
  if (steuerung?.ende) return { r: null, d: null, ende: steuerung.ende }; // vor der ersten Anfrage verlassen oder beendet
  if (!online()) return { r: null, d: null, ende: "ohneVerbindung" };
  const beginn = jetzt();
  let gewartet = false;
  for (;;) {
    const uhr = gewartet ? setTimeout(() => onPhase("bucht"), ANGENOMMEN_NACH_MS) : null;
    const gesendet = jetzt();
    let antwort;
    try { antwort = await sende(); } catch (e) {
      throw gewartet && jetzt() - gesendet < ANGENOMMEN_NACH_MS ? Object.assign(new Error(`Verbindung nach dem Warten abgebrochen: ${e?.message ?? e}`, { cause: e }), { nachWarten: true }) : e;
    } finally { clearTimeout(uhr); }
    if (!istKeinPlatzFrei(antwort.r.status, antwort.d)) return { ...antwort, ende: null };
    if (steuerung.ende) return { ...antwort, ende: steuerung.ende };
    const pause = pauseMs(antwort.d, zufall);
    if (jetzt() - beginn + pause > WARTEN_HOECHSTENS_MS) return { ...antwort, ende: "abgelaufen" };
    gewartet = true;
    onPhase("wartet");
    do {
      const pausiertUm = jetzt();
      await steuerung.pause(pause);
      if (steuerung.ende) return { ...antwort, ende: steuerung.ende };
      if (!nochDa()) return { ...antwort, ende: "beendet" };
      // Nach der Pause erneut messen: ein zugeklapptes Gerät hält die Uhr der Pause an, nicht die Zeit.
      const geruht = jetzt() - pausiertUm - pause > UNTERBROCHEN_AB_MS;
      if (geruht || jetzt() - beginn > WARTEN_HOECHSTENS_MS) return { ...antwort, ende: online() ? "abgelaufen" : "ohneVerbindung" };
    } while (!online());
  }
}

export const WARTEN_TEXT = Object.freeze({
  knopf: "Wartet auf einen freien Platz…",
  hinweis: "Gerade ist kein Buchungsplatz frei. Ihre Buchung wird automatisch gesendet, sobald ein Platz frei ist. Bitte lassen Sie diese Seite geöffnet.",
  beenden: "Nicht weiter warten",
  endet: "Warten wird beendet…",
});
