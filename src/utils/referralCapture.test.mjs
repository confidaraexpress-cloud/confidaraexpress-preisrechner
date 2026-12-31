// Empfehlungscode-Erfassung: Format, Ablauf, erster Klick, getrennte Arten,
// keine Speicherung ohne Freigabe und ohne Einwilligung, URL-Bereinigung.
//
// Run: node --test src/utils/referralCapture.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  CONTRACT_RETENTION_DAYS,
  MAX_REFERRAL_CANDIDATES,
  REFERRAL_STORAGE_KEYS,
  __resetReferralCaptureForTests,
  clearReferral,
  createReferralStore,
  forgetReferrals,
  normalizeReferralCode,
  referralCandidatesFor,
  referralCodeFor,
  referralKindForPath,
  referralLinkPath,
  referralNoticeState,
  rememberReferral,
  startReferralCapture,
  stripReferralParam,
  subscribeReferral,
} from "./referralCapture.mjs";
import { REFERRAL_NOTICE_TEXT, referralNoticeView } from "./referralNotice.mjs";
import {
  FAIL_CLOSED_PUBLIC_CONFIG,
  parseSalesPartnerPublicConfig,
  partnerRegistrationMode,
  partnerRegistrationOpen,
  referralPersistenceAllowed,
} from "./salesPartnerPublicConfig.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(__dirname, "..", rel), "utf8");
const ohneKommentare = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/^\s*\/\/.*$/gm, "");

const TAG = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2026, 9, 6, 10, 0, 0);

function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

const ENABLED = { ok: true, config: parseSalesPartnerPublicConfig({ referralsEnabled: true, referralRetentionDays: 30 }) };
const DISABLED = { ok: true, config: parseSalesPartnerPublicConfig({ referralsEnabled: false, referralRetentionDays: 30 }) };

