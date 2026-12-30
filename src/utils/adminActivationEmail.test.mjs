// Mailstand der Aktivierungsmail: getrennt vom Kontostand, Übergabe ist keine Zustellung, erneuter Versand nur mit
// Erlaubnis und Fassung des Servers.
//
// Run: node --test src/utils/adminActivationEmail.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  activationEmailButton, activationEmailDialog, activationEmailMessage, readActivationEmail,
} from "./adminActivationEmail.mjs";

const lies = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8")
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const KARTE = lies("../components/admin/ActivationEmailCard.jsx");
const stand = (felder) => readActivationEmail({ activationEmail: { status: "sent", revision: 2, attempts: 1, resendAllowed: true, ...felder } });

test("1 — ohne Feld gibt es weder Stand noch Knopf (älteres Backend, Konto ohne Aktivierungsmail)", () => {
  for (const a of [null, undefined, {}, { activationEmail: null }, { activationEmail: "sent" }, { activationEmail: {} }]) {
    assert.equal(readActivationEmail(a), null);
  }
  assert.match(KARTE, /if \(!mail\) return null;/);
  assert.match(KARTE, /\{mail\.erneutMoeglich && \(\s*<button/);
});

test("2 — jeder Stand hat ein eigenes Wort; „gesendet“ behauptet nie eine Zustellung", () => {
  const wort = (status) => stand({ status }).label;
  assert.deepEqual(["not_recorded", "pending", "sending", "sent", "failed", "unclear", "suppressed"].map(wort),
    ["Nicht erfasst", "Noch nicht gesendet", "Wird gesendet", "An den Maildienst übergeben", "Nicht gesendet", "Ausgang unklar",
      "Im Testbetrieb nicht gesendet"]);
  assert.match(stand({}).text, /angekommen ist, ist damit nicht bestätigt/);
  assert.notEqual(stand({}).badge, "badge-green", "eine Übergabe sieht aus wie ein bestätigter Erfolg");
  for (const status of ["sent", "failed", "unclear", "suppressed"]) {
    const m = activationEmailMessage(200, { outcome: status }).text;
    assert.doesNotMatch(m, /(?:wurde|ist) zugestellt|erfolgreich zugestellt/, status);
  }
});

test("3 — erneut senden nur mit bekanntem Stand, Fassung und ausdrücklicher Erlaubnis des Servers", () => {
  assert.equal(stand({}).erneutMoeglich, true);
  for (const felder of [{ resendAllowed: false }, { resendAllowed: "true" }, { resendAllowed: undefined }, { revision: null },
    { revision: "2" }, { revision: -1 }, { status: "delivered" }, { status: "constructor" }]) {
    assert.equal(stand(felder).erneutMoeglich, false, JSON.stringify(felder));
  }
  assert.equal(stand({ status: "delivered" }).label, "Stand nicht erkennbar", "ein unbekannter Stand wird nicht geraten");
});

test("4 — Bestätigung: der Dialog nennt, was der Kunde schon haben kann; `confirm` nur, wenn der Server sie verlangt", () => {
  const nochmal = stand({ confirmationRequired: true, confirmationReason: "already_sent" });
  assert.equal(nochmal.bestaetigung, true);
  assert.match(activationEmailDialog(nochmal).text, /zweites Mal/);
  const unklar = stand({ status: "unclear", confirmationRequired: true, confirmationReason: "outcome_unknown" });
  assert.match(activationEmailDialog(unklar).text, /doppelt/);
  assert.equal(activationEmailDialog(stand({ status: "failed" })).bestaetigen, "Jetzt senden");
  assert.equal(activationEmailButton(stand({ attempts: 0 })), "Aktivierungsmail senden");
  assert.equal(activationEmailButton(stand({ attempts: 2 })), "Aktivierungsmail erneut senden");
  assert.match(KARTE, /\{ revision: mail\.revision, confirm: mail\.bestaetigung \}/);
  const api = lies("../api/adminApi.js");
  const aufruf = api.slice(api.indexOf("function resendAdminActivationEmail"), api.indexOf("function resendAdminActivationEmail") + 420);
  assert.match(aufruf, /confirm === true \? \{ confirm: true \} : \{\}/, "`confirm` geht ungefragt mit");
  // Gesendet wird ausschließlich aus dem Dialog, nie direkt vom Knopf.
  assert.match(KARTE, /onConfirm=\{senden\}/);
  assert.equal((KARTE.match(/\bsenden\b(?=\})/g) || []).length, 1);
});

test("5 — Doppelklick: die Sperre greift vor dem nächsten Zeichnen und fällt erst nach der Antwort", () => {
  assert.match(KARTE, /if \(unterwegs\.current \|\| !mail\.erneutMoeglich\) return;\s*unterwegs\.current = true;/);
  assert.ok(KARTE.indexOf("unterwegs.current = false;") > KARTE.indexOf("await resendAdminActivationEmail("));
  assert.match(KARTE, /onCancel=\{\(\) => \{ if \(!laeuft\) setFrage\(false\); \}\}/);
});

test("6 — Rückmeldung je Ausgang: keine Antwort und Serverfehler sind unklar, nie „nicht gesendet“", () => {
  const unklar = activationEmailMessage(200, { outcome: "unclear" });
  for (const [status, d] of [[null, null], [500, null], [502, { error: "x" }], [200, null], [200, { outcome: "neu" }]]) {
    assert.deepEqual(activationEmailMessage(status, d), unklar, `${status}`);
  }
  assert.equal(activationEmailMessage(200, { outcome: "sent" }).type, "success");
  assert.equal(activationEmailMessage(200, { outcome: "failed" }).type, "error");
  const texte = ["ACTIVATION_EMAIL_NOT_APPLICABLE", "ACTIVATION_EMAIL_ACCOUNT_NOT_APPROVED", "ACTIVATION_EMAIL_IN_PROGRESS",
    "ACTIVATION_EMAIL_STATE_CHANGED", "ACTIVATION_EMAIL_CONFIRMATION_REQUIRED"].map((code) => activationEmailMessage(409, { code }).text);
  assert.equal(new Set(texte).size, 5);
  for (const status of [400, 404, 429]) assert.equal(activationEmailMessage(status, {}).type, "error");
  // Die Rohmeldung des Servers erscheint nie.
  assert.doesNotMatch(activationEmailMessage(409, { code: "X", error: "ROHTEXT" }).text, /ROHTEXT/);
});

test("7 — Kundendetail: eigene Karte neben dem Kontostand, nicht für Verwaltungs- und Partnerkonten", () => {
  const seite = lies("../pages/admin/AdminUserDetailPage.jsx");
  assert.match(seite, /<ActivationEmailCard\b/);
  assert.match(seite, /freigeschaltet=\{/);
  assert.match(KARTE, /Kontostand|T\.erlaeuterung/);
});
