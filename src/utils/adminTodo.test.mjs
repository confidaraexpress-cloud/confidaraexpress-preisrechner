// Adminübersicht „Zu erledigen" (UX-Paket 2): eine Aufgabenliste aus vorhandenen
// Serverzählern — nichts geschätzt, Unbekanntes nie als 0, jede Queue genau einmal.
//
// Run: node --test src/utils/adminTodo.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  ADMIN_COUNTS, ADMIN_DIAGNOSTICS, ADMIN_FIGURES, ADMIN_TODO, ADMIN_TODO_EXCLUDED_QUEUES, CUSTOMER_TASK_COUNTS,
  PARTNER_TASK_COUNTS, TODO_TEXTS, adminDiagnosticViews, adminFigureViews, adminTodoViews, diagnosticsSummary,
  doneTasksText, groupAdminTodo, openCasesUnit, openTasksText, overviewWithoutValues, refreshErrorText, staleSince,
  todoRestIsCalm,
} from "./adminTodo.mjs";
import { ADMIN_METRICS } from "./adminOverview.mjs";
import { OPERATIONS_DIAGNOSTICS, OPERATIONS_QUEUES } from "./adminOperations.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const bereit = (total) => ({ total, loading: false });
const ENTRIES = {
  customers: bereit(11), invoicesOpen: bereit(6), invoicesOverdue: bereit(2), cancellations: bereit(0),
  support: bereit(5), accountsPending: bereit(0), partnerApplications: bereit(3), dispatchEvidence: bereit(0),
};
const OPS = {
  queues: {
    reconciliation_open: { count: 1, oldestAt: "2026-10-07T08:00:00Z", oldestId: 41 },
    booking_overdue: { count: 0 }, booking_without_open_attempt: { count: 2, oldestId: 9 },
    invoice_drift_unreviewed: { count: 0 }, awb_missing: { count: 4, oldestAt: "2026-10-01T08:00:00Z", oldestId: 77 },
    label_missing: { count: 0 }, cancellations_open: { count: 5, oldestId: 3 },
    additional_emails_failed: { count: 0 }, invoice_mail_failed: { count: 0 }, order_confirmation_mail_failed: { count: 0 },
    invoice_document_open: { count: 0 }, invoice_mail_unclear: { count: 0 }, invoice_mail_open: { count: 0 },
    order_confirmation_mail_unclear: { count: 0 }, order_confirmation_mail_open: { count: 0 },
    additional_emails_unclear: { count: 0 },
    // P5: zwei offene Sammelrechnungsanträge (Ziel: Konto 12), keine überfällige Sammelsendung.
    billing_mode_requests_pending: { count: 2, oldestAt: "2026-10-05T08:00:00Z", oldestId: 12 },
    consolidated_uninvoiced_overdue: { count: 0 },
    retention_due: { count: 0 },
  },
  diagnostics: {
    superseded_unresolved: { count: 0 }, orphaned_unresolved: { count: 1, oldestAt: "2026-10-02T08:00:00Z", oldestId: 5 },
    contradictory_evidence: { count: 0 }, booking_without_attempt: { count: 0 },
  },
};

test("1 — jede Betriebs-Queue ist genau einmal zugeordnet: Aufgabe, Diagnose oder bewusst ausgelassen", () => {
  const todoQueues = ADMIN_TODO.filter((t) => t.source === "queue").map((t) => t.key);
  const alle = [...OPERATIONS_QUEUES, ...OPERATIONS_DIAGNOSTICS].map((q) => q.key);
  const zugeordnet = [...todoQueues, ...ADMIN_DIAGNOSTICS, ...ADMIN_TODO_EXCLUDED_QUEUES];
  assert.deepEqual([...zugeordnet].sort(), [...alle].sort(), "eine Queue fehlt oder ist doppelt");
  assert.equal(new Set(zugeordnet).size, zugeordnet.length);
  // Die ausgelassene Queue zählt dieselbe Menge wie die Kennzahl — sie fehlt nicht, sie steht einmal da.
  assert.deepEqual(ADMIN_TODO_EXCLUDED_QUEUES, ["cancellations_open"]);
  assert.ok(ADMIN_TODO.some((t) => t.key === "cancellations" && t.source === "count"));
  assert.equal(ADMIN_METRICS.find((m) => m.key === "cancellations").params.status, "open");
  // Eine Diagnose ist nie eine Aufgabe.
  for (const key of ADMIN_DIAGNOSTICS) assert.equal(todoQueues.includes(key), false, `${key} als Aufgabe`);
});

