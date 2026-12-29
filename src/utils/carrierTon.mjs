// Farbton eines Versanddienstleisters für seinen Namen im öffentlichen Rechner und in der Demo (styles/anbieter.css).
// Markennahe Schriftfarben in der eigenen Typografie — keine Wortmarken, keine Logos, keine offiziellen Farbwerte.
// Unbekannte Namen bekommen keinen Ton und stehen als neutraler Klartext.
const TON = new Map([
  ["ups", "ups"], ["dhl", "dhl"], ["dhlexpress", "dhl"], ["dpd", "dpd"], ["gls", "gls"], ["tnt", "tnt"],
  ["fedex", "fedex"], ["derkurier", "der-kurier"], ["transoflex", "trans-o-flex"],
]);

/** Ton zu einer öffentlichen Anbieterkennung oder einem Anbieternamen; exakter Vergleich, sonst null. */
export function anbieterTon(wert) {
  if (typeof wert !== "string") return null;
  return TON.get(wert.toLowerCase().replace(/[\s_-]+/g, "")) ?? null;
}
