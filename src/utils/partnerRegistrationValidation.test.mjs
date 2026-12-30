// Partnerregistrierung und Empfehlungscode in der Kundenregistrierung —
// additive Ergänzungen von registrationValidation.mjs.
//
// Run: node --test src/utils/partnerRegistrationValidation.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  PARTNER_REG_TEXTS,
  REG_PASSWORD_TEXTS,
  buildPartnerRegistrationPayload,
  buildRegistrationPayload,
  getPartnerRegErrors,
  getRegErrors,
  mapPartnerRegistrationError,
  withReferralCode,
} from "./registrationValidation.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(__dirname, "..", rel), "utf8");
const ohneKommentare = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/^\s*\/\/.*$/gm, "");

const VALID = {
  name: "Petra Partner",
  email: "petra@partner-vertrieb.de",
  password: "SicheresPasswort1",
  companyName: "",
  phone: "",
  agreementAccepted: true,
};
const REPEAT = VALID.password;

/* ══════════ Kundenregistrierung: referralCode nur additiv ═══════════════ */

test("1 — ohne gültigen Code bleibt der Kundenpayload exakt der bisherige", () => {
  const form = { name: "Max", email: "a@b.de", password: "x", company_name: "Acme", vat_id: "", street: "", zip: "", city: "", country: "DE" };
  const basis = buildRegistrationPayload(form);
  for (const code of [null, undefined, "", "kaputt", "ABCDEFG0"]) {
    assert.deepEqual(withReferralCode(basis, code), basis, `Code ${JSON.stringify(code)} verändert den Payload`);
    assert.equal("referralCode" in withReferralCode(basis, code), false);
  }
});

test("2 — ein gültiger Code kommt als eigenes Feld in Großbuchstaben hinzu", () => {
  const basis = buildRegistrationPayload({ name: "Max", email: "a@b.de", password: "x", company_name: "Acme" });
  const mit = withReferralCode(basis, "abcd2345");
  assert.equal(mit.referralCode, "ABCD2345");
  const { referralCode, ...rest } = mit;
  assert.deepEqual(rest, basis, "die übrigen Felder bleiben unverändert");
  assert.notEqual(mit, basis, "der Basispayload wird nicht verändert");
});

test("2b — mehrere gemerkte Codes gehen zusätzlich mit ihrem Zeitpunkt mit; bei nur einem bleibt der Payload der bisherige", () => {
  const basis = buildRegistrationPayload({ name: "Max", email: "a@b.de", password: "x", company_name: "Acme" });
  const t1 = Date.UTC(2026, 9, 6, 10, 0, 0);
  const t2 = Date.UTC(2026, 9, 7, 11, 30, 0);
  const einer = [{ code: "ABCD2345", capturedAt: t1 }];
  assert.equal("referralCandidates" in withReferralCode(basis, "ABCD2345", einer), false);
  const mit = withReferralCode(basis, "ABCD2345", [...einer, { code: "WXYZ6789", capturedAt: t2 }]);
  assert.equal(mit.referralCode, "ABCD2345", "der erste Klick bleibt das Einzelfeld");
  assert.deepEqual(mit.referralCandidates, [
    { code: "ABCD2345", capturedAt: "2026-10-06T10:00:00.000Z" }, { code: "WXYZ6789", capturedAt: "2026-10-07T11:30:00.000Z" },
  ]);
  // Unbrauchbares fällt weg; ohne gültigen Einzelcode geht gar nichts mit.
  const teils = withReferralCode(basis, "ABCD2345", [...einer, { code: "kaputt", capturedAt: t2 }, { code: "WXYZ6789", capturedAt: NaN }, null]);
  assert.equal("referralCandidates" in teils, false);
  assert.deepEqual(withReferralCode(basis, null, [...einer, { code: "WXYZ6789", capturedAt: t2 }]), basis);
  const viele = Array.from({ length: 7 }, (_, i) => ({ code: `ABCD234${i + 2}`, capturedAt: t1 + i }));
  assert.equal(withReferralCode(basis, "ABCD2342", viele).referralCandidates.length, 5);
});

/* ══════════ Partnerregistrierung: Validierung ═══════════════════════════ */

test("3 — vollständiges Formular ist fehlerfrei; Firma und Telefon sind optional", () => {
  assert.deepEqual(getPartnerRegErrors(VALID, REPEAT), {});
  assert.deepEqual(getPartnerRegErrors({ ...VALID, companyName: "Vertrieb Süd GmbH", phone: "+49 (0)30 123-45 / 6" }, REPEAT), {});
});

