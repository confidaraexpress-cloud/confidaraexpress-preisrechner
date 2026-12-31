// Admin-Vertriebspartner — Bodies (Allowlist + Vorabprüfung), Labels,
// Normalisierung, Fehlertexte.
//
// Run: node --test src/utils/adminSalesPartnerView.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

import * as modul from "./adminSalesPartnerView.mjs";
import {
  ADJUSTMENT_TEXTS,
  ATTRIBUTION_TEXTS,
  CAP_TEXTS,
  INPUT_TEXTS,
  adjustmentOutcome,
  adminActionErrorText,
  approveFormFromDefaults,
  attributionErrorText,
  attributionSourceLabel,
  buildAdjustmentBody,
  buildApproveBody,
  buildAttributionBody,
  buildCapBody,
  buildDeactivateBody,
  buildDispatchEvidenceBody,
  buildGlobalLevelRulesBody,
  buildLoginBody,
  buildPartnerLevelRulesBody,
  buildRatesBody,
  buildReactivateBody,
  buildRejectBody,
  buildReverseBody,
  canReverseEntry,
  capLimitText,
  deactivationReasonLabel,
  emptyLevelRulesForm,
  evidenceSourceLabel,
  evidenceStatusMeta,
  evidenceTypeLabel,
  currentLocalMonth,
  isIsoDate,
  levelRulesComplete,
  levelRulesFormFrom,
  localIsoDate,
  loginActionErrorText,
  loginEnabledState,
  loginStatusKnown,
  loginStatusMeta,
  normalizeAdminCommissions,
  normalizeAdminPartnerDetail,
  normalizeAttribution,
  normalizeCapsResponse,
  normalizeLevelRulesResponse,
  normalizeQueueItem,
  normalizeStartDefaults,
  parseEuroToCents,
  parsePercentInput,
  partnerDisplayName,
  percentInputValue,
  prefillGlobalLevelRulesForm,
  reversedDecisionIds,
  selectPartnerRows,
  toSalesPartnerApiFilters,
} from "./adminSalesPartnerView.mjs";

const TODAY = "2026-10-06";

// Startwerte genau in der Form des Backendvertrags (GET …/level-rules, GET …/:id).
const BONI = ["2.50", "5.00", "7.50", "10.00", "12.50"];
const START = Object.freeze({
  basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50", minPackagesForActiveCustomer: 3,
  customerLevels: [3, 6, 10, 15, 25].map((threshold, i) => ({ level: i + 1, threshold, bonusPercent: BONI[i] })),
  packageLevels: [100, 250, 500, 1000, 2000].map((threshold, i) => ({ level: i + 1, threshold, bonusPercent: BONI[i] })),
});

function gefuellteRegeln(extra = {}) {
  const f = levelRulesFormFrom(normalizeStartDefaults(START).rules);
  f.validFrom = "2026-11-01";
  f.customerLevels = f.customerLevels.map((s, i) => ({ ...s, threshold: String((i + 1) * 5) }));
  f.packageLevels = f.packageLevels.map((s, i) => ({ ...s, threshold: String((i + 1) * 100) }));
  return { ...f, ...extra };
}

/* ══════════ Eingaben ════════════════════════════════════════════════════ */

test("1 — Prozent: Komma oder Punkt, 0–100, höchstens zwei Stellen, normalisiert", () => {
  assert.deepEqual(parsePercentInput("5"), { ok: true, value: "5.00" });
  assert.deepEqual(parsePercentInput("2,5"), { ok: true, value: "2.50" });
  assert.deepEqual(parsePercentInput(" 27.50 "), { ok: true, value: "27.50" });
  assert.deepEqual(parsePercentInput("100"), { ok: true, value: "100.00" });
  assert.deepEqual(parsePercentInput("", { allowEmpty: true }), { ok: true, value: null });
  assert.equal(parsePercentInput("").ok, false);
  for (const falsch of ["100.01", "101", "-1", "1.234", "abc", "5 %"]) {
    assert.equal(parsePercentInput(falsch).ok, false, `durchgelassen: ${falsch}`);
  }
});

test("2 — Euro-Eingabe ergibt ganze Cent, darf negativ sein, nie 0", () => {
  assert.deepEqual(parseEuroToCents("25"), { ok: true, value: 2500 });
  assert.deepEqual(parseEuroToCents("-12,5"), { ok: true, value: -1250 });
  assert.deepEqual(parseEuroToCents("0,07"), { ok: true, value: 7 });
  assert.equal(parseEuroToCents("0").error, INPUT_TEXTS.amountZero);
  assert.equal(parseEuroToCents("-0,00").error, INPUT_TEXTS.amountZero);
  for (const falsch of ["", "1.234,56", "12,345", "abc", "1e3"]) {
    assert.equal(parseEuroToCents(falsch).ok, false, `durchgelassen: ${falsch}`);
  }
});

test("3 — Datumshilfen", () => {
  assert.equal(isIsoDate("2026-02-29"), false);
  assert.equal(isIsoDate("2028-02-29"), true);
  assert.equal(isIsoDate("06.10.2026"), false);
  assert.equal(localIsoDate(new Date(2026, 9, 6, 23, 30)), "2026-10-06");
  assert.equal(currentLocalMonth(new Date(2026, 0, 31, 23, 59)), "2026-01");
});

/* ══════════ Partneraktionen ═════════════════════════════════════════════ */

test("4 — Freigabe: Grundprovision Pflicht, Ebenen nur wenn angegeben (sonst Server-Default)", () => {
  assert.equal(buildApproveBody({ basePercent: "" }).ok, false);
  assert.deepEqual(buildApproveBody({ basePercent: "20" }).body, { basePercent: "20.00" });
  assert.deepEqual(buildApproveBody({ basePercent: "20", level1Percent: "4,5", level2Percent: "" }).body,
    { basePercent: "20.00", level1Percent: "4.50" });
  assert.equal(buildApproveBody({ basePercent: "20", level2Percent: "x" }).errors.level2Percent, INPUT_TEXTS.percentInvalid);
});

