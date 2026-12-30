import React, { useRef } from "react";
import { EmptyState, ErrorState, ListSkeleton, NoResultsState } from "../ui/StateView";
import { Werte } from "../ui/Werte";
import { provision as provisionsMotiv } from "../ui/raumsymbole.mjs";
import { PartnerFilterLeiste } from "./PartnerFilterLeiste";
import { PartnerGeldstufen } from "./PartnerGeldstufen";
import { PartnerSymbol } from "./PartnerKopf";
import { getPartnerCommissions } from "../../api/partnerApi";
import { usePartnerData } from "../../hooks/usePartnerData";
import { usePartnerFilter } from "../../hooks/usePartnerFilter";
import { filterCommissions, filterFelder, monatsWahl, trefferText } from "../../utils/salesPartnerFilter.mjs";
import {
  BASIS_TEXTS,
  PARTNER_TEXTS,
  commissionBasisText,
  commissionOrigin,
  commissionSummary,
  commissionTypeMeta,
  entryStageMeta,
  formatCents,
  formatIsoDate,
  formatMonth,
  formatPercent,
  isAfterOwnBasis,
  isCorrectionEntry,
  normalizeCommissions,
  payableLabel,
} from "../../utils/salesPartnerView.mjs";

const FEHLER = "Ihre Provisionen konnten nicht geladen werden.";

function TypeBadge({ type }) {
  const [cls, label] = commissionTypeMeta(type);
  return <span className={`badge ${cls}`}>{label}</span>;
}

// Vorgang: Referenz, Buchungsart (Rücknahme/Korrektur sichtbar) und eine
// Notiz des Servers — als reiner Text.
function ReferenceCell({ entry }) {
  return (
    <div className="spp-cell-main">
      <span>{entry.reference || "—"}</span>
      {isCorrectionEntry(entry) && <TypeBadge type={entry.type} />}
      {entry.note && <span className="spp-cell-sub">{entry.note}</span>}
    </div>
  );
}

// Herkunft: Kunde bzw. Teammitglied, darunter die Ebene.
function OriginCell({ entry }) {
  const [wer, ebene] = commissionOrigin(entry);
  return (
    <div className="spp-cell-main">
      <span>{wer}</span>
      {ebene && <span className="spp-cell-sub">{ebene}</span>}
    </div>
  );
}

// Provisionsfähige Basis, darunter der Satz — beides Werte des Servers; ein
// unbekannter Satz (etwa bei einer Korrektur) entfällt statt „Satz —". Rechnet
// eine Teambuchung nach Abzug der Direktprovision, steht das an der Basis.
function BasisCell({ entry }) {
  const satz = formatPercent(entry.ratePercent);
  return (
    <div className="spp-cell-main spp-cell-main--num">
      <span>{formatCents(entry.basisCents)}</span>
      {satz !== "—" && <span className="spp-cell-sub">Satz {satz}</span>}
      {isAfterOwnBasis(entry) && <span className="spp-cell-sub">{BASIS_TEXTS.afterOwn}</span>}
    </div>
  );
}

// Stufe der Buchung: als Abzeichen, wenn der Server sie nennt, sonst wie bisher als Text.
function StageText({ entry }) {
  const stufe = entryStageMeta(entry);
  return stufe ? <span className={`badge ${stufe[0]}`}>{stufe[1]}</span> : <span className="spp-cell-sub">{payableLabel(entry)}</span>;
}

/* ── Partnerprovisionen ──────────────────────────────────────────────────────
   UX-Paket 6: zuerst, was zählt — der Monat, was darin verdient wurde, woher es
   kommt (eigene Kunden, beide Teamebenen, Korrekturen) und in welcher Stufe es
   steht (Summen des Servers). Darunter die Buchungen in fünf Spalten: Datum,
   Herkunft (Kunde bzw. Teammitglied mit Ebene), Vorgang, Provisionsfähige
   Basis mit Satz, Betrag mit Status. Rücknahmen und Korrekturen bleiben über
   Badge und Zeilenfläche erkennbar. Der Monat steht in der Adresse, ohne ihn
   gilt der Servermonat (Übersicht bzw. erste Antwort) — die Oberfläche liest
   keine Uhr und addiert nichts. Suche und Filter wirken nur auf die Buchungen,
   nie auf die Summen des Monats. */
