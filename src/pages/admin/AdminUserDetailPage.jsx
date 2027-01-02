import React, { useCallback, useEffect, useRef, useState } from "react";
import { useDialog } from "../../hooks/useDialog";
import { useLocation, useParams, useNavigate } from "react-router-dom";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminBackLink } from "../../components/admin/AdminBackLink";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { AdminFacts } from "../../components/admin/AdminFacts";
import { AdminDisclosureCard } from "../../components/admin/AdminDisclosureCard";
import { billingModeFact, creditFact, markupFact, openAmountFact } from "../../utils/adminFactsView.mjs";
import {
  getAdminUser,
  anonymizeAdminUser,
  deleteAdminUser,
  getAdminCustomerPriceMarkup,
  updateAdminCustomerPriceMarkup,
  setAdminUserStatus,
} from "../../api/adminApi";
import { money } from "../../utils/formatters";
import { formatInvoiceAmount } from "../../utils/invoiceView.mjs";
// Phase 1 (Canonical v2.117): Versandvolumen (Angabe des Kunden) — nur lesend, Texte aus derselben Quelle wie das Profil.
import { SHIPMENT_VOLUME_TEXT, shipmentVolumeLabel } from "../../utils/shipmentVolume.mjs";
import { userStatusMeta, userRoleMeta } from "../../utils/adminUsers";
import { b2bCompletenessHint, missingB2BAccountFields, isAnonymizedAccount } from "../../utils/b2bAccount.mjs";
import {
  ANON_ERRORS,
  DELETE_ERRORS,
  ERROR_MESSAGES,
  GENERIC_ERROR,
  MARKUP_LOAD_ERRORS,
  OVERDUE_NOTE,
  PAYMENT_TERM_TEXT,
  accountStatusCopy,
  activityMetrics,
  customerNumberFromDetail,
  deleteEligibility,
  isSelfAccount,
  selectSummary,
  selectUser,
  BLOCK_DIALOG,
  SELF_ACTION_REASON,
  SALES_PARTNER_MANAGED_TEXT,
  SUCCESS_MESSAGES,
  anonymizeWasNoOp,
  anonymizeConflictText,
  isSalesPartnerManaged,
  statusChangeWasNoOp,
  statusSuccessMessage,
} from "../../utils/adminCustomerView.mjs";
import { useAuth } from "../../context/AuthContext";
import { CustomerMarkupSection } from "../../components/admin/CustomerMarkupSection";
import { CustomerTariffMarkupSection } from "../../components/admin/CustomerTariffMarkupSection";
import { CustomerApprovalCard } from "../../components/admin/CustomerApprovalCard";
// Admin-Anmeldung (Canonical v2.130): Adminkonten haben statt der Kundenfreischaltung die Karte „Adminzugang“.
import { AdminZugangKarte } from "../../components/admin/AdminZugangKarte";
import { CustomerSupportSection } from "../../components/admin/CustomerSupportSection";
import { SalesPartnerAttributionSection } from "../../components/admin/SalesPartnerAttributionSection";
import { CustomerBusinessEvidenceSection } from "../../components/admin/CustomerBusinessEvidenceSection";
import { AgreementEvidenceSection } from "../../components/admin/AgreementEvidenceSection";
import { RetentionSection } from "../../components/admin/RetentionSection";
import { BillingModeSection } from "../../components/admin/BillingModeSection";
import { BillingModeRequestsPanel } from "../../components/admin/BillingModeRequestsPanel";
import { AccountManagerSection } from "../../components/admin/AccountManagerSection";
// Paket F: der Buchungsrahmen — Werte aus `credit` der Detailantwort, Änderung per PUT mit Bestätigung.
import { CreditLimitSection } from "../../components/admin/CreditLimitSection";
import { OwnPickupSection } from "../../components/admin/OwnPickupSection";
import { selectCredit, CREDIT_ADMIN_TEXT } from "../../utils/creditLimitView.mjs";
import { PreliveTestBadge } from "../../components/admin/PreliveTestBadge";
import { setAdminUserBillingMode, setAdminUserCreditLimit } from "../../api/adminApi";
import { billingMode as readBillingMode } from "../../utils/billingModeView.mjs";
import { ActivationEmailCard } from "../../components/admin/ActivationEmailCard";
import {
  APPROVAL_ERRORS,
  MARKUP_SAVE_ERRORS,
  MARKUP_TEXTS,
  approvalError,
  approvalGate,
  isMarkupConfirmed,
  legacyApprovedNotice,
  markupSaveError,
  markupSuccessMessage,
  selectPriceMarkup,
} from "../../utils/customerMarkup.mjs";

const firstDefined = (...vals) => vals.find((v) => v !== undefined && v !== null && v !== "");

// Fehlertexte und das defensive Entpacken der Detailantwort (selectUser/
// selectSummary) stehen seit der Modularisierung in utils/adminCustomerView.mjs —
// dort liegen bereits alle übrigen Texte und die Hüllen-Lesung der Kundennummer.

// ── Feld-Getter: NUR erlaubte Felder. password/password_hash/token/secret/
// reset_token werden NIE gelesen — kein Object.keys, kein Spread des Objekts.
const idOf = (u) => firstDefined(u.id, u.user_id, u.uuid);
const nameOf = (u) => firstDefined(u.name, u.full_name, u.contact_name);
const emailOf = (u) => firstDefined(u.email, u.e_mail);
const companyOf = (u) => firstDefined(u.company_name, u.company, u.firma);
const statusOf = (u) => firstDefined(u.status, u.state);
const roleOf = (u) => firstDefined(u.role);
const vatOf = (u) => firstDefined(u.vat_id, u.vatId, u.ust_id);
const streetOf = (u) => firstDefined(u.street, u.strasse);
const zipOf = (u) => firstDefined(u.zip, u.postal_code, u.plz);
const cityOf = (u) => firstDefined(u.city, u.stadt, u.ort);
const countryOf = (u) => firstDefined(u.country, u.country_code, u.land);
const paymentTermOf = (u) => firstDefined(u.payment_term, u.paymentTerm);
const createdOf = (u) => firstDefined(u.created_at, u.createdAt, u.created);
const anonymizedAtOf = (u) => firstDefined(u.anonymized_at, u.anonymizedAt);
const anonymizedByOf = (u) => firstDefined(u.anonymized_by, u.anonymizedBy);
const pwChangedAtOf = (u) => firstDefined(u.password_changed_at, u.passwordChangedAt);

const num = (v) => (v != null && v !== "" && Number.isFinite(Number(v)) ? String(Number(v)) : "—");

// Fehlendes B2B-Pflichtfeld sichtbar benennen statt nur „—" anzuzeigen.
// Rückgabe: JSX-Hinweis, oder null wenn das Feld gepflegt ist.
function missingField(user, field) {
  const hit = missingB2BAccountFields(user).find((f) => f.field === field);
  if (!hit || isAnonymizedAccount(user)) return null;
  return <span className="adm-b2b-missing">{hit.missingText}</span>;
}
const moneyOrDash = (v) => (v != null && v !== "" && Number.isFinite(Number(v)) ? money(v) : "—");
const dash = (v) => (v != null && String(v).trim() !== "" ? String(v) : "—");

