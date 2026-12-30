import { buildDraftListParams, toQueryString } from "../utils/draftsView.mjs";

export const API = import.meta.env.VITE_API_URL;

export const token = () => localStorage.getItem("ce_token");

export const authH = () => ({
  "Content-Type": "application/json",
  Authorization: `Bearer ${token()}`,
});

export const jsonH = { "Content-Type": "application/json" };

// ── Central auth-error handler ───────────────────────────────────────────────
// AuthContext registers a handler here; apiFetch invokes it on a 401/403 from
// an authenticated request (auth: true). Public requests never trigger it.
let authErrorHandler = null;
export const setAuthErrorHandler = (fn) => { authErrorHandler = fn; };

// Macht den registrierten Handler für Sonderfälle aufrufbar, die bewusst kein
// `auth: true` nutzen (z.B. Passwortänderung, wo ein 401 meist "falsches
// Passwort" statt "Session ungültig" bedeutet, aber im P3-Fall doch Session-
// Invalidierung sein kann).
export const triggerAuthError = () => { if (authErrorHandler) authErrorHandler(); };

// ── Sicherheitsbestätigung und Passkey-Pflicht im Adminbereich (Betreiberauftrag 2026-11-22, D7) ────────────────────
// Der Server antwortet bei gültiger Sitzung mit 428, nie mit 401/403 (die hießen hier „Sitzung beendet“):
//   • STEP_UP_REQUIRED — eine kritische Adminaktion braucht eine frische Passkey-Bestätigung. requireAdmin lehnt sie
//     VOR dem Routenhandler ab: die Aktion ist nicht gelaufen. Der Adminrahmen registriert einen Handler, der den
//     Bestätigungsdialog zeigt und true liefert, wenn der Passkey bestätigt hat — erst dann wird GENAU DIESE Anfrage
//     genau einmal wiederholt (die einzige Wiederholung in apiFetch; sie kann keine Aktion doppelt auslösen, weil die
//     erste nachweislich nicht ausgeführt wurde). Abbruch: die 428-Antwort geht unverändert an den Aufrufer.
//   • PASSKEY_SETUP_REQUIRED — der Pflichtschalter ist an und die Sitzung hat keinen zweiten Faktor: der Handler führt
//     auf die Sicherheitsseite. Keine Abmeldung.
let stepUpHandler = null;
export const setStepUpHandler = (fn) => { stepUpHandler = typeof fn === "function" ? fn : null; };
let passkeySetupHandler = null;
export const setPasskeySetupHandler = (fn) => { passkeySetupHandler = typeof fn === "function" ? fn : null; };

async function codeDerAntwort(res) {
  try {
    const d = await res.clone().json();
    return d && typeof d.code === "string" ? d.code : null;
  } catch {
    return null;
  }
}

// ── Zeitüberschreitung (Phase 1 Betriebsreife, F5) ───────────────────────────
// Bis zu diesem Paket hatte KEIN Request ein Zeitlimit: ein hängender Server
// (Verbindung angenommen, nie geantwortet) ließ jeden Lade-Spinner unbegrenzt
// stehen. Jetzt trägt jeder apiFetch-Aufruf ein Standardlimit von 30 s bis zum
// EINTREFFEN DER ANTWORTKOPFZEILEN; lang laufende Vorgänge übergeben ein
// eigenes `timeoutMs`, das über der Serverfrist ihres Anbieteraufrufs liegt —
// sonst bräche der Browser ab, bevor der Server seine Antwort (oder seinen
// Fehler) senden kann: Angebotsvergleich in „Neue Sendung" und Preisrechner
// 75 s, Adressart-Optionen und Neubepreisung der Absicherung 75 s (serverseitig
// je ein Anbieterquote bis 55 s); Sendungsverfolgung 65 s (Trackingabruf bis
// 50 s); Buchung 150 s — die /book-Kette spricht den Provider mehrfach mit
// Timeouts von in Summe deutlich über 100 s; Zoll-PDF-Upload 90 s.
//
// Drei Fehlerklassen, strikt getrennt:
//   • ApiTimeoutError  — UNSER Limit hat abgebrochen. Eigener Name/Code, damit
//     Aufrufer (v. a. die Buchung) ihn von einem gewöhnlichen Netzfehler
//     unterscheiden können: bei /book heißt Timeout „Ausgang UNBEKANNT", nicht
//     „bitte erneut versuchen".
//   • AbortError des AUFRUFERS — unverändert weitergeworfen (Original), damit
//     die bestehende Stille-Abbruch-Behandlung (Sequenz-/Debounce-Muster der
//     Picker und des Preisrechners) exakt wie bisher greift.
//   • alles andere (echter Netz-/Serverfehler) — unverändert weitergeworfen.
//
// Es gibt KEINEN automatischen Retry in diesem Client — und nach einem Zeitlimit,
// Abbruch oder unklaren Serverfehler von /book ausdrücklich niemals: ein
// wiederholter /book könnte eine zweite echte Bestellung auslösen. Die einzige
// Ausnahme liegt außerhalb dieser Datei: Meldet der Server „kein Buchungsplatz
// frei" (nachweislich nichts beauftragt), wartet die Buchungsseite und sendet
// dieselbe Buchung erneut (utils/bookingQueue.mjs).
export class ApiTimeoutError extends Error {
  constructor(timeoutMs) {
    super(`Der Server hat innerhalb von ${Math.round(timeoutMs / 1000)} Sekunden nicht geantwortet.`);
    this.name = "ApiTimeoutError";
    this.code = "API_TIMEOUT";
    this.timeoutMs = timeoutMs;
  }
}
export const isApiTimeout = (e) => !!e && e.name === "ApiTimeoutError";

