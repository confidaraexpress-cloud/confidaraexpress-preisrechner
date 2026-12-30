// Kundenportal, Arbeitsebene 2026-12-29: Sprungziele auf eine einzelne Sendung, Buchungsdatum, Kundenstand und Inhalt
// im Auftragsdetail, die mobile Gruppe seltener Optionen, die Kopfsuche auf schmalen Bildschirmen und die Bühne.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { shipmentIdOf, confirmedSingleShipment, shipmentHref } from "./shipmentIdFilter.mjs";
import { sendungsdatum } from "./shipmentDateView.mjs";
import { orderShipmentStatus, orderShipmentItems, hasReleasedQuantity } from "./inventoryOrdersView.mjs";
import { customerShipmentStatus } from "./customerShipmentStatus.mjs";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");

test("1 — eine Sendung in der Adresse: nur eine positive Ganzzahl gilt, alles andere öffnet die ganze Liste", () => {
  assert.equal(shipmentIdOf("899"), 899);
  assert.equal(shipmentIdOf(7), 7);
  for (const w of [0, -1, 1.5, "0", "01", "7 ", "7&kpi=active", "abc", "", null, undefined, {}, "9".repeat(16)]) assert.equal(shipmentIdOf(w), null, String(w));
  assert.equal(shipmentHref(899), "/dashboard?page=shipments&id=899");
  assert.equal(shipmentHref("x"), "/dashboard?page=shipments");
});

test("2 — die Liste zeigt eine einzelne Sendung nur, wenn der Server genau diesen Filter bestätigt", () => {
  const zeile = { id: 899 };
  assert.deepEqual(confirmedSingleShipment({ shipments: [zeile], filter: { id: 899, total: 1 } }, 899), [zeile]);
  assert.deepEqual(confirmedSingleShipment({ shipments: [], filter: { id: 899, total: 0 } }, 899), []);
  // Ein älterer Server kennt ?id= nicht und liefert die ganze Liste: Sie darf nie unter dem Filter stehen.
  assert.equal(confirmedSingleShipment({ shipments: [zeile, { id: 898 }] }, 899), null);
  assert.equal(confirmedSingleShipment({ shipments: [{ id: 898 }], filter: { id: 899 } }, 899), null);
  assert.equal(confirmedSingleShipment({ shipments: [zeile], filter: { id: 898 } }, 899), null);
  for (const b of [null, "", {}, { shipments: null }]) assert.equal(confirmedSingleShipment(b, 899), null);
});

test("3 — „Gebucht am“ steht nur mit dem Buchungszeitpunkt, sonst heißt das Datum „Angelegt am“; Kalendertag in Berlin", () => {
  assert.deepEqual(sendungsdatum({ created_at: "2026-06-01T08:00:00Z", booked_at: "2026-06-03T22:30:00Z" }),
    { gebucht: true, label: "Gebucht am", wert: "04.06.2026", zeitpunkt: "2026-06-03T22:30:00Z" });
  assert.equal(sendungsdatum({ created_at: "2026-06-01T08:00:00Z" }).label, "Angelegt am");
  assert.equal(sendungsdatum({ created_at: "2026-06-01T08:00:00Z", booked_at: null }).wert, "01.06.2026");
  assert.equal(sendungsdatum({ createdAt: "2026-12-31T23:30:00Z", bookedAt: "2026-12-31T23:30:00Z" }).wert, "01.01.2027", "Auftragsdetail: camelCase");
  assert.equal(sendungsdatum({}), null);
  assert.equal(sendungsdatum(null), null);
});

test("4 — Auftragsdetail: dieselbe Statusanzeige wie die Sendungsliste, ohne Kundenstand der Buchungsstatus", () => {
  const neu = orderShipmentStatus({ status: "booked", customerStatus: "in_transit", isDelayed: true, isTestBooking: false, trackingStale: false });
  assert.deepEqual(customerShipmentStatus(neu),
    customerShipmentStatus({ status: "booked", customer_status: "in_transit", is_delayed: true, is_test_booking: false, tracking_stale: false }));
  assert.deepEqual(customerShipmentStatus(orderShipmentStatus({ status: "booked" })), customerShipmentStatus({ status: "booked" }));
});

test("5 — Inhalt je Sendung: Menge und Artikel; fehlt das Feld, fehlt die Spalte statt einer leeren Aussage", () => {
  assert.deepEqual(orderShipmentItems({ items: [{ sku: "A-1", name: "Ventil", quantity: 4 }, { sku: "B-2", quantity: "2" }] }).map(({ menge, name }) => [menge, name]), [[4, "Ventil"], [2, "B-2"]]);
  assert.deepEqual(orderShipmentItems({ items: [{ name: "Ventil", quantity: 0 }, { name: "X", quantity: "viele" }, null] }), []);
  assert.equal(orderShipmentItems({}), null);
  assert.equal(orderShipmentItems(null), null);
  assert.equal(hasReleasedQuantity([{ releasedQuantity: 0 }, { releasedQuantity: 2 }]), true);
  for (const l of [[{ releasedQuantity: 0 }], [{}], [], null]) assert.equal(hasReleasedQuantity(l), false);
});

