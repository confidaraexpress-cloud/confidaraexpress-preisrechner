import { apiFetch } from "./client";
import { withOwnPickupContract } from "../utils/ownPickupOffer.mjs";

// ── Paketvergleich und geführte Aufteilung — API-Schicht (dünner Wrapper um das zentrale apiFetch) ──
//
// Backend-Vertrag: confidaraexpress-api docs/BACKEND_ARCHITECTURE.md §33.
//   POST /api/shipment-plans/compare              gemeinsam oder einzeln: nur Auskunft, keine Bestellung
//   POST /api/shipment-plans                      Auswahl anlegen (bereitet die Einzelsendungen vor)
//   GET  /api/shipment-plans                      offene und zuletzt abgeschlossene Auswahlen
//   GET  /api/shipment-plans/:id                  Stand einer Auswahl
//   POST /api/shipment-plans/:id/refresh          Preise neu prüfen
//   GET/POST /api/shipment-plans/:id/own-pickup   Übergabe an die eigene UPS-Tagesabholung
//   POST /api/shipment-plans/:id/confirm          eine Bestätigung für die ganze Auswahl
//   POST /api/shipment-plans/:id/parts/next       bucht GENAU EINE Sendung der bestätigten Auswahl
//   POST /api/shipment-plans/:id/cancel           Auswahl schließen (gebuchte Sendungen bleiben)
//
// Der Server rechnet, prüft und entscheidet; diese Schicht trägt nur Pfade und Formen. Kein Wiederholen: Nach einem
// Zeitlimit von `parts/next` ist der Ausgang unbekannt — die Seite liest dann den Stand und bucht nicht erneut.

const BASIS = "/api/shipment-plans";
const pfad = (id) => `${BASIS}/${encodeURIComponent(String(id ?? "").trim())}`;
const post = (path, body, optionen = {}) => apiFetch(path, { method: "POST", auth: true, body: JSON.stringify(body), ...optionen });

// Zeitlimits über der Serverfrist: Vergleich und Preisprüfung fragen Preise an (wie der Angebotsvergleich, 75 s),
// eine Teilbuchung ist eine Buchung (wie /book, 150 s).
export const PREIS_TIMEOUT_MS = 75000;
export const BUCHUNG_TIMEOUT_MS = 150000;

export const compareShipmentOptions = (body, { signal } = {}) =>
  post(withOwnPickupContract(`${BASIS}/compare`), body, { signal, timeoutMs: PREIS_TIMEOUT_MS });
export const createShipmentPlan = (body) => post(withOwnPickupContract(BASIS), body, { timeoutMs: PREIS_TIMEOUT_MS });
export const listShipmentPlans = ({ signal } = {}) => apiFetch(BASIS, { auth: true, signal });
export const getShipmentPlan = (id, { signal } = {}) => apiFetch(pfad(id), { auth: true, signal });
export const refreshShipmentPlan = (id, revision) => post(`${pfad(id)}/refresh`, { revision }, { timeoutMs: PREIS_TIMEOUT_MS });
export const getPlanOwnPickup = (id, { signal } = {}) => apiFetch(withOwnPickupContract(`${pfad(id)}/own-pickup`), { auth: true, signal });
export const setPlanOwnPickup = (id, body) => post(withOwnPickupContract(`${pfad(id)}/own-pickup`), body, { timeoutMs: PREIS_TIMEOUT_MS });
export const confirmShipmentPlan = (id, body) => post(`${pfad(id)}/confirm`, body, { timeoutMs: PREIS_TIMEOUT_MS });
export const bookNextPlanPart = (id, revision) => post(`${pfad(id)}/parts/next`, { revision }, { timeoutMs: BUCHUNG_TIMEOUT_MS });
export const cancelShipmentPlan = (id, revision) => post(`${pfad(id)}/cancel`, { revision });
