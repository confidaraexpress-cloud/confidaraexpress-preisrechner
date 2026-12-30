// Filter, Suche und Seite der Adminlisten in der Adresse; Ziele der Übersicht zeigen genau die gezählten Fälle.
//
// Run: node --test src/utils/adminListenAdresse.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN_LISTEN, adresseDerListe, leererFilter, listeAusAdresse, listenZiel } from "./adminListenAdresse.mjs";
import { SUCH_PARAMETER, merkeSuchwort } from "./suchSpeicher.mjs";
import { ADMIN_COUNTS } from "./adminTodo.mjs";
import { OPERATIONS_DIAGNOSTICS, OPERATIONS_QUEUES } from "./adminOperations.mjs";
import { STUCK_CLAIMS_SECTION_ID } from "./stuckClaims.mjs";
import { toInvoiceApiFilters } from "./adminInvoiceView.mjs";
import { toSupportApiFilters } from "./adminSupportView.mjs";
import { toCancellationApiFilters } from "./adminCancellations.mjs";
import { toReconciliationApiFilters } from "./adminReconciliation.mjs";

const kennung = (wort) => `${SUCH_PARAMETER}=${merkeSuchwort(wort)}`;

test("1 — gültige Werte kommen an, unbekannte gelten als „kein Filter“ und erreichen nie den Server", () => {
  assert.deepEqual(listeAusAdresse("rechnungen", "?status=unpaid&overdue=true&kunde=12&seite=3"),
    { filter: { status: "unpaid", overdue: true, user_id: "12" }, seite: 3 });
  assert.deepEqual(listeAusAdresse("rechnungen", "?status=erfunden&overdue=1&kunde=12x&seite=0"),
    { filter: { status: "", overdue: false, user_id: "" }, seite: 1 });
  assert.deepEqual(listeAusAdresse("support", `?status=needs_action&kategorie=invoice&${kennung(" Label ")}&userId=7`).filter,
    { status: "needs_action", category: "invoice", q: "Label", userId: "7" });
  assert.equal(listeAusAdresse("support", `?${kennung("x".repeat(300))}`).filter.q.length, 100, "Suchbegriff ungekürzt");
  for (const s of ["?q=Muster", "?s=Muster", "?s=0011223344556677"]) {
    assert.equal(listeAusAdresse("support", s).filter.q, "", `${s}: ein Suchtext aus der Adresse gilt nicht`);
  }
  assert.deepEqual(listeAusAdresse("kunden", `?status=pending&rahmen=exhausted&konto=kunden&${kennung("Muster")}`).filter,
    { status: "pending", frame: "exhausted", konto: "kunden", query: "Muster" });
  assert.equal(listeAusAdresse("kunden", "?konto=admin").filter.konto, "all");
  assert.deepEqual(listeAusAdresse("sendungen", "?von=2026-11-01&bis=2026-13-01&verfolgung=yes").filter,
    { status: "", carrier: "", created_from: "2026-11-01", created_to: "", has_tracking: "yes", user_id: "" });
  assert.equal(listeAusAdresse("antraege", "").filter.status, "pending", "Standard der Antragsliste");
  assert.deepEqual(listeAusAdresse("klaerung", undefined), { filter: { overdue: false, provider: "" }, seite: 1 });
  assert.deepEqual(listeAusAdresse("unbekannt", "?status=x"), { filter: {}, seite: 1 });
});

test("2 — Schreiben: Standardwerte fehlen in der Adresse, ein neuer Filter beginnt auf Seite 1, Fremdes bleibt", () => {
  assert.equal(adresseDerListe("rechnungen", "?seite=4", { status: "unpaid" }), "?status=unpaid");
  assert.equal(adresseDerListe("rechnungen", "?status=unpaid&overdue=true", { overdue: false }), "?status=unpaid");
  assert.equal(adresseDerListe("rechnungen", "?status=unpaid", {}, 3), "?status=unpaid&seite=3", "Blättern behält den Filter");
  assert.equal(adresseDerListe("rechnungen", "?status=unpaid&seite=3", {}, 1), "?status=unpaid");
  assert.equal(adresseDerListe("rechnungen", "", { status: "erfunden" }), "", "ein unbekannter Wert steht nie in der Adresse");
  assert.equal(adresseDerListe("antraege", "?status=all", { status: "pending" }), "");
  assert.equal(adresseDerListe("support", "?andere=1", { q: "Label fehlt" }), `?andere=1&${kennung("Label fehlt")}`);
  for (const [liste, { felder }] of Object.entries(ADMIN_LISTEN)) {
    const leer = leererFilter(liste);
    assert.deepEqual(Object.keys(leer), Object.keys(felder));
    assert.equal(adresseDerListe(liste, "?seite=9", leer), "", `${liste}: Zurücksetzen lässt etwas stehen`);
  }
});

