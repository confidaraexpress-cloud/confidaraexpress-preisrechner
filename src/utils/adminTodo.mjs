// ── Adminübersicht: „Zu erledigen" ──────────────────────────────────────────
//
// EINE Liste für alles, was ein Admin bearbeiten muss (UX-Paket 2). Sie setzt
// sich ausschließlich aus Zählern zusammen, die der Server bereits liefert:
//
//   • Listenzähler: das `total` vorhandener Adminlisten, abgefragt mit
//     pageSize 1 — die fünf Kennzahlen aus adminOverview.mjs, die offenen
//     Freischaltungen und zwei Zähler des Partnerprogramms (offene Anträge,
//     Versandnachweis-Queue).
//   • Betriebs-Queues: GET /admin/operations/queues (adminOperations.mjs).
//
// Es gibt keine geschätzte Zahl. Ein unbekannter Zähler (Ladefehler, Antwort
// ohne Zähler) wird NIE als 0 gezeigt: er steht als „nicht verfügbar" da. Eine 0
// heißt ausschließlich „keine offenen Fälle" — und nach einer gescheiterten
// Aktualisierung nur noch „beim letzten Stand keine offenen Fälle".
//
// Jede Aufgabe hat genau EIN Ziel: die Liste mit genau den gezählten Fällen, ohne
// eigene Liste die Fallliste der Aufgabe, bei einem einzigen Fall den Fall selbst.
//
// Die Queue `cancellations_open` zählt dieselbe Menge wie die Kennzahl
// „cancellations" (Backendfilter `open` = pending UND in_review). Sie erscheint
// deshalb nur einmal — als Listenzähler mit dem Weg zur Liste; den Zeitpunkt des
// ältesten Falls steuert die Queue bei (die Zahl bleibt die der Liste).

import { ADMIN_METRICS, adminMetricView } from "./adminOverview.mjs";
import {
  OPERATIONS_DIAGNOSTICS, OPERATIONS_QUEUES, operationsCasesPath, operationsQueueView,
} from "./adminOperations.mjs";
import { standText } from "./adminStand.mjs";

// Neue Kundenkonten, die auf die Freischaltung warten: GET /admin/users?status=pending (ohne Vertriebspartner und
// Testkonten, also ohne Überschneidung mit den Partneranträgen).
export const CUSTOMER_TASK_COUNTS = Object.freeze([
  Object.freeze({
    key: "accountsPending",
    label: "Freischaltungen",
    hint: "Neue Kundenkonten warten auf Prüfung",
    to: "/admin/users?status=pending",
    linkLabel: "Konten prüfen",
    params: Object.freeze({ status: "pending" }),
    tone: "warning",
  }),
]);

// Zwei Listenzähler des Partnerprogramms. `params` sind exakt die Filter des
// jeweiligen Endpunkts (api/adminApi.js) — keine erfundenen Felder.
export const PARTNER_TASK_COUNTS = Object.freeze([
  Object.freeze({
    key: "partnerApplications",
    label: "Partneranträge",
    hint: "Warten auf Prüfung und Freigabe",
    to: "/admin/partners?status=pending",
    linkLabel: "Anträge prüfen",
    params: Object.freeze({ status: "pending" }),
    tone: "warning",
  }),
  Object.freeze({
    key: "dispatchEvidence",
    label: "Versandnachweise",
    hint: "Versand fehlt oder ist ungeklärt",
    to: "/admin/partners/dispatch-evidence",
    linkLabel: "Nachweise prüfen",
    params: Object.freeze({}),
    tone: "warning",
  }),
]);

/** Alle Listenzähler der Übersicht: die fünf Kennzahlen, die Freischaltungen und die zwei Partnerzähler. */
export const ADMIN_COUNTS = Object.freeze([...ADMIN_METRICS, ...CUSTOMER_TASK_COUNTS, ...PARTNER_TASK_COUNTS]);