export const DEFAULT_TIMEOUT_MS = 30000;

// ── Öffentliche Kundenbereich-Demo (src/demo/) ───────────────────────────────
// In der Demo-Welt (/demo, eigene Seitenladung) beantwortet eine Datenquelle im Browser jede Anfrage — apiFetch ruft
// dann fetch NIE auf, setzt keinen Bearer-Header und löst keine Abmeldung aus. Gesetzt wird der Transport
// ausschließlich von demo/demoStart.mjs, bevor die Anwendung startet; außerhalb von /demo bleibt er null.
let demoTransport = null;
export const setzeDemoTransport = (fn) => { demoTransport = typeof fn === "function" ? fn : null; };

// ── Minimal central fetch wrapper (no dependency, no global fetch patch) ─────
// apiFetch("/path", { auth, method, body, headers, timeoutMs, signal, ... })
//   - auth: true  → adds Authorization (Bearer) + JSON Content-Type via authH()
//   - On 401/403 for an authenticated request: removes ce_token and fires the
//     central auth-error handler (→ logout + redirect). The raw Response is
//     still returned so existing callers keep their own .ok/.json()/status logic.
//   - Public requests (auth falsy) pass through untouched; their 401/403 is
//     returned normally and never triggers a logout.
//   - timeoutMs: Limit bis zu den Antwortkopfzeilen (Default 30 s; 0/null = aus).
//     Ein Aufrufer-Signal bleibt voll wirksam (beides bricht denselben fetch ab).
export async function apiFetch(pathOrUrl, options = {}) {
  if (demoTransport) return demoTransport(pathOrUrl, options);
  const { auth = false, headers, timeoutMs = DEFAULT_TIMEOUT_MS, signal, _nachBestaetigung = false, ...rest } = options;
  const url = /^https?:\/\//.test(pathOrUrl) ? pathOrUrl : `${API}${pathOrUrl}`;
  // Das Token, mit dem DIESE Anfrage läuft (für die Abmeldeentscheidung unten).
  const gesendetesToken = auth ? token() : null;
  // FormData (Multipart-Upload): der Browser MUSS den Content-Type inklusive
  // Boundary selbst setzen. Daher bei auth:true nur den Bearer-Header, KEINEN
  // JSON-Content-Type. Rückwärtskompatibel — greift ausschließlich für FormData.
  const isFormData = typeof FormData !== "undefined" && rest.body instanceof FormData;
  const authHeaders = auth ? (isFormData ? { Authorization: `Bearer ${token()}` } : authH()) : null;
  const finalHeaders = auth ? { ...authHeaders, ...headers } : headers;

  // Aufrufer-Signal und Zeitlimit auf EINEN Controller zusammenführen. Nach dem
  // Eintreffen der Kopfzeilen wird der Timer gelöscht — ein langsamer Body wird
  // bewusst nicht abgebrochen (das Ziel ist der hängende, nie antwortende Server).
  const controller = new AbortController();
  const onCallerAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onCallerAbort, { once: true });
  }
  const timer = timeoutMs ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let res;
  try {
    res = await fetch(url, { ...rest, headers: finalHeaders, signal: controller.signal });
  } catch (e) {
    // Reihenfolge tragend: ein Abbruch DES AUFRUFERS bleibt das Original —
    // erst ein Abbruch, den niemand angefordert hat, ist unser Timeout.
    if (signal && signal.aborted) throw e;
    if (e && e.name === "AbortError") throw new ApiTimeoutError(timeoutMs);
    throw e;
  } finally {
    if (timer) clearTimeout(timer);
    if (signal) signal.removeEventListener("abort", onCallerAbort);
  }
  if (auth && res.status === 428 && !_nachBestaetigung) {
    const code = await codeDerAntwort(res);
    if (code === "STEP_UP_REQUIRED" && stepUpHandler) {
      let bestaetigt = false;
      try { bestaetigt = (await stepUpHandler()) === true; } catch { bestaetigt = false; }
      // Wiederholt wird nur mit DEMSELBEN Token: hat sich währenddessen in einem anderen Tab jemand anderes angemeldet,
      // liefe die Aktion sonst unter dessen Sitzung (Sicherheitsprüfung FE-1, B2). Dann bleibt es bei der 428.
      if (bestaetigt && token() === gesendetesToken) return apiFetch(pathOrUrl, { ...options, _nachBestaetigung: true });
    } else if (code === "PASSKEY_SETUP_REQUIRED" && passkeySetupHandler) {
      passkeySetupHandler();
    }
    return res;
  }
  if (auth && (res.status === 401 || res.status === 403)) {
    // Wurde das Token inzwischen durch ein NEUES ersetzt (erster Passkey: der Server tauscht die Sitzung aus; neue
    // Anmeldung in einem anderen Tab), betrifft diese Ablehnung nur das alte Token — die neue Sitzung bleibt.
    const aktuell = token();
    const ersetzt = Boolean(aktuell && gesendetesToken && aktuell !== gesendetesToken);
    if (!ersetzt) {
      localStorage.removeItem("ce_token");
      if (authErrorHandler) authErrorHandler();
    }
  }
  return res;
}

