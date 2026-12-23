// ── Das gewählte Abholzeitfenster speichern — ohne dass ein Wechsel der Seite es verliert (Befund 2026-12-23) ───────
//
// Vorher lag die Speicheruhr im Abschnitt „Abholtermin“ (Schritt 1). „Weiter“ baute ihn ab, und eine Auswahl aus den
// letzten 600 ms verschwand still: angezeigt und gebucht wurde das vorige Fenster. Auch eine gescheiterte Speicherung
// blieb ohne Folgen. Deshalb gehört das Speichern jetzt der Buchungsseite:
//
//   setze(auftrag)  merkt sich die letzte Auswahl und sendet sie nach kurzer Ruhe (der Regler meldet jeden Schritt).
//   sofort()        sendet, was noch aussteht oder gescheitert ist, und sagt, ob der Server den letzten Stand hat.
//                   Die Buchung wartet darauf; bei `false` wird nichts gebucht.
//
// Es läuft immer nur EINE Anfrage: zwei gleichzeitige könnten in umgekehrter Reihenfolge ankommen, und die ältere
// Auswahl stünde am Ende im Entwurf. Was währenddessen gewählt wird, geht danach hinaus.
//
// Die Buchung selbst nennt dem Server das angezeigte Fenster zusätzlich ausdrücklich (`pickupWindow` in /book,
// utils/pickupContractView.mjs) — der Entwurf ist das Gedächtnis für ein erneutes Öffnen, nicht der Beleg der Bestellung.

export const SPEICHERN_NACH_MS = 600;

const schluesselVon = (a) => [a.ceShipmentId, a.offerId ?? "", a.pickupTimeFrom ?? "", a.pickupTimeUntil ?? ""].join("|");

/**
 * @param {(auftrag: object) => Promise<{ok: boolean}>} speichere  genau eine Anfrage
 * @param {{ onStatus?: (s: "saving"|"saved"|"error") => void, verzoegerungMs?: number }} [optionen]
 */
export function pickupWindowSaver(speichere, { onStatus = () => {}, verzoegerungMs = SPEICHERN_NACH_MS } = {}) {
  let auswahl = null;      // der zuletzt gewählte Stand
  let bestaetigt = null;   // Schlüssel des Standes, den der Server zuletzt bestätigt hat; null = unbekannt
  let status = null;       // HTTP-Status der letzten Antwort; null ohne Antwort
  let uhr = null;
  let laeuft = null;

  const steht = () => auswahl === null || schluesselVon(auswahl) === bestaetigt;
  const haltUhr = () => { clearTimeout(uhr); uhr = null; };

  async function sende() {
    let ok = true;
    onStatus("saving");
    while (!steht()) {
      const dieser = auswahl;
      const schluessel = schluesselVon(dieser);
      try { const r = await speichere(dieser); ok = !!(r && r.ok); status = r?.status ?? null; } catch { ok = false; status = null; }
      // Nach einem Fehler ist offen, was im Entwurf steht (die Antwort kann verloren gegangen sein).
      bestaetigt = ok ? schluessel : null;
      // Wurde inzwischen etwas anderes gewählt, zählt nur noch dessen Ergebnis.
      if (!ok && auswahl === dieser) break;
    }
    laeuft = null;
    onStatus(ok ? "saved" : "error");
    return ok;
  }

  function sofort() {
    haltUhr();
    if (!laeuft) {
      if (steht()) return Promise.resolve(true);
      laeuft = sende();
    }
    return laeuft;
  }

  return {
    /** Die Auswahl des Kunden; `null` verwirft sie (ein Tarif ohne Wahl). */
    setze(auftrag) {
      haltUhr();
      auswahl = auftrag;
      if (!steht() && !laeuft) uhr = setTimeout(sofort, verzoegerungMs);
    },
    sofort,
    /** Status der letzten Antwort. 404 heißt: diesen Entwurf gibt es nicht (mehr), etwa weil er schon gebucht ist. */
    get letzterStatus() { return status; },
  };
}
