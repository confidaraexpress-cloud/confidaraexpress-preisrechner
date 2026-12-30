// Slice: öffentlicher Carrier-Vertrag im Frontend (publicCarrierId → Logo/Name).
//
// Prüft, dass die Angebotskarte ihr Logo AUSSCHLIESSLICH aus der kontrollierten
// publicCarrierId wählt und den Namen aus publicCarrierName — nie aus Rohfeldern,
// Preis, shipper_tariff_id, tariffName oder Laufzeit. Zusätzlich der neutrale
// Fallback für echte unbekannte Carrier (Paket-Icon statt Text in der Logokachel).
//
// carrierMap.js importiert SVG-Assets, die Node nicht auflösen kann. Das Modul wird deshalb assetlos geladen (SVG-Importe
// werden zu Markern, sonst unverändert) und seine echte Logik ausgeführt; dazu Prüfungen am Quelltext.
//
// Run: node --test src/utils/carrierMap.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PUBLIC_CARRIER_NAMES, publicCarrierName, publicServiceName } from "./publicCarrierNames.mjs";

const SRC        = readFileSync(new URL("./carrierMap.js", import.meta.url), "utf8");
const NAMEN_SRC  = readFileSync(new URL("./publicCarrierNames.mjs", import.meta.url), "utf8");
// Kommentare entfernen, wo eine Assertion echten CODE prüfen soll: die Dateien
// dokumentieren bewusst, was sie NICHT lesen dürfen ("niemals carrier/tariffName"),
// und ein naiver includes()-Test würde genau diese Kommentare als Treffer werten.
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const OFFER_CARD = readFileSync(new URL("../components/offers/OfferCard.jsx", import.meta.url), "utf8");
const LIVE_SUM   = readFileSync(new URL("../components/booking/BookingLiveSummary.jsx", import.meta.url), "utf8");
const OFFER_SUM  = readFileSync(new URL("../components/booking/OfferSummaryModule.jsx", import.meta.url), "utf8");
const OFFERS_CSS = readFileSync(new URL("../styles/offers.css", import.meta.url), "utf8");