// ── Jumingo Access-Point / Paketshop-Suche (read-only) ───────────────────────
// Dünner Wrapper um POST /api/jumingo/access-points-search (auth-geschützt,
// read-only Proxy). Reine Orientierungs-/Anzeigesuche: KEINE Buchung, KEINE
// Persistenz — die Auswahl fließt bewusst NICHT in den /book-Payload. Die
// `carrierCodes` setzt der Aufrufer und sie müssen serverseitig allowlisted
// sein (aktuell ausschließlich "ups"). Gibt die rohe Response zurück; der
// Aufrufer wertet Status/JSON selbst aus (konsistent mit den übrigen Callern).
export function searchAccessPoints({ carrierCodes, countryCode, postCode, city, street, radius, onlyOpen }) {
  return apiFetch(`/api/jumingo/access-points-search`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ carrierCodes, countryCode, postCode, city, street, radius, onlyOpen }),
  });
}

// ── Abholzeitfenster: kundengewähltes Von/Bis-Fenster auf dem Draft laden/speichern ──
// GET/POST /api/jumingo/draft/pickup-window (auth, nur eigener Draft). Zeiten als "HH:mm".
// Speichern fail-closed: beide gesetzt ODER beide null; beide null → Fenster löschen.
// Buchungswirksam erst serverseitig im /book (dort autoritativ gegen den frischen Tarif geprüft;
// bei Drift 409 PICKUP_WINDOW_CHANGED). Gibt die rohe Response zurück — Aufrufer wertet selbst aus.
// Adressiert wird über den ConfidaraExpress-Sendungshandle `ceShipmentId` (shipments.id) —
// dieselbe Kennung wie Label, Tracking und Stornoanfrage. Eine Providerreferenz kennt der
// Client nicht.
// Einheitlicher Abholtermin (2026-10-24): `offerId` nennt das Angebot, für das der Kunde das Fenster
// einstellt. Der Server bindet den Wunsch daran — nach einem Tarifwechsel erscheint er am neuen Tarif
// nicht und wird dort nicht gebucht. Ohne Kennung wird nichts mitgeschickt (kein leerer Parameter).
const angebotsKennung = (offerId) => (typeof offerId === "string" && offerId.trim() !== "" ? offerId.trim() : null);

export function getDraftPickupWindow(ceShipmentId, offerId) {
  const id = encodeURIComponent(String(ceShipmentId ?? "").trim());
  const angebot = angebotsKennung(offerId);
  const zusatz = angebot ? `&offerId=${encodeURIComponent(angebot)}` : "";
  return apiFetch(`/api/jumingo/draft/pickup-window?ceShipmentId=${id}${zusatz}`, { auth: true });
}

