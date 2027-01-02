import React, { useEffect, useState, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { PageHeader } from "../../components/ui/PageHeader";
import { Werte } from "../../components/ui/Werte";
import { EmptyState, NoResultsState, ListSkeleton } from "../../components/ui/StateView";
import { InlineError, InlineSuccess, InventoryDialog } from "../../components/inventory/InventoryShared";
import { OrderCreateForm } from "../../components/inventory/OrderCreateForm";
import { getOrders, createOrder, getOrderShippingPrefill } from "../../api/inventoryApi";
import { avvVorher } from "../../api/avvApi";
import { orderStatusView, formatUnits, inventoryErrorText, isOrderShippable, mapOrderPrefillToShipment, dateShort } from "../../utils/inventoryView.mjs";
// Vorhandener Auflöser aus dem Preisrechner — „DE" ist eine Eingabehilfe, kein
// Text für eine Empfängerzeile. Keine zweite Länderdatenquelle.
import { countryName } from "../../utils/calculatorValidation.mjs";

const PAGE_LIMIT = 25;

/* ── Aufträge ────────────────────────────────────────────────────────────────
   Ein Auftrag hält fest, welche Artikel für welchen Empfänger vorgesehen sind
   — kein Verkaufsauftrag: keine Preise, keine Rechnung, keine Steuer.

   Die Oberfläche vermeidet bewusst Lagerfachsprache („Kommissionierliste",
   „Picking", „Fulfillment"): ConfidaraExpress hat Händler, Maschinenbauer,
   Handwerksbetriebe und Kanzleien als Kunden, und keine dieser Funktionen ist
   in V1 überhaupt vorhanden.

   Beim Anlegen wird Bestand reserviert. Das passiert vollständig serverseitig
   und in EINER Transaktion: ist eine Position nicht deckbar, entsteht gar kein
   Auftrag. Die Anzeige „Verfügbar: X" im Formular ist Orientierung — ob
   reserviert werden darf, entscheidet ausschließlich das Backend.

   Redesign 2026-10: Suche und Status in einer Zeile; im Leerzustand steht die
   Hauptaktion „Auftrag erstellen" GENAU EINMAL (im Leerzustand, nicht
   zusätzlich im Kopf), „Neue Sendung ohne Auftrag" ist eine Textaktion.
   „Versand vorbereiten" bleibt die hervorgehobene Zeilenaktion — als
   Secondary, nicht als gefüllter Primärknopf in jeder Zeile. Statusbegriffe
   stehen ohne Punkt. */
export default function OrdersPage({ utility, onNavigate, onPrepareShipment, initialFilter = null, onFilterApplied }) {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const [nextCursor, setNextCursor] = useState(null);
  const [q, setQ] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");
  // Startfilter aus der Lagerübersicht („Alle offenen Aufträge anzeigen").
  // Beim Mount abgeleitet statt per Effekt nachgereicht — sonst lüde die Seite
  // zweimal, einmal ungefiltert und einmal gefiltert.
  const [statusFilter, setStatusFilter] = useState(["open", "shippable"].includes(initialFilter) ? initialFilter : "");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [preparingId, setPreparingId] = useState(null);

  const seq = useRef(0);

  // Der Startfilter wirkt GENAU EINMAL — danach gehört die Auswahl dem Nutzer.
  useEffect(() => { if (initialFilter && onFilterApplied) onFilterApplied(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);

  const load = useCallback(async (cursor = null) => {
    const meins = ++seq.current;
    if (cursor) setLoadingMore(true); else { setLoading(true); setError(""); }
    try {
      const res = await getOrders({
        limit: PAGE_LIMIT, cursor: cursor || undefined,
        q: debouncedQ || undefined, status: statusFilter || undefined,
      });
      if (seq.current !== meins) return;
      // Ein älterer Serverstand kennt „Noch zu versenden“ nicht: dann gilt „Offen“, und die Auswahl sagt es.
      if (res.status === 400 && statusFilter === "shippable") { setStatusFilter("open"); return; }
      if (!res.ok) { setError(inventoryErrorText(await res.json().catch(() => null), "Die Aufträge konnten nicht geladen werden.")); return; }
      const data = await res.json();
      setItems((cur) => (cursor ? [...cur, ...(data.orders || [])] : (data.orders || [])));
      setNextCursor(data.nextCursor || null);
    } catch {
      if (seq.current === meins) setError("Die Aufträge konnten nicht geladen werden.");
    } finally {
      if (seq.current === meins) { setLoading(false); setLoadingMore(false); }
    }
  }, [debouncedQ, statusFilter]);

  useEffect(() => { load(null); }, [load]);

  const zeigeErfolg = (text) => {
    setSuccess(text);
    setTimeout(() => setSuccess((cur) => (cur === text ? "" : cur)), 5000);
  };

  /* Gibt dem Formular das Ergebnis zurück (`{ ok, body }`), damit es auf einen
     Bestandskonflikt reagieren kann: bei INSUFFICIENT_STOCK benennt es den
     betroffenen Artikel und zieht die angezeigten Bestände nach. Die Mengen
     bleiben unverändert stehen — automatisch etwas anderes zu bestellen, als
     der Nutzer eingetragen hat, wäre keine Hilfe.

     Nach Erfolg geht es auf die Auftragsdetailseite. Der Auftrag ist dort
     vollständig zu sehen (Empfänger, Positionen, Reservierungsstand) und die
     nächste Handlung — „Versand vorbereiten" — steht bereit, ohne dass sie
     jemand ungefragt auslöst. */
  const anlegen = async (payload) => {
    setSaving(true);
    setFormError("");
    try {
      const res = await createOrder(payload);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setFormError(inventoryErrorText(body, "Der Auftrag konnte nicht angelegt werden."));
        return { ok: false, body };
      }
      const data = await res.json();
      setFormOpen(false);
      if (data.order?.id) { navigate(`/inventory/orders/${data.order.id}`); return { ok: true }; }
      // Ohne Auftrags-ID gibt es kein Ziel — dann bleibt die Liste stehen und
      // bestätigt den Vorgang an Ort und Stelle.
      zeigeErfolg(`Auftrag ${data.order?.orderNumber} angelegt. Der Bestand ist reserviert.`);
      await load(null);
      return { ok: true };
    } catch {
      setFormError("Der Auftrag konnte nicht angelegt werden.");
      return { ok: false, body: null };
    }
    finally { setSaving(false); }
  };

  // „Versand vorbereiten": Empfänger und offene Positionen holt der SERVER; der
  // Client baut daraus nur den Prefill und übergibt ihn dem bestehenden
  // Prozess „Neue Sendung". Kein zweiter Versandprozess.
  const versandVorbereiten = async (order) => {
    setPreparingId(order.id);
    setError("");
    try {
      const res = await getOrderShippingPrefill(order.id);
      if (!res.ok) { setError(inventoryErrorText(await res.json().catch(() => null), "Die Versandvorbereitung ist fehlgeschlagen.")); return; }
      const payload = mapOrderPrefillToShipment(await res.json());
      if (!payload) { setError("Die Versandvorbereitung ist fehlgeschlagen."); return; }
      onPrepareShipment?.(payload);
    } catch { setError("Die Versandvorbereitung ist fehlgeschlagen."); }
    finally { setPreparingId(null); }
  };

  const hatFilter = Boolean(debouncedQ || statusFilter);
  // Leere Liste ohne Filter: der Leerzustand trägt die EINE Hauptaktion —
  // derselbe Primärknopf im Kopf darüber wäre eine gleichwertige Dopplung
  // (Auditbefund E09). Der Handler ist in beiden Fällen derselbe.
  const leer = !loading && items.length === 0 && !hatFilter;
  // Ein Auftrag nennt Empfänger: erst die Vereinbarung zur Auftragsverarbeitung, dann das Formular.
  const neuerAuftrag = async () => { if (!(await avvVorher("orders"))) return; setFormError(""); setFormOpen(true); };

  return (
    <div className="page-body">
      <PageHeader
        title="Aufträge"
        subtitle="Verwalten Sie Aufträge mit Artikeln und bereiten Sie daraus direkt Sendungen vor."
        utility={utility}
        actions={!leer && (
          <button type="button" className="btn btn-primary ce-aktion-neu" onClick={neuerAuftrag}>
            Auftrag erstellen
          </button>
        )}
      />

      <InlineSuccess text={success} />
      <InlineError text={error} onRetry={() => load(null)} />

      <div className="ce-toolbar inv-toolbar">
        <div className="inv-toolbar-search">
          <label className="field-label" htmlFor="inv-orders-q">Aufträge durchsuchen</label>
          <input id="inv-orders-q" className="field-input" type="search" placeholder="Nummer, Referenz oder Empfänger"
                 value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="inv-toolbar-filter">
          <label className="field-label" htmlFor="inv-orders-status">Status</label>
          <select id="inv-orders-status" className="field-select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Alle</option>
            <option value="shippable">Noch zu versenden</option>
            <option value="open">Offen</option>
            <option value="partially_shipped">Teilweise versendet</option>
            <option value="shipped">Versendet</option>
            <option value="cancelled">Storniert</option>
          </select>
        </div>
      </div>

      {loading && <ListSkeleton rows={5} label="Aufträge werden geladen" />}

      {leer && (
        /* Ein Auftrag ist kein Pflichtweg — wer nur etwas verschicken will, kommt
           ohne ihn aus. Der zweite Weg steht deshalb NUR hier im leeren Zustand
           und nicht dauerhaft auf der Seite. */
        <EmptyState
          title="Noch keine Aufträge vorhanden"
          text="Erstellen Sie einen Auftrag, wenn Sie Artikel für einen Empfänger reservieren und anschließend gemeinsam versenden möchten."
          action={<button type="button" className="btn btn-primary" onClick={neuerAuftrag}>Auftrag erstellen</button>}
          secondaryAction={onNavigate && (
            <button type="button" className="btn btn-link" onClick={() => onNavigate("new")}>
              Neue Sendung ohne Auftrag
            </button>
          )}
        />
      )}

      {!loading && items.length === 0 && hatFilter && (
        <NoResultsState
          title="Keine Aufträge gefunden"
          text="Für diese Suche oder Filterung gibt es keine Treffer."
          action={<button type="button" className="btn btn-outline" onClick={() => { setQ(""); setStatusFilter(""); }}>Filter zurücksetzen</button>}
        />
      )}

      {!loading && items.length > 0 && (
        <>
          <div className="ce-table-container inv-list-table inv-list-table--auftraege">
            <table className="ce-list-table">
              <caption className="sr-only">Auftragsliste</caption>
              <thead>
                <tr>
                  <th scope="col">Auftragsnummer</th>
                  <th scope="col">Empfänger</th>
                  {/* Drei Zahlen, zwei Bedeutungen: „Positionen" ist ein COUNT
                      über die Auftragspositionen, die beiden anderen sind SUMMEN
                      über Mengen. Ohne das Wort „Einheiten" liest man „1 / 1 / 0"
                      leicht als dreimal dasselbe. */}
                  <th scope="col" className="ce-num">Positionen</th>
                  <th scope="col" className="ce-num">Reservierte Einheiten</th>
                  <th scope="col" className="ce-num">Versendete Einheiten</th>
                  <th scope="col">Status</th>
                  <th scope="col">Erstellt</th>
                  <th scope="col" className="ce-col-actions">Aktionen</th>
                </tr>
              </thead>
              <tbody>
                {items.map((o) => {
                  const [cls, text, roh] = orderStatusView(o.status);
                  return (
                    <tr key={o.id}>
                      <td>
                        <button type="button" className="btn btn-link inv-cell-link" onClick={() => navigate(`/inventory/orders/${o.id}`)}>{o.orderNumber}</button>
                        {o.customerReference && <div className="inv-cell-meta"><Werte>{o.customerReference}</Werte></div>}
                      </td>
                      <td>
                        {o.recipient?.company || o.recipient?.fullName || "—"}
                        <div className="inv-cell-meta">{[o.recipient?.city, o.recipient?.country && countryName(o.recipient.country)].filter(Boolean).join(", ")}</div>
                      </td>
                      <td className="ce-num">{formatUnits(o.itemCount)}</td>
                      <td className="ce-num">{formatUnits(o.openQuantity)}</td>
                      <td className="ce-num">{formatUnits(o.shippedQuantity)}</td>
                      <td>
                        <span className={`badge ${cls}`} title={roh ? `Serverwert: ${roh}` : undefined}>{text}</span>
                      </td>
                      <td className="inv-cell-meta">{dateShort(o.createdAt)}</td>
                      <td className="ce-col-actions">
                        {/* Kein „Öffnen": die Auftragsnummer links ist bereits der
                            Link auf dieselbe Detailseite. Zwei Wege zum selben
                            Ziel in einer Zeile sind keine Wahlfreiheit, sondern
                            Rauschen. */}
                        <div className="inv-row-actions">
                          {isOrderShippable(o) && (
                            <button type="button" className="btn btn-sm btn-outline" disabled={preparingId === o.id}
                                    onClick={() => versandVorbereiten(o)}>
                              {preparingId === o.id ? "Wird vorbereitet …" : "Versand vorbereiten"}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="ce-list-cards inv-list-cards inv-list-cards--auftraege">
            {items.map((o) => {
              const [cls, text, roh] = orderStatusView(o.status);
              return (
                <li key={o.id} className="ce-card inv-card">
                  <div className="inv-card-head">
                    <button type="button" className="btn btn-link inv-card-title" onClick={() => navigate(`/inventory/orders/${o.id}`)}>{o.orderNumber}</button>
                    <span className={`badge ${cls}`} title={roh ? `Serverwert: ${roh}` : undefined}>{text}</span>
                  </div>
                  <div className="inv-cell-meta">
                    {[o.recipient?.company || o.recipient?.fullName || "—", o.recipient?.city,
                       o.recipient?.country && countryName(o.recipient.country)].filter(Boolean).join(" · ")}
                  </div>
                  <dl className="inv-card-facts">
                    <div><dt>Positionen</dt><dd>{formatUnits(o.itemCount)}</dd></div>
                    <div><dt>Reservierte Einheiten</dt><dd>{formatUnits(o.openQuantity)}</dd></div>
                    <div><dt>Versendete Einheiten</dt><dd>{formatUnits(o.shippedQuantity)}</dd></div>
                  </dl>
                  <div className="inv-card-actions">
                    {isOrderShippable(o) && (
                      <button type="button" className="btn btn-sm btn-outline" disabled={preparingId === o.id} onClick={() => versandVorbereiten(o)}>
                        Versand vorbereiten
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {nextCursor && (
            <div className="inv-more">
              <button type="button" className="btn btn-outline" onClick={() => load(nextCursor)} disabled={loadingMore}>
                {loadingMore ? "Wird geladen …" : "Weitere Aufträge laden"}
              </button>
            </div>
          )}
        </>
      )}

      <InventoryDialog
        open={formOpen}
        onClose={() => { if (!saving) setFormOpen(false); }}
        title="Auftrag erstellen"
        size="xl"
        busy={saving}
      >
        <OrderCreateForm busy={saving} error={formError} onCancel={() => setFormOpen(false)} onSubmit={anlegen} />
      </InventoryDialog>
    </div>
  );
}
