import { apiFetch } from "./client";
import { BILLING_MODES as ADMIN_BILLING_MODES } from "../utils/billingModeView.mjs";
import { buildCancellationPatchBody } from "../utils/adminCancellations.mjs";
import { buildSupportPatchBody } from "../utils/adminSupportView.mjs";
import { buildPriceMarkupBody } from "../utils/customerMarkup.mjs";
import { idempotencyHeader } from "../utils/idempotencyKey.mjs";

// ── Admin-API (dünner Wrapper um das zentrale apiFetch) ──────────────────────
// Alle Aufrufe laufen über apiFetch(..., { auth: true }): Bearer-Header und das
// zentrale 401/403-Handling (Token-Entfernung + Logout/Redirect) greifen damit
// unverändert. Diese Schicht ist bewusst „dünn": sie baut nur einen sauberen
// Query-String und reicht die rohe Response zurück — der Aufrufer wertet
// Status/JSON selbst aus (konsistent mit searchAccessPoints/repriceInsurance in
// client.js).
//
// WICHTIG (Sicherheit/Datenschutz):
//   • KEIN persistenter Cache — jede Seite hält Daten nur im Komponenten-State.
//   • KEIN Logging von Antwortdaten (PII).
//   • Das Backend (requireAdmin) bleibt für JEDEN /admin/*-Endpunkt die
//     autoritative Autorisierung. Diese Datei ist reine Transport-/UX-Schicht,
//     kein Sicherheitsersatz.

// Nur explizit erlaubte Query-Parameter werden gesendet — keine erfundenen
// Felder. `page`/`page_size` folgen der gängigen Pagination-Konvention; falls
// der Backend-Vertrag andere Namen nutzt, ausschließlich hier anpassen.
const AUDIT_LOG_PARAMS = [
  "action",
  "result",
  "actor_user_id",
  "target_user_id",
  "from",
  "to",
  "limit",
  "offset",
];

// Baut aus einem Params-Objekt einen Query-String — nur allowlisted Keys, leere
// Werte werden verworfen. Kein Erfinden unbekannter Parameter.
function buildQuery(params, allow) {
  const q = new URLSearchParams();
  if (params && typeof params === "object") {
    for (const key of allow) {
      const raw = params[key];
      if (raw === undefined || raw === null) continue;
      const val = String(raw).trim();
      if (val !== "") q.set(key, val);
    }
  }
  const s = q.toString();
  return s ? `?${s}` : "";
}

// Suchanfragen: Suchtext und Filter im Body — Namen, Firmen und E-Mail-Adressen stehen in keiner Adresse. Allowlist und
// Bereinigung wie bei buildQuery. Antwortet der Server 404, kennt er die Suche noch nicht: Die Seite sagt das; auf eine
// Adresse mit Suchtext wird nicht ausgewichen.
function sucheSenden(path, params, allow, { signal } = {}) {
  const body = Object.fromEntries(new URLSearchParams(buildQuery(params, allow)));
  return apiFetch(path, { method: "POST", auth: true, body: JSON.stringify(body), signal });
}

// GET /admin/audit-logs — read-only. Gibt die rohe Response zurück; der Aufrufer
// prüft r.ok/r.status und liest den Body defensiv (kein rohes Objekt rendern).
// Paritätsaudit B2: der Server liest ausschließlich limit/offset (parsePagination). `page` und
// `page_size` ignorierte er — jede Seite zeigte dieselben ersten Einträge. Dieselbe Umrechnung
// wie bei den übrigen Adminlisten (Benutzer, Sendungen, Rechnungen).
export function listAuditLogs(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  return apiFetch(`/admin/audit-logs${buildQuery(query, AUDIT_LOG_PARAMS)}`, { auth: true });
}

// Erlaubte Query-Parameter für GET /admin/shipments (Backend-Vertrag). Bewusst
// allowlisted; Pagination läuft serverseitig über limit/offset.
const SHIPMENT_PARAMS = [
  "user_id",
  "status",
  "carrier",
  "created_from",
  "created_to",
  "has_tracking",
  "limit",
  "offset",
];

// GET /admin/shipments — read-only, PII-arm. Die UI arbeitet mit page/pageSize;
// hier zentral auf den Backend-Vertrag limit/offset gemappt (page ist 1-basiert):
//   page=1,pageSize=25 → limit=25&offset=0 · page=2 → limit=25&offset=25.
// Übrige Filter werden unverändert (aber allowlisted) durchgereicht; keine
// erfundenen Felder, kein persistenter Cache. Rohe Response zurück.
export function listAdminShipments(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  return apiFetch(`/admin/shipments${buildQuery(query, SHIPMENT_PARAMS)}`, { auth: true });
}

// DELETE /admin/shipments/:id/draft — einen einzelnen Sendungsentwurf löschen.
// Kein Body: Endpunkt und :id identifizieren das Ziel eindeutig. Das Backend ist die
// verbindliche Sicherheitsinstanz — es prüft im Moment des Löschens erneut, ob die Zeile noch
// ein echter Entwurf ist (Status, Ordernummer, Label, Tracking, Rechnung, Stornoanfrage) und
// antwortet sonst mit 409, NICHT mit einem stillen Erfolg. 404 = unbekannt. Die Aktion wird
// serverseitig auditiert (admin.shipment.draft_delete). Rohe Response zurück.
export function deleteAdminShipmentDraft(id) {
  return apiFetch(`/admin/shipments/${encodeURIComponent(id)}/draft`, {
    method: "DELETE",
    auth: true,
  });
}

// DELETE /admin/shipments/drafts — ALLE Sendungsentwürfe systemweit löschen.
// Bewusst OHNE Parameter und ohne Body: die zu löschende Menge bestimmt ausschließlich der
// Server in einer Transaktion. Es werden weder IDs noch die aktuellen Listenfilter übermittelt —
// „Alle Entwürfe löschen" ist systemweit gemeint und darf nicht davon abhängen, was der Admin
// gerade filtert. Antwort: { deletedCount }. Auditiert (admin.shipment.draft_bulk_delete).
export function deleteAllAdminShipmentDrafts() {
  return apiFetch(`/admin/shipments/drafts`, {
    method: "DELETE",
    auth: true,
  });
}

// GET /admin/shipments/:id — read-only Detail. Der Detailabruf wird backendseitig
// auditiert (admin.shipment.view). Keine Query-Parameter, kein persistenter Cache.
// Rohe Response zurück; der Aufrufer liest den Body defensiv und rendert nie das
// ganze Objekt.
export function getAdminShipment(id) {
  return apiFetch(`/admin/shipments/${encodeURIComponent(id)}`, { auth: true });
}

// GET /admin/shipments/:id/label — lädt das Versandlabel als PDF-Blob und stößt
// einen Browser-Download an. Bewusst wie utils/downloadLabel.js (Kundenpfad),
// nur gegen den Admin-Endpunkt — der Kundenpfad selbst bleibt unangetastet.
// Sicherheit/Datenschutz:
//   • KEINE JSON-Annahme bei Erfolg (Blob), KEIN Speichern der Bytes: der Blob
//     lebt nur lokal, die ObjectURL wird sofort nach dem Klick revoked.
//   • KEIN Preview/Inline-Render, KEIN Logging von Labeldaten.
//   • Bei Fehlern wird eine Error mit .status geworfen (der Aufrufer mappt auf
//     verständliche Texte) — es wird KEIN roher Backend-Body ausgegeben.
//   • Der Abruf wird backendseitig auditiert (admin.shipment.label_download).
export async function downloadAdminShipmentLabel(id) {
  let r;
  try {
    r = await apiFetch(`/admin/shipments/${encodeURIComponent(id)}/label`, { auth: true });
  } catch {
    const err = new Error("Label konnte nicht heruntergeladen werden.");
    err.network = true;
    throw err;
  }
  if (!r.ok) {
    const err = new Error("Label konnte nicht heruntergeladen werden.");
    err.status = r.status; // 401/403 hat apiFetch bereits zentral behandelt
    throw err;
  }
  const blob = await r.blob();
  if (!blob || blob.size === 0) {
    const err = new Error("Label konnte nicht heruntergeladen werden.");
    err.empty = true;
    throw err;
  }
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = `confidara-label-${id}.pdf`;
    a.click();
  } finally {
    URL.revokeObjectURL(url); // Blob-URL sofort freigeben — nichts bleibt liegen
  }
}

// GET /admin/shipments/:id/tracking — read-only, liefert ausschließlich
// minimierte Trackingdaten (nie rohe JUMiNGO-Response). Der Abruf wird
// backendseitig auditiert (admin.shipment.tracking_view). KEIN Cache, KEINE
// Persistierung, kein Logging. Rohe Response zurück; der Aufrufer selektiert
// defensiv nur die erlaubten Felder (nie das ganze Objekt, keine Events).
export function getAdminShipmentTracking(id) {
  // Live-Abfrage beim Anbieter (bis 50 s) — der Standard von 30 s bräche vorher ab.
  return apiFetch(`/admin/shipments/${encodeURIComponent(id)}/tracking`, { auth: true, timeoutMs: 65000 });
}

