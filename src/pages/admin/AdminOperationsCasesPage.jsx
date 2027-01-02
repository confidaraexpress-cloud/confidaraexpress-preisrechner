import React from "react";
import { useParams } from "react-router-dom";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { Icon, ICON_SIZE } from "../../components/ui/Icon";
import { AdminBackLink } from "../../components/admin/AdminBackLink";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { ListenRahmen } from "../../components/admin/AdminListe";
import { useAdminListe } from "../../components/admin/useAdminListe";
import { useListenAdresse } from "../../components/admin/useListenAdresse";
import { MonatlicheLoeschpruefung } from "../../components/admin/MonatlicheLoeschpruefung";
import { getAdminOperationsQueueCases, getAdminOperationsQueues } from "../../api/adminApi";
import {
  OPERATIONS_START_UNKNOWN, operationsCasesView, operationsDefinition, operationsOldestCase,
} from "../../utils/adminOperations.mjs";

// ── Fälle einer Aufgabe ─────────────────────────────────────────────────────
// Ziel einer Aufgabenkarte ohne eigene Listenseite: alle gezählten Fälle, älteste zuerst, jeder als EIN Link zu seinem
// Datensatz. Rein lesend; bearbeitet wird im Detail, dessen Rückweg wieder hierher führt.

const PAGE_SIZE = 25;
const ERROR_MESSAGES = { 429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut." };
const GENERIC_ERROR = "Die Fälle konnten nicht geladen werden. Bitte versuchen Sie es erneut.";

function fmtDateTime(v) {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "—"
    : d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

const stand = (aufgabe, d) => (Array.isArray(d?.cases) ? operationsCasesView(aufgabe, d) : operationsOldestCase(aufgabe, d));

function Kopf(props) {
  return <PageHeader variant="admin" backLink={<AdminBackLink to="/admin" label="Zurück zur Übersicht" />} {...props} />;
}

function Faelle({ aufgabe, titel, hinweis }) {
  const { seite, blaettern } = useListenAdresse("faelle");
  const liste = useAdminListe({
    schluessel: `${aufgabe}:${seite}`,
    seite,
    proSeite: PAGE_SIZE,
    abfrage: async () => {
      const r = await getAdminOperationsQueueCases(aufgabe, { page: seite, pageSize: PAGE_SIZE });
      // Ein Server ohne Fallliste kennt nur den ältesten Fall — dann steht wenigstens dieser da.
      return r.status === 404 ? getAdminOperationsQueues() : r;
    },
    // Ohne verwertbaren Stand wirft das hier: ein Fehler mit „Erneut versuchen“, nie „nichts mehr offen“.
    zeilen: (d) => stand(aufgabe, d).faelle,
    weiteres: (d) => ({ ...stand(aufgabe, d), nurAeltester: !Array.isArray(d?.cases) }),
    fehlerText: (status) => ERROR_MESSAGES[status] || GENERIC_ERROR,
  });
  const mehr = liste.weiteres || {};

  return (
    <>
      <Kopf title={titel} subtitle={hinweis} actions={(
        <AdminAktualisieren onClick={liste.neuLaden} disabled={liste.laedt} />
      )} />
      {mehr.nurAeltester && liste.rows.length > 0 && mehr.total > 1 && (
        <p className="adm-note adm-note--info" role="status">
          Die vollständige Liste ist noch nicht verfügbar. Sie sehen den ältesten von {mehr.total} Fällen.
        </p>
      )}
      <ListenRahmen
        liste={liste}
        ladeText="Fälle werden geladen …"
        einheit={["Fall", "Fälle"]}
        leer={{ title: "Hier ist nichts mehr offen.", text: "Alle Fälle dieser Aufgabe sind erledigt." }}
        seite={seite}
        proSeite={PAGE_SIZE}
        onSeite={blaettern}
        zusatz={mehr.startUnknown ? OPERATIONS_START_UNKNOWN : "Älteste zuerst"}
      >
        <ul className="table-card adm-faelle">
          {liste.rows.map((f) => (
            <li key={f.id}>
              <AdminDetailLink className="adm-fall" to={f.to}>
                <span className="adm-fall-text">
                  <span className="adm-fall-titel">{f.title}</span>
                  {f.detail && <span className="adm-fall-neben">{f.detail}</span>}
                </span>
                {f.since && <span className="adm-fall-seit">seit {fmtDateTime(f.since)}</span>}
                <Icon n="chevronRight" s={ICON_SIZE.md} />
              </AdminDetailLink>
            </li>
          ))}
        </ul>
      </ListenRahmen>
    </>
  );
}

export default function AdminOperationsCasesPage() {
  const { key } = useParams();
  const def = operationsDefinition(key);
  return (
    <div className="adm-page">
      {def
        ? <Faelle key={def.key} aufgabe={def.key} titel={def.label} hinweis={def.hint} />
        : <Kopf title="Aufgabe nicht gefunden"
          subtitle="Diese Aufgabe gibt es nicht. In der Übersicht sehen Sie alle offenen Aufgaben." />}
      {def?.key === "retention_due" && <MonatlicheLoeschpruefung />}
    </div>
  );
}
