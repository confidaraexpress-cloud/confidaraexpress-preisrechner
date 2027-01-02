import React, { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { statusFallback } from "../../utils/statusFallback.mjs";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminAktualisieren } from "../../components/admin/AdminAktualisieren";
import { EmptyState, ErrorState, ListSkeleton } from "../../components/ui/StateView";
import { DateField, DATE_FORMAT_HINT } from "../../components/admin/DateField";
import { selectListTotal, selectListHasMore, selectListRows } from "../../utils/adminOverview.mjs";
import { listAuditLogs } from "../../api/adminApi";
import { auditParty, auditTargets } from "../../utils/auditLogView.mjs";

const PAGE_SIZE = 25;

// ── Anzeige-Labels (reine Übersetzung, keine Logik) ──────────────────────────
const ACTION_LABELS = {
  "user.status_change": "Kundenstatus geändert",
  "invoice.mark_paid": "Rechnung als bezahlt markiert",
  "invoice.credit_note": "Gutschrift zur Rechnung ausgestellt",
  "invoice.credit_note_reversal": "Gutschrift zur Rechnung aufgehoben",
  "invoice.payment_record": "Zahlung zur Rechnung erfasst",
  "invoice.refund_record": "Erstattung zur Rechnung erfasst",
  "invoice.payment_reversal": "Zahlung oder Erstattung aufgehoben",
  "user.delete": "Kunde gelöscht",
  "user.delete_denied": "Löschung abgelehnt",
  "admin.user_anonymize": "Kunde anonymisiert",
  // Admin-Anmeldung und persönliche Adminkonten (Canonical v2.130).
  "auth.admin_login": "Admin-Anmeldung",
  "auth.admin_password_reset": "Admin-Passwort gesetzt",
  "admin.access_change": "Adminzugang geändert",
  "admin.account_created": "Adminkonto angelegt",
  "admin.password_link": "Einrichtungslink erzeugt",
  "admin.shipment.view": "Sendungsdetail eingesehen",
  "admin.shipment.label_download": "Label heruntergeladen",
  "admin.shipment.tracking_view": "Sendungsverfolgung eingesehen",
  // Package C: Buchungsklärung und Rechnungsabweichung.
  "admin.shipment.reconcile_view": "Buchungsklärung eingesehen",
  "admin.shipment.reconcile_booked": "Buchung als gebucht bestätigt",
  "admin.shipment.reconcile_not_booked": "Buchung als nicht gebucht bestätigt",
  "admin.shipment.reconcile_review": "Buchungsklärung geprüft",
  "admin.shipment.invoice_drift_review": "Rechnungsabweichung geprüft",
  // Vertriebspartnerprogramm: Partnerstatus …
  "sales_partner.approve": "Vertriebspartner freigegeben",
  "sales_partner.reject": "Vertriebspartnerantrag abgelehnt",
  "sales_partner.deactivate": "Vertriebspartner deaktiviert",
  "sales_partner.reactivate": "Vertriebspartner reaktiviert",
  "sales_partner.login_status": "Login eines Vertriebspartners geändert",
  "sales_partner.agreement_accepted": "Partnervereinbarung vom Bewerber angenommen",
  "sales_partner.agreement_version_accepted": "Neue Fassung der Partnervereinbarung vom Partner angenommen",
  "sales_partner.agreement_version_declined": "Neue Fassung der Partnervereinbarung vom Partner abgelehnt",
  // … Sätze und Regeln …
  "sales_partner.rates_version": "Provisionssätze: neue Version",
  "sales_partner.level_rules_version": "Level-Regeln eines Partners: neue Version",
  "sales_partner.level_rules_global_version": "Globale Level-Regeln: neue Version",
  "sales_partner.cap_version": "Obergrenzen: neue Version",
  "sales_partner.condition_offer_created": "Konditionsangebot erstellt",
  "sales_partner.condition_offer_superseded": "Konditionsangebot durch neue Fassung ersetzt",
  "sales_partner.condition_offer_withdrawn": "Konditionsangebot zurückgezogen",
  "sales_partner.condition_offer_accepted": "Konditionsangebot vom Partner angenommen",
  "sales_partner.condition_offer_declined": "Konditionsangebot vom Partner abgelehnt",
  // … Zuordnung und Provisionen …
  "sales_partner.attribution_change": "Vertriebspartner-Zuordnung geändert",
  "sales_partner.commission_reversal": "Provisionsentscheidung zurückgenommen",
  "sales_partner.commission_adjustment": "Provisionskorrektur gebucht",
  // … Abrechnungsdaten und Gutschriften …
  "sales_partner.billing_details_submitted": "Abrechnungsdaten eingereicht",
  "sales_partner.billing_details_confirmed": "Abrechnungsdaten bestätigt",
  "sales_partner.billing_details_rejected": "Abrechnungsdaten abgelehnt",
  "sales_partner.credit_note_issued": "Gutschrift ausgestellt",
  "sales_partner.credit_note_paid": "Gutschrift als ausgezahlt vermerkt",
  "sales_partner.credit_note_cancelled": "Gutschrift storniert",
  "sales_partner.credit_note_pdf_downloaded": "Gutschrift-PDF heruntergeladen",
  // … Pre-Live-Testmodus …
  "sales_partner.prelive_partner_created": "Pre-Live: Testpartner angelegt",
  "sales_partner.prelive_customer_created": "Pre-Live: Testkunde angelegt",
  "sales_partner.prelive_shipment_created": "Pre-Live: Testsendung angelegt",
  "sales_partner.prelive_shipment_paid": "Pre-Live: Testsendung als bezahlt markiert",
  "sales_partner.prelive_scenario": "Pre-Live: Testszenario angelegt",
  "sales_partner.prelive_commission_run": "Pre-Live: Provisionslauf gestartet",
  "sales_partner.prelive_password_link": "Pre-Live: Passwort-Link erzeugt",
  "sales_partner.prelive_cleanup": "Pre-Live: Testdaten gelöscht",
  // … und Versand.
  "shipment.dispatch_evidence_decision": "Versandnachweis entschieden",
  // Weitere Adminaktionen (vorher ohne Label und deshalb als Rohwert sichtbar).
  "admin.shipment.draft_delete": "Entwurf gelöscht",
  "admin.shipment.draft_bulk_delete": "Entwürfe gesammelt gelöscht",
  "shipment.email_delivery_retry": "E-Mail zur Sendung erneut versucht",
  "order_confirmation.email_send": "Auftragsbestätigung per E-Mail gesendet",
  "order_confirmation.email_retry": "Auftragsbestätigung: E-Mail erneut versucht",
  "order_confirmation.email_resend": "Auftragsbestätigung erneut gesendet",
  "invoice.pdf_download": "Rechnungs-PDF heruntergeladen",
  "invoice.email_send": "Rechnung per E-Mail gesendet",
  "invoice.email_retry": "Rechnung: E-Mail erneut versucht",
  "invoice.email_resend": "Rechnung erneut gesendet",
  "invoice.backfill_document": "Interne Rechnungsvorschau erzeugt",
  // Paritätsaudit B14: die Dokumenterzeugung aus dem Rechnungsdetail (Erstlauf bzw. Wiederholung nach
  // einem Fehlschlag) und zwei weitere geschriebene Aktionen standen bis hierher als Rohwert da.
  "invoice.generate_document": "Rechnungsdokument erzeugt",
  "invoice.retry_document": "Rechnungsdokument erneut erzeugt",
  "sales_partner.billing_details_viewed": "Abrechnungsdaten eines Vertriebspartners eingesehen",
  "user.business_verification": "Unternehmerprüfung erfasst",
  "invoice.consolidated_run_triggered": "Sammelrechnungslauf gestartet",
  "user.billing_mode_changed": "Abrechnungsart geändert",
  // P5 (v2.111): Entscheidung über einen Antrag auf Sammelrechnung — Antrag und Status vorher/nachher in den Details.
  "billing_mode_request.approved": "Sammelrechnungsantrag genehmigt",
  "billing_mode_request.rejected": "Sammelrechnungsantrag abgelehnt",
  // Paket E/F (2026-10-23): PUT /admin/users/:id/credit-limit — Vorher/Nachher stehen in den Details.
  "user.credit_limit_change": "Buchungsrahmen geändert",
  // Löschprüfung (2027-01): Vertragsende und Zurückstellung, Grund als Schlüssel aus fester Liste in den Details.
  "user.retention_change": "Löschfrist geändert",
  // Eigene UPS-Tagesabholung (2026-12-27): nur Kennung, Stand und Status in den Details, nie die Anschrift.
  "user.own_pickup_add": "Eigene Tagesabholung hinterlegt",
  "user.own_pickup_change": "Eigene Tagesabholung geändert",
  "user.own_pickup_self_lock": "Daily Pickup für Konto gesperrt",
  "user.own_pickup_self_unlock": "Daily Pickup für Konto freigegeben",
  // POST /admin/reconciliation/stuck-claims/:shipmentId/release.
  "shipment.booking_claim_released": "Gesperrte Sendung freigegeben",
  // v2.90: PUT /admin/users/:id/account-manager — vorher/nachher als Schlüssel (miguel/patrick) in den Details; die
  // automatische Erstzuteilung steht beim Eintrag „Kundenstatus geändert“ (new_account_manager, automatic).
  "user.account_manager_change": "ConfidaraExpress-Ansprechpartner geändert",
  // Artikel löschen (v2.91): handelnd ist der Kunde selbst; Metadaten Artikel-ID, SKU, ausgebuchte Stückzahl.
  "product.delete": "Artikel gelöscht (Kunde)",
  "user.price_markup_confirm": "Preisaufschlag bestätigt",
  "admin.cancellation.view": "Stornierungsanfrage eingesehen",
  "admin.cancellation.status_change": "Stornierungsanfrage: Status geändert",
  "admin.cancellation.note_update": "Stornierungsanfrage: Vermerk geändert",
  "admin.support.view": "Supportanfrage eingesehen",
  "admin.support.reply": "Supportanfrage beantwortet",
  "admin.support.status_change": "Supportanfrage: Status geändert",
  "admin.support.note_update": "Supportanfrage: Vermerk geändert",
};

