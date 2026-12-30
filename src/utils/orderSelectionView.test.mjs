// Mengenwahl eines Auftrags: Zeilen, Prüfung, Rest, Zusammenfassung und Übergabe an „Neue Sendung“.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  selectionRows, initialSelection, selectionOutdated, reviewSelection, selectionItems, selectionSummary, selectionContentText,
} from "./orderSelectionView.mjs";
import { mapOrderPrefillToShipment, weightAfterSelection, inventoryOriginNotice } from "./inventoryShipmentHandoff.mjs";

const PREFILL = {
  partialSelection: true,
  order: { id: "7", orderNumber: "CE-AU26-00001", customerReference: null },
  recipient: { company: "Muster GmbH", streetAndNumber: "Musterweg 1", postalCode: "10115", city: "Berlin", country: "DE" },
  suggestedWeightKg: 7.5, weightComplete: true,
  items: [
    { orderItemId: "5", productId: "11", quantity: 10, orderedQuantity: 12, shippedQuantity: 2, inBooking: false, sku: "A-1", name: "Artikel A", unitWeightKg: 0.5 },
    { orderItemId: "6", productId: "12", quantity: 5, orderedQuantity: 5, shippedQuantity: 0, inBooking: false, sku: "B-1", name: "Artikel B", unitWeightKg: 0.5 },
  ],
};
const zeilen = selectionRows(PREFILL);
const pruefe = (a, b = { on: false, amount: "5" }) => reviewSelection(zeilen, { 5: a, 6: b });

test("Zeilen nur, wenn der Server eine Auswahl verarbeitet", () => {
  assert.deepEqual(zeilen[0], { id: "5", name: "Artikel A", sku: "A-1", ordered: 12, shipped: 2, open: 10, inBooking: false });
  for (const alt of [undefined, false, "true", 1]) assert.equal(selectionRows({ ...PREFILL, partialSelection: alt }), null);
  assert.equal(selectionRows(null), null);
});

test("Startzustand: der ganze Rest; eine laufende Buchung ist nicht wählbar", () => {
  assert.deepEqual(initialSelection(zeilen), { 5: { on: true, amount: "10" }, 6: { on: true, amount: "5" } });
  const gesperrt = selectionRows({ ...PREFILL, items: [{ ...PREFILL.items[0], inBooking: true }, PREFILL.items[1]] });
  assert.equal(initialSelection(gesperrt)[5].on, false);
  const r = reviewSelection(gesperrt, { 5: { on: true, amount: "10" }, 6: { on: true, amount: "5" } });
  assert.deepEqual([r.positions, r.units, r.openAfter], [1, 5, 10], "eine gesperrte Position zählt nie mit");
});

test("Eine frühere Auswahl desselben Auftrags kommt zurück; eine Änderung am Auftrag wird genannt", () => {
  const frueher = [{ orderItemId: "5", quantity: 4, expectedOpen: 10 }];
  assert.deepEqual(initialSelection(zeilen, frueher), { 5: { on: true, amount: "4" }, 6: { on: false, amount: "5" } });
  assert.equal(selectionOutdated(zeilen, frueher), false);
  assert.equal(selectionOutdated(zeilen, [{ orderItemId: "5", quantity: 4, expectedOpen: 14 }]), true);
  assert.equal(selectionOutdated(zeilen, [{ orderItemId: "99", quantity: 4, expectedOpen: 4 }]), true, "Position inzwischen erledigt");
  assert.equal(selectionOutdated(zeilen, null), false);
});

test("Pflichtfall: vier von zehn, die zweite Position bleibt zurück", () => {
  const r = pruefe({ on: true, amount: "4" });
  assert.deepEqual([r.ok, r.positions, r.units, r.openAfter], [true, 1, 4, 11]);
  assert.equal(r.rows[0].remaining, 6);
  assert.deepEqual(selectionItems(r), [{ orderItemId: "5", quantity: 4, expectedOpen: 10, name: "Artikel A", sku: "A-1" }]);
  assert.deepEqual(selectionSummary(r), { content: "4 × Artikel A", rest: "Im Auftrag bleiben 11 Einheiten offen." });
});

