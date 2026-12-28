import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { OfferCard } from "./OfferCard";
import { assignBadges } from "../../utils/offerBadges";
import { useOfferRefresh } from "../../hooks/useOfferRefresh";
import { OFFER_REFRESH_TEXT } from "../../utils/offerRefresh.mjs";
import { offerKey, sameOffer, OFFERS_MIXED_PACKAGES_NOTE, OFFERS_MIXED_PACKAGES_EMPTY_HINT } from "../../utils/offerIdentity.mjs";
import { money } from "../../utils/formatters";
import { DateCalendar } from "../common/DateCalendar";
import { fmtDE } from "../../utils/date";
import {
  activeResultFilterCount, deliveryChipLabel, deliveryDeadlineGroups, DEADLINE_GROUP_TEXT, lateGroupToggleLabel,
  emptyFilterHint as buildEmptyFilterHint, offersCountLabel,
} from "../../utils/offersFilterView.mjs";
import DeliveryTimeSelect from "./DeliveryTimeSelect.jsx";
import { VatModeToggle } from "./VatModeToggle.jsx";
import { useAnsprechKarteKompakt } from "../layout/AccountManagerCard";

const SORT_OPTIONS = [
  { id: "recommended", label: "Empfehlung" },
  { id: "cheapest",    label: "Günstigste" },
  { id: "fastest",     label: "Schnellste" },
  { id: "priciest",    label: "Teuerste"   },
];

// Ruhige Textzeile unter den Ergebnissen (Redesign 2026-10: ohne Symbole). Go-Live (Paket E):
// nur Aussagen mit Systembeleg — keine Konformitäts-, Nachhaltigkeits- oder Rund-um-die-Uhr-Behauptung.
const TRUST_ITEMS = [
  { title: "Sicher & zuverlässig",  desc: "SSL-verschlüsselte Übertragung" },
  { title: "Abholung oder Abgabe",   desc: "Je nach Tarif mit Abholung oder Abgabe im Paketshop" },
  { title: "Zeitsparnis",            desc: "Vergleich in Sekunden, nicht Stunden" },
  { title: "Persönlicher Support",   desc: "Per E-Mail und Telefon" },
];

// Die Reihenfolge der Fristgruppen (TG-L2): bestätigt, voraussichtlich, nicht bestätigt — „Zu spät" folgt eingeklappt.
const FRISTGRUPPEN = Object.freeze(["confirmed", "projected", "unconfirmed"]);