test("5 — Ablehnen, Deaktivieren, Login: nur Vertragsfelder", () => {
  assert.deepEqual(buildRejectBody({}).body, {});
  // Paritätsaudit BA9: der Server liest keine Begründung — sie wird nicht mehr gesendet.
  assert.deepEqual(buildRejectBody({ reason: "  Unvollständig " }).body, {});
  assert.equal(buildDeactivateBody({ reason: "weil" }).ok, false, "nur Gründe aus der Liste");
  assert.deepEqual(buildDeactivateBody({ reason: "contract_ended", note: "" }).body, { reason: "contract_ended" });
  assert.deepEqual(buildDeactivateBody({ reason: "other", note: " Rückfrage " }).body, { reason: "other", note: "Rückfrage" });
  assert.deepEqual(buildLoginBody(false).body, { enabled: false });
  assert.equal(buildLoginBody("false").ok, false, "kein truthy-String");
});

test("6 — Satzversion: alle drei Sätze Pflicht, gültig ab heute oder später", () => {
  const ok = buildRatesBody({ validFrom: "2026-10-06", basePercent: "21", level1Percent: "5", level2Percent: "2,5" }, { today: TODAY });
  assert.deepEqual(ok.body, { validFrom: "2026-10-06", basePercent: "21.00", level1Percent: "5.00", level2Percent: "2.50" });
  const frueh = buildRatesBody({ validFrom: "2026-10-05", basePercent: "21", level1Percent: "5", level2Percent: "2" }, { today: TODAY });
  assert.equal(frueh.errors.validFrom, INPUT_TEXTS.dateNotBeforeToday);
  assert.equal(buildRatesBody({ validFrom: "2026-10-07", basePercent: "21" }, { today: TODAY }).errors.level1Percent, INPUT_TEXTS.percentRequired);
});

/* ══════════ Level-Regeln ════════════════════════════════════════════════ */

test("7 — das leere Formular belegt NICHTS vor; die Oberfläche kennt keine eigenen Standardwerte", () => {
  const f = emptyLevelRulesForm();
  assert.equal(f.minPackagesForActiveCustomer, "");
  for (const dim of ["customerLevels", "packageLevels"]) {
    assert.equal(f[dim].length, 5);
    assert.ok(f[dim].every((s) => s.threshold === "" && s.bonusPercent === ""), `${dim}: vorbelegt ohne Serverwert`);
  }
  const leer = buildGlobalLevelRulesBody({ ...f, validFrom: "2026-11-01" }, { today: TODAY });
  assert.equal(leer.ok, false, "leere Schwellen sind Pflicht");
  assert.equal(leer.errors["customerLevels.0.threshold"], INPUT_TEXTS.thresholdRequired);
  assert.equal(leer.errors["customerLevels.0.bonusPercent"], INPUT_TEXTS.percentRequired);
  assert.equal(leer.errors.minPackagesForActiveCustomer, INPUT_TEXTS.minPackagesInvalid);
  // Die früheren Frontendkonstanten der Boni/Mindestpakete gibt es nicht mehr.
  assert.equal("DEFAULT_LEVEL_BONUSES" in modul, false);
  assert.equal("DEFAULT_MIN_PACKAGES" in modul, false);
});

test("7a — Startwerte des Servers: vollständig gelesen, ein unbrauchbarer Teil wird verworfen", () => {
  const sd = normalizeStartDefaults(START);
  assert.deepEqual([sd.basePercent, sd.level1Percent, sd.level2Percent], ["10.00", "5.00", "2.50"]);
  assert.equal(sd.rules.minPackagesForActiveCustomer, 3);
  assert.deepEqual(sd.rules.customerLevels.map((s) => s.threshold), [3, 6, 10, 15, 25]);
  assert.deepEqual(sd.rules.packageLevels.map((s) => s.threshold), [100, 250, 500, 1000, 2000]);
  assert.deepEqual(sd.rules.packageLevels.map((s) => s.bonusPercent), BONI);

  // Kaputte Regeln (Schwelle nicht steigend, vier Level, fehlende Ebene) → nur der Regelteil fällt weg.
  const fallend = { ...START, customerLevels: START.customerLevels.map((s, i) => (i === 2 ? { ...s, threshold: 6 } : s)) };
  assert.equal(normalizeStartDefaults(fallend).rules, null);
  assert.equal(normalizeStartDefaults(fallend).basePercent, "10.00", "die Sätze bleiben brauchbar");
  assert.equal(normalizeStartDefaults({ ...START, packageLevels: START.packageLevels.slice(0, 4) }).rules, null);
  assert.equal(normalizeStartDefaults({ ...START, minPackagesForActiveCustomer: 0 }).rules, null);
  assert.equal(normalizeStartDefaults({ ...START, customerLevels: START.customerLevels.map((s) => ({ ...s, level: undefined })) }).rules, null);
  assert.equal(normalizeStartDefaults({ ...START, basePercent: "101" }).basePercent, null);
  assert.equal(normalizeStartDefaults({ ...START, level1Percent: "x" }).level1Percent, null);
  assert.equal(normalizeStartDefaults({ ...START, level2Percent: "2.5" }).level2Percent, "2.50", "Zahlformat normalisiert");
  // Ohne jeden brauchbaren Teil: keine Startwerte.
  for (const roh of [null, undefined, [], "x", {}, { basePercent: "abc" }]) {
    assert.equal(normalizeStartDefaults(roh), null, JSON.stringify(roh));
  }
});

