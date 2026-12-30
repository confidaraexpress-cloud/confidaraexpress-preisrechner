import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { PasskeyHinweis } from "../../components/admin/PasskeyHinweis";
import { RuntimePanel } from "../../components/admin/RuntimePanel";
import { Icon, ICON_SIZE } from "../../components/ui/Icon";
import { RaumSymbol } from "../../components/ui/RaumSymbol";
import {
  aufgaben, buchung, dokumente, drucken, email, klaerung, kunden, paket, partner, preisrechner, protokoll, rechnung,
  sammelrechnung, storno, support,
} from "../../components/ui/raumsymbole.mjs";
import { ErrorState, ListSkeleton } from "../../components/ui/StateView";
import { metricsFailureKind, selectListTotal } from "../../utils/adminOverview.mjs";
import {
  getAdminCustomerAccountCount, listAdminInvoices, listAdminCancellationRequests,
  listAdminSupportRequests, listAdminUsers, getAdminOperationsQueues,
  listAdminSalesPartners, listAdminDispatchEvidenceQueue,
} from "../../api/adminApi";
import {
  OPERATIONS_START_UNKNOWN, OPERATIONS_UNAVAILABLE, oldestDescription,
} from "../../utils/adminOperations.mjs";
import {
  ADMIN_COUNTS, TODO_TEXTS, adminDiagnosticViews, adminFigureViews, adminTodoViews,
  diagnosticsSummary, doneTasksText, groupAdminTodo, openCasesUnit, openTasksText, overviewWithoutValues,
  refreshErrorText, staleSince, todoRestIsCalm,
} from "../../utils/adminTodo.mjs";
import { standText } from "../../utils/adminStand.mjs";

// ── Adminübersicht ───────────────────────────────────────────────────────────
// Oben „Zu erledigen" (UX-Paket 2): EINE Liste aller offenen Vorgänge. Jede Karte
// ist genau ein Link zu genau den gezählten Fällen. Darunter die ruhigen
// Kennzahlen (Bestand), die Bereiche und — eingeklappt — die technischen Diagnosen.
//
// Datenherkunft: AUSSCHLIESSLICH Serverzähler. Listenzähler über die
// Listen-Endpunkte mit pageSize 1 (nur der Gesamtzähler zählt, die Zeilen
// werden verworfen), die Betriebs-Queues und — für „Kunden" — der eigene
// Zähler GET /admin/metrics/customer-accounts (nur echte Kundenkonten; das
// total der Kundenliste enthält auch Admin- und Altkonten). Keine
// hochgerechnete Zahl; ohne Zähler steht „nicht verfügbar" da, nie eine 0. Nach
// einer gescheiterten Aktualisierung bleiben die letzten Zahlen mit ihrem
// Zeitpunkt stehen — „Nichts zu erledigen" sagt dann niemand. Was bewusst fehlt
// (keine Serverquelle): Abrechnungsdaten zur Prüfung, offene Auszahlungen.

// Ein Endpunkt je Zähler — dieselben Wrapper, die auch die Listenseiten nutzen.
const LOADERS = {
  customers: () => getAdminCustomerAccountCount(),
  invoicesOpen: (p) => listAdminInvoices(p),
  invoicesOverdue: (p) => listAdminInvoices(p),
  cancellations: (p) => listAdminCancellationRequests(p),
  support: (p) => listAdminSupportRequests(p),
  accountsPending: (p) => listAdminUsers(p),
  partnerApplications: (p) => listAdminSalesPartners(p),
  dispatchEvidence: (p) => listAdminDispatchEvidenceQueue(p),
};