test("4 — Name ist Pflicht (2–100, getrimmt)", () => {
  assert.equal(getPartnerRegErrors({ ...VALID, name: "  " }, REPEAT).name, "Name ist ein Pflichtfeld.");
  assert.match(getPartnerRegErrors({ ...VALID, name: "A" }, REPEAT).name, /mindestens 2/);
  assert.match(getPartnerRegErrors({ ...VALID, name: "X".repeat(101) }, REPEAT).name, /maximal 100/);
});

test("5 — E-Mail, Passwortlänge und Wiederholung folgen exakt den Kundenregeln", () => {
  for (const [form, repeat] of [
    [{ ...VALID, email: "" }, REPEAT],
    [{ ...VALID, email: "kein-mail" }, REPEAT],
    [{ ...VALID, password: "kurz" }, "kurz"],
    [{ ...VALID, password: "" }, ""],
    [{ ...VALID, password: "P".repeat(129) }, "P".repeat(129)],
    [VALID, "anders"],
  ]) {
    const partner = getPartnerRegErrors(form, repeat);
    const kunde = getRegErrors({ email: form.email, password: form.password }, repeat);
    for (const k of ["email", "password", "passwordRepeat"]) {
      assert.equal(partner[k], kunde[k], `${k} weicht von der Kundenregel ab`);
    }
  }
  assert.equal(getPartnerRegErrors({ ...VALID, password: "kurz" }, "kurz").password, REG_PASSWORD_TEXTS.tooShort);
  // Die B2B-Pflichtfelder der Kundenregistrierung gelten hier nicht.
  assert.equal("company_name" in getPartnerRegErrors(VALID, REPEAT), false);
});

test("6 — Zustimmung zur Partnervereinbarung ist Pflicht (nur ein echtes true)", () => {
  for (const wert of [false, undefined, "true", 1, null]) {
    assert.equal(getPartnerRegErrors({ ...VALID, agreementAccepted: wert }, REPEAT).agreement,
      PARTNER_REG_TEXTS.agreementRequired, `Zustimmung ${JSON.stringify(wert)} durchgelassen`);
  }
});

test("6b — Pre-Live-Testweg: keine Vertragsannahme verlangt, alle übrigen Regeln unverändert; Hinweis wörtlich", () => {
  const ohne = { ...VALID, agreementAccepted: false };
  assert.deepEqual(getPartnerRegErrors(ohne, REPEAT, { requireAgreement: false }), {});
  assert.equal(getPartnerRegErrors(ohne, REPEAT).agreement, PARTNER_REG_TEXTS.agreementRequired, "Standard bleibt: Zustimmung Pflicht");
  // Dieselben Feldregeln wie im produktiven Weg.
  const kaputt = { ...ohne, name: "A", email: "x", phone: "030<script>" };
  const test = getPartnerRegErrors(kaputt, "anders", { requireAgreement: false });
  const echt = getPartnerRegErrors({ ...kaputt, agreementAccepted: true }, "anders");
  assert.deepEqual(test, echt);
  assert.equal(PARTNER_REG_TEXTS.preliveNotice,
    "Pre-Live-Testbetrieb – diese Registrierung dient ausschließlich dem internen Funktionstest und begründet noch keine rechtsverbindliche Vertriebspartnervereinbarung.");
  // Ohne Fassung geht keine Zustimmung mit — auch nicht bei einem zufällig gesetzten Formularwert.
  const p = buildPartnerRegistrationPayload({ ...VALID, agreementAccepted: true }, { sponsorCode: "testab23", agreementVersion: null });
  assert.equal("acceptedAgreementVersion" in p, false);
  assert.equal(p.sponsorCode, "TESTAB23");
  for (const k of ["isTest", "preliveTest", "prelive_test", "registrationMode"]) assert.equal(k in p, false, `${k} wird nie gesendet`);
});

test("7 — Längen- und Zeichengrenzen der optionalen Felder", () => {
  assert.equal(getPartnerRegErrors({ ...VALID, companyName: "F".repeat(201) }, REPEAT).companyName, PARTNER_REG_TEXTS.companyTooLong);
  assert.equal(getPartnerRegErrors({ ...VALID, phone: "1".repeat(41) }, REPEAT).phone, PARTNER_REG_TEXTS.phoneTooLong);
  assert.equal(getPartnerRegErrors({ ...VALID, phone: "030<script>" }, REPEAT).phone, PARTNER_REG_TEXTS.phoneInvalid);
});

/* ══════════ Partnerregistrierung: Payload ═══════════════════════════════ */

