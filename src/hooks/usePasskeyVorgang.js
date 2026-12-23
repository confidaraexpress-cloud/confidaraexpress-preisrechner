import { useCallback, useEffect, useRef, useState } from "react";
import { PASSKEY_HINWEIS_NACH_MS } from "../utils/webauthn.mjs";

/* ── Eine laufende Passkey-Anfrage (Anmeldung, Bestätigung kritischer Aktionen, Einrichtung) ─────────────────────────
   Wie lange die Anfrage dauert, bestimmt nicht diese Seite: Der Browser wartet auf das Gerät, und eine
   Passwort-Manager-Erweiterung kann die Anfrage vorher übernehmen und in einem eigenen Fenster festhalten
   (Vorfall 2026-12-23). Deshalb ist das Warten immer abbrechbar und nach einigen Sekunden erklärt.

   ausfuehren(aufruf)  ruft aufruf(signal) auf und liefert dessen Ergebnis
   abbrechen()         beendet das Warten sofort; der Aufruf wirft dann einen Fehler mit selbstAbgebrochen = true
   wartet / hinweis    für die Anzeige: Anfrage läuft / Erklärung zeigen */
export function usePasskeyVorgang() {
  const [wartet, setWartet] = useState(false);
  const [hinweis, setHinweis] = useState(false);
  const regler = useRef(null);

  const abbrechen = useCallback(() => { regler.current?.abort(); }, []);

  const ausfuehren = useCallback(async (aufruf) => {
    regler.current?.abort();
    const eigener = new AbortController();
    regler.current = eigener;
    setWartet(true);
    setHinweis(false);
    const uhr = setTimeout(() => setHinweis(true), PASSKEY_HINWEIS_NACH_MS);
    try {
      return await aufruf(eigener.signal);
    } finally {
      clearTimeout(uhr);
      if (regler.current === eigener) { regler.current = null; setWartet(false); setHinweis(false); }
    }
  }, []);

  // Seite verlassen: keine Anfrage im Hintergrund weiterlaufen lassen.
  useEffect(() => () => { regler.current?.abort(); }, []);

  return { wartet, hinweis, ausfuehren, abbrechen };
}