function fakeWindow(href, storage = fakeStorage()) {
  const url = new URL(href, "https://ce.example");
  const calls = [];
  const win = {
    location: { pathname: url.pathname, search: url.search, hash: url.hash },
    history: {
      state: { usr: null },
      replaceState(state, _title, next) { calls.push({ state, next }); },
    },
    localStorage: storage,
  };
  return { win, calls, storage };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

// Ein Speichereintrag, wie ihn nur eine Einwilligung hinterlässt.
const mitEinwilligung = (wert, consentAt = wert.capturedAt) => JSON.stringify({ ...wert, consentAt });

/* ══════════ Format ══════════════════════════════════════════════════════ */

test("1 — gültig sind genau 8 Zeichen aus dem Codealphabet (ohne 0, 1, I, L, O, U), case-insensitiv, in Großbuchstaben", () => {
  assert.equal(normalizeReferralCode("ABCDEFGH"), "ABCDEFGH");
  assert.equal(normalizeReferralCode("abcd2345"), "ABCD2345");
  assert.equal(normalizeReferralCode("  zxyw9876 "), "ZXYW9876");
  for (const falsch of ["ABCDEFG", "ABCDEFGHJ", "ABCDEFG0", "ABCDEFG1", "ABCDEFGI", "ABCDEFGO", "ABCDEFGL", "ABCDEFGU",
    "ABCD-EFG", "ABCD EFG", "", null, undefined, 12345678, {}, "ÄBCDEFGH"]) {
    assert.equal(normalizeReferralCode(falsch), null, `durchgelassen: ${JSON.stringify(falsch)}`);
  }
});

test("2 — gelesen wird nur auf den drei Registrierungspfaden, mit der richtigen Art", () => {
  assert.equal(referralKindForPath("/register"), "customer");
  assert.equal(referralKindForPath("/registrieren"), "customer");
  assert.equal(referralKindForPath("/partner-registrieren"), "partner");
  assert.equal(referralKindForPath("/register/"), "customer", "abschließender Schrägstrich");
  for (const anders of ["/", "/login", "/dashboard", "/partner", "/registerx", "/admin/register", "", null]) {
    assert.equal(referralKindForPath(anders), null, `gelesen auf ${anders}`);
  }
});

test("3 — stripReferralParam entfernt jedes ref und lässt den Rest stehen", () => {
  assert.deepEqual(stripReferralParam("?ref=abcd2345"), { present: true, code: "ABCD2345", search: "" });
  assert.deepEqual(stripReferralParam("?utm=x&ref=ABCD2345&b=2"), { present: true, code: "ABCD2345", search: "?utm=x&b=2" });
  assert.deepEqual(stripReferralParam("?ref=kaputt"), { present: true, code: null, search: "" }, "ungültig: trotzdem entfernt");
  assert.deepEqual(stripReferralParam("?a=1"), { present: false, code: null, search: "?a=1" });
  assert.deepEqual(stripReferralParam(""), { present: false, code: null, search: "" });
});

test("4 — Teilen-Links je Art", () => {
  assert.equal(referralLinkPath("customer", "abcd2345"), "/register?ref=ABCD2345");
  assert.equal(referralLinkPath("partner", "ABCD2345"), "/partner-registrieren?ref=ABCD2345");
  assert.equal(referralLinkPath("partner", "kaputt"), null);
  assert.equal(referralLinkPath("admin", "ABCD2345"), null);
});

/* ══════════ Öffentliche Konfiguration: fail-closed ══════════════════════ */

test("5 — fehlende oder falsche Felder ergeben den geschlossenen Zustand", () => {
  // Vertragsänderung (Vertriebspartnervereinbarung): `agreementUrl` entfällt,
  // die registrierte Fassung kommt als `agreement` (Version, Gültigkeit,
  // Dokumentpfad). Geschlossen heißt weiterhin: keine Fassung.
  // Seit dem Pre-Live-Registrierungsweg nennt die Konfiguration zusätzlich den
  // offenen Weg — geschlossen ist auch dort der Ausgangszustand.
  assert.deepEqual({ ...FAIL_CLOSED_PUBLIC_CONFIG }, {
    registrationEnabled: false, registrationMode: "closed", referralsEnabled: false, referralRetentionDays: null,
    agreementVersion: null, agreement: null,
  });
  assert.equal("agreementUrl" in parseSalesPartnerPublicConfig({ agreementUrl: "https://example.org/v.pdf" }), false,
    "eine Adresse aus einer älteren Antwort wird nicht mehr übernommen");
  const c = parseSalesPartnerPublicConfig({ registrationEnabled: "true", referralsEnabled: 1, referralRetentionDays: "30" });
  assert.equal(c.registrationEnabled, false, "String \"true\" ist keine Freigabe");
  assert.equal(c.referralsEnabled, false);
  assert.equal(c.referralRetentionDays, null);
  assert.equal(referralPersistenceAllowed(parseSalesPartnerPublicConfig({ referralsEnabled: true })), false,
    "ohne Aufbewahrungsdauer keine Speicherung");
  assert.equal(referralPersistenceAllowed(parseSalesPartnerPublicConfig({ referralsEnabled: true, referralRetentionDays: 30 })), true);
  assert.equal(referralPersistenceAllowed(parseSalesPartnerPublicConfig({ referralsEnabled: true, referralRetentionDays: 9999 })), false);
  assert.equal(partnerRegistrationOpen(parseSalesPartnerPublicConfig({ registrationEnabled: true })), false,
    "ohne Vereinbarungsfassung bleibt die Registrierung zu");
  // Die Fassung allein genügt nicht mehr: zugestimmt wird nur der registrierten
  // Fassung mit verlinkbarem Dokument (Einzelfälle: salesPartnerAgreement.test.mjs).
  const fassung = { version: "2026-10", effectiveFrom: "2026-10-01", effectiveTo: null,
    documentPath: "/api/legal/sales_partner_agreement/2026-10" };
  assert.equal(partnerRegistrationOpen(parseSalesPartnerPublicConfig({ registrationEnabled: true, agreementVersion: "2026-10" })), false,
    "ohne registrierte Fassung bleibt die Registrierung zu");
  assert.equal(partnerRegistrationOpen(parseSalesPartnerPublicConfig({
    registrationEnabled: true, agreementVersion: "2026-10", agreement: fassung,
  })), true);
});

test("5b — Registrierungsweg: produktiv nur mit Vertragsprüfung, Pre-Live-Test nur auf ausdrückliche Nennung, sonst geschlossen", () => {
  const fassung = { version: "1.0", effectiveFrom: "2026-11-01", effectiveTo: null,
    documentPath: "/api/legal/sales_partner_agreement/1.0" };
  const weg = (raw) => partnerRegistrationMode(parseSalesPartnerPublicConfig(raw));
  assert.equal(weg(null), "closed");
  assert.equal(weg({ registrationMode: "closed" }), "closed");
  assert.equal(weg({ registrationMode: "prelive_test" }), "prelive_test");
  assert.equal(weg({ registrationMode: "PRELIVE_TEST" }), "closed", "nur der exakte Wert");
  assert.equal(weg({ registrationMode: "prelive" }), "closed");
  // AUD-001 (Betreiberentscheidung 2026-11-11): die Bewerbung — nur auf ausdrückliche Nennung, nie bei offener Produktion.
  assert.equal(weg({ registrationMode: "application" }), "application");
  assert.equal(weg({ registrationEnabled: false, registrationMode: "application" }), "application");
  assert.equal(weg({ registrationMode: "APPLICATION" }), "closed", "nur der exakte Wert");
  // Produktiv offen mit prüfbarer Fassung gewinnt immer (wie beim Testweg); ohne Fassung geschlossen, nie stattdessen die Bewerbung.
  assert.equal(weg({ registrationEnabled: true, registrationMode: "application", agreementVersion: "1.0", agreement: fassung }), "production");
  assert.equal(weg({ registrationEnabled: true, registrationMode: "application" }), "closed");
  assert.equal(weg({ registrationEnabled: true, registrationMode: "production", agreementVersion: "1.0", agreement: fassung }), "production");
  // „production" ohne prüfbare Fassung bleibt zu — nie stattdessen der Testweg.
  assert.equal(weg({ registrationEnabled: true, registrationMode: "production" }), "closed");
  // Widersprüchliche Antwort (produktiv offen UND Testweg): produktiv gewinnt; ohne Fassung geschlossen.
  assert.equal(weg({ registrationEnabled: true, registrationMode: "prelive_test", agreementVersion: "1.0", agreement: fassung }), "production");
  assert.equal(weg({ registrationEnabled: true, registrationMode: "prelive_test" }), "closed");
  assert.equal(partnerRegistrationMode(null), "closed");
});

/* ══════════ Speicherung nur mit Freigabe und Einwilligung ═══════════════ */

test("6 — ohne Konfiguration und ohne Freigabe wird nichts gespeichert; der Sitzungswert gilt", () => {
  const storage = fakeStorage();
  const store = createReferralStore({ storage, now: () => T0 });
  assert.equal(store.capture("customer", "abcd2345"), true);
  assert.equal(storage.map.size, 0, "vor der Konfiguration liegt nichts im Speicher");
  assert.equal(store.codeFor("customer"), "ABCD2345", "der Sitzungswert gilt");

  store.applyConfigResult(DISABLED);
  assert.equal(storage.map.size, 0, "ohne Freigabe nichts speichern");
  assert.equal(store.codeFor("customer"), "ABCD2345", "der Sitzungswert bleibt");

  store.applyConfigResult({ ok: false, config: FAIL_CLOSED_PUBLIC_CONFIG });
  assert.equal(storage.map.size, 0, "ein gescheiterter Abruf speichert nichts");
});

test("7 — mit Freigabe und Einwilligung: getrennte Schlüssel, Wert { code, capturedAt, consentAt }", () => {
  const storage = fakeStorage();
  let jetzt = T0;
  const store = createReferralStore({ storage, now: () => jetzt });
  store.capture("customer", "ABCD2345");
  store.capture("partner", "WXYZ6789");
  store.applyConfigResult(ENABLED);
  assert.equal(storage.map.size, 0, "die Freigabe des Servers allein speichert nichts");
  jetzt = T0 + 5000;
  assert.equal(store.remember("customer"), true);
  assert.deepEqual(JSON.parse(storage.getItem(REFERRAL_STORAGE_KEYS.customer)), { code: "ABCD2345", capturedAt: T0, consentAt: T0 + 5000 });
  assert.equal(storage.getItem(REFERRAL_STORAGE_KEYS.partner), null, "die Einwilligung gilt nur für die gefragte Art");
  assert.equal(store.remember("partner"), true);
  assert.deepEqual(JSON.parse(storage.getItem(REFERRAL_STORAGE_KEYS.partner)), { code: "WXYZ6789", capturedAt: T0, consentAt: T0 + 5000 });
  assert.equal(REFERRAL_STORAGE_KEYS.customer, "ce_ref_customer_v1");
  assert.equal(REFERRAL_STORAGE_KEYS.partner, "ce_ref_partner_v1");
});

test("8 — eine ausdrückliche Absage entfernt bereits gespeicherte Codes; ein Ausfall nicht", () => {
  const storage = fakeStorage({
    [REFERRAL_STORAGE_KEYS.customer]: mitEinwilligung({ code: "ABCD2345", capturedAt: T0 - TAG }),
  });
  const store = createReferralStore({ storage, now: () => T0 });
  store.applyConfigResult({ ok: false, config: FAIL_CLOSED_PUBLIC_CONFIG });
  assert.equal(storage.map.size, 1, "Ausfall: nichts löschen");
  assert.equal(store.codeFor("customer"), "ABCD2345");
  store.applyConfigResult(DISABLED);
  assert.equal(storage.map.size, 0, "Absage: gespeicherte Codes entfernt");
  assert.equal(store.codeFor("customer"), null);
});

/* ══════════ Erster gültiger Klick gewinnt, Ablauf ═══════════════════════ */

test("9 — ein vorhandener, nicht abgelaufener Code bleibt der erste; ein weiterer steht mit seinem Zeitpunkt dahinter", () => {
  const storage = fakeStorage({
    [REFERRAL_STORAGE_KEYS.customer]: mitEinwilligung({ code: "AAAA2222", capturedAt: T0 - 10 * TAG }),
  });
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "BBBB3333");
  store.applyConfigResult(ENABLED);
  assert.deepEqual(JSON.parse(storage.getItem(REFERRAL_STORAGE_KEYS.customer)), {
    code: "AAAA2222", capturedAt: T0 - 10 * TAG, more: [{ code: "BBBB3333", capturedAt: T0 }], consentAt: T0 - 10 * TAG,
  }, "die Einwilligung umfasst weitere geöffnete Links und behält ihren Zeitpunkt");
  assert.equal(store.codeFor("customer"), "AAAA2222", "der erste Klick gewinnt");
  assert.deepEqual(store.candidatesFor("customer"), [
    { code: "AAAA2222", capturedAt: T0 - 10 * TAG }, { code: "BBBB3333", capturedAt: T0 },
  ]);
});

