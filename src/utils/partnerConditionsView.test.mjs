// Konditionen eines Vertriebspartners: Vergleich, Normalisierung, Formular und Regeln der Oberfläche.
//
// Verbindlich:
//   • Verwaltung und Partnerportal zeigen dieselbe Fassung über dieselbe Darstellung.
//   • Der Unterschied entsteht aus ganzen Zahlen; eine Änderung, die ohnehin kommt, wird nicht dem Angebot zugeschrieben.
//   • Keine Zustimmung ist vorausgewählt; gesendet wird genau die angezeigte Fassung.
//   • Ein Server ohne Angebotsweg behält die bisherigen Formulare und zeigt im Portal nichts Neues.
//
// Run: node --test src/utils/partnerConditionsView.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CONDITION_TEXTS,
  PARTNER_CONDITION_TEXTS,
  changedLabels,
  conditionRows,
  consentSentence,
  decisionBody,
  effectSentence,
  levelRows,
  normalizeAdminConditions,
  normalizeConditions,
  normalizeOffer,
  normalizePreview,
  offerStatusIn,
  offerStatusMeta,
  partnerDecisionError,
  termsRows,
} from "./partnerConditionsView.mjs";
import {
  CONDITION_OFFER_TEXTS,
  blockedText,
  commissionRuleOption,
  conditionFormFrom,
  conditionOfferSummary,
  directChangesAllowed,
  levelErrorKeys,
  offerAttention,
  serverFieldError,
  startHint,
  unilateralText,
} from "./adminConditionOffer.mjs";
import { buildConditionOfferBody, buildConditionOfferDraft } from "./adminSalesPartnerView.mjs";
import { normalizeOverview } from "./salesPartnerView.mjs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

const stufen = (schwellen, boni) => schwellen.map((threshold, i) => ({ level: i + 1, threshold, bonusPercent: boni[i] }));
const REGELN = {
  minPackagesForActiveCustomer: 3,
  customerLevels: stufen([3, 6, 10, 15, 25], ["2.50", "5.00", "7.50", "10.00", "12.50"]),
  packageLevels: stufen([100, 250, 500, 1000, 2000], ["2.50", "5.00", "7.50", "10.00", "12.50"]),
};
const HEUTE = { basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50", maxOwnRatePercent: null, maxTotalRatePercent: null,
  commissionRule: { version: 1, teamBasis: "full" }, levelRules: REGELN };
const NEU = { ...HEUTE, basePercent: "12.00", level2Percent: "2.25", maxOwnRatePercent: "30.00" };
const ANGEBOT = { id: 7, version: 3, status: "offered", effectiveFrom: "2027-02-01", previousTerms: HEUTE, proposedTerms: NEU,
  termsSha256: "a".repeat(64), agreementVersion: "2026-10", offeredAt: "2026-12-30T10:00:00Z", closedAt: null, startPassed: false, acceptable: true };
const zeile = (zeilen, key) => zeilen.find((z) => z.key === key);

test("1 — Vergleich: Grundkonditionen immer, Unterschied in Worten und aus ganzen Zahlen, unveränderte Level nicht", () => {
  const z = conditionRows({ from: HEUTE, to: NEU });
  assert.deepEqual(z.map((x) => x.key), ["basePercent", "level1Percent", "level2Percent", "maxOwnRatePercent", "commissionRule"]);
  assert.deepEqual([zeile(z, "basePercent").from, zeile(z, "basePercent").to, zeile(z, "basePercent").difference], ["10,00 %", "12,00 %", "+2,00 Prozentpunkte"]);
  assert.equal(zeile(z, "level2Percent").difference, "−0,25 Prozentpunkte");
  assert.deepEqual([zeile(z, "level1Percent").difference, zeile(z, "level1Percent").changed], [CONDITION_TEXTS.same, false]);
  assert.deepEqual([zeile(z, "maxOwnRatePercent").from, zeile(z, "maxOwnRatePercent").difference], [CONDITION_TEXTS.noCap, "neue Grenze"]);
  assert.equal(zeile(conditionRows({ from: NEU, to: HEUTE }), "maxOwnRatePercent").difference, "Grenze entfällt");
  // 0,1 + 0,2 als Kommazahl ergäbe 0,30000000000000004.
  assert.equal(zeile(conditionRows({ from: { ...HEUTE, basePercent: "0.10" }, to: { ...HEUTE, basePercent: "0.30" } }), "basePercent").difference, "+0,20 Prozentpunkte");
  assert.deepEqual(conditionRows({ from: null, to: NEU }), []);
});

