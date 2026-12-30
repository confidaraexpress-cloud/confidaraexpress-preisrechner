import React from "react";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { AktiveFilter, ListenRahmen } from "../../components/admin/AdminListe";
import { useAdminListe } from "../../components/admin/useAdminListe";
import { useListenAdresse } from "../../components/admin/useListenAdresse";
import { listAdminCancellationRequests } from "../../api/adminApi";
import { resolveCarrierName } from "../../utils/carrierMap";
import {
  CANCELLATION_LIST_ERROR,
  CANCELLATION_STATUS_FILTER_OPTIONS,
  cancellationCustomerCell,
  cancellationEmptyState,
  cancellationLabel,
  cancellationShipmentCell,
  cancellationStatusMeta,
  normalizeCancellationRequest,
  toCancellationApiFilters,
} from "../../utils/adminCancellations.mjs";

const PAGE_SIZE = 25;

const ERROR_MESSAGES = {
  400: "Ungültiger Filter. Bitte prüfen Sie Ihre Eingabe.",
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
};

// ── Response-Container defensiv lesen. Die Feld-Normalisierung der einzelnen
// Zeilen übernimmt zentral normalizeCancellationRequest. ─────────────────────
function selectRows(d) {
  if (Array.isArray(d)) return d;
  if (d && typeof d === "object") {
    for (const k of ["cancellationRequests", "cancellation_requests", "requests", "data", "items", "results", "rows"]) {
      if (Array.isArray(d[k])) return d[k];
    }
  }
  return [];
}