test("2 — jeder Listenzähler ist Aufgabe oder Kennzahl, genau einmal; die Partnerzähler nutzen nur Vertragsfilter", () => {
  const todoCounts = ADMIN_TODO.filter((t) => t.source === "count").map((t) => t.key);
  assert.deepEqual([...todoCounts, ...ADMIN_FIGURES].sort(), ADMIN_COUNTS.map((c) => c.key).sort());
  assert.deepEqual(PARTNER_TASK_COUNTS.map((c) => [c.key, c.params]),
    [["partnerApplications", { status: "pending" }], ["dispatchEvidence", {}]]);
  assert.equal(PARTNER_TASK_COUNTS[0].to, "/admin/partners?status=pending");
  assert.equal(PARTNER_TASK_COUNTS[1].to, "/admin/partners/dispatch-evidence");
  // Freischaltungen: neue Kundenkonten mit Status „ausstehend“, Ziel ist genau diese gefilterte Liste.
  assert.deepEqual(CUSTOMER_TASK_COUNTS.map((c) => [c.key, c.label, c.params, c.to]),
    [["accountsPending", "Freischaltungen", { status: "pending" }, "/admin/users?status=pending"]]);
  assert.ok(ADMIN_TODO.some((t) => t.key === "accountsPending" && t.source === "count"));
});

test("3 — Reihenfolge nach Dringlichkeit, Werte nur aus der jeweiligen Quelle", () => {
  const views = adminTodoViews({ entries: ENTRIES, ops: OPS });
  assert.deepEqual(views.map((v) => v.key), ADMIN_TODO.map((t) => t.key));
  const nach = Object.fromEntries(views.map((v) => [v.key, v]));
  assert.equal(nach.reconciliation_open.count, 1);
  assert.equal(nach.reconciliation_open.oldestTo, "/admin/reconciliation/41");
  assert.equal(nach.reconciliation_open.to, "/admin/reconciliation");
  assert.equal(nach.booking_overdue.to, "/admin/reconciliation?overdue=true", "die Liste trägt den Filter der Aufgabe");
  assert.equal(nach.awb_missing.count, 4);
  assert.equal(nach.awb_missing.to, "/admin/aufgaben/awb_missing", "mehrere Fälle ohne eigene Liste öffnen die Fallliste");
  const einer = { ...OPS, queues: { ...OPS.queues, awb_missing: { count: 1, oldestAt: "2026-10-01T08:00:00Z", oldestId: 77 },
    label_missing: { count: 1, oldestId: null } } };
  const mitEinem = Object.fromEntries(adminTodoViews({ entries: ENTRIES, ops: einer }).map((v) => [v.key, v]));
  assert.equal(mitEinem.awb_missing.to, "/admin/shipments/77", "der einzige Fall öffnet sich direkt");
  assert.equal(mitEinem.label_missing.to, "/admin/aufgaben/label_missing", "ohne auflösbaren Fall die Fallliste, nie ein geratenes Ziel");
  assert.equal(nach.label_missing.to, null, "ohne Fälle und ohne Liste kein Ziel");
  assert.equal(nach.partnerApplications.count, 3);
  assert.equal(nach.partnerApplications.label, "Partneranträge");
  assert.equal(nach.support.label, "Supportanfragen");
  assert.equal(nach.cancellations.count, 0, "die Kennzahl, nicht die gleichnamige Queue (5)");
  // Jede Karte hat genau EIN Ziel: die gefilterte Liste. Der Zeitpunkt des ältesten Falls kommt aus der Queue derselben
  // Menge und steht als Text — ohne Queuewert (oder bei 0) fehlt er, ein eigenes zweites Ziel gibt es nicht.
  assert.equal(nach.cancellations.to, "/admin/cancellation-requests?status=open");
  const mitZeit = { ...OPS, queues: { ...OPS.queues, cancellations_open: { count: 5, oldestAt: "2026-10-03T08:00:00Z", oldestId: 3 } } };
  const stornos = (ops) => Object.fromEntries(adminTodoViews({ entries: ENTRIES, ops }).map((v) => [v.key, v])).cancellations;
  assert.equal(stornos(mitZeit).oldestAt, "2026-10-03T08:00:00Z");
  assert.equal(stornos(null).oldestAt, null);
  assert.equal(stornos({ ...OPS, queues: { ...OPS.queues, cancellations_open: { count: 0, oldestAt: "2026-10-03T08:00:00Z" } } }).oldestAt, null);
  assert.equal(nach.invoicesOverdue.count, 2);
  assert.equal(nach.invoicesOverdue.to, "/admin/invoices?overdue=true");
  assert.equal(nach.invoicesOverdue.oldestAt, null, "nur die Stornierungen tragen einen ältesten Fall");
  // P5: Sammelrechnungsanträge führen zur Liste; der älteste Fall ist das Konto, auf dem entschieden wird.
  assert.equal(nach.billing_mode_requests_pending.count, 2);
  assert.equal(nach.billing_mode_requests_pending.label, "Sammelrechnungsanträge");
  assert.equal(nach.billing_mode_requests_pending.to, "/admin/billing-mode-requests");
  assert.equal(nach.billing_mode_requests_pending.oldestTo, "/admin/users/12");
  assert.equal(nach.consolidated_uninvoiced_overdue.count, 0);
  assert.equal(nach.consolidated_uninvoiced_overdue.label, "Sammelsendungen ohne Rechnung");
});