test("2 — geänderte Level und Mindestpakete stehen einzeln da; eine gesetzte Gesamtgrenze ist immer sichtbar", () => {
  const levelRules = { ...REGELN, minPackagesForActiveCustomer: 1, customerLevels: stufen([1, 6, 10, 15, 25], ["2.50", "5.00", "8.00", "10.00", "12.50"]) };
  const z = conditionRows({ from: { ...HEUTE, maxTotalRatePercent: "40.00" }, to: { ...HEUTE, maxTotalRatePercent: "40.00", levelRules } });
  assert.deepEqual(z.map((x) => x.key), ["basePercent", "level1Percent", "level2Percent", "maxOwnRatePercent", "maxTotalRatePercent", "commissionRule",
    "minPackages", "customerLevel1", "customerLevel3"]);
  assert.equal(zeile(z, "minPackages").difference, "−2");
  assert.deepEqual([zeile(z, "customerLevel1").from, zeile(z, "customerLevel1").to, zeile(z, "customerLevel1").difference],
    ["ab 3 aktiven Kunden: +2,50\u00a0%", "ab 1 aktivem Kunden: +2,50\u00a0%", "Schwelle −2"]);
  assert.equal(zeile(z, "customerLevel3").difference, "Bonus +0,50 Prozentpunkte");
  assert.equal(changedLabels({ previousTerms: HEUTE, proposedTerms: { ...NEU, levelRules } }),
    "Grundprovision, Teamprovision Ebene 2, Höchstsatz Eigenprovision, Level-Regeln");
  assert.deepEqual(levelRows(HEUTE)[4], { level: 5, customers: "ab 25 aktiven Kunden: +12,50\u00a0%", packages: "ab 2.000 Paketen: +12,50\u00a0%" });
});

test("3 — was am Beginn ohnehin gälte, wird nicht dem Angebot zugeschrieben", () => {
  const amBeginn = { ...HEUTE, commissionRule: { version: 2, teamBasis: "after_own" } };
  const z = conditionRows({ from: HEUTE, atStart: amBeginn, to: { ...amBeginn, basePercent: "12.00" }, effectiveFrom: "2027-02-01" });
  assert.deepEqual([zeile(z, "commissionRule").from, zeile(z, "commissionRule").to, zeile(z, "commissionRule").note],
    ["Volle Basis", "Basis nach Direktprovision", "Gilt ab 01.02.2027 auch ohne dieses Angebot."]);
  assert.equal(zeile(z, "basePercent").note, null);
  const spaeter = conditionRows({ from: HEUTE, atStart: { ...HEUTE, basePercent: "8.00" }, to: { ...HEUTE, basePercent: "12.00" }, effectiveFrom: "2027-02-01" });
  assert.equal(zeile(spaeter, "basePercent").note, "Ohne dieses Angebot ab 01.02.2027: 8,00 %");
});

test("4 — Normalisierung: nur vollständige Fassungen; annehmbar nur bei ausdrücklichem true", () => {
  const o = normalizeOffer(ANGEBOT);
  assert.deepEqual([o.version, o.acceptable, o.proposedTerms.basePercent], [3, true, "12.00"]);
  assert.equal(normalizeOffer({ ...ANGEBOT, acceptable: "true" }).acceptable, false);
  assert.equal(normalizeOffer({ ...ANGEBOT, proposedTerms: { ...NEU, basePercent: 12 } }), null, "ein unlesbarer Satz ergibt kein Angebot");
  assert.equal(normalizeOffer({ ...ANGEBOT, effectiveFrom: "bald" }), null);
  const c = normalizeConditions({ current: HEUTE, currentVersion: { id: 1, version: 2, effectiveFrom: "2026-11-01" }, upcoming: [ANGEBOT, null], openOffer: ANGEBOT, history: [ANGEBOT] });
  assert.deepEqual([c.current.basePercent, c.currentVersion.version, c.upcoming.length, c.openOffer.id], ["10.00", 2, 1, 7]);
  assert.deepEqual(normalizeConditions(null), { current: null, currentVersion: null, upcoming: [], openOffer: null, history: [] });
  assert.equal(offerStatusIn(c, 7), "offered");
  assert.equal(offerStatusIn(null, 7), null);
  assert.deepEqual(termsRows(c.current).map((z) => z.k), ["Grundprovision", "Teamprovision Ebene 1", "Teamprovision Ebene 2", "Höchstsatz Eigenprovision",
    "Berechnung der Teamprovision", "Mindestpakete je aktivem Kunden"]);
});