test("9b — derselbe Code zählt einmal mit seinem ersten Klick; höchstens fünf Codes, weitere ändern nichts", () => {
  assert.equal(MAX_REFERRAL_CANDIDATES, 5);
  const storage = fakeStorage();
  let jetzt = T0;
  // Jede Seitenladung ist ein eigener Klick: neue Instanz, derselbe Speicher.
  for (const code of ["AAAA2222", "BBBB3333", "aaaa2222", "CCCC4444", "DDDD5555", "EEEE6666", "FFFF7777"]) {
    const store = createReferralStore({ storage, now: () => jetzt });
    store.capture("customer", code);
    store.applyConfigResult(ENABLED);
    if (code === "AAAA2222") store.remember("customer");
    jetzt += TAG;
  }
  const store = createReferralStore({ storage, now: () => jetzt });
  assert.deepEqual(store.candidatesFor("customer").map((k) => k.code), ["AAAA2222", "BBBB3333", "CCCC4444", "DDDD5555", "EEEE6666"]);
  assert.equal(store.candidatesFor("customer")[0].capturedAt, T0, "der erste Klick behält seinen Zeitpunkt");
  assert.deepEqual(store.candidatesFor("partner"), []);
  assert.deepEqual([...storage.map.keys()], [REFERRAL_STORAGE_KEYS.customer], "kein weiterer Speicherschlüssel");
});

