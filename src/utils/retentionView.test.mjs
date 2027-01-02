import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeRetention, normalizeRetentionRuns, parseRetentionForm, retentionForm, retentionMeta, retentionSatz, tagText,
} from "./retentionView.mjs";

const r = (o = {}) => normalizeRetention({
  retention: { contractEndedOn: null, holdUntil: null, holdReason: null, dueOn: null, due: false, basis: null, editable: true, ...o },
  holdReasons: [{ value: "open_claim", label: "Offene Forderung oder Zahlung" }, { value: "", label: "kaputt" }],
});

test("1 — Normalisierung: ohne verwertbare Antwort kein Stand, Gründe nur mit Wert und Bezeichnung", () => {
  for (const roh of [null, {}, { retention: null }, { retention: { due: true } }]) assert.equal(normalizeRetention(roh), null);
  assert.deepEqual(r().holdReasons, [{ value: "open_claim", label: "Offene Forderung oder Zahlung" }]);
  assert.equal(r({ dueOn: "gestern" }).dueOn, null);
  assert.equal(tagText("2027-06-25"), "25.06.2027");
});

test("2 — Kurzfassung und Satz nennen Anlass und Datum, nie mehr als der Server weiß", () => {
  assert.deepEqual(retentionMeta(r()), ["badge-gray", "Keine Frist"]);
  assert.match(retentionSatz(r()), /keine Löschfrist/);
  const nie = r({ dueOn: "2026-12-07", due: true, basis: "not_approved" });
  assert.deepEqual(retentionMeta(nie), ["badge-red", "Frist abgelaufen"]);
  assert.equal(retentionSatz(nie), "Das Konto wurde nie freigeschaltet. Zu löschen oder zu anonymisieren seit 07.12.2026.");
  const ende = r({ contractEndedOn: "2027-01-31", dueOn: "2028-01-31", basis: "contract_ended" });
  assert.deepEqual(retentionMeta(ende), ["badge-gray", "Fällig am 31.01.2028"]);
  assert.equal(retentionSatz(ende), "Der Vertrag endete am 31.01.2027. Zu löschen oder zu anonymisieren ab 31.01.2028.");
  const mitAvv = r({ contractEndedOn: "2027-03-01", dueOn: "2027-04-05", latestOn: "2027-04-30", due: true, basis: "contract_ended" });
  assert.deepEqual(retentionMeta(mitAvv), ["badge-red", "Löschung fällig"]);
  assert.equal(retentionSatz(mitAvv), "Der Vertrag endete am 01.03.2027. Zu löschen oder zu anonymisieren seit 05.04.2027, spätestens am 30.04.2027.");
  assert.deepEqual(retentionMeta(r({ dueOn: "2026-12-07", holdUntil: "2027-03-31", holdReason: "open_claim", basis: "not_approved" })),
    ["badge-yellow", "Zurückgestellt bis 31.03.2027"]);
  assert.deepEqual(retentionMeta(r({ editable: false })), ["badge-gray", "Konto anonymisiert"]);
});

test("3 — Formular: alle drei Felder gehen immer mit, eine Zurückstellung braucht Datum und Grund", () => {
  assert.deepEqual(retentionForm(r()), { contractEndedOn: "", holdUntil: "", holdReason: "" });
  assert.deepEqual(parseRetentionForm({ contractEndedOn: "", holdUntil: "", holdReason: "" }), { ok: true, body: { contractEndedOn: null, holdUntil: null, holdReason: null } });
  assert.equal(parseRetentionForm({ contractEndedOn: "", holdUntil: "2027-03-31", holdReason: "" }).field, "holdReason");
  assert.equal(parseRetentionForm({ contractEndedOn: "", holdUntil: "", holdReason: "open_claim" }).field, "holdUntil");
});

test("4 — Monatsnachweise: Monat ausgeschrieben, fehlende Zahl bleibt unbekannt statt 0", () => {
  assert.equal(normalizeRetentionRuns({}), null);
  const [jan, ...rest] = normalizeRetentionRuns({ runs: [{ month: "2027-01", checkedAt: "2027-01-04T06:00:00Z", contractEndedDue: 0, pendingDue: 1 }, { month: "2027-13" }] });
  assert.equal(rest.length, 0);
  assert.equal(jan.label, "Januar 2027");
  assert.deepEqual(jan.werte.map(([, w]) => w), [0, 1, null, null, null]);
});
