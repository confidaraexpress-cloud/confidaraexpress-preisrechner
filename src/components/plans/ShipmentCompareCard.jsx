import React, { useEffect, useId, useRef, useState } from "react";
import { createShipmentPlan } from "../../api/shipmentPlansApi";
import {
  COMPARE_REASON_TEXT, JOINT_OWN_PICKUP_HINT, PLAN_FEHLER, comparisonGroups, comparisonSummaryText, compositionText, coverageText, handoverText, lastDeliveryText,
  timeLimitText, needsParcelValues, optionTitle, ownPickupDifferenceText, ownPickupGroupTitle, parcelRows, parcelsText, parseGoodsValue, planErrorText, priceCaveatText, sameDayText, splitComparisons, totalsText,
} from "../../utils/shipmentPlanView.mjs";
import { HANDOVER_CHOICE_TEXT } from "../../utils/ownPickupOffer.mjs";

// Gemeinsam oder einzeln versenden — die Gegenüberstellung über der Tarifliste (Betreiberauftrag 2026-12-27).
//
// REINE AUSKUNFT bis zum Knopf „Einzeln versenden vorbereiten“: Er legt eine Auswahl an, bestellt aber nichts. Gebucht
// wird erst auf der Seite „Mehrere Sendungen“ nach einer eigenen Bestätigung. Jede Zahl kommt vom Server
// (utils/shipmentPlanView.mjs); die Tarifliste darunter bleibt unverändert und unabhängig von dieser Fläche.

function Variante({ option, empfohlen, vatMode, aktion }) {
  const { primary, secondary } = totalsText(option.totals, vatMode);
  const vorbehalt = priceCaveatText(option);
  const zuschlag = sameDayText(option);
  // Mit Daily Pickup übergibt der Kunde jede Sendung selbst; der Unterschied gilt nur für diesen Weg und steht deshalb hier.
  const eigene = !!option.handover;
  const unterschied = eigene ? ownPickupDifferenceText(option, vatMode) : "";
  return (
    <li className={`vpl-option${empfohlen ? " vpl-option--empfohlen" : ""}`} data-option={eigene ? `${option.kind}-daily` : option.kind}>
      <div className="vpl-option-kopf">
        <h4 className="vpl-option-titel">{optionTitle(option)}</h4>
        {empfohlen && <span className="badge badge-blue">Günstiger als gemeinsam</span>}
      </div>
      <p className="vpl-option-zusammensetzung">{compositionText(option)}</p>
      <p className="vpl-preis">
        <span className="vpl-preis-betrag">{primary.amount}</span>{" "}
        <span className="vpl-preis-zusatz">{primary.suffix}</span>
        <span className="vpl-preis-zweit">{secondary.amount} {secondary.suffix}</span>
      </p>
      <p className="vpl-option-termin">{lastDeliveryText(option.lastDeliveryDateMax, option.shipments)}</p>
      {unterschied && <p className="vpl-option-hinweis">{unterschied}</p>}
      {eigene && option.kind === "joint" && <p className="vpl-option-hinweis">{JOINT_OWN_PICKUP_HINT}</p>}
      {zuschlag && <p className="vpl-option-hinweis">{zuschlag}</p>}
      {vorbehalt && <p className="vpl-option-hinweis">{vorbehalt}</p>}
      {aktion && <div className="vpl-option-aktion">{aktion}</div>}
    </li>
  );
}

const schluesselVon = (o) => `${o.optionKey}|${o.handover || ""}`;
// „Günstiger als gemeinsam“ steht nur an einer Aufteilung, die der Server empfiehlt und deren Unterschied er beziffert. Das
// Schild nennt die Vergleichsseite: Daneben kann „Einzeln mit Daily Pickup“ stehen und noch weniger kosten.
const istEmpfohlen = (v, o) => !o.handover && v.recommended === o.kind && o.kind !== "joint" && !!v.difference && v.difference.status !== "unknown";

/* Eine bleibende Hülle über alle Zustände: Wächst die Fläche von „wird verglichen“ zum Ergebnis, bleibt ihre Oberkante
   stehen, statt dass der Browser die Liste darunter festhält und den Vergleich aus dem Bild schiebt. */
export function ShipmentCompareCard(props) {
  if (props.status === "idle") return null;
  return <div className="vpl-platz"><Vergleichsflaeche {...props} /></div>;
}