test("4 — Gruppen: offen > 0, erledigt = 0, unbekannt nie als 0", () => {
  const g = groupAdminTodo(adminTodoViews({ entries: ENTRIES, ops: OPS }));
  assert.deepEqual(g.open.map((v) => v.key),
    ["reconciliation_open", "partnerApplications", "support", "billing_mode_requests_pending", "invoicesOverdue", "awb_missing"]);
  assert.ok(g.done.some((v) => v.key === "cancellations"));
  assert.deepEqual(g.unavailable, []);
  assert.deepEqual(g.loading, []);

  // Ein Zähler ohne Wert (Fehler oder Antwort ohne total) ist „nicht verfügbar" — weder offen noch erledigt.
  const ohne = groupAdminTodo(adminTodoViews({ entries: { ...ENTRIES, partnerApplications: { total: null, loading: false } }, ops: OPS }));
  assert.ok(ohne.unavailable.some((v) => v.key === "partnerApplications"));
  assert.equal(ohne.done.some((v) => v.key === "partnerApplications"), false);
  assert.equal(ohne.open.some((v) => v.key === "partnerApplications"), false);
  const v = ohne.unavailable.find((x) => x.key === "partnerApplications");
  assert.equal(v.display, "—");
  assert.equal(v.count, null);

  // Queues ohne Antwort: unbekannt; vor dem ersten Stand: „lädt", nicht „nicht verfügbar".
  const ohneQueues = groupAdminTodo(adminTodoViews({ entries: ENTRIES, ops: null }));
  assert.ok(ohneQueues.unavailable.some((x) => x.key === "reconciliation_open"));
  const laedt = groupAdminTodo(adminTodoViews({ entries: ENTRIES, ops: null, opsLoading: true }));
  assert.ok(laedt.loading.some((x) => x.key === "reconciliation_open"));
  assert.equal(laedt.unavailable.some((x) => x.key === "reconciliation_open"), false);
});

