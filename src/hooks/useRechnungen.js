import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../api/client";
import {
  confirmedInvoicePage, invoiceFilterParts, invoiceListView, isInvoiceFilter, mergeFirstInvoicePage, LOAD_ERROR_TEXT,
} from "../utils/customerInvoiceView.mjs";

// Rechnungen des Kontos für Übersicht und Rechnungsliste: alle Rechnungen seitenweise, die Summe des Servers und — mit
// Filter — dessen eigene Liste. Was die Liste daraus zeigt, entscheidet invoiceListView (customerInvoiceView.mjs).
//
// Jede Antwort gehört zu einem Lauf: `invoicesReq` für die Gesamtliste, `filterReq` für die gefilterte. Eine überholte
// Antwort wird verworfen. Ohne das hängte „Weitere laden“ seine Seite 3 an eine Liste, die das Aktualisieren gerade auf
// Seite 1 zurückgesetzt hat, und Seite 2 fehlte.
const LISTE = Object.freeze({ status: "loading", invoices: [], cursor: null });
const OHNE_FILTER = Object.freeze({ key: null, status: "idle", invoices: [], cursor: null, total: null });
const MEHR_FEHLER = "Weitere Rechnungen konnten nicht geladen werden. Bitte versuchen Sie es erneut.";
const abgemeldet = (e) => e?.status === 401 || e?.status === 403;   // apiFetch meldet dann zentral ab

// `open_amounts=1`: Rechnungsbetrag und offener Rest stehen getrennt in der Antwort. Ohne die Angabe nennt der Server für
// ältere Fassungen des Portals nur den Rest; ein Server, der sie nicht kennt, übergeht sie.
async function hole(query) {
  const r = await apiFetch(`/kunde/invoices?${query}&open_amounts=1`, { auth: true });
  if (!r.ok) { const e = new Error(String(r.status)); e.status = r.status; throw e; }
  return r.json();
}

const filterQuery = (filter) => {
  const { status, currency } = invoiceFilterParts(filter);
  return `status=${encodeURIComponent(status)}${currency ? `&currency=${encodeURIComponent(currency)}` : ""}`;
};

