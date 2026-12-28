// Öffentlicher Preisrechner: gemeinsam oder einzeln versenden — Antwortprüfung und Wörter (2026-12-27).
//
// Der Server liefert Summen, Termine und den Unterschied fertig; hier wird nichts addiert. Neutral formuliert: „Unterschied“
// und „weniger“, nie eine Empfehlung oder ein Versprechen. Alles netto wie die Karten darunter.
import { formatEuro, shortDay, PRICE_TEXT } from "./publicCalculatorView.mjs";

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const TOKEN = /^[A-Za-z0-9._~-]{16,24576}$/;

export const PUBLIC_COMPARE_TEXT = Object.freeze({
  title: "Gemeinsam oder einzeln versenden?",
  loading: "Gemeinsamer Versand und Einzelsendungen werden verglichen …",
  announced: "Der Vergleich zwischen gemeinsamem Versand und Einzelsendungen ist da.",
  joint: "Gemeinsam versenden",
  separate: "Einzeln versenden",
  scope: "Verglichen wurden eine gemeinsame Sendung und lauter Einzelsendungen mit derselben Leistung und demselben Versandtag. Teilgruppen prüfen wir im Kundenbereich.",
  estimate: "Hochgerechnet aus dem Preis für ein Paket. Verbindlich wird der Preis im Kundenbereich.",
  action: "Einzeln versenden vormerken",
});

export const readCompareToken = (body) => (objekt(body) && typeof body.compareToken === "string" && TOKEN.test(body.compareToken) ? body.compareToken : null);

function option(v) {
  const o = objekt(v);
  if (!o || !Number.isSafeInteger(o.shipments) || o.shipments < 1) return null;
  const netto = formatEuro(o.netPrice);
  if (netto === null) return null;
  const exakt = o.priceStatus === "exact";
  const tag = shortDay(o.deliveryDateMax);
  const zuschlag = typeof o.sameDaySurchargeNet === "number" && o.sameDaySurchargeNet > 0 ? formatEuro(o.sameDaySurchargeNet) : null;
  return {
    shipments: o.shipments, count: o.shipments === 1 ? "1 Sendung" : `${o.shipments} Sendungen`,
    price: exakt ? netto : `${PRICE_TEXT.from} ${netto}`, exact: exakt,
    delivery: tag ? `${o.shipments === 1 ? "Zustellung" : "Letzte Zustellung"} voraussichtlich ${tag}` : "Zustelltermin offen",
    surcharge: zuschlag ? `inkl. ${zuschlag} für Abholung heute` : null,
  };
}

/** Liest die Antwort. `null`, wenn es nichts zu zeigen gibt. */
export function readPublicComparison(body) {
  const d = objekt(body);
  if (!d || d.available !== true || !Array.isArray(d.comparisons)) return null;
  const zeilen = d.comparisons.map((v) => {
    const o = objekt(v);
    const joint = o ? option(o.joint) : null;
    const separate = o ? option(o.separate) : null;
    if (!separate || !text(o.serviceLabel)) return null;
    const tag = shortDay(o.collectionDate);
    return {
      key: `${o.serviceLabel}|${o.serviceType}|${o.collectionDate}`, label: o.serviceLabel,
      handover: `${o.serviceType === "dropoff" ? "Abgabe im Paketshop" : "Abholung"}${tag ? ` ${tag}` : ""}`,
      joint, separate, difference: joint ? unterschied(o.difference, joint, separate) : null,
      handoffToken: text(o.handoffToken),
    };
  }).filter(Boolean);
  // Ohne gemeinsame Sendung fehlt die Gegenüberstellung.
  const paare = zeilen.filter((z) => z.joint);
  return paare.length > 0 ? paare.slice(0, 1) : null;
}

function unterschied(v, joint, separate) {
  const o = objekt(v);
  const betrag = o ? formatEuro(o.netPrice) : null;
  if (betrag === null) return "Ein Preisunterschied lässt sich derzeit nicht beziffern.";
  if (o.lower === "equal") return "Beide Wege kosten gleich viel.";
  const wer = o.lower === "separate" ? separate : joint;
  const vorbehalt = joint.exact && separate.exact ? "" : "voraussichtlich ";
  return `${wer === separate ? "Einzeln" : "Gemeinsam"} kostet der Versand ${vorbehalt}${betrag} netto weniger.`;
}
