import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { KundenbereichLink } from "../components/common/KundenbereichLink";
import { useAuth } from "../context/AuthContext";
import { useCeBereich } from "../hooks/useCeBereich";
import { BrandLogo } from "../components/ui/BrandLogo";
import { Icon } from "../components/ui/Icon";
import { acceptPartnerAgreement, getSalesPartnerAgreement } from "../api/partnerApi";
import { isSalesPartner } from "../utils/roleLanding.mjs";
import { mapAuthThrownError } from "../utils/authErrors.mjs";
import { PARTNER_ANMELDE_TEXT, PARTNER_LOGIN_PATH, PARTNER_PORTAL_PATH } from "../utils/partnerAnmeldung.mjs";
import { agreementValidityLabel, agreementVersionLabel, formatDateTime } from "../utils/salesPartnerAgreement.mjs";
import {
  ZUSTIMMUNG_TEXT as T, vereinbarungsStand, zustimmungsAntwort, zustimmungsBody, zustimmungsFehler, zustimmungsSatz,
} from "../utils/partnerVereinbarung.mjs";

/* ── Nachträgliche Zustimmung /partner/vereinbarung ─────────────────────────────────────────────────────────────────
   Für wartende Bewerber, öffentlich wie die Anmeldung und auf derselben Bühne (partner.css, partner-nacht.css). Links
   die Fassung, um die es geht, mit dem Weg zum Text; rechts der Nachweis (E-Mail, Passwort) und die aktive Zustimmung.
   Das Formular gibt es nur, wenn der Server eine veröffentlichte Fassung samt Dokument nennt. Zugangsdaten bleiben im
   Zustand der Seite und werden nach der Antwort verworfen. */

async function jsonOderNull(r) {
  try { return await r.json(); } catch { return null; }
}

