import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getAdminUserBookingLimit, setAdminUserBookingLimit } from "../../api/adminApi";
import { AdminInfoTip } from "./AdminInfoTip";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  BOOKING_LIMIT_TEXT as T, bookingLimitSaveError, parseBookingLimitInput, selectBookingLimit,
} from "../../utils/bookingLimitView.mjs";

/* ── Buchungsgrenze (Admin-Kundendetail) ───────────────────────────────────────
   Wie viele Buchungen ein Konto je Zeitfenster auslösen kann. Lädt eigenständig wie der Ansprechpartner — ein Fehler
   hier blockiert die Seite nie, ein Backend ohne diesen Endpunkt zeigt nichts. Gleicher Aufbau wie der
   Buchungsrahmen: Werte, ein Feld, Bestätigung, Verlauf. Nach dem Speichern gilt der Wert der Serverantwort. */

export const BOOKING_LIMIT_SECTION_ID = "adm-booking-limit-section";
export const BOOKING_LIMIT_INPUT_ID = "adm-booking-limit-input";

export function BookingLimitSection({ userId }) {
  const [state, setState] = useState({ loading: true, error: "", grenze: null, known: true });
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState("");
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const uebernehmen = (grenze) => { setState({ loading: false, error: "", grenze, known: true }); setInput(String(grenze.limit)); setInputError(""); };
  const laden = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const r = await getAdminUserBookingLimit(userId);
      const grenze = r.ok ? selectBookingLimit(await r.json().catch(() => null)) : null;
      if (!mounted.current) return;
      if (grenze) uebernehmen(grenze);
      else setState({ loading: false, error: T.loadError, grenze: null, known: !(r.status === 404 || r.ok) });
    } catch {
      if (mounted.current) setState({ loading: false, error: T.loadError, grenze: null, known: true });
    }
  }, [userId]);
  useEffect(() => { laden(); }, [laden]);

  const { loading, error, grenze, known } = state;
  if (!known) return null;

  const pruefen = (e) => {
    e.preventDefault();
    if (busy) return;
    setMessage(null);
    const p = parseBookingLimitInput(input, grenze);
    if (!p.ok) { setInputError(p.error); return; }
    setInputError("");
    setPending(p.value);
  };
  const speichern = async () => {
    if (busy || pending === null) return;
    const wert = pending;
    setPending(null); setBusy(true);
    try {
      const r = await setAdminUserBookingLimit(userId, wert);
      const d = await r.json().catch(() => null);
      if (!mounted.current || r.status === 401 || r.status === 403) return;
      const neu = r.ok ? selectBookingLimit(d) : null;
      if (neu) { uebernehmen(neu); setMessage({ type: "success", text: T.saved(neu) }); }
      else setMessage({ type: "error", text: bookingLimitSaveError(r.status, d) });
    } catch {
      if (mounted.current) setMessage({ type: "error", text: T.failed });
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  return (
    <div className="adm-card" id={BOOKING_LIMIT_SECTION_ID}>
      <div className="adm-card-head">
        <span>{T.title}<AdminInfoTip label="Wozu die Buchungsgrenze dient">{T.info}</AdminInfoTip></span>
        {grenze && <span className="badge badge--neutral adm-card-head-action">{grenze.custom ? T.customBadge : T.standardBadge}</span>}
      </div>
      <div className="adm-card-body">
        {loading && !grenze ? (
          <div className="loading-center" role="status" aria-live="polite"><span className="spinner spinner-dark" /> {T.loading}</div>
        ) : error ? (
          <div>
            <div className="alert alert-error" role="alert">{error}</div>
            <button type="button" className="btn btn-outline btn-sm" onClick={laden}>{T.reload}</button>
          </div>
        ) : (
          <>
            <div className="adm-summary">
              <div className="adm-stat"><div className="adm-stat-label">{T.stats.bookings} {T.per(grenze.windowMinutes)}</div><div className="adm-stat-value">{grenze.limit}</div></div>
              <div className="adm-stat"><div className="adm-stat-label">{T.stats.quotes} {T.per(grenze.windowMinutes)}</div><div className="adm-stat-value">{grenze.quotes}</div></div>
            </div>
            <form className="adm-credit-form mt-16" onSubmit={pruefen} noValidate>
              <label className="field-label" htmlFor={BOOKING_LIMIT_INPUT_ID}>{T.fieldLabel(grenze.windowMinutes)}</label>
              <div className="adm-credit-row">
                <input
                  id={BOOKING_LIMIT_INPUT_ID}
                  className={`field-input${inputError ? " field-input-error" : ""}`}
                  type="text" inputMode="numeric" autoComplete="off" value={input} disabled={busy}
                  aria-invalid={inputError ? "true" : undefined}
                  aria-describedby={`${BOOKING_LIMIT_INPUT_ID}-hint${inputError ? ` ${BOOKING_LIMIT_INPUT_ID}-error` : ""}`}
                  onChange={(e) => { setInput(e.target.value); if (inputError) setInputError(""); }}
                />
                <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? T.saving : T.save}</button>
              </div>
              <p className="field-hint mt-8" id={`${BOOKING_LIMIT_INPUT_ID}-hint`}>{T.hint(grenze)}</p>
              {inputError && <p className="field-error mt-8" id={`${BOOKING_LIMIT_INPUT_ID}-error`} role="alert">{inputError}</p>}
            </form>
            <div className="mt-8">
              <Link className="btn btn-link btn-sm adm-credit-history"
                to={`/admin/audit-logs?action=user.booking_limit_change&target_user_id=${encodeURIComponent(userId)}`}>{T.history}</Link>
            </div>
            {message && (message.type === "error"
              ? <div className="adm-note adm-note--error mt-8" role="alert"><span>{message.text}</span></div>
              : <p className="profile-saved mt-8" role="status">{message.text}</p>)}
          </>
        )}
      </div>
      {pending !== null && (
        <ConfirmDialog
          title={T.confirmTitle} text={T.confirmText(grenze, pending)} confirmLabel={T.confirmLabel}
          onCancel={() => setPending(null)} onConfirm={speichern}
        />
      )}
    </div>
  );
}