// POST /admin/shipments/:id/email-deliveries/:deliveryId/retry — stößt EINE bereits
// fehlgeschlagene Zusatzzustellung erneut an. Bewusst OHNE Body: Empfänger, Betreff,
// Inhalt, Anhang und Trackinglink stehen serverseitig fest und dürfen von keiner
// Clienteingabe bestimmt werden (sonst wäre die Funktion ein offenes Mailrelais).
// Der Server erlaubt den Versuch ausschließlich für eine Zustellung im Status
// „failed", die zu GENAU dieser Sendung gehört, und auditiert ihn.
// Paritätsaudit B1: Versand der Auftragsbestätigung, adressiert über die SENDUNG (1:1 zur
// Bestätigung). Kein Body: Empfänger, Dokument und Nummer stehen serverseitig fest.
//   send   — pending, failed oder ein hängender Versand
//   resend — nur nach „sent": bewusster zweiter Versand
export function sendAdminOrderConfirmationEmail(shipmentId) {
  return apiFetch(`/admin/shipments/${encodeURIComponent(shipmentId)}/order-confirmation-email/send`, {
    method: "POST", auth: true,
  });
}
export function resendAdminOrderConfirmationEmail(shipmentId) {
  return apiFetch(`/admin/shipments/${encodeURIComponent(shipmentId)}/order-confirmation-email/resend`, {
    method: "POST", auth: true,
  });
}

export function retryAdminShipmentEmailDelivery(shipmentId, deliveryId) {
  return apiFetch(
    `/admin/shipments/${encodeURIComponent(shipmentId)}/email-deliveries/${encodeURIComponent(deliveryId)}/retry`,
    { method: "POST", auth: true }
  );
}

// Erlaubte Query-Parameter für GET /admin/users: Pagination über limit/offset, der
// Statusfilter (2026-11-22, Backend routes/admin/users.js) und die Rolle — einziger
// Wert „customer“, die Konten der Kennzahl „Kunden“. Bewusst allowlisted.
const USER_PARAMS = ["limit", "offset", "status", "role"];
export const ADMIN_USER_STATUS_FILTER = Object.freeze(["pending", "approved", "blocked", "anonymized"]);

// GET /admin/users — read-only Kundenliste. UI arbeitet mit page/pageSize; hier
// zentral auf limit/offset gemappt (page=1→offset=0, page=2→offset=25). Der
// Statusfilter wirkt serverseitig über alle Kunden; ein unbekannter Wert wird
// nicht gesendet. Keine erfundenen Felder, kein Cache. Rohe Response zurück; der
// Aufrufer selektiert defensiv nur erlaubte Felder (nie password/hash/token).
export function listAdminUsers(params = {}) {
  const { page = 1, pageSize = 25, status, nurKunden = false } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { limit: size, offset: (p - 1) * size };
  if (ADMIN_USER_STATUS_FILTER.includes(status)) query.status = status;
  if (nurKunden === true) query.role = "customer";
  return apiFetch(`/admin/users${buildQuery(query, USER_PARAMS)}`, { auth: true });
}

// POST /admin/search — Suche über alle Kunden, Sendungen und Rechnungen (Admin-App, 2026-11-22). Begriff 2–100
// Zeichen (der Server prüft), types optional (customers, shipments, invoices). Rohe Response zurück.
export function searchAdmin({ q, types = null } = {}, { signal } = {}) {
  return sucheSenden("/admin/search", { q, types }, ["q", "types"], { signal });
}

// GET /admin/metrics/customer-accounts — Kennzahl „Kunden" der Adminübersicht (Betreiberentscheidung
// 2026-10-09): `{ total }` = echte Kundenkonten (role 'customer', ohne Pre-Live-Testkonten, jeder Status).
// Ein eigener Zähler: das total von GET /admin/users enthält bewusst auch Admin- und Altkonten.
export function getAdminCustomerAccountCount() {
  return apiFetch("/admin/metrics/customer-accounts", { auth: true });
}

// Über die normale Statusroute setzbare Werte. „anonymized" ist bewusst NICHT
// dabei — Anonymisierung läuft über eine eigene, separat abzusichernde Aktion.
const SETTABLE_USER_STATUS = ["pending", "approved", "blocked"];

// PATCH /admin/users/:id/status — Kundenstatus setzen. Content-Type
// application/json + Bearer kommen aus apiFetch(auth:true). Es wird
// AUSSCHLIESSLICH { status } gesendet (keine weiteren Felder). Die Änderung wird
// backendseitig auditiert (user.status_change). Kein Cache, kein Logging von
// Response-Daten; 401/403 behandelt apiFetch zentral. Defensiver Guard: nur
// pending/approved/blocked werden je gesendet — nie „anonymized" o. Ä.
export function setAdminUserStatus(userId, status) {
  if (!SETTABLE_USER_STATUS.includes(status)) {
    return Promise.reject(new Error("invalid_status"));
  }
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/status`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify({ status }),
  });
}

// POST /admin/users/:id/activation-email — die Aktivierungsmail erneut an den Maildienst übergeben. `revision` ist der
// Stand, den der Admin sieht (Sperre gegen zwei gleichzeitige Auslöser), `confirm` die ausdrückliche Bestätigung nach
// einem übergebenen oder unklaren Versand. Kein Empfänger und kein Text aus der Anfrage, kein automatischer Retry.
// Die Frist liegt über der Versandfrist des Servers: bräche der Browser zuerst ab, bliebe der Ausgang unbekannt.
export const ACTIVATION_EMAIL_TIMEOUT_MS = 45000;
export function resendAdminActivationEmail(userId, { revision, confirm = false } = {}) {
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/activation-email`, {
    method: "POST",
    auth: true,
    timeoutMs: ACTIVATION_EMAIL_TIMEOUT_MS,
    body: JSON.stringify({ revision, ...(confirm === true ? { confirm: true } : {}) }),
  });
}

// GET /admin/users/:id — read-only Kundendetail (User + Aggregat-Summary).
// Keine Query-Parameter, kein Cache, kein Logging von Response-Daten. Rohe
// Response zurück; der Aufrufer selektiert defensiv nur erlaubte Felder (nie
// password/hash/token/secret) und rendert nie das ganze Objekt.
export function getAdminUser(id) {
  return apiFetch(`/admin/users/${encodeURIComponent(id)}`, { auth: true });
}

// Erforderlicher Bestätigungswert für die irreversible Anonymisierung.
const ANONYMIZE_CONFIRM = "ANONYMIZE_USER";

// POST /admin/users/:id/anonymize — DSGVO-Anonymisierung (irreversibel). Der Body
// ist exakt { confirm: "ANONYMIZE_USER", targetUserId: <id> } — keine weiteren
// Felder. Defensiver Guard: es wird NUR gesendet, wenn im UI exakt
// „ANONYMIZE_USER" getippt wurde (der Aufrufer übergibt den getippten Wert).
// Bearer + Content-Type kommen aus apiFetch(auth:true). Kein Cache, kein Logging;
// 401/403 behandelt apiFetch zentral.
export function anonymizeAdminUser(id, confirmation) {
  if (confirmation !== ANONYMIZE_CONFIRM) {
    return Promise.reject(new Error("confirm_mismatch"));
  }
  const targetUserId = /^\d+$/.test(String(id)) ? Number(id) : id;
  return apiFetch(`/admin/users/${encodeURIComponent(id)}/anonymize`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ confirm: ANONYMIZE_CONFIRM, targetUserId }),
  });
}

// DELETE /admin/users/:id — harte Löschung eines Kunden. Nur ohne abhängige
// Sendungs-/Rechnungsdaten möglich: der Backend-Delete-Guard blockiert andernfalls
// mit 409 (dann ist Anonymisierung der richtige Weg). Kein Body — der Endpunkt und
// die :id identifizieren das Ziel eindeutig. Bearer kommt aus apiFetch(auth:true).
// Die Aktion wird backendseitig auditiert (user.delete bzw. user.delete_denied).
// Kein Cache, kein Logging von Response-Daten; 401/403 behandelt apiFetch zentral.
export function deleteAdminUser(id) {
  return apiFetch(`/admin/users/${encodeURIComponent(id)}`, {
    method: "DELETE",
    auth: true,
  });
}

// ── Individueller Kundenaufschlag (Admin) ────────────────────────────────────
// Pfadkonvention wie bei allen übrigen Admin-Endpunkten dieser Datei: `/admin/…`
// OHNE führendes `/api`. VITE_API_URL enthält nur Schema+Domain
// (https://api.confidaraexpress.de) — der resultierende öffentliche Pfad ist
// exakt `/admin/users/:id/price-markup`, NIE `/api/admin/users/:id/price-markup`.
// Die :id stammt ausschließlich aus der aktuellen Adminroute; es wird nie ein
// Prozentwert oder ein anderer Pricing-Wert in Query-Parametern übertragen.

// GET /admin/users/:id/price-markup — read-only. Liefert
// { userId, priceMarkupPercent, confirmed, confirmedAt, confirmedBy, updatedAt }.
// Kein Cache, kein Logging von Antwortdaten. Optionales AbortSignal, damit ein
// Seitenwechsel eine noch laufende Abfrage abbrechen kann (kein veralteter
// Bestätigungsstatus in einer bereits gewechselten Ansicht). Rohe Response
// zurück; der Aufrufer selektiert defensiv über selectPriceMarkup().
export function getAdminCustomerPriceMarkup(userId, { signal } = {}) {
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/price-markup`, { auth: true, signal });
}

// PUT /admin/users/:id/price-markup — ausdrückliche Bestätigung bzw.
// Aktualisierung des individuellen Kundenaufschlags durch den Admin.
//
// Der Body enthält AUSSCHLIESSLICH { priceMarkupPercent } und — sofern der
// Aufrufer ihn übergibt — { expressPriceMarkupPercent } (zentral über
// buildPriceMarkupBody zusammengesetzt — einzige Quelle der Wahrheit):
//   • KEINE Auditfelder (confirmed/confirmedAt/confirmedBy/updatedAt) — die setzt
//     ausschließlich das Backend aus der Adminsitzung.
//   • KEIN vollständiges Benutzerobjekt, KEINE userId im Body, KEINE dynamischen
//     Feldnamen und keine alternativen Schreibweisen.
// Beide Werte sind PROZENTWERTE (20 = 20 %, 0.20 = 0,20 %) — nie ein Faktor.
//
// expressRaw (optional, String aus dem Eingabefeld):
//   • nicht übergeben → das Feld fehlt im Body; das Backend lässt einen
//     gespeicherten Expressaufschlag dann UNVERÄNDERT (kein versehentliches Löschen).
//   • leerer String   → expressPriceMarkupPercent: null → Fallback auf den
//     Standardaufschlag wird ausdrücklich aktiviert.
//   • Zahlenstring    → dieser Wert (0 ist ein gültiger Aufschlag, kein „leer").
// Defensiver Guard: ein ungültiger Wert wird gar nicht erst gesendet (das
// Backend prüft ihn zusätzlich autoritativ und antwortet dann mit 400
// INVALID_PRICE_MARKUP_PERCENT bzw. INVALID_EXPRESS_MARKUP_PERCENT). Bearer +
// Content-Type aus apiFetch(auth:true); 401/403 behandelt apiFetch zentral.
export function updateAdminCustomerPriceMarkup(userId, priceMarkupPercent, expressRaw) {
  const body = buildPriceMarkupBody(priceMarkupPercent, expressRaw);
  if (!body) return Promise.reject(new Error("invalid_price_markup_percent"));
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/price-markup`, {
    method: "PUT",
    auth: true,
    body: JSON.stringify(body),
  });
}

