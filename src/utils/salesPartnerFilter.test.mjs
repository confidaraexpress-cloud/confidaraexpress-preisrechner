import test from "node:test";
import assert from "node:assert/strict";
import {
  FILTER_SUCHE_MAX,
  aktiveFilter,
  filterCommissions,
  filterCreditNotes,
  filterCustomers,
  filterFelder,
  filterTeam,
  monatsWahl,
  partnerAnsichtSearch,
  partnerFilterWerte,
  trefferText,
} from "./salesPartnerFilter.mjs";
import { SUCH_PARAMETER, merkeSuchwort } from "./suchSpeicher.mjs";
import { normalizeCommissions, normalizeCustomers, normalizeTeam } from "./salesPartnerView.mjs";

const kunden = normalizeCustomers({ customers: [
  { ref: "1", companyName: "Acme GmbH", accountStatus: "active", previousMonth: { active: true } },
  { ref: "2", companyName: "Bäcker Öttl KG", accountStatus: "pending", previousMonth: { active: false } },
  { ref: "3", companyName: null, accountStatus: "active", previousMonth: { active: false } },
] });
const buchungen = normalizeCommissions({ entries: [
  { id: 1, reference: "CE-AB-1001", level: 0, state: "ready", customerName: "Acme GmbH" },
  { id: 2, reference: "CE-AB-1002", level: 1, state: "waiting_payment", teamMemberName: "Tom Team" },
  { id: 3, reference: "CE-AB-1003", level: null, type: "adjustment", state: "ready" },
] }).entries;
const kennung = (wort) => `${SUCH_PARAMETER}=${merkeSuchwort(wort)}`;
const ids = (l) => l.map((x) => x.ref ?? x.id ?? x.name);

test("1 — die Adresse trägt nur bekannte Filter mit gültigen Werten, je Ansicht die eigenen", () => {
  assert.deepEqual(partnerFilterWerte("customers", `?page=customers&${kennung(" Acme  GmbH ")}&status=active&level=ja`),
    { q: "Acme GmbH", status: "active", level: "ja" });
  assert.equal(partnerFilterWerte("customers", "?page=customers&q=Acme").q, "", "ein Suchtext aus der Adresse gilt nicht");
  for (const boese of ["status=evil", "status=__proto__", "status=constructor", "level=1", "q=Acme", "s=0011223344556677", "monat=2026-10", "next=https://evil.example"]) {
    assert.equal(partnerAnsichtSearch("customers", `?page=customers&${boese}`), "?page=customers", boese);
  }
  for (const monat of ["2026-13", "2026-1", "26-10", "2026-10-01", "<b>"]) {
    assert.equal(partnerAnsichtSearch("commissions", `?page=commissions&monat=${encodeURIComponent(monat)}`), "?page=commissions", monat);
  }
  assert.equal(partnerAnsichtSearch("commissions", "?monat=2026-09&page=commissions&ebene=0&status=ready"),
    "?page=commissions&monat=2026-09&status=ready&ebene=0", "feste Reihenfolge");
  assert.equal(partnerAnsichtSearch("overview", `?${kennung("x")}&status=active`), "", "die Übersicht hat keine Filter");
  assert.equal(partnerAnsichtSearch("account", `?page=account&${kennung("x")}`), "?page=account");
  assert.equal(partnerFilterWerte("customers", `?${kennung("x".repeat(500))}`).q.length, FILTER_SUCHE_MAX);
  assert.equal(partnerFilterWerte("customers", `?${kennung("a\u0000\nb")}`).q, "a b", "keine Steuerzeichen");
  for (const nichts of [null, undefined, 42, {}]) assert.deepEqual(partnerFilterWerte("customers", nichts), { q: "", status: "", level: "" });
});

test("2 — die bereinigte Form ist stabil: zweimal bereinigt ergibt dieselbe Adresse (kein Umleitungskreis)", () => {
  for (const s of [`?page=customers&${kennung("Bäcker & Co")}&status=pending`, `?page=team&${kennung("%")}&ebene=2`, `?page=commissions&${kennung("a+b")}`,
    "?page=credit-notes&status=offen&monat=2026-08"]) {
    const ansicht = new URLSearchParams(s).get("page");
    const einmal = partnerAnsichtSearch(ansicht, s);
    assert.equal(partnerAnsichtSearch(ansicht, einmal), einmal, s);
    assert.equal(new URLSearchParams(einmal).has(SUCH_PARAMETER), new URLSearchParams(s).has(SUCH_PARAMETER), `${s}: die Suche ging verloren`);
  }
});

test("3 — Kunden: Suche ohne Groß-/Kleinschreibung, Status und Kunden-Level", () => {
  const f = (w) => ids(filterCustomers(kunden, { q: "", status: "", level: "", ...w }));
  assert.deepEqual(f({}), ["1", "2", "3"]);
  assert.deepEqual(f({ q: "öttl" }), ["2"]);
  assert.deepEqual(f({ q: "ACME" }), ["1"]);
  assert.deepEqual(f({ status: "active" }), ["1", "3"]);
  assert.deepEqual(f({ level: "ja" }), ["1"]);
  assert.deepEqual(f({ level: "nein", status: "active" }), ["3"]);
  assert.deepEqual(f({ q: "gibt es nicht" }), []);
});