test("5 — Stand eines Angebots: Beginn verstrichen geht vor „offen“; Unbekanntes bleibt kein Rohwert", () => {
  assert.deepEqual(offerStatusMeta(ANGEBOT), ["badge-yellow", "Wartet auf Antwort"]);
  assert.equal(offerStatusMeta(ANGEBOT, { partner: true })[1], "Ihre Entscheidung steht aus");
  assert.equal(offerStatusMeta({ ...ANGEBOT, startPassed: true }, { partner: true })[1], "Beginn verstrichen");
  assert.equal(offerStatusMeta({ ...ANGEBOT, status: "superseded" })[1], "Durch neue Fassung ersetzt");
  assert.doesNotMatch(offerStatusMeta({ ...ANGEBOT, status: "later_status" })[1], /later_status/);
});

test("6 — Entscheidung des Partners: genau die angezeigte Fassung, Zustimmung nur ausdrücklich, feste Sätze statt Servertext", () => {
  assert.deepEqual(decisionBody(ANGEBOT, "accepted"), { version: 3, termsSha256: "a".repeat(64), accepted: true });
  assert.deepEqual(decisionBody(ANGEBOT, "declined"), { version: 3, termsSha256: "a".repeat(64) });
  assert.match(consentSentence(ANGEBOT), /Fassung 3.*ab dem 01\.02\.2027 gebucht/);
  assert.match(effectSentence("2027-02-01"), /ab dem 01\.02\.2027 gebucht werden\. Früher gebuchte Sendungen behalten/);
  assert.equal(partnerDecisionError({ code: "CONDITION_OFFER_START_PASSED", error: "roh" }), PARTNER_CONDITION_TEXTS.startPassed);
  for (const body of [null, {}, { code: "toString" }, { code: "UNBEKANNT", error: "interner Text" }]) assert.equal(partnerDecisionError(body), PARTNER_CONDITION_TEXTS.notSaved);
});

const ADMIN = { consentRequired: true, blockedCode: null, current: HEUTE, currentVersion: null, upcoming: [], openOffer: null, history: [],
  unilateralUpcoming: [], affected: { customers: 4, teamLevel1: 2, teamLevel2: 1 }, earliestStart: { any: "2026-12-31", levels: "2027-01-01" },
  commissionRules: [{ version: 1, validFrom: "2026-01-01", teamBasis: "full" }, { version: 2, validFrom: "2027-01-01", teamBasis: "after_own" }] };

