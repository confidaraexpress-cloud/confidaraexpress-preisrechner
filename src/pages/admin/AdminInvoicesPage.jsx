import React, { useEffect, useState } from "react";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { Link, useLocation } from "react-router-dom";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { AktiveFilter, ListenRahmen } from "../../components/admin/AdminListe";
import { useAdminListe } from "../../components/admin/useAdminListe";
import { useListenAdresse } from "../../components/admin/useListenAdresse";
import { listAdminInvoices, listManualInvoiceDrafts } from "../../api/adminApi";
import { MANUAL_INVOICE_TEXT, formatCents } from "../../utils/manualInvoiceView.mjs";
import { EDITOR_TEXT } from "../../utils/manualInvoiceEditor.mjs";
import { formatInvoiceAmount } from "../../utils/invoiceView.mjs";
import { openRestText, refundDueText } from "../../utils/invoiceBalance.mjs";
import {
  INVOICE_LIST_ERROR,
  INVOICE_STATUS_FILTER_OPTIONS,
  activeInvoiceFilterChips,
  customerCell,
  invoiceEmptyState,
  invoiceMarkers,
  invoiceModeMeta,
  invoiceSourceMeta,
  isInvoiceOverdue,
  isProductiveInvoice,
  paymentStatus,
  toInvoiceApiFilters,
  validateInvoiceFilters,
} from "../../utils/adminInvoiceView.mjs";

const PAGE_SIZE = 25;

const ERROR_MESSAGES = {
  400: "Ungültige Filter. Bitte prüfen Sie Ihre Eingaben.",
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
};

const firstDefined = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== "");

// ── Response defensiv lesen — keine Annahme über die exakte Backend-Struktur ──
function selectRows(d) {
  if (Array.isArray(d)) return d;
  if (d && typeof d === "object") {
    for (const k of ["invoices", "data", "items", "results", "rows"]) {
      if (Array.isArray(d[k])) return d[k];
    }
  }
  return [];
}

// ── Feld-Getter: NUR erlaubte Felder. Kein Object.keys, kein Spread der ganzen
// Zeile. Die Kunden-E-Mail wird in der Liste bewusst NICHT mehr gelesen — für
// das Forderungsmanagement genügt Firma + Kundennummer; die Adresse steht im
// Detail. Auch user_id und shipment_id sind hier keine Anzeigewerte mehr.
const idOf = (r) => firstDefined(r.id, r.invoice_id, r.invoiceId);
const invoiceNoOf = (r) => firstDefined(r.invoice_number, r.invoiceNumber, r.number);
const amountOf = (r) => firstDefined(r.amount, r.gross_amount, r.total);
const dueOf = (r) => firstDefined(r.due_date, r.dueDate);
const paidAtOf = (r) => firstDefined(r.paid_at, r.paidAt);
const createdOf = (r) => firstDefined(r.created_at, r.createdAt, r.created);
const rowKeyOf = (r, i) => firstDefined(r.id, r.invoice_id, r.invoice_number, r.uuid) ?? `row-${i}`;

const dash = (v) => (v != null && String(v).trim() !== "" ? String(v) : "—");

function fmtDate(v) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}

const detailPath = (id) => `/admin/invoices/${encodeURIComponent(id)}`;

// ── Zellen ──────────────────────────────────────────────────────────────────
// Rechnungsnummer als Link + Erstelldatum + Modus-Badge. Die Nummer bricht
// kontrolliert (overflow-wrap) und bleibt vollständig markier-/kopierbar —
// sie wird NIE gekürzt, weil das ihre Eindeutigkeit zerstören würde.
function InvoiceCell({ row }) {
  const mode = invoiceModeMeta(row);
  const source = invoiceSourceMeta(row);
  const id = idOf(row);
  const number = dash(invoiceNoOf(row));
  return (
    <div className="adm-inv">
      {id != null
        ? <AdminDetailLink className="adm-inv-no" to={detailPath(id)}>{number}</AdminDetailLink>
        : <span className="adm-inv-no">{number}</span>}
      <span className="adm-inv-meta">
        {fmtDate(createdOf(row))}
        {mode.badge && <span className={`badge ${mode.badge}`}>{mode.short}</span>}
        {source.manual && <span className={`badge ${source.badge}`} title={source.label}>{source.short}</span>}
      </span>
    </div>
  );
}

function CustomerCell({ row }) {
  const c = customerCell(row);
  return (
    <div className="adm-inv-cust">
      <span className={`adm-inv-cust-name${c.known ? "" : " adm-muted"}`}>{c.primary}</span>
      {c.secondary && <span className="adm-inv-cust-no">{c.secondary}</span>}
    </div>
  );
}

