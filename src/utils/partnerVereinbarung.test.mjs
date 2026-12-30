// Nachträgliche Zustimmung zur Vertriebspartnervereinbarung (/partner/vereinbarung).
// Run: node --test src/utils/partnerVereinbarung.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  ZUSTIMMUNG_TEXT, vereinbarungsStand, zustimmungsSatz, zustimmungsFehler, zustimmungsBody, zustimmungsAntwort,
} from "./partnerVereinbarung.mjs";
import { ZUSTIMMUNG_PATH, brauchtZustimmung } from "./partnerAnmeldung.mjs";
import { AUTH_CODE_TEXTE } from "./authErrors.mjs";
import { PARTNER_REG_TEXTS } from "./registrationValidation.mjs";

const hier = path.dirname(fileURLToPath(import.meta.url));
const lies = (rel) => readFileSync(path.join(hier, rel), "utf8");
const seite = lies("../pages/PartnerVereinbarungPage.jsx");
const registrierung = lies("../pages/PartnerRegisterPage.jsx");
const anmeldung = lies("../pages/PartnerAnmeldungPage.jsx");
const api = lies("../api/partnerApi.js");

const FASSUNG = { version: "1.0", effectiveFrom: "2027-01-01", effectiveTo: null, documentPath: "/api/legal/documents/sales_partner_agreement/1.0" };

test("Z1 — das Formular gibt es nur mit einer veröffentlichten Fassung UND ihrem Dokument", () => {
  assert.equal(vereinbarungsStand({ agreement: FASSUNG }).phase, "bereit");
  assert.equal(vereinbarungsStand({ agreement: FASSUNG }).agreement.version, "1.0");
  assert.equal(vereinbarungsStand({ agreement: null }).phase, "keine");
  assert.equal(vereinbarungsStand({ agreement: { ...FASSUNG, documentPath: null } }).phase, "ohneDokument");
  assert.equal(vereinbarungsStand({ agreement: { ...FASSUNG, documentPath: "https://fremd.example/x.pdf" } }).phase, "ohneDokument");
  // Eine unlesbare Antwort ist ein Ladefehler, nie „keine Fassung“ und nie ein Formular.
  for (const kaputt of [undefined, null, {}, [], "x", { agreement: {} }, { agreement: { version: " " } }]) {
    assert.equal(vereinbarungsStand(kaputt).phase, "fehler", JSON.stringify(kaputt));
  }
});

test("Z2 — der Satz der Zustimmung ist wörtlich der der Registrierung", () => {
  const vorlage = registrierung.match(/(Ich akzeptiere die Vertriebspartnervereinbarung in der Fassung )\{config\.data\.agreementVersion\}(\.) <Req \/>/);
  assert.ok(vorlage, "Satz der Registrierung nicht gefunden");
  assert.equal(zustimmungsSatz("1.0"), `${vorlage[1]}1.0${vorlage[2]}`);
  assert.match(seite, /\{zustimmungsSatz\(fassung\.version\)\}/);
  // Derselbe Verweis auf denselben Text wie in der Registrierung.
  assert.ok(registrierung.includes("Vertriebspartnervereinbarung lesen"));
  assert.equal(ZUSTIMMUNG_TEXT.lesen, "Vertriebspartnervereinbarung lesen");
  assert.match(seite, /to="\/partnervereinbarung"/);
});

test("Z3 — aktiv, nie vorausgewählt, und ohne Häkchen wird nichts gesendet", () => {
  assert.match(seite, /const \[zugestimmt, setZugestimmt\] = useState\(false\);/);
  assert.match(seite, /<input id="spp-zustimmung-haken"[^>]*type="checkbox"[^>]*checked=\{zugestimmt\}/s);
  assert.doesNotMatch(seite, /defaultChecked|setZugestimmt\(true\)/);
  assert.deepEqual(zustimmungsFehler({ email: "", password: "", zugestimmt: false }), { feld: "email", text: ZUSTIMMUNG_TEXT.fehltEingabe });
  assert.deepEqual(zustimmungsFehler({ email: "a@b.de", password: "", zugestimmt: true }), { feld: "password", text: ZUSTIMMUNG_TEXT.fehltEingabe });
  assert.deepEqual(zustimmungsFehler({ email: "a@b.de", password: "x", zugestimmt: false }), { feld: "zustimmung", text: PARTNER_REG_TEXTS.agreementRequired });
  // Nur ein echtes true gilt als Zustimmung.
  assert.equal(zustimmungsFehler({ email: "a@b.de", password: "x", zugestimmt: "ja" }).feld, "zustimmung");
  assert.equal(zustimmungsFehler({ email: "a@b.de", password: "x", zugestimmt: true }), null);
});

