// ─────────────────────────────────────────────────────────────────────────────
// Zentrale Normalisierung von API- und Netzwerkfehlern.
//
// Problem, das dieses Modul löst: Die Aufrufer lasen bisher jeweils EIN Feld der
// Serverantwort (meist `d.error`) und ersetzten alles andere durch einen
// Sammeltext. Der providerneutrale PLZ-422 des Backends trägt aber `message`,
// `code`, `field` und `example` — und GAR KEIN `error`. Dadurch fiel eine
// vollständig erklärte Serverantwort auf „Fehler bei Preisberechnung" zurück und
// Kunde wie Support sahen weder Feld noch Ursache.
//
// Dieses Modul liest deshalb ALLE bekannten Antwortformen und liefert ein
// einheitliches internes Format:
//
//   { code, type, title, message, fieldMessage, field, retryable }
//
//   code         stabiler Maschinenschlüssel (z. B. INVALID_POSTAL_CODE_FORMAT)
//   type         validation | business | auth | rate_limit | network | technical
//   title        kurze Überschrift für Banner/Zusammenfassung
//   message      vollständige Erklärung für den Kunden
//   fieldMessage kurze Korrekturanweisung direkt unter dem Feld (oder null)
//   field        FRONTEND-Feldschlüssel (bereits gemappt) oder null
//   retryable    ob ein erneuter Versuch überhaupt Sinn ergibt
//
// Framework-frei (.mjs wie postalCode.mjs/bookingGate.mjs), damit die Logik ohne
// DOM testbar bleibt. Enthält KEINE technischen Interna: Stacktraces,
// Datenbank- und Carrier-Rohmeldungen erreichen den Kunden nie.
// ─────────────────────────────────────────────────────────────────────────────

import { launchRouteBlockedText, launchRouteField, launchRouteFieldText, ROUTE_NOT_SUPPORTED_TITLE } from "./launchRouteText.mjs";
import { creditLimitExceededText, CREDIT_LIMIT_EXCEEDED_CODE, CREDIT_TEXT } from "./creditLimitView.mjs";
import { mapPackageLinesServerField } from "./packageLines.mjs";

export const ERROR_TYPE = {
  VALIDATION: "validation",
  BUSINESS: "business",
  AUTH: "auth",
  RATE_LIMIT: "rate_limit",
  NETWORK: "network",
  TECHNICAL: "technical",
};

// Sicherer Auffangtext — bewusst ohne technische Details, mit Supporthinweis.
export const GENERIC_FALLBACK = {
  code: "UNKNOWN_ERROR",
  type: ERROR_TYPE.TECHNICAL,
  title: "Anfrage nicht verarbeitet",
  message: "Die Anfrage konnte aufgrund eines technischen Problems nicht verarbeitet werden. Bitte versuchen Sie es erneut. Sollte der Fehler weiterhin auftreten, kontaktieren Sie den Support.",
  fieldMessage: null,
  field: null,
  retryable: true,
};

