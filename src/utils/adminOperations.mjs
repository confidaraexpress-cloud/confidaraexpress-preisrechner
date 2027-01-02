// ── Operations-Queues (Admin) — reine Anzeigelogik der Übersicht ────────────
//
// Die Übersicht zeigt, wo im Betrieb etwas liegen bleibt: ungeklärte
// Buchungsvorgänge, fehlende Belege, gescheiterte Mails, offene Stornierungen.
// Datenquelle ist AUSSCHLIESSLICH `GET /admin/operations/queues` — eine reine
// Leseantwort je Queue `{ count, oldestAt, oldestId }`. Es wird nichts
// geschätzt und nichts aus einer Liste hochgerechnet.
//
// Aus einer Queue folgt KEINE automatische Handlung. Eine Diagnose (etwa eine
// gesperrte Sendung ohne offenen Versuch) ist hier nie selbst aktionsfähig: die
// Zählung kennt keinen Beginn. Ob eine Freigabe zulässig ist, zeigt und prüft die
// Buchungsklärung („Gesperrte Sendungen“) — dorthin führt der Listenlink.

// `target` sagt, WORAUF `oldestId` zeigt — damit der Link zum ältesten Fall nie geraten wird.
export const OPERATIONS_QUEUES = Object.freeze([
  { key: "reconciliation_open", label: "Offene Buchungsklärungen", icon: "shieldCheck",
    hint: "Neuester ungeklärter Versuch einer gesperrten Sendung", target: "attempt",
    listTo: "/admin/reconciliation", tone: "warning" },
  { key: "booking_overdue", label: "Buchungsklärung überfällig", icon: "clockDelay",
    hint: "Offener Versuch älter als 10 Minuten", target: "attempt",
    listTo: "/admin/reconciliation?overdue=true", tone: "warning" },
  { key: "booking_without_open_attempt", label: "Gesperrt ohne offenen Versuch", icon: "info",
    hint: "Buchung vor der Bestellung abgebrochen — Freigabe in der Buchungsklärung prüfen",
    target: "shipment", listTo: "/admin/reconciliation#adm-stuck-claims", tone: "diagnostic" },
  { key: "invoice_drift_unreviewed", label: "Ungeprüfte Rechnungsabweichungen", icon: "euro",
    hint: "Anbieterrechnung weicht vom erwarteten Einkauf ab", target: "attempt", listTo: null, tone: "warning" },
  { key: "awb_missing", label: "Trackingnummer fehlt", icon: "mapPin",
    hint: "Gebucht, nach der Betriebsfrist noch ohne Trackingnummer", target: "shipment", listTo: null, tone: "warning" },
  // INTERNAL-01: der Schlüssel bleibt `label_missing`; gezählt wird „kein Versandlabel in CE" (noch
  // nicht abgerufen, beim Anbieter noch nicht bereit, Abruf gescheitert) — nie „fehlt beim Anbieter".
  { key: "label_missing", label: "Versandlabel noch nicht gespeichert", icon: "invoice",
    hint: "Gebucht, aber nach der Betriebsfrist noch kein Label: nicht abgerufen, nicht bereit oder Abruf gescheitert",
    target: "shipment", listTo: null, tone: "warning" },
  { key: "cancellations_open", label: "Offene Stornierungen", icon: "ban",
    hint: "Offen oder in Prüfung", target: "cancellation", listTo: "/admin/cancellation-requests?status=open", tone: "warning" },
  { key: "additional_emails_failed", label: "Zusatzmails fehlgeschlagen", icon: "mail",
    hint: "Mails zu Sendungsverfolgung, Label und Hinweisen", target: "shipment", listTo: null, tone: "warning" },
  { key: "invoice_mail_failed", label: "Rechnungsmails fehlgeschlagen", icon: "invoice",
    hint: "Versand der Rechnung gescheitert", target: "invoice", listTo: null, tone: "warning" },
  { key: "order_confirmation_mail_failed", label: "Auftragsbestätigungen fehlgeschlagen", icon: "mail",
    hint: "Versand der Auftragsbestätigung gescheitert", target: "shipment", listTo: null, tone: "warning" },
  // JOB-1/JOB-2: Nacharbeiten einer Buchung, die liegen geblieben sind. „Unklar" heißt: der Versand
  // hat begonnen, ob die Mail angekommen ist, steht nicht fest — vor einem erneuten Senden prüfen.
  { key: "invoice_document_open", label: "Rechnungsdokument nicht erstellt", icon: "invoice",
    hint: "Erstellung gescheitert oder nach einer Stunde nicht fertig", target: "invoice", listTo: null, tone: "warning" },
  { key: "invoice_mail_unclear", label: "Rechnungsmails mit unklarem Ausgang", icon: "invoice",
    hint: "Versand begonnen, Ausgang unbekannt — vor erneutem Senden prüfen", target: "invoice", listTo: null,
    tone: "warning" },
  { key: "invoice_mail_open", label: "Rechnungsmails nicht versendet", icon: "invoice",
    hint: "Rechnung fertig, nach einer Stunde noch kein Versand", target: "invoice", listTo: null, tone: "warning" },
  { key: "order_confirmation_mail_unclear", label: "Auftragsbestätigungen mit unklarem Ausgang", icon: "mail",
    hint: "Versand begonnen, Ausgang unbekannt — vor erneutem Senden prüfen", target: "shipment", listTo: null,
    tone: "warning" },
  { key: "order_confirmation_mail_open", label: "Auftragsbestätigungen nicht versendet", icon: "mail",
    hint: "Nach einer Stunde noch kein Versand", target: "shipment", listTo: null, tone: "warning" },
  // Teilmenge von `additional_emails_failed`: dort weiter mitgezählt, hier mit der Handlung, die sie braucht.
  { key: "additional_emails_unclear", label: "Zusatzmails mit unklarem Ausgang", icon: "mail",
    hint: "Auch unter „Zusatzmails fehlgeschlagen“ gezählt — vor erneutem Senden prüfen, ob die Mail ankam",
    target: "shipment", listTo: null, tone: "warning" },
  // P5: offene Anträge auf Sammelrechnung (Ziel: das Konto, dort wird entschieden) und Sammelsendungen, die der
  // Sammelrechnungslauf nach der Frist nicht abgerechnet hat (Lauf, Kunden- oder Ausstellerdaten prüfen).
  { key: "billing_mode_requests_pending", label: "Sammelrechnungsanträge", icon: "invoice",
    hint: "Warten auf Prüfung und Entscheidung", target: "user", listTo: "/admin/billing-mode-requests", tone: "warning" },
  { key: "consolidated_uninvoiced_overdue", label: "Sammelsendungen ohne Rechnung", icon: "invoice",
    hint: "Vor mehr als 8 Tagen gebucht und auf keiner Sammelrechnung — Sammellauf, Kunden- und Ausstellerdaten prüfen",
    target: "shipment", listTo: null, tone: "warning" },
  // Löschprüfung: Kundenkonten, deren Löschfrist abgelaufen ist. Die eigene Seite zeigt auch ohne Fälle die Monatsnachweise.
  { key: "retention_due", label: "Löschfrist abgelaufen", icon: "clockDelay",
    hint: "Konto löschen, anonymisieren oder mit Grund zurückstellen", target: "user",
    listTo: "/admin/aufgaben/retention_due", tone: "warning" },
]);

