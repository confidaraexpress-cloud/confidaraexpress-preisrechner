import React from "react";
import { carrierAppliesLabel, LABEL_HANDLING_TEXT } from "../../utils/labelHandling.mjs";
import { OptionenGruppe } from "../ui/OptionenGruppe";
import { Switch } from "../ui/Switch";
import { Werte } from "../ui/Werte";

// Zusätzliche Optionen — REINE DARSTELLUNG. Bündelt die optionale Referenznummer
// (Wert/Sanitizing bleiben im Orchestrator: BookingPage.form.reference +
// updReference), zwei optionale Zusatzempfänger für Versandinformationen und die
// Wahl des Labeldruckformats (A4/A6). Keine eigene Businesslogik: labelFormat ist
// reiner /book-Payload-Wert ohne Preis-/Reprice-Einfluss; Default A4 wird im
// Orchestrator gesetzt und hier sichtbar vorausgewählt.
//
// Progressive Disclosure: Jede Option zeigt im Grundzustand nur eine Schalterzeile;
// die Detailfelder erscheinen erst nach dem Einschalten. Auch die Schalterzustände
// und die Validierung liegen im Orchestrator — dieses Modul bleibt zustandslos.
// Die Zusatzzeile nennt jetzt nur noch das ENTSCHEIDUNGSKRITERIUM — welchen
// Drucker man hat. „auf normalem Papier" und „Kompaktes Etikettenformat" waren
// Umschreibungen derselben Tatsache und sprengten die kompakte Auswahl auf drei
// Zeilen. Es geht keine Information verloren, die zur Wahl nötig ist: DIN A4 =
// normaler Drucker, DIN A6 = Labeldrucker. Die Werte selbst sind unverändert.
//
// TG22 Paket B: WELCHE Formate wählbar sind, sagt das Angebot (`labelFormatOptions`, vom
// Orchestrator als Liste übergeben). Ohne Optionen gibt es keine Auswahl — dann steht an
// ihrer Stelle höchstens der neutrale Hinweis, in welchen Formaten das Label geliefert wird.
const LABEL_FORMATS = [
  { id: "A4", name: "DIN A4", desc: "Standarddruck" },
  { id: "A6", name: "DIN A6", desc: "Labeldrucker" },
];

const formatName = (id) => (LABEL_FORMATS.find(f => f.id === id) || LABEL_FORMATS[0]).name;

// Kurzangabe der eingeschalteten Optionen für den zugeklappten Kopf auf schmalen Bildschirmen: was gesetzt ist, bleibt
// lesbar, ohne die Gruppe zu öffnen. Das Standardformat des Angebots ist keine Abweichung.
function gesetzteOptionen({ referenceEnabled, reference, trackingEmailEnabled, labelEmailAktiv, wahlformate, labelFormat }) {
  const standard = wahlformate.some(f => f.id === "A4") ? "A4" : wahlformate[0]?.id;
  const nummer = String(reference || "").trim();
  return [
    referenceEnabled && (nummer ? `Referenz ${nummer}` : "Referenz ohne Nummer"),
    trackingEmailEnabled && "weitere Adresse für die Sendungsverfolgung",
    labelEmailAktiv && "weitere Adresse für das Versandlabel",
    wahlformate.length > 0 && labelFormat !== standard && formatName(labelFormat),
  ].filter(Boolean);
}

// Eine Zusatzadresse: Schalterzeile + (eingeschaltet) ein E-Mail-Feld. Beide
// Optionen sehen identisch aus und unterscheiden sich nur im Text und im Umfang
// dessen, was der Empfänger später bekommt.
function EmailOption({ id, label, enabled, onEnabledChange, value, onChange, error }) {
  const fieldId = `${id}-input`;
  const errorId = `${id}-error`;
  return (
    <div className="addopt-option">
      <Switch id={id} checked={enabled} onChange={onEnabledChange} label={<Werte>{label}</Werte>} />
      {enabled && (
        <div className="addopt-reveal">
          <div className="field">
            <label className="field-label" htmlFor={fieldId}>E-Mail-Adresse</label>
            <input
              id={fieldId}
              type="email"
              className={`field-input${error ? " field-input-error" : ""}`}
              value={value}
              onChange={e => onChange(e.target.value)}
              placeholder="name@unternehmen.de"
              maxLength={255}
              aria-invalid={error ? "true" : undefined}
              aria-describedby={error ? errorId : undefined}
            />
            {error && <span className="field-error" id={errorId}>{error}</span>}
          </div>
        </div>
      )}
    </div>
  );
}