// ── Individuelle Versandtarife (Betreiberentscheidung 2026-11-10) ───────────
// Vier Endpunkte, exakt die Pfade des Backends (routes/admin/tariffMarkups.js).
// Pfade OHNE /api-Präfix wie die übrigen Adminrouten. Der Body enthält NUR die
// vereinbarten Felder: `markups` (Produktschlüssel → Prozentwert oder null) bzw.
// `destinationCountry`/`custom` — nie Kontodaten, nie Preise, nie Rechenraten.
// GET /admin/users/:id/tariff-markups — gespeicherte, vererbte und wirksame Sätze + Vergleichsoptionen.
export function getAdminCustomerTariffMarkups(userId, { signal } = {}) {
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/tariff-markups`, { auth: true, signal });
}
// PUT /admin/users/:id/tariff-markups — Preisoptimierung (2026-11-17): Body { entries: [{ provider, productKey,
// weightClass, markupPercent }] } (markupPercent null = eigenen Satz entfernen). Die bisherige Form { markups } bleibt
// für Aufrufer ohne Gewichtsklassen gültig. Gesendet wird genau eine der beiden Formen, nie beide.
export function updateAdminCustomerTariffMarkups(userId, body) {
  const entries = body && Array.isArray(body.entries) ? body.entries : null;
  const markups = body && !entries && body.markups && typeof body.markups === "object" ? body.markups : null;
  if (!entries && !markups) return Promise.reject(new Error("invalid_tariff_markups_body"));
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/tariff-markups`, {
    method: "PUT",
    auth: true,
    body: JSON.stringify(entries ? { entries: entries.map(tariffEntry) } : { markups }),
  });
}
// Nur die vier vereinbarten Felder je Eintrag — nie Preise, nie Rechenraten, nie Kontodaten.
function tariffEntry(e) {
  return { provider: e.provider, productKey: e.productKey, weightClass: e.weightClass, markupPercent: e.markupPercent };
}
// POST /admin/users/:id/tariff-comparison — der EINZIGE Aufruf mit Providerkontakt (Betreiber: „Preise aktualisieren“).
// Body { destinationCountry, custom?: { weightKg, lengthCm, widthCm, heightCm } }.
export function refreshAdminTariffComparison(userId, { destinationCountry, custom } = {}) {
  const body = { destinationCountry };
  if (custom) body.custom = custom;
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/tariff-comparison`, {
    method: "POST",
    auth: true,
    body: JSON.stringify(body),
  });
}
// POST /admin/users/:id/tariff-comparison/:runId/preview — Projektion mit den gespeicherten Sätzen (ohne Einträge)
// bzw. mit Entwurfssätzen `entries`, serverseitig gerechnet, ohne Providerkontakt.
export function previewAdminTariffComparison(userId, runId, entries, { signal } = {}) {
  const liste = Array.isArray(entries) ? entries : [];
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/tariff-comparison/${encodeURIComponent(runId)}/preview`, {
    method: "POST",
    auth: true,
    signal,
    body: JSON.stringify(liste.length > 0 ? { entries: liste.map(tariffEntry) } : {}),
  });
}

// ── Entfernt: setAdminUserTestBooking ────────────────────────────────────────
// Der Adminendpunkt PUT /admin/users/:id/test-booking existiert nicht mehr. Über
// den JUMiNGO-Sandboxgutschein entscheidet serverseitig der globale Pre-Live-
// Schalter JUMINGO_SANDBOX_ENABLED zusammen mit der Authentifizierung — es gibt
// keine kontoindividuelle Freigabe mehr, die eine Adminoberfläche setzen könnte.

// PUT /admin/users/:id/billing-mode — Abrechnungsart eines Kontos setzen.
//
// Gesendet wird AUSSCHLIESSLICH der Modus; das ausführende Adminkonto kommt
// serverseitig aus dem JWT und nie aus dem Body. Ein ungültiger Wert wird gar
// nicht erst gesendet — die erlaubte Menge ist dieselbe wie im Kundenportal und
// im Backend (eine Liste, drei Leser).
export function setAdminUserBillingMode(userId, billingMode) {
  if (!ADMIN_BILLING_MODES.includes(billingMode)) return Promise.reject(new Error("invalid_billing_mode"));
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/billing-mode`, {
    method: "PUT",
    auth: true,
    body: JSON.stringify({ billingMode }),
  });
}

// GET/POST /admin/users/:id/own-pickups, PUT …/:pickupId — eigene UPS-Tagesabholung eines Kunden (2026-12-27). Der Server prüft
// alles erneut und protokolliert ohne Anschrift. Rohe Response zurück.
const ownPickupsPath = (userId) => `/admin/users/${encodeURIComponent(userId)}/own-pickups`;
export const getAdminUserOwnPickups = (userId) => apiFetch(ownPickupsPath(userId), { auth: true });
export const saveAdminUserOwnPickup = (userId, pickupId, body) => apiFetch(
  pickupId === null ? ownPickupsPath(userId) : `${ownPickupsPath(userId)}/${encodeURIComponent(pickupId)}`,
  { method: pickupId === null ? "POST" : "PUT", auth: true, body: JSON.stringify(body) });
// GET /admin/own-pickups/exposure — Stand je Tarif und gebuchte Aufträge, die eine spätere Anbieterrechnung treffen kann (2026-12-29).
export const getAdminOwnPickupExposure = () => apiFetch("/admin/own-pickups/exposure", { auth: true });
// POST …/own-pickup-finding — einen Befund aus einer später eingegangenen Anbieterrechnung nachtragen.
export const recordAdminOwnPickupFinding = (attemptId, body) => apiFetch(
  `/admin/reconciliation/attempts/${encodeURIComponent(attemptId)}/own-pickup-finding`, { method: "POST", auth: true, body: JSON.stringify(body) });
// POST /admin/reconciliation/provider-invoices[/check] — eine später eingegangene Anbieterrechnung: Vorschau (ändert nichts) und
// Übernahme (2026-12-29). Gesendet werden nur Rechnungsnummer, Auftragsnummern und Beträge.
export const checkAdminProviderInvoice = (body) => apiFetch("/admin/reconciliation/provider-invoices/check", { method: "POST", auth: true, body: JSON.stringify(body) });
export const recordAdminProviderInvoice = (body) => apiFetch("/admin/reconciliation/provider-invoices", { method: "POST", auth: true, body: JSON.stringify(body) });
// PUT /admin/users/:id/own-pickup-lock — die Selbstbedienung dieses Kontos sperren oder freigeben (2026-12-28).
export const setAdminUserOwnPickupLock = (userId, locked) => apiFetch(`/admin/users/${encodeURIComponent(userId)}/own-pickup-lock`,
  { method: "PUT", auth: true, body: JSON.stringify({ locked: locked === true }) });

// PUT /admin/users/:id/credit-limit — den Buchungsrahmen eines Kontos setzen (Paket F / Backend
// Paket E). Gesendet wird AUSSCHLIESSLICH der Betrag in Euro brutto als Zahl; das Backend prüft
// 0 … 1.000.000 mit zwei Nachkommastellen erneut, sperrt die Kontozeile und protokolliert
// Vorher/Nachher. Ein nicht-numerischer Wert wird gar nicht erst gesendet.
export function setAdminUserCreditLimit(userId, creditLimit) {
  if (typeof creditLimit !== "number" || !Number.isFinite(creditLimit)) return Promise.reject(new Error("invalid_credit_frame"));
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/credit-limit`, {
    method: "PUT",
    auth: true,
    body: JSON.stringify({ creditLimit }),
  });
}

// GET /admin/users/:id/account-manager — read-only (v2.90): der persönliche ConfidaraExpress-Ansprechpartner des
// Kontos — aktuelle Zuordnung samt Zeitpunkt, ob das Konto einen haben kann, die Auswahl und die nächste automatische
// Zuteilung. Rohe Response zurück.
export function getAdminUserAccountManager(userId, { signal } = {}) {
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/account-manager`, { auth: true, signal });
}

// PUT /admin/users/:id/account-manager — den Ansprechpartner wechseln. Gesendet werden genau der gewählte Schlüssel
// und der Stand, den die Seite gezeigt hat (`previousKey`, null = bisher keiner): Hat sich die Zuordnung inzwischen
// geändert, antwortet der Server 409 ACCOUNT_MANAGER_CHANGED statt zu überschreiben. Ein leerer Schlüssel wird gar
// nicht erst gesendet; ob er gültig ist, entscheidet der Server.
export function setAdminUserAccountManager(userId, { accountManagerKey, previousKey }) {
  if (typeof accountManagerKey !== "string" || accountManagerKey === "") return Promise.reject(new Error("invalid_account_manager"));
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/account-manager`, {
    method: "PUT",
    auth: true,
    body: JSON.stringify({ accountManagerKey, previousKey: previousKey ?? null }),
  });
}

