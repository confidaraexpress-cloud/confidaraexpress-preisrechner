import React, { useRef, useState, useSyncExternalStore } from "react";
import { forgetReferrals, referralNoticeState, referralRetentionDays, rememberReferral, subscribeReferral } from "../../utils/referralCapture.mjs";
import { referralNoticeView } from "../../utils/referralNotice.mjs";

/* Empfehlungshinweis über dem Registrierungsformular: wem das Konto zugeordnet wird und ob der Browser die Empfehlung
   für später speichern darf. Erscheint, wenn ein Code vorliegt und zuordnet (utils/referralCapture.mjs): beim Kunden nur
   mit Freigabe des Servers, beim Partner immer — ohne Freigabe dann ohne die Frage nach der Speicherung. Gespeichert wird
   ausschließlich nach „Empfehlung speichern“. */
export function ReferralNotice({ kind }) {
  const state = useSyncExternalStore(subscribeReferral, () => referralNoticeState(kind));
  const [deleted, setDeleted] = useState(false);
  const kasten = useRef(null);
  const view = referralNoticeView({ kind, state, days: referralRetentionDays(), deleted });
  if (!view) return null;

  const waehlen = (action) => {
    setDeleted(action === "forget" && state === "remembered");
    if (action === "remember") rememberReferral(kind); else forgetReferrals();
    // Der gedrückte Knopf verschwindet; ohne Ziel fiele der Fokus an den Seitenanfang. Mit der Maus bleibt er im
    // Formular (onMouseDown), damit das leere erste Feld nicht wegen dieser Wahl seinen Fehler meldet.
    if (kasten.current?.contains(document.activeElement)) kasten.current.focus();
  };

  return (
    <div className="auth-alert auth-alert-info auth-referral" id="auth-referral" role="group" aria-label="Empfehlung" tabIndex={-1} ref={kasten}>
      {view.lead && <p>{view.lead}</p>}
      <p role="status" id="auth-referral-status">{view.text}</p>
      {view.actions.length > 0 && (
        <div className="auth-referral-aktionen">
          {view.actions.map((a) => (
            <button key={a.action} type="button" className="auth-referral-btn"
              onMouseDown={(e) => e.preventDefault()} onClick={() => waehlen(a.action)}>{a.label}</button>
          ))}
        </div>
      )}
    </div>
  );
}
