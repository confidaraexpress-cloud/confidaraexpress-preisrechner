import React, { useEffect, useState } from "react";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { AktiveFilter, ListenRahmen } from "../../components/admin/AdminListe";
import { useAdminListe } from "../../components/admin/useAdminListe";
import { useListenAdresse } from "../../components/admin/useListenAdresse";
import { listAdminSupportRequests } from "../../api/adminApi";
import {
  supportReplyStateMeta,
  SUPPORT_CATEGORY_FILTER_OPTIONS,
  SUPPORT_LIST_ERROR,
  SUPPORT_NEEDS_ACTION,
  SUPPORT_NEEDS_ACTION_ERSATZ,
  SUPPORT_SEARCH_MAX,
  SUPPORT_SORT_DEFAULT,
  SUPPORT_STATUS_FILTER_OPTIONS,
  normalizeSupportQuery,
  normalizeSupportRequest,
  supportCustomerCell,
  supportEmptyState,
  supportLabel,
  supportMailProblems,
  supportStatusMeta,
  toSupportApiFilters,
} from "../../utils/adminSupportView.mjs";
import { SUCHE_FEHLT_HINWEIS } from "../../utils/suchSpeicher.mjs";

const PAGE_SIZE = 25;

const ERROR_MESSAGES = {
  400: "Ungültiger Filter. Bitte prüfen Sie Ihre Eingabe.",
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
};

// ── Response-Container defensiv lesen. Die Feld-Normalisierung der einzelnen
// Zeilen übernimmt zentral normalizeSupportRequest. ─────────────────────────
function selectRows(d) {
  if (Array.isArray(d)) return d;
  if (d && typeof d === "object") {
    for (const k of ["supportRequests", "support_requests", "requests", "data", "items", "results", "rows"]) {
      if (Array.isArray(d[k])) return d[k];
    }
  }
  return [];
}



function fmtDateTime(v) {
  if (!v) return "—";
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  const t = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
  return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" })}, ${t} Uhr`;
}

const detailPath = (id) => `/admin/support-requests/${encodeURIComponent(id)}`;

// ── Zellen ──────────────────────────────────────────────────────────────────
// Die Ticketnummer ist die fachliche Kennung und der Link; die technische ID
// bleibt sekundär und wird nie als eigene Spalte gezeigt.
function TicketCell({ row }) {
  return (
    <div>
      {row.id != null
        ? <AdminDetailLink className="adm-sup-ticket" to={detailPath(row.id)}>{supportLabel(row)}</AdminDetailLink>
        : <span className="adm-sup-ticket">{supportLabel(row)}</span>}
      {row.categoryLabel && <span className="adm-sup-sub">{row.categoryLabel}</span>}
    </div>
  );
}

// Firma primär, Ansprechpartner/Kundennummer sekundär — nie die user_id.
function CustomerCell({ row }) {
  const c = supportCustomerCell(row);
  const uid = row.customer?.id;
  return (
    <div className="adm-sup-cust">
      {uid != null && c.known
        ? <AdminDetailLink className="adm-sup-cust-name" to={`/admin/users/${encodeURIComponent(uid)}`}>{c.primary}</AdminDetailLink>
        : <span className={`adm-sup-cust-name${c.known ? "" : " adm-muted"}`}>{c.primary}</span>}
      {c.secondary && <span className="adm-sup-sub">{c.secondary}</span>}
    </div>
  );
}

// Der Betreff ist nutzergenerierter Freitext: als REINER Text gerendert (React
// escaped ihn, kein dangerouslySetInnerHTML) und in der Liste auf zwei Zeilen
// begrenzt. Den vollen Text und die Nachricht zeigt nur die Detailseite.
function SubjectCell({ row }) {
  const subject = typeof row.subject === "string" ? row.subject.replace(/\s+/g, " ").trim() : "";
  if (!subject) return <span className="adm-muted">—</span>;
  return <p className="adm-sup-subject">{subject}</p>;
}

function StatusBadge({ row }) {
  const [cls, fallback] = supportStatusMeta(row.status);
  return <span className={`badge ${cls}`}>{row.statusLabel || fallback}</span>;
}

