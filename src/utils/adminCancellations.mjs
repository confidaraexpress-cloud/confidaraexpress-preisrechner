import { statusFallback } from "./statusFallback.mjs";
import { formatInvoiceAmount } from "./invoiceView.mjs";
import { dateDE } from "./formatters.js";
// Gemeinsame, reine Logik für die Admin-Stornierungsanfragen (Liste + Detail):
// kanonische Response-Normalisierung, Anzeige-Meta, erlaubte Statusübergänge und
// getrennte Dirty-Erkennung. Kein JSX, kein State, kein Fetch — testbar unter
// Node (`.mjs`). Enthält bewusst KEINE Buchungs-, Carrier-, JUMiNGO- oder
// Erstattungslogik: Eine Stornierungsanfrage ist ein rein INTERNER
// Verwaltungsvorgang; das Ändern von Status/Notiz stößt hier NICHTS beim
// Carrier/JUMiNGO an. Die serverseitige Prüfung bleibt maßgeblich.

// [badge-Klasse, Label] für den Anfragestatus. Unbekannt → grau + Rohwert
// (harmlos). Nur die vier belegten Status des Backend-Vertrags werden übersetzt.
// Einheitliche Begriffe in der gesamten Adminoberfläche (Liste, Filter, Detail,
// Dialoge) — zuvor wichen Badge-, Filter- und Dialogtexte voneinander ab.
const STATUS_META = {
  pending: ["badge-yellow", "Offen"],
  in_review: ["badge-blue", "In Prüfung"],
  accepted: ["badge-green", "Angenommen"],
  rejected: ["badge-red", "Abgelehnt"],
};
export const cancellationStatusMeta = (status) => STATUS_META[status] || statusFallback(status);

// Stabile Anzeige-Reihenfolge der Status (Liste/Filter/Select).
export const CANCELLATION_STATUS_ORDER = ["pending", "in_review", "accepted", "rejected"];

// Filterwert „offen" (Package C): KEIN Status einer Anfrage, sondern pending ODER
// in_review — dieselbe Menge, die Adminübersicht und Operations-Queue zählen.
export const CANCELLATION_OPEN_FILTER = "open";
export const CANCELLATION_OPEN_FILTER_LABEL = "Offen oder in Prüfung";

// Auswahl für den Status-Filter der Liste. „Alle" sendet keinen Filter.
export const CANCELLATION_STATUS_FILTER_OPTIONS = [
  { value: "", label: "Alle" },
  { value: CANCELLATION_OPEN_FILTER, label: CANCELLATION_OPEN_FILTER_LABEL },
  ...CANCELLATION_STATUS_ORDER.map((s) => ({ value: s, label: cancellationStatusMeta(s)[1] })),
];

// Terminale Status. Terminal betrifft AUSSCHLIESSLICH Statusänderungen: aus
// accepted/rejected heraus ist kein Statuswechsel/kein Reopen möglich. Die
// interne Notiz bleibt weiterhin bearbeitbar (Backend erlaubt reine
// Notizänderung auch im terminalen Zustand).
export const TERMINAL_CANCELLATION_STATUSES = ["accepted", "rejected"];
export const isTerminalCancellationStatus = (status) => TERMINAL_CANCELLATION_STATUSES.includes(status);

// Erlaubte Ziel-Status (ohne den aktuellen), die ein Admin von einem
// NICHT-terminalen Status aus setzen darf. Vorwärtsgerichtet:
//   pending   → in_review | accepted | rejected
//   in_review → accepted | rejected
// Terminaler oder unbekannter Ausgangsstatus erlaubt KEINE Statusübergänge.
export function allowedCancellationTargets(current) {
  switch (current) {
    case "pending":
      return ["in_review", "accepted", "rejected"];
    case "in_review":
      return ["accepted", "rejected"];
    default:
      return [];
  }
}

