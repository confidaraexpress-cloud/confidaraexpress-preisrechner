import React from "react";
import { AdminDisclosureCard } from "./AdminDisclosureCard";
import { AdminAbschnittStand } from "./AdminAbschnittStand";
import { useAdminAbschnitt } from "./useAdminAbschnitt";
import { getAdminUserDataProcessingAgreement } from "../../api/adminApi";
import { AvvPdfKnopf } from "../avv/AvvPdfKnopf";
import { AVV_TEXTE, avvAbschlussText, normalizeAvvStand } from "../../utils/avvView.mjs";

/* ── Nachweis der Vereinbarung zur Auftragsverarbeitung (Kundendetail) ───────
   Nur lesend: bestätigte Fassungen mit Zeitpunkt und genau dem Dokument, das der Kunde bestätigt hat. Für einen Kunden
   bestätigen kann die Verwaltung nicht. */
function kurz(d) {
  if (d.inForce) return [d.inForce.test ? "badge-yellow" : "badge-green", d.inForce.test ? "Nur Testfassung bestätigt" : `Fassung ${d.inForce.version} bestätigt`];
  return ["badge-gray", "Nicht bestätigt"];
}

export function AgreementEvidenceSection({ userId }) {
  const stand = useAdminAbschnitt(() => getAdminUserDataProcessingAgreement(userId), normalizeAvvStand, AVV_TEXTE.kartenFehler, [userId]);
  const d = stand.daten;
  const [cls, label] = d ? kurz(d) : [];
  return (
    <AdminDisclosureCard id="adm-avv" title={AVV_TEXTE.titel} summary={d ? <span className={`badge ${cls}`}>{label}</span> : null}
      attention={Boolean(stand.fehler)}>
      <AdminAbschnittStand stand={stand} />
      {d && (d.history.length > 0 ? (
        <ul className="kon-verlauf">
          {d.history.map((h) => (
            <li key={`${h.version}-${h.acceptedAt}`} className="kon-kopf">
              <span className="kon-text">{avvAbschlussText(h)}</span>
              {h.test && <span className="badge badge-yellow">{AVV_TEXTE.test}</span>}
              <AvvPdfKnopf pfad={h.pdfPath} version={h.version} mitFassung />
            </li>
          ))}
        </ul>
      ) : (
        <p className="adm-support-hint">
          {d.offered ? "Der Kunde hat die aktuelle Fassung noch nicht bestätigt." : "Für dieses Konto steht noch keine Fassung zur Bestätigung bereit."}
        </p>
      ))}
    </AdminDisclosureCard>
  );
}

export default AgreementEvidenceSection;
