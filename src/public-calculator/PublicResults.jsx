import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Field } from "../components/ui/Field";
import {
  OUTCOME, OUTCOME_TEXT, SORT_DEFAULT_NOTE, SORT_OPTIONS, carrierChoices, filterOffersByCarrier, requestSummary, resultAnnouncement,
  sortPublicOffers,
} from "../utils/publicCalculatorView.mjs";
import { PublicOfferCard } from "./PublicOfferCard.jsx";
import { PublicCompare } from "./PublicCompare.jsx";
import { useOfferRefresh } from "../hooks/useOfferRefresh";
import { OFFER_REFRESH_TEXT } from "../utils/offerRefresh.mjs";
import { Werte } from "../components/ui/Werte.jsx";
import { AnbieterName } from "../components/ui/AnbieterName.jsx";
import { OFFERS_MIXED_PACKAGES_NOTE, OFFERS_MIXED_PACKAGES_EMPTY_HINT } from "../utils/offerIdentity.mjs";

// ── Ergebnisbereich (Portal in #pc-results, direkt unter dem Rechner) ─────────
// Es gibt ihn erst ab der ersten Berechnung — vorher belegt er keinen Platz. Kopf mit der
// Zusammenfassung der Anfrage und „Angaben ändern“, darunter Wartezustand, Hinweise und
// Karten. Der Wartezustand reserviert den Platz der Karten (Skelette). Carrierauswahl und
// Ordnung laufen im Browser über die bereits geladenen Angebote — kein neuer Request.

const WIEDERHOLBAR = new Set([OUTCOME.NETWORK, OUTCOME.TIMEOUT, OUTCOME.UPSTREAM, OUTCOME.SERVER]);
const SKELETTE = [0, 1, 2];
// Eine Teilantwort lässt sich mit denselben Angaben noch einmal berechnen, ob mit oder ohne Angebote.
const erneutBerechnen = (onRetry) => (
  <button type="button" className="pc-button pc-button--secondary" id="pc-partial-retry" onClick={onRetry}>Erneut berechnen</button>
);
// Stabile leere Liste: useOfferRefresh beginnt bei einer NEUEN Liste neu — ein frisches [] je Rendern wäre jedes Mal neu.
const KEINE_ANGEBOTE = [];

function Hinweis({ ton, titel, text, id, role = "status", children = null }) {
  return (
    <div className={`pc-notice pc-notice--${ton}`} role={role} id={id}>
      <p className="pc-notice-title">{titel}</p>
      {text && <p className="pc-notice-text">{text}</p>}
      {children}
    </div>
  );
}