export function PartnerCommissionsPanel({ currentMonth = null }) {
  const [werte, setze, zuruecksetzen] = usePartnerFilter("commissions");
  // Startmonat ist der Servermonat der Übersicht; nur ohne ihn (Übersicht noch
  // nicht da oder gescheitert) entscheidet der Server über den Monat.
  const startRef = useRef(currentMonth);
  const month = werte.monat ? monatsWahl(currentMonth, werte.monat).monat : startRef.current;
  const { loading, error, data, reload } = usePartnerData(
    (opts) => getPartnerCommissions(month, opts), normalizeCommissions, [month], FEHLER,
  );

  // Anker der Monatsliste: der Servermonat der Übersicht, sonst der Monat der
  // ersten Antwort. Einmal gesetzt, wandert er nicht mit der Auswahl.
  const ankerRef = useRef(null);
  if (!ankerRef.current) ankerRef.current = currentMonth || data?.month || null;
  const { optionen } = monatsWahl(ankerRef.current, werte.monat);
  const entries = data ? data.entries : [];
  const liste = filterCommissions(entries, werte);
  const felder = filterFelder("commissions", { entries, monate: optionen }).map((f) => (f.key === "monat" ? { ...f, id: "spp-month" } : f));

  const auswahl = optionen.length > 0 && (
    <PartnerFilterLeiste id="spp-commission-filter" felder={felder} werte={{ ...werte, monat: werte.monat ? month : "" }} setze={setze} zuruecksetzen={zuruecksetzen}
      standard={{ monat: ankerRef.current }} laedt={loading}
      treffer={data && !loading ? trefferText(liste.length, entries.length, ["Buchung", "Buchungen"]) : ""} />
  );

  const summe = data ? commissionSummary(data) : null;
  const kopf = summe && (
    <section className="ce-card spp-summary" id="spp-commission-totals" aria-labelledby="spp-commission-title"
      aria-busy={loading ? "true" : undefined}>
      <div className="spp-summary-betrag">
        <div className="spp-held-kopf">
          <div>
            <h2 id="spp-commission-title" className="spp-summary-label">{summe.title}</h2>
            <p className="spp-summary-value" id="spp-commission-earned">{summe.earned}</p>
          </div>
          <PartnerSymbol m={provisionsMotiv} lebt />
        </div>
        {!summe.stages && <p className="spp-summary-sub" id="spp-commission-payable">{summe.payable}</p>}
        <dl className="spp-totals spp-summary-split" id="spp-commission-origin">
          {summe.breakdown.map((b) => (
            <div key={b.key} data-herkunft={b.key}><dt>{b.label}</dt><dd>{b.value}</dd></div>
          ))}
        </dl>
      </div>
      {summe.stages && (
        <div className="spp-summary-stufen">
          <h3 className="spp-summary-label">Stand der Auszahlung</h3>
          <PartnerGeldstufen stufen={summe.stages} id="spp-commission-stages" />
        </div>
      )}
    </section>
  );

  let inhalt;
  if (loading && !data) {
    inhalt = <div className="table-card"><ListSkeleton rows={5} label="Provisionen werden geladen …" /></div>;
  } else if (error || !data) {
    inhalt = (
      <div className="ce-card">
        <ErrorState
          title={error || FEHLER}
          action={<button type="button" className="btn btn-primary btn-sm" onClick={reload}>Erneut versuchen</button>}
        />
      </div>
    );
  } else if (data.entries.length === 0) {
    inhalt = (
      <div className="ce-card">
        <EmptyState title="Keine Buchungen in diesem Monat" text={`Für ${formatMonth(data.month)} liegen keine Provisionsbuchungen vor.`} />
      </div>
    );
  } else if (liste.length === 0) {
    inhalt = (
      <div className="ce-card" id="spp-commission-gefiltert-leer">
        <NoResultsState title="Keine Buchung passt zu Ihrer Auswahl" text={`Im ${formatMonth(data.month)} gibt es dazu nichts. Ändern Sie die Suche oder entfernen Sie einen Filter.`}
          action={<button type="button" className="btn btn-outline btn-sm" onClick={() => setze({ q: "", status: "", ebene: "" })}>Alle Buchungen zeigen</button>} />
      </div>
    );
  } else {
    inhalt = (
      <>
        <div className="table-card ce-list-table spp-table" id="spp-commission-table">
          <table>
            <caption className="sr-only">
              Provisionsbuchungen {formatMonth(data.month)}. Spalten: Datum, Herkunft mit Ebene, Vorgang,
              {" "}{PARTNER_TEXTS.basisLabel} mit Satz, Betrag mit Status.
            </caption>
            <thead>
              <tr>
                <th scope="col">Datum</th>
                <th scope="col">Herkunft</th>
                <th scope="col">Vorgang</th>
                <th scope="col" className="ce-num">{PARTNER_TEXTS.basisLabel}</th>
                <th scope="col" className="ce-num">Betrag</th>
              </tr>
            </thead>
            <tbody>
              {liste.map((e, i) => (
                <tr key={e.id ?? `b-${i}`} className={isCorrectionEntry(e) ? "spp-row-correction" : undefined}>
                  <td>{formatIsoDate(e.entryDate)}</td>
                  <td><OriginCell entry={e} /></td>
                  <td><ReferenceCell entry={e} /></td>
                  <td className="ce-num"><BasisCell entry={e} /></td>
                  <td className="ce-num">
                    <div className="spp-cell-main spp-cell-main--num">
                      <span className="spp-commission-amount">{formatCents(e.amountCents)}</span>
                      <StageText entry={e} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ul className="ce-list-cards" aria-label="Provisionsbuchungen">
          {liste.map((e, i) => (
            <li className="ce-list-card" key={`c-${e.id ?? i}`}>
              <div className="ce-list-card-head">
                <ReferenceCell entry={e} />
                <strong>{formatCents(e.amountCents)}</strong>
              </div>
              <div className="ce-list-card-row">
                <span className="ce-list-card-key">Status</span>
                <span className="ce-list-card-val"><StageText entry={e} /></span>
              </div>
              <div className="ce-list-card-row">
                <span className="ce-list-card-key">Datum</span>
                <span className="ce-list-card-val">{formatIsoDate(e.entryDate)}</span>
              </div>
              <div className="ce-list-card-row">
                <span className="ce-list-card-key">Herkunft</span>
                <span className="ce-list-card-val">{commissionOrigin(e).join(" · ")}</span>
              </div>
              <div className="ce-list-card-row">
                <span className="ce-list-card-key">{PARTNER_TEXTS.basisLabel}</span>
                <span className="ce-list-card-val">
                  <Werte>{commissionBasisText(e)}</Werte>
                  {isAfterOwnBasis(e) && <span className="spp-cell-sub spp-cell-zeile">{BASIS_TEXTS.afterOwn}</span>}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </>
    );
  }

  return (
    <div className="spp-panel">
      {auswahl}
      {kopf}
      {inhalt}
      {liste.some(isAfterOwnBasis) && <p className="spp-hint" id="spp-commission-basis-note">{BASIS_TEXTS.afterOwnExplain}</p>}
      {/* Mit den Geldstufen sagt „Wartet auf Kundenzahlung“ es an der Buchung selbst. */}
      {!summe?.stages && <p className="spp-hint">{PARTNER_TEXTS.payableNote}</p>}
    </div>
  );
}

export default PartnerCommissionsPanel;