// [badge-Klasse, Label]. Unbekannte Werte → grau + Rohwert (harmlos).
const RESULT_META = {
  success: ["badge-green", "Erfolgreich"],
  no_op: ["badge-gray", "Keine Änderung"],
  denied: ["badge-red", "Abgelehnt"],
  failed: ["badge-red", "Fehlgeschlagen"],
};

const ACTION_OPTIONS = Object.keys(ACTION_LABELS);
const RESULT_OPTIONS = Object.keys(RESULT_META);

const EMPTY_FILTERS = {
  action: "",
  result: "",
  actor_user_id: "",
  target_user_id: "",
  from: "",
  to: "",
};

// HTTP-Status → admin-freundliche Meldung. Keine rohen Backend-Objekte.
// UX-Paket 6: die Seite heißt „Protokoll" — auch in ihren Meldungen.
const ERROR_MESSAGES = {
  400: "Ungültige Filter. Bitte prüfen Sie Ihre Eingaben.",
  404: "Das Protokoll ist derzeit nicht verfügbar.",
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
  500: "Das Protokoll konnte nicht geladen werden. Bitte versuchen Sie es erneut.",
};
const GENERIC_ERROR = "Das Protokoll konnte nicht geladen werden. Bitte versuchen Sie es erneut.";

// Spalten und Filter auf Deutsch (UX-Paket 6; vorher Actor, Target, Metadata).
const AUDIT_LABELS = Object.freeze({
  actor: "Ausgeführt von",
  target: "Betroffen",
  details: "Details",
  actorFilter: "Ausgeführt von (Konto-ID)",
  targetFilter: "Betroffenes Konto (ID)",
});

