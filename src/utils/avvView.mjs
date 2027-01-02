// ── Vereinbarung zur Auftragsverarbeitung im Kundenbereich ──────────────────
//
// Mit Aufträgen, Lieferscheinen und Kontakten speichert der Kunde Angaben zu seinen Empfängern. Dafür braucht es die
// bestätigte Vereinbarung (Art. 28 DSGVO). Ob sie nötig ist, entscheidet allein der Server:
//   GET /api/kunde/data-processing-agreement →
//     offered   Fassung, die der Kunde bestätigen kann, oder null
//     inForce   zuletzt bestätigte Fassung oder null
//     history   alle Bestätigungen, neueste zuerst
//     blocked   je Bereich null (frei), DPA_REQUIRED (bestätigen) oder DPA_NOT_AVAILABLE (noch keine Fassung)
// Die Schreibwege antworten bei fehlender Bestätigung mit 409 und demselben Code.
//
// Ansehen ist keine Bestätigung. Gesendet wird genau die angezeigte Fassung, und als Erfolg gilt nur der Beleg des Servers.

import { formatDateTime } from "./salesPartnerAgreement.mjs";
import { isSafeApiPath } from "./shipmentDocumentsView.mjs";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const SHA256 = /^[0-9a-f]{64}$/i;
const pfad = (v) => (isSafeApiPath(v) ? v.trim() : null);

export const AVV_CODES = Object.freeze({ required: "DPA_REQUIRED", unavailable: "DPA_NOT_AVAILABLE" });
export const isAvvCode = (code) => code === AVV_CODES.required || code === AVV_CODES.unavailable;
export const AVV_SCOPES = Object.freeze(["orders", "deliveryNotes", "contacts"]);

export const AVV_TEXTE = Object.freeze({
  titel: "Vereinbarung zur Auftragsverarbeitung",
  karte: "Auftragsverarbeitung",
  karteText: "Die Vereinbarung zu den Empfängerdaten, die Sie bei uns speichern",
  test: "Testfassung",
  testHinweis: "Diese Testfassung dient nur der internen Prüfung. Die Bestätigung hat keine rechtliche Wirkung.",
  wortlaut: "Wortlaut der Vereinbarung",
  wortlautLaedt: "Wortlaut wird geladen …",
  wortlautFehler: "Der Wortlaut konnte nicht geladen werden.",
  pdf: "PDF herunterladen",
  pdfDatei: "Auftragsverarbeitung.pdf",
  hakenFehlt: "Bitte setzen Sie das Häkchen, wenn Sie die Vereinbarung bestätigen möchten.",
  bestaetigen: "Vereinbarung bestätigen",
  laeuft: "Wird bestätigt …",
  spaeter: "Später",
  ansehen: "Ansehen und bestätigen",
  nichtGespeichert: "Die Bestätigung wurde nicht gespeichert. Bitte versuchen Sie es erneut.",
  unklar: "Es ist unklar, ob Ihre Bestätigung gespeichert wurde. Bitte laden Sie die Seite neu.",
  geaendert: "Inzwischen liegt eine andere Fassung vor. Bitte lesen Sie sie und bestätigen Sie neu.",
  zuViele: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
  kartenFehler: "Die Vereinbarung konnte nicht geladen werden.",
  nichtGeoeffnet: "Die Vereinbarung ließ sich nicht öffnen. Bitte laden Sie die Seite neu.",
  gilt: "Bestätigt",
  offen: "Noch nicht bestätigt",
  neueFassung: "Neue Fassung",
  verlauf: "Frühere Bestätigungen",
  fehltTitel: "Noch nicht verfügbar",
  schliessen: "Verstanden",
});

const ANLASS = Object.freeze({
  orders: "Mit einem Auftrag speichern Sie Angaben zu Ihren Empfängern.",
  deliveryNotes: "Mit einem Lieferschein speichern Sie Angaben zu Ihren Empfängern.",
  contacts: "Mit einem Kontakt speichern Sie Angaben zu Ihren Empfängern.",
});
/** Warum der Dialog erscheint; ohne Anlass (aus dem Konto geöffnet) ein neutraler Satz. */
export const avvAnlass = (scope, neueFassung = false) => (neueFassung
  ? "Die Vereinbarung liegt in einer neuen Fassung vor. Bitte lesen und bestätigen Sie sie, bevor Sie neue Angaben zu Empfängern speichern."
  : `${Object.hasOwn(ANLASS, scope) ? ANLASS[scope] : "In Aufträgen, Lieferscheinen und Kontakten speichern Sie Angaben zu Ihren Empfängern."} Dafür brauchen wir einmalig Ihre Bestätigung dieser Vereinbarung.`);