// POST /admin/consolidated-invoices/run — den Sammelrechnungslauf manuell anstoßen.
//
// Bewusst OHNE Parameter: kein Konto, kein Zeitraum, kein Stichtag. Ein Aufruf, über
// den sich der Abrechnungsstichtag von außen setzen ließe, wäre ein Weg, einen noch
// laufenden Zeitraum vorzeitig zu fakturieren.
export function runConsolidatedInvoicing() {
  return apiFetch(`/admin/consolidated-invoices/run`, { method: "POST", auth: true });
}

// Erlaubte Query-Parameter für GET /admin/invoices (Backend-Vertrag). Bewusst
// allowlisted; Pagination über limit/offset, `overdue` nur als "true".
const INVOICE_PARAMS = ["status", "user_id", "overdue", "limit", "offset"];

// GET /admin/invoices — read-only Rechnungsliste (read-only Forderungsübersicht,
// KEINE Zahlungs-/Mutationsaktion in diesem Schritt). UI arbeitet mit page/
// pageSize; hier zentral auf den Backend-Vertrag limit/offset gemappt (page=1→
// offset=0, page=2→offset=25). Filter status/user_id/overdue werden allowlisted
// durchgereicht — keine erfundenen Felder, kein Cache, kein Logging. Rohe Response
// zurück; der Aufrufer selektiert defensiv nur erlaubte Felder (nie password/
// hash/token) und rendert nie das ganze Objekt.
export function listAdminInvoices(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  return apiFetch(`/admin/invoices${buildQuery(query, INVOICE_PARAMS)}`, { auth: true });
}

// GET /admin/invoices/:id — read-only Einzelrechnung (Backend-Vertrag: liefert
// { invoice: {...} }). Keine Query-Parameter, kein Body, kein Cache, kein Logging
// von Response-Daten. Rohe Response zurück; der Aufrufer selektiert defensiv nur
// erlaubte Felder (nie password/hash/token/secret, keine Adressen/Label/Tracking)
// und rendert nie das ganze Objekt. 401/403 behandelt apiFetch zentral.
export function getAdminInvoice(id) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}`, { auth: true });
}

// ── Anträge auf Sammelrechnung (P5, Canonical v2.111) ───────────────────────────
// GET /admin/billing-mode-requests?status=… — Liste (Standard: offene, älteste zuerst). `status` nur aus
// der bekannten Menge; ein anderer Wert wird gar nicht erst gesendet.
const BILLING_MODE_REQUEST_FILTERS = ["pending", "approved", "rejected", "withdrawn", "all"];
export function listAdminBillingModeRequests({ status = "pending", limit, offset, signal } = {}) {
  const q = new URLSearchParams();
  if (BILLING_MODE_REQUEST_FILTERS.includes(status)) q.set("status", status);
  if (Number.isInteger(limit) && limit > 0) q.set("limit", String(limit));
  if (Number.isInteger(offset) && offset >= 0) q.set("offset", String(offset));
  return apiFetch(`/admin/billing-mode-requests?${q.toString()}`, { auth: true, signal });
}

// GET /admin/users/:id/billing-mode-requests — die Anträge EINES Kontos (Kundendetail).
export function getAdminUserBillingModeRequests(userId, { signal } = {}) {
  return apiFetch(`/admin/users/${encodeURIComponent(userId)}/billing-mode-requests`, { auth: true, signal });
}

// POST /admin/billing-mode-requests/:id/approve — genehmigen. Ohne Body: das ausführende Adminkonto kommt
// serverseitig aus dem JWT; der Server prüft Verfügbarkeit und Status unter Sperre (409 sonst).
export function approveAdminBillingModeRequest(requestId) {
  return apiFetch(`/admin/billing-mode-requests/${encodeURIComponent(requestId)}/approve`, { method: "POST", auth: true });
}

// POST /admin/billing-mode-requests/:id/reject — ablehnen. Gesendet wird ausschließlich der Pflichtgrund.
export function rejectAdminBillingModeRequest(requestId, reason) {
  return apiFetch(`/admin/billing-mode-requests/${encodeURIComponent(requestId)}/reject`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ reason: typeof reason === "string" ? reason : "" }),
  });
}

// ── Stornierungsanfragen (Admin) ─────────────────────────────────────────────
// INTERNER Verwaltungsvorgang: Prüfen und Bearbeiten von Kunden-Storno-Wünschen.
// KEINE echte Carrier-/JUMiNGO-Stornierung, KEINE Erstattung/Gutschrift — diese
// Schicht transportiert nur; das Backend (requireAdmin) bleibt autoritativ.
//
// Pfadkonvention: konsistent mit allen übrigen Admin-Endpunkten dieser Datei
// wird `/admin/…` (ohne führendes `/api`) verwendet — VITE_API_URL enthält kein
// `/api`-Präfix (vgl. /admin/shipments, /admin/invoices, /admin/users). Falls der
// Backend-Vertrag abweichende Pfade/Feldnamen nutzt, ausschließlich hier anpassen.

// Erlaubte Query-Parameter für GET /admin/cancellation-requests. Bewusst
// allowlisted; Pagination über limit/offset, Statusfilter optional.
const CANCELLATION_PARAMS = ["status", "limit", "offset"];

// GET /admin/cancellation-requests — read-only paginierte Liste. UI arbeitet mit
// page/pageSize; hier zentral auf den Backend-Vertrag limit/offset gemappt
// (page=1→offset=0, page=2→offset=25). Der optionale Statusfilter wird
// allowlisted durchgereicht — keine erfundenen Felder, kein Cache, kein Logging.
// Rohe Response zurück; der Aufrufer liest den Body defensiv.
export function listAdminCancellationRequests(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  return apiFetch(`/admin/cancellation-requests${buildQuery(query, CANCELLATION_PARAMS)}`, { auth: true });
}

// GET /admin/cancellation-requests/:id — read-only Detail (Anfrage inkl.
// Kundengrund, Sendungs-/Kundendaten und `revision` für Optimistic Locking).
// Keine Query-Parameter, kein Cache, kein Logging von Response-Daten. Rohe
// Response zurück; der Aufrufer selektiert defensiv nur erlaubte Felder.
export function getAdminCancellationRequest(id) {
  return apiFetch(`/admin/cancellation-requests/${encodeURIComponent(id)}`, { auth: true });
}

// PATCH /admin/cancellation-requests/:id — Status setzen und/oder interne Notiz
// speichern. Kanonischer Backend-Vertrag: der Body enthält `revision` (immer,
// Optimistic Locking) plus mindestens eines von `status` / `adminNote`. Die
// interne Notiz heißt im Vertrag ausschließlich `adminNote` (NICHT internal_note/
// admin_note/note) — der Body wird zentral über buildCancellationPatchBody
// zusammengesetzt (einzige Quelle der Wahrheit, keine zweite PATCH-Abstraktion).
// Bei zwischenzeitlicher Änderung antwortet das Backend mit 409 (Aufrufer lädt
// neu, kein Auto-Retry). Content-Type + Bearer kommen aus apiFetch(auth:true).
// Kein Cache, kein Logging; 401/403 behandelt apiFetch zentral.
export function updateAdminCancellationRequest(id, payload = {}) {
  const body = buildCancellationPatchBody(payload);
  return apiFetch(`/admin/cancellation-requests/${encodeURIComponent(id)}`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(body),
  });
}

// ── Buchungsklärung (Admin, Package C) ──────────────────────────────────────
// Ungeklärte Buchungsvorgänge beider Anbieter über die KANONISCHEN Routen. Die
// Transglobal-Aliasse des Backends bleiben für ältere Bundles bestehen; dieses
// Frontend nutzt sie nicht. Keine dieser Aktionen kontaktiert einen Anbieter —
// sie halten nur fest, was ein Mensch beim Anbieter festgestellt hat.
//
// Erlaubte Query-Parameter laut Backendvertrag: provider (transglobal|jumingo),
// overdue (nur "true": dieselbe Menge wie die Aufgabe „Buchungsklärung überfällig“),
// limit, offset. Ein anderer Anbieterwert wäre serverseitig ein 400.
const RECONCILIATION_PARAMS = ["provider", "overdue", "limit", "offset"];

// GET /admin/reconciliation/attempts — die offenen Fälle, paginiert.
export function listAdminReconciliationAttempts(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  return apiFetch(`/admin/reconciliation/attempts${buildQuery(query, RECONCILIATION_PARAMS)}`, { auth: true });
}

// GET /admin/reconciliation/stuck-claims — gesperrte Sendungen OHNE offenen Buchungsversuch, die ältesten zuerst.
export const listAdminStuckClaims = () => apiFetch("/admin/reconciliation/stuck-claims?limit=50&offset=0", { auth: true });
// POST …/stuck-claims/:shipmentId/release — die Sperre lösen; Bedingungen und Passkey-Bestätigung prüft der Server.
export const releaseAdminStuckClaim = (shipmentId) =>
  apiFetch(`/admin/reconciliation/stuck-claims/${encodeURIComponent(shipmentId)}/release`, {
    method: "POST", auth: true, body: JSON.stringify({ confirm: true }),
  });

// GET /admin/reconciliation/attempts/:attemptId — ein Vorgang, vollständig
// (auch ein bereits entschiedener). Serverseitig auditiert.
export function getAdminReconciliationAttempt(attemptId) {
  return apiFetch(`/admin/reconciliation/attempts/${encodeURIComponent(attemptId)}`, { auth: true });
}

// POST …/confirm-booked — der Body entsteht AUSSCHLIESSLICH über
// buildConfirmBookedBody (utils/adminReconciliation.mjs): { confirm: true } plus,
// nur wenn der Vorgang es verlangt, Anbieterreferenz und Absicherungsaussage.
export function confirmAdminReconciliationBooked(attemptId, body) {
  return apiFetch(`/admin/reconciliation/attempts/${encodeURIComponent(attemptId)}/confirm-booked`, {
    method: "POST",
    auth: true,
    body: JSON.stringify(body),
  });
}

// POST …/confirm-not-booked — nur die ausdrückliche Bestätigung, sonst nichts.
export function confirmAdminReconciliationNotBooked(attemptId) {
  return apiFetch(`/admin/reconciliation/attempts/${encodeURIComponent(attemptId)}/confirm-not-booked`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ confirm: true }),
  });
}

// POST …/review — Prüfvermerk; der Vorgang bleibt offen. Nur ein Code aus der
// festen Liste (REVIEW_CODE_OPTIONS) oder gar keiner.
export function reviewAdminReconciliationAttempt(attemptId, reviewCode) {
  return apiFetch(`/admin/reconciliation/attempts/${encodeURIComponent(attemptId)}/review`, {
    method: "POST",
    auth: true,
    body: JSON.stringify(reviewCode ? { reviewCode } : {}),
  });
}

// POST …/invoice-drift-review — die Rechnungsabweichung als geprüft vermerken.
// Kein Body; der Befund selbst bleibt serverseitig unverändert.
export function reviewAdminInvoiceDrift(attemptId) {
  return apiFetch(`/admin/reconciliation/attempts/${encodeURIComponent(attemptId)}/invoice-drift-review`, {
    method: "POST",
    auth: true,
  });
}

// ── Betriebs-Queues (Admin, Package C) ──────────────────────────────────────
// GET /admin/operations/queues — reine Zähler je Queue ({ count, oldestAt,
// oldestId }) aus EINEM lesenden Schnappschuss. Keine Handlung folgt daraus.
export function getAdminOperationsQueues() {
  return apiFetch("/admin/operations/queues", { auth: true });
}

// GET /admin/operations/queues/:key/cases — die Fälle EINER Aufgabe, älteste zuerst, seitenweise. Dieselbe Menge wie
// ihr Zähler; Kennung, Zeitpunkt und eigene Belegnummer, keine Personendaten. Unbekannter Schlüssel: 404.
const QUEUE_CASE_PARAMS = ["limit", "offset"];
export function getAdminOperationsQueueCases(key, { page = 1, pageSize = 25 } = {}) {
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = buildQuery({ limit: size, offset: (p - 1) * size }, QUEUE_CASE_PARAMS);
  return apiFetch(`/admin/operations/queues/${encodeURIComponent(key)}/cases${query}`, { auth: true });
}

// GET /admin/operations/runtime — Betriebssicht der API: Messzeilen je Minute, offene Auffälligkeiten und der Stand
// der Warnmail. Reines Lesen; die Antwort trägt Zähler, Zeitpunkte und feste Texte, keine Personen- oder Anbieterdaten.
export function getAdminOperationsRuntime() {
  return apiFetch("/admin/operations/runtime", { auth: true });
}

// POST /admin/operations/alert-test — sendet genau EINE als Test markierte Warnmail an die feste Betreiberadresse.
// Kein Empfänger und kein Inhalt aus der Anfrage; serverseitig eng begrenzt (429). 409 OPS_ALERT_DISABLED, wenn der
// Mailversand der Warnungen auf der Instanz abgeschaltet ist.
// Die Frist liegt ÜBER der Versandfrist des Servers: bräche der Browser zuerst ab, bliebe der Ausgang unbekannt —
// die Mail kann trotzdem hinausgehen (Regel in src/api/client.js).
export const ALERT_TEST_TIMEOUT_MS = 45000;
export function sendAdminOperationsAlertTest() {
  return apiFetch("/admin/operations/alert-test", { method: "POST", auth: true, timeoutMs: ALERT_TEST_TIMEOUT_MS });
}

// ── Supportanfragen (Admin) ─────────────────────────────────────────────────
// Erlaubte Query-Parameter laut Backendvertrag. `userId` filtert auf einen Kunden
// (Supportspalte im Kundenprofil) — dieselbe Liste, kein zweiter Endpunkt.
const SUPPORT_PARAMS = ["status", "category", "userId", "sort", "limit", "offset"];

// GET /admin/support-requests — read-only paginierte Liste; mit Suchtext dieselbe
// Liste als POST /admin/support-requests/search. UI arbeitet mit
// page/pageSize; hier zentral auf den Backendvertrag limit/offset gemappt.
// Die Liste liefert bewusst NICHT den vollen Nachrichtentext (nur eine
// serverseitig gekürzte Betreffvorschau). Kein Cache, kein Logging.
export function listAdminSupportRequests(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  if (query.q) return sucheSenden("/admin/support-requests/search", query, [...SUPPORT_PARAMS, "q"]);
  return apiFetch(`/admin/support-requests${buildQuery(query, SUPPORT_PARAMS)}`, { auth: true });
}

// GET /admin/support-requests/:id — read-only Detail (inkl. vollem Nachrichtentext,
// Kundendaten und `revision` für Optimistic Locking). Der Abruf wird serverseitig
// auditiert. Kein Cache, kein Logging von Response-Daten.
export function getAdminSupportRequest(id) {
  return apiFetch(`/admin/support-requests/${encodeURIComponent(id)}`, { auth: true });
}

// PATCH /admin/support-requests/:id — Status setzen und/oder internen Vermerk
// speichern. Der Body enthält `revision` (immer, Optimistic Locking) plus mindestens
// eines von `status` / `adminNote`; er wird zentral über buildSupportPatchBody
// zusammengesetzt (einzige Quelle der Wahrheit). Bei zwischenzeitlicher Änderung
// antwortet das Backend mit 409 und liefert den aktuellen Stand mit — der Aufrufer
// löst den Konflikt bewusst auf, es gibt KEINEN Auto-Retry.
//
// Fachlich: verschickt KEINE Kundenmail und verändert weder Sendung noch Rechnung
// oder Zahlung — die Bearbeitung ist rein organisatorisch.
export function updateAdminSupportRequest(id, payload = {}) {
  const body = buildSupportPatchBody(payload);
  return apiFetch(`/admin/support-requests/${encodeURIComponent(id)}`, {
    method: "PATCH",
    auth: true,
    body: JSON.stringify(body),
  });
}

// PATCH /admin/invoices/:id/paid — markiert eine Rechnung als bezahlt. Der Endpunkt
// ist backendseitig idempotent + transaktional (setzt status='paid'/paid_at, gibt
// den reservierten Kundenkredit einmalig frei, auditiert invoice.mark_paid). KEIN
// Body — Endpunkt und :id identifizieren das Ziel eindeutig. Bearer aus
// apiFetch(auth:true); kein Cache, kein Logging, kein direkter fetch. 401/403
// behandelt apiFetch zentral. Rohe Response zurück; der Aufrufer liest defensiv
// { message, alreadyPaid } und rendert nie das ganze Objekt.
export function markAdminInvoicePaid(id) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/paid`, {
    method: "PATCH",
    auth: true,
  });
}