// Optionen für das Status-Select im Detail: der aktuelle Status (valide,
// vorausgewählt) plus die erlaubten Ziel-Status, in stabiler Reihenfolge. Für
// terminale/unbekannte Status → leer (kein Status-Select).
export function cancellationStatusOptions(current) {
  if (isTerminalCancellationStatus(current) || !STATUS_META[current]) return [];
  const set = new Set([current, ...allowedCancellationTargets(current)]);
  return CANCELLATION_STATUS_ORDER
    .filter((s) => set.has(s))
    .map((s) => ({ value: s, label: cancellationStatusMeta(s)[1] }));
}

// Darf der STATUS geändert werden? Nur bei bekanntem, nicht-terminalem Status.
// (Die Notiz ist davon unabhängig immer bearbeitbar, solange die Ressource
// geladen ist.)
export function isCancellationStatusEditable(current) {
  return !!STATUS_META[current] && !isTerminalCancellationStatus(current);
}

// ── Kanonische Response-Normalisierung ───────────────────────────────────────
// Genau EINE kanonische Frontendform. Das Backend liefert primär camelCase
// (Vertrag); snake_case wird hier zentral einmal abgebildet, damit Komponenten
// ausschließlich mit den kanonischen Feldern arbeiten (keine Feldvarianten in
// den Komponenten). Kanonische Backendform wird zuerst behandelt.

// Erstes „belegtes" Feld (überspringt undefined/null/"" — 0 und false bleiben).
function firstOf(obj, ...keys) {
  if (!obj || typeof obj !== "object") return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return undefined;
}

function normalizeShipment(raw, root) {
  const s = raw && typeof raw === "object" ? raw : {};
  return {
    id: firstOf(s, "id", "shipment_id", "shipmentId") ?? firstOf(root, "shipment_id", "shipmentId"),
    carrier: firstOf(s, "carrier", "selected_carrier", "carrier_name") ?? firstOf(root, "carrier"),
    serviceType: firstOf(s, "service_type", "serviceType", "service") ?? firstOf(root, "service_type", "serviceType"),
    status: firstOf(s, "status", "state"),
    // Sichtbare Sendungskennung: die Auftragsbestätigungsnummer (CE-AB…).
    // `orderNumber` ist die JUMiNGO-Ordernummer — ein ausdrücklich PROVIDERinterner
    // Diagnosewert, der NIE als Ersatz für die frühere Sendungsnummer angezeigt wird.
    // Es wird NIE eine Nummer aus der ID gebildet.
    orderConfirmationNumber: firstOf(s, "orderConfirmationNumber", "order_confirmation_number"),
    orderNumber: firstOf(s, "orderNumber", "order_number"),
    // Package C, adminintern: der gebuchte Anbieter und seine Buchungsreferenz — nur
    // im Admindetail angezeigt, nie in einer Liste und nie in einer Kundensicht.
    trackingStatus: firstOf(s, "trackingStatus", "tracking_status"),
    provider: firstOf(s, "provider"),
    providerBookingReference: firstOf(s, "providerBookingReference", "provider_booking_reference"),
    price: firstOf(s, "price_final", "price_gross", "priceGross", "price"),
    fromCountry: firstOf(s, "from_country", "fromCountry", "origin_country"),
    toCountry: firstOf(s, "to_country", "toCountry", "destination_country"),
  };
}

function normalizeCustomer(raw, root) {
  const c = raw && typeof raw === "object" ? raw : {};
  return {
    id: firstOf(c, "id", "user_id", "userId", "customer_id", "customerId")
      ?? firstOf(root, "user_id", "userId", "customer_id", "customerId"),
    company: firstOf(c, "company_name", "company", "firma") ?? firstOf(root, "company_name"),
    // Der Backendvertrag liefert den Ansprechpartner als `contactName`; die übrigen
    // Varianten bleiben als defensive Abbildung erhalten.
    name: firstOf(c, "contactName", "contact_name", "name", "full_name") ?? firstOf(root, "contactName", "name"),
    email: firstOf(c, "email", "e_mail") ?? firstOf(root, "email"),
    // Kundennummer NUR, wenn der Server sie liefert — sie wird nie aus einer ID gebildet.
    customerNumber: firstOf(c, "customerNumber", "customer_number") ?? firstOf(root, "customer_number"),
  };
}

