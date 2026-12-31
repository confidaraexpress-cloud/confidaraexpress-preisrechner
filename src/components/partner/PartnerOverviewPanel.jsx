import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ErrorState, LoadingState } from "../ui/StateView";
import { email, provision as provisionsMotiv, team as teamMotiv } from "../ui/raumsymbole.mjs";
import { PartnerGeldstufen } from "./PartnerGeldstufen";
import { PartnerFortschritt, PartnerKartentitel, PartnerSymbol } from "./PartnerKopf";
import { PartnerLinkCopy } from "./PartnerLinkCopy";
import { PartnerLetzteGutschriften } from "./PartnerLetzteGutschriften";
import { loadSalesPartnerPublicConfig } from "../../api/partnerApi";
import {
  BALANCE_TEXTS,
  MONEY_TERMS,
  MONEY_TERMS_TITLE,
  PARTNER_TEXTS,
  bonusProgress,
  commissionComposition,
  isFirstVisit,
  overviewBalance,
  overviewKpis,
  partnerTabSearch,
  teamKpi,
} from "../../utils/salesPartnerView.mjs";
import { LINK_TEXTS, partnerLinkStates } from "../../utils/salesPartnerLinks.mjs";
import { PARTNER_CONDITION_TEXTS, overviewOfferText } from "../../utils/partnerConditionsView.mjs";
import { AGREEMENT_OFFER_TEXTS, overviewAgreementText } from "../../utils/partnerAgreementOffer.mjs";
import { AGREEMENT_ANCHOR } from "./PartnerAgreementSection";
import { CONDITIONS_ANCHOR } from "./PartnerConditionsSection";

/* ── Partnerportal · Übersicht (Startseite) ──────────────────────────────────
   Rangfolge seit dem Betreiberauftrag 2026-11-22 (BERICHT D.3/D.4): zuerst der Verdienst des laufenden Monats als ein
   großes Element, darunter der Stand über alle Monate in vier Stufen (überschneidungsfrei, ihre Summe steht dabei) und
   „Noch auszuzahlen“ ohne bereits Ausgezahltes; ein älterer Server ohne diese Angaben behält „davon auszahlbar“.
   Daneben bzw. darunter „Kunden und Partner werben“ mit Teilen und Kopieren, dann die übrigen Kennzahlen, dann die
   Zusammensetzung des Satzes mit dem Weg zur nächsten Bonusstufe und die letzten Gutschriften mit PDF. Beim ersten
   Besuch (noch keine Kunden, kein Verdienst) stehen die Links vorn.

   Jeder Wert kommt aus GET /api/sales-partner/me/overview — die Oberfläche
   rechnet nichts nach; fehlende Werte stehen als „—", nie als 0. Die Größe des
   Teams zählt die Teamliste, die das Portal ohnehin lädt. Ob ein Link wirkt,
   sagt die öffentliche Konfiguration des Programms (GET
   /api/sales-partner/public-config, fail-closed): ohne sie gibt es keinen Link,
   sondern einen Hinweis und den Weg, es erneut zu versuchen. */

const ANSICHT_JE_KENNZAHL = { customers: "customers", team: "team" };

function LinkEintrag({ id, titel, zustand, knopf, teilen = null, primary = false }) {
  return (
    <li className="spp-link" id={id}>
      <span className="spp-link-label">{titel}</span>
      {zustand && zustand.ready ? (
        <>
          {zustand.hint && <span className="spp-link-purpose">{zustand.hint}</span>}
          <PartnerLinkCopy url={zustand.url} buttonLabel={knopf} shareLabel={teilen} primary={primary} />
        </>
      ) : (
        <span className="spp-hint spp-link-notice">{zustand ? zustand.notice : ""}</span>
      )}
    </li>
  );
}

// Eine offene Entscheidung: nur der Hinweis, entschieden wird im genannten Abschnitt des Kontos.
function OffeneEntscheidung({ id, titel, text, aktion, anker }) {
  return (
    <section className="ce-card spp-card spp-angebot" id={id} aria-labelledby={`${id}-title`}>
      <div>
        <h2 className="spp-card-title" id={`${id}-title`}>{titel}</h2>
        <p className="kon-text">{text}</p>
      </div>
      <Link className="btn btn-primary" id={`${id}-action`} replace
        to={{ pathname: "/partner", search: partnerTabSearch("account"), hash: `#${anker}` }}>{aktion}</Link>
    </section>
  );
}

