// Folgefassung der Vertriebspartnervereinbarung im Partnerportal: Angebot, Entscheidung, Verlauf.
//
// Verbindlich:
//   • Gesendet wird genau die angezeigte Fassung (Version und Prüfsumme); keine Zustimmung ist vorausgewählt.
//   • Erfolg nur mit dem Beleg des Servers. Bei offenem Ausgang entscheidet der neu geladene Stand.
//   • Ein Server ohne diesen Weg liefert die Felder nicht: Dann bleibt der Abschnitt wie zuvor.
//
// Run: node --test src/utils/partnerAgreementOffer.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AGREEMENT_OFFER_TEXTS as T,
  agreementDecisionBody,
  agreementDecisionIn,
  agreementDecisionOutcome,
  agreementOfferMeta,
  agreementOfferText,
  agreementSavedText,
  declineQuestion,
  historyText,
  normalizeAgreementHistory,
  normalizeAgreementState,
  overviewAgreementText,
} from "./partnerAgreementOffer.mjs";
import { formatDateTime } from "./salesPartnerAgreement.mjs";
import { normalizeOverview } from "./salesPartnerView.mjs";
import { normalizeAdminPartnerDetail } from "./adminSalesPartnerView.mjs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const SHA = "b".repeat(64);
const PFAD = (v) => `/api/legal/sales_partner_agreement/${v}`;
const ANGEBOT = { title: "Vertriebspartnervereinbarung", version: "1.1", effectiveFrom: "2027-02-01", effectiveTo: null,
  documentPath: PFAD("1.1"), documentSha256: SHA, declinedAt: null };
const ERST = { version: "1.0", decision: "accepted", decidedAt: "2027-01-04T09:30:00.000Z", inForce: true,
  document: { version: "1.0", effectiveFrom: "2027-01-01", documentPath: PFAD("1.0") } };
const ANTWORT = { preliveTest: false, acceptedVersion: "1.0", acceptedAt: ERST.decidedAt, document: ERST.document, history: [ERST], offered: ANGEBOT };

test("1 — Stand: Angebot nur mit Version, Prüfsumme und lesbarem Dokument; ein älterer Server ergibt keins", () => {
  const s = normalizeAgreementState(ANTWORT);
  assert.deepEqual([s.acceptedVersion, s.document.documentPath], ["1.0", PFAD("1.0")], "die bisherigen Felder bleiben");
  assert.deepEqual([s.offered.version, s.offered.documentSha256, s.offered.documentPath, s.offered.declinedAt], ["1.1", SHA, PFAD("1.1"), null]);
  const { history, offered, ...alt } = ANTWORT;
  assert.deepEqual([normalizeAgreementState(alt).offered, normalizeAgreementState(alt).history], [null, []]);
  for (const kaputt of [null, {}, "1.1", { ...ANGEBOT, version: "" }, { ...ANGEBOT, documentSha256: null }, { ...ANGEBOT, documentSha256: "abc" },
    { ...ANGEBOT, documentPath: null }, { ...ANGEBOT, documentPath: "https://evil.example/x.pdf" }]) {
    assert.equal(normalizeAgreementState({ ...ANTWORT, offered: kaputt }).offered, null, JSON.stringify(kaputt));
  }
});

test("2 — Verlauf: Reihenfolge des Servers, nur bekannte Entscheidungen, fremde Pfade ergeben keinen Link", () => {
  const v = normalizeAgreementHistory([ERST, { version: "1.1", decision: "declined", decidedAt: "2027-02-02T08:00:00.000Z", inForce: false, document: null },
    { version: "1.2", decision: "geplant" }, { decision: "accepted" }, null,
    { ...ERST, version: "1.3", inForce: "true", document: { documentPath: "//evil.example/x.pdf" } }]);
  assert.deepEqual(v.map((h) => [h.version, h.decision, h.inForce, h.documentPath]),
    [["1.0", "accepted", true, PFAD("1.0")], ["1.1", "declined", false, null], ["1.3", "accepted", false, null]]);
  assert.equal(historyText(v[0]), `Fassung 1.0: angenommen am ${formatDateTime(ERST.decidedAt)}`);
  assert.equal(historyText(v[1]), `Fassung 1.1: abgelehnt am ${formatDateTime("2027-02-02T08:00:00.000Z")}`);
  assert.equal(historyText({ version: "1.1", decision: "declined", decidedAt: null }), "Fassung 1.1: abgelehnt");
  for (const leer of [undefined, null, {}, "x"]) assert.deepEqual(normalizeAgreementHistory(leer), []);
  assert.deepEqual(normalizeAdminPartnerDetail({}).agreementHistory, [], "Verwaltung, älterer Server");
  assert.deepEqual(normalizeAdminPartnerDetail({ agreementHistory: [ERST] }).agreementHistory, [v[0]], "Verwaltung und Portal lesen denselben Verlauf");
});

