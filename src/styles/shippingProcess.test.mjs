// Governance für Paket B — Premium-Versandprozess.
//
// Geprüft wird die Migration von Preisrechner, Angebotsvergleich, Neue
// Sendung und Buchung auf die Paket-A-Primitives/-Muster — UND, mindestens
// ebenso wichtig, dass dabei keine Business-, API- oder Routingverträge
// angefasst wurden: JUMiNGO-Payloads, Preis-/Abholfensterkonflikte,
// Dropoff-Guardrail und Geschäftsnummern bleiben wörtlich nachweisbar
// unverändert. Reine Quelltextprüfung (kein DOM) — die Laufzeitseite
// (App-Shell-Rendering, Überlauf, Tastaturbedienung) prüft
// tests/e2e/shippingProcessPaketB.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { pruefeImTestlauf } from "../../scripts/governance.mjs";
import { readFileSync } from "node:fs";
import { buchungsFlaeche } from "../testing/quelltext.mjs";
import { bookingContentPayload } from "../utils/shipmentDeclarations.mjs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const appJsx = read("../App.jsx");
const dashboardLayout = read("../components/layout/DashboardLayout.jsx");
const bookingPage = buchungsFlaeche();
const calculatorPage = read("../pages/CalculatorPage.jsx");
const newShipmentPage = read("../pages/NewShipmentPage.jsx");
const dropoffModule = read("../components/booking/DropoffNoticeModule.jsx");
const offerCard = read("../components/offers/OfferCard.jsx");
const calculatorCss = stripComments(read("./calculator.css"));
const offersCss = stripComments(read("./offers.css"));
const dashboardCss = stripComments(read("./dashboard.css"));

/* ══════════ 1/2 — App-Shell statt NavbarLayout ═══════════════════════════ */

test("1 — die eingeloggte Buchung läuft in der App-Shell (DashboardLayout)", () => {
  const shellGroup = appJsx.match(
    /<Route element=\{<ProtectedRoute><DashboardLayout \/><\/ProtectedRoute>\}>([\s\S]*?)<\/Route>/
  );
  assert.ok(shellGroup, "die App-Shell-Routengruppe muss auffindbar sein");
  assert.match(shellGroup[1], /path="\/calculator"/, "Preisrechner bleibt in der App-Shell-Gruppe");
  assert.match(shellGroup[1], /path="\/booking"/, "Buchung muss in derselben App-Shell-Gruppe wie Preisrechner stehen");
});

test("2 — kein öffentliches NavbarLayout im eingeloggten Buchungsprozess", () => {
  const navbarGroup = appJsx.match(/<Route element=\{<NavbarLayout \/>\}>([\s\S]*?)<\/Route>/);
  assert.ok(navbarGroup, "die öffentliche NavbarLayout-Gruppe muss auffindbar sein");
  assert.ok(!/path="\/booking"/.test(navbarGroup[1]), "/booking darf nicht mehr unter NavbarLayout stehen");
  // DashboardLayout selbst rendert die App-Shell, nicht die öffentliche Navbar.
  assert.ok(!/<Navbar\s*\/>/.test(dashboardLayout), "DashboardLayout darf die öffentliche Navbar nicht rendern");
  assert.match(dashboardLayout, /className="app-shell"/);
});

/* ══════════ 3/4/5 — keine Glow-Schatten, kein backdrop-filter, keine
   Legacy-Blau-Vollflächen im Versandprozess ════════════════════════════════ */