export function saveDraftPickupWindow({ ceShipmentId, offerId, pickupTimeFrom, pickupTimeUntil }) {
  const angebot = angebotsKennung(offerId);
  return apiFetch(`/api/jumingo/draft/pickup-window`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ ceShipmentId, ...(angebot ? { offerId: angebot } : {}), pickupTimeFrom, pickupTimeUntil }),
  });
}

// ── „Versandbereich aktiv" (auth, TG-Cold-Start 2026-10-06) ───────────────────
// POST /api/offers/prepare — ohne Body, Antwort 204. Der Server entscheidet still, ob ein Anbieter vorgewärmt
// wird; die Oberfläche wartet nicht darauf, zeigt nichts an und verschluckt jeden Fehler. Kurze eigene Frist:
// die Antwort kommt sofort, ein hängender Request darf nichts offenhalten.
export function notifyShippingActive(trigger) {
  const t = encodeURIComponent(String(trigger || "page"));
  return apiFetch(`/api/offers/prepare?trigger=${t}`, { method: "POST", auth: true, timeoutMs: 10000 })
    .then(() => undefined, () => undefined);
}

// ── Versicherung: Live-Repricing (auth) ──────────────────────────────────────
// POST /api/insurance/reprice — die providerneutrale Neubepreisung einer gewählten
// Zusatzabsicherung. Welcher Vertrag gilt, entscheidet der Server anhand der
// `offerId`: das Stufenmodell (Standard/Premium) läuft dort unverändert durch den
// bisherigen Handler, das Deckungsbetragsmodell bindet Preis und Auswahl an das
// Angebot. WICHTIG (Backend-Vertrag): es werden KEINE Client-Preise übertragen; im
// Stufenmodell bleibt `insuranceType` FLACH. Gibt die rohe Response zurück (der
// Aufrufer wertet Status/JSON selbst aus, konsistent mit den übrigen Callern).
// Optionales AbortSignal, um veraltete In-Flight-Requests abzubrechen.
export function repriceInsurance(payload, { signal } = {}) {
  return apiFetch(`/api/insurance/reprice`, {
    method: "POST",
    auth: true,
    body: JSON.stringify(payload),
    // Je nach Angebot bepreist der Server die Absicherung mit einem frischen Anbieterquote
    // (bis 55 s) — der Standard von 30 s bräche vorher ab.
    timeoutMs: 75000,
    signal,
  });
}

// ── Art der Lieferadresse nach der Angebotsauswahl (auth) ────────────────────
// POST /api/offers/price-input-options — die Zuschlagsoptionen eines Angebots, das die Angabe
// braucht. Gesendet werden AUSSCHLIESSLICH Angebotskennung und Preisstand — kein Preis, keine
// Adresse. Der Server bepreist beide Möglichkeiten selbst und nennt Zuschlag und Totals.
// Gibt die rohe Response zurück (der Aufrufer wertet Status/JSON selbst aus).
export function loadPriceInputOptions({ offerId, offerRevision }, { signal } = {}) {
  return apiFetch(`/api/offers/price-input-options`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ offerId, offerRevision }),
    // Der Server bepreist beide Möglichkeiten beim Dienstleister (zwei parallele Quotes, je bis
    // 55 s) — dieselbe Frist wie der Preisrechner, nicht der Standard von 30 s.
    timeoutMs: 75000,
    signal,
  });
}

// POST /api/offers/price-inputs — bindet die gewählte Angabe aus dem serverseitigen
// Optionsstand. `expectedShippingGross` ist der Versandbetrag, den der Kunde gesehen hat: ein
// Konsistenzwächter, keine Preisangabe. Gibt die rohe Response zurück.
export function bindPriceInputs({ offerId, offerRevision, optionsId, deliveryIsResidential, expectedShippingGross },
                                { signal } = {}) {
  return apiFetch(`/api/offers/price-inputs`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ offerId, offerRevision, optionsId, deliveryIsResidential, expectedShippingGross }),
    signal,
  });
}

