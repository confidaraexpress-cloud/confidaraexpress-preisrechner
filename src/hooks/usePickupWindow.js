// Das Abholzeitfenster der Buchungsseite: laden, wählen, speichern — an EINER Stelle, solange die Seite offen ist.
//
// Vorher tat das der Abschnitt „Abholtermin" (components/booking/PickupWindowModule.jsx). Er lebt aber nur in Schritt 1,
// und daraus entstanden drei Lücken derselben Art (Befund 2026-12-23) — angezeigt, gewählt und gebucht wurden
// verschiedene Fenster:
//   • „Weiter" kurz nach einer Änderung verwarf die Auswahl, bevor sie gespeichert war;
//   • wer in Schritt 2 eine andere Seite öffnete und zurückkam, landete wieder in Schritt 2 — das gespeicherte Fenster
//     wurde dort nie geladen, die Seite zeigte still das volle;
//   • eine gescheiterte Speicherung blieb ohne Folgen für die Buchung.
//
// Geladen wird je Entwurf und Angebot einmal, unabhängig vom Schritt (GET: ein Wunsch zu einem anderen Tarif kommt leer
// zurück). Bis dahin — und nach einem Ladefehler — ist die Buchung gesperrt (`pickupWindowBlocksBooking`). Nach einem
// Fehler laden `ladeErneut` und die Rückkehr auf Schritt 1 es erneut. 404 ist kein Ladefehler: diesen Entwurf gibt es
// nicht mehr, etwa weil seine Buchung gerade läuft oder ihr Ausgang offen ist. Dann sperrt hier nichts — die Antwort der
// Buchung sagt dem Kunden, was gilt („Zu meinen Sendungen“); ein stummer Knopf lüde zu einer zweiten Sendung ein.
// Wurde jene Buchung vor der Bestellung zurückgenommen, gibt es den Entwurf wieder, samt gespeicherter Auswahl: `anzeigeGilt`
// liest ihn deshalb vor dem Absenden noch einmal.
// Ein Tarif ohne Wahl lädt nichts, sperrt nichts und verwirft eine Auswahl, die zu einem anderen gehörte.
import { useEffect, useRef, useState } from "react";
import { getDraftPickupWindow, saveDraftPickupWindow, token } from "../api/client";
import { toHHMM } from "../utils/pickupWindowClient";
import { pickupTimeProfileOf, PICKUP_PROFILE } from "../utils/pickupContractView.mjs";
import { pickupWindowSaver } from "../utils/pickupWindowSaver.mjs";

// Die letzte Speicherung einer verlassenen Buchungsseite. Wer dasselbe Angebot sofort wieder öffnet, lädt erst danach —
// sonst überholte das Laden das Speichern und zeigte den vorigen Stand. Scheitert nie (saver.sofort liefert true/false).
let nochUnterwegs = Promise.resolve(true);

const FERTIG = Object.freeze({ loading: false, error: false });
const LAEDT = Object.freeze({ loading: true, error: false });
const FEHLER = Object.freeze({ loading: false, error: true });
const KEIN_ENTWURF = Object.freeze({ loading: false, error: false, keinEntwurf: true });

/** Der gespeicherte Stand: { hydration, fenster } — `null`, wenn die Anmeldung fehlt (zentraler Auth-Redirect). */
async function liesFenster(ceShipmentId, offerId) {
  try {
    const r = await getDraftPickupWindow(ceShipmentId, offerId);
    if (r.status === 401 || r.status === 403) return null;
    const d = await r.json().catch(() => null);
    // Ohne lesbare Antwort weiß die Seite nichts über den Entwurf — auch eine 404 zählt nur vom Server selbst.
    if (!d || typeof d !== "object" || (!r.ok && r.status !== 404)) return { hydration: FEHLER, fenster: null };
    if (!r.ok) return { hydration: KEIN_ENTWURF, fenster: null };
    const from = toHHMM(d.pickupTimeFrom), until = toHHMM(d.pickupTimeUntil);
    return { hydration: FERTIG, fenster: from && until ? { from, until } : null }; // NULL/NULL → volles Fenster
  } catch { return { hydration: FEHLER, fenster: null }; }
}

