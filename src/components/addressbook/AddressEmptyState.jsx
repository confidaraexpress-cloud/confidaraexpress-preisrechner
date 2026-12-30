import React from "react";
import { EmptyState, NoResultsState } from "../ui/StateView";
import { TAB_SENDER } from "../../utils/addressBookView.mjs";

// Unterscheidet drei Leerzustände (siehe resolveEmptyStateKind): „noch keine
// Adressen“ (mit CTA, tab-abhängiger Text) vs. „keine Suchtreffer" / „keine
// Favoriten" (ohne CTA — das sind Filterzustände, keine echte Leere).
const COPY = {
  none: {
    [TAB_SENDER]: { title: "Sie haben noch keine eigenen Absenderadressen gespeichert.", cta: "Eigene Adresse anlegen" },
    recipient: { title: "Sie haben noch keine Empfängeradressen gespeichert.", cta: "Empfänger anlegen" },
  },
  "no-results": { title: "Keine passenden Adressen gefunden." },
  "no-favorites": { title: "Keine Favoriten in diesem Bereich." },
};

export function AddressEmptyState({ kind, tab, onCreate, onShowAll }) {
  if (!kind) return null;
  if (kind === "no-default") {
    const absender = tab === TAB_SENDER;
    return (
      <NoResultsState
        title={absender ? "Es ist noch kein Standardabsender festgelegt." : "Es ist noch kein Standardempfänger festgelegt."}
        text={`Öffnen Sie bei einer Adresse „Weitere Aktionen“ und wählen Sie „Als ${absender ? "Standard-Absender" : "Standard-Empfänger"} setzen“.`}
        action={<button type="button" className="btn btn-outline btn-sm" onClick={onShowAll}>Alle Adressen anzeigen</button>}
      />
    );
  }
  if (kind === "none") {
    const entry = COPY.none[tab];
    if (!entry) return null;
    return (
      <EmptyState
        title={entry.title}
        text="Legen Sie eine Adresse an, um sie künftig schnell wiederzuverwenden."
        action={<button type="button" className="btn btn-primary" onClick={onCreate}>{entry.cta}</button>}
      />
    );
  }
  const entry = COPY[kind];
  if (!entry) return null;
  return <NoResultsState title={entry.title} />;
}
