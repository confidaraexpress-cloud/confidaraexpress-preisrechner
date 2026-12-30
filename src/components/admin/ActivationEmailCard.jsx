import React, { useEffect, useRef, useState } from "react";
import { resendAdminActivationEmail } from "../../api/adminApi";
import {
  ACTIVATION_EMAIL_TEXT as T, activationEmailButton, activationEmailDialog, activationEmailMessage, readActivationEmail,
} from "../../utils/adminActivationEmail.mjs";
import { ConfirmDialog } from "./ConfirmDialog";

const wann = new Intl.DateTimeFormat("de-DE", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
const zeitpunkt = (v) => `${wann.format(new Date(v))} Uhr`;

/* Stand der Aktivierungsmail und erneuter Versand. `antwort` ist die Detailantwort; ohne das Feld erscheint nichts. Der
   neue Stand kommt immer aus der Serverantwort (`onStand`) oder aus einem erneuten Laden (`onNeuLaden`). */
export function ActivationEmailCard({ userId, antwort, freigeschaltet, empfaenger, onStand, onNeuLaden }) {
  const mail = readActivationEmail(antwort);
  const [frage, setFrage] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [laedt, setLaedt] = useState(false);
  const [meldung, setMeldung] = useState(null);
  const unterwegs = useRef(false); // greift vor dem nächsten Zeichnen: Doppelklick, Enter und Klick
  const lebt = useRef(true);
  useEffect(() => { lebt.current = true; return () => { lebt.current = false; }; }, []);

  if (!mail) return null;

  const neuLaden = async () => {
    if (laedt || unterwegs.current) return;
    setLaedt(true); setMeldung(null);
    const ok = await onNeuLaden();
    if (!lebt.current) return;
    setLaedt(false);
    if (!ok) setMeldung({ type: "error", text: "Der Stand konnte nicht geladen werden. Bitte versuchen Sie es erneut." });
  };

  const senden = async () => {
    if (unterwegs.current || !mail.erneutMoeglich) return;
    unterwegs.current = true;
    setLaeuft(true); setMeldung(null);
    let status = null;
    let d = null;
    try {
      const r = await resendAdminActivationEmail(userId, { revision: mail.revision, confirm: mail.bestaetigung });
      status = r.status;
      try { d = await r.json(); } catch { d = null; }
    } catch { status = null; }
    if (d && Object.hasOwn(d, "activationEmail")) onStand(d.activationEmail);
    else if (status !== 401 && status !== 403 && status !== 429) await onNeuLaden();
    unterwegs.current = false;
    if (!lebt.current) return;
    setLaeuft(false); setFrage(false);
    if (status !== 401 && status !== 403) setMeldung(activationEmailMessage(status, d));
  };

  const dialog = activationEmailDialog(mail);
  const knopf = activationEmailButton(mail);
  return (
    <section className="adm-card adm-aktivmail" id="adm-user-activation-email" aria-labelledby="adm-aktivmail-titel">
      <h3 className="adm-card-head" id="adm-aktivmail-titel">{T.titel}</h3>
      <div className="adm-card-body">
        {meldung && (
          <div className={`alert alert-${meldung.type}`} role={meldung.type === "error" ? "alert" : "status"}>{meldung.text}</div>
        )}
        <div className="adm-danger-item">
          <div className="adm-danger-item-text">
            <p className="adm-aktivmail-stand"><span className={`badge ${mail.badge}`}>{mail.label}</span>
              {mail.uebergeben && <span className="adm-aktivmail-zeit">{mail.status === "sent" ? "am" : "Zuletzt übergeben am"} {zeitpunkt(mail.uebergeben)}</span>}
            </p>
            <p className="adm-danger-item-desc">{mail.text}</p>
            {mail.letzterVersuch && mail.status !== "sent" && (
              <p className="adm-danger-item-desc">Letzter Versuch am {zeitpunkt(mail.letzterVersuch)}</p>
            )}
            <p className="adm-support-hint">{T.erlaeuterung}</p>
          </div>
          <div className="adm-danger-item-action">
            <button type="button" className="btn btn-ghost btn-sm" onClick={neuLaden} disabled={laedt || laeuft} aria-busy={laedt ? "true" : undefined}>
              {T.aktualisieren}
            </button>
            {mail.erneutMoeglich && (
              <button type="button" className="btn btn-outline btn-sm" id="adm-aktivmail-senden" disabled={laeuft || laedt}
                onClick={() => { setMeldung(null); setFrage(true); }}>{knopf}</button>
            )}
          </div>
        </div>
        {!freigeschaltet && <p className="adm-support-hint">{T.nichtMoeglich}</p>}
      </div>
      {frage && (
        <ConfirmDialog
          title={dialog.titel}
          text={dialog.text}
          subline={empfaenger ? `An ${empfaenger}` : undefined}
          note="Der Versand wird protokolliert. Kontostand und Konditionen bleiben unverändert."
          confirmLabel={dialog.bestaetigen}
          irreversible={mail.bestaetigung}
          busy={laeuft}
          busyLabel={T.laeuft}
          onCancel={() => { if (!laeuft) setFrage(false); }}
          onConfirm={senden}
        />
      )}
    </section>
  );
}