const firstDefined = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== "");

// Response defensiv lesen — die Selektoren liegen seit Paket E einmal zentral
// in utils/adminOverview.mjs (vorher in jeder Adminliste als eigene Kopie).
const selectRows = (d) => selectListRows(d, ["logs", "audit_logs"]);

// ── Feld-Extraktion (PII-sicher) ─────────────────────────────────────────────
// Es werden AUSSCHLIESSLICH id/name/type gelesen — niemals wird ein ganzes
// actor-/target-Objekt gerendert. Selbst wenn das Objekt E-Mail/IP enthielte,
// landet nichts davon im UI. Die Zuordnung (auch `target_user`, Sendung,
// Rechnung) steht in utils/auditLogView.mjs.
const partyOf = auditParty;

const timeOf = (row) => firstDefined(row?.created_at, row?.timestamp, row?.time, row?.ts, row?.occurred_at) ?? null;
const actionOf = (row) => firstDefined(row?.action, row?.action_type, row?.event) ?? null;
const resultOf = (row) => firstDefined(row?.result, row?.status, row?.outcome) ?? null;
const rowKey = (row, i) => firstDefined(row?.id, row?.uuid, row?.log_id) ?? `row-${i}`;
function metadataOf(row) {
  const m = firstDefined(row?.metadata, row?.meta, row?.details);
  return m && typeof m === "object" ? m : null;
}