// ── Gutschein prüfen / Checkout-Vorschau (auth) ──────────────────────────────
// POST /api/jumingo/cart-total — der Server bepreist den Entwurf beim Provider und prüft
// optional einen Gutscheincode.
//
// WICHTIG (Backend-Vertrag): Gesendet werden AUSSCHLIESSLICH Auswahlangaben — welche Sendung,
// welcher Tarif, welcher Codewunsch. NIEMALS Beträge, Rabatthöhen oder Prozentwerte: das
// Backend würde sie ohnehin ignorieren, und ein Client darf keinen Preis vorgeben. Zurück
// kommen ausschließlich fertige CE-Kundenbeträge (Allowlist) — keine Providerpreise.
//
// Das Frontend entscheidet NIE selbst, ob ein Code gilt. Es gibt keine clientseitige Regel
// „Code X ⇒ 100 %"; der 0-Euro-Zustand entsteht allein aus dieser serverbestätigten Antwort.
// customsData ist OPTIONAL und wird nur bei zollpflichtigen Sendungen mitgegeben — genau der
// Block, den /book ohnehin sendet, aus derselben Quelle im Formular (nichts wird doppelt
// erfasst). Er ist nötig, weil /cart/total den Zustand bepreist, den die Sendung BEIM PROVIDER
// hat: ohne Zolldaten bleibt eine Drittlandsendung dort `missing_data` und der Warenkorb
// unbepreist. Bei EU/DE fehlt das Feld wie bisher und der Request ist byte-identisch zu vorher.
// Auch hier gilt unverändert: KEINE Beträge, keine Rabatthöhen, keine Prozentwerte.
export function checkVoucher({ ceShipmentId, tariffId, shipperTariffId, voucherCode, customsData }, { signal } = {}) {
  return apiFetch(`/api/jumingo/cart-total`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({
      ceShipmentId, tariffId, shipperTariffId, voucherCode,
      ...(customsData ? { customsData } : {}),
    }),
    signal,
  });
}

// ── Tracking (auth) ──────────────────────────────────────────────────────────
// Neutraler Trackingvertrag (TG22 Paket A): jede Kunden-Trackingantwort hat für jeden
// Einkaufsweg dieselbe flache Form. Gelesen wird AUSSCHLIESSLICH die oberste Ebene; ein
// Rohobjekt eines Anbieters (`tracking`) gehört nicht zum Vertrag und wird weder gelesen
// noch weitergereicht.
function selectTracking(d) {
  const payload = d && typeof d === "object" ? d : {};
  const pick = (key) => payload[key];
  return {
    trackingAvailable:   pick("trackingAvailable"),
    trackingNumber:      pick("trackingNumber"),
    // TG-F6: ALLE Trackingreferenzen der Sendung (Textliste in Anbieterreihenfolge). Fehlt
    // sie, bleibt es bei der Einzelnummer darüber.
    trackingReferences:  pick("trackingReferences"),
    trackingStatus:      pick("trackingStatus"),
    carrierTrackingPage: pick("carrierTrackingPage"),
    // Providerneutrale Transportabschnitte mit Ereignissen (siehe utils/trackingLegsView.mjs).
    trackingLegs:        Array.isArray(payload.trackingLegs) ? payload.trackingLegs : undefined,
    trackingStatusText:  pick("trackingStatusText"),
    pickupIssue:         pick("pickupIssue"),
    deliveryProgress:    pick("deliveryProgress"),
    multiPackage:        pick("multiPackage"),
    carrier:             pick("carrier"),
    liveTracking:        pick("liveTracking"),
  };
}

// getTracking(shipmentId): GET /api/shipments/:shipmentId/tracking über das
// zentrale apiFetch (Bearer-Auth; 401/403 → zentraler Logout/Redirect).
// `shipmentId` ist der ConfidaraExpress-Sendungshandle (shipments.id) — dieselbe
// ID wie bei Label und Stornoanfrage. Die Providerreferenz löst das Backend
// intern auf; sie verlässt den Server nicht mehr.
// Wirft NICHT bei HTTP-Fehlern, sondern liefert { ok:false, status } zurück,
// damit der Aufrufer wie gewohnt eine kundenfreundliche Statusmeldung wählen
// kann. Bei Erfolg: { ok:true, status, ...defensiv selektierte Felder }.
// Kein Logging von Daten.
export async function getTracking(shipmentId) {
  const id = encodeURIComponent(String(shipmentId ?? "").trim());
  // Der Server fragt den Trackingstand live beim Anbieter ab (bis 50 s) und antwortet bei einem
  // Ausfall mit dem gespeicherten Stand — der Standard von 30 s bräche vorher ab.
  const r = await apiFetch(`/api/shipments/${id}/tracking`, { auth: true, timeoutMs: 65000 });
  if (!r.ok) return { ok: false, status: r.status };
  let d = {};
  try { d = await r.json(); } catch { /* leerer / kein JSON-Body → Defaults */ }
  return { ok: true, status: r.status, ...selectTracking(d) };
}