function Vergleichsflaeche({ status, comparison, reason, onRetry, vatMode, onPlanCreated, onOpenPlan, onContinue = null, latestTime = "" }) {
  const titelId = useId();
  const [vorbereitung, setVorbereitung] = useState(null);

  if (status === "loading") {
    return (
      <section className="vpl-vergleich vpl-vergleich--laedt" role="status">
        <p className="vpl-laden"><span className="spinner spinner-dark" /> Gemeinsamer Versand und Einzelsendungen werden verglichen …</p>
      </section>
    );
  }
  if (status !== "ready" || !comparison) {
    const text = COMPARE_REASON_TEXT[reason];
    if (!text) return null;
    return (
      <p className="vpl-ohne-vergleich" role="status">
        {text}{" "}
        {reason === "quotes_failed" && <button type="button" className="btn btn-link" onClick={onRetry}>Erneut vergleichen</button>}
      </p>
    );
  }
  const { main, daily, more } = splitComparisons(comparison);
  if (!main) return null;

  const { booking } = comparison;
  const uhrzeitHinweis = timeLimitText(comparison.deliverBy, latestTime);
  // Der Server sagt mit `guided`, ob sich eine Aufteilung vorbereiten lässt; gemeinsam gebucht wird über die Liste darunter.
  // Mehrere Vergleiche stehen untereinander: Ab dem zweiten trägt die Kennung dessen Platz.
  const platz = (vergleich) => (vergleich === main ? "" : `-${comparison.comparisons.indexOf(vergleich) + 1}`);
  const aktion = (vergleich, option) => (option.guided && option.kind !== "joint" ? (
    <button type="button" className="btn btn-outline" id={`vpl-vorbereiten-${option.kind}${option.handover ? "-daily" : ""}${platz(vergleich)}`}
      aria-expanded={vorbereitung?.schluessel === schluesselVon(option)}
      onClick={() => setVorbereitung({ schluessel: schluesselVon(option), vergleich, option })}>
      {option.handover ? "Mit Daily Pickup vorbereiten" : option.kind === "separate" ? "Einzeln versenden vorbereiten" : "Gruppen vorbereiten"}
    </button>
  ) : onContinue && booking.enabled && booking.needsDetails && option.kind === "separate" ? (
    // Im Rechner stehen nur Orte: Der Wunsch reist mit den Eingaben weiter, Preise werden dort neu berechnet.
    <button type="button" className="btn btn-outline" id={`vpl-weiter-separate${option.handover ? "-daily" : ""}${platz(vergleich)}`}
      onClick={() => onContinue(vergleich.serviceLabel, option.handover || null)}>
      {option.handover ? "Mit Daily Pickup vormerken" : "Einzeln versenden vormerken"}
    </button>
  ) : null);
  const optionen = (v, liste, benanntDurch) => (
    <ul className="vpl-optionen" aria-labelledby={benanntDurch}>
      {liste.map((o) => (
        <Variante key={schluesselVon(o)} option={o} empfohlen={istEmpfohlen(v, o)} vatMode={vatMode} aktion={aktion(v, o)} />
      ))}
    </ul>
  );
  // Reguläre Abholung und Daily Pickup stehen getrennt: Jede Gruppe hat ihren eigenen Tag, und die Tage können verschieden sein.
  const liste = (v) => {
    const { regular, own } = comparisonGroups(v);
    const satz = comparisonSummaryText(v, vatMode);
    const eigeneId = `${titelId}-daily${platz(v)}`;
    return (
      <>
        {regular.length > 0 && optionen(v, regular)}
        {satz && <p className="vpl-unterschied">{satz}</p>}
        {own.length > 0 && (
          <div className="vpl-daily" data-daily-gruppe>
            <p className="vpl-weiterer-titel" id={eigeneId}>{ownPickupGroupTitle(own[0])}</p>
            {optionen(v, own, eigeneId)}
            <p className="vpl-option-hinweis">{HANDOVER_CHOICE_TEXT.ownHint} Wir beauftragen dafür keine Abholung.{own[0].note ? ` ${own[0].note}` : ""}</p>
          </div>
        )}
      </>
    );
  };
  const zeile = (v) => (comparisonGroups(v).regular.length > 0 ? `${v.serviceLabel}, ${handoverText(v)}` : v.serviceLabel);
  const passt = (v) => vorbereitung && vorbereitung.vergleich.key === v.key;
  const formular = (v) => (passt(v) ? (
    <Vorbereitung key={vorbereitung.schluessel} comparison={comparison} option={vorbereitung.option} vergleich={v}
      onAbbrechen={() => setVorbereitung(null)} onPlanCreated={onPlanCreated} onOpenPlan={onOpenPlan} />
  ) : null);

  const abweichung = (v) => v.deviatesFromDate && comparisonGroups(v).regular.length > 0 && <p className="vpl-option-hinweis">Dieser Termin weicht von Ihrem Versanddatum ab.</p>;
  const weiterer = (v) => (
    <div key={v.key} className="vpl-weiterer">
      <h4 className="vpl-weiterer-titel">{zeile(v)}</h4>
      {abweichung(v)}
      {liste(v)}
      {formular(v)}
    </div>
  );

  return (
    <section className="vpl-vergleich" aria-labelledby={titelId} id="paketvergleich">
      <div className="vpl-kopf">
        <h3 className="vpl-titel" id={titelId}>{parcelsText(comparison.parcelCount)}: gemeinsam oder einzeln?</h3>
        <p className="vpl-unterzeile">{zeile(main)}</p>
        {abweichung(main)}
      </div>
      {liste(main)}
      {uhrzeitHinweis && <p className="vpl-option-hinweis">{uhrzeitHinweis}</p>}
      {formular(main)}
      {daily && weiterer(daily)}
      {!booking.enabled && (
        <p className="vpl-option-hinweis" id="vpl-nicht-freigeschaltet">
          Die gemeinsame Buchung mehrerer Einzelsendungen ist noch nicht freigeschaltet. Sie können jedes Paket als eigene
          Sendung anlegen.
        </p>
      )}
      {booking.enabled && booking.needsDetails && (
        <p className="vpl-option-hinweis">Für die Buchung fehlen noch Angaben zu Absender, Empfänger oder Ware.</p>
      )}
      <details className="vpl-mehr">
        <summary>{more.length > 0 ? "Weitere Vergleiche und geprüfter Umfang" : "Was wurde verglichen?"}</summary>
        <div className="vpl-mehr-inhalt">
          <p>{coverageText(comparison.coverage)}</p>
          {(main.fulfillmentMode === "pickup" || daily) && (
            <p>
              Für jede Sendung mit regulärer Abholung wird ein eigener Abholauftrag erteilt. Wie oft ein Fahrer kommt, bestimmt der Paketdienst.
            </p>
          )}
          {more.map(weiterer)}
        </div>
      </details>
    </section>
  );
}