// Reihenfolge = Dringlichkeit. Bei Listenzählern überschreibt die Aufgabe nur
// Beschriftung und Linktext — Filter und Ziel bleiben die der Kennzahl. Queues
// tragen ihre Beschriftung aus adminOperations.mjs (eine Fassung).
export const ADMIN_TODO = Object.freeze([
  Object.freeze({ key: "reconciliation_open", source: "queue" }),
  Object.freeze({ key: "booking_overdue", source: "queue" }),
  Object.freeze({ key: "accountsPending", source: "count" }),
  Object.freeze({ key: "partnerApplications", source: "count" }),
  Object.freeze({ key: "dispatchEvidence", source: "count" }),
  Object.freeze({ key: "cancellations", source: "count", label: "Stornierungsanfragen", linkLabel: "Anfragen öffnen",
    oldestFrom: "cancellations_open" }),
  Object.freeze({ key: "support", source: "count", label: "Supportanfragen", linkLabel: "Anfragen öffnen" }),
  // P5: offene Anträge auf Sammelrechnung — Zahl und Weg zur Liste aus der Betriebsqueue.
  Object.freeze({ key: "billing_mode_requests_pending", source: "queue" }),
  Object.freeze({ key: "invoicesOverdue", source: "count", label: "Überfällige Rechnungen", linkLabel: "Rechnungen öffnen" }),
  Object.freeze({ key: "invoice_drift_unreviewed", source: "queue" }),
  // P5: Sammelsendungen, die nach der Frist auf keiner Rechnung stehen.
  Object.freeze({ key: "consolidated_uninvoiced_overdue", source: "queue" }),
  Object.freeze({ key: "awb_missing", source: "queue" }),
  Object.freeze({ key: "label_missing", source: "queue" }),
  // JOB-1/JOB-2: je Belegart erst der unklare Ausgang (vor erneutem Senden prüfen), dann der
  // gescheiterte, dann der nie versuchte Versand.
  Object.freeze({ key: "invoice_document_open", source: "queue" }),
  Object.freeze({ key: "invoice_mail_unclear", source: "queue" }),
  Object.freeze({ key: "invoice_mail_failed", source: "queue" }),
  Object.freeze({ key: "invoice_mail_open", source: "queue" }),
  Object.freeze({ key: "order_confirmation_mail_unclear", source: "queue" }),
  Object.freeze({ key: "order_confirmation_mail_failed", source: "queue" }),
  Object.freeze({ key: "order_confirmation_mail_open", source: "queue" }),
  Object.freeze({ key: "additional_emails_unclear", source: "queue" }),
  Object.freeze({ key: "additional_emails_failed", source: "queue" }),
  // Ohne Eile für den Betrieb, aber mit zugesagter Frist: Konten, deren Löschfrist abgelaufen ist.
  Object.freeze({ key: "retention_due", source: "queue" }),
]);

/** Queues, die bewusst NICHT als eigene Aufgabe erscheinen (siehe Kopf der Datei). */
export const ADMIN_TODO_EXCLUDED_QUEUES = Object.freeze(["cancellations_open"]);

/** Ruhige Kennzahlen ohne Handlungsbedarf — Bestand, keine Aufgabe. */
export const ADMIN_FIGURES = Object.freeze(["customers", "invoicesOpen"]);

/** Diagnosen: nie automatisch aktionsfähig, eigener eingeklappter Bereich. */
export const ADMIN_DIAGNOSTICS = Object.freeze([
  "booking_without_open_attempt",
  ...OPERATIONS_DIAGNOSTICS.map((d) => d.key),
]);

export const TODO_TEXTS = Object.freeze({
  title: "Zu erledigen",
  empty: "Nichts zu erledigen – es gibt keine offenen Vorgänge.",
  unavailable: "Anzahl nicht verfügbar:",
  loading: "Wird noch geladen:",
  // Admin Premium Finish 3.0: die erledigten Aufgaben stehen eingeklappt in einer ruhigen Zeile (Name der Liste).
  done: "Aufgabenarten ohne offene Fälle",
  calm: "Keine weiteren offenen Aufgaben",
  // Nach einer gescheiterten Aktualisierung: eine alte 0 belegt nicht, dass jetzt nichts offen ist.
  stale: "Beim letzten Stand ohne offene Fälle:",
  partialError: "Einige Zahlen konnten nicht geladen werden.",
  fullError: "Die Übersicht konnte nicht geladen werden.",
  fullErrorText: "Die Bereiche unten sind davon unabhängig erreichbar.",
  diagnosticsNote: "Diagnosen lösen nie automatisch eine Aktion aus – über das weitere Vorgehen entscheidet das Runbook.",
});

const QUEUE_DEFS = new Map(
  [...OPERATIONS_QUEUES, ...OPERATIONS_DIAGNOSTICS].map((d) => [d.key, d]));
const COUNT_DEFS = new Map(ADMIN_COUNTS.map((d) => [d.key, d]));

