import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import { confirmedSingleShipment } from "../utils/shipmentIdFilter.mjs";

// „Sendungen“ mit genau einer Sendung (?id=…): der Weg aus einem Auftrag oder aus der Übersicht. Wie beim
// Kennzahlfilter gilt nur eine Antwort, die den Filter bestätigt — sonst steht „nicht verfügbar“ statt einer
// ungefilterten Liste unter dem Filterhinweis.
const LEER = Object.freeze({ id: null, status: "idle", shipments: [] });

/** Genau diese Zeile frisch vom Server, oder null — nie eine andere und nie eine Meldung (Hintergrundabruf). */
export async function holeSendungszeile(id) {
  try {
    const r = await apiFetch(`/kunde/shipments?id=${encodeURIComponent(id)}`, { auth: true });
    return r.ok ? confirmedSingleShipment(await r.json(), String(id))?.[0] ?? null : null;
  } catch { return null; }
}

export function useEinzelneSendung(id) {
  const lauf = useRef(0);
  const [stand, setStand] = useState(LEER);

  const laden = useCallback(async () => {
    const seq = ++lauf.current;
    if (!id) { setStand(LEER); return; }
    setStand({ id, status: "loading", shipments: [] });
    try {
      const r = await apiFetch(`/kunde/shipments?id=${encodeURIComponent(id)}`, { auth: true });
      if (seq !== lauf.current) return;
      if (!r.ok) {
        if (r.status !== 401 && r.status !== 403) setStand({ id, status: r.status === 400 ? "unavailable" : "error", shipments: [] });
        return;
      }
      const d = await r.json();
      if (seq !== lauf.current) return;
      const shipments = confirmedSingleShipment(d, id);
      setStand(shipments ? { id, status: "ready", shipments } : { id, status: "unavailable", shipments: [] });
    } catch {
      if (seq === lauf.current) setStand({ id, status: "error", shipments: [] });
    }
  }, [id]);

  useEffect(() => { laden(); }, [laden]);

  // Eine Änderung an der Zeile (Stornierungsanfrage) sofort zeigen, bis der Server sie bestätigt.
  const anpassen = useCallback((fn) => setStand((s) => ({ ...s, shipments: s.shipments.map(fn) })), []);

  return { ...(stand.id === id ? stand : { id, status: id ? "loading" : "idle", shipments: [] }), laden, anpassen };
}