function fmtDateTime(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  // Geschütztes Leerzeichen vor „Uhr": Der vollständige Zeitstempel ist breiter
  // als die Spalte (gemessen 152px gegenüber 98px Zelleninhalt) und bricht daher
  // ohnehin um. Ohne das nbsp landet „Uhr" allein in der zweiten Zeile; so
  // bricht jede Zeile identisch nach dem Datum.
  const t = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}, ${t}\u00A0Uhr`;
}

const detailPath = (id) => `/admin/cancellation-requests/${encodeURIComponent(id)}`;

// ── Zellen ──────────────────────────────────────────────────────────────────
// Fachliche Kennung („Anfrage #123") als Link; die technische ID ist damit
// eingebettet statt als eigene, dominante Spalte.
function RequestCell({ row }) {
  return (
    <div className="adm-canc-req">
      {row.id != null
        ? <AdminDetailLink className="adm-canc-no" to={detailPath(row.id)}>{cancellationLabel(row)}</AdminDetailLink>
        : <span className="adm-canc-no">{cancellationLabel(row)}</span>}
    </div>
  );
}

// Firma primär, Ansprechpartner/Kundennummer sekundär — nie die user_id.
function CustomerCell({ row }) {
  const c = cancellationCustomerCell(row);
  const uid = row.customer?.id;
  return (
    <div className="adm-canc-cust">
      {uid != null && c.known
        ? <AdminDetailLink className="adm-canc-cust-name" to={`/admin/users/${encodeURIComponent(uid)}`}>{c.primary}</AdminDetailLink>
        : <span className={`adm-canc-cust-name${c.known ? "" : " adm-muted"}`}>{c.primary}</span>}
      {c.secondary && <span className="adm-canc-sub">{c.secondary}</span>}
    </div>
  );
}

// Geschäftliche Vorgangsnummer (CE-AB…) primär, Carrier + Route sekundär. Fehlt die
// Nummer, wird das ehrlich benannt — nie aus der internen ID konstruiert.
function ShipmentCell({ row }) {
  const s = cancellationShipmentCell(row);
  const carrier = row.shipment?.carrier;
  const secondary = s.secondary && carrier
    ? s.secondary.replace(carrier, resolveCarrierName(carrier))
    : s.secondary;
  return (
    <div className="adm-canc-ship">
      {s.id != null
        ? <AdminDetailLink className={`adm-canc-ship-no${s.known ? "" : " adm-canc-ship-no-muted"}`} to={`/admin/shipments/${encodeURIComponent(s.id)}`}>{s.primary}</AdminDetailLink>
        : <span className={`adm-canc-ship-no${s.known ? "" : " adm-canc-ship-no-muted"}`}>{s.primary}</span>}
      {secondary && <span className="adm-canc-sub">{secondary}</span>}
    </div>
  );
}

// Der Grund ist nutzergenerierter Freitext: als REINER Text gerendert (React
// escaped ihn, kein dangerouslySetInnerHTML) und in der Liste auf wenige Zeilen
// begrenzt. Den vollen Text zeigt ausschließlich die Detailseite.
function ReasonCell({ row }) {
  const reason = typeof row.reason === "string" ? row.reason.replace(/\s+/g, " ").trim() : "";
  if (!reason) return <span className="adm-muted">—</span>;
  return <p className="adm-canc-reason">{reason}</p>;
}

function StatusBadge({ status }) {
  const [cls, label] = cancellationStatusMeta(status);
  return <span className={`badge ${cls}`}>{label}</span>;
}

// Statusfilter und Seite stehen in der Adresse (utils/adminListenAdresse.mjs); die Übersicht verlinkt die offenen
// Anfragen (?status=open: offen oder in Prüfung). Der Filter wirkt sofort.
export default function AdminCancellationRequestsPage() {
  const { filter, seite, setzen, blaettern, zuruecksetzen } = useListenAdresse("stornos");

  const liste = useAdminListe({
    schluessel: JSON.stringify([filter, seite]),
    seite,
    proSeite: PAGE_SIZE,
    // „Alle" sendet keinen Status — ein ungültiger Wert würde serverseitig 400 auslösen.
    abfrage: () => listAdminCancellationRequests({
      page: seite, pageSize: PAGE_SIZE, ...toCancellationApiFilters(filter.status),
    }),
    zeilen: (d) => selectRows(d).map(normalizeCancellationRequest).filter(Boolean),
    fehlerText: (status) => ERROR_MESSAGES[status] || CANCELLATION_LIST_ERROR,
  });
  const { rows } = liste;

  const activeLabel = filter.status
    ? (CANCELLATION_STATUS_FILTER_OPTIONS.find((o) => o.value === filter.status) || {}).label
    : "";
  const chips = activeLabel ? [{ key: "status", label: `Status: ${activeLabel}` }] : [];

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title={<>Stornierungsanfragen</>}
        subtitle={<>Stornowünsche prüfen und entscheiden. Das Bearbeiten löst keine Stornierung beim
            Versanddienstleister oder Anbieter und keine Erstattung aus.</>}
        actions={(
          <AdminAktualisieren onClick={liste.neuLaden} disabled={liste.laedt} />
        )}
      />

      <div className="adm-filters">
        <div className="adm-filter-field">
          <label htmlFor="f-canc-status">Status</label>
          <select id="f-canc-status" value={filter.status} onChange={(e) => setzen({ status: e.target.value })}>
            {CANCELLATION_STATUS_FILTER_OPTIONS.map((o) => (
              <option key={o.value || "all"} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
      </div>

      <AktiveFilter chips={chips} onZuruecksetzen={zuruecksetzen} onEntfernen={() => setzen({ status: "" })} />

      <ListenRahmen
        liste={liste}
        ladeText="Stornierungsanfragen werden geladen …"
        einheit={["Anfrage", "Anfragen"]}
        leer={cancellationEmptyState({ count: rows.length, status: filter.status })}
        gefiltert={chips.length > 0}
        onZuruecksetzen={zuruecksetzen}
        seite={seite}
        proSeite={PAGE_SIZE}
        onSeite={blaettern}
      >
        <>
          {/* Desktop: sieben Spalten mit relativen Breiten — kein horizontales Scrollen. */}
          <div className="table-card adm-canc-table">
            <table>
              <caption className="sr-only">
                Stornierungsanfragen — Anfrage, Kunde, Sendung, Grund, Status, Eingangszeitpunkt und Aktion.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Anfrage</th>
                  <th scope="col">Kunde</th>
                  <th scope="col">Sendung</th>
                  <th scope="col">Grund</th>
                  <th scope="col">Status</th>
                  <th scope="col">Eingegangen</th>
                  <th scope="col" className="adm-col-action">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={row.id != null ? `req-${row.id}` : `row-${i}`}>
                    <td><RequestCell row={row} /></td>
                    <td><CustomerCell row={row} /></td>
                    <td><ShipmentCell row={row} /></td>
                    <td><ReasonCell row={row} /></td>
                    <td><StatusBadge status={row.status} /></td>
                    <td className="adm-canc-time">{fmtDateTime(row.createdAt)}</td>
                    <td className="adm-col-action">
                      {row.id != null
                        ? <AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(row.id)}>Details</AdminDetailLink>
                        : <span className="adm-muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobil: Kartenansicht statt Tabelle. */}
          <ul className="adm-canc-cards">
            {rows.map((row, i) => (
              <li className="adm-scard" key={row.id != null ? `c-${row.id}` : `c-row-${i}`}>
                <div className="adm-scard-head">
                  <RequestCell row={row} />
                  <StatusBadge status={row.status} />
                </div>
                <dl className="adm-scard-kv">
                  <div><dt>Kunde</dt><dd><CustomerCell row={row} /></dd></div>
                  <div><dt>Sendung</dt><dd><ShipmentCell row={row} /></dd></div>
                  <div><dt>Grund</dt><dd><ReasonCell row={row} /></dd></div>
                  <div><dt>Eingegangen</dt><dd>{fmtDateTime(row.createdAt)}</dd></div>
                </dl>
                {row.id != null && (
                  <div className="adm-scard-actions">
                    <AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(row.id)}>Details</AdminDetailLink>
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
