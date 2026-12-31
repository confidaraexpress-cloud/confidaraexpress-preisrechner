import React, { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { API, jsonH } from "../api/client";
import { LoginForm } from "../components/auth/LoginForm";
import { RegisterForm } from "../components/auth/RegisterForm";
import { ForgotPasswordForm } from "../components/auth/ForgotPasswordForm";
import { ResetPasswordForm } from "../components/auth/ResetPasswordForm";
import { COMPANY_PROFILE } from "../config/companyProfile";
import { Icon } from "../components/ui/Icon";
import { BrandLogo } from "../components/ui/BrandLogo";
import { AuthKarte } from "../components/auth/AuthKarte";
import { AUTH_TEXT } from "../utils/authSeitenText.mjs";
import { useAuth } from "../context/AuthContext";
import { partnerReturnTarget, safeReturnTarget } from "../utils/loginReturnTarget.mjs";
import { useCeBereich } from "../hooks/useCeBereich";
// Vertriebspartner landen im Partnerportal; der Empfehlungscode des
// Kundenlinks wird bei der Kundenregistrierung mitgesendet (nur Art „customer").
import { isSalesPartner, landingPathFor } from "../utils/roleLanding.mjs";
import { clearReferral, referralCandidatesFor, referralCodeFor } from "../utils/referralCapture.mjs";
import { ReferralNotice } from "../components/auth/ReferralNotice";
import { HANDOFF_PATH, clearPendingHandoff, hasPendingHandoff } from "../utils/publicQuoteHandoffStore.mjs";
import { HANDOFF_AUTH_TEXT, PUBLIC_CALCULATOR_URL } from "../utils/publicQuoteHandoffView.mjs";
// Die öffentliche Demo läuft als eigene Seitenladung (main.jsx erkennt den Pfad vor dem ersten Rendern) — deshalb ein
// gewöhnlicher Link, kein Router-Link.
import { DEMO_BASIS } from "../demo/demoModus.mjs";

// Validierung, B2B-Wording und Feldfehler-Mapping liegen in einem reinen Modul,
// damit sie ohne React-Render-Infrastruktur mit `node --test` prüfbar sind.
import {
  getRegErrors,
  mapApiRegistrationError,
  buildRegistrationPayload,
  withReferralCode,
  REG_PASSWORD_TEXTS,
  // Paket C: Unternehmererklärung + AGB-Bestätigung bei der Registrierung.
  REG_DECLARATION_TEXTS, emptyRegistrationDeclarations, getRegDeclarationErrors,
  parseRegistrationLegalContext, withRegistrationDeclarations, isRegistrationSetChanged,
} from "../utils/registrationValidation.mjs";
import { getCurrentLegalSet } from "../api/legalApi";
// Passwort-Längenregel (8–128, Zählung in Code-Points). Einzige Quelle der
// Wahrheit im Frontend; Spiegel von lib/passwordPolicy.js im Backend.
import { PASSWORD_MIN_LEN, PASSWORD_MAX_LEN, passwordLengthError } from "../utils/passwordPolicy.mjs";
// Auftrag 2 / P10: dieselbe Regel wie die Registrierungsprüfung (gespiegelt aus Backend lib/vatId.js).
import { validateRequiredVatId } from "../utils/vatId.mjs";
// Phase 1 (Canonical v2.117): Prüfung des Versandvolumen-Felds beim Verlassen (dieselbe Regel wie getRegErrors).
import { validateRegistrationShipmentVolume } from "../utils/shipmentVolume.mjs";
// Premium UX 4.0 (Betreiberentscheidung A3, 2026-11-22): Registrierung in drei Schritten — nur die Zuordnung Feld →
// Schritt; geprüft wird mit getRegErrors/getRegDeclarationErrors, gesendet genau einmal am Ende.
import { REG_LAST_STEP, regStepErrors, regFirstStepWithError, regFirstErrorFieldId } from "../utils/registrationSteps.mjs";

// Leeres Registrierungsformular — Start und Zustand nach einem erfolgreichen Antrag (kein Passwort bleibt stehen).
const leeresRegFormular = () => ({
  name: "", email: "", password: "", company_name: "",
  vat_id: "", street: "", zip: "", city: "", country: "DE",
  // Paket D: ausdrücklich ohne USt-IdNr. (Rechtsform statt Nummer, Sitz Deutschland, manuelle Prüfung).
  vat_id_absent: false, legal_form: "",
  // Phase 1 (Canonical v2.117): voraussichtliches monatliches Versandvolumen — Pflicht, ohne Vorauswahl.
  monthly_shipment_volume: "",
});

// Wortlaute des Zurücksetzen-Formulars. Der Kurztext bleibt wortgleich zur
// bisherigen Meldung; der Langtext fehlte hier vorher vollständig.
const RESET_PASSWORD_TEXTS = Object.freeze({
  tooShort: `Passwort muss mindestens ${PASSWORD_MIN_LEN} Zeichen haben`,
  tooLong:  `Passwort darf maximal ${PASSWORD_MAX_LEN} Zeichen haben`,
});
// Auth-Fehlerzuordnung: Codes → Kundentexte, Transportfehler über die zentrale
// Klassifizierung (apiError.mjs). Ersetzt die früheren rohen e.message-Anzeigen
// und die leeren Banner aus `new Error(d.error)` ohne Fallback.
import {
  mapLoginError, mapForgotError, mapResetError, mapAuthThrownError, istAdminAnmeldungVerweis,
  classifyResetTokenCheck, FORGOT_NEUTRAL_ERFOLG, LOGIN_SERVERFEHLER,
  KUNDENBEREICH_NACH_LOGIN_FEHLER, RESET_PRUEFUNG_NETZFEHLER,
} from "../utils/authErrors.mjs";

// Antwort-Body defensiv lesen: leerer Body, HTML-Fehlerseite oder abgebrochene
// Übertragung dürfen nie als Parserfehler beim Kunden landen.
async function readJson(r) {
  try { return await r.json(); } catch { return null; }
}

export default function AuthPage() {
  // Premium-Redesign Etappe 1: Bereichs-Scope der Kunden-Anmeldung. Die Partnerregistrierung nutzt dieselben
  // auth-Bausteine, setzt den Bereich aber nicht und bleibt dadurch unverändert.
  useCeBereich("auth");
  const { login, sessionExpired } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const defaultTab = location.pathname === "/register" ? "register" : "login";

  const [tab, setTab] = useState(defaultTab);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  // Admin-Anmeldung (Canonical v2.130): meldet der Kundenlogin ein Adminkonto, steht unter der Meldung der Weg dorthin.
  const [adminWeg, setAdminWeg] = useState(false);
  // Öffentlicher Preisrechner: wartet eine Tarifwahl (Modulspeicher), sagt die Anmeldeseite es; nach einer
  // Registrierung bleibt sie bis zur Freischaltung nicht erhalten — und auch das steht da.
  const [uebernahmeWartet, setUebernahmeWartet] = useState(() => hasPendingHandoff());
  const [uebernahmeVerworfen, setUebernahmeVerworfen] = useState(false);
  // Ein noch nicht freigeschaltetes Konto bekommt keine Zusage „nach der Anmeldung übernehmen wir sie“.
  const [wartetAufFreigabe, setWartetAufFreigabe] = useState(false);
  // Neutrale Erfolgsmeldung nach bestätigter E-Mail-Änderung (kommt über den
  // Navigations-State der öffentlichen Confirm-Seite; keine neue/alte E-Mail
  // wird vorausgefüllt).
  const [emailChanged, setEmailChanged] = useState(!!location.state?.emailChanged);
  // Rücksprungziel einer geschützten Adresse (ProtectedRoute/AdminRoute bzw.
  // zentraler 401-Handler). Einmal beim Mount gelesen und SOFORT über die
  // Allowlist geprüft — alles Übrige ergibt null und damit die Übersicht.
  const [returnTarget, setReturnTarget] = useState(() => safeReturnTarget(location.state?.from));
  const [rememberMe, setRememberMe] = useState(false);
  const [step, setStep] = useState("credentials");
  const [resetToken, setResetToken] = useState("");
  const [forgotEmail, setForgotEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPasswordConfirm, setNewPasswordConfirm] = useState("");
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [regForm, setRegForm] = useState(leeresRegFormular);
  const [regPasswordRepeat, setRegPasswordRepeat] = useState("");
  const [regErrors, setRegErrors] = useState({});
  // Premium UX 4.0: aktueller Schritt (0–2) und der Wunsch, wohin der Fokus geht (Überschrift oder fehlerhaftes Feld).
  const [regStep, setRegStep] = useState(0);
  const [regFocus, setRegFocus] = useState(null);
  // Schutz vor doppeltem Absenden zwischen zwei Renderläufen (zwei Enter oder Klicks, bevor `loading` greift).
  const regInFlight = useRef(false);
  const regFokusAuf = (ziel) => setRegFocus((p) => ({ ziel, n: (p ? p.n : 0) + 1 }));
  // Ein Fehler zeigt sich dort, wo sein Feld steht: in den ersten betroffenen Schritt, Fokus auf das erste Feld.
  const zeigeRegFehler = (fehler) => {
    const schritt = regFirstStepWithError(fehler);
    if (schritt < 0) return;
    setRegStep(schritt);
    regFokusAuf(regFirstErrorFieldId(schritt, fehler) || "kopf");
  };
  // Paket C: die beiden Erklärungen und die angezeigte AGB-Fassung (GET /api/legal/current).
  // Die Fassung ist Anzeige und „gesehen"-Token, keine Auswahl — der Server vergleicht.
  const [regDeclarations, setRegDeclarations] = useState(emptyRegistrationDeclarations);
  const [regLegal, setRegLegal] = useState(null);
  const [regLegalLoad, setRegLegalLoad] = useState(0);

  useEffect(() => {
    if (tab !== "register") return undefined;
    const ac = new AbortController();
    (async () => {
      try {
        const r = await getCurrentLegalSet({ signal: ac.signal });
        const d = await readJson(r);
        if (!ac.signal.aborted) setRegLegal(parseRegistrationLegalContext(r.status, d));
      } catch {
        // Nicht abrufbar: die Checkbox verweist auf /agb, der Server speichert die
        // Bestätigung dann ohne Fassung. Die Registrierung bleibt möglich.
        if (!ac.signal.aborted) setRegLegal(null);
      }
    })();
    return () => ac.abort();
  }, [tab, regLegalLoad]);

  const handleDeclarationChange = (k, v) => {
    setRegDeclarations((p) => ({ ...p, [k]: v === true }));
    setRegErrors((p) => { const n = { ...p }; delete n[k]; return n; });
  };

  // Navigations-State nach dem ersten Lesen entfernen, damit die Meldung nach
  // einem Reload nicht erneut erscheint (der lokale State-Wert bleibt erhalten).
  useEffect(() => {
    if (location.state?.emailChanged) {
      window.history.replaceState({}, "", location.pathname);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reset-Token-Prüfung: "failed" heißt Netzwerk-/Serverproblem — der Nutzer
  // bleibt auf dem Reset-Schritt und kann die Prüfung erneut anstoßen (vorher:
  // stiller Rückfall auf den Login ohne jede Meldung). Ein sicher unbrauchbarer
  // Link (ungültig/abgelaufen) führt mit ERKLÄRUNG zurück zum Login.
  const [resetCheckFailed, setResetCheckFailed] = useState(false);

  const checkResetToken = async (t) => {
    setResetCheckFailed(false); setError("");
    let r;
    try {
      r = await fetch(`${API}/auth/validate-reset-token/${t}`);
    } catch {
      setResetCheckFailed(true); setError(RESET_PRUEFUNG_NETZFEHLER);
      return;
    }
    const d = await readJson(r);
    if (!r.ok || d === null) {
      // 5xx / unlesbare Antwort: nicht als „Link ungültig" fehldeuten.
      setResetCheckFailed(true); setError(RESET_PRUEFUNG_NETZFEHLER);
      return;
    }
    const klass = classifyResetTokenCheck(d);
    if (klass.state === "unusable") { setStep("credentials"); setError(klass.message); }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("reset");
    if (t) {
      setResetToken(t); setStep("reset");
      checkResetToken(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogin = async () => {
    setError(""); setAdminWeg(false); setLoading(true);
    try {
      const r = await fetch(`${API}/login`, { method: "POST", headers: jsonH, body: JSON.stringify({ ...loginForm, rememberMe }) });
      const d = await readJson(r);
      if (!r.ok) { setError(mapLoginError(r.status, d)); setAdminWeg(istAdminAnmeldungVerweis(d)); setWartetAufFreigabe(d?.code === "ACCOUNT_PENDING_APPROVAL"); setLoading(false); return; }
      if (!d?.token) { setError(LOGIN_SERVERFEHLER); setLoading(false); return; }
      localStorage.setItem("ce_token", d.token);
      // login() lädt /kundenbereich. Scheitert DAS, ist der Login nicht
      // „scheinbar erfolgreich": vorher wurde die Rückgabe ignoriert und die
      // Navigation endete kommentarlos wieder auf /login.
      const ok = await login(d.token);
      if (!ok) { setError(KUNDENBEREICH_NACH_LOGIN_FEHLER); setLoading(false); return; }
      // Öffentlicher Preisrechner: eine wartende Tarifwahl entscheidet die Übernahmeseite für JEDE Rolle
      // (Kundenkonto: Übernahme; Admin und Vertriebspartner: Hinweis und die eigene Startseite).
      if (returnTarget === HANDOFF_PATH && hasPendingHandoff()) { navigate(HANDOFF_PATH); setLoading(false); return; }
      // Ein Vertriebspartner hat keinen Kundenbereich: sein Ziel ist immer das
      // Partnerportal — auf Wunsch der zuletzt geöffnete Bereich (UX-Paket 6),
      // nie ein (für ihn gesperrtes) Kunden-Rücksprungziel.
      if (isSalesPartner(ok)) navigate(partnerReturnTarget(returnTarget) || landingPathFor(ok));
      else navigate(returnTarget || landingPathFor(ok));
    } catch (e) { setError(mapAuthThrownError(e)); }
    setLoading(false);
  };

  // „Weiter“: prüft NUR die Felder des aktuellen Schritts im Browser — keine Anfrage, kein Speichern. Fehler stehen am
  // Feld (Fokus auf das erste), sonst folgt der nächste Schritt mit dem Fokus auf seiner Überschrift.
  const handleRegNext = () => {
    const fehler = regStepErrors(regStep, getRegErrors(regForm, regPasswordRepeat));
    if (Object.keys(fehler).length > 0) {
      setRegErrors((p) => ({ ...p, ...fehler }));
      regFokusAuf(regFirstErrorFieldId(regStep, fehler));
      return;
    }
    setRegStep((s) => Math.min(s + 1, REG_LAST_STEP));
    regFokusAuf("kopf");
  };
  const handleRegBack = () => { setRegStep((s) => Math.max(0, s - 1)); regFokusAuf("kopf"); };
  // Schrittleiste und „Ändern“: nur zurück — nach vorn führt allein „Weiter“ mit seiner Prüfung.
  const handleRegGoTo = (schritt) => { if (schritt >= 0 && schritt < regStep) { setRegStep(schritt); regFokusAuf("kopf"); } };

  const handleRegister = async () => {
    // Doppelklick-/Mehrfachversand-Schutz: der Button ist bereits über `loading`
    // deaktiviert, hier zusätzlich als Guard, falls das Formular per Enter kommt.
    if (loading) return;
    if (regInFlight.current) return;
    const errs = { ...getRegErrors(regForm, regPasswordRepeat), ...getRegDeclarationErrors(regDeclarations) };
    if (Object.keys(errs).length > 0) { setRegErrors(errs); zeigeRegFehler(errs); return; }
    setRegErrors({});
    regInFlight.current = true;
    setError(""); setLoading(true);
    try {
      // Pflichtfelder getrimmt senden — dieselben Feldnamen wie bisher (snake_case).
      const r = await fetch(`${API}/register`, {
        method: "POST",
        headers: jsonH,
        // Ein gültiger Code des Kundenlinks geht als eigenes Feld mit; ohne
        // Code ist der Body exakt der bisherige. Dazu die beiden Erklärungen
        // und — falls angezeigt — der Schlüssel der gesehenen AGB-Fassung.
        body: JSON.stringify(withRegistrationDeclarations(
          withReferralCode(buildRegistrationPayload(regForm), referralCodeFor("customer"), referralCandidatesFor("customer")),
          regDeclarations, regLegal)),
      });
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      if (isRegistrationSetChanged(r.status, d)) {
        // Die gesehene AGB-Fassung gilt nicht mehr: neu laden und die AGB-Bestätigung
        // zurücksetzen — eine Bestätigung von Fassung A ist keine von Fassung B.
        setRegDeclarations((p) => ({ ...p, termsAcknowledged: false }));
        setRegLegalLoad((n) => n + 1);
        setError(REG_DECLARATION_TEXTS.setChanged);
        setLoading(false);
        return;
      }
      if (!r.ok) {
        // Feldbezogene Backend-Fehler (z. B. fehlender Firmenname) werden am
        // betroffenen Eingabefeld angezeigt statt nur als Banner oben.
        const { fieldErrors, generalError } = mapApiRegistrationError(d);
        setRegErrors(fieldErrors);
        setError(generalError);
        zeigeRegFehler(fieldErrors);
        setLoading(false);
        return;
      }
      clearReferral("customer");
      setSuccess("Firmenkonto beantragt! Wir prüfen Ihre Angaben und melden uns nach der Freischaltung per E-Mail.");
      setTab("login");
      // Bis zur Freischaltung kann sich niemand anmelden — eine wartende Tarifwahl bliebe nicht erhalten.
      if (hasPendingHandoff()) {
        clearPendingHandoff();
        setUebernahmeWartet(false);
        setUebernahmeVerworfen(true);
        // Mit der Tarifwahl entfällt ihr Ziel: Die erste Anmeldung in diesem Tab beginnt mit der Übersicht.
        setReturnTarget((ziel) => (ziel === HANDOFF_PATH ? null : ziel));
      }
      // Der Antrag ist gestellt: das Formular steht wieder leer am ersten Schritt — kein Passwort bleibt im Zustand.
      setRegForm(leeresRegFormular()); setRegPasswordRepeat(""); setRegDeclarations(emptyRegistrationDeclarations());
      setRegStep(0); setRegFocus(null);
    } catch (e) { setError(mapAuthThrownError(e)); }
    finally { regInFlight.current = false; }
    setLoading(false);
  };

  const handleForgot = async () => {
    setError(""); setLoading(true);
    try {
      const r = await fetch(`${API}/auth/forgot-password`, { method: "POST", headers: jsonH, body: JSON.stringify({ email: forgotEmail }) });
      const d = await readJson(r);
      // Nie wieder ein leerer Banner: jede Antwortform hat einen Text-Fallback.
      if (!r.ok) { setError(mapForgotError(r.status, d)); setLoading(false); return; }
      setSuccess(typeof d?.message === "string" && d.message ? d.message : FORGOT_NEUTRAL_ERFOLG);
    } catch (e) { setError(mapAuthThrownError(e)); }
    setLoading(false);
  };

  const handleReset = async () => {
    setError("");
    if (newPassword !== newPasswordConfirm) { setError("Passwörter stimmen nicht überein"); return; }
    // Dieselbe zentrale Regel wie im Registrierungsformular. Vorher stand hier
    // nur eine Untergrenze als Zahlenliteral — die Obergrenze fehlte ganz, das
    // Backend lehnte >128 also erst nach dem Absenden ab.
    const resetPwError = passwordLengthError(newPassword, RESET_PASSWORD_TEXTS);
    if (resetPwError) { setError(resetPwError); return; }
    setLoading(true);
    try {
      const r = await fetch(`${API}/auth/reset-password`, { method: "POST", headers: jsonH, body: JSON.stringify({ token: resetToken, password: newPassword }) });
      const d = await readJson(r);
      // Passwortfelder bleiben bei jedem Fehler erhalten (State wird nicht
      // geleert) — bei „abgelaufen"/„ungültig" erklärt der Text den Weg über
      // „Passwort vergessen".
      if (!r.ok) { setError(mapResetError(r.status, d)); setLoading(false); return; }
      setSuccess("Passwort zurückgesetzt!");
      window.history.replaceState({}, "", "/login");
      setTimeout(() => { setStep("credentials"); setSuccess(""); }, 2000);
    } catch (e) { setError(mapAuthThrownError(e)); }
    setLoading(false);
  };

  const clearMessages = () => { setError(""); setSuccess(""); setEmailChanged(false); setAdminWeg(false); };

  const handleRegChange = (k, v) => {
    setRegForm(p => ({ ...p, [k]: v }));
    setRegErrors(p => {
      const n = { ...p };
      if (n[k]) delete n[k];
      if (k === "password") {
        if (regPasswordRepeat && regPasswordRepeat !== v) n.passwordRepeat = "Die Passwörter stimmen nicht überein.";
        else delete n.passwordRepeat;
      }
      return n;
    });
  };

  // Zeigt den Längenhinweis, sobald der Kunde das Passwortfeld verlässt.
  // Ein leeres Feld bleibt still — das ist kein Fehler, sondern ein noch nicht
  // ausgefülltes Pflichtfeld, und eine Fehlerwand auf leerem Formular ist im
  // Designsystem ausdrücklich unerwünscht.
  const handleRegPasswordBlur = () => {
    setRegErrors(p => {
      const n = { ...p };
      const err = regForm.password ? passwordLengthError(regForm.password, REG_PASSWORD_TEXTS) : null;
      if (err) n.password = err; else if (n.password) delete n.password;
      return n;
    });
  };

  // Auftrag 2 / P10: die USt-IdNr. ist Pflicht. Beim Verlassen des Felds steht der Grund direkt am Feld — die
  // Registrierung ist bis dahin ohnehin gesperrt, und ohne Meldung wüsste der Kunde nicht, warum.
  const handleRegVatBlur = () => {
    setRegErrors(p => {
      const n = { ...p };
      // Paket D: ohne USt-IdNr. gibt es am Nummernfeld nichts zu melden — die Rechtsform prüft getRegErrors.
      if (regForm.vat_id_absent === true) { delete n.vat_id; return n; }
      const r = validateRequiredVatId(regForm.vat_id);
      if (!r.ok) n.vat_id = r.error; else delete n.vat_id;
      return n;
    });
  };

  // Phase 1: verlässt der Fokus das Versandvolumen-Feld ohne Wahl, steht der Grund am Feld.
  const handleRegVolumeBlur = () => {
    setRegErrors(p => {
      const n = { ...p };
      const r = validateRegistrationShipmentVolume(regForm.monthly_shipment_volume);
      if (!r.ok) n.monthly_shipment_volume = r.error; else delete n.monthly_shipment_volume;
      return n;
    });
  };

  const handleRegPasswordRepeat = (v) => {
    setRegPasswordRepeat(v);
    setRegErrors(p => {
      const n = { ...p };
      if (v && v !== regForm.password) n.passwordRepeat = "Die Passwörter stimmen nicht überein.";
      else delete n.passwordRepeat;
      return n;
    });
  };

  const regFieldErrors = getRegErrors(regForm, regPasswordRepeat);
  const regFieldsValid = Object.keys(regFieldErrors).length === 0;
  // Phase 1: nur noch das Versandvolumen fehlt — der gesperrte Knopf nennt den Grund (wie bei den Erklärungen).
  const regVolumeMissingOnly = Object.keys(regFieldErrors).length === 1 && Boolean(regFieldErrors.monthly_shipment_volume);
  const regDeclarationsOk = Object.keys(getRegDeclarationErrors(regDeclarations)).length === 0;
  const regValid = Object.keys(getRegErrors(regForm, regPasswordRepeat)).length === 0
    && Object.keys(getRegDeclarationErrors(regDeclarations)).length === 0;

  return (
    <div className="auth-page">
      <div className="auth-shell">
        {/* Die Bühne steht in JEDEM Schritt gleich (Betreiberentscheidung G1/Abschnitt 5, 2026-10-27): Marke, Satz,
            die gerahmte Nachtkarte und der Kontakt. Nur das Blatt rechts wechselt — Anmelden, Registrieren,
            Passwort vergessen oder zurücksetzen. Das statische Seitengerüst (login.html, register.html) zeigt
            dieselbe Bühne vor dem ersten Rendern; ohne Wechsel der Komposition springt nichts. */}
        {/* Der einzige Markenanker der Seite; Reverse-Variante auf Navy, kein Claim, kein zweites Signet. Eine eigene
            Kopfzeile über beiden Spalten: das Blatt steht bündig neben dem Satz. */}
        <header className="auth-kopf">
          <BrandLogo variant="lockup" tone="reverse" className="auth-brand" />
          {/* Startklar (Konzept K4): Wege für neue Besucher — Demo und Preisrechner, beide bestehend. Das Gerüst
              (login.html, register.html) trägt denselben Kopf; schmal tritt die Demo hier zurück (Abschnitt unten). */}
          <nav className="auth-wege" aria-label={AUTH_TEXT.wegeBereich}>
            <a className="auth-weg auth-weg--leise" href={DEMO_BASIS}>{AUTH_TEXT.demo}</a>
            <a className="auth-weg auth-weg--rand" href={PUBLIC_CALCULATOR_URL}>{AUTH_TEXT.preise}</a>
          </nav>
        </header>
        <div className="auth-hero">
          {/* Wortlaut: Betreiberentscheidung G1 (2026-10-27) — dieselbe Botschaft wie der öffentliche Preisrechner.
              Ersetzt „Europa verbinden. Versand vereinfachen.“ (P3, 2026-10-17). Keine Zusage, kein Superlativ;
              Lager meint die Software für den eigenen Bestand des Kunden, kein Fulfillment. */}
          <h1 className="auth-title">{AUTH_TEXT.titel}</h1>
          <p className="auth-sub-2">{AUTH_TEXT.lead}</p>
        </div>

        <AuthKarte />

        <div className="auth-card-bereich">
        {step === "forgot" && (
          <ForgotPasswordForm
            email={forgotEmail}
            onChange={setForgotEmail}
            onSubmit={handleForgot}
            onBack={() => { setStep("credentials"); clearMessages(); }}
            loading={loading}
            error={error}
            success={success}
          />
        )}

        {step === "reset" && (
          <>
            <ResetPasswordForm
              password={newPassword}
              confirmPassword={newPasswordConfirm}
              onPasswordChange={setNewPassword}
              onConfirmChange={setNewPasswordConfirm}
              onSubmit={handleReset}
              loading={loading}
              error={error}
              success={success}
            />
            {/* Netz-/Serverfehler bei der Link-Prüfung: Nutzer bleibt auf dem
                Reset-Schritt (kein stiller Rückfall zum Login) und kann die
                Prüfung bewusst wiederholen. */}
            {resetCheckFailed && (
              <button type="button" className="auth-btn-ghost" onClick={() => checkResetToken(resetToken)}>
                Link erneut prüfen
              </button>
            )}
          </>
        )}

        {step === "credentials" && (
          <>
            <div className={`auth-card auth-card--${tab}`}>
              {/* Umschalter mit gleitender Marke (Konzept A): die Marke liegt unter dem gewählten Reiter. */}
              <div className={`auth-tabs auth-tabs--${tab}`}>
                <span className="auth-tabs-marke" aria-hidden="true" />
                <button
                  type="button"
                  className={`auth-tab ${tab === "login" ? "active" : ""}`}
                  onClick={() => { setTab("login"); clearMessages(); }}
                >
                  <span className="auth-tab-ico"><Icon n="user" s={16} /></span>
                  <span>Anmelden</span>
                </button>
                <button
                  type="button"
                  className={`auth-tab ${tab === "register" ? "active" : ""}`}
                  onClick={() => { setTab("register"); clearMessages(); }}
                >
                  <span className="auth-tab-ico"><Icon n="userPlus" s={16} /></span>
                  <span>Registrieren</span>
                </button>
              </div>

              <div className="auth-card-kopf">
                <h2 className="auth-card-head">{tab === "login" ? "Willkommen zurück" : "Geschäftskonto beantragen"}</h2>
                {tab === "login" && <p className="auth-card-lead">Melden Sie sich mit Ihrem Geschäftskonto an.</p>}
              </div>

              {sessionExpired && (
                <div className="auth-alert auth-alert-info" role="status">
                  Ihre Sitzung ist abgelaufen oder Ihr Konto wurde deaktiviert. Bitte melden Sie sich erneut an.
                </div>
              )}
              {emailChanged && (
                <div className="auth-alert auth-alert-success" role="status">
                  E-Mail-Adresse geändert. Bitte melden Sie sich mit Ihrer neuen E-Mail-Adresse an.
                </div>
              )}
              {error   && <div className="auth-alert auth-alert-error" role="alert">{error}</div>}
              {adminWeg && (
                <p className="auth-card-wechsel" id="auth-admin-weg">
                  <Link className="auth-card-wechsel-btn" to="/admin/login">Zur Admin-Anmeldung</Link>
                </p>
              )}
              {success && <div className="auth-alert auth-alert-success" role="status">{success}</div>}
              {uebernahmeWartet && !(tab === "login" && wartetAufFreigabe) && (
                <div className="auth-alert auth-alert-info" role="status" id="auth-handoff-pending">
                  {tab === "register" ? HANDOFF_AUTH_TEXT.pendingRegister : HANDOFF_AUTH_TEXT.pending}
                </div>
              )}
              {uebernahmeVerworfen && (
                <div className="auth-alert auth-alert-info" role="status" id="auth-handoff-dropped">{HANDOFF_AUTH_TEXT.droppedAfterRegistration}</div>
              )}
              {tab === "register" && <ReferralNotice kind="customer" />}

              {tab === "login" ? (
                <LoginForm
                  form={loginForm}
                  onChange={(k, v) => setLoginForm(p => ({ ...p, [k]: v }))}
                  onLogin={handleLogin}
                  onForgot={() => { setStep("forgot"); clearMessages(); }}
                  loading={loading}
                  rememberMe={rememberMe}
                  onRememberMe={setRememberMe}
                />
              ) : (
                <RegisterForm
                  form={regForm}
                  onChange={handleRegChange}
                  onRegister={handleRegister}
                  loading={loading}
                  errors={regErrors}
                  onVatBlur={handleRegVatBlur}
                  regValid={regValid}
                  onPasswordBlur={handleRegPasswordBlur}
                  passwordRepeat={regPasswordRepeat}
                  onPasswordRepeatChange={handleRegPasswordRepeat}
                  declarations={regDeclarations}
                  onDeclarationChange={handleDeclarationChange}
                  legalContext={regLegal}
                  declarationsMissingOnly={regFieldsValid && !regDeclarationsOk}
                  volumeMissingOnly={regVolumeMissingOnly}
                  onVolumeBlur={handleRegVolumeBlur}
                  step={regStep}
                  onNext={handleRegNext}
                  onBack={handleRegBack}
                  onGoToStep={handleRegGoTo}
                  focusRequest={regFocus}
                />
              )}

              <p className="auth-card-wechsel">
                {tab === "login" ? "Noch kein Geschäftskonto?" : "Bereits freigeschaltet?"}{" "}
                <button
                  type="button"
                  className="auth-card-wechsel-btn"
                  onClick={() => { setTab(tab === "login" ? "register" : "login"); clearMessages(); }}
                >
                  {tab === "login" ? "Jetzt registrieren" : "Zur Anmeldung"}
                </button>
              </p>
            </div>

          </>
        )}
        </div>

        {/* Schmal (unter 34em) stehen beide Wege zusätzlich unter dem Blatt — dort, wo ein neuer Besucher nach dem
            Formular weiterliest. Breiter ist dieser Abschnitt ausgeblendet; der Kopf trägt beide. */}
        <div className="auth-wege-unten">
          <p className="auth-wege-frage">{AUTH_TEXT.wegeFrage}</p>
          <a className="auth-weg-zeile" href={PUBLIC_CALCULATOR_URL}>{AUTH_TEXT.preise}</a>
          <a className="auth-weg-zeile" href={DEMO_BASIS}>{AUTH_TEXT.demo}</a>
        </div>

        {/* Kontakt (Betreiberentscheidung 2026-11-06): E-Mail und Telefon als zwei Zeilen mit Symbol — kein Name, keine
            Initialen; den persönlichen Ansprechpartner zeigt der Kundenbereich. Werte aus config/companyProfile.js,
            Symbole aus dem Icon-System. Der Umschlag ist im Raster kleiner gezeichnet als der Hörer: 18 und 16 px
            gleichen das optisch aus. Der Vorsatz nennt Screenreadern den Weg, sichtbar bleibt der Wert. */}
        <div className="auth-kontakt">
          <a className="auth-kontakt-weg" href={`mailto:${COMPANY_PROFILE.email}`}>
            <span className="auth-kontakt-ico"><Icon n="mail" s={18} /></span>
            <span className="auth-kontakt-wert"><span className="sr-only">{AUTH_TEXT.kontaktMail}</span>{COMPANY_PROFILE.email}</span>
          </a>
          <a className="auth-kontakt-weg" href={`tel:${COMPANY_PROFILE.phone}`}>
            <span className="auth-kontakt-ico"><Icon n="phone" s={16} /></span>
            <span className="auth-kontakt-wert"><span className="sr-only">{AUTH_TEXT.kontaktTelefon}</span>{COMPANY_PROFILE.phone}</span>
          </a>
        </div>


        <nav className="auth-legal" aria-label="Rechtliche Informationen">
          <Link to="/impressum"   target="_blank" rel="noopener noreferrer">Impressum</Link>
          <Link to="/datenschutz" target="_blank" rel="noopener noreferrer">Datenschutz</Link>
          <Link to="/agb"         target="_blank" rel="noopener noreferrer">AGB</Link>
          <Link to="/widerruf"    target="_blank" rel="noopener noreferrer">Geschäftskunden</Link>
        </nav>

      </div>
    </div>
  );
}