// Zeit robust formatieren — nie „Invalid Date": unparsbare Werte werden roh,
// aber harmlos durchgereicht.
function fmtTime(v) {
  if (!v) return "—";
  const d = new Date(v);
  // Ohne Sekunden — dieselbe Regel wie dtDE() im Kundenportal (Paket C). Der
  // Zeitpunkt bleibt identisch, nur die Darstellung ist ruhiger. Der
  // Rohwert-Fallback für unparsbare Werte bleibt unverändert.
  return Number.isNaN(d.getTime())
    ? String(v)
    : d.toLocaleString("de-DE", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

// ── Metadata-Sanitizer (Datenschutz) ─────────────────────────────────────────
// Metadaten werden NUR als flache, kompakte Key/Value-Liste gezeigt. Sensible
// Schlüssel (E-Mail, IP, User-Agent, Passwörter, Tokens, Secrets, Hashes,
// Telefon) werden vollständig entfernt — nicht nur maskiert. Werte sind reiner
// Text (React-Escaping; niemals dangerouslySetInnerHTML), lange Werte werden
// gekürzt, verschachtelte Objekte NICHT rekursiv ausgerollt (kein Roh-JSON).
const SENSITIVE_TOKENS = new Set([
  "ip", "ipaddress", "ipaddr", "ips",
  "ua", "useragent", "agent",
  "email", "emails", "mail", "mails",
  "password", "passwort", "passwd", "pwd", "pass",
  "hash", "hashes", "salt", "digest",
  "token", "tokens", "jwt", "bearer", "apikey",
  "secret", "secrets",
  "authorization", "auth", "cookie", "cookies", "session",
  "phone", "tel", "telefon", "telephone", "mobile",
]);

// Wort-genaue Prüfung: „ship"/„zip"/„recipient" enthalten zwar „ip", werden aber
// NICHT gesperrt, weil nur ganze Token verglichen werden.
function isSensitiveKey(key) {
  const raw = String(key).toLowerCase();
  const tokens = raw.split(/[^a-z0-9]+/).filter(Boolean);
  if (tokens.some((t) => SENSITIVE_TOKENS.has(t))) return true;
  const joined = tokens.join("");
  if (/(ipaddress|iphash|useragent|emailaddress|passwordhash|tokenhash|apikey)/.test(joined)) return true;
  if (raw.includes("mail")) return true; // email, e_mail, mail_address, …
  return false;
}

const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

function safeValue(v) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "boolean") return v ? "ja" : "nein";
  if (typeof v === "number") return String(v);
  if (typeof v === "string") {
    let s = v.trim();
    if (EMAIL_RE.test(s)) return "[ausgeblendet]"; // Wert-Ebene: E-Mails nie zeigen
    if (s.length > 120) s = `${s.slice(0, 120)}…`;
    return s || "—";
  }
  if (Array.isArray(v)) return `[${v.length} Einträge]`;
  if (typeof v === "object") return "{…}"; // nicht rekursiv ausrollen
  return "—";
}

