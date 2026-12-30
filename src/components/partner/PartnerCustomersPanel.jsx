import React from "react";
import { Link } from "react-router-dom";
import { ErrorState, ListSkeleton, NoResultsState } from "../ui/StateView";
import { kunden as kundenMotiv } from "../ui/raumsymbole.mjs";
import { PartnerFilterLeiste } from "./PartnerFilterLeiste";
import { PartnerFortschritt, PartnerKopf } from "./PartnerKopf";
import { getPartnerCustomers } from "../../api/partnerApi";
import { usePartnerData } from "../../hooks/usePartnerData";
import { usePartnerFilter } from "../../hooks/usePartnerFilter";
import { filterCustomers, filterFelder, trefferText } from "../../utils/salesPartnerFilter.mjs";
import {
  CUSTOMER_TEXTS,
  bonusProgress,
  customerAccountStatusMeta,
  customerLevelText,
  customerMonthLabels,
  customerTerms,
  customersSummary,
  formatIsoDate,
  normalizeCustomers,
  partnerMonths,
  partnerTabPath,
  shipmentsPackagesText,
} from "../../utils/salesPartnerView.mjs";

const FEHLER = "Ihre Kunden konnten nicht geladen werden.";

function StatusBadge({ status }) {
  const [cls, label] = customerAccountStatusMeta(status);
  return <span className={`badge ${cls}`}>{label}</span>;
}

/* ── Partnerportal · Meine Kunden ────────────────────────────────────────────
   Oben, wie viele Kunden zugeordnet sind, wie viele davon für das Kunden-Level
   zählen und was zur nächsten Stufe fehlte; darunter die filterbare Liste.
   UX-Paket 6: zwei Aussagen, die nicht verwechselt werden dürfen, stehen
   getrennt und erklärt unter der Liste — das KUNDENKONTO (freigeschaltet, in
   Prüfung, inaktiv) und ob der Kunde für Ihr KUNDEN-LEVEL zählt (genug Pakete
   im Vormonat; die Schwelle prüft allein der Server, `previousMonth.active`).
   Die Monatsnamen kommen aus der Übersicht (`overview`), nie aus der
   Browseruhr; ohne Übersicht heißen die Spalten neutral „Laufender Monat" und
   „Vormonat". Bewusst ohne Adressen, Rechnungen oder Preise (der Vertrag
   liefert sie nicht, und die Oberfläche holt sie nicht anderswo). */
