// Tests für die Logik der Admin-Stornierungsanfragen (kanonische Normalisierung,
// Anzeige-Meta, Übergänge, getrennte Dirty-Erkennung, PATCH-Body-Vertrag).
// Läuft über Node's eingebauten Test-Runner:
//   node --test src/utils/adminCancellations.test.mjs   (bzw. `npm test`)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cancellationStatusMeta,
  CANCELLATION_STATUS_ORDER,
  CANCELLATION_OPEN_FILTER,
  CANCELLATION_STATUS_FILTER_OPTIONS,
  TERMINAL_CANCELLATION_STATUSES,
  isTerminalCancellationStatus,
  allowedCancellationTargets,
  cancellationStatusOptions,
  isCancellationStatusEditable,
  normalizeNote,
  isStatusDirty,
  isNoteDirty,
  normalizeCancellationRequest,
  isNoOpResponse,
  buildCancellationPatchBody,
  SETTABLE_CANCELLATION_STATUS,
  cancellationCustomerCell,
  cancellationShipmentCell,
  cancellationLabel,
  cancellationEmptyState,
  toCancellationApiFilters,
  readCancellationConflict,
  applyConflictState,
  CANCELLATION_DECISION_DIALOG,
  cancellationResolutionView,
  cancellationStandView,
  CANCELLATION_RESOLUTION_NOT_RECORDED,
} from "./adminCancellations.mjs";

// ── Status-Meta / Labels (verbindliche Bezeichnungen) ────────────────────────
test("Labels: pending/in_review/accepted/rejected exakt wie vorgegeben", () => {
  // Verbindliche Begriffe der Adminoberfläche. Zuvor wichen Badge-, Filter- und
  // Dialogtexte voneinander ab ("In Bearbeitung" vs. "Anfrage angenommen" …).
  assert.deepEqual(cancellationStatusMeta("pending"), ["badge-yellow", "Offen"]);
  assert.deepEqual(cancellationStatusMeta("in_review"), ["badge-blue", "In Prüfung"]);
  assert.deepEqual(cancellationStatusMeta("accepted"), ["badge-green", "Angenommen"]);
  assert.deepEqual(cancellationStatusMeta("rejected"), ["badge-red", "Abgelehnt"]);
});

test("die Statusbegriffe sind in Badge, Filter und Auswahl identisch", () => {
  const CANON = { pending: "Offen", in_review: "In Prüfung", accepted: "Angenommen", rejected: "Abgelehnt" };
  // Badge, Filteroption und Select-Option müssen für denselben Status denselben
  // Text zeigen — kein wechselndes Vokabular in der Oberfläche.
  for (const [value, label] of Object.entries(CANON)) {
    assert.equal(cancellationStatusMeta(value)[1], label, `Badge für ${value}`);
    const f = CANCELLATION_STATUS_FILTER_OPTIONS.find((o) => o.value === value);
    assert.ok(f && f.label === label, `Filteroption für ${value}`);
  }
  for (const o of cancellationStatusOptions("pending")) {
    assert.equal(o.label, CANON[o.value], `Select-Option für ${o.value}`);
  }
  // Die alten, uneinheitlichen Begriffe kommen nirgends mehr vor.
  const allLabels = [
    ...CANCELLATION_STATUS_ORDER.map((s) => cancellationStatusMeta(s)[1]),
    ...CANCELLATION_STATUS_FILTER_OPTIONS.map((o) => o.label),
    ...cancellationStatusOptions("pending").map((o) => o.label),
  ];
  for (const gone of ["In Bearbeitung", "Anfrage angenommen", "Anfrage abgelehnt"]) {
    assert.ok(!allLabels.includes(gone), `alter Begriff ${gone} ist noch da`);
  }
});

test("Status-Meta Fallback: unbekannt → „Unbekannter Status“; null → grau + Strich", () => {
  assert.deepEqual(cancellationStatusMeta("weird"), ["badge-gray", "Unbekannter Status", "weird"]);
  assert.deepEqual(cancellationStatusMeta(null), ["badge-gray", "—", null]);
});

// Package C (dokumentierte Ankeränderung): zusätzlich der Filterwert „open" direkt nach
// „Alle" — pending UND in_review, dieselbe Menge wie Übersicht und Operations-Queue.
test("Filteroptionen: Alle, „Offen oder in Prüfung“ + vier Status in stabiler Reihenfolge", () => {
  assert.deepEqual(
    CANCELLATION_STATUS_FILTER_OPTIONS.map((o) => o.value),
    ["", "open", "pending", "in_review", "accepted", "rejected"],
  );
  assert.equal(CANCELLATION_STATUS_FILTER_OPTIONS[0].value, "");
  assert.equal(CANCELLATION_STATUS_FILTER_OPTIONS[1].label, "Offen oder in Prüfung");
});