// Eine Kennzahl; mit genau einem Ziel ist die ganze Karte EIN Link.
function Kennzahl({ k, symbol = null }) {
  const ansicht = ANSICHT_JE_KENNZAHL[k.key];
  const inhalt = (
    <>
      <span className="spp-kpi-label">{k.label}</span>
      <span className="spp-kpi-value">{k.value}</span>
      {k.hint && <span className="spp-kpi-hint">{k.hint}</span>}
      {k.detail && <span className="spp-kpi-hint spp-kpi-detail">{k.detail}</span>}
      {symbol}
    </>
  );
  return (
    <li className="spp-kpi-platz">
      {ansicht ? (
        <Link className="ce-card spp-kpi spp-kpi--ziel" data-kpi={k.key} replace
          to={{ pathname: "/partner", search: partnerTabSearch(ansicht) }}>{inhalt}</Link>
      ) : (
        <div className="ce-card spp-kpi" data-kpi={k.key}>{inhalt}</div>
      )}
    </li>
  );
}

export function PartnerOverviewPanel({ state, onRetry, team = null }) {
  // null = lädt noch; danach { ok, config } — ein Fehler ergibt keinen Link.
  const [publicConfig, setPublicConfig] = useState(null);
  const daRef = useRef(true);
  const linksRef = useRef(null);
  const ladeKonfiguration = useCallback(() => {
    setPublicConfig(null);
    loadSalesPartnerPublicConfig().then((r) => { if (daRef.current) setPublicConfig(r); });
  }, []);
  useEffect(() => {
    daRef.current = true;
    ladeKonfiguration();
    return () => { daRef.current = false; };
  }, [ladeKonfiguration]);

  if (state.loading && !state.data) {
    return <div className="ce-card"><LoadingState text="Übersicht wird geladen …" /></div>;
  }
  if (state.error || !state.data) {
    return (
      <div className="ce-card">
        <ErrorState
          title={state.error || "Die Übersicht konnte nicht geladen werden."}
          text="Bitte versuchen Sie es erneut."
          action={<button type="button" className="btn btn-primary btn-sm" onClick={onRetry}>Erneut versuchen</button>}
        />
      </div>
    );
  }

  const o = state.data;
  const zusammen = commissionComposition(o);
  const links = partnerLinkStates(o, publicConfig);
  const erstbesuch = isFirstVisit(o);
  const stand = overviewBalance(o);
  const fortschritt = bonusProgress(o);

  const alleKennzahlen = overviewKpis(o);
  const verdient = alleKennzahlen.find((k) => k.key === "earned");
  const uebrige = alleKennzahlen.filter((k) => k.key !== "earned");

  // Der Verdienst des laufenden Monats, darunter der Stand über alle Monate — beides unverändert aus der Übersicht.
  const held = (
    <section className="ce-card spp-held" aria-labelledby="spp-held-titel" id="spp-verdienst" data-kpi="earned">
      <div className="spp-held-kopf">
        <div>
          <h2 className="spp-held-label" id="spp-held-titel">{verdient.label}</h2>
          <p className="spp-held-zahl" id="spp-month-amount">{verdient.value}</p>
        </div>
        <PartnerSymbol m={provisionsMotiv} s={56} lebt className="spp-held-symbol" />
      </div>
      <span className="spp-held-band" aria-hidden="true" />
      {stand ? (
        <div className="spp-konto" id="spp-balance">
          <dl className="spp-konto-summen">
            <div><dt>{BALANCE_TEXTS.total}</dt><dd id="spp-balance-total">{stand.total}</dd></div>
            <div className="spp-konto-offen"><dt>{BALANCE_TEXTS.open}</dt><dd id="spp-balance-open">{stand.open}</dd></div>
          </dl>
          {stand.minus && <p className="spp-hint" id="spp-balance-minus">{BALANCE_TEXTS.minus}</p>}
          <PartnerGeldstufen stufen={stand} id="spp-balance-stages" />
        </div>
      ) : (
        <>
          {verdient.hint && <p className="spp-held-zeile" id="spp-month-payable">{verdient.hint}</p>}
          <p className="spp-hint" id="spp-payable-note">{PARTNER_TEXTS.payableNote}</p>
        </>
      )}
      {/* Verdient und die vier Stufen — nie zusammengelegt (UX-Paket 3). */}
      <details className="spp-terms" id="spp-money-terms">
        <summary className="spp-terms-summary">{MONEY_TERMS_TITLE}</summary>
        <dl className="spp-terms-list">
          {MONEY_TERMS.map(([begriff, text]) => (
            <div key={begriff} className="spp-terms-item"><dt>{begriff}</dt><dd>{text}</dd></div>
          ))}
        </dl>
      </details>
      <Link className="btn btn-outline spp-held-aktion" id="spp-held-provisionen"
        to={{ pathname: "/partner", search: partnerTabSearch("commissions") }} replace>
        Provisionen ansehen
      </Link>
    </section>
  );

  const kennzahlen = (
    <section aria-labelledby="spp-kpi-title" id="spp-kpi-section" className="spp-kennzahlen">
      <h2 id="spp-kpi-title" className="spp-section-title">Auf einen Blick</h2>
      <ul className="spp-kpis">
        {uebrige.map((k) => <Kennzahl key={k.key} k={k} />)}
        <Kennzahl k={{ key: "team", label: "Mein Team", ...teamKpi(team?.data) }}
          symbol={<PartnerSymbol m={teamMotiv} s={48} lebt className="spp-kpi-symbol" />} />
      </ul>
    </section>
  );

  const werben = (
    <section className="ce-card spp-card spp-werben" aria-labelledby="spp-links-title" id="spp-links" ref={linksRef} tabIndex={-1}>
      <PartnerKartentitel m={email} id="spp-links-title">{LINK_TEXTS.title}</PartnerKartentitel>
      {erstbesuch && links.customer && links.customer.ready && (
        <p className="spp-start" id="spp-start-hint">{LINK_TEXTS.firstVisit}</p>
      )}
      {links.notice ? (
        <div className="spp-links-hinweis">
          <p className="spp-hint spp-link-notice" id="spp-links-notice" role={links.retry ? "alert" : undefined}>{links.notice}</p>
          {links.retry && (
            <button type="button" className="btn btn-outline btn-sm" id="spp-links-retry"
              onClick={() => { ladeKonfiguration(); linksRef.current?.focus({ preventScroll: true }); }}>{LINK_TEXTS.retry}</button>
          )}
        </div>
      ) : (
        <ul className="spp-links">
          <LinkEintrag id="spp-link-customer" titel={LINK_TEXTS.customerTitle} zustand={links.customer}
            knopf={LINK_TEXTS.customerButton} teilen={LINK_TEXTS.customerShare} primary />
          <LinkEintrag id="spp-link-partner" titel={LINK_TEXTS.partnerTitle} zustand={links.partner}
            knopf={LINK_TEXTS.partnerButton} teilen={LINK_TEXTS.partnerShare} />
        </ul>
      )}
    </section>
  );

  const provision = (
    <section className="ce-card spp-card" aria-labelledby="spp-rates-title" id="spp-composition">
      <h2 id="spp-rates-title" className="spp-card-title">So setzt sich Ihre Provision zusammen</h2>
      <dl className="spp-compose">
        {zusammen.rows.map((r) => (
          <div key={r.key} className="spp-compose-row" data-part={r.key}>
            <dt>{r.label}</dt>
            <dd>{r.value}</dd>
            {fortschritt?.[r.key] && <dd className="spp-compose-fortschritt"><PartnerFortschritt stand={fortschritt[r.key]} /></dd>}
          </div>
        ))}
        <div className="spp-compose-row spp-compose-total" data-part="total">
          <dt>{zusammen.total.label}</dt><dd id="spp-own-rate">{zusammen.total.value}</dd>
        </div>
      </dl>
      {zusammen.capNote && <p className="spp-hint" id="spp-cap-note">{zusammen.capNote}</p>}
      {zusammen.basis && <p className="spp-hint" id="spp-level-basis">{zusammen.basis}</p>}
      <p className="spp-hint" id="spp-team-rates">{zusammen.team}</p>
      {zusammen.activeSince && <p className="spp-hint">{zusammen.activeSince}</p>}
    </section>
  );

  return (
    <div className="spp-panel spp-startseite">
      {o.agreementOffer && (
        <OffeneEntscheidung id="spp-agreement-hint" titel={AGREEMENT_OFFER_TEXTS.title} text={overviewAgreementText(o.agreementOffer)}
          aktion={AGREEMENT_OFFER_TEXTS.hintAction} anker={AGREEMENT_ANCHOR} />
      )}
      {o.conditionOffer && (
        <OffeneEntscheidung id="spp-offer-hint" titel={PARTNER_CONDITION_TEXTS.hintTitle} text={overviewOfferText(o.conditionOffer)}
          aktion={PARTNER_CONDITION_TEXTS.hintAction} anker={CONDITIONS_ANCHOR} />
      )}
      <div className={erstbesuch ? "spp-startseite-oben spp-startseite-oben--erstbesuch" : "spp-startseite-oben"}>
        {erstbesuch ? <>{werben}{held}</> : <>{held}{werben}</>}
      </div>
      {kennzahlen}
      <div className="spp-grid">
        {provision}
        <PartnerLetzteGutschriften />
      </div>
    </div>
  );
}

export default PartnerOverviewPanel;