export const OPERATIONS_DIAGNOSTICS = Object.freeze([
  { key: "superseded_unresolved", label: "Überholte ungeklärte Versuche", icon: "info",
    hint: "Neben einem neueren Versuch — nicht aktionsfähig", target: "attempt", listTo: null, tone: "diagnostic" },
  { key: "orphaned_unresolved", label: "Verwaiste ungeklärte Versuche", icon: "info",
    hint: "Sendung gelöscht — nicht aktionsfähig", target: "attempt", listTo: null, tone: "diagnostic" },
  { key: "contradictory_evidence", label: "Widersprüchliche Belege", icon: "info",
    hint: "Anbieterausgang und Entscheidung passen nicht zusammen", target: "attempt", listTo: null, tone: "diagnostic" },
  { key: "booking_without_attempt", label: "Gesperrt ohne jeden Versuch", icon: "info",
    hint: "Altbestand, Beginn der Buchung beim Anbieter unbekannt", target: "shipment", listTo: null, tone: "diagnostic" },
]);

export const OPERATIONS_UNAVAILABLE = "Anzahl nicht verfügbar";
export const OPERATIONS_START_UNKNOWN = "Beginn unbekannt";
export const OPERATIONS_LOAD_ERROR = "Die Betriebs-Queues konnten nicht geladen werden.";

