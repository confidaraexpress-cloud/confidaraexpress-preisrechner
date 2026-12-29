import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  bookNextPlanPart, cancelShipmentPlan, confirmShipmentPlan, getPlanOwnPickup, getShipmentPlan, listShipmentPlans,
  refreshShipmentPlan, setPlanOwnPickup,
} from "../api/shipmentPlansApi";
import {
  PART_DONE, PART_STATUS_VIEW, PLAN_FEHLER, centsText, confirmButtonText, differenceText, handoverText, lastDeliveryText, parcelLabel,
  parcelsText, planErrorText, planHeadline, planNeedsReload, planPhase, readShipmentPlan, readShipmentPlanList, rejectionText,
  shipmentsText, totalsText,
} from "../utils/shipmentPlanView.mjs";
import {
  OWN_PICKUP_TEXT, ownPickupConfirmationKey, ownPickupConfirmationPayload, ownPickupDayText, ownPickupErrorText, readOwnPickupStatus,
} from "../utils/ownPickupView.mjs";
import { COLLECTION, OWN_DAILY_PICKUP } from "../utils/ownPickupOffer.mjs";
import { isLegalSetChanged, legalBookingPayload, legalGateBlocks, legalSetChangedBetween } from "../utils/legalBookingView.mjs";
import { REFERENCE_MAX_LENGTH, sanitizeReferenceInput } from "../utils/referenceNumber.mjs";
import { useLegalBookingContext } from "../hooks/useLegalBookingContext";
import { downloadLabel } from "../utils/downloadLabel";
import { LABEL_TEXT_NICHT_BEREIT, isLabelNotReady } from "../utils/labelErrors.mjs";
import { dtDE } from "../utils/formatters";
import { TermsModule } from "../components/booking/TermsModule";
import { OwnPickupPanel } from "../components/booking/OwnPickupPanel";
import { OwnPickupConfirmation } from "../components/booking/OwnPickupConfirmation";
import { CopyableNumber } from "../components/ui/CopyableNumber";
import { EmptyState, ErrorState, LoadingState } from "../components/ui/StateView";

// Mehrere Sendungen — die gewählte Aufteilung prüfen, EINMAL bestätigen und nacheinander buchen
// (Betreiberauftrag 2026-12-27; Vertrag: docs/frontend-vertraege.md „Paketvergleich und geführte Aufteilung“).
//
// Der Server führt den Stand: Welche Sendung gebucht, unklar, abgelehnt oder offen ist, steht nur in seiner Antwort.
// Diese Seite bucht je Aufruf genau eine Sendung (`parts/next`) und liest nach jeder unklaren Lage zuerst den Stand.
// Sie bucht nie von selbst weiter: Nach einem Neuladen braucht es „Weiter buchen“.
const POLL_MS = 5000;
const POLL_MAX = 30;           // 2,5 Minuten — so lange darf eine Teilbuchung höchstens dauern.
const KAPAZITAET_MS = 4000;
const KAPAZITAET_MAX = 8;
const warte = (ms) => new Promise((r) => { setTimeout(r, ms); });

async function lies(antwort) {
  let d = null;
  try { d = await antwort.json(); } catch { d = null; }
  return d;
}

export default function ShipmentPlanPage({ planId, onOpenPlan, onNewShipment, onShipments }) {
  return planId
    ? <Auswahl key={planId} planId={planId} onOpenPlan={onOpenPlan} onNewShipment={onNewShipment} onShipments={onShipments} />
    : <Uebersicht onOpenPlan={onOpenPlan} onNewShipment={onNewShipment} />;
}

