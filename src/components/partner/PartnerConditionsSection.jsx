import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { SettingsSection } from "../dashboard/ProfileCardHead";
import { ErrorState, LoadingState } from "../ui/StateView";
import { KonditionenLevel, KonditionenVergleich } from "../common/KonditionenVergleich";
import { PartnerRows } from "./PartnerRows";
import { decidePartnerConditionOffer, getPartnerConditions } from "../../api/partnerApi";
import { usePartnerData } from "../../hooks/usePartnerData";
import { dateDE } from "../../utils/formatters";
import { formatIsoDate } from "../../utils/salesPartnerView.mjs";
import {
  CONDITION_TEXTS,
  PARTNER_CONDITION_TEXTS as T,
  acceptedSentence,
  consentSentence,
  decisionBody,
  effectSentence,
  normalizeConditions,
  offerStatusIn,
  offerStatusMeta,
  offerTitle,
  partnerDecisionError,
  termsRows,
} from "../../utils/partnerConditionsView.mjs";

export const CONDITIONS_ANCHOR = "spp-conditions";

function Marke({ offer }) {
  const [cls, label] = offerStatusMeta(offer, { partner: true });
  return <span className={`badge ${cls}`}>{label}</span>;
}

/* Das offene Angebot mit der Entscheidung. Die Zustimmung ist nie vorausgewählt, und ein Neuladen der Fassung beginnt
   wieder ohne Haken (key = Prüfsumme der Fassung). Ablehnen fragt einmal nach. */