test("3 — Texte: offen, abgelehnt, ohne bisherige Fassung", () => {
  const offen = normalizeAgreementState(ANTWORT).offered;
  assert.deepEqual(agreementOfferMeta(offen), ["badge-yellow", "Ihre Entscheidung steht aus"]);
  assert.equal(agreementOfferText(offen, "1.0"), "Sie entscheiden frei. Solange Sie nicht zustimmen, gilt Ihre bisherige Fassung 1.0 weiter.");
  const abgelehnt = { ...offen, declinedAt: "2027-02-02T08:00:00.000Z" };
  assert.deepEqual(agreementOfferMeta(abgelehnt), ["badge-red", "Abgelehnt"]);
  assert.equal(agreementOfferText(abgelehnt, "1.0"),
    `Sie haben diese Fassung am ${formatDateTime(abgelehnt.declinedAt)} abgelehnt. Ihre bisherige Fassung 1.0 gilt weiter. Sie können der neuen Fassung weiterhin zustimmen.`);
  assert.equal(declineQuestion("1.0"), "Möchten Sie diese Fassung ablehnen? Ihre bisherige Fassung 1.0 gilt weiter.");
  // Ohne angenommene Fassung behauptet kein Satz, eine gelte weiter.
  for (const t of [agreementOfferText(offen, null), agreementOfferText(abgelehnt, null), declineQuestion(null)]) assert.doesNotMatch(t, /bisherige|gilt/);
  assert.match(overviewAgreementText({ version: "1.1" }), /^Fassung 1\.1/);
});

test("4 — Entscheidung: genau die angezeigte Fassung, Erfolg nur mit Beleg", () => {
  const o = normalizeAgreementState(ANTWORT).offered;
  assert.deepEqual(agreementDecisionBody(o, "accepted"), { version: "1.1", documentSha256: SHA, accepted: true });
  assert.deepEqual(agreementDecisionBody(o, "declined"), { version: "1.1", documentSha256: SHA });
  const beleg = { ok: true, alreadyDecided: false, version: "1.1", decision: "accepted", decidedAt: "2027-02-02T08:00:00.000Z" };
  assert.deepEqual(agreementDecisionOutcome(200, beleg, o, "accepted"), { kind: "saved", already: false });
  assert.deepEqual(agreementDecisionOutcome(200, { ...beleg, alreadyDecided: true }, o, "accepted"), { kind: "saved", already: true });
  for (const [status, body] of [[200, null], [200, { ok: true }], [200, { ...beleg, version: "1.0" }], [200, { ...beleg, decision: "declined" }], [500, { error: "Fehler" }], [502, null]]) {
    assert.deepEqual(agreementDecisionOutcome(status, body, o, "accepted"), { kind: "unclear" }, `${status} ${JSON.stringify(body)}`);
  }
  assert.equal(agreementSavedText("1.1", "accepted", false), "Sie haben der Vertriebspartnervereinbarung in der Fassung 1.1 zugestimmt.");
  assert.equal(agreementSavedText("1.1", "accepted", true), "Der Fassung 1.1 hatten Sie bereits zugestimmt.");
  assert.equal(agreementSavedText("1.1", "declined", false), "Sie haben die Fassung 1.1 abgelehnt.");
  assert.equal(agreementSavedText("1.1", "declined", true), "Die Fassung 1.1 hatten Sie bereits abgelehnt.");
});