test("6 — seltene Optionen: Der Kopf nennt Abweichungen in Worten, ein Fehler öffnet die Gruppe, der Inhalt bleibt im Dokument", () => {
  const gruppe = ohneKommentare(lies("components/ui/OptionenGruppe.jsx"));
  assert.match(gruppe, /aria-expanded=/);
  assert.match(gruppe, /Bitte Angaben prüfen/);
  assert.match(gruppe, /if \(erzwungen && !auf\) setAuf\(true\);/, "die Gruppe schließt sich beim Korrigieren unter den Händen");
  assert.ok(!/\{offen && /.test(gruppe), "zugeklappt verschwindet der Inhalt aus dem Dokument und verliert Eingaben");
  const css = ohneKommentare(lies("styles/kunde-arbeit.css"));
  const schmal = css.slice(css.indexOf(".ce-optgruppe-kopf { display: none; }"));
  assert.match(schmal, /@media \(max-width: 860px\) \{[\s\S]*\.ce-optgruppe\[data-offen="false"\] > \.ce-optgruppe-inhalt \{ display: none; \}/);
  assert.match(schmal, /\.calc-filter-bar\[data-weitere="zu"\] > \[data-weiterer-filter\] \{ display: none; \}/);
  // Das Versanddatum ist Pflicht und kostenrelevant: Es steht nie in der Gruppe.
  const leiste = ohneKommentare(lies("components/offers/ShipmentFilterBar.jsx"));
  assert.equal((leiste.match(/data-weiterer-filter/g) || []).length, 4, "nicht genau die vier seltenen Filter");
  const vorKopf = leiste.slice(leiste.indexOf('className="calc-filter-bar'), leiste.indexOf("<OptionenKopf"));
  assert.match(vorKopf, /Versanddatum/, "das Versanddatum steht nicht vor der Gruppe");
  assert.ok(!/data-weiterer-filter/.test(vorKopf), "vor dem Gruppenkopf steht ein seltener Filter");
});

test("7 — Kopfsuche: je Kopfleiste genau ein Knopf, dieselbe Suche, nie zwei gleichzeitig sichtbar", () => {
  const knopf = ohneKommentare(lies("components/layout/KopfsucheKnopf.jsx"));
  assert.match(knopf, /<KundenSuche /, "eine zweite Fassung der Suche ist entstanden");
  assert.match(knopf, /createPortal\(/);
  assert.match(knopf, /aria-label="Suchen"/);
  for (const datei of ["pages/DashboardPage.jsx", "components/layout/DashboardLayout.jsx"]) {
    const s = ohneKommentare(lies(datei));
    for (const ort of ["leiste", "kopf"]) assert.equal((s.match(new RegExp(`<KopfsucheKnopf [^>]*ort="${ort}"`, "g")) || []).length, 1, `${datei}: ${ort}`);
  }
  const css = ohneKommentare(lies("styles/kunde-arbeit.css"));
  assert.match(css, /@media \(min-width: 861px\) and \(max-width: 1023px\) \{\s*:root\[data-ce-bereich="kunde"\] \.ce-suche-knopf--kopf \{ display: inline-flex; \}\s*\}/);
});

test("8 — das Paket auf der Bühne läuft genau die gezeichnete helle Linie entlang und ruht mit dem gemeinsamen Schalter", () => {
  const module = ohneKommentare(lies("components/dashboard/OverviewModules.jsx"));
  const css = ohneKommentare(lies("styles/kunde-arbeit.css"));
  const linie = (module.match(/className="ov-carrier-route-hell" d="([^"]+)"/) || [])[1];
  const bahn = (css.match(/offset-path: path\("(M120[^"]+)"\)/) || [])[1];
  assert.ok(linie, "die helle Linie fehlt");
  assert.equal(bahn, linie, "Bahn und Linie laufen auseinander");
  assert.match(module, /className="ov-carrier-fracht rs-nacht" ref=\{lebendig\} data-lebt=""/, "der Lauf hängt nicht am gemeinsamen Schalter für Bewegung");
  assert.equal((css.match(/@keyframes /g) || []).length, 1, "mehr als eine wiederkehrende Bewegung im Kundenbereich");
});

test("9 — Rechnungen: Jede Antwort gehört zu einem Lauf, eine überholte wird verworfen; der Filter gilt nur bestätigt", () => {
  const hook = ohneKommentare(lies("hooks/useRechnungen.js"));
  assert.match(hook, /const invoicesReq = useRef\(0\);/);
  assert.ok((hook.match(/seq !== (invoicesReq|filterReq|zaehler)\.current/g) || []).length >= 5, "ein Abrufweg prüft seinen Lauf nicht");
  assert.match(hook, /const seite = confirmedInvoicePage\(d, key\);/);
  // Folgeseiten prüft dieselbe Regel wie die erste Seite: Status, Währung und Trefferzahl müssen bestätigt sein.
  assert.match(hook, /const seite = confirmedInvoicePage\(d, filter\);\s*if \(!seite\) throw/, "eine Folgeseite ohne Bestätigung würde angehängt");
  assert.match(hook, /\/kunde\/invoices\?\$\{query\}/);
});