test("9c — läuft der erste Code ab, rückt der nächste nach; der abgelaufene verschwindet aus dem Speicher", () => {
  const storage = fakeStorage({
    [REFERRAL_STORAGE_KEYS.customer]: mitEinwilligung({
      code: "AAAA2222", capturedAt: T0 - 30 * TAG, more: [{ code: "BBBB3333", capturedAt: T0 - 3 * TAG }, { code: "kaputt", capturedAt: T0 }],
    }),
  });
  const store = createReferralStore({ storage, now: () => T0 });
  store.sweep();
  assert.deepEqual(JSON.parse(storage.getItem(REFERRAL_STORAGE_KEYS.customer)), { code: "BBBB3333", capturedAt: T0 - 3 * TAG, consentAt: T0 - 30 * TAG });
  assert.equal(store.codeFor("customer"), "BBBB3333");
});

test("9d — ohne Freigabe entsteht nie eine Liste: nur der Code der laufenden Sitzung", () => {
  const storage = fakeStorage();
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "AAAA2222");
  store.applyConfigResult(DISABLED);
  assert.equal(storage.map.size, 0);
  assert.deepEqual(store.candidatesFor("customer"), [{ code: "AAAA2222", capturedAt: T0 }]);
});

test("10 — ein abgelaufener Code wird verworfen; mit ihm endet die Einwilligung, für einen neuen wird neu gefragt", () => {
  const storage = fakeStorage({
    [REFERRAL_STORAGE_KEYS.customer]: mitEinwilligung({ code: "AAAA2222", capturedAt: T0 - 30 * TAG }),
    [REFERRAL_STORAGE_KEYS.partner]: mitEinwilligung({ code: "CCCC4444", capturedAt: T0 - 31 * TAG }),
  });
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "BBBB3333");
  store.applyConfigResult(ENABLED);
  assert.equal(storage.getItem(REFERRAL_STORAGE_KEYS.customer), null, "keine Speicherung auf eine abgelaufene Einwilligung");
  assert.equal(store.noticeState("customer"), "ask");
  assert.equal(store.codeFor("customer"), "BBBB3333", "der neue Code gilt für diesen Besuch");
  assert.equal(storage.getItem(REFERRAL_STORAGE_KEYS.partner), null, "abgelaufen und ohne neuen Klick: weg");
  assert.equal(store.codeFor("partner"), null);
});

test("11 — Ablauf richtet sich nach der Aufbewahrungsdauer der Konfiguration", () => {
  let jetzt = T0;
  const storage = fakeStorage();
  const store = createReferralStore({ storage, now: () => jetzt });
  store.capture("partner", "WXYZ6789");
  store.applyConfigResult({ ok: true, config: parseSalesPartnerPublicConfig({ referralsEnabled: true, referralRetentionDays: 7 }) });
  store.remember("partner");
  jetzt = T0 + 7 * TAG - 1;
  store.sweep();
  assert.notEqual(storage.getItem(REFERRAL_STORAGE_KEYS.partner), null, "vor Ablauf bleibt der Eintrag");
  jetzt = T0 + 7 * TAG;
  store.sweep();
  assert.equal(storage.getItem(REFERRAL_STORAGE_KEYS.partner), null, "nach 7 Tagen entfernt");
  assert.equal(store.codeFor("partner"), "WXYZ6789", "in der laufenden Sitzung gilt der Arbeitsspeicher weiter");

  // Neue Sitzung ohne geladene Konfiguration: es gilt die Vertragsdauer.
  const alt = fakeStorage({ [REFERRAL_STORAGE_KEYS.partner]: mitEinwilligung({ code: "WXYZ6789", capturedAt: T0 }) });
  const grenze = T0 + CONTRACT_RETENTION_DAYS * TAG;
  assert.equal(createReferralStore({ storage: alt, now: () => grenze - 1 }).codeFor("partner"), "WXYZ6789");
  assert.equal(createReferralStore({ storage: alt, now: () => grenze }).codeFor("partner"), null);
  assert.equal(alt.getItem(REFERRAL_STORAGE_KEYS.partner), null, "abgelaufen: Schlüssel entfernt");
});