// Das eine Ziel einer Queue. Ohne Fälle führt nur eine vorhandene Liste weiter; ohne auflösbaren Fall die Fallliste.
function queueZiel(def, v) {
  if (def.listTo) return { to: def.listTo, linkLabel: "Fälle öffnen" };
  if (!v.count) return { to: null, linkLabel: "" };
  if (v.count === 1 && v.oldestTo) return { to: v.oldestTo, linkLabel: "Fall öffnen" };
  return { to: operationsCasesPath(def.key), linkLabel: "Fälle öffnen" };
}

function queueView(key, queues, queuesLoading, veraltetSeit) {
  const def = QUEUE_DEFS.get(key);
  const raw = queues && typeof queues === "object" ? queues[key] : undefined;
  const v = operationsQueueView(def, raw);
  // Ohne jeden geladenen Stand ist eine Queue „lädt", nicht „nicht verfügbar".
  if (v.state === "unavailable" && queuesLoading) return { ...v, source: "queue", state: "loading", display: "…" };
  return {
    ...v,
    ...queueZiel(def, v),
    source: "queue",
    veraltetSeit: v.state === "ready" && Number.isFinite(veraltetSeit) ? veraltetSeit : null,
  };
}

function countView(task, entries, queues) {
  const def = COUNT_DEFS.get(task.key);
  const v = adminMetricView(def, entries && typeof entries === "object" ? entries[task.key] : undefined);
  // Ältester Fall aus der Queue derselben Menge — nur mit echtem Serverwert.
  const q = task.oldestFrom && queues ? operationsQueueView(QUEUE_DEFS.get(task.oldestFrom), queues[task.oldestFrom]) : null;
  const mitAeltestem = q && q.state === "ready" && q.count > 0;
  return {
    ...v,
    source: "count",
    label: task.label || def.label,
    linkLabel: task.linkLabel || def.linkLabel,
    count: v.state === "ready" ? v.value : null,
    oldestAt: mitAeltestem ? q.oldestAt : null,
  };
}

/**
 * Anzeigemodell der Aufgabenliste in fester Reihenfolge.
 *
 * @param entries   key → { total, loading } der Listenzähler (wie die Kennzahlen)
 * @param ops       Antwort von GET /admin/operations/queues oder null
 * @param opsLoading true, solange noch KEIN Stand der Queues vorliegt
 * @param opsVeraltetSeit Zeitpunkt des letzten Standes, wenn die Aktualisierung der Queues gescheitert ist
 */
export function adminTodoViews({ entries, ops, opsLoading = false, opsVeraltetSeit = null } = {}) {
  const q = ops && typeof ops === "object" && !Array.isArray(ops) && ops.queues && typeof ops.queues === "object"
    ? ops.queues : null;
  return ADMIN_TODO.map((task) => (task.source === "queue"
    ? queueView(task.key, q, opsLoading && !q, opsVeraltetSeit)
    : countView(task, entries, q)));
}

const veraltet = (v) => Number.isFinite(v?.veraltetSeit);

/** Teilt die Aufgaben in offen (> 0), unbekannt, ladend, erledigt (= 0) und „0, aber nicht mehr aktuell“. */
export function groupAdminTodo(views) {
  const list = Array.isArray(views) ? views : [];
  return {
    open: list.filter((v) => v.state === "ready" && v.count > 0),
    unavailable: list.filter((v) => v.state === "unavailable"),
    loading: list.filter((v) => v.state === "loading"),
    stale: list.filter((v) => v.state === "ready" && v.count === 0 && veraltet(v)),
    done: list.filter((v) => v.state === "ready" && v.count === 0 && !veraltet(v)),
  };
}

/** Ältester Zeitpunkt der nicht mehr aktuellen Werte; ohne solche Werte null. */
export function staleSince(views) {
  const zeiten = (Array.isArray(views) ? views : []).filter(veraltet).map((v) => v.veraltetSeit);
  return zeiten.length ? Math.min(...zeiten) : null;
}

/**
 * Meldung einer gescheiterten Aktualisierung. Alte Zahlen bleiben stehen und nennen ihren Stand; Zahlen ohne jeden Wert
 * sind ausdrücklich nicht geladen.
 */
export function refreshErrorText(views, jetzt = Date.now()) {
  const seit = staleSince(views);
  if (seit === null) return TODO_TEXTS.partialError;
  const ohneWert = (Array.isArray(views) ? views : []).some((v) => v.state === "unavailable");
  return ohneWert
    ? `${TODO_TEXTS.partialError} Ältere Zahlen haben den ${standText(seit, jetzt)}.`
    : `Die Aktualisierung ist fehlgeschlagen. Ältere Zahlen haben den ${standText(seit, jetzt)}.`;
}

