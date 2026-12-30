// billingModeUx.test.mjs — Abrechnungsart im Kundenportal und im Adminportal (Paket 4).
//
// Reine Quelltext- und Funktionstests: kein Browser, kein Netz, keine Buchung.
// Run: node src/utils/billingModeUx.test.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// Fail-closed Quelltextschnitt: ein verschobener Anker macht den Scan LAUT,
// statt still einen leeren/zu weiten Ausschnitt zu prüfen.
import { schnitt } from "../../scripts/governance.mjs";
import { buchungsFlaeche } from "../testing/quelltext.mjs";

import {
  BILLING_MODES, DEFAULT_BILLING_MODE, BILLING_MODE_TEXT,
  billingMode, isConsolidatedBilling, buildBillingModePatch,
  bookingBillingNotice, formatCalendarDayDe, periodRangeLabel, consolidatedPeriodView,
  consolidatedBillingAvailable, billingModeOptionSelectable, BILLING_MODE_UNAVAILABLE_CODE,
} from "./billingModeView.mjs";
import { bookingDocumentNotice, INVOICE_DELIVERY_MODE } from "./bookingSuccessView.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (p) => fs.readFileSync(path.join(here, "..", p), "utf8");

// Quelltextzusicherungen werden auf KOMMENTARFREIEM Code gemessen — sonst belegt ein
// erklärender Kommentar eine Zusicherung, die der ausgeführte Code gar nicht trägt.
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const profileSrc = strip(src("components/dashboard/Profile.jsx"));
// Die Abrechnungskarte ist seit der Modularisierung eine eigene Abschnitts-
// komponente — die Karten-Zusicherungen (D1–D8) messen an ihrer Datei.
const bmKarteSrc = strip(src("components/dashboard/BillingModeCard.jsx"));
const bookingSrc = strip(buchungsFlaeche());
const adminSecSrc = strip(src("components/admin/BillingModeSection.jsx"));
const adminPageSrc = strip(src("pages/admin/AdminUserDetailPage.jsx"));
const clientSrc = strip(src("api/client.js"));
const adminApiSrc = strip(src("api/adminApi.js"));
const viewSrc = strip(src("utils/billingModeView.mjs"));

let passed = 0, failed = 0;
function test(name, fn) {
  try { fn(); console.log(`  ✅ ${name}`); passed++; }
  catch (e) { console.log(`  ❌ ${name}`); console.log(`     ${e.message}`); failed++; }
}

console.log("\nAbrechnungsart — Kundenportal & Adminportal (Paket 4)\n");

// ── A. Auswertung ────────────────────────────────────────────────────────────
console.log("── A. Auswertung ──");

test("(A1) ein unbekannter oder fehlender Wert gilt als Einzelrechnung", () => {
  // Fail-safe: ein Backend vor diesem Paket liefert das Feld gar nicht, und die
  // Oberfläche darf daraus nie eine Sammelabrechnung behaupten.
  for (const u of [undefined, null, {}, { billing_mode: null }, { billing_mode: "" },
                   { billing_mode: "quartalsweise" }, { billing_mode: 7 }, { billing_mode: true }]) {
    assert.equal(billingMode(u), DEFAULT_BILLING_MODE);
    assert.equal(isConsolidatedBilling(u), false);
  }
  assert.equal(billingMode({ billing_mode: "consolidated_7d" }), "consolidated_7d");
  assert.equal(isConsolidatedBilling({ billing_mode: "consolidated_7d" }), true);
});

test("(A2) der Patch trägt GENAU einen Schlüssel und nie einen ungültigen Wert", () => {
  assert.deepEqual(buildBillingModePatch("consolidated_7d"), { billing_mode: "consolidated_7d" });
  assert.deepEqual(buildBillingModePatch("quartalsweise"), { billing_mode: "single" });
  assert.deepEqual(Object.keys(buildBillingModePatch("single")), ["billing_mode"]);
});

test("(A3) es gibt genau EINE Werteliste im Frontend", () => {
  assert.deepEqual(BILLING_MODES, ["single", "consolidated_7d"]);
  for (const [name, s] of [["Profile", profileSrc], ["Abrechnungs-Karte", bmKarteSrc], ["Admin-Sektion", adminSecSrc],
                           ["Admin-API", adminApiSrc], ["Admin-Seite", adminPageSrc]]) {
    assert.ok(!/\["single",\s*"consolidated_7d"\]/.test(s), `${name} darf keine zweite Werteliste führen`);
  }
});