// Betrag mit Fälligkeit darunter. Bei nicht produktiven Rechnungen erscheint
// KEIN Fälligkeits-/Überfälligkeitsalarm — sie sind keine Forderung.
function AmountCell({ row, now }) {
  const productive = isProductiveInvoice(row);
  const overdue = isInvoiceOverdue(row, now);
  // Nach Gutschrift oder Teilzahlung zusätzlich, was noch offen oder zu erstatten ist; sonst steht nur der Betrag.
  const rest = productive ? openRestText(row) : null;
  const erstattung = productive ? refundDueText(row) : null;
  return (
    <div className="adm-inv-amount">
      <span className="adm-inv-sum">{formatInvoiceAmount(amountOf(row), row.currency)}</span>
      {rest && <span className="adm-inv-rest">noch offen {rest}</span>}
      {erstattung && <span className="adm-inv-rest">noch zu erstatten {erstattung}</span>}
      {productive ? (
        <span className={`adm-inv-due${overdue ? " adm-overdue" : ""}`}>
          {dueOf(row) ? `Fällig am ${fmtDate(dueOf(row))}` : "Ohne Fälligkeit"}
        </span>
      ) : (
        <span className="adm-inv-due adm-muted">Nicht zahlungswirksam</span>
      )}
    </div>
  );
}

function StatusCell({ row, now }) {
  const s = paymentStatus(row, now);
  return (
    <span className="adm-inv-status">
      <span className={`badge ${s.cls}`}>{s.label}</span>
      {s.kind === "paid" && paidAtOf(row) && <span className="adm-inv-paid">seit {fmtDate(paidAtOf(row))}</span>}
    </span>
  );
}

// Dokument- und Versandzustand fachlich getrennt, aber kompakt als Marker —
// nicht als zwei breite Ja/Nein-Spalten.
function MarkerCell({ row }) {
  const markers = invoiceMarkers(row);
  if (!markers.length) return <span className="adm-muted">—</span>;
  return (
    <span className="adm-inv-markers">
      {markers.map((m) => <span key={m.key} className={`badge ${m.cls}`}>{m.label}</span>)}
    </span>
  );
}