export function useRechnungen(filter) {
  const invoicesReq = useRef(0);
  const filterReq = useRef(0);
  const [liste, setListe] = useState(LISTE);
  const [summary, setSummary] = useState(null);
  const [gefiltert, setGefiltert] = useState(OHNE_FILTER);
  const [refreshError, setRefreshError] = useState(false);
  const [mehrLaedt, setMehrLaedt] = useState(false);
  const [mehrFehler, setMehrFehler] = useState("");

  const laden = useCallback(async () => {
    const seq = ++invoicesReq.current;
    setListe((l) => ({ ...l, status: "loading" }));
    setMehrFehler("");
    try {
      const d = await hole("limit=50");
      if (seq !== invoicesReq.current) return;
      setListe({ status: "ready", invoices: d.invoices || [], cursor: d.nextCursor ?? null });
      setSummary(d.summary || null);
      setRefreshError(false);
    } catch (e) {
      if (seq === invoicesReq.current && !abgemeldet(e)) setListe((l) => ({ ...l, status: "error" }));
    }
  }, []);

  // Eine Liste mit Statusfilter. Bestätigt der Server ihn nicht (älterer Stand ohne ?status=, auch 400), gilt der
  // geladene Teil der Gesamtliste — die Oberfläche nennt ihn als Teil. `still`: die sichtbaren Zeilen bleiben bis zur
  // Antwort stehen (Aktualisieren), statt durch den Ladezustand ersetzt zu werden.
  const ladeFilter = useCallback(async (key, { still = false } = {}) => {
    if (!isInvoiceFilter(key)) return true;
    const seq = ++filterReq.current;
    if (!still) setGefiltert({ ...OHNE_FILTER, key, status: "loading" });
    setMehrFehler("");
    try {
      const d = await hole(`${filterQuery(key)}&limit=50`);
      if (seq !== filterReq.current) return true;
      const seite = confirmedInvoicePage(d, key);
      setGefiltert(seite ? { key, status: "ready", ...seite } : { ...OHNE_FILTER, key, status: "partial" });
      if (seite && d.summary) setSummary(d.summary);
      return true;
    } catch (e) {
      if (seq !== filterReq.current || abgemeldet(e)) return true;
      if (e?.status === 400) setGefiltert({ ...OHNE_FILTER, key, status: "partial" });
      else if (!still) setGefiltert({ ...OHNE_FILTER, key, status: "error" });
      return e?.status === 400;
    }
  }, []);

  useEffect(() => {
    if (isInvoiceFilter(filter)) { ladeFilter(filter); return; }
    filterReq.current++;
    setGefiltert(OHNE_FILTER);
    setMehrFehler("");
  }, [filter, ladeFilter]);

  // Erste Seite frisch holen, ohne nachgeladene Seiten wegzuklappen. Der Knopf (`silent: false`) meldet einen
  // Fehlschlag, das zurückhaltende Auto-Aktualisieren der Liste bleibt still.
  const aktualisieren = useCallback(async (opts) => {
    const still = !(opts && opts.silent === false);
    const seq = ++invoicesReq.current;
    const [gesamt, filterOk] = await Promise.all([
      hole("limit=50").then((d) => {
        if (seq !== invoicesReq.current) return true;
        setListe((l) => ({ status: "ready", ...mergeFirstInvoicePage(l, { invoices: d.invoices, cursor: d.nextCursor }) }));
        setSummary(d.summary || null);
        return true;
      }, (e) => abgemeldet(e)),
      ladeFilter(filter, { still: true }),
    ]);
    if (gesamt && filterOk) setRefreshError(false);
    else if (!still) setRefreshError(true);
  }, [filter, ladeFilter]);

  // Weitere Seite der Liste, die gerade gezeigt wird. Anfügen, nie ersetzen; der Cursor bleibt undeutbar.
  const mehrLaden = useCallback(async () => {
    const imFilter = isInvoiceFilter(filter) && gefiltert.key === filter && gefiltert.status === "ready";
    const cursor = imFilter ? gefiltert.cursor : liste.cursor;
    if (!cursor || mehrLaedt) return;
    const zaehler = imFilter ? filterReq : invoicesReq;
    const seq = zaehler.current;
    setMehrLaedt(true);
    setMehrFehler("");
    try {
      const d = await hole(`${imFilter ? `${filterQuery(filter)}&` : ""}limit=50&cursor=${encodeURIComponent(cursor)}`);
      if (seq !== zaehler.current) return;
      if (imFilter) {
        const seite = confirmedInvoicePage(d, filter);
        if (!seite) throw new Error("filter");
        setGefiltert((g) => ({ ...g, invoices: [...g.invoices, ...seite.invoices], cursor: seite.cursor, total: seite.total }));
      } else {
        setListe((l) => ({ ...l, invoices: [...l.invoices, ...(d.invoices || [])], cursor: d.nextCursor ?? null }));
      }
      if (d.summary) setSummary(d.summary);
    } catch (e) {
      if (seq === zaehler.current && !abgemeldet(e)) setMehrFehler(MEHR_FEHLER);
    } finally {
      setMehrLaedt(false);
    }
  }, [filter, gefiltert, liste.cursor, mehrLaedt]);

  // Eine Rechnung nach ihrer Kennung (Benachrichtigung): zuerst in den geladenen Zeilen, sonst Seite für Seite.
  const finden = useCallback(async (id) => {
    const passt = (r) => r && String(r.id) === String(id);
    const geladen = [...gefiltert.invoices, ...liste.invoices].find(passt);
    if (geladen) return geladen;
    let cursor = null;
    for (let seite = 0; seite < 10; seite++) {
      const d = await hole(`limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      const treffer = (d.invoices || []).find(passt);
      if (treffer) return treffer;
      cursor = d.nextCursor ?? null;
      if (!cursor) break;
    }
    return null;
  }, [gefiltert.invoices, liste.invoices]);

  const wiederholen = useCallback(() => {
    laden();
    if (isInvoiceFilter(filter)) ladeFilter(filter);
  }, [filter, laden, ladeFilter]);

  const sicht = invoiceListView({ filter, liste, gefiltert });
  return {
    alle: liste.invoices, status: liste.status, summary, sicht,
    fehler: sicht.status === "error" ? LOAD_ERROR_TEXT : "",
    laden, wiederholen, aktualisieren, refreshError, mehrLaden, mehrLaedt, mehrFehler, finden,
  };
}