export function PartnerCustomersPanel({ overview = null }) {
  const { loading, error, data, reload } = usePartnerData(
    (opts) => getPartnerCustomers(opts), normalizeCustomers, [], FEHLER,
  );
  const [werte, setze, zuruecksetzen] = usePartnerFilter("customers");
  const monate = partnerMonths(overview);
  const spalten = customerMonthLabels(monate);

  if (loading && !data) {
    return <div className="table-card"><ListSkeleton rows={4} label="Kunden werden geladen …" /></div>;
  }
  if (error || !data) {
    return (
      <div className="ce-card">
        <ErrorState
          title={error || FEHLER}
          action={<button type="button" className="btn btn-primary btn-sm" onClick={reload}>Erneut versuchen</button>}
        />
      </div>
    );
  }
  if (data.length === 0) {
    // Ein Testkonto bekommt Kunden nur über den Adminbereich — der Kundenlink
    // ordnet Testpartnern keine Kunden zu. Ohne Übersicht kein Verweis.
    const test = overview?.preliveTest === true;
    return (
      <div className="spp-panel">
        <PartnerKopf m={kundenMotiv} id="spp-customers-empty" titel={CUSTOMER_TEXTS.emptyTitle}>
          <p className="spp-kopf-satz">{test ? CUSTOMER_TEXTS.emptyTextTest : CUSTOMER_TEXTS.emptyText}</p>
          {overview && !test && (
            <Link className="btn btn-primary spp-kopf-aktion" id="spp-customers-link" to={partnerTabPath("overview")} replace>
              {CUSTOMER_TEXTS.emptyAction}
            </Link>
          )}
        </PartnerKopf>
      </div>
    );
  }

  const liste = filterCustomers(data, werte);
  const kopf = customersSummary(data, overview);
  const fortschritt = bonusProgress(overview)?.customerBonus ?? null;
  return (
    <div className="spp-panel">
      <PartnerKopf m={kundenMotiv} id="spp-customers-kopf" titel={kopf.titel}>
        {/* Der Fortschritt nennt die aktiven Kunden bereits; ohne ihn sagt es der Satz. */}
        {fortschritt ? <PartnerFortschritt stand={fortschritt} /> : <p className="spp-kopf-satz">{kopf.text}</p>}
      </PartnerKopf>

      <PartnerFilterLeiste id="spp-customers-filter" felder={filterFelder("customers")} werte={werte} setze={setze}
        zuruecksetzen={zuruecksetzen} treffer={trefferText(liste.length, data.length, ["Kunde", "Kunden"])} />

      {liste.length === 0 ? (
        <div className="ce-card" id="spp-customers-gefiltert-leer">
          <NoResultsState title="Kein Kunde passt zu Ihrer Auswahl" text="Ändern Sie die Suche oder entfernen Sie einen Filter."
            action={<button type="button" className="btn btn-outline btn-sm" onClick={zuruecksetzen}>Alle Kunden zeigen</button>} />
        </div>
      ) : (
      <>
      <div className="table-card ce-list-table spp-table" id="spp-customers-table">
        <table>
          <caption className="sr-only">
            Meine Kunden. Spalten: Firma mit Zuordnung, {CUSTOMER_TEXTS.accountLabel}, Sendungen und Pakete {spalten.current} und {spalten.previous}, {CUSTOMER_TEXTS.levelLabel}.
          </caption>
          <thead>
            <tr>
              <th scope="col">Firma</th>
              <th scope="col">{CUSTOMER_TEXTS.accountLabel}</th>
              <th scope="col" className="ce-num">{spalten.current}</th>
              <th scope="col" className="ce-num">{spalten.previous}</th>
              <th scope="col">{CUSTOMER_TEXTS.levelLabel}</th>
            </tr>
          </thead>
          <tbody>
            {liste.map((c, i) => (
              <tr key={c.ref || `k-${i}`}>
                <td>
                  <div className="spp-cell-main">
                    <span>{c.companyName || "—"}</span>
                    <span className="spp-cell-sub">{CUSTOMER_TEXTS.assignedSince} {formatIsoDate(c.assignedSince)}</span>
                  </div>
                </td>
                <td><StatusBadge status={c.accountStatus} /></td>
                <td className="ce-num">{shipmentsPackagesText(c.current)}</td>
                <td className="ce-num">{shipmentsPackagesText(c.previous)}</td>
                <td>{customerLevelText(c)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ul className="ce-list-cards" aria-label="Meine Kunden">
        {liste.map((c, i) => (
          <li className="ce-list-card" key={`c-${c.ref || i}`}>
            <div className="ce-list-card-head">
              <strong>{c.companyName || "—"}</strong>
              <StatusBadge status={c.accountStatus} />
            </div>
            <div className="ce-list-card-row">
              <span className="ce-list-card-key">{CUSTOMER_TEXTS.assignedSince}</span>
              <span className="ce-list-card-val">{formatIsoDate(c.assignedSince)}</span>
            </div>
            <div className="ce-list-card-row">
              <span className="ce-list-card-key">{spalten.current}</span>
              <span className="ce-list-card-val ce-num">{shipmentsPackagesText(c.current)}</span>
            </div>
            <div className="ce-list-card-row">
              <span className="ce-list-card-key">{spalten.previous}</span>
              <span className="ce-list-card-val ce-num">{shipmentsPackagesText(c.previous)}</span>
            </div>
            <div className="ce-list-card-row">
              <span className="ce-list-card-key">{CUSTOMER_TEXTS.levelLabel}</span>
              <span className="ce-list-card-val">{customerLevelText(c)}</span>
            </div>
          </li>
        ))}
      </ul>
      </>
      )}

      <dl className="spp-terms-list spp-explain" id="spp-customers-explain">
        {customerTerms(monate).map(([begriff, text]) => (
          <div key={begriff} className="spp-terms-item"><dt>{begriff}</dt><dd>{text}</dd></div>
        ))}
      </dl>
    </div>
  );
}

export default PartnerCustomersPanel;