test("12 — ungültiges Format und unlesbare Einträge belegen nichts", () => {
  const storage = fakeStorage({
    [REFERRAL_STORAGE_KEYS.customer]: "{kaputt",
    [REFERRAL_STORAGE_KEYS.partner]: mitEinwilligung({ code: "OOOO0000", capturedAt: T0 }),
  });
  const store = createReferralStore({ storage, now: () => T0 });
  assert.equal(store.capture("customer", "nope"), false);
  assert.equal(store.codeFor("customer"), null);
  assert.equal(store.codeFor("partner"), null);
  assert.equal(storage.map.size, 0, "unlesbare Einträge entfernt");
  store.capture("customer", "ABCD2345");
  store.applyConfigResult(ENABLED);
  assert.equal(store.codeFor("customer"), "ABCD2345", "nach einem ungültigen Wert gewinnt der erste gültige");
  // Zukunftszeitstempel verlängerten die Aufbewahrung — sie zählen nicht.
  const zukunft = fakeStorage({ [REFERRAL_STORAGE_KEYS.customer]: mitEinwilligung({ code: "ABCD2345", capturedAt: T0 + TAG }, T0) });
  assert.equal(createReferralStore({ storage: zukunft, now: () => T0 }).codeFor("customer"), null);
});

/* ══════════ Arten getrennt ══════════════════════════════════════════════ */

test("13 — Kunden- und Partnercode bleiben getrennt; clear löscht nur die eigene Art", () => {
  const storage = fakeStorage();
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "ABCD2345");
  assert.equal(store.codeFor("partner"), null, "ein Kundencode ist kein Sponsorcode");
  store.capture("partner", "WXYZ6789");
  store.applyConfigResult(ENABLED);
  store.remember("customer");
  store.remember("partner");
  store.clear("customer");
  assert.equal(store.codeFor("customer"), null);
  assert.equal(store.codeFor("partner"), "WXYZ6789");
  assert.equal(storage.getItem(REFERRAL_STORAGE_KEYS.customer), null);
  assert.notEqual(storage.getItem(REFERRAL_STORAGE_KEYS.partner), null);
  assert.equal(store.capture("admin", "ABCD2345"), false, "keine dritte Art");
});

/* ══════════ Browseranbindung: URL-Bereinigung, Start, Freigabe ══════════ */

test("14 — beim Start verschwindet ref sofort aus der Adresse; andere Parameter bleiben", async () => {
  __resetReferralCaptureForTests();
  const { win, calls, storage } = fakeWindow("/register?utm=a&ref=abcd2345#x");
  let configCalls = 0;
  startReferralCapture({ win, now: () => T0, loadConfig: async () => { configCalls += 1; return ENABLED; } });
  assert.deepEqual(calls.map((c) => c.next), ["/register?utm=a#x"]);
  assert.deepEqual(calls[0].state, { usr: null }, "der History-Zustand bleibt erhalten");
  assert.equal(storage.map.size, 0, "vor der Konfiguration nur im Arbeitsspeicher");
  await flush(); await flush();
  assert.equal(configCalls, 1);
  assert.equal(referralCodeFor("customer"), "ABCD2345");
  assert.equal(referralCodeFor("partner"), null);
  assert.deepEqual(referralCandidatesFor("customer"), [{ code: "ABCD2345", capturedAt: T0 }]);
  assert.deepEqual(referralCandidatesFor("partner"), []);
  assert.equal(storage.map.size, 0, "auch danach nichts ohne Einwilligung");
  assert.equal(rememberReferral("customer"), true);
  assert.deepEqual(JSON.parse(storage.getItem(REFERRAL_STORAGE_KEYS.customer)), { code: "ABCD2345", capturedAt: T0, consentAt: T0 });
  clearReferral("customer");
  assert.equal(referralCodeFor("customer"), null);
  assert.equal(storage.getItem(REFERRAL_STORAGE_KEYS.customer), null);
  __resetReferralCaptureForTests();
});

test("15 — ohne Freigabe: Adresse bereinigt, nichts im Speicher, Sitzungswert vorhanden", async () => {
  __resetReferralCaptureForTests();
  const { win, calls, storage } = fakeWindow("/partner-registrieren?ref=WXYZ6789");
  startReferralCapture({ win, now: () => T0, loadConfig: async () => DISABLED });
  await flush(); await flush();
  assert.deepEqual(calls.map((c) => c.next), ["/partner-registrieren"]);
  assert.equal(storage.map.size, 0);
  assert.equal(referralCodeFor("partner"), "WXYZ6789");
  assert.equal(referralCodeFor("customer"), null);
  __resetReferralCaptureForTests();
});

