// Admin-Kundenverwaltung (Liste + Detail) — Tests zur UX-Bereinigung.
//
// Zwei Ebenen (wie im Repo etabliert, siehe noCreditDisplay.test.mjs — es gibt
// bewusst keine React-Render-Testinfrastruktur):
//   A) Verhalten: die reine Logik aus utils/adminCustomerView.mjs wird direkt
//      ausgeführt (Feldlesung, Suche/Filter, Aktionsmodell, Statustexte,
//      Lösch-Gate, Selbstschutz).
//   B) Contract: der Quelltext der beteiligten Seiten/Komponenten wird geprüft —
//      überall dort, wo die Aussage am Rendering oder am Request hängt.
// Ein Selbsttest am Ende stellt sicher, dass die Prüflogik greift.
//
// Run: node --test src/utils/adminCustomerView.test.mjs

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  BLOCK_DIALOG,
  DEFAULT_FILTERS,
  OVERDUE_NOTE,
  PAYMENT_TERM_TEXT,
  SEARCHABLE_FIELDS,
  SELF_ACTION_REASON,
  STATUS_FILTER_OPTIONS,
  SUCCESS_MESSAGES,
  accountStatusCopy,
  activeFilterChips,
  activityMetrics,
  approvalBlockReason,
  buildCustomerMenuModel,
  customerDisplayName,
  customerFields,
  customerNumberFromDetail,
  deleteEligibility,
  filterCustomerRows,
  hasActiveFilters,
  isAdminAccount,
  isSelfAccount,
  listEmptyState,
  markupRequirementText,
  matchesQuery,
  matchesStatus,
  statusActionNote,
  statusSuccessMessage,
} from "./adminCustomerView.mjs";
import { adresseDerListe, listeAusAdresse } from "./adminListenAdresse.mjs";
import { userStatusMeta } from "./adminUsers.js";
import { canSaveMarkup, legacyApprovedNotice, selectPriceMarkup } from "./customerMarkup.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SRC = join(__dirname, "..");
const read = (rel) => readFileSync(join(SRC, rel), "utf8");
const stripComments = (src) =>
  src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "").replace(/^\s*\/\/[^\n]*$/gm, "");

const listSrc    = stripComments(read("pages/admin/AdminUsersPage.jsx"));
const detailSrc  = stripComments(read("pages/admin/AdminUserDetailPage.jsx"));
const actionsSrc = stripComments(read("components/admin/CustomerRowActions.jsx"));
const approveSrc = stripComments(read("components/admin/CustomerApprovalCard.jsx"));
const sectionSrc = stripComments(read("components/admin/CustomerMarkupSection.jsx"));
const cssSrc     = read("styles/admin.css");

// Beispielkunden.
const ACME    = { id: 12, company_name: "ACME Logistik GmbH", name: "Anna Meier", email: "a.meier@acme.de", status: "approved", role: "customer", vat_id: "DE123456789", customer_number: "CE-K-10030", created_at: "2026-01-15T09:00:00.000Z" };
const PENDING = { id: 13, company_name: "Borner Spedition", name: "Ben Borner", email: "ben@borner.de", status: "pending", role: "customer", customer_number: "CE-K-10031" };
const BLOCKED = { id: 14, company_name: "Cargo Nord AG", name: "Cem Nord", email: "cem@cargonord.de", status: "blocked", role: "customer", customer_number: "CE-K-10032" };
const ANON    = { id: 15, status: "anonymized", role: "customer", anonymized_at: "2026-06-01T10:00:00.000Z" };
const ADMIN   = { id: 1, company_name: "ConfidaraExpress", name: "Admin", email: "admin@confidaraexpress.de", status: "approved", role: "admin", customer_number: "CE-K-10001" };
const LEGACY  = { id: 16, name: "Dora Alt", email: "dora@alt.de", status: "pending", role: "customer" }; // ohne company_name

// ═══ A) Kundenliste ══════════════════════════════════════════════════════════

test("1 — die Haupttabelle zeigt nur die fünf Übersichtsspalten", () => {
  const headers = listSrc.match(/<th scope="col"[^>]*>([^<]+)<\/th>/g) || [];
  const labels = headers.map((h) => h.replace(/<[^>]+>/g, "").trim());
  assert.deepEqual(labels, ["Kunde", "Kontakt", "Kundennummer", "Status", "Aktion"]);
  const body = listSrc.slice(listSrc.indexOf("<tbody>"), listSrc.indexOf("</tbody>"));
  assert.equal((body.match(/<td[\s>]/g) || []).length, 5, "Zellen müssen zu den Spaltenköpfen passen");
});