test("3 — keine farbigen Glow-Schatten mehr im Versandprozess", () => {
  // Die früheren, namentlich dokumentierten Glow-Stellen: Filter-Trigger,
  // Mega-CTA, Auswahlkarten (Versicherung/Label/Angebot), Schrittkreis,
  // Slider-Griffe. Keine davon darf einen farbigen (rgba mit Alpha) Schatten
  // tragen — nur die Foundation-Elevationen oder gar keiner.
  const VERDÄCHTIG = [
    /\.offers-calc-cta \.btn-primary[^{]*\{[^}]*box-shadow:\s*[^;]*rgba/,
    /\.step-circle\.active\s*\{[^}]*box-shadow:\s*[^;]*rgba/,
    /\.step-circle\.done\s*\{[^}]*box-shadow:\s*[^;]*rgba/,
    /\.ins-card--selected\s*\{[^}]*box-shadow:\s*[^;]*rgba/,
    /\.labelfmt-card--selected\s*\{[^}]*box-shadow:\s*[^;]*rgba/,
    /\.offer-card--selected\s*\{[^}]*box-shadow:\s*[^;]*rgba/,
    /\.offer-card:hover\s*\{[^}]*box-shadow:\s*[^;]*rgba\(29,\s*78,\s*216/,
    /\.pw-range:hover::-webkit-slider-thumb\s*\{[^}]*(scale|rgba\(29,\s*78,\s*216)/,
  ];
  for (const muster of VERDÄCHTIG) {
    assert.ok(!muster.test(calculatorCss) && !muster.test(offersCss),
      `Glow-Muster wieder aufgetaucht: ${muster}`);
  }
});

test("4 — kein backdrop-filter im Versandprozess", () => {
  const aktiv = /backdrop-filter:\s*(?!none)[a-z]/i;
  assert.ok(!aktiv.test(calculatorCss), "calculator.css darf keinen aktiven backdrop-filter mehr enthalten");
  assert.ok(!aktiv.test(offersCss), "offers.css darf keinen aktiven backdrop-filter enthalten");
});

test("5 — keine großflächige Navy-zu-Blau-Ergebnisleiste/Bestätigungskopf mehr", () => {
  assert.ok(!/\.offers-result-header\s*\{[^}]*linear-gradient/.test(offersCss),
    "der Angebots-Ergebniskopf darf keinen Verlauf mehr tragen");
  assert.ok(!/\.calc-panel-header\.booking-confirm-header\s*\{[^}]*linear-gradient/.test(calculatorCss),
    "der Bestätigungskopf in Schritt 2 darf keinen Navy-zu-Blau-Verlauf mehr tragen");
  assert.ok(!/booking-confirm-panel\.calc-panel\s*\{[^}]*border:\s*2px solid var\(--blue\)/.test(calculatorCss),
    "kein spezieller blauer Rahmen mehr um das Bestätigungspanel");
});

/* ══════════ 6/7 — Preisrechner/Angebote auf den Primitives ═══════════════ */

test("6 — der Preisrechner nutzt die globale Primary Large statt eines eigenen Mega-CTA", () => {
  assert.match(calculatorPage, /className="btn btn-primary btn-lg btn-full"/,
    "die Preisrechner-CTA muss die globale Primary Large sein");
  assert.match(newShipmentPage, /className="btn btn-primary btn-lg dft-cta-primary"/,
    "die Neue-Sendung-CTA muss ebenfalls die globale Primary Large sein");
  // Kein eigenes Höhen-/Farbverlauf-Rezept mehr für den CTA.
  assert.ok(!/\.offers-calc-cta \.btn-primary\s*\{[^}]*background:\s*linear-gradient/.test(calculatorCss),
    "der CTA darf keine eigene Verlaufsfläche mehr setzen");
});

test("7 — Angebotskarten sind auf Interactive-Card-Tokens umgestellt", () => {
  const karte = calculatorCss.match(/\.offer-card\s*\{([^}]*)\}/) || offersCss.match(/\.offer-card\s*\{([^}]*)\}/);
  const regel = offersCss.match(/\.offer-card\s*\{([^}]*)\}/);
  assert.ok(regel, ".offer-card muss in offers.css definiert sein");
  assert.match(regel[1], /var\(--ce-color-border-default\)/);
  // Redesign 2026-10: Karten tragen Radius 12 (LG). Feinschliff 2026-10: die
  // Tarifkarte ist das Angebot der Seite und trägt wie in der Anfangsversion
  // schon in Ruhe Stufe 2. Beides Tokens — die Regel schreibt keinen freien
  // Radius- oder Schattenwert.
  assert.match(regel[1], /var\(--ce-radius-lg\)/);
  assert.match(regel[1], /box-shadow:\s*var\(--ce-elevation-2\)/);
  assert.ok(!/border-radius:\s*\d/.test(regel[1]), "kein freier Radiuswert");
  assert.ok(!/box-shadow:(?!\s*var\()/.test(regel[1]), "kein freier Schattenwert");
  // Hover bleibt auf Stufe 2 (Elevation 3 ist dem Dialog-Overlay vorbehalten)
  // und zeigt sich an der stärkeren Kante.
  const hover = offersCss.match(/\.offer-card:hover\s*\{([^}]*)\}/);
  assert.ok(hover, ".offer-card:hover muss definiert sein");
  assert.match(hover[1], /var\(--ce-elevation-2\)/);
  assert.match(hover[1], /var\(--ce-color-border-strong\)/);
  const ausgewaehlt = offersCss.match(/\.offer-card--selected\s*\{([^}]*)\}/);
  assert.ok(ausgewaehlt, ".offer-card--selected muss definiert sein");
  assert.match(ausgewaehlt[1], /var\(--ce-color-brand\)/, "ausgewählt trägt die Brand-Border");
  assert.match(ausgewaehlt[1], /var\(--ce-color-brand-soft\)/, "ausgewählt trägt Brand Soft als Fläche");
});

