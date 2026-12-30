// Öffentlicher Preisrechner: gemeinsam oder einzeln — neutral, nur Serverzahlen, nichts Vertrauliches.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PUBLIC_COMPARE_TEXT, readCompareToken, readPublicComparison, anbieterImLabel } from "./publicCompareView.mjs";
import { calculatorIntentNotice, normalizeCalculatorIntent, publicQuoteToShipmentTransfer, resolveCalculatorIntent } from "./calculatorShipmentHandoff.mjs";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (...p) => fs.readFileSync(path.join(SRC, ...p), "utf8").replace(/\r\n/g, "\n");
const klar = (s) => s.replace(/\u00a0/g, " ");
const weg = (shipments, netPrice, priceStatus, extra = {}) => ({ shipments, netPrice, vatAmount: 1, finalPrice: netPrice + 1, priceStatus, deliveryDateMin: "2026-12-29",
  deliveryDateMax: "2026-12-30", deliveryEstimated: true, sameDaySurchargeNet: null, ...extra });
const antwort = (extra = {}) => ({ available: true, comparisons: [{ serviceLabel: "UPS Standard", publicCarrierId: "ups", serviceType: "pickup", collectionDate: "2026-12-28", currency: "EUR",
  joint: weg(1, 46.56, "from"), separate: weg(2, 28.16, "from"), difference: { netPrice: 18.4, lower: "separate" }, handoffToken: `h1.${"a".repeat(40)}`, ...extra }] });
const PK = `pk1_${"A".repeat(22)}`;

test("1 — zwei Wege, ein neutraler Satz zum Unterschied, der Vorbehalt bleibt", () => {
  const v = readPublicComparison(antwort());
  assert.equal(klar(v.separate.price), "ab 28,16 €");
  assert.equal(v.separate.count, "2 Sendungen");
  assert.match(v.separate.delivery, /^Letzte Zustellung voraussichtlich Mi\., 30\.12\.$/);
  assert.equal(klar(v.difference), "Einzeln kostet der Versand voraussichtlich 18,40 € netto weniger.");
  assert.match(klar(readPublicComparison(antwort({ difference: { netPrice: 10.61, lower: "joint" } })).difference), /^Gemeinsam kostet/);
  assert.equal(readPublicComparison(antwort({ difference: { netPrice: 0, lower: "equal" } })).difference, "Beide Wege kosten gleich viel.");
  assert.doesNotMatch(readPublicComparison(antwort({ difference: null })).difference, /\d/);
});

test("2 — ohne Gegenstück, ohne Preis oder in fremder Form erscheint nichts", () => {
  assert.equal(readPublicComparison({ available: false }), null);
  assert.equal(readPublicComparison(antwort({ joint: null })), null);
  assert.equal(readPublicComparison(antwort({ separate: weg(2, null, "from") })), null);
  assert.equal(readPublicComparison(null), null);
  assert.equal(readCompareToken({ compareToken: "<script>" }), null);
  assert.equal(readCompareToken({ compareToken: `c1.${"a".repeat(3000)}` })?.length, 3003);
  assert.equal(readCompareToken({}), null, "ein älterer Server ohne Token: kein Vergleich, kein Fehler");
});

test("3 — die Wörter versprechen nichts und nennen keine Einkaufsquelle", () => {
  const alles = `${Object.values(PUBLIC_COMPARE_TEXT).join(" ")} ${lies("public-calculator", "PublicCompare.jsx")}`;
  assert.doesNotMatch(alles, /garantier|günstigst|Bestpreis|Ersparnis|sparen Sie|jumingo|transglobal/i);
});

test("4 — genau eine Nachfrage je Berechnung, ohne Cookies, abgebrochen beim Verlassen, ohne Speicher", () => {
  const k = lies("public-calculator", "PublicCompare.jsx");
  assert.equal((k.match(/requestPublicComparison\(/g) || []).length, 1);
  assert.match(k, /return \(\) => abbruch\.abort\(\);\s*\}, \[token\]\);/);
  assert.doesNotMatch(k, /setInterval|setTimeout|Storage/);
  const api = lies("api", "publicCalculatorApi.js");
  assert.match(api, /export function requestPublicComparison[\s\S]{0,140}credentials: "omit"/);
});