// ── Bekannte Fehlercodes ────────────────────────────────────────────────────
// Nur Codes, die das Backend tatsächlich sendet (bestehende) oder die mit diesem
// Paket ergänzt wurden. Ein unbekannter Code fällt NICHT auf diese Tabelle
// zurück, sondern wird über den HTTP-Status eingeordnet — so kann eine neue
// Serverantwort nie stillschweigend als „gültig behandelt" gelten.
const CODE_MAP = {
  // ── Postleitzahl (Backend sendet diese beiden bereits produktiv) ──
  POSTAL_CODE_REQUIRED: {
    type: ERROR_TYPE.VALIDATION, title: "Postleitzahl fehlt", retryable: false,
  },
  INVALID_POSTAL_CODE_FORMAT: {
    type: ERROR_TYPE.VALIDATION, title: "Postleitzahl prüfen", retryable: false,
  },

  // ── Paketdaten / Route (mit diesem Paket im Backend ergänzt) ──
  WEIGHT_REQUIRED:      { type: ERROR_TYPE.VALIDATION, title: "Gewicht fehlt", retryable: false,
    message: "Bitte geben Sie das Gewicht des Pakets ein.", fieldMessage: "Bitte geben Sie das Gewicht des Pakets ein." },
  WEIGHT_INVALID:       { type: ERROR_TYPE.VALIDATION, title: "Gewicht prüfen", retryable: false,
    message: "Das Gewicht muss größer als 0 kg sein und darf 1.000 kg nicht überschreiten.", fieldMessage: "Das Gewicht muss größer als 0 kg sein (max. 1.000 kg)." },
  DIMENSION_INVALID:    { type: ERROR_TYPE.VALIDATION, title: "Maße prüfen", retryable: false,
    message: "Länge, Breite und Höhe müssen jeweils zwischen 0,1 und 300 cm liegen.", fieldMessage: "Wert muss zwischen 0,1 und 300 cm liegen." },
  DIMENSIONS_INCOMPLETE:{ type: ERROR_TYPE.VALIDATION, title: "Maße unvollständig", retryable: false,
    message: "Bitte geben Sie Länge, Breite und Höhe vollständig ein.", fieldMessage: "Bitte vollständig ausfüllen." },
  PACKAGE_COUNT_INVALID:{ type: ERROR_TYPE.VALIDATION, title: "Paketanzahl prüfen", retryable: false,
    message: "Die Paketanzahl muss zwischen 1 und 99 liegen.", fieldMessage: "Zwischen 1 und 99." },
  // Individuelle Mehrpaketsendungen (Canonical v2.79): die Codes der Paketzeilen — Feldpfad
  // `packageLines[i].<feld>`, zugeordnet über mapServerField.
  PACKAGE_QUANTITY_REQUIRED: { type: ERROR_TYPE.VALIDATION, title: "Paketanzahl fehlt", retryable: false,
    message: "Bitte geben Sie für jede Paketzeile die Anzahl an.", fieldMessage: "Anzahl ist ein Pflichtfeld." },
  PACKAGE_QUANTITY_INVALID:  { type: ERROR_TYPE.VALIDATION, title: "Paketanzahl prüfen", retryable: false,
    message: "Die Anzahl je Paketzeile muss zwischen 1 und 99 liegen.", fieldMessage: "Anzahl muss zwischen 1 und 99 liegen." },
  PACKAGE_LINES_INVALID:     { type: ERROR_TYPE.VALIDATION, title: "Paketangaben prüfen", retryable: false,
    message: "Bitte prüfen Sie die Paketangaben — höchstens 20 Paketzeilen und 99 Pakete je Sendung.",
    fieldMessage: "Bitte prüfen Sie diese Angabe." },
  PACKAGE_INPUT_AMBIGUOUS:   { type: ERROR_TYPE.VALIDATION, title: "Paketangaben prüfen", retryable: false,
    message: "Die Paketangaben konnten nicht eindeutig gelesen werden. Bitte prüfen Sie sie und versuchen Sie es erneut." },
  PACKAGE_COMBINATION_UNAVAILABLE: { type: ERROR_TYPE.BUSINESS, title: "Keine Angebote für diese Pakete", retryable: false,
    message: "Für diese Paketkombination sind derzeit keine Angebote verfügbar. Weniger oder gleich große Pakete erweitern die Auswahl." },
  COUNTRY_INVALID:      { type: ERROR_TYPE.VALIDATION, title: "Land prüfen", retryable: false,
    message: "Bitte wählen Sie ein gültiges Land aus.", fieldMessage: "Bitte wählen Sie ein Land aus." },
  SHIPPING_DATE_INVALID:{ type: ERROR_TYPE.VALIDATION, title: "Versanddatum prüfen", retryable: false,
    message: "Das Versanddatum ist ungültig. Bitte wählen Sie ein Datum im Format TT.MM.JJJJ.", fieldMessage: "Bitte ein gültiges Datum wählen." },
  SHIPPING_DATE_IN_PAST:{ type: ERROR_TYPE.VALIDATION, title: "Versanddatum prüfen", retryable: false,
    message: "Das Versanddatum darf nicht in der Vergangenheit liegen. Bitte wählen Sie den heutigen oder einen späteren Tag.", fieldMessage: "Bitte heutigen oder späteren Tag wählen." },
  ADDRESS_INCOMPLETE_FOR_COUNTRY: { type: ERROR_TYPE.VALIDATION, title: "Adresse unvollständig", retryable: false,
    message: "Für das gewählte Land sind Postleitzahl und Stadt erforderlich.", fieldMessage: "Für dieses Land erforderlich." },
  SERVICE_FILTER_INVALID:   { type: ERROR_TYPE.VALIDATION, title: "Versandart prüfen", retryable: false,
    message: "Die gewählte Versandart wird nicht unterstützt. Bitte wählen Sie eine andere Versandart." },
  SHIPPING_MODE_INVALID:    { type: ERROR_TYPE.VALIDATION, title: "Versandart prüfen", retryable: false,
    message: "Der gewählte Versandmodus wird nicht unterstützt. Bitte wählen Sie einen anderen Modus." },

  // ── Geschäftsfälle: kein Serverfehler, sondern ein erklärbares Ergebnis ──
  NO_RATES_FOUND: {
    type: ERROR_TYPE.BUSINESS, title: "Keine Angebote gefunden", retryable: false,
    message: "Für diese Angaben wurden keine Versandangebote gefunden. Bitte prüfen Sie Versandroute, Versanddatum und Paketdaten.",
  },
  // Auftrag 2 / P5 (C6): der Server unterscheidet seit 2026-10-22 zwischen „keine Angebote" (alle Quellen haben
  // geantwortet) und „eine Quelle ist ausgefallen, keine andere hatte etwas" — Letzteres ist eine technische,
  // wiederholbare Lage, kein fachliches Ergebnis. Kein Quellenname, keine Rohmeldung.
  QUOTE_SOURCES_UNAVAILABLE: {
    type: ERROR_TYPE.TECHNICAL, title: "Angebote derzeit nicht abrufbar", retryable: true,
    message: "Die Angebote konnten gerade nicht vollständig abgerufen werden. Bitte versuchen Sie es in einigen Minuten erneut.",
  },
  // Paket C (2026-10-23): der Text entsteht aus `reason`, `field` und `territory` der Antwort
  // (launchRouteText.mjs) — eine Kanaren-Adresse liest „Kanarische Inseln", nicht den Rat, das
  // Versanddatum zu prüfen. `message` hier ist nur der Rückfall ohne Grund.
  ROUTE_NOT_SUPPORTED: {
    type: ERROR_TYPE.BUSINESS, title: ROUTE_NOT_SUPPORTED_TITLE, retryable: false,
    message: launchRouteBlockedText({}),
  },
  ACCOUNT_NOT_CONFIGURED: {
    type: ERROR_TYPE.BUSINESS, title: "Konto nicht freigeschaltet", retryable: false,
    message: "Ihr Konto ist für die Preisberechnung noch nicht vollständig freigeschaltet. Bitte kontaktieren Sie den Support.",
  },
  // Paket F (2026-10-23): der Buchungsrahmen des Kontos ist ausgeschöpft (409 bei /book). Der Text
  // entsteht aus den Beträgen der Antwort (creditLimitView.mjs); nichts wurde beauftragt.
  CREDIT_LIMIT_EXCEEDED: {
    type: ERROR_TYPE.BUSINESS, title: CREDIT_TEXT.exceededTitle, retryable: false,
    message: CREDIT_TEXT.exceededFallback,
  },

  // ── Entwurfsübergang (Backend sendet diese bereits produktiv) ──
  FORM_DRAFT_NOT_FOUND: { type: ERROR_TYPE.BUSINESS, title: "Entwurf nicht gefunden", retryable: false,
    message: "Dieser Entwurf ist nicht mehr vorhanden. Ihre Eingaben bleiben erhalten — Sie können die Angebote normal neu berechnen." },
  FORM_DRAFT_CONFLICT: { type: ERROR_TYPE.BUSINESS, title: "Entwurf wurde geändert", retryable: false,
    message: "Der Entwurf wurde zwischenzeitlich an anderer Stelle geändert. Bitte laden Sie die aktuelle Version, bevor Sie fortfahren." },
  FORM_DRAFT_CONVERSION_IN_PROGRESS: { type: ERROR_TYPE.BUSINESS, title: "Entwurf wird verarbeitet", retryable: true,
    message: "Dieser Entwurf wird gerade verarbeitet. Bitte versuchen Sie es in einem Moment erneut." },

  // Mengenwahl eines Auftrags (409 bei der Preisberechnung): der Servertext ist der Kundentext, „Neue Sendung“ bietet
  // dazu die neue Auswahl an.
  ORDER_REMAINDER_CHANGED: { type: ERROR_TYPE.BUSINESS, title: "Auftrag geändert", retryable: false },

  PICKUP_WINDOW_CHANGED: { type: ERROR_TYPE.BUSINESS, title: "Abholzeitfenster geändert", retryable: false,
    message: "Das Abholzeitfenster hat sich geändert. Bitte prüfen Sie die Angaben und bestätigen Sie erneut." },

  // ── Rechnungs-Pflichtdaten (das Backend sendet diesen Schlüssel im Feld `error`) ──
  // Der Wert ist ein MASCHINENSCHLÜSSEL, kein Satz — und er stand dem Kunden bis hierher
  // wortwörtlich im Banner („invoice_data_incomplete"), weil die Buchungsseite `d.error`
  // als Servertext las. Dieselbe Fehlerklasse wie ein roher Status im sichtbaren Text.
  //
  // Der Backendtext daneben („Rechnung kann nicht erstellt werden: Pflichtangaben
  // fehlen.") ist zwar lesbar, sagt aber nicht, WO die Angaben fehlen. Deshalb ein
  // eigener kuratierter Text mit der Handlung. Er nennt keinen Anbieter und gilt
  // unabhängig davon, über wen ConfidaraExpress einkauft.
  invoice_data_incomplete: {
    type: ERROR_TYPE.BUSINESS, title: "Rechnungsdaten unvollständig", retryable: false,
    message: "Für die Buchung fehlen noch Rechnungsdaten. Bitte vervollständigen Sie Ihre "
      + "Unternehmens- und Rechnungsdaten in den Kontoeinstellungen und versuchen Sie es anschließend erneut.",
  },

  // ── TG22 Paket B: Geschäftsprofil unvollständig (422, Preisberechnung und Buchung) ──
  // Ersetzt die frühere 403-Antwort dieses Falls. Ein 403 hätte der zentrale Client als
  // abgelaufene Sitzung gewertet und den Kunden abgemeldet — obwohl nur Profilangaben fehlen.
  BUSINESS_PROFILE_INCOMPLETE: {
    type: ERROR_TYPE.BUSINESS, title: "Unternehmensprofil unvollständig", retryable: false,
    message: "Für Preisberechnung und Buchung fehlen noch Angaben in Ihrem Unternehmensprofil. "
      + "Bitte vervollständigen Sie Ihr Profil und versuchen Sie es anschließend erneut.",
  },
};