// ── Ohne bestimmte Auswahl: die offenen und zuletzt abgeschlossenen ───────────────────────────────────────────────
function Uebersicht({ onOpenPlan, onNewShipment }) {
  const [stand, setStand] = useState({ status: "loading", plans: [] });
  const [versuch, setVersuch] = useState(0);
  useEffect(() => {
    const abbruch = new AbortController();
    setStand({ status: "loading", plans: [] });
    listShipmentPlans({ signal: abbruch.signal }).then(async (r) => {
      const plans = r.ok ? readShipmentPlanList(await lies(r)) : null;
      if (!abbruch.signal.aborted) setStand(plans ? { status: "ready", plans } : { status: "error", plans: [] });
    }).catch(() => { if (!abbruch.signal.aborted) setStand({ status: "error", plans: [] }); });
    return () => abbruch.abort();
  }, [versuch]);

  if (stand.status === "loading") return <LoadingState text="Ihre Auswahlen werden geladen …" />;
  if (stand.status === "error") {
    return <ErrorState title="Ihre Auswahlen konnten nicht geladen werden" text={PLAN_FEHLER.netz}
      action={<button type="button" className="btn btn-primary" onClick={() => setVersuch((n) => n + 1)}>Erneut versuchen</button>} />;
  }
  if (stand.plans.length === 0) {
    return <EmptyState title="Keine Auswahl mit mehreren Sendungen"
      text="Berechnen Sie unter „Neue Sendung“ mindestens zwei Pakete. Ist der Einzelversand möglich, können Sie ihn dort vorbereiten."
      action={<button type="button" className="btn btn-primary" onClick={onNewShipment}>Neue Sendung</button>} />;
  }
  return (
    <ul className="vpl-liste">
      {stand.plans.map((p) => (
        <li key={p.planId} className="calc-panel vpl-liste-eintrag">
          <div>
            <p className="vpl-liste-titel">{shipmentsText(p.counts.shipments)} mit {p.serviceLabel}</p>
            <p className="vpl-option-hinweis">{planHeadline(p).title}{p.createdAt ? `, angelegt am ${dtDE(p.createdAt)}` : ""}</p>
          </div>
          <button type="button" className="btn btn-outline" onClick={() => onOpenPlan(p.planId)}>Öffnen</button>
        </li>
      ))}
    </ul>
  );
}

