import React, { useEffect, useRef, useState } from "react";
import { AdminDisclosureCard } from "./AdminDisclosureCard";
import { AdminAbschnittStand } from "./AdminAbschnittStand";
import { useAdminAbschnitt } from "./useAdminAbschnitt";
import { DateField } from "./DateField";
import { getAdminUserRetention, updateAdminUserRetention } from "../../api/adminApi";
import {
  RETENTION_FELDER, RETENTION_TEXTE as T, normalizeRetention, parseRetentionForm, retentionForm, retentionMeta, retentionSatz,
} from "../../utils/retentionView.mjs";

/* ── Löschfrist eines Kunden (Kundendetail) ──────────────────────────────────
   Vertragsende eintragen und eine abgelaufene Frist mit Grund zurückstellen. Gerechnet und geprüft wird auf dem Server;
   hier wird nichts gelöscht. Eine abgelaufene Frist öffnet den Bereich von selbst. */
export function RetentionSection({ userId }) {
  const stand = useAdminAbschnitt(() => getAdminUserRetention(userId), normalizeRetention, T.ladeFehler, [userId]);
  const d = stand.daten;
  const [form, setForm] = useState(null);
  const [fehler, setFehler] = useState({});
  const [busy, setBusy] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const laeuft = useRef(false);
  useEffect(() => { if (d) setForm(retentionForm(d)); }, [d]);

  const aendern = (feld, wert) => {
    setForm((f) => ({ ...f, [feld]: wert }));
    setFehler((x) => ({ ...x, [feld]: undefined }));
    setMeldung(null);
  };

  const speichern = async (e) => {
    e.preventDefault();
    if (laeuft.current) return;
    const p = parseRetentionForm(form);
    if (!p.ok) { setFehler({ [p.field]: p.error }); return; }
    laeuft.current = true;
    setBusy(true); setFehler({}); setMeldung(null);
    try {
      const r = await updateAdminUserRetention(userId, p.body);
      let b = null;
      try { b = await r.json(); } catch { b = null; }
      const neu = r.ok ? normalizeRetention(b) : null;
      if (neu) { stand.setzen(neu); setMeldung({ art: "success", text: T.gespeichert }); }
      else if (r.status === 400 && RETENTION_FELDER.includes(b?.field) && typeof b.error === "string") setFehler({ [b.field]: b.error });
      else setMeldung({ art: "error", text: typeof b?.error === "string" && r.status === 409 ? b.error : T.fehler });
    } catch {
      setMeldung({ art: "error", text: T.fehler });
    } finally {
      laeuft.current = false;
      setBusy(false);
    }
  };

  const [cls, label] = d ? retentionMeta(d) : [];
  return (
    <AdminDisclosureCard id="adm-loeschfrist" title={T.titel} summary={d ? <span className={`badge ${cls}`}>{label}</span> : null}
      attention={Boolean(stand.fehler) || Boolean(d?.due)}>
      <AdminAbschnittStand stand={stand} />
      {d && form && (
        <>
          <p className="adm-frist-satz">{retentionSatz(d)}</p>
          {meldung && (
            <div className={`alert ${meldung.art === "success" ? "alert-success" : "alert-error"}`} role={meldung.art === "success" ? "status" : "alert"}>{meldung.text}</div>
          )}
          {d.editable && (
            <form className="adm-frist-form" onSubmit={speichern} noValidate>
              <div className="adm-frist-felder">
                <div>
                  <DateField id="adm-frist-ende" label={T.ende} value={form.contractEndedOn} disabled={busy}
                    invalid={Boolean(fehler.contractEndedOn)} onChange={(v) => aendern("contractEndedOn", v)} />
                  {fehler.contractEndedOn && <p className="field-error" role="alert">{fehler.contractEndedOn}</p>}
                </div>
                <div>
                  <DateField id="adm-frist-bis" label={T.bis} value={form.holdUntil} disabled={busy}
                    invalid={Boolean(fehler.holdUntil)} onChange={(v) => aendern("holdUntil", v)} />
                  {fehler.holdUntil && <p className="field-error" role="alert">{fehler.holdUntil}</p>}
                </div>
                <div>
                  <div className="adm-filter-field">
                    <label htmlFor="adm-frist-grund">{T.grund}</label>
                    <select id="adm-frist-grund" value={form.holdReason} disabled={busy}
                      aria-invalid={fehler.holdReason ? "true" : undefined} aria-describedby={fehler.holdReason ? "adm-frist-grund-fehler" : undefined}
                      onChange={(e) => aendern("holdReason", e.target.value)}>
                      <option value="">{T.grundLeer}</option>
                      {d.holdReasons.map((h) => <option key={h.value} value={h.value}>{h.label}</option>)}
                    </select>
                  </div>
                  {fehler.holdReason && <p className="field-error" id="adm-frist-grund-fehler" role="alert">{fehler.holdReason}</p>}
                </div>
              </div>
              <p className="adm-support-hint">{T.hilfe}</p>
              <div className="adm-markup-actions">
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy} aria-busy={busy ? "true" : undefined}>
                  {busy ? T.speichert : T.speichern}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </AdminDisclosureCard>
  );
}

export default RetentionSection;
