import React, { useRef } from "react";
import { ErrorState, ListSkeleton } from "../ui/StateView";
import { Icon, ICON_SIZE } from "../ui/Icon";
import { standText } from "../../utils/adminStand.mjs";

/* ── Gemeinsamer Rahmen der Adminlisten ──────────────────────────────────────
   Aktive Filter, Lade-, Fehler- und Leerzustand, Trefferzahl und Seiten — in jeder Liste gleich. Die Zeilen selbst und
   ihre Spalten bestimmt die Seite. */

const ERGEBNIS_ID = "adm-ergebnis";

/** Aktive Filter: jeder ist einzeln entfernbar. `chips` sind { key, label }; der Schlüssel ist das Filterfeld. */
export function AktiveFilter({ chips, onEntfernen, onZuruecksetzen }) {
  const zeile = useRef(null);
  if (chips.length === 0) return null;
  // Der entfernte Filter verschwindet samt Fokus: weiter geht es beim nächsten Filter, sonst beim Ergebnis.
  const entfernen = (key) => {
    onEntfernen(key);
    window.setTimeout(() => {
      const ziel = zeile.current?.querySelector("button") || document.getElementById(ERGEBNIS_ID);
      ziel?.focus();
    }, 0);
  };
  return (
    <div className="adm-filter-chips" ref={zeile} role="group" aria-label="Aktive Filter">
      <span className="adm-filter-chips-label" aria-hidden="true">Aktive Filter:</span>
      {chips.map((c) => (
        <button key={c.key} type="button" className="adm-chip adm-chip--weg" data-filter={c.key}
          onClick={() => entfernen(c.key)} title="Filter entfernen">
          <span>{c.label}</span>
          <Icon n="close" s={ICON_SIZE.sm} />
          <span className="sr-only">, Filter entfernen</span>
        </button>
      ))}
      {chips.length > 1 && (
        <button type="button" className="btn btn-ghost btn-sm" onClick={onZuruecksetzen}>Filter zurücksetzen</button>
      )}
    </div>
  );
}

function Seiten({ liste, seite, proSeite, onSeite }) {
  const letzte = Number.isFinite(liste.total) ? Math.max(1, Math.ceil(liste.total / proSeite)) : null;
  if (seite <= 1 && !liste.hasMore) return null;
  return (
    <div className="adm-pagination">
      <button type="button" className="btn btn-outline btn-sm" onClick={() => onSeite(seite - 1)} disabled={liste.laedt || seite <= 1}>
        Zurück
      </button>
      <span className="adm-page-ind" aria-live="polite">Seite {seite}{letzte ? ` von ${Math.max(letzte, seite)}` : ""}</span>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => onSeite(seite + 1)} disabled={liste.laedt || !liste.hasMore}>
        Weiter
      </button>
    </div>
  );
}

/**
 * @param liste    Ergebnis von useAdminListe
 * @param einheit  [Einzahl, Mehrzahl] der Einträge, z. B. ["Rechnung", "Rechnungen"]
 * @param leer     { title, text } für eine leere Liste
 * @param anzahl   sichtbare Einträge, wenn die Seite zusätzlich selbst filtert
 * @param fuss     eigene Seitennavigation statt der gemeinsamen
 */
export function ListenRahmen({
  liste, ladeText, einheit, leer, anzahl = liste.rows.length, gefiltert, onZuruecksetzen, seite, proSeite, onSeite,
  zusatz, leerAktion, fuss, children,
}) {
  if (liste.erstesLaden) {
    return <div className="table-card"><ListSkeleton rows={6} label={ladeText} /></div>;
  }
  if (liste.fehler) {
    return (
      <div className="ce-card">
        <ErrorState
          title={liste.fehler}
          action={(
            <button type="button" className="btn btn-primary btn-sm" onClick={liste.neuLaden} disabled={liste.laedt}>
              Erneut versuchen
            </button>
          )}
          secondaryAction={gefiltert ? (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onZuruecksetzen}>Filter zurücksetzen</button>
          ) : null}
        />
      </div>
    );
  }
  // Eine Folgeseite kann leer werden, wenn Einträge inzwischen erledigt sind.
  const seiteLeer = liste.rows.length === 0 && seite > 1;
  return (
    <div className="adm-liste" aria-busy={liste.laedt ? "true" : undefined}>
      {liste.veraltetSeit !== null && (
        <div className="adm-note adm-note--warning adm-inline-error adm-liste-stand" role="alert">
          <span>Die Aktualisierung ist fehlgeschlagen. Sie sehen den {standText(liste.veraltetSeit)}.</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={liste.neuLaden} disabled={liste.laedt}>
            Erneut versuchen
          </button>
        </div>
      )}
      {anzahl > 0 && (
        <div className="adm-liste-kopf">
          <p className="adm-liste-zahl" id={ERGEBNIS_ID} tabIndex={-1} role="status">
            {Number.isFinite(liste.total)
              ? <><strong>{liste.total.toLocaleString("de-DE")}</strong> {liste.total === 1 ? einheit[0] : einheit[1]}</>
              : <>Seite {seite}</>}
          </p>
          {zusatz && <span className="adm-liste-zusatz">{zusatz}</span>}
        </div>
      )}
      {anzahl > 0 ? children : (
        <div className="table-card">
          <div className="empty">
            <div className="empty-title" id={ERGEBNIS_ID} tabIndex={-1}>
              {seiteLeer ? "Auf dieser Seite steht nichts mehr." : leer.title}
            </div>
            <p className="empty-text">{seiteLeer ? "Die Einträge sind inzwischen auf die Seiten davor gerückt." : leer.text}</p>
            {seiteLeer
              ? <button type="button" className="btn btn-primary btn-sm" onClick={() => onSeite(1)}>Zur ersten Seite</button>
              : gefiltert
                ? <button type="button" className="btn btn-outline btn-sm" onClick={onZuruecksetzen}>Filter zurücksetzen</button>
                : leerAktion}
          </div>
        </div>
      )}
      {fuss === undefined ? <Seiten liste={liste} seite={seite} proSeite={proSeite} onSeite={onSeite} /> : fuss}
    </div>
  );
}
