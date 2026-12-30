import React from "react";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { AktiveFilter, ListenRahmen } from "../../components/admin/AdminListe";
import { useAdminListe } from "../../components/admin/useAdminListe";
import { useListenAdresse } from "../../components/admin/useListenAdresse";
import { listAdminBillingModeRequests } from "../../api/adminApi";
import { formatTimestampDayDe } from "../../utils/billingModeView.mjs";
import {
  ADMIN_BILLING_REQUEST_TEXT as T, BILLING_MODE_REQUEST_FILTER_OPTIONS, billingModeRequestCustomerCell,
  billingModeRequestEmptyState, billingModeRequestStatusMeta, normalizeAdminBillingModeRequest,
} from "../../utils/adminBillingModeRequests.mjs";

// Anträge auf Sammelrechnung (P5, Canonical v2.111). Die Liste zeigt und führt zum Kundendetail; entschieden
// wird dort — mit Kontodaten, Buchungsrahmen und Verlauf vor Augen. Offene Anträge stehen als Arbeitsliste
// mit dem ältesten zuerst; jeder Filter liest denselben Serverendpunkt.
const PAGE_SIZE = 25;
const ERROR_MESSAGES = {
  400: "Ungültiger Filter. Bitte prüfen Sie Ihre Eingabe.",
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
};
const kontoPfad = (id) => `/admin/users/${encodeURIComponent(id)}`;

function CustomerCell({ row }) {
  const c = billingModeRequestCustomerCell(row);
  const uid = row.customer?.id ?? row.userId;
  return (
    <div className="adm-bmr-cust">
      {uid != null && c.known
        ? <AdminDetailLink className="adm-bmr-cust-name" to={kontoPfad(uid)}>{c.primary}</AdminDetailLink>
        : <span className={`adm-bmr-cust-name${c.known ? "" : " adm-muted"}`}>{c.primary}</span>}
      {c.secondary && <span className="adm-bmr-sub">{c.secondary}</span>}
    </div>
  );
}

// Die Begründung ist Freitext des Kunden: als reiner Text gerendert (React escaped) und in der Liste gekürzt.
function NoteCell({ row }) {
  const text = row.customerNote ? row.customerNote.replace(/\s+/g, " ").trim() : "";
  return text ? <p className="adm-bmr-note">{text}</p> : <span className="adm-muted">—</span>;
}

function StatusBadge({ status }) {
  const [cls, label] = billingModeRequestStatusMeta(status);
  return <span className={`badge ${cls}`}>{label}</span>;
}

export default function AdminBillingModeRequestsPage() {
  // Statusfilter und Seite stehen in der Adresse; ohne Angabe gelten die offenen Anträge.
  const { filter: { status }, seite, setzen, blaettern, zuruecksetzen } = useListenAdresse("antraege");

  const liste = useAdminListe({
    schluessel: JSON.stringify([status, seite]),
    seite,
    proSeite: PAGE_SIZE,
    abfrage: () => listAdminBillingModeRequests({ status, limit: PAGE_SIZE, offset: (seite - 1) * PAGE_SIZE }),
    zeilen: (d) => (Array.isArray(d?.requests) ? d.requests : []).map(normalizeAdminBillingModeRequest).filter(Boolean),
    weiteres: (d) => ({ approvalAvailable: d?.approvalAvailable === true }),
    fehlerText: (code) => ERROR_MESSAGES[code] || T.listError,
  });
  const { rows } = liste;
  const chips = status === "pending" ? [] : [{ key: "status",
    label: `Status: ${(BILLING_MODE_REQUEST_FILTER_OPTIONS.find((o) => o.value === status) || {}).label}` }];

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title={<>{T.pageTitle}</>}
        subtitle={<>{T.pageSubtitle}</>}
        actions={(
          <AdminAktualisieren onClick={liste.neuLaden} disabled={liste.laedt} />
        )}
      />

      <div className="adm-filters">
        <div className="adm-filter-field">
          <label htmlFor="f-bmr-status">Status</label>
          <select id="f-bmr-status" value={status} onChange={(e) => setzen({ status: e.target.value })}>
            {BILLING_MODE_REQUEST_FILTER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </div>
      </div>

      <AktiveFilter chips={chips} onZuruecksetzen={zuruecksetzen} onEntfernen={zuruecksetzen} />

      {liste.weiteres?.approvalAvailable === false && (
        <div className="adm-note mt-8 adm-bmr-hint" id="adm-bmr-approval-unavailable"><span>{T.approvalUnavailable}</span></div>
      )}

      <ListenRahmen
        liste={liste}
        ladeText="Anträge werden geladen …"
        einheit={["Antrag", "Anträge"]}
        leer={billingModeRequestEmptyState(status)}
        gefiltert={chips.length > 0}
        onZuruecksetzen={zuruecksetzen}
        seite={seite}
        proSeite={PAGE_SIZE}
        onSeite={blaettern}
      >
        <>
          <div className="table-card adm-bmr-table">
            <table>
              <caption className="sr-only">Anträge auf Sammelrechnung — Kunde, Begründung, Status, beantragt am und Aktion.</caption>
              <thead>
                <tr>
                  <th scope="col">Kunde</th>
                  <th scope="col">Begründung</th>
                  <th scope="col">Status</th>
                  <th scope="col">Beantragt am</th>
                  <th scope="col" className="adm-col-action">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={`bmr-${row.id}`}>
                    <td><CustomerCell row={row} /></td>
                    <td><NoteCell row={row} /></td>
                    <td><StatusBadge status={row.status} /></td>
                    <td className="adm-bmr-time">{formatTimestampDayDe(row.requestedAt) || "—"}</td>
                    <td className="adm-col-action">
                      {row.userId != null
                        ? <AdminDetailLink className="btn btn-outline btn-sm" to={kontoPfad(row.userId)}>{T.review}</AdminDetailLink>
                        : <span className="adm-muted">—</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="adm-bmr-cards">
            {rows.map((row) => (
              <li className="adm-scard" key={`bmr-c-${row.id}`}>
                <div className="adm-scard-head">
                  <CustomerCell row={row} />
                  <StatusBadge status={row.status} />
                </div>
                <dl className="adm-scard-kv">
                  <div><dt>Begründung</dt><dd><NoteCell row={row} /></dd></div>
                  <div><dt>Beantragt am</dt><dd>{formatTimestampDayDe(row.requestedAt) || "—"}</dd></div>
                </dl>
                {row.userId != null && (
                  <div className="adm-scard-actions">
                    <AdminDetailLink className="btn btn-outline btn-sm" to={kontoPfad(row.userId)}>{T.review}</AdminDetailLink>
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