// GET /admin/invoices/:id/pdf — auditierter Admin-Download der Rechnungs-PDF
// (Phase 3). Binärantwort (application/pdf) — der Aufrufer verarbeitet sie als
// Blob (utils/downloadInvoicePdf.js), niemals als öffentliche URL. Testdokumente
// sind für Admins erlaubt und serverseitig im Dateinamen gekennzeichnet.
export function getAdminInvoicePdf(id) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/pdf`, { auth: true });
}

// POST /admin/invoices/:id/generate-document — stößt die serverseitige
// PDF-Erzeugung an (bei pending_document) bzw. wiederholt sie (bei
// document_failed). Idempotent: erzeugt keine neue Rechnung/Nummer und
// überschreibt kein fertiges Dokument (already_ready/in_progress als no_op).
// KEIN Body; Antwort enthält nur Status + sichere Metadaten, nie PDF-Bytes.
export function generateAdminInvoiceDocument(id) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/generate-document`, {
    method: "POST",
    auth: true,
  });
}

// POST /admin/invoices/:id/send-email — kontrollierter Rechnungs-E-Mail-Versand
// (pending) bzw. erneuter Versuch (failed; das Backend klassifiziert als retry).
// Idempotent: bereits versendete Rechnungen antworten mit outcome already_sent
// OHNE zweiten Provider-Aufruf; die harte Testmodus-Sperre antwortet 409
// invoice_email_test_mode. KEIN Body — Empfänger/Inhalt stammen ausschließlich
// aus den serverseitig gespeicherten Snapshots, nie aus dem Client.
export function sendAdminInvoiceEmail(id) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/send-email`, {
    method: "POST",
    auth: true,
  });
}

// POST /admin/invoices/:id/resend-email — BEWUSSTER erneuter Versand eines
// bereits versendeten, unveränderten Rechnungsdokuments (nur Status sent;
// sonst 409 invoice_email_not_sent_yet). Auditiert als invoice.email_resend.
export function resendAdminInvoiceEmail(id) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/resend-email`, {
    method: "POST",
    auth: true,
  });
}