test("Z4 — gesendet werden genau E-Mail, Passwort und die gezeigte Fassung, ohne Sitzung", () => {
  assert.deepEqual(zustimmungsBody({ email: " a@b.de ", password: " x ", version: "1.0" }),
    { email: "a@b.de", password: " x ", acceptedAgreementVersion: "1.0" });
  const aufruf = api.match(/export function acceptPartnerAgreement\(body\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(aufruf, /"\/api\/sales-partner\/accept-agreement"/);
  assert.match(aufruf, /method: "POST"/);
  assert.doesNotMatch(aufruf, /auth:/, "öffentlicher Aufruf: ein 401 beendet keine Sitzung");
  assert.doesNotMatch(seite, /localStorage|sessionStorage|console\./, "Zugangsdaten bleiben auf der Seite");
});

test("Z5 — Antworten: der Code des Servers steuert, seine Freitexte erscheinen nicht", () => {
  const ok = zustimmungsAntwort(200, { code: "AGREEMENT_ACCEPTED", acceptedVersion: "1.0", acceptedAt: "2027-01-02T10:00:00Z", alreadyAccepted: false });
  assert.deepEqual(ok, { art: "gespeichert", version: "1.0", acceptedAt: "2027-01-02T10:00:00Z", bereits: false });
  assert.equal(zustimmungsAntwort(200, { code: "AGREEMENT_ACCEPTED", acceptedVersion: "1.0", alreadyAccepted: true }).bereits, true);
  // 200 ohne lesbaren Beleg ist kein Erfolg.
  for (const leer of [null, {}, { code: "AGREEMENT_ACCEPTED" }, { acceptedVersion: "1.0" }]) {
    const r = zustimmungsAntwort(200, leer);
    assert.equal(r.art, "fehler", JSON.stringify(leer));
    assert.equal(r.text, ZUSTIMMUNG_TEXT.unklar);
  }
  assert.equal(zustimmungsAntwort(404, { code: "SALES_PARTNER_AGREEMENT_UNAVAILABLE" }).art, "nichtVerfuegbar");
  assert.equal(zustimmungsAntwort(400, { code: "AGREEMENT_REQUIRED", field: "acceptedAgreementVersion" }).art, "andereFassung");
  assert.deepEqual(zustimmungsAntwort(401, { code: "INVALID_CREDENTIALS", error: "intern" }), { art: "fehler", feld: "password", text: AUTH_CODE_TEXTE.INVALID_CREDENTIALS });
  const zu = zustimmungsAntwort(403, { code: "AGREEMENT_ACCEPTANCE_NOT_AVAILABLE", error: "intern" });
  assert.deepEqual([zu.art, zu.text], ["fehler", ZUSTIMMUNG_TEXT.nichtOffen]);
  assert.equal(zustimmungsAntwort(429, { error: "intern" }).text, ZUSTIMMUNG_TEXT.zuViele);
  for (const [status, body] of [[500, { error: "intern: stack" }], [400, { error: "intern" }], [404, {}], [418, null]]) {
    assert.equal(zustimmungsAntwort(status, body).text, ZUSTIMMUNG_TEXT.serverfehler, String(status));
  }
});

test("Z6 — der Weg dorthin: die Partner-Anmeldung nennt ihn einem wartenden Konto, sonst niemandem", () => {
  assert.equal(ZUSTIMMUNG_PATH, "/partner/vereinbarung");
  assert.equal(brauchtZustimmung({ code: "ACCOUNT_PENDING_APPROVAL" }), true);
  for (const nein of [null, {}, { code: "INVALID_CREDENTIALS" }, { code: "ACCOUNT_BLOCKED" }, "x"]) assert.equal(brauchtZustimmung(nein), false);
  assert.match(anmeldung, /setWartet\(brauchtZustimmung\(d\)\)/);
  assert.match(anmeldung, /\{wartet && \(/);
  const app = lies("../App.jsx");
  const auth = app.match(/<Route element=\{<AuthAreaBoundary \/>\}>[\s\S]*?\n        <\/Route>/)?.[0] ?? "";
  assert.match(auth, /path="\/partner\/vereinbarung" element=\{<PartnerVereinbarungPage \/>\}/);
});

test("Z7 — Texte: Sie-Ansprache, kein Verdienst- oder Freischaltversprechen, keine Vertragsaussage", () => {
  for (const [k, t] of Object.entries(ZUSTIMMUNG_TEXT)) {
    assert.ok(typeof t === "string" && t.trim() !== "", k);
    assert.doesNotMatch(t, /provision|bonus|verdien|garant|sofort|automatisch|[%€]/i, k);
    assert.doesNotMatch(t, /\bdu\b|\bdein/i, k);
  }
});