test("7b — die Angebotssektion ist auf Desktop begrenzt und zentriert, Mobile bleibt voll", () => {
  const sektion = offersCss.match(/\.offers-section\s*\{([^}]*)\}/);
  assert.ok(sektion, ".offers-section muss definiert sein");
  // Gesamtauftrag D (2026-10-24): an den Rahmen gebunden statt fest — 120 px schmaler als der Inhalt, höchstens
  // 1280 px. Im Grundrahmen (1200 px, bis 1679 px Viewport) also unverändert 1080 px.
  const breite = sektion[1].match(/max-width:\s*min\(calc\(var\(--ce-size-content\) - (\d+)px\), (\d+)px\)/);
  assert.ok(breite, "die Sektion braucht die an den Rahmen gebundene Breitenbegrenzung");
  const abzug = Number(breite[1]), obergrenze = Number(breite[2]);
  assert.equal(obergrenze, 1280, "Obergrenze der Angebotssektion");
  const px = 1200 - abzug;
  assert.ok(px >= 1000 && px <= 1120, `unerwartete Breite ${px}px im Grundrahmen`);
  assert.match(sektion[1], /margin-inline:\s*auto/, "ohne Zentrierung klebt die Liste links");

  // Die Begrenzung sitzt auf der SEKTION — Ergebniskopf, Filterleiste und Karten
  // halten dieselbe Kante. Eine zweite max-width auf der Karte liefe dem zuwider.
  const karte = offersCss.match(/\.offer-card\s*\{([^}]*)\}/);
  assert.ok(!/max-width/.test(karte[1]), ".offer-card darf keine eigene Breite setzen");

  // Gemessene Wirkung: Karte = Sektion − 2px Rahmen − 56px .offers-body-Padding.
  const body = offersCss.match(/\.offers-body\s*\{([^}]*)\}/);
  assert.match(body[1], /padding:\s*20px 28px/, "die Rechnung oben hängt an diesem Innenabstand");
  assert.equal(px - 2 - 56, 1022, "Kartenbreite auf breiten Desktops");

  // Mobile: keine erzwungene Breite, keine waagerechte Scrollfläche auf der Karte.
  const mobil = offersCss.slice(offersCss.indexOf("@media (max-width: 767px)"));
  assert.ok(!/\.offers-section\s*\{[^}]*width:/.test(mobil),
    "unter 768px darf die Sektion keine feste Breite bekommen");
  assert.ok(!/\.offer-card\s*\{[^}]*overflow-x/.test(mobil));
});