export function normalizeCancellationRequest(raw) {
  if (!raw || typeof raw !== "object") return null;

  // revision erlaubt 0 als gültigen Wert.
  let revision;
  for (const k of ["revision", "rev", "version"]) {
    const v = raw[k];
    if (v !== undefined && v !== null && v !== "") { revision = v; break; }
  }

  return {
    id: firstOf(raw, "id", "cancellation_request_id", "request_id", "requestId"),
    status: firstOf(raw, "status", "state") ?? null,
    // Der LISTEN-Endpunkt liefert ausschließlich `reasonPreview` (serverseitig auf 120
    // Zeichen gekürzt), der DETAIL-Endpunkt den vollen `reason`. Beide werden hier auf
    // dasselbe kanonische Feld abgebildet — ohne die Liste sonst leer bliebe. Es wird
    // KEIN Ersatz aus anderen Feldern abgeleitet.
    reason: firstOf(raw, "reason", "reasonPreview", "reason_preview",
      "customer_reason", "customerReason", "cancellation_reason", "message") ?? null,
    // Kennzeichnet, ob der Wert nur die serverseitige Vorschau ist (Liste) — die
    // Detailseite zeigt den vollen Text, die Liste nie mehr als die Vorschau.
    reasonIsPreview: firstOf(raw, "reason") === undefined
      && firstOf(raw, "reasonPreview", "reason_preview") !== undefined,
    // Kanonische Notiz: `adminNote` zuerst, dann dokumentiertes snake_case
    // `admin_note`. `??` erhält einen bewusst leeren String ("") als „geleerte"
    // Notiz; erst null/undefined fallen durch auf null.
    adminNote: raw.adminNote ?? raw.admin_note ?? null,
    revision,
    createdAt: firstOf(raw, "createdAt", "created_at", "requested_at", "requestedAt", "cancellation_requested_at", "created"),
    updatedAt: firstOf(raw, "updatedAt", "updated_at"),
    reviewedAt: firstOf(raw, "reviewedAt", "reviewed_at"),
    reviewedBy: firstOf(raw, "reviewedBy", "reviewed_by"),
    // Package C: die abschließende Entscheidung (erster Übergang nach Angenommen/Abgelehnt).
    resolvedAt: firstOf(raw, "resolvedAt", "resolved_at") ?? null,
    resolvedBy: firstOf(raw, "resolvedBy", "resolved_by") ?? null,
    shipment: normalizeShipment(raw.shipment ?? raw.shipment_data, raw),
    customer: normalizeCustomer(raw.customer ?? raw.user, raw),
    invoice: raw.invoice ?? raw.invoice_data ?? null,
    // Alle Belege der Sendung; null = dieses Backend nennt nur den einen in `invoice`.
    invoices: Array.isArray(raw.invoices) ? raw.invoices : null,
    notification: raw.notification ?? null,
  };
}

// Erkennt eine No-op-Antwort des Backends (keine tatsächliche Änderung).
export function isNoOpResponse(d) {
  return !!(d && typeof d === "object" && (d.noOp === true || d.no_op === true || d.noop === true));
}

