import React, { useState } from "react";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { AktiveFilter, ListenRahmen } from "../../components/admin/AdminListe";
import { useAdminListe } from "../../components/admin/useAdminListe";
import { useListenAdresse } from "../../components/admin/useListenAdresse";
import { listAdminReconciliationAttempts } from "../../api/adminApi";
import { StuckClaimsSection } from "../../components/admin/StuckClaimsSection";
import { ProviderInvoiceSection } from "../../components/admin/ProviderInvoiceSection";
import { OwnPickupExposureSection } from "../../components/admin/OwnPickupExposureSection";
import { resolveCarrierName } from "../../utils/carrierMap";
import {
  RECONCILIATION_LIST_ERROR,
  RECONCILIATION_PROVIDER_FILTER_OPTIONS,
  attemptLabel,
  finalActionAvailability,
  formatCountdown,
  providerLabel,
  reconciliationEmptyState,
  reconciliationStateMeta,
  selectReconciliationRows,
  toReconciliationApiFilters,
} from "../../utils/adminReconciliation.mjs";

// ── Buchungsklärung: die offenen Fälle ───────────────────────────────────────
// Ein Fall ist offen, wenn der NEUESTE Buchungsversuch einer gesperrten Sendung
// noch nicht entschieden ist — beider Anbieter, über die kanonische Route. Die
// Liste liest nur; entschieden wird auf der Detailseite. Kein Anbieterkontakt.
// Darunter: gesperrte Sendungen OHNE offenen Versuch (StuckClaimsSection, eigener Abruf).

const PAGE_SIZE = 25;

const ERROR_MESSAGES = {
  400: "Ungültiger Filter. Bitte prüfen Sie Ihre Eingabe.",
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
};

