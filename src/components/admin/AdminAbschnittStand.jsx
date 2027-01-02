import React from "react";

// Lade- und Fehlerzustand eines selbstladenden Abschnitts (useAdminAbschnitt).
export function AdminAbschnittStand({ stand }) {
  if (stand.laedt && !stand.daten) {
    return <div className="loading-center" role="status" aria-live="polite"><span className="spinner spinner-dark" /> Wird geladen…</div>;
  }
  if (!stand.fehler) return null;
  return (
    <div>
      <div className="alert alert-error" role="alert">{stand.fehler}</div>
      <button type="button" className="btn btn-outline btn-sm" onClick={stand.laden}>Erneut laden</button>
    </div>
  );
}