// ── Laufender Sammelzeitraum ─────────────────────────────────────────────────
// Read-only Vorschau auf den noch offenen 7-Tage-Zeitraum eines Kontos mit
// Sammelabrechnung. Der Aufruf erzeugt KEINE Rechnung und verändert nichts.
//
// Adressiert wird ohne Konto-ID — das Konto steht im JWT, die Mandantentrennung
// ist damit strukturell und nicht durch eine Prüfung erkauft (dieselbe Regel wie
// beim Firmenlogo).
//
// Wirft NICHT bei HTTP-Fehlern: die Karte soll bei einem Ausfall eine ruhige
// Hinweiszeile zeigen können, statt zu brechen.
export async function getCurrentConsolidatedPeriod() {
  const r = await apiFetch(`/kunde/consolidated-invoice/current`, { auth: true });
  if (!r.ok) return { ok: false, status: r.status };
  let d = {};
  try { d = await r.json(); } catch { /* leerer / kein JSON-Body → Defaults */ }
  return { ok: true, status: r.status, data: d };
}

// ── Antrag auf Sammelrechnung (P5, Canonical v2.111) ─────────────────────────
// Ein Antrag ist KEINE Umstellung: genehmigen darf nur ConfidaraExpress. Adressiert wird ohne
// Konto-ID — das Konto steht im JWT (dieselbe Regel wie beim Sammelzeitraum). Keiner der drei Wege
// wirft bei HTTP-Fehlern: die Karte zeigt Serverwahrheit, Servertext oder eine ruhige Hinweiszeile.
async function antragsAntwort(r) {
  let d = {};
  try { d = await r.json(); } catch { /* leerer / kein JSON-Body → Defaults */ }
  return { ok: r.ok, status: r.status, data: d };
}

// GET /kunde/billing-mode-requests/current — neuester eigener Antrag, Abrechnungsart, Verfügbarkeit.
export async function getBillingModeRequest() {
  return antragsAntwort(await apiFetch(`/kunde/billing-mode-requests/current`, { auth: true }));
}

// POST /kunde/billing-mode-requests — gesendet wird ausschließlich die optionale Begründung.
export async function createBillingModeRequest(note) {
  return antragsAntwort(await apiFetch(`/kunde/billing-mode-requests`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ note: typeof note === "string" ? note : "" }),
  }));
}

// DELETE /kunde/billing-mode-requests/current — den offenen eigenen Antrag zurückziehen.
export async function withdrawBillingModeRequest() {
  return antragsAntwort(await apiFetch(`/kunde/billing-mode-requests/current`, { method: "DELETE", auth: true }));
}

// ── Zoll-Handelsrechnung (Customs commercial invoice) ────────────────────────
// Dünne Wrapper um das auth-geschützte Confidara-Gateway.
// `:shipmentId` ist der ConfidaraExpress-Sendungshandle `ceShipmentId` (shipments.id) —
// serverseitig über id + user_id aufgelöst. Die Providerreferenz löst ausschließlich das
// Backend auf; der Client kennt sie nicht (TG22 Paket A). Wer diese Zuordnung ändert,
// prüft sie am Backendpfad, nicht an einem Kommentar.
//
// Die PDF wird NUR über dieses Gateway übertragen — NIE direkt an einen Anbieter aus dem Browser.
// Kein Logging von Datei-/Body-Daten, keine Base64, keine Client-Persistenz.
const ciPath = (ceShipmentId) =>
  `/api/shipments/${encodeURIComponent(String(ceShipmentId ?? "").trim())}/commercial-invoice`;

// GET → { present: true|false, document: {...}|null }. Rohe Response zurück; der
// Aufrufer liest Status/JSON defensiv (kein rohes Objekt rendern).
export function getCommercialInvoiceStatus(shipmentId) {
  return apiFetch(ciPath(shipmentId), { auth: true });
}

// POST multipart/form-data mit GENAU einem Feld `file`. Content-Type setzt der
// Browser (Boundary) — daher hier bewusst NICHT manuell gesetzt (apiFetch lässt
// ihn bei FormData weg). Keine UUID, kein Dokumenttyp, kein Multipart-Key aus
// UI-Eingaben — nur die interne shipmentId im Pfad.
export function uploadCommercialInvoice(shipmentId, file) {
  const formData = new FormData();
  formData.append("file", file);
  // Eigenes Zeitlimit: der Upload läuft serverseitig weiter zum Provider durch;
  // 30 s wären für eine mehrseitige PDF über eine langsame Leitung zu knapp.
  return apiFetch(ciPath(shipmentId), { method: "POST", auth: true, body: formData, timeoutMs: 90000 });
}

