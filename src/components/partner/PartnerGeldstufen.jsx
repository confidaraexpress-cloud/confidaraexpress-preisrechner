import React from "react";

/* ── Die vier Stufen der Provision ───────────────────────────────────────────
   Wartet auf Kundenzahlung, Bereit zur Abrechnung, Abgerechnet, Ausgezahlt — Beträge des Servers (moneyStages), die
   zusammen den Verdienst ergeben. Der Balken zeigt nur die Anteile und ist dekorativ; jeder Betrag steht als Text.
   Im Portal und in der Partnerakte des Adminbereichs dieselbe Darstellung. */
export function PartnerGeldstufen({ stufen, id }) {
  if (!stufen) return null;
  return (
    <div className="spp-stufen" id={id}>
      {stufen.bar && (
        <div className="spp-stufen-balken" aria-hidden="true">
          {stufen.bar.filter((b) => b.share > 0).map((b) => <span key={b.key} data-stufe={b.key} style={{ flexGrow: b.share }} />)}
        </div>
      )}
      <dl className="spp-stufen-liste">
        {stufen.rows.map((r) => (
          <div key={r.key} data-stufe={r.key}><dt>{r.label}</dt><dd>{r.value}</dd></div>
        ))}
      </dl>
    </div>
  );
}

export default PartnerGeldstufen;
