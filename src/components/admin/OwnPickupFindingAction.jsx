import React, { useEffect, useRef, useState } from "react";
import { recordAdminOwnPickupFinding } from "../../api/adminApi";
import { ConfirmDialog } from "./ConfirmDialog";
import { LATE_FINDING_OPTIONS, OWN_PICKUP_EXPOSURE_TEXT as T, lateFindingOutcome, lateFindingPayload } from "../../utils/adminOwnPickupView.mjs";

/* ── Rechnungsbefund zu einer Sendung mit eigener UPS-Tagesabholung nachtragen (2026-12-29) ────────────────
   Für eine Anbieterrechnung, die erst nach der Buchung kommt. Der Server prüft alles erneut, hält den Tarif an und meldet
   den Fall genau einmal. Kundenpreis, Rechnung und Buchung ändern sich nicht. */
export function OwnPickupFindingAction({ attemptId, shipmentId, onRecorded }) {
  const [offen, setOffen] = useState(false);
  const [art, setArt] = useState("");
  const [betrag, setBetrag] = useState("");
  const [fehler, setFehler] = useState("");
  const [laeuft, setLaeuft] = useState(false);
  const unterwegs = useRef(false);
  const lebt = useRef(true);
  useEffect(() => { lebt.current = true; return () => { lebt.current = false; }; }, []);

  const oeffnen = () => { setArt(""); setBetrag(""); setFehler(""); setOffen(true); };
  const speichern = async () => {
    if (unterwegs.current) return;
    const { body, error } = lateFindingPayload(art, betrag);
    if (error) { setFehler(error); return; }
    unterwegs.current = true; setLaeuft(true); setFehler("");
    try {
      const r = await recordAdminOwnPickupFinding(attemptId, body);
      const d = await r.json().catch(() => null);
      if (!lebt.current || r.status === 401 || r.status === 403) return;
      const ergebnis = lateFindingOutcome(r.status, d);
      if (!ergebnis.ok) { setFehler(ergebnis.text); return; }
      setOffen(false);
      onRecorded(ergebnis);
    } catch {
      if (lebt.current) setFehler(T.saveError);
    } finally {
      unterwegs.current = false;
      if (lebt.current) setLaeuft(false);
    }
  };

  const id = `adm-own-pickup-finding-${attemptId}`;
  return (
    <>
      <button type="button" className="btn btn-outline btn-sm" aria-label={`${T.record}: Sendung #${shipmentId}`} onClick={oeffnen}>{T.record}</button>
      {offen && (
        <ConfirmDialog title={T.dialogTitle} subline={`Sendung #${shipmentId}`} text={T.dialogText} confirmLabel={T.save} confirmId="adm-own-pickup-finding-save"
          busy={laeuft} onCancel={() => { if (!laeuft) setOffen(false); }} onConfirm={speichern}>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-art`}>{T.findingLabel}</label>
            <select className="field-input" id={`${id}-art`} value={art} disabled={laeuft}
              aria-invalid={fehler && !art ? true : undefined} aria-describedby={fehler ? `${id}-fehler` : undefined}
              onChange={(e) => { setArt(e.target.value); setFehler(""); }}>
              <option value="">Bitte wählen</option>
              {LATE_FINDING_OPTIONS.map(([wert, label]) => <option key={wert} value={wert}>{label}</option>)}
            </select>
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${id}-betrag`}>{T.amountLabel}</label>
            <input className="field-input" id={`${id}-betrag`} type="text" inputMode="decimal" autoComplete="off" value={betrag} disabled={laeuft}
              aria-describedby={fehler ? `${id}-fehler` : undefined} onChange={(e) => { setBetrag(e.target.value); setFehler(""); }} />
          </div>
          {fehler && <p className="field-error" id={`${id}-fehler`} role="alert">{fehler}</p>}
        </ConfirmDialog>
      )}
    </>
  );
}