// ── HTTP-Status → Einordnung, wenn KEIN bekannter Code vorliegt ──────────────
function fromStatus(status, serverText) {
  if (status === 401 || status === 403) {
    return { code: "SESSION_EXPIRED", type: ERROR_TYPE.AUTH, title: "Sitzung abgelaufen", retryable: false,
      message: "Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an." };
  }
  if (status === 404) {
    return { code: "NOT_FOUND", type: ERROR_TYPE.BUSINESS, title: "Nicht gefunden", retryable: false,
      message: "Der aufgerufene Vorgang ist nicht mehr vorhanden. Bitte laden Sie die Seite neu." };
  }
  if (status === 409) {
    return { code: "CONFLICT", type: ERROR_TYPE.BUSINESS, title: "Vorgang bereits verändert", retryable: false,
      message: serverText || "Dieser Vorgang wurde zwischenzeitlich verändert. Bitte laden Sie die aktuellen Daten und versuchen Sie es erneut." };
  }
  if (status === 429) {
    return { code: "RATE_LIMITED", type: ERROR_TYPE.RATE_LIMIT, title: "Zu viele Anfragen", retryable: true,
      message: "Es wurden zu viele Anfragen in kurzer Zeit gestellt. Bitte warten Sie einen Moment und versuchen Sie es erneut." };
  }
  if (status === 408 || status === 504) {
    return { code: "TIMEOUT", type: ERROR_TYPE.TECHNICAL, title: "Zeitüberschreitung", retryable: true,
      message: "Die Anfrage dauert länger als erwartet. Bitte versuchen Sie es erneut." };
  }
  if (status === 502 || status === 503) {
    return { code: "SERVICE_UNAVAILABLE", type: ERROR_TYPE.TECHNICAL, title: "Dienst vorübergehend nicht erreichbar", retryable: true,
      message: "Der Dienst ist momentan nicht erreichbar. Bitte versuchen Sie es in Kürze erneut." };
  }
  if (status >= 500) {
    return { code: "SERVER_ERROR", type: ERROR_TYPE.TECHNICAL, title: "Technisches Problem", retryable: true,
      message: "Die Anfrage konnte aufgrund eines technischen Problems nicht verarbeitet werden. Bitte versuchen Sie es erneut. Sollte der Fehler weiterhin auftreten, kontaktieren Sie den Support." };
  }
  // 400/422 ohne Code: der Servertext ist die einzige verwertbare Information.
  // Er wird übernommen, weil das Backend hier fachliche Klartexte liefert —
  // aber als Validierung eingeordnet, damit die UI ihn nicht als Systemfehler
  // darstellt.
  if (status === 400 || status === 422) {
    return { code: "VALIDATION_FAILED", type: ERROR_TYPE.VALIDATION, title: "Angaben prüfen", retryable: false,
      message: serverText || "Bitte prüfen Sie Ihre Angaben." };
  }
  return null;
}