test("16 — ein ungültiger Code wird entfernt, aber nicht erfasst; kein Konfigurationsabruf", async () => {
  __resetReferralCaptureForTests();
  const { win, calls } = fakeWindow("/registrieren?ref=0000&a=1");
  let configCalls = 0;
  startReferralCapture({ win, now: () => T0, loadConfig: async () => { configCalls += 1; return ENABLED; } });
  await flush();
  assert.deepEqual(calls.map((c) => c.next), ["/registrieren?a=1"]);
  assert.equal(referralCodeFor("customer"), null);
  assert.equal(configCalls, 0, "ohne Code gibt es nichts zu entscheiden");
  __resetReferralCaptureForTests();
});

test("17 — auf fremden Pfaden wird weder gelesen noch die Adresse angefasst", async () => {
  __resetReferralCaptureForTests();
  const { win, calls } = fakeWindow("/login?ref=ABCD2345");
  let configCalls = 0;
  startReferralCapture({ win, now: () => T0, loadConfig: async () => { configCalls += 1; return ENABLED; } });
  await flush();
  assert.deepEqual(calls, []);
  assert.equal(referralCodeFor("customer"), null);
  assert.equal(configCalls, 0);
  __resetReferralCaptureForTests();
});

test("18 — ein gescheiterter Konfigurationsabruf speichert nichts und wirft nicht", async () => {
  __resetReferralCaptureForTests();
  const { win, storage } = fakeWindow("/register?ref=ABCD2345");
  startReferralCapture({ win, now: () => T0, loadConfig: async () => { throw new Error("offline"); } });
  await flush(); await flush();
  assert.equal(storage.map.size, 0);
  assert.equal(referralCodeFor("customer"), "ABCD2345");
  __resetReferralCaptureForTests();
});

test("19 — gesperrter Speicher bricht nichts", async () => {
  __resetReferralCaptureForTests();
  const gesperrt = {
    getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); },
  };
  const { win } = fakeWindow("/register?ref=ABCD2345", gesperrt);
  startReferralCapture({ win, now: () => T0, loadConfig: async () => ENABLED });
  await flush(); await flush();
  assert.equal(referralCodeFor("customer"), "ABCD2345");
  assert.equal(rememberReferral("customer"), false, "eine gescheiterte Speicherung meldet sich nicht als gelungen");
  assert.equal(referralNoticeState("customer"), "blocked");
  assert.equal(referralCodeFor("customer"), "ABCD2345", "der Besuch behält seinen Code");
  __resetReferralCaptureForTests();
});

/* ══════════ Einwilligung, Ablehnung, Widerruf ═══════════════════════════ */

test("23 — ohne Einwilligung bleibt der Speicher leer, die Zuordnung im selben Besuch funktioniert", () => {
  const storage = fakeStorage();
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "ABCD2345");
  assert.equal(store.noticeState("customer"), "none", "vor der Serveraussage wird nichts gefragt");
  assert.equal(store.remember("customer"), false, "ohne Freigabe hilft auch kein Klick");
  store.applyConfigResult(ENABLED);
  assert.equal(store.noticeState("customer"), "ask");
  assert.equal(store.noticeState("partner"), "none", "ohne Code keine Frage");
  store.sweep();
  assert.equal(storage.map.size, 0);
  assert.deepEqual(store.candidatesFor("customer"), [{ code: "ABCD2345", capturedAt: T0 }]);
});

test("24 — Ablehnung speichert nichts und löscht beide Schlüssel; der Besuch behält seinen Code", () => {
  const storage = fakeStorage({ [REFERRAL_STORAGE_KEYS.partner]: mitEinwilligung({ code: "WXYZ6789", capturedAt: T0 - TAG }) });
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "ABCD2345");
  store.applyConfigResult(ENABLED);
  store.forget();
  assert.equal(storage.map.size, 0);
  assert.equal(store.noticeState("customer"), "declined");
  assert.equal(store.codeFor("customer"), "ABCD2345");
  assert.equal(store.codeFor("partner"), null, "ein nur gespeicherter Code ist weg");
  assert.equal(store.remember("customer"), true, "die Wahl lässt sich im selben Besuch ändern");
  assert.equal(store.noticeState("customer"), "remembered");
});

test("25 — Widerruf in einem späteren Besuch löscht beide Schlüssel und die gemerkten Codes", () => {
  const storage = fakeStorage({
    [REFERRAL_STORAGE_KEYS.customer]: mitEinwilligung({ code: "AAAA2222", capturedAt: T0 - 5 * TAG, more: [{ code: "BBBB3333", capturedAt: T0 - TAG }] }),
    [REFERRAL_STORAGE_KEYS.partner]: mitEinwilligung({ code: "WXYZ6789", capturedAt: T0 - TAG }),
  });
  const store = createReferralStore({ storage, now: () => T0 });
  assert.equal(store.noticeState("customer"), "remembered", "der Widerruf ist auch ohne neue Serveraussage erreichbar");
  store.forget();
  assert.equal(storage.map.size, 0);
  assert.deepEqual(store.candidatesFor("customer"), []);
  assert.equal(store.noticeState("customer"), "none");
});