// ── Texte rund um die Zahlen (Admin Premium Finish 3.0) ──
// Gezählt werden Aufgabenarten (Karten), nie Fälle über Aufgaben hinweg: dieselbe Sendung kann in mehreren Mengen stehen
// (etwa Trackingnummer und Label), eine Summe wäre falsch.

/** Einheit neben der Zahl einer offenen Aufgabe: „1 offener Fall“, „3 offene Fälle“. */
export function openCasesUnit(count) {
  return count === 1 ? "offener Fall" : "offene Fälle";
}

/**
 * Zahl neben „Zu erledigen“: „1 Aufgabenart offen“, „4 Aufgabenarten offen“ — Kategorien, keine Fälle. Ist eine Zahl
 * unbekannt oder lädt sie noch, ist sie nur eine Untergrenze: „mindestens 4 Aufgabenarten offen“.
 */
export function openTasksText(n, mindestens = false) {
  const text = `${n} ${n === 1 ? "Aufgabenart" : "Aufgabenarten"} offen`;
  return mindestens ? `mindestens ${text}` : text;
}

/** Zeile der erledigten Aufgaben: „1 Aufgabenart ohne offene Fälle“, „18 Aufgabenarten ohne offene Fälle“. */
export function doneTasksText(n) {
  return `${n} ${n === 1 ? "Aufgabenart" : "Aufgabenarten"} ohne offene Fälle`;
}

/**
 * „Keine weiteren offenen Aufgaben“ gilt nur, wenn es offene Aufgaben gibt und KEINE Zahl unbekannt oder veraltet ist
 * oder noch lädt — sonst wäre es eine Behauptung über Zahlen, die nicht vorliegen. Ohne offene Aufgabe sagt das die
 * leere Zeile.
 */
export function todoRestIsCalm(gruppen) {
  const g = gruppen && typeof gruppen === "object" ? gruppen : {};
  const anzahl = (k) => (Array.isArray(g[k]) ? g[k].length : 0);
  return anzahl("open") > 0 && anzahl("unavailable") === 0 && anzahl("loading") === 0 && anzahl("stale") === 0;
}

/** Die ruhigen Kennzahlen (Bestand) im Muster der bisherigen Kennzahlenkarten. */
export function adminFigureViews(entries) {
  const e = entries && typeof entries === "object" ? entries : {};
  return ADMIN_FIGURES.map((key) => adminMetricView(COUNT_DEFS.get(key), e[key]));
}

/** Die Diagnosen der Betriebssicht — nie aktionsfähig. */
export function adminDiagnosticViews({ ops, opsLoading = false, opsVeraltetSeit = null } = {}) {
  const r = ops && typeof ops === "object" && !Array.isArray(ops) ? ops : {};
  const quellen = { ...(r.queues && typeof r.queues === "object" ? r.queues : {}),
    ...(r.diagnostics && typeof r.diagnostics === "object" ? r.diagnostics : {}) };
  const geladen = Boolean(r.queues || r.diagnostics);
  return ADMIN_DIAGNOSTICS.map((key) => queueView(key, geladen ? quellen : null, opsLoading && !geladen, opsVeraltetSeit));
}

/**
 * Kurzfassung für die eingeklappte Zeile der Diagnosen. Gezählt werden die Hinweisarten: dieselbe Sendung kann unter
 * mehreren stehen, eine Fallsumme wäre falsch.
 */
export function diagnosticsSummary(views) {
  const list = Array.isArray(views) ? views : [];
  if (list.length === 0 || list.some((v) => v.state === "loading")) return "wird geladen";
  if (list.every((v) => v.state === "unavailable")) return "Anzahl nicht verfügbar";
  const arten = list.filter((v) => v.state === "ready" && v.count > 0).length;
  const teilweise = list.some((v) => v.state === "unavailable") ? " (teilweise nicht verfügbar)" : "";
  if (arten === 0) return `keine Fälle${teilweise}`;
  return `${arten} ${arten === 1 ? "Hinweisart" : "Hinweisarten"} mit Fällen${teilweise}`;
}

/** Sind alle Zahlen der Seite ohne Wert? Dann ersetzt eine Fehlerkarte Liste und Kennzahlen. */
export function overviewWithoutValues(todoViews, figureViews) {
  const alle = [...(Array.isArray(todoViews) ? todoViews : []), ...(Array.isArray(figureViews) ? figureViews : [])];
  return alle.length > 0 && alle.every((v) => v.state === "unavailable");
}