test("3 — hin und zurück: jeder geschriebene Filter liest sich unverändert", () => {
  for (const [liste, filter] of [
    ["rechnungen", { status: "paid", overdue: true, user_id: "9" }],
    ["support", { status: "open", category: "invoice", q: "Müller & Söhne", userId: "" }],
    ["kunden", { status: "approved", frame: "all", konto: "kunden", query: "Müller & Söhne" }],
    ["stornos", { status: "open" }],
    ["klaerung", { overdue: true, provider: "transglobal" }],
    ["sendungen", { status: "booked", carrier: "ups", created_from: "2026-11-01", created_to: "2026-11-30", has_tracking: "no", user_id: "4" }],
  ]) {
    const ziel = listenZiel(liste, filter);
    assert.ok(ziel.startsWith(`${ADMIN_LISTEN[liste].pfad}?`), ziel);
    assert.deepEqual(listeAusAdresse(liste, ziel.slice(ziel.indexOf("?"))).filter, filter, ziel);
    assert.doesNotMatch(decodeURIComponent(ziel), /Müller|Söhne/, "der Suchtext steht in der Adresse");
  }
});

// Der Kern der Aufgabenkarten: Die Zahl auf der Karte und die geöffnete Liste fragen denselben Filter ab.
const AN_DEN_SERVER = {
  rechnungen: (f) => toInvoiceApiFilters(f),
  support: (f) => { const { sort: _sort, ...rest } = toSupportApiFilters(f); return rest; },
  stornos: (f) => toCancellationApiFilters(f.status),
  klaerung: (f) => toReconciliationApiFilters(f.provider, f.overdue),
  kunden: (f) => ({ ...(f.status === "all" ? {} : { status: f.status }), ...(f.konto === "kunden" ? { role: "customer" } : {}) }),
};
const listeZu = (pfad) => Object.keys(ADMIN_LISTEN).find((k) => ADMIN_LISTEN[k].pfad === pfad);

// Zahlen mit eigenem Endpunkt: welche Fälle der Server zählt. GET /admin/customers zählt die Konten mit role = 'customer'.
const ZAEHLT = { customers: { role: "customer" } };

test("4 — jede Aufgabe mit Liste öffnet genau die gezählten Fälle", () => {
  let geprueft = 0;
  for (const z of ADMIN_COUNTS) {
    const [pfad, suche = ""] = z.to.split("?");
    const liste = listeZu(pfad);
    if (!liste) { assert.match(pfad, /^\/admin\/partners/, `${z.key}: Ziel ohne bekannte Liste`); continue; }
    assert.deepEqual(AN_DEN_SERVER[liste](listeAusAdresse(liste, `?${suche}`).filter), ZAEHLT[z.key] || z.params, `${z.key}: ${z.to}`);
    geprueft += 1;
  }
  assert.equal(geprueft, 6);
  // Queues mit eigener Liste: überfällig trägt den Filter, der Rest die ungefilterte offene Liste.
  const queue = Object.fromEntries([...OPERATIONS_QUEUES, ...OPERATIONS_DIAGNOSTICS].map((q) => [q.key, q.listTo]));
  assert.equal(queue.booking_overdue, listenZiel("klaerung", { overdue: true }));
  assert.equal(queue.cancellations_open, listenZiel("stornos", { status: "open" }));
  assert.equal(queue.billing_mode_requests_pending, listenZiel("antraege", { status: "pending" }));
  assert.equal(queue.booking_without_open_attempt, `${ADMIN_LISTEN.klaerung.pfad}#${STUCK_CLAIMS_SECTION_ID}`,
    "die Diagnose zählt gesperrte Sendungen ohne offenen Versuch, nicht die offenen Buchungsversuche darüber");
  assert.equal(queue.invoice_mail_failed, null, "die Rechnungsliste kennt keinen Filter für gescheiterte Mails");
});