test("7 — Verwaltung: direkte Änderungen nur mit Aussage des Servers; ein älterer Server behält die Formulare", () => {
  assert.equal(normalizeAdminConditions({}), null, "ohne consentRequired kennt der Server den Angebotsweg nicht");
  const d = normalizeAdminConditions(ADMIN);
  assert.equal(directChangesAllowed({ data: d }), false);
  assert.equal(directChangesAllowed({ data: normalizeAdminConditions({ ...ADMIN, consentRequired: false }) }), true, "Testkonto");
  assert.equal(directChangesAllowed({ absent: true, data: null }), true, "älterer Server");
  assert.equal(directChangesAllowed(null), null, "noch unbekannt: weder Formular noch Verweis");
  assert.equal(directChangesAllowed({ loading: false, error: "x", data: null }), null, "Fehler: kein Formular, das der Server ablehnt");
  assert.equal(conditionOfferSummary(d), CONDITION_OFFER_TEXTS.none);
  assert.equal(conditionOfferSummary({ ...d, openOffer: normalizeOffer(ANGEBOT) }), "Fassung 3 wartet auf Antwort");
  assert.equal(conditionOfferSummary({ ...d, openOffer: normalizeOffer({ ...ANGEBOT, startPassed: true }) }), "Fassung 3: Beginn verstrichen");
  assert.equal(conditionOfferSummary({ ...d, upcoming: [normalizeOffer({ ...ANGEBOT, status: "accepted" })] }), "Fassung 3 gilt ab 01.02.2027");
  assert.equal(offerAttention(d), false);
  const mitAltfassung = normalizeAdminConditions({ ...ADMIN, unilateralUpcoming: [{ kind: "rates", scope: "partner", validFrom: "2027-03-01" }, { kind: "cap", scope: "global", validFrom: "2027-04-01" }] });
  assert.equal(offerAttention(mitAltfassung), true);
  assert.deepEqual(mitAltfassung.unilateralUpcoming.map(unilateralText), ["Provisionssätze ab 01.03.2027", "Obergrenze ab 01.04.2027 (allgemeine Fassung)"]);
  assert.match(blockedText("SALES_PARTNER_AGREEMENT_MISSING"), /keine angenommene Vertriebspartnervereinbarung/);
  assert.equal(blockedText(null), null);
  assert.doesNotMatch(blockedText("NEUER_CODE"), /NEUER_CODE/);
});

test("8 — Formular: Vorbelegung aus dem offenen Angebot, sonst aus den heutigen Konditionen; Wahl der Teamberechnung nur bei Unterschied", () => {
  const d = normalizeAdminConditions(ADMIN);
  const f = conditionFormFrom(d);
  assert.deepEqual([f.effectiveFrom, f.basePercent, f.maxOwnRatePercent, f.levels.minPackagesForActiveCustomer, f.commissionRuleVersion], ["", "10,00", "", "3", ""]);
  const g = conditionFormFrom({ ...d, openOffer: normalizeOffer(ANGEBOT) });
  assert.deepEqual([g.effectiveFrom, g.basePercent, g.maxOwnRatePercent], ["2027-02-01", "12,00", "30,00"]);
  assert.equal(conditionFormFrom({ ...d, openOffer: normalizeOffer({ ...ANGEBOT, effectiveFrom: "2026-12-30", startPassed: true }) }).effectiveFrom, "", "ein verstrichener Beginn wird nicht übernommen");
  assert.equal(commissionRuleOption(d, "2026-12-31"), null, "dieselbe Berechnung wie heute");
  assert.deepEqual(commissionRuleOption(d, "2027-02-01"), { value: "2", label: "Basis nach Direktprovision" });
  assert.equal(commissionRuleOption(d, ""), null);
  assert.equal(startHint(d.earliestStart), "Frühestens am 31.12.2026, bei geänderten Level-Regeln an einem Monatsersten, frühestens am 01.01.2027.");
  assert.deepEqual(serverFieldError({ field: "effectiveFrom" }, "x"), { effectiveFrom: "x" });
  assert.equal(serverFieldError({ field: "constructor" }, "x"), null);
  assert.deepEqual(levelErrorKeys({ "customerLevels.0.threshold": "x", basePercent: "y", minPackagesForActiveCustomer: undefined }), ["customerLevels.0.threshold"]);
});