test("8 — Payload: Pflichtfelder getrimmt, Optionales nur mit Wert, Vertragsfeldnamen", () => {
  const p = buildPartnerRegistrationPayload(
    { ...VALID, name: "  Petra Partner ", email: " petra@partner-vertrieb.de ", companyName: "  ", phone: "" },
    { sponsorCode: null, agreementVersion: "2026-10" },
  );
  assert.deepEqual(p, {
    name: "Petra Partner",
    email: "petra@partner-vertrieb.de",
    password: "SicheresPasswort1",
    acceptedAgreementVersion: "2026-10",
  });
});

test("9 — sponsorCode nur formal gültig; Vereinbarung nur bei Zustimmung", () => {
  const mit = buildPartnerRegistrationPayload(
    { ...VALID, companyName: " Vertrieb Süd GmbH ", phone: " 030 123 " },
    { sponsorCode: "wxyz6789", agreementVersion: " 2026-10 " },
  );
  assert.equal(mit.sponsorCode, "WXYZ6789");
  assert.equal(mit.companyName, "Vertrieb Süd GmbH");
  assert.equal(mit.phone, "030 123");
  assert.equal(mit.acceptedAgreementVersion, "2026-10");
  const ohne = buildPartnerRegistrationPayload({ ...VALID, agreementAccepted: false }, { sponsorCode: "kaputt", agreementVersion: "2026-10" });
  assert.equal("sponsorCode" in ohne, false);
  assert.equal("acceptedAgreementVersion" in ohne, false);
  assert.equal("referralCode" in mit, false, "kein Kundenfeld im Partnerpayload");
  assert.equal("agreementAccepted" in mit, false, "kein Formularzustand im Payload");
});

test("9b — sponsorCandidates nach derselben Regel, unter dem Partnerfeldnamen", () => {
  const liste = [{ code: "WXYZ6789", capturedAt: Date.UTC(2026, 9, 6) }, { code: "ABCD2345", capturedAt: Date.UTC(2026, 9, 8) }];
  const mit = buildPartnerRegistrationPayload(VALID, { sponsorCode: "WXYZ6789", sponsorCandidates: liste, agreementVersion: "2026-10" });
  assert.equal(mit.sponsorCode, "WXYZ6789");
  assert.deepEqual(mit.sponsorCandidates.map((k) => k.code), ["WXYZ6789", "ABCD2345"]);
  assert.equal("referralCandidates" in mit, false);
  assert.equal("sponsorCandidates" in buildPartnerRegistrationPayload(VALID, { sponsorCode: "WXYZ6789", sponsorCandidates: liste.slice(0, 1) }), false);
});

/* ══════════ Partnerregistrierung: Fehlerantworten ═══════════════════════ */

test("10 — 404 (abgeschaltet oder nicht vorhanden) ergibt den geschlossenen Zustand", () => {
  assert.equal(mapPartnerRegistrationError(404, { code: "SALES_PARTNER_REGISTRATION_DISABLED" }).disabled, true);
  assert.equal(mapPartnerRegistrationError(404, null).disabled, true);
});

test("11 — Feld- und Vereinbarungsfehler landen am Feld", () => {
  assert.deepEqual(mapPartnerRegistrationError(400, { code: "AGREEMENT_REQUIRED", error: "x" }).fieldErrors,
    { agreement: PARTNER_REG_TEXTS.agreementRequired });
  assert.deepEqual(mapPartnerRegistrationError(400, { error: "Passwort zu kurz", code: "PASSWORD_TOO_SHORT", field: "password" }).fieldErrors,
    { password: "Passwort zu kurz" });
  assert.deepEqual(mapPartnerRegistrationError(400, { error: "Firma zu lang", field: "companyName" }).fieldErrors,
    { companyName: "Firma zu lang" });
  const unbekannt = mapPartnerRegistrationError(400, { error: "Ungültig", field: "irgendwas" });
  assert.deepEqual(unbekannt.fieldErrors, {});
  assert.equal(unbekannt.generalError, "Ungültig");
});

test("12 — 409, 429 und Serverfehler: verständliche Texte, kein Rohwert bei 5xx", () => {
  assert.deepEqual(mapPartnerRegistrationError(409, { error: "E-Mail bereits registriert" }).fieldErrors,
    { email: "E-Mail bereits registriert" });
  assert.deepEqual(mapPartnerRegistrationError(409, {}).fieldErrors, { email: PARTNER_REG_TEXTS.emailTaken });
  assert.equal(mapPartnerRegistrationError(429, { error: "slow down" }).generalError, PARTNER_REG_TEXTS.rateLimited);
  const fuenf = mapPartnerRegistrationError(500, { error: "TypeError: x is undefined" });
  assert.equal(fuenf.generalError, PARTNER_REG_TEXTS.generic);
  assert.equal(fuenf.disabled, false);
});

