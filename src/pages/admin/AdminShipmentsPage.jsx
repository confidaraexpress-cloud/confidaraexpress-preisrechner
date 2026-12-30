import React, { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { Link, useLocation } from "react-router-dom";
import { AdminInfoTip } from "../../components/admin/AdminInfoTip";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { AktiveFilter, ListenRahmen } from "../../components/admin/AdminListe";
import { useAdminListe } from "../../components/admin/useAdminListe";
import { useListenAdresse } from "../../components/admin/useListenAdresse";
import { ConfirmDialog } from "../../components/admin/ConfirmDialog";
import {
  listAdminShipments,
  deleteAdminShipmentDraft,
  deleteAllAdminShipmentDrafts,
} from "../../api/adminApi";
import { money } from "../../utils/formatters";
import { resolveCarrierName } from "../../utils/carrierMap";
import { shipmentStatusMeta } from "../../utils/adminShipments";
import { DateField } from "../../components/admin/DateField";
import {
  EMPTY_SHIPMENT_FILTERS,
  HAS_TRACKING_OPTIONS,
  SHIPMENT_STATUS_FILTER_OPTIONS,
  activeShipmentFilterChips,
  customerIdentity,
  priceDisplay,
  shipmentEmptyState,
  shipmentFields,
  shipmentIdentity,
  shipmentMarkers,
  shipmentRouteLine,
  shippingModeLabel,
  toShipmentApiFilters,
  validateShipmentFilters,
  canDeleteShipmentDraft,
  selectDeletableDraftTotal,
  draftDeleteError,
  draftBulkDeleteError,
  draftBulkDeleteMessage,
  draftBulkConfirmLabel,
  draftBulkConfirmText,
  shipmentPaginationView,
} from "../../utils/adminShipmentView.mjs";

const PAGE_SIZE = 25;

const ERROR_MESSAGES = {
  400: "Ungültige Filter. Bitte prüfen Sie Ihre Eingaben.",
  404: "Sendungen sind derzeit nicht verfügbar.",
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
  500: "Die Sendungen konnten nicht geladen werden. Bitte versuchen Sie es erneut.",
};
const GENERIC_ERROR = "Die Sendungen konnten nicht geladen werden. Bitte versuchen Sie es erneut.";

// ── Response defensiv lesen — keine Annahme über die exakte Backend-Struktur ──
function selectRows(d) {
  if (Array.isArray(d)) return d;
  if (d && typeof d === "object") {
    for (const k of ["shipments", "data", "items", "results", "rows"]) {
      if (Array.isArray(d[k])) return d[k];
    }
  }
  return [];
}

const rowKeyOf = (r, i) => shipmentFields(r).id ?? `row-${i}`;
const detailPath = (id) => `/admin/shipments/${encodeURIComponent(id)}`;

function fmtDate(v) {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function StatusBadge({ status }) {
  const [cls, label] = shipmentStatusMeta(status);
  return <span className={`badge ${cls}`}>{label}</span>;
}

// ── Zellinhalte (geteilt zwischen Tabelle und Mobilkarte) ────────────────────

// Spalte „Sendung": Auftragsbestätigungsnummer primär (Link), Datum sekundär. Die interne
// Sendungs-ID ist bewusst NICHT mehr die Navigation.
function ShipmentCell({ row }) {
  const f = shipmentFields(row);
  const ident = shipmentIdentity(row);
  const muted = ident.kind !== "order_number";
  return (
    <div className="adm-ship">
      {f.id != null ? (
        <AdminDetailLink className={`adm-ship-no${muted ? " adm-ship-no-muted" : ""}`} to={detailPath(f.id)}>
          {ident.primary}
        </AdminDetailLink>
      ) : (
        <span className="adm-ship-no">{ident.primary}</span>
      )}
      {f.createdAt && <span className="adm-ship-date">{fmtDate(f.createdAt)}</span>}
    </div>
  );
}

// Spalte „Kunde": Firma primär, Kundennummer sekundär — nie die user_id.
function CustomerCell({ row }) {
  const f = shipmentFields(row);
  const c = customerIdentity(row);
  return (
    <div className="adm-ship-cust">
      {c.known && f.userId != null ? (
        <AdminDetailLink className="adm-ship-cust-name" to={`/admin/users/${encodeURIComponent(f.userId)}`}>
          {c.primary}
        </AdminDetailLink>
      ) : (
        <span className={`adm-ship-cust-name${c.known ? "" : " adm-muted"}`}>{c.primary}</span>
      )}
      {c.secondary && <span className="adm-ship-cust-no">{c.secondary}</span>}
    </div>
  );
}

// Spalte „Versand": Carrier + Versandart, darunter Route + Paketanzahl.
function ShippingCell({ row }) {
  const f = shipmentFields(row);
  const line = shipmentRouteLine(row);
  return (
    <div className="adm-ship-way">
      {/* Ohne gewählten Versanddienstleister (Entwurf) genau ein Hinweis — vorher stand dort zweimal
          „noch nicht gewählt“ (Versanddienstleister und Versandart). */}
      <span className="adm-ship-carrier">
        {f.carrier ? resolveCarrierName(f.carrier) : "Versand noch nicht gewählt"}
        {f.carrier && <span className="adm-ship-mode"> · {shippingModeLabel(row)}</span>}
      </span>
      {line && <span className="adm-ship-route">{line}</span>}
    </div>
  );
}

// Status + kompakte Tracking-/Label-Marker (statt zweier breiter Ja/Nein-Spalten).
function StatusCell({ row }) {
  const markers = shipmentMarkers(row);
  return (
    <div className="adm-ship-status">
      <StatusBadge status={shipmentFields(row).status} />
      {markers.length > 0 && (
        <span className="adm-ship-markers">
          {markers.map((m) => (
            <span key={m.key} className={m.badge ? `badge ${m.badge}` : "adm-ship-marker"}>
              {m.label}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

function PriceCell({ row }) {
  const p = priceDisplay(row);
  if (p.known) return <span className="adm-num">{money(p.value)}</span>;
  return <span className="adm-muted adm-ship-noprice">{p.text}</span>;
}

// Filter und Seite stehen in der Adresse (utils/adminListenAdresse.mjs): Neuladen und der Rückweg aus einer Sendung
// zeigen dieselbe Liste; das Kundendetail verlinkt die Sendungen eines Kunden (?kunde=<interne ID>). Auswahlfelder wirken
// sofort, Texte und Daten mit „Anwenden“.
const EINGABEN = ["carrier", "created_from", "created_to", "user_id"];
const eingabenAus = (f) => Object.fromEntries(EINGABEN.map((k) => [k, f[k]]));

export default function AdminShipmentsPage() {
  const { state } = useLocation();
  const { filter, seite: page, setzen, blaettern, zuruecksetzen } = useListenAdresse("sendungen");
  const [draft, setDraft] = useState(() => eingabenAus(filter));
  const [filterError, setFilterError] = useState("");
  // Ändert sich die Adresse von außen (Zurück, entfernter Filter), folgen die Eingabefelder ihr.
  const eingabenKey = JSON.stringify(eingabenAus(filter));
  useEffect(() => { setDraft(JSON.parse(eingabenKey)); setFilterError(""); }, [eingabenKey]);

  const liste = useAdminListe({
    schluessel: JSON.stringify([filter, page]),
    seite: page,
    proSeite: PAGE_SIZE,
    abfrage: () => listAdminShipments({ page, pageSize: PAGE_SIZE, ...toShipmentApiFilters(filter) }),
    zeilen: selectRows,
    weiteres: (d) => ({ draftTotal: selectDeletableDraftTotal(d) }),
    fehlerText: (status) => ERROR_MESSAGES[status] || GENERIC_ERROR,
  });
  const { rows, total, hasMore, laedt: loading, neuLaden: load } = liste;
  // ── Entwurfsaufräumung ────────────────────────────────────────────────────
  // draftTotal: systemweite Anzahl löschbarer Entwürfe (additiv aus der Listenantwort,
  // UNABHÄNGIG von den gesetzten Filtern) — speist Sichtbarkeit und Wortlaut der
  // Sammelaktion. null = unbekannt; dann nennt der Dialog bewusst keine Zahl.
  const draftTotal = liste.weiteres ? liste.weiteres.draftTotal : null;
  const [pendingDelete, setPendingDelete] = useState(null); // { id, label } oder null
  const [bulkOpen, setBulkOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);      // sperrt beide Dialoge
  const [deleteError, setDeleteError] = useState("");
  const [deleteNotice, setDeleteNotice] = useState("");

  const setField = (k, v) => setDraft((p) => ({ ...p, [k]: v }));

  // Texte und Daten erst prüfen, dann in die Adresse schreiben. Der mitgegebene Name gehört zum bisherigen Kunden.
  const applyFilters = () => {
    const v = validateShipmentFilters(draft);
    if (!v.valid) { setFilterError(v.error); return; }
    setFilterError("");
    const andererKunde = String(draft.user_id || "").trim() !== filter.user_id;
    setzen(draft, andererKunde ? { state: { ...state, kundeName: undefined } } : undefined);
  };
  const resetFilters = () => {
    setFilterError("");
    setDraft(eingabenAus(EMPTY_SHIPMENT_FILTERS));
    zuruecksetzen();
  };

  const goPrev = () => { if (page > 1) blaettern(page - 1); };
  const goNext = () => { if (hasMore) blaettern(page + 1); };

  // ── Löschaktionen ─────────────────────────────────────────────────────────
  // Beide laufen ausschließlich über einen Bestätigungsdialog (kein natives confirm()).
  // `deleteBusy` sperrt währenddessen Auslöser UND Dialogbutton — ein zweiter Klick kann
  // keine zweite Anfrage auslösen. Nach Erfolg wird die Liste über load() neu geladen:
  // damit bleiben Filter, Seite und Sortierung erhalten (kein Browser-Reload), und der
  // Entwurfszähler kommt frisch vom Server statt lokal fortgeschrieben zu werden.
  const closeDialogs = () => {
    if (deleteBusy) return;          // während eines laufenden Requests nicht schließbar
    setPendingDelete(null);
    setBulkOpen(false);
    setDeleteError("");
  };

  const confirmSingleDelete = async () => {
    if (!pendingDelete || deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const r = await deleteAdminShipmentDraft(pendingDelete.id);
      if (!r.ok) {
        const msg = draftDeleteError(r.status);
        if (msg) setDeleteError(msg);   // 401/403 → null, zentrales Auth-Verhalten greift
        // 404/409 bedeuten: der Serverzustand weicht ab. Die Liste wird trotzdem neu
        // geladen, damit der Admin sofort den tatsächlichen Stand sieht.
        if (r.status === 404 || r.status === 409) await load();
        return;
      }
      setPendingDelete(null);
      setDeleteNotice("Entwurf wurde gelöscht.");
      await load();
    } catch {
      setDeleteError(draftDeleteError(0));
    } finally {
      setDeleteBusy(false);
    }
  };

  const confirmBulkDelete = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError("");
    try {
      const r = await deleteAllAdminShipmentDrafts();
      if (!r.ok) {
        const msg = draftBulkDeleteError(r.status);
        if (msg) setDeleteError(msg);
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      // Die Zahl stammt IMMER aus der Backendantwort — nie aus der lokalen Liste.
      setBulkOpen(false);
      setDeleteNotice(draftBulkDeleteMessage(Number(d?.deletedCount)));
      // Die Ergebnismenge ist gerade systemweit kleiner geworden — dieselbe Lage wie beim
      // Anwenden oder Zurücksetzen eines Filters, und deshalb dieselbe Antwort: zurück auf
      // Seite 1. Ohne das landet ein Admin, der auf Seite 3 aufgeräumt hat, auf einer nun
      // leeren Seite 3 und müsste sich selbst zurückblättern. Der Seitenwechsel löst den
      // Ladeeffekt aus; nur wenn wir bereits auf Seite 1 stehen, laden wir direkt neu.
      if (page !== 1) blaettern(1);
      else await load();
    } catch {
      setDeleteError(draftBulkDeleteError(0));
    } finally {
      setDeleteBusy(false);
    }
  };

  // Name des Kunden für den Filter: aus dem Kundendetail mitgegeben oder aus den Sendungen dieses Kunden, nie geraten.
  const ersterKunde = rows.length > 0 ? customerIdentity(rows[0]) : null;
  const kundeName = state && typeof state.kundeName === "string" && state.kundeName
    ? state.kundeName : ersterKunde?.known ? ersterKunde.primary : "";
  const chips = activeShipmentFilterChips(filter).map((c) => (
    c.key === "user_id" && kundeName ? { ...c, label: `Kunde: ${kundeName}` } : c
  ));
  // Trennt Gesamtanzahl (Sendungen) von Seitenanzahl. showNav ist nur dann false, wenn total bekannt
  // ist UND es ohnehin nie eine zweite Seite gäbe — dann nennt allein der Listenkopf die Anzahl.
  const pagination = useMemo(
    () => shipmentPaginationView({ page, pageSize: PAGE_SIZE, total }),
    [page, total],
  );

  const seitenleiste = (
    <div className="adm-pagination">
      <button type="button" className="btn btn-outline btn-sm" onClick={goPrev} disabled={loading || page <= 1}>
        Zurück
      </button>
      {/* aria-live: ein Seitenwechsel wird Screenreadern angesagt, ohne den
          Fokus zu verschieben — derselbe Mechanismus wie deleteNotice. */}
      <span className="adm-page-ind" aria-live="polite">{pagination.label}</span>
      <button type="button" className="btn btn-outline btn-sm" onClick={goNext} disabled={loading || !hasMore}>
        Weiter
      </button>
    </div>
  );

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title={<>Sendungen</>}
        subtitle={<>Alle Sendungen Ihrer Kunden – Status, Versand und Preis.</>}
        actions={(
          <>
            {/* Aufräumaktion — bewusst NICHT die primäre Aktion und nicht in den
                Filterbereich gemischt: sie steht als sekundäre, destruktiv
                gekennzeichnete Verwaltungsaktion neben „Aktualisieren". Sichtbar nur,
                wenn es tatsächlich etwas zu bereinigen gibt (draftTotal > 0) — draftTotal
                zählt dabei NUR technische, nicht gespeicherte Entwürfe: gespeicherte
                Kundenentwürfe lässt diese Aktion unangetastet (siehe ConfirmDialog unten). */}
            {Number.isFinite(draftTotal) && draftTotal > 0 && (
              <button
                type="button"
                className="btn btn-outline btn-sm adm-danger-outline"
                onClick={() => { setDeleteError(""); setDeleteNotice(""); setBulkOpen(true); }}
                disabled={loading || deleteBusy}
              >
                {draftBulkConfirmLabel(draftTotal)}
              </button>
            )}
            <AdminAktualisieren onClick={load} disabled={loading || deleteBusy} />
          </>
        )}
      />

      {/* Ergebnis der letzten Löschaktion. Erfolg und Fehler stehen an derselben
          Stelle über der Liste — der Admin muss nicht suchen, wohin die Rückmeldung
          gewandert ist. role="status"/"alert" macht sie auch für Screenreader hörbar. */}
      {deleteNotice && !deleteError && (
        <div className="adm-note adm-note--info adm-head-note" role="status">
          {deleteNotice}
        </div>
      )}
      {deleteError && !pendingDelete && !bulkOpen && (
        <div className="adm-note adm-note--warning adm-head-note" role="alert">
          {deleteError}
        </div>
      )}

      <form className="adm-filters" onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
        <div className="adm-filter-field">
          <label htmlFor="f-status">Status</label>
          <select id="f-status" value={filter.status} onChange={(e) => setzen({ status: e.target.value })}>
            {SHIPMENT_STATUS_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="adm-filter-field adm-filter-field--kurz">
          {/* Der Server vergleicht exakt mit dem gespeicherten Kürzel des Versanddienstleisters. */}
          <label htmlFor="f-carrier">
            Versanddienstleister
            <AdminInfoTip label="Versanddienstleister">Kürzel genau wie gespeichert, z. B. ups oder dhl.</AdminInfoTip>
          </label>
          <input
            id="f-carrier" type="text" placeholder="z. B. ups"
            value={draft.carrier} onChange={(e) => setField("carrier", e.target.value)}
          />
        </div>
        <DateField id="f-from" label="Zeitraum von" value={draft.created_from} onChange={(v) => setField("created_from", v)} />
        <DateField id="f-to" label="Zeitraum bis" value={draft.created_to} onChange={(v) => setField("created_to", v)} />
        <div className="adm-filter-field">
          <label htmlFor="f-track">Trackingnummer</label>
          <select id="f-track" value={filter.has_tracking} onChange={(e) => setzen({ has_tracking: e.target.value })}>
            {HAS_TRACKING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="adm-filter-actions">
          <button type="submit" className="btn btn-primary btn-sm">Anwenden</button>
        </div>
        {/* Selten gebraucht: der Filter über die interne Kunden-ID — eingeklappt wie bei den Rechnungen.
            Der einfache Weg zu den Sendungen eines Kunden ist „Sendungen ansehen“ im Kundendetail. */}
        <details className="adm-filter-adv" open={Boolean(filterError) && !/^\d*$/.test(String(draft.user_id || "").trim())}>
          <summary><span className="adm-tech-caret" aria-hidden="true" /> Weitere Filter</summary>
          <div className="adm-filter-adv-body">
            <div className="adm-filter-field">
              <label htmlFor="f-user">Kunden-ID (intern)</label>
              <input
                id="f-user" type="text" inputMode="numeric" placeholder="optional"
                value={draft.user_id} onChange={(e) => setField("user_id", e.target.value)}
                aria-describedby={filterError ? "f-error" : undefined}
                aria-invalid={filterError ? "true" : undefined}
              />
            </div>
          </div>
        </details>
        <p className="adm-support-hint adm-filter-hint">
          Es gibt keine Freitextsuche in dieser Liste. Eine Auftragsbestätigungsnummer oder einen Kunden finden Sie über
          die <Link to="/admin/suche">Suche</Link>.
        </p>
        {filterError && <p id="f-error" className="field-error adm-filter-error" role="alert">{filterError}</p>}
      </form>

      <AktiveFilter chips={chips} onZuruecksetzen={resetFilters}
        onEntfernen={(key) => setzen({ [key]: EMPTY_SHIPMENT_FILTERS[key] })} />

      <ListenRahmen
        liste={liste}
        ladeText="Sendungen werden geladen …"
        einheit={["Sendung", "Sendungen"]}
        leer={shipmentEmptyState({ count: rows.length, filters: filter })}
        gefiltert={chips.length > 0}
        onZuruecksetzen={resetFilters}
        seite={page}
        proSeite={PAGE_SIZE}
        onSeite={blaettern}
        fuss={pagination.showNav && (rows.length > 0 || page > 1) ? seitenleiste : null}
      >
        <>
          {/* Desktop: sechs Spalten — kein horizontales Scrollen mehr. */}
          <div className="table-card adm-ships-table">
            <table>
              <caption className="sr-only">
                Sendungsliste, Seite {page}. Spalten: Sendung, Kunde, Versand, Status, Preis, Aktion.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Sendung</th>
                  <th scope="col">Kunde</th>
                  <th scope="col">Versand</th>
                  <th scope="col">Status</th>
                  <th scope="col" className="adm-num">Preis</th>
                  <th scope="col" className="adm-col-action">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const f = shipmentFields(row);
                  return (
                    <tr key={rowKeyOf(row, i)}>
                      <td><ShipmentCell row={row} /></td>
                      <td><CustomerCell row={row} /></td>
                      <td><ShippingCell row={row} /></td>
                      <td><StatusCell row={row} /></td>
                      <td className="adm-num"><PriceCell row={row} /></td>
                      <td className="adm-col-action">
                        <div className="adm-row-actions">
                          {/* Ausschließlich bei Entwürfen. Bei jeder anderen Zeile
                              existiert der Knopf gar nicht — nicht nur deaktiviert.
                              Seit dem Redesign (2026-10) eine rote TEXTaktion als
                              sekundäre Handlung statt eines roten Iconknopfs; die
                              Bestätigung läuft unverändert über den Dialog. Sie
                              steht VOR „Details", damit „Details" in jeder Zeile
                              an derselben Stelle am rechten Rand bleibt. */}
                          {canDeleteShipmentDraft(row) && (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm adm-row-danger"
                              onClick={() => { setDeleteError(""); setDeleteNotice(""); setPendingDelete({ id: f.id, label: shipmentIdentity(row).primary }); }}
                              disabled={deleteBusy}
                              aria-label={`Entwurf ${shipmentIdentity(row).primary} löschen`}
                              title="Entwurf löschen"
                            >
                              Löschen
                            </button>
                          )}
                          {f.id != null && (
                            <AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(f.id)}>Details</AdminDetailLink>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobil: Karten statt Tabelle — kein horizontaler Seitenüberlauf. */}
          <ul className="adm-ships-cards">
            {rows.map((row, i) => {
              const f = shipmentFields(row);
              return (
                <li className="adm-scard" key={`c-${rowKeyOf(row, i)}`}>
                  <div className="adm-scard-head">
                    <ShipmentCell row={row} />
                    <StatusCell row={row} />
                  </div>
                  <dl className="adm-scard-kv">
                    <div><dt>Kunde</dt><dd><CustomerCell row={row} /></dd></div>
                    <div><dt>Versand</dt><dd><ShippingCell row={row} /></dd></div>
                    <div><dt>Preis</dt><dd><PriceCell row={row} /></dd></div>
                  </dl>
                  <div className="adm-scard-actions">
                    {/* Dieselbe rote Textaktion wie in der Tabellenzeile, in
                        derselben Reihenfolge: „Details" steht rechts. */}
                    {canDeleteShipmentDraft(row) && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm adm-row-danger"
                        onClick={() => { setDeleteError(""); setDeleteNotice(""); setPendingDelete({ id: f.id, label: shipmentIdentity(row).primary }); }}
                        disabled={deleteBusy}
                      >
                        Löschen
                      </button>
                    )}
                    {f.id != null && (
                      <AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(f.id)}>Details</AdminDetailLink>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      </ListenRahmen>

      {/* Einzellöschung — destruktiv (roter Bestätigungsbutton), mit Fokusfalle,
          Fokusrückgabe und Escape aus der gemeinsamen Dialogkomponente. */}
      {pendingDelete && (
        <ConfirmDialog
          title="Entwurf löschen?"
          text="Dieser Entwurf wird endgültig gelöscht. Gebuchte oder abgeschlossene Sendungen sind davon nicht betroffen."
          subline={pendingDelete.label ? `Sendung ${pendingDelete.label}` : undefined}
          note={deleteError || "Die Aktion wird im Protokoll festgehalten und serverseitig erneut geprüft."}
          confirmLabel="Entwurf löschen"
          danger
          busy={deleteBusy}
          busyLabel="Wird gelöscht …"
          onCancel={closeDialogs}
          onConfirm={confirmSingleDelete}
        />
      )}

      {/* Sammellöschung („Entwürfe bereinigen") — nennt die systemweite Zahl, sofern das
          Backend sie geliefert hat, und stellt ausdrücklich klar, was NICHT betroffen ist:
          vom Kunden gespeicherte Entwürfe (Produktentscheidung) sowie gebuchte/stornierte/
          abgeschlossene Sendungen. Sie hängt bewusst nicht an den gesetzten Listenfiltern. */}
      {bulkOpen && (
        <ConfirmDialog
          title="Entwürfe bereinigen?"
          text={draftBulkConfirmText(draftTotal)}
          note={deleteError || "Gilt systemweit — unabhängig von den gesetzten Filtern. Die Aktion wird im Protokoll festgehalten."}
          confirmLabel={draftBulkConfirmLabel(draftTotal)}
          danger
          busy={deleteBusy}
          busyLabel="Wird gelöscht …"
          onCancel={closeDialogs}
          onConfirm={confirmBulkDelete}
        />
      )}
    </div>
  );
}