test("4 — Provisionen: Vorgang, Kunde oder Partner, Stufe, Herkunft samt Korrekturen", () => {
  const f = (w) => ids(filterCommissions(buchungen, { q: "", status: "", ebene: "", ...w }));
  assert.deepEqual(f({}), [1, 2, 3]);
  assert.deepEqual(f({ q: "ab-1002" }), [2]);
  assert.deepEqual(f({ q: "tom" }), [2]);
  assert.deepEqual(f({ status: "ready" }), [1, 3]);
  assert.deepEqual(f({ ebene: "0" }), [1]);
  assert.deepEqual(f({ ebene: "korrektur" }), [3]);
  // Ohne Stufen des Servers gibt es den Statusfilter nicht — ein alter Wert in der Adresse blendet dann nichts aus.
  const alt = normalizeCommissions({ entries: [{ id: 9, level: 0, payable: true }] }).entries;
  assert.equal(filterFelder("commissions", { entries: alt }).some((x) => x.key === "status"), false);
  assert.deepEqual(ids(filterCommissions(alt, { q: "", status: "ready", ebene: "" })), [9]);
});

test("5 — Team: Ebene, Status und Name wirken auf beide Listen", () => {
  const m = (name, status = "active") => ({ name, status, relevant: status === "active" });
  const team = normalizeTeam({ level1: [m("Tom Team"), m("Ina Ruhig", "inactive")], level2: [m("Tim Zwei")] });
  const f = (w) => { const t = filterTeam(team, { q: "", status: "", ebene: "", ...w }); return [ids(t.level1), ids(t.level2)].map((l) => l.length); };
  assert.deepEqual(f({}), [2, 1]);
  assert.deepEqual(f({ q: "t" }), [1, 1], "Tom Team und Tim Zwei, nicht Ina Ruhig");
  assert.deepEqual(f({ ebene: "2" }), [0, 1]);
  assert.deepEqual(f({ status: "inactive" }), [1, 0]);
});

test("6 — Gutschriften: Auszahlung und Monat; ein Storno ist weder offen noch ausgezahlt", () => {
  const g = [
    { id: 1, number: "GS-2026-0001", kind: "regular", cancelled: false, payoutStatus: "paid", periodMonth: "2026-07" },
    { id: 2, number: "GS-2026-0002", kind: "regular", cancelled: false, payoutStatus: "open", periodMonth: "2026-08" },
    { id: 3, number: "GS-2026-0003", kind: "regular", cancelled: true, payoutStatus: "open", periodMonth: "2026-09" },
    { id: 4, number: "ST-2026-0001", kind: "cancellation", cancelled: false, payoutStatus: null, periodMonth: "2026-09" },
  ];
  const f = (w) => ids(filterCreditNotes(g, { q: "", status: "", monat: "", ...w }));
  assert.deepEqual(f({ status: "ausgezahlt" }), [1]);
  assert.deepEqual(f({ status: "offen" }), [2]);
  assert.deepEqual(f({ status: "storniert" }), [3, 4]);
  assert.deepEqual(f({ monat: "2026-09" }), [3, 4]);
  assert.deepEqual(f({ q: "0002" }), [2]);
  assert.deepEqual(filterFelder("credit-notes", { creditNotes: g }).find((x) => x.key === "monat").optionen.map((o) => o.value),
    ["2026-09", "2026-08", "2026-07"], "nur Monate, zu denen es Belege gibt, neueste zuerst");
});

test("7 — gesetzte Filter sind einzeln benannt und entfernbar; der Standardmonat ist keiner", () => {
  const felder = filterFelder("commissions", { entries: buchungen, monate: [{ value: "2026-10", label: "Oktober 2026" }, { value: "2026-09", label: "September 2026" }] });
  assert.deepEqual(aktiveFilter(felder, { monat: "2026-10", q: "", status: "", ebene: "" }, { monat: "2026-10" }), []);
  assert.deepEqual(aktiveFilter(felder, { monat: "2026-09", q: "Acme", status: "ready", ebene: "1" }, { monat: "2026-10" }), [
    { key: "monat", text: "Monat: September 2026" },
    { key: "q", text: "Suche: Acme" },
    { key: "status", text: "Status: Bereit zur Abrechnung" },
    { key: "ebene", text: "Herkunft: Team Ebene 1" },
  ]);
  assert.equal(trefferText(3, 14, ["Kunde", "Kunden"]), "3 von 14 Kunden");
  assert.equal(trefferText(0, 1, ["Kunde", "Kunden"]), "0 von 1 Kunde");
});

test("8 — Monatswahl: ein Monat nach dem Servermonat gilt nicht, ein älterer bleibt wählbar", () => {
  assert.deepEqual(monatsWahl("2026-10", "2026-09").monat, "2026-09");
  assert.equal(monatsWahl("2026-10", "2027-01").monat, "2026-10", "kein Monat in der Zukunft");
  assert.equal(monatsWahl("2026-10", "").monat, "2026-10");
  assert.equal(monatsWahl("2026-10", "").optionen.length, 12);
  const alt = monatsWahl("2026-10", "2024-03");
  assert.equal(alt.monat, "2024-03");
  assert.deepEqual(alt.optionen.at(-1), { value: "2024-03", label: "März 2024" });
  assert.deepEqual(monatsWahl(null, "2026-09"), { monat: "2026-09", optionen: [] }, "ohne Servermonat entscheidet der Server");
  assert.deepEqual(monatsWahl(null, ""), { monat: null, optionen: [] });
});