// ── B. Zeitraumdarstellung ───────────────────────────────────────────────────
console.log("\n── B. Zeitraumdarstellung ──");

test("(B1) formatiert nur echte Kalendertage, rät nie eines", () => {
  assert.equal(formatCalendarDayDe("2026-09-03"), "03.09.2026");
  for (const v of [null, undefined, "", "03.09.2026", "2026-9-3", 20260903, {}, []]) {
    assert.equal(formatCalendarDayDe(v), null);
  }
});

test("(B2) ein halber Zeitraum ist keine Aussage", () => {
  assert.equal(periodRangeLabel({ start: "2026-09-03", end: "2026-09-09" }), "03.09.2026 – 09.09.2026");
  assert.equal(periodRangeLabel({ start: "2026-09-03" }), null);
  assert.equal(periodRangeLabel({ end: "2026-09-09" }), null);
  assert.equal(periodRangeLabel(null), null);
});

test("(B3) 0 ist ein gültiger Betrag und wird nie zu „fehlt“", () => {
  const v = consolidatedPeriodView({
    period: { start: "2026-09-03", end: "2026-09-09", invoiceDate: "2026-09-10" },
    shipmentCount: 0, grossAmount: 0, shipmentsInEarlierPeriods: 0, shipments: [],
  });
  assert.equal(v.hasPeriod, true);
  assert.equal(v.shipmentCount, 0);
  assert.equal(v.grossAmount, 0);
  assert.equal(v.invoiceDateLabel, "10.09.2026");
});

test("(B4) eine kaputte oder fehlende Antwort erzeugt keine erfundene Zahl", () => {
  for (const bad of [null, undefined, {}, { period: null }, "kaputt", 42]) {
    const v = consolidatedPeriodView(bad);
    assert.equal(v.hasPeriod, false);
    assert.equal(v.shipmentCount, 0);
    assert.equal(v.grossAmount, 0);
    assert.deepEqual(v.shipments, []);
  }
});

test("(B5) ältere unfakturierte Zeiträume werden mitgezählt, nicht verschwiegen", () => {
  const v = consolidatedPeriodView({
    period: { start: "2026-09-10", end: "2026-09-16", invoiceDate: "2026-09-17" },
    shipmentCount: 2, grossAmount: 25.4, shipmentsInEarlierPeriods: 3, shipments: [{}, {}],
  });
  assert.equal(v.earlierCount, 3);
});

// ── C. Erfolgsbildschirm der Buchung ─────────────────────────────────────────
console.log("\n── C. Erfolgsbildschirm ──");

test("(C1) Sammelabrechnung zeigt KEINE Rechnungsnummer", () => {
  // Es gibt zu dieser Sendung noch keine Rechnung — eine Nummer oder ein Platzhalter
  // wäre eine Behauptung über einen Beleg, den es nicht gibt.
  const n = bookingBillingNotice({ billingMode: "consolidated_7d", invoiceNumber: null, dueDate: null });
  assert.equal(n.consolidated, true);
  assert.equal(n.showsInvoiceNumber, false);
  assert.ok(/Sammelrechnung/.test(n.text));
});

test("(C1b) Testbuchung auf einem Sammelkonto: eigener Testbeleg, keine Sammelrechnung", () => {
  for (const test of [{ testBooking: true }, { invoicingPhase: "test_phase" }]) {
    const n = bookingBillingNotice({ billingMode: "consolidated_7d", invoiceNumber: "TEST-1", ...test });
    assert.deepEqual([n.consolidated, n.showsInvoiceNumber, n.text], [false, true, null]);
  }
  assert.equal(bookingBillingNotice({ billingMode: "consolidated_7d", testBooking: false, invoicingPhase: "regular" }).consolidated, true);
});

test("(C2) Einzelabrechnung zeigt die Nummer — aber nur, wenn es sie gibt", () => {
  assert.equal(bookingBillingNotice({ billingMode: "single", invoiceNumber: "CE-RE26-00001" }).showsInvoiceNumber, true);
  assert.equal(bookingBillingNotice({ billingMode: "single", invoiceNumber: null }).showsInvoiceNumber, false);
  assert.equal(bookingBillingNotice({}).consolidated, false);
  assert.equal(bookingBillingNotice(null).consolidated, false);
});