test("5 — Ablehnungen des Servers: fester Satz je Code, nie der Servertext", () => {
  const o = normalizeAgreementState(ANTWORT).offered;
  const satz = (status, code) => agreementDecisionOutcome(status, { error: "roher Text", ...(code ? { code } : {}) }, o, "accepted").text;
  assert.equal(satz(400, "AGREEMENT_CONFIRMATION_REQUIRED"), T.consentRequired);
  assert.equal(satz(409, "AGREEMENT_CHANGED"), "Inzwischen liegt eine andere Fassung vor. Bitte lesen Sie sie und entscheiden Sie neu.");
  assert.equal(satz(404, "SALES_PARTNER_AGREEMENT_UNAVAILABLE"), "Diese Fassung steht nicht mehr zur Entscheidung.");
  assert.match(satz(409, "AGREEMENT_ALREADY_ACCEPTED"), /bereits zugestimmt/);
  assert.match(satz(409, "SALES_PARTNER_NOT_ACTIVE"), /inaktiv/);
  assert.match(satz(429), /15 Minuten/);
  for (const [status, code] of [[404, null], [400, "UNBEKANNT"], [409, "toString"]]) assert.equal(satz(status, code), T.notSaved);
});

test("6 — offener Ausgang: die letzte Entscheidung zu genau dieser Fassung zählt", () => {
  const ab = { version: "1.1", decision: "declined", decidedAt: "2027-02-02T08:00:00.000Z" };
  const s = normalizeAgreementState({ ...ANTWORT, history: [ERST, ab] });
  assert.equal(agreementDecisionIn(s, "1.1"), "declined");
  assert.equal(agreementDecisionIn(normalizeAgreementState({ ...ANTWORT, history: [ERST, ab, { ...ab, decision: "accepted" }] }), "1.1"), "accepted");
  assert.equal(agreementDecisionIn(normalizeAgreementState(ANTWORT), "1.1"), null);
  assert.equal(agreementDecisionIn(null, "1.1"), null);
});

test("7 — Übersicht: ein Hinweis nur, wenn der Server eine offene Fassung nennt", () => {
  assert.equal(normalizeOverview({}).agreementOffer, null, "älterer Server");
  assert.equal(normalizeOverview({ agreementOffer: null }).agreementOffer, null);
  assert.deepEqual(normalizeOverview({ agreementOffer: { version: "1.1" } }).agreementOffer, { version: "1.1" });
  for (const kaputt of [{}, { version: 1.1 }, { version: " " }, "1.1"]) assert.equal(normalizeOverview({ agreementOffer: kaputt }).agreementOffer, null);
  assert.doesNotMatch(ohneKommentare(lies("components/partner/PartnerOverviewPanel.jsx")), /getPartnerAgreement|decidePartnerAgreement/);
});

test("8 — Verdrahtung: kein Haken vorausgewählt, eine andere Fassung beginnt neu, genau eine Stelle entscheidet", () => {
  const t = ohneKommentare(lies("components/partner/PartnerAgreementSection.jsx"));
  assert.match(t, /const \[zugestimmt, setZugestimmt\] = useState\(false\);/);
  assert.match(t, /if \(!zugestimmt\) \{ setFehlt\(true\);[^}]*return; \}/);
  // Eine andere Fassung und der Stand nach einer Ablehnung beginnen mit leerem Haken.
  assert.match(t, /key=\{`\$\{o\.version\}-\$\{o\.documentSha256\}-\$\{o\.declinedAt\}`\}/);
  assert.match(t, /if \(inFlight\.current\) return;/);
  assert.equal((t.match(/decidePartnerAgreement\(/g) || []).length, 1);
  assert.equal((t.match(/onDecide\("(accepted|declined)"\)/g) || []).length, 2);
  assert.doesNotMatch(t, /setTimeout|setInterval|defaultChecked|§|dangerouslySetInnerHTML/);
  const api = ohneKommentare(lies("api/partnerApi.js"));
  assert.match(api, /apiFetch\(`\/api\/sales-partner\/me\/agreement\/\$\{weg\}`, \{\s*method: "POST",\s*auth: true,/);
  // Die Verwaltung zeigt den Verlauf nur an.
  const admin = ohneKommentare(lies("pages/admin/AdminSalesPartnerDetailPage.jsx"));
  assert.match(admin, /agreementHistory/);
  assert.doesNotMatch(admin, /me\/agreement|decidePartnerAgreement/);
});