function OffenesAngebot({ offer, current, busy, onDecide }) {
  const [zugestimmt, setZugestimmt] = useState(false);
  const [fehlt, setFehlt] = useState(false);
  const [ablehnen, setAblehnen] = useState(false);
  const haken = useRef(null);
  const nachfrage = useRef(null);
  useEffect(() => { if (ablehnen) nachfrage.current?.focus(); }, [ablehnen]);

  const annehmen = () => {
    if (!zugestimmt) { setFehlt(true); haken.current?.focus(); return; }
    onDecide("accepted");
  };

  return (
    <div className="kon-block" id="spp-condition-offer" data-fassung={offer.version}>
      <div className="kon-kopf"><h3 className="kon-titel">{T.offerTitle}</h3><Marke offer={offer} /></div>
      <p className="kon-text">{offer.acceptable ? `${offerTitle(offer)}. ${effectSentence(offer.effectiveFrom)}` : T.startPassed}</p>
      <KonditionenVergleich id="spp-condition-offer-diff" from={current || offer.previousTerms} atStart={offer.previousTerms} to={offer.proposedTerms}
        effectiveFrom={offer.effectiveFrom} caption="Ihre heutigen und die angebotenen Konditionen" />
      <KonditionenLevel terms={offer.proposedTerms} />
      {offer.acceptable && !ablehnen && (
        <>
          <p className="kon-text">{T.free} {T.agreementNote}</p>
          <label className="spp-zustimmung-satz">
            <input type="checkbox" id="spp-condition-consent" ref={haken} checked={zugestimmt} disabled={busy}
              aria-invalid={fehlt ? "true" : undefined} aria-describedby={fehlt ? "spp-condition-consent-error" : undefined}
              onChange={(e) => { setZugestimmt(e.target.checked); setFehlt(false); }} />
            <span>{consentSentence(offer)}</span>
          </label>
          {fehlt && <span className="field-error" id="spp-condition-consent-error" role="alert">{T.consentRequired}</span>}
          <div className="kon-aktionen">
            <button type="button" className="btn btn-primary" id="spp-condition-accept" onClick={annehmen} disabled={busy}
              aria-busy={busy ? "true" : undefined}>{T.accept}</button>
            <button type="button" className="btn btn-outline" id="spp-condition-decline" onClick={() => setAblehnen(true)} disabled={busy}>{T.decline}</button>
          </div>
        </>
      )}
      {offer.acceptable && ablehnen && (
        <div className="kon-block" id="spp-condition-decline-ask" role="group" aria-labelledby="spp-condition-decline-text" tabIndex={-1} ref={nachfrage}>
          <p className="kon-text" id="spp-condition-decline-text">{T.declineAsk}</p>
          <div className="kon-aktionen">
            <button type="button" className="btn btn-primary" id="spp-condition-decline-confirm" onClick={() => onDecide("declined")} disabled={busy}
              aria-busy={busy ? "true" : undefined}>{T.declineConfirm}</button>
            <button type="button" className="btn btn-outline" onClick={() => setAblehnen(false)} disabled={busy}>{T.back}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Partnerportal · Konto · Konditionen ─────────────────────────────────────
   Geltende Konditionen, vereinbarte künftige Fassungen, ein offenes Angebot und der Verlauf. Ansehen ist keine
   Zustimmung: Entschieden wird nur über die beiden Schaltflächen, gesendet wird genau die angezeigte Fassung (Version und
   Prüfsumme). Weist der Server sie zurück, weil sich etwas geändert hat, lädt der Stand neu. Reißt die Verbindung ab,
   sagt der neu geladene Stand, ob die Entscheidung gespeichert ist. Die Rückmeldung erscheint erst mit dem neuen Stand,
   bis dahin bleiben die Schaltflächen gesperrt. `onDecided` lädt die Übersicht nach. */
export function PartnerConditionsSection({ onDecided }) {
  const { loading, error, data, reload } = usePartnerData((opts) => getPartnerConditions(opts), normalizeConditions, [], T.loadError);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const inFlight = useRef(false);
  const abschnitt = useRef(null);
  const titel = useRef(null);
  const { hash } = useLocation();
  const geladen = data !== null;
  // Hinweis der Übersicht: dieser Abschnitt steht unter den Abrechnungsdaten — sobald er da ist, einmal hinspringen.
  useEffect(() => {
    if (!geladen || hash !== `#${CONDITIONS_ANCHOR}`) return;
    abschnitt.current?.scrollIntoView({ block: "start" });
    titel.current?.focus({ preventScroll: true });
  }, [geladen, hash]);

  const entscheide = async (offer, decision) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    const erfolg = { type: "success", text: decision === "accepted" ? acceptedSentence(offer) : T.declined };
    let meldung = null;
    try {
      const r = await decidePartnerConditionOffer(offer.id, decision, decisionBody(offer, decision));
      if (r.status === 401 || r.status === 403) return;
      let body = null;
      try { body = await r.json(); } catch { body = null; }
      meldung = r.ok ? erfolg : { type: "error", text: partnerDecisionError(body) };
    } catch {
      let stand = null;
      try {
        const r = await getPartnerConditions();
        if (r.ok) stand = offerStatusIn(normalizeConditions(await r.json()), offer.id);
      } catch { stand = null; }
      meldung = stand === decision ? erfolg : { type: "error", text: stand ? T.notSaved : T.unknown };
    } finally {
      await reload();
      inFlight.current = false;
      setBusy(false);
      setMessage(meldung);
      onDecided?.();
      // Die Rückmeldung steht oben im Abschnitt, entschieden wurde weiter unten.
      abschnitt.current?.scrollIntoView({ block: "start" });
      titel.current?.focus({ preventScroll: true });
    }
  };

  let inhalt;
  if (loading && !data) {
    inhalt = <LoadingState text={T.loading} />;
  } else if (error || !data) {
    inhalt = <ErrorState title={error || T.loadError} action={<button type="button" className="btn btn-primary btn-sm" onClick={reload}>Erneut versuchen</button>} />;
  } else {
    const o = data.openOffer;
    const frueher = data.history.filter((h) => h.status !== "offered");
    inhalt = (
      <>
        {o && <OffenesAngebot key={`${o.id}-${o.termsSha256}`} offer={o} current={data.current} busy={busy} onDecide={(d) => entscheide(o, d)} />}
        <div className="kon-block" id="spp-condition-current">
          <h3 className="kon-titel">{T.currentTitle}</h3>
          {data.currentVersion && <p className="kon-text">{`Vereinbarte Fassung ${data.currentVersion.version}, gültig ab ${formatIsoDate(data.currentVersion.effectiveFrom)}.`}</p>}
          {data.current ? <div><PartnerRows items={termsRows(data.current)} idPrefix="spp-condition" /></div> : <p className="kon-text">{T.none}</p>}
          <KonditionenLevel terms={data.current} title="Ihre Kunden- und Paket-Level" />
        </div>
        {data.upcoming.map((u) => (
          <div className="kon-block" key={u.id} data-vereinbart={u.version}>
            <div className="kon-kopf"><h3 className="kon-titel">{offerTitle(u)}</h3><Marke offer={u} /></div>
            <p className="kon-text">{effectSentence(u.effectiveFrom)}</p>
            <KonditionenVergleich from={u.previousTerms} to={u.proposedTerms} fromLabel={CONDITION_TEXTS.before} toLabel={CONDITION_TEXTS.agreed} caption={`Vereinbarte Fassung ${u.version}`} />
          </div>
        ))}
        {frueher.length > 0 && (
          <div className="kon-block" id="spp-condition-history">
            <h3 className="kon-titel">Bisherige Angebote</h3>
            <ul className="kon-verlauf">
              {frueher.map((h) => (
                <li key={h.id}>
                  <details className="kon-level">
                    <summary>{`${offerTitle(h)}: ${offerStatusMeta(h, { partner: true })[1]}${h.closedAt ? ` am ${dateDE(h.closedAt)}` : ""}`}</summary>
                    <KonditionenVergleich from={h.previousTerms} to={h.proposedTerms} fromLabel={CONDITION_TEXTS.before}
                      toLabel={h.status === "accepted" ? CONDITION_TEXTS.agreed : undefined} caption={`Vergleich der Fassung ${h.version}`} />
                    <KonditionenLevel terms={h.proposedTerms} />
                  </details>
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    );
  }

  return (
    <SettingsSection title={T.title} subtitle={T.subtitle} id={CONDITIONS_ANCHOR} className="profile-card--sprungziel" abschnittRef={abschnitt} titelRef={titel}>
      <div className="profile-section-body">
        {message && (
          <div className={`alert ${message.type === "success" ? "alert-success" : "alert-error"}`} id="spp-condition-message"
            role={message.type === "success" ? "status" : "alert"}>{message.text}</div>
        )}
        {inhalt}
      </div>
    </SettingsSection>
  );
}

export default PartnerConditionsSection;