test("(C3) die Buchungsseite entscheidet das nicht selbst", () => {
  assert.ok(/bookingBillingNotice\(booking\)\.showsInvoiceNumber &&/.test(bookingSrc),
    "die Nummer muss an der zentralen Auswertung hängen");
  assert.ok(!/booking\.billingMode === "consolidated_7d"/.test(bookingSrc),
    "kein zweiter Modusvergleich im JSX");
});

test("(C4) bei Sammelabrechnung steht kein Rechnungs-Zustellhinweis", () => {
  // Er spricht über eine Rechnungs-E-Mail, die es zu dieser Sendung noch nicht gibt. Phase 1 (Variante A): EIN
  // Belegphasen-Hinweis — bei Sammelabrechnung ist es deren Satz, nie ein Rechnungs-Zustellhinweis.
  assert.ok(/hinweis = bookingDocumentNotice\(booking, invoiceDeliveryMode\)/.test(bookingSrc));
  const sammel = bookingDocumentNotice({ billingMode: "consolidated_7d", invoicingPhase: "regular" }, INVOICE_DELIVERY_MODE.PRODUCTION);
  assert.equal(sammel.text, bookingBillingNotice({ billingMode: "consolidated_7d" }).text);
  assert.ok(!/PDF-Anhang|per E-Mail/.test(sammel.text), "Rechnungs-Zustellhinweis bei Sammelabrechnung");
});

// ── D. Profilkarte ───────────────────────────────────────────────────────────
console.log("\n── D. Profilkarte ──");