// Admin-Vereinfachung (2026-11-10): dieselbe Reihenfolge und dieselben Namen wie die Navigation —
// seitdem ist jede Seite auch dort erreichbar (Sammelrechnungsanträge und Preisrechner vorher nur hier).
const BEREICHE = [
  { to: "/admin/users", title: "Kunden", motiv: kunden,
    desc: "Konten prüfen, freischalten und Aufschläge pflegen." },
  { to: "/admin/shipments", title: "Sendungen", motiv: paket,
    desc: "Sendungen ansehen, Label und Sendungsverfolgung abrufen." },
  { to: "/admin/invoices", title: "Rechnungen", motiv: rechnung,
    desc: "Zahlungsstatus, Rechnungsdokumente und Versand." },
  { to: "/admin/support-requests", title: "Supportanfragen", motiv: support,
    desc: "Anfragen beantworten und bearbeiten." },
  { to: "/admin/cancellation-requests", title: "Stornierungsanfragen", motiv: storno,
    desc: "Stornowünsche prüfen und entscheiden." },
  { to: "/admin/reconciliation", title: "Buchungsklärung", motiv: klaerung,
    desc: "Buchungen mit unklarem Ergebnis prüfen und entscheiden." },
  { to: "/admin/billing-mode-requests", title: "Sammelrechnungsanträge", motiv: sammelrechnung,
    desc: "Anträge auf die Sammelrechnung prüfen." },
  { to: "/admin/partners", title: "Vertriebspartner", motiv: partner,
    desc: "Anträge, Partner, Versandnachweise und Gutschriften." },
  { to: "/admin/public-calculator", title: "Preisrechner", motiv: preisrechner,
    desc: "Aufschlag und Verfügbarkeit des öffentlichen Preisrechners." },
  { to: "/admin/invoices/backfill", title: "Vorschau-PDFs", motiv: drucken,
    desc: "Rechnungsbereitschaft prüfen, Vorschauen und Rechtstexte ansehen." },
  { to: "/admin/audit-logs", title: "Protokoll", motiv: protokoll,
    desc: "Alle protokollierten Adminvorgänge." },
];

// Symbol je Aufgabenart — dasselbe Motiv wie der Bereich, in den die Karte führt.
const AUFGABEN_MOTIV = {
  reconciliation_open: klaerung, booking_overdue: klaerung, accountsPending: kunden, partnerApplications: partner,
  dispatchEvidence: dokumente, cancellations: storno, support, billing_mode_requests_pending: sammelrechnung,
  invoicesOverdue: rechnung, invoice_drift_unreviewed: rechnung, consolidated_uninvoiced_overdue: sammelrechnung,
  awb_missing: paket, label_missing: drucken, invoice_document_open: dokumente, invoice_mail_unclear: email,
  invoice_mail_failed: email, invoice_mail_open: email, order_confirmation_mail_unclear: buchung,
  order_confirmation_mail_failed: buchung, order_confirmation_mail_open: buchung, additional_emails_unclear: email,
  additional_emails_failed: email,
};

// Herkunft für die Detailseiten: „Zurück" führt wieder hierher.
const VON_HIER = { from: "/admin" };

// Eine ruhige Kennzahl (Bestand) — Beschriftung, Zahl, Kontextzeile.
// R9 (WCAG 2.5.3): kein aria-label mehr — es ersetzte den sichtbaren WERT, ein Screenreader las
// „Kunden — Zur Kundenliste“ ohne die Zahl. Der Name entsteht jetzt aus dem sichtbaren Inhalt;
// das Linkziel ergänzt ein nur vorgelesener Zusatz.
function MetricCard({ view }) {
  return (
    <li>
      <Link to={view.to} className="adm-metric">
        <span className="adm-metric-label">{view.label}</span>
        <span className="adm-metric-row">
          <span className="adm-metric-value" aria-live="off">{view.display}</span>
        </span>
        <span className="adm-metric-hint">
          {view.state === "unavailable" ? view.unavailableText
            : view.veraltetSeit != null ? standText(view.veraltetSeit) : view.hint}
        </span>
        <span className="sr-only"> — {view.linkLabel}</span>
      </Link>
    </li>
  );
}