test("9 — Request: Vorschau aus geprüften Eingaben, Angebot nur mit ausdrücklicher Bestätigung und genau dieser Fassung", () => {
  const d = normalizeAdminConditions(ADMIN);
  const form = { ...conditionFormFrom(d), effectiveFrom: "2027-02-01", basePercent: "12", maxOwnRatePercent: "", reason: "  Jahresgespräch " };
  const g = buildConditionOfferDraft(form, { earliest: "2026-12-31" });
  assert.equal(g.ok, true);
  assert.deepEqual(g.body, { effectiveFrom: "2027-02-01", reason: "Jahresgespräch", terms: { basePercent: "12.00", level1Percent: "5.00", level2Percent: "2.50", maxOwnRatePercent: null,
    levelRules: { minPackagesForActiveCustomer: 3, customerLevels: REGELN.customerLevels, packageLevels: REGELN.packageLevels } } });
  assert.equal(buildConditionOfferDraft({ ...form, commissionRuleVersion: "2" }).body.terms.commissionRuleVersion, 2);
  const kaputt = buildConditionOfferDraft({ ...form, effectiveFrom: "2026-12-30", basePercent: "101", reason: "x".repeat(201), levels: { ...form.levels, minPackagesForActiveCustomer: "0" } }, { earliest: "2026-12-31" });
  assert.deepEqual(Object.keys(kaputt.errors).sort(), ["basePercent", "effectiveFrom", "minPackagesForActiveCustomer", "reason"]);
  const preview = normalizePreview({ version: 3, effectiveFrom: "2027-02-01", currentTerms: HEUTE, previousTerms: HEUTE, proposedTerms: NEU, termsSha256: "b".repeat(64), affected: { customers: 4 } });
  for (const confirmed of [undefined, false, "true", 1]) assert.equal(buildConditionOfferBody({ draft: g.body, preview, confirmed }), null, String(confirmed));
  assert.deepEqual(buildConditionOfferBody({ draft: g.body, preview, replacesOfferId: 7, confirmed: true }),
    { ...g.body, confirmed: true, expectedVersion: 3, termsSha256: "b".repeat(64), replacesOfferId: 7 });
  assert.equal(normalizePreview({ version: 3, effectiveFrom: "2027-02-01", proposedTerms: NEU }), null, "ohne Prüfsumme keine Bestätigung");
});

test("10 — Übersicht: das Portal fragt nur einen Server nach Angeboten, der sie kennt", () => {
  assert.deepEqual([normalizeOverview({}).conditionsAvailable, normalizeOverview({}).conditionOffer], [false, null]);
  assert.deepEqual([normalizeOverview({ conditionOffer: null }).conditionsAvailable, normalizeOverview({ conditionOffer: null }).conditionOffer], [true, null]);
  assert.deepEqual(normalizeOverview({ conditionOffer: { id: 7, version: 3, effectiveFrom: "2027-02-01" } }).conditionOffer, { version: 3, effectiveFrom: "2027-02-01" });
  assert.equal(normalizeOverview({ conditionOffer: { version: 3, effectiveFrom: "bald" } }).conditionOffer, null);
  const konto = ohneKommentare(lies("components/partner/PartnerAccountPanel.jsx"));
  assert.match(konto, /\{overview\?\.data\?\.conditionsAvailable === true && <PartnerConditionsSection /);
  // Nichts anderes im Portal ruft die Konditionen ab — ansehen kann sie nur, wer sie öffnet, und das ist keine Zustimmung.
  assert.doesNotMatch(ohneKommentare(lies("components/partner/PartnerOverviewPanel.jsx")), /getPartnerConditions|decidePartnerConditionOffer/);
});

test("11 — keine Zustimmung ist vorausgewählt, keine Entscheidung geschieht ohne Klick", () => {
  const partner = ohneKommentare(lies("components/partner/PartnerConditionsSection.jsx"));
  const admin = ohneKommentare(lies("components/admin/SalesPartnerConditionOfferCard.jsx"));
  assert.match(partner, /const \[zugestimmt, setZugestimmt\] = useState\(false\);/);
  assert.match(partner, /if \(!zugestimmt\) \{ setFehlt\(true\);[^}]*return; \}/);
  // Eine andere Fassung beginnt mit leerem Haken.
  assert.match(partner, /key=\{`\$\{o\.id\}-\$\{o\.termsSha256\}`\}/);
  assert.match(admin, /const \[bestaetigt, setBestaetigt\] = useState\(false\);/);
  assert.match(admin, /const oeffneDialog = \(art\) => \{ setBestaetigt\(false\);/);
  assert.match(admin, /buildConditionOfferBody\(\{ \.\.\.vorschau, confirmed: bestaetigt \}\)/);
  assert.equal((partner.match(/decidePartnerConditionOffer\(/g) || []).length, 1, "genau eine Stelle entscheidet");
  assert.equal((partner.match(/onDecide\("(accepted|declined)"\)/g) || []).length, 2);
  for (const t of [partner, admin]) assert.doesNotMatch(t, /setTimeout|setInterval|defaultChecked/);
  // Verwaltung und Portal nutzen dieselbe Darstellung.
  for (const t of [partner, admin]) assert.match(t, /import \{ KonditionenLevel, KonditionenVergleich \} from "\.\.\/common\/KonditionenVergleich";/);
});
