import React from "react";
import { ShipmentStatus } from "../ui/ShipmentStatus";
import { EmptyState, ErrorState } from "../ui/StateView";
import { moneyOderOffen, betragKlasse, dateDE } from "../../utils/formatters";
import { resolveCarrier, resolvePublicCarrier } from "../../utils/carrierMap";
import { carrierLogoAnzeige } from "../../utils/carrierLogoView.mjs";
import { customerShipmentNumbers, NO_ORDER_CONFIRMATION_TEXT } from "../../utils/businessNumbers.mjs";
import { notificationSubline, relativeTime } from "../../utils/notificationsView.mjs";
import { recentShipments, overviewInvoiceFacts, topNotifications, INVENTORY_SNAPSHOT_TEXT, snapshotRows } from "../../utils/overviewModules.mjs";
import { creditFacts, CREDIT_TEXT } from "../../utils/creditLimitView.mjs";
import { shipmentRecipient } from "../../utils/shipmentRecipientView.mjs";
import { CARRIER_PORTFOLIO_TEXT } from "../../utils/carrierPortfolioView.mjs";
import { formatUnits, overviewPreviewRows, isInventoryEmpty } from "../../utils/inventoryView.mjs";
import { Werte } from "../ui/Werte";
import { AnbieterName } from "../ui/AnbieterName";
import { RaumSymbol } from "../ui/RaumSymbol";
import { paket, adressbuch, auftraege, dokumente, rechnung, sendungsverfolgung, team } from "../ui/raumsymbole.mjs";
import { sendungsdatum } from "../../utils/shipmentDateView.mjs";
import { useLebendig } from "../../hooks/useLebendig";
import { invoiceFilterValue, LOADING_TEXT, LOAD_ERROR_TEXT, SUMMARY_UNKNOWN_TEXT } from "../../utils/customerInvoiceView.mjs";
import { formatInvoiceAmount } from "../../utils/invoiceView.mjs";

/* ═══════════════════════════════════════════════════════════════════════════
   OPERATIVE ÜBERSICHTSMODULE (Paket D, Redesign 2026-10)
   ───────────────────────────────────────────────────────────────────────────
   Drei Module über den bereits vorhandenen Daten der Dashboardseite:
   letzte Sendungen, offene Rechnungen, Benachrichtigungen.

   Kein Modul lädt selbst Daten, keines kennt eine Route, keines rechnet einen
   Geschäftswert nach. Alles kommt als Prop herein; Sortierung und Auswahl
   liefert utils/overviewModules.mjs (rein und getestet).

   Der Modulkopf trägt genau eine Textaktion. Eine Zeile der letzten Sendungen
   führt zu GENAU dieser Sendung (Liste mit ?id=), nie nur zur ganzen Liste —
   dafür steht „Alle Sendungen" (Auditbefund P1 · Aktionssemantik).
   ═══════════════════════════════════════════════════════════════════════════ */

