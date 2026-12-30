/* ── Mengenwahl eines Auftrags — reine Regeln ────────────────────────────────
   Der Kunde wählt je offener Position, ob und wie viel in die nächste Sendung
   kommt. Dieses Modul rechnet nur vor: maßgeblich prüft der Server Auftrag,
   Position und offene Menge bei der Preisberechnung und erneut bei der Buchung.
   Kein React, keine API. */

import { formatUnits, unitLabel, zahlOderNull } from "./inventoryFormat.mjs";
import { parseStockAmount } from "./inventoryStockView.mjs";

const ganz = (v) => (Number.isInteger(v) && v >= 0 ? v : 0);

/**
 * Die Zeilen des Dialogs aus der Versandvorlage — oder `null`, wenn der Server
 * keine Mengenwahl verarbeitet (`partialSelection` fehlt).
 */
export function selectionRows(prefill) {
  if (!prefill || prefill.partialSelection !== true || !Array.isArray(prefill.items)) return null;
  return prefill.items.map((p) => ({
    id: String(p.orderItemId), name: p.name || p.sku || "Artikel", sku: p.sku || null,
    ordered: ganz(p.orderedQuantity), shipped: ganz(p.shippedQuantity), open: ganz(p.quantity),
    inBooking: p.inBooking === true,
  }));
}

/** Startzustand `{ id: { on, amount } }`: der ganze Rest, oder die frühere Auswahl desselben Auftrags. */
export function initialSelection(rows, previousItems = null) {
  const frueher = Array.isArray(previousItems) ? new Map(previousItems.map((p) => [String(p.orderItemId), p])) : null;
  return Object.fromEntries(rows.map((z) => {
    const alt = frueher ? frueher.get(z.id) : null;
    return [z.id, { on: !z.inBooking && (!frueher || !!alt), amount: String(alt ? alt.quantity : z.open) }];
  }));
}

/** Hat sich der Auftrag seit der früheren Auswahl geändert? Dann sagt der Dialog es. */
export function selectionOutdated(rows, previousItems) {
  if (!Array.isArray(previousItems)) return false;
  return previousItems.some((p) => {
    const z = rows.find((x) => x.id === String(p.orderItemId));
    return !z || (Number.isInteger(p.expectedOpen) && p.expectedOpen !== z.open);
  });
}

/**
 * Prüft die Auswahl: je Zeile Menge, Fehler und verbleibender Rest, dazu die Summen.
 * Ein ungültiger Wert zählt in keiner Summe; ohne gewählte Position ist `ok` false.
 */
export function reviewSelection(rows, selection) {
  let units = 0, openAfter = 0, positions = 0, fehler = false;
  const zeilen = rows.map((z) => {
    const wahl = selection[z.id] || { on: false, amount: "" };
    if (!wahl.on || z.inBooking) { openAfter += z.open; return { ...z, on: false, quantity: 0, error: null, remaining: z.open }; }
    const menge = parseStockAmount(wahl.amount);
    const error = !menge.ok ? menge.error
      : menge.value > z.open ? `Höchstens ${formatUnits(z.open)} ${z.open === 1 ? "ist" : "sind"} noch offen.` : null;
    if (error) { fehler = true; openAfter += z.open; return { ...z, on: true, quantity: null, error, remaining: null }; }
    positions += 1; units += menge.value; openAfter += z.open - menge.value;
    return { ...z, on: true, quantity: menge.value, error: null, remaining: z.open - menge.value };
  });
  return { rows: zeilen, positions, units, openAfter, invalid: fehler, ok: !fehler && positions > 0 };
}

/** Die Auswahl für den Lagerbezug — `expectedOpen` ist der Rest, den der Kunde dabei gesehen hat. */
export function selectionItems(review) {
  if (!review || !review.ok) return null;
  return review.rows.filter((z) => z.on).map((z) => ({ orderItemId: z.id, quantity: z.quantity, expectedOpen: z.open, name: z.name, sku: z.sku }));
}

/** „4 × Artikel A, 2 × Artikel B und 3 weitere Artikel“ — oder "" ohne Auswahl. */
export function selectionContentText(items, hoechstens = 3) {
  if (!Array.isArray(items) || items.length === 0) return "";
  const teile = items.slice(0, hoechstens).map((p) => `${formatUnits(p.quantity)} × ${p.name || p.sku || "Artikel"}`);
  const rest = items.length - teile.length;
  if (rest > 0) teile.push(`${rest} ${rest === 1 ? "weiterer" : "weitere"} Artikel`);
  return teile.length === 1 ? teile[0] : `${teile.slice(0, -1).join(", ")} und ${teile[teile.length - 1]}`;
}

/** Die Zusammenfassung unter der Auswahl: Inhalt der Sendung und der Rest im Auftrag — oder was noch fehlt. */
export function selectionSummary(review) {
  if (review.invalid) return { content: null, rest: "Bitte prüfen Sie die markierten Mengen." };
  if (!review.ok) return { content: null, rest: "Bitte wählen Sie mindestens eine Position." };
  return {
    content: selectionContentText(selectionItems(review)),
    rest: review.openAfter === 0
      ? "Danach ist im Auftrag nichts mehr offen."
      : `Im Auftrag ${review.openAfter === 1 ? "bleibt" : "bleiben"} ${unitLabel(review.openAfter)} offen.`,
  };
}

/** Stückgewichte je Position (kg oder null) — Grundlage des Gewichtsvorschlags zur Auswahl. */
export function unitWeightsOf(prefill) {
  return Object.fromEntries((Array.isArray(prefill?.items) ? prefill.items : [])
    .map((p) => [String(p.orderItemId), zahlOderNull(p.unitWeightKg)]));
}

/** Warengewicht der Auswahl in kg — `null`, sobald ein Stückgewicht fehlt: lieber keine Zahl als eine zu niedrige. */
export function selectionWeightKg(unitWeights, items) {
  let summe = 0;
  for (const p of items || []) {
    const kg = unitWeights ? unitWeights[String(p.orderItemId)] : null;
    if (typeof kg !== "number" || !(kg > 0)) return null;
    summe += kg * p.quantity;
  }
  return Number(summe.toFixed(3));
}