/**
 * @returns {{ pickupWindow: {from: string, until: string}|null, waehle: Function, hydration: object, ladeErneut: Function,
 *             anzeigeGilt: Function, saveState: string, saver: object }}
 *   `pickupWindow` null heißt: das volle Fenster des Tarifs.
 */
export function usePickupWindow({ tariff, ceShipmentId, step }) {
  const adjustable = pickupTimeProfileOf(tariff).kind === PICKUP_PROFILE.ADJUSTABLE;
  const offerId = typeof tariff?.offerId === "string" && tariff.offerId !== "" ? tariff.offerId : undefined;

  const [pickupWindow, setPickupWindow] = useState(null);
  const [hydration, setHydration] = useState(adjustable ? LAEDT : FERTIG);
  const [saveState, setSaveState] = useState("idle"); // idle|saving|saved|error
  const [versuch, setVersuch] = useState(0);
  const saverRef = useRef(null);
  if (saverRef.current === null) saverRef.current = pickupWindowSaver(saveDraftPickupWindow, { onStatus: setSaveState });
  const saver = saverRef.current;

  useEffect(() => {
    setPickupWindow(null);
    if (!adjustable) { setHydration(FERTIG); saver.setze(null); return undefined; }
    let gilt = true;
    setHydration(LAEDT);
    nochUnterwegs
      .then(() => (gilt ? liesFenster(ceShipmentId, offerId) : null))
      .then((stand) => {
        if (!gilt || !stand) return;
        setPickupWindow(stand.fenster);
        setHydration(stand.hydration);
      });
    return () => { gilt = false; };
  }, [adjustable, ceShipmentId, offerId, versuch, saver]);

  const vorherigerSchritt = useRef(step);
  useEffect(() => {
    const zurueck = step === 1 && vorherigerSchritt.current !== 1;
    vorherigerSchritt.current = step;
    if (zurueck && hydration.error) setVersuch((n) => n + 1);
  }, [step, hydration.error]);

  // Wer die Buchungsseite verlässt, nimmt seine letzte Auswahl mit: im Angebotsvergleich und beim erneuten Öffnen gilt sie.
  // Eine noch laufende Speicherung einer anderen Seite bleibt abzuwarten. Ohne Anmeldung geht nichts hinaus: die
  // Ablehnung träfe sonst die Abmeldung oder eine inzwischen neue Sitzung.
  useEffect(() => () => {
    if (!token() || saver.letzterStatus === 401 || saver.letzterStatus === 403) { saver.setze(null); return; }
    const vorher = nochUnterwegs, letzte = saver.sofort();
    nochUnterwegs = vorher.then(() => letzte);
  }, [saver]);

  const waehle = (neu) => {
    setPickupWindow(neu);
    if (hydration.keinEntwurf) setHydration(FERTIG); // die eigene Wahl gilt und wird vor der Buchung gespeichert
    saver.setze({ ceShipmentId, offerId, pickupTimeFrom: neu ? neu.from : null, pickupTimeUntil: neu ? neu.until : null });
  };

  const ladeErneut = () => setVersuch((n) => n + 1);
  /** Vor dem Absenden: true, wenn das angezeigte Fenster gilt. Sonst zeigt die Seite den gespeicherten Stand und sendet nichts. */
  const anzeigeGilt = async () => {
    if (!hydration.keinEntwurf) return true;
    const stand = await liesFenster(ceShipmentId, offerId);
    if (!stand) return false;
    setPickupWindow(stand.fenster);
    setHydration(stand.hydration);
    return stand.hydration.error !== true && stand.fenster === null;
  };
  return { pickupWindow, waehle, hydration, ladeErneut, anzeigeGilt, saveState, saver };
}