// ── Auftrag 2 / P1: offene Entwürfe manueller Rechnungen ────────────────────────────────────────────
// Erscheint nur, wenn es Entwürfe gibt — ein Entwurf ist keine Rechnung und steht deshalb NICHT in der
// Forderungsliste darunter. Betrag = Serverrechnung der gespeicherten Fassung.
function ManualInvoiceDrafts() {
  const [drafts, setDrafts] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let aus = false;
    (async () => {
      try {
        const r = await listManualInvoiceDrafts();
        if (!r.ok) { if (!aus && r.status !== 401 && r.status !== 403) setError(MANUAL_INVOICE_TEXT.draftsError); return; }
        const d = await r.json().catch(() => ({}));
        if (!aus) setDrafts(Array.isArray(d.drafts) ? d.drafts : []);
      } catch { if (!aus) setError(MANUAL_INVOICE_TEXT.draftsError); }
    })();
    return () => { aus = true; };
  }, []);
  if (error) return <p className="adm-support-hint" role="alert">{error}</p>;
  if (!drafts || drafts.length === 0) return null;
  return (
    <section className="adm-card adm-mi-drafts" aria-labelledby="mi-drafts-h" id="mi-drafts">
      <h2 className="adm-card-title" id="mi-drafts-h">{MANUAL_INVOICE_TEXT.draftsTitle}</h2>
      <ul className="adm-mi-draft-list">
        {drafts.map((d) => (
          <li key={d.id} className="adm-mi-draft" data-draft={d.id}>
            <div className="adm-mi-draft-main">
              <span className="adm-inv-cust-name">{d.recipientCompany || "Ohne Empfänger"}</span>
              <span className="adm-inv-cust-no">
                {d.recipientKind === "external" ? MANUAL_INVOICE_TEXT.externalRecipient : (d.customerNumber || "")}
              </span>
            </div>
            <div className="adm-mi-draft-facts">
              <span>{d.positionCount === 1 ? "1 Position" : `${d.positionCount} Positionen`}</span>
              <span className="adm-mi-draft-sum">{Number.isFinite(d.grossCents) ? formatCents(d.grossCents) : "—"}</span>
              <span>geändert {fmtDate(d.updatedAt)}</span>
            </div>
            <Link className="btn btn-outline btn-sm" to={`/admin/invoices/manual/${encodeURIComponent(d.id)}`}>Bearbeiten</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

// Rechnungseditor (2026-11-21): Einstieg als kleine A4-Vorlage — ein Klick öffnet den Editor mit leerem Blatt.
// Daneben die offenen Entwürfe (falls vorhanden). Der Link ist der sichtbare Titel (Name = sichtbare Beschriftung,
// WCAG 2.5.3); seine Klickfläche deckt die ganze Kachel ab (admin.css), die Zeile darunter beschreibt ihn.
function ManualInvoiceStart() {
  return (
    <div className="adm-mi-start">
      <div className="adm-mi-entry">
        <span className="adm-mi-mini" aria-hidden="true">
          <span className="adm-mi-mini-kopf" />
          <span className="adm-mi-mini-anschrift" />
          <span className="adm-mi-mini-zeilen" />
          <span className="adm-mi-mini-summe" />
        </span>
        <span className="adm-mi-entry-text">
          <Link id="adm-new-invoice" className="adm-mi-entry-title" to="/admin/invoices/manual/new" aria-describedby="mi-entry-sub">
            {MANUAL_INVOICE_TEXT.newButton}
          </Link>
          <span className="adm-mi-entry-sub" id="mi-entry-sub">{EDITOR_TEXT.entryText}</span>
        </span>
      </div>
      <ManualInvoiceDrafts />
    </div>
  );
}

// Filter und Seite stehen in der Adresse (utils/adminListenAdresse.mjs): die Übersicht verlinkt die überfälligen und
// offenen Rechnungen, das Kundendetail die Rechnungen eines Kunden (?kunde=<interne ID>), und der Rückweg aus einer
// Rechnung landet in derselben Liste. Auswahlfelder wirken sofort, die Kunden-ID mit „Anwenden“.
export default function AdminInvoicesPage() {
  const { state } = useLocation();
  const { filter, seite, setzen, blaettern, zuruecksetzen } = useListenAdresse("rechnungen");
  const [kundeEntwurf, setKundeEntwurf] = useState(filter.user_id);
  const [filterError, setFilterError] = useState("");
  // Ändert sich die Adresse von außen, folgt das Eingabefeld ihr.
  useEffect(() => { setKundeEntwurf(filter.user_id); setFilterError(""); }, [filter.user_id]);

  const liste = useAdminListe({
    schluessel: JSON.stringify([filter, seite]),
    seite,
    proSeite: PAGE_SIZE,
    abfrage: () => listAdminInvoices({ page: seite, pageSize: PAGE_SIZE, ...toInvoiceApiFilters(filter) }),
    zeilen: selectRows,
    fehlerText: (status) => ERROR_MESSAGES[status] || INVOICE_LIST_ERROR,
  });
  const { rows } = liste;

  // Name des Kunden für den Filter: aus dem Kundendetail mitgegeben oder aus den Rechnungen dieses Kunden, nie geraten.
  const ersterKunde = rows.length > 0 ? customerCell(rows[0]) : null;
  const kundeName = state && typeof state.kundeName === "string" && state.kundeName
    ? state.kundeName : ersterKunde?.known ? ersterKunde.primary : "";

  const kundeAnwenden = (e) => {
    e.preventDefault();
    const v = validateInvoiceFilters({ user_id: kundeEntwurf });
    if (!v.valid) { setFilterError(v.error); return; }
    setFilterError("");
    // Der mitgegebene Name gehört zum bisherigen Kunden.
    setzen({ user_id: kundeEntwurf }, { state: { ...state, kundeName: undefined } });
  };

  const now = new Date();
  const chips = activeInvoiceFilterChips(filter).map((c) => (
    c.key === "user_id" && kundeName ? { ...c, label: `Kunde: ${kundeName}` } : c
  ));

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title={<>Rechnungen</>}
        subtitle={<>Zahlungsstatus, Beträge und Fälligkeiten. Test- und Vorschaurechnungen sind gekennzeichnet und keine Forderung.</>}
        actions={(
          <AdminAktualisieren onClick={liste.neuLaden} disabled={liste.laedt} />
        )}
      />

      <ManualInvoiceStart />

      <form className="adm-filters" onSubmit={kundeAnwenden}>
        <div className="adm-filter-field">
          <label htmlFor="f-status">Zahlungsstatus</label>
          <select id="f-status" value={filter.status} onChange={(e) => setzen({ status: e.target.value })}>
            {INVOICE_STATUS_FILTER_OPTIONS.map((o) => <option key={o.value || "all"} value={o.value}>{o.label}</option>)}
          </select>
        </div>
        <div className="adm-filter-check">
          <input
            id="f-overdue" type="checkbox" checked={filter.overdue}
            onChange={(e) => setzen({ overdue: e.target.checked })}
          />
          <label htmlFor="f-overdue">Nur überfällige Forderungen</label>
        </div>
        {/* Weitere Filter — bewusst nachgeordnet und eingeklappt: die interne Kunden-ID ist kein
            Arbeitsmittel des Forderungsmanagements; der einfache Weg ist „Rechnungen ansehen“ im
            Kundendetail. Eine Freitextsuche bietet das Backend nicht an; sie wird nicht vorgetäuscht. */}
        <details className="adm-filter-adv" open={Boolean(filterError)}>
          <summary><span className="adm-tech-caret" aria-hidden="true" /> Weitere Filter</summary>
          <div className="adm-filter-adv-body">
            <div className="adm-filter-field">
              <label htmlFor="f-user">Kunden-ID (intern)</label>
              <input
                id="f-user" type="text" inputMode="numeric" placeholder="z. B. 42"
                value={kundeEntwurf} onChange={(e) => setKundeEntwurf(e.target.value)}
                aria-invalid={filterError ? "true" : undefined}
                aria-describedby={filterError ? "f-user-err" : undefined}
              />
            </div>
            <button type="submit" className="btn btn-outline btn-sm">Anwenden</button>
            <p className="adm-support-hint">
              Es gibt keine Freitextsuche in dieser Liste. Eine Rechnungsnummer oder einen Kunden finden Sie über
              die <Link to="/admin/suche">Suche</Link>.
            </p>
          </div>
        </details>
        {filterError && <p className="adm-filter-error" id="f-user-err" role="alert">{filterError}</p>}
      </form>

      <AktiveFilter chips={chips} onZuruecksetzen={zuruecksetzen}
        onEntfernen={(key) => setzen({ [key]: key === "overdue" ? false : "" })} />

      <ListenRahmen
        liste={liste}
        ladeText="Rechnungen werden geladen …"
        einheit={["Rechnung", "Rechnungen"]}
        leer={invoiceEmptyState({ count: rows.length, filters: filter })}
        gefiltert={chips.length > 0}
        onZuruecksetzen={zuruecksetzen}
        seite={seite}
        proSeite={PAGE_SIZE}
        onSeite={blaettern}
      >
        <>
          {/* Desktop: sechs Spalten mit relativen Breiten — kein horizontales Scrollen. */}
          <div className="table-card adm-inv-table">
            <table>
              <caption className="sr-only">
                Rechnungen — Rechnungsnummer, Kunde, Betrag und Fälligkeit, Zahlungsstatus,
                Dokument- und Versandzustand sowie Aktion.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Rechnung</th>
                  <th scope="col">Kunde</th>
                  <th scope="col" className="adm-num">Betrag &amp; Fälligkeit</th>
                  <th scope="col">Zahlungsstatus</th>
                  <th scope="col">Dokument &amp; Versand</th>
                  <th scope="col" className="adm-col-action">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={rowKeyOf(row, i)}>
                    <td><InvoiceCell row={row} /></td>
                    <td><CustomerCell row={row} /></td>
                    <td className="adm-num"><AmountCell row={row} now={now} /></td>
                    <td><StatusCell row={row} now={now} /></td>
                    <td><MarkerCell row={row} /></td>
                    <td className="adm-col-action">
                      {idOf(row) != null
                        ? <AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(idOf(row))}>Details</AdminDetailLink>
                        : <span className="adm-muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobil: Kartenansicht statt Tabelle. */}
          <ul className="adm-inv-cards">
            {rows.map((row, i) => (
              <li className="adm-scard" key={`c-${rowKeyOf(row, i)}`}>
                <div className="adm-scard-head">
                  <InvoiceCell row={row} />
                  <StatusCell row={row} now={now} />
                </div>
                <dl className="adm-scard-kv">
                  <div><dt>Kunde</dt><dd><CustomerCell row={row} /></dd></div>
                  <div><dt>Betrag &amp; Fälligkeit</dt><dd><AmountCell row={row} now={now} /></dd></div>
                  <div><dt>Dokument &amp; Versand</dt><dd><MarkerCell row={row} /></dd></div>
                </dl>
                {idOf(row) != null && (
                  <div className="adm-scard-actions">
                    <AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(idOf(row))}>Details</AdminDetailLink>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </>
      </ListenRahmen>
    </div>
  );
}