test("leer, null, negativ, gebrochen, Text und zu viel: Fehler am Feld, keine Auswahl", () => {
  for (const [wert, satz] of [["", /Menge ein/], ["  ", /Menge ein/], ["0", /größer null/], ["-1", /ganze Zahl/], ["1,5", /ganze Zahl/], ["4.0", /ganze Zahl/],
    ["vier", /ganze Zahl/], ["1e1", /ganze Zahl/], ["11", /^Höchstens 10 sind noch offen\.$/], ["99999999", /ganze Zahl/]]) {
    const r = pruefe({ on: true, amount: wert }, { on: true, amount: "5" });
    assert.match(r.rows[0].error, satz, wert);
    assert.deepEqual([r.ok, selectionItems(r)], [false, null], wert);
    assert.deepEqual(selectionSummary(r), { content: null, rest: "Bitte prüfen Sie die markierten Mengen." });
  }
  assert.equal(pruefe({ on: false, amount: "999" }, { on: true, amount: "1" }).ok, true, "eine abgewählte Position wird nicht geprüft");
  const nichts = pruefe({ on: false, amount: "10" });
  assert.deepEqual([nichts.ok, selectionItems(nichts), selectionSummary(nichts).rest], [false, null, "Bitte wählen Sie mindestens eine Position."]);
});

test("Zusammenfassung: Einzahl, Vollversand, höchstens drei Namen", () => {
  assert.equal(selectionSummary(pruefe({ on: true, amount: "9" }, { on: true, amount: "5" })).rest, "Im Auftrag bleibt 1 Einheit offen.");
  const alles = selectionSummary(pruefe({ on: true, amount: "10" }, { on: true, amount: "5" }));
  assert.deepEqual(alles, { content: "10 × Artikel A und 5 × Artikel B", rest: "Danach ist im Auftrag nichts mehr offen." });
  const p = (n) => ({ quantity: 1, name: `T${n}` });
  assert.equal(selectionContentText([p(1), p(2), p(3), p(4)]), "1 × T1, 1 × T2, 1 × T3 und 1 weiterer Artikel");
  assert.equal(selectionContentText([p(1), p(2), p(3), p(4), p(5)]), "1 × T1, 1 × T2, 1 × T3 und 2 weitere Artikel");
  assert.equal(selectionContentText([]), "");
  assert.equal(selectionContentText(undefined), "");
});

test("Übergabe: Lagerbezug, Hinweis und Gewicht folgen der Auswahl; ohne Auswahl bleibt alles beim Vollversand", () => {
  const items = selectionItems(pruefe({ on: true, amount: "4" }));
  const teil = mapOrderPrefillToShipment(PREFILL, items);
  assert.deepEqual(teil.inventory, { orderId: "7", orderNumber: "CE-AU26-00001", items });
  assert.equal(teil.form.weight, "2");
  assert.equal(inventoryOriginNotice(teil.inventory), "Versand aus Auftrag CE-AU26-00001: 4 × Artikel A. Bitte Paketdaten prüfen und ergänzen.");
  const voll = mapOrderPrefillToShipment(PREFILL);
  assert.deepEqual([voll.inventory, voll.form.weight], [{ orderId: "7", orderNumber: "CE-AU26-00001" }, "7.5"]);
  const ohneGewicht = { ...PREFILL, items: [{ ...PREFILL.items[0], unitWeightKg: null }, PREFILL.items[1]] };
  assert.ok(!("weight" in mapOrderPrefillToShipment(ohneGewicht, items).form), "fehlt ein Stückgewicht, gibt es keinen Vorschlag");
});

test("Geänderte Mengen: das Gewicht folgt nur, solange der frühere Vorschlag im Feld steht", () => {
  const items = (n) => selectionItems(pruefe({ on: true, amount: String(n) }));
  const neu = mapOrderPrefillToShipment(PREFILL, items(6));
  const mitVier = { orderId: "7", items: items(4) };
  assert.equal(weightAfterSelection("2", mitVier, neu), "3");
  assert.equal(weightAfterSelection("", mitVier, neu), "3");
  assert.equal(weightAfterSelection("2.8", mitVier, neu), "2.8", "ein eigenes Gewicht (mit Verpackung) bleibt");
  assert.equal(weightAfterSelection("7.5", { orderId: "7" }, neu), "3", "vorher Vollversand");
  assert.equal(weightAfterSelection("2", mitVier, mapOrderPrefillToShipment(PREFILL)), "7.5", "zurück zum Vollversand");
});