test("5 — „einzeln“ reist als Absicht: nichts wird ausgewählt, der Preis nicht übernommen", () => {
  const patch = publicQuoteToShipmentTransfer({ input: { from_country: "DE", to_country: "DE" }, label: "UPS · Standard",
    selection: { productKey: PK, priceStatus: "from", netPrice: 28.16, vatAmount: 5.36, finalPrice: 33.52, currency: "EUR", shipAs: "separate" } });
  assert.equal(patch.calculatorIntent.shipAs, "separate");
  const r = resolveCalculatorIntent([{ productKey: PK, offerId: "a".repeat(32), bookable: true }], patch.calculatorIntent);
  assert.deepEqual([r.outcome, r.offer, r.publicPrice], ["separate", null, null]);
  assert.match(calculatorIntentNotice({ intent: patch.calculatorIntent }), /einzeln versenden mit UPS · Standard/);
  assert.match(calculatorIntentNotice({ resolution: r }), /Vergleich finden Sie über der Angebotsliste\. Ausgewählt ist noch nichts\./);
  assert.match(calculatorIntentNotice({ resolution: r, comparison: "idle" }), /liegt kein Vergleich vor\. Ausgewählt ist noch nichts\.$/);
  assert.doesNotMatch(calculatorIntentNotice({ resolution: r, selected: { offerId: "x" } }), /noch nichts/);
  // „Einzeln mit Daily Pickup“ vorgemerkt: Fehlt der Weg im fertigen Vergleich, sagt der Hinweis es. Vorher und ohne Angabe nicht.
  const mitDaily = { ...r, handover: "own_daily_pickup" };
  assert.match(calculatorIntentNotice({ resolution: mitDaily, separateOwnPickup: false }), /mit Daily Pickup\. Daily Pickup steht dafür .* nicht zur Verfügung\. Bitte wählen Sie/);
  for (const x of [{ separateOwnPickup: true }, {}, { separateOwnPickup: false, comparison: "loading" }]) {
    assert.match(calculatorIntentNotice({ resolution: mitDaily, ...x }), /mit Daily Pickup\. Den neu berechneten Vergleich finden Sie/, JSON.stringify(x));
  }
  assert.doesNotMatch(calculatorIntentNotice({ resolution: r, separateOwnPickup: false }), /nicht zur Verfügung/);
  assert.equal("shipAs" in normalizeCalculatorIntent({ source: "public_calculator", productKey: PK, label: "x", shipAs: "alles" }), false);
});

test("7 — steht eine andere Leistung vorn, bleibt „einzeln mit Daily Pickup“ sichtbar und nennt seine reguläre Vergleichsseite", () => {
  const eigen = { ...weg(2, 24.1, "from"), shippingDate: "2026-12-28", difference: { netPrice: 22.46, lower: "ownPickup", comparedTo: "joint" }, handoffToken: `h1.${"b".repeat(40)}` };
  const abholung = antwort({ separateOwnPickup: eigen }).comparisons[0];
  const paketshop = { ...antwort({ serviceType: "dropoff" }).comparisons[0], joint: weg(1, 30.1, "exact"), separate: weg(2, 20.2, "from") };
  const v = readPublicComparison({ available: true, comparisons: [paketshop, antwort({ serviceLabel: "UPS Express" }).comparisons[0], abholung] });
  assert.equal(v.handover, "Abgabe im Paketshop Mo., 28.12.", "die Reihenfolge des Servers bleibt");
  assert.equal(v.separateOwnPickup, null);
  assert.deepEqual([v.daily.label, klar(v.daily.separateOwnPickup.price), v.daily.separateOwnPickup.handoffToken], ["UPS Standard", "ab 24,10 €", eigen.handoffToken]);
  assert.equal(klar(v.daily.regular), "Dieselbe Leistung mit regulärer Abholung Mo., 28.12.: gemeinsam ab 46,56 €, einzeln ab 28,16 € netto.");
  // Trägt schon der erste Vergleich diesen Weg, gibt es keinen zweiten Block.
  assert.equal(readPublicComparison({ available: true, comparisons: [abholung, paketshop] }).daily, null);
  // Gibt es nirgends eine gemeinsame Sendung, zählt die eigene Möglichkeit allein.
  const allein = readPublicComparison({ available: true, comparisons: [{ ...paketshop, joint: null }, { ...abholung, joint: null }] });
  assert.deepEqual([allein.joint, allein.difference, allein.separateOwnPickup.count], [null, null, "2 Sendungen"]);
});

