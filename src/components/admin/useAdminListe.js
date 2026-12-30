import { useCallback, useEffect, useRef, useState } from "react";
import { selectListHasMore, selectListTotal } from "../../utils/adminOverview.mjs";

/* Lädt eine Seite einer Adminliste. `schluessel` steht für Filter und Seite: ändert er sich, lädt die Liste neu und eine
   noch laufende ältere Antwort wird verworfen. „Aktualisieren“ mit demselben Schlüssel lässt die Zeilen stehen; scheitert
   es, bleiben sie mit ihrem Zeitpunkt (`veraltetSeit`) — ein Fehler ist nie ein Leerzustand.
   `abfrage` liefert die Antwort oder null, wenn die Seite den Filter selbst gewechselt hat. */
export function useAdminListe({ schluessel, abfrage, zeilen, weiteres, fehlerText, seite, proSeite }) {
  const [stand, setStand] = useState({ schluessel: null, zeit: null, rows: [], total: null, hasMore: false, weiteres: null });
  const [lauf, setLauf] = useState({ schluessel: null, laedt: true, fehler: "" });
  const nummer = useRef(0);
  const aufruf = useRef(null);
  aufruf.current = { abfrage, zeilen, weiteres, fehlerText, seite, proSeite };

  const neuLaden = useCallback(async () => {
    const nr = ++nummer.current;
    const gilt = () => nr === nummer.current;
    const a = aufruf.current;
    setLauf((v) => ({ schluessel, laedt: true, fehler: v.schluessel === schluessel ? v.fehler : "" }));
    let fehler = "";
    try {
      const r = await a.abfrage();
      if (!gilt() || r === null) return;
      if (r.ok) {
        const d = await r.json();
        if (!gilt()) return;
        const rows = a.zeilen(d);
        const total = selectListTotal(d);
        setStand({
          schluessel, zeit: Date.now(), rows, total,
          hasMore: selectListHasMore(d, rows.length, a.seite, a.proSeite, total),
          weiteres: a.weiteres ? a.weiteres(d) : null,
        });
      } else if (r.status === 401 || r.status === 403) {
        return; // Abmeldung oder Weiterleitung übernimmt apiFetch.
      } else {
        fehler = a.fehlerText(r.status);
      }
    } catch {
      fehler = a.fehlerText(0);
    }
    if (gilt()) setLauf({ schluessel, laedt: false, fehler });
  }, [schluessel]);

  useEffect(() => {
    neuLaden();
    return () => { nummer.current += 1; };
  }, [neuLaden]);

  const vorhanden = stand.schluessel === schluessel;
  const fertig = lauf.schluessel === schluessel && !lauf.laedt;
  const fehler = lauf.schluessel === schluessel ? lauf.fehler : "";
  return {
    rows: vorhanden ? stand.rows : [],
    total: vorhanden ? stand.total : null,
    hasMore: vorhanden && stand.hasMore,
    weiteres: vorhanden ? stand.weiteres : null,
    laedt: !fertig,
    erstesLaden: !vorhanden && !fertig,
    fehler: vorhanden ? "" : fehler,
    veraltetSeit: vorhanden && fehler ? stand.zeit : null,
    neuLaden,
  };
}