function fmtDateTime(v) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString("de-DE", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

// Eine Aufgabe bzw. Diagnose: genau ein Ziel, also ist die ganze Karte der Link — zur gefilterten Liste, zur Fallliste
// oder bei einem einzigen Fall zu diesem Fall. Ohne Fälle bleibt sie eine ruhige Fläche. Die Zahl steht allein in
// `.adm-ops-count` (Tests und Screenreader lesen sie dort), daneben ihre Einheit („3 offene Fälle"). Eine Diagnose ist
// nie eine Handlungsaufforderung.
function TaskCard({ view, loading, mitEinheit = false }) {
  const queue = view.source === "queue";
  // Ein Listenzähler kann den Zeitpunkt des ältesten Falls aus der Queue derselben Menge tragen.
  const oldest = queue ? oldestDescription(view)
    : view.oldestAt ? { kind: "date", at: view.oldestAt } : { kind: "none" };
  const klassen = ["ce-card", "adm-ops-item", "adm-ops-item--karte", view.tone === "diagnostic" ? "adm-ops-item--diagnostic" : ""]
    .filter(Boolean).join(" ");
  const daten = queue ? { "data-queue": view.key } : { "data-task": view.key };
  const motiv = view.tone === "diagnostic" ? null : AUFGABEN_MOTIV[view.key];
  const inhalt = (
    <>
      {motiv && <span className="adm-ops-zeichen"><RaumSymbol m={motiv} s={28} /></span>}
      <span className="adm-ops-label">{view.label}</span>
      <span className="adm-ops-row">
        <span className="adm-ops-count" aria-live="off">{loading ? "…" : view.display}</span>
        {mitEinheit && !loading && view.state === "ready" && (
          <span className="adm-ops-unit">{openCasesUnit(view.count)}</span>
        )}
      </span>
      <span className="adm-ops-hint">{!loading && view.state === "unavailable" ? OPERATIONS_UNAVAILABLE : view.hint}</span>
      {oldest.kind === "date" && <span className="adm-ops-oldest">Ältester Fall: {fmtDateTime(oldest.at)}</span>}
      {oldest.kind === "unknown_start" && <span className="adm-ops-oldest">{OPERATIONS_START_UNKNOWN}</span>}
      {view.veraltetSeit != null && <span className="adm-ops-stand">{standText(view.veraltetSeit)}</span>}
      {view.to && (
        <span className="adm-ops-ziel"><span className="adm-ops-ziel-text">{view.linkLabel}</span><Icon n="chevronRight" s={ICON_SIZE.sm} /></span>
      )}
    </>
  );
  return (
    <li className={klassen} {...daten}>
      {view.to
        ? <Link className="adm-ops-karte adm-ops-link" to={view.to} state={VON_HIER}>{inhalt}</Link>
        : <div className="adm-ops-karte">{inhalt}</div>}
    </li>
  );
}

// Eine Zeile „Name · Name …" — mit Weg zur Liste, wo es einen gibt.
function TaskNames({ views, withLinks = false }) {
  return views.map((v, i) => (
    <React.Fragment key={v.key}>
      {i > 0 && " · "}
      {withLinks && v.to ? <Link to={v.to} state={VON_HIER}>{v.label}</Link> : v.label}
    </React.Fragment>
  ));
}

export default function AdminOverviewPage() {
  // key → { total, loading, stand, veraltet }. Ein bereits geladener Wert bleibt bei einem
  // späteren Fehler stehen und nennt dann seinen Zeitpunkt.
  const [entries, setEntries] = useState(() =>
    Object.fromEntries(ADMIN_COUNTS.map((m) => [m.key, { total: null, loading: true }])));
  const [counts, setCounts] = useState({ succeeded: 0, failed: 0 });
  const [ops, setOps] = useState({ loading: true, failed: false, data: null, stand: null });
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const loadCounts = useCallback(async () => {
    setEntries((prev) => Object.fromEntries(
      ADMIN_COUNTS.map((m) => [m.key, { ...prev[m.key], loading: true }])));

    let erfolgreich = 0;
    let gescheitert = 0;
    await Promise.all(ADMIN_COUNTS.map(async (m) => {
      let total = null;
      try {
        // pageSize 1: die Zeilen interessieren hier nicht, nur der Zähler.
        let r = await LOADERS[m.key]({ ...m.params, page: 1, pageSize: 1 });
        // Ein Server ohne den neueren Filterwert antwortet 400: dann zählt der bisherige.
        if (r.status === 400 && m.ersatz) r = await LOADERS[m.key]({ ...m.ersatz, page: 1, pageSize: 1 });
        if (r.ok) {
          const d = await r.json().catch(() => null);
          total = selectListTotal(d);
          erfolgreich += 1;
        } else if (r.status !== 401 && r.status !== 403) {
          // 401/403 behandelt apiFetch zentral (Logout/Redirect).
          gescheitert += 1;
        }
      } catch {
        gescheitert += 1;
      }
      if (!mountedRef.current) return;
      setEntries((prev) => ({
        ...prev,
        // Ein neuer Wert ersetzt den alten; ohne neuen Wert bleibt der alte mit seinem Zeitpunkt stehen.
        [m.key]: total !== null
          ? { total, loading: false, stand: Date.now(), veraltet: false }
          : { ...prev[m.key], loading: false, veraltet: prev[m.key]?.total != null },
      }));
    }));
    if (mountedRef.current) setCounts({ succeeded: erfolgreich, failed: gescheitert });
  }, []);

  // Betriebs-Queues (Package C): ein eigener Abruf. Ein bereits geladener Stand
  // bleibt bei einem Fehler stehen.
  const loadOps = useCallback(async () => {
    setOps((prev) => ({ ...prev, loading: true }));
    try {
      const r = await getAdminOperationsQueues();
      if (!mountedRef.current) return;
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) return; // zentraler Redirect via apiFetch
        setOps((prev) => ({ ...prev, loading: false, failed: true }));
        return;
      }
      const d = await r.json();
      if (!mountedRef.current) return;
      setOps({ loading: false, failed: false, data: d, stand: Date.now() });
    } catch {
      if (mountedRef.current) setOps((prev) => ({ ...prev, loading: false, failed: true }));
    }
  }, []);

  const loadAll = useCallback(() => { loadCounts(); loadOps(); }, [loadCounts, loadOps]);
  useEffect(() => { loadAll(); }, [loadAll]);

  const opsErstesLaden = ops.loading && !ops.data;
  const opsVeraltetSeit = ops.failed && ops.data ? ops.stand : null;
  const todo = adminTodoViews({ entries, ops: ops.data, opsLoading: opsErstesLaden, opsVeraltetSeit });
  const gruppen = groupAdminTodo(todo);
  const figures = adminFigureViews(entries);
  const diagnosen = adminDiagnosticViews({ ops: ops.data, opsLoading: opsErstesLaden, opsVeraltetSeit });
  const alleZahlen = [...todo, ...figures];
  // So alt ist die älteste der gezeigten Zahlen.
  const staende = [ops.stand, ...Object.values(entries).map((e) => e.stand)].filter(Number.isFinite);
  const stand = staende.length > 0 ? Math.min(...staende) : null;

  const laedt = ops.loading || Object.values(entries).some((e) => e.loading);
  const erstesLaden = gruppen.loading.length === todo.length;
  // Fehlerart über alle Abrufe: Listenzähler und Queues zusammen.
  const fehlerart = metricsFailureKind(
    counts.succeeded + (!ops.loading && !ops.failed ? 1 : 0),
    counts.failed + (ops.failed ? 1 : 0),
  );
  const ohneWerte = !laedt && overviewWithoutValues(todo, figures);
  const nichtAktuell = fehlerart !== "none" || staleSince(alleZahlen) !== null;
  const restRuhig = todoRestIsCalm(gruppen);

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title="Übersicht"
        actions={(
          // Suche über alle Kunden, Sendungen und Rechnungen (Admin-App 2026-11-22) und „Aktualisieren“ als eine Gruppe:
          // am Telefon stehen beide in einer Zeile, „Aktualisieren“ dort als Symbol mit unverändertem Namen (admin.css).
          <div className="adm-ov-aktionen">
            {/* Sichtbar wie im Konzept ohne Verb (die Lupe trägt es) — so passt der Text auch neben „Aktualisieren“;
                der Name enthält den sichtbaren Text vollständig (WCAG 2.5.3). */}
            <Link to="/admin/suche" className="adm-suchfeld-link" id="adm-suche-start" aria-label="Sendung, Kunde oder Rechnung suchen">
              <Icon n="search" s={ICON_SIZE.md} />
              <span>Sendung, Kunde oder Rechnung</span>
            </Link>
            <AdminAktualisieren onClick={loadAll} disabled={laedt} />
          </div>
        )}
      />

      <PasskeyHinweis />

      {/* Der Fehler ersetzt die Zahlen nicht — er steht als schmale Zeile darüber.
          Nur wenn gar kein Wert vorliegt, füllt er die Fläche. */}
      {nichtAktuell && !ohneWerte && (
        <div className="adm-note adm-note--warning adm-inline-error" role="alert">
          <span>{refreshErrorText(alleZahlen)}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={loadAll} disabled={laedt}>
            Erneut versuchen
          </button>
        </div>
      )}

      {fehlerart !== "none" && ohneWerte ? (
        <div className="ce-card">
          <ErrorState
            title={TODO_TEXTS.fullError}
            text={TODO_TEXTS.fullErrorText}
            action={(
              <button type="button" className="btn btn-outline btn-sm" onClick={loadAll} disabled={laedt}>
                Erneut versuchen
              </button>
            )}
          />
        </div>
      ) : (
        <>
          <section className="adm-section" aria-labelledby="adm-ov-todo" id="adm-todo">
            {/* Kopf: Überschrift und — neben ihr, nicht in ihr — die Zahl der offenen Aufgaben (Karten, keine Summe).
                Ist eine Zahl unbekannt oder lädt sie noch, ist sie nur eine Untergrenze („mindestens …“). */}
            <div className="adm-todo-kopf">
              {/* Das Symbol lebt nur, solange etwas offen ist. */}
              <RaumSymbol m={aufgaben} s={44} lebt={gruppen.open.length > 0} licht={gruppen.open.length > 0} className="adm-todo-zeichen" />
              <h2 className="adm-section-title" id="adm-ov-todo">{TODO_TEXTS.title}</h2>
              {!erstesLaden && gruppen.open.length > 0 && (
                <span className="adm-todo-zahl">{openTasksText(gruppen.open.length, !restRuhig)}</span>
              )}
              {stand !== null && <span className="adm-todo-stand">{standText(stand)}</span>}
            </div>
            {erstesLaden ? (
              <div className="ce-card"><ListSkeleton rows={3} label="Offene Vorgänge werden geladen …" /></div>
            ) : (
              <>
                {gruppen.open.length > 0 && (
                  <ul className="adm-ops adm-todo" aria-label="Offene Vorgänge">
                    {gruppen.open.map((v) => <TaskCard key={v.key} view={v} mitEinheit />)}
                  </ul>
                )}
                {gruppen.open.length === 0 && gruppen.unavailable.length === 0 && gruppen.loading.length === 0
                  && gruppen.stale.length === 0 && (
                  <p className="ce-card adm-todo-empty" id="adm-todo-empty">{TODO_TEXTS.empty}</p>
                )}
                {gruppen.unavailable.length > 0 && (
                  <p className="adm-todo-line adm-todo-unavailable" id="adm-todo-unavailable">
                    <span className="adm-todo-line-label">{TODO_TEXTS.unavailable}</span>{" "}
                    <TaskNames views={gruppen.unavailable} withLinks />
                  </p>
                )}
                {gruppen.loading.length > 0 && (
                  <p className="adm-todo-line" id="adm-todo-loading">
                    <span className="adm-todo-line-label">{TODO_TEXTS.loading}</span>{" "}
                    <TaskNames views={gruppen.loading} />
                  </p>
                )}
                {/* Zuletzt 0, aber die Aktualisierung ist gescheitert: kein Beleg, dass jetzt nichts offen ist. */}
                {gruppen.stale.length > 0 && (
                  <p className="adm-todo-line" id="adm-todo-stale">
                    <span className="adm-todo-line-label">{TODO_TEXTS.stale}</span>{" "}
                    <TaskNames views={gruppen.stale} withLinks />
                  </p>
                )}
                {/* Erledigte Aufgaben (Zahl 0): eine ruhige, aufklappbare Zeile. „Keine weiteren offenen Aufgaben"
                    nur, wenn keine Zahl unbekannt oder veraltet ist oder noch lädt; unbekannte Zahlen stehen offen
                    darüber. */}
                {gruppen.done.length > 0 && (
                  <details className={restRuhig ? "adm-todo-rest adm-todo-rest--ruhig" : "adm-todo-rest"}>
                    <summary className="adm-todo-rest-summary">
                      {restRuhig && <span className="adm-todo-rest-titel">{TODO_TEXTS.calm}</span>}
                      <span>{doneTasksText(gruppen.done.length)}</span>
                    </summary>
                    <ul className="adm-todo-rest-list adm-todo-done" id="adm-todo-done" aria-label={TODO_TEXTS.done}>
                      {gruppen.done.map((v) => <li key={v.key}>{v.label}</li>)}
                    </ul>
                  </details>
                )}
              </>
            )}
          </section>

          <section className="adm-section" aria-labelledby="adm-ov-kennzahlen">
            <h2 className="adm-section-title" id="adm-ov-kennzahlen">Kennzahlen</h2>
            <ul className="adm-metrics">
              {figures.map((v) => <MetricCard key={v.key} view={v} />)}
            </ul>
          </section>
        </>
      )}

      {/* Sekundäre Bereichslinks als Navigationskarten — dieselben Ziele stehen
          in der Navigation; hier ergänzen sie nur die kurze Beschreibung. */}
      <section className="adm-section adm-bereiche" aria-labelledby="adm-ov-bereiche">
        <h2 className="adm-section-title" id="adm-ov-bereiche">Bereiche</h2>
        <ul className="adm-tiles">
          {BEREICHE.map((b) => (
            <li key={b.to}>
              <Link to={b.to} className="adm-tile">
                <span className="adm-tile-zeichen"><RaumSymbol m={b.motiv} s={32} /></span>
                <span className="adm-tile-title">{b.title}</span>
                <span className="adm-tile-desc">{b.desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Diagnosen (Package C): nie automatisch aktionsfähig — eingeklappt, die
          Kurzfassung nennt trotzdem, ob es Fälle gibt. */}
      <details className="adm-section adm-diag" id="adm-diag">
        <summary className="adm-todo-rest-summary adm-diag-summary">
          Technische Hinweise <span className="adm-diag-count">· {diagnosticsSummary(diagnosen)}</span>
        </summary>
        <p className="adm-diag-note">{TODO_TEXTS.diagnosticsNote}</p>
        <ul className="adm-ops" aria-label="Diagnosen">
          {diagnosen.map((v) => <TaskCard key={v.key} view={v} loading={v.state === "loading"} />)}
        </ul>
      </details>

      {/* Betriebssicht der API: Messwerte, Auffälligkeiten, Testwarnung — lädt erst beim Öffnen. */}
      <RuntimePanel />
    </div>
  );
}