test("7b — Vorbelegung: Freigabe 10,00/5,00/2,50 und Regeln nur aus Serverwerten", () => {
  assert.deepEqual(approveFormFromDefaults(normalizeStartDefaults(START)),
    { basePercent: "10,00", level1Percent: "5,00", level2Percent: "2,50" });
  assert.deepEqual(approveFormFromDefaults(null), { basePercent: "", level1Percent: "", level2Percent: "" });
  assert.deepEqual(approveFormFromDefaults(normalizeStartDefaults({ basePercent: "12.5" })),
    { basePercent: "12,50", level1Percent: "", level2Percent: "" });
  // Was vorbelegt wurde, geht unverändert als Vertragsformat hinaus.
  assert.deepEqual(buildApproveBody(approveFormFromDefaults(normalizeStartDefaults(START))).body,
    { basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50" });

  assert.equal(percentInputValue("12.50"), "12,50");
  assert.equal(percentInputValue("abc"), "");
  assert.equal(percentInputValue(null), "");

  const f = levelRulesFormFrom(normalizeStartDefaults(START).rules);
  assert.equal(f.minPackagesForActiveCustomer, "3");
  assert.deepEqual(f.customerLevels.map((s) => s.threshold), ["3", "6", "10", "15", "25"]);
  assert.deepEqual(f.packageLevels.map((s) => s.bonusPercent), ["2,50", "5,00", "7,50", "10,00", "12,50"]);
  assert.equal(f.validFrom, "");
  const gesendet = buildGlobalLevelRulesBody({ ...f, validFrom: "2026-10-06" }, { today: TODAY });
  assert.equal(gesendet.ok, true, JSON.stringify(gesendet.errors));
  assert.deepEqual(gesendet.body.customerLevels, START.customerLevels, "genau die Startwerte im Vertragsformat");
  assert.deepEqual(gesendet.body.packageLevels, START.packageLevels);
  assert.equal(gesendet.body.minPackagesForActiveCustomer, 3);
  assert.deepEqual(levelRulesFormFrom(null), emptyLevelRulesForm());
  assert.equal(levelRulesComplete(START), true);
  assert.equal(levelRulesComplete({ ...START, customerLevels: [] }), false);
});

test("7c — globale Regeln: aktuelle Version vor Startwerten; Startwerte mit „gültig ab heute“", () => {
  const sd = normalizeStartDefaults(START);
  const ohne = prefillGlobalLevelRulesForm({ current: null, startDefaults: sd, today: TODAY });
  assert.equal(ohne.source, "startDefaults");
  assert.equal(ohne.form.validFrom, TODAY, "nur noch speichern");
  assert.deepEqual(ohne.form.customerLevels.map((s) => s.threshold), ["3", "6", "10", "15", "25"]);

  const aktuell = normalizeLevelRulesResponse({ current: { id: 4, scope: "global", validFrom: "2026-09-01", minPackagesForActiveCustomer: 4,
    customerLevels: [2, 4, 8, 16, 32].map((threshold, i) => ({ level: i + 1, threshold, bonusPercent: BONI[i] })),
    packageLevels: [50, 100, 200, 400, 800].map((threshold, i) => ({ level: i + 1, threshold, bonusPercent: BONI[i] })) },
  history: [], startDefaults: START }).current;
  const mit = prefillGlobalLevelRulesForm({ current: aktuell, startDefaults: sd, today: TODAY });
  assert.equal(mit.source, "current");
  assert.equal(mit.form.validFrom, "", "ein neuer Gültigkeitsbeginn wird bewusst gewählt");
  assert.equal(mit.form.minPackagesForActiveCustomer, "4");
  assert.deepEqual(mit.form.customerLevels.map((s) => s.threshold), ["2", "4", "8", "16", "32"]);

  const nichts = prefillGlobalLevelRulesForm({ current: null, startDefaults: null, today: TODAY });
  assert.equal(nichts.source, null);
  assert.deepEqual(nichts.form, emptyLevelRulesForm());

  const antwort = normalizeLevelRulesResponse({ current: null, history: [], startDefaults: START });
  assert.equal(antwort.current, null);
  assert.equal(antwort.startDefaults.rules.minPackagesForActiveCustomer, 3);
  assert.equal(normalizeLevelRulesResponse({ current: null, history: [] }).startDefaults, null, "ohne Startwerte keine Vorbelegung");
});

test("8 — Schwellen streng steigend, Boni 0–100, genau fünf Level", () => {
  const ok = buildGlobalLevelRulesBody(gefuellteRegeln({ reason: "Start" }), { today: TODAY });
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  assert.equal(ok.body.minPackagesForActiveCustomer, 3);
  assert.deepEqual(ok.body.customerLevels[0], { level: 1, threshold: 5, bonusPercent: "2.50" }, "gesendet wird das Vertragsformat");
  assert.equal(ok.body.packageLevels[4].threshold, 500);
  assert.equal(ok.body.reason, "Start");

  const f = gefuellteRegeln();
  f.customerLevels[2] = { ...f.customerLevels[2], threshold: "10" };   // == Level 2
  assert.equal(buildGlobalLevelRulesBody(f, { today: TODAY }).errors["customerLevels.2.threshold"], INPUT_TEXTS.thresholdOrder);
  const b = gefuellteRegeln();
  b.packageLevels[1] = { ...b.packageLevels[1], bonusPercent: "150" };
  assert.equal(buildGlobalLevelRulesBody(b, { today: TODAY }).errors["packageLevels.1.bonusPercent"], INPUT_TEXTS.percentInvalid);
  const vier = gefuellteRegeln();
  vier.customerLevels = vier.customerLevels.slice(0, 4);
  assert.equal(buildGlobalLevelRulesBody(vier, { today: TODAY }).ok, false);
  assert.equal(buildGlobalLevelRulesBody(gefuellteRegeln({ minPackagesForActiveCustomer: "0" }), { today: TODAY }).ok, false);
});

test("9 — Partnerregeln: „inherit“ trägt keine Stufen, „custom“ die vollständigen", () => {
  const erben = buildPartnerLevelRulesBody({ mode: "inherit", validFrom: "2026-10-06" }, { today: TODAY });
  assert.deepEqual(erben.body, { mode: "inherit", validFrom: "2026-10-06" });
  const eigen = buildPartnerLevelRulesBody(gefuellteRegeln({ mode: "custom" }), { today: TODAY });
  assert.equal(eigen.ok, true);
  assert.equal(eigen.body.mode, "custom");
  assert.equal(eigen.body.customerLevels.length, 5);
  assert.equal(buildPartnerLevelRulesBody({ validFrom: "2026-10-06" }, { today: TODAY }).errors.mode, INPUT_TEXTS.modeRequired);
});

test("10 — Obergrenzen: leer heißt keine Grenze (null)", () => {
  assert.deepEqual(buildCapBody({ validFrom: "2026-10-06" }, { today: TODAY }).body,
    { validFrom: "2026-10-06", maxOwnRatePercent: null, maxTotalRatePercent: null });
  assert.deepEqual(buildCapBody({ validFrom: "2026-10-07", maxOwnRatePercent: "35", maxTotalRatePercent: "40,5", reason: "Q4" }, { today: TODAY }).body,
    { validFrom: "2026-10-07", maxOwnRatePercent: "35.00", maxTotalRatePercent: "40.50", reason: "Q4" });
  assert.equal(buildCapBody({ validFrom: "2026-01-01" }, { today: TODAY }).ok, false);
});

test("10a — individuelle Obergrenze: partnerUserId als Zahl, beide Sätze optional", () => {
  assert.deepEqual(buildCapBody({ validFrom: "2026-10-06", maxTotalRatePercent: "30" }, { today: TODAY, partnerUserId: "5" }).body,
    { validFrom: "2026-10-06", maxOwnRatePercent: null, maxTotalRatePercent: "30.00", partnerUserId: 5 });
  assert.deepEqual(buildCapBody({ validFrom: "2026-10-06" }, { today: TODAY, partnerUserId: 9 }).body,
    { validFrom: "2026-10-06", maxOwnRatePercent: null, maxTotalRatePercent: null, partnerUserId: 9 });
  assert.equal(buildCapBody({ validFrom: "2026-10-06" }, { today: TODAY, partnerUserId: "abc" }).errors.partnerUserId,
    CAP_TEXTS.partnerInvalid);
  assert.equal("partnerUserId" in buildCapBody({ validFrom: "2026-10-06" }, { today: TODAY }).body, false, "global ohne Partner");
  assert.equal(capLimitText("35.00"), "35,00 %");
  assert.equal(capLimitText(null), "Keine Grenze");
  assert.equal(CAP_TEXTS.partnerNone, "Keine individuelle Obergrenze – es gilt die globale Einstellung (standardmäßig keine Obergrenze).");
  assert.doesNotMatch(CAP_TEXTS.globalNote, /keine Provision/, "eine fehlende Obergrenze stoppt keine Provision mehr");
  const caps = normalizeCapsResponse({ current: { id: 3, validFrom: "2026-10-06", maxOwnRatePercent: null, maxTotalRatePercent: "30.00" },
    history: [{ id: 2, validFrom: "2026-09-01" }, null] });
  assert.equal(caps.current.maxTotalRatePercent, "30.00");
  assert.equal(caps.history.length, 1);
  assert.deepEqual(normalizeCapsResponse(null), { current: null, history: [], backdatingAllowed: false, nextVersionNewPartnersOnly: false });
  // Nur ein ausdrückliches true: allgemeine Fassungen gelten dann allein für neue Partner.
  assert.equal(normalizeCapsResponse({ nextVersionNewPartnersOnly: "true" }).nextVersionNewPartnersOnly, false);
  assert.equal(normalizeCapsResponse({ nextVersionNewPartnersOnly: true }).nextVersionNewPartnersOnly, true);
});

/* ══════════ Provisionen, Zuordnung, Versandnachweis ═════════════════════ */

test("11 — Rücknahme: Begründung Pflicht, reprocess nur als echtes true", () => {
  assert.equal(buildReverseBody({ reason: " " }).ok, false);
  assert.deepEqual(buildReverseBody({ reason: "Storno", reprocess: "true" }).body, { reason: "Storno", reprocess: false });
  assert.deepEqual(buildReverseBody({ reason: "Storno", reprocess: true }).body, { reason: "Storno", reprocess: true });
});

test("12 — Korrekturbuchung: Betrag ≠ 0 in Cent, Begründung Pflicht, Sendung optional", () => {
  assert.deepEqual(buildAdjustmentBody({ partnerUserId: "42", amount: "-12,50", reason: "Gutschrift" }).body,
    { partnerUserId: 42, amountCents: -1250, reason: "Gutschrift" });
  assert.deepEqual(buildAdjustmentBody({ partnerUserId: 42, amount: "5", reason: "x", shipmentId: "77" }).body,
    { partnerUserId: 42, amountCents: 500, reason: "x", shipmentId: 77 });
  const kaputt = buildAdjustmentBody({ partnerUserId: 0, amount: "0", reason: "", shipmentId: "abc" });
  assert.deepEqual(Object.keys(kaputt.errors).sort(), ["amount", "partnerUserId", "reason", "shipmentId"]);
});

test("12b — Korrekturbuchung: nur ein Beleg des Servers ist ein Erfolg, ein offener Ausgang heißt offen", () => {
  assert.deepEqual(adjustmentOutcome(200, { ok: true, id: 9 }), { type: "success", text: ADJUSTMENT_TEXTS.booked, booked: true, settled: true });
  assert.deepEqual(adjustmentOutcome(200, { ok: true, id: 9, replayed: true }), { type: "success", text: ADJUSTMENT_TEXTS.replayed, booked: true, settled: true });
  // Abgerissene Verbindung (kein Status) und 5xx: gebucht oder nicht, das weiß die Seite nicht. Der Schlüssel bleibt.
  for (const status of [null, 500, 502, 504]) {
    assert.deepEqual(adjustmentOutcome(status, { error: "Fehler" }), { type: "error", text: ADJUSTMENT_TEXTS.unclear, booked: false, settled: false }, String(status));
  }
  assert.doesNotMatch(ADJUSTMENT_TEXTS.unclear, /nicht angelegt|nicht gebucht|erneut versuchen/);
  // Der Schlüssel passt nicht zu den Angaben: nichts gebucht, der nächste Versuch beginnt mit einem neuen.
  for (const [status, code] of [[409, "IDEMPOTENCY_CONFLICT"], [400, "INVALID_IDEMPOTENCY_KEY"]]) {
    assert.deepEqual(adjustmentOutcome(status, { error: "roh", code }), { type: "error", text: ADJUSTMENT_TEXTS.keyRejected, booked: false, settled: true }, code);
  }
  // Übrige Ablehnungen wie bisher.
  assert.deepEqual(adjustmentOutcome(404, { error: "Sendung nicht gefunden" }),
    { type: "error", text: adminActionErrorText(404, { error: "Sendung nicht gefunden" }), booked: false, settled: false });
});

test("13 — Zuordnung: Partner aus der Liste oder Entfernen; Datum ab heute; Begründung Pflicht", () => {
  assert.deepEqual(buildAttributionBody({ partnerUserId: "7", effectiveDate: "2026-10-06", reason: "Wechsel" }, { today: TODAY }).body,
    { partnerUserId: 7, effectiveDate: "2026-10-06", reason: "Wechsel" });
  assert.deepEqual(buildAttributionBody({ remove: true, effectiveDate: "2026-10-08", reason: "Ende" }, { today: TODAY }).body,
    { partnerUserId: null, effectiveDate: "2026-10-08", reason: "Ende" });
  const r = buildAttributionBody({ partnerUserId: "", effectiveDate: "2026-10-01", reason: "" }, { today: TODAY });
  assert.deepEqual(Object.keys(r.errors).sort(), ["effectiveDate", "partnerUserId", "reason"]);
});

test("14 — Versandnachweis: „Versendet“ verlangt Datum (nicht in der Zukunft) und Nachweisart", () => {
  const ok = buildDispatchEvidenceBody({ status: "dispatched", dispatchDate: "2026-10-05", evidenceType: "carrier_portal", note: "Im Portal gesehen" }, { today: TODAY });
  assert.deepEqual(ok.body, { status: "dispatched", note: "Im Portal gesehen", dispatchDate: "2026-10-05", evidenceType: "carrier_portal" });
  const ohne = buildDispatchEvidenceBody({ status: "dispatched", note: "x" }, { today: TODAY });
  assert.deepEqual(Object.keys(ohne.errors).sort(), ["dispatchDate", "evidenceType"]);
  assert.equal(buildDispatchEvidenceBody({ status: "dispatched", dispatchDate: "2026-10-07", evidenceType: "other", note: "x" }, { today: TODAY })
    .errors.dispatchDate, INPUT_TEXTS.dateInFuture);
  assert.deepEqual(buildDispatchEvidenceBody({ status: "not_dispatched", dispatchDate: "2026-10-05", evidenceType: "other", note: " Zurück " }, { today: TODAY }).body,
    { status: "not_dispatched", note: "Zurück" }, "Datum und Art nur bei „Versendet“");
  assert.equal(buildDispatchEvidenceBody({ status: "unclear", note: "" }, { today: TODAY }).errors.note, INPUT_TEXTS.noteRequired);
  assert.equal(buildDispatchEvidenceBody({ status: "lost", note: "x" }, { today: TODAY }).errors.status, INPUT_TEXTS.decisionRequired);
});

/* ══════════ Labels und Normalisierung ═══════════════════════════════════ */

test("15 — Labels ohne Rohwerte", () => {
  // loginStatus ist users.status: genau pending | approved | blocked | anonymized.
  assert.deepEqual([...loginStatusMeta("approved")], ["badge-green", "Login aktiv"]);
  assert.deepEqual([...loginStatusMeta("blocked")], ["badge-red", "Login gesperrt"]);
  assert.deepEqual([...loginStatusMeta("pending")], ["badge-yellow", "Noch kein Login"]);
  assert.equal(loginEnabledState("approved"), true, "aktiv: Aktion „sperren“");
  assert.equal(loginEnabledState("blocked"), false, "gesperrt: Aktion „entsperren“");
  assert.equal(loginEnabledState("pending"), null, "noch kein Login: keine Aktion");
  // anonymized und alles Unbekannte: statusFallback, keine Aktion (fail-closed) —
  // ausdrücklich auch die früher geratenen Aliasse.
  for (const wert of ["anonymized", "enabled", "active", "disabled", "inactive", "strange", "constructor", "__proto__", "toString"]) {
    const [, label, roh] = loginStatusMeta(wert);
    assert.equal(label, "Unbekannter Status", `${wert} wird zugeordnet`);
    assert.equal(roh, wert, "der Rohwert steht nur im title");
    assert.equal(loginEnabledState(wert), null, `${wert}: Login-Aktion angeboten`);
    assert.equal(loginStatusKnown(wert), false);
  }
  assert.deepEqual(loginStatusMeta(null), ["badge-gray", "—", null]);
  assert.equal(loginStatusKnown("pending"), true);
  assert.equal(deactivationReasonLabel("contract_ended"), "Vertrag beendet");
  assert.equal(deactivationReasonLabel("x"), "Unbekannter Grund");
  assert.equal(attributionSourceLabel("referral_link"), "Empfehlungslink");
  assert.equal(attributionSourceLabel("admin_assignment"), "Zuordnung durch Admin");
  assert.deepEqual(evidenceStatusMeta(null), ["badge-yellow", "Nachweis fehlt"]);
  assert.equal(evidenceStatusMeta("unclear")[1], "Ungeklärt");
  assert.equal(evidenceStatusMeta("weird")[1], "Unbekannter Status");
  assert.equal(evidenceTypeLabel("handover_receipt"), "Übergabebeleg");
  assert.equal(evidenceSourceLabel("carrier_tracking"), "Sendungsverfolgung");
});

test("15b — Login-Aktion: Konfliktcodes des Servers mit eigenem Text", () => {
  assert.match(loginActionErrorText(409, { code: "SALES_PARTNER_NOT_APPROVED", error: "x" }), /erst nach der Freigabe/);
  assert.match(loginActionErrorText(409, { code: "ACCOUNT_ANONYMIZED", error: "x" }), /anonymisiert/);
  assert.equal(loginActionErrorText(409, { code: "ANDERS", error: "Serverhinweis" }), "Serverhinweis");
  assert.match(loginActionErrorText(500, { code: "ACCOUNT_ANONYMIZED" }), /nicht ausgeführt/, "Codes nur bei 409");
  for (const meta of [loginStatusMeta("approved"), evidenceStatusMeta("unclear")]) {
    assert.ok(Array.isArray(meta) && meta.length >= 2);
  }
  // Auch die übrigen Zuordnungen lesen nur eigene Schlüssel.
  assert.equal(evidenceStatusMeta("constructor")[1], "Unbekannter Status");
});

test("16 — Filter: nur bekannte Statuswerte, Suche getrimmt", () => {
  assert.deepEqual(toSalesPartnerApiFilters({ status: "pending", q: "  acme " }), { status: "pending", q: "acme" });
  assert.deepEqual(toSalesPartnerApiFilters({ status: "anonymized", q: "" }), {});
});

test("17 — Liste und Detail werden defensiv gelesen", () => {
  const rows = selectPartnerRows({ partners: [{ id: 5, name: "Petra", companyName: "Vertrieb Süd", status: "active",
    customersCount: 4, packagesLastMonth: 120, teamLevel1Count: 2, teamLevel2Count: 1, ownRatePercent: "27.50" }, null] });
  assert.equal(rows.length, 1);
  assert.equal(partnerDisplayName(rows[0]), "Vertrieb Süd");
  const d = normalizeAdminPartnerDetail({ partner: { id: 5, name: "Petra", sponsor: { id: 2, name: "Sam" } },
    levelRules: { mode: "custom", current: { id: 9, validFrom: "2026-10-01", customerLevels: [{ level: 1, threshold: 5, bonusPercent: "2.50" }] } } });
  assert.deepEqual(d.partner.sponsor, { id: 2, name: "Sam" });
  assert.equal(d.levelRules.mode, "custom");
  assert.equal(d.levelRules.current.customerLevels[0].threshold, 5);
  assert.deepEqual(d.team, { level1: [], level2: [] });
  assert.equal(normalizeAdminPartnerDetail(null).rates.current, null);
  assert.equal(d.startDefaults, null, "ohne Startwerte keine Vorbelegung");
  assert.equal(normalizeAdminPartnerDetail({ partner: { id: 5 }, startDefaults: START }).startDefaults.basePercent, "10.00");
});

test("17b — akzeptierte Vereinbarung: nur ein Dokumentpfad auf diese API wird verlinkt", () => {
  const mit = normalizeAdminPartnerDetail({ partner: { id: 5, agreementVersion: "1.0",
    agreementDocumentPath: "/api/legal/sales_partner_agreement/1.0" } });
  assert.equal(mit.partner.agreementDocumentPath, "/api/legal/sales_partner_agreement/1.0");
  for (const fremd of ["https://example.com/x.pdf", "//example.com/x.pdf", "javascript:alert(1)", "", null, 7]) {
    const d = normalizeAdminPartnerDetail({ partner: { id: 5, agreementVersion: "1.0", agreementDocumentPath: fremd } });
    assert.equal(d.partner.agreementDocumentPath, null, `${JSON.stringify(fremd)} durchgelassen`);
  }
  assert.equal(normalizeAdminPartnerDetail({ partner: { id: 5 } }).partner.agreementDocumentPath, null);
});

test("18 — Rücknahme nur für Provisionsbuchungen mit offener Entscheidung", () => {
  const c = normalizeAdminCommissions({ month: "2026-10", entries: [
    { id: 1, decisionId: 11, type: "accrual", amountCents: 100 },
    { id: 2, decisionId: 12, type: "accrual", amountCents: 100 },
    { id: 3, decisionId: 12, type: "reversal", amountCents: -100 },
    { id: 4, decisionId: null, type: "adjustment", amountCents: 50 },
  ] });
  const zurueck = reversedDecisionIds(c.entries);
  assert.equal(canReverseEntry(c.entries[0], zurueck), true);
  assert.equal(canReverseEntry(c.entries[1], zurueck), false, "bereits zurückgenommen");
  assert.equal(canReverseEntry(c.entries[3], zurueck), false, "Korrekturen haben keine Entscheidung");
});

test("18b — Provisionen: Stufen, Korrektur und Rechenbasis nur auf Aussage des Servers", () => {
  const stages = { waitingPaymentCents: 1000, readyCents: 2000, settledCents: 3000, paidOutCents: 3000 };
  const c = normalizeAdminCommissions({ month: "2027-01",
    totals: { accruedCents: 9000, payableCents: 8000, byLevel: { 0: 10000, 1: 0, 2: 0 }, adjustmentCents: -1000, stages },
    entries: [{ id: 1, level: 1, type: "accrual", state: "settled", basisKind: "after_own" }, { id: 2, level: 0, type: "accrual", state: "x", basisKind: "x" }] });
  assert.deepEqual(c.totals.stages, { waitingPayment: 1000, ready: 2000, settled: 3000, paidOut: 3000 });
  assert.equal(c.totals.adjustmentCents, -1000);
  assert.deepEqual([c.entries[0].state, c.entries[0].basisKind], ["settled", "after_own"]);
  assert.deepEqual([c.entries[1].state, c.entries[1].basisKind], [null, null], "Unbekanntes wird nicht geraten");
  // Eine Antwort ohne die Felder: keine Stufen, keine erfundene Null.
  const alt = normalizeAdminCommissions({ month: "2026-10", totals: { accruedCents: 9000, payableCents: 8000 }, entries: [{ id: 1 }] });
  assert.deepEqual([alt.totals.stages, alt.totals.adjustmentCents, alt.totals.byLevel[0], alt.entries[0].state], [null, null, null, null]);
});

test("19 — Queue und Zuordnung", () => {
  assert.equal(normalizeQueueItem({ provider: "transglobal" }), null, "ohne Sendung keine Zeile");
  const q = normalizeQueueItem({ shipmentId: 77, trackingReferences: ["1Z1", "", 5], evidenceStatus: null });
  assert.deepEqual(q.trackingReferences, ["1Z1"]);
  assert.equal(q.evidenceStatus, null);
  const a = normalizeAttribution({ current: { partnerId: 5, partnerName: "Petra", validFrom: "2026-10-01", source: "referral_link" }, history: [{}] });
  assert.equal(a.current.partnerName, "Petra");
  assert.equal(a.history.length, 1);
  assert.equal(normalizeAttribution(null).current, null);
});

test("20 — Fehlertexte: Servertext nur bei Eingabe-/Konfliktfehlern", () => {
  assert.equal(adminActionErrorText(409, { error: "Partner ist bereits aktiv.", code: "X" }), "Partner ist bereits aktiv.");
  assert.match(adminActionErrorText(404, { error: "intern" }), /nicht gefunden/);
  assert.match(adminActionErrorText(500, { error: "TypeError" }), /nicht ausgeführt/);
  assert.match(adminActionErrorText(400, {}), /nicht ausgeführt/);
});

/* ══════════ Pre-Live: Testkennzeichnung und Rückdatierung ═══════════════ */

test("21 — zurückliegende Daten nur mit allowPast === true (Sätze, Regeln, Obergrenze, Zuordnung)", () => {
  const frueh = "2026-03-01";
  const rates = { validFrom: frueh, basePercent: "10", level1Percent: "5", level2Percent: "2,5" };
  assert.equal(buildRatesBody(rates, { today: TODAY }).errors.validFrom, INPUT_TEXTS.dateNotBeforeToday);
  assert.equal(buildRatesBody(rates, { today: TODAY, allowPast: "true" }).errors.validFrom, INPUT_TEXTS.dateNotBeforeToday,
    "kein truthy-String");
  assert.deepEqual(buildRatesBody(rates, { today: TODAY, allowPast: true }).body,
    { validFrom: frueh, basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50" });
  assert.equal(buildGlobalLevelRulesBody(gefuellteRegeln({ validFrom: frueh }), { today: TODAY }).ok, false);
  assert.equal(buildGlobalLevelRulesBody(gefuellteRegeln({ validFrom: frueh }), { today: TODAY, allowPast: true }).ok, true);
  assert.equal(buildPartnerLevelRulesBody({ mode: "inherit", validFrom: frueh }, { today: TODAY }).ok, false);
  assert.deepEqual(buildPartnerLevelRulesBody({ mode: "inherit", validFrom: frueh }, { today: TODAY, allowPast: true }).body,
    { mode: "inherit", validFrom: frueh });
  assert.equal(buildCapBody({ validFrom: frueh }, { today: TODAY, partnerUserId: 5 }).ok, false);
  assert.deepEqual(buildCapBody({ validFrom: frueh }, { today: TODAY, partnerUserId: 5, allowPast: true }).body,
    { validFrom: frueh, maxOwnRatePercent: null, maxTotalRatePercent: null, partnerUserId: 5 });
  const zuordnung = { partnerUserId: "41", effectiveDate: frueh, reason: "Testkette" };
  assert.equal(buildAttributionBody(zuordnung, { today: TODAY }).errors.effectiveDate, INPUT_TEXTS.dateNotBeforeToday);
  assert.deepEqual(buildAttributionBody(zuordnung, { today: TODAY, allowPast: true }).body,
    { partnerUserId: 41, effectiveDate: frueh, reason: "Testkette" });
  // Auch mit Freigabe bleibt ein ungültiges Datum ungültig.
  assert.equal(buildRatesBody({ ...rates, validFrom: "2026-02-30" }, { today: TODAY, allowPast: true }).errors.validFrom, INPUT_TEXTS.dateInvalid);
});

test("22 — Freigabe, Deaktivieren, Reaktivieren: effectiveDate nur mit Serverfreigabe und nur mit Wert", () => {
  const form = { basePercent: "10", effectiveDate: "2026-03-01" };
  assert.deepEqual(buildApproveBody(form).body, { basePercent: "10.00" }, "ohne Freigabe nie ein Datum");
  assert.deepEqual(buildApproveBody(form, { allowEffectiveDate: "true" }).body, { basePercent: "10.00" });
  assert.deepEqual(buildApproveBody(form, { allowEffectiveDate: true }).body, { basePercent: "10.00", effectiveDate: "2026-03-01" });
  assert.deepEqual(buildApproveBody({ basePercent: "10", effectiveDate: "" }, { allowEffectiveDate: true }).body,
    { basePercent: "10.00" }, "leer heißt Serverstandard heute");
  assert.equal(buildApproveBody({ basePercent: "10", effectiveDate: "01.03.2026" }, { allowEffectiveDate: true }).errors.effectiveDate,
    INPUT_TEXTS.dateInvalid);
  assert.deepEqual(buildDeactivateBody({ reason: "other", effectiveDate: "2026-04-01" }).body, { reason: "other" });
  assert.deepEqual(buildDeactivateBody({ reason: "other", effectiveDate: "2026-04-01" }, { allowEffectiveDate: true }).body,
    { reason: "other", effectiveDate: "2026-04-01" });
  assert.deepEqual(buildReactivateBody({ effectiveDate: "2026-05-01" }).body, {});
  assert.deepEqual(buildReactivateBody({ effectiveDate: "2026-05-01" }, { allowEffectiveDate: true }).body, { effectiveDate: "2026-05-01" });
  assert.deepEqual(buildReactivateBody({}, { allowEffectiveDate: true }).body, {});
  assert.equal(buildReactivateBody({ effectiveDate: "x" }, { allowEffectiveDate: true }).ok, false);
});

test("23 — Testkennzeichnung und Freigaben des Servers nur bei exakt true", () => {
  const [test, echt, string] = selectPartnerRows({ partners: [
    { id: 41, name: "Pia", preliveTest: true }, { id: 6, name: "Sam" }, { id: 7, name: "Tim", preliveTest: "true" },
  ] });
  assert.equal(test.preliveTest, true);
  assert.equal(echt.preliveTest, false);
  assert.equal(string.preliveTest, false, "kein truthy-String");
  const d = normalizeAdminPartnerDetail({ partner: { id: 41, preliveTest: true }, datesBeforeTodayAllowed: true });
  assert.equal(d.partner.preliveTest, true);
  assert.equal(d.datesBeforeTodayAllowed, true);
  assert.equal(normalizeAdminPartnerDetail({ partner: { id: 41 }, datesBeforeTodayAllowed: 1 }).datesBeforeTodayAllowed, false);
  assert.equal(normalizeLevelRulesResponse({ current: null, history: [], backdatingAllowed: true }).backdatingAllowed, true);
  assert.equal(normalizeLevelRulesResponse({ backdatingAllowed: "yes" }).backdatingAllowed, false);
  assert.equal(normalizeCapsResponse({ current: null, history: [], backdatingAllowed: true }).backdatingAllowed, true);
});

test("24 — Zuordnung: PRELIVE_TEST_MISMATCH mit festem Satz", () => {
  assert.equal(attributionErrorText(409, { code: "PRELIVE_TEST_MISMATCH", error: "mismatch" }), ATTRIBUTION_TEXTS.testMismatch);
  assert.match(ATTRIBUTION_TEXTS.testMismatch, /Es wurde nichts geändert\.$/);
  assert.equal(attributionErrorText(409, { code: "PARTNER_NOT_ACTIVE", error: "Nur aktive Vertriebspartner können zugeordnet werden." }),
    "Nur aktive Vertriebspartner können zugeordnet werden.");
  assert.match(attributionErrorText(500, { code: "PRELIVE_TEST_MISMATCH" }), /nicht ausgeführt/, "Code nur bei 409");
});

test("Paritätsaudit BA1/BA7/BA9 — Statusverlauf mit Notiz und Gründen, Feldfehler am Feld, keine Ablehnungsbegründung", async () => {
  const { statusEventReasonLabel, deactivationFieldError, normalizeAdminPartnerDetail } = await import("./adminSalesPartnerView.mjs");
  const { readFileSync } = await import("node:fs");
  // BA7: Freigabe und Reaktivierung haben ein Label; unbekannt wird nicht geraten.
  assert.equal(statusEventReasonLabel("approved"), "Freigabe");
  assert.equal(statusEventReasonLabel("reactivated"), "Reaktivierung");
  assert.equal(statusEventReasonLabel("contract_ended"), "Vertrag beendet");
  assert.equal(statusEventReasonLabel("neu"), "Unbekannter Grund");
  assert.equal(statusEventReasonLabel(""), "—");
  // BA1: Feldfehler der Deaktivierung.
  assert.deepEqual(deactivationFieldError(400, { code: "DEACTIVATION_NOTE_INVALID", field: "note" }),
    { feld: "note", text: "Die Notiz darf höchstens 1000 Zeichen lang sein." });
  assert.equal(deactivationFieldError(400, { code: "DEACTIVATION_REASON_INVALID" }).feld, "reason");
  assert.equal(deactivationFieldError(409, { code: "DEACTIVATION_NOTE_INVALID" }), null);
  assert.equal(deactivationFieldError(400, { code: "ANDERS" }), null);
  // BA1: die Notiz kommt durch die Normalisierung.
  {
    const d = normalizeAdminPartnerDetail({ partner: { id: 5 }, statusHistory: [
      { status: "inactive", effectiveDate: "2026-10-01", reason: "suspended", note: "Rückfrage Vertrag", createdAt: "2026-10-01T09:00:00Z" },
    ] });
    assert.equal(d.statusHistory[0].note, "Rückfrage Vertrag");
  }
  const karte = readFileSync(new URL("../components/admin/SalesPartnerStatusCard.jsx", import.meta.url), "utf8")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(karte, /\{s\.reason && <span className="adm-sp-sub">\{statusEventReasonLabel\(s\.reason\)\}<\/span>\}/);
  assert.match(karte, /\{s\.note && <span className="adm-sp-sub adm-sp-history-note">Interne Notiz: \{s\.note\}<\/span>\}/);
  assert.match(karte, /const feldfehler = kind === "deactivate" \? deactivationFieldError\(r\.status, body\) : null;/);
  // BA9: kein Begründungsfeld mehr beim Ablehnen.
  assert.doesNotMatch(karte, /adm-sp-reject-reason/);
  assert.match(karte, /gebaut = buildRejectBody\(\);/);
});

test("Paritätsaudit BA3 — abgelöste Entscheidungen: keine Rücknahme; Rückmeldung aus `reversed`", async () => {
  const { normalizeAdminCommissions, canReverseEntry: darf, reverseOutcomeMessage, reversedDecisionIds } = await import("./adminSalesPartnerView.mjs");
  const roh = { month: "2026-10", totals: { accruedCents: 0, payableCents: 0 }, entries: [
    { id: 1, decisionId: 11, type: "accrual", amountCents: 500, decision: { dispatchDate: "2026-10-02", superseded: true } },
    { id: 2, decisionId: 12, type: "accrual", amountCents: 500, decision: { dispatchDate: "2026-10-03", superseded: false } },
  ] };
  const c = normalizeAdminCommissions(roh);
  assert.equal(c.entries[0].decision.superseded, true);
  assert.equal(c.entries[1].decision.superseded, false);
  const zurueck = reversedDecisionIds(c.entries);
  assert.equal(darf(c.entries[0], zurueck), false, "abgelöst: der Server antwortet 409 DECISION_SUPERSEDED");
  assert.equal(darf(c.entries[1], zurueck), true);
  // Rückmeldung: 0 zurückgenommene Buchungen sind ein Hinweis, kein Erfolg.
  assert.deepEqual(reverseOutcomeMessage({ ok: true, reversed: 0, reprocess: false }),
    { type: "info", text: "Es gab keine offene Buchung mehr zurückzunehmen. Es wurde nichts geändert." });
  assert.deepEqual(reverseOutcomeMessage({ ok: true, reversed: 0, reprocess: true }),
    { type: "info", text: "Es gab keine offene Buchung mehr zurückzunehmen. Die Entscheidung ist abgelöst; die Sendung wird neu berechnet." });
  assert.deepEqual(reverseOutcomeMessage({ ok: true, reversed: 2, reprocess: false }),
    { type: "success", text: "Die Entscheidung wurde zurückgenommen (2 Buchungen storniert)." });
  assert.equal(reverseOutcomeMessage({ ok: true, reversed: 1 }).text, "Die Entscheidung wurde zurückgenommen (1 Buchung storniert).");
  assert.equal(reverseOutcomeMessage(null).type, "success");
  const { readFileSync } = await import("node:fs");
  const karte = readFileSync(new URL("../components/admin/SalesPartnerCommissionsCard.jsx", import.meta.url), "utf8");
  assert.match(karte, /setMessage\(reverseOutcomeMessage\(d\)\);/);
  assert.match(karte, /message\.type === "info" \? "alert-info"/);
});

test("Paritätsaudit BA4 — Monatsbewertungen: abgelöste Version erkennbar, ausgeschlossene Sendungen sichtbar", async () => {
  const { normalizeAdminPartnerDetail } = await import("./adminSalesPartnerView.mjs");
  const { assessmentSummary, showExcludedPackagesColumn } = await import("./adminPartnerDetailView.mjs");
  const d = normalizeAdminPartnerDetail({ partner: { id: 5 }, assessments: [
    { month: "2026-10", measuredMonth: "2026-09", customerLevel: 1, packageLevel: 2, version: 2, excludedInvalidPackageCount: 3, superseded: false },
    { month: "2026-10", measuredMonth: "2026-09", customerLevel: 0, packageLevel: 0, version: 1, excludedInvalidPackageCount: 0, superseded: true },
  ] });
  assert.equal(d.assessments[0].excludedInvalidPackageCount, 3);
  assert.equal(d.assessments[1].superseded, true);
  assert.equal(showExcludedPackagesColumn(d.assessments), true);
  assert.equal(showExcludedPackagesColumn([{ excludedInvalidPackageCount: 0 }, {}]), false, "keine Spalte voller Nullen");
  // Die Zusammenfassung nennt die gültige Version, auch wenn eine abgelöste vorn stünde.
  assert.match(assessmentSummary([d.assessments[1], d.assessments[0]]), /Kunden-Level 1 · Paket-Level 2/);
  const { readFileSync } = await import("node:fs");
  const seite = readFileSync(new URL("../pages/admin/AdminSalesPartnerDetailPage.jsx", import.meta.url), "utf8");
  assert.match(seite, /const mitAusgeschlossenen = showExcludedPackagesColumn\(detail\.assessments\);/);
  assert.match(seite, /\{a\.superseded && <> <span className="badge badge-gray">abgelöst<\/span><\/>\}/);
});
