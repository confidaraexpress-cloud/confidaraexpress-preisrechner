import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Icon } from "../components/ui/Icon";
import { AuthKarte } from "../components/auth/AuthKarte";
import { BrandLogo } from "../components/ui/BrandLogo";
import { useAuth } from "../context/AuthContext";
import { confirmEmailChange } from "../api/client";
import { classifyEmailChangeConfirm, isRetryableConfirmState, hasUsableToken } from "../utils/emailChangeView.mjs";
import { useCeBereich } from "../hooks/useCeBereich";

// Öffentliche Bestätigungsseite /confirm-email-change?token=… (ohne Login
// erreichbar, NICHT im Dashboard eingebettet — eigene Auth-/Reset-Ästhetik).
//
// Token-Sicherheit: Das Token wird EINMALIG beim Mount aus der URL gelesen, sofort
// aus der sichtbaren URL entfernt (history.replaceState) und nur im Komponenten-
// State gehalten — es wird nie gerendert, nie geloggt, nie in Storage geschrieben.
// Ein Ref-Once-Guard stellt sicher, dass auch unter React StrictMode GENAU EIN
// Confirm-POST erfolgt (der StrictMode-Doppelaufruf des Effekts teilt sich Ref +
// State derselben Instanz). Nach Erfolg: rein lokale Sitzungsbereinigung (kein
// Backendrequest), danach Weiterleitung zur Anmeldung.
export default function EmailChangeConfirmPage() {
  // Premium-Redesign Etappe 1: dieselbe Auth-Gestaltung wie Anmeldung und Registrierung.
  useCeBereich("auth");
  const navigate = useNavigate();
  const { logout } = useAuth();

  // Token einmalig aus der URL übernehmen (bleibt erhalten, auch nachdem die URL
  // bereinigt wurde).
  const [token] = useState(() => {
    try { return new URLSearchParams(window.location.search).get("token") || ""; } catch { return ""; }
  });

  const [state, setState] = useState("loading"); // loading | success | invalid | unavailable | error
  const [busy, setBusy] = useState(false);
  const startedRef = useRef(false);

  const runConfirm = useCallback(async () => {
    setBusy(true);
    try {
      const r = await confirmEmailChange(token);
      let d = null; try { d = await r.json(); } catch { d = null; }
      const next = classifyEmailChangeConfirm({ ok: r.ok, status: r.status, code: d?.code });
      setState(next);
      if (next === "success") {
        // Bestehende JWTs sind serverseitig ungültig → lokal bereinigen (ce_token
        // entfernen, AuthContext-User leeren). Kein Backendrequest, keine
        // automatische Profilabfrage, keine automatische Anmeldung.
        logout();
      }
    } catch {
      setState("error"); // Netzwerkfehler → transient (Retry anbieten)
    }
    setBusy(false);
  }, [token, logout]);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    // Token sofort aus der sichtbaren URL entfernen (nur noch im State).
    try { window.history.replaceState({}, document.title, window.location.pathname); } catch { /* noop */ }
    if (!hasUsableToken(token)) { setState("invalid"); return; }
    runConfirm();
  }, [runConfirm, token]);

  const goToLogin = () => navigate("/login", { state: { emailChanged: state === "success" } });

  const VIEW = {
    loading: {
      icon: null,
      title: "E-Mail-Adresse wird bestätigt",
      desc: "Bitte warten Sie einen Moment.",
      role: "status",
    },
    success: {
      icon: "check",
      title: "E-Mail-Adresse erfolgreich geändert",
      desc: "Ihre E-Mail-Adresse wurde erfolgreich geändert. Bitte melden Sie sich mit Ihrer neuen E-Mail-Adresse erneut an.",
      role: "status",
    },
    invalid: {
      icon: "info",
      title: "Bestätigungslink nicht mehr gültig",
      desc: "Der Bestätigungslink ist ungültig oder abgelaufen. Bitte starten Sie die E-Mail-Änderung in Ihrem Profil erneut.",
      role: "alert",
    },
    unavailable: {
      icon: "info",
      title: "E-Mail-Adresse nicht mehr verfügbar",
      desc: "Diese E-Mail-Adresse kann nicht mehr verwendet werden. Bitte melden Sie sich mit Ihrer bisherigen E-Mail-Adresse an und starten Sie die Änderung erneut.",
      role: "alert",
    },
    error: {
      icon: "info",
      title: "Bestätigung fehlgeschlagen",
      desc: "Die E-Mail-Adresse konnte nicht bestätigt werden. Bitte versuchen Sie es erneut.",
      role: "alert",
    },
  };
  const view = VIEW[state] || VIEW.loading;
  const canRetry = isRetryableConfirmState(state);

  return (
    <div className="auth-page">
      {/* Premium-Redesign (Abschnitt 5, 2026-10-27): dieselbe Bühne wie die Anmeldung — Marke und gerahmte Nachtkarte
          links, das Blatt rechts. Die Überschrift der Seite ist der Titel des Blatts. */}
      <div className="auth-shell auth-shell--bestaetigung">
        <header className="auth-kopf">
          <BrandLogo variant="lockup" tone="reverse" className="auth-brand" />
        </header>
        <AuthKarte />
        <div className="auth-card-bereich">
        <div className="auth-card email-change-confirm">
          <div className="auth-card-top">
            <div className="auth-card-icon email-change-confirm-icon" aria-hidden="true">
              {state === "loading"
                ? <span className="spinner email-change-confirm-spinner" />
                : <Icon n={view.icon} s={40} />}
            </div>
            <h1 className="auth-card-title">{view.title}</h1>
            <p className="auth-card-desc" role={view.role}>{view.desc}</p>
          </div>

          {state !== "loading" && (
            <div className="email-change-confirm-actions">
              {canRetry && (
                <button type="button" className="auth-cta" onClick={runConfirm} disabled={busy}>
                  <span>{busy ? "Wird bestätigt…" : "Erneut versuchen"}</span>
                  {!busy && <span className="auth-cta-arrow"><Icon n="refresh" s={18} /></span>}
                </button>
              )}
              <button
                type="button"
                className={canRetry ? "email-change-confirm-secondary" : "auth-cta"}
                onClick={goToLogin}
              >
                <span>Zur Anmeldung</span>
                {!canRetry && <span className="auth-cta-arrow"><Icon n="arrowRight" s={18} /></span>}
              </button>
            </div>
          )}
        </div>
        </div>

        <nav className="auth-legal" aria-label="Rechtliche Informationen">
          <a href="/impressum" target="_blank" rel="noopener noreferrer">Impressum</a>
          <a href="/datenschutz" target="_blank" rel="noopener noreferrer">Datenschutz</a>
          <a href="/agb" target="_blank" rel="noopener noreferrer">AGB</a>
          <a href="/widerruf" target="_blank" rel="noopener noreferrer">Geschäftskunden</a>
        </nav>
      </div>
    </div>
  );
}
