// Öffentlicher Preisrechner: gemeinsam oder einzeln versenden — Antwortprüfung und Wörter (2026-12-27).
//
// Der Server liefert Summen, Termine und den Unterschied fertig; hier wird nichts addiert. Neutral formuliert: „Unterschied“
// und „weniger“, nie eine Empfehlung oder ein Versprechen. Alles netto wie die Karten darunter.
import { formatEuro, shortDay, PRICE_TEXT } from "./publicCalculatorView.mjs";
import { HANDOVER_CHOICE_TEXT } from "./ownPickupOffer.mjs";
import { anbieterTon } from "./carrierTon.mjs";

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const TOKEN = /^[A-Za-z0-9._~-]{16,24576}$/;

export const PUBLIC_COMPARE_TEXT = Object.freeze({
  title: "Gemeinsam oder einzeln versenden?",
  // Keine Leistung mit gemeinsamer Sendung: Dann steht nur da, was einzeln geht.
  titleSeparate: "Pakete einzeln versenden",
  announcedSeparate: "Die Preise für Einzelsendungen sind da.",
  noJoint: "Zu diesen Bedingungen wird keine gemeinsame Sendung angeboten.",
  loading: "Gemeinsamer Versand und Einzelsendungen werden verglichen …",
  // Die Preise des Vergleichs gelten wie die Karten nur bis zu ihrer Frist (utils/offerRefresh.mjs).
  expired: "Dieser Vergleich ist nicht mehr aktuell.",
  announced: "Der Vergleich zwischen gemeinsamem Versand und Einzelsendungen ist da.",
  joint: "Gemeinsam versenden",
  separate: "Einzeln versenden",
  scope: "Verglichen wurden eine gemeinsame Sendung und lauter Einzelsendungen mit derselben Leistung und demselben Versandtag. Teilgruppen prüfen wir im Kundenbereich.",
  estimate: "Hochgerechnet aus dem Preis für ein Paket. Verbindlich wird der Preis im Kundenbereich.",
  action: "Einzeln versenden vormerken",
  // Dieselben Pakete der eigenen UPS-Tagesabholung mitgegeben: einzeln (2026-12-28) oder gemeinsam (2026-12-29).
  separateOwnPickup: "Einzeln mit Daily Pickup",
  jointOwnPickup: "Gemeinsam mit Daily Pickup",
  jointOwnPickupHint: "Auswählbar unten am Angebot, bei „Übergabe an UPS“.",
  ownPickupHint: `${HANDOVER_CHOICE_TEXT.ownHint} Wir beauftragen dafür keine Abholung.`,
  ownPickupAction: "Einzeln mit Daily Pickup vormerken",
});

export const readCompareToken = (body) => (objekt(body) && typeof body.compareToken === "string" && TOKEN.test(body.compareToken) ? body.compareToken : null);

/** Trennt den Namen des Versanddienstleisters vom Rest der Leistung („DHL Express“ + „ Worldwide“). Der längste bekannte
    Name gewinnt; ohne bekannten Namen bleibt der ganze Text im Rest. */
export function anbieterImLabel(label) {
  const ganz = typeof label === "string" ? label : "";
  const enden = [...ganz.matchAll(/\s|$/g)].map((m) => m.index).slice(0, 3).reverse();
  const ende = enden.find((i) => i > 0 && anbieterTon(ganz.slice(0, i)) !== null);
  return ende === undefined ? { name: null, rest: ganz } : { name: ganz.slice(0, ende), rest: ganz.slice(ende) };
}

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

/** Liest die Antwort: der erste Vergleich, dazu `daily`, falls Daily Pickup nur bei einer anderen Leistung geht — live steht oft
    die Abgabe im Paketshop vorn. `null`, wenn es nichts zu zeigen gibt. */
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
      // Fehlt der Weg oder ist er nicht lesbar, entfällt nur er — der Vergleich selbst bleibt.
      jointOwnPickup: eigeneAbholung(o.jointOwnPickup), separateOwnPickup: eigeneAbholung(o.separateOwnPickup),
    };
  }).filter(Boolean);
  // Ohne gemeinsame Sendung fehlt die Gegenüberstellung; dann zählt nur, was eine eigene Möglichkeit zeigt.
  const mitDaily = (z) => z.jointOwnPickup || z.separateOwnPickup;
  const erste = zeilen.find((z) => z.joint) || zeilen.find(mitDaily);
  if (!erste) return null;
  const daily = mitDaily(erste) ? null : zeilen.find(mitDaily) || null;
  // Früheste Frist aller verglichenen Preise. Ein älterer Server nennt keine, dann läuft der Vergleich nicht ab.
  const frist = text(d.refreshRequiredAt);
  return { ...erste, daily: daily && { ...daily, regular: regulaer(daily) }, refreshRequiredAt: frist && Number.isFinite(Date.parse(frist)) ? frist : null };
}

/** Dieselbe Leistung mit beauftragter Abholung: die Preise, auf die sich der Unterschied zu Daily Pickup bezieht. */
const regulaer = (z) => `Dieselbe Leistung mit regulärer ${z.handover}: ${[z.joint && `gemeinsam ${z.joint.price}`, `einzeln ${z.separate.price}`].filter(Boolean).join(", ")} netto.`;

// Verglichen wird mit dem Weg, den der Server nennt — immer am selben Tag.
const VERGLEICHSWEG = Object.freeze({ joint: "gemeinsam mit regulärer Abholung", separate: "einzeln mit regulärer Abholung", jointOwnPickup: "gemeinsam mit Daily Pickup" });

function eigeneAbholung(v) {
  const o = objekt(v);
  const weg = option(o);
  const tag = o ? shortDay(o.shippingDate) : null;
  if (!weg || !tag) return null;
  const d = objekt(o.difference);
  const betrag = d ? formatEuro(d.netPrice) : null;
  // Ohne belegten Vergleich steht kein Unterschied da.
  const gegen = d && Object.hasOwn(VERGLEICHSWEG, d.comparedTo) ? VERGLEICHSWEG[d.comparedTo] : null;
  let satz = null;
  if (betrag !== null && gegen) {
    if (d.lower === "equal") satz = `Gleicher Preis wie ${gegen}.`;
    else if (d.lower === "ownPickup") satz = `${betrag} netto günstiger als ${gegen}.`;
    else if (d.lower === "comparedTo") satz = `${betrag} netto teurer als ${gegen}.`;
  }
  return { ...weg, handover: `Übergabe am ${tag}`, note: text(o.note), difference: satz, handoffToken: text(o.handoffToken) };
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