function fmtDateTime(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const t = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}, ${t} Uhr`;
}

const detailPath = (id) => `/admin/reconciliation/${encodeURIComponent(id)}`;

function AttemptCell({ row }) {
  return <AdminDetailLink className="adm-recon-no" to={detailPath(row.id)}>{attemptLabel(row)}</AdminDetailLink>;
}

// Die interne Sendungskennung verlinkt ins Sendungsdetail; eine gelöschte Sendung
// wird ehrlich benannt statt geraten.
function ShipmentCell({ row }) {
  if (row.shipmentId == null) return <span className="adm-muted">Sendung nicht mehr vorhanden</span>;
  return (
    <div className="adm-recon-ship">
      <AdminDetailLink to={`/admin/shipments/${encodeURIComponent(row.shipmentId)}`}>Sendung #{row.shipmentId}</AdminDetailLink>
      {row.shipmentCarrier && <span className="adm-recon-sub">{resolveCarrierName(row.shipmentCarrier)}</span>}
    </div>
  );
}

function StateBadge({ state }) {
  const [cls, label, roh] = reconciliationStateMeta(state);
  return <span className={`badge ${cls}`} title={roh || undefined}>{label}</span>;
}

// Die Aktionsfähigkeit zum Ladezeitpunkt. Die Detailseite zählt die Wartezeit
// live herunter; der Server prüft beim Klick ohnehin erneut.
function DecisionCell({ row }) {
  const a = finalActionAvailability(row, 0);
  if (a.available) return <span className="badge badge-green">Entscheidbar</span>;
  if (a.reason === "too_early") {
    return <span className="badge badge-yellow">Wartezeit {formatCountdown(a.remainingSeconds)}</span>;
  }
  return <span className="badge badge-gray">Nicht entscheidbar</span>;
}

// Filter und Seite stehen in der Adresse (utils/adminListenAdresse.mjs); ?overdue=true ist dieselbe Menge wie die Aufgabe
// „Buchungsklärung überfällig“ der Übersicht. Die Filter wirken sofort.
export default function AdminReconciliationPage() {
  const { filter, seite, setzen, blaettern, zuruecksetzen } = useListenAdresse("klaerung");
  const [refreshKey, setRefreshKey] = useState(0);

  const liste = useAdminListe({
    schluessel: JSON.stringify([filter, seite]),
    seite,
    proSeite: PAGE_SIZE,
    abfrage: () => listAdminReconciliationAttempts({
      page: seite, pageSize: PAGE_SIZE, ...toReconciliationApiFilters(filter.provider, filter.overdue),
    }),
    zeilen: selectReconciliationRows,
    fehlerText: (status) => ERROR_MESSAGES[status] || RECONCILIATION_LIST_ERROR,
  });
  const { rows } = liste;

  const chips = [
    filter.overdue && { key: "overdue", label: "Nur überfällige Vorgänge" },
    filter.provider && { key: "provider",
      label: `Anbieter: ${(RECONCILIATION_PROVIDER_FILTER_OPTIONS.find((o) => o.value === filter.provider) || {}).label}` },
  ].filter(Boolean);

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title={<>Buchungsklärung</>}
        subtitle={<>Buchungen mit unklarem Ergebnis beim Anbieter. Sie halten fest, was Sie dort festgestellt haben –
            es wird kein Anbieter kontaktiert und nichts storniert.</>}
        actions={(
          <AdminAktualisieren onClick={() => { liste.neuLaden(); setRefreshKey((k) => k + 1); }} disabled={liste.laedt} />
        )}
      />

      <div className="adm-filters">
        <div className="adm-filter-field">
          <label htmlFor="f-recon-provider">Anbieter</label>
          <select id="f-recon-provider" value={filter.provider} onChange={(e) => setzen({ provider: e.target.value })}>
            {RECONCILIATION_PROVIDER_FILTER_OPTIONS.map((o) => (
              <option key={o.value || "all"} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div className="adm-filter-check">
          <input id="f-recon-overdue" type="checkbox" checked={filter.overdue}
            onChange={(e) => setzen({ overdue: e.target.checked })} />
          <label htmlFor="f-recon-overdue">Nur überfällige Vorgänge (älter als 10 Minuten)</label>
        </div>
      </div>

      <AktiveFilter chips={chips} onZuruecksetzen={zuruecksetzen}
        onEntfernen={(key) => setzen({ [key]: key === "overdue" ? false : "" })} />

      <ListenRahmen
        liste={liste}
        ladeText="Buchungsklärungen werden geladen …"
        einheit={["Vorgang", "Vorgänge"]}
        leer={reconciliationEmptyState({ count: rows.length, provider: filter.provider, overdue: filter.overdue })}
        gefiltert={chips.length > 0}
        onZuruecksetzen={zuruecksetzen}
        seite={seite}
        proSeite={PAGE_SIZE}
        onSeite={blaettern}
      >
        <>
          <div className="table-card adm-recon-table">
            <table>
              <caption className="sr-only">
                Offene Buchungsklärungen — Vorgang, Anbieter, Sendung, Anbieterausgang, Beginn, Entscheidbarkeit und Aktion.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Vorgang</th>
                  <th scope="col">Anbieter</th>
                  <th scope="col">Sendung</th>
                  <th scope="col">Anbieterausgang</th>
                  <th scope="col">Begonnen</th>
                  <th scope="col">Entscheidung</th>
                  <th scope="col" className="adm-col-action">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`att-${row.id}`}>
                    <td><AttemptCell row={row} /></td>
                    <td>{providerLabel(row.provider)}</td>
                    <td><ShipmentCell row={row} /></td>
                    <td><StateBadge state={row.state} /></td>
                    <td className="adm-recon-time">{fmtDateTime(row.createdAt)}</td>
                    <td><DecisionCell row={row} /></td>
                    <td className="adm-col-action"><AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(row.id)}>Details</AdminDetailLink></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="adm-recon-cards">
            {rows.map((row) => (
              <li className="adm-scard" key={`c-${row.id}`}>
                <div className="adm-scard-head">
                  <AttemptCell row={row} />
                  <StateBadge state={row.state} />
                </div>
                <dl className="adm-scard-kv">
                  <div><dt>Anbieter</dt><dd>{providerLabel(row.provider)}</dd></div>
                  <div><dt>Sendung</dt><dd><ShipmentCell row={row} /></dd></div>
                  <div><dt>Begonnen</dt><dd>{fmtDateTime(row.createdAt)}</dd></div>
                  <div><dt>Entscheidung</dt><dd><DecisionCell row={row} /></dd></div>
                </dl>
                <div className="adm-scard-actions">
                  <AdminDetailLink className="btn btn-outline btn-sm" to={detailPath(row.id)}>Details</AdminDetailLink>
                </div>
              </li>
            ))}
          </ul>
        </>
      </ListenRahmen>

      <StuckClaimsSection refreshKey={refreshKey} bereit={!liste.erstesLaden} />
      <ProviderInvoiceSection onRecorded={() => setRefreshKey((k) => k + 1)} />
      <OwnPickupExposureSection refreshKey={refreshKey} />
    </div>
  );
}