const DEFINITIONEN = new Map([...OPERATIONS_QUEUES, ...OPERATIONS_DIAGNOSTICS].map((d) => [d.key, d]));

/** Definition einer Aufgabe oder Diagnose; unbekannter Schlüssel: null. */
export function operationsDefinition(key) {
  return DEFINITIONEN.get(typeof key === "string" ? key : "") || null;
}

/** Fallliste einer Aufgabe ohne eigene Listenseite (GET /admin/operations/queues/:key/cases). */
export function operationsCasesPath(key) {
  return `/admin/aufgaben/${encodeURIComponent(key)}`;
}

/** Pfad zum Datensatz hinter `oldestId` — oder `null`, wenn er nicht eindeutig ist. */
export function operationsTargetPath(target, id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n) || n <= 0) return null;
  switch (target) {
    case "attempt": return `/admin/reconciliation/${n}`;
    case "shipment": return `/admin/shipments/${n}`;
    case "cancellation": return `/admin/cancellation-requests/${n}`;
    case "invoice": return `/admin/invoices/${n}`;
    case "user": return `/admin/users/${n}`;
    default: return null;
  }
}

function eintrag(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const count = Number(raw.count);
  if (!Number.isSafeInteger(count) || count < 0) return null;
  const oldestId = Number(raw.oldestId);
  const actionableCount = Number(raw.actionableCount);
  return {
    count,
    oldestAt: typeof raw.oldestAt === "string" && raw.oldestAt !== "" ? raw.oldestAt : null,
    oldestId: Number.isSafeInteger(oldestId) && oldestId > 0 ? oldestId : null,
    actionableCount: Number.isSafeInteger(actionableCount) && actionableCount >= 0 ? actionableCount : null,
    startUnknown: raw.startUnknown === true,
  };
}

/**
 * Anzeigemodell EINER Queue. Zwei Zustände: "ready" (echter Serverwert) und
 * "unavailable" (kein verwertbarer Wert) — nie eine geschätzte Zahl.
 */
export function operationsQueueView(def, raw) {
  const e = eintrag(raw);
  if (!e) {
    return { ...def, state: "unavailable", count: null, display: "—", oldestAt: null, oldestTo: null,
      actionableCount: null, startUnknown: false, actionable: false };
  }
  return {
    ...def,
    state: "ready",
    count: e.count,
    display: String(e.count),
    oldestAt: e.oldestAt,
    oldestTo: e.count > 0 ? operationsTargetPath(def.target, e.oldestId) : null,
    actionableCount: e.actionableCount,
    // Ohne belegbaren Beginn wird kein Alter behauptet — auch wenn ein Wert mitkäme.
    startUnknown: e.startUnknown || def.tone === "diagnostic" && def.target === "shipment",
    // Eine Diagnose ist nie eine Handlungsaufforderung.
    actionable: def.tone === "warning" && e.count > 0,
  };
}