// ── Produktionsbereitschaft & PDF-Backfill (Phase 5, korrigierter Standardprozess) ──
// Alle drei Endpunkte sind serverseitig admin-geschützt (requireAdmin bleibt
// autoritativ). Die read-only GETs liefern ausschließlich secret-/PII-arme Felder
// (Feldnamen/Status/Zähler, nie Ausstellerwerte/Bankdaten/Snapshots). Der mutierende
// POST sendet AUSSCHLIESSLICH { confirm: true } — KEIN Empfänger, KEINE Preis-/
// Datumsangaben aus dem Client. Es gibt bewusst KEINE Produktiv-Konvertierungs- oder
// rückwirkende E-Mail-Sonderaktion mehr (auf ausdrücklichen Betreiberwunsch entfernt) —
// ein Admin nutzt für den E-Mail-Versand einer PDF-gebackfillten Rechnung den ganz
// normalen sendAdminInvoiceEmail-Wrapper oben.

// GET /admin/invoices/production-readiness — informative Anzeige, welche Aussteller-/
// Bank-/E-Mail-Stammdaten vor dem ersten echten Kunden noch ersetzt werden müssen.
// Blockiert NICHTS (weder den PDF-Backfill unten noch künftige Buchungen). Rohe
// Response zurück; der Aufrufer liest defensiv { ready, testMode, missingFields,
// placeholderFields, emailProviderReady, databaseReady, … Zähler }.
export function getInvoiceProductionReadiness() {
  return apiFetch(`/admin/invoices/production-readiness`, { auth: true });
}

// Erlaubte Query-Parameter für GET /admin/invoices/backfill-preview (Backend-Vertrag).
// Bewusst allowlisted; Pagination über limit/offset, status=missing|ready,
// generatable nur als "true"/"false".
const BACKFILL_PARAMS = ["status", "generatable", "limit", "offset"];

// GET /admin/invoices/backfill-preview — read-only Vorschau: für ALLE Rechnungen zu
// tatsächlich gebuchten Sendungen zeigt sie, ob bereits ein PDF vorliegt bzw. ob es
// aus den gespeicherten historischen Daten erzeugbar ist. UI arbeitet mit
// page/pageSize; hier zentral auf limit/offset gemappt. Filter werden allowlisted
// durchgereicht — keine erfundenen Felder, kein Cache, kein Logging. Rohe Response
// zurück; der Aufrufer liest defensiv { candidates, summary }.
export function listInvoiceBackfillPreview(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  return apiFetch(`/admin/invoices/backfill-preview${buildQuery(query, BACKFILL_PARAMS)}`, { auth: true });
}