function sanitizeMetadata(meta) {
  if (!meta || typeof meta !== "object") return [];
  const out = [];
  for (const [k, v] of Object.entries(meta)) {
    if (isSensitiveKey(k)) continue; // sensible Felder komplett entfernen
    out.push([k, safeValue(v)]);
    if (out.length >= 12) break; // Deckel gegen riesige Flächen
  }
  return out;
}

// Aktive Filter → für die Anzeige „N aktiv" zählen.
const countActive = (f) => Object.values(f).filter((v) => String(v).trim() !== "").length;

// Betroffene eines Eintrags: Konto, Sendung, Rechnung — untereinander.
function Targets({ row }) {
  const liste = auditTargets(row);
  if (liste.length === 0) return <span className="adm-muted">—</span>;
  return (
    <span className="adm-party-stack">
      {liste.map((p, i) => <Party key={`${p.name ?? "k"}-${p.id ?? i}`} party={p} />)}
    </span>
  );
}

function Party({ party }) {
  if (!party || (party.id == null && !party.name)) return <span className="adm-muted">—</span>;
  return (
    <span className="adm-party">
      {party.name ? <span className="adm-party-name">{party.name}</span> : null}
      {party.id != null ? <span className="adm-party-id">#{party.id}</span> : null}
      {party.type ? <span className="adm-party-type">{party.type}</span> : null}
    </span>
  );
}

/* Paket F (2026-10-23): Vorbelegung aus der Adresse, damit das Kundendetail direkt auf den Verlauf
   EINES Kontos und EINER Aktion verlinken kann (z. B. „Buchungsrahmen geändert"). Übernommen werden
   ausschließlich die Aktion aus der bekannten Liste und eine Zielkonto-ID aus Ziffern — alles andere
   bleibt leer; die Filter bleiben danach frei bedienbar. */
function filtersFromSearch(params) {
  const f = { ...EMPTY_FILTERS };
  const action = params ? params.get("action") : null;
  if (action && Object.prototype.hasOwnProperty.call(ACTION_LABELS, action)) f.action = action;
  const target = params ? params.get("target_user_id") : null;
  if (target && /^\d{1,10}$/.test(target)) f.target_user_id = target;
  return f;
}

export default function AuditLogPage() {
  const [searchParams] = useSearchParams();
  const [draft, setDraft] = useState(() => filtersFromSearch(searchParams));
  const [applied, setApplied] = useState(() => filtersFromSearch(searchParams));
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hasMore, setHasMore] = useState(false);
  const [expanded, setExpanded] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const r = await listAuditLogs({ ...applied, page, pageSize: PAGE_SIZE });
      if (!r.ok) {
        // 401/403 → zentraler Logout/Redirect via apiFetch; hier nichts anzeigen.
        if (r.status !== 401 && r.status !== 403) {
          setError(ERROR_MESSAGES[r.status] || GENERIC_ERROR);
        }
        setRows([]);
        setHasMore(false);
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      const list = selectRows(d);
      setRows(list);
      setHasMore(selectListHasMore(d, list.length, page, PAGE_SIZE, selectListTotal(d)));
    } catch {
      setError(GENERIC_ERROR);
      setRows([]);
      setHasMore(false);
    } finally {
      setLoading(false);
    }
  }, [applied, page]);

  useEffect(() => { load(); }, [load]);

  const setField = (k, v) => setDraft((p) => ({ ...p, [k]: v }));
  const applyFilters = () => { setExpanded(null); setPage(1); setApplied(draft); };
  const resetFilters = () => { setExpanded(null); setPage(1); setDraft(EMPTY_FILTERS); setApplied(EMPTY_FILTERS); };
  const goPrev = () => { if (page > 1) { setExpanded(null); setPage((p) => p - 1); } };
  const goNext = () => { if (hasMore) { setExpanded(null); setPage((p) => p + 1); } };
  const toggleExpand = (key) => setExpanded((cur) => (cur === key ? null : key));

  const activeCount = countActive(applied);
  const showPagination = !error && (rows.length > 0 || page > 1);

  return (
    <div className="adm-page">
      <PageHeader
        variant="admin"
        title={<>Protokoll</>}
        subtitle={<>Alle protokollierten Adminvorgänge – nur zum Nachsehen.</>}
        actions={(
          <AdminAktualisieren onClick={load} disabled={loading} />
        )}
      />

      <form className="adm-filters" onSubmit={(e) => { e.preventDefault(); applyFilters(); }}>
        <div className="adm-filter-field">
          <label htmlFor="f-action">Aktion</label>
          <select id="f-action" value={draft.action} onChange={(e) => setField("action", e.target.value)}>
            <option value="">Alle</option>
            {ACTION_OPTIONS.map((a) => <option key={a} value={a}>{ACTION_LABELS[a]}</option>)}
          </select>
        </div>
        <div className="adm-filter-field">
          <label htmlFor="f-result">Ergebnis</label>
          <select id="f-result" value={draft.result} onChange={(e) => setField("result", e.target.value)}>
            <option value="">Alle</option>
            {RESULT_OPTIONS.map((res) => <option key={res} value={res}>{RESULT_META[res][1]}</option>)}
          </select>
        </div>
        <div className="adm-filter-field">
          <label htmlFor="f-actor">{AUDIT_LABELS.actorFilter}</label>
          <input
            id="f-actor" type="text" inputMode="numeric" placeholder="z. B. 42"
            value={draft.actor_user_id} onChange={(e) => setField("actor_user_id", e.target.value)}
          />
        </div>
        <div className="adm-filter-field">
          <label htmlFor="f-target">{AUDIT_LABELS.targetFilter}</label>
          <input
            id="f-target" type="text" inputMode="numeric" placeholder="z. B. 128"
            value={draft.target_user_id} onChange={(e) => setField("target_user_id", e.target.value)}
          />
        </div>
        <DateField id="f-from" label="Von" value={draft.from} onChange={(v) => setField("from", v)} />
        <DateField id="f-to" label="Bis" value={draft.to} onChange={(v) => setField("to", v)} />
        <div className="adm-filter-actions">
          <button type="submit" className="btn btn-primary btn-sm">
            Anwenden
          </button>
          <button type="button" className="btn btn-outline btn-sm" onClick={resetFilters} disabled={loading && activeCount === 0}>
            Zurücksetzen
          </button>
        </div>
      </form>

      {loading ? (
        <div className="table-card">
          <ListSkeleton rows={6} label="Protokoll wird geladen …" />
        </div>
      ) : error ? (
        <div className="ce-card">
          <ErrorState
            title={error}
            action={(
              <button type="button" className="btn btn-outline btn-sm" onClick={load}>
                Erneut versuchen
              </button>
            )}
          />
        </div>
      ) : rows.length === 0 ? (
        <div className="ce-card">
          <EmptyState
            title={activeCount > 0 ? "Keine Treffer für diese Filter" : "Noch keine Einträge im Protokoll"}
            text={activeCount > 0
              ? "Passen Sie die Filter an oder setzen Sie sie zurück."
              : "Sobald Administrationsvorgänge stattfinden, erscheinen sie hier."}
            action={activeCount > 0 ? (
              <button type="button" className="btn btn-outline btn-sm" onClick={resetFilters}>
                Filter zurücksetzen
              </button>
            ) : null}
          />
        </div>
      ) : (
        <>
          <div className="table-card adm-audit-table">
            <div className="table-scroll">
              <table>
                <caption className="sr-only">Protokollierte Administrationsvorgänge</caption>
                <thead>
                  <tr>
                    <th scope="col">Zeit</th>
                    <th scope="col">{AUDIT_LABELS.actor}</th>
                    <th scope="col">Aktion</th>
                    <th scope="col">{AUDIT_LABELS.target}</th>
                    <th scope="col">Ergebnis</th>
                    <th scope="col" className="adm-col-action">{AUDIT_LABELS.details}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, i) => {
                    const key = rowKey(row, i);
                    const action = actionOf(row);
                    const result = resultOf(row);
                    const meta = sanitizeMetadata(metadataOf(row));
                    const knownAction = ACTION_LABELS[action];
                    const [resCls, resLabel] = RESULT_META[result] || statusFallback(result);
                    const isOpen = expanded === key;
                    return (
                      <React.Fragment key={key}>
                        <tr>
                          <td className="adm-td-time">{fmtTime(timeOf(row))}</td>
                          <td><Party party={partyOf(row, "actor")} /></td>
                          <td>
                            {/* Admin-Vereinfachung (2026-11-10): der technische Aktionsname nur noch als Tooltip,
                                nicht mehr als zweite Zeile unter der verständlichen Bezeichnung. */}
                            <span className="adm-action" title={knownAction ? action : undefined}>{knownAction || action || "—"}</span>
                          </td>
                          <td><Targets row={row} /></td>
                          <td><span className={`badge ${resCls}`}>{resLabel}</span></td>
                          <td className="adm-col-action">
                            {meta.length > 0 ? (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => toggleExpand(key)}
                                aria-expanded={isOpen}
                              >
                                {isOpen ? "Ausblenden" : "Details"}
                              </button>
                            ) : (
                              <span className="adm-muted">—</span>
                            )}
                          </td>
                        </tr>
                        {isOpen && meta.length > 0 && (
                          <tr className="adm-meta-row">
                            <td colSpan={6}>
                              <dl className="adm-meta-list">
                                {meta.map(([k, v]) => (
                                  <div className="adm-meta-item" key={k}>
                                    <dt>{k}</dt>
                                    <dd>{v}</dd>
                                  </div>
                                ))}
                              </dl>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobil: dieselben Angaben als Karten statt als gequetschte
              Sechs-Spalten-Tabelle. Metadaten öffnen dort direkt in der Karte. */}
          <ul className="adm-audit-cards">
            {rows.map((row, i) => {
              const key = rowKey(row, i);
              const action = actionOf(row);
              const result = resultOf(row);
              const meta = sanitizeMetadata(metadataOf(row));
              const knownAction = ACTION_LABELS[action];
              const [resCls, resLabel] = RESULT_META[result] || statusFallback(result);
              const isOpen = expanded === key;
              return (
                <li className="adm-scard" key={`card-${key}`}>
                  <div className="adm-scard-head">
                    <span className="adm-action">{knownAction || action || "—"}</span>
                    <span className={`badge ${resCls}`}>{resLabel}</span>
                  </div>
                  <dl className="adm-scard-kv">
                    <div><dt>Zeit</dt><dd className="adm-td-time">{fmtTime(timeOf(row))}</dd></div>
                    <div><dt>{AUDIT_LABELS.actor}</dt><dd><Party party={partyOf(row, "actor")} /></dd></div>
                    <div><dt>{AUDIT_LABELS.target}</dt><dd><Targets row={row} /></dd></div>
                  </dl>
                  {meta.length > 0 && (
                    <>
                      <div className="adm-scard-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => toggleExpand(key)}
                          aria-expanded={isOpen}
                        >
                          {isOpen ? "Details ausblenden" : "Details anzeigen"}
                        </button>
                      </div>
                      {isOpen && (
                        <dl className="adm-meta-list adm-meta-list-card">
                          {meta.map(([k, v]) => (
                            <div className="adm-meta-item" key={k}>
                              <dt>{k}</dt>
                              <dd>{v}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      {showPagination && (
        <div className="adm-pagination">
          <button type="button" className="btn btn-outline btn-sm" onClick={goPrev} disabled={loading || page <= 1}>
            Zurück
          </button>
          <span className="adm-page-ind">Seite {page}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={goNext} disabled={loading || !hasMore}>
            Weiter
          </button>
        </div>
      )}
    </div>
  );
}