// DELETE → entfernt ausschließlich die commercial-invoice (idempotent). Kein Body.
export function deleteCommercialInvoice(shipmentId) {
  return apiFetch(ciPath(shipmentId), { method: "DELETE", auth: true });
}

// ── Benutzer-Entwürfe (Backend PR #162) ──────────────────────────────────────
// Ausschließlich bewusst gespeicherte Entwürfe (shipments.is_saved_draft=true).
// GET liefert Keyset-Pagination { items, nextCursor }; der Cursor wird NUR
// opak weitergereicht (buildDraftListParams/toQueryString in draftsView.mjs —
// kein Dekodieren, keine Annahmen über den Aufbau). :id ist überall die interne
// numerische Shipment-ID (NICHT jumingoShipmentId).
export function getDrafts({ limit, cursor } = {}, { signal } = {}) {
  const params = buildDraftListParams({ limit, cursor });
  return apiFetch(`/api/kunde/drafts${toQueryString(params)}`, { auth: true, signal });
}

// Lädt EINEN gespeicherten Sendungsentwurf zum Fortsetzen. Antwort trägt `formData` in
// derselben Form wie ein Formularentwurf plus `bookingOptions` (Entwurfszustand der
// Zusatzoptionen). Bewusst ohne Preis/Tarif/Carrier — ein fortgesetzter Entwurf wird neu
// berechnet.
export function getShipmentDraft(id, { signal } = {}) {
  return apiFetch(`/api/kunde/drafts/${encodeURIComponent(String(id))}`, { auth: true, signal });
}

// Speichert einen bestehenden technischen Draft bewusst als Benutzer-Entwurf
// (idempotent). `id` MUSS die interne numerische Shipment-ID sein.
//
// `bookingOptions` ist der Entwurfszustand der „Zusätzlichen Optionen" (Schalter + Werte) und
// wird nur mitgesendet, wenn der Aufrufer ihn kennt — ohne ihn verhält sich der Endpunkt exakt
// wie zuvor. Er landet serverseitig ausschließlich im Entwurfszustand und beeinflusst keine
// Buchung; was gebucht wird, entscheidet allein der /book-Request.
export function saveDraft(id, bookingOptions) {
  return apiFetch(`/api/kunde/drafts/${encodeURIComponent(String(id))}/save`, {
    method: "POST", auth: true,
    ...(bookingOptions ? { body: JSON.stringify({ bookingOptions }) } : {}),
  });
}

// Löscht einen eigenen gespeicherten Entwurf endgültig. Erfolg → 204 (kein Body).
export function deleteDraft(id) {
  return apiFetch(`/api/kunde/drafts/${encodeURIComponent(String(id))}`, {
    method: "DELETE", auth: true,
  });
}

// ── Dokumente einer Sendung (Metadaten, keine Bytes) ─────────────────────────
// GET /api/shipments/:shipmentId/documents — der SERVER sagt, welche Dokumente es
// zu dieser Sendung gibt (LABEL · COLLECTION_LABEL · ORDER_CONFIRMATION · DELIVERY_NOTE · PROFORMA),
// in welchem Zustand sie sind (ready · processing · failed) und unter welchem Pfad
// sie liegen. Die Antwort trägt ausdrücklich KEINE PDF-Bytes.
//
// `shipmentId` ist der ConfidaraExpress-Sendungshandle (shipments.id) — derselbe
// Wert wie bei Label, Tracking, Lieferschein, Auftragsbestätigung und Storno.
//
// Diese Liste ist die EINZIGE Quelle dafür, ob es zu einer Sendung eine
// Proforma-Rechnung gibt. Sie wird nicht aus Zielland, Zollpflicht, Rechnungsmodus
// oder Tarif abgeleitet — siehe utils/proformaDocumentView.mjs.
// DPD-Paketshop-Abgabe: serverseitig gekapselte Paketshop-Suche (read-only). Liefert die zur Auswahl
// noetigen, buchungskompatiblen Shopdaten. Nur aktiv, wenn der Abgabe-Buchungsweg serverseitig
// freigeschaltet ist (sonst 404). Kein zweiter API-Layer — derselbe apiFetch-Vertrag wie sonst.
// Der Pfad ist bewusst anbieterneutral: kein Einkaufsanbieter, keine ServiceID im Frontend.
// Frist (2026-10-24): der Server meldet sich beim Portal an und sucht dann — beides zusammen innerhalb von
// 60 s (gemessen auf Staging 9,4 s + 26,0 s). Wie bei jedem Anbieteraufruf liegt die Frist des Browsers darüber
// (siehe Kopf dieser Datei), damit eine noch laufende Serverantwort ankommt. Kein automatischer Neuversuch.
export const DROPOFF_PARCELSHOP_SEARCH_TIMEOUT_MS = 70000;
export function searchDropoffParcelShops({ postcode, countryCode = "DE", signal } = {}) {
  const q = new URLSearchParams({ postcode: String(postcode ?? "").trim(), countryCode: String(countryCode ?? "DE").trim() });
  return apiFetch(`/api/dropoff/parcelshops?${q.toString()}`, { auth: true, signal, timeoutMs: DROPOFF_PARCELSHOP_SEARCH_TIMEOUT_MS });
}