test("26 — ein Altbestand ohne Einwilligung wird beim Start gelöscht und nie gesendet", () => {
  for (const consentAt of [undefined, null, 0, -1, "1", true]) {
    const storage = fakeStorage({ [REFERRAL_STORAGE_KEYS.customer]: JSON.stringify({ code: "AAAA2222", capturedAt: T0 - TAG, consentAt }) });
    const store = createReferralStore({ storage, now: () => T0 });
    assert.equal(store.codeFor("customer"), null, String(consentAt));
    assert.equal(storage.map.size, 0, String(consentAt));
  }
  const storage = fakeStorage({ [REFERRAL_STORAGE_KEYS.customer]: JSON.stringify({ code: "AAAA2222", capturedAt: T0 - TAG }) });
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "BBBB3333");
  store.applyConfigResult(ENABLED);
  assert.equal(storage.map.size, 0, "die Freigabe belebt den Altbestand nicht");
  assert.deepEqual(store.candidatesFor("customer"), [{ code: "BBBB3333", capturedAt: T0 }]);
});

test("27 — die Absage des Servers beendet Frage und Speicherung", () => {
  const storage = fakeStorage();
  const store = createReferralStore({ storage, now: () => T0 });
  store.capture("customer", "ABCD2345");
  store.applyConfigResult(DISABLED);
  assert.equal(store.noticeState("customer"), "none", "bei ausgeschalteter Funktion erscheint kein Hinweis");
  assert.equal(store.remember("customer"), false);
  assert.equal(storage.map.size, 0);
});

test("28 — die Oberfläche erfährt jede Änderung; der Zustand ist ein stabiler Wert", async () => {
  __resetReferralCaptureForTests();
  assert.equal(referralNoticeState("customer"), "none", "ohne Erfassung nichts");
  const { win, storage } = fakeWindow("/register?ref=ABCD2345");
  let meldungen = 0;
  const abmelden = subscribeReferral(() => { meldungen += 1; });
  startReferralCapture({ win, now: () => T0, loadConfig: async () => ENABLED });
  await flush(); await flush();
  assert.ok(meldungen >= 1, "die Serveraussage kommt nach dem ersten Rendern");
  assert.equal(referralNoticeState("customer"), "ask");
  const vorher = meldungen;
  rememberReferral("customer");
  assert.equal(referralNoticeState("customer"), "remembered");
  forgetReferrals();
  assert.equal(referralNoticeState("customer"), "declined");
  assert.equal(meldungen, vorher + 2);
  assert.equal(storage.map.size, 0);
  abmelden();
  clearReferral("customer");
  assert.equal(meldungen, vorher + 2, "abgemeldet");
  __resetReferralCaptureForTests();
});

test("29 — Hinweistext: Zuordnung, Zweck, Dauer, Freiwilligkeit, Widerruf; beide Wahlen gleichrangig", () => {
  assert.equal(referralNoticeView({ kind: "customer", state: "none", days: 30 }), null);
  const frage = referralNoticeView({ kind: "customer", state: "ask", days: 30 });
  assert.match(frage.lead, /Mit der Registrierung ordnen wir Ihr Konto dem Vertriebspartner zu, der Sie zuerst empfohlen hat./);
  assert.match(frage.text, /bis zu 30 Tage/);
  assert.match(frage.text, /Codes der Empfehlungslinks/);
  assert.match(frage.text, /freiwillig/);
  assert.match(frage.text, /jederzeit widerrufen/);
  assert.deepEqual(frage.actions.map((a) => a.action), ["remember", "forget"]);
  assert.match(referralNoticeView({ kind: "customer", state: "ask", days: 7 }).text, /bis zu 7 Tage/, "die Dauer kommt vom Server");
  assert.match(referralNoticeView({ kind: "customer", state: "ask", days: 1 }).text, /für einen Tag/);
  assert.match(referralNoticeView({ kind: "partner", state: "ask", days: 30 }).lead, /Mit Ihrem Antrag/);
  assert.deepEqual(referralNoticeView({ kind: "customer", state: "remembered", days: 30 }).actions.map((a) => a.action), ["forget"]);
  assert.deepEqual(referralNoticeView({ kind: "customer", state: "declined", days: 30 }).actions.map((a) => a.action), ["remember"]);
  assert.deepEqual(referralNoticeView({ kind: "customer", state: "blocked", days: 30 }).actions, []);
  // Gelöscht, und auch in diesem Besuch liegt kein Code mehr vor: nur die Bestätigung, keine Zuordnungsaussage.
  const weg = referralNoticeView({ kind: "customer", state: "none", days: 30, deleted: true });
  assert.deepEqual([weg.lead, weg.text, weg.actions], [null, REFERRAL_NOTICE_TEXT.deleted, []]);
});