// Backend-Feldpfad → Frontend-Feldschlüssel. Ohne Treffer: null (der Fehler wird
// dann global gezeigt, statt an einem falschen Feld zu kleben).
export function mapServerField(serverField, fieldMap) {
  if (!serverField || !fieldMap) return null;
  const key = String(serverField).trim();
  if (Object.prototype.hasOwnProperty.call(fieldMap, key)) return fieldMap[key];
  // Paketzeilen (Canonical v2.79): `packageLines[1].weight` gehört an Zeile 2 — nie an das flache
  // `weight` der ersten Zeile, auf das die Kurzform unten zusammenfiele.
  if (/^(?:packages\.)?packageLines(?:\[|$)/.test(key)) return mapPackageLinesServerField(key);
  // Auch den letzten Pfadabschnitt versuchen (z. B. "recipient.postalCode" →
  // "postalCode"), falls der Aufrufer nur Kurzschlüssel pflegt.
  const short = key.includes(".") ? key.slice(key.lastIndexOf(".") + 1) : null;
  if (short && Object.prototype.hasOwnProperty.call(fieldMap, short)) return fieldMap[short];
  return null;
}

const isText = (v) => typeof v === "string" && v.trim() !== "";

/* ── Ein Maschinenschlüssel ist KEIN Kundentext ──────────────────────────────
   Manche Routen legen ihren Code in `error` statt in `code`
   (`{ error: "invoice_data_incomplete", message: "…" }`). Wer `error` dann als
   Servertext liest, zeigt dem Kunden den Schlüssel.

   Erkannt wird ausschliesslich, was in `CODE_MAP` STEHT — nicht „sieht aus wie ein
   Code". Eine Formregel (kein Leerzeichen, Unterstriche) würde auch einwortige
   Klartexte wie „Fehler" erfassen und damit das Verhalten anderer Bildschirme
   verändern; diese Prüfung kann per Konstruktion nur Schlüssel treffen, für die es
   bereits einen kuratierten Text gibt. */
const istBekannterSchluessel = (v) =>
  isText(v) && Object.prototype.hasOwnProperty.call(CODE_MAP, v.trim());

/**
 * Der Text, den ein Kunde aus diesem Antwortkörper lesen darf.
 *
 * Reihenfolge: ein bekannter Maschinenschlüssel in `error` wird über seinen
 * kuratierten Text aufgelöst, sonst gilt `error`, sonst `message`. `null`, wenn die
 * Antwort nichts Verwertbares trägt — dann entscheidet der Aufrufer.
 */
const AUSSTELLER_UNVOLLSTAENDIG = "Die Buchung ist derzeit nicht möglich. Es wurde nichts bestellt. Bitte wenden Sie sich an unseren Support.";

export function customerText(body) {
  const d = body && typeof body === "object" ? body : {};
  if (istBekannterSchluessel(d.error)) {
    // Fehlen Angaben des Rechnungsausstellers, kann der Kunde nichts ergänzen — sein Konto ist in Ordnung.
    if (d.error.trim() === "invoice_data_incomplete" && Array.isArray(d.missingFields)
      && d.missingFields.some((f) => /^(issuer|bank)\b/.test(String(f)))) return AUSSTELLER_UNVOLLSTAENDIG;
    const bekannt = CODE_MAP[d.error.trim()];
    return bekannt.message || (isText(d.message) ? d.message.trim() : null);
  }
  if (isText(d.error)) return d.error.trim();
  if (isText(d.message)) return d.message.trim();
  return null;
}

// ── Hauptfunktion ───────────────────────────────────────────────────────────
// normalizeApiError({ status, body, fieldMap })
//   status   HTTP-Status der Antwort
//   body     bereits geparster JSON-Body (oder null bei nicht lesbarem Body)
//   fieldMap { "recipient.postalCode": "to_zip", … } — optional
export function normalizeApiError({ status, body, fieldMap } = {}) {
  const d = body && typeof body === "object" ? body : {};
  // Beide historischen Formen lesen: `error` (Mehrheit der Routen) UND `message`
  // (providerneutraler 422). Genau hier ging die konkrete Meldung bisher verloren.
  const serverText = customerText(d);
  // Manche Routen legen ihren Schlüssel in `error` statt in `code`. Er wird nur dann als
  // Code gewertet, wenn er in CODE_MAP steht — ein gewöhnlicher Servertext kann so nie
  // versehentlich zum Code werden.
  const code = isText(d.code) ? d.code.trim()
    : (istBekannterSchluessel(d.error) ? d.error.trim() : null);
  // Eine gesperrte Strecke nennt nur die Seite; markiert wird ihr Land oder ihre PLZ (launchRouteText.mjs).
  const strecke = code === "ROUTE_NOT_SUPPORTED" ? launchRouteField(d) : null;
  const field = mapServerField(strecke || d.field, fieldMap);

  const known = code && CODE_MAP[code] ? CODE_MAP[code] : null;
  if (known) {
    return {
      code,
      type: known.type,
      title: known.title,
      // Reihenfolge bewusst: eigener kuratierter Text vor Servertext. Der
      // Servertext ist für Entwickler formuliert („weight: Pflichtfeld…"),
      // der kuratierte für Kundinnen und Kunden. Eine gesperrte Route wird aus
      // Grund, Seite und erkanntem Gebiet formuliert (Paket C).
      message: code === "ROUTE_NOT_SUPPORTED" ? launchRouteBlockedText(d)
        : code === CREDIT_LIMIT_EXCEEDED_CODE ? creditLimitExceededText(d)
        : (known.message || serverText || GENERIC_FALLBACK.message),
      fieldMessage: strecke && field ? launchRouteFieldText(d) : known.fieldMessage || null,
      field,
      retryable: known.retryable === true,
    };
  }

  const byStatus = fromStatus(status, serverText);
  if (byStatus) return { ...byStatus, fieldMessage: null, field };

  // Unbekannter Status UND unbekannter Code → sicherer Auffangtext.
  return { ...GENERIC_FALLBACK, field };
}

// ── Geworfene Fehler (kein HTTP-Ergebnis) ───────────────────────────────────
// fetch wirft bei Netzwerkabbruch einen TypeError, bei Abbruch einen AbortError,
// und r.json() wirft bei nicht-JSON-Antworten. Diese Fälle sahen bisher wie
// Eingabefehler aus („Failed to fetch" im roten Banner).
export function normalizeThrownError(e) {
  if (e && (e.name === "AbortError" || e.code === 20)) {
    return { code: "ABORTED", type: ERROR_TYPE.NETWORK, title: "Abgebrochen", retryable: true,
      message: "Die Anfrage wurde abgebrochen.", fieldMessage: null, field: null };
  }
  // "TimeoutError" wäre AbortSignal.timeout(); "ApiTimeoutError" ist das zentrale
  // apiFetch-Zeitlimit (api/client.js, Phase 1 Betriebsreife) — beide bedeuten
  // dasselbe: UNSER Limit hat abgebrochen, kein Abbruch des Aufrufers.
  if (e && (e.name === "TimeoutError" || e.name === "ApiTimeoutError")) {
    return { code: "TIMEOUT", type: ERROR_TYPE.TECHNICAL, title: "Zeitüberschreitung", retryable: true,
      message: "Die Anfrage dauert länger als erwartet. Bitte versuchen Sie es erneut.", fieldMessage: null, field: null };
  }
  // Klassischer Offline-/Verbindungsabbruch.
  if (e instanceof TypeError || (e && /fetch|network|Failed to fetch|NetworkError/i.test(String(e.message || "")))) {
    return { code: "NETWORK_ERROR", type: ERROR_TYPE.NETWORK, title: "Verbindung unterbrochen", retryable: true,
      message: "Die Verbindung zum Server wurde unterbrochen. Bitte prüfen Sie Ihre Internetverbindung und versuchen Sie es erneut.",
      fieldMessage: null, field: null };
  }
  return { ...GENERIC_FALLBACK };
}

// ── Bequemlichkeit: Response → normalisierter Fehler ────────────────────────
// Liest den Body defensiv (auch leere oder nicht-JSON-Antworten) und normalisiert.
export async function errorFromResponse(response, { fieldMap } = {}) {
  let body = null;
  try { body = await response.json(); } catch { /* leer / kein JSON → Status entscheidet */ }
  return normalizeApiError({ status: response.status, body, fieldMap });
}

// Zusammenfassungstext über dem Aktionsbutton.
export function summaryMessage(count) {
  const n = Number(count) || 0;
  if (n <= 0) return "";
  if (n === 1) return "Bitte prüfen Sie die markierte Angabe.";
  return `Bitte korrigieren Sie die ${n} markierten Angaben.`;
}