export default function PartnerVereinbarungPage() {
  useCeBereich("partner");
  const { authed, user } = useAuth();
  const uid = useId();
  const [stand, setStand] = useState({ phase: "laedt", agreement: null });
  const [email, setEmail] = useState("");
  const [passwort, setPasswort] = useState("");
  const [zugestimmt, setZugestimmt] = useState(false);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState(null); // { feld, text }
  const [beleg, setBeleg] = useState(null);
  const lauf = useRef(0);
  const inFlight = useRef(false);
  const felder = { email: useRef(null), password: useRef(null), zustimmung: useRef(null) };
  const ergebnisRef = useRef(null);

  const laden = useCallback(async () => {
    const nr = ++lauf.current;
    setStand({ phase: "laedt", agreement: null });
    let neu = { phase: "fehler", agreement: null };
    try {
      const r = await getSalesPartnerAgreement();
      if (r.ok) neu = vereinbarungsStand(await jsonOderNull(r));
    } catch { /* bleibt Ladefehler */ }
    if (nr === lauf.current) setStand(neu);
  }, []);

  useEffect(() => {
    laden();
    return () => { lauf.current += 1; };
  }, [laden]);

  useEffect(() => {
    const bisher = document.title;
    document.title = `${T.seitentitel} | ConfidaraExpress`;
    return () => { document.title = bisher; };
  }, []);
  useEffect(() => { if (beleg) ergebnisRef.current?.focus(); }, [beleg]);

  // Wer im Portal angemeldet ist, ist freigeschaltet; seine Fassung steht dort unter „Konto“.
  if (authed && isSalesPartner(user)) return <Navigate to={PARTNER_PORTAL_PATH} replace />;

  const fassung = stand.agreement;
  const gueltig = fassung ? agreementValidityLabel(fassung) : null;
  const idFehler = `${uid}-fehler`;
  const beschreibt = (feld) => (fehler && (fehler.feld === feld || (feld !== "zustimmung" && fehler.feld === null)) ? idFehler : undefined);
  // Eine Korrektur nimmt die Meldung ihres Felds weg; eine Meldung zur ganzen Zustimmung bleibt bis zum nächsten Absenden.
  const korrigiert = (feld) => setFehler((f) => (f?.feld === feld ? null : f));
  const melden = (f) => {
    setFehler(f);
    if (f.feld) felder[f.feld].current?.focus();
  };

  const absenden = async (e) => {
    e.preventDefault();
    if (inFlight.current || !fassung) return;
    setFehler(null);
    const fehlt = zustimmungsFehler({ email, password: passwort, zugestimmt });
    if (fehlt) { melden(fehlt); return; }
    inFlight.current = true; setLaeuft(true);
    try {
      const r = await acceptPartnerAgreement(zustimmungsBody({ email, password: passwort, version: fassung.version }));
      const antwort = zustimmungsAntwort(r.status, await jsonOderNull(r));
      if (antwort.art === "gespeichert") {
        setPasswort(""); setZugestimmt(false); setBeleg(antwort);
      } else if (antwort.art === "nichtVerfuegbar") {
        setPasswort(""); setZugestimmt(false); setStand({ phase: "keine", agreement: null });
      } else if (antwort.art === "andereFassung") {
        // Die Zustimmung gilt nur für die gezeigte Fassung: neu laden, Häkchen weg.
        setZugestimmt(false); setFehler({ feld: null, text: T.andereFassung });
        await laden();
      } else {
        melden({ feld: antwort.feld, text: antwort.text });
      }
    } catch (err) {
      setFehler({ feld: null, text: mapAuthThrownError(err) });
    } finally {
      inFlight.current = false; setLaeuft(false);
    }
  };

  let blatt;
  if (beleg) {
    const am = formatDateTime(beleg.acceptedAt);
    blatt = (
      <div className="spp-anmeldung-form" id="spp-zustimmung-fertig">
        <h2 className="spp-anmeldung-titel" id={`${uid}-titel`} ref={ergebnisRef} tabIndex={-1}>{T.fertigTitel}</h2>
        <p className="spp-anmeldung-text" role="status">{beleg.bereits ? T.fertigBereits : T.fertig}</p>
        <dl className="spp-zustimmung-beleg">
          <div><dt>{T.dokument}</dt><dd>{agreementVersionLabel(beleg.version)}</dd></div>
          {am !== "—" && <div><dt>Zugestimmt am</dt><dd>{am}</dd></div>}
        </dl>
      </div>
    );
  } else if (stand.phase === "bereit") {
    blatt = (
      <form className="spp-anmeldung-form" id="spp-zustimmung-form" onSubmit={absenden} noValidate>
        <h2 className="spp-anmeldung-titel" id={`${uid}-titel`}>{T.titel}</h2>
        <p className="spp-anmeldung-text">{T.text}</p>
        {fehler && <p className="spp-anmeldung-fehler" id={idFehler} role="alert">{fehler.text}</p>}
        <label className="spp-anmeldung-label" htmlFor="spp-zustimmung-email">{T.email}</label>
        <input id="spp-zustimmung-email" ref={felder.email} className="spp-anmeldung-input" type="email" inputMode="email"
          autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254} value={email} required
          onChange={(e) => { setEmail(e.target.value); korrigiert("email"); }} aria-describedby={beschreibt("email")} />
        <label className="spp-anmeldung-label" htmlFor="spp-zustimmung-passwort">{T.passwort}</label>
        <input id="spp-zustimmung-passwort" ref={felder.password} className="spp-anmeldung-input" type="password"
          autoComplete="current-password" maxLength={128} value={passwort} required
          onChange={(e) => { setPasswort(e.target.value); korrigiert("password"); }} aria-describedby={beschreibt("password")} />
        <label className="spp-zustimmung-satz">
          <input id="spp-zustimmung-haken" ref={felder.zustimmung} type="checkbox" checked={zugestimmt} required
            onChange={(e) => { setZugestimmt(e.target.checked); korrigiert("zustimmung"); }} aria-invalid={fehler?.feld === "zustimmung" ? "true" : undefined}
            aria-describedby={beschreibt("zustimmung")} />
          <span>{zustimmungsSatz(fassung.version)}</span>
        </label>
        <button type="submit" className="spp-anmeldung-cta" id="spp-zustimmung-senden" disabled={laeuft} aria-busy={laeuft ? "true" : undefined}>
          {laeuft ? T.laeuft : T.absenden}
        </button>
      </form>
    );
  } else if (stand.phase === "laedt") {
    blatt = (
      <div className="spp-anmeldung-form" aria-busy="true">
        <h2 className="spp-anmeldung-titel" id={`${uid}-titel`}>{T.titel}</h2>
        <p className="spp-anmeldung-text" role="status">{T.laedt}</p>
      </div>
    );
  } else if (stand.phase === "fehler") {
    blatt = (
      <div className="spp-anmeldung-form" id="spp-zustimmung-ladefehler">
        <h2 className="spp-anmeldung-titel" id={`${uid}-titel`}>{T.ladefehlerTitel}</h2>
        <p className="spp-anmeldung-text" role="alert">{T.ladefehler}</p>
        <button type="button" className="spp-anmeldung-cta" id="spp-zustimmung-erneut" onClick={laden}>{T.erneut}</button>
      </div>
    );
  } else {
    // Keine veröffentlichte Fassung oder keine mit Dokument: es gibt nichts, dem jemand zustimmen könnte.
    blatt = (
      <div className="spp-anmeldung-form" id="spp-zustimmung-keine">
        <h2 className="spp-anmeldung-titel" id={`${uid}-titel`}>{T.keineTitel}</h2>
        <p className="spp-anmeldung-text" role="status">{T.keine}</p>
      </div>
    );
  }

  return (
    <div className="spp-anmeldung">
      <main className="spp-anmeldung-mitte">
        <div className="spp-anmeldung-buehne">
          <div className="spp-anmeldung-kopf">
            <BrandLogo variant="lockup" tone="reverse" className="spp-anmeldung-marke"
              sub={<span className="spp-brand-tag">{PARTNER_ANMELDE_TEXT.bereich}</span>} />
          </div>
          <div className="spp-anmeldung-intro">
            <h1 className="spp-anmeldung-buehnentitel spp-zustimmung-buehnentitel">{T.seitentitel}</h1>
            <p className="spp-anmeldung-buehnentext">{T.einleitung}</p>
            {stand.phase === "bereit" && (
              <KundenbereichLink to="/partnervereinbarung" target="_blank" rel="noopener noreferrer"
                className="spp-zustimmung-dokument" id="spp-zustimmung-dokument">
                <span className="spp-zustimmung-dokument-text">
                  <span className="spp-zustimmung-dokument-titel">{T.lesen}</span>
                  <span className="spp-zustimmung-dokument-stand">
                    <span>{agreementVersionLabel(fassung.version)}</span>
                    {gueltig && <span>{gueltig}</span>}
                  </span>
                </span>
                <Icon n="external" s={18} />
                <span className="sr-only">{T.neuerTab}</span>
              </KundenbereichLink>
            )}
          </div>
          <div className="spp-anmeldung-blatt">
            <section className="spp-anmeldung-panel" aria-labelledby={`${uid}-titel`}>
              {blatt}
              <p className="spp-anmeldung-fuss">
                {T.zurAnmeldungFrage} <Link to={PARTNER_LOGIN_PATH}>{T.zurAnmeldung}</Link>
              </p>
            </section>
          </div>
        </div>
      </main>
      <nav className="spp-anmeldung-recht" aria-label="Rechtliches">
        <KundenbereichLink to="/impressum">Impressum</KundenbereichLink>
        <KundenbereichLink to="/datenschutz">Datenschutz</KundenbereichLink>
      </nav>
    </div>
  );
}