export function getShipmentDocuments(shipmentId, { signal } = {}) {
  return apiFetch(
    `/api/shipments/${encodeURIComponent(String(shipmentId ?? "").trim())}/documents`,
    { auth: true, signal }
  );
}

// ── Stornierungsanfrage (Kunde) ──────────────────────────────────────────────
// POST /api/shipments/:shipmentId/cancellation-request — stellt eine ANFRAGE
// auf Stornierung (KEINE echte Carrier-/JUMiNGO-Stornierung, keine Erstattung).
// `shipmentId` ist der ConfidaraExpress-Sendungshandle (shipments.id) — dieselbe
// ID wie bei Tracking/Label, im selben Namensraum. Body enthält ausschließlich
// `reason` (keine user_id, keine Providerreferenz). Auth + 401/403-Handling
// zentral über apiFetch. Gibt die rohe Response zurück; der Aufrufer wertet
// Status/JSON selbst aus (u. a. 409 bereits vorhanden, „nicht erlaubt", 404,
// 422, 429).
export function requestShipmentCancellation(shipmentId, reason) {
  return apiFetch(`/api/shipments/${encodeURIComponent(String(shipmentId ?? "").trim())}/cancellation-request`, {
    method: "POST",
    auth: true,
    body: JSON.stringify({ reason }),
  });
}

// ── Verifizierte Login-E-Mail-Änderung ───────────────────────────────────────
// Der Aufrufer wertet Status/JSON selbst aus (konsistent mit den übrigen Callern).
// Kein Logging von E-Mail/Passwort/Token.
//
// R3: Die Pfade sind die des Backends (routes/emailChange.js) — MIT dem Präfix
// /api. Bis R3 fehlte es, und alle vier Aufrufe endeten in 404. Festgehalten in
// src/api/emailChangeContract.test.mjs (Methode, Pfad und Auth-Verhalten).

// START: POST /api/kunde/email-change { newEmail, currentPassword }.
// BEWUSST KEIN `auth: true`: ein 401 bedeutet hier i. d. R. „aktuelles Passwort
// falsch" (fachlich) und darf NICHT automatisch ausloggen. Der Auth-Header wird
// daher manuell über authH() gesetzt; nur eine echte abgelaufene Session (vom
// Aufrufer am Body erkannt) löst über triggerAuthError() den globalen Logout aus
// — exakt das Muster der bestehenden Passwortänderung.
export function startEmailChange(newEmail, currentPassword) {
  return apiFetch(`/api/kunde/email-change`, {
    method: "POST",
    headers: authH(),
    body: JSON.stringify({ newEmail, currentPassword }),
  });
}

// RESEND: POST /api/kunde/email-change/resend. Kein fachlicher 401 → `auth: true`
// (ein 401 ist hier eine echte ungültige Sitzung und soll global ausloggen).
export function resendEmailChange() {
  return apiFetch(`/api/kunde/email-change/resend`, { method: "POST", auth: true });
}

// CANCEL: DELETE /api/kunde/email-change. Wie Resend `auth: true` (kein fachlicher 401).
export function cancelEmailChange() {
  return apiFetch(`/api/kunde/email-change`, { method: "DELETE", auth: true });
}

// CONFIRM: POST /api/auth/confirm-email-change { token }. Öffentlicher Endpunkt
// (E-Mail-Token, KEIN Bearer) — daher ohne `auth: true` und ohne Authorization-
// Header, nur JSON (wie /auth/reset-password). Löst niemals den globalen Logout
// aus (kein auth-Request). Das Token wird nur weitergereicht, nie geloggt.
export function confirmEmailChange(token) {
  return apiFetch(`/api/auth/confirm-email-change`, {
    method: "POST",
    headers: jsonH,
    body: JSON.stringify({ token }),
  });
}