export function AdditionalOptionsModule({
  reference, onReferenceChange, referenceEnabled, onReferenceEnabledChange, referenceError,
  // Referenzauftrag 2026-11-05: Zeichenzähler (Länge wie die Buchungsschranke zählt) und der Satz zum Angebot
  // (`{ status, text, caveat }` oder null) — beides berechnet der Orchestrator aus utils/referenceNumber.mjs.
  referenceLength = 0, referenceMaxLength = 35, referenceLabelHint = null,
  labelFormat, onLabelFormatChange, labelFormatEnabled, onLabelFormatEnabledChange,
  labelFormatOptions, labelDeliveryInfo, labelHandling,
  trackingEmail, onTrackingEmailChange, trackingEmailEnabled, onTrackingEmailEnabledChange,
  trackingEmailError,
  labelTrackingEmail, onLabelTrackingEmailChange, labelTrackingEmailEnabled,
  onLabelTrackingEmailEnabledChange, labelTrackingEmailError,
  // Eigene Lieferscheinnummer. Bewusst OHNE Schalter: das Feld erscheint nur, wenn es
  // fachlich überhaupt anwendbar ist (Kontomodus „Eigenes Lieferscheinsystem" UND eine
  // Sendung mit Lagerbezug) — ein Schalter davor wäre eine zweite Entscheidung über
  // dieselbe Sache. `deliveryNoteText` kommt vom Aufrufer, damit dieses Modul keine
  // eigene Textquelle bekommt.
  showExternalDeliveryNote, externalDeliveryNoteNumber, onExternalDeliveryNoteNumberChange,
  deliveryNoteText,
}) {
  const wahlformate = Array.isArray(labelFormatOptions)
    ? LABEL_FORMATS.filter(f => labelFormatOptions.includes(f.id))
    : [];
  const carrierBringtLabel = carrierAppliesLabel({ labelHandling });
  const zuPruefen = Boolean(referenceError || trackingEmailError || (!carrierBringtLabel && labelTrackingEmailError));
  return (
    <div className="calc-panel addopt-panel mb-16">
      <div className="calc-panel-header"><h3>Zusätzliche Optionen</h3></div>
      <div className="calc-panel-body">
        <OptionenGruppe
          titel="Referenz, E-Mails, Druckformat"
          leerText="Keine zusätzliche Option gewählt"
          abweichungen={gesetzteOptionen({
            referenceEnabled, reference, trackingEmailEnabled,
            labelEmailAktiv: !carrierBringtLabel && labelTrackingEmailEnabled, wahlformate, labelFormat,
          })}
          erzwungen={zuPruefen}
        >
        {/* 1) Optionale Referenznummer. Referenzauftrag 2026-11-05: kein stilles Kürzen mehr — das Feld
            zeigt die Länge an, die Meldung (zu lang, `<` `>`) kommt vom Orchestrator, und darunter steht,
            was mit der Referenz bei DIESEM Angebot geschieht (`referenceLabelHint`, serverseitige Aussage). */}
        <div className="addopt-option">
          <Switch
            id="booking-reference-toggle"
            checked={referenceEnabled}
            onChange={onReferenceEnabledChange}
            label="Eigene Referenznummer hinzufügen"
          />
          {referenceEnabled && (
            <div className="addopt-reveal">
              <div className="field">
                <label className="field-label" htmlFor="booking-reference">Referenznummer / Bestellnummer</label>
                <input
                  id="booking-reference"
                  className={`field-input${referenceError ? " field-input-error" : ""}`}
                  value={reference}
                  onChange={e => onReferenceChange(e.target.value)}
                  placeholder="z. B. Bestellnummer, Kostenstelle …"
                  aria-invalid={referenceError ? "true" : undefined}
                  aria-describedby={[
                    referenceError ? "booking-reference-error" : null,
                    "booking-reference-count",
                    referenceLabelHint ? "booking-reference-label" : null,
                  ].filter(Boolean).join(" ")}
                />
                {referenceError && <span className="field-error" id="booking-reference-error" role="alert">{referenceError}</span>}
                <div className="addopt-reference-meta">
                  <span className="field-hint">Optional – z. B. Bestellnummer, Kostenstelle oder interne Referenz.</span>
                  <span
                    id="booking-reference-count"
                    className={`addopt-reference-counter${referenceLength > referenceMaxLength ? " is-over" : ""}`}
                    aria-live="polite"
                  >
                    {referenceLength}/{referenceMaxLength} Zeichen
                  </span>
                </div>
                {referenceLabelHint && (
                  <p className="addopt-reference-label" id="booking-reference-label" data-reference-on-label={referenceLabelHint.status}>
                    {referenceLabelHint.text}
                    {referenceLabelHint.caveat && <span className="addopt-reference-caveat"> {referenceLabelHint.caveat}</span>}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 2) Zusatzempfänger: nur Trackinginformationen, KEIN Label. */}
        <EmailOption
          id="booking-tracking-email-toggle"
          label="Link zur Sendungsverfolgung an weitere E-Mail-Adresse senden"
          enabled={trackingEmailEnabled}
          onEnabledChange={onTrackingEmailEnabledChange}
          value={trackingEmail}
          onChange={onTrackingEmailChange}
          error={trackingEmailError}
        />

        {/* 3) Zusatzempfänger: Trackinginformationen UND Versandlabel als PDF.
            Bringt der Versanddienstleister das Label mit, gibt es für den Kunden kein PDF — dann wird
            diese Option nicht angeboten; der Ablauf steht unter der Gruppe. */}
        {!carrierBringtLabel && (
          <EmailOption
            id="booking-label-email-toggle"
            label="Versandlabel und Link zur Sendungsverfolgung an weitere E-Mail-Adresse senden"
            enabled={labelTrackingEmailEnabled}
            onEnabledChange={onLabelTrackingEmailEnabledChange}
            value={labelTrackingEmail}
            onChange={onLabelTrackingEmailChange}
            error={labelTrackingEmailError}
          />
        )}

        {/* 4) Labeldruckformat — nur die Formate, die DIESES Angebot anbietet, Default A4.
            Der Schalter heißt „ändern": ausgeschaltet gilt weiterhin das Standardformat,
            es fehlt nicht. Ohne Optionen keine Auswahl (fail-closed), höchstens der
            neutrale Lieferhinweis. */}
        {wahlformate.length > 0 ? (
          <div className="addopt-option">
            <Switch
              id="booking-labelformat-toggle"
              checked={labelFormatEnabled}
              onChange={onLabelFormatEnabledChange}
              label="Druckformat des Versandlabels ändern"
              hint={`Aktuell: ${formatName(labelFormat)}`}
            />
            {labelFormatEnabled && (
              <div className="addopt-reveal">
                <div className="labelfmt-group ce-segment" role="radiogroup" aria-label="Labelformat wählen">
                  {wahlformate.map(f => {
                    const selected = labelFormat === f.id;
                    return (
                      <label key={f.id} className={`labelfmt-card ce-segment-option${selected ? " labelfmt-card--selected" : ""}`}>
                        <input
                          type="radio"
                          name="labelFormat"
                          value={f.id}
                          checked={selected}
                          onChange={() => onLabelFormatChange(f.id)}
                        />
                        <span className="labelfmt-radio" aria-hidden="true" />
                        <span className="labelfmt-main">
                          <span className="labelfmt-name">{f.name}</span>
                          <span className="labelfmt-desc">{f.desc}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                <span className="field-hint">Gilt für den Druck Ihres Versandlabels.</span>
              </div>
            )}
          </div>
        ) : null}
        </OptionenGruppe>

        {/* Was mit dem Label geschieht, ist eine Auskunft und keine Option: Sie steht außerhalb der Gruppe und bleibt
            auch auf schmalen Bildschirmen lesbar. */}
        {carrierBringtLabel && (
          <div className="addopt-option addopt-label-info" id="booking-label-carrier-info">
            <span className="field-hint">{LABEL_HANDLING_TEXT.booking}</span>
          </div>
        )}
        {wahlformate.length === 0 && labelDeliveryInfo && (
          <div className="addopt-option addopt-label-info" id="booking-label-delivery-info">
            <span className="field-hint">{labelDeliveryInfo}</span>
          </div>
        )}

        {/* 5) Eigene Lieferscheinnummer — nur bei Kontomodus „Eigenes Lieferschein-
            system" und einer Sendung mit Lagerbezug. Optional: ein Unternehmen kann
            seinen Lieferschein weiterhin vollständig außerhalb von Confidara führen. */}
        {showExternalDeliveryNote && deliveryNoteText && (
          <div className="addopt-option">
            <div className="field">
              <label className="field-label" htmlFor="booking-external-delivery-note">
                {deliveryNoteText.externalFieldLabel}
              </label>
              <input
                id="booking-external-delivery-note"
                className="field-input"
                value={externalDeliveryNoteNumber}
                onChange={e => onExternalDeliveryNoteNumberChange(e.target.value)}
                placeholder={deliveryNoteText.externalFieldPlaceholder}
                maxLength={deliveryNoteText.externalFieldMaxLen}
              />
              <span className="field-hint">{deliveryNoteText.externalFieldHint}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