/* Gemeinsamer Modulkopf: Titel links, genau eine optionale Textaktion rechts. */
function ModuleHead({ title, actionLabel, onAction }) {
  return (
    <div className="ov-mod-head">
      <h2 className="ov-mod-title">{title}</h2>
      {actionLabel && onAction && (
        <button type="button" className="btn btn-link btn-sm" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/* ── Letzte Sendungen ───────────────────────────────────────────────────────
   Kompakte Auswahl, KEINE zweite Sendungsliste: keine Pagination, keine Suche,
   kein Filter, keine eigene Abfrage. Gezeigt werden ausschließlich Felder, die
   die bestehende Sendungsantwort bereits enthält: Nummer und Datum, Empfänger
   (recipient_address — dieselben Felder wie die Kopfsuche), Carrier mit Logo,
   Status, Preis. Fehlt der Empfänger (ältere Sendung), steht „—“. In der Demo nur der
   Name, ohne Logo (utils/carrierLogoView.mjs). */
function CarrierMarke({ raw }) {
  if (!raw) return <span className="ov-list-carrier ov-quiet">Versanddienstleister noch offen</span>;
  const c = resolveCarrier(raw);
  const { logo, farbig } = carrierLogoAnzeige(c.logo);
  return (
    <span className="ov-list-carrier" data-marke={c.name}>
      {logo && <img className="ov-list-carrier-logo" src={logo} alt="" />}
      <span><AnbieterName name={c.name} farbig={farbig} /></span>
    </span>
  );
}

export function RecentShipments({ shipments, loading, onAll, onOpen = null, error = "", onRetry = null }) {
  const rows = recentShipments(shipments, 4);
  return (
    <section className="ov-mod" aria-labelledby="ov-ship-title">
      <ModuleHead
        title={<span id="ov-ship-title">Letzte Sendungen</span>}
        actionLabel="Alle Sendungen"
        onAction={onAll}
      />
      <div className="ce-card ov-card ov-card--sendungen">
        {loading && rows.length === 0 ? (
          <div className="loading-center" role="status" aria-live="polite">
            <span className="spinner spinner-dark" /> Sendungen werden geladen …
          </div>
        ) : rows.length === 0 && error ? (
          // Ein Ladefehler ist kein Leerzustand.
          <ErrorState
            title={error}
            action={onRetry && <button type="button" className="btn btn-outline btn-sm" onClick={() => onRetry()}>Erneut versuchen</button>}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="Noch keine Sendungen"
            text="Sobald Sie einen Versandauftrag gebucht haben, erscheint er hier."
          />
        ) : (
          <ul className="ov-list ov-list--sendungen">
            {rows.map((s) => {
              const nums = customerShipmentNumbers(s);
              const empfaenger = shipmentRecipient(s);
              const datum = sendungsdatum(s);
              const nummer = nums.orderConfirmationNumber;
              return (
                <li className={`ov-list-row${onOpen ? " ov-list-row--ziel" : ""}`} key={s.id}>
                  <div className="ov-list-main">
                    {/* Die Nummer und das Datum sind Werte und brechen nie; der Hinweis ohne Nummer ist Text. */}
                    {onOpen ? (
                      <button type="button" className={`ov-list-primary ov-list-ziel${nummer ? " mono ce-wert" : " ov-list-primary--ohne"}`} onClick={() => onOpen(s.id)}>
                        <span className="sr-only">Sendung </span>{nummer || NO_ORDER_CONFIRMATION_TEXT}<span className="sr-only"> anzeigen</span>
                      </button>
                    ) : (
                      <span className={`ov-list-primary${nummer ? " mono ce-wert" : " ov-list-primary--ohne"}`}>{nummer || NO_ORDER_CONFIRMATION_TEXT}</span>
                    )}
                    {datum && <span className="ov-list-secondary ce-wert" title={datum.label}><span className="sr-only">{datum.label} </span>{datum.wert}</span>}
                  </div>
                  <div className="ov-list-empfaenger">
                    <span className="ov-list-empfaenger-name">{empfaenger?.name || "—"}</span>
                    {empfaenger?.wohin && <span className="ov-list-secondary">{empfaenger.wohin}</span>}
                  </div>
                  <CarrierMarke raw={s.selected_carrier} />
                  {/* E4 (2026-11-06): der Kundenstand des Servers wie in „Sendungen“ — mit TEST-Marke. */}
                  <span className="ov-list-status"><ShipmentStatus shipment={s} /></span>
                  <span className={`ov-list-num ${betragKlasse(s.price_final)}`}>{moneyOderOffen(s.price_final)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

/* ── Offene Rechnungen ──────────────────────────────────────────────────────
   Anzahl offen, Anzahl überfällig, Gesamtsumme und nächste Fälligkeit kommen
   unverändert aus der bestehenden Serversummary (overviewInvoiceFacts →
   customerInvoiceSummary). Überfälligkeit trägt das globale Overdue-Badge —
   ruhig, aber eindeutig und nicht allein farblich. Keine Zahlungslogik. */
/* ── Buchungsrahmen (Paket F, 2026-10-23; Premium-Redesign B11, 2026-10-27) ──
   Ein ruhiger Block unter den offenen Rechnungen. Kopf: „Buchungsrahmen“ mit dem Rahmen als
   Betrag. Darunter der Balken, beide Teile beschriftet: links der gefüllte Teil „Belegt“, rechts
   der Rest „Verfügbar“. Vorher stand groß „Verfügbarer Buchungsrahmen“ über einem Balken, der den
   BELEGTEN Anteil zeigt — Beschriftung und Balken widersprachen sich (Audit B6). Alle Werte kommen
   unverändert vom Server (GET /kunde/credit, utils/creditLimitView.mjs); ohne Antwort (altes
   Backend) steht hier nichts. Ausgeschöpft steht als Wort da, nie nur als Farbe. */
export function CreditFrame({ credit }) {
  const f = creditFacts(credit);
  if (!f.show) return null;
  return (
    <div className={`ov-credit${f.exhausted ? " ov-credit--exhausted" : ""}`} id="ov-credit" role="group" aria-label={`${CREDIT_TEXT.title}: ${f.summary}`}>
      <div className="ov-credit-head">
        <span className="ov-credit-label">{CREDIT_TEXT.title}</span>
        {f.exhausted && <span className="badge badge--warning">{CREDIT_TEXT.exhaustedBadge}</span>}
        <span className="ov-credit-limit">{f.limitText}</span>
      </div>
      <div className="ov-credit-bar" aria-hidden="true">
        <span className="ov-credit-bar-fill" style={{ width: `${f.usedPercent}%` }} />
      </div>
      <dl className="ov-credit-parts">
        <div className="ov-credit-part ov-credit-part--used"><dt>{CREDIT_TEXT.usedLabel}</dt><dd>{f.usedText}</dd></div>
        <div className="ov-credit-part ov-credit-part--available"><dt>{CREDIT_TEXT.availablePartLabel}</dt><dd>{f.availableText}</dd></div>
      </dl>
      {f.exhausted && <p className="ov-quiet ov-credit-note">{CREDIT_TEXT.exhaustedNote}</p>}
    </div>
  );
}

// Lädt, Fehler und „keine offenen“ sind drei verschiedene Aussagen. Beide Zahlen führen in genau ihre Liste.
const RECHNUNGSSTAND_TEXT = {
  empty: "Es liegen noch keine Rechnungen vor.",
  noOpen: "Aktuell sind keine Forderungen offen.",
  loading: LOADING_TEXT,
  error: LOAD_ERROR_TEXT,
  unknown: SUMMARY_UNKNOWN_TEXT,
};

function OffeneWaehrung({ stand, nurDiese, overdueCount, onOpen }) {
  const offen = `${stand.openCount} ${stand.openCount === 1 ? "offene Rechnung" : "offene Rechnungen"}`;
  const weg = (status) => onOpen(invoiceFilterValue(status, nurDiese ? stand.currency : null));
  return (
    <div className="ov-inv-waehrung" data-waehrung={stand.currency}>
      <div className="ov-inv-amount">{formatInvoiceAmount(stand.openAmount, stand.currency)}</div>
      <div className="ov-inv-meta">
        {onOpen
          ? <button type="button" className="btn-link ov-inv-ziel" onClick={() => weg("open")}>{offen}{nurDiese && <span className="sr-only"> in {stand.currency}</span>}</button>
          : <span>{offen}</span>}
        {stand.nextDueDate && <span>Nächste Fälligkeit: {dateDE(stand.nextDueDate)}</span>}
      </div>
      {overdueCount > 0 && (
        <p className="ov-inv-overdue">
          {onOpen ? (
            <button type="button" className="badge badge--overdue ov-inv-ueberfaellig" onClick={() => weg("overdue")}>
              {overdueCount} überfällig<span className="sr-only">, Rechnungen anzeigen</span>
            </button>
          ) : (
            <span className="badge badge--overdue">{overdueCount} überfällig</span>
          )}
        </p>
      )}
    </div>
  );
}

export function OpenInvoices({ invoices, summary, status = "ready", onAll, onOpen = null, onRetry = null, credit = null }) {
  const facts = overviewInvoiceFacts(invoices, summary, status);
  const wiederholen = (facts.state === "error" || facts.state === "unknown") && onRetry;
  return (
    <section className="ov-mod" aria-labelledby="ov-inv-title">
      <ModuleHead
        title={<span id="ov-inv-title">Offene Rechnungen</span>}
        actionLabel="Alle Rechnungen"
        onAction={onAll}
      />
      <div className="ce-card ov-card ov-card--pad">
        {!facts.showModule ? (
          <>
            <p className="ov-quiet" role={facts.state === "loading" ? "status" : undefined}>{RECHNUNGSSTAND_TEXT[facts.state]}</p>
            {wiederholen && <button type="button" className="btn btn-outline btn-sm ov-inv-retry" onClick={() => onRetry()}>Erneut versuchen</button>}
            <CreditFrame credit={credit} />
          </>
        ) : (
          <>
            {/* Je Währung ein eigener Betrag, nie eine gemeinsame Summe; der Weg führt in genau ihre Rechnungen. */}
            {facts.byCurrency.map((w) => (
              <OffeneWaehrung key={w.currency} stand={w} nurDiese={facts.byCurrency.length > 1} onOpen={onOpen}
                overdueCount={facts.byCurrency.length > 1 ? w.overdueCount : facts.overdueCount} />
            ))}
            {facts.mixedCurrency && (
              <p className="ov-quiet ov-inv-note">
                Es liegen zusätzlich Rechnungen in einer anderen Währung vor, die hier nicht mitgerechnet sind.
              </p>
            )}
            <CreditFrame credit={credit} />
          </>
        )}
      </div>
    </section>
  );
}

/* ── Schnellzugriffe ────────────────────────────────────────────────────────
   Sechs häufige Wege in einem Schritt, auch vom Telefon aus, wo die Navigation im Menü liegt. Alle Ziele gibt es in der
   Seitenleiste; „Standardabsender“ öffnet das Adressbuch mit genau dieser Adresse. */
const SCHNELLZUGRIFFE = [
  { ziel: "addressbook", name: "Adressbuch", motiv: adressbuch },
  { ziel: "addressbook", filter: "standard", name: "Standardabsender", motiv: team },
  { ziel: "drafts", name: "Entwürfe", motiv: dokumente },
  { ziel: "orders", name: "Aufträge", motiv: auftraege },
  { ziel: "tracking", name: "Sendungsverfolgung", motiv: sendungsverfolgung },
  { ziel: "invoices", name: "Rechnungen", motiv: rechnung },
];

export function QuickAccess({ onNavigate }) {
  if (!onNavigate) return null;
  return (
    <nav className="ov-schnell" aria-label="Schnellzugriff">
      <ul className="ov-schnell-liste">
        {SCHNELLZUGRIFFE.map((z) => (
          <li key={z.name}>
            <button type="button" className="ov-schnell-ziel" onClick={() => onNavigate(z.ziel, z.filter || null)}>
              <RaumSymbol m={z.motiv} s={28} />
              <span>{z.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/* ── Benachrichtigungen ─────────────────────────────────────────────────────
   Höchstens drei Meldungen aus dem BESTEHENDEN Benachrichtigungscontext.
   Keine zweite Gelesen-/Ungelesen-Logik, kein zweites Polling, kein eigener
   Zustand: Auswahl über topNotifications, Klickverhalten über denselben
   Handler, den auch das Panel benutzt. Ungelesen steht als Wort „Neu" da. */
export function OverviewNotifications({ items, onSelect }) {
  const rows = topNotifications(items, 3);
  if (rows.length === 0) return null;
  return (
    <section className="ov-mod" aria-labelledby="ov-ntf-title">
      <ModuleHead title={<span id="ov-ntf-title">Aktuelle Benachrichtigungen</span>} />
      <div className="ce-card ov-card">
        <ul className="ov-list">
          {rows.map((n) => (
            <li className="ov-list-row ov-list-row--button" key={n.id}>
              <button type="button" className="ov-ntf-btn" onClick={() => onSelect(n)}>
                <span className="ov-list-main">
                  <span className="ov-list-primary">
                    {!n.read && <span className="ov-ntf-new">Neu</span>}
                    {n.title}
                  </span>
                  <span className="ov-list-secondary"><Werte>{notificationSubline(n)}</Werte></span>
                </span>
                <span className="ov-ntf-time">{relativeTime(n.updatedAt || n.createdAt)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ── Lager und Aufträge (G1/D7, 2026-10-27) ────────────────────────────────
   Der operative Stand des eigenen Lagers in der Übersicht: offene Aufträge und
   Artikel unter Mindestbestand mit ihren ersten Einträgen, dazu zwei Zahlen.
   Reine Darstellung: den Stand ({ status: "laden" | "fehler" | "bereit", stats,
   fehler }) lädt DashboardPage mit derselben Abfrage wie die Lagerübersicht —
   Module rufen keine API. Alle Texte und Vorschauzeilen aus utils/
   (overviewModules.mjs, inventoryView.mjs). Ohne Artikel steht der Einstieg da; ein
   Ladefehler sagt es und bietet die Wiederholung an (`onRetry`). */
// Der Leertext steht nur, wenn der Server 0 meldet — nennt er eine Zahl ohne Vorschauzeilen (ältere Antwort), führt
// der Link zur Liste, statt der Zahl zu widersprechen.
function SnapshotSpalte({ titel, zahl, anzahl, zeilen, leer, onAlle, alleLabel }) {
  const keine = anzahl === 0;
  return (
    <div className="ov-lager-spalte">
      <div className="ov-lager-kopf">
        <span className="ov-lager-titel">{titel}</span>
        <span className="ov-lager-zahl">{zahl}</span>
      </div>
      {zeilen.length === 0 ? (
        keine && <p className="ov-quiet ov-lager-leer">{leer}</p>
      ) : (
        <ul className="ov-lager-liste">
          {zeilen.map((z) => (
            <li className="ov-lager-zeile" key={z.id}>
              <span className="ov-lager-primaer"><Werte>{z.primary}</Werte></span>
              {z.secondary && <span className="ov-lager-sekundaer"><Werte>{z.secondary}</Werte></span>}
              {z.value && <span className="ov-lager-wert">{z.value}</span>}
            </li>
          ))}
        </ul>
      )}
      {onAlle && !keine && (
        <button type="button" className="btn btn-link btn-sm ov-lager-alle" onClick={onAlle}>{alleLabel}</button>
      )}
    </div>
  );
}

export function InventorySnapshot({ stand: standProp = null, onRetry = null, onNavigate }) {
  const stand = standProp || { status: "laden", stats: null, fehler: "" };
  const T = INVENTORY_SNAPSHOT_TEXT;
  const stats = stand.stats;
  const previews = stats?.previews || null;
  const gehe = (ziel, filter) => () => onNavigate && onNavigate(ziel, filter || null);

  return (
    <section className="ov-mod ov-lager" aria-labelledby="ov-lager-title" aria-busy={stand.status === "laden" ? "true" : undefined}>
      <ModuleHead title={<span id="ov-lager-title">{T.title}</span>} actionLabel={T.action} onAction={gehe("inventory")} />
      <div className="ce-card ov-card ov-card--pad ov-card--lager">
        {stand.status === "laden" && (
          <div className="loading-center" role="status" aria-live="polite">
            <span className="spinner spinner-dark" /> Lagerdaten werden geladen …
          </div>
        )}
        {stand.status === "fehler" && (
          <div className="ov-lager-fehler">
            <p className="ov-quiet">{stand.fehler}</p>
            {onRetry && <button type="button" className="btn btn-outline btn-sm" onClick={() => onRetry()}>{T.retry}</button>}
          </div>
        )}
        {stand.status === "bereit" && stats && isInventoryEmpty(stats) && (
          <div className="ov-lager-einstieg">
            <p className="ov-lager-einstieg-titel">{T.emptyTitle}</p>
            <p className="ov-quiet">{T.emptyText}</p>
            <button type="button" className="btn btn-outline btn-sm" onClick={gehe("inventory")}>{T.emptyAction}</button>
          </div>
        )}
        {stand.status === "bereit" && stats && !isInventoryEmpty(stats) && (
          <>
            <div className="ov-lager-raster">
              <SnapshotSpalte
                titel={T.openOrders}
                zahl={formatUnits(stats.openOrders)}
                anzahl={stats.openOrders}
                zeilen={snapshotRows(overviewPreviewRows("openOrders", previews))}
                leer={T.openOrdersEmpty}
                onAlle={gehe("orders", "shippable")}
                alleLabel="Alle offenen Aufträge"
              />
              <SnapshotSpalte
                titel={T.lowStock}
                zahl={formatUnits(stats.lowStockCount)}
                anzahl={stats.lowStockCount}
                zeilen={snapshotRows(overviewPreviewRows("lowStockCount", previews))}
                leer={T.lowStockEmpty}
                onAlle={gehe("stock", "low")}
                alleLabel="Alle betroffenen Artikel"
              />
            </div>
            <dl className="ov-lager-fakten">
              {[[T.available, stats.availableUnits, "stock", null], [T.shippedToday, stats.shippedToday, "movements", "shipmentsToday"]].map(([name, wert, ziel, filter]) => (
                <div key={ziel}>
                  <dt>{name}</dt>
                  <dd>
                    <button type="button" className="btn-link ov-lager-ziel" onClick={gehe(ziel, filter)}>
                      {formatUnits(wert)}<span className="sr-only">, {name} anzeigen</span>
                    </button>
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </div>
    </section>
  );
}

/* ── Ihre Versanddienstleister (G2, 2026-10-27; Navy-Fläche seit der UX-Korrektur C, 2026-10-27) ──────────
   Die Carrier, die ConfidaraExpress aktuell anbietet — ausschließlich aus
   GET /kunde/carriers (geladen von DashboardPage, hier nur dargestellt). Keine
   Laufzeiten, keine Dienstnamen, keine Zahl im Titel, keine Einkaufsquelle.
   Ohne Antwort (Fehler, ältere Serverfassung) oder ohne Carrier erscheint das
   Modul nicht — nie eine feste Liste.

   Gestaltung (Betreiberentscheidung 2026-10-27, Abschluss 2026-11-02):
   die Navy-Bühne in den Farben der freigegebenen Navy-Bühne (--ce-pr-*), ihr
   Licht aus Verläufen in premium-editorial.css; ohne Zeichen und ohne
   CE-Monogramm. Die feinen geschwungenen Linien der früheren Fläche (Geometrie
   aus 38d6f10) sind seit der Betreiberentscheidung vom 2026-11-04 zurück, wie
   bis zum Abschluss (c00a87e^): drei Routen und drei Lichtknoten, nur in dieser
   Fläche, statisch und rein dekorativ (aria-hidden). Die gerade Route durch die
   Kacheln bleibt daneben (::before der Liste), ebenfalls ohne Markup und nie
   klickbar. Darauf Titel, der Hinweis zum Preisvergleich und
   die Vergleichsaktion als heller Knopf, darunter je Carrier eine helle
   Logokachel mit dem Namen. Das Raster verteilt jede Anzahl gleichmäßig
   (overview.css). Die Kacheln sind keine Aktion. Ohne Logodatei steht der Name
   selbst in der Kachel — kein Symbol, nichts doppelt. In der Demo (P2, 2026-11-04)
   steht so jeder Carrier: der Name in der Kachel, kein Logo (utils/carrierLogoView.mjs). */
/* Das Paket auf der hellen Route: ein wiederkehrender Lauf, dem drei Lichtpunkte folgen (Bahn, Takt und Ruhe in
   kunde-arbeit.css). Rein dekorativ; die Linien selbst bleiben unbewegt. */
function CarrierFracht() {
  const lebendig = useLebendig();
  return (
    <g className="ov-carrier-fracht rs-nacht" ref={lebendig} data-lebt="">
      {[3, 2, 1].map((n) => <g key={n} className={`ov-fracht-spur ov-fracht-spur--${n}`}><circle r={5 - n} /></g>)}
      <g className="ov-fracht-paket"><g transform="translate(-17 -27)"><RaumSymbol m={paket} s={34} /></g></g>
    </g>
  );
}

function CarrierLinien() {
  return (
    <svg className="ov-carrier-linien" viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <g className="ov-carrier-routen">
        <path d="M-40 318 C 220 250, 340 120, 620 150 S 1000 250, 1260 118" />
        <path d="M-40 178 C 260 128, 420 300, 700 300 S 1020 158, 1260 212" />
        <path className="ov-carrier-route-hell" d="M120 430 C 300 330, 560 380, 780 250 S 1080 60, 1240 38" />
      </g>
      <g className="ov-carrier-knoten">
        <circle cx="620" cy="150" r="3" />
        <circle cx="700" cy="300" r="3" />
        <circle cx="780" cy="250" r="3.5" />
      </g>
      <CarrierFracht />
    </svg>
  );
}

export function CarrierPortfolio({ carriers, onCompare }) {
  if (!Array.isArray(carriers) || carriers.length === 0) return null;
  return (
    <section className="ov-carrier-zeile ce-anbieter-dunkel" aria-labelledby="ov-car-title">
      <CarrierLinien />
      <div className="ov-carrier-kopf">
        <div className="ov-carrier-intro">
          <h2 className="ov-carrier-titel" id="ov-car-title">{CARRIER_PORTFOLIO_TEXT.title}</h2>
          <p className="ov-carrier-hinweis">{CARRIER_PORTFOLIO_TEXT.hint}</p>
        </div>
        <button type="button" className="btn ov-carrier-aktion" onClick={onCompare}>
          {CARRIER_PORTFOLIO_TEXT.action}
        </button>
      </div>
      <ul className="ov-carrier-liste">
        {carriers.map((c) => {
          const { logo, farbig } = carrierLogoAnzeige(resolvePublicCarrier(c.id).logo);
          return (
            <li className={`ov-carrier-eintrag${logo ? "" : " ov-carrier-eintrag--ohne-logo"}`} key={c.id} data-carrier={c.id}>
              {logo && <span className="ov-carrier-logo" aria-hidden="true"><img src={logo} alt="" /></span>}
              <span className="ov-carrier-name"><AnbieterName name={c.name} farbig={farbig} /></span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