test("Package C: Entscheidung und Anbieterbezug werden kanonisch übernommen — Bestand bleibt „nicht erfasst“", () => {
  const n = normalizeCancellationRequest({ id: 5, status: "accepted", resolvedAt: "2026-09-12T10:00:00Z",
    resolvedBy: { id: 3, name: "Admin Eins" },
    shipment: { id: 9, provider: "transglobal", providerBookingReference: "TG-1" } });
  assert.equal(n.resolvedAt, "2026-09-12T10:00:00Z");
  assert.deepEqual(n.resolvedBy, { id: 3, name: "Admin Eins" });
  assert.equal(n.shipment.provider, "transglobal");
  assert.equal(n.shipment.providerBookingReference, "TG-1");
  assert.deepEqual(cancellationResolutionView(n), { decided: true, recorded: true, at: "2026-09-12T10:00:00Z", by: "Admin Eins" });
  assert.deepEqual(cancellationResolutionView({ status: "rejected", resolvedAt: null }),
    { decided: true, recorded: false, at: null, by: null }, "Bestand: entschieden, aber nicht erfasst");
  assert.deepEqual(cancellationResolutionView({ status: "in_review", resolvedAt: "t" }),
    { decided: false, recorded: false, at: null, by: null }, "ohne Entscheidung keine Entscheidungszeit");
  assert.equal(cancellationResolutionView({ status: "accepted", resolvedAt: "t", resolvedBy: { id: 7 } }).by, "Admin #7");
  assert.equal(CANCELLATION_RESOLUTION_NOT_RECORDED, "nicht erfasst");
  // Ein älteres Backend ohne die Felder: null, nichts geraten.
  const alt = normalizeCancellationRequest({ id: 6, status: "accepted" });
  assert.equal(alt.resolvedAt, null);
  assert.equal(alt.resolvedBy, null);
});

// ── Terminale Status / Übergänge ─────────────────────────────────────────────
test("terminale Status: accepted/rejected terminal, pending/in_review nicht", () => {
  assert.deepEqual(TERMINAL_CANCELLATION_STATUSES, ["accepted", "rejected"]);
  assert.equal(isTerminalCancellationStatus("accepted"), true);
  assert.equal(isTerminalCancellationStatus("rejected"), true);
  assert.equal(isTerminalCancellationStatus("pending"), false);
  assert.equal(isTerminalCancellationStatus("in_review"), false);
});

test("Übergänge: pending→(in_review,accepted,rejected); in_review→(accepted,rejected)", () => {
  assert.deepEqual(allowedCancellationTargets("pending"), ["in_review", "accepted", "rejected"]);
  assert.deepEqual(allowedCancellationTargets("in_review"), ["accepted", "rejected"]);
});

test("kein Reopen: terminale/unbekannte Status erlauben keine Statusübergänge", () => {
  assert.deepEqual(allowedCancellationTargets("accepted"), []);
  assert.deepEqual(allowedCancellationTargets("rejected"), []);
  assert.deepEqual(allowedCancellationTargets("weird"), []);
});

test("Status-Select: nur bei nicht-terminalem Status, sonst leer", () => {
  assert.deepEqual(cancellationStatusOptions("pending").map((o) => o.value), ["pending", "in_review", "accepted", "rejected"]);
  assert.deepEqual(cancellationStatusOptions("in_review").map((o) => o.value), ["in_review", "accepted", "rejected"]);
  assert.deepEqual(cancellationStatusOptions("accepted"), []);
  assert.deepEqual(cancellationStatusOptions("rejected"), []);
});

test("Statusbearbeitung nur bei bekanntem, nicht-terminalem Status", () => {
  assert.equal(isCancellationStatusEditable("pending"), true);
  assert.equal(isCancellationStatusEditable("in_review"), true);
  assert.equal(isCancellationStatusEditable("accepted"), false);
  assert.equal(isCancellationStatusEditable("rejected"), false);
  assert.equal(isCancellationStatusEditable("weird"), false);
});

// ── Kanonische Normalisierung ────────────────────────────────────────────────
test("normalize: kanonische camelCase-Form wird direkt übernommen", () => {
  const raw = {
    id: 5, status: "in_review", reason: "Grund", adminNote: "Notiz", revision: 2,
    createdAt: "2026-07-01T00:00:00Z", updatedAt: "2026-07-02T00:00:00Z",
    reviewedAt: "2026-07-02T00:00:00Z", reviewedBy: "admin1",
    shipment: { id: 90, carrier: "ups", service_type: "pickup", status: "booked", price_final: 9.9, from_country: "de", to_country: "ch" },
    customer: { id: 42, company_name: "Muster GmbH", name: "Erika", email: "e@x.de" },
    invoice: { id: 7 }, notification: { sent: false },
  };
  const n = normalizeCancellationRequest(raw);
  assert.equal(n.id, 5);
  assert.equal(n.status, "in_review");
  assert.equal(n.reason, "Grund");
  assert.equal(n.adminNote, "Notiz");
  assert.equal(n.revision, 2);
  assert.equal(n.reviewedBy, "admin1");
  assert.equal(n.shipment.id, 90);
  assert.equal(n.shipment.carrier, "ups");
  assert.equal(n.shipment.serviceType, "pickup");
  assert.equal(n.customer.id, 42);
  assert.equal(n.customer.company, "Muster GmbH");
  assert.equal(n.customer.email, "e@x.de");
  assert.deepEqual(n.invoice, { id: 7 });
});

test("normalize: snake_case wird zentral abgebildet (admin_note → adminNote)", () => {
  const n = normalizeCancellationRequest({
    id: 1, state: "pending", cancellation_reason: "R", admin_note: "SnakeNote",
    created_at: "2026-07-01", shipment_id: 900, user_id: 77,
  });
  assert.equal(n.status, "pending");
  assert.equal(n.reason, "R");
  assert.equal(n.adminNote, "SnakeNote");
  assert.equal(n.createdAt, "2026-07-01");
  // flache IDs landen in den kanonischen Sub-Objekten
  assert.equal(n.shipment.id, 900);
  assert.equal(n.customer.id, 77);
});