// ── Eine Auswahl ──────────────────────────────────────────────────────────────────────────────────────────────────
function Auswahl({ planId, onOpenPlan, onNewShipment, onShipments }) {
  const [plan, setPlan] = useState(null);
  const [laden, setLaden] = useState("loading");
  const [arbeit, setArbeit] = useState(null);       // null | "pruefen" | "buchen" | "beenden" | "uebergabe"
  const [meldung, setMeldung] = useState(null);     // { ton, text, planId? }
  const [preisVorher, setPreisVorher] = useState(null);
  const [abholung, setAbholung] = useState({ revision: null, status: null });   // der Stand gilt nur für seine Revision
  const [abholRunde, setAbholRunde] = useState(0);
  const [abholFehler, setAbholFehler] = useState("");
  const [abholBestaetigt, setAbholBestaetigt] = useState(null);   // Schlüssel des bestätigten Stands
  const [abholHinweis, setAbholHinweis] = useState("");
  const [agb, setAgb] = useState(false);
  const [gueter, setGueter] = useState(false);
  const [gueterFehler, setGueterFehler] = useState("");
  const [referenz, setReferenz] = useState("");
  const [trackingMail, setTrackingMail] = useState("");
  const [beendenFragen, setBeendenFragen] = useState(false);
  const [labelStand, setLabelStand] = useState({});
  const { legalContext, reloadLegalContext } = useLegalBookingContext();
  const lebt = useRef(true);
  const planRef = useRef(null);
  const kopf = useRef(null);
  const letzterKontext = useRef(null);
  useEffect(() => { lebt.current = true; return () => { lebt.current = false; }; }, []);

  // Eine Zustimmung gilt nur für die gezeigte Fassung der Vertragsunterlagen.
  useEffect(() => {
    if (legalSetChangedBetween(letzterKontext.current, legalContext)) { setAgb(false); setGueter(false); }
    if (legalContext.setKey) letzterKontext.current = legalContext;
  }, [legalContext]);

  // Eine Zustimmung gilt für genau das, was dabei auf der Seite stand: Ändern sich Preis, Tag oder Übergabe, ist sie weg.
  const uebernimm = useCallback((neu) => {
    const alt = planRef.current;
    const grundlage = (p) => JSON.stringify([p.planId, p.totals.grossCents, p.collectionDate, p.ownPickup, p.handoverDate, p.lastDeliveryDateMax]);
    if (alt && grundlage(alt) !== grundlage(neu)) { setAgb(false); setGueter(false); }
    planRef.current = neu; setPlan(neu);
  }, []);
  const leseStand = useCallback(async ({ signal } = {}) => {
    const r = await getShipmentPlan(planId, { signal });
    const d = await lies(r);
    const neu = r.ok ? readShipmentPlan(d) : null;
    if (neu && lebt.current && !(signal && signal.aborted)) uebernimm(neu);
    return { neu, status: r.status };
  }, [planId, uebernimm]);

  const ladeAlles = useCallback(async (signal) => {
    const fertig = (ergebnis) => {
      if ((signal && signal.aborted) || !lebt.current) return;
      setLaden(ergebnis);
      // Steht schon ein Stand auf der Seite, sagt sie, dass er nicht aktualisiert werden konnte.
      if (ergebnis !== "ready" && planRef.current) {
        setMeldung({ ton: "error", text: ergebnis === "missing" ? "Diese Auswahl gibt es nicht mehr." : `${PLAN_FEHLER.netz} Der gezeigte Stand kann veraltet sein.` });
      }
    };
    setLaden("loading");
    try {
      const { neu, status } = await leseStand({ signal });
      fertig(neu ? "ready" : status === 404 ? "missing" : "error");
    } catch { fertig("error"); }
  }, [leseStand]);
  useEffect(() => { const a = new AbortController(); ladeAlles(a.signal); return () => a.abort(); }, [ladeAlles]);

  const phase = plan ? planPhase(plan) : null;
  // „Keine Antwort erhalten“ gilt nur, bis der nachgelesene Stand die Antwort gibt.
  useEffect(() => { if (["done", "closed"].includes(phase)) setMeldung((m) => (m && m.unklar ? null : m)); }, [phase]);

  // Eigene UPS-Tagesabholung: wählbar, solange noch nichts gebucht ist und die Auswahl eine Abholung trägt.
  const fragtAbholung = !!plan && ["confirm", "refresh"].includes(phase) && plan.counts.booked === 0 && plan.fulfillmentMode === "pickup";
  // Danach bleibt nur der Rückweg: für den offenen Rest doch eine Abholung beauftragen.
  const bietetAbholung = !!plan && ["confirm", "refresh"].includes(phase) && plan.counts.booked > 0 && plan.ownPickup;
  // In beiden Fällen nennt der Server den Text der Bestätigung — passend zur Zahl der offenen Pakete.
  const liestAbholung = fragtAbholung || bietetAbholung;
  const revision = plan ? plan.revision : null;
  useEffect(() => {
    if (!liestAbholung) return undefined;
    const abbruch = new AbortController();
    const fertig = (status) => { if (!abbruch.signal.aborted) setAbholung({ revision, status }); };
    getPlanOwnPickup(planId, { signal: abbruch.signal })
      .then(async (r) => fertig(r.ok ? readOwnPickupStatus(await lies(r)) : null))
      .catch(() => fertig(null));
    return () => abbruch.abort();
  }, [liestAbholung, planId, revision, abholRunde]);
  // EINE Bestätigung für alle offenen Teile. Sie gilt für genau diesen Stand; ein neuer Preis oder Tag braucht eine neue.
  const abholStand = abholung.revision === revision ? abholung.status : undefined;
  const abholSchluessel = ownPickupConfirmationKey(planId, revision, abholStand);
  const uebergabeBestaetigt = abholSchluessel !== null && (abholStand.confirmed || abholBestaetigt === abholSchluessel);
  const pruefeUebergabeErneut = () => { setAbholHinweis(""); setAbholung({ revision: null, status: abholung.status }); setAbholRunde((n) => n + 1); };

  // Läuft eine Buchung ohne diese Seite (Neuladen, zweiter Tab), wird der Stand begrenzt oft nachgelesen.
  const laeuftWoanders = phase === "running" && arbeit !== "buchen";
  useEffect(() => {
    if (!laeuftWoanders) return undefined;
    const abbruch = new AbortController();
    (async () => {
      for (let i = 0; i < POLL_MAX && !abbruch.signal.aborted; i += 1) {
        await warte(POLL_MS);
        if (abbruch.signal.aborted) return;
        try { await leseStand({ signal: abbruch.signal }); } catch { /* nächster Versuch; danach bleibt der Knopf */ }
      }
    })();
    return () => abbruch.abort();
  }, [laeuftWoanders, leseStand]);

  const zumKopf = () => requestAnimationFrame(() => kopf.current?.focus({ preventScroll: false }));

  // Gemeinsamer Weg jeder Aktion: Antwort prüfen, Stand übernehmen, sonst Meldung und aktuellen Stand zeigen.
  const antwortVerarbeiten = async (r) => {
    const d = await lies(r);
    const neu = r.ok ? readShipmentPlan(d) : null;
    if (!lebt.current) return { neu: null, code: null };
    if (neu) {
      uebernimm(neu);
      if (neu.parts.some((t) => t.rejection === "legal_changed")) { setAgb(false); setGueter(false); await reloadLegalContext(); }
      return { neu, code: null };
    }
    const code = d && typeof d.code === "string" ? d.code : null;
    setMeldung({ ton: "error", text: planErrorText(r.status, d), planId: d && typeof d.planId === "string" && d.planId !== planId ? d.planId : null });
    if (isLegalSetChanged(r.status, d)) { setAgb(false); setGueter(false); await reloadLegalContext(); }
    if (planNeedsReload(code)) { try { await leseStand(); } catch { /* die Meldung steht schon da */ } }
    return { neu: null, code };
  };

  const pruefePreise = async ({ still = false } = {}) => {
    const stand = planRef.current;
    if (!stand) return;
    setArbeit("pruefen");
    if (!still) setMeldung(null);
    const vorher = stand.totals.grossCents;
    try {
      const { neu } = await antwortVerarbeiten(await refreshShipmentPlan(planId, stand.revision));
      if (neu) {
        setPreisVorher(neu.totals.grossCents !== vorher ? vorher : null);
        setMeldung({ ton: "info", text: neu.totals.grossCents !== vorher
          ? "Der Gesamtpreis hat sich geändert. Bitte prüfen Sie den neuen Betrag und bestätigen Sie ihn."
          : "Die Preise sind geprüft und unverändert. Bitte bestätigen Sie die Auswahl." });
        zumKopf();
      }
    } catch {
      if (lebt.current) setMeldung({ ton: "error", text: PLAN_FEHLER.netz });
    }
    if (lebt.current) setArbeit(null);
  };

  // Bucht die bestätigten Sendungen nacheinander. Jeder Aufruf bucht höchstens EINE; alles außer „weiter offen und
  // bestätigt“ beendet die Schleife. Ein Zeitlimit oder Netzfehler heißt „Ausgang unbekannt“: Stand lesen, nie wiederholen.
  const bucheRest = async () => {
    setArbeit("buchen");
    let ohnePlatz = 0;
    let abgelaufen = false;
    try {
      while (lebt.current && planRef.current && planPhase(planRef.current) === "resume") {
        const vorher = planRef.current;
        const { neu, code } = await antwortVerarbeiten(await bookNextPlanPart(planId, vorher.revision));
        if (!neu) { abgelaufen = code === "PLAN_REFRESH_REQUIRED"; break; }
        if (neu.counts.booked === vorher.counts.booked && planPhase(neu) === "resume") {
          ohnePlatz += 1;
          if (ohnePlatz >= KAPAZITAET_MAX) {
            setMeldung({ ton: "info", text: "Gerade werden sehr viele Sendungen gebucht. Bitte versuchen Sie es in einigen Minuten mit „Weiter buchen“." });
            break;
          }
          await warte(KAPAZITAET_MS);
        } else ohnePlatz = 0;
      }
    } catch {
      if (lebt.current) {
        setMeldung({ ton: "error", text: PLAN_FEHLER.unklar, unklar: true });
        try { await leseStand(); } catch { /* der Knopf „Stand aktualisieren“ bleibt */ }
      }
    }
    if (abgelaufen && lebt.current) { await pruefePreise({ still: true }); return; }
    if (lebt.current) { setArbeit(null); zumKopf(); }
  };

  const bestaetigen = async (e) => {
    e.preventDefault();
    if (arbeit || !plan) return;
    if (plan.ownPickup && !uebergabeBestaetigt) {
      setAbholHinweis(OWN_PICKUP_TEXT.confirmMissing);
      document.getElementById("own-pickup-bestaetigung")?.focus();
      return;
    }
    if (!agb || !gueter) {
      setGueterFehler(gueter ? "" : "Bitte bestätigen Sie, dass keine ausgeschlossenen Gegenstände enthalten sind.");
      setMeldung({ ton: "error", text: "Bitte bestätigen Sie beide Angaben zu den Vertragsbedingungen." });
      return;
    }
    setGueterFehler(""); setMeldung(null); setArbeit("buchen");
    try {
      const { neu, code } = await antwortVerarbeiten(await confirmShipmentPlan(planId, {
        revision: plan.revision, confirmedTotalGrossCents: plan.openTotals.grossCents,
        ...legalBookingPayload(legalContext, { agbAccepted: agb, prohibitedGoodsAccepted: gueter }),
        ...(plan.ownPickup && !abholStand.confirmed ? ownPickupConfirmationPayload(abholStand) : {}),
        ...(referenz.trim() ? { referenceNumber: referenz.trim() } : {}),
        ...(trackingMail.trim() ? { trackingEmail: trackingMail.trim() } : {}),
      }));
      if (neu) { setPreisVorher(null); await bucheRest(); return; }
      if (code === "PLAN_REFRESH_REQUIRED" && lebt.current) { await pruefePreise({ still: true }); return; }
      // Die Übergabe gilt nicht mehr wie bestätigt: Stand neu lesen, die Bestätigung beginnt von vorn.
      if (code && code.startsWith("OWN_PICKUP_") && lebt.current) { setAbholBestaetigt(null); pruefeUebergabeErneut(); }
    } catch {
      if (lebt.current) {
        setMeldung({ ton: "error", text: PLAN_FEHLER.unklar, unklar: true });
        try { await leseStand(); } catch { /* siehe oben */ }
      }
    }
    if (lebt.current) setArbeit(null);
  };

  const aendereUebergabe = async (body) => {
    setArbeit("uebergabe"); setAbholFehler(""); setMeldung(null);
    const vorher = plan.totals.grossCents;
    try {
      const r = await setPlanOwnPickup(planId, { revision: plan.revision, ...body });
      const d = await lies(r);
      const neu = r.ok ? readShipmentPlan(d) : null;
      if (!lebt.current) return;
      if (neu) { uebernimm(neu); setPreisVorher(neu.totals.grossCents !== vorher ? vorher : null); }
      else { setAbholFehler(ownPickupErrorText(r.status, d)); try { await leseStand(); } catch { /* Meldung steht */ } }
    } catch {
      if (lebt.current) setAbholFehler(OWN_PICKUP_TEXT.failed);
    }
    if (lebt.current) setArbeit(null);
  };

  const beenden = async () => {
    setArbeit("beenden"); setMeldung(null);
    try { await antwortVerarbeiten(await cancelShipmentPlan(planId, plan.revision)); }
    catch { if (lebt.current) setMeldung({ ton: "error", text: PLAN_FEHLER.netz }); }
    if (lebt.current) { setArbeit(null); setBeendenFragen(false); zumKopf(); }
  };

  const holeLabel = async (teil) => {
    setLabelStand((s) => ({ ...s, [teil.position]: { laeuft: true } }));
    try {
      await downloadLabel(teil.shipmentId, teil.orderConfirmationNumber || undefined);
      if (lebt.current) setLabelStand((s) => ({ ...s, [teil.position]: { geladen: true } }));
    } catch (f) {
      // „Noch nicht bereit" ist ein Wartezustand, kein Fehler (wie auf der Erfolgsseite der Einzelbuchung).
      if (lebt.current) setLabelStand((s) => ({ ...s, [teil.position]: isLabelNotReady(f) ? { wartet: true } : { fehler: f.message } }));
    }
  };

  if (laden === "loading" && !plan) return <LoadingState text="Ihre Auswahl wird geladen …" />;
  if (!plan) {
    return laden === "missing"
      ? <EmptyState title="Diese Auswahl gibt es nicht mehr" text="Berechnen Sie die Pakete unter „Neue Sendung“ neu."
          action={<button type="button" className="btn btn-primary" onClick={onNewShipment}>Neue Sendung</button>} />
      : <ErrorState title="Die Auswahl konnte nicht geladen werden" text={PLAN_FEHLER.netz}
          action={<button type="button" className="btn btn-primary" onClick={() => ladeAlles()}>Erneut versuchen</button>} />;
  }

  const kopfzeile = planHeadline(plan);
  const preis = totalsText(plan.totals, "net");
  const offen = plan.counts.shipments - plan.counts.booked;
  const buchtGerade = arbeit === "buchen";
  const zeigtBestaetigung = phase === "confirm" && !buchtGerade;
  const beendbar = ["confirm", "refresh", "resume", "blocked"].includes(phase);

  return (
    <div className="vpl-seite" data-phase={buchtGerade ? "booking" : phase}>
      <section className="calc-panel vpl-stand" aria-labelledby="vpl-stand-titel">
        <h2 id="vpl-stand-titel" className="vpl-stand-titel" tabIndex={-1} ref={kopf}>
          {buchtGerade ? `Sendung ${Math.min(plan.counts.booked + 1, plan.counts.shipments)} von ${plan.counts.shipments} wird gebucht` : kopfzeile.title}
        </h2>
        <div role="status" aria-live="polite">
          <p className="vpl-stand-text">
            {buchtGerade ? "Bitte lassen Sie diese Seite geöffnet, bis alle Sendungen gebucht sind." : kopfzeile.text}
          </p>
          {buchtGerade && <progress className="vpl-fortschritt" max={plan.counts.shipments} value={plan.counts.booked}
            aria-label={`${plan.counts.booked} von ${plan.counts.shipments} Sendungen gebucht`} />}
        </div>
        {meldung && (
          <div className={`alert ${meldung.ton === "error" ? "alert-error" : "alert-info"} vpl-meldung`} role="alert">
            <span>{meldung.text}</span>
            {meldung.planId && <button type="button" className="btn btn-outline btn-sm" onClick={() => onOpenPlan(meldung.planId)}>Andere Auswahl öffnen</button>}
          </div>
        )}
        <dl className="vpl-daten">
          <div><dt>Versand</dt><dd>{shipmentsText(plan.counts.shipments)} mit {plan.serviceLabel}</dd></div>
          <div><dt>Übergabe</dt><dd>{plan.ownPickup
            ? <>{OWN_PICKUP_TEXT.own}<br />{ownPickupDayText(plan.handoverDate)}. {OWN_PICKUP_TEXT.noCollection}</>
            : <>{handoverText(plan)}{plan.fulfillmentMode === "pickup" && <><br />Je Sendung ein eigener Abholauftrag</>}</>}</dd></div>
          <div><dt>Zustellung</dt><dd>{lastDeliveryText(plan.lastDeliveryDateMax, plan.counts.shipments)}</dd></div>
          {plan.deliveryIsResidential !== null && <div><dt>Lieferadresse</dt><dd>{plan.deliveryIsResidential ? "Privatadresse" : "Geschäftsadresse"}</dd></div>}
          <div><dt>Gesamtpreis</dt><dd>
            <span className="vpl-preis-betrag">{preis.secondary.amount}</span> <span className="vpl-preis-zusatz">{preis.secondary.suffix}</span>
            <span className="vpl-preis-zweit">{preis.primary.amount} {preis.primary.suffix}, MwSt. {centsText(plan.totals.vatCents)}</span>
            {preisVorher !== null && <span className="vpl-preis-vorher">vorher {centsText(preisVorher)} inkl. MwSt.</span>}
          </dd></div>
          {plan.bookedTotals && plan.counts.booked > 0 && plan.counts.booked < plan.counts.shipments && (
            <div><dt>Davon gebucht</dt><dd>{centsText(plan.bookedTotals.grossCents)} inkl. MwSt. für {shipmentsText(plan.counts.booked)}</dd></div>
          )}
          {plan.difference && plan.counts.booked === 0 && phase !== "closed" && <div><dt>Vergleich</dt><dd>{differenceText(plan.difference, "net")}</dd></div>}
        </dl>
      </section>

      <section className="calc-panel vpl-teile" aria-labelledby="vpl-teile-titel">
        <h2 id="vpl-teile-titel" className="vpl-teile-titel">Ihre Sendungen</h2>
        <ol className="vpl-teile-liste">
          {plan.parts.map((t) => (
            <Teil key={t.position} teil={t} anzahl={plan.counts.shipments} label={labelStand[t.position]} onLabel={() => holeLabel(t)} />
          ))}
        </ol>
      </section>

      {fragtAbholung && abholung.status && !buchtGerade && (
        <section className="calc-panel vpl-uebergabe">
          <OwnPickupPanel status={abholung.status} busy={arbeit === "uebergabe"} error={abholFehler}
            collectionDay={plan.collectionDate} chosen={plan.ownPickup ? OWN_DAILY_PICKUP : COLLECTION} onRetry={pruefeUebergabeErneut}
            collectionText={plan.collectionDate ? `${handoverText({ ...plan, ownPickup: false })}, im Preis enthalten.` : ""}
            onSelect={() => { if (!arbeit) aendereUebergabe({ selected: true, confirmAtBooking: true }); }}
            onDeselect={() => { if (!arbeit) aendereUebergabe({ selected: false }); }} />
        </section>
      )}

      {bietetAbholung && !buchtGerade && (
        <section className="calc-panel vpl-uebergabe">
          <p className="own-pickup-zeile">{OWN_PICKUP_TEXT.changeRest}</p>
          {abholFehler && <p className="field-error" role="alert">{abholFehler}</p>}
          <button type="button" className="btn btn-outline" id="own-pickup-aendern" disabled={arbeit !== null}
            onClick={() => aendereUebergabe({ selected: false })}>
            {arbeit === "uebergabe" ? <><span className="spinner spinner-dark" /> Wird geändert …</> : OWN_PICKUP_TEXT.change}
          </button>
        </section>
      )}

      {zeigtBestaetigung && (
        <form className="calc-panel vpl-bestaetigung" onSubmit={bestaetigen} noValidate aria-labelledby="vpl-bestaetigung-titel">
          <h2 id="vpl-bestaetigung-titel" className="vpl-teile-titel">Bestätigen</h2>
          <details className="vpl-mehr">
            <summary>Referenz und Sendungsverfolgung angeben (optional)</summary>
            <div className="vpl-mehr-inhalt vpl-werte">
              <div className="field">
                <label className="field-label" htmlFor="vpl-referenz">Referenznummer für alle Sendungen</label>
                <input className="field-input" id="vpl-referenz" type="text" maxLength={REFERENCE_MAX_LENGTH} value={referenz} autoComplete="off"
                  onChange={(e) => setReferenz(sanitizeReferenceInput(e.target.value))} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="vpl-tracking">Weitere E-Mail für die Sendungsverfolgung</label>
                <input className="field-input" id="vpl-tracking" type="email" value={trackingMail} autoComplete="email" onChange={(e) => setTrackingMail(e.target.value)} />
              </div>
            </div>
          </details>
          {plan.ownPickup && (
            <OwnPickupConfirmation status={abholStand} checked={uebergabeBestaetigt} disabled={arbeit !== null}
              error={uebergabeBestaetigt ? "" : abholHinweis} onRetry={pruefeUebergabeErneut}
              onChange={(ja) => { setAbholBestaetigt(ja ? abholSchluessel : null); if (ja) setAbholHinweis(""); }} />
          )}
          <TermsModule accepted={agb} onChange={setAgb} prohibitedAccepted={gueter} mehrereSendungen={offen > 1}
            onProhibitedChange={(w) => { setGueter(w); if (w) setGueterFehler(""); }} prohibitedError={gueterFehler} legalContext={legalContext} />
          <p className="vpl-summe">Sie bestätigen {shipmentsText(offen)} für zusammen <strong>{centsText(plan.openTotals.grossCents)}</strong> inkl. MwSt.</p>
          <div className="vpl-aktionen">
            <button type="submit" className="btn btn-primary btn-lg" id="vpl-buchen" disabled={arbeit !== null || legalGateBlocks(legalContext)}>
              {confirmButtonText(plan)}
            </button>
          </div>
        </form>
      )}

      <div className="vpl-aktionen vpl-aktionen--seite">
        {phase === "refresh" && !buchtGerade && (
          <button type="button" className="btn btn-primary" id="vpl-pruefen" onClick={() => pruefePreise()} disabled={arbeit !== null}>
            {arbeit === "pruefen" ? <><span className="spinner" /> Preise werden geprüft …</> : "Offene Sendungen neu prüfen"}
          </button>
        )}
        {phase === "resume" && !buchtGerade && (
          <button type="button" className="btn btn-primary" id="vpl-weiter" onClick={() => { setMeldung(null); bucheRest(); }} disabled={arbeit !== null}>
            Weiter buchen
          </button>
        )}
        {["running", "unclear", "handover"].includes(phase) && !buchtGerade && (
          <button type="button" className="btn btn-outline" id="vpl-aktualisieren" onClick={() => { setMeldung(null); ladeAlles(); }} disabled={laden === "loading"}>Stand aktualisieren</button>
        )}
        {plan.counts.booked > 0 && !buchtGerade && <button type="button" className="btn btn-outline" onClick={onShipments}>Zu den Sendungen</button>}
        {["done", "closed"].includes(phase) && <button type="button" className="btn btn-outline" onClick={onNewShipment}>Neue Sendung</button>}
        {beendbar && !buchtGerade && !beendenFragen && (
          <button type="button" className="btn btn-link" id="vpl-beenden" disabled={arbeit !== null}
            onClick={() => (plan.counts.booked > 0 ? setBeendenFragen(true) : beenden())}>
            {plan.counts.booked > 0 ? "Offene Sendungen nicht buchen" : "Auswahl verwerfen"}
          </button>
        )}
      </div>
      {beendenFragen && beendbar && !buchtGerade && (
        <div className="calc-panel vpl-beenden" role="group" aria-labelledby="vpl-beenden-frage">
          <p id="vpl-beenden-frage">{offen === 1 ? "Die offene Sendung wird" : `Die ${offen} offenen Sendungen werden`} dann nicht gebucht. Die bereits gebuchten bleiben bestehen.</p>
          <div className="vpl-aktionen">
            <button type="button" className="btn btn-outline" id="vpl-beenden-ja" onClick={beenden} disabled={arbeit !== null}>Auswahl beenden</button>
            <button type="button" className="btn btn-link" onClick={() => setBeendenFragen(false)}>Zurück</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Teil({ teil, anzahl, label, onLabel }) {
  const status = PART_STATUS_VIEW[teil.status];
  const gebucht = PART_DONE.includes(teil.status);
  const { primary, secondary } = totalsText(teil.totals, "net");
  const inhalt = teil.packages.map((p) => parcelLabel(p));
  return (
    <li className="vpl-teil" data-status={teil.status}>
      <div className="vpl-teil-kopf">
        <h3 className="vpl-teil-titel">Sendung {teil.position} von {anzahl}</h3>
        <span className={`badge ${status.badge}`}>{status.label}</span>
      </div>
      <p className="vpl-teil-zeile">{parcelsText(teil.packages.length)}: {inhalt.join("; ")}</p>
      {teil.goodsValue !== null && <p className="vpl-teil-zeile">Warenwert {centsText(Math.round(teil.goodsValue * 100))}</p>}
      <p className="vpl-teil-zeile">{primary.amount} {primary.suffix} ({secondary.amount} {secondary.suffix})
        {teil.deliveryDateMax ? `, ${lastDeliveryText(teil.deliveryDateMax, 1)}` : ""}</p>
      {gebucht && teil.ownPickup && <p className="vpl-teil-zeile">{OWN_PICKUP_TEXT.badge}{teil.handoverUnderReview ? `: ${OWN_PICKUP_TEXT.underReview}` : ""}</p>}
      {gebucht && teil.trackingNumber && <p className="vpl-teil-zeile">Sendungsnummer <CopyableNumber value={teil.trackingNumber} label="Sendungsnummer" /></p>}
      {teil.rejection && <p className="vpl-teil-zeile vpl-teil-grund">{rejectionText(teil.rejection)}</p>}
      {/* Manche Etiketten holt der Server erst beim Abruf. Der Knopf steht deshalb bei jeder gebuchten Sendung. */}
      {gebucht && (
        <button type="button" className="btn btn-outline btn-sm" id={`vpl-label-${teil.position}`} onClick={onLabel} disabled={!!label?.laeuft}>
          {label?.laeuft ? <><span className="spinner spinner-dark" /> Wird geladen …</> : `Versandlabel ${teil.position} ${teil.labelReady || label?.geladen ? "herunterladen" : "abrufen"}`}
        </button>
      )}
      {label?.wartet && <p className="vpl-teil-zeile" role="status">{LABEL_TEXT_NICHT_BEREIT}</p>}
      {label?.fehler && <p className="field-error" role="alert">{label.fehler}</p>}
    </li>
  );
}
