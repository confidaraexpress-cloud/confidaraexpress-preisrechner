// Tests für die Anzeigelogik der Betriebs-Queues (Adminübersicht, Package C):
// Vertragsschlüssel, Ziel des ältesten Falls, echte Serverwerte statt Schätzungen,
// Diagnosen ohne Handlungsaufforderung und ohne geratenen Beginn.
// Läuft über Node's eingebauten Test-Runner:
//   node --test src/utils/adminOperations.test.mjs   (bzw. `npm test`)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  OPERATIONS_QUEUES,
  OPERATIONS_DIAGNOSTICS,
  OPERATIONS_UNAVAILABLE,
  OPERATIONS_START_UNKNOWN,
  operationsTargetPath,
  operationsCasesPath,
  operationsCasesView,
  operationsDefinition,
  operationsQueueView,
  operationsViews,
  oldestDescription,
} from "./adminOperations.mjs";

const def = (key) => [...OPERATIONS_QUEUES, ...OPERATIONS_DIAGNOSTICS].find((d) => d.key === key);

test("genau die neunzehn Queues und vier Diagnosen des Backendvertrags — mit demselben Ziel je ältestem Fall", () => {
  assert.deepEqual(OPERATIONS_QUEUES.map((q) => q.key), [
    "reconciliation_open", "booking_overdue", "booking_without_open_attempt", "invoice_drift_unreviewed",
    "awb_missing", "label_missing", "cancellations_open", "additional_emails_failed", "invoice_mail_failed",
    "order_confirmation_mail_failed",
    // JOB-1/JOB-2 (Go-Live-Stabilisierung): liegen gebliebene Nacharbeiten und unklare Mailausgänge.
    "invoice_document_open", "invoice_mail_unclear", "invoice_mail_open", "order_confirmation_mail_unclear",
    "order_confirmation_mail_open", "additional_emails_unclear",
    // P5: offene Sammelrechnungsanträge und Sammelsendungen über der Frist ohne Rechnung.
    "billing_mode_requests_pending", "consolidated_uninvoiced_overdue",
    // Löschprüfung (2027-01): Kundenkonten mit abgelaufener Löschfrist.
    "retention_due",
  ]);
  assert.deepEqual(OPERATIONS_DIAGNOSTICS.map((q) => q.key), [
    "superseded_unresolved", "orphaned_unresolved", "contradictory_evidence", "booking_without_attempt",
  ]);
  const ziele = Object.fromEntries([...OPERATIONS_QUEUES, ...OPERATIONS_DIAGNOSTICS].map((q) => [q.key, q.target]));
  assert.deepEqual(ziele, {
    reconciliation_open: "attempt", booking_overdue: "attempt", booking_without_open_attempt: "shipment",
    invoice_drift_unreviewed: "attempt", awb_missing: "shipment", label_missing: "shipment",
    cancellations_open: "cancellation", additional_emails_failed: "shipment", invoice_mail_failed: "invoice",
    order_confirmation_mail_failed: "shipment", superseded_unresolved: "attempt", orphaned_unresolved: "attempt",
    contradictory_evidence: "attempt", booking_without_attempt: "shipment",
    invoice_document_open: "invoice", invoice_mail_unclear: "invoice", invoice_mail_open: "invoice",
    order_confirmation_mail_unclear: "shipment", order_confirmation_mail_open: "shipment",
    additional_emails_unclear: "shipment",
    billing_mode_requests_pending: "user", consolidated_uninvoiced_overdue: "shipment",
    retention_due: "user",
  });
  // Kein Text nennt einen Einkaufsanbieter — die Übersicht ist providerneutral beschriftet.
  for (const q of [...OPERATIONS_QUEUES, ...OPERATIONS_DIAGNOSTICS]) {
    assert.doesNotMatch(`${q.label} ${q.hint}`, /jumingo|transglobal/i, q.key);
  }
});

test("der Link zum ältesten Fall führt zum Datensatztyp der Queue — nur mit gültiger Kennung", () => {
  assert.equal(operationsTargetPath("attempt", 41), "/admin/reconciliation/41");
  assert.equal(operationsTargetPath("shipment", "77"), "/admin/shipments/77");
  assert.equal(operationsTargetPath("cancellation", 12), "/admin/cancellation-requests/12");
  assert.equal(operationsTargetPath("invoice", 3), "/admin/invoices/3");
  // P5: ein Sammelrechnungsantrag wird am Konto entschieden.
  assert.equal(operationsTargetPath("user", 12), "/admin/users/12");
  for (const falsch of [0, -1, 1.5, "abc", null, undefined, "1e3"]) {
    assert.equal(operationsTargetPath("attempt", falsch), falsch === "1e3" ? "/admin/reconciliation/1000" : null, String(falsch));
  }
  assert.equal(operationsTargetPath("unbekannt", 5), null);
});

test("ein echter Serverwert wird angezeigt — nie geschätzt; ohne Wert „nicht verfügbar“ und kein Link", () => {
  const offen = operationsQueueView(def("reconciliation_open"), { count: 3, oldestAt: "2026-09-12T09:00:00Z", oldestId: 41, actionableCount: 2 });
  assert.deepEqual([offen.state, offen.display, offen.count, offen.oldestTo, offen.actionableCount, offen.actionable],
    ["ready", "3", 3, "/admin/reconciliation/41", 2, true]);
  const leer = operationsQueueView(def("label_missing"), { count: 0, oldestAt: null, oldestId: null });
  assert.deepEqual([leer.display, leer.oldestTo, leer.actionable], ["0", null, false]);
  for (const kaputt of [undefined, null, {}, { count: "x" }, { count: -1 }, { count: 1.5 }, []]) {
    const v = operationsQueueView(def("awb_missing"), kaputt);
    assert.deepEqual([v.state, v.display, v.count, v.oldestTo], ["unavailable", "—", null, null], JSON.stringify(kaputt));
  }
  assert.equal(OPERATIONS_UNAVAILABLE, "Anzahl nicht verfügbar");
});