function Warten({ langsam, sekunden }) {
  return (
    <div className="pc-loading" id="pc-loading">
      <div className="pc-loading-status">
        <p className="pc-loading-title">Die Preise werden bei den Versanddienstleistern abgefragt.</p>
        <p className="pc-loading-time" aria-hidden="true">Seit {sekunden} {sekunden === 1 ? "Sekunde" : "Sekunden"}</p>
        {langsam && (
          <p className="pc-loading-slow" id="pc-loading-slow">
            Einige Versanddienstleister benötigen für ihre Preise etwas länger. Die Berechnung läuft weiter.
          </p>
        )}
      </div>
      <ul className="pc-offers" aria-hidden="true">
        {SKELETTE.map((i) => (
          <li key={i} className="pc-offers-item">
            <div className="pc-offer pc-offer--skeleton">
              <span className="pc-skeleton-line" />
              <span className="pc-skeleton-line pc-skeleton-line--short" />
              <span className="pc-skeleton-block" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// Die Laufzeitpunkte der Karten pulsieren dauerhaft (public-calculator.css); ein Schalter in der Werkzeugleiste hält
// das an (WCAG 2.2.2) — für die Dauer des Seitenbesuchs, ohne Speicher. Bei reduzierter Bewegung pulsiert nichts, und
// der Schalter ist ausgeblendet (CSS).
function Liste({ ergebnis, puls, onPuls, onRefresh }) {
  const angebote = ergebnis.result && Array.isArray(ergebnis.result.offers) ? ergebnis.result.offers : KEINE_ANGEBOTE;
  // §5.3: EIN Zeitgeber für die Liste — Serverzeit der Antwort und ihr Eingang im Browser (PublicCalculatorApp).
  const aktualitaet = useOfferRefresh(angebote, {
    quotedAt: ergebnis.result ? ergebnis.result.quotedAt : null,
    receivedAtMs: Number.isFinite(ergebnis.receivedAt) ? ergebnis.receivedAt : null,
  });
  const versandtag = ergebnis.request && typeof ergebnis.request.shippingDate === "string" ? ergebnis.request.shippingDate : null;
  const [carrier, setCarrier] = useState([]);
  const [ordnung, setOrdnung] = useState("recommended");
  const auswahl = useMemo(() => carrierChoices(ergebnis.result ? ergebnis.result.publicCarriers : [], angebote),
    [ergebnis, angebote]);
  const sichtbar = useMemo(() => sortPublicOffers(filterOffersByCarrier(angebote, carrier), ordnung),
    [angebote, carrier, ordnung]);
  const umschalten = (id) => setCarrier((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <>
      <div className="pc-toolbar">
        <p className="pc-count" id="pc-count">
          {sichtbar.length === 1 ? "1 Angebot" : `${sichtbar.length} Angebote`}
          {carrier.length > 0 && ` von ${angebote.length}`}
        </p>
        {auswahl.length > 1 && (
          <fieldset className="pc-chips">
            <legend className="pc-sr-only">Versanddienstleister auswählen</legend>
            {auswahl.map((c) => (
              <label key={c.id} className={`pc-chip${carrier.includes(c.id) ? " pc-chip--on" : ""}`}>
                <input type="checkbox" className="pc-chip-input" id={`pc-carrier-${c.id}`}
                  checked={carrier.includes(c.id)} onChange={() => umschalten(c.id)} />
                <span><AnbieterName name={c.label} farbig /></span>
              </label>
            ))}
            {carrier.length > 0 && (
              <button type="button" className="pc-chip-reset" id="pc-carrier-reset" onClick={() => setCarrier([])}>
                Alle anzeigen
              </button>
            )}
          </fieldset>
        )}
        <Field as="select" id="pc-sort" label="Sortierung" value={ordnung} onChange={(v) => setOrdnung(v)} className="pc-sort">
          {SORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </Field>
        {ordnung === "recommended" && sichtbar.length > 1 && (
          <p className="pc-sort-hinweis" id="pc-sort-hinweis">{SORT_DEFAULT_NOTE}</p>
        )}
        {sichtbar.length > 0 && (
          <button type="button" className="pc-puls-schalter" id="pc-puls" aria-controls="pc-offers" onClick={onPuls}>
            {puls ? "Pulsieren anhalten" : "Pulsieren fortsetzen"}
          </button>
        )}
      </div>
      {aktualitaet.anyExpired && (
        <Hinweis ton="info" titel={aktualitaet.allExpired ? OFFER_REFRESH_TEXT.noticeAll : OFFER_REFRESH_TEXT.noticeSome}
          text={null} id="pc-refresh">
          {typeof onRefresh === "function" && (
            <button type="button" className="pc-button pc-button--secondary" id="pc-refresh-button" onClick={onRefresh}>
              {OFFER_REFRESH_TEXT.action}
            </button>
          )}
        </Hinweis>
      )}
      {sichtbar.length === 0 ? (
        <Hinweis ton="info" titel="Keine Angebote für diese Auswahl" text="Für die gewählten Versanddienstleister liegt kein Angebot vor." id="pc-filter-empty">
          <button type="button" className="pc-button pc-button--secondary" onClick={() => setCarrier([])}>Auswahl zurücksetzen</button>
        </Hinweis>
      ) : (
        <ul className="pc-offers pc-offers--list" id="pc-offers" data-puls={puls ? "an" : "aus"}>
          {sichtbar.map((o, i) => <li key={o.productKey || `angebot-${i}`} className="pc-offers-item"><PublicOfferCard offer={o} index={i} shippingDate={versandtag}
            expired={aktualitaet.isExpired(o)} todayISO={aktualitaet.todayISO} onRefresh={onRefresh} /></li>)}
        </ul>
      )}
    </>
  );
}

export function PublicResults({ host, phase, ergebnis, anfrage, langsam, sekunden, onRetry, onEdit }) {
  const [puls, setPuls] = useState(true);
  if (!host || phase === "idle") return null;
  const ausgang = ergebnis ? ergebnis.outcome : null;
  const anzahl = ergebnis && ergebnis.result ? ergebnis.result.offers.length : 0;
  // Den Beginn sagt das Formular an (#pc-submit-status); hier nur das Ergebnis.
  const ansage = phase === "done" ? resultAnnouncement(ausgang, anzahl) : "";
  const zusammenfassung = requestSummary(phase === "loading" ? anfrage : (ergebnis && ergebnis.request) || anfrage);
  // Unterschiedliche Pakete (Canonical v2.79): derselbe Satz über der Liste und derselbe Zusatz im
  // Leerzustand wie im Portal.
  const gemischt = !!(ergebnis && ergebnis.request && Array.isArray(ergebnis.request.packageLines));

  let inhalt = null;
  if (phase === "loading") {
    inhalt = <Warten langsam={langsam} sekunden={sekunden} />;
  } else if (phase === "done" && ergebnis) {
    const t = OUTCOME_TEXT[ausgang];
    if (ausgang === OUTCOME.OK || (ausgang === OUTCOME.PARTIAL && anzahl > 0)) {
      inhalt = (
        <>
          {ausgang === OUTCOME.PARTIAL && <Hinweis ton="warning" titel={t.title} text={t.message} id="pc-partial">{erneutBerechnen(onRetry)}</Hinweis>}
          {ergebnis.compareToken && <PublicCompare key={ergebnis.compareToken} token={ergebnis.compareToken} onRefresh={onRetry}
            quotedAt={ergebnis.result.quotedAt} receivedAtMs={Number.isFinite(ergebnis.receivedAt) ? ergebnis.receivedAt : null} />}
          {gemischt && <p className="pc-packages-note" id="pc-packages-note">{OFFERS_MIXED_PACKAGES_NOTE}</p>}
          <Liste key={ergebnis.request ? JSON.stringify(ergebnis.request) : "liste"} ergebnis={ergebnis}
            puls={puls} onPuls={() => setPuls((an) => !an)} onRefresh={onRetry} />
        </>
      );
    } else if (ausgang === OUTCOME.NO_OFFERS || ausgang === OUTCOME.PARTIAL) {
      inhalt = <Hinweis ton="info" titel={OUTCOME_TEXT[OUTCOME.NO_OFFERS].title}
        text={`${ausgang === OUTCOME.PARTIAL ? t.message : OUTCOME_TEXT[OUTCOME.NO_OFFERS].message}${gemischt ? ` ${OFFERS_MIXED_PACKAGES_EMPTY_HINT}` : ""}`}
        id="pc-empty">{ausgang === OUTCOME.PARTIAL && erneutBerechnen(onRetry)}</Hinweis>;
    } else if (t) {
      inhalt = (
        <Hinweis ton={ausgang === OUTCOME.INVALID ? "warning" : "error"} titel={t.title} text={ergebnis.message || t.message} id={`pc-outcome-${ausgang}`} role="alert">
          {WIEDERHOLBAR.has(ausgang) && (
            <button type="button" className="pc-button pc-button--secondary" id="pc-retry" onClick={onRetry}>Erneut versuchen</button>
          )}
        </Hinweis>
      );
    }
  }

  return createPortal(
    <section className="pc-results-section" id="pc-results-section" aria-labelledby="pc-results-title" data-phase={phase}>
      <div className="pc-wrap pc-results">
        <header className="pc-results-head">
          <div className="pc-results-head-text">
            <h2 className="pc-section-title pc-results-title" id="pc-results-title" tabIndex={-1}>Ihre Versandoptionen</h2>
            {zusammenfassung && <p className="pc-results-summary" id="pc-results-summary"><Werte>{zusammenfassung}</Werte></p>}
          </div>
          <button type="button" className="pc-button pc-button--secondary pc-results-edit" id="pc-edit" onClick={onEdit}>
            Angaben ändern
          </button>
        </header>
        <p className="pc-sr-only" aria-live="polite" id="pc-results-status">{ansage}</p>
        {inhalt}
        <p className="pc-results-foot">
          Alle Preise netto zzgl. MwSt. Nach der Auswahl registrieren Sie Ihr Geschäftskonto oder melden sich an. Gebucht wird
          im Kundenbereich. Laufzeiten und Termine stammen von den Versanddienstleistern.
        </p>
      </div>
    </section>,
    host,
  );
}
