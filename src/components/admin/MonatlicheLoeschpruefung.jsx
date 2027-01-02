import React from "react";
import { AdminAbschnittStand } from "./AdminAbschnittStand";
import { useAdminAbschnitt } from "./useAdminAbschnitt";
import { getAdminRetentionChecks } from "../../api/adminApi";
import { RETENTION_TEXTE as T, normalizeRetentionRuns } from "../../utils/retentionView.mjs";
import { formatDateTime } from "../../utils/salesPartnerAgreement.mjs";

// Nachweise der monatlichen Löschprüfung: je Monat eine Zeile mit Zeitpunkt und Anzahlen, neueste zuerst. Nur Zahlen.
export function MonatlicheLoeschpruefung() {
  const stand = useAdminAbschnitt(getAdminRetentionChecks, normalizeRetentionRuns, T.monateFehler);
  return (
    <section className="adm-card adm-frist-nachweise" aria-labelledby="adm-loeschpruefungen">
      <h2 className="adm-card-head" id="adm-loeschpruefungen">{T.monate}</h2>
      <div className="adm-card-body">
        <p className="adm-support-hint">{T.monateText}</p>
        <AdminAbschnittStand stand={stand} />
        {stand.daten && (stand.daten.length === 0 ? <p className="adm-frist-satz">{T.monateLeer}</p> : (
          <ul className="adm-frist-monate">
            {stand.daten.map((r) => (
              <li key={r.month}>
                <h3 className="adm-frist-monat">{r.label} <span>geprüft am {formatDateTime(r.checkedAt)}</span></h3>
                <dl className="adm-kv">
                  {r.werte.map(([name, wert]) => <div className="adm-kv-item" key={name}><dt>{name}</dt><dd>{wert ?? "—"}</dd></div>)}
                </dl>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </section>
  );
}