test("Diagnosen sind nie aktionsfähig; gesperrt ohne (offenen) Versuch behauptet keinen Beginn", () => {
  for (const key of ["booking_without_open_attempt", "booking_without_attempt"]) {
    // Auch wenn ein Zeitpunkt mitkäme: ohne belegbaren Beginn wird kein Alter gezeigt.
    const v = operationsQueueView(def(key), { count: 2, oldestAt: "2026-01-01T00:00:00Z", oldestId: 7 });
    assert.equal(v.actionable, false, key);
    assert.equal(v.startUnknown, true, key);
    assert.deepEqual(oldestDescription(v), { kind: "unknown_start", at: null }, key);
    assert.equal(v.oldestTo, "/admin/shipments/7", "der Einstieg bleibt möglich — nur ohne Alter");
  }
  for (const key of ["superseded_unresolved", "orphaned_unresolved", "contradictory_evidence"]) {
    const v = operationsQueueView(def(key), { count: 1, oldestAt: "2026-09-12T08:00:00Z", oldestId: 9 });
    assert.equal(v.actionable, false, key);
    assert.deepEqual(oldestDescription(v), { kind: "date", at: "2026-09-12T08:00:00Z" });
  }
  assert.equal(OPERATIONS_START_UNKNOWN, "Beginn unbekannt");
  assert.deepEqual(oldestDescription(operationsQueueView(def("label_missing"), { count: 0 })), { kind: "none", at: null });
});

test("operationsViews liest nur queues und diagnostics — ein Backend ohne Endpunkt ergibt „nicht verfügbar“", () => {
  const r = operationsViews({
    generatedAt: "2026-09-12T10:00:00Z",
    queues: { reconciliation_open: { count: 1, oldestAt: "t", oldestId: 5 }, fremd: { count: 99 } },
    diagnostics: { booking_without_attempt: { count: 4, oldestAt: null, oldestId: 3, startUnknown: true } },
  });
  assert.equal(r.generatedAt, "2026-09-12T10:00:00Z");
  assert.equal(r.queues.length, 19);
  assert.equal(r.diagnostics.length, 4);
  assert.equal(r.queues.find((v) => v.key === "reconciliation_open").display, "1");
  assert.equal(r.queues.find((v) => v.key === "awb_missing").state, "unavailable");
  assert.ok(!r.queues.some((v) => v.key === "fremd"), "ein unbekannter Schlüssel wird nicht angezeigt");
  assert.equal(r.diagnostics.find((v) => v.key === "booking_without_attempt").display, "4");
  const alt = operationsViews({});
  assert.ok([...alt.queues, ...alt.diagnostics].every((v) => v.state === "unavailable"));
  assert.equal(operationsViews(null).generatedAt, null);
});

test("INTERNAL-01: `label_missing` behauptet keinen Mangel beim Anbieter — es zählt „noch nicht gespeichert“", () => {
  const q = def("label_missing");
  assert.equal(q.label, "Versandlabel noch nicht gespeichert");
  assert.match(q.hint, /nicht abgerufen/);
  assert.match(q.hint, /nicht bereit/);
  assert.match(q.hint, /Abruf gescheitert/);
  // Weder die Überschrift noch der Hinweis sagen „fehlt“: CE hat es nur noch nicht.
  assert.doesNotMatch(`${q.label} ${q.hint}`, /fehlt/i);
});

test("Fallliste: jeder Fall mit auflösbarem Ziel und Belegnummer, ohne Beginn kein erfundenes Alter", () => {
  const antwort = { key: "awb_missing", target: "shipment", startUnknown: false, total: 3, limit: 25, offset: 0, cases: [
    { targetId: 77, since: "2026-10-01T08:00:00Z", number: "CE-2026-000077" },
    { targetId: 78, since: null, number: null },
    { targetId: "x", since: "2026-10-02T08:00:00Z", number: "CE-2026-000079" },
  ] };
  const v = operationsCasesView("awb_missing", antwort);
  assert.equal(v.total, 3);
  assert.deepEqual(v.faelle, [
    { id: 77, to: "/admin/shipments/77", title: "Sendung CE-2026-000077", detail: null, since: "2026-10-01T08:00:00Z" },
    { id: 78, to: "/admin/shipments/78", title: "Sendung 78", detail: null, since: null },
  ]);
  // Ein Buchungsvorgang nennt die Sendung und seine eigene Kennung; der Beginn ist ausdrücklich unbekannt.
  const versuch = operationsCasesView("superseded_unresolved", { target: "attempt", startUnknown: true, total: 1,
    cases: [{ targetId: 5, since: "2026-10-01T08:00:00Z", number: "CE-2026-000005" }] });
  assert.deepEqual(versuch.faelle[0], { id: 5, to: "/admin/reconciliation/5", title: "Sendung CE-2026-000005",
    detail: "Buchungsvorgang 5", since: null });
  assert.equal(versuch.startUnknown, true);
  // Eine unbrauchbare Antwort ist leer und ohne Zähler — nie 0.
  assert.deepEqual(operationsCasesView("awb_missing", null), { total: null, startUnknown: false, faelle: [] });
  assert.equal(operationsDefinition("erfunden"), null);
  assert.equal(operationsCasesPath("awb_missing"), "/admin/aufgaben/awb_missing");
});
