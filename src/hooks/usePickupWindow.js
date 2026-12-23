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
// Fehler versucht die Rückkehr auf Schritt 1 es erneut. Ein Tarif ohne Wahl lädt nichts, sperrt nichts und verwirft
// eine Auswahl, die zu einem anderen gehörte.
import { useEffect, useRef, useState } from "react";
import { getDraftPickupWindow, saveDraftPickupWindow } from "../api/client";
import { toHHMM } from "../utils/pickupWindowClient";
import { pickupTimeProfileOf, PICKUP_PROFILE } from "../utils/pickupContractView.mjs";
import { pickupWindowSaver } from "../utils/pickupWindowSaver.mjs";

// Die letzte Speicherung einer verlassenen Buchungsseite. Wer dasselbe Angebot sofort wieder öffnet, lädt erst danach —
// sonst überholte das Laden das Speichern und zeigte den vorigen Stand. Scheitert nie (saver.sofort liefert true/false).
let nochUnterwegs = Promise.resolve(true);

const FERTIG = Object.freeze({ loading: false, error: false });
const LAEDT = Object.freeze({ loading: true, error: false });
const FEHLER = Object.freeze({ loading: false, error: true });

/**
 * @returns {{ pickupWindow: {from: string, until: string}|null, waehle: Function, hydration: object, saveState: string, saver: object }}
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
      .then(() => (gilt ? getDraftPickupWindow(ceShipmentId, offerId) : { status: 401 }))
      .then(async (r) => {
        if (!gilt || r.status === 401 || r.status === 403) return; // zentraler Auth-Redirect
        const d = await r.json().catch(() => null);
        if (!gilt) return;
        if (!r.ok) { setHydration(FEHLER); return; }
        const from = toHHMM(d?.pickupTimeFrom), until = toHHMM(d?.pickupTimeUntil);
        setPickupWindow(from && until ? { from, until } : null); // NULL/NULL → volles Fenster
        setHydration(FERTIG);
      })
      .catch(() => { if (gilt) setHydration(FEHLER); });
    return () => { gilt = false; };
  }, [adjustable, ceShipmentId, offerId, versuch, saver]);

  const vorherigerSchritt = useRef(step);
  useEffect(() => {
    const zurueck = step === 1 && vorherigerSchritt.current !== 1;
    vorherigerSchritt.current = step;
    if (zurueck && hydration.error) setVersuch((n) => n + 1);
  }, [step, hydration.error]);

  // Wer die Buchungsseite verlässt, nimmt seine letzte Auswahl mit: im Angebotsvergleich und beim erneuten Öffnen gilt sie.
  useEffect(() => () => { nochUnterwegs = saver.sofort(); }, [saver]);

  const waehle = (neu) => {
    setPickupWindow(neu);
    saver.setze({ ceShipmentId, offerId, pickupTimeFrom: neu ? neu.from : null, pickupTimeUntil: neu ? neu.until : null });
  };

  return { pickupWindow, waehle, hydration, saveState, saver };
}