test("normalize: adminNote priorisiert camelCase, erhält leeren String, sonst null", () => {
  assert.equal(normalizeCancellationRequest({ adminNote: "A", admin_note: "B" }).adminNote, "A");
  assert.equal(normalizeCancellationRequest({ adminNote: "" }).adminNote, ""); // bewusst geleert
  assert.equal(normalizeCancellationRequest({ adminNote: null, admin_note: undefined }).adminNote, null);
  assert.equal(normalizeCancellationRequest({}).adminNote, null);
});

test("normalize: revision=0 bleibt erhalten; fehlend → undefined", () => {
  assert.equal(normalizeCancellationRequest({ id: 1, revision: 0 }).revision, 0);
  assert.equal(normalizeCancellationRequest({ id: 1 }).revision, undefined);
});

test("normalize: leerer/kein Datensatz → null; shipment/customer immer Objekt", () => {
  assert.equal(normalizeCancellationRequest(null), null);
  assert.equal(normalizeCancellationRequest("x"), null);
  const n = normalizeCancellationRequest({ id: 1 });
  assert.equal(typeof n.shipment, "object");
  assert.equal(typeof n.customer, "object");
  assert.equal(n.shipment.id, undefined);
});

// ── No-op ────────────────────────────────────────────────────────────────────
test("isNoOpResponse erkennt noOp/no_op/noop", () => {
  assert.equal(isNoOpResponse({ noOp: true }), true);
  assert.equal(isNoOpResponse({ no_op: true }), true);
  assert.equal(isNoOpResponse({ noop: true }), true);
  assert.equal(isNoOpResponse({ noOp: false }), false);
  assert.equal(isNoOpResponse({}), false);
  assert.equal(isNoOpResponse(null), false);
});

// ── Dirty-Erkennung (getrennt) ───────────────────────────────────────────────
test("normalizeNote: null/undefined → '', trimmt Ränder", () => {
  assert.equal(normalizeNote(null), "");
  assert.equal(normalizeNote(undefined), "");
  assert.equal(normalizeNote("  hallo  "), "hallo");
});

test("isStatusDirty: nur bei nicht-terminalem Ausgangsstatus und echtem Wechsel", () => {
  assert.equal(isStatusDirty("pending", "in_review"), true);
  assert.equal(isStatusDirty("pending", "pending"), false);
  // terminal: Statuswechsel gesperrt → immer false
  assert.equal(isStatusDirty("accepted", "in_review"), false);
  assert.equal(isStatusDirty("rejected", "accepted"), false);
});

test("isNoteDirty: inhaltliche Änderung inkl. Leeren; Whitespace/null↔'' zählt nicht", () => {
  assert.equal(isNoteDirty("abc", "abcd"), true);
  assert.equal(isNoteDirty("abc", ""), true);      // bewusst geleert
  assert.equal(isNoteDirty("", "neu"), true);      // erstmals gesetzt
  assert.equal(isNoteDirty("abc", "  abc  "), false);
  assert.equal(isNoteDirty(null, ""), false);
  assert.equal(isNoteDirty("   ", ""), false);
});

test("terminal: statusDirty=false, aber noteDirty kann true sein (Notiz bearbeitbar)", () => {
  assert.equal(isStatusDirty("accepted", "pending"), false);
  assert.equal(isNoteDirty("alt", "neu"), true);
});

// ── PATCH-Body-Vertrag (adminNote; niemals internal_note) ────────────────────
test("PATCH: reine Notizänderung sendet revision + adminNote", () => {
  const body = buildCancellationPatchBody({ revision: 3, adminNote: "Kunde erreicht." });
  assert.deepEqual(body, { revision: 3, adminNote: "Kunde erreicht." });
});

test("PATCH: sendet NIEMALS internal_note/admin_note/note", () => {
  const body = buildCancellationPatchBody({ revision: 1, status: "accepted", adminNote: "ok" });
  assert.ok(!("internal_note" in body), "kein internal_note");
  assert.ok(!("admin_note" in body), "kein admin_note");
  assert.ok(!("note" in body), "kein note");
  assert.ok("adminNote" in body, "adminNote vorhanden");
});

test("PATCH: Status + Notiz gemeinsam → kanonischer Body", () => {
  assert.deepEqual(
    buildCancellationPatchBody({ revision: 4, status: "accepted", adminNote: "angenommen" }),
    { revision: 4, status: "accepted", adminNote: "angenommen" },
  );
});

test("PATCH: reine Statusänderung sendet keine Notiz (adminNote undefined)", () => {
  const body = buildCancellationPatchBody({ revision: 2, status: "in_review" });
  assert.deepEqual(body, { revision: 2, status: "in_review" });
  assert.ok(!("adminNote" in body));
});

test("PATCH: adminNote='' (leeren) wird bewusst gesendet; null ebenfalls", () => {
  assert.deepEqual(buildCancellationPatchBody({ revision: 5, adminNote: "" }), { revision: 5, adminNote: "" });
  assert.deepEqual(buildCancellationPatchBody({ revision: 5, adminNote: null }), { revision: 5, adminNote: null });
});