test("(D1) gespeichert wird über denselben Profil-PATCH wie alle anderen Felder", () => {
  assert.ok(/apiFetch\(`\/kunde\/profil`, \{\s*method: "PATCH",\s*auth: true,\s*body: JSON\.stringify\(buildBillingModePatch\(mode\)\)/.test(bmKarteSrc),
    "keine zweite Speicherstrecke");
  for (const s of [bmKarteSrc, profileSrc]) {
    assert.ok(!/setAdminUserBillingMode|billing-mode/.test(s),
      "das Kundenportal darf den Adminendpunkt nicht aufrufen");
  }
});

test("(D2) bei einem Fehler bleibt keine ungespeicherte Auswahl stehen", () => {
  const slice = schnitt(bmKarteSrc, "const saveBillingMode", "const period = periodData", "(D2) BillingModeCard");
  assert.equal((slice.match(/setBmMode\(serverBmMode\)/g) || []).length, 2,
    "Rückfall auf die Serverwahrheit im Fehler- UND im Ausnahmezweig");
});

test("(D3) die Serverwahrheit gewinnt nach jedem Laden", () => {
  assert.ok(/const serverBmMode = billingMode\(user\);/.test(bmKarteSrc));
  assert.ok(/useEffect\(\(\) => \{ setBmMode\(serverBmMode\); \}, \[serverBmMode\]\);/.test(bmKarteSrc));
});

test("(D4) die Zeitraumvorschau wird NUR bei Sammelabrechnung geholt", () => {
  assert.ok(/if \(serverBmMode !== "consolidated_7d"\) \{ setPeriodData\(null\); setPeriodError\(""\); return undefined; \}/.test(bmKarteSrc),
    "ein Einzelrechnungskonto darf die Anfrage gar nicht erst stellen");
});

test("(D5) ein Ausfall der Vorschau bricht die Karte nicht", () => {
  const slice = schnitt(bmKarteSrc, "const [periodData", "const saveBillingMode", "(D5) BillingModeCard");
  assert.ok(/setPeriodError\(BILLING_MODE_TEXT\.periodLoadError\)/.test(slice));
  assert.ok(/catch \{/.test(slice), "auch ein geworfener Fehler muss abgefangen werden");
  // Und der laufende Abruf darf nach dem Unmount nichts mehr setzen.
  assert.ok(/let alive = true;/.test(slice) && /return \(\) => \{ alive = false; \};/.test(slice));
});

test("(D6) die Vorschau weist sich als Vorschau aus", () => {
  assert.ok(/Vorschau auf den laufenden Zeitraum/.test(BILLING_MODE_TEXT.periodPreviewNote));
  assert.ok(/^Voraussichtlich/.test(BILLING_MODE_TEXT.periodAmountLabel),
    "ein Betrag ohne Vorbehalt sähe aus wie eine feststehende Rechnungssumme");
  assert.ok(/BILLING_MODE_TEXT\.periodPreviewNote/.test(bmKarteSrc));
});

test("(D7) die Karte sagt, was die Umstellung NICHT tut", () => {
  assert.ok(/Bereits gebuchte Sendungen behalten die Abrechnung/.test(BILLING_MODE_TEXT.changeNote));
  assert.ok(/BILLING_MODE_TEXT\.changeNote/.test(bmKarteSrc));
  assert.ok(/BILLING_MODE_TEXT\.changeNote/.test(adminSecSrc), "im Adminportal ebenso");
});

test("(D8) dieselben Primitives wie die Lieferscheinauswahl — kein zweites Bauteil", () => {
  // Premium Control System 2.0 (2026-11-14): beide Karten wählen über dasselbe Auswahlmenü im selben Feldrahmen.
  const dnKarteSrc = strip(src("components/dashboard/DeliveryNoteCard.jsx"));
  for (const karte of [bmKarteSrc, dnKarteSrc]) {
    assert.ok(/<div className="dn-mode-feld">/.test(karte), "der gemeinsame Feldrahmen fehlt");
    assert.ok(/import \{ AuswahlMenue \} from "\.\.\/ui\/AuswahlMenue";/.test(karte), "nicht dasselbe Auswahlbauteil");
  }
  assert.ok(/<AuswahlMenue\s+name="billingMode"/.test(bmKarteSrc));
  assert.ok(!/className="bm-mode-/.test(bmKarteSrc), "keine eigene Auswahlklasse");
});

// ── E. Kundensprache ─────────────────────────────────────────────────────────
console.log("\n── E. Kundensprache ──");

test("(E1) kein technischer Bezeichner im sichtbaren Text", () => {
  // Gemessen an den WERTEN, nicht am Objekt: `consolidated_7d` ist der Schlüssel, unter
  // dem die Texte liegen — er steht nirgends auf dem Bildschirm.
  const collect = (v) => typeof v === "string" ? [v]
    : (v && typeof v === "object" ? Object.values(v).flatMap(collect) : []);
  const visible = collect(BILLING_MODE_TEXT).join(" | ");
  for (const t of ["billing_mode", "consolidated_7d", "invoice_shipments", "Scheduler",
                   "JUMiNGO", "Jumingo", "cron", "period_start"]) {
    assert.ok(!visible.includes(t), `„${t}" gehört nicht in Kundentext`);
  }
});

test("(E2) die Sammelrechnung erklärt ihre sofortige Fälligkeit", () => {
  const hint = BILLING_MODE_TEXT.options.consolidated_7d.hint;
  assert.ok(/sofort fällig/i.test(hint));
  assert.ok(/Zahlungsaufschub/.test(hint), "der Grund gehört dazu, sonst wirkt es wie eine Verschärfung");
  // Die DAUER des Zahlungsziels ist unverändert 7 Tage; geändert hat sich allein der
  // Bezugspunkt — die Frist läuft ab Rechnungserhalt statt ab Rechnungsdatum.
  const einzel = BILLING_MODE_TEXT.options.single.hint;
  assert.ok(/7 Tagen/.test(einzel), "die Einzelrechnung nennt weiterhin ihr Zahlungsziel");
  assert.ok(/nach Rechnungserhalt/.test(einzel), "der Fristbeginn fehlt");
  assert.ok(!/nach Rechnungsdatum/.test(einzel), "der alte Fristbeginn steht noch");
  // Auch die Sammelrechnung bezieht ihre sofortige Fälligkeit auf den Erhalt.
  assert.ok(/Rechnungserhalt/.test(hint), "die Sammelrechnung nennt den Bezugspunkt nicht");
});

// ── F. Adminportal ───────────────────────────────────────────────────────────
console.log("\n── F. Adminportal ──");

test("(F1) der Adminendpunkt sendet AUSSCHLIESSLICH den Modus", () => {
  const slice = adminApiSrc.slice(adminApiSrc.indexOf("export function setAdminUserBillingMode"));
  assert.ok(/body: JSON\.stringify\(\{ billingMode \}\)/.test(slice));
  assert.ok(!/userId:|adminId|confirmedBy/.test(slice.slice(0, slice.indexOf("}"))));
  assert.ok(/if \(!ADMIN_BILLING_MODES\.includes\(billingMode\)\)/.test(slice),
    "ein ungültiger Wert wird gar nicht erst gesendet");
});

test("(F2) der manuelle Lauf nimmt keine Parameter entgegen", () => {
  const slice = adminApiSrc.slice(adminApiSrc.indexOf("export function runConsolidatedInvoicing"));
  assert.ok(/export function runConsolidatedInvoicing\(\)/.test(slice),
    "kein Konto und kein Stichtag von außen");
  assert.ok(!/body:/.test(slice.slice(0, 320)));
});

test("(F3) die Adminkarte entscheidet nichts — sie zeigt nur an", () => {
  assert.ok(!/apiFetch|fetch\(/.test(adminSecSrc), "der Request gehört in die Seite, nicht in die Karte");
  assert.ok(/onChange && onChange\(e\.target\.value\)/.test(adminSecSrc));
});

test("(F4) der Zustand ist doppelt codiert, nie allein farblich", () => {
  // Redesign 2026-10: das Badge-Primitive zeichnet keinen Zierpunkt mehr
  // (primitives.css). Der Zustand steht als WORT in einem neutralen Badge —
  // Text und Badgeform, nie Farbe allein; ein eigener Punkt käme nicht zurück.
  assert.ok(/badge badge--neutral/.test(adminSecSrc));
  assert.equal(/badge-dot/.test(adminSecSrc), false, "der Badge trägt wieder einen Zierpunkt");
  assert.ok(/\{opt\.label\}/.test(adminSecSrc), "der Badge trägt Text, nicht nur einen Punkt");
});

test("(F5) ein No-Op erzeugt keine Erfolgsmeldung", () => {
  assert.ok(/if \(bmBusy \|\| !user \|\| next === readBillingMode\(user\)\) return;/.test(adminPageSrc));
});

test("(F6) übernommen wird die Serverwahrheit, nicht der lokal gewählte Wert", () => {
  assert.ok(/setUser\(\(prev\) => \(prev \? \{ \.\.\.prev, billing_mode: d\.billingMode \} : prev\)\);/.test(adminPageSrc));
});

// ── G. Grenzen ───────────────────────────────────────────────────────────────
console.log("\n── G. Grenzen ──");

test("(G1) das Frontend rechnet keinen Zeitraum und keinen Betrag", () => {
  assert.ok(!/86400000|setDate\(|addDays|Date\.now\(\)/.test(viewSrc),
    "kein Datumsrechnen im Frontend — Zeiträume kommen fertig vom Server");
  assert.ok(!/\* 0\.19|vatRate|markup/i.test(viewSrc), "keine Preis- oder Steuerlogik");
});

test("(G2) der Vorschau-Endpunkt ist read-only und ohne Konto-ID", () => {
  const slice = clientSrc.slice(clientSrc.indexOf("export async function getCurrentConsolidatedPeriod"));
  assert.ok(/apiFetch\(`\/kunde\/consolidated-invoice\/current`, \{ auth: true \}\)/.test(slice));
  assert.ok(!/method: "POST"|method: "PUT"|method: "DELETE"/.test(slice.slice(0, 400)));
  assert.ok(!/\$\{userId\}|user\.id/.test(slice.slice(0, 400)),
    "das Konto steht im JWT — eine ID im Pfad wäre eine zweite Zugriffsklasse");
});

test("(G3) nichts wird persistiert", () => {
  for (const [name, s] of [["view", viewSrc], ["Profile", profileSrc], ["Abrechnungs-Karte", bmKarteSrc], ["Admin-Sektion", adminSecSrc]]) {
    assert.ok(!/localStorage|sessionStorage/.test(s), `${name} darf die Abrechnungsart nicht speichern`);
  }
});

// ── H. Wählbarkeit der Sammelabrechnung ──────────────────────────────────────
console.log("\n── H. Wählbarkeit der Sammelabrechnung ──");

const konto = (billing_mode, billingCapabilities) => ({ billing_mode, billingCapabilities });

test("(H1) P5: auch mit Fähigkeit wählt ein Einzelrechnungskonto die Sammelrechnung NICHT direkt — es beantragt sie", () => {
  const u = konto("single", { consolidated7dAvailable: true });
  assert.equal(consolidatedBillingAvailable(u), true);
  assert.equal(billingModeOptionSelectable(u, "consolidated_7d"), false);
  assert.equal(billingModeOptionSelectable(u, "single"), true);
});

test("(H2) Fähigkeit false: die Sammelrechnung ist NICHT neu wählbar, die Einzelrechnung schon", () => {
  const u = konto("single", { consolidated7dAvailable: false });
  assert.equal(billingModeOptionSelectable(u, "consolidated_7d"), false);
  assert.equal(billingModeOptionSelectable(u, "single"), true);
});

test("(H3) Fähigkeit fehlt oder ist unscharf: fail-closed — nie „verfügbar“", () => {
  for (const cap of [undefined, null, {}, { consolidated7dAvailable: "true" }, { consolidated7dAvailable: 1 },
                     { consolidated7dAvailable: null }, "true", true]) {
    const u = konto("single", cap);
    assert.equal(consolidatedBillingAvailable(u), false, JSON.stringify(cap));
    assert.equal(billingModeOptionSelectable(u, "consolidated_7d"), false, JSON.stringify(cap));
  }
  assert.equal(consolidatedBillingAvailable(undefined), false);
  assert.equal(billingModeOptionSelectable({ billing_mode: "single" }, "quartalsweise"), false);
});

test("(H4) Bestandskonto mit Sammelrechnung: bleibt wählbar und sichtbar, der Rückweg auf Einzelrechnung ist frei", () => {
  const u = konto("consolidated_7d", { consolidated7dAvailable: false });
  assert.equal(billingMode(u), "consolidated_7d", "das Bestandskonto wird nie umgedeutet");
  assert.equal(billingModeOptionSelectable(u, "consolidated_7d"), true);
  assert.equal(billingModeOptionSelectable(u, "single"), true);
  // Nach dem Wechsel ist die Sammelrechnung wieder ein NEUER Wechsel — nur auf Antrag, auch mit Fähigkeit.
  assert.equal(billingModeOptionSelectable(konto("single", { consolidated7dAvailable: false }), "consolidated_7d"), false);
  assert.equal(billingModeOptionSelectable(konto("single", { consolidated7dAvailable: true }), "consolidated_7d"), false);
  assert.ok(/neuer Antrag nötig/.test(BILLING_MODE_TEXT.switchBackNote), "der Rückweg nennt seine Folge nicht");
});

test("(H5) die Karte sperrt die Option und sendet keinen Auswahlversuch, der abgelehnt würde", () => {
  assert.ok(/const selectable = billingModeOptionSelectable\(user, mode\);/.test(bmKarteSrc));
  // Die Option im Auswahlmenü: gesperrt (wählbar nur mit Fähigkeit des Kontos), der Grund steht an ihr.
  assert.ok(/disabled: !selectable \|\| \(bmSaving && bmMode !== mode\),/.test(bmKarteSrc), "die Option wird nicht gesperrt");
  assert.ok(/hint: selectable \? undefined : BILLING_MODE_TEXT\.consolidatedByRequest,/.test(bmKarteSrc));
  const save = schnitt(bmKarteSrc, "const saveBillingMode", "const period = periodData", "(H5) BillingModeCard");
  assert.ok(/if \(bmSaving \|\| mode === serverBmMode \|\| !billingModeOptionSelectable\(user, mode\)\) return;/.test(save));
  assert.ok(/serverBmMode === "consolidated_7d" && !verfuegbar/.test(bmKarteSrc),
    "das Bestandskonto erfährt nicht, dass es ohne verfügbare Sammelrechnung nicht buchen kann");
  assert.ok(/const verfuegbar = consolidatedBillingAvailable\(user\);/.test(bmKarteSrc));
  assert.ok(/serverBmMode === "consolidated_7d" && \(\s*<p className="field-hint mt-8" id="bm-switch-back-note">\{BILLING_MODE_TEXT\.switchBackNote\}/.test(bmKarteSrc),
    "ein Sammelkonto erfährt vor dem Rückweg nicht, dass danach ein neuer Antrag nötig ist");
});

test("(H6) die Fähigkeit kommt aus /kundenbereich — eine Quelle, in das User-Objekt gefaltet", () => {
  const authSrc = strip(src("context/AuthContext.jsx"));
  assert.ok(/const billing = d\?\.billingCapabilities \?\? u\.billingCapabilities \?\? null;/.test(authSrc));
  assert.ok(/billingCapabilities: billing \}/.test(authSrc));
  assert.ok(!/CONSOLIDATED_INVOICING/.test(viewSrc + bmKarteSrc + authSrc), "das Frontend kennt keinen Serverschalter");
});

test("(H7) BEL-4: die 422 BILLING_MODE_UNAVAILABLE der Buchung führt ins Profil — nicht in den Adresszweig", () => {
  assert.equal(BILLING_MODE_UNAVAILABLE_CODE, "BILLING_MODE_UNAVAILABLE");
  const zweig = schnitt(bookingSrc, "if (r.status === 400 || r.status === 422) {", "setAddressError(", "(H7) Buchungszweig");
  const profil = zweig.indexOf('d?.code === "BUSINESS_PROFILE_INCOMPLETE"');
  const abrechnung = zweig.indexOf("d?.code === BILLING_MODE_UNAVAILABLE_CODE");
  const neuberechnen = zweig.indexOf("fordertNeuberechnung(d)");
  assert.ok(profil >= 0 && abrechnung > profil && neuberechnen > abrechnung,
    "der Abrechnungszweig steht nicht vor den Feld-, Zoll- und Adresszweigen");
  // Der Text des Servers nennt den Weg; ohne lesbaren Text der eigene Ersatztext — nie der Adressfehler.
  assert.ok(/setBillingModeHint\(asStr\(customerText\(d\)\) \|\| BILLING_MODE_TEXT\.bookingUnavailable\);/.test(zweig));
  assert.ok(/setBillingModeHint\(""\);/.test(bookingSrc), "ein neuer Buchungsversuch setzt den Hinweis nicht zurück");
  assert.ok(/billingModeHint=\{billingModeHint\}/.test(bookingSrc));
  const flaeche = schnitt(bookingSrc, "{billingModeHint && (", "</button>", "(H7) Hinweisfläche");
  assert.ok(/id="booking-billing-mode-unavailable"/.test(flaeche));
  assert.ok(/onClick=\{onNavigateProfile\}/.test(flaeche), "der Weg ins Profil fehlt am Hinweis");
  assert.ok(/Abrechnung im Profil ändern/.test(flaeche));
  assert.ok(/Einzelrechnung/.test(BILLING_MODE_TEXT.bookingUnavailable));
  // Die Profilkarte sagt dem Bestandskonto dieselbe Folge, bevor es bucht.
  assert.ok(/erst nach einem Wechsel zur Einzelrechnung buchen/.test(BILLING_MODE_TEXT.consolidatedKeptNote));
});

test("(H8) Speichern sperrt nur die übrigen Optionen — die gewählte behält den Tastaturfokus", () => {
  // Ein gesperrtes `fieldset` sperrte auch das fokussierte Optionsfeld; der Browser setzte den
  // Fokus auf die Seite zurück (Browserbeleg: tests/e2e/billingMode.test.mjs, B12). Dasselbe
  // Muster gilt für die Lieferscheinauswahl — seit 2026-11-14 am Auswahlmenü: Während des Speicherns
  // bleibt der Auslöser bedienbar (nur `busy`), gesperrt sind allein die übrigen Optionen.
  const dnKarteSrc = strip(src("components/dashboard/DeliveryNoteCard.jsx"));
  for (const [name, karte, saving, wahl] of [
    ["BillingModeCard", bmKarteSrc, "bmSaving", "bmMode"],
    ["DeliveryNoteCard", dnKarteSrc, "dnSaving", "dnMode"],
  ]) {
    const menue = karte.match(/<AuswahlMenue\b[^>]*\/>/);
    assert.ok(menue, `${name}: das Auswahlmenü fehlt`);
    assert.ok(new RegExp(`busy=\\{${saving}\\}`).test(menue[0]), `${name}: das Speichern ist am Feld nicht zu erkennen`);
    assert.ok(!/\bdisabled=/.test(menue[0]), `${name}: ein gesperrtes Feld nimmt der Auswahl den Fokus`);
    assert.ok(!/<fieldset[^>]*disabled/.test(karte), `${name}: gesperrtes fieldset nimmt der Auswahl den Fokus`);
    assert.ok(new RegExp(`disabled: (?:!selectable \\|\\| )?\\(?${saving} && ${wahl} !== mode\\)?,`).test(karte),
      `${name}: während des Speicherns müssen die übrigen Optionen gesperrt bleiben`);
    assert.ok(new RegExp(`if \\(${saving} \\|\\|`).test(karte), `${name}: die Doppelspeichersperre im Handler fehlt`);
  }
});

console.log(`\n${"═".repeat(50)}`);
console.log(`${passed} bestanden, ${failed} fehlgeschlagen`);
console.log(`${"═".repeat(50)}\n`);
if (failed > 0) process.exit(1);