// POST /admin/invoices/:id/backfill-document — erzeugt NUR das FEHLENDE PDF einer
// bestehenden, tatsächlich gebuchten Rechnung (nutzt dieselbe Erzeugungslogik wie
// der normale Buchungsfluss). Der Body ist exakt { confirm: true } (bewusste
// Bestätigung; das Backend lehnt sonst mit 400 ab). Serverseitig: KEINE neue
// Rechnungsnummer, KEINE Änderung von Preis/Datum, KEIN JUMiNGO-Aufruf, KEIN
// automatischer E-Mail-Versand. Antwort trägt nur Status/Metadaten, nie PDF-Bytes.
export function backfillInvoiceDocument(id) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/backfill-document`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ confirm: true }),
  });
}

// ── Rechtstexte (nur Admin, nur lesend) ─────────────────────────────────────
// Die vorbereiteten Entwürfe G1–G9 lesen — keine Freigabe, keine Änderung. Steht neben
// dem Backfill, weil der Einstieg auf derselben Seite liegt („Interne Vorschau-PDFs").
export function listAdminLegalDrafts() {
  return apiFetch("/admin/legal-drafts", { auth: true });
}
export function getAdminLegalDraft(id) {
  return apiFetch("/admin/legal-drafts/" + encodeURIComponent(id), { auth: true });
}
// Seitenvorschau der künftigen Rechtsseiten (abgeleitete Veröffentlichungsfassung der
// Entwürfe, offene Punkte, PDF mit Wasserzeichen) — nichts wird registriert oder veröffentlicht.
export function listAdminLegalPublications() {
  return apiFetch("/admin/legal-publications", { auth: true });
}
export function getAdminLegalPublication(id) {
  return apiFetch("/admin/legal-publications/" + encodeURIComponent(id), { auth: true });
}
export function getAdminLegalPublicationPdf(id) {
  return apiFetch("/admin/legal-publications/" + encodeURIComponent(id) + "/pdf", { auth: true, timeoutMs: 60000 });
}

// ── Öffentliche Adminantwort im Supportverlauf ───────────────────────────────
// POST /admin/support-requests/:id/messages — speichert eine für den Kunden
// SICHTBARE Antwort und erzeugt (serverseitig, in derselben Transaktion) dessen
// Glockenbenachrichtigung.
//
// Bewusst ein EIGENER Endpunkt neben dem PATCH (Status + interner Vermerk): die
// Trennung zwischen öffentlicher Antwort und interner Notiz soll nicht davon
// abhängen, welches Feld gerade befüllt wird. Der Body trägt ausschließlich den
// Nachrichtentext — die Sichtbarkeit setzt der Server fest auf „öffentlich".
// `idempotencyKey` identifiziert die Absendeaktion: eine Wiederholung nach einem
// verlorenen Response erzeugt serverseitig KEINE zweite Nachricht, keine zweite
// Kundenbenachrichtigung und keinen zweiten Auditeintrag. Der Body bleibt
// ausschliesslich `{ message }` — der Schluessel reist im Header.
export function replyAdminSupportRequest(id, message, idempotencyKey) {
  return apiFetch(`/admin/support-requests/${encodeURIComponent(String(id))}/messages`, {
    method: "POST",
    auth: true,
    headers: idempotencyHeader(idempotencyKey),
    body: JSON.stringify({ message }),
  });
}

// ── Vertriebspartnerprogramm (Admin) ─────────────────────────────────────────
// Eigene Parameter-Allowlists — die Kundenverträge (USER_PARAMS,
// SETTABLE_USER_STATUS) bleiben unangetastet. Jeder Body entsteht über die
// build…Body-Funktionen aus utils/adminSalesPartnerView.mjs; hier wird nur
// transportiert. Alle Endpunkte sind serverseitig adminpflichtig.
const SALES_PARTNER_LIST_PARAMS = ["status", "limit", "offset"];
const SALES_PARTNER_COMMISSION_PARAMS = ["month"];
const DISPATCH_EVIDENCE_QUEUE_PARAMS = ["limit", "offset"];

const partnerPath = (id) => `/admin/sales-partners/${encodeURIComponent(id)}`;
const jsonPost = (path, body, method = "POST") =>
  apiFetch(path, { method, auth: true, body: JSON.stringify(body) });

// GET /admin/sales-partners — page/pageSize → limit/offset wie bei den übrigen Listen;
// mit Suchtext dieselbe Liste als POST /admin/sales-partners/search.
export function listAdminSalesPartners(params = {}) {
  const { page = 1, pageSize = 25, ...filters } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { ...filters, limit: size, offset: (p - 1) * size };
  if (query.q) return sucheSenden("/admin/sales-partners/search", query, [...SALES_PARTNER_LIST_PARAMS, "q"]);
  return apiFetch(`/admin/sales-partners${buildQuery(query, SALES_PARTNER_LIST_PARAMS)}`, { auth: true });
}

export function getAdminSalesPartner(id) {
  return apiFetch(partnerPath(id), { auth: true });
}

export const approveAdminSalesPartner = (id, body) => jsonPost(`${partnerPath(id)}/approve`, body);
export const rejectAdminSalesPartner = (id, body) => jsonPost(`${partnerPath(id)}/reject`, body);
export const deactivateAdminSalesPartner = (id, body) => jsonPost(`${partnerPath(id)}/deactivate`, body);
// Body über buildReactivateBody: leer, nur bei Testpartnern im Pre-Live-Testmodus
// optional mit effectiveDate.
export const reactivateAdminSalesPartner = (id, body = {}) => jsonPost(`${partnerPath(id)}/reactivate`, body);
export const setAdminSalesPartnerLogin = (id, body) => jsonPost(`${partnerPath(id)}/login`, body, "PUT");
export const createAdminSalesPartnerRates = (id, body) => jsonPost(`${partnerPath(id)}/rates`, body);
export const createAdminSalesPartnerLevelRules = (id, body) => jsonPost(`${partnerPath(id)}/level-rules`, body);

// Konditionsangebot: Stand, Vorschau (speichert nichts), verbindliches Angebot, Rücknahme vor der Entscheidung.
export const getAdminConditionOffers = (id) => apiFetch(`${partnerPath(id)}/condition-offers`, { auth: true });
export const previewAdminConditionOffer = (id, draft) => jsonPost(`${partnerPath(id)}/condition-offers/preview`, draft);
export const createAdminConditionOffer = (id, body) => jsonPost(`${partnerPath(id)}/condition-offers`, body);
export const withdrawAdminConditionOffer = (id, offerId, version) =>
  jsonPost(`${partnerPath(id)}/condition-offers/${encodeURIComponent(offerId)}/withdraw`, { version });

// GET /admin/sales-partners/:id/commissions?month=YYYY-MM — nur ein gültiger Monat.
export function listAdminSalesPartnerCommissions(id, month) {
  const query = typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? { month } : {};
  return apiFetch(`${partnerPath(id)}/commissions${buildQuery(query, SALES_PARTNER_COMMISSION_PARAMS)}`, { auth: true });
}

// GET /admin/sales-partners/:id/review?limit=&offset= — die offenen Fälle eines Partners („Zu klären"), rein lesend.
const SALES_PARTNER_REVIEW_PARAMS = ["limit", "offset"];
export function getAdminSalesPartnerReview(id, { limit = 50, offset = 0 } = {}) {
  return apiFetch(`${partnerPath(id)}/review${buildQuery({ limit, offset }, SALES_PARTNER_REVIEW_PARAMS)}`, { auth: true });
}

// Globale Level-Regeln (samt Startwerten des Servers) und Obergrenzen (je
// aktuelle Version + Historie). Mit `partnerUserId` liefert der Server die
// individuellen Obergrenzen genau dieses Partners; der Body einer neuen
// Version entsteht über buildCapBody (mit partnerUserId: individuell).
const CAP_PARAMS = ["partnerUserId"];
export const getAdminSalesPartnerLevelRules = () => apiFetch("/admin/sales-partner-level-rules", { auth: true });
export const createAdminSalesPartnerGlobalLevelRules = (body) => jsonPost("/admin/sales-partner-level-rules", body);
export function getAdminSalesPartnerCaps(partnerUserId) {
  const query = partnerUserId !== undefined && partnerUserId !== null && /^[1-9][0-9]{0,15}$/.test(String(partnerUserId))
    ? { partnerUserId } : {};
  return apiFetch(`/admin/sales-partner-caps${buildQuery(query, CAP_PARAMS)}`, { auth: true });
}
export const createAdminSalesPartnerCap = (body) => jsonPost("/admin/sales-partner-caps", body);

// Provisionen: Rücknahme einer Entscheidung und manuelle Korrekturbuchung.
export const reverseAdminSalesPartnerDecision = (decisionId, body) =>
  jsonPost(`/admin/sales-partner-commissions/decisions/${encodeURIComponent(decisionId)}/reverse`, body);
export const createAdminSalesPartnerAdjustment = (body) => jsonPost("/admin/sales-partner-commissions/adjustments", body);

// Kundenzuordnung eines Kontos (Kundendetail).
export const getAdminUserSalesPartnerAttribution = (userId) =>
  apiFetch(`/admin/users/${encodeURIComponent(userId)}/sales-partner-attribution`, { auth: true });
export const setAdminUserSalesPartnerAttribution = (userId, body) =>
  jsonPost(`/admin/users/${encodeURIComponent(userId)}/sales-partner-attribution`, body, "PUT");

// Versandnachweise: Queue „Versandnachweis fehlt" und Entscheidung je Sendung.
export function listAdminDispatchEvidenceQueue(params = {}) {
  const { page = 1, pageSize = 25 } = params || {};
  const size = Number(pageSize) > 0 ? Math.floor(Number(pageSize)) : 25;
  const p = Number(page) >= 1 ? Math.floor(Number(page)) : 1;
  const query = { limit: size, offset: (p - 1) * size };
  return apiFetch(`/admin/dispatch-evidence/queue${buildQuery(query, DISPATCH_EVIDENCE_QUEUE_PARAMS)}`, { auth: true });
}
export const getAdminShipmentDispatchEvidence = (shipmentId) =>
  apiFetch(`/admin/shipments/${encodeURIComponent(shipmentId)}/dispatch-evidence`, { auth: true });
export const createAdminShipmentDispatchEvidence = (shipmentId, body) =>
  jsonPost(`/admin/shipments/${encodeURIComponent(shipmentId)}/dispatch-evidence`, body);

// ── Vertriebspartner: Abrechnungsdaten und Gutschriften ──────────────────────
// Jeder Body entsteht über utils/adminSalesPartnerSettlementView.mjs. Was ein
// Dokument erzeugt (Storno, Dokument erneut erzeugen), bekommt eine längere
// Frist als der Standard: ein Abbruch im Browser ließe den Ausgang offen.
const DOCUMENT_ACTION_TIMEOUT_MS = 60000;
const creditNotePath = (id) => `/admin/sales-partner-credit-notes/${encodeURIComponent(id)}`;

// Abrechnungsdaten eines Partners — mit vollständiger IBAN (manuelle Überweisung).
export const getAdminSalesPartnerBillingDetails = (id) =>
  apiFetch(`${partnerPath(id)}/billing-details`, { auth: true });
export const confirmAdminSalesPartnerBillingDetails = (id, body) =>
  jsonPost(`${partnerPath(id)}/billing-details/confirm`, body);
export const rejectAdminSalesPartnerBillingDetails = (id, body) =>
  jsonPost(`${partnerPath(id)}/billing-details/reject`, body);

// Gutschriften eines Partners; das PDF lädt der authentifizierte Blob-Abruf
// (utils/downloadDocument.js) über diesen Pfad — nie als Link mit Token.
export const listAdminSalesPartnerCreditNotes = (id) =>
  apiFetch(`${partnerPath(id)}/credit-notes`, { auth: true });
export const adminCreditNotePdfPath = (id) => `${creditNotePath(id)}/pdf`;
export const markAdminCreditNotePaid = (id, body) => jsonPost(`${creditNotePath(id)}/payout`, body);
export function cancelAdminCreditNote(id, body) {
  return apiFetch(`${creditNotePath(id)}/cancel`, {
    method: "POST", auth: true, body: JSON.stringify(body), timeoutMs: DOCUMENT_ACTION_TIMEOUT_MS,
  });
}
export function generateAdminCreditNoteDocument(id) {
  return apiFetch(`${creditNotePath(id)}/generate-document`, {
    method: "POST", auth: true, body: JSON.stringify({}), timeoutMs: DOCUMENT_ACTION_TIMEOUT_MS,
  });
}

// Abrechnungslauf: Vorschau eines abgeschlossenen Monats (nur ein gültiger
// Monat geht hinaus) und das Ausstellen je Partner mit dessen Fingerabdruck.
// Pre-Live-Testlauf: `scope: "test"` hängt scope=test an — kein anderer Wert.
const CREDIT_NOTE_PREVIEW_PARAMS = ["month", "scope"];
export function previewAdminCreditNotes(month, { scope } = {}) {
  const query = typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? { month } : {};
  if (scope === "test") query.scope = "test";
  return apiFetch(`/admin/sales-partner-credit-notes/preview${buildQuery(query, CREDIT_NOTE_PREVIEW_PARAMS)}`, { auth: true });
}
export function issueAdminCreditNote(body) {
  return apiFetch("/admin/sales-partner-credit-notes", {
    method: "POST", auth: true, body: JSON.stringify(body), timeoutMs: DOCUMENT_ACTION_TIMEOUT_MS,
  });
}

// ── Vertriebspartner: Pre-Live-Testmodus ─────────────────────────────────────
// Server-Schalter SALES_PARTNER_PRELIVE_TEST_MODE (Standard aus). Bis auf den
// Stand antwortet jeder Endpunkt bei abgeschaltetem Modus mit 404
// PRELIVE_TEST_MODE_DISABLED. Jeder Body entsteht über
// utils/salesPartnerPrelive.mjs; hier wird nur transportiert. Läufe, die viele
// Testdaten anlegen oder löschen, bekommen eine längere Frist — ein Abbruch im
// Browser ließe den Ausgang offen.
const PRELIVE_PATH = "/admin/sales-partner-prelive";
const PRELIVE_LONG_TIMEOUT_MS = 60000;
const PRELIVE_SHIPMENT_PARAMS = ["customerUserId", "partnerUserId", "limit", "offset"];
const PRELIVE_MAIL_PREVIEW_PARAMS = ["kind", "partnerUserId", "creditNoteId"];
const preliveLongPost = (path, body) => apiFetch(path, {
  method: "POST", auth: true, body: JSON.stringify(body), timeoutMs: PRELIVE_LONG_TIMEOUT_MS,
});

export const getAdminPreliveStatus = ({ signal } = {}) => apiFetch(`${PRELIVE_PATH}/status`, { auth: true, signal });
export const listAdminPreliveAccounts = ({ signal } = {}) => apiFetch(`${PRELIVE_PATH}/accounts`, { auth: true, signal });
export const createAdminPrelivePartner = (body) => jsonPost(`${PRELIVE_PATH}/partners`, body);
export const createAdminPreliveCustomer = (body) => jsonPost(`${PRELIVE_PATH}/customers`, body);
// Der Link lebt nur im Zustand der Seite — nie localStorage, nie ein Log.
export const createAdminPrelivePasswordLink = (accountId) =>
  jsonPost(`${PRELIVE_PATH}/accounts/${encodeURIComponent(accountId)}/password-link`, {});
// Query über shipmentListQuery (utils/salesPartnerPrelive.mjs).
export const listAdminPreliveShipments = (query = {}) =>
  apiFetch(`${PRELIVE_PATH}/shipments${buildQuery(query, PRELIVE_SHIPMENT_PARAMS)}`, { auth: true });
export const createAdminPreliveShipment = (body) => jsonPost(`${PRELIVE_PATH}/shipments`, body);
export const markAdminPreliveShipmentPaid = (shipmentId, body) =>
  jsonPost(`${PRELIVE_PATH}/shipments/${encodeURIComponent(shipmentId)}/paid`, body);
export const runAdminPreliveScenario = (body) => preliveLongPost(`${PRELIVE_PATH}/scenarios`, body);
export const runAdminPreliveCommissionRun = () => preliveLongPost(`${PRELIVE_PATH}/commission-run`, {});
// Query über buildMailPreviewQuery; das HTML zeigt die Seite nur im Sandbox-iframe.
export const getAdminPreliveMailPreview = (query = {}) =>
  apiFetch(`${PRELIVE_PATH}/mail-preview${buildQuery(query, PRELIVE_MAIL_PREVIEW_PARAMS)}`, { auth: true });
export const getAdminPreliveCleanup = () => apiFetch(`${PRELIVE_PATH}/cleanup`, { auth: true });
export const runAdminPreliveCleanup = (body) => preliveLongPost(`${PRELIVE_PATH}/cleanup`, body);

// Paket C (Go-Live): Unternehmerprüfung eines Kundenkontos — die Erklärungen der
// Registrierung (Unternehmer, AGB-Fassung) und die Prüfvermerke der Admins. Eigene
// Ressource neben dem Kundendetail; die Freischaltung hängt nicht daran.
export const getAdminUserBusinessEvidence = (userId) =>
  apiFetch(`/admin/users/${encodeURIComponent(userId)}/business-evidence`, { auth: true });
export const addAdminUserBusinessVerification = (userId, body) =>
  jsonPost(`/admin/users/${encodeURIComponent(userId)}/business-verifications`, body);

// Vereinbarung zur Auftragsverarbeitung eines Kunden: Nachweis der bestätigten Fassungen, nur lesend.
export const getAdminUserDataProcessingAgreement = (userId) =>
  apiFetch(`/admin/users/${encodeURIComponent(userId)}/data-processing-agreement`, { auth: true });

// Löschfrist eines Kundenkontos: Vertragsende und Zurückstellung. PUT setzt genau den angezeigten Stand aller drei
// Felder; gelöscht wird hier nichts. /admin/retention-checks: Nachweis der monatlichen Prüfungen, nur Zahlen.
export const getAdminUserRetention = (userId) =>
  apiFetch(`/admin/users/${encodeURIComponent(userId)}/retention`, { auth: true });
export const updateAdminUserRetention = (userId, { contractEndedOn, holdUntil, holdReason }) =>
  apiFetch(`/admin/users/${encodeURIComponent(userId)}/retention`, {
    method: "PUT", auth: true, body: JSON.stringify({ contractEndedOn, holdUntil, holdReason }),
  });
export const getAdminRetentionChecks = () => apiFetch("/admin/retention-checks", { auth: true });

// Öffentlicher Preisrechner (2026-10-16): globaler Besucheraufschlag und Schalter. Jede Änderung trägt die
// zuletzt gelesene Revision (409 PUBLIC_CALCULATOR_REVISION_CONFLICT mit `current`, wenn jemand anderes
// zwischenzeitlich gespeichert hat); ein unveränderter Wert ist beim Server ein No-op ohne Protokoll.
const PUBLIC_CALCULATOR_PATH = "/admin/public-calculator";
export const getAdminPublicCalculatorSettings = () => apiFetch(`${PUBLIC_CALCULATOR_PATH}/settings`, { auth: true });
export const updateAdminPublicCalculatorMarkup = ({ markupPercent, expectedRevision }) =>
  jsonPost(`${PUBLIC_CALCULATOR_PATH}/markup`, { markupPercent, expectedRevision }, "PUT");
export const updateAdminPublicCalculatorAvailability = ({ enabled, expectedRevision }) =>
  (typeof enabled === "boolean"
    ? jsonPost(`${PUBLIC_CALCULATOR_PATH}/availability`, { enabled, expectedRevision }, "PUT")
    : Promise.reject(new Error("invalid_enabled")));

// ── Manuell erstellte Rechnungen (Auftrag 2 / P1, 2026-10-17) ─────────────────────────────────────────
// Backendvertrag routes/admin/manualInvoices.js. Beträge rechnet ausschließlich der Server; der Client sendet
// Einzelpreise in Cent, Mengen und Rabatte als Dezimaltext. Ein Entwurf ist keine Rechnung: erst
// issueManualInvoiceDraft vergibt die Nummer — nie automatisch, nie mit E-Mail.

// GET /admin/manual-invoices/status — Schalter, Ausstellerreife (nur Feldnamen), Steuersatz, Grenzen.
export function getManualInvoiceStatus() {
  return apiFetch(`/admin/manual-invoices/status`, { auth: true });
}

// POST /admin/manual-invoices/customers/search — Kundensuche (ab 2 Zeichen, höchstens 20 Treffer) mit Rechnungsanschrift.
export function searchManualInvoiceCustomers(q) {
  return sucheSenden("/admin/manual-invoices/customers/search", { q }, ["q"]);
}

// GET /admin/manual-invoices/drafts — offene Entwürfe.
export function listManualInvoiceDrafts() {
  return apiFetch(`/admin/manual-invoices/drafts?limit=100`, { auth: true });
}

// POST /admin/manual-invoices/drafts — Entwurf anlegen (vollständige Fassung).
export function createManualInvoiceDraft(body) {
  return apiFetch(`/admin/manual-invoices/drafts`, { method: "POST", auth: true, body: JSON.stringify(body) });
}

// GET /admin/manual-invoices/drafts/:id — Entwurf mit Serversummen und Ausstellungssperren.
export function getManualInvoiceDraft(id) {
  return apiFetch(`/admin/manual-invoices/drafts/${encodeURIComponent(id)}`, { auth: true });
}

// PUT /admin/manual-invoices/drafts/:id — vollständige Fassung + revision (veraltete Fassung → 409).
export function updateManualInvoiceDraft(id, body) {
  return apiFetch(`/admin/manual-invoices/drafts/${encodeURIComponent(id)}`, { method: "PUT", auth: true, body: JSON.stringify(body) });
}

// DELETE /admin/manual-invoices/drafts/:id?revision=N — offenen Entwurf verwerfen.
export function deleteManualInvoiceDraft(id, revision) {
  return apiFetch(`/admin/manual-invoices/drafts/${encodeURIComponent(id)}?revision=${encodeURIComponent(revision)}`, {
    method: "DELETE", auth: true,
  });
}

// GET /admin/manual-invoices/drafts/:id/preview — PDF „Entwurf – keine Rechnung" (Binärantwort, kein Schreibzugriff).
export function getManualInvoicePreview(id) {
  return apiFetch(`/admin/manual-invoices/drafts/${encodeURIComponent(id)}/preview`, { auth: true });
}

// POST /admin/manual-invoices/preview — Live-Vorschau der UNGESPEICHERTEN Felder (Rechnungseditor 2026-11-21):
// JSON mit PDF (base64), Bereichskarte, Serversummen, Sperren und Fingerabdruck. Zustandslos: keine Nummer, kein
// Entwurf, keine Forderung. `signal` bricht eine überholte Vorschau ab.
export function previewManualInvoice(body, { signal } = {}) {
  return apiFetch(`/admin/manual-invoices/preview`, { method: "POST", auth: true, body: JSON.stringify(body), signal });
}

// GET /admin/manual-invoices/drafts/:id/review — Prüfansicht des GESPEICHERTEN Entwurfs (Form wie die Vorschau,
// dazu draftId und revision). Ihr Fingerabdruck bindet das Ausstellen an genau diesen Beleg.
export function reviewManualInvoiceDraft(id, { signal } = {}) {
  return apiFetch(`/admin/manual-invoices/drafts/${encodeURIComponent(id)}/review`, { auth: true, signal });
}

// POST /admin/manual-invoices/sources/search { kind: shipment|order, userId, q } — gebuchte Sendungen bzw. Lageraufträge
// EINES Kunden mit Abrechnungsstand (bestehende Rechnungen, zulässige Arten, Sperrgründe); nur lesend, höchstens 20.
export function searchManualInvoiceSources({ kind, userId, q = "" }, { signal } = {}) {
  return sucheSenden("/admin/manual-invoices/sources/search", { kind, userId, q }, ["kind", "userId", "q"], { signal });
}

// POST /admin/manual-invoices/drafts/:id/issue — bewusst ausstellen. Der Body trägt NUR die geprüfte Fassung, den
// Fingerabdruck der Prüfansicht und die ausdrückliche Bestätigung; ein Doppelklick liefert serverseitig dieselbe
// Rechnung (alreadyIssued). Weicht der Beleg seit der Prüfung ab, antwortet der Server 409 (neu prüfen).
export function issueManualInvoiceDraft(id, revision, fingerprint) {
  return apiFetch(`/admin/manual-invoices/drafts/${encodeURIComponent(id)}/issue`, {
    method: "POST", auth: true, body: JSON.stringify({ revision, fingerprint, confirm: true }),
  });
}

// POST /admin/invoices/:id/reversal-record — Storno vermerken (nur manuelle Rechnungen; der Stornobeleg entsteht
// außerhalb, vermerkt werden Nummer, Datum, Begründung und freigebende Person).
// POST /admin/invoices/:id/reversal-invoice — Stornorechnung im System (Schritt 3): Vollstorno mit eigener Nummer
// (CE-ST), PDF serverseitig; keine E-Mail, keine Zahlung. Der Download läuft über utils/downloadInvoicePdf.js.
export function createInvoiceReversalInvoice(id, body) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/reversal-invoice`, {
    method: "POST", auth: true, body: JSON.stringify({ ...body, confirm: true }),
  });
}