test("PATCH: revision immer enthalten (auch 0); unbekannte Felder werden verworfen", () => {
  assert.equal(buildCancellationPatchBody({ revision: 0, adminNote: "x" }).revision, 0);
  const body = buildCancellationPatchBody({ revision: 1, adminNote: "x", foo: "bar", internal_note: "nope" });
  assert.deepEqual(Object.keys(body).sort(), ["adminNote", "revision"]);
});

test("PATCH: ungültiger Status wird fail-closed abgelehnt", () => {
  assert.throws(() => buildCancellationPatchBody({ revision: 1, status: "weird" }), /invalid_status/);
  assert.deepEqual(SETTABLE_CANCELLATION_STATUS, ["pending", "in_review", "accepted", "rejected"]);
});

// ═══ Pfadvertrag, Liste, Detail, Konflikt — nach der Routenreparatur ═════════
// Der gesamte Workflow war produktiv unerreichbar, weil das Frontend
// `/kunde/...` bzw. `/admin/...` aufrief und das Backend `/api/...` registrierte.
// Diese Tests binden die Frontendpfade fest, damit die Drift nicht zurückkehrt.
import { readFileSync } from "node:fs";
import { fileURLToPath as _fu } from "node:url";
import { dirname as _dn, join as _jn } from "node:path";
const _HERE = _dn(_fu(import.meta.url));
const _read = (rel) => readFileSync(_jn(_HERE, "..", rel), "utf8");
const _strip = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/^\s*\/\/[^\n]*$/gm, "");

const adminApiSrc = _strip(_read("api/adminApi.js"));
const clientSrc   = _strip(_read("api/client.js"));
const listSrc     = _strip(_read("pages/admin/AdminCancellationRequestsPage.jsx"));
const detailSrc   = _strip(_read("pages/admin/AdminCancellationRequestDetailPage.jsx"));
const cssSrc      = _read("styles/admin.css");

const ROW = {
  id: 7, status: "pending", reasonPreview: "Der Empfänger hat die Lieferung storniert.", revision: 1,
  createdAt: "2026-07-29T10:00:00Z", updatedAt: "2026-07-29T10:00:00Z",
  // Die Sendung trägt BEIDES: die CE-Vorgangsnummer (CE-AB…) und die
  // JUMiNGO-Ordernummer. Genau so lässt sich prüfen, dass die Zelle die eine
  // zeigt und die andere niemals als Ersatz verwendet.
  shipment: { id: 900, jumingoShipmentId: "s_x", orderConfirmationNumber: "CE-AB26-00042",
    orderNumber: "JU-77", status: "label_ready",
    carrier: "ups", fromCountry: "DE", toCountry: "GB" },
  customer: { id: 2, company: "Borner Spedition GmbH", contactName: "A. Muster", email: "k@ce.de" },
};

