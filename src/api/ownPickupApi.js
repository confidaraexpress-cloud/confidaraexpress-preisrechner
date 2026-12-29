import { apiFetch } from "./client";
import { withOwnPickupContract } from "../utils/ownPickupOffer.mjs";

// ── Eigene UPS-Tagesabholung — API-Schicht (dünner Wrapper um das zentrale apiFetch) ──
//
// Backend-Vertrag: confidaraexpress-api docs/BACKEND_ARCHITECTURE.md §33.
//   POST /api/offers/own-pickup/status   darf dieses Angebot an die eigene Tagesabholung übergeben werden?
//   POST /api/offers/own-pickup/select   Übergabe wählen oder zurücknehmen (ändert den Preisstand des Angebots)
//
// Ob die Übergabe erlaubt ist, entscheidet allein der Server — bei der Auswahl, bei der Preisbindung und vor der Buchung.
const post = (path, body, optionen = {}) => apiFetch(path, { method: "POST", auth: true, body: JSON.stringify(body), ...optionen });

export const getOwnPickupStatus = (body, { signal } = {}) => post(withOwnPickupContract("/api/offers/own-pickup/status"), body, { signal });
export const selectOwnPickup = (body) => post(withOwnPickupContract("/api/offers/own-pickup/select"), body);