// Gutschriften, Zahlungen und Erstattungen einer Rechnung. Jeder Vorgang trägt einen Schlüssel (idempotencyKey) und die
// ausdrückliche Bestätigung im Body (utils/adminInvoiceLedgerView.mjs). Keiner sendet eine E-Mail oder bewegt Geld.
const rechnungsvorgang = (id, pfad, body) =>
  apiFetch(`/admin/invoices/${encodeURIComponent(id)}/${pfad}`, { method: "POST", auth: true, body: JSON.stringify(body) });
export const createInvoiceCreditNote = (id, body) => rechnungsvorgang(id, "credit-notes", body);
export const reverseInvoiceCreditNote = (id, creditNoteId, body) =>
  rechnungsvorgang(id, `credit-notes/${encodeURIComponent(creditNoteId)}/reversal`, body);
export const recordInvoicePayment = (id, body) => rechnungsvorgang(id, "payments", body);
export const recordInvoiceRefund = (id, body) => rechnungsvorgang(id, "refunds", body);
export const reverseInvoicePayment = (id, body) => rechnungsvorgang(id, "payment-reversals", body);

export function recordInvoiceReversal(id, body) {
  return apiFetch(`/admin/invoices/${encodeURIComponent(id)}/reversal-record`, {
    method: "POST", auth: true, body: JSON.stringify({ ...body, confirm: true }),
  });
}