/* ══════════ Verdrahtung ═════════════════════════════════════════════════ */

test("13 — die Partnerseite nutzt die zentrale Validierung, keine eigene Fassung", () => {
  const seite = ohneKommentare(read("pages/PartnerRegisterPage.jsx"));
  assert.match(seite, /from "\.\.\/utils\/registrationValidation\.mjs"/);
  // Bewusste Ankeränderung (Pre-Live-Registrierungsweg): die Regeln bekommen nur
  // die Option, im Testweg keine Vertragsannahme zu verlangen.
  assert.match(seite, /getPartnerRegErrors\(form, passwordRepeat, regelOptionen\)/);
  // AUD-001 (2026-11-11): im Bewerbungsweg ebenfalls keine Vertragsannahme — sie folgt vor der Freischaltung.
  assert.match(seite, /const regelOptionen = \{ requireAgreement: !testweg && !bewerbung \};/);
  assert.match(seite, /const modus = config\.ok && !serverClosed \? partnerRegistrationMode\(config\.data\) : "closed";/);
  assert.match(seite, /agreementVersion: testweg \|\| bewerbung \? null : config\.data\.agreementVersion,/);
  assert.match(seite, /\{PARTNER_REG_TEXTS\.applicationNotice\}/, "der Bewerbungshinweis fehlt");
  assert.match(seite, /\{PARTNER_REG_TEXTS\.preliveNotice\}/);
  assert.match(seite, /buildPartnerRegistrationPayload\(form, \{/);
  assert.match(seite, /mapPartnerRegistrationError\(/);
  assert.doesNotMatch(seite, /function getPartnerRegErrors|EMAIL_RE\s*=/, "zweite Validierungsfassung in der Seite");
  // Kein Login nach der Registrierung — der Antrag wird erst geprüft.
  assert.doesNotMatch(seite, /ce_token|login\(/);
  // Kein erfundener Rechtstext, kein geratener Ort. Bewusste Ankeränderung
  // (Vertriebspartnervereinbarung): die Konfiguration nennt keine Adresse
  // (`agreementUrl`) mehr — der Link führt immer auf die eigene Seite
  // /partnervereinbarung (neuer Tab), die ausschließlich das registrierte
  // Dokument verlinkt; die Zustimmung nennt weiterhin die Fassung.
  assert.match(seite,
    /<Link to="\/partnervereinbarung" target="_blank" rel="noopener noreferrer" id="sp-agreement-link"\s+onMouseDown=\{fokusBehalten\}>/);
  // Der Leselink nimmt dem fokussierten Feld beim Drücken nicht den Fokus —
  // sonst verschiebt der Fehler des verlassenen Felds den Link, und der erste
  // Klick geht ins Leere (Browserprüfung: salesPartnerAgreement.test.mjs, Test 5).
  assert.match(seite, /const fokusBehalten = \(e\) => e\.preventDefault\(\);/);
  assert.match(seite, /Vertriebspartnervereinbarung in der Fassung \{config\.data\.agreementVersion\}/);
  assert.doesNotMatch(seite, /agreementUrl|agreementHref/, "eine Adresse der Konfiguration wird nicht mehr gelesen");
});

test("14 — Registrierung (UX-Paket 6): Pflichtfelder erklärt, nie grundlos gesperrt, Fehler am Feld, Erfolg ohne Anmeldung", () => {
  const seite = ohneKommentare(read("pages/PartnerRegisterPage.jsx"));
  // Bewusste Ankeränderung: der Knopf ist nur während des Sendens gesperrt. Früher
  // blieb er bis zur vollständigen Eingabe grau — ohne Grund für noch nicht
  // verlassene Felder (etwa die Vertragsannahme).
  // Der Knopf nimmt dem Feld beim Drücken nicht den Fokus — sonst verschöbe die
  // Meldung des verlassenen Felds ihn, und der erste Klick ginge verloren.
  assert.match(seite, /<button type="submit" id="sp-submit" className="auth-cta" disabled=\{submitting\} onMouseDown=\{fokusBehalten\}>/);
  assert.doesNotMatch(seite, /disabled=\{submitting \|\| !valid\}/);
  // Abgewiesenes Absenden: Fehler an jedem Feld, Sammelhinweis, Fokus ins erste Feld — kein Request.
  const absenden = seite.slice(seite.indexOf("const submit = async"), seite.indexOf("const zurAnmeldung"));
  assert.match(absenden,
    /if \(Object\.keys\(errs\)\.length > 0\) \{\s*setErrors\(errs\);[\s\S]*?setPruefHinweis\(true\);\s*fokussiereErstenFehler\(errs\);\s*return;\s*\}/);
  assert.ok(absenden.indexOf("fokussiereErstenFehler(errs)") < absenden.indexOf("registerSalesPartner("), "erst prüfen, dann senden");
  assert.match(absenden, /fokussiereErstenFehler\(fehler\.fieldErrors\);/);
  assert.match(seite, /\{!generalError && pruefHinweis && !valid && \(/, "der Sammelhinweis verschwindet, sobald alles passt");
  // Jede Meldung hängt an ihrem Feld.
  for (const [schluessel, id] of [["name", "sp-name"], ["email", "sp-email"], ["companyName", "sp-company"],
    ["phone", "sp-phone"], ["agreement", "sp-agreement"]]) {
    assert.match(seite, new RegExp(`aria-describedby=\\{fehlerVerweis\\("${schluessel}", "${id}"\\)\\}`), `${schluessel}: kein Verweis`);
    assert.match(seite, new RegExp(`id="${id}-error"`), `${schluessel}: Meldung ohne Kennung`);
  }
  for (const [schluessel, id] of [["password", "sp-password"], ["passwordRepeat", "sp-password-repeat"]]) {
    assert.match(seite, new RegExp(`describedBy=\\{fehlerVerweis\\("${schluessel}", "${id}"\\)\\}`), `${schluessel}: kein Verweis`);
    assert.match(seite, new RegExp(`invalid=\\{!!fehlerVon\\("${schluessel}"\\)\\}`));
    assert.match(seite, new RegExp(`id="${id}-error"`));
  }
  // Fokusreihenfolge = Formularreihenfolge, jede Kennung existiert.
  const felder = [...seite.matchAll(/\["(\w+)", "(sp-[a-z-]+)"\]/g)].map((m) => m[2]);
  assert.deepEqual(felder, ["sp-name", "sp-email", "sp-password", "sp-password-repeat", "sp-company", "sp-phone", "sp-agreement"]);
  for (const id of felder) assert.match(seite, new RegExp(`id="${id}"`), `${id} fehlt im Formular`);
  assert.match(seite, /\{PARTNER_REG_TEXTS\.requiredHint\}/);
  assert.equal(PARTNER_REG_TEXTS.requiredHint, "Pflichtfelder sind mit * markiert.");
  assert.equal(PARTNER_REG_TEXTS.checkMarked, "Bitte prüfen Sie die markierten Angaben.");
  // Erfolg: eindeutig, mit dem nächsten Schritt — ohne Anmeldeknopf vor der Freigabe.
  const erfolg = seite.slice(seite.indexOf("} else if (done) {"), seite.indexOf("} else if (!offen) {"));
  assert.match(erfolg, /PARTNER_REG_TEXTS\.success,/);
  // AUD-001: der nächste Schritt ist je Weg ein eigener Satz (Bewerbung ohne Vertragsannahme), der Antragstext bleibt.
  assert.match(erfolg, /PARTNER_REG_TEXTS\.successNext\}/);
  assert.match(erfolg, /PARTNER_REG_TEXTS\.applicationSuccessNext/);
  assert.match(erfolg, /\{!testweg && !bewerbung && <p>\{PARTNER_REG_TEXTS\.successMail\}<\/p>\}/, "die Freigabemail nur im produktiven Weg");
  assert.match(erfolg, /PARTNER_REG_TEXTS\.applicationSuccess/, "der Bewerbungserfolg hat einen eigenen Text");
  assert.doesNotMatch(erfolg, /anmeldeKnopf|zurAnmeldung|navigate\(/, "kein Anmeldeweg vor der Freigabe");
  assert.equal(PARTNER_REG_TEXTS.success, "Ihr Antrag ist eingegangen und wird geprüft.");
  assert.match(PARTNER_REG_TEXTS.successNext, /Vorher ist keine Anmeldung möglich\.$/);
  // Die Passwortkomponente reicht die neuen Angaben durch (nur slim-Modus, ohne Props unverändert).
  const pw = read("components/ui/PasswordField.jsx");
  assert.match(pw, /className=\{`auth-input\$\{invalid \? " auth-input-error" : ""\}`\}/);
  assert.match(pw, /aria-invalid=\{invalid \? "true" : undefined\}/);
  assert.match(pw, /aria-describedby=\{describedBy \|\| undefined\}/);
  // Die Regeln selbst bleiben die zentralen — ein leerer Antrag nennt jede Pflichtangabe.
  assert.deepEqual(Object.keys(getPartnerRegErrors({}, "")).sort(), ["agreement", "email", "name", "password"].sort());
});
