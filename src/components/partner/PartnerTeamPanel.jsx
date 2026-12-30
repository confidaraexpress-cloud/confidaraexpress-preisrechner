import React from "react";
import { Link } from "react-router-dom";
import { Werte } from "../ui/Werte";
import { ErrorState, ListSkeleton, NoResultsState } from "../ui/StateView";
import { team as teamMotiv } from "../ui/raumsymbole.mjs";
import { PartnerFilterLeiste } from "./PartnerFilterLeiste";
import { PartnerKopf } from "./PartnerKopf";
import { usePartnerFilter } from "../../hooks/usePartnerFilter";
import { filterFelder, filterTeam, trefferText } from "../../utils/salesPartnerFilter.mjs";
import {
  TEAM_TEXTS,
  formatCents,
  formatIsoDate,
  partnerMonths,
  partnerStatusMeta,
  partnerTabSearch,
  relevanceLabel,
  teamExplanation,
  teamLevelSummary,
  teamLevelTitle,
  teamMonthLabel,
  teamTitle,
} from "../../utils/salesPartnerView.mjs";

function StatusBadge({ status }) {
  const [cls, label] = partnerStatusMeta(status);
  return <span className={`badge ${cls}`}>{label}</span>;
}

// Eine Teamebene: wer dazugehört, ob aktiv, ob der Partner für die
// Teamprovision zählt (`relevant` des Servers) und die Teamprovision — alles
// aus der Serverantwort, nichts nachgerechnet, keine Obergrenze. `sicht` ist
// die gefilterte Auswahl; die Zusammenfassung zählt immer die ganze Ebene.
function TeamLevel({ level, team, sicht, monatSpalte }) {
  const alle = level === 1 ? team.level1 : team.level2;
  const liste = level === 1 ? sicht.level1 : sicht.level2;
  const titelId = `spp-team-${level}-title`;
  return (
    <section aria-labelledby={titelId} id={`spp-team-${level}`} className="spp-team-level">
      <h2 id={titelId} className="spp-section-title">{teamLevelTitle(level)}</h2>
      {level === 2 && <p className="spp-hint spp-team-note">{TEAM_TEXTS.level2Note}</p>}
      {alle.length === 0 ? (
        <p className="spp-hint">{TEAM_TEXTS.emptyLevel}</p>
      ) : (
        <>
          <p className="spp-team-summary" id={`spp-team-${level}-summary`}>{teamLevelSummary(level, team)}</p>
          <div className="table-card ce-list-table spp-table">
            <table>
              <caption className="sr-only">
                {teamLevelTitle(level)}. Spalten: Name mit Aktivierungstag, Status, {TEAM_TEXTS.countsLabel}, {monatSpalte}, Teamprovision gesamt.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Status</th>
                  <th scope="col">{TEAM_TEXTS.countsLabel}</th>
                  <th scope="col" className="ce-num">{monatSpalte}</th>
                  <th scope="col" className="ce-num">Teamprovision gesamt</th>
                </tr>
              </thead>
              <tbody>
                {liste.map((m, i) => (
                  <tr key={m.id ?? `${level}-${i}`}>
                    <td>
                      <div className="spp-cell-main">
                        <span>{m.name || "—"}</span>
                        {m.activeSince && <span className="spp-cell-sub">Aktiv seit {formatIsoDate(m.activeSince)}</span>}
                      </div>
                    </td>
                    <td><StatusBadge status={m.status} /></td>
                    <td>{relevanceLabel(m)}</td>
                    <td className="ce-num">{formatCents(m.commissionCurrentMonthCents)}</td>
                    <td className="ce-num">{formatCents(m.commissionTotalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="ce-list-cards" aria-label={teamLevelTitle(level)}>
            {liste.map((m, i) => (
              <li className="ce-list-card" key={`c-${m.id ?? i}`}>
                <div className="ce-list-card-head">
                  <strong>{m.name || "—"}</strong>
                  <StatusBadge status={m.status} />
                </div>
                <div className="ce-list-card-row">
                  <span className="ce-list-card-key">Aktiv seit</span>
                  <span className="ce-list-card-val">{formatIsoDate(m.activeSince)}</span>
                </div>
                <div className="ce-list-card-row">
                  <span className="ce-list-card-key">{TEAM_TEXTS.countsLabel}</span>
                  <span className="ce-list-card-val">{relevanceLabel(m)}</span>
                </div>
                <div className="ce-list-card-row">
                  <span className="ce-list-card-key">{monatSpalte}</span>
                  <span className="ce-list-card-val ce-num">{formatCents(m.commissionCurrentMonthCents)}</span>
                </div>
                <div className="ce-list-card-row">
                  <span className="ce-list-card-key">Teamprovision gesamt</span>
                  <span className="ce-list-card-val ce-num">{formatCents(m.commissionTotalCents)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/* ── Partnerportal · Mein Team ───────────────────────────────────────────────
   Immer erreichbar (Betreiberentscheidung, visiblePartnerTabs): Laden, Fehler
   mit „Erneut versuchen" und ein noch leeres Team zeigt dieser Bereich selbst.
   UX-Paket 6: die zwei Ebenen heißen „Direkt geworben (Ebene 1)" und „Weitere
   Partner (Ebene 2)"; oben steht die Regel der Teamprovision (alle aktiven
   Partner beider Ebenen, ohne Platzgrenze — 2026-10-13) mit den Sätzen der
   Übersicht. Die Teamlogik bleibt beim Server — die Oberfläche zählt nur seine
   Kennzeichen. Ohne Partner steht statt zweier leerer Ebenen, wie ein Team
   entsteht und wo der Partnerlink liegt. */
export function PartnerTeamPanel({ state, onRetry, overview = null }) {
  const [werte, setze, zuruecksetzen] = usePartnerFilter("team");
  if (state.loading && !state.data) {
    return <div className="table-card"><ListSkeleton rows={4} label="Team wird geladen …" /></div>;
  }
  if (state.error || !state.data) {
    return (
      <div className="ce-card">
        <ErrorState
          title={state.error || "Ihr Team konnte nicht geladen werden."}
          action={<button type="button" className="btn btn-primary btn-sm" onClick={onRetry}>Erneut versuchen</button>}
        />
      </div>
    );
  }
  const team = state.data;
  const gesamt = team.level1.length + team.level2.length;
  const erklaerung = <p className="spp-hint" id="spp-team-explain"><Werte>{teamExplanation(team, overview)}</Werte></p>;
  if (gesamt === 0) {
    return (
      <div className="spp-panel">
        <PartnerKopf m={teamMotiv} lebt id="spp-team-empty" titel={TEAM_TEXTS.emptyTitle}>
          <p className="spp-kopf-satz">{TEAM_TEXTS.emptyText}</p>
          {erklaerung}
          <Link className="btn btn-primary spp-kopf-aktion" id="spp-team-link" to={{ pathname: "/partner", search: partnerTabSearch("overview") }} replace>
            {TEAM_TEXTS.emptyAction}
          </Link>
        </PartnerKopf>
      </div>
    );
  }
  const monatSpalte = teamMonthLabel(partnerMonths(overview));
  const sicht = filterTeam(team, werte);
  const treffer = sicht.level1.length + sicht.level2.length;
  const gefiltert = Boolean(werte.q || werte.status || werte.ebene);
  return (
    <div className="spp-panel">
      <PartnerKopf m={teamMotiv} lebt id="spp-team-kopf" titel={teamTitle(team)}>{erklaerung}</PartnerKopf>
      <PartnerFilterLeiste id="spp-team-filter" felder={filterFelder("team")} werte={werte} setze={setze}
        zuruecksetzen={zuruecksetzen} treffer={trefferText(treffer, gesamt, ["Partner", "Partnern"])} />
      {treffer === 0 ? (
        <div className="ce-card" id="spp-team-gefiltert-leer">
          <NoResultsState title="Kein Partner passt zu Ihrer Auswahl" text="Ändern Sie die Suche oder entfernen Sie einen Filter."
            action={<button type="button" className="btn btn-outline btn-sm" onClick={zuruecksetzen}>Ganzes Team zeigen</button>} />
        </div>
      ) : [1, 2].filter((ebene) => !gefiltert || sicht[`level${ebene}`].length > 0).map((ebene) => (
        <TeamLevel key={ebene} level={ebene} team={team} sicht={sicht} monatSpalte={monatSpalte} />
      ))}
    </div>
  );
}

export default PartnerTeamPanel;