function fmtDate(v) {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}
function fmtDateTime(v) {
  if (!v) return "—";
  const d = new Date(v);
  // Ohne Sekunden — dieselbe Regel wie dtDE() im Kundenportal (Paket C). Der
  // Zeitpunkt bleibt identisch, nur die Darstellung ist ruhiger. Der
  // Rohwert-Fallback für unparsbare Werte bleibt unverändert.
  return Number.isNaN(d.getTime())
    ? String(v)
    : d.toLocaleString("de-DE", { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

function KV({ items }) {
  return (
    <dl className="adm-kv">
      {items.map(([k, v]) => (
        <div className="adm-kv-item" key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// `text` kennzeichnet Textwerte (z. B. „7 Kalendertage") — sie werden etwas
// kleiner gesetzt und brechen an Wortgrenzen statt mitten im Wort.
function Stat({ label, value, text = false }) {
  return (
    <div className="adm-stat">
      <div className="adm-stat-label">{label}</div>
      <div className={`adm-stat-value${text ? " adm-stat-value-text" : ""}`}>{value}</div>
    </div>
  );
}

export default function AdminUserDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user: authUser } = useAuth();
  const currentAdminId = authUser?.id ?? null;
  const [user, setUser] = useState(null);
  const [summary, setSummary] = useState({});
  // Rohe Detailantwort — ausschließlich, um die Kundennummer auch dann zu finden,
  // wenn der Endpunkt sie neben `user` in der Hülle führt (siehe
  // customerNumberFromDetail). Es wird nichts anderes daraus gerendert.
  const [detailPayload, setDetailPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [anonOpen, setAnonOpen] = useState(false);   // Type-to-confirm-Modal
  const [anonInput, setAnonInput] = useState("");    // getippter Bestätigungstext
  const [anonBusy, setAnonBusy] = useState(false);   // Anonymisierung läuft
  const [anonMsg, setAnonMsg] = useState(null);      // { type, text }
  const [delOpen, setDelOpen] = useState(false);     // Type-to-confirm-Modal (Löschen)

  const [delInput, setDelInput] = useState("");      // getippter Bestätigungstext
  const [delBusy, setDelBusy] = useState(false);     // Löschung läuft
  const [delMsg, setDelMsg] = useState(null);        // { type, text }
  // Fokusfalle, Fokusrückgabe und Escape der beiden Type-to-confirm-Modale
  // kommen seit Paket A, Phase 3 aus dem gemeinsamen Hook. Die Aufrufe stehen
  // bewusst HIER, vor den frühen Returns für Lade- und Nichtgefunden-Zustand:
  // Hooks müssen bei jedem Render in derselben Reihenfolge laufen.
  const anonDialogRef = useDialog({ open: anonOpen, onClose: () => { if (!anonBusy) { setAnonOpen(false); setAnonInput(""); } }, closeOnEscape: !anonBusy });
  const delDialogRef = useDialog({ open: delOpen, onClose: () => { if (!delBusy) { setDelOpen(false); setDelInput(""); } }, closeOnEscape: !delBusy });

  // ── Individueller Kundenaufschlag ─────────────────────────────────────────
  const [pricing, setPricing] = useState(null);          // normalisierte GET-Daten
  const [pricingLoading, setPricingLoading] = useState(true);
  const [pricingError, setPricingError] = useState("");  // Ladefehler (GET)
  const [saveBusy, setSaveBusy] = useState(false);       // PUT läuft
  const [saveError, setSaveError] = useState(null);      // { field, text }
  const [saveSuccess, setSaveSuccess] = useState("");
  // ── Freischaltung (bestehender Statusendpunkt) ────────────────────────────
  const [approveOpen, setApproveOpen] = useState(false);
  const [approveBusy, setApproveBusy] = useState(false);
  const [approveMsg, setApproveMsg] = useState(null);    // { type, text }
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockBusy, setBlockBusy] = useState(false);

  // Abrechnungsart. Eigener Zustand — die beiden
  // sind fachlich unabhängig und dürfen sich weder Fehler- noch Erfolgsmeldung teilen.
  const [bmBusy, setBmBusy] = useState(false);
  const [bmError, setBmError] = useState("");
  const [bmSuccess, setBmSuccess] = useState("");
  const changeBillingMode = async (next) => {
    // Ein Umstellen auf den bereits gesetzten Wert wäre serverseitig ein erlaubtes
    // No-Op — es erzeugte aber nur einen Auditeintrag und eine Erfolgsmeldung, die
    // nichts meldet.
    if (bmBusy || !user || next === readBillingMode(user)) return;
    setBmBusy(true); setBmError(""); setBmSuccess("");
    try {
      const r = await setAdminUserBillingMode(user.id, next);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setBmError(d?.error || "Die Abrechnungsart konnte nicht geändert werden."); setBmBusy(false); return; }
      // Serverwahrheit übernehmen, nicht der lokal gewählte Wert.
      setUser((prev) => (prev ? { ...prev, billing_mode: d.billingMode } : prev));
      setBmSuccess("Abrechnungsart geändert.");
    } catch {
      // Netzfehler: nie den technischen Rohtext („Failed to fetch") zeigen.
      setBmError("Die Abrechnungsart konnte nicht geändert werden. Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.");
    }
    setBmBusy(false);
  };

  // Paket F: Buchungsrahmen. Eigener Zustand wie bei der Abrechnungsart; der Wert kommt aus `credit`
  // der Detailantwort und wird nach dem PUT aus der SERVERantwort übernommen (nie der getippte Wert).
  const [clBusy, setClBusy] = useState(false);
  const [clError, setClError] = useState("");
  const [clSuccess, setClSuccess] = useState("");
  const saveCreditLimit = async (value) => {
    if (clBusy || !user) return;
    setClBusy(true); setClError(""); setClSuccess("");
    try {
      const r = await setAdminUserCreditLimit(user.id, value);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setClError(d?.error || CREDIT_ADMIN_TEXT.failed); setClBusy(false); return; }
      const neu = selectCredit(d);
      setDetailPayload((prev) => (prev && neu ? { ...prev, credit: neu } : prev));
      // Der gespeicherte Rahmen aus der Serverantwort (selectCredit), nie der getippte Wert.
      setClSuccess(CREDIT_ADMIN_TEXT.saved(neu ? neu.limit : value));
    } catch {
      setClError(CREDIT_ADMIN_TEXT.failed);
    }
    setClBusy(false);
  };

  // Mailstand der Aktivierung: nur dieses eine Feld der Detailantwort, damit offene Eingaben der Seite stehen bleiben.
  const setzeMailstand = (activationEmail) => setDetailPayload((prev) => (prev ? { ...prev, activationEmail } : prev));
  const ladeMailstand = async () => {
    try {
      const r = await getAdminUser(id);
      const d = r.ok ? await r.json() : null;
      if (!d || !Object.hasOwn(d, "activationEmail")) return false;
      setzeMailstand(d.activationEmail);
      return true;
    } catch { return false; }
  };

  const markupInputRef = useRef(null);
  const markupSectionRef = useRef(null);
  // Verhindert eine zweite Übermittlung, bevor React den Busy-State gerendert hat
  // (Doppelklick, Enter+Klick): der Guard greift synchron.
  const saveInFlight = useRef(false);
  const approveInFlight = useRef(false);
  const blockInFlight = useRef(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotFound(false);
    try {
      const r = await getAdminUser(id);
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) return; // zentraler Redirect
        if (r.status === 404) { setNotFound(true); setUser(null); return; }
        setError(ERROR_MESSAGES[r.status] || GENERIC_ERROR);
        setUser(null);
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      setDetailPayload(d);
      setUser(selectUser(d));
      setSummary(selectSummary(d));
    } catch {
      setError(GENERIC_ERROR);
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // Aufschlag laden. Eigener Request-Pfad, eigener Ladezustand: solange er läuft,
  // gilt der Bestätigungsstatus als unbekannt — die Freischaltung erscheint in
  // dieser Zeit bewusst NICHT als möglich (siehe approvalGate).
  const loadPricing = useCallback(async (signal) => {
    setPricingLoading(true);
    setPricingError("");
    try {
      const r = await getAdminCustomerPriceMarkup(id, { signal });
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) return; // zentraler Redirect
        setPricing(null);
        setPricingError(MARKUP_LOAD_ERRORS[r.status] || MARKUP_LOAD_ERRORS.default);
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      const next = selectPriceMarkup(d);
      if (!next) {
        setPricing(null);
        setPricingError(MARKUP_LOAD_ERRORS.default);
        return;
      }
      setPricing(next);
    } catch (e) {
      if (e && e.name === "AbortError") return; // Seitenwechsel — kein Fehlerzustand
      setPricing(null);
      setPricingError(MARKUP_LOAD_ERRORS.default);
    } finally {
      if (!signal || !signal.aborted) setPricingLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
    loadPricing(ctrl?.signal);
    return () => ctrl?.abort();
  }, [loadPricing]);

  // Beim Wechsel auf einen anderen Kunden Modal/Meldung zurücksetzen (nicht bei
  // manuellem Reload nach Erfolg — dort bleibt der Erfolgshinweis sichtbar).
  useEffect(() => {
    setAnonOpen(false); setAnonInput(""); setAnonMsg(null);
    setDelOpen(false); setDelInput(""); setDelMsg(null);
    setPricing(null); setSaveError(null); setSaveSuccess("");
    setApproveOpen(false); setApproveMsg(null);
    setBlockOpen(false);
  }, [id]);

  // Sprung in die Aufschlagssektion — genutzt vom CTA „Aufschlag festlegen" und
  // vom Freischaltungsdialog der Kundenliste (Router-State, KEIN Query-Parameter:
  // es landen keine Pricing-Daten in der URL).
  const focusMarkup = useCallback(() => {
    markupSectionRef.current?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    markupInputRef.current?.focus?.();
  }, []);

  useEffect(() => {
    if (!location.state || !location.state.focusPricing) return;
    if (loading || pricingLoading) return; // erst fokussieren, wenn das Feld auch da ist
    focusMarkup();
    navigate(location.pathname, { replace: true, state: {} });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state, loading, pricingLoading]);

  // Rückweg zur Herkunft (UX-Paket 2), sonst zur Liste.
  const back = <AdminBackLink to="/admin/users" label="Zurück zu den Kunden" />;

  if (loading) {
    return (
      <div className="adm-page">
        {back}
        <div className="table-card"><div className="loading-center"><span className="spinner spinner-dark" /> Wird geladen…</div></div>
      </div>
    );
  }
  if (notFound) {
    return (
      <div className="adm-page">
        {back}
        <div className="table-card"><div className="empty"><div className="empty-title">Kunde nicht gefunden</div></div></div>
      </div>
    );
  }
  if (error || !user) {
    return (
      <div className="adm-page">
        {back}
        <div className="alert alert-error">{error || GENERIC_ERROR}</div>
      </div>
    );
  }

  const u = user;
  const [statusCls, statusLabel] = userStatusMeta(statusOf(u));
  const [roleCls, roleLabel] = userRoleMeta(roleOf(u));
  const anonAt = anonymizedAtOf(u);

  const isAnonymized = statusOf(u) === "anonymized" || !!anonAt;
  // Bewertet ausschließlich die ohnehin gelieferten Felder company_name/name.
  // Anonymisierte Konten sind ausgenommen (Tombstone ist kein Datenpflegefall).
  const b2bHint = b2bCompletenessHint(u);
  // Minimale Ziel-Identität im Modal — maximal ID/Firma/Name, KEINE Adresse.
  const targetLabel = `#${dash(idOf(u))} · ${companyOf(u) || nameOf(u) || "Kunde"}`;
  const confirmed = anonInput.trim() === "ANONYMIZE_USER";

  const openAnon = () => { setAnonMsg(null); setAnonInput(""); setAnonOpen(true); };
  const closeAnon = () => { if (!anonBusy) { setAnonOpen(false); setAnonInput(""); } };
  const confirmAnon = async () => {
    const confirmation = anonInput.trim();
    if (confirmation !== "ANONYMIZE_USER") return; // ohne exakte Eingabe kein Request
    setAnonBusy(true);
    setAnonMsg(null);
    try {
      const r = await anonymizeAdminUser(id, confirmation);
      if (!r.ok) {
        // 401/403 → zentraler Logout/Redirect via apiFetch; hier nichts anzeigen.
        if (r.status !== 401 && r.status !== 403) {
          let body = null;
          try { body = await r.json(); } catch { body = null; }
          const konflikt = anonymizeConflictText(r.status, body);
          setAnonMsg(isSalesPartnerManaged(r.status, body)
            ? { type: "info", text: SALES_PARTNER_MANAGED_TEXT }
            : konflikt
              ? { type: "info", text: konflikt }
              : { type: "error", text: ANON_ERRORS[r.status] || ANON_ERRORS.default });
        }
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      const noOp = anonymizeWasNoOp(d);
      setAnonMsg({ type: "success", text: noOp ? "Das Konto war bereits anonymisiert." : "Das Konto wurde anonymisiert." });
      load(); // Detail neu laden — Backend-Realität, kein lokales Raten
    } catch {
      setAnonMsg({ type: "error", text: ANON_ERRORS.default });
    } finally {
      setAnonBusy(false);
      setAnonOpen(false);
      setAnonInput("");
    }
  };

  const delConfirmed = delInput.trim() === "DELETE_USER";

  const openDel = () => { setDelMsg(null); setDelInput(""); setDelOpen(true); };
  const closeDel = () => { if (!delBusy) { setDelOpen(false); setDelInput(""); } };

  const confirmDelete = async () => {
    if (delInput.trim() !== "DELETE_USER") return; // ohne exakte Eingabe kein Request
    setDelBusy(true);
    setDelMsg(null);
    try {
      const r = await deleteAdminUser(id);
      if (r.ok) {
        // Erfolg: Der Kunde existiert nicht mehr — zurück zur Liste, Erfolgshinweis
        // dort als Flash. Kein Nachladen dieser (nun toten) Detailseite.
        navigate("/admin/users", { replace: true, state: { flash: "Kunde wurde gelöscht." } });
        return;
      }
      // 401/403 → zentraler Logout/Redirect via apiFetch; hier nichts anzeigen.
      if (r.status === 401 || r.status === 403) return;
      let body = null;
      try { body = await r.json(); } catch { body = null; }
      // Paritätsaudit B13: ein Vertriebspartnerkonto ist kein Fall für die Anonymisierung.
      if (isSalesPartnerManaged(r.status, body)) {
        setDelMsg({ type: "info", text: SALES_PARTNER_MANAGED_TEXT });
        return;
      }
      // 409 ist der erwartete Delete-Guard (Hinweis auf Anonymisierung), kein Fehler.
      setDelMsg({
        type: r.status === 409 ? "info" : "error",
        text: DELETE_ERRORS[r.status] || DELETE_ERRORS.default,
      });
    } catch {
      setDelMsg({ type: "error", text: DELETE_ERRORS.default });
    } finally {
      // Modal in jedem Fall schließen: Bei 409 würde ein erneuter Versuch dieselbe
      // Guard-Antwort liefern — der Hinweis (Anonymisierung) steht sichtbar auf der
      // Detailseite, der Anonymisieren-Button ist direkt daneben.
      setDelBusy(false);
      setDelOpen(false);
      setDelInput("");
    }
  };

  // Kundennummer: identische Feldlesung wie in der Liste, zusätzlich tolerant
  // gegenüber der Hülle des Detailendpunkts. Nie aus der internen ID abgeleitet.
  const customerNumber = customerNumberFromDetail(detailPayload, u);
  const statusCopy = accountStatusCopy(statusOf(u));
  const metrics = activityMetrics(summary);
  const deleteGate = deleteEligibility(summary);
  const selfAccount = isSelfAccount(u, currentAdminId);
  // Adminkonto: keine Kundenfreischaltung, keine Gefahrenzone — Zugang nur freischalten oder sperren (AdminZugangKarte).
  const adminKonto = roleOf(u) === "admin";

  // Fachliches Freischaltungs-Gate: verbindet den Kundenstatus mit dem
  // Bestätigungsstatus des Aufschlags. Reine Bedienbarkeit — das serverseitige
  // Gate bleibt die verbindliche Instanz.
  const gate = approvalGate({
    currentStatus: statusOf(u),
    targetStatus: "approved",
    pricing,
    loading: pricingLoading,
    error: !!pricingError,
  });
  const legacyNotice = legacyApprovedNotice({
    currentStatus: statusOf(u),
    pricing,
    loading: pricingLoading,
    error: !!pricingError,
  });
  const markupNotice = legacyNotice.show
    ? { headline: legacyNotice.headline, text: legacyNotice.text }
    : { headline: "", text: MARKUP_TEXTS.confirmRequired };

  // ── Aufschlag bestätigen / aktualisieren ──────────────────────────────────
  // Ein PUT mit ausschließlich { priceMarkupPercent }; die Kunden-ID stammt allein
  // aus der Adminroute (useParams), nie aus einer Eingabe. Die Bestätigung des
  // Aufschlags und die Freischaltung bleiben zwei getrennte Requests.
  // expressRaw ist der ROHE String des optionalen Expressfelds: "" bedeutet
  // ausdrücklich „Standardaufschlag verwenden" (Backend erhält null), ein
  // Zahlenstring einen eigenen Expresssatz. Die Umwandlung liegt zentral in
  // buildPriceMarkupBody — hier wird nichts umgedeutet.
  const saveMarkup = async (percent, expressRaw) => {
    if (saveInFlight.current) return; // Doppelübermittlung ausgeschlossen
    saveInFlight.current = true;
    const wasConfirmed = isMarkupConfirmed(pricing);
    setSaveBusy(true);
    setSaveError(null);
    setSaveSuccess("");
    setApproveMsg(null);
    try {
      const r = await updateAdminCustomerPriceMarkup(id, percent, expressRaw);
      if (!r.ok) {
        let body = null;
        try { body = await r.json(); } catch { body = null; }
        const err = markupSaveError(r.status, body); // null bei 401/403 (zentral)
        if (err) setSaveError(err);
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      // Bestätigte Antwort übernehmen, wenn sie verwertbar ist — sonst die
      // Backend-Realität frisch nachladen. Kein Raten, kein Zwischenzustand mit
      // falscher Bestätigungsanzeige.
      const next = selectPriceMarkup(d);
      if (next && next.confirmed === true && next.priceMarkupPercent !== null) setPricing(next);
      else await loadPricing();
      setSaveSuccess(markupSuccessMessage(wasConfirmed));
    } catch {
      setSaveError({ field: false, text: MARKUP_SAVE_ERRORS.default });
    } finally {
      saveInFlight.current = false;
      setSaveBusy(false);
    }
  };


  // ── Freischaltung / Reaktivierung ─────────────────────────────────────────
  // Nutzt weiterhin den bestehenden Statusendpunkt (PATCH /admin/users/:id/status)
  // mit ausschließlich { status: "approved" }. Der Request wird nur abgesetzt,
  // wenn das Frontend nicht sicher weiß, dass die Bestätigung fehlt — das
  // serverseitige Gate bleibt trotzdem verbindlich (409 wird behandelt).
  const confirmApprove = async () => {
    if (approveInFlight.current) return;
    if (!gate.allowed) return;
    approveInFlight.current = true;
    setApproveBusy(true);
    setApproveMsg(null);
    try {
      const r = await setAdminUserStatus(id, "approved");
      if (!r.ok) {
        let body = null;
        try { body = await r.json(); } catch { body = null; }
        const err = approvalError(r.status, body); // null bei 401/403 (zentral)
        if (err) {
          setApproveMsg({ type: "error", text: err.text });
          // Parallele Änderung: Pricing-Daten frisch holen, damit die Ansicht
          // nicht veraltet weiter „freischaltbar" zeigt.
          if (err.reloadPricing) await loadPricing();
        }
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      const noOp = statusChangeWasNoOp(d);
      setApproveMsg({
        type: "success",
        text: noOp ? "Status war bereits gesetzt." : "Der Kunde wurde freigeschaltet.",
      });
      setSaveSuccess("");
      load(); // Backend-Realität neu laden (kein optimistisches Raten)
    } catch {
      setApproveMsg({ type: "error", text: APPROVAL_ERRORS.default });
    } finally {
      approveInFlight.current = false;
      setApproveBusy(false);
      setApproveOpen(false);
    }
  };

  // ── Blockieren ────────────────────────────────────────────────────────────
  // Erreichbar, aber bewusst nicht die visuelle Hauptaktion der Seite. Immer mit
  // Bestätigungsdialog, immer nur ein Request, Erfolgsmeldung erst nach Erfolg.
  const confirmBlock = async () => {
    if (blockInFlight.current) return;
    if (selfAccount) return; // eigenes Adminkonto nicht blockieren
    blockInFlight.current = true;
    setBlockBusy(true);
    setApproveMsg(null);
    try {
      const r = await setAdminUserStatus(id, "blocked");
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) return; // zentraler Redirect
        let body = null;
        try { body = await r.json(); } catch { body = null; }
        const serverText = body && typeof body.error === "string" && body.error.trim() ? body.error.trim() : "";
        setApproveMsg({
          type: "error",
          text: serverText || "Der Kunde wurde nicht blockiert. Es wurden keine Änderungen gespeichert.",
        });
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      // Paritätsaudit B9: ein bereits blockiertes Konto meldet der Server als No-op.
      setApproveMsg({ type: "success", text: statusChangeWasNoOp(d) ? SUCCESS_MESSAGES.unchanged : statusSuccessMessage("blocked") });
      load(); // Backend-Realität neu laden
    } catch {
      setApproveMsg({ type: "error", text: "Der Kunde wurde nicht blockiert. Es wurden keine Änderungen gespeichert." });
    } finally {
      blockInFlight.current = false;
      setBlockBusy(false);
      setBlockOpen(false);
    }
  };

  return (
    <div className="adm-page">
      {/* 1) Kopfbereich — derselbe Seitenkopf wie in den Adminlisten: Identität,
             Status und die statusabhängige Hauptaktion. Gefährliche Aktionen
             sind hier bewusst NICHT die Hauptaktion der Seite; Blockieren liegt
             zurückhaltend im Kontostatus-Bereich, Anonymisieren und Löschen in
             der Gefahrenzone am Seitenende. */}
      <PageHeader
        variant="admin"
        backLink={back}
        title={companyOf(u) || nameOf(u) || `Kunde #${dash(idOf(u))}`}
        subtitle={(
          <span className="adm-detail-sub">
            {nameOf(u) && <span>{nameOf(u)}</span>}
            {emailOf(u) && <span className="adm-detail-mail">{emailOf(u)}</span>}
          </span>
        )}
        meta={(
          <>
            {/* Pre-Live-Testkonto: nur aus der unveränderlichen Kennzeichnung des Servers. */}
            {u?.prelive_test === true && <PreliveTestBadge id="adm-user-test-badge" />}
            <span className={`badge ${statusCls}`}>{statusLabel}</span>
            {customerNumber
              ? <span className="adm-chip adm-mono">{customerNumber}</span>
              : <span className="adm-chip adm-chip-muted">Kundennummer nicht hinterlegt</span>}
            {/* Rolle nur bei Sonderkonten — normale Kunden tragen keine Rollenangabe. */}
            {roleOf(u) === "admin" && <span className={`badge ${roleCls}`}>{roleLabel}</span>}
            <span className="adm-chip">Registriert {fmtDate(createdOf(u))}</span>
            {anonAt && <span className="adm-chip">Anonymisiert {fmtDate(anonAt)}</span>}
          </>
        )}
        actions={!adminKonto && statusCopy.actionKind === "approve" ? (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => { setApproveMsg(null); setApproveOpen(true); }}
            disabled={approveBusy || !gate.allowed}
            aria-describedby={!gate.allowed ? "adm-approve-gate" : undefined}
          >
            {statusCopy.actionLabel}
          </button>
        ) : null}
      />

      {/* Fehlende B2B-Stammdaten: bei Alt-Konten aus der Zeit, in der Firmenname und
          Ansprechpartner optional waren. Die Freischaltung wird serverseitig blockiert,
          solange die Angaben fehlen — der Hinweis macht das vor dem Klick sichtbar. */}
      {b2bHint.show && (
        <div className="adm-b2b-warn" role="status">
          <span>
            <strong>{b2bHint.headline}</strong>
            <span className="adm-b2b-warn-text">{b2bHint.text}</span>
          </span>
        </div>
      )}

      {anonMsg && (
        <div className={`alert ${anonMsg.type === "success" ? "alert-success" : "alert-error"}`}>
          {anonMsg.text}
        </div>
      )}

      {delMsg && (
        <div className={`alert ${delMsg.type === "info" ? "alert-info" : "alert-error"}`}>
          {delMsg.text}
        </div>
      )}

      {/* Admin-Vereinfachung (2026-11-10): das Wichtigste auf einen Blick — nur Werte, die die Seite
          ohnehin geladen hat (Detailantwort, Aufschlag, Buchungsrahmen), nichts im Browser gerechnet. */}
      <AdminFacts
        id="adm-user-facts"
        items={[
          !pricingLoading && !pricingError ? markupFact(pricing) : null,
          roleOf(u) !== "admin" && roleOf(u) !== "sales_partner" ? creditFact(detailPayload) : null,
          openAmountFact(metrics),
          metrics.shipmentsTotal !== null ? { label: "Sendungen", value: num(metrics.shipmentsTotal) } : null,
          roleOf(u) !== "sales_partner" ? billingModeFact(readBillingMode(u)) : null,
        ]}
      />

      {/* Häufige Wege in einem Schritt: die Sendungen und Rechnungen genau dieses Kunden (vorgefilterte
          Listen über den bestehenden Serverfilter `user_id`). */}
      {roleOf(u) !== "sales_partner" && idOf(u) != null && (
        <div className="adm-actionbar" id="adm-user-actions">
          <AdminDetailLink className="btn btn-outline btn-sm" id="adm-user-shipments-link"
            to={`/admin/shipments?kunde=${encodeURIComponent(idOf(u))}`} state={{ kundeName: companyOf(u) || nameOf(u) || null }}>
            Sendungen ansehen
          </AdminDetailLink>
          <AdminDetailLink className="btn btn-outline btn-sm" id="adm-user-invoices-link"
            to={`/admin/invoices?kunde=${encodeURIComponent(idOf(u))}`} state={{ kundeName: companyOf(u) || nameOf(u) || null }}>
            Rechnungen ansehen
          </AdminDetailLink>
        </div>
      )}

      <div className="adm-cards">
        <h2 className="adm-group-title" id="adm-user-group-konto">Konto</h2>
        {/* Gruppe „Konto“: Status und Freischaltung zuerst, dann Stammdaten, Prüfung und Betreuung. */}
        {adminKonto ? (
          <AdminZugangKarte kontoId={id} status={statusOf(u)} eigenesKonto={selfAccount} onGeaendert={load} />
        ) : (
        <CustomerApprovalCard
          gate={gate}
          pricing={pricing}
          targetLabel={targetLabel}
          busy={approveBusy}
          message={approveMsg}
          dialogOpen={approveOpen}
          onOpenDialog={() => { setApproveMsg(null); setApproveOpen(true); }}
          onCloseDialog={() => { if (!approveBusy) setApproveOpen(false); }}
          onConfirm={confirmApprove}
          onJumpToMarkup={focusMarkup}
          blockable={statusCopy.actionKind === "block"}
          blockDisabled={selfAccount}
          blockDisabledReason={selfAccount ? SELF_ACTION_REASON : ""}
          onBlock={() => { setApproveMsg(null); setBlockOpen(true); }}
          creditLimit={selectCredit(detailPayload)?.limit ?? null}
        />
        )}

        {/* Mailstand der Aktivierung, getrennt vom Kontostand darüber. Ohne das Feld in der Antwort erscheint nichts. */}
        {!adminKonto && roleOf(u) !== "sales_partner" && (
          <ActivationEmailCard key={`aktivmail-${idOf(u)}`} userId={idOf(u)} antwort={detailPayload}
            freigeschaltet={statusOf(u) === "approved"} empfaenger={emailOf(u)}
            onStand={setzeMailstand} onNeuLaden={ladeMailstand} />
        )}

        {/* 2) Unternehmen und Kontakt */}
        <div className="adm-card">
          <div className="adm-card-head">Unternehmen und Kontakt</div>
          <div className="adm-card-body">
            <KV items={[
              ["Firmenname", missingField(u, "company_name") || dash(companyOf(u))],
              // „(Kunde)“: die Person der Kundenfirma — der ConfidaraExpress-Ansprechpartner steht in der Karte darunter.
              ["Ansprechpartner (Kunde)", missingField(u, "name") || dash(nameOf(u))],
              // Auftrag 2 / P8: Kontaktdaten des Ansprechpartners (optional, vom Kunden gepflegt) — getrennt von der
              // Login-E-Mail darunter, an die Anmeldung, Rechnungen und Systemmails gehen.
              ["Kontakt-E-Mail", dash(u.contact_email)],
              ["Kontakt-Telefon", dash(u.contact_phone)],
              ["Login-E-Mail", dash(emailOf(u))],
              ["Straße", dash(streetOf(u))],
              ["PLZ", dash(zipOf(u))],
              ["Stadt", dash(cityOf(u))],
              ["Land", dash(countryOf(u))],
              // Paket D: ein Konto ohne USt-IdNr. zeigt das Kennzeichen und die genannte Rechtsform statt „—".
              ["USt-ID", u.vat_id_absent === true
                ? `Keine USt-IdNr. (${u.legal_form_label || "Rechtsform nicht angegeben"})`
                : dash(vatOf(u))],
              // Kundennummer = fachliche Kundenkennung (CE-K-…). Die interne
              // User-ID bleibt technischer Schlüssel und steht weiter unten.
              ["Kundennummer", customerNumber || "—"],
              // Phase 1: die Selbstauskunft des Kunden mit dem Stand der letzten Änderung; ohne Angabe „Keine Angabe".
              [SHIPMENT_VOLUME_TEXT.adminLabel, shipmentVolumeLabel(u.monthly_shipment_volume)
                ? `${shipmentVolumeLabel(u.monthly_shipment_volume)}${u.monthly_shipment_volume_updated_at ? ` (Stand ${fmtDate(u.monthly_shipment_volume_updated_at)})` : ""}`
                : SHIPMENT_VOLUME_TEXT.none],
            ]} />
          </div>
        </div>

        {/* 3c) Unternehmerprüfung (Go-Live Paket C) — Erklärungen der Registrierung
             und Prüfvermerke. Selbstladend wie die Supportsektion; ein Fehler dort
             blockiert diese Seite nicht. Kein Gate: die Freischaltung oben hängt
             nicht daran. Nur für Kundenkonten. */}
        {roleOf(u) !== "admin" && roleOf(u) !== "sales_partner" && (
          <CustomerBusinessEvidenceSection userId={idOf(u)} />
        )}

        {/* Datenschutz (2027-01): bestätigte Vereinbarung zur Auftragsverarbeitung (nur lesend) und die Löschfrist des
             Kontos. Beide selbstladend und eingeklappt; nur für Kundenkonten. */}
        {roleOf(u) !== "admin" && roleOf(u) !== "sales_partner" && (
          <>
            <AgreementEvidenceSection userId={idOf(u)} />
            <RetentionSection key={`frist-${idOf(u)}-${statusOf(u)}`} userId={idOf(u)} />
          </>
        )}

        {/* 2b) ConfidaraExpress-Betreuung (v2.90) — der persönliche Ansprechpartner des Kunden. Selbstladend; lädt
             neu, wenn sich der Status ändert (die erste Freischaltung teilt automatisch zu). Nur für Kundenkonten. */}
        {roleOf(u) !== "admin" && roleOf(u) !== "sales_partner" && (
          <AccountManagerSection userId={idOf(u)} refreshKey={statusOf(u)} />
        )}

        {/* 2c) Eigene UPS-Tagesabholung (2026-12-27) — nur für Kundenkonten; selbstladend, eingeklappt. */}
        {roleOf(u) !== "admin" && roleOf(u) !== "sales_partner" && <OwnPickupSection userId={idOf(u)} />}

        <h2 className="adm-group-title" id="adm-user-group-preise">Preise</h2>
        {/* 3) Kontostatus und Konditionen — Status, Rolle, individueller
             Aufschlag und die zugehörige Statusaktion an einer Stelle. */}
        <CustomerMarkupSection
          pricing={pricing}
          loading={pricingLoading}
          loadError={pricingError}
          busy={saveBusy}
          saveError={saveError}
          notice={markupNotice}
          successText={saveSuccess}
          onSave={saveMarkup}
          onReload={() => loadPricing()}
          onApproveNow={gate.allowed ? () => { setApproveMsg(null); setApproveOpen(true); } : undefined}
          inputRef={markupInputRef}
          sectionRef={markupSectionRef}
        />

        {/* 3a) Versandpreise optimieren (Preisoptimierung 2026-11-17, erweitert die Tarifkarte von 2026-11-10):
             Sätze je Tarif und Gewichtsklasse für sieben Transglobal-Produkte und neun JUMiNGO-Preisgruppen, mit
             Empfehlung und Gewinnvorschau. Selbstladend; der Schlüssel erzwingt beim Kundenwechsel einen frischen
             Zustand (keine Vermischung von Entwürfen oder Vergleichsbasen). `pricing` meldet geänderte Kontosätze
             (die Karte liest dann gespeicherte Werte und Basis neu). Nicht für Vertriebspartner (kein Versandkonto). */}
        {roleOf(u) !== "sales_partner" && (
          <CustomerTariffMarkupSection key={`tarife-${idOf(u)}`} userId={idOf(u)} pricing={pricing}
            customerLabel={companyOf(u) || nameOf(u) || ""} />
        )}

        <h2 className="adm-group-title" id="adm-user-group-abrechnung">Abrechnung</h2>
        {/* 3d) Abrechnung — Einzel- oder Sammelrechnung. Support/Onboarding dürfen
             das umstellen; die Änderung wirkt ausschließlich für künftige Buchungen. */}
        <BillingModeSection
          mode={readBillingMode(u)}
          busy={bmBusy}
          error={bmError}
          successText={bmSuccess}
          onChange={changeBillingMode}
        >
          {/* P5: Antrag auf Sammelrechnung — prüfen, genehmigen, ablehnen. Partnerkonten stellen keinen Antrag. */}
          {roleOf(u) !== "sales_partner" && (
            <BillingModeRequestsPanel
              userId={idOf(u)}
              onModeChange={(m) => setUser((prev) => (prev ? { ...prev, billing_mode: m } : prev))}
            />
          )}
        </BillingModeSection>

        {/* 3e) Buchungsrahmen (Paket F) — Rahmen, offene Belege, reserviert, verfügbar aus
             derselben Belastungsabfrage wie das Buchungs-Gate; der Admin setzt den Rahmen mit
             Bestätigung. Nur für Kundenkonten; ohne `credit` in der Antwort (altes Backend)
             zeigt die Sektion nichts. */}
        {roleOf(u) !== "admin" && roleOf(u) !== "sales_partner" && (
          <CreditLimitSection
            credit={selectCredit(detailPayload)}
            userId={idOf(u)}
            busy={clBusy}
            error={clError}
            successText={clSuccess}
            onSave={saveCreditLimit}
          />
        )}

        {/* 4) Aktivität und Zahlung — EINE Quelle für die Debitorenwerte (früher
             doppelt in „Zahlung" und „Aggregierte Kennzahlen"). Überfällige Rechnungen
             sperren das Konto nicht; Buchungen begrenzt allein der Buchungsrahmen (3e). */}
        {/* Admin-Vereinfachung (2026-11-10): Sendungen und offener Betrag stehen schon oben „auf einen Blick“ —
            die vollständigen Zahlen hier eingeklappt; überfällige Rechnungen öffnen den Bereich. */}
        <AdminDisclosureCard
          id="adm-user-activity"
          title="Aktivität und Zahlung"
          summary={metrics.invoicesTotal !== null ? `${num(metrics.invoicesTotal)} Rechnungen · ${num(metrics.invoicesUnpaid)} offen` : null}
          attention={metrics.hasOverdue}
        >
            <div className="adm-summary">
              <Stat label="Sendungen gesamt" value={num(metrics.shipmentsTotal)} />
              <Stat label="Rechnungen gesamt" value={num(metrics.invoicesTotal)} />
              <Stat label="Offene Rechnungen" value={num(metrics.invoicesUnpaid)} />
              <Stat label="Überfällige Rechnungen" value={num(metrics.invoicesOverdue)} />
              <Stat label="Offener Betrag" value={moneyOrDash(metrics.openAmount)} />
              {metrics.openOther.map((w) => <Stat key={w.currency} label={`Offener Betrag in ${w.currency}`} value={formatInvoiceAmount(w.amount, w.currency)} />)}
              <Stat label="Zahlungsziel" value={PAYMENT_TERM_TEXT} text />
            </div>
            {metrics.hasOverdue && (
              <p className="adm-overdue-note" role="status">
                {OVERDUE_NOTE}
              </p>
            )}
        </AdminDisclosureCard>

        <h2 className="adm-group-title" id="adm-user-group-weiteres">Support und weitere Angaben</h2>
        {/* 4b) Supportanfragen dieses Kunden — read-only Übersicht der letzten
             Anfragen. Bearbeitet wird ausschließlich auf der Detailseite der
             Anfrage, damit es genau EINEN Schreibpfad gibt. Die Sektion lädt
             eigenständig und kann diese Seite bei einem Fehler nicht blockieren. */}
        <CustomerSupportSection userId={idOf(u)} />

        {/* 4c) Vertriebspartner-Zuordnung — selbstladend wie die Supportsektion;
             ein Fehler dort blockiert diese Seite nicht. Nur für Kundenkonten:
             ein Admin- oder Partnerkonto hat keine Kundenzuordnung. */}
        {roleOf(u) !== "admin" && roleOf(u) !== "sales_partner" && (
          <SalesPartnerAttributionSection userId={idOf(u)} />
        )}

        {/* 5) Technische Informationen — bewusst eingeklappt: für den Alltag
             nicht nötig, für Support und Nachweis aber verfügbar. */}
        <details className="adm-card adm-tech">
          <summary className="adm-card-head adm-tech-summary">
            Technische Informationen
            <span className="adm-tech-caret" aria-hidden="true" />
          </summary>
          <div className="adm-card-body">
            <KV items={[
              ["Interne ID", dash(idOf(u))],
              ["Rolle", <span className={`badge ${roleCls}`}>{roleLabel}</span>],
              ["Erstellt am", fmtDateTime(createdOf(u))],
              ["Passwort zuletzt geändert", fmtDateTime(pwChangedAtOf(u))],
              ["Aufschlag zuletzt bestätigt", fmtDateTime(pricing?.confirmedAt)],
              ["Aufschlag bestätigt von", dash(pricing?.confirmedBy)],
              ["Aufschlag zuletzt geändert", fmtDateTime(pricing?.updatedAt)],
              ["Anonymisiert am", fmtDateTime(anonymizedAtOf(u))],
              ["Anonymisiert von", dash(anonymizedByOf(u))],
            ]} />
          </div>
        </details>

        {/* 6) Gefahrenzone — DSGVO-Anonymisierung (irreversibel) und harte Löschung. Nicht für Adminkonten: sie werden
             nie gelöscht oder anonymisiert (der Server lehnt beides ab); ihr Zugang wird gesperrt. */}
        {!adminKonto && (
        <div className="adm-card adm-danger-zone">
          <div className="adm-card-head adm-danger-head">Gefahrenzone</div>
          <div className="adm-card-body">
            <div className="adm-danger-item">
              <div className="adm-danger-item-text">
                <div className="adm-danger-item-title">Konto anonymisieren</div>
                <p className="adm-danger-item-desc">
                  Diese Aktion entfernt personenbezogene Kontodaten dauerhaft. Sendungen und Rechnungen bleiben
                  aus Nachweis- und Abrechnungsgründen erhalten. Diese Aktion kann nicht rückgängig gemacht werden.
                </p>
                <p className="adm-support-hint" style={{ marginTop: 6 }}>Die Aktion wird protokolliert.</p>
              </div>
              <div className="adm-danger-item-action">
                <button
                  type="button"
                  className="btn btn-sm adm-danger-button"
                  onClick={openAnon}
                  disabled={isAnonymized || selfAccount}
                  aria-describedby={selfAccount ? "adm-self-note" : undefined}
                >
                  Konto anonymisieren
                </button>
              </div>
            </div>
            {isAnonymized && <p className="adm-danger-note">Dieses Konto ist bereits anonymisiert.</p>}
            {selfAccount && <p className="adm-danger-note" id="adm-self-note">{SELF_ACTION_REASON}</p>}

            {/* Harte Löschung — NUR ohne abhängige Sendungs-/Rechnungsdaten. Sind
                solche Daten bereits bekannt, wird die Aktion nicht als zulässig
                dargestellt. Der serverseitige Guard (409) bleibt maßgeblich. */}
            <div className="adm-danger-item adm-danger-item-split">
              <div className="adm-danger-item-text">
                <div className="adm-danger-item-title">Kunde löschen</div>
                <p className="adm-danger-item-desc">
                  Diese Aktion ist nur für Kunden ohne Sendungs- oder Rechnungsdaten möglich.
                  Bei bestehenden Daten muss anonymisiert werden.
                </p>
                {!deleteGate.allowed && (
                  <p className="adm-danger-note" id="adm-delete-note">{deleteGate.reason}</p>
                )}
                <p className="adm-support-hint" style={{ marginTop: 6 }}>Die Aktion wird protokolliert.</p>
              </div>
              <div className="adm-danger-item-action">
                <button
                  type="button"
                  className="btn btn-sm adm-danger-button"
                  onClick={openDel}
                  disabled={!deleteGate.allowed || selfAccount}
                  aria-describedby={!deleteGate.allowed ? "adm-delete-note" : (selfAccount ? "adm-self-note" : undefined)}
                >
                  Kunde löschen
                </button>
              </div>
            </div>
          </div>
        </div>
        )}
      </div>

      {/* Blockieren — Bestätigungsdialog, kein Statuswechsel durch einen Klick. */}
      {blockOpen && (
        <BlockConfirmDialog
          name={targetLabel}
          busy={blockBusy}
          onCancel={() => { if (!blockBusy) setBlockOpen(false); }}
          onConfirm={confirmBlock}
        />
      )}

      {/* Type-to-confirm-Modal — irreversibel, exakt „ANONYMIZE_USER" nötig. */}
      {anonOpen && (
        <div className="adm-modal-overlay" role="presentation" onClick={closeAnon}>
          <div
            ref={anonDialogRef}
            className="adm-modal adm-modal-danger"
            role="dialog"
            aria-modal="true"
            aria-labelledby="adm-anon-title"
            aria-describedby="adm-anon-desc"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="adm-anon-title" className="adm-modal-title">Konto wirklich anonymisieren?</h2>
            <p id="adm-anon-desc" className="adm-modal-text">
              Diese Aktion ist irreversibel. Der Kunde kann sich danach nicht mehr anmelden. Personenbezogene Kontodaten werden entfernt.
            </p>
            <p className="adm-modal-sub">{targetLabel}</p>
            <label className="adm-modal-label" htmlFor="adm-anon-input">Geben Sie zur Bestätigung ANONYMIZE_USER ein.</label>
            <input
              id="adm-anon-input"
              className="adm-modal-input"
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              placeholder="ANONYMIZE_USER"
              value={anonInput}
              onChange={(e) => setAnonInput(e.target.value)}
              disabled={anonBusy}
            />
            <div className="adm-modal-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={closeAnon} disabled={anonBusy}>Abbrechen</button>
              <button
                type="button"
                className="btn btn-sm adm-danger-button"
                onClick={confirmAnon}
                disabled={anonBusy || !confirmed}
              >
                {anonBusy
                  ? <><span className="spinner spinner-dark" /> Wird anonymisiert…</>
                  : <>Anonymisierung bestätigen</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Type-to-confirm-Modal (Löschen) — hart & irreversibel, exakt „DELETE_USER" nötig. */}
      {delOpen && (
        <div className="adm-modal-overlay" role="presentation" onClick={closeDel}>
          <div
            ref={delDialogRef}
            className="adm-modal adm-modal-danger"
            role="dialog"
            aria-modal="true"
            aria-labelledby="adm-del-title"
            aria-describedby="adm-del-desc"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="adm-del-title" className="adm-modal-title">Kunde wirklich löschen?</h2>
            <p id="adm-del-desc" className="adm-modal-text">
              Diese Aktion löscht den Kunden hart, sofern keine abhängigen Sendungs- oder Rechnungsdaten
              existieren. Die Aktion wird protokolliert.
            </p>
            <p className="adm-modal-sub">{targetLabel}</p>
            <label className="adm-modal-label" htmlFor="adm-del-input">Geben Sie zur Bestätigung DELETE_USER ein.</label>
            <input
              id="adm-del-input"
              className="adm-modal-input"
              type="text"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              placeholder="DELETE_USER"
              value={delInput}
              onChange={(e) => setDelInput(e.target.value)}
              disabled={delBusy}
            />
            <div className="adm-modal-actions">
              <button type="button" className="btn btn-outline btn-sm" onClick={closeDel} disabled={delBusy}>Abbrechen</button>
              <button
                type="button"
                className="btn btn-sm adm-danger-button"
                onClick={confirmDelete}
                disabled={delBusy || !delConfirmed}
              >
                {delBusy
                  ? <><span className="spinner spinner-dark" /> Wird gelöscht…</>
                  : <>Löschung bestätigen</>}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Bestätigungsdialog für das Blockieren. Fokus beim Öffnen auf „Abbrechen",
// Escape schließt (außer während des Requests), der Fokus kehrt danach zum
// auslösenden Element zurück. Der Request läuft genau einmal.
function BlockConfirmDialog({ name, busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  const openerRef = useRef(typeof document !== "undefined" ? document.activeElement : null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape" && !busy) onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      openerRef.current?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="adm-modal-overlay"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onCancel(); }}
    >
      <div
        className="adm-modal adm-modal-danger"
        role="dialog"
        aria-modal="true"
        aria-labelledby="adm-block-title"
        aria-describedby="adm-block-desc"
      >
        <h2 id="adm-block-title" className="adm-modal-title">{BLOCK_DIALOG.title}</h2>
        <p className="adm-modal-sub">{name}</p>
        <p id="adm-block-desc" className="adm-modal-text">{BLOCK_DIALOG.text}</p>
        <div className="adm-modal-actions">
          <button type="button" ref={cancelRef} className="btn btn-outline btn-sm" onClick={onCancel} disabled={busy}>
            {BLOCK_DIALOG.cancel}
          </button>
          <button
            type="button"
            className="btn btn-sm adm-btn-danger"
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy ? "true" : undefined}
          >
            {busy
              ? <><span className="spinner spinner-dark" /> Wird gespeichert…</>
              : <>{BLOCK_DIALOG.confirm}</>}
          </button>
        </div>
      </div>
    </div>
  );
}