test("4a — gescheiterte Aktualisierung: alte Zahlen bleiben mit ihrem Stand, eine alte 0 ist nie „erledigt“", () => {
  const stand = Date.parse("2026-10-07T12:05:00Z"); // 14:05 Uhr in Berlin
  const alt = (total) => ({ total, loading: false, veraltet: true, stand });
  const entries = { ...ENTRIES, support: alt(5), cancellations: alt(0) };
  const views = adminTodoViews({ entries, ops: OPS });
  const g = groupAdminTodo(views);
  assert.ok(g.open.some((v) => v.key === "support" && v.count === 5 && v.veraltetSeit === stand), "die alte Zahl verschwindet");
  assert.ok(g.stale.some((v) => v.key === "cancellations"));
  assert.equal(g.done.some((v) => v.key === "cancellations"), false, "eine alte 0 gilt als erledigt");
  assert.equal(todoRestIsCalm(g), false, "„Keine weiteren offenen Aufgaben“ trotz alter Zahlen");
  assert.equal(staleSince(views), stand);
  assert.equal(staleSince(adminTodoViews({ entries: ENTRIES, ops: OPS })), null);

  // Scheitern die Betriebszahlen, tragen alle ihre Aufgaben den Zeitpunkt des letzten Standes.
  const opsAlt = groupAdminTodo(adminTodoViews({ entries: ENTRIES, ops: OPS, opsVeraltetSeit: stand }));
  assert.ok(opsAlt.open.some((v) => v.key === "awb_missing" && v.veraltetSeit === stand));
  assert.ok(opsAlt.stale.some((v) => v.key === "label_missing"));
  assert.equal(opsAlt.done.every((v) => v.source === "count"), true);

  // Der Hinweis nennt den Stand; ohne jede alte Zahl bleibt der bisherige Satz.
  const jetzt = Date.parse("2026-10-07T12:30:00Z");
  assert.equal(refreshErrorText(views, jetzt), "Die Aktualisierung ist fehlgeschlagen. Ältere Zahlen haben den Stand 14:05 Uhr.");
  const gemischt = adminTodoViews({ entries: { ...entries, partnerApplications: { total: null, loading: false } }, ops: OPS });
  assert.equal(refreshErrorText(gemischt, jetzt), "Einige Zahlen konnten nicht geladen werden. Ältere Zahlen haben den Stand 14:05 Uhr.");
  assert.equal(refreshErrorText(adminTodoViews({ entries: { ...ENTRIES, support: { total: null, loading: false } }, ops: OPS }), jetzt),
    "Einige Zahlen konnten nicht geladen werden.");
  assert.equal(refreshErrorText(views, Date.parse("2026-10-08T06:00:00Z")),
    "Die Aktualisierung ist fehlgeschlagen. Ältere Zahlen haben den Stand 07.10., 14:05 Uhr.", "an einem anderen Tag mit Datum");
});