// Antwortbedarf — serverseitig abgeleitet, zusätzlich zum Status. Ohne eigene
// Adminglocke ist das der Weg, auf dem neue Kundenantworten sichtbar werden.
function ReplyStateBadge({ row }) {
  const meta = supportReplyStateMeta(row);
  if (!meta) return null;
  return <span className={`badge ${meta[0]} adm-sup-replybadge`}>{meta[1]}</span>;
}

// Zustellprobleme kompakt und getrennt benennen — NIE der technische Fehlertext.
// Den vollen Hinweis zeigt ausschließlich die Detailseite.
function MailProblemCell({ row }) {
  const problems = supportMailProblems(row);
  if (problems.length === 0) return null;
  return (
    <span className="adm-sup-mailwarn" title={`Zustellproblem: ${problems.join(", ")}`}>
      {problems.length === 2 ? "Beide E-Mails" : problems[0]}
    </span>
  );
}

// Status, Kategorie, Kunde (?userId=…, verlinkt aus dem Kundenprofil) und Seite stehen in der Adresse, vom Suchtext nur
// eine Kennung (utils/adminListenAdresse.mjs). Auswahlfelder wirken sofort; die Suche wird bewusst NICHT bei jedem Tastendruck
// gesendet, sondern erst beim Absenden.
export default function AdminSupportRequestsPage() {
  const { filter, seite, setzen, blaettern, zuruecksetzen } = useListenAdresse("support");
  const [draftQuery, setDraftQuery] = useState(filter.q);
  // Ändert sich die Adresse von außen, folgt das Suchfeld ihr.
  useEffect(() => { setDraftQuery(filter.q); }, [filter.q]);
  const [sucheFehlt, setSucheFehlt] = useState(false);

  const liste = useAdminListe({
    schluessel: JSON.stringify([filter, seite]),
    seite,
    proSeite: PAGE_SIZE,
    abfrage: async () => {
      const r = await listAdminSupportRequests({
        page: seite, pageSize: PAGE_SIZE,
        // sort ist bei der zentralen Liste immer 'queue' (Arbeitsreihenfolge des Supports).
        // 'recent' nutzt ausschließlich der Abschnitt im Kundenprofil.
        ...toSupportApiFilters({ ...filter, sort: SUPPORT_SORT_DEFAULT }),
        ...(filter.userId ? { userId: Number(filter.userId) } : {}),
      });
      // Ein Server ohne „Handlungsbedarf“ antwortet 400: dann gilt sichtbar der bisherige Filter „Offen“.
      if (r.status === 400 && filter.status === SUPPORT_NEEDS_ACTION) {
        setzen({ status: SUPPORT_NEEDS_ACTION_ERSATZ });
        return null;
      }
      // Ein Server ohne diese Suche antwortet 404: dann die Liste ohne Suchbegriff, sichtbar so benannt.
      if (r.status === 404 && filter.q) {
        setSucheFehlt(true);
        setzen({ q: "" });
        return null;
      }
      return r;
    },
    zeilen: (d) => selectRows(d).map(normalizeSupportRequest).filter(Boolean),
    fehlerText: (status) => ERROR_MESSAGES[status] || SUPPORT_LIST_ERROR,
  });
  const { rows } = liste;

  const applySearch = (e) => { e.preventDefault(); setSucheFehlt(false); setzen({ q: normalizeSupportQuery(draftQuery) }); };

  // Der Name steht in den Anfragen dieses Kunden; ohne Anfragen bleibt die Kennung.
  const ersterKunde = filter.userId && rows.length > 0 ? supportCustomerCell(rows[0]) : null;
  const optionLabel = (optionen, wert) => (optionen.find((o) => o.value === wert) || {}).label;
  const chips = [
    filter.status && { key: "status", label: `Status: ${optionLabel(SUPPORT_STATUS_FILTER_OPTIONS, filter.status)}` },
    filter.category && { key: "category", label: `Kategorie: ${optionLabel(SUPPORT_CATEGORY_FILTER_OPTIONS, filter.category)}` },
    filter.q && { key: "q", label: `Suche: ${filter.q}` },
    filter.userId && { key: "userId", label: `Kunde: ${ersterKunde?.known ? ersterKunde.primary : `#${filter.userId}`}` },
  ].filter(Boolean);
  // Der Leerzustand unterscheidet „nichts vorhanden" von „Filter liefert nichts" — irgendein Filter genügt.
  const emptyState = supportEmptyState({ count: rows.length,
    status: chips.length === 1 && filter.status ? filter.status : chips.length > 0 ? "aktiv" : "" });

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title={<>Supportanfragen</>}
        subtitle={<>Anfragen aus dem Kundenbereich. Antworten schreiben Sie in der Anfrage; Status oder Vermerk zu
            ändern verschickt keine Nachricht an den Kunden.</>}
        actions={(
          <AdminAktualisieren onClick={liste.neuLaden} disabled={liste.laedt} />
        )}
      />

      <form className="adm-filters" onSubmit={applySearch} role="search">
        <div className="adm-filter-field">
          <label htmlFor="f-sup-status">Status</label>
          <select id="f-sup-status" value={filter.status} onChange={(e) => setzen({ status: e.target.value })}>
            {SUPPORT_STATUS_FILTER_OPTIONS.map((o) => (
              <option key={o.value || "all"} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        <div className="adm-filter-field">
          <label htmlFor="f-sup-category">Kategorie</label>
          <select
            id="f-sup-category" value={filter.category}
            onChange={(e) => setzen({ category: e.target.value })}
          >
            {SUPPORT_CATEGORY_FILTER_OPTIONS.map((o) => (
              <option key={o.value || "all"} value={o.value}>{o.label}</option>
            ))}
          </select>
        </div>
        {/* Die Suche wird erst beim Absenden gesendet (Enter genügt) — kein Request je Tastendruck. */}
        <div className="adm-filter-field adm-filter-search">
          <label htmlFor="f-sup-q">Ticketnummer oder Betreff</label>
          <div className="adm-filter-suche">
            <input
              id="f-sup-q" type="search" value={draftQuery}
              maxLength={SUPPORT_SEARCH_MAX}
              autoComplete="off"
              placeholder="z. B. CE-SUP26-00001"
              onChange={(e) => setDraftQuery(e.target.value)}
            />
            <button type="submit" className="btn btn-primary btn-sm">Suchen</button>
          </div>
        </div>
      </form>

      {sucheFehlt && <div className="alert alert-info" role="status">{SUCHE_FEHLT_HINWEIS}</div>}

      <AktiveFilter chips={chips} onZuruecksetzen={zuruecksetzen} onEntfernen={(key) => setzen({ [key]: "" })} />

      <ListenRahmen
        liste={liste}
        ladeText="Supportanfragen werden geladen …"
        einheit={["Anfrage", "Anfragen"]}
        leer={emptyState}
        gefiltert={chips.length > 0}
        onZuruecksetzen={zuruecksetzen}
        seite={seite}
        proSeite={PAGE_SIZE}
        onSeite={blaettern}
      >
        <>
          {/* Desktop: sechs Spalten mit relativen Breiten — kein horizontales Scrollen. */}
          <div className="table-card adm-sup-table">
            <table>
              <caption className="sr-only">
                Supportanfragen — Ticket, Kunde, Betreff, Status, Eingangszeitpunkt und Aktion.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Ticket</th>
                  <th scope="col">Kunde</th>
                  <th scope="col">Betreff</th>
                  <th scope="col">Status</th>
                  <th scope="col">Eingegangen</th>
                  <th scope="col" className="adm-col-action">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={row.id != null ? `sup-${row.id}` : `row-${i}`}>
                    <td><TicketCell row={row} /></td>
                    <td><CustomerCell row={row} /></td>
                    <td><SubjectCell row={row} /></td>
                    <td><StatusBadge row={row} /><ReplyStateBadge row={row} /><MailProblemCell row={row} /></td>
                    <td className="adm-sup-time">{fmtDateTime(row.createdAt)}</td>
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
          <ul className="adm-sup-cards">
            {rows.map((row, i) => (
              <li className="adm-scard" key={row.id != null ? `c-${row.id}` : `c-row-${i}`}>
                <div className="adm-scard-head">
                  <TicketCell row={row} />
                  <div><StatusBadge row={row} /><ReplyStateBadge row={row} /><MailProblemCell row={row} /></div>
                </div>
                <dl className="adm-scard-kv">
                  <div><dt>Kunde</dt><dd><CustomerCell row={row} /></dd></div>
                  <div><dt>Betreff</dt><dd><SubjectCell row={row} /></dd></div>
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