// Was vor dem Anlegen noch fehlt: die Art der Lieferadresse (nur wenn der Tarif sie braucht) und bei verschiedenen
// Paketen der Warenwert je Paket. Gleiche Pakete teilt der Server gleichmäßig auf.
function Vorbereitung({ comparison, option, vergleich, onAbbrechen, onPlanCreated, onOpenPlan }) {
  const basis = useId();
  const kopf = useRef(null);
  const zeilen = needsParcelValues(comparison) ? parcelRows(comparison) : [];
  const [privat, setPrivat] = useState(null);
  const [fragtAdressart, setFragtAdressart] = useState(option.needsAddressType);
  const [werte, setWerte] = useState({});
  const [fehler, setFehler] = useState({});
  const [meldung, setMeldung] = useState(null);
  const [laeuft, setLaeuft] = useState(false);
  useEffect(() => { kopf.current?.focus({ preventScroll: false }); }, []);
  // Wer inzwischen auf einer anderen Seite ist, wird nicht zurückgeholt. „Neue Sendung“ nennt die angelegte Auswahl.
  const lebt = useRef(true);
  useEffect(() => { lebt.current = true; return () => { lebt.current = false; }; }, []);

  const absenden = async (e) => {
    e.preventDefault();
    if (laeuft) return;
    const f = {};
    if (fragtAdressart && privat === null) f.adresse = "Bitte wählen Sie die Art der Lieferadresse.";
    const parcelValues = [];
    for (const z of zeilen || []) {
      const n = parseGoodsValue(werte[z.nr]);
      if (n === null) f[z.nr] = "Bitte einen Betrag eingeben, z. B. 49,90.";
      parcelValues.push(n);
    }
    setFehler(f);
    setMeldung(null);
    const erstes = Object.keys(f)[0];
    if (erstes) {
      document.getElementById(erstes === "adresse" ? `${basis}-geschaeft` : `${basis}-wert-${erstes}`)?.focus();
      return;
    }
    setLaeuft(true);
    try {
      const r = await createShipmentPlan({
        comparisonId: comparison.comparisonId, optionKey: option.optionKey,
        ...(comparison.deliverBy ? { deliverBy: comparison.deliverBy } : {}),
        ...(privat === null ? {} : { deliveryIsResidential: privat }),
        ...(parcelValues.length > 0 ? { parcelValues } : {}),
        ...(option.handover ? { handover: option.handover } : {}),
      });
      let d = null;
      try { d = await r.json(); } catch { d = null; }
      if (!lebt.current) return;
      if (r.ok && d && d.planId) { onPlanCreated(d.planId); return; }
      // Erst die frische Preisprüfung kann ergeben, dass ein Teil die Adressart braucht: dann erscheint die Frage.
      if (d && d.code === "ADDRESS_TYPE_REQUIRED") setFragtAdressart(true);
      setMeldung({ text: planErrorText(r.status, d), planId: d && typeof d.planId === "string" ? d.planId : null });
    } catch {
      if (!lebt.current) return;
      setMeldung({ text: PLAN_FEHLER.netz, planId: null });
    }
    setLaeuft(false);
  };

  return (
    <form className="vpl-vorbereitung" onSubmit={absenden} noValidate aria-labelledby={`${basis}-titel`}>
      <h4 className="vpl-vorbereitung-titel" id={`${basis}-titel`} tabIndex={-1} ref={kopf}>
        {option.handover ? `${vergleich.serviceLabel}: einzeln mit Daily Pickup` : `${optionTitle(option)} mit ${vergleich.serviceLabel}`}
      </h4>
      <p className="vpl-option-hinweis">Wir prüfen jede Sendung einzeln und zeigen Ihnen danach den Gesamtpreis. Bestellt wird dabei noch nichts.</p>
      {fragtAdressart && (
        <fieldset className="vpl-feldgruppe" aria-describedby={fehler.adresse ? `${basis}-adresse-fehler` : undefined}>
          <legend>Art der Lieferadresse</legend>
          {[[false, "geschaeft", "Geschäftsadresse"], [true, "privat", "Privatadresse"]].map(([wert, id, name]) => (
            <label key={id} className="vpl-wahl" htmlFor={`${basis}-${id}`}>
              <input type="radio" id={`${basis}-${id}`} name={`${basis}-adresse`} checked={privat === wert} onChange={() => setPrivat(wert)} />
              <span>{name}</span>
            </label>
          ))}
          {fehler.adresse && <span className="field-error" id={`${basis}-adresse-fehler`} role="alert">{fehler.adresse}</span>}
        </fieldset>
      )}
      {zeilen === null && <p className="field-error" role="alert">Die Pakete ließen sich nicht zuordnen. Bitte berechnen Sie die Angebote neu.</p>}
      {zeilen && zeilen.length > 0 && (
        <fieldset className="vpl-feldgruppe">
          <legend>Warenwert je Paket in Euro</legend>
          <p className="vpl-option-hinweis">Zusammen ergeben die Werte den Warenwert, den Sie oben für alle Pakete angegeben haben.</p>
          <div className="vpl-werte">
            {zeilen.map((z) => (
              <div key={z.nr} className="field">
                <label className="field-label" htmlFor={`${basis}-wert-${z.nr}`}>Paket {z.nr} <span className="vpl-wert-mass">{z.label}</span></label>
                <input className="field-input" id={`${basis}-wert-${z.nr}`} type="text" inputMode="decimal" autoComplete="off" value={werte[z.nr] || ""}
                  onChange={(e) => setWerte((w) => ({ ...w, [z.nr]: e.target.value }))}
                  aria-invalid={fehler[z.nr] ? "true" : undefined} aria-describedby={fehler[z.nr] ? `${basis}-wert-${z.nr}-fehler` : undefined} />
                {fehler[z.nr] && <span className="field-error" id={`${basis}-wert-${z.nr}-fehler`}>{fehler[z.nr]}</span>}
              </div>
            ))}
          </div>
        </fieldset>
      )}
      {meldung && (
        <div className="alert alert-error" role="alert">
          <span>{meldung.text}</span>
          {meldung.planId && <button type="button" className="btn btn-outline btn-sm" onClick={() => onOpenPlan(meldung.planId)}>Laufende Auswahl öffnen</button>}
        </div>
      )}
      <div className="vpl-aktionen">
        <button type="submit" className="btn btn-primary" id="vpl-anlegen" disabled={laeuft || zeilen === null}>
          {laeuft ? <><span className="spinner" /> Sendungen werden geprüft …</> : "Sendungen prüfen"}
        </button>
        <button type="button" className="btn btn-outline" onClick={onAbbrechen} disabled={laeuft}>Abbrechen</button>
      </div>
    </form>
  );
}