test("30 — beide Registrierungen zeigen den Hinweis ihrer Art", () => {
  assert.match(ohneKommentare(read("pages/AuthPage.jsx")), /tab === "register" && <ReferralNotice kind="customer" \/>/);
  assert.match(ohneKommentare(read("pages/PartnerRegisterPage.jsx")), /<ReferralNotice kind="partner" \/>/);
});

test("31 — Partnerlink ohne Speicherfreigabe: der Hinweis nennt die Zuordnung dieses Besuchs und fragt nichts", () => {
  // Die Zuordnung eines Partners wirkt unabhängig vom Schalter; ein Kundencode wird ohne ihn nicht ausgewertet.
  for (const ergebnis of [DISABLED, { ok: false, config: FAIL_CLOSED_PUBLIC_CONFIG }, null]) {
    const storage = fakeStorage();
    const store = createReferralStore({ storage, now: () => T0 });
    store.applyConfigResult(ergebnis);
    assert.equal(store.noticeState("partner"), "none", "ohne Code kein Hinweis");
    store.capture("partner", "WXYZ6789");
    store.capture("customer", "ABCD2345");
    assert.equal(store.noticeState("partner"), "visit");
    assert.equal(store.noticeState("customer"), "none");
    assert.equal(store.remember("partner"), false);
    assert.equal(storage.map.size, 0);
    assert.equal(store.codeFor("partner"), "WXYZ6789", "genau dieser Code geht mit dem Antrag hinaus");
    store.clear("partner");
    assert.equal(store.noticeState("partner"), "none", "nach dem Antrag ist der Hinweis weg");
  }
  const store = createReferralStore({ storage: fakeStorage(), now: () => T0 });
  store.capture("partner", "WXYZ6789");
  store.applyConfigResult(ENABLED);
  assert.equal(store.noticeState("partner"), "ask", "mit Freigabe bleibt es bei der Frage");
  const v = referralNoticeView({ kind: "partner", state: "visit", days: 30 });
  assert.equal(v.lead, REFERRAL_NOTICE_TEXT.lead.partner);
  assert.equal(v.text, "Die Empfehlung gilt für diesen Besuch. Ihr Browser speichert sie nicht.");
  assert.deepEqual(v.actions, []);
});

test("32 — der Hinweis nennt, wer was sieht: beide Ebenen und die Angaben zu den Provisionen", () => {
  const { customer, partner } = REFERRAL_NOTICE_TEXT.lead;
  assert.match(partner, /sehen er und der Partner, der ihn geworben hat,/);
  for (const wort of [/Ihren Namen/, /ob Ihr Partnerkonto aktiv ist/, /seit wann/, /Datum, Berechnungsgrundlage, Satz und Betrag/, /ob die Rechnung des Kunden bezahlt ist/]) assert.match(partner, wort);
  for (const wort of [/Ihren Firmennamen/, /Beginn der Zuordnung/, /Status Ihres Kontos/, /Anzahl Ihrer Sendungen und Pakete/, /Datum, Berechnungsgrundlage, Satz und Betrag/, /ob die Rechnung bezahlt ist/]) assert.match(customer, wort);
});

/* ══════════ Verdrahtung (Quelltextanker auf kommentarfreiem Code) ═══════ */

test("20 — main.jsx startet die Erfassung VOR dem ersten Rendern mit dem öffentlichen Abruf", () => {
  const main = ohneKommentare(read("main.jsx"));
  const start = main.indexOf("startReferralCapture(");
  const render = main.indexOf("createRoot(");
  assert.ok(start > 0 && render > start, "die Erfassung muss vor createRoot laufen");
  assert.match(main, /startReferralCapture\(\{ loadConfig: loadSalesPartnerPublicConfig \}\)/);
});

test("21 — Kundenregistrierung sendet nur den Kundencode, Partnerregistrierung nur den Partnercode", () => {
  const auth = ohneKommentare(read("pages/AuthPage.jsx"));
  assert.match(auth, /withReferralCode\(buildRegistrationPayload\(regForm\), referralCodeFor\("customer"\), referralCandidatesFor\("customer"\)\)/);
  assert.match(auth, /clearReferral\("customer"\)/);
  assert.doesNotMatch(auth, /referral(Code|Candidates)For\("partner"\)/);
  const partner = ohneKommentare(read("pages/PartnerRegisterPage.jsx"));
  assert.match(partner, /sponsorCode: referralCodeFor\("partner"\), sponsorCandidates: referralCandidatesFor\("partner"\)/);
  assert.match(partner, /clearReferral\("partner"\)/);
  assert.doesNotMatch(partner, /referral(Code|Candidates)For\("customer"\)/);
});

test("22 — localStorage wird für Empfehlungen ausschließlich in diesem Modul berührt", () => {
  for (const datei of ["pages/AuthPage.jsx", "pages/PartnerRegisterPage.jsx", "components/auth/ReferralNotice.jsx",
    "utils/referralNotice.mjs", "main.jsx", "api/partnerApi.js"]) {
    assert.doesNotMatch(ohneKommentare(read(datei)), /ce_ref_/, `${datei}: eigener Zugriff auf die Empfehlungsschlüssel`);
  }
});
