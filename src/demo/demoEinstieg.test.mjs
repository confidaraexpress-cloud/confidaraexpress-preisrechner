import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DEMO_BEISPIELSENDUNG, demoBeispielvergleich, demoEinstieg, leseDemoZiel } from "./demoEinstieg.mjs";
import { DEMO_ZIELE } from "./demoZiele.mjs";
import { demoAntwort, demoZuruecksetzen } from "./demoBackend.mjs";
import { shippingContactErrors, shipmentPackageErrors } from "../utils/newShipmentForm.mjs";
import { getCalculatorErrors } from "../utils/calculatorValidation.mjs";

beforeEach(() => demoZuruecksetzen());
const holen = async (pfad, methode = "GET", body) => {
  const r = await demoAntwort(new URL(`https://demo.invalid${pfad}`), { method: methode, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, daten: await r.json() };
};
const UEBERSICHT = { zu: "/dashboard", state: null };

test("jede Karte des Preisrechners hat ihr Ziel, und nur Kartenkennungen gelten", () => {
  for (const kennung of Object.keys(DEMO_ZIELE)) {
    assert.equal(leseDemoZiel(`?ziel=${kennung}`), kennung);
    const { zu, state } = demoEinstieg(`?ziel=${kennung}`);
    assert.ok(state, `${kennung} führt in einen vorbereiteten Bereich`);
    assert.ok(["/dashboard", "/calculator", "/booking"].includes(zu), kennung);
  }
});

test("unbekannte, leere, doppelte und manipulierte Werte führen ohne Echo auf die Übersicht", () => {
  for (const search of ["", "?ziel=", "?ziel=unbekannt", "?ziel=BUCHUNG", "?ziel=buchung%20", "?ziel=buchung&ziel=buchung", "?ziel=buchung&ziel=bestand",
    "?ziel=__proto__", "?ziel=constructor", "?ziel=toString", "?ziel=hasOwnProperty", "?ziel=%3Cscript%3Ealert(1)%3C/script%3E", "?ziel=//evil.example",
    "?ziel=../../admin", "?ziel=falsch&page=invoices", "?Ziel=buchung", "?page=", "?page=admin", "?page=__proto__", "?page=invoices&page=stock"]) {
    assert.deepEqual(demoEinstieg(search), UEBERSICHT, search);
  }
});

test("?page= übernimmt nur Bereiche des Dashboards mit ihrem eigenen Zusatzparameter", () => {
  assert.equal(demoEinstieg("?page=invoices").zu, "/dashboard?page=invoices");
  assert.equal(demoEinstieg("?page=support&ticket=12").zu, "/dashboard?page=support&ticket=12");
  assert.equal(demoEinstieg("?page=invoices&ticket=12&x=%3Cb%3E").zu, "/dashboard?page=invoices");
  assert.equal(demoEinstieg("?page=movements&product=abc").zu, "/dashboard?page=movements");
});

test("Tarifvergleich: 4 kg von 70173 nach 10115 mit mindestens drei buchbaren Angeboten und gültigem Formular", () => {
  const v = demoBeispielvergleich();
  assert.deepEqual([v.form.from_zip, v.form.to_zip, v.form.weight, v.form.length, v.form.width, v.form.height], ["70173", "10115", "4", "30", "20", "15"]);
  assert.deepEqual(getCalculatorErrors(v.form), { banner: null, fieldErrors: {} });
  assert.ok(v.tariffs.filter((t) => t.bookable).length >= 3);
  assert.ok(new Set(v.tariffs.map((t) => t.publicCarrierId)).size >= 3);
});

test("Buchung: UPS mit vollständigen Adressen, bis zur Bestätigung buchbar", async () => {
  const { zu, state } = demoEinstieg("?ziel=buchung");
  assert.equal(zu, "/booking");
  assert.equal(state.tariff.publicCarrierId, "ups");
  for (const p of ["s", "r"]) assert.deepEqual(shippingContactErrors(state.form, p), {}, p);
  assert.deepEqual(shipmentPackageErrors(state.form), {});
  assert.ok(Number(state.form.declaredGoodsValue) > 0 && state.form.declaredContent);
  const r = await holen("/api/jumingo/book", "POST", { offerId: state.tariff.offerId, price_final: state.tariff.finalPrice, weight: 4 });
  assert.equal(r.status, 201);
  assert.equal(r.daten.amount, state.tariff.finalPrice);
});

test("Beispielsendung: Dokument und Verlauf gehören zu derselben Sendung", async () => {
  assert.equal(demoEinstieg("?ziel=versanddokumente").state.dokumente, DEMO_BEISPIELSENDUNG.id);
  assert.equal(demoEinstieg("?ziel=sendungsverfolgung").state.nummer, DEMO_BEISPIELSENDUNG.nummer);
  const { daten } = await holen(`/kunde/shipments?id=${DEMO_BEISPIELSENDUNG.id}`);
  assert.equal(daten.shipments[0].tracking_number, DEMO_BEISPIELSENDUNG.nummer);
  assert.equal(daten.shipments[0].customer_status, "delivered");
});