// ── carrierMap.js assetlos laden (SVG-Importe → Marker, relative Importe → absolut) ──
const KARTE = await import("data:text/javascript;base64," + Buffer.from(SRC
  .replace(/import\s+([A-Za-z0-9_$]+)\s+from\s+"[^"]+\.svg";?/g, 'const $1 = "$1";')
  .replace(/from\s+"(\.\.?\/[^"]+)"/g, (_m, p) => `from ${JSON.stringify(new URL(p, import.meta.url).href)}`), "utf8").toString("base64"));
const anzeige = KARTE.publicCarrierDisplay;
/** Die Tabelle der Karte: die Kennungen aus dem Quelltext, Name und Logo aus der echten Auflösung. */
const PUBLIC_CARRIERS = Object.assign(Object.create(null), Object.fromEntries(
  [...SRC.slice(SRC.indexOf("const PUBLIC_CARRIERS ="), SRC.indexOf("export function resolvePublicCarrier"))
    .matchAll(/^\s*"?([a-z-]+)"?:\s*\{ name:/gm)].map(([, id]) => [id, KARTE.resolvePublicCarrier(id)])));

// ── Fixtures der drei belegten Tarife, exakt so wie das Backend sie liefert ──
const T_3307 = { shipper_tariff_id: 3307, publicCarrierId: "dhl",          publicCarrierName: "DHL Express",  publicServiceName: "Expressversand", netPrice: 18.65 };
const T_3287 = { shipper_tariff_id: 3287, publicCarrierId: "trans-o-flex", publicCarrierName: "trans-o-flex", publicServiceName: "Expressversand", netPrice: 46.40 };
const T_3290 = { shipper_tariff_id: 3290, publicCarrierId: "trans-o-flex", publicCarrierName: "trans-o-flex", publicServiceName: "Expressversand", netPrice: 142.85 };

test("eine Namensquelle: Karte und logofreies Modul nennen für jede Kennung denselben Namen", () => {
  assert.deepEqual(Object.keys(PUBLIC_CARRIERS).sort(), Object.keys(PUBLIC_CARRIER_NAMES).sort());
  for (const [id, { name }] of Object.entries(PUBLIC_CARRIERS)) {
    assert.equal(name, PUBLIC_CARRIER_NAMES[id], id);
    assert.equal(anzeige({ publicCarrierId: id }).name, publicCarrierName({ publicCarrierId: id }), id);
  }
  assert.equal(KARTE.publicServiceName, publicServiceName, "zwei Fassungen des Leistungsnamens");
  assert.doesNotMatch(stripComments(NAMEN_SRC), /\bimport\b|\.svg|logo/i, "das Namensmodul zieht Bilddateien");
});

test("dhl → vorhandenes DHL-Logo und Name 'DHL Express'", () => {
  const r = anzeige(T_3307);
  assert.equal(r.logo, "dhlLogo");
  assert.equal(r.name, "DHL Express");
});

test("trans-o-flex → vorhandenes trans-o-flex-Logo und Name 'trans-o-flex'", () => {
  for (const t of [T_3287, T_3290]) {
    const r = anzeige(t);
    assert.equal(r.logo, "transOFlexLogo");
    assert.equal(r.name, "trans-o-flex");
  }
});

test("trans-o-flex-Asset wird statisch importiert (Vite-Anforderung)", () => {
  assert.match(SRC, /^import transOFlexLogo from "\.\.\/assets\/carriers\/trans-o-flex\.svg";$/m);
  assert.ok(!/import\(/.test(SRC), "kein dynamischer Import — Vite braucht statische Asset-Imports");
});

test("other → kein Logo, Name 'Versandpartner'", () => {
  const r = anzeige({ publicCarrierId: "other" });
  assert.equal(r.logo, null);
  assert.equal(r.name, "Versandpartner");
});

test("unbekannte / fehlende ID → fail-closed auf den generischen Eintrag", () => {
  for (const id of ["emons", "hermes", "", undefined, null, 42, "OTHER", "__proto__", "constructor"]) {
    const r = anzeige({ publicCarrierId: id });
    assert.equal(r.logo, null, `ID ${JSON.stringify(id)} darf kein Logo erhalten`);
    assert.equal(r.name, "Versandpartner", `ID ${JSON.stringify(id)} muss neutral bleiben`);
  }
  assert.equal(anzeige(undefined).name, "Versandpartner");
  assert.equal(anzeige({}).name, "Versandpartner");
});

test("Prototype-Lookalikes erzeugen keinen Treffer (Object.create(null))", () => {
  // Ohne prototypenlose Tabelle liefert PUBLIC_CARRIERS["constructor"] die Object-
  // Funktion, deren .name "Object" ist — das würde als Carriername gerendert.
  assert.ok(SRC.includes("const PUBLIC_CARRIERS = Object.assign(Object.create(null), {"),
    "PUBLIC_CARRIERS muss prototypenlos angelegt sein");
  assert.equal(Object.getPrototypeOf(PUBLIC_CARRIER_NAMES), null, "auch die Namen liegen prototypenlos");
  assert.equal(anzeige({ publicCarrierId: "constructor" }).name, "Versandpartner");
  assert.equal(anzeige({ publicCarrierId: "toString" }).name, "Versandpartner");
});

test("bekannte Carrier bleiben unverändert (UPS, FedEx, TNT, DPD, GLS, DER KURIER)", () => {
  const erwartet = [
    ["ups", "UPS", "upsLogo"],
    ["fedex", "FedEx", "fedexLogo"],
    ["tnt", "TNT", "tntLogo"],
    ["dpd", "DPD", "dpdLogo"],
    ["gls", "GLS", "glsLogo"],
    ["der-kurier", "DER KURIER", "derKurierLogo"],
  ];
  for (const [id, name, logo] of erwartet) {
    const r = anzeige({ publicCarrierId: id });
    assert.equal(r.name, name, `Name für ${id}`);
    assert.equal(r.logo, logo, `Logo für ${id}`);
  }
});

test("ID-Menge deckt den Backend-Vertrag vollständig ab", () => {
  // Muss mit PUBLIC_CARRIER_IDS aus lib/publicCarrier.js übereinstimmen.
  assert.deepEqual(Object.keys(PUBLIC_CARRIERS).sort(),
    ["der-kurier", "dhl", "dpd", "fedex", "gls", "other", "tnt", "trans-o-flex", "ups"]);
});

test("publicCarrierName des Backends gewinnt, Logo bleibt strikt an der ID", () => {
  const r = anzeige({ publicCarrierId: "other", publicCarrierName: "Neuer Carrier" });
  assert.equal(r.name, "Neuer Carrier");
  assert.equal(r.logo, null, "ein unbekannter Carrier darf nie ein fremdes Logo erben");
});

test("leerer / nur-Whitespace publicCarrierName → kanonischer Name", () => {
  assert.equal(anzeige({ publicCarrierId: "dhl", publicCarrierName: "" }).name, "DHL Express");
  assert.equal(anzeige({ publicCarrierId: "dhl", publicCarrierName: "   " }).name, "DHL Express");
  assert.equal(anzeige({ publicCarrierId: "trans-o-flex", publicCarrierName: null }).name, "trans-o-flex");
});

test("keine JUMiNGO- oder TOF-Rohwerte im Frontend-Vertrag", () => {
  const verboten = /jumingo|TOF national|Singlepiece|Warensendung|ShipperGroupName/i;
  assert.ok(!verboten.test(SRC), "Rohwert-Bezug in carrierMap.js gefunden");
  assert.ok(!verboten.test(NAMEN_SRC), "Rohwert-Bezug in publicCarrierNames.mjs gefunden");
  for (const v of Object.values(PUBLIC_CARRIERS)) {
    assert.ok(!verboten.test(v.name), `Rohwert-Leck im Namen: ${v.name}`);
  }
});

test("Logowahl wertet weder Preis noch Tarif-ID, tariffName oder Laufzeit aus", () => {
  const display = stripComments(
    SRC.slice(SRC.indexOf("export function publicCarrierDisplay"), SRC.indexOf("export { publicServiceName }"))
    + NAMEN_SRC.slice(NAMEN_SRC.indexOf("export function publicCarrierName"), NAMEN_SRC.indexOf("const PUBLIC_SERVICE_BY_MODE")));
  assert.match(display, /publicCarrierId/, "der geprüfte Ausschnitt ist leer");
  for (const feld of ["netPrice", "finalPrice", "shipper_tariff_id", "tariffName", "carrier", "transitDays", "deliveryDate"]) {
    assert.ok(!new RegExp(`\\.${feld}\\b`).test(display), `publicCarrierDisplay darf tariff.${feld} nicht auswerten`);
  }
  // Gegenprobe: identische ID bei völlig verschiedenen Preisen/IDs → identisches Ergebnis.
  assert.deepEqual(anzeige(T_3287), anzeige(T_3290));
});

test("publicServiceName bleibt unabhängig von der Carrierauflösung", () => {
  const svc = NAMEN_SRC.slice(NAMEN_SRC.indexOf("const PUBLIC_SERVICE_BY_MODE"));
  assert.ok(svc.includes("export function publicServiceName") && !svc.includes("publicCarrierId"), "Serviceklasse darf nicht aus dem Carrier abgeleitet werden");
  assert.equal(publicServiceName({ shippingMode: "express", tariffName: "Rohname" }), "Expressversand");
});

test("Carrierfilter-Chip: trans-o-flex wird unterstützt, other bleibt neutral", () => {
  const chip = SRC.slice(SRC.indexOf("export function publicCarrierChipLabel"), SRC.indexOf("// ─── Neutraler"));
  assert.ok(chip.includes('return "Versandpartner";'), "other-Chip muss 'Versandpartner' heißen");
  // Das Chip-Label nutzt den Backend-Namen bzw. den kanonischen ID-Namen — dadurch
  // erscheint trans-o-flex automatisch, sobald das Backend ihn in publicCarriers liefert.
  assert.ok(chip.includes("resolvePublicCarrier(pc.id).name"), "Chip muss auf den kanonischen ID-Namen zurückfallen");
  assert.equal(PUBLIC_CARRIERS["trans-o-flex"].name, "trans-o-flex");
});

test("Angebotskarte: Logokachel nur mit Originallogo — kein Text, kein Ersatzpaket, kein leerer Rahmen", () => {
  assert.ok(!OFFER_CARD.includes("offer-logo-tile-text"), "Textkachel muss entfernt sein");
  assert.ok(!OFFER_CARD.includes('<Icon n="package"'), "Ersatzpaket an der Stelle des Logos");
  assert.ok(!OFFER_CARD.includes("offer-logo-tile--generic") && !OFFERS_CSS.includes("offer-logo-tile--generic"), "leerer Rahmen für Anbieter ohne Logo");
  assert.ok(!OFFERS_CSS.includes(".offer-logo-tile-text"), "verwaiste CSS-Regel für die Textkachel");
  assert.ok(OFFERS_CSS.includes("object-fit: contain"), "Logo muss unverzerrt skaliert werden");
});

test("Angebotskarte: Name kommt aus publicCarrierDisplay, nicht aus Rohfeldern", () => {
  assert.ok(OFFER_CARD.includes("const { name: carrierName, logo: carrierLogo } = publicCarrierDisplay(t);"));
  // Präzise: t.carrier (Rohwert) ist verboten, t.carrierLinks (belegtes Public-Feld) erlaubt.
  assert.ok(!/\bt\.carrier\b/.test(stripComments(OFFER_CARD)), "Rohfeld t.carrier darf nicht gelesen werden");
  assert.ok(!/\bt\.tariffName\b/.test(stripComments(OFFER_CARD)), "Rohfeld t.tariffName darf nicht gelesen werden");
  assert.ok(!/3307|3287|3290/.test(OFFER_CARD), "keine Tarif-ID-Sonderlogik im Frontend");
  assert.ok(!/3307|3287|3290/.test(SRC), "keine Tarif-ID-Sonderlogik in carrierMap.js");
});

test("Buchungsansichten zeigen dasselbe: Logo mit Datei, sonst allein der Name", () => {
  for (const [datei, src] of [["BookingLiveSummary", LIVE_SUM], ["OfferSummaryModule", OFFER_SUM]]) {
    assert.ok(src.includes("publicCarrierDisplay"), `${datei}: muss den zentralen Helfer nutzen`);
    assert.ok(!src.includes('<Icon n="package"'), `${datei}: Ersatzpaket an der Stelle des Logos`);
    assert.ok(src.includes("logoAnzeige.kachel && ("), `${datei}: Logo ohne Bedingung`);
  }
});

test("kein Emoji und keine neue Abhängigkeit im Fallback", () => {
  // Emoji_Presentation statt Extended_Pictographic: letzteres schlägt auch bei
  // reinen Textzeichen wie „↔" (U+2194) an, die in Kommentaren legitim vorkommen.
  const emoji = /\p{Emoji_Presentation}/u;
  for (const src of [SRC, OFFER_CARD, LIVE_SUM, OFFER_SUM]) {
    assert.ok(!emoji.test(src), "Emoji im Carrier-/Fallback-Pfad gefunden");
  }
  assert.ok(OFFER_CARD.includes('import { Icon } from "../ui/Icon";'), "Icon muss aus der vorhandenen UI-Komponente kommen");
});

test("Preis- und Auswahlpfad der Angebotskarte unverändert", () => {
  assert.ok(OFFER_CARD.includes("const handleSelect = () => { if (!unavailable) onSelect(t); };"));
  // Netto/Brutto (2026-10-02): der Kartenpreis wählt über den einen Präsentator nur zwischen den beiden
  // Serverbeträgen; die Aufschlüsselung zeigt weiter beide.
  assert.ok(OFFER_CARD.includes("vatDisplay({ net: t.netPrice, gross: t.finalPrice }, vatMode)"));
  assert.ok(OFFER_CARD.includes("moneyOderOffen(preisAnzeige.primary.amount)"));
  assert.ok(OFFER_CARD.includes("money(t.netPrice)"));
});
