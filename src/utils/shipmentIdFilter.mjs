// Sendungsliste mit genau einer Sendung: GET /kunde/shipments?id=<n>. Reine Prüfregeln, damit sie ohne Browser prüfbar sind.

/** Die Kennung aus Adresse, Verlauf oder Verweis — nur eine positive Ganzzahl, sonst null. */
export function shipmentIdOf(value) {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^[1-9][0-9]{0,14}$/.test(text)) return null;
  return Number(text);
}

/**
 * Die Zeilen einer bestätigten Antwort: Der Server nennt den Filter, und jede Zeile ist die gesuchte Sendung.
 * null, wenn er ihn nicht bestätigt (älterer Stand) — dann wäre die Liste eine andere.
 */
export function confirmedSingleShipment(body, id) {
  if (!body || typeof body !== "object" || !Array.isArray(body.shipments)) return null;
  const f = body.filter;
  if (!f || typeof f !== "object" || shipmentIdOf(f.id) !== shipmentIdOf(id) || shipmentIdOf(id) === null) return null;
  return body.shipments.every((s) => s && shipmentIdOf(s.id) === shipmentIdOf(id)) ? body.shipments : null;
}

/** Der Verweis auf „Sendungen“ mit genau dieser Sendung. */
export function shipmentHref(id) {
  const n = shipmentIdOf(id);
  return n === null ? "/dashboard?page=shipments" : `/dashboard?page=shipments&id=${n}`;
}

export const SHIPMENT_FILTER_TEXT = Object.freeze({
  name: "Eine Sendung",
  erklaerung: "Die Liste zeigt nur die ausgewählte Sendung.",
  leer: "Diese Sendung ist nicht in Ihrer Liste.",
  fehler: "Die Sendung konnte nicht geladen werden.",
});