export function operationsViews(response) {
  const r = response && typeof response === "object" && !Array.isArray(response) ? response : {};
  const q = r.queues && typeof r.queues === "object" ? r.queues : {};
  const d = r.diagnostics && typeof r.diagnostics === "object" ? r.diagnostics : {};
  return {
    generatedAt: typeof r.generatedAt === "string" ? r.generatedAt : null,
    queues: OPERATIONS_QUEUES.map((def) => operationsQueueView(def, q[def.key])),
    diagnostics: OPERATIONS_DIAGNOSTICS.map((def) => operationsQueueView(def, d[def.key])),
  };
}

// Was sich hinter einem Fall öffnet. Die Belegnummer (Sendung, Rechnung, Kunde) macht den Fall wiedererkennbar; ohne sie
// steht die interne Kennung des Datensatzes.
const FALL = Object.freeze({
  attempt: { einzeln: "Buchungsvorgang", nummer: "Sendung" },
  shipment: { einzeln: "Sendung", nummer: "Sendung" },
  cancellation: { einzeln: "Stornierungsanfrage", nummer: "Sendung" },
  invoice: { einzeln: "Rechnung", nummer: "Rechnung" },
  user: { einzeln: "Kunde", nummer: "Kunde" },
});

/**
 * Anzeigemodell der Fallliste. Nur Fälle mit auflösbarem Ziel erscheinen; `total` ist der Serverzähler oder null.
 */
export function operationsCasesView(key, response) {
  const def = operationsDefinition(key);
  const r = response && typeof response === "object" && !Array.isArray(response) ? response : {};
  const target = typeof r.target === "string" ? r.target : def?.target;
  const art = FALL[target] || FALL.attempt;
  const total = Number(r.total);
  const faelle = (Array.isArray(r.cases) ? r.cases : []).map((c) => {
    const to = operationsTargetPath(target, c?.targetId);
    if (!to) return null;
    const nummer = typeof c.number === "string" && c.number.trim() ? c.number.trim() : null;
    return {
      id: Number(c.targetId),
      to,
      title: nummer ? `${art.nummer} ${nummer}` : `${art.einzeln} ${Number(c.targetId)}`,
      detail: nummer && art.nummer !== art.einzeln ? `${art.einzeln} ${Number(c.targetId)}` : null,
      since: r.startUnknown === true || typeof c.since !== "string" || c.since === "" ? null : c.since,
    };
  }).filter(Boolean);
  return {
    total: Number.isSafeInteger(total) && total >= 0 ? total : null,
    startUnknown: r.startUnknown === true,
    faelle,
  };
}

/**
 * Ersatz für die Fallliste aus GET /admin/operations/queues: nur der älteste Fall samt Zähler. Ohne verwertbaren Zähler
 * null — ein unbekannter Stand ist kein leerer.
 */
export function operationsOldestCase(key, response) {
  const def = operationsDefinition(key);
  const r = response && typeof response === "object" && !Array.isArray(response) ? response : {};
  const v = def ? operationsQueueView(def, r.queues?.[key] ?? r.diagnostics?.[key]) : null;
  if (!v || v.state !== "ready") return null;
  const art = FALL[def.target] || FALL.attempt;
  const id = v.oldestTo ? v.oldestTo.split("/").pop() : null;
  return {
    total: v.count,
    startUnknown: v.startUnknown,
    faelle: id ? [{ id: Number(id), to: v.oldestTo, title: `${art.einzeln} ${id}`, detail: null,
      since: v.startUnknown ? null : v.oldestAt }] : [],
  };
}

/** Wie der älteste Fall beschrieben wird: mit Zeitpunkt, als „Beginn unbekannt" oder gar nicht. */
export function oldestDescription(view) {
  if (!view || view.state !== "ready" || !view.count) return { kind: "none", at: null };
  if (view.startUnknown) return { kind: "unknown_start", at: null };
  return view.oldestAt ? { kind: "date", at: view.oldestAt } : { kind: "none", at: null };
}
