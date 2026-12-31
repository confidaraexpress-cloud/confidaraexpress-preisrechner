import React, { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { SettingsSection } from "../dashboard/ProfileCardHead";
import { ErrorState, LoadingState } from "../ui/StateView";
import { PartnerRows } from "./PartnerRows";
import { agreementDocumentUrl, decidePartnerAgreement, getPartnerAgreement } from "../../api/partnerApi";
import { usePartnerData } from "../../hooks/usePartnerData";
import { EXTERNAL_LINK_REL, EXTERNAL_LINK_TARGET } from "../../utils/externalLink.mjs";
import { zustimmungsSatz } from "../../utils/partnerVereinbarung.mjs";
import {
  AGREEMENT_TEXTS,
  agreementValidityLabel,
  agreementVersionLabel,
  partnerAgreementDocumentPath,
  partnerAgreementMissingText,
  partnerAgreementRows,
} from "../../utils/salesPartnerAgreement.mjs";
import {
  AGREEMENT_OFFER_TEXTS as T,
  agreementDecisionBody,
  agreementDecisionIn,
  agreementDecisionOutcome,
  agreementOfferMeta,
  agreementOfferText,
  agreementSavedText,
  declineQuestion,
  historyText,
  normalizeAgreementState,
} from "../../utils/partnerAgreementOffer.mjs";

export const AGREEMENT_ANCHOR = "spp-agreement-section";

// Ein registriertes Dokument in einem neuen Tab; ohne Pfad auf diese API kein Link. `fassung` nur, wo mehrere Links stehen.
function Dokumentlink({ path, id, fassung = null }) {
  const url = agreementDocumentUrl(path);
  if (!url) return null;
  return (
    <a className="btn btn-outline btn-sm" id={id} href={url} target={EXTERNAL_LINK_TARGET} rel={EXTERNAL_LINK_REL}>
      {AGREEMENT_TEXTS.open}
      <span className="sr-only"> {fassung ? `${agreementVersionLabel(fassung)} ` : ""}{AGREEMENT_TEXTS.opensInNewTab}</span>
    </a>
  );
}

/* Die angebotene Folgefassung mit der Entscheidung, im Muster des Konditionsangebots: Die Zustimmung ist nie vorausgewählt,
   eine andere Fassung und der Stand nach einer Ablehnung beginnen wieder ohne Haken (key), Ablehnen fragt einmal nach.
   Nach einer Ablehnung bleibt nur die Zustimmung. */
function Folgefassung({ offered, acceptedVersion, busy, onDecide }) {
  const [zugestimmt, setZugestimmt] = useState(false);
  const [fehlt, setFehlt] = useState(false);
  const [ablehnen, setAblehnen] = useState(false);
  const haken = useRef(null);
  const nachfrage = useRef(null);
  useEffect(() => { if (ablehnen) nachfrage.current?.focus(); }, [ablehnen]);
  const [cls, label] = agreementOfferMeta(offered);
  const gueltig = agreementValidityLabel(offered);

  const annehmen = () => {
    if (!zugestimmt) { setFehlt(true); haken.current?.focus(); return; }
    onDecide("accepted");
  };

  return (
    <div className="kon-block" id="spp-agreement-offer" data-fassung={offered.version}>
      <div className="kon-kopf"><h3 className="kon-titel">{T.title}</h3><span className={`badge ${cls}`}>{label}</span></div>
      <p className="kon-text">{`${agreementVersionLabel(offered.version)}.${gueltig ? ` ${gueltig}.` : ""} ${agreementOfferText(offered, acceptedVersion)}`}</p>
      <div className="kon-aktionen"><Dokumentlink path={offered.documentPath} id="spp-agreement-offer-document" fassung={offered.version} /></div>
      {ablehnen && !offered.declinedAt ? (
        <div className="kon-block" id="spp-agreement-decline-ask" role="group" aria-labelledby="spp-agreement-decline-text" tabIndex={-1} ref={nachfrage}>
          <p className="kon-text" id="spp-agreement-decline-text">{declineQuestion(acceptedVersion)}</p>
          <div className="kon-aktionen">
            <button type="button" className="btn btn-primary" id="spp-agreement-decline-confirm" onClick={() => onDecide("declined")} disabled={busy}
              aria-busy={busy ? "true" : undefined}>{T.declineConfirm}</button>
            <button type="button" className="btn btn-outline" onClick={() => setAblehnen(false)} disabled={busy}>{T.back}</button>
          </div>
        </div>
      ) : (
        <>
          <label className="spp-zustimmung-satz">
            <input type="checkbox" id="spp-agreement-consent" ref={haken} checked={zugestimmt} disabled={busy}
              aria-invalid={fehlt ? "true" : undefined} aria-describedby={fehlt ? "spp-agreement-consent-error" : undefined}
              onChange={(e) => { setZugestimmt(e.target.checked); setFehlt(false); }} />
            <span>{zustimmungsSatz(offered.version)}</span>
          </label>
          {fehlt && <span className="field-error" id="spp-agreement-consent-error" role="alert">{T.consentRequired}</span>}
          <div className="kon-aktionen">
            <button type="button" className="btn btn-primary" id="spp-agreement-accept" onClick={annehmen} disabled={busy}
              aria-busy={busy ? "true" : undefined}>{T.accept}</button>
            {!offered.declinedAt && (
              <button type="button" className="btn btn-outline" id="spp-agreement-decline" onClick={() => setAblehnen(true)} disabled={busy}>{T.decline}</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ── Partnerportal · Konto · Vereinbarung ────────────────────────────────────
   Die Vertriebspartnervereinbarung, der der Partner zugestimmt hat: Fassung,
   Zeitpunkt der Zustimmung und das registrierte Dokument dieser Fassung —
   genau der Dokumentpfad des Servers, geöffnet in einem neuen Tab. Fehlt das
   Dokument, sagt die Fläche das, statt einen Ort zu raten — beim
   Pre-Live-Testkonto mit dem Satz, dass keine rechtsverbindliche
   Vereinbarung hinterlegt ist.

   Bietet der Server eine Folgefassung an, steht sie darüber. Ansehen ist keine
   Zustimmung: Entschieden wird nur über die Schaltflächen, gesendet wird genau
   die angezeigte Fassung. Nach jeder Antwort lädt der Stand neu; bei einem
   offenen Ausgang sagt er, ob die Entscheidung gespeichert ist. Der Verlauf
   erscheint ab dem zweiten Eintrag — der erste steht schon als geltende Fassung
   da. `onDecided` lädt die Übersicht nach. */
export function PartnerAgreementSection({ onDecided }) {
  const { loading, error, data, reload } = usePartnerData(
    (opts) => getPartnerAgreement(opts), normalizeAgreementState, [], AGREEMENT_TEXTS.accountLoadError,
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const inFlight = useRef(false);
  const abschnitt = useRef(null);
  const titel = useRef(null);
  const { hash } = useLocation();
  const geladen = data !== null;
  // Hinweis der Übersicht: sobald der Abschnitt da ist, einmal hinspringen.
  useEffect(() => {
    if (!geladen || hash !== `#${AGREEMENT_ANCHOR}`) return;
    abschnitt.current?.scrollIntoView({ block: "start" });
    titel.current?.focus({ preventScroll: true });
  }, [geladen, hash]);

  const entscheide = async (offered, decision) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    let ergebnis = { kind: "unclear" };
    try {
      const r = await decidePartnerAgreement(decision, agreementDecisionBody(offered, decision));
      if (r.status === 401 || r.status === 403) return;   // zentrale Abmeldung
      let body = null;
      try { body = await r.json(); } catch { body = null; }
      ergebnis = agreementDecisionOutcome(r.status, body, offered, decision);
    } catch { /* keine Antwort: Der Ausgang ist offen. */ }
    if (ergebnis.kind === "unclear") {
      let stand = null;
      try {
        const r = await getPartnerAgreement();
        if (r.ok) stand = normalizeAgreementState(await r.json());
      } catch { stand = null; }
      ergebnis = agreementDecisionIn(stand, offered.version) === decision ? { kind: "saved", already: false }
        : { kind: "error", text: stand ? T.notSaved : T.unknown };
    }
    await reload();
    inFlight.current = false;
    setBusy(false);
    setMessage(ergebnis.kind === "saved" ? { type: "success", text: agreementSavedText(offered.version, decision, ergebnis.already) }
      : { type: "error", text: ergebnis.text });
    onDecided?.();
    // Die Rückmeldung steht oben im Abschnitt, entschieden wurde weiter unten.
    abschnitt.current?.scrollIntoView({ block: "start" });
    titel.current?.focus({ preventScroll: true });
  };

  let inhalt;
  if (loading && !data) {
    inhalt = <LoadingState text="Vertragsangaben werden geladen …" />;
  } else if (error || !data) {
    inhalt = (
      <ErrorState
        title={error || AGREEMENT_TEXTS.accountLoadError}
        action={<button type="button" className="btn btn-primary btn-sm" onClick={reload}>Erneut versuchen</button>}
      />
    );
  } else {
    const o = data.offered;
    const dokument = partnerAgreementDocumentPath(data);
    inhalt = (
      <>
        {o && <Folgefassung key={`${o.version}-${o.documentSha256}-${o.declinedAt}`} offered={o} acceptedVersion={data.acceptedVersion} busy={busy} onDecide={(d) => entscheide(o, d)} />}
        <div className="kon-block">
          {o && <h3 className="kon-titel">{T.currentTitle}</h3>}
          <div>
            <PartnerRows items={partnerAgreementRows(data)} idPrefix="spp-agreement" />
            {dokument ? (
              <div className="spp-section-actions"><Dokumentlink path={dokument} id="spp-agreement-document" /></div>
            ) : (
              <p className="spp-hint" id={data.preliveTest ? "spp-agreement-prelive" : "spp-agreement-no-document"}>
                {partnerAgreementMissingText(data)}
              </p>
            )}
          </div>
        </div>
        {data.history.length > 1 && (
          <div className="kon-block" id="spp-agreement-history">
            <h3 className="kon-titel">{T.historyTitle}</h3>
            <ul className="kon-verlauf">
              {data.history.map((h, i) => (
                <li key={`${h.version}-${i}`} className="kon-kopf">
                  <span className="kon-text">{historyText(h)}</span>
                  {h.inForce && <span className="badge badge-green">{T.inForce}</span>}
                  <Dokumentlink path={h.documentPath} fassung={h.version} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </>
    );
  }

  return (
    <SettingsSection title="Vereinbarung" subtitle="Ihre Vertriebspartnervereinbarung" id={AGREEMENT_ANCHOR}
      className="profile-card--sprungziel" abschnittRef={abschnitt} titelRef={titel}>
      <div className="profile-section-body" id="spp-agreement">
        {message && (
          <div className={`alert ${message.type === "success" ? "alert-success" : "alert-error"}`} id="spp-agreement-message"
            role={message.type === "success" ? "status" : "alert"}>{message.text}</div>
        )}
        {inhalt}
      </div>
    </SettingsSection>
  );
}

export default PartnerAgreementSection;