export function OffersList({
  sorted, filtered, tariffs, loading, hasResults,
  // TG-L2: die zu späten Angebote (sortiert wie `sorted`) — die eingeklappte Gruppe „Zu spät". Ohne Frist leer.
  lateOffers = [],
  // Auftrag 2 / P5: der Hinweis des Servers, dass die Liste unvollständig sein kann (utils/sourceCoverageView.mjs).
  // Ein fertiger Text oder null — die Liste urteilt nicht selbst über die Quellenlage.
  coverageNotice = null,
  selected, onSelect, onBook,
  sortMode, onSortChange,
  onRecalculate,
  maxPrice, onMaxPriceChange,
  latestDeliveryDate, onLatestDeliveryChange, shippingDate,
  latestDeliveryTime, onLatestDeliveryTimeChange, deliveryTimeOptions,
  onClearFilters,
  vatMode, onVatToggle,
  senderPrefill,
  // Gesamtauftrag B: Bestätigungen der Firmenpflicht je Angebot (offerKey → true), die Karte mit fehlender
  // Bestätigung (offerKey) und der stabile Rückruf. Ohne Rückruf (Versandkostenrechner) zeigt die Karte nur den Hinweis.
  businessConfirmations = null, businessConfirmError = null, onBusinessConfirm,
  // Zwei Übergabewege (2026-12-28): die gewählte Übergabe je Angebot (offerKey → Wahl) und der stabile Rückruf. Die Wahl
  // ändert weder Reihenfolge noch Filter, Auszeichnung oder Trefferzahl.
  handoverChoices = null, onHandoverChoice,
  // Individuelle Mehrpaketsendungen (Canonical v2.79): gerechnet wurde mit unterschiedlichen Paketen —
  // ein Satz über der Liste, ein Zusatz im Leerzustand.
  mixedPackages = false,
  // 2026-10-26: die Auswahlstufe der Karten (utils/offerIdentity.mjs, OFFER_SELECTION_STAGE); ohne Angabe die strenge.
  selectionStage,
  // Masteranalyse Angebotskarten 2026-11-20 (§5.3): Serverzeit der Antwort (`quotedAt`, ISO) und ihr Eingang im Browser
  // (ms). Daraus gilt die Uhr der Liste; ohne Angaben gilt nur die eigene Frist jedes Angebots (`refreshRequiredAt`).
  quotedAt = null, receivedAtMs = null,
}) {
  // FE-8 (Masteranalyse Angebotskarten 2026-11-20): die offene Kundenservice-Karte überdeckte bei 1440 × 1000 Preis und
  // Aktion der vierten Karte. Solange Angebote stehen (die Liste hängt nur mit Ergebnissen oder beim Laden), fordert die
  // Liste wie die Erfolgsseite die kleine Form an; ein Klick öffnet die Karte weiterhin. Beim Verlassen gilt wieder die
  // Regel des Fensters.
  useAnsprechKarteKompakt();
  // Aktives Filter-Dropdown: "price" | "delivery" | null. Es ist immer höchstens
  // eines offen; das Öffnen des einen schließt das andere. Ersetzt den früheren
  // kombinierten Inline-Panel-Toggle durch rechts angedockte JUMiNGO-Dropdowns.
  const [openFilter, setOpenFilter] = useState(null);
  const filterZoneRef = useRef(null);
  // Die drei Gruppenbeschriftungen der Werkzeugleiste sind die zugänglichen
  // Namen ihrer Gruppen (`aria-labelledby`). Feste ids wären ein latenter
  // Doppelbefund, sobald zwei Angebotslisten in EINEM Dokument stünden —
  // dasselbe Muster wie in `DeliveryTimeSelect`.
  const leisteId = useId();
  const sortLabelId = `offers-sort-label${leisteId}`;
  const vatLabelId = `offers-vat-label${leisteId}`;
  const filterLabelId = `offers-filter-label${leisteId}`;
  const gruppenId = `offers-group${leisteId}`;

  // ── Fristgruppen (TG-L2) ────────────────────────────────────────────────────
  // Ohne Lieferzeitfilter `null` — die Liste bleibt ungegliedert wie bisher. Mit Filter steht jede sichtbare
  // Karte in genau einer Gruppe; die Reihenfolge darin ist die gewählte Sortierung. Die Regel steht in
  // utils/offersFilterView.mjs, hier wird nur gegliedert.
  const gruppen = useMemo(
    () => deliveryDeadlineGroups(sorted, { latestDeliveryDate, latestDeliveryTime }),
    [sorted, latestDeliveryDate, latestDeliveryTime]);
  // Auszeichnungen („Günstigste", „Schnellste") nur unter den Angeboten, die die Frist einhalten — bestätigt oder
  // voraussichtlich. Eine nicht bestätigte oder zu späte Karte trägt keine.
  const auszeichnungsBasis = useMemo(
    () => (gruppen ? [...gruppen.confirmed, ...gruppen.projected] : sorted),
    [gruppen, sorted]);
  // §5.3: EIN Zeitgeber für die ganze Liste (hooks/useOfferRefresh.js). Eine abgelaufene Karte trägt keine Auszeichnung,
  // ist nicht auswählbar und bietet „Angebote aktualisieren" — Filter, Sortierung und Gruppen bleiben, wie sie sind.
  const aktualitaet = useOfferRefresh(tariffs, { quotedAt, receivedAtMs });
  const istAbgelaufen = aktualitaet.isExpired;
  const badges = useMemo(() => assignBadges(auszeichnungsBasis, { isExpired: istAbgelaufen }),
    [auszeichnungsBasis, istAbgelaufen]);
  // Ein gewähltes Angebot, dessen Aussage abgelaufen ist, bleibt nicht gewählt — gebucht wird nur nach neuer Abfrage.
  useEffect(() => {
    if (selected && istAbgelaufen(selected) && typeof onSelect === "function") onSelect(null);
  }, [selected, istAbgelaufen, onSelect]);

  // „Zu spät" ist standardmäßig eingeklappt — und klappt mit jeder neuen Frist wieder ein.
  const [spaetOffen, setSpaetOffen] = useState(false);
  useEffect(() => { setSpaetOffen(false); }, [latestDeliveryDate, latestDeliveryTime]);
  const spaetListe = Array.isArray(lateOffers) ? lateOffers : [];

  // Slider-Obergrenze aus der ungefilterten Tarifliste ableiten, damit der
  // aktive Preisfilter den eigenen Maximalwert nicht selbst verkleinert.
  const priceSliderMax = useMemo(() => {
    const values = tariffs
      .map(t => t.netPrice)
      .filter(v => typeof v === "number" && Number.isFinite(v));
    if (values.length === 0) return null;
    const rawMax = Math.max(...values);
    if (rawMax <= 100) return Math.ceil(rawMax / 10) * 10;
    if (rawMax <= 500) return Math.ceil(rawMax / 25) * 25;
    return Math.ceil(rawMax / 50) * 50;
  }, [tariffs]);
  const hasPriceRange = priceSliderMax != null && priceSliderMax > 0;
  const priceSliderValue = maxPrice
    ? Math.min(Number(maxPrice), hasPriceRange ? priceSliderMax : 0)
    : (hasPriceRange ? priceSliderMax : 0);
  const handlePriceSlider = (e) => {
    const val = Number(e.target.value);
    if (!hasPriceRange || val >= priceSliderMax) onMaxPriceChange("");
    else onMaxPriceChange(String(val));
  };

  // ── Aktive ERGEBNISFILTER ───────────────────────────────────────────────────
  // Zählung und Leerzustandstext kommen aus utils/offersFilterView.mjs — dort
  // steht die Begründung samt Messwerten. Kurz: hier zählte bis zu diesem
  // Paket ausschließlich `maxPrice`, während `latestDeliveryDate` in beiden
  // Seiten wirksam mitfilterte. Ergebnis war eine Überschrift, die 41 Angebote
  // meldete, während 21 Karten standen — ohne Chip und ohne Zurücksetzen.
  const activeFilterCount = activeResultFilterCount({ maxPrice, latestDeliveryDate });
  const hasFilter  = activeFilterCount > 0;
  const emptyFilterHint = buildEmptyFilterHint({ maxPrice, latestDeliveryDate, latestDeliveryTime });

  const showCards  = !loading && sorted.length > 0;
  const showSortBar = hasResults && !loading && tariffs.length > 0;
  const showTrust  = hasResults && !loading && tariffs.length > 0;
  // Unter einer Frist hält kein sichtbares Angebot sie ein (weder bestätigt noch voraussichtlich).
  const keinePassende = !!gruppen && gruppen.confirmed.length + gruppen.projected.length === 0;

  // Eine Angebotskarte — dieselbe in jeder Gruppe und ohne Gruppen.
  const karte = (t, idx) => (
    <OfferCard
      /* Identität aus EINER Quelle (utils/offerIdentity.mjs). Ein Angebot ohne
         `id` erzeugte hier sonst dreimal `undefined` — und `undefined === undefined`
         ist `true`: jede solche Karte hätte sich als ausgewählt dargestellt und
         sich mit allen anderen ein Badge geteilt. Der Index als Rückfallschlüssel
         ist ausdrücklich zulässig, aber nur, wenn es gar keine Identität gibt. */
      key={offerKey(t) ?? `idx:${idx}`}
      tariff={t}
      badge={badges.get(offerKey(t)) || null}
      isTop={idx === 0}
      selected={sameOffer(selected, t)}
      onSelect={onSelect}
      onBook={onBook}
      vatMode={vatMode}
      senderPrefill={senderPrefill}
      /* TG-L2: der Tag, ab dem eine Abgabe möglich ist — der Startknoten einer Abgabe nennt ihn. */
      abgabeTag={shippingDate || null}
      /* Gesamtauftrag B: je Karte nur Wahrheitswerte — eine Bestätigung rendert genau diese Karte neu. */
      businessConfirmed={!!(businessConfirmations && offerKey(t) && businessConfirmations[offerKey(t)])}
      businessConfirmError={!!(businessConfirmError && businessConfirmError === offerKey(t))}
      onBusinessConfirm={onBusinessConfirm}
      handoverChoice={(handoverChoices && offerKey(t) && handoverChoices[offerKey(t)]) || null}
      onHandoverChoice={onHandoverChoice}
      selectionStage={selectionStage}
      expired={istAbgelaufen(t)}
      heuteTag={aktualitaet.todayISO}
      onRefresh={onRecalculate}
    />
  );

  // Eine Fristgruppe: Kopf mit Zahl, ein Satz, die Karten. Benannt über ihren sichtbaren Kopf.
  const gruppenAbschnitt = (schluessel, liste, id) => {
    const text = DEADLINE_GROUP_TEXT[schluessel];
    const titelId = `${gruppenId}-${schluessel}-titel`;
    return (
      <section key={schluessel} id={id} className={`offers-group offers-group--${schluessel}`}
               aria-labelledby={titelId} data-offers-group={schluessel}>
        <div className="offers-group-head">
          <h3 className="offers-group-title" id={titelId}>
            <span className="offers-group-name">{text.title}</span>
            <span className="offers-group-count">{offersCountLabel(liste.length)}</span>
          </h3>
          <p className="offers-group-sub">{text.sub}</p>
        </div>
        {liste.map((t, idx) => karte(t, idx))}
      </section>
    );
  };

  // Offenes Dropdown bei Klick außerhalb der Filterzone bzw. per Escape schließen.
  //
  // „Innerhalb" heißt im REACT-Baum, nicht nur im DOM: die Uhrzeitliste (DeliveryTimeSelect) hängt als Portal an
  // document.body und ist kein DOM-Nachfahre der Zone. Ein Druck auf ihren Scrollbalken oder Innenabstand trifft
  // keine Option — `contains` sah ihn als Außenklick und schloss das ganze Dropdown, die Uhrzeit blieb ungesetzt
  // (Fehleranalyse 2026-10-23, H7). React stellt das mousedown am Portalcontainer zu, VOR diesem Dokument-Listener,
  // und lässt es im React-Baum durch die Zone laufen: die Zone merkt sich genau dieses Ereignis (onMouseDown unten).
  // Verglichen wird das Ereignisobjekt selbst — ein früherer Druck in die Zone verschluckt keinen späteren Außenklick.
  const zonenDruckRef = useRef(null);
  useEffect(() => {
    if (!openFilter) return;
    const onDown = (e) => {
      if (e === zonenDruckRef.current) return;
      if (filterZoneRef.current && !filterZoneRef.current.contains(e.target)) setOpenFilter(null);
    };
    const onEsc = (e) => { if (e.key === "Escape") setOpenFilter(null); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onEsc);
    };
  }, [openFilter]);

  // Wird die Leiste ausgeblendet (Laden/Neuberechnung), offenes Dropdown
  // schließen, damit es nach dem Remount nicht ungewollt sichtbar bleibt.
  useEffect(() => {
    if (!showSortBar) setOpenFilter(null);
  }, [showSortBar]);

  return (
    <div className="offers-section">
      {/* ── Result Header ── */}
      <div className="offers-result-header">
        <div>
          {/* Nur die Zahl der SICHTBAREN Angebote — die Begründung steht bei
              offersCountLabel(). Der Filterzustand wird nicht doppelt erklärt:
              dafür stehen der Chip („Lieferung bis …") und „Zurücksetzen"
              unmittelbar darunter in derselben Leiste.
              Fokusziel nach einem erfolgreichen Vergleich (focusOffersResult in
              utils/revealOffers.mjs) — per Skript fokussierbar, nicht per Tab. */}
          <div className="offers-result-count" tabIndex={-1} data-offers-result>
            {loading
              ? "Preise werden geladen…"
              : hasResults
                ? offersCountLabel(filtered.length)
                : "Versandangebote"
            }
          </div>
          {hasResults && !loading && (
            <div className="offers-result-sub">Wählen Sie Ihr bevorzugtes Angebot</div>
          )}
        </div>
      </div>

      {/* ── Sortier- + Filterzone (JUMiNGO-artige Filter-Chips mit rechts
             angedockten Dropdowns). Die Zone umschließt Leiste UND Dropdowns,
             damit die Dropdowns nicht vom horizontal scrollenden Bar-Container
             (Mobile) abgeschnitten werden. ── */}
      {showSortBar && (
        <div className="offers-filter-zone" ref={filterZoneRef}
             onMouseDown={(e) => { zonenDruckRef.current = e.nativeEvent; }}>
          {/* ── Toolbar in vier gewichteten Gruppen ──────────────────────────────
                 Bis hierher lagen Sortierung, Filter, Zurücksetzen und die
                 MwSt.-Umschaltung als EINE flache Reihe gleich aussehender
                 `.offers-sort-btn` nebeneinander, getrennt nur durch zwei
                 Striche. Vier fachlich verschiedene Dinge sahen damit gleich
                 wichtig aus, und die MwSt.-Umschaltung — eine reine
                 Darstellungsfrage — stand optisch auf einer Stufe mit der
                 Sortierung.

                 Jetzt trägt jede Gruppe ihre eigene Beschriftung und ihr
                 eigenes Gewicht:
                   Sortierung   primär    gefüllter Aktivzustand
                   MwSt.        sekundär  getönter Aktivzustand
                   Filter       kontextuell  Chips (unverändert)
                   Zurücksetzen Utility   Textaktion

                 Klassennamen und Handler der einzelnen Bedienelemente sind
                 unverändert — `.offers-sort-btn`, `.offers-filter-chip`,
                 `.offers-filter-reset-btn` und `.offers-vat-toggle` bleiben
                 bestehen, ebenso jeder `onClick`. Keine Funktion ist entfallen:
                 vier Sortierungen, beide MwSt.-Stellungen, beide Filter und das
                 Zurücksetzen stehen vollständig.

                 An der Zugänglichkeit hat sich genau zweierlei geändert, beides
                 zum Besseren: die MwSt.-Schalter tragen jetzt `aria-pressed`
                 (die Sortierung hatte es bereits), und die drei Gruppen werden
                 über ihre SICHTBARE Beschriftung benannt statt über ein
                 unsichtbares `aria-label` („Preisdarstellung") — der hörbare und
                 der gelesene Name sind damit derselbe. ── */}
          <div className="offers-toolbar">
            <div className="offers-toolbar-row">
              {/* ── Gruppe A · Sortierung (primäre Steuerung) ── */}
              <div className="offers-toolgroup">
                <span className="offers-toolgroup-label" id={sortLabelId}>Sortierung</span>
                <div className="offers-segment offers-segment--primary ce-segment" role="group" aria-labelledby={sortLabelId}>
                  {SORT_OPTIONS.map(o => (
                    <button
                      key={o.id}
                      className={`offers-sort-btn offers-segment-item ce-segment-option${sortMode === o.id ? " active" : ""}`}
                      onClick={() => onSortChange(o.id)}
                      type="button"
                      /* Die aktive Sortierung war bislang nur an der Fläche erkennbar.
                         aria-pressed macht sie für Screenreader hörbar — die Gruppe
                         ist ein Umschalter, keine sortierbare Tabellenspalte
                         (aria-sort gehört an <th> und wäre hier falsch). */
                      aria-pressed={sortMode === o.id}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* ── Gruppe B · MwSt. (sekundäre Darstellungsumschaltung) ──
                     Bewusst schwächer gewichtet als die Sortierung: sie ändert
                     nicht, WELCHE Angebote erscheinen, sondern nur, wie ihr
                     Preis geschrieben wird. `.offers-vat-toggle` bleibt als
                     Gruppenklasse erhalten. */}
              <div className="offers-toolgroup">
                {/* „Preisanzeige", nicht „MwSt.": die beiden Segmente heißen bereits
                    „exkl. MwSt." / „inkl. MwSt." — eine dritte Nennung desselben
                    Worts in derselben Zeile benennt die Gruppe nicht, sie
                    wiederholt sie nur. Die Segmentbeschriftungen bleiben
                    absichtlich WÖRTLICH wie auf den Angebotskarten
                    (`OfferCard.jsx`): der Schalter sagt damit exakt, was danach
                    an der Karte steht. */}
                <span className="offers-toolgroup-label" id={vatLabelId}>Preisanzeige</span>
                {/* Dieselbe Komponente wie auf der Buchungsseite: eine Wahl, eine Darstellung. */}
                <VatModeToggle vatMode={vatMode} onChange={onVatToggle} labelledBy={vatLabelId} />
              </div>
            </div>

            <div className="offers-toolbar-row offers-toolbar-row--filter">
              {/* ── Gruppe C · Filter (kontextuelle Eingrenzung) ──
                     Reihenfolge wie in der Gestaltungsreferenz: erst das
                     Lieferdatum, dann der Preis. Beide Chips sind unverändert —
                     dieselben Klassen, dieselben Handler, derselbe
                     `openFilter`-Zustand (höchstens einer offen). */}
              <div className="offers-toolgroup">
                <span className="offers-toolgroup-label" id={filterLabelId}>Filter</span>
                <div className="offers-chipset" role="group" aria-labelledby={filterLabelId}>
                  {/* Filterpunkt „Lieferung" → rechts angedocktes Dropdown. Bewusst
                      DASSELBE Chip-/Dropdown-Muster wie der Preisfilter — kein
                      zweites Overlay- oder Dialogmuster daneben. Die Bedienung
                      im Formular („Späteste Lieferzeit") bleibt unverändert
                      bestehen; beide schreiben denselben Wert. */}
                  <button
                    className={`offers-sort-btn offers-filter-chip${latestDeliveryDate ? " has-filter" : ""}${openFilter === "delivery" ? " open" : ""}`}
                    onClick={() => setOpenFilter(o => (o === "delivery" ? null : "delivery"))}
                    type="button"
                    aria-haspopup="true"
                    aria-expanded={openFilter === "delivery"}
                  >
                    {deliveryChipLabel(latestDeliveryDate, latestDeliveryTime)}
                    {/* Klappmarke rein per CSS — kein Icon (Redesign 2026-10). */}
                    <span className="offers-filter-chip-caret" aria-hidden="true" />
                  </button>

                  {/* Filterpunkt „Preis" → rechts angedocktes Dropdown */}
                  <button
                    className={`offers-sort-btn offers-filter-chip${maxPrice ? " has-filter" : ""}${openFilter === "price" ? " open" : ""}`}
                    onClick={() => setOpenFilter(o => (o === "price" ? null : "price"))}
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={openFilter === "price"}
                  >
                    {maxPrice ? `Preis · bis ${money(Number(maxPrice))}` : "Preis"}
                    <span className="offers-filter-chip-caret" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* ── Gruppe D · Zurücksetzen (Utility) ──
                     Erscheint unverändert nur bei aktivem Filter und trägt
                     dieselbe Klasse wie zuvor. Neu ist nur die ruhigere,
                     rahmenlose Darstellung: eine Aufräumaktion soll auffindbar
                     sein, aber nicht so laut wie die Steuerung selbst. */}
              {hasFilter && (
                <button className="offers-filter-reset-btn" onClick={onClearFilters} type="button">
                  Zurücksetzen
                </button>
              )}
            </div>
          </div>

          {/* ── Preis-Dropdown: filtert live nach netPrice über den bestehenden
                 max_price-Mechanismus (kein API-Request). Am Maximum kein Filter. ── */}
          {openFilter === "price" && (
            <div className="offers-filter-dropdown offers-price-dropdown" role="dialog" aria-label="Preisfilter">
              <div className="offers-filter-dd-head">
                <span className="offers-filter-dd-title">Preis</span>
                <span className={`offers-filter-dd-status${maxPrice ? " is-set" : ""}`}>
                  {maxPrice ? `bis ${money(Number(maxPrice))}` : "Beliebiger Preis"}
                </span>
              </div>
              <p className="offers-filter-dd-sub">Bitte wählen Sie Ihren max. Preis</p>
              <input
                type="range"
                className="offers-price-slider"
                min={0}
                max={hasPriceRange ? priceSliderMax : 0}
                step={1}
                value={priceSliderValue}
                onChange={handlePriceSlider}
                disabled={!hasPriceRange}
                aria-label="Maximaler Preis"
              />
              <div className="offers-price-scale">
                <span>0 €</span>
                <span>{hasPriceRange ? money(priceSliderMax) : "—"}</span>
              </div>
              {maxPrice && (
                <div className="offers-filter-dd-foot">
                  <button className="offers-filter-dd-clear" onClick={() => onMaxPriceChange("")} type="button">
                    Preisfilter zurücksetzen
                  </button>
                </div>
              )}
            </div>
          )}

          {/* ── Lieferungs-Dropdown. role="group", NICHT "dialog": die Fläche ist
                 nicht modal, fängt den Fokus bewusst nicht ein und hat keine
                 Fokusrückgabe — die Dialogrolle verspräche genau die Fokusfalle,
                 die das Designsystem für echte Dialoge einfordert (dasselbe
                 Argument wie beim AddressPicker). Statt die falsche Semantik um
                 eine weitere Bediengruppe zu erweitern, ist sie korrigiert.
                 Lieferungs-Dropdown: filtert live über deliveryDateMax → derselbe
                 rein clientseitige Mechanismus wie im Formular (kein API-Request).
                 Die FILTERREGEL selbst liegt unverändert in den Seiten. ── */}
          {openFilter === "delivery" && (
            <div className="offers-filter-dropdown offers-delivery-dropdown" role="group" aria-label="Späteste Lieferzeit">
              <div className="offers-filter-dd-head">
                <span className="offers-filter-dd-title">Späteste Lieferzeit</span>
                <span className={`offers-filter-dd-status${latestDeliveryDate ? " is-set" : ""}`}>
                  {latestDeliveryDate
                    ? `bis ${fmtDE(latestDeliveryDate)}${latestDeliveryTime ? `, ${latestDeliveryTime}` : ""}`
                    : "Beliebig"}
                </span>
              </div>
              <p className="offers-filter-dd-sub">Passende Angebote zuerst, zu späte eingeklappt</p>
              <div className="date-quick-options ce-segment">
                <button
                  type="button"
                  className={`date-quick-btn ce-segment-option ${!latestDeliveryDate ? "active" : ""}`}
                  onClick={() => onLatestDeliveryChange("")}
                >
                  Beliebig
                </button>
              </div>
              <DateCalendar
                value={latestDeliveryDate || ""}
                onSelect={(iso) => {
                  onLatestDeliveryChange(iso || "");
                  // Mit gesetztem Datum bleibt die Fläche offen: erst dann ist die
                  // optionale Uhrzeitzeile darunter bedienbar. Ohne Datum (Beliebig)
                  // gibt es nichts mehr zu wählen — dann schließen.
                  if (!iso) setOpenFilter(null);
                }}
                minDate={shippingDate}
                onClose={() => setOpenFilter(null)}
              />
              <DeliveryTimeSelect
                options={deliveryTimeOptions}
                value={latestDeliveryTime}
                onChange={(zeit) => { onLatestDeliveryTimeChange(zeit); setOpenFilter(null); }}
                hasDate={!!latestDeliveryDate}
                idPrefix="offers-dd"
              />
              {latestDeliveryDate && (
                <div className="offers-filter-dd-foot">
                  <button className="offers-filter-dd-clear" onClick={() => onLatestDeliveryChange("")} type="button">
                    Lieferzeitfilter zurücksetzen
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Body ── Unter einem gesetzten Lieferzeitfilter steht die Liste in Fristgruppen (TG-L2) —
          die Karten selbst tragen dafür keine Zusatzzeile mehr und bleiben in jeder Gruppe gleich hoch. */}
      <div className="offers-body">
        {loading && (
          <div className="offers-loading">
            <span className="spinner spinner-dark" />
            <span className="text-sm text-muted">Preise werden geladen…</span>
          </div>
        )}

        {/* Auftrag 2 / P5 (C6): eine ausgefallene Einkaufsquelle macht die Liste unvollständig, nicht leer.
            Der Hinweis steht über den gelieferten Angeboten, ersetzt sie nicht und nennt keine Quelle. */}
        {!loading && hasResults && coverageNotice && (
          <div className="alert alert-info offers-coverage-notice" role="status" aria-live="polite" id="offers-coverage-notice">
            {coverageNotice}
          </div>
        )}

        {/* §5.3: ist die Aussage eines Angebots abgelaufen, sagt es EIN Hinweis über der Liste — mit derselben Aktion wie
            „Neu berechnen". Kein Abfragen im Takt: erst der Klick fragt neu an. */}
        {!loading && hasResults && aktualitaet.anyExpired && (
          <div className="alert alert-info offers-refresh-notice" role="status" aria-live="polite" id="offers-refresh-notice">
            <span>{aktualitaet.allExpired ? OFFER_REFRESH_TEXT.noticeAll : OFFER_REFRESH_TEXT.noticeSome}</span>
            {typeof onRecalculate === "function" && (
              <button className="btn btn-outline btn-sm offers-refresh-btn" onClick={onRecalculate} type="button">
                {OFFER_REFRESH_TEXT.action}
              </button>
            )}
          </div>
        )}

        {!loading && hasResults && mixedPackages && tariffs.length > 0 && (
          <p className="offers-packages-note" id="offers-packages-note">{OFFERS_MIXED_PACKAGES_NOTE}</p>
        )}

        {!loading && hasResults && tariffs.length === 0 && (
          <div className="offers-empty">
            {/* Betreiberentscheidung 2026-10-26: der Server liefert nur direkt buchbare (oder kundenlösbare) Tarife —
                eine leere Liste heißt deshalb „kein direkt buchbarer Tarif“, nicht „keine Preise“. */}
            <p className="offers-empty-title">Keine direkt buchbaren Tarife</p>
            <p className="offers-empty-sub">
              Für diese Sendung ist derzeit kein Tarif direkt buchbar.
              Ändern Sie das Datum oder wählen Sie bei „Abholung / Paketshop" die Option „Alle".
              {mixedPackages ? ` ${OFFERS_MIXED_PACKAGES_EMPTY_HINT}` : null}
            </p>
          </div>
        )}

        {!loading && hasResults && tariffs.length > 0 && filtered.length === 0 && (
          <div className="offers-empty">
            <p className="offers-empty-title">Filter anpassen</p>
            {/* Der Text nennt die TATSÄCHLICHE Ursache. Vorher stand hier
                unabhängig vom gesetzten Filter „Erhöhen Sie das Preislimit" —
                bei gesetzter spätester Lieferzeit war das die falsche
                Handlungsanweisung und führte ins Leere. */}
            <p className="offers-empty-sub">{emptyFilterHint}</p>
            {hasFilter && (
              <button className="btn btn-outline btn-sm" onClick={onClearFilters} type="button">
                Filter zurücksetzen
              </button>
            )}
          </div>
        )}

        {/* Ohne Lieferzeitfilter: die ungegliederte Liste wie bisher. */}
        {showCards && !gruppen && sorted.map((t, idx) => karte(t, idx))}

        {/* Mit Lieferzeitfilter (TG-L2): „Passend" (Zustelldaten des Anbieters in der Frist), „Voraussichtlich
            passend" (Prognose in der Frist), „Frist nicht bestätigt" — sichtbar, jede mit Kopf, Zahl und Satz;
            leere Gruppen entfallen. Darunter „Zu spät", standardmäßig eingeklappt. Kein Angebot verschwindet still. */}
        {!loading && hasResults && gruppen && (
          <>
            {keinePassende && sorted.length > 0 && (
              <p className="offers-group-none" role="status">{DEADLINE_GROUP_TEXT.noneFitting}</p>
            )}
            {FRISTGRUPPEN.map((schluessel) => (gruppen[schluessel].length > 0
              ? gruppenAbschnitt(schluessel, gruppen[schluessel]) : null))}
            {spaetListe.length > 0 && (
              <div className="offers-late">
                <button
                  type="button"
                  className="offers-late-toggle"
                  aria-expanded={spaetOffen}
                  aria-controls={spaetOffen ? `${gruppenId}-late` : undefined}
                  onClick={() => setSpaetOffen((o) => !o)}
                >
                  {lateGroupToggleLabel(spaetListe.length, spaetOffen)}
                  <span className={`offers-late-chevron${spaetOffen ? " open" : ""}`} aria-hidden="true" />
                </button>
                {spaetOffen && gruppenAbschnitt("late", spaetListe, `${gruppenId}-late`)}
              </div>
            )}
            {keinePassende && sorted.length > 0 && hasFilter && (
              <div className="offers-group-reset">
                <button className="btn btn-outline btn-sm" onClick={onClearFilters} type="button">
                  Filter zurücksetzen
                </button>
              </div>
            )}
          </>
        )}

        {hasResults && !loading && (
          <div className="offers-recalc">
            <button className="offers-recalc-btn" onClick={onRecalculate} type="button">
              Neu berechnen
            </button>
          </div>
        )}
      </div>

      {/* ── Trust Strip ── */}
      {showTrust && (
        <div className="offers-trust-strip">
          {TRUST_ITEMS.map(item => (
            <div key={item.title} className="offers-trust-item">
              <div className="offers-trust-title">{item.title}</div>
              <div className="offers-trust-desc">{item.desc}</div>
            </div>
          ))}
        </div>
      )}

      {/* ── Tipp Leiste ── */}
      {showTrust && (
        <div className="offers-tipp">
          <p className="offers-tipp-text">
            <strong>Tipp:</strong> Vergleichen Sie Preis, Laufzeit und Abholart, bevor Sie ein Angebot auswählen.
          </p>
        </div>
      )}
    </div>
  );
}
