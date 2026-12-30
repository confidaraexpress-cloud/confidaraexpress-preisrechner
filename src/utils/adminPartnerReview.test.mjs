// Admin · Partnerdetail „Zu klären“ (utils/adminPartnerReview.mjs): verständliche Gründe, nichts verschwindet, keine
// korrigierende Aktion in der Karte.
//
// Run: node --test src/utils/adminPartnerReview.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  REVIEW_TEXTS, appendReview, contractEndView, normalizeReview, reviewAttention, reviewGroups, reviewPartial, reviewSummary,
} from "./adminPartnerReview.mjs";
import { formatCents } from "./salesPartnerView.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(path.join(here, "..", rel), "utf8");
const euro = (cents) => formatCents(cents);
const fall = (x) => ({ shipmentId: 9001, decisionId: 77, dispatchDate: "2026-10-02", sourcePartnerId: 6, commissionCents: 1125,
  adjustmentCents: 0, occurredAt: "2026-10-05T10:00:00.000Z", ...x });
const gruppen = (...faelle) => reviewGroups(normalizeReview({ items: faelle.map(fall) }).items);
const eine = (x) => { const [g] = gruppen(x); return { title: g.title, text: g.text, ...g.rows[0] }; };

test("1 — jeder Grund des Servers wird erklärt: Sachverhalt, Handgriff und die Angabe zur Sendung, kein Rohwert", () => {
  const cap = eine({ reason: "cap_exceeded", commissionCents: 0, cap: { scope: "global", totalRatePercent: "32.50", maxTotalRatePercent: "30.00" } });
  assert.equal(cap.title, "Obergrenze überschritten");
  assert.equal(cap.detail, "32,50\u00a0% statt höchstens 30,00\u00a0% (globale Obergrenze)");
  assert.match(eine({ reason: "cap_exceeded", cap: { scope: "partner", totalRatePercent: "32.50", maxTotalRatePercent: "30.00" } }).detail, /individuelle Obergrenze/);
  assert.equal(eine({ reason: "cap_exceeded" }).detail, null, "ohne Angabe wird nichts geraten");

  const storno = eine({ reason: "cancellation_accepted" });
  assert.deepEqual([storno.title, storno.detail], ["Sendung storniert, Provision noch gebucht", `Gebucht: ${euro(1125)}`]);
  assert.equal(storno.meta, "Versandtag 02.10.2026, festgestellt am 05.10.2026");

  assert.equal(eine({ reason: "payment_withdrawn", creditNote: { id: 31, number: "GS-2026-0031", payoutStatus: "paid" } }).detail,
    `${euro(1125)} auf Gutschrift GS-2026-0031, bereits als ausgezahlt vermerkt`);
  assert.doesNotMatch(eine({ reason: "payment_withdrawn", creditNote: { number: "GS-1", payoutStatus: "open" } }).detail, /ausgezahlt/);
  assert.equal(eine({ reason: "supplementary_invoice", invoice: { id: 5, number: "RE-2026-0100", netCents: 2500 } }).detail,
    `Zusatzrechnung RE-2026-0100 über ${euro(2500)} netto, gebuchte Provision ${euro(1125)}`);

  const abweichung = eine({ reason: "invoice_amount_differs", invoice: { id: 6, number: "RE-2026-0101", netCents: 8000 }, shipmentNetCents: 10000 });
  assert.equal(abweichung.title, "Rechnung weicht vom Sendungsbetrag ab");
  assert.equal(abweichung.detail, `Rechnung RE-2026-0101 über ${euro(8000)} netto, Sendung ${euro(10000)} netto, gebuchte Provision ${euro(1125)}`);
  assert.doesNotMatch(eine({ reason: "invoice_amount_differs" }).detail, /undefined|null|NaN|netto/, "fehlende Beträge werden nicht geraten");

  const titel = new Set();
  for (const grund of ["partner_rules_invalid", "global_rules_missing", "global_rules_invalid", "partner_cap_invalid", "global_cap_invalid", "neuer_grund"]) {
    const v = eine({ reason: "deferred", decisionId: null, occurredAt: null, deferralReason: grund });
    titel.add(v.title);
    assert.doesNotMatch(`${v.title} ${v.text}`, /_|undefined|null/, grund);
    assert.equal(v.meta, "Versandtag 02.10.2026");
  }
  assert.equal(titel.size, 6, "jeder Zurückstellungsgrund hat seine eigene Aussage");
  // Ein unbekannter Grund bleibt ein Fall.
  const neu = eine({ reason: "etwas_neues" });
  assert.equal(neu.title, "Bitte prüfen");
  assert.doesNotMatch(neu.text, /etwas_neues/);
});

