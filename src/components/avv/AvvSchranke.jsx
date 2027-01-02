import React, { Suspense, useEffect, useRef, useState } from "react";
import { getAvvStand, setAvvHandler } from "../../api/avvApi";
import { AVV_CODES, avvEntscheidung, normalizeAvvStand } from "../../utils/avvView.mjs";

const ladeDialog = () => import("./AvvDialog");
const AvvDialog = React.lazy(ladeDialog);

/* ── Schranke vor neuen Angaben zu Empfängern ────────────────────────────────
   Einmal im Kundenbereich eingebunden. Vor Auftrag, Lieferschein und Kontakt fragt sie den Server, ob die Vereinbarung
   zur Auftragsverarbeitung bestätigt ist, und öffnet sonst den Dialog — bevor jemand etwas eingibt. Ein freier Bereich
   wird gemerkt; ändert sich das, lehnt der Server ab und dieselbe Schranke öffnet sich dann (mitAvv).

   Antwortet der Server nicht rechtzeitig, geht es ohne Dialog weiter: Die Oberfläche sperrt nie auf Verdacht. Dasselbe gilt,
   wenn sich der Dialog nicht laden lässt (Seite vor einer neuen Auslieferung geöffnet): Er wird vor dem Anzeigen geladen,
   damit ein Ladefehler nie die Seite samt Eingaben ersetzt. */
const WARTEN_MS = 6000;

async function ladeStand() {
  try {
    const r = await getAvvStand({ timeoutMs: WARTEN_MS });
    return r.ok ? normalizeAvvStand(await r.json()) : null;
  } catch {
    return null;
  }
}

export function AvvSchranke() {
  const [offen, setOffen] = useState(null);      // { art: "bestaetigen" | "fehlt", scope, stand }
  const wartend = useRef(null);                   // { promise, resolve }
  const frei = useRef(new Set());

  useEffect(() => {
    // ohneDialog: Ergebnis, wenn sich der Dialog nicht laden lässt.
    const oeffne = (ansicht, ohneDialog) => {
      if (wartend.current) return wartend.current.promise;
      let resolve;
      const promise = new Promise((r) => { resolve = r; });
      const w = { promise, resolve };
      wartend.current = w;
      ladeDialog().then(
        () => { if (wartend.current === w) setOffen(ansicht); },
        () => { if (wartend.current === w) wartend.current = null; resolve(ohneDialog); });
      return promise;
    };
    setAvvHandler(async ({ scope = null, code = null, ansehen = false }) => {
      if (wartend.current) return wartend.current.promise;
      if (code) frei.current.delete(scope); // Der Server hat abgelehnt: Ein gemerkter freier Bereich gilt nicht mehr.
      if (!code && !ansehen && frei.current.has(scope)) return true;
      const stand = await ladeStand();
      if (ansehen) return stand && stand.offered ? oeffne({ art: "bestaetigen", scope: null, stand }, null) : false;
      const art = avvEntscheidung(stand, scope);
      if (art === "frei") {
        // Nach einer Ablehnung zählt nur ein ausdrücklich freier Stand, kein fehlender.
        if (code && (!stand || stand.blocked[scope])) return code === AVV_CODES.unavailable ? oeffne({ art: "fehlt", scope, stand }, false) : false;
        if (stand) frei.current.add(scope);
        return true;
      }
      return oeffne({ art, scope, stand }, !code);
    });
    return () => {
      setAvvHandler(null);
      if (wartend.current) { wartend.current.resolve(false); wartend.current = null; }
    };
  }, []);

  const beenden = (bestaetigt) => {
    const w = wartend.current;
    wartend.current = null;
    setOffen(null);
    if (w) w.resolve(bestaetigt);
  };

  if (!offen) return null;
  return (
    <Suspense fallback={null}>
      <AvvDialog art={offen.art} scope={offen.scope} stand={offen.stand} ladeStand={ladeStand}
        onSchliessen={() => beenden(false)} onBestaetigt={() => beenden(true)} />
    </Suspense>
  );
}

export default AvvSchranke;