test("7c — das Frühzeit-Hinweisfeld nutzt Foundation-Tokens und trägt sichtbaren Text", () => {
  const regel = offersCss.match(/\.offer-early-note\s*\{([^}]*)\}/);
  assert.ok(regel, ".offer-early-note muss definiert sein");
  for (const token of ["--ce-color-status-success-surface", "--ce-color-status-success-border",
                       "--ce-color-status-success-fg", "--ce-radius-sm"]) {
    assert.ok(regel[1].includes(token), `${token} fehlt — keine freien Werte erlaubt`);
  }
  assert.ok(!/#[0-9a-f]{3,8}/i.test(regel[1]), "kein Hexliteral");
  assert.ok(!/border-radius:\s*(999|9999|50%)/.test(regel[1]), "keine Pillenform");

  // Kleiner Statushinweis, kein Button, kein Schatten. Seit 2026-11-13 (freigegebene Typografie, Umsetzungsplan
  // 1.6: im Kundenbereich steht nichts Lesbares unter 13 px) 13 px statt 12 px.
  assert.match(regel[1], /font-size:\s*13px/);
  assert.match(regel[1], /font-weight:\s*600/);
  assert.ok(!/box-shadow/.test(regel[1]), "ein Statushinweis trägt keine Tiefe");

  // Die frühere Inline-Färbung IN der Datumszeile ist zurückgenommen.
  assert.ok(!/\.offer-tl-time-early\s*\{/.test(offersCss),
    "die Inline-Hervorhebung darf nicht wieder in der Datumszeile stehen");

  const karte = read("../components/offers/OfferCard.jsx");
  assert.ok(!/offer-tl-time-early/.test(karte), "die Karte darf die Inline-Klasse nicht mehr setzen");
  // Die normale Hauptzeile trägt wieder ausschließlich das Datum.
  // Premium-Redesign B9: die Werte der Zeile brechen nicht mitten im Wert um (Werte, Text unverändert).
  assert.match(karte, /\{end\.primary && <span className="offer-tl-primary"><Werte>\{end\.primary\}<\/Werte><\/span>\}/);
  // Farbe ist nie der alleinige Träger: der Text steht vollständig im Feld.
  assert.match(karte, /\{earlyNote\}/);
  // Redesign 2026-10: das Hinweisfeld trägt kein Symbol mehr — die Aussage steht
  // vollständig im Text; es gibt kein dekoratives Element, das verborgen werden müsste.
  assert.match(karte, /<p className="offer-early-note"><Werte>\{earlyNote\}<\/Werte><\/p>/);
  assert.ok(!/offer-early-note-icon/.test(karte), "das Hinweisfeld trägt wieder ein Symbol");
});

/* ══════════ 8 — Badge-Logik: „Günstigste" nie auf nicht verfügbarem Angebot ═ */

test("8 — 'Günstigste'/'Schnellste' werden nie einem gesperrten Angebot zugewiesen", async () => {
  const { assignBadges } = await import("../utils/offerBadges.js");
  const { offerKey } = await import("../utils/offerIdentity.mjs");
  // Geschlüsselt wird seit der Multi-Provider-Anzeige über die Angebotsidentität, nicht
  // über die rohe `id` — sonst teilten sich alle Angebote ohne `id` denselben Eintrag.
  const k = (id) => offerKey({ id });

  const tariffs = [
    { id: "teuer-verfuegbar", netPrice: 20, transitDaysMax: 3, transitDaysMin: 2, availableForDate: true, deliveryDate: "2026-09-08" },
    { id: "billig-NICHT-verfuegbar", netPrice: 5, transitDaysMax: 1, transitDaysMin: 1, availableForDate: false, deliveryDate: "2026-09-07" },
    { id: "mittel-verfuegbar", netPrice: 12, transitDaysMax: 4, transitDaysMin: 3, availableForDate: true, deliveryDate: "2026-09-09" },
  ];
  const badges = assignBadges(tariffs);
  assert.ok(!badges.has(k("billig-NICHT-verfuegbar")),
    "ein nicht verfügbares Angebot darf auch dann kein Badge tragen, wenn es objektiv am günstigsten/schnellsten wäre");
  assert.equal(badges.get(k("mittel-verfuegbar"))?.key, "cheapest", "das günstigste VERFÜGBARE Angebot trägt das Badge");
  assert.equal(badges.get(k("teuer-verfuegbar"))?.key, "fastest", "das schnellste VERFÜGBARE Angebot trägt das Badge");

  // Randfall: ist überhaupt nichts verfügbar, gibt es auch kein Badge.
  const alleGesperrt = assignBadges([
    { id: "a", netPrice: 1, availableForDate: false },
    { id: "b", netPrice: 2, availableForDate: false },
  ]);
  assert.equal(alleGesperrt.size, 0, "ohne ein einziges verfügbares Angebot darf kein Badge vergeben werden");

  // DIESELBE Zusage für den zweiten Sperrgrund: ein Angebot, das nur eine Preisauskunft
  // ist (`bookable: false`), darf ebenso wenig als „Günstigste" ausgezeichnet werden.
  const mitQuoteOnly = assignBadges([
    { offerId: "a".repeat(32), netPrice: 5,  transitDaysMax: 1, transitDaysMin: 1, bookable: false },
    { id: "j1", netPrice: 20, transitDaysMax: 3, transitDaysMin: 2, bookable: true },
    { id: "j2", netPrice: 12, transitDaysMax: 4, transitDaysMin: 3, bookable: true },
  ]);
  assert.ok(!mitQuoteOnly.has("a".repeat(32)), "ein nur-Preisauskunft-Angebot trägt ein Badge");
  assert.equal(mitQuoteOnly.get(k("j2"))?.key, "cheapest");

  // Und zwei Angebote OHNE `id` sind nicht dasselbe Angebot: früher ergab
  // `undefined === undefined` das kombinierte Label unter dem Schlüssel `undefined`.
  const ohneId = assignBadges([
    { offerId: "b".repeat(32), netPrice: 5,  transitDaysMax: 9, transitDaysMin: 9, deliveryDate: "2026-09-18" },
    { offerId: "c".repeat(32), netPrice: 50, transitDaysMax: 1, transitDaysMin: 1, deliveryDate: "2026-09-08" },
  ]);
  assert.equal(ohneId.get("b".repeat(32))?.key, "cheapest");
  assert.equal(ohneId.get("c".repeat(32))?.key, "fastest");

  // E3 (2026-11-20): eine reine Laufzeit belegt keinen Zustelltag — „Schnellste" entsteht erst aus zwei datierten Angeboten.
  const nurLaufzeit = assignBadges([
    { offerId: "d".repeat(32), netPrice: 9, transitDaysMax: 1, transitDaysMin: 1 },
    { offerId: "e".repeat(32), netPrice: 7, transitDaysMax: 4, transitDaysMin: 3 },
  ]);
  assert.deepEqual([...nurLaufzeit.values()].map((b) => b.key), ["cheapest"]);
  assert.equal(nurLaufzeit.get("e".repeat(32))?.key, "cheapest");
});

test("8b — die Angebotskarte zeigt einen verständlichen Grund statt eines Rohwerts", async () => {
  // Der Text steht seit der Multi-Provider-Anzeige in EINER Übersetzungstabelle statt als
  // Literal in der Karte — es gibt jetzt zwei Sperrgründe, und die Karte soll sie nicht
  // einzeln kennen. Die Zusage ist unverändert: verständlicher Satz, nie der Rohwert.
  const { offerBlockedLabel, OFFER_BLOCKED_FALLBACK } = await import("../utils/offerIdentity.mjs");
  assert.equal(offerBlockedLabel({ availableForDate: false }), "Nicht verfügbar für dieses Datum");
  assert.equal(offerBlockedLabel({ bookable: false, unavailableReason: "quote_only" }), "Derzeit nicht direkt buchbar");
  // Ein UNBEKANNTER Grund ergibt den neutralen Satz — niemals den Rohwert.
  assert.equal(offerBlockedLabel({ bookable: false, unavailableReason: "irgendwas_neues" }), OFFER_BLOCKED_FALLBACK);
  assert.ok(!OFFER_BLOCKED_FALLBACK.includes("irgendwas"));
  // Ein nicht gesperrtes Angebot hat keinen Grund.
  assert.equal(offerBlockedLabel({ bookable: true }), null);
  assert.equal(offerBlockedLabel({}), null, "ein fehlendes Feld sperrt nicht");

  assert.ok(!/\{t\.unavailableReason\}/.test(offerCard) && !/\{tariff\.reason\}/.test(offerCard),
    "kein roher Backend-Grund darf direkt gerendert werden");
  // Und die Karte liest den Sperrzustand aus der einen Quelle, nicht mehr selbst. TG22 Residential:
  // die Aktionsfrage beantwortet `offerSelectable` (auswählbar, auch wenn die Lieferadresse aussteht) — seit 2026-10-26
  // über die Auswahlstufe (`offerSelectableFor`, im Preisrechner vor den Sendungsangaben).
  assert.match(offerCard, /offerSelectableFor\(t, selectionStage\)/);
  assert.ok(!/t\.availableForDate === false/.test(offerCard),
    "die Karte leitet den Sperrzustand wieder selbst ab");
});

/* ══════════ 9 — Dropoff-Guardrail unverändert ═════════════════════════════ */

test("9 — die Dropoff-Guardrail-Formulierung ist unverändert erhalten", () => {
  // Wortwahl, die eine verbindliche Buchung am Paketshop suggerieren würde,
  // darf nicht auftauchen; die bestehende, bewusst zurückhaltende Formulierung
  // ("Orientierung", "nicht erforderlich") muss bestehen bleiben.
  assert.match(dropoffModule, /Diese Sendung wird nicht abgeholt/);
  // Die Paketshop-Suche bleibt eingebunden — seit der Integration in die
  // Angebote über denselben kleinen Einstieg wie dort, statt über ein zweites,
  // andersartiges Suchformular an dieser Stelle.
  assert.match(dropoffModule, /ParcelShopFinderTrigger/, "die Paketshop-Suche bleibt eingebunden");
  assert.ok(!/verbindlich(e|er)? Buchung.*Paketshop/i.test(dropoffModule),
    "kein Text darf eine verbindliche Buchung am Paketshop behaupten");
});

/* ══════════ 10/11 — Pickup-/Dropoff-Payload & JUMiNGO-Felder unverändert ══ */

test("10 — der /book-Payload trägt weiterhin dieselben Absender-/Empfänger-/Paketfelder", () => {
  const bookCall = bookingPage.match(/apiFetch\(`\/api\/jumingo\/book`,\s*\{([\s\S]*?)\n\s{6}\}\);/);
  assert.ok(bookCall, "der /book-Aufruf muss unverändert auffindbar sein");
  const body = bookCall[1];
  for (const feld of [
    // TG22 Paket B: labelFormat nur noch über den Angebotshelfer (Formatwahl des Angebots).
    "sender:", "recipient:", "weight:", "referenceNumber:", "...labelFormatBookPayload(tariff, labelFormat),",
    "ceShipmentId:", "tariffId:", "shipperTariffId:", "price_final:",
    "...insurancePayload", "...customsPayload",
  ]) {
    assert.ok(body.includes(feld), `/book-Payload fehlt erwartetes Feld: ${feld}`);
  }
  // TG22 Paket A: die Buchung nennt den CE-Handle, nie die Providerreferenz.
  assert.ok(!/(^|[\s{,])shipmentId:/m.test(body), "/book-Payload trägt wieder die Providerreferenz");
  /* `content` steht seit TG-7 nicht mehr als Literal im Aufruf: es entsteht über
     einen Erbauer, weil ein Angebot mit vorab erhobenen Sendungsangaben es NICHT
     mitschicken darf — dort liest der Server dasselbe Feld als Behauptung über die
     eingefrorene Inhaltsangabe und bricht bei Abweichung ab.

     Die Zusicherung ist unverändert und wird jetzt am ERGEBNIS gemessen statt an der
     Schreibweise: für den bestehenden Weg trägt der Payload das Feld wie bisher. */
  assert.ok(body.includes("...bookingContentPayload(form.content, noetigeAdressangaben)"),
    "/book-Payload baut die Inhaltsangabe nicht mehr über den Erbauer");
  assert.deepEqual(bookingContentPayload("Bücher", []), { content: "Bücher" },
    "der bestehende Weg sendet die Inhaltsangabe nicht mehr");
  // insuranceSelection/customsData werden separat aufgebaut und hier eingemischt
  // (...insurancePayload/...customsPayload) — die Schlüssel selbst müssen im
  // Aufbau der beiden Payload-Objekte weiterhin vorkommen.
  assert.match(bookingPage, /insuranceSelection:\s*\{/);
  assert.match(bookingPage, /customsData:\s*\{/);
});

test("11 — JUMiNGO-Endpunkte sind unverändert", () => {
  assert.match(bookingPage, /apiFetch\(`\/api\/jumingo\/book`/);
  // Seit 2026-12-29 mit der Kennung für Übergabetage (`ownPickupContract=2`, ownPickupOffer.mjs); der Pfad ist derselbe.
  assert.match(calculatorPage, /apiFetch\(withOwnPickupContract\(`\/api\/jumingo\/calculate-price`\)/);
  assert.match(newShipmentPage, /apiFetch\(withOwnPickupContract\(`\/api\/jumingo\/calculate-price`\)/);
  const client = read("../api/client.js");
  assert.match(client, /`\/api\/jumingo\/draft\/pickup-window/);
  // TG-F8: die Neubepreisung läuft über den providerneutralen Endpunkt; der Server leitet
  // Stufentarife intern an den bisherigen Handler weiter.
  assert.match(client, /`\/api\/insurance\/reprice`/);
  assert.match(client, /`\/api\/jumingo\/access-points-search`/);
});

/* ══════════ 12/13 — Konfliktdialoge funktional unverändert ═══════════════ */

test("12 — der Preisänderungsdialog (PRICE_CHANGED) ist funktional unverändert", () => {
  assert.match(bookingPage, /d\?\.code === "PRICE_CHANGED"/);
  assert.match(bookingPage, /const continueWithNewPrice = /);
  assert.match(bookingPage, /const handlePriceChangeRecalculate = /);
  assert.match(bookingPage, /confirmedFinalPriceRef\.current = np;/);
  // Migriert: Fokusfalle über den gemeinsamen Hook, aber dieselbe Konflikterkennung. Seit dem TG22
  // Golden Offer Contract schließt der Dialog nur die ANZEIGE — die Preisänderung bleibt offen, bis
  // übernommen oder neu berechnet wurde (utils/tg22GoldenOfferContract.test.mjs, §B).
  assert.match(bookingPage, /useDialog\(\{\s*open: priceChangeDialogOpen,\s*onClose: \(\) => \{ setDismissedPriceChange\(priceChange\); setPriceAcceptError\(""\); \},/);
});

test("13 — der Abholfensterkonflikt (PICKUP_WINDOW_CHANGED) ist funktional unverändert", () => {
  assert.match(bookingPage, /d\?\.code === "PICKUP_WINDOW_CHANGED"/);
  assert.match(bookingPage, /const acceptNewPickupWindow = /);
  assert.match(bookingPage, /const handlePickupWindowRecalculate = /);
  // Seit 2026-12-23: der alte Wunsch wird verworfen, gespeichert UND das Angebot trägt die neuen Grenzen.
  const annehmen = bookingPage.slice(bookingPage.indexOf("const acceptNewPickupWindow = "));
  const [verwerfen, speichern, grenzen] = ["waehlePickupWindow(null);", "await pickupSaver.sofort()", "uebernimmGebundenesAngebot({"].map((x) => annehmen.indexOf(x));
  assert.ok(verwerfen > 0 && verwerfen < speichern && speichern < grenzen, [verwerfen, speichern, grenzen].join());
  assert.ok(!annehmen.slice(0, annehmen.indexOf("/* ── Sichtbares")).includes("doBook("), "nach dem Dialog wird nie von selbst gebucht");
});

/* ══════════ 14 — Buchungserfolg zeigt dieselben Geschäftsnummern ═════════ */

test("14 — der Erfolgsscreen zeigt Auftragsbestätigungs- und Rechnungsnummer über CopyableNumber", () => {
  // Nummernumstellung: sichtbare Vorgangsnummer ist CE-AB…, nicht mehr CE-BS….
  // Gelesen über den zentralen Helper (businessNumbers.mjs), der die verschachtelte
  // /book-Form (orderConfirmation.number) versteht — nicht mehr über einen direkten,
  // an eine einzelne Form gebundenen Feldzugriff.
  assert.match(bookingPage, /orderConfirmationNumberOf\(booking\)/);
  assert.match(bookingPage, /booking\.invoiceNumber/);
  assert.match(bookingPage, /<CopyableNumber/);
  assert.match(bookingPage, /NUMBER_LABELS\.orderConfirmation/);
  // Auftrag 2 / P2: das Label der zweiten Nummer folgt der Belegart (Rechnungsnummer / Testbelegnummer / Belegnummer).
  assert.match(bookingPage, /wording\.numberLabel/);
  assert.ok(!/booking\.businessOrderNumber/.test(bookingPage),
    "die interne Bestellnummer steht wieder auf dem Erfolgsbildschirm");
});

/* ══════════ 15 — kein Routing-, API- oder Backendvertrag geändert ════════ */

test("15 — Routen und API-Helfer sind unverändert", () => {
  assert.match(appJsx, /path="\/booking"/);
  assert.match(appJsx, /path="\/calculator"/);
  assert.match(appJsx, /path="\/dashboard"/);
  // api/client.js-Helfer unangetastet.
  const client = read("../api/client.js");
  assert.match(client, /export const API = import\.meta\.env\.VITE_API_URL;/);
  assert.match(client, /export const token = \(\)/);
});

/* ══════════ 17 — Tastaturbedienung der Auswahlkarten ══════════════════════ */

test("17 — Auswahlkarten bleiben echte <input type=\"radio\">, keine unechten Div-Radios", () => {
  const insuranceModule = read("../components/booking/InsuranceModule.jsx");
  const additionalOptions = read("../components/booking/AdditionalOptionsModule.jsx");
  for (const [datei, quelle] of [["InsuranceModule.jsx", insuranceModule], ["AdditionalOptionsModule.jsx", additionalOptions]]) {
    assert.match(quelle, /<input\s+type="radio"/, `${datei} muss ein echtes Radio-Input verwenden`);
  }
  // Keine der Auswahlkarten-Klassen darf stattdessen per bloßem onClick auf
  // einem <div> "ausgewählt" simulieren.
  assert.ok(!/<div[^>]*className="ins-card[^"]*"[^>]*onClick/.test(insuranceModule),
    "die Versicherungskarte darf keine Div-Click-Auswahl ohne echtes Input sein");
});

/* ══════════ 18 — bestehende Paket-A-Governance bleibt eingebunden ════════ */

test("18 — die Paket-A-Governance-Dateien laufen weiterhin mit", () => {
  // Seit der Umstellung auf Auffindung ist „steht im Skript" kein taugliches
  // Maß mehr: `npm test` nennt keine Datei mehr einzeln, sondern durchsucht
  // src/ rekursiv. Geprüft wird deshalb die Konjunktion aus „das Skript sucht
  // wirklich" und „die Datei liegt im durchsuchten Bereich" — beides zusammen
  // heißt: sie läuft.
  for (const datei of [
    "src/styles/designTokens.test.mjs", "src/styles/interfacePrimitives.test.mjs",
    "src/styles/typography.test.mjs", "src/styles/interfacePatterns.test.mjs",
    "src/components/layout/appShellChrome.test.mjs",
  ]) {
    assert.ok(pruefeImTestlauf(datei), `${datei} muss weiterhin mitlaufen`);
  }
  assert.ok(pruefeImTestlauf("src/styles/shippingProcess.test.mjs"),
    "diese Datei muss selbst mitlaufen");
});

/* ══════════ 19 — Sticky-Verhalten der Buchungszusammenfassung ═════════════
   Fehlerbild: `.booking-livesum` war ab 861 px SELBST `position: sticky`. Da
   die klebende Fläche damit die KARTE war und kein deckender Träger, lief der
   Inhalt sichtbar durch ihre abgerundeten Ecken und durch den transparenten
   20-px-Außenabstand darunter (gemessen mit elementFromPoint: dort stand der
   Kartenkopf von „Ausgewähltes Angebot"). Zusätzlich belegte die 87 px hohe
   Karte diesen Platz dauerhaft im Sichtfeld.

   Die klebende Rolle trägt jetzt eine eigene, schmale Leiste mit drei Ebenen:
   Layer (klebt, ohne eigene Höhe) · Fill (deckt ab) · Summary (Kartenmaterial). */

test("19 — die große Zusammenfassung klebt nicht mehr", () => {
  const block = calculatorCss;
  const regel = block.match(/\.booking-livesum \{[^}]*\}/);
  assert.ok(regel, ".booking-livesum nicht gefunden");
  assert.ok(!/position:\s*sticky/.test(regel[0]), "die große Zusammenfassung ist wieder sticky");
  // Auch keine Sonderregel in einer Media Query darf sie erneut ankleben.
  for (const m of block.matchAll(/\.booking-livesum\s*\{([^}]*)\}/g)) {
    assert.ok(!/position:\s*(sticky|fixed)/.test(m[1]),
      "eine Regel klebt .booking-livesum erneut an");
  }
});

test("20 — die kompakte Leiste hat Layer, deckenden Träger und Karte", () => {
  const block = calculatorCss;
  const layer = block.match(/\.booking-sticky-layer \{([^}]*)\}/);
  assert.ok(layer, ".booking-sticky-layer fehlt");
  assert.match(layer[1], /position:\s*sticky/, "der Layer klebt nicht");
  // Ohne eigene Höhe: sonst verlöre die Seite dauerhaft vertikalen Platz UND
  // das Ein-/Ausblenden erzeugte einen Layoutsprung.
  assert.match(layer[1], /height:\s*0/, "der Layer belegt Platz im Fluss");
  assert.match(layer[1], /z-index:\s*var\(--ce-z-raised\)/, "der Layer nutzt keinen Ebenen-Token");

  // Der deckende Träger ist der Grund, warum nichts mehr durchscheint.
  const fill = block.match(/\.booking-sticky-fill \{([^}]*)\}/);
  assert.ok(fill, ".booking-sticky-fill fehlt");
  assert.match(fill[1], /background:\s*var\(--ce-app-bg-mid\)/, "der Träger ist nicht deckend eingefärbt");
  assert.match(fill[1], /padding:/, "der Träger rahmt die Karte nicht");

  const bar = block.match(/\.booking-sticky-summary \{([^}]*)\}/);
  assert.ok(bar, ".booking-sticky-summary fehlt");
  assert.match(bar[1], /background:\s*var\(--ce-color-surface\)/, "die Leiste nutzt kein Kartenmaterial");
  assert.match(bar[1], /border-radius:\s*var\(--ce-radius-/, "Radius nicht aus der Skala");
  assert.match(bar[1], /box-shadow:\s*var\(--ce-elevation-/, "Tiefe nicht aus der Skala");
  // Informationsleiste, keine zweite große Karte.
  assert.match(bar[1], /min-height:\s*58px/, "die Leiste hält die kompakte Höhe nicht");
});

test("21 — die Leiste fängt Klicks nur im eingeblendeten Zustand ab", () => {
  const block = calculatorCss;
  const layer = block.match(/\.booking-sticky-layer \{([^}]*)\}/)[1];
  const stuck = block.match(/\.booking-sticky-layer\.is-stuck \{([^}]*)\}/);
  assert.ok(stuck, "der eingeblendete Zustand fehlt");
  // Verborgen: der Inhalt darunter muss bedienbar bleiben.
  assert.match(layer, /pointer-events:\s*none/, "die verborgene Leiste fängt Klicks ab");
  // Eingeblendet: sie verdeckt Inhalt und muss ihn deshalb auch abschirmen —
  // sonst ließe sich ein unsichtbares Bedienelement blind anklicken.
  assert.match(stuck[1], /pointer-events:\s*auto/, "die sichtbare Leiste lässt Klicks durch");
  assert.match(stuck[1], /opacity:\s*1/, "der eingeblendete Zustand ist nicht sichtbar");
});

test("22 — Sichtbarkeit über IntersectionObserver, nicht über Scrollpositionen", () => {
  const quelle = read("../components/booking/BookingStickySummary.jsx");
  assert.match(quelle, /new IntersectionObserver/, "es wird kein IntersectionObserver verwendet");
  assert.ok(!/addEventListener\(\s*["']scroll["']/.test(quelle), "es hängt ein Scroll-Handler daran");
  assert.ok(!/window\.scrollY|pageYOffset/.test(quelle), "es wird eine Scrollposition ausgewertet");
  // Der Klebeabstand wird am echten Layout gemessen (mobile Topbar), nicht als
  // Pixelgrenze in den Code geschrieben.
  assert.match(quelle, /\.mobile-topbar/, "der Klebeabstand wird nicht am Layout gemessen");
  assert.match(quelle, /--booking-sticky-top/, "der gemessene Abstand wird nicht ans CSS zurückgegeben");
  assert.match(quelle, /addEventListener\("resize"/, "der Abstand wird beim Größenwechsel nicht neu bestimmt");
  // Reine Darstellung: kein Zustand, keine Buchungs- oder Preislogik.
  assert.ok(!/fetch\(|apiFetch|useState\(\s*\{/.test(quelle), "die Leiste enthält Logik statt reiner Darstellung");
});

test("23 — beide Zusammenfassungen leiten aus derselben Quelle ab", () => {
  const modul = read("../utils/bookingSummaryView.mjs");
  for (const fn of ["handoverInfo", "deliveryInfo", "priceInfo"]) {
    assert.match(modul, new RegExp(`export function ${fn}\\(`), `${fn} fehlt im gemeinsamen Modul`);
  }
  // Keine zweite Preisberechnung: das Modul wählt nur aus vorhandenen Feldern.
  assert.ok(!/[*/+-]\s*(vat|tax|0\.19|1\.19)/i.test(modul), "im Modul wird ein Preis gerechnet");
  assert.match(modul, /hasConfirmedPrice/, "die Preisregel stammt nicht aus dem View-Model");

  const kompakt = read("../components/booking/BookingStickySummary.jsx");
  assert.match(kompakt, /from "\.\.\/\.\.\/utils\/bookingSummaryView\.mjs"/,
    "die kompakte Leiste nutzt das gemeinsame Modul nicht");
  // Sie darf Preise nur formatieren, nie bilden.
  assert.ok(!/netPrice|vatAmount|grossPrice|\*\s*1\.19/.test(kompakt),
    "die kompakte Leiste greift auf Rohpreisfelder zu statt auf das View-Model");
});