test("4b — Nacharbeiten (JOB-1/JOB-2): je Belegart unklar vor gescheitert vor nie versucht, jeweils mit ihrem Weg", () => {
  const reihenfolge = ADMIN_TODO.map((t) => t.key);
  const nachLabel = reihenfolge.indexOf("label_missing");
  assert.deepEqual(reihenfolge.slice(nachLabel + 1), [
    "invoice_document_open", "invoice_mail_unclear", "invoice_mail_failed", "invoice_mail_open",
    "order_confirmation_mail_unclear", "order_confirmation_mail_failed", "order_confirmation_mail_open",
    "additional_emails_unclear", "additional_emails_failed",
    // Löschprüfung: zugesagte Frist, aber kein Vorgang des laufenden Versands — deshalb zuletzt.
    "retention_due",
  ]);
  const ops = { ...OPS, queues: { ...OPS.queues,
    invoice_mail_unclear: { count: 1, oldestAt: "2026-10-12T08:00:00Z", oldestId: 31 },
    order_confirmation_mail_open: { count: 2, oldestAt: "2026-10-12T07:00:00Z", oldestId: 64 },
    // Ein unklarer Zusatzmailfall zählt in beiden Queues — die unklare nennt die Handlung.
    additional_emails_unclear: { count: 1, oldestAt: "2026-10-12T06:00:00Z", oldestId: 90 },
    additional_emails_failed: { count: 1, oldestAt: "2026-10-12T06:00:00Z", oldestId: 90 },
  } };
  const nach = Object.fromEntries(adminTodoViews({ entries: ENTRIES, ops }).map((v) => [v.key, v]));
  assert.deepEqual([nach.invoice_mail_unclear.count, nach.invoice_mail_unclear.to], [1, "/admin/invoices/31"]);
  assert.deepEqual([nach.order_confirmation_mail_open.count, nach.order_confirmation_mail_open.to],
    [2, "/admin/aufgaben/order_confirmation_mail_open"]);
  assert.deepEqual([nach.additional_emails_unclear.count, nach.additional_emails_unclear.to], [1, "/admin/shipments/90"]);
  assert.match(nach.additional_emails_unclear.hint, /Zusatzmails fehlgeschlagen/);
  for (const key of ["invoice_mail_unclear", "order_confirmation_mail_unclear", "additional_emails_unclear"]) {
    assert.match(nach[key].hint, /vor erneutem Senden prüfen/, key);
  }
  // Kein Serverwert für eine neue Queue (älteres Backend): „nicht verfügbar", nie 0.
  const alt = groupAdminTodo(adminTodoViews({ entries: ENTRIES, ops: { queues: { ...OPS.queues, invoice_mail_open: undefined } } }));
  assert.ok(alt.unavailable.some((v) => v.key === "invoice_mail_open"));
  assert.equal(alt.done.some((v) => v.key === "invoice_mail_open"), false);
});

test("5 — Kennzahlen und Diagnosen: nur Bestand bzw. nie aktionsfähig", () => {
  const figures = adminFigureViews(ENTRIES);
  assert.deepEqual(figures.map((f) => [f.key, f.display]), [["customers", "11"], ["invoicesOpen", "6"]]);
  assert.equal(figures.some((f) => f.actionable), false);

  const diag = adminDiagnosticViews({ ops: OPS });
  assert.deepEqual(diag.map((d) => d.key), ADMIN_DIAGNOSTICS);
  assert.equal(diag.some((d) => d.actionable), false, "eine Diagnose ist nie eine Handlungsaufforderung");
  // Zwei Hinweisarten mit zusammen drei gezählten Fällen: dieselbe Sendung kann unter beiden stehen — keine Fallsumme.
  assert.equal(diagnosticsSummary(diag), "2 Hinweisarten mit Fällen");
  assert.equal(diagnosticsSummary(adminDiagnosticViews({ ops: null })), "Anzahl nicht verfügbar");
  assert.equal(diagnosticsSummary(adminDiagnosticViews({ ops: null, opsLoading: true })), "wird geladen");
  assert.equal(diagnosticsSummary(adminDiagnosticViews({ ops: { queues: {}, diagnostics: {} } })), "Anzahl nicht verfügbar");
  const einer = { queues: { booking_without_open_attempt: { count: 0 } }, diagnostics: { superseded_unresolved: { count: 1 } } };
  assert.equal(diagnosticsSummary(adminDiagnosticViews({ ops: einer })), "1 Hinweisart mit Fällen (teilweise nicht verfügbar)");
});

test("6 — ohne jeden Wert ersetzt die Fehlerkarte die Liste; ein einzelner Wert genügt dagegen", () => {
  const leer = Object.fromEntries(ADMIN_COUNTS.map((c) => [c.key, { total: null, loading: false }]));
  const todo = adminTodoViews({ entries: leer, ops: null });
  assert.equal(overviewWithoutValues(todo, adminFigureViews(leer)), true);
  const einWert = { ...leer, customers: bereit(4) };
  assert.equal(overviewWithoutValues(adminTodoViews({ entries: einWert, ops: null }), adminFigureViews(einWert)), false);
});