// ── Dirty-Erkennung (getrennt nach Status und Notiz) ─────────────────────────
// Normalisiert einen Notiztext für den Vergleich: null/undefined → "", getrimmt.
// So gilt reine Whitespace-Änderung nicht als Änderung und null↔"" ist gleich.
export function normalizeNote(value) {
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

// Statusänderung? Nur relevant/erlaubt bei bearbeitbarem (nicht-terminalem)
// Status; bei terminalem Status ist der Statuswechsel gesperrt → immer false.
export function isStatusDirty(baselineStatus, nextStatus) {
  if (!isCancellationStatusEditable(baselineStatus)) return false;
  return !!nextStatus && nextStatus !== baselineStatus;
}

// Inhaltliche Notizänderung (getrimmt)? Erfasst auch das bewusste Leeren einer
// zuvor vorhandenen Notiz ("x" → "").
export function isNoteDirty(baselineNote, nextNote) {
  return normalizeNote(baselineNote) !== normalizeNote(nextNote);
}

// ── PATCH-Body-Aufbau (kanonischer Backend-Vertrag) ──────────────────────────
// Setzbare Statuswerte laut Vertrag.
export const SETTABLE_CANCELLATION_STATUS = ["pending", "in_review", "accepted", "rejected"];

// Baut den kanonischen PATCH-Body: `revision` (immer, sofern übergeben — auch 0
// ist gültig) plus die tatsächlich zu ändernden Felder. Die interne Notiz wird
// AUSSCHLIESSLICH als `adminNote` gesendet — niemals internal_note/admin_note/
// note. `adminNote` wird nur aufgenommen, wenn explizit übergeben; ein bewusst
// leerer String ("") oder null (Notiz leeren) bleibt erhalten, `undefined` lässt
// das Feld unangetastet. Ungültige Statuswerte werden fail-closed abgelehnt.
export function buildCancellationPatchBody(payload = {}) {
  const { revision, status, adminNote } = payload || {};
  const body = {};
  if (revision !== undefined && revision !== null) body.revision = revision;
  if (status !== undefined && status !== null) {
    if (!SETTABLE_CANCELLATION_STATUS.includes(status)) {
      throw new Error("invalid_status");
    }
    body.status = status;
  }
  if (adminNote !== undefined) body.adminNote = adminNote;
  return body;
}

// ── Optimistic-Locking-Konflikt ──────────────────────────────────────────────
// Das Backend antwortet auf eine veraltete Revision mit 409
// CANCELLATION_REQUEST_CONFLICT und liefert additiv den AKTUELLEN Bearbeitungs-
// stand mit (status, revision, adminNote, reviewedAt, reviewedBy, updatedAt) —
// bewusst OHNE den Grundtext. Damit kann die Oberfläche den Konflikt auflösen,
// ohne die Seite blind neu zu laden.
export const CANCELLATION_CONFLICT_CODE = "CANCELLATION_REQUEST_CONFLICT";
export const CANCELLATION_CONFLICT_TEXT =
  "Diese Stornierungsanfrage wurde zwischenzeitlich von einem anderen Administrator geändert.";
export const CANCELLATION_CONFLICT_RELOAD = "Aktuellen Stand laden";

// Erkennt einen Konflikt und liest den mitgelieferten Stand — defensiv, damit ein
// älteres Backend ohne `current` weiterhin sauber behandelt wird (dann null).
// → { conflict: boolean, current: object|null }
export function readCancellationConflict(status, body) {
  const b = body && typeof body === "object" ? body : {};
  const code = typeof b.code === "string" ? b.code : (typeof b.error === "string" ? b.error : "");
  if (status !== 409 || code !== CANCELLATION_CONFLICT_CODE) return { conflict: false, current: null };
  const raw = b.current && typeof b.current === "object" ? b.current : null;
  return { conflict: true, current: raw ? normalizeCancellationRequest(raw) : null };
}

// Der Konflikt wird NIE automatisch überschrieben: die lokale Revision bleibt
// unverändert, bis der Admin den aktuellen Stand bewusst übernimmt.
// → { status, adminNote, revision } aus dem Serverstand.
export function applyConflictState(current) {
  if (!current || typeof current !== "object") return null;
  return {
    status: current.status ?? null,
    adminNote: current.adminNote ?? "",
    revision: current.revision,
  };
}

// ── Bestätigungstexte für terminale Entscheidungen ───────────────────────────
// Beide benennen ausdrücklich, dass beim Versanddienstleister und beim Anbieter
// NICHTS storniert wird — die Anfrage ist ein reiner Verwaltungsvorgang.
export const CANCELLATION_DECISION_DIALOG = Object.freeze({
  accepted: Object.freeze({
    title: "Stornierungsanfrage annehmen?",
    text: "Der Verwaltungsstatus wird auf „Angenommen“ gesetzt. Beim Versanddienstleister oder Anbieter wird dadurch nichts storniert.",
    confirm: "Anfrage annehmen",
  }),
  rejected: Object.freeze({
    title: "Stornierungsanfrage ablehnen?",
    text: "Der Verwaltungsstatus wird auf „Abgelehnt“ gesetzt. Die Entscheidung wird protokolliert.",
    confirm: "Anfrage ablehnen",
  }),
});

// ── Liste: Anzeige-Helfer ────────────────────────────────────────────────────
// ── Abschließende Entscheidung (Package C) ───────────────────────────────────
// resolvedAt/resolvedBy entstehen beim ERSTEN Übergang nach Angenommen/Abgelehnt und
// ändern sich danach nie. Eine vor Package C entschiedene Anfrage hat sie nicht — das
// wird ehrlich als „nicht erfasst" benannt, nie aus dem letzten Bearbeitungszeitpunkt
// geschätzt. → { decided, recorded, at, by }
export const CANCELLATION_RESOLUTION_NOT_RECORDED = "nicht erfasst";
export function cancellationResolutionView(req) {
  const r = req && typeof req === "object" ? req : {};
  if (!isTerminalCancellationStatus(r.status)) return { decided: false, recorded: false, at: null, by: null };
  if (!r.resolvedAt) return { decided: true, recorded: false, at: null, by: null };
  const p = r.resolvedBy && typeof r.resolvedBy === "object" ? r.resolvedBy : null;
  const by = p ? (p.name || (p.id != null ? `Admin #${p.id}` : null)) : null;
  return { decided: true, recorded: true, at: r.resolvedAt, by };
}

// ── Stand der Stornierung ────────────────────────────────────────────────────
// Anfrage, interne Entscheidung, Anbieterstatus, Belegkorrektur und Erstattung sind fünf verschiedene Dinge: Eine
// angenommene Anfrage belegt weder eine Stornierung beim Anbieter noch eine Gutschrift oder Rückzahlung. Jede Stufe
// steht für sich und nennt nur, was die Antwort belegt — sonst „nicht erfasst“.
// → [{ key, title, stand: "belegt"|"offen"|"nicht_erfasst"|"entfaellt", badge, label, at, by, text, belege? }]
// Mit `invoices` nennt „Belegkorrektur“ jeden Beleg der Sendung mit eigenem Weg; ohne die Liste (älteres Backend) bleibt
// es bei dem einen Beleg. Beträge stammen vom Server und werden nicht verrechnet.
const ANBIETER_STORNIERT = new Set(["cancelled", "canceled"]);
const klein = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");

const betragVon = (v) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const BELEGART = { supplementary: "Nachberechnung" };

function belegAnsicht(inv) {
  const geld = (v) => formatInvoiceAmount(v, inv.currency);
  const gutschriften = Array.isArray(inv.creditNotes) ? inv.creditNotes : [];
  const sammel = inv.kind === "consolidated";
  const zeilen = [];
  if (inv.isCancelled === true) {
    zeilen.push(`Storniert${inv.cancellationNumber ? `, Korrekturbeleg ${inv.cancellationNumber}` : ""}${inv.cancellationDate ? ` vom ${dateDE(inv.cancellationDate)}` : ""}`);
  }
  for (const g of gutschriften) {
    const betrag = geld(Math.abs(Number(g.amount)));
    zeilen.push(g.kind === "reversal" ? `Aufhebung ${g.number} über ${betrag}` : `Gutschrift ${g.number} über ${betrag}${g.isReversed === true ? ", aufgehoben" : ""}`);
  }
  const offen = betragVon(inv.openAmount);
  if (inv.isProductive === false) zeilen.push("Kein produktiver Beleg, keine Forderung");
  else if (inv.isCancelled !== true) {
    if (offen > 0) zeilen.push(`${sammel ? "Noch offen auf der ganzen Sammelrechnung" : "Noch offen"}: ${geld(offen)}`);
    else if (klein(inv.status) === "paid") zeilen.push("Bezahlt");
  }
  return {
    id: inv.id,
    titel: `${BELEGART[inv.kind] || "Rechnung"} ${inv.invoiceNumber || `#${inv.id}`}`,
    hinweis: sammel
      ? `Sammelrechnung mit ${inv.shipmentsCount} ${inv.shipmentsCount === 1 ? "Sendung" : "Sendungen"}, Anteil dieser Sendung ${betragVon(inv.shipmentAmount) === null ? "nicht bekannt" : geld(inv.shipmentAmount)}`
      : null,
    zeilen,
  };
}

// Korrigiert ist ein Beleg durch Storno oder durch eine wirksame Gutschrift zu DIESER Sendung.
const korrektur = (inv) => {
  if (inv.isCancelled === true) return "storno";
  if (!(inv.creditNotes || []).some((g) => g.kind === "credit" && g.isReversed !== true)) return null;
  if (inv.isFullyCredited === true) return "voll";
  return inv.kind === "consolidated" ? "anteil" : "teil";   // bei der Sammelrechnung ist der übrige Betrag der anderer Sendungen
};

function belegStufe(liste) {
  const arten = liste.map(korrektur);
  const belegt = (label) => ({ stand: "belegt", badge: "badge-green", label });
  const stand = arten.every((a) => a === "storno") ? belegt("Rechnung storniert")
    : arten.every((a) => a === "storno" || a === "voll") ? belegt("Gutgeschrieben")
    : arten.includes("storno") ? belegt("Teilweise korrigiert")
    : arten.includes("anteil") ? belegt("Gutschrift erstellt")
    : arten.some(Boolean) ? belegt("Teilweise gutgeschrieben")
    : { stand: "nicht_erfasst", badge: "badge-gray", label: "Nicht erfasst" };
  return {
    key: "beleg", title: "Belegkorrektur", ...stand, at: null, by: null,
    text: stand.stand === "nicht_erfasst" ? "Zu dieser Sendung ist kein Storno und keine Gutschrift erfasst." : null,
    belege: liste.map(belegAnsicht),
  };
}

// Offene und geleistete Erstattung sind zwei Angaben. Eine Gutschrift ist keine Auszahlung, und eine alte Zahlung, die nie
// im System erfasst wurde, ergibt keine Aussage über das Bankkonto.
function erstattungStufe(liste) {
  const kopf = { key: "erstattung", title: "Tatsächliche Erstattung", at: null, by: null };
  const saetze = [];
  let offen = false, erstattet = false, unklar = false, gezahlt = false;
  for (const inv of liste) {
    const name = liste.length > 1 || inv.kind === "consolidated" ? `${belegAnsicht(inv).titel}: ` : "";
    const zu = betragVon(inv.refundDue), geleistet = betragVon(inv.refundedAmount);
    const ganze = inv.kind === "consolidated" ? " auf der ganzen Sammelrechnung" : "";
    if (zu > 0) { offen = true; saetze.push(`${name}${formatInvoiceAmount(zu, inv.currency)} sind${ganze} noch zu erstatten.`); }
    if (geleistet > 0) { erstattet = true; saetze.push(`${name}${formatInvoiceAmount(geleistet, inv.currency)} sind${ganze} als erstattet erfasst.`); }
    if (zu > 0 || geleistet > 0) continue;
    if (klein(inv.status) === "paid" || betragVon(inv.paidAmount) > 0) {
      gezahlt = true;
      if (korrektur(inv) !== null) {
        unklar = true;
        saetze.push(`${belegAnsicht(inv).titel} war bezahlt. Ob Geld zurückgezahlt wurde, zeigt nur das Bankkonto.`);
      }
    }
  }
  const text = saetze.join(" ");
  if (offen) return { ...kopf, stand: "offen", badge: "badge-yellow", label: "Offen", text };
  if (unklar) return { ...kopf, stand: "nicht_erfasst", badge: "badge-gray", label: "Nicht erfasst", text };
  if (erstattet) return { ...kopf, stand: "belegt", badge: "badge-green", label: "Erfasst", text };
  if (gezahlt) return { ...kopf, stand: "nicht_erfasst", badge: "badge-gray", label: "Nicht erfasst", text: "Die Zahlung ist erfasst. Ohne Storno oder Gutschrift ist keine Erstattung offen." };
  return { ...kopf, stand: "entfaellt", badge: "badge-gray", label: "Nicht nötig", text: "Es ist keine Zahlung erfasst." };
}

export function cancellationStandView(req) {
  const r = req && typeof req === "object" ? req : {};
  const entscheidung = cancellationResolutionView(r);
  const [badge, label] = cancellationStatusMeta(r.status);
  const ship = r.shipment || {};
  const anbieterStorniert = ANBIETER_STORNIERT.has(klein(ship.status)) || ANBIETER_STORNIERT.has(klein(ship.trackingStatus));
  const inv = r.invoice && typeof r.invoice === "object" ? r.invoice : null;
  const belegStorniert = inv !== null && firstOf(inv, "isCancelled", "is_cancelled") === true;
  const nummer = inv ? firstOf(inv, "invoiceNumber", "invoice_number") : null;
  const rechnung = nummer ? `Rechnung ${nummer}` : "Die Rechnung";
  const bezahlt = inv !== null && klein(inv.status) === "paid";
  const fehlt = { stand: "nicht_erfasst", badge: "badge-gray", label: "Nicht erfasst", at: null, by: null };
  const belege = Array.isArray(r.invoices) && r.invoices.length > 0 ? r.invoices : null;

  return [
    { key: "anfrage", title: "Anfrage des Kunden", stand: "belegt", badge: "badge-blue", label: "Eingegangen",
      at: r.createdAt ?? null, by: null, text: null },
    { key: "entscheidung", title: "Interne Entscheidung", stand: entscheidung.decided ? "belegt" : "offen", badge, label,
      at: entscheidung.at, by: entscheidung.by,
      text: entscheidung.decided
        ? (entscheidung.recorded ? null : `Zeitpunkt und Bearbeiter ${CANCELLATION_RESOLUTION_NOT_RECORDED}`)
        : "Wartet auf Ihre Entscheidung." },
    anbieterStorniert
      ? { key: "anbieter", title: "Bestätigter Anbieterstatus", stand: "belegt", badge: "badge-green", label: "Storniert",
        at: null, by: null, text: "Die Sendung ist als storniert gemeldet." }
      : { key: "anbieter", title: "Bestätigter Anbieterstatus", ...fehlt,
        text: "Eine Stornierung beim Anbieter ist nicht belegt. Bitte prüfen Sie den Stand direkt beim Anbieter." },
    belege !== null ? belegStufe(belege) : inv === null
      ? { key: "beleg", title: "Belegkorrektur", stand: "entfaellt", badge: "badge-gray", label: "Keine Rechnung",
        at: null, by: null, text: "Zu dieser Sendung liegt keine Rechnung vor." }
      : belegStorniert
        ? { key: "beleg", title: "Belegkorrektur", stand: "belegt", badge: "badge-green", label: "Rechnung storniert",
          at: null, by: null, text: `${rechnung} ist storniert.` }
        : { key: "beleg", title: "Belegkorrektur", ...fehlt, text: `Zu ${nummer ? rechnung : "der Rechnung"} ist hier keine Korrektur vermerkt.` },
    belege !== null ? erstattungStufe(belege) : { key: "erstattung", title: "Tatsächliche Erstattung", ...fehlt,
      text: bezahlt
        ? `${rechnung} ist bezahlt. Ob Geld zurückgezahlt wurde, zeigt nur das Bankkonto.`
        : inv !== null ? `${rechnung} ist nicht als bezahlt vermerkt.` : null },
  ];
}

export const CANCELLATION_NO_ORDER_NUMBER = "Ohne Vorgangsnummer";
export const CANCELLATION_UNKNOWN_CUSTOMER = "Kunde nicht auflösbar";

// Fachliche Kennung einer Anfrage — „Anfrage #123", die technische ID bleibt sekundär.
export function cancellationLabel(row) {
  const id = row && row.id != null ? row.id : null;
  return id != null ? `Anfrage #${id}` : "Anfrage";
}

// Kundendarstellung: Firma primär, Ansprechpartner/Kundennummer sekundär.
// Die technische user_id ist NIE die Hauptdarstellung.
// → { primary, secondary, known }
export function cancellationCustomerCell(row) {
  const c = (row && row.customer) || {};
  const secondary = [c.customerNumber, c.name].filter(Boolean).join(" · ");
  if (c.company) return { primary: c.company, secondary, known: true };
  if (c.name) return { primary: c.name, secondary: c.customerNumber || "", known: true };
  return { primary: CANCELLATION_UNKNOWN_CUSTOMER, secondary: "", known: false };
}

// Sendungsdarstellung: geschäftliche Nummer primär, Route/Carrier sekundär.
// Fehlt die Nummer, wird das ehrlich benannt — nie aus der ID konstruiert.
// → { primary, secondary, known, id }
export function cancellationShipmentCell(row) {
  const s = (row && row.shipment) || {};
  // NUR die CE-Vorgangsnummer. Der frühere Rückfall auf s.orderNumber zeigte eine
  // JUMiNGO-Referenz als primären Identifier — genau das darf nicht mehr passieren.
  const number = s.orderConfirmationNumber || "";
  const from = s.fromCountry ? String(s.fromCountry).toUpperCase() : "";
  const to = s.toCountry ? String(s.toCountry).toUpperCase() : "";
  const route = from || to ? `${from || "?"} → ${to || "?"}` : "";
  return {
    primary: number || CANCELLATION_NO_ORDER_NUMBER,
    secondary: [s.carrier, route].filter(Boolean).join(" · "),
    known: !!number,
    id: s.id ?? null,
  };
}

// ── Leer- und Fehlerzustände ─────────────────────────────────────────────────
export const CANCELLATION_LIST_ERROR = "Die Stornierungsanfragen konnten nicht geladen werden.";

export function cancellationEmptyState({ count = 0, status = "" } = {}) {
  if (count > 0) return { show: false, title: "", text: "" };
  if (status === CANCELLATION_OPEN_FILTER) {
    return { show: true, title: "Keine Stornierungsanfrage ist offen.",
      text: "Ohne den Filter sehen Sie auch die entschiedenen Anfragen." };
  }
  if (status) {
    return { show: true, title: "Für diesen Status wurden keine Stornierungsanfragen gefunden.",
      text: "Wählen Sie einen anderen Status — oder setzen Sie den Filter zurück." };
  }
  return { show: true, title: "Noch keine Stornierungsanfragen vorhanden.",
    text: "Sobald Kunden eine Stornierung anfragen, erscheinen sie hier." };
}

// Nur belegte Query-Parameter (Backendvertrag: status, limit, offset). „Alle" sendet
// keinen Status — ein ungültiger Wert würde serverseitig 400 auslösen.
export function toCancellationApiFilters(status) {
  const s = typeof status === "string" ? status.trim() : "";
  if (s === CANCELLATION_OPEN_FILTER) return { status: s };
  return s && CANCELLATION_STATUS_ORDER.includes(s) ? { status: s } : {};
}