test("2 — technische ID, USt-ID, Zahlungsziel und Kundenrolle sind aus der Tabelle entfernt", () => {
  for (const gone of [/<th[^>]*>ID<\/th>/, /<th[^>]*>USt-ID<\/th>/, /<th[^>]*>Zahlungsziel<\/th>/, /<th[^>]*>Rolle<\/th>/, /<th[^>]*>Registriert am<\/th>/]) {
    assert.equal(gone.test(listSrc), false, `Spalte ${gone} muss entfallen sein`);
  }
  // Die interne ID ist nicht mehr die Navigation — kein adm-idlink mehr.
  assert.equal(/adm-idlink/.test(listSrc), false, "die technische ID ist keine Navigation mehr");
  // Rolle nur noch bei Sonderkonten.
  assert.match(listSrc, /\{admin && <span className=\{`badge \$\{userRoleMeta\(f\.role\)\[0\]\}/);
  assert.equal(isAdminAccount(ADMIN), true);
  assert.equal(isAdminAccount(ACME), false);
});

test("3 — der Firmenname verlinkt in die Detailansicht, „Details“ ist die sichtbare Aktion", () => {
  assert.match(listSrc, /<AdminDetailLink className="adm-cust-name" to=\{detailPath\(f\.id\)\}>/);
  assert.match(listSrc, /<AdminDetailLink className="btn btn-outline btn-sm" to=\{detailPath\(f\.id\)\}>\s*Details\s*<\/AdminDetailLink>/);
  assert.match(listSrc, /const detailPath = \(id\) => `\/admin\/users\/\$\{encodeURIComponent\(id\)\}`;/);
  // Fehlt die Firma, steht dort ein klarer Hinweis statt einer leeren Zelle.
  assert.match(listSrc, /<span className="adm-b2b-missing">Firmenname fehlt<\/span>/);
  assert.equal(customerDisplayName(LEGACY), "Dora Alt", "ohne Firma greift der Ansprechpartner");
  assert.equal(customerDisplayName(ACME), "ACME Logistik GmbH");
  assert.equal(customerDisplayName({}), "Unbekannter Kunde", "nie eine interne ID als Identität");
});

test("4 — Blockieren ist nicht mehr die dominante Zeilenaktion", () => {
  // Kein roter Zeilen-Button mehr; die Aktion liegt im Menü und ist als danger
  // markiert und durch einen Trenner abgesetzt.
  const body = listSrc.slice(listSrc.indexOf("<tbody>"), listSrc.indexOf("</tbody>"));
  assert.equal(/adm-btn-danger/.test(body), false, "keine rote Hauptaktion in der Tabellenzeile");
  assert.equal(/Blockieren/.test(body), false, "kein Blockieren-Button in der Zeile");
  const menu = buildCustomerMenuModel({ user: ACME });
  const block = menu.find((i) => i.key === "block");
  assert.ok(block, "Blockieren muss im Menü erreichbar bleiben");
  assert.equal(block.danger, true);
  assert.equal(block.separatorBefore, true, "gefährliche Aktion ist visuell getrennt");
  assert.match(actionsSrc, /adm-rowactions-item--danger/);
  // Die Gefahrfarbe kommt seit Paket E aus der Statusrolle der Foundation
  // (--ce-color-status-error-fg) statt aus dem Legacy-Alias --danger.
  assert.match(cssSrc, /\.adm-rowactions-item--danger \{ color: var\(--ce-color-status-error-fg\); \}/);
});

test("5 — das Aktionsmodell folgt dem Status", () => {
  assert.deepEqual(buildCustomerMenuModel({ user: PENDING }).map((i) => i.key), ["details", "approve"]);
  assert.equal(buildCustomerMenuModel({ user: PENDING }).find((i) => i.key === "approve").label, "Kunde freischalten");
  assert.deepEqual(buildCustomerMenuModel({ user: BLOCKED }).map((i) => i.key), ["details", "approve"]);
  assert.equal(buildCustomerMenuModel({ user: BLOCKED }).find((i) => i.key === "approve").label, "Kunde reaktivieren");
  assert.deepEqual(buildCustomerMenuModel({ user: ACME }).map((i) => i.key), ["details", "block"]);
  // Anonymisierte Konten haben keine Statusaktion — mit sichtbarer Erklärung.
  assert.deepEqual(buildCustomerMenuModel({ user: ANON }).map((i) => i.key), ["details"]);
  assert.equal(statusActionNote(ANON), "Anonymisierte Konten haben keine Statusaktion.");
  assert.equal(statusActionNote(ACME), "");
  // Kein Statuswechsel per einzelnem Klick: jede Auswahl öffnet den Dialog.
  assert.match(listSrc, /const openConfirm = \(key, u\) => \{/);
  assert.match(listSrc, /setConfirm\(\{/);
  assert.equal((listSrc.match(/setAdminUserStatus\(/g) || []).length, 1, "genau ein Statusaufruf, im bestätigten Handler");
});

test("6 — Suche wirkt lokal auf der geladenen Seite und ist als solche beschriftet", () => {
  assert.match(listSrc, /<label htmlFor="u-search">Diese Seite durchsuchen<\/label>/);
  assert.match(listSrc, /placeholder="Firma, Name, E-Mail oder USt-ID"/);
  assert.match(listSrc, /Suche und Buchungsrahmen wirken nur auf die angezeigte Seite\./);
  // Der Weg zu allen Kunden steht daneben und nimmt den getippten Begriff mit.
  // Bewusste Ankeränderung (2026-12-30): Der Begriff steht nie im Link, nur seine Kennung geht beim Klick mit.
  assert.match(listSrc, /<Link to=\{SUCHE_PFAD\} onClick=\{zurSuche\}>Suche<\/Link>/);
  assert.match(listSrc, /navigate\(`\$\{SUCHE_PFAD\}\$\{adresseAusSuche\(\{ q: query \}\)\}`\);/);
  // Bewusste Ankeränderung (Admin-/Partner-Apps, 2026-11-22): der Status ist ein echter Serverfilter
  // (GET /admin/users?status=, Backend BE-1) — die Freitextsuche bleibt lokal, kein erfundener Suchparameter.
  assert.match(listSrc, /listAdminUsers\(\{ page: seite, pageSize: PAGE_SIZE, status: serverStatus, nurKunden \}\)/);
  assert.equal(/listAdminUsers\([^)]*(query|search)/.test(listSrc), false, "kein erfundener Server-Suchparameter");
  const apiSrc = readFileSync(new URL("../api/adminApi.js", import.meta.url), "utf8");
  assert.match(apiSrc, /const USER_PARAMS = \["limit", "offset", "status", "role"\];/);
  assert.match(apiSrc, /if \(nurKunden === true\) query\.role = "customer";/);
  assert.match(apiSrc, /ADMIN_USER_STATUS_FILTER = Object\.freeze\(\["pending", "approved", "blocked", "anonymized"\]\)/);
  // Filter und Seite stehen in der Adresse (Zurück, Neuladen, Verweis aus der Übersicht).
  assert.equal(listeAusAdresse("kunden", "?status=pending").filter.status, "pending");
  assert.equal(listeAusAdresse("kunden", "?status=erfunden").filter.status, "all");
  assert.equal(adresseDerListe("kunden", "?seite=2", { status: "blocked" }), "?status=blocked", "ein neuer Filter beginnt auf Seite 1");
  assert.equal(adresseDerListe("kunden", "?status=blocked", { status: "all" }), "");
  // Der Serverfilter lädt neu; Suche und Buchungsrahmen lassen die Seite stehen, auf die sie wirken.
  assert.match(listSrc, /schluessel: JSON\.stringify\(\[serverStatus, nurKunden, seite\]\)/);
  assert.match(listSrc, /setzen\(\{ query \}, \{ seiteBleibt: true \}\)/);
  assert.match(listSrc, /setzen\(\{ frame: e\.target\.value \}, \{ seiteBleibt: true \}\)/);
  // Und die tatsächlich durchsuchten Felder entsprechen dem Platzhalter.
  assert.deepEqual([...SEARCHABLE_FIELDS], ["company", "name", "email", "vatId", "customerNumber"]);
  assert.equal(matchesQuery(ACME, "acme"), true);
  assert.equal(matchesQuery(ACME, "Meier"), true);
  assert.equal(matchesQuery(ACME, "a.meier@acme.de"), true);
  assert.equal(matchesQuery(ACME, "DE1234"), true);
  assert.equal(matchesQuery(ACME, "CE-K-10030"), true);
  assert.equal(matchesQuery(ACME, "zzz"), false);
  assert.equal(matchesQuery(ACME, ""), true, "leere Suche filtert nicht");
});

test("7 — der Statusfilter nutzt dieselben deutschen Begriffe wie die Badges", () => {
  assert.deepEqual(STATUS_FILTER_OPTIONS.map((o) => o.label), ["Alle", "Ausstehend", "Freigegeben", "Blockiert", "Anonymisiert"]);
  // Dieselbe Bezeichnung wie im Badge — keine wechselnden Begriffe.
  for (const o of STATUS_FILTER_OPTIONS.filter((x) => x.value !== "all")) {
    assert.equal(userStatusMeta(o.value)[1], o.label, `Badge und Filter müssen für ${o.value} gleich heißen`);
  }
  assert.equal(matchesStatus(ACME, "approved"), true);
  assert.equal(matchesStatus(ACME, "blocked"), false);
  assert.equal(matchesStatus(ACME, "all"), true);
  const rows = [ACME, PENDING, BLOCKED, ANON];
  assert.deepEqual(filterCustomerRows(rows, { query: "", status: "pending" }).map((r) => r.id), [13]);
  assert.deepEqual(filterCustomerRows(rows, { query: "cargo", status: "all" }).map((r) => r.id), [14]);
  assert.deepEqual(filterCustomerRows(rows, { query: "cargo", status: "approved" }).map((r) => r.id), []);
  assert.equal(filterCustomerRows(rows, DEFAULT_FILTERS).length, 4);
  assert.match(listSrc, /<label htmlFor="u-status">Status<\/label>/);
});

test("8 — aktive Filter sind sichtbar und zurücksetzbar", () => {
  assert.equal(hasActiveFilters(DEFAULT_FILTERS), false);
  assert.equal(hasActiveFilters({ query: "acme", status: "all" }), true);
  assert.equal(hasActiveFilters({ query: "", status: "blocked" }), true);
  const chips = activeFilterChips({ query: "acme", status: "blocked" });
  assert.deepEqual(chips.map((c) => c.key), ["query", "status"]);
  assert.equal(chips[1].label, "Status: Blockiert");
  // „Nur Kundenkonten“ (Ziel der Kennzahl „Kunden“): sichtbar, entfernbar, auch gegen ein Backend ohne diesen Filter richtig.
  assert.equal(hasActiveFilters({ konto: "kunden" }), true);
  assert.deepEqual(activeFilterChips({ konto: "kunden", status: "pending" }).map((c) => c.label), ["Nur Kundenkonten", "Status: Ausstehend"]);
  assert.deepEqual(activeFilterChips({ konto: "erfunden" }), []);
  const konten = [ACME, { ...ACME, id: 90, role: "admin" }, { ...ACME, id: 91, role: "sales_partner" }, { ...ACME, id: 92, role: undefined }];
  assert.deepEqual(filterCustomerRows(konten, { konto: "kunden" }).map((r) => r.id), [ACME.id]);
  assert.equal(filterCustomerRows(konten, { konto: "all" }).length, 4);
  // Jeder Filter einzeln entfernbar (components/admin/adminListe.test.mjs); Zurücksetzen räumt Adresse und Suchfeld.
  assert.match(listSrc, /<AktiveFilter chips=\{chips\} onZuruecksetzen=\{resetFilters\} onEntfernen=\{filterEntfernen\} \/>/);
  assert.match(listSrc, /const resetFilters = \(\) => \{ geschrieben\.current = ""; setQuery\(""\); zuruecksetzen\(\); \};/);
});

test("9 — Leerzustände unterscheiden „keine Kunden“ von „keine Treffer“", () => {
  const none = listEmptyState({ loadedCount: 0, filteredCount: 0, filters: DEFAULT_FILTERS });
  assert.equal(none.show, true);
  assert.equal(none.title, "Noch keine Kunden vorhanden.");
  // Ein Serverfilter ohne Treffer ist keine leere Kundenliste.
  assert.equal(listEmptyState({ loadedCount: 0, filteredCount: 0, filters: { status: "pending" } }).title,
    "Für die gewählten Filter gibt es keine Kunden.");
  const noHit = listEmptyState({ loadedCount: 25, filteredCount: 0, filters: { query: "zzz", status: "all" } });
  assert.equal(noHit.show, true);
  assert.equal(noHit.title, "Für diese Suche und die gewählten Filter wurden keine Kunden gefunden.");
  assert.equal(listEmptyState({ loadedCount: 25, filteredCount: 3, filters: DEFAULT_FILTERS }).show, false);
  assert.match(listSrc, /leer=\{emptyState\}\s+anzahl=\{filtered\.length\}\s+gefiltert=\{chips\.length > 0\}/);
});

test("10 — Lade- und Fehlerzustand sind eindeutig und wiederholbar", () => {
  // Laden, Fehler mit Wiederholung und Leerzustand kommen aus dem gemeinsamen Rahmen (components/admin/adminListe.test.mjs).
  assert.match(listSrc, /ladeText="Kunden werden geladen …"/);
  assert.match(read("components/ui/StateView.jsx"), /role="status"/, "das Skeleton meldet sich nicht als Status");
  // Der Fehlertext sagt, was fehlgeschlagen ist, und bietet eine Wiederholung.
  assert.match(listSrc, /Die Kundenliste konnte nicht geladen werden\. Bitte versuchen Sie es erneut\./);
  assert.match(listSrc, /fehlerText: \(status\) => ERROR_MESSAGES\[status\] \|\| GENERIC_ERROR/);
  assert.match(listSrc, /<AdminAktualisieren onClick=\{liste\.neuLaden\} disabled=\{liste\.laedt\} \/>/);
  // Keine rohen Backendobjekte / Stacktraces.
  assert.equal(/JSON\.stringify\(\s*(err|error|body|d)\b/.test(listSrc), false);
});

test("11 — die mobile Kartenansicht ersetzt die Tabelle ohne Seitenüberlauf", () => {
  assert.match(listSrc, /<ul className="adm-users-cards">/);
  for (const marker of [/<dt>E-Mail<\/dt>/, /<dt>Kundennummer<\/dt>/]) assert.match(listSrc, marker);
  // Firma, Ansprechpartner und Status kommen über dieselbe Zelle wie im Desktop.
  assert.match(listSrc, /<div className="adm-ucard-head">\s*<CustomerCell user=\{u\} \/>\s*<StatusBadge status=\{f\.status\} \/>/);
  assert.match(listSrc, /className="adm-ucard-actions"[\s\S]{0,300}Details/);
  // CSS: Umschaltung und Touch-Ziele.
  assert.match(cssSrc, /@media \(max-width: 820px\) \{[\s\S]*?\.adm-users-table \{ display: none; \}/);
  assert.match(cssSrc, /\.adm-users-cards \{ display: none;/);
  // Touch-Ziel seit Paket E auf 44 px (WCAG 2.5.8) statt 40 px.
  // Redesign 2026-10: die 44 px kommen aus dem Touch-Token statt als Literal.
  assert.match(cssSrc, /\.adm-ucard-actions \.btn \{ min-height: (?:44px|var\(--ce-size-touch-target\));/);
  // Lange Werte brechen kontrolliert statt zu überlaufen.
  assert.match(cssSrc, /\.adm-email \{[^}]*overflow-wrap: anywhere;/);
  assert.match(cssSrc, /\.adm-cust-name \{[^}]*overflow-wrap: anywhere;/);
});

test("12 — die Tabelle erzwingt keine Mindestbreite mehr (kein horizontales Scrollen)", () => {
  // Die globale Regel `table { min-width: 480px }` wird für die Kundenliste
  // gezielt aufgehoben. Redesign 2026-10: die Aktionsspalte trägt zwei
  // TEXTaktionen („Details" + „Weitere Aktionen") und bekommt deshalb wie die
  // übrigen starren Spalten (Kundennummer, Status) eine feste Breite; Kunde und
  // Kontakt teilen sich den Rest — dasselbe Muster wie .adm-ships-table.
  assert.match(cssSrc, /\.adm-users-table table \{ min-width: 0; table-layout: fixed; \}/);
  const feste = cssSrc.match(/\.adm-users-table th:nth-child\(([345])\)[^{]*\{ width: (\d+)px; \}/g) || [];
  assert.equal(feste.length, 3, "Kundennummer, Status und Aktion haben feste Breiten");
  assert.equal(/\.adm-users-table th:nth-child\([12]\)[^{]*\{ width:/.test(cssSrc), false,
    "Kunde und Kontakt teilen sich die Restbreite");
  const aktion = Number((cssSrc.match(/\.adm-users-table th:nth-child\(5\)[^{]*\{ width: (\d+)px; \}/) || [])[1]);
  assert.ok(aktion >= 240, `die Aktionsspalte ist zu schmal für zwei Textaktionen: ${aktion}px`);
  // Kein Scroll-Wrapper mehr um die Kundentabelle.
  assert.equal(/adm-users-table[\s\S]{0,120}table-scroll/.test(listSrc), false);
});

test("13 — Adminkonten sind gesondert behandelt (Selbstschutz)", () => {
  assert.equal(isSelfAccount(ADMIN, 1), true);
  assert.equal(isSelfAccount(ADMIN, "1"), true, "ID-Typ darf keine Rolle spielen");
  assert.equal(isSelfAccount(ACME, 1), false);
  assert.equal(isSelfAccount(ACME, null), false, "ohne bekannten Admin kein Fehlalarm");
  // Bewusste Ankeränderung (Admin-Anmeldung, Canonical v2.130): Adminzeilen tragen in der Liste keine Statusaktion
  // mehr — weder das eigene noch ein fremdes Adminkonto. Ihr Zugang wird nur im Kontodetail freigeschaltet oder
  // gesperrt (Karte „Adminzugang“, eigenes Konto dort gesperrt; der Server lehnt die eigene Änderung ab).
  for (const id of [1, 2]) {
    const keys = buildCustomerMenuModel({ user: ADMIN, currentAdminId: id }).map((i) => i.key);
    assert.deepEqual(keys, ["details"], `Adminzeile (angemeldet als ${id})`);
  }
  assert.equal(typeof SELF_ACTION_REASON, "string");
  const other = buildCustomerMenuModel({ user: ACME, currentAdminId: 1 }).find((i) => i.key === "block");
  assert.equal(other.disabled, false);
  // Der Grund wird angezeigt, nicht verschwiegen.
  assert.match(actionsSrc, /\{item\.disabled && item\.reason && \(/);
  assert.match(actionsSrc, /className="adm-rowactions-reason">\{item\.reason\}/);
  // Die Liste kennt den angemeldeten Admin über den bestehenden AuthContext.
  assert.match(listSrc, /const \{ user: authUser \} = useAuth\(\);/);
  assert.match(listSrc, /const currentAdminId = authUser\?\.id \?\? null;/);
});

test("14 — die B2B-Sperre gilt weiterhin nur für die Freischaltung", () => {
  assert.match(approvalBlockReason(LEGACY), /Firmenname fehlt/);
  assert.equal(approvalBlockReason(ACME), "");
  const legacyApprove = buildCustomerMenuModel({ user: LEGACY }).find((i) => i.key === "approve");
  assert.equal(legacyApprove.disabled, true);
  assert.match(legacyApprove.reason, /serverseitig abgelehnt/);
  // Blockieren bleibt möglich, auch wenn Stammdaten fehlen.
  const incompleteApproved = buildCustomerMenuModel({ user: { ...LEGACY, status: "approved" } }).find((i) => i.key === "block");
  assert.equal(incompleteApproved.disabled, false);
});

// ═══ B) Kundendetailseite ════════════════════════════════════════════════════

test("15 — statusabhängige Texte: approved sagt nie „Kunde freischalten“", () => {
  const approved = accountStatusCopy("approved");
  assert.equal(approved.title, "Kunde ist freigeschaltet");
  assert.equal(approved.description, "Kann ConfidaraExpress nutzen und Sendungen buchen.");
  assert.equal(approved.actionKind, "block");
  assert.equal(/freischalten/i.test(approved.title), false, "kein Widerspruch zum tatsächlichen Status");
  // Die Karte bezieht Überschrift und Beschreibung genau daraus.
  assert.match(approveSrc, /const copy = accountStatusCopy\(g\.currentStatus\);/);
  assert.match(approveSrc, /const title = copy\.title;/);
  assert.match(approveSrc, /<p className="adm-danger-item-desc">\{copy\.description\}<\/p>/);
});

test("16 — statusabhängige Texte: blocked und pending", () => {
  const blocked = accountStatusCopy("blocked");
  assert.equal(blocked.title, "Kunde reaktivieren");
  assert.equal(blocked.description, "Gesperrt — kann derzeit keine neuen Sendungen buchen.");
  assert.equal(blocked.hint, "Vor der Reaktivierung muss ein individueller Kundenaufschlag bestätigt sein.");
  assert.equal(blocked.actionKind, "approve");
  const pending = accountStatusCopy("pending");
  assert.equal(pending.title, "Kunde freischalten");
  assert.equal(pending.hint, "Vor der Freischaltung muss ein individueller Kundenaufschlag bestätigt sein.");
  assert.equal(pending.actionKind, "approve");
  // Reaktivierung und Freischaltung sind wortgleich zum Aufschlagsbereich.
  assert.equal(markupRequirementText("blocked"), "Vor der Reaktivierung muss ein individueller Kundenaufschlag festgelegt und bestätigt werden.");
  assert.equal(markupRequirementText("pending"), "Vor der Freischaltung muss ein individueller Kundenaufschlag festgelegt und bestätigt werden.");
  assert.match(approveSrc, /markupRequirementText\(g\.currentStatus\)/);
});

test("17 — anonymisierte Konten suggerieren keine normale Reaktivierung", () => {
  const anon = accountStatusCopy("anonymized");
  assert.equal(anon.title, "Konto anonymisiert");
  assert.equal(anon.actionLabel, null, "keine Statusaktion");
  assert.equal(/reaktivier/i.test(anon.title + anon.description), false);
  // Die Karte rendert für anonymisierte Konten gar nichts.
  assert.match(approveSrc, /if \(g\.reason === "anonymized"\) return null;/);
  // Unbekannter Status kippt nicht still in eine Aktion.
  assert.equal(accountStatusCopy("was-auch-immer").actionLabel, null);
  assert.equal(accountStatusCopy(undefined).actionLabel, null);
});

test("18 — die Kundennummer wird identisch zur Liste gelesen (Mapping-Fix)", () => {
  // Gleiche Feldlesung wie in der Liste …
  assert.equal(customerFields(ACME).customerNumber, "CE-K-10030");
  assert.equal(customerNumberFromDetail({ user: ACME }, ACME), "CE-K-10030");
  // … zusätzlich tolerant, wenn der Detailendpunkt sie neben `user` führt.
  const envelope = { user: { id: 12, status: "approved" }, summary: {}, customer_number: "CE-K-10030" };
  assert.equal(customerNumberFromDetail(envelope, envelope.user), "CE-K-10030");
  assert.equal(customerNumberFromDetail({ user: {}, customerNumber: "CE-K-9" }, {}), "CE-K-9");
  // Nie erfunden, nie aus der internen ID abgeleitet.
  assert.equal(customerNumberFromDetail({ user: { id: 4711 } }, { id: 4711 }), "");
  assert.equal(customerNumberFromDetail(null, null), "");
  assert.equal(customerFields({ id: 4711 }).customerNumber, "");
  // Die Seite nutzt genau diesen Weg und zeigt sonst „—“.
  assert.match(detailSrc, /const customerNumber = customerNumberFromDetail\(detailPayload, u\);/);
  assert.match(detailSrc, /\["Kundennummer", customerNumber \|\| "—"\]/);
  assert.match(detailSrc, /Kundennummer nicht hinterlegt/, "im Kopf steht ein ehrlicher Hinweis statt einer leeren Angabe");
});

test("19 — Zahlungswerte stehen genau einmal auf der Seite", () => {
  for (const label of ["Offener Betrag", "Überfällige Rechnungen", "Offene Rechnungen", "Sendungen gesamt", "Rechnungen gesamt", "Zahlungsziel"]) {
    // genau einmal — die Werte standen vorher doppelt (Zahlung + Kennzahlen).
    const hits = (detailSrc.match(new RegExp(`label="${label}"`, "g")) || []).length;
    assert.equal(hits, 1, `„${label}" darf genau einmal vorkommen, gefunden: ${hits}`);
  }
  assert.equal(/Aggregierte Kennzahlen/.test(detailSrc), false, "die doppelte Kennzahlenkarte ist entfallen");
  // Redesign 2026-10: Kartenköpfe tragen kein Symbol mehr.
  // Admin-Vereinfachung (2026-11-10): einklappbar (AdminDisclosureCard), Titel unverändert.
  assert.match(detailSrc, /title="Aktivität und Zahlung"/);
  // Eine Quelle für alle Werte.
  const m = activityMetrics({ shipments_total: 4, invoices_total: 3, invoices_unpaid: 2, invoices_overdue: 1, open_amount: "199.5" });
  assert.deepEqual(m, { shipmentsTotal: 4, invoicesTotal: 3, invoicesUnpaid: 2, invoicesOverdue: 1, openAmount: 199.5, openOther: [], hasOverdue: true });
  const gemischt = activityMetrics({ open_amount: 18.5, open_by_currency: [{ currency: "EUR", open_amount: 18.5, open_count: 1 }, { currency: "CHF", open_amount: 40, open_count: 1 }] });
  assert.deepEqual([gemischt.openAmount, gemischt.openOther], [18.5, [{ currency: "CHF", amount: 40 }]], "Fremdwährung steht neben dem Euro-Betrag, nie darin");
  const empty = activityMetrics(undefined);
  assert.equal(empty.shipmentsTotal, null);
  assert.equal(empty.hasOverdue, false, "unbekannt ist nicht „überfällig“");
});

test("20 — überfällige Rechnungen lösen keine automatische Sperre aus", () => {
  assert.equal(activityMetrics({ invoices_overdue: 3 }).hasOverdue, true);
  // Paket F: Buchungen begrenzt allein der Buchungsrahmen — das Konto sperrt die Fälligkeit nie automatisch.
  assert.match(OVERDUE_NOTE, /sperren das Konto nicht automatisch/);
  assert.match(OVERDUE_NOTE, /Buchungsrahmen/);
  assert.match(OVERDUE_NOTE, /ausschließlich manuell blockiert/);
  assert.match(detailSrc, /\{metrics\.hasOverdue && \(/);
  assert.match(detailSrc, /\{OVERDUE_NOTE\}/);
  // Es gibt keinerlei automatische Statusänderung wegen Rechnungen.
  assert.equal(/hasOverdue[\s\S]{0,200}setAdminUserStatus/.test(detailSrc), false);
  assert.equal(/invoices_overdue[\s\S]{0,200}blocked/.test(detailSrc), false);
  // Und das Zahlungsziel ist für alle Kunden identisch.
  // Seit dem Wechsel des Bezugspunkts nennt der Text auch, WOVON gezählt wird.
  assert.equal(PAYMENT_TERM_TEXT, "7 Tage nach Rechnungserhalt");
  assert.ok(!/Rechnungsdatum/.test(PAYMENT_TERM_TEXT));
  assert.equal(/individuelle[sn]? Zahlungsziel/i.test(detailSrc), false);
});

test("21 — Löschen wird bei vorhandenen Geschäftsdaten nicht als möglich dargestellt", () => {
  const withData = deleteEligibility({ shipments_total: 5, invoices_total: 2 });
  assert.equal(withData.allowed, false);
  assert.equal(withData.reason, "Dieser Kunde kann nicht gelöscht werden, da Sendungs- oder Rechnungsdaten vorhanden sind. "
    + "Verwenden Sie bei Bedarf die Anonymisierung.");
  assert.equal(deleteEligibility({ shipments_total: 0, invoices_total: 1 }).allowed, false, "auch nur Rechnungen sperren");
  assert.equal(deleteEligibility({ shipments_total: 1, invoices_total: 0 }).allowed, false, "auch nur Sendungen sperren");
  const clean = deleteEligibility({ shipments_total: 0, invoices_total: 0 });
  assert.equal(clean.allowed, true);
  assert.equal(clean.known, true);
  // Unbekannte Zahlen sperren nicht — dort bleibt der serverseitige Guard (409).
  const unknown = deleteEligibility({});
  assert.equal(unknown.allowed, true);
  assert.equal(unknown.known, false);
  // Die Seite verdrahtet das und benennt den Grund am Button.
  assert.match(detailSrc, /const deleteGate = deleteEligibility\(summary\);/);
  assert.match(detailSrc, /disabled=\{!deleteGate\.allowed \|\| selfAccount\}/);
  assert.match(detailSrc, /aria-describedby=\{!deleteGate\.allowed \? "adm-delete-note"/);
  assert.match(detailSrc, /\{deleteGate\.reason\}/);
});

test("22 — Anonymisieren bleibt irreversibel und erhöht bestätigt", () => {
  // UX-Paket 6 (bewusste Ankeränderung): Sie-Form statt „Tippe … ein" — das
  // Bestätigungswort und seine exakte Prüfung bleiben unverändert.
  assert.match(detailSrc, /Geben Sie zur Bestätigung ANONYMIZE_USER ein\./);
  assert.match(detailSrc, /Geben Sie zur Bestätigung DELETE_USER ein\./);
  assert.doesNotMatch(detailSrc, /Tippe [A-Z_]+ ein|Account (anonymisieren|wurde|war|ist|wirklich)|Dieser Account/,
    "keine Du-Form und kein „Account“ im sichtbaren Text des Kundendetails");
  assert.match(detailSrc, /disabled=\{anonBusy \|\| !confirmed\}/, "ohne exakte Eingabe kein Request");
  assert.match(detailSrc, /if \(confirmation !== "ANONYMIZE_USER"\) return;/);
  // Der Dialog erklärt Folgen, Erhalt der Belege und die Protokollierung.
  assert.match(detailSrc, /Personenbezogene Kontodaten werden entfernt\./);
  assert.match(detailSrc, /Sendungen und Rechnungen bleiben/);
  assert.match(detailSrc, /Die Aktion wird protokolliert\./);
  assert.match(detailSrc, /Diese Aktion ist irreversibel\./);
  // Kein eigenes Konto anonymisieren.
  assert.match(detailSrc, /disabled=\{isAnonymized \|\| selfAccount\}/);
});

test("23 — Blockieren läuft über einen eigenen Bestätigungsdialog", () => {
  assert.equal(BLOCK_DIALOG.title, "Kundenkonto blockieren?");
  assert.match(BLOCK_DIALOG.text, /keine neuen Sendungen mehr buchen/);
  assert.match(BLOCK_DIALOG.text, /Bestehende Sendungen und Rechnungen bleiben erhalten/);
  assert.match(BLOCK_DIALOG.text, /Die Aktion wird protokolliert/);
  assert.equal(BLOCK_DIALOG.cancel, "Abbrechen");
  assert.equal(BLOCK_DIALOG.confirm, "Kunde blockieren");
  // Detailseite: eigener Dialog, Fokus, Escape, Fokusrückgabe.
  assert.match(detailSrc, /function BlockConfirmDialog\(\{ name, busy, onCancel, onConfirm \}\)/);
  assert.match(detailSrc, /cancelRef\.current\?\.focus\(\);/);
  assert.match(detailSrc, /if \(e\.key === "Escape" && !busy\) onCancel\(\);/);
  assert.match(detailSrc, /openerRef\.current\?\.focus\?\.\(\);/);
  // Blockieren ist erreichbar, aber zurückhaltend gestaltet.
  assert.match(approveSrc, /className="btn btn-outline btn-sm adm-block-action"/);
  assert.equal(/adm-block-action[\s\S]{0,80}btn-primary/.test(approveSrc), false, "keine primäre rote Hauptaktion");
});

test("24 — Statusaktionen laufen genau einmal und melden Erfolg erst nach dem Backend", () => {
  // Doppelklickschutz über synchrone Ref-Guards.
  for (const guard of ["saveInFlight", "approveInFlight", "blockInFlight"]) {
    assert.match(detailSrc, new RegExp(`const ${guard} = useRef\\(false\\);`), `${guard} fehlt`);
    assert.match(detailSrc, new RegExp(`if \\(${guard}\\.current\\) return;`), `${guard} greift nicht`);
    assert.match(detailSrc, new RegExp(`${guard}\\.current = false;`), `${guard} wird nicht zurückgesetzt`);
  }
  assert.match(listSrc, /if \(actionBusy\) return;/);
  // Erfolgsmeldung steht IMMER hinter der erfolgreichen Antwort (nach !r.ok-Return).
  // Ausnahme: die nach dem Löschen aus dem Kundendetail mitgegebene Meldung — dort stand die Antwort schon fest.
  for (const quelle of [detailSrc, listSrc]) {
    const src = quelle.replace('type: "success", text: String(flash)', "");
    const stellen = [...src.matchAll(/type: "success"/g)].map((m) => m.index);
    assert.ok(stellen.length > 0, "keine Erfolgsmeldung gefunden");
    for (const pos of stellen) assert.notEqual(src.lastIndexOf("if (!r.ok)", pos), -1, "Erfolgsmeldung erst nach erfolgreicher Antwort");
  }
  assert.equal(statusSuccessMessage("approved", "pending"), SUCCESS_MESSAGES.approved);
  assert.equal(statusSuccessMessage("approved", "blocked"), SUCCESS_MESSAGES.reactivated);
  assert.equal(statusSuccessMessage("blocked", "approved"), SUCCESS_MESSAGES.blocked);
  assert.deepEqual(
    [SUCCESS_MESSAGES.approved, SUCCESS_MESSAGES.reactivated, SUCCESS_MESSAGES.blocked],
    ["Kunde freigeschaltet", "Kunde reaktiviert", "Kunde blockiert"],
  );
});

test("25 — Fehlermeldungen sagen, dass nichts gespeichert wurde, und zeigen keine Technik", () => {
  assert.match(listSrc, /Der Status wurde nicht geändert\. Es wurden keine Änderungen gespeichert\./);
  assert.match(detailSrc, /Der Kunde wurde nicht blockiert\. Es wurden keine Änderungen gespeichert\./);
  assert.match(listSrc, /Die Kundenliste konnte nicht geladen werden\. Bitte versuchen Sie es erneut\./);
  for (const src of [listSrc, detailSrc]) {
    assert.equal(/\.stack|JSON\.stringify\(\s*(err|error)\b/.test(src), false, "keine Stacktraces / rohen Objekte");
  }
  // 401/403 bleiben dem zentralen Auth-Verhalten überlassen.
  assert.match(detailSrc, /if \(r\.status === 401 \|\| r\.status === 403\) return;/);
  assert.match(listSrc, /if \(r\.status !== 401 && r\.status !== 403\)/);
});

test("26 — der Aufschlagsbereich bleibt fachlich unverändert und vermeidet leere Requests", () => {
  // Globaler Standardaufschlag: sachlich, kein Warnzustand.
  const n = legacyApprovedNotice({ currentStatus: "approved", pricing: selectPriceMarkup({ priceMarkupPercent: 20, confirmed: false }) });
  assert.equal(n.show, true);
  assert.equal(n.headline, "Allgemeiner Standardaufschlag aktiv");
  assert.match(n.text, /allgemeine Standardaufschlag/);
  assert.match(n.text, /Der Zugang bleibt bestehen/);
  assert.match(n.text, /vor einer erneuten Freischaltung ist eine individuelle Bestätigung nötig/);
  // Bestätigter, unveränderter Wert → kein Request.
  const confirmed = selectPriceMarkup({ priceMarkupPercent: 17.5, confirmed: true });
  assert.equal(canSaveMarkup(confirmed, "17,50"), false);
  assert.equal(canSaveMarkup(confirmed, "17,5"), false, "gleiche Zahl in anderer Schreibweise ist keine Änderung");
  assert.equal(canSaveMarkup(confirmed, "18"), true);
  // Prozentsemantik unverändert: 0,20 bleibt 0,20 %.
  assert.equal(canSaveMarkup(confirmed, "0,20"), true);
  // Die Änderungserkennung deckt seit dem Expressaufschlag BEIDE Felder ab.
  assert.match(sectionSrc, /markupFormHasChange\(pricing, draft, expressDraft\)/);
  assert.match(sectionSrc, /\{NO_CHANGE_HINT\}/);
});

test("27 — das Freischaltungs-Gate erklärt sich und führt zum Aufschlag", () => {
  assert.match(approveSrc, /explanation\.cta && typeof onJumpToMarkup === "function"/);
  assert.match(detailSrc, /onJumpToMarkup=\{focusMarkup\}/);
  assert.match(detailSrc, /markupInputRef\.current\?\.focus\?\.\(\);/);
  // Der Kopfbereich bietet die statusabhängige Hauptaktion und nennt das Gate.
  // Seit Paket E ist er der gemeinsame Seitenkopf (PageHeader, variant="admin");
  // die Aktion liegt in dessen actions-Slot statt in einem eigenen Kartenkopf.
  assert.match(detailSrc, /<PageHeader\b/);
  // Admin-Anmeldung (Canonical v2.130, bewusste Ankeränderung): Adminkonten haben keine Kundenfreischaltung im Kopf.
  assert.match(detailSrc, /actions=\{!adminKonto && statusCopy\.actionKind === "approve" \? \(/);
  assert.match(detailSrc, /disabled=\{approveBusy \|\| !gate\.allowed\}/);
  assert.match(detailSrc, /aria-describedby=\{!gate\.allowed \? "adm-approve-gate" : undefined\}/);
  // Für freigeschaltete Konten steht oben KEINE rote Hauptaktion.
  const header = detailSrc.slice(detailSrc.indexOf("<PageHeader"), detailSrc.indexOf("adm-cards"));
  assert.equal(/adm-btn-danger|adm-danger-button/.test(header), false, "keine gefährliche Hauptaktion im Kopfbereich");
});

test("28 — technische Informationen sind zurückgestuft, aber verfügbar", () => {
  assert.match(detailSrc, /<details className="adm-card adm-tech">/);
  assert.match(detailSrc, /Technische Informationen/);
  for (const label of ["Interne ID", "Erstellt am", "Passwort zuletzt geändert", "Anonymisiert am", "Anonymisiert von"]) {
    assert.match(detailSrc, new RegExp(`\\["${label}"`), `${label} fehlt im technischen Bereich`);
  }
  // Natives <details> statt nachgebauter ARIA-Konstruktion.
  assert.equal(/role="button"[\s\S]{0,120}aria-expanded/.test(detailSrc), false);
  assert.match(cssSrc, /\.adm-tech > \.adm-tech-summary \{ cursor: pointer;/);
});

// ═══ C) Regression und Sicherheit ════════════════════════════════════════════

test("29 — Pricing-Endpunkte und Prozentvertrag bleiben unverändert", () => {
  const apiSrc = stripComments(read("api/adminApi.js"));
  assert.match(apiSrc, /`\/admin\/users\/\$\{encodeURIComponent\(userId\)\}\/price-markup`/);
  assert.equal(/["'`]\/api\/admin\//.test(apiSrc), false, "kein /api-Präfix");
  assert.match(apiSrc, /const body = buildPriceMarkupBody\(priceMarkupPercent, expressRaw\);/);
  assert.match(apiSrc, /apiFetch\(`\/admin\/users\/\$\{encodeURIComponent\(userId\)\}\/status`, \{\s*method: "PATCH",/);
  assert.match(apiSrc, /body: JSON\.stringify\(\{ status \}\),/);
});

test("30 — es wird nichts geloggt und kein Token angefasst", () => {
  const files = [
    "pages/admin/AdminUsersPage.jsx", "pages/admin/AdminUserDetailPage.jsx",
    "components/admin/CustomerRowActions.jsx", "components/admin/CustomerApprovalCard.jsx",
    "components/admin/CustomerMarkupSection.jsx", "utils/adminCustomerView.mjs",
  ];
  for (const rel of files) {
    const code = stripComments(read(rel));
    assert.equal(/console\.(log|info|warn|error|debug|table|dir)\s*\(/.test(code), false, `${rel}: kein Logging`);
    for (const forbidden of ["ce_token", "localStorage", "sessionStorage", "document.cookie"]) {
      assert.equal(code.includes(forbidden), false, `${rel}: ${forbidden} darf nicht vorkommen`);
    }
  }
  // Keine Kundendaten in URL-Queryparametern.
  assert.equal(/[?&](email|customer_number|status)=/.test(listSrc), false);
});

test("31 — andere Adminmodule bleiben unberührt", () => {
  for (const rel of [
    "pages/admin/AdminInvoicesPage.jsx", "pages/admin/AdminInvoiceDetailPage.jsx",
    "pages/admin/AdminShipmentsPage.jsx", "pages/admin/AdminShipmentDetailPage.jsx",
    "pages/admin/AdminCancellationRequestsPage.jsx", "pages/admin/AdminBackfillPage.jsx",
    "components/dashboard/Profile.jsx", "components/dashboard/InvoicesList.jsx",
  ]) {
    assert.equal(/adminCustomerView|CustomerRowActions|buildCustomerMenuModel/.test(read(rel)), false,
      `${rel} darf von der Kundenverwaltung nichts wissen`);
  }
  // Kreditbegriffe bleiben verschwunden.
  for (const src of [listSrc, detailSrc]) {
    assert.equal(/Kreditlimit|Kredit genutzt|credit_limit|credit_used/.test(src), false);
  }
});

test("32 — Selbsttest: die Prüflogik greift tatsächlich", () => {
  for (const [label, src] of [["liste", listSrc], ["detail", detailSrc], ["menü", actionsSrc], ["karte", approveSrc]]) {
    assert.ok(src.length > 800, `${label}: Quelle wirkt leer (${src.length} Zeichen)`);
  }
  assert.ok(cssSrc.length > 5000, "Stylesheet wirkt leer");
  // Der Kommentar-Stripper verschluckt keinen sichtbaren Code.
  assert.match(stripComments('const a = 1; // Blockieren\nconst b = "Blockieren";'), /const b = "Blockieren"/);
  assert.equal(/\/\/ Blockieren/.test(stripComments("// Blockieren\nconst x = 1;")), false);
  // Die Kernaussagen sind keine Tautologien.
  assert.notEqual(accountStatusCopy("approved").title, accountStatusCopy("pending").title);
  assert.notEqual(deleteEligibility({ shipments_total: 1 }).allowed, deleteEligibility({ shipments_total: 0 }).allowed);
  assert.notEqual(filterCustomerRows([ACME, PENDING], { status: "pending" }).length, 2);
  // Und die Spaltenzählung erkennt eine echte Abweichung.
  assert.equal(('<th scope="col">A</th><th scope="col">B</th>'.match(/<th scope="col"/g) || []).length, 2);
});

test("Paritätsaudit B9/B13 — No-op am echten Feld, Vertriebspartnerkonten mit eigenem Hinweis", async () => {
  const {
    statusChangeWasNoOp, anonymizeWasNoOp, isSalesPartnerManaged, SALES_PARTNER_MANAGED_TEXT,
  } = await import("./adminCustomerView.mjs");
  // Der Server sendet `noOp` (Statusänderung) und `alreadyAnonymized` (Anonymisierung).
  assert.equal(statusChangeWasNoOp({ message: "Status unverändert", noOp: true }), true);
  assert.equal(statusChangeWasNoOp({ message: "Status aktualisiert", noOp: false }), false);
  assert.equal(statusChangeWasNoOp({ no_op: true }), true, "Altform bleibt Rückfall");
  assert.equal(statusChangeWasNoOp(null), false);
  assert.equal(anonymizeWasNoOp({ anonymized: true, alreadyAnonymized: true }), true);
  assert.equal(anonymizeWasNoOp({ anonymized: true }), false);
  assert.equal(anonymizeWasNoOp({ already_anonymized: true }), true);
  // 409 SALES_PARTNER_MANAGED_SEPARATELY — nur mit Code, nur bei 409.
  const partner = { error: "Vertriebspartner werden im Bereich Vertriebspartner verwaltet.", code: "SALES_PARTNER_MANAGED_SEPARATELY" };
  assert.equal(isSalesPartnerManaged(409, partner), true);
  assert.equal(isSalesPartnerManaged(400, partner), false);
  assert.equal(isSalesPartnerManaged(409, { error: "x" }), false);
  assert.equal(isSalesPartnerManaged(409, null), false);
  assert.match(SALES_PARTNER_MANAGED_TEXT, /Bereich „Vertriebspartner“/);
  // Die Seiten nutzen die Regeln — keine eigene Feldliste mehr.
  for (const src of [listSrc, detailSrc]) assert.doesNotMatch(src, /d\.no_op === true|d\.already_anonymized === true/);
  assert.match(listSrc, /const noOp = statusChangeWasNoOp\(d\);/);
  assert.match(detailSrc, /const noOp = anonymizeWasNoOp\(d\);/);
  assert.match(detailSrc, /statusChangeWasNoOp\(d\) \? SUCCESS_MESSAGES\.unchanged : statusSuccessMessage\("blocked"\)/);
  // Löschen und Anonymisieren lesen den Körper und erkennen das Partnerkonto vor dem Katalogtext.
  const loeschen = detailSrc.slice(detailSrc.indexOf("const confirmDelete = async"), detailSrc.indexOf("const customerNumber = customerNumberFromDetail"));
  assert.ok(loeschen.indexOf("isSalesPartnerManaged(r.status, body)") > -1);
  assert.ok(loeschen.indexOf("isSalesPartnerManaged(r.status, body)") < loeschen.indexOf("DELETE_ERRORS[r.status]"));
  const anon = detailSrc.slice(detailSrc.indexOf("const confirmAnon = async"), detailSrc.indexOf("const delConfirmed"));
  assert.match(anon, /isSalesPartnerManaged\(r\.status, body\)\s*\?\s*\{ type: "info", text: SALES_PARTNER_MANAGED_TEXT \}/);
});

test("Anonymisieren — die drei erwarteten Ablehnungen sagen, was zuerst zu tun ist", async () => {
  const { anonymizeConflictText } = await import("./adminCustomerView.mjs");
  const text = (code, felder) => anonymizeConflictText(409, { error: "Rohtext", code, ...felder });
  assert.match(text("BOOKING_UNRESOLVED", { openBookings: 1 }), /^Zu diesem Konto ist 1 Buchung noch offen oder ungeklärt\. .*„Buchungsklärung“/);
  assert.match(text("BOOKING_UNRESOLVED", { openBookings: 3 }), /^Zu diesem Konto sind 3 Buchungen noch offen oder ungeklärt\./);
  // Die Sammelrechnung entsteht automatisch; der Hinweis verlangt keinen Schritt, den es im Adminbereich nicht gibt.
  for (const n of [1, 12, undefined]) {
    assert.equal(text("UNBILLED_SHIPMENTS", { unbilledShipments: n }),
      "Es gibt gebuchte Sendungen ohne Rechnung. Es wurde nichts anonymisiert. Die Sammelrechnung entsteht automatisch nach Ende des Abrechnungszeitraums. Bitte danach erneut anonymisieren.");
  }
  assert.match(text("CONCURRENT_UPDATE"), /gerade an anderer Stelle bearbeitet.*in einem Moment erneut/);
  // Ohne brauchbare Zahl bleibt der Grund stehen, nie „0“, „NaN“ oder „undefined“.
  for (const n of [undefined, null, 0, -1, 1.5, "3", NaN]) {
    assert.match(text("BOOKING_UNRESOLVED", { openBookings: n }), /^Zu diesem Konto sind Buchungen noch offen oder ungeklärt\./, String(n));
  }
  for (const code of ["BOOKING_UNRESOLVED", "UNBILLED_SHIPMENTS", "CONCURRENT_UPDATE"]) {
    if (code !== "UNBILLED_SHIPMENTS") assert.match(text(code), /Es wurde nichts anonymisiert\./, code);
    assert.doesNotMatch(text(code), /Rohtext|_/, code);
    assert.equal(anonymizeConflictText(500, { code }), null, "nur bei 409");
  }
  for (const body of [null, "x", {}, { code: "SALES_PARTNER_MANAGED_SEPARATELY" }, { code: "toString" }]) assert.equal(anonymizeConflictText(409, body), null);
  // Die Seite zeigt sie als Hinweis, vor dem allgemeinen Konflikttext.
  const anon = detailSrc.slice(detailSrc.indexOf("const confirmAnon = async"), detailSrc.indexOf("const delConfirmed"));
  assert.match(anon, /const konflikt = anonymizeConflictText\(r\.status, body\);/);
  assert.match(anon, /: konflikt\s*\? \{ type: "info", text: konflikt \}\s*: \{ type: "error", text: ANON_ERRORS\[r\.status\] \|\| ANON_ERRORS\.default \}/);
});
