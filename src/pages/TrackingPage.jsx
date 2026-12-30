import React, { useState, useEffect, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { apiFetch } from "../api/client";
import { EmptyState } from "../components/ui/StateView";
import { AnbieterName } from "../components/ui/AnbieterName";
import { resolveCarrierName } from "../utils/carrierMap";
import { carrierLogoAnzeige } from "../utils/carrierLogoView.mjs";
import { TRACKING_NOT_FOUND } from "../utils/trackingMessages";
import { STATUS_STEPS, buildTrackingView, heroTimeLegs } from "./trackingView";
import { TRACKING_QUICKPICK_TEXT } from "../utils/trackingQuickPick.mjs";
import { revealOffers } from "../utils/revealOffers.mjs";
import {
  trackingLegsOf, trackingLegEventCount, latestTrackingLegEvent, eventWhenText, trackingLegHeading,
  trackingEventTone, TRACKING_LEGS_TEXT,
} from "../utils/trackingLegsView.mjs";

const ERROR_MESSAGES = {
  400: "Bitte geben Sie eine gültige Trackingnummer ein.",
  404: TRACKING_NOT_FOUND,
  429: "Zu viele Anfragen. Bitte versuchen Sie es später erneut.",
  500: "Tracking aktuell nicht verfügbar.",
};

// Ereignisse nach Tag gruppieren, Reihenfolge bleibt erhalten.
function nachTagen(liste) {
  const gruppen = [];
  liste.forEach((ev) => {
    const letzte = gruppen[gruppen.length - 1];
    if (letzte && letzte.day === ev.groupKey) letzte.items.push(ev);
    else gruppen.push({ day: ev.groupKey, items: [ev] });
  });
  return gruppen;
}

export default function TrackingPage({ utility = null, schnellwahl = null, startNummer = null } = {}) {
  const [id, setId] = useState("");
  const [searchedKey, setSearchedKey] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Die eine aktuelle Abfrage { key, controller }. Nur sie setzt Ergebnis, Fehler und Laden; eine abgelöste Abfrage ändert
  // nichts mehr. Der Abbruch allein genügt nicht: Eine schon eingetroffene Antwort bricht er nicht mehr ab.
  const laufend = useRef(null);
  useEffect(() => () => {
    if (laufend.current) laufend.current.controller.abort();
    laufend.current = null;
  }, []);

  // trackingKey wird explizit übergeben, wenn die Suche aus dem Deep-Link kommt:
  // der State ist im selben Commit noch nicht gesetzt, ein Rückgriff auf `id`
  // würde dort ins Leere laufen.
  const track = async (keyArg) => {
    const trackingKey = String(keyArg ?? id).trim();
    if (!trackingKey || laufend.current?.key === trackingKey) return;
    if (laufend.current) laufend.current.controller.abort();
    const anfrage = { key: trackingKey, controller: new AbortController() };
    laufend.current = anfrage;
    const beende = (fehler, daten) => {
      if (laufend.current !== anfrage) return;
      laufend.current = null;
      setError(fehler); setResult(daten); setLoading(false);
    };
    setError(""); setLoading(true); setResult(null); setSearchedKey(trackingKey);
    let r;
    try {
      // Über den zentralen Zugang (öffentlich, ohne Zeitlimit wie bisher): so beantwortet in der Kundenbereich-Demo
      // die Datenquelle des Browsers die Abfrage, und keine Anfrage verlässt die Demo.
      r = await apiFetch(`/api/tracking/public/${encodeURIComponent(trackingKey)}`, { timeoutMs: 0, signal: anfrage.controller.signal });
    } catch {
      beende(ERROR_MESSAGES[500], null);
      return;
    }
    if (!r.ok) {
      beende(ERROR_MESSAGES[r.status] || ERROR_MESSAGES[500], null);
      return;
    }
    let d = null;
    try { d = await r.json(); } catch { /* unlesbar: unten ein Fehler */ }
    // Nur ein Objekt ist eine Trackingantwort. Alles andere ist ein Fehler, keine Sendung ohne Ereignisse.
    if (d && typeof d === "object" && !Array.isArray(d)) beende("", d);
    else beende(ERROR_MESSAGES[500], null);
  };

  /* Deep-Link „/tracking?nummer=…" — der Trackinglink aus den Versand-E-Mails.
     Ohne ihn müsste der Empfänger die Nummer aus der Mail von Hand abtippen.
     Genau EINMAL beim Mount: `ranOnce` verhindert, dass ein späteres Rendern
     (oder ein Parameterwechsel) die Suche des Nutzers überschreibt. Ohne
     Parameter bleibt die Seite exakt wie bisher — ein leeres Suchfeld. */
  const [searchParams] = useSearchParams();
  // Aus der Schnellwahl geöffnet liegt das Ergebnis auf schmalen Breiten über dem Finger — dann rückt es ins Bild.
  const ergebnisRef = useRef(null);
  const ausSchnellwahl = useRef(false);
  useEffect(() => {
    const oben = ausSchnellwahl.current && result && ergebnisRef.current?.getBoundingClientRect().top;
    if (typeof oben !== "number") return;
    ausSchnellwahl.current = false;
    if (oben < 0 || oben > window.innerHeight / 2) revealOffers(ergebnisRef.current);
  }, [result]);

  const ranOnce = useRef(false);
  useEffect(() => {
    if (ranOnce.current) return;
    // Im Kundenbereich reicht der Bereichswechsel die Nummer weiter, nachdem er die Adresse bereinigt hat.
    const key = (searchParams.get("nummer") || startNummer || "").trim();
    if (!key) return;
    ranOnce.current = true;
    setId(key);
    track(key);
  }, [searchParams, startNummer]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Transportabschnitte (providerneutral) ─────────────────────────────────────────────────
  // Die öffentliche Trackingantwort hat für jeden Einkaufsweg DIESELBE Form: Ereignisse, Orte und
  // Zeitangaben stehen ausschließlich in `trackingLegs` — je Abschnitt, aufsteigend und ohne
  // erfundene Zeitzone (utils/trackingLegsView.mjs). Ein Rohobjekt eines Anbieters wird nicht
  // gelesen. Mehrere Abschnitte erscheinen getrennt, jeweils mit Carrier und Nummer — nie als „Paket 2".
  const legs = trackingLegsOf(result);
  const eventCount = trackingLegEventCount(legs);

  // Carrier: ausschließlich der neutrale Name der Antwort — nie ein Objekt rendern.
  const carrierName = typeof result?.carrier === "string" && result.carrier.trim() ? result.carrier.trim() : null;

  // ── Anzeige-Sicht aus REINER, unit-getesteter Logik (./trackingView) ─────────────────────────
  // Statusquelle ist AUSSCHLIESSLICH der Transportstatus result.trackingStatus. Ohne Events UND
  // ohne explizites Carrier-„delivered" bleibt die Timeline auf Stufe 0 — so entsteht nie
  // „Zugestellt" + „Keine Ereignisse" zugleich; ein echtes delivered bleibt auch bei leerer Liste sichtbar.
  const { heroStatus, heroDesc, stepIndex, isDelivered } = buildTrackingView(result, { hasEvents: eventCount > 0 });

  // Zeitpunkt des neuesten Ereignisses, wie er geliefert wurde — ohne Zone. Unter „Zugestellt“ nur die Zeit der Zustellung selbst.
  const heroWhen = eventWhenText(latestTrackingLegEvent(heroTimeLegs(legs, isDelivered)));

  // Dieselbe laufende Nummer lässt sich nicht noch einmal absenden, eine andere jederzeit.
  const laedt = (nummer) => loading && searchedKey === String(nummer).trim();
  // Carrier nur als reiner Name ("UPS", "DHL Express", …) — resolveCarrierName
  // normalisiert Werte wie "UPS shipment tracking" auf den bekannten Namen.
  const carrierDisplay = carrierName ? resolveCarrierName(carrierName) : null;

  // Ereignisse nach Tag gruppieren, Reihenfolge bleibt erhalten — je Abschnitt eine Timeline.
  // Der Ton jedes Punkts entsteht VOR dem Gruppieren aus derselben Regel wie in der Kundenansicht
  // (trackingEventTone): jedes erreichte Ereignis grün, das neueste im Stand „Ausnahme" warnfarben.
  const sections = legs.map((leg) => ({
    key: leg.key,
    heading: legs.length > 1 ? trackingLegHeading(leg) : null,
    dayGroups: nachTagen(leg.events.map((ev, i) => ({
      description: ev.description,
      timeText: ev.time ? `${ev.time} ${TRACKING_LEGS_TEXT.timeSuffix}` : null,
      location: ev.location,
      groupKey: ev.day || TRACKING_LEGS_TEXT.noDate,
      tone: trackingEventTone(leg, i),
    }))),
  }));

  /* ── Darstellung (Redesign 2026-10) ──────────────────────────────────────────────────────────
     Dieselbe Titelrolle wie jede andere Seite (Instrument Sans, Titelstufe, links), darunter EIN beschriftetes
     Feld mit „Verfolgen", dann der Ergebnisstatus und der Verlauf als ruhige chronologische
     Textliste. Öffentlich (/tracking) steht die Seite in schmaler Lesebreite, im Kundenbereich auf
     derselben Inhaltskante wie die Shell (dashboard.css, .tracking-page-wrap).

     Barrierefreiheit (Auditbefund P1): das sichtbare Label ist über htmlFor/id mit dem Feld
     verbunden, der erklärende Satz darüber über aria-describedby. Abfrage, Autofokus,
     Enter-Verhalten und Deep-Link sind unverändert. */
  const farbig = carrierLogoAnzeige(null).farbig;   // nur in der Demo (utils/carrierLogoView.mjs)
  const FELD_ID = "tracking-number-input";
  const HINWEIS_ID = "tracking-number-hint";

  return (
    <div className="page-with-navbar tracking-page">
      <div className="tracking-page-wrap">
        {utility && <div className="ce-page-header-utility tracking-utility">{utility}</div>}
        <header className="tracking-head">
          <h1 className="tracking-title">Sendung verfolgen</h1>
          <p className="tracking-page-sub" id={HINWEIS_ID}>Geben Sie Ihre Trackingnummer ein, um den aktuellen Status Ihrer Sendung zu sehen.</p>
        </header>

        <div className="ce-card tracking-search">
          <div className="tracking-search-row">
            <div className="field tracking-search-field">
              <label className="field-label" htmlFor={FELD_ID}>Trackingnummer</label>
              <input
                id={FELD_ID}
                className="field-input"
                value={id}
                onChange={e => setId(e.target.value)}
                onKeyDown={e => e.key === "Enter" && track()}
                placeholder="Trackingnummer aus Ihrer Buchungsbestätigung"
                aria-describedby={HINWEIS_ID}
                autoFocus
              />
            </div>
            {/* `() => track()` statt `track`: als Handler übergeben bekäme `track` das
                Klickereignis als `keyArg` — gesucht würde dann „[object Object]" statt der
                eingegebenen Nummer. */}
            <button type="button" className="btn btn-primary tracking-search-btn" onClick={() => track()} disabled={laedt(id) || !id.trim()}>
              {laedt(id) ? <><span className="spinner" /> Suche…</> : "Verfolgen"}
            </button>
          </div>
          {error && (
            <div className="alert alert-error tracking-search-error" role="alert">
              {error}
            </div>
          )}
        </div>

        {result && (
          <section className="ce-card tracking-result" ref={ergebnisRef} aria-labelledby="tracking-result-title">
            <h2 className="tracking-result-title" id="tracking-result-title">Sendungsverfolgung</h2>

            {/* ── Status zuerst (wichtigste Information), Meta darunter ── */}
            <div className="tracking-hero">
              <div className="tracking-hero-status">{heroStatus}</div>
              {heroDesc && <p className="tracking-hero-desc">{heroDesc}</p>}
              {heroWhen && <div className="tracking-hero-when">{heroWhen}</div>}
            </div>

            <dl className="tracking-hero-meta">
              <div className="tracking-hero-meta-item">
                <dt className="tracking-hero-meta-label">Trackingnummer</dt>
                {/* .tracking-id-value: user-select all — vorbereitet für eine
                    spätere Copy-Funktion (bewusst noch ohne Button). */}
                <dd className="tracking-hero-meta-value tracking-id-value">{searchedKey}</dd>
              </div>
              {carrierDisplay && (
                <div className="tracking-hero-meta-item">
                  <dt className="tracking-hero-meta-label">Versanddienstleister</dt>
                  <dd className="tracking-hero-meta-value"><AnbieterName name={carrierDisplay} farbig={farbig} /></dd>
                </div>
              )}
            </dl>

            {/* Fortschritt in vier Stufen — Zahl statt Häkchen, der Zustand steht zusätzlich
                im Text der Stufe. Erreichte und aktuelle Stufe grün (dashboard.css, nur
                .tracking-steps); bei einer belegten Ausnahme ist keine Stufe markiert
                (stepIndex -1, ./trackingView) — die Ausnahme steht im Hero. */}
            <div className="steps-bar tracking-steps">
              {STATUS_STEPS.map((label, i) => (
                <div key={label} className="step-item">
                  <div className="step-wrap">
                    <div className={`step-circle ${i === stepIndex ? "active" : i < stepIndex ? "done" : ""}`} aria-hidden="true">
                      {i + 1}
                    </div>
                    <span className={`step-label ${i === stepIndex ? "active" : i < stepIndex ? "done" : ""}`}>{label}</span>
                  </div>
                  {i < STATUS_STEPS.length - 1 && <div className={`step-line ${i < stepIndex ? "done" : ""}`} />}
                </div>
              ))}
            </div>

            {eventCount > 0 ? (
              sections.map((section) => (
                <div key={section.key} className="tracking-timeline">
                  {section.heading && <div className="tracking-day-label tracking-leg-heading">{section.heading}</div>}
                  {section.dayGroups.map((group, gi) => (
                    <div key={gi} className="tracking-day-group">
                      <div className="tracking-day-label">{group.day}</div>
                      {group.items.map((ev, i) => {
                        // Der Punkt ist reine Markierung (Ton aus trackingEventTone, oben) — die
                        // Aussage steht im Text daneben.
                        return (
                        <div key={i} className="track-event">
                          <div className={`track-dot ${ev.tone}`} aria-hidden="true" />
                          <div className="track-info">
                            <div className="track-title">{ev.description}</div>
                            {ev.timeText && (
                              <div className="track-time">{ev.timeText}</div>
                            )}
                            {ev.location && (
                              <div className="track-time">{ev.location}</div>
                            )}
                          </div>
                        </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))
            ) : (
              <EmptyState
                title="Keine Ereignisse verfügbar"
                text={result.liveTracking === false
                  ? TRACKING_LEGS_TEXT.liveUnavailable
                  : "Für diese Sendung sind noch keine Tracking-Ereignisse vorhanden."}
              />
            )}
          </section>
        )}

        {/* Kundenbereich (Audit B.7): die eigenen laufenden Sendungen als Schnellwahl — aus der bereits geladenen
            Sendungsliste (utils/trackingQuickPick.mjs). Ein Klick verfolgt genau deren Trackingnummer über dieselbe
            Abfrage wie das Feld. Öffentlich (/tracking) gibt es diese Liste nicht.
            Sie steht nach dem Ergebnis: Auf dem Telefon folgt die Antwort direkt auf die Suche. */}
        {Array.isArray(schnellwahl) && schnellwahl.length > 0 && (
          <aside className="ce-card tracking-schnellwahl" aria-labelledby="tracking-schnellwahl-title">
            <h2 className="tracking-schnellwahl-title" id="tracking-schnellwahl-title">{TRACKING_QUICKPICK_TEXT.title}</h2>
            <p className="tracking-schnellwahl-hint">{TRACKING_QUICKPICK_TEXT.hint}</p>
            <ul className="tracking-schnellwahl-liste">
              {schnellwahl.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    className="tracking-schnellwahl-eintrag"
                    aria-current={searchedKey === e.trackingNumber ? "true" : undefined}
                    disabled={laedt(e.trackingNumber)}
                    onClick={() => { ausSchnellwahl.current = true; setId(e.trackingNumber); track(e.trackingNumber); }}
                  >
                    <span className="tracking-schnellwahl-nummer">{e.title}</span>
                    <span className="tracking-schnellwahl-detail">
                      {e.detail}
                      {e.detail && e.carrierRaw ? " — " : ""}
                      {e.carrierRaw && <AnbieterName name={resolveCarrierName(e.carrierRaw)} farbig={farbig} />}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>
    </div>
  );
}