test("2 — Gruppen in Serverreihenfolge; eine gebuchte Korrektur steht am Fall und blendet ihn nicht aus", () => {
  const g = gruppen({ reason: "cancellation_accepted", shipmentId: 1 }, { reason: "deferred", shipmentId: 2, deferralReason: "global_rules_missing" },
    { reason: "cancellation_accepted", shipmentId: 3, adjustmentCents: -1125 });
  assert.deepEqual(g.map((x) => x.rows.map((r) => r.shipmentId)), [[1, 3], [2]]);
  assert.equal(g[0].rows[0].adjustment, null);
  assert.equal(g[0].rows[1].adjustment, `Korrektur zu dieser Sendung bereits gebucht: ${euro(-1125)}`);
});

test("3 — Zahl, Teilbestand und Folgeseite: nie stillschweigend abgeschnitten, nie doppelt", () => {
  const eins = normalizeReview({ items: [fall({ reason: "cancellation_accepted" })], total: 3 });
  assert.equal(reviewSummary(eins), "3 Fälle");
  assert.equal(reviewPartial(eins), "1 von 3 Fällen angezeigt");
  const alle = appendReview(eins, normalizeReview({ total: 3, items: [fall({ reason: "cancellation_accepted" }),
    fall({ reason: "supplementary_invoice", invoice: { id: 1 } }), fall({ reason: "supplementary_invoice", invoice: { id: 2 } })] }));
  assert.equal(alle.items.length, 3, "zwei Zusatzrechnungen derselben Sendung sind zwei Fälle, der bekannte Fall kommt nicht doppelt");
  assert.equal(reviewPartial(alle), null);
  assert.equal(new Set(reviewGroups(alle.items).flatMap((g) => g.rows).map((r) => r.key)).size, 3);

  const leer = normalizeReview({ items: [], total: 0, contractEnd: null });
  assert.deepEqual([reviewSummary(leer), reviewAttention(leer)], [REVIEW_TEXTS.none, false]);
  assert.equal(reviewSummary(normalizeReview({ items: [fall({ reason: "deferred" })] })), "1 Fall");
  assert.deepEqual(normalizeReview(null), { items: [], total: 0, contractEnd: null });
});

test("4 — Vertragsende: offene Beträge werden genannt, Nullen und Erledigtes nicht", () => {
  const ende = (x) => normalizeReview({ items: [], total: 0, contractEnd: { endedOn: "2026-11-30", deactivationReason: "contract_ended",
    hasOpenItems: true, waitingPaymentCents: 1000, readyCents: 0, settledCents: 3000, openCents: 4000, undecidedShipments: 2, ...x } });
  const v = contractEndView(ende().contractEnd);
  assert.equal(v.title, "Partnerschaft beendet, Beträge noch offen");
  assert.match(v.text, /30\.11\.2026/);
  assert.deepEqual(v.rows.map((r) => [r.label, r.value]), [["Wartet auf Kundenzahlung", euro(1000)],
    ["Abgerechnet, noch nicht ausgezahlt", euro(3000)], ["Sendungen ohne Provisionsentscheidung", "2"]]);
  assert.equal(reviewAttention(ende()), true);
  assert.equal(contractEndView(ende({ hasOpenItems: false }).contractEnd), null);
  assert.equal(contractEndView(ende({ deactivationReason: "suspended", endedOn: null }).contractEnd).title, "Partner nicht aktiv, Beträge noch offen");
  assert.equal(contractEndView(null), null);
});

test("5 — die Karte liest nur: Sprung zur Sendung, keine Buchung und keine Rücknahme", () => {
  const karte = read("components/admin/SalesPartnerReviewCard.jsx");
  assert.match(karte, /to=\{`\/admin\/shipments\/\$\{encodeURIComponent\([\w.]+shipmentId\)\}`\} state=\{from\}/, "Sprung zur Sendung mit Rückweg");
  assert.doesNotMatch(karte, /create\w*Adjustment|reverse\w*Decision|jsonPost|method:|ConfirmDialog/);
  const api = read("api/adminApi.js");
  const aufruf = api.slice(api.indexOf("export function getAdminSalesPartnerReview"));
  assert.match(aufruf.slice(0, aufruf.indexOf("\n}")), /\/review\$\{buildQuery\(/);
  assert.doesNotMatch(aufruf.slice(0, aufruf.indexOf("\n}")), /method/);
});
