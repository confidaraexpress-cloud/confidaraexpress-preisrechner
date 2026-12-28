import React, { useEffect, useState } from "react";
import { listShipmentPlans } from "../../api/shipmentPlansApi";
import { planPhase, readShipmentPlanList, shipmentsText } from "../../utils/shipmentPlanView.mjs";

// Weg zurück zu einer nicht abgeschlossenen Auswahl (nach Neuladen, Abmeldung oder Teilerfolg). Steht über der
// Sendungsliste und nur, wenn es eine gibt. Kann der Stand nicht gelesen werden, bleibt die Liste, wie sie ist.
export function OpenPlansNotice({ onOpenPlan }) {
  const [offene, setOffene] = useState([]);
  useEffect(() => {
    const abbruch = new AbortController();
    listShipmentPlans({ signal: abbruch.signal }).then(async (r) => {
      const plans = r.ok ? readShipmentPlanList(await r.json()) : null;
      if (!abbruch.signal.aborted && plans) setOffene(plans.filter((p) => !["done", "closed"].includes(planPhase(p))));
    }).catch(() => { /* ohne Hinweis weiter */ });
    return () => abbruch.abort();
  }, []);
  if (offene.length === 0) return null;
  const eine = offene.length === 1 ? offene[0] : null;
  return (
    <div className="dft-resume-info vpl-offene-auswahl" role="status" id="offene-auswahl">
      <span>{eine
        ? `Eine Auswahl mit ${shipmentsText(eine.counts.shipments)} ist noch nicht abgeschlossen: ${eine.counts.booked} von ${eine.counts.shipments} gebucht.`
        : `${offene.length} Auswahlen mit mehreren Sendungen sind noch nicht abgeschlossen.`}</span>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => onOpenPlan(eine ? eine.planId : null)}>
        {eine ? "Auswahl öffnen" : "Auswahlen anzeigen"}
      </button>
    </div>
  );
}