test("7 — die Übersicht lädt nur vorhandene Listen mit pageSize 1 und rechnet nichts hoch", () => {
  const seite = ohneKommentare(read("../pages/admin/AdminOverviewPage.jsx"));
  assert.match(seite, /listAdminSalesPartners/);
  assert.match(seite, /listAdminDispatchEvidenceQueue/);
  assert.match(seite, /page: 1, pageSize: 1/);
  assert.match(seite, /getAdminOperationsQueues/);
  const modell = ohneKommentare(read("./adminTodo.mjs"));
  assert.equal(/rows\.length|\.length \* |estimate|schätz/i.test(modell), false);
  // Texte: kurz, ohne Technikbegriffe.
  for (const t of Object.values(TODO_TEXTS)) {
    assert.doesNotMatch(t, /Server|Backend|Queue|API|endpoint/i, t);
  }
});

test("8 — Admin Premium Finish 3.0: Einheit und Zahlen der Aufgaben, „Keine weiteren offenen Aufgaben“ nur mit allen Zahlen", () => {
  // Einheit neben der Zahl einer offenen Aufgabe (Betreiberauftrag: „3 offene Fälle“).
  assert.equal(openCasesUnit(1), "offener Fall");
  assert.equal(openCasesUnit(3), "offene Fälle");
  assert.equal(openCasesUnit(12), "offene Fälle");
  // Gezählt werden Aufgabenarten (Karten), keine Fälle über Aufgaben hinweg — und der Text sagt das auch.
  assert.equal(openTasksText(1), "1 Aufgabenart offen");
  assert.equal(openTasksText(6), "6 Aufgabenarten offen");
  // Mit unbekannter oder ladender Zahl ist die Zahl der Karten nur eine Untergrenze — nie eine vollständige Angabe.
  assert.equal(openTasksText(1, true), "mindestens 1 Aufgabenart offen");
  assert.equal(openTasksText(6, true), "mindestens 6 Aufgabenarten offen");
  assert.equal(openTasksText(6, false), "6 Aufgabenarten offen");
  assert.equal(doneTasksText(1), "1 Aufgabenart ohne offene Fälle");
  assert.equal(doneTasksText(15), "15 Aufgabenarten ohne offene Fälle");
  assert.equal(TODO_TEXTS.calm, "Keine weiteren offenen Aufgaben");

  // Mit allen Zahlen und offenen Aufgaben: ruhig. Die Zahl der Karten ist die Länge der offenen Gruppe — keine Summe.
  const alle = groupAdminTodo(adminTodoViews({ entries: ENTRIES, ops: OPS }));
  assert.equal(todoRestIsCalm(alle), true);
  assert.equal(openTasksText(alle.open.length), "6 Aufgabenarten offen");
  assert.equal(alle.open.length + alle.done.length, ADMIN_TODO.length, "jede Aufgabe ist offen oder erledigt");
  // Eine unbekannte Zahl: nie „keine weiteren“ — sie könnte offen sein.
  const unbekannt = groupAdminTodo(adminTodoViews({ entries: { ...ENTRIES, support: { total: null, loading: false } }, ops: OPS }));
  assert.equal(todoRestIsCalm(unbekannt), false);
  // Noch ladende Queues: ebenfalls nicht.
  const laedt = groupAdminTodo(adminTodoViews({ entries: ENTRIES, ops: null, opsLoading: true }));
  assert.equal(todoRestIsCalm(laedt), false);
  // Ohne offene Aufgabe sagt das die leere Zeile („Nichts zu erledigen“), nicht die ruhige Zeile.
  const nichts = groupAdminTodo(adminTodoViews({
    entries: Object.fromEntries(Object.keys(ENTRIES).map((k) => [k, bereit(0)])),
    ops: { queues: Object.fromEntries(Object.keys(OPS.queues).map((k) => [k, { count: 0 }])) },
  }));
  assert.equal(nichts.open.length, 0);
  assert.equal(todoRestIsCalm(nichts), false);
  assert.equal(todoRestIsCalm(null), false);
  assert.equal(todoRestIsCalm({}), false);
});