test("Pfadvertrag: Kunden-POST und alle drei Adminrouten ohne /api-Präfix", () => {
  // Kunde: adressiert über den ConfidaraExpress-Sendungshandle (shipments.id) im
  // gemeinsamen Namensraum /api/shipments/:shipmentId/* — dort liegen auch Label
  // und Tracking. Der frühere Pfad /kunde/shipments/:jumingoId/... adressierte
  // über die Providerreferenz und existiert backendseitig nur noch als Altpfad.
  assert.ok(clientSrc.includes("`/api/shipments/${encodeURIComponent(String(shipmentId ?? \"\").trim())}/cancellation-request`"),
    "Kunden-POST nutzt nicht den vereinbarten Pfad");
  assert.ok(!clientSrc.includes("/kunde/shipments/${encodeURIComponent"),
    "der Altpfad über die Providerreferenz darf im Client nicht mehr aufgerufen werden");
  // Admin: Liste, Detail, Update
  assert.ok(adminApiSrc.includes("`/admin/cancellation-requests${buildQuery(query, CANCELLATION_PARAMS)}`"), "Adminliste");
  assert.equal((adminApiSrc.match(/`\/admin\/cancellation-requests\/\$\{encodeURIComponent\(id\)\}`/g) || []).length, 2,
    "Detail UND Update müssen denselben Pfad nutzen");
  assert.match(adminApiSrc, /method:\s*"PATCH"/, "Update muss PATCH sein");
  // Und NIRGENDS die historische Pfaddrift: `/api/kunde/...` bzw. `/api/admin/...`
  // waren dieselben Pfade mit vorgestelltem `/api` und liefen deshalb produktiv
  // in den 404-Handler. GENAU das bleibt verboten — nicht jedes `/api`, sonst
  // wäre der bewusst gewählte neutrale Namensraum nicht mehr erreichbar.
  for (const [name, src] of [["adminApi.js", adminApiSrc], ["client.js", clientSrc]]) {
    assert.equal(/["'`]\/api\/(kunde|admin)\/[^"'`]*cancellation/.test(src), false, `${name}: /api-Storno-Driftpfad`);
  }
});

test("reasonPreview wird normalisiert und als Grund angezeigt", () => {
  const r = normalizeCancellationRequest(ROW);
  assert.equal(r.reason, "Der Empfänger hat die Lieferung storniert.");
  assert.equal(r.reasonIsPreview, true, "Listenwert ist als Vorschau erkennbar");
  // snake_case-Variante ebenfalls.
  assert.equal(normalizeCancellationRequest({ id: 1, reason_preview: "abc" }).reason, "abc");
  // Der volle Grund des Detailendpunkts hat Vorrang.
  const full = normalizeCancellationRequest({ id: 1, reason: "voll", reasonPreview: "kurz" });
  assert.equal(full.reason, "voll");
  assert.equal(full.reasonIsPreview, false);
  // Es wird KEIN Ersatz erfunden.
  assert.equal(normalizeCancellationRequest({ id: 1 }).reason, null);
  // Und die Liste rendert ihn.
  assert.match(listSrc, /function ReasonCell/);
  assert.match(listSrc, /<ReasonCell row=\{row\} \/>/);
  assert.equal(/dangerouslySetInnerHTML/.test(listSrc + detailSrc), false, "Grund nie als HTML");
});

test("Liste: sieben fachliche Spalten, keine dominante User-/Shipment-ID", () => {
  const headers = (listSrc.match(/<th scope="col"[^>]*>([\s\S]*?)<\/th>/g) || [])
    .map((h) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
  assert.deepEqual(headers, ["Anfrage", "Kunde", "Sendung", "Grund", "Status", "Eingegangen", "Aktion"]);
  assert.equal(new Set(headers).size, headers.length, "Spaltenüberschriften eindeutig");
  const body = listSrc.slice(listSrc.indexOf("<tbody>"), listSrc.indexOf("</tbody>"));
  assert.equal((body.match(/<td[\s>]/g) || []).length, 7, "Zellen passen zu den Spaltenköpfen");
  for (const gone of ["User-ID", "Sendung-ID", "Anfrage-ID"]) {
    assert.equal(headers.includes(gone), false, `technische Spalte ${gone} muss entfallen sein`);
  }
  // Kunde und Sendung erscheinen fachlich.
  const cell = cancellationCustomerCell(normalizeCancellationRequest(ROW));
  assert.equal(cell.primary, "Borner Spedition GmbH");
  assert.equal(cell.secondary, "A. Muster");
  assert.equal(cancellationCustomerCell({ customer: { id: 5 } }).primary, "Kunde nicht auflösbar");
  const ship = cancellationShipmentCell(normalizeCancellationRequest(ROW));
  assert.equal(ship.primary, "CE-AB26-00042");
  assert.equal(ship.secondary, "ups · DE → GB");
  // Die Providerreferenz ist KEIN Ersatz und erscheint nirgends in der Zelle.
  assert.equal(Object.values(ship).includes("JU-77"), false, "JUMiNGO-Ordernummer in der Sendungszelle");
  // Ohne Vorgangsnummer: ehrlicher Text, NIE aus der ID oder der Providernummer gebildet.
  const noNo = cancellationShipmentCell({ shipment: { id: 900, orderNumber: "JU-77" } });
  assert.equal(noNo.known, false);
  assert.equal(noNo.primary, "Ohne Vorgangsnummer");
  assert.equal(noNo.primary.includes("900"), false);
  assert.equal(noNo.primary.includes("JU-77"), false);
  assert.equal(cancellationLabel({ id: 7 }), "Anfrage #7");
});

test("Liste: Filter, Reset, Lade-, Fehler- und Leerzustand", () => {
  assert.deepEqual(toCancellationApiFilters(""), {}, "Alle sendet keinen Status");
  assert.deepEqual(toCancellationApiFilters("in_review"), { status: "in_review" });
  assert.deepEqual(toCancellationApiFilters("open"), { status: "open" }, "Package C: offen = pending + in_review");
  assert.deepEqual(toCancellationApiFilters("quatsch"), {}, "ungültiger Status wird nie gesendet");
  assert.equal(cancellationEmptyState({ count: 0 }).title, "Noch keine Stornierungsanfragen vorhanden.");
  assert.equal(cancellationEmptyState({ count: 0, status: "accepted" }).title,
    "Für diesen Status wurden keine Stornierungsanfragen gefunden.");
  assert.equal(cancellationEmptyState({ count: 3 }).show, false);
  assert.equal(cancellationEmptyState({ count: 0, status: CANCELLATION_OPEN_FILTER }).title, "Keine Stornierungsanfrage ist offen.");
  // Filter und Seite stehen in der Adresse; Zustände, Sperre und Wiederholung prüft components/admin/adminListe.test.mjs.
  assert.match(listSrc, /onChange=\{\(e\) => setzen\(\{ status: e\.target\.value \}\)\}/);
  assert.match(listSrc, /schluessel: JSON\.stringify\(\[filter, seite\]\)/, "die Wiederholung nutzt einen anderen Filter");
  assert.match(listSrc, /fehlerText: \(status\) => ERROR_MESSAGES\[status\] \|\| CANCELLATION_LIST_ERROR/);
  assert.match(listSrc, /leer=\{cancellationEmptyState\(/);
});

test("Liste: kein horizontales Scrollen, mobile Kartenansicht", () => {
  assert.match(cssSrc, /\.adm-canc-table table \{ min-width: 0; table-layout: fixed; \}/);

  // Die drei starren Spalten (Status-Badge, Kopf „EINGEGANGEN", Details-Button)
  // schrumpfen nie unter ihre Eigenbreite. `.table-card` hat `overflow: hidden`,
  // ein zu schmales Prozentmaß würde sie deshalb ABSCHNEIDEN statt scrollen.
  // Gemessen (Chromium, echte gebaute App): Badge 75px, Kopf 115px, Button 74px
  // — jeweils zzgl. 28px Zellpolsterung. Die festen Breiten müssen darüber
  // liegen, sonst kehrt der Anschnitt zurück.
  const MIN_PX = { 1: 84, 5: 103, 6: 115, 7: 102 };
  const fixedPx = {};
  for (const m of cssSrc.matchAll(/\.adm-canc-table th:nth-child\((\d)\)[^{]*\{ width: (\d+)px; \}/g)) {
    fixedPx[Number(m[1])] = Number(m[2]);
  }
  assert.deepEqual(Object.keys(fixedPx).map(Number).sort(), [1, 5, 6, 7],
    "genau Anfrage/Status/Eingegangen/Aktion haben feste Breiten");
  for (const [col, min] of Object.entries(MIN_PX)) {
    assert.ok(fixedPx[col] >= min, `Spalte ${col}: ${fixedPx[col]}px unterschreitet die gemessene Mindestbreite ${min}px`);
  }
  // Die drei inhaltsstarken Textspalten bleiben bewusst ohne Breitenangabe.
  for (const col of [2, 3, 4]) {
    assert.equal(new RegExp(`\\.adm-canc-table th:nth-child\\(${col}\\)`).test(cssSrc), false,
      `Spalte ${col} (Kunde/Sendung/Grund) darf keine feste Breite haben`);
  }

  assert.equal(/adm-canc-table[\s\S]{0,120}table-scroll/.test(listSrc), false, "kein Scroll-Wrapper mehr");
  assert.match(listSrc, /<ul className="adm-canc-cards">/);
  // Umschaltpunkt oberhalb der übrigen Admin-Listen (900px): sieben Spalten
  // passen neben der ~330px breiten Adminshell erst ab ca. 1020px Viewport.
  assert.match(cssSrc, /@media \(max-width: 1080px\) \{[\s\S]*?\.adm-canc-table \{ display: none; \}/);
  assert.match(cssSrc, /@media \(max-width: 1080px\) \{[\s\S]*?\.adm-canc-cards \{ display: flex; \}/);
  for (const m of [/<dt>Kunde<\/dt>/, /<dt>Sendung<\/dt>/, /<dt>Grund<\/dt>/, /<dt>Eingegangen<\/dt>/]) {
    assert.match(listSrc, m);
  }
  // Lange Gründe brechen kontrolliert und werden nicht unbegrenzt gerendert.
  assert.match(cssSrc, /\.adm-canc-reason \{[\s\S]*?-webkit-line-clamp: 3;/);
});

test("Detail: echtes <h1>, fachliche Karten, technische Infos eingeklappt", () => {
  // Seit Paket E rendert der gemeinsame Seitenkopf (PageHeader, variant="admin")
  // das <h1>; der frühere eigene Kartenkopf ist entfallen.
  assert.match(detailSrc, /<PageHeader\b/);
  assert.match(detailSrc, /title=\{`Stornierungsanfrage \$\{cancellationLabel\(req\)/);
  assert.match(detailSrc, /<details className="adm-card adm-tech">/);
  for (const k of ["Anfrage-ID (intern)", "Kunden-ID (intern)", "Sendungs-ID (intern)", "Revision"]) {
    assert.ok(detailSrc.includes(k), `technisches Feld ${k} fehlt`);
  }
  assert.match(detailSrc, /Kundenkonto öffnen/);
  assert.match(detailSrc, /Sendung öffnen/);
  // Nummernumstellung: die Sendungskarte trägt die zentrale Beschriftung der
  // Auftragsbestätigung — kein eigener Text, keine interne Bestellnummer.
  assert.match(detailSrc, /\[NUMBER_LABELS\.orderConfirmation, ship\.known/);
  // Der volle Grund steht nur hier.
  assert.match(detailSrc, /<p className="adm-reason">\{String\(req\.reason\)\}<\/p>/);
  // reviewedBy ist ein OBJEKT { id, name } — es darf nie roh gerendert werden.
  assert.equal(/dash\(req\.reviewedBy\)\]/.test(detailSrc), false, "reviewedBy wurde roh gerendert");
  assert.match(detailSrc, /const reviewerName = req\.reviewedBy && typeof req\.reviewedBy === "object"/);
  // Kein Text, der eine Carrierstornierung suggeriert.
  // Admin-Vereinfachung (2026-11-10): dieselbe Zusicherung, kürzer — nichts wird beim Versanddienstleister storniert.
  assert.match(detailSrc, /<strong> nichts<\/strong> beim Versanddienstleister oder Anbieter storniert/);
});

test("Detail: Optimistic-Locking-Konflikt wird verständlich aufgelöst", () => {
  const body = { error: "…", code: "CANCELLATION_REQUEST_CONFLICT",
    current: { id: 7, status: "in_review", revision: 3, adminNote: "Notiz", updatedAt: "2026-07-29T11:00:00Z" } };
  const c = readCancellationConflict(409, body);
  assert.equal(c.conflict, true);
  assert.equal(c.current.revision, 3);
  assert.equal(c.current.status, "in_review");
  // Kein Konflikt bei anderem Status/Code.
  assert.equal(readCancellationConflict(200, body).conflict, false);
  assert.equal(readCancellationConflict(409, { code: "ANDERES" }).conflict, false);
  // Älteres Backend ohne `current` → sauber null statt Absturz.
  assert.deepEqual(readCancellationConflict(409, { code: "CANCELLATION_REQUEST_CONFLICT" }), { conflict: true, current: null });
  // Der Stand wird NIE automatisch übernommen — erst auf Klick.
  assert.deepEqual(applyConflictState(c.current), { status: "in_review", adminNote: "Notiz", revision: 3 });
  assert.equal(applyConflictState(null), null);
  // Die Seite zeigt Meldung + zwei Aktionen, als Live-Region.
  assert.match(detailSrc, /<div className="adm-conflict" role="alert" aria-live="assertive">/);
  assert.match(detailSrc, /\{CANCELLATION_CONFLICT_TEXT\}/);
  assert.match(detailSrc, /\{CANCELLATION_CONFLICT_RELOAD\}/);
  assert.match(detailSrc, /onClick=\{\(\) => setConflict\(null\)\}/);
  // Kein automatisches Überschreiben, keine lokale Revisionserhöhung.
  assert.equal(/revision \+ 1|revision\+\+|setBaseline\(\{[^}]*revision: revision \+/.test(detailSrc), false,
    "die lokale Revision darf nie selbst erhöht werden");
  assert.match(detailSrc, /setConflict\(\{ current: c\.current \}\);/);
});

test("Detail: terminale Entscheidungen laufen über den zentralen Bestätigungsdialog", () => {
  assert.equal(CANCELLATION_DECISION_DIALOG.accepted.title, "Stornierungsanfrage annehmen?");
  assert.match(CANCELLATION_DECISION_DIALOG.accepted.text, /Beim Versanddienstleister oder Anbieter wird dadurch nichts storniert\./);
  assert.equal(CANCELLATION_DECISION_DIALOG.rejected.title, "Stornierungsanfrage ablehnen?");
  assert.match(CANCELLATION_DECISION_DIALOG.rejected.text, /protokolliert/);
  assert.match(detailSrc, /<ConfirmDialog/);
  assert.match(detailSrc, /const pendingDecision = statusDirty && \(editStatus === "accepted" \|\| editStatus === "rejected"\)/);
  assert.match(detailSrc, /if \(pendingDecision\) \{ setDecision\(pendingDecision\); return; \}/);
  assert.match(detailSrc, /onClick=\{requestSave\} disabled=\{!canSave\}/, "Doppelklickschutz über canSave");
  // Der zentrale Dialog bringt Fokus, Escape und Fokusrückgabe mit.
  // Seit Paket A, Phase 3 liefert der gemeinsame Hook Fokusfalle,
  // Fokusrückgabe und Escape — die Zusicherung ist dieselbe, nur an einer Stelle.
  const dlg = _strip(_read("components/admin/ConfirmDialog.jsx"));
  assert.match(dlg, /useDialog\(\{ onClose: onCancel, closeOnEscape: !busy \}\)/,
    "der Dialog nutzt den gemeinsamen Hook und sperrt Escape während des Requests");
  const hook = _strip(_read("hooks/useDialog.js"));
  assert.match(hook, /erste\.focus\(\)/, "Fokus beim Öffnen");
  assert.match(hook, /e\.key === "Escape"/, "Escape schließt");
  assert.match(hook, /ziel\.focus\(\)/, "Fokus kehrt zum Auslöser zurück");
  assert.match(hook, /e\.key !== "Tab"/, "Fokusfalle");
});

test("Detail: der Stand trennt Anfrage, Entscheidung, Anbieter, Beleg und Erstattung und behauptet nur Belegtes", () => {
  const stand = (raw) => Object.fromEntries(cancellationStandView(normalizeCancellationRequest(raw)).map((s) => [s.key, s]));
  assert.deepEqual(cancellationStandView(normalizeCancellationRequest({ id: 1, status: "pending" })).map((s) => s.title),
    ["Anfrage des Kunden", "Interne Entscheidung", "Bestätigter Anbieterstatus", "Belegkorrektur", "Tatsächliche Erstattung"]);

  // Angenommen heißt nur: intern entschieden. Alles danach bleibt offen benannt.
  const angenommen = stand({
    id: 1, status: "accepted", createdAt: "2026-11-01T08:00:00Z", resolvedAt: "2026-11-02T09:00:00Z", resolvedBy: { id: 4, name: "Erika" },
    shipment: { status: "booked", trackingStatus: "in_transit" }, invoice: { id: 9, invoiceNumber: "CE-RE26-00009", status: "paid" },
  });
  assert.equal(angenommen.anfrage.at, "2026-11-01T08:00:00Z");
  assert.deepEqual([angenommen.entscheidung.label, angenommen.entscheidung.at, angenommen.entscheidung.by], ["Angenommen", "2026-11-02T09:00:00Z", "Erika"]);
  for (const k of ["anbieter", "beleg", "erstattung"]) {
    assert.equal(angenommen[k].stand, "nicht_erfasst", `${k}: aus der internen Entscheidung abgeleitet`);
    assert.equal(angenommen[k].label, "Nicht erfasst");
    assert.equal(angenommen[k].at, null);
  }
  assert.match(angenommen.erstattung.text, /CE-RE26-00009 ist bezahlt\. Ob Geld zurückgezahlt wurde/);

  // Belegt ist nur, was die Antwort ausdrücklich meldet.
  assert.equal(stand({ id: 1, status: "pending", shipment: { status: "cancelled" } }).anbieter.stand, "belegt");
  assert.equal(stand({ id: 1, status: "accepted", invoice: { id: 9, status: "unpaid", isCancelled: true } }).beleg.stand, "belegt");
  assert.equal(stand({ id: 1, status: "accepted", invoice: { id: 9, status: "unpaid", isCancelled: "true" } }).beleg.stand, "nicht_erfasst");
  assert.equal(stand({ id: 1, status: "accepted" }).beleg.stand, "entfaellt");

  // Offen und Altbestand.
  const offen = stand({ id: 1, status: "in_review" });
  assert.equal(offen.entscheidung.stand, "offen");
  assert.equal(offen.entscheidung.at, null);
  const alt = stand({ id: 1, status: "rejected", reviewedAt: "2026-11-05T08:00:00Z" });
  assert.equal(alt.entscheidung.at, null, "der letzte Bearbeitungszeitpunkt ist keine Entscheidung");
  assert.match(alt.entscheidung.text, /nicht erfasst/);
  assert.equal(cancellationStandView(null).length, 5, "ohne Daten bricht nichts");

  // Die Seite zeigt die Folge als geordnete Liste vor dem Kundenwunsch, das Wort steht neben der Farbe.
  assert.match(detailSrc, /<ol className="adm-folge">\s*\{cancellationStandView\(req\)\.map/);
  assert.ok(detailSrc.indexOf('className="adm-folge"') < detailSrc.indexOf("Kundenwunsch</div>"));
});

test("Selbsttest: die Prüflogik greift tatsächlich", () => {
  for (const [label, src] of [["liste", listSrc], ["detail", detailSrc], ["adminApi", adminApiSrc]]) {
    assert.ok(src.length > 800, `${label}: Quelle wirkt leer (${src.length} Zeichen)`);
  }
  assert.ok(cssSrc.length > 5000, "Stylesheet wirkt leer");
  // Kernaussagen sind keine Tautologien.
  assert.notEqual(cancellationStatusMeta("pending")[1], cancellationStatusMeta("in_review")[1]);
  assert.notEqual(cancellationShipmentCell({ shipment: { id: 1 } }).primary,
                  cancellationShipmentCell({ shipment: { id: 1, orderConfirmationNumber: "CE-AB26-00001" } }).primary);
  assert.notEqual(cancellationEmptyState({ count: 0 }).title, cancellationEmptyState({ count: 0, status: "accepted" }).title);
  assert.equal(('<th scope="col">A</th><th scope="col">B</th>'.match(/<th scope="col"/g) || []).length, 2);
  // Und der Pfadtest würde eine Drift wirklich bemerken.
  assert.equal(adminApiSrc.includes("/api/admin/cancellation-requests"), false);
});

test("Paritätsaudit B11 — nur der Revisionskonflikt bekommt den Konfliktbanner", async () => {
  const { readFileSync } = await import("node:fs");
  const { readCancellationConflict: lies } = await import("./adminCancellations.mjs");
  // Der unzulässige Statuswechsel ist KEIN Konflikt: kein `current`, kein Banner.
  assert.deepEqual(lies(409, { error: "Dieser Statuswechsel ist nicht zulässig.", code: "CANCELLATION_STATUS_TRANSITION_INVALID" }),
    { conflict: false, current: null });
  assert.equal(lies(409, { code: "CANCELLATION_REQUEST_CONFLICT", current: { id: 3, status: "accepted", revision: 4 } }).conflict, true);
  const seite = readFileSync(new URL("../pages/admin/AdminCancellationRequestDetailPage.jsx", import.meta.url), "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(seite, /409: "Dieser Statuswechsel ist nicht zulässig\."/);
  assert.match(seite, /const c = readCancellationConflict\(409, body\);\s*if \(c\.conflict\) \{\s*setConflict\(\{ current: c\.current \}\);\s*return;\s*\}\s*setSaveMsg\(\{ type: "error", text: SAVE_ERRORS\[409\] \}\);/);
});

test("Paritätsaudit B10 (Integration, Backend #432) — Serviceart, Bruttopreis und Kundennummer kommen an", async () => {
  const { normalizeCancellationRequest } = await import("./adminCancellations.mjs");
  // Genau die Form von GET /admin/cancellation-requests/:id (routes/admin/cancellations.js) nach Backend #432.
  const r = normalizeCancellationRequest({
    id: 7, status: "open", revision: 2,
    shipment: { id: 77, orderConfirmationNumber: "CE-AB26-00077", serviceType: "EXPRESS", priceGross: "28.56" },
    customer: { id: 9, company: "Muster GmbH", contactName: "Max", email: "max@example.com", customerNumber: "CE-K-10030" },
  });
  assert.equal(r.shipment.serviceType, "EXPRESS");
  assert.equal(String(r.shipment.price), "28.56");
  assert.equal(r.customer.customerNumber, "CE-K-10030");
  // NULL bleibt NULL — keine erfundene Zahl.
  const leer = normalizeCancellationRequest({ id: 8, status: "open", revision: 0,
    shipment: { id: 78, serviceType: null, priceGross: null }, customer: { id: 9, customerNumber: null } });
  assert.equal(leer.shipment.price ?? null, null);
  assert.equal(leer.customer.customerNumber ?? null, null);
});