test("6b — gemeinsam und einzeln mit Daily Pickup an einem späteren Tag stehen nebeneinander; verglichen wird untereinander", () => {
  const eigen = (shipments, netPrice, extra) => ({ ...weg(shipments, netPrice, "from"), shippingDate: "2027-01-08", note: "Regionaler Feiertag möglich.", difference: null, ...extra });
  const v = readPublicComparison(antwort({ jointOwnPickup: eigen(1, 40.5), separateOwnPickup: eigen(2, 28.16, { difference: { netPrice: 12.34, lower: "ownPickup", comparedTo: "jointOwnPickup" }, handoffToken: `h1.${"b".repeat(40)}` }) }));
  assert.deepEqual([v.jointOwnPickup.count, klar(v.jointOwnPickup.price), v.jointOwnPickup.handover, v.jointOwnPickup.note], ["1 Sendung", "ab 40,50 €", "Übergabe am Fr., 08.01.", "Regionaler Feiertag möglich."]);
  assert.equal(klar(v.separateOwnPickup.difference), "12,34 € netto günstiger als gemeinsam mit Daily Pickup.");
  assert.equal(v.daily, null);
  // Nur gemeinsam mit Daily Pickup: Auch dieser Weg bleibt sichtbar, wenn eine andere Leistung vorn steht.
  const nur = readPublicComparison({ available: true, comparisons: [antwort({ serviceType: "dropoff" }).comparisons[0], antwort({ jointOwnPickup: eigen(1, 40.5) }).comparisons[0]] });
  assert.deepEqual([nur.jointOwnPickup, nur.daily.jointOwnPickup.count, nur.daily.separateOwnPickup], [null, "1 Sendung", null]);
});

test("6 — „einzeln mit Daily Pickup“ ist eine eigene Möglichkeit mit eigenem Preis, Vergleich und Token", () => {
  const eigen = (extra) => readPublicComparison(antwort({ separateOwnPickup: { ...weg(2, 24.1, "from"), shippingDate: "2026-12-28", difference: { netPrice: 4.06, lower: "ownPickup", comparedTo: "separate" },
    handoffToken: `h1.${"b".repeat(40)}`, ...extra } })).separateOwnPickup;
  assert.deepEqual([klar(eigen().price), eigen().count, eigen().handover], ["ab 24,10 €", "2 Sendungen", "Übergabe am Mo., 28.12."]);
  assert.equal(klar(eigen().difference), "4,06 € netto günstiger als einzeln mit regulärer Abholung.");
  assert.equal(klar(eigen({ difference: { netPrice: 1, lower: "comparedTo", comparedTo: "joint" } }).difference), "1,00 € netto teurer als gemeinsam mit regulärer Abholung.");
  assert.equal(eigen({ difference: { netPrice: 0, lower: "equal", comparedTo: "separate" } }).difference, "Gleicher Preis wie einzeln mit regulärer Abholung.");
  assert.equal(eigen({ difference: { netPrice: 1, lower: "ownPickup", comparedTo: "fremd" } }).difference, null);
  assert.equal(eigen({ difference: null }).difference, null, "nichts Vergleichbares am selben Tag");
  assert.equal(eigen({ netPrice: null }), null);
  assert.equal(eigen({ shippingDate: null }), null);
  assert.equal(readPublicComparison(antwort()).separateOwnPickup, null, "ein älterer Server ohne diesen Weg: Der Vergleich bleibt");
  const { calculatorIntent } = publicQuoteToShipmentTransfer({ input: { from_country: "DE", to_country: "DE" }, label: "UPS · Standard",
    selection: { productKey: PK, priceStatus: "from", netPrice: 24.1, vatAmount: 4.58, finalPrice: 28.68, currency: "EUR", shipAs: "separate", handover: "own_daily_pickup" } });
  assert.deepEqual([calculatorIntent.shipAs, calculatorIntent.handover], ["separate", "own_daily_pickup"]);
});

test("8 — Frist des Vergleichs: additiv gelesen; abgelaufen ist er nicht mehr wählbar, ohne Frist bleibt alles wie bisher", () => {
  assert.equal(readPublicComparison({ ...antwort(), refreshRequiredAt: "2026-12-28T11:00:00.000Z" }).refreshRequiredAt, "2026-12-28T11:00:00.000Z");
  for (const ohne of [{}, { refreshRequiredAt: null }, { refreshRequiredAt: 5 }, { refreshRequiredAt: "bald" }]) assert.equal(readPublicComparison({ ...antwort(), ...ohne }).refreshRequiredAt, null);
  const k = lies("public-calculator", "PublicCompare.jsx");
  // Dieselbe Uhr wie die Karten, kein zweiter Zeitgeber.
  assert.match(k, /useOfferRefresh\(/);
  assert.match(k, /\{!abgelaufen && \(ziel \|\| zielEigen\) && \(/, "die Aktionen hängen nicht an der Frist");
});

test("9 — der Name des Versanddienstleisters löst sich aus der Leistung, der längste bekannte gewinnt; der Text bleibt ganz", () => {
  for (const [label, name] of [["UPS Standard", "UPS"], ["DHL Express Worldwide", "DHL Express"], ["GLS", "GLS"], ["Unbekannt Standard", null], ["", null]]) {
    const teile = anbieterImLabel(label);
    assert.equal(teile.name, name, label);
    assert.equal(`${teile.name ?? ""}${teile.rest}`, label, "der Text der Leistung geht verloren");
  }
  assert.deepEqual(anbieterImLabel(undefined), { name: null, rest: "" });
});