const FEHLT = Object.freeze({
  orders: "Aufträge können Sie anlegen, sobald die Vereinbarung zur Auftragsverarbeitung bereitsteht. Preise vergleichen und Sendungen buchen können Sie schon jetzt, ganz ohne Auftrag.",
  deliveryNotes: "Eigene Lieferscheine können Sie erstellen, sobald die Vereinbarung zur Auftragsverarbeitung bereitsteht. Preise vergleichen und Sendungen buchen können Sie schon jetzt.",
});
export const avvFehltText = (scope) => (Object.hasOwn(FEHLT, scope) ? FEHLT[scope] : FEHLT.orders);

export const avvSatz = (version) =>
  `Ich bestätige diese Vereinbarung in der Fassung ${version} für mein Unternehmen und bin dazu berechtigt.`;

// ── Normalisierung ──────────────────────────────────────────────────────────
// Ohne Prüfsumme oder Wortlaut gibt es nichts, was jemand bestätigen könnte.
function normalizeOffered(raw) {
  const d = obj(raw);
  const version = str(d.version);
  const documentSha256 = str(d.documentSha256);
  const contentPath = pfad(d.contentPath);
  if (!version || !contentPath || !SHA256.test(documentSha256 || "")) return null;
  return { version, documentSha256, contentPath, pdfPath: pfad(d.pdfPath), test: d.test === true, effectiveFrom: str(d.effectiveFrom) };
}
function normalizeAbschluss(raw) {
  const d = obj(raw);
  const version = str(d.version);
  return version ? { version, test: d.test === true, acceptedAt: str(d.acceptedAt), pdfPath: pfad(d.pdfPath) } : null;
}

/** Antwort des Servers → Stand oder null (keine verwertbare Antwort). */
export function normalizeAvvStand(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw) || !raw.blocked || typeof raw.blocked !== "object") return null;
  return {
    offered: normalizeOffered(raw.offered),
    inForce: normalizeAbschluss(raw.inForce),
    history: (Array.isArray(raw.history) ? raw.history : []).map(normalizeAbschluss).filter(Boolean),
    blocked: Object.fromEntries(AVV_SCOPES.map((s) => [s, isAvvCode(raw.blocked[s]) ? raw.blocked[s] : null])),
  };
}

/**
 * Was vor einer neuen Eingabe geschieht: "frei" | "bestaetigen" | "fehlt". Ohne verwertbaren Stand "frei": Die Oberfläche
 * sperrt nie auf Verdacht, der Server lehnt eine unzulässige Eingabe ohnehin ab.
 */
export function avvEntscheidung(stand, scope) {
  const code = stand ? stand.blocked[scope] : null;
  if (code === AVV_CODES.required) return stand.offered ? "bestaetigen" : "frei";
  return code === AVV_CODES.unavailable ? "fehlt" : "frei";
}

// ── Bestätigung ─────────────────────────────────────────────────────────────
/** Body der Bestätigung: genau die angezeigte Fassung. */
export const avvBody = (offered) => ({ version: offered.version, documentSha256: offered.documentSha256, accepted: true });

/** Antwort → "gespeichert" | "geaendert" | "unklar" | { fehler }. Unklar ist auch ein Erfolg ohne Beleg für diese Fassung. */
export function avvErgebnis(status, body, offered) {
  const d = obj(body);
  if ((status === 200 || status === 201) && obj(d.accepted).version === offered.version) return "gespeichert";
  if (status < 400 || status >= 500) return "unklar";
  if (status === 409) return "geaendert";
  return { fehler: status === 429 ? AVV_TEXTE.zuViele : AVV_TEXTE.nichtGespeichert };
}

/** Steht diese Fassung im frisch geladenen Stand als bestätigt? */
export const avvBestaetigt = (stand, version) => Boolean(stand && stand.history.some((h) => h.version === version));

// ── Anzeige ─────────────────────────────────────────────────────────────────
export const avvAbschlussText = (a) => `Fassung ${a.version}, bestätigt am ${formatDateTime(a.acceptedAt)}`;

/** Ohne Angebot und ohne Bestätigung gibt es im Konto nichts zu zeigen. */
export const avvKarteSichtbar = (stand) => Boolean(stand && (stand.offered || stand.inForce || stand.history.length > 0));

/** Bestätigungen außer der geltenden, neueste zuerst. */
export const avvFruehere = (stand) => stand.history.filter((h) => !stand.inForce || h.version !== stand.inForce.version || h.test !== stand.inForce.test);
