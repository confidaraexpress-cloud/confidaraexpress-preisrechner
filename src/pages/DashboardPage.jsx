import React, { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { useNavigate, useLocation, useNavigationType } from "react-router-dom";
import { apiFetch } from "../api/client";
import { selectCredit } from "../utils/creditLimitView.mjs";
import { fetchCarrierPortfolio } from "../api/carriersApi";
import { getInventoryOverview } from "../api/inventoryApi";
import { inventoryErrorText } from "../utils/inventoryView.mjs";
import { INVENTORY_SNAPSHOT_TEXT } from "../utils/overviewModules.mjs";
import { Overview } from "../components/dashboard/Overview";
import { ShipmentsList } from "../components/dashboard/ShipmentsList";
import { OpenPlansNotice } from "../components/plans/OpenPlansNotice";
import { InvoicesList } from "../components/dashboard/InvoicesList";
import { Profile } from "../components/dashboard/Profile";
import { DashboardSidebar, SIDEBAR_NAV_ID } from "../components/layout/DashboardSidebar";
import { DashboardSectionHeader } from "../components/layout/DashboardSectionHeader";
import { LegalLinks } from "../components/layout/LegalLinks";
import { AvvSchranke } from "../components/avv/AvvSchranke";
import { NotificationsProvider } from "../context/NotificationsContext";
import { NotificationBell } from "../components/notifications/NotificationBell";
import { useAuth } from "../context/AuthContext";
import { businessMonthKey, isShipmentKpiKey, KPI_TEXT } from "../utils/kpis";
import { UtilityCluster } from "../components/ui/PageHeader";
import { UserChip } from "../components/ui/UserChip";
import { BrandLogo } from "../components/ui/BrandLogo";
import { Icon, ICON_SIZE } from "../components/ui/Icon";
import { ContentErrorBoundary } from "../components/common/ContentErrorBoundary";
import { AppStatusNotice } from "../components/common/AppStatusNotice";
import { updateNoticeSuppressed } from "../utils/appVersionCheck.mjs";
import { useShippingFlow } from "../context/ShippingFlowContext";
import { useCeBereich } from "../hooks/useCeBereich";
import { useRechnungen } from "../hooks/useRechnungen";
import { useEinzelneSendung } from "../hooks/useEinzelneSendung";
import { isInvoiceFilter } from "../utils/customerInvoiceView.mjs";
import { shipmentIdOf, SHIPMENT_FILTER_TEXT } from "../utils/shipmentIdFilter.mjs";
import { KundenSuche } from "../components/layout/KundenSuche";
import { KopfsucheKnopf } from "../components/layout/KopfsucheKnopf";
import { sucheUebernehmen } from "../utils/kundenSuche.mjs";
import { trackingQuickPick } from "../utils/trackingQuickPick.mjs";

// Takt der reinen Monatsbeobachtung (siehe Effekt unten). Bewusst ein LOKALER
// Vergleich ohne Netzwerkzugriff — 60 s sind billig und lassen den Wechsel
// spätestens eine Minute nach Mitternacht wirksam werden. Es entsteht dadurch
// KEIN periodischer API-Aufruf.
const MONTH_WATCH_INTERVAL_MS = 60_000;

// Gültige Werte des lokalen page-States. Unveränderter Bestand — nur an EINER
// Stelle geführt, weil ihn seit dem History-Fix zwei Stellen lesen (Startwert
// und ?page=-Effekt).
// Die fünf Lagerbereiche sind gewöhnliche page-Werte — dasselbe Modell wie alle
// übrigen Unterseiten. Die beiden DETAILseiten (Artikel, Auftrag) laufen dagegen
// über echte Routen (/inventory/products/:id, /inventory/orders/:id), weil eine
// Entitäts-ID nicht in einen page-String gehört.
const DASHBOARD_PAGES = ["overview", "new", "drafts", "addressbook", "shipments", "invoices", "profile", "tracking", "support",
  "inventory", "products", "stock", "orders", "movements", "deliverynotes", "shipmentplan"];

// Startbereich eines Mounts: Query schlägt History-State schlägt Übersicht.
// Bewusst als reine Funktion außerhalb der Komponente — sie wird an zwei
// Stellen gebraucht (Startwert und der ?page=-Effekt) und darf nirgends
// abweichen.
function waehleStartbereich(location) {
  const ausQuery = new URLSearchParams(location.search).get("page");
  if (DASHBOARD_PAGES.includes(ausQuery)) return ausQuery;
  const ausHistory = location.state?.page;
  if (DASHBOARD_PAGES.includes(ausHistory)) return ausHistory;
  return "overview";
}

/* Der Artikelfilter eines Deep-Links (`?page=movements&product=…`) — aus
   DEMSELBEN `location` wie der Startbereich und ebenfalls schon beim ERSTEN
   Rendern.

   Warum nicht erst im Effekt darunter: die Zielseite ist lazy geladen und liest
   ihren Startfilter genau einmal beim Mounten. Ist ihr Chunk noch nicht im
   Browser, hängt sie beim ersten Rendern, der Effekt läuft, und sie sieht den
   Filter. Liegt der Chunk dagegen schon vor (zweiter Aufruf im selben Tab,
   warmer Cache), mountet sie SOFORT — vor dem Effekt des Elternteils — und
   startete ungefiltert. Genau das war gemessen reproduzierbar: derselbe
   Deep-Link filterte beim ersten Aufruf und beim zweiten nicht mehr.

   Der Bereich (`page`) wird aus demselben Grund seit jeher hier abgeleitet;
   der Filter zieht nun nach. */
function waehleStartfilter(location) {
  const params = new URLSearchParams(location.search);
  const p = params.get("page");
  const produkt = params.get("product");
  if (p === "movements" && /^[1-9][0-9]*$/.test(produkt || "")) {
    return { page: "movements", filter: { productId: produkt } };
  }
  return null;
}

/* Der Kennzahlfilter der Sendungsliste (E1–E4, 2026-11-06) beim Start — aus derselben Adresse wie der
   Bereich: `?page=shipments&kpi=…` (Kennzahlkarte in neuem Tab, Neuladen eines solchen Links) oder der
   History-State (Neuladen nach dem Klick, Browser-Vor). Nur die vier Schlüssel der Karten gelten;
   jeder andere Wert ist kein Filter. */
function waehleStartKpi(location) {
  const params = new URLSearchParams(location.search);
  const ausQuery = params.get("page");
  if (ausQuery) return ausQuery === "shipments" && isShipmentKpiKey(params.get("kpi")) ? params.get("kpi") : null;
  const st = location.state || {};
  return st.page === "shipments" && isShipmentKpiKey(st.kpi) ? st.kpi : null;
}

/* Der Statusfilter der Rechnungen und die eine ausgewählte Sendung beim Start — derselbe Weg wie der Kennzahlfilter:
   `?page=invoices&status=…` bzw. `?page=shipments&id=…`, sonst der History-State. Nur gültige Werte sind ein Filter. */
function waehleStartliste(location) {
  const params = new URLSearchParams(location.search);
  const st = location.state || {};
  const ausQuery = params.get("page");
  const bereich = ausQuery || st.page;
  const [status, sendung] = ausQuery ? [params.get("status"), params.get("id")] : [st.status, st.sendung];
  return {
    status: bereich === "invoices" && isInvoiceFilter(status) ? status : "",
    sendung: bereich === "shipments" ? shipmentIdOf(sendung) : null,
    rechnung: ausQuery === "invoices" ? shipmentIdOf(params.get("invoice")) : null,
  };
}

/* Verschwindet der Knopf, der den Fokus hatte (Filter entfernt), geht der Fokus auf die Seitenüberschrift. */
function fokusAufSeitentitel() {
  window.requestAnimationFrame(() => {
    const titel = document.querySelector(".main-content .ce-page-header-title");
    if (titel) { titel.setAttribute("tabindex", "-1"); titel.focus(); }
  });
}

/* Die geöffnete Auswahl der Seite „Mehrere Sendungen“ — nur im History-State (Neuladen, Browser-Vor), nie in der Adresse. */
const waehleStartplan = (location) => {
  const st = location.state || {};
  return st.page === "shipmentplan" && /^[0-9a-f]{32}$/.test(st.plan || "") ? st.plan : null;
};

/* Startwerte einer Zielansicht: die Trackingnummer der Sendungsverfolgung (`?page=tracking&nummer=…` oder History-State) und
   die Sendung, deren Dokumente geöffnet werden (nur History-State). Sie gelten, solange der Eintrag diesen Bereich zeigt. */
function waehleStartansicht(location) {
  const params = new URLSearchParams(location.search);
  const st = location.state || {};
  const bereich = params.get("page") || st.page;
  const nummer = params.get("page") ? params.get("nummer") : st.nummer;
  return {
    nummer: bereich === "tracking" && typeof nummer === "string" && /^[A-Za-z0-9][A-Za-z0-9._/-]{3,63}$/.test(nummer) ? nummer : null,
    dokumente: st.page === "shipments" && !params.get("page") && /^[1-9][0-9]{0,14}$/.test(st.dokumente || "") ? st.dokumente : null,
  };
}

const NewShipmentPage  = React.lazy(() => import("./NewShipmentPage"));
const ShipmentPlanPage = React.lazy(() => import("./ShipmentPlanPage"));
const TrackingPage     = React.lazy(() => import("./TrackingPage"));
const AddressBookPage  = React.lazy(() => import("./AddressBookPage"));
const DraftsPage       = React.lazy(() => import("./DraftsPage"));
// Benannter Export → auf `default` abbilden, wie React.lazy es verlangt.
const SupportRequestsView = React.lazy(() =>
  import("../components/support/SupportRequestsView").then(m => ({ default: m.SupportRequestsView })));
const InventoryOverviewPage = React.lazy(() => import("./inventory/InventoryOverviewPage"));
const ProductsPage          = React.lazy(() => import("./inventory/ProductsPage"));
const StockPage             = React.lazy(() => import("./inventory/StockPage"));
const OrdersPage            = React.lazy(() => import("./inventory/OrdersPage"));
const MovementsPage         = React.lazy(() => import("./inventory/MovementsPage"));
const DeliveryNotesPage     = React.lazy(() => import("./inventory/DeliveryNotesPage"));

// Übersicht und Profil haben keinen Eintrag: Die Übersicht nutzt den Overview-Hero,
// das Profil rendert seinen eigenen Seitenkopf inkl. „Profil bearbeiten“-Button
// (Profile.jsx). So entsteht auf keiner Seite ein doppelter Seitenkopf.
const PAGE_HEADERS = {
  new: {
    eyebrow: "Versand",
    title: "Neue Sendung",
    subtitle: "Adressen und Paket eingeben, Preise vergleichen, buchen.",
  },
  shipmentplan: {
    eyebrow: "Versand",
    title: "Mehrere Sendungen",
    subtitle: "Ihre gewählte Aufteilung mit Preisen, Bestätigung und aktuellem Stand.",
  },
  shipments: {
    eyebrow: "Verwaltung",
    title: "Sendungen",
    subtitle: "Ihre Versandaufträge mit Stand, Dokumenten und Sendungsverfolgung.",
  },
  invoices: {
    eyebrow: "Verwaltung",
    title: "Rechnungen",
    subtitle: "Offene und bezahlte Rechnungen zu Ihren Sendungen.",
  },
  // „support" rendert seinen Seitenkopf seit dem Redesign (2026-10) selbst
  // (SupportRequestsView), damit „Neue Anfrage" im Kopf stehen kann.
};

export default function DashboardPage() {
  // Premium-Redesign Etappe 1: Bereichs-Scope des Kundenbereichs (hooks/useCeBereich.js).
  useCeBereich("kunde");
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // Aktiver Bereich. Verbindliche Reihenfolge:
  //   1. gültiger Query-Parameter  (?page=new — Deep-Link von außen)
  //   2. gültiger location.state.page (History-Eintrag, Browser-Zurück)
  //   3. „overview"                (Fallback)
  // Der laufende page-State selbst ist Stufe 3 der Kette — er existiert beim
  // Mount noch nicht, wird aber vom Synchronisierungs-Effekt weiter unten
  // gegen den History-Eintrag gehalten, damit er nicht wieder verloren geht.
  //
  // Warum der History-State: der Effekt weiter unten entfernt `?page=` per
  // `replace` aus der URL (saubere Adresse). Der zurückbleibende Eintrag lautete
  // dadurch schlicht `/dashboard`, und ein Browser-Zurück von `/booking` landete
  // auf der Übersicht statt auf „Neue Sendung".
  const [page, setPage] = useState(() => waehleStartbereich(location));
  // Kopfsuche (Premium-Redesign): der gesuchte Eintrag, den der Zielbereich hervorhebt — auch, wenn die Suche auf
  // einer Seite außerhalb des Dashboards begann (DashboardLayout übergibt ihn; im Router-State steht nur der Verweis).
  const [sucheFokus, setSucheFokus] = useState(() => sucheUebernehmen(location.state?.sucheFokus));
  // Beenden eines laufenden Vorgangs beim bewussten Start einer neuen Sendung.
  const { clearFlow } = useShippingFlow();
  // Remount-Schlüssel für „Neue Sendung": jeder Klick auf den Navigationseintrag
  // erhöht ihn und erzwingt damit eine frische Instanz der Seite. Ohne ihn wäre
  // ein Klick bei bereits offener Seite ein No-Op — der lokale Formularzustand
  // bliebe stehen, obwohl der geteilte Vorgang gelöscht wurde.
  const [neueSendungKey, setNeueSendungKey] = useState(0);
  // Vorgang, der aus einer Glockenmeldung heraus direkt geöffnet werden soll.
  const [supportTicketId, setSupportTicketId] = useState(null);
  const [planId, setPlanId] = useState(() => waehleStartplan(location));
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Interner Verlassen-Guard (NewShipmentPage registriert hier eine Funktion,
  // die den ungespeicherten Dirty-State prüft). Nur relevant, solange
  // NewShipmentPage gemountet ist (page === "new").
  const leaveGuardRef = useRef(null);
  // Laufende Nummer der Sendungsabfragen — verwirft veraltete Antworten (siehe
  // reloadShipments). Wird von JEDEM Sendungsabruf hochgezählt, auch von fetchData.
  const shipmentsReq = useRef(0);
  const [shipments, setShipments] = useState([]);
  // Statusfilter der Rechnungen und die eine ausgewählte Sendung; beide leben wie der Kennzahlfilter im History-State.
  // `rechnungZiel` ist die Rechnung einer Benachrichtigung, die nach dem Laden hervorgehoben wird.
  const [startliste] = useState(() => waehleStartliste(location));
  const [invoicesFilter, setInvoicesFilter] = useState(startliste.status);
  const [sendungId, setSendungId] = useState(startliste.sendung);
  const [rechnungZiel, setRechnungZiel] = useState(startliste.rechnung);
  const [rechnungHinweis, setRechnungHinweis] = useState("");
  const rechnungen = useRechnungen(page === "invoices" ? invoicesFilter : "");
  const einzelne = useEinzelneSendung(page === "shipments" ? sendungId : null);
  // Paket F: der Buchungsrahmen des Kontos (GET /kunde/credit) — null ohne Antwort.
  const [credit, setCredit] = useState(null);
  // G2 (2026-10-27): die aktuell angebotenen Versanddienstleister (GET /kunde/carriers) — null ohne Antwort; die
  // Übersicht zeigt dann keine Carrierzeile, nie eine feste Liste.
  const [carrierPortfolio, setCarrierPortfolio] = useState(null);
  // G1/D7 (2026-10-27): Lager und Aufträge in der Übersicht — dieselbe Abfrage wie die Lagerübersicht, geladen,
  // sobald die Übersicht offen ist (siehe ladeLagerStand).
  const [lagerStand, setLagerStand] = useState({ status: "laden", stats: null, fehler: "" });
  const [loading, setLoading] = useState(true);
  // „Die Sendungen wurden mindestens EINMAL erfolgreich geladen." Erst danach
  // dürfen die KPI-Karten Zahlen zeigen — eine 0 wäre sonst nicht von einem
  // Ladefehler zu unterscheiden. Wird nie wieder auf false gesetzt: schlägt ein
  // späterer Refetch fehl, bleiben die zuletzt gültigen Werte stehen.
  const [shipmentsLoaded, setShipmentsLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  // ── Keyset-Pagination (Phase 1 Betriebsreife) ──────────────────────────────
  // Beide Listen werden seitenweise geladen (limit=50), die Rechnungen in hooks/useRechnungen.js. `…Cursor` ist der opake
  // nextCursor des Backends (null = Ende — auch bei einem alten Backend ohne
  // Pagination: dessen Antwort trägt kein nextCursor, ?? null macht daraus
  // „alles geladen", exakt das bisherige Verhalten). `shipmentsStats` ist das
  // serverseitige KPI-Aggregat über ALLE Sendungen; ohne (altes Backend) fällt
  // die Übersicht auf computeKpis über die geladenen Zeilen zurück.
  // Der Cursor wird NIE dekodiert oder interpretiert — nur opak zurückgereicht
  // (dieselbe Regel wie bei den Entwürfen, api/client.js getDrafts).
  const [shipmentsCursor, setShipmentsCursor] = useState(null);
  const [shipmentsStats, setShipmentsStats] = useState(null);
  const [shipmentsMoreLoading, setShipmentsMoreLoading] = useState(false);
  const [shipmentsMoreError, setShipmentsMoreError] = useState("");
  const [bookingToast, setBookingToast] = useState(false);
  // Adressbuch → „Neue Sendung": reiner Werte-Patch (s_*/r_*-Formfelder), KEINE
  // dauerhafte addressId-Referenz. Wird einmalig beim Mount von NewShipmentPage
  // angewendet und danach über onPrefillApplied hier zurückgesetzt.
  const [addressPrefill, setAddressPrefill] = useState(null);
  // Entwürfe → „Fortsetzen": vollständiger Formularentwurf-Snapshot (kind:"form",
  // sourceFormDraftId/-Revision, schemaVersion, formData). Wird einmalig beim
  // Mount von NewShipmentPage angewendet und danach über onResumeApplied
  // zurückgesetzt (gleiche Einmal-Semantik wie addressPrefill) — enthält bewusst
  // KEINE Preise/Tarife/Carrier/Shipment-ID.
  const [resumeDraft, setResumeDraft] = useState(null);
  // Lager/Auftrag → „Neue Sendung": derselbe Einmal-Mechanismus wie
  // addressPrefill, nur mit zusätzlicher Lagerabsicht. Der Wert trägt
  //   { form, inventory, notice }
  // — `form` ist ein gewöhnlicher Werte-Patch auf die bestehenden Felder,
  // `inventory` enthält AUSSCHLIESSLICH IDs und Mengen (keine Bestandswerte,
  // keine Preise), und `notice` ist der Hinweis, den die Seite anzeigt.
  // Wird beim Mount von NewShipmentPage genau einmal angewendet und danach hier
  // zurückgesetzt — ein späterer normaler Versand sieht davon nichts mehr.
  const [inventoryPrefill, setInventoryPrefill] = useState(null);
  // Einmaliger Startfilter für eine Lagerlistenseite (siehe navigateTo).
  // Trägt die Zielseite mit, damit ein Filter nicht versehentlich auf einer
  // anderen Seite landet, wenn der Nutzer zwischendurch woanders hinwechselt.
  const [inventoryFilter, setInventoryFilter] = useState(() => waehleStartfilter(location));
  // Die Adresse, aus der der Startfilter oben stammt. Der Effekt weiter unten
  // darf ihn beim ersten Lauf NICHT erneut setzen: die Zielseite hat ihn dann
  // bereits verbraucht und per onFilterApplied verworfen — ein zweites Setzen
  // holte ihn zurück und ein späterer Wechsel zurück auf die Seite filterte
  // erneut, ohne dass jemand danach gefragt hätte.
  const startSuche = useRef(location.search);
  // ── Kennzahlfilter der Sendungsliste (E1–E4, 2026-11-06) ───────────────────
  // `shipmentsKpi` ist der aktive Filter (null = alle Sendungen). Die gefilterte Liste hat EIGENE
  // Zustände und eine eigene Anfragefolge: Trefferzahl und Zeilen kommen aus GET /kunde/shipments?kpi=…
  // (serverseitig, alle Seiten), die ungefilterte Liste und die Übersichtsdaten bleiben unberührt.
  const navigationType = useNavigationType();
  const [shipmentsKpi, setShipmentsKpi] = useState(() => waehleStartKpi(location));
  const kpiReq = useRef(0);
  const [kpiListe, setKpiListe] = useState({ key: null, status: "idle", shipments: [], cursor: null, total: null });
  const [kpiMehrLaedt, setKpiMehrLaedt] = useState(false);
  const [kpiMehrFehler, setKpiMehrFehler] = useState("");

  // Rechnungen laden eigenständig: Ein langsamer oder fehlgeschlagener Rechnungsabruf hält die Sendungen nicht auf und
  // hat seinen eigenen Lade- und Fehlerzustand (Übersicht und Rechnungsliste).
  const ladeRechnungen = rechnungen.laden;
  const fetchData = useCallback(() => {
    setLoading(true);
    setLoadError("");
    ladeRechnungen();
    // Auch der vollständige Ladevorgang nimmt an der Sequenz teil, damit sich ein
    // gezielter Sendungs-Refetch und dieser Aufruf nicht gegenseitig überholen.
    const seq = ++shipmentsReq.current;
    const toErr = (r) => { const e = new Error(); e.status = r.status; return e; };
    // allSettled statt all: jede Quelle bekommt ihren eigenen Fehlerzustand.
    Promise.allSettled([
      // limit=50: Erstladung als Seite statt Vollabruf (Phase 1). Ein altes Backend
      // ignoriert den Parameter und liefert die Vollliste ohne nextCursor/stats —
      // beides wird unten skew-tolerant auf null abgebildet.
      apiFetch(`/kunde/shipments?limit=50`, { auth: true }).then(r => { if (!r.ok) throw toErr(r); return r.json(); }),
      // Paket F: der Buchungsrahmen. Still bei jedem Fehler (altes Backend ohne die Route, Netz):
      // die Übersicht zeigt dann einfach keinen Rahmen — kein Fehlerbanner, keine Vermutung.
      apiFetch(`/kunde/credit`, { auth: true }).then(r => { if (!r.ok) throw toErr(r); return r.json(); }),
      // G2: die angebotenen Versanddienstleister — fetchCarrierPortfolio wirft nie, ohne Antwort null.
      fetchCarrierPortfolio(),
    ]).then(([shipRes, creditRes, carrierRes]) => {
      setCredit(creditRes.status === "fulfilled" ? selectCredit(creditRes.value) : null);
      setCarrierPortfolio(carrierRes.status === "fulfilled" ? carrierRes.value : null);
      if (shipRes.status === "fulfilled") {
        if (seq === shipmentsReq.current) {
          setShipments(shipRes.value.shipments || []);
          setShipmentsCursor(shipRes.value.nextCursor ?? null);
          setShipmentsStats(shipRes.value.stats ?? null);
          setShipmentsMoreError("");
          setShipmentsLoaded(true);
        }
      } else if (!(shipRes.reason?.status === 401 || shipRes.reason?.status === 403)) {
        setLoadError("Die Sendungen konnten nicht geladen werden.");
      }
      setLoading(false);
    });
  }, [ladeRechnungen]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // ── Lager und Aufträge der Übersicht (G1/D7, 2026-10-27) ──────────────────
  // Dieselbe Abfrage wie die Lagerübersicht (GET /api/kunde/inventory/overview), jedes Mal, wenn die Übersicht
  // geöffnet wird — die Module der Übersicht laden selbst nichts. Eine verspätete Antwort nach dem Verlassen
  // verwirft der AbortController; der Fehlertext kommt aus derselben Übersetzung wie im Lager.
  const ladeLagerStand = useCallback((signal) => {
    setLagerStand((s) => ({ ...s, status: "laden", fehler: "" }));
    getInventoryOverview({ signal })
      .then(async (r) => {
        if (signal?.aborted) return;
        if (!r.ok) {
          const fehler = inventoryErrorText(await r.json().catch(() => null), INVENTORY_SNAPSHOT_TEXT.loadError);
          if (!signal?.aborted) setLagerStand({ status: "fehler", stats: null, fehler });
          return;
        }
        const stats = await r.json().catch(() => null);
        if (!signal?.aborted) setLagerStand({ status: "bereit", stats, fehler: "" });
      })
      .catch(() => {
        if (!signal?.aborted) setLagerStand({ status: "fehler", stats: null, fehler: INVENTORY_SNAPSHOT_TEXT.loadError });
      });
  }, []);

  useEffect(() => {
    if (page !== "overview") return undefined;
    const ac = new AbortController();
    ladeLagerStand(ac.signal);
    return () => ac.abort();
  }, [page, ladeLagerStand]);

  // ── Gezielter Sendungs-Refetch (nur /kunde/shipments) ──────────────────────
  // Quelle der vier KPI-Karten. Bewusst OHNE die Rechnungen: ein KPI-Refresh hat
  // mit dem Rechnungsbereich nichts zu tun und soll ihn nicht mitladen.
  //
  // `shipmentsReq` verhindert, dass eine langsamere ÄLTERE Antwort eine bereits
  // eingetroffene neuere überschreibt (Refetch beim Seitenwechsel kann sich mit
  // dem Monatswechsel-Refetch überlappen). Still bei Fehlern: die zuletzt
  // erfolgreich geladenen Werte bleiben stehen.
  const reloadShipments = useCallback(async () => {
    const seq = ++shipmentsReq.current;
    try {
      // Refetch als frische erste Seite: Liste, Cursor und Stats werden gemeinsam
      // zurückgesetzt — nachgeladene Seiten sind danach wieder über „Weitere
      // Sendungen laden" erreichbar. Die KPI bleiben korrekt, weil sie aus dem
      // stats-Aggregat über ALLE Zeilen kommen, nicht aus der sichtbaren Seite.
      const r = await apiFetch(`/kunde/shipments?limit=50`, { auth: true });
      if (!r.ok) return;
      const d = await r.json();
      if (seq !== shipmentsReq.current) return;   // veraltete Antwort verwerfen
      setShipments(d.shipments || []);
      setShipmentsCursor(d.nextCursor ?? null);
      setShipmentsStats(d.stats ?? null);
      setShipmentsMoreError("");
      setShipmentsLoaded(true);
    } catch { /* Netzwerkfehler: Anzeige unverändert lassen */ }
  }, []);

  // ── Nachladen weiterer Seiten (Phase 1) ────────────────────────────────────
  // Anfügen, nie ersetzen: der Kunde behält, was er sieht. Der Sequenzzähler
  // schützt gegen einen parallel laufenden Refetch — kommt der zuerst an, wird
  // die veraltete Nachladeantwort verworfen statt an die frische Seite gehängt.
  // Kein automatisches Nachladen, kein Scroll-Trigger: eine bewusste Aktion je
  // Seite (derselbe Grundsatz wie bei den Aufträgen, OrdersPage).
  const loadMoreShipments = useCallback(async () => {
    if (!shipmentsCursor || shipmentsMoreLoading) return;
    setShipmentsMoreLoading(true);
    setShipmentsMoreError("");
    const seq = shipmentsReq.current;
    try {
      const r = await apiFetch(`/kunde/shipments?limit=50&cursor=${encodeURIComponent(shipmentsCursor)}`, { auth: true });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (seq !== shipmentsReq.current) return;   // Refetch war schneller → verwerfen
      setShipments(prev => [...prev, ...(d.shipments || [])]);
      setShipmentsCursor(d.nextCursor ?? null);
      if (d.stats) setShipmentsStats(d.stats);
    } catch {
      if (seq === shipmentsReq.current)
        setShipmentsMoreError("Weitere Sendungen konnten nicht geladen werden. Bitte versuchen Sie es erneut.");
    } finally {
      setShipmentsMoreLoading(false);
    }
  }, [shipmentsCursor, shipmentsMoreLoading]);

  // ── Gefilterte Sendungsliste (E1–E4) ───────────────────────────────────────
  // Erste Seite eines Filters. Fail-closed: bestätigt die Antwort den Filter nicht (altes Backend ohne
  // ?kpi=), steht „Dieser Filter ist derzeit nicht verfügbar" statt einer ungefilterten Liste unter dem
  // Filtertitel. Ein Ladefehler ist ein Fehlerzustand, nie eine 0. `kpiReq` verwirft überholte Antworten
  // (Filterwechsel während des Ladens, Entfernen des Filters, Nachladen gegen Neuladen).
  const ladeKpiListe = useCallback(async (kpi) => {
    const seq = ++kpiReq.current;
    setKpiListe({ key: kpi, status: "loading", shipments: [], cursor: null, total: null });
    setKpiMehrFehler("");
    try {
      const r = await apiFetch(`/kunde/shipments?kpi=${encodeURIComponent(kpi)}&limit=50`, { auth: true });
      if (seq !== kpiReq.current) return;
      if (!r.ok) {
        // 401/403 behandelt apiFetch zentral (Abmeldung) — hier kein zweiter Fehlerweg.
        if (r.status !== 401 && r.status !== 403) setKpiListe((l) => (l.key === kpi ? { ...l, status: "error" } : l));
        return;
      }
      const d = await r.json();
      if (seq !== kpiReq.current) return;
      const total = Number(d?.filter?.total);
      if (!d || d.filter?.kpi !== kpi || !Number.isFinite(total)) {
        setKpiListe({ key: kpi, status: "unavailable", shipments: [], cursor: null, total: null });
        return;
      }
      setKpiListe({ key: kpi, status: "ready", shipments: d.shipments || [], cursor: d.nextCursor ?? null, total });
    } catch {
      if (seq === kpiReq.current) setKpiListe((l) => (l.key === kpi ? { ...l, status: "error" } : l));
    }
  }, []);

  // Weitere Seiten desselben Filters: der Cursor des Servers trägt den Filter mit, die Trefferzahl
  // kommt frisch aus der Antwort. Anfügen, nie ersetzen — wie in der ungefilterten Liste.
  const ladeMehrKpi = useCallback(async () => {
    const { key, cursor } = kpiListe;
    if (!key || !cursor || kpiMehrLaedt) return;
    setKpiMehrLaedt(true);
    setKpiMehrFehler("");
    const seq = kpiReq.current;
    try {
      const r = await apiFetch(`/kunde/shipments?kpi=${encodeURIComponent(key)}&limit=50&cursor=${encodeURIComponent(cursor)}`, { auth: true });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      if (seq !== kpiReq.current) return;
      const total = Number(d?.filter?.total);
      if (d?.filter?.kpi !== key || !Number.isFinite(total)) throw new Error("filter");
      setKpiListe((l) => (l.key === key
        ? { ...l, shipments: [...l.shipments, ...(d.shipments || [])], cursor: d.nextCursor ?? null, total }
        : l));
    } catch {
      if (seq === kpiReq.current) setKpiMehrFehler("Weitere Sendungen konnten nicht geladen werden. Bitte versuchen Sie es erneut.");
    } finally {
      setKpiMehrLaedt(false);
    }
  }, [kpiListe, kpiMehrLaedt]);

  // Genau EIN Weg lädt die gefilterte Liste: dieser Effekt (Klick, Filterwechsel, Zurück/Vor, Neuladen).
  useEffect(() => {
    if (page !== "shipments" || !shipmentsKpi) return;
    ladeKpiListe(shipmentsKpi);
  }, [page, shipmentsKpi, ladeKpiListe]);

  // „Filter entfernen" / „Alle Sendungen anzeigen": eine noch laufende Antwort gilt nicht mehr, die
  // ungefilterte erste Seite wird frisch geladen, und der Fokus geht auf die Seitenüberschrift (der
  // Knopf, der ihn hatte, verschwindet mit der Filterleiste). Der Filter verlässt auch den History-State
  // (Effekt unten) — er kehrt beim nächsten Rendern oder Neuladen nicht zurück.
  const entferneKennzahl = useCallback(() => {
    kpiReq.current++;
    setShipmentsKpi(null);
    setKpiListe({ key: null, status: "idle", shipments: [], cursor: null, total: null });
    setKpiMehrFehler("");
    reloadShipments();
    fokusAufSeitentitel();
  }, [reloadShipments]);

  // Der Filter auf eine einzelne Sendung lässt sich ebenso entfernen: danach steht die frische Gesamtliste da.
  const entferneEinzelne = useCallback(() => {
    setSendungId(null);
    reloadShipments();
    fokusAufSeitentitel();
  }, [reloadShipments]);

  // Die Rechnung einer Benachrichtigung: Steht sie nicht in den geladenen Zeilen, wird sie gesucht und hervorgehoben
  // in die Liste gestellt — auch, wenn sie inzwischen bezahlt ist oder auf einer Folgeseite steht.
  const findeRechnung = useRef(rechnungen.finden);
  findeRechnung.current = rechnungen.finden;
  const rechnungenBereit = rechnungen.status !== "loading" && rechnungen.sicht.status !== "loading";
  useEffect(() => {
    if (page !== "invoices" || !rechnungZiel || !rechnungenBereit) return undefined;
    let gilt = true;
    findeRechnung.current(rechnungZiel).then(
      (objekt) => {
        if (!gilt) return;
        setRechnungZiel(null);
        if (objekt) setSucheFokus({ art: "rechnung", id: rechnungZiel, objekt });
        else setRechnungHinweis("Die Rechnung aus der Benachrichtigung ist nicht in Ihrer Liste.");
      },
      () => {
        if (!gilt) return;
        setRechnungZiel(null);
        setRechnungHinweis("Die Rechnung aus der Benachrichtigung konnte nicht geladen werden. Bitte öffnen Sie sie in der Liste.");
      },
    );
    return () => { gilt = false; };
  }, [page, rechnungZiel, rechnungenBereit]);

  // ── Rückkehr auf die Übersicht ─────────────────────────────────────────────
  // DashboardPage bleibt beim internen Seitenwechsel gemountet (page-State, keine
  // Route). Ohne diesen Effekt zeigte die Übersicht nach einem Ausflug in
  // „Sendungen"/„Rechnungen" beliebig alte KPI. Der Vergleich mit der vorherigen
  // Seite verhindert eine doppelte Anfrage beim ersten Mount: dort ist
  // prevPage === page === "overview", und fetchData lädt ohnehin gerade.
  const prevPageRef = useRef(page);
  useEffect(() => {
    const prev = prevPageRef.current;
    prevPageRef.current = page;
    if (page === "overview" && prev !== "overview") reloadShipments();
  }, [page, reloadShipments]);

  // ── Monatswechsel in der Geschäftszeitzone ─────────────────────────────────
  // Bleibt das Dashboard über Mitternacht des Monatsersten geöffnet, ist die Karte
  // „Zugestellt" veraltet: das serverseitige Monatskennzeichen wurde für den ALTEN
  // Monat berechnet. Deshalb wird der fachliche Berliner Monat lokal beobachtet.
  //
  // Der Takt erzeugt KEINE Requests: er vergleicht zwei Zeichenketten. Erst wenn
  // sich der Monat tatsächlich ändert, wird EINMAL gezielt nachgeladen — und zwar
  // nur die Sendungen. Das ist ausdrücklich kein Polling: im Regelfall passiert
  // das genau einmal pro Monat.
  useEffect(() => {
    let last = businessMonthKey();
    const timer = setInterval(() => {
      const current = businessMonthKey();
      if (current && current !== last) {
        last = current;
        reloadShipments();
      }
    }, MONTH_WATCH_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [reloadShipments]);

  // Aktualisieren der Rechnungen ohne die Sendungen: Knopf und Auto-Aktualisierung der Rechnungsliste, dazu der Weg
  // aus „Mehrere Sendungen“ zurück (hooks/useRechnungen.js).
  const reloadInvoices = rechnungen.aktualisieren;

  // Aus „Mehrere Sendungen“ heraus wird im selben Dashboard gebucht: Beim Verlassen sind Sendungs- und Rechnungsliste
  // älter als die Buchung und werden einmal neu geholt (die Übersicht holt die Sendungen schon oben).
  const vorigeSeite = useRef(page);
  useEffect(() => {
    const prev = vorigeSeite.current;
    vorigeSeite.current = page;
    if (prev !== "shipmentplan" || page === "shipmentplan") return;
    if (page !== "overview") reloadShipments();
    reloadInvoices();
  }, [page, reloadShipments, reloadInvoices]);

  // Nach einer Stornierungsanfrage: betroffene Zeile optimistisch auf den
  // gemeldeten Cancellation-Status setzen (Button verschwindet sofort) und
  // anschließend die Liste mit dem Backend abgleichen (Serverwahrheit über
  // cancellation_status/cancellation_requested_at; keine rein lokale Wahrheit).
  // `shipmentId` ist der ConfidaraExpress-Sendungshandle (shipments.id) — derselbe
  // Wert, mit dem die Anfrage gestellt wurde.
  const anpasseEinzelne = einzelne.anpassen;
  const handleCancellationRequested = useCallback((shipmentId, patch) => {
    if (patch && patch.status) {
      const anpassen = (s) => (s.id === shipmentId
        ? { ...s, cancellation_status: patch.status, cancellation_requested_at: patch.requestedAt ?? s.cancellation_requested_at ?? null }
        : s);
      setShipments((prev) => prev.map(anpassen));
      setKpiListe((l) => ({ ...l, shipments: l.shipments.map(anpassen) }));
      anpasseEinzelne(anpassen);
    }
    fetchData();
    // Mit aktivem Kennzahlfilter auch dessen Liste mit dem Server abgleichen.
    if (shipmentsKpi) ladeKpiListe(shipmentsKpi);
  }, [fetchData, shipmentsKpi, ladeKpiListe, anpasseEinzelne]);

  // Show success toast when returning from a completed booking
  useEffect(() => {
    if (location.state?.justBooked) {
      setBookingToast(true);
      // Nur das verbrauchte `justBooked` entfernen — der Bereich und alle
      // übrigen State-Werte bleiben stehen. Ein `state: {}` löschte hier früher
      // auch den page-Marker und schickte ein späteres Browser-Zurück wieder
      // auf die Übersicht.
      const { justBooked, ...rest } = location.state;   // eslint-disable-line no-unused-vars
      navigate(location.pathname, { replace: true, state: rest });
      const t = setTimeout(() => setBookingToast(false), 5000);
      return () => clearTimeout(t);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Der aktuelle History-Eintrag trägt den Bereich ───────────────────────
     Die interne Navigation (`navigateTo`) setzt ausschließlich den lokalen
     page-State — sie fasst die History bewusst nicht an, denn `/dashboard`
     kennt keine Unterseiten-URLs (siehe CLAUDE.md, Navigationsmodell).
     Konsequenz vor diesem Fix: wer über die Sidebar von der Übersicht auf
     „Neue Sendung" wechselte, hinterließ einen History-Eintrag OHNE
     Bereichsangabe. Ein Browser-Zurück von `/booking` fiel damit auf die
     Übersicht zurück, obwohl der Kunde von seinen Angeboten kam.

     Dieser Effekt hält den aktuellen Eintrag nach — per `replace`, also ohne
     neuen Eintrag, ohne Adressänderung und ohne Remount. Er greift für JEDEN
     Weg in den Bereich: Sidebar, Glockenmeldung, Adressbuch, Entwürfe.

     Kein Kreislauf: geschrieben wird nur, wenn sich `state.page` tatsächlich
     unterscheidet, und die Abhängigkeit ist der page-State — nicht `location`.

     Gelesen wird der LIVE-Zustand aus `window.history.state.usr`, nicht aus dem
     `location`-Objekt des Renders: die beiden Effekte darüber (justBooked-Toast
     und ?page=-Bereinigung) ersetzen den Eintrag im selben Commit. Ein
     Closure-Wert wäre dann veraltet und würde ein soeben entferntes
     `justBooked` wieder hineinschreiben. */
  useEffect(() => {
    const aktuell = (typeof window !== "undefined" && window.history.state?.usr) || null;
    if (aktuell?.page === page) return;
    // Solange noch ein ?page=-Parameter in der Adresse steht, gehört der
    // Eintrag dem Effekt darunter — der schreibt den Bereich ohnehin mit.
    if (new URLSearchParams(window.location.search).get("page")) return;
    // `returnTarget` gehört ausschließlich zur Rückkehr in den Angebotsvergleich.
    // Verlässt der Kunde den Bereich, ist der Marker gegenstandslos und würde
    // sonst später fälschlich ein Replace statt eines Push auslösen.
    // Ebenso gehört `plan` nur zur Seite „Mehrere Sendungen“ (dort schreibt oeffneAuswahl ihn mit).
    const { returnTarget, plan: _plan, nummer: _nummer, dokumente: _dokumente, ...rest } = aktuell || {};   // eslint-disable-line no-unused-vars
    const naechster = page === "new" && returnTarget ? { ...rest, returnTarget, page } : { ...rest, page };
    // Der Pfad aus dem Router (relativ zu dessen Basis), nicht aus window.location: unter einer Router-Basis
    // (die Kundenbereich-Demo läuft unter /demo) setzte navigate die Basis sonst ein zweites Mal davor.
    navigate(location.pathname, { replace: true, state: naechster });
  }, [page]); // eslint-disable-line react-hooks/exhaustive-deps

  // Der Kennzahlfilter lebt im selben History-Eintrag wie der Bereich (E1–E4): Neuladen behält ihn,
  // „Filter entfernen" und jeder andere Bereich löschen ihn. Er steht nur bei „Sendungen" im Eintrag.
  // Läuft NACH dem Bereichs-Effekt darüber und liest wie dieser den LIVE-Zustand der History.
  useEffect(() => {
    const aktuell = (typeof window !== "undefined" && window.history.state?.usr) || {};
    const soll = page === "shipments" ? shipmentsKpi : null;
    if ((aktuell.kpi ?? null) === soll) return;
    if (new URLSearchParams(window.location.search).get("page")) return;
    const { kpi: _alt, ...rest } = aktuell;   // eslint-disable-line no-unused-vars
    navigate(location.pathname, { replace: true, state: soll ? { ...rest, kpi: soll } : rest });
  }, [page, shipmentsKpi]); // eslint-disable-line react-hooks/exhaustive-deps

  // Browser-Zurück/-Vor INNERHALB von /dashboard gibt es nur über Sprünge in eine gefilterte Liste (eigener Eintrag,
  // siehe oeffneKennzahl und oeffneGefiltert): der Eintrag bringt Bereich und Filter zurück. Die übrige interne Navigation
  // legt weiterhin keine Einträge an.
  useEffect(() => {
    if (navigationType !== "POP") return;
    if (new URLSearchParams(location.search).get("page")) return;   // gehört dem ?page=-Effekt
    const st = location.state || {};
    if (DASHBOARD_PAGES.includes(st.page) && st.page !== page) setPage(st.page);
    setShipmentsKpi(st.page === "shipments" && isShipmentKpiKey(st.kpi) ? st.kpi : null);
    const l = waehleStartliste(location);
    setInvoicesFilter(l.status);
    setSendungId(l.sendung);
    setPlanId(waehleStartplan(location));
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Startansicht des aktuellen Eintrags. Geschlossene Dokumente öffnen sich beim Neuladen nicht erneut.
  const startansicht = waehleStartansicht(location);
  const entferneStartDokumente = useCallback(() => {
    const { dokumente: _dokumente, ...rest } = window.history.state?.usr || {};   // eslint-disable-line no-unused-vars
    navigate("/dashboard", { replace: true, state: rest });
  }, [navigate]);

  // Navigate from calculator route back into dashboard pages
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const p = params.get("page");
    if (p && DASHBOARD_PAGES.includes(p)) {
      setPage(p);
      // Deep-Link aus einer Glockenmeldung: die Ticket-ID wird als geprüfte
      // Ganzzahl übernommen und der Query-Param anschließend wie bisher entfernt.
      const ticket = parseInt(params.get("ticket"), 10);
      setSupportTicketId(Number.isInteger(ticket) && ticket > 0 ? ticket : null);
      // „Alle Bewegungen anzeigen" von der Artikeldetailseite: sie ist eine
      // eigene Route und kann navigateTo nicht aufrufen, gibt den Artikelfilter
      // deshalb in der Query mit. Er läuft danach durch denselben einmaligen
      // Startfilter-Weg wie jeder andere Filter aus der Lagerübersicht.
      // Beim ERSTEN Lauf steht derselbe Filter bereits im Anfangszustand
      // (waehleStartfilter) — hier nur noch für spätere Adressänderungen.
      if (location.search !== startSuche.current) setInventoryFilter(waehleStartfilter(location));
      // Die URL wird wie bisher bereinigt — der Bereich wandert dabei in den
      // History-State des ERSETZTEN Eintrags. Vorhandene State-Werte bleiben
      // erhalten (Spread), damit z. B. `justBooked` nicht verloren geht.
      // `replace` löst keine zusätzliche Navigation aus: derselbe Pfad, kein
      // neuer Eintrag, kein erneutes Feuern dieses Effekts (location.search
      // wird von "?page=…" zu "" — genau einmal).
      // Kennzahlfilter (E1–E4): nur mit ?page=shipments und nur einer der vier Schlüssel.
      const kpi = p === "shipments" && isShipmentKpiKey(params.get("kpi")) ? params.get("kpi") : null;
      setShipmentsKpi(kpi);
      const l = waehleStartliste(location);
      setInvoicesFilter(l.status);
      setSendungId(l.sendung);
      setRechnungZiel(l.rechnung);
      const { kpi: _altKpi, ...altState } = location.state || {};   // eslint-disable-line no-unused-vars
      const { nummer } = waehleStartansicht(location);
      if (nummer) altState.nummer = nummer;   // die Trackingnummer eines Links wandert mit in den Eintrag
      navigate("/dashboard", { replace: true, state: kpi ? { ...altState, page: p, kpi } : { ...altState, page: p } });
    }
  }, [location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  // Statusfilter der Rechnungen und ausgewählte Sendung im selben History-Eintrag wie der Bereich: Neuladen und
  // Zurück behalten sie, jeder andere Bereich löscht sie. Läuft nach dem ?page=-Effekt, der die Adresse bereinigt.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("page")) return;
    const aktuell = (typeof window !== "undefined" && window.history.state?.usr) || {};
    const status = page === "invoices" && invoicesFilter ? invoicesFilter : null;
    const sendung = page === "shipments" && sendungId ? sendungId : null;
    if ((aktuell.status ?? null) === status && (aktuell.sendung ?? null) === sendung) return;
    const { status: _status, sendung: _sendung, ...rest } = aktuell;   // eslint-disable-line no-unused-vars
    navigate(location.pathname, { replace: true, state: { ...rest, ...(status ? { status } : {}), ...(sendung ? { sendung } : {}) } });
  }, [page, invoicesFilter, sendungId, location.search]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Versand-Prefill aus den Lager-DETAILseiten ────────────────────────────
  // Die beiden Detailseiten laufen als echte Routen im DashboardLayout und
  // können den Prefill-State dieser Komponente nicht direkt setzen. Sie geben
  // ihn deshalb im History-State mit — dieselbe Mechanik, mit der DashboardPage
  // seinen Bereich ohnehin transportiert.
  //
  // Genau EINMAL lesen und SOFORT aus der History entfernen: bliebe er im
  // Eintrag stehen, würde ein späteres Browser-Zurück denselben Prefill erneut
  // anwenden — genau das darf nicht passieren (der Prefill ist eine einmalige
  // Übergabe, kein Zustand).
  useEffect(() => {
    const mitgegeben = location.state?.inventoryPrefill;
    if (!mitgegeben) return;
    setInventoryPrefill(mitgegeben);
    setPage("new");
    const { inventoryPrefill: _weg, ...rest } = location.state || {};
    navigate("/dashboard", { replace: true, state: { ...rest, page: "new" } });
  }, [location.state]); // eslint-disable-line react-hooks/exhaustive-deps

  // Führt eine interne Zielnavigation tatsächlich aus (Seite/Route/Logout).
  const performNav = (target) => {
    if (!target) return;
    setSidebarOpen(false);
    if (target.type === "logout") { logout(); navigate("/login"); return; }
    if (target.type === "route") { navigate(target.path, target.state ? { state: target.state } : undefined); return; }
    if (target.page === "calculator") { navigate("/calculator"); return; }
    // Eine Navigation räumt die Hervorhebung eines Suchtreffers ab; die Kopfsuche setzt sie über ihr onCommit neu.
    setSucheFokus(null);
    // Ein Kennzahlfilter gilt nur für den Weg über die Karte; jede andere Navigation zeigt alle Sendungen.
    setShipmentsKpi(null);
    // Ebenso der Rechnungsfilter und die einzelne Sendung; oeffneGefiltert setzt sie über onCommit neu.
    setInvoicesFilter("");
    setSendungId(null);
    setRechnungZiel(null);
    setRechnungHinweis("");
    setPlanId(null);
    setPage(target.page);
    // Folgeaktion, die an GENAU dieses Ziel gebunden ist (App-Eintrag → Karte).
    // Sie läuft erst hier, wenn die Navigation wirklich stattfindet — auch nach
    // bestätigtem Verlassen-Dialog; ein verworfenes Ziel löst sie nie aus.
    if (target.onCommit) target.onCommit();
  };

  // Navigation aus einer Glockenmeldung: Zielseite plus optionaler Deep-Link.
  // Das Ziel wird von der Glocke ausschließlich aus Typ und Entitäts-ID
  // abgeleitet — es wird nie eine URL aus einem Serverpayload geöffnet.
  const navigateFromNotification = (target, extra = {}) => {
    if (target === "support") setSupportTicketId(extra.ticket || null);
    if (target === "invoices") { oeffneGefiltert("invoices", { status: extra.status, rechnung: extra.invoice }); return; }
    navigateTo(target);
  };

  // Sprung in eine Liste mit festem Ausschnitt: offene Rechnungen aus der Übersicht, die Rechnung einer
  // Benachrichtigung, genau eine Sendung. Derselbe Weg wie jede Navigation (Verlassen-Schutz), aber mit eigenem
  // History-Eintrag, damit Browser-Zurück an den Ausgangspunkt führt.
  const oeffneGefiltert = (ziel, { status = "", sendung = null, rechnung = null } = {}) => {
    const filter = ziel === "invoices" && isInvoiceFilter(status) ? status : "";
    const id = ziel === "shipments" ? shipmentIdOf(sendung) : null;
    navigateTo(ziel, null, () => {
      setInvoicesFilter(filter);
      setSendungId(id);
      setRechnungZiel(ziel === "invoices" ? shipmentIdOf(rechnung) : null);
      const { kpi: _kpi, plan: _plan, status: _status, sendung: _sendung, ...rest } = (typeof window !== "undefined" && window.history.state?.usr) || {};   // eslint-disable-line no-unused-vars
      navigate(location.pathname, { replace: page === ziel, state: { ...rest, page: ziel, ...(filter ? { status: filter } : {}), ...(id ? { sendung: id } : {}) } });
    });
  };

  // Interne Seitennavigation. Verlässt der Nutzer „Neue Sendung" mit
  // ungespeicherten Angaben, fängt der registrierte Guard die Navigation ab
  // (Dialog). Bei gleicher Zielseite (kein Verlassen) und ohne Guard: direkt.
  // Der optionale zweite Parameter ist ein EINMALIGER Startfilter für die
  // Zielseite („Alle anzeigen" aus der Lagerübersicht). Er ist bewusst kein
  // Bestandteil des Navigationsmodells: `page` bleibt der einzige Zustand, die
  // URL ändert sich nicht, und die Zielseite verbraucht den Filter genau einmal —
  // exakt das Muster, das der Adressbuch-Prefill seit jeher nutzt.
  // Der dritte, ebenso optionale Parameter ist eine Folgeaktion des Ziels; sie
  // reist im Zielobjekt durch den Guard und läuft in performNav (siehe dort).
  const navigateTo = (id, filter = null, onCommit = null) => {
    const target = { type: "page", page: id, onCommit };
    if (page === "new" && id !== "new" && leaveGuardRef.current && leaveGuardRef.current(target)) return;
    setInventoryFilter(filter ? { page: id, filter } : null);
    // „Neue Sendung" aus der Navigation heißt: NEUER Vorgang. Ein noch laufender
    // wird beendet und die Seite frisch montiert.
    //
    // Zwei Dinge sind dafür nötig, und beide einzeln reichen nicht:
    //   • clearFlow() leert den Context — sonst holte der Mount-once-
    //     Initialisierer von NewShipmentPage den alten Vorgang zurück.
    //   • der Remount-Schlüssel erzwingt eine neue Instanz — steht `page`
    //     bereits auf „new", ist setPage("new") ein No-Op, die Seite bleibt
    //     gemountet und ihr LOKALER State (Formular, Angebote, Auswahl) überlebt
    //     das Leeren des Contexts unbeschadet. Dieselbe Falle ist beim
    //     Entwurfsspeichern dokumentiert.
    //
    // Der Weg aus der Buchung zurück zu den Angeboten läuft NICHT hierüber
    // (BookingPage navigiert direkt mit `state.page`), bleibt also unberührt.
    if (id === "new") {
      clearFlow();
      setNeueSendungKey((k) => k + 1);
    }
    performNav(target);
  };

  // „Alle anzeigen" im Detailfenster einer Kennzahlkarte → „Sendungen" mit genau ihrem Filter (E1–E4; bis
  // 2026-11-06 der Klick auf die Karte selbst). Anders als die übrige interne Navigation legt dieser Schritt einen
  // eigenen History-Eintrag an: Browser-Zurück führt aus der gefilterten Liste auf die Übersicht zurück. Die Karten
  // stehen nur auf der Übersicht — kein Verlassen-Dialog nötig.
  const oeffneKennzahl = (kpi) => {
    if (!isShipmentKpiKey(kpi)) return;
    setSidebarOpen(false);
    setSucheFokus(null);
    setInventoryFilter(null);
    setShipmentsKpi(kpi);
    setPage("shipments");
    const aktuell = (typeof window !== "undefined" && window.history.state?.usr) || {};
    navigate(location.pathname, { state: { ...aktuell, page: "shipments", kpi } });
  };

  // „Mehrere Sendungen“ (2026-12-27): aus dem Paketvergleich oder dem Hinweis über der Sendungsliste. Ein eigener
  // History-Eintrag wie bei den Kennzahlen: Browser-Zurück führt zu den Angeboten zurück, Neuladen behält die Auswahl.
  const oeffneAuswahl = (plan) => {
    setSidebarOpen(false);
    setSucheFokus(null);
    setInventoryFilter(null);
    setShipmentsKpi(null);
    setPlanId(plan || null);
    setPage("shipmentplan");
    const { kpi: _kpi, plan: _plan, ...aktuell } = (typeof window !== "undefined" && window.history.state?.usr) || {};   // eslint-disable-line no-unused-vars
    navigate(location.pathname, { state: { ...aktuell, page: "shipmentplan", ...(plan ? { plan } : {}) } });
  };

  // Detailfenster der Kennzahlen (2026-11-07): Seine Antwort trägt das Aggregat aus DEMSELBEN Datenbankstand wie seine
  // Trefferzahl (kpiFensterStats hat es vollständig und gleich geprüft). Die Karten übernehmen es — Karte und Fenster
  // zeigen damit dieselbe, aktuelle Zahl.
  const uebernehmeKennzahlStand = useCallback((stats) => { if (stats) setShipmentsStats(stats); }, []);

  // Logout ebenfalls durch den Guard (ungespeicherte Angaben in „Neue Sendung").
  const requestLogout = () => {
    const target = { type: "logout" };
    if (page === "new" && leaveGuardRef.current && leaveGuardRef.current(target)) return;
    performNav(target);
  };

  // Stabile Registrierungsfunktion → NewShipmentPage registriert den Guard genau
  // EINMAL (nicht bei jedem Render neu). Deregistrierung erfolgt über den
  // Effekt-Cleanup beim Unmount (fn = null).
  const registerLeaveGuard = useCallback((fn) => { leaveGuardRef.current = fn; }, []);

  // Lager/Auftrag → „Neue Sendung". Bewusst DERSELBE Weg wie beim Adressbuch:
  // Prefill setzen, dann navigateTo("new"). Es gibt keinen zweiten
  // Versandeinstieg und keine zweite Formularlogik — der Lagerbereich reicht
  // nur Werte an den bestehenden Prozess weiter.
  const applyInventoryPrefill = useCallback((payload) => {
    if (!payload || !payload.inventory) return;
    setInventoryPrefill(payload);
    navigateTo("new");
    // navigateTo ist innerhalb dieses Renders stabil (setPage/navigate);
    // die Abhängigkeit bleibt bewusst leer wie bei registerLeaveGuard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // „Clean Executive Logistics": EINE gemeinsame Shell für alle eingeloggten
  // Kundenseiten. Die früheren seitenabhängigen Hintergrund-Scopes
  // (dashboard-vapor / -soft-premium / -neutral-premium / -profile-premium)
  // sind entfallen — .app-shell trägt die ruhige Grundfläche überall gleich.

  // EIN Utility-Cluster für alle Seitenköpfe des Kundenbereichs — Glocke und
  // Benutzerchip stehen dadurch auf jeder Unterseite an derselben Stelle.
  // Ein Treffer der Kopfsuche führt in seinen Bereich — über denselben Weg (und denselben Verlassen-Dialog) wie die
  // Navigation; hervorgehoben wird er erst, wenn die Navigation wirklich stattfindet.
  const sucheOeffnen = (fokus, ziel) => {
    if (!fokus || !ziel) return;
    navigateTo(ziel, null, () => setSucheFokus(fokus));
  };
  const kopfSuche = (
    <>
      <KundenSuche nutzerId={user?.id ?? null} onOeffnen={sucheOeffnen} />
      <KopfsucheKnopf nutzerId={user?.id ?? null} onOeffnen={sucheOeffnen} ort="kopf" />
    </>
  );

  const utilityCluster = (
    <UtilityCluster>
      {kopfSuche}
      <NotificationBell variant="page" navigateTo={navigateFromNotification} />
      {/* Profilmenü (2026-11-08): dieselbe Seitennavigation samt Verlassen-Schutz und derselbe Abmeldeweg wie die Sidebar. */}
      <UserChip user={user} onNavigate={navigateTo} onLogout={requestLogout} />
    </UtilityCluster>
  );

  return (
    // Der Provider umschließt die gesamte Shell: Zustand und Polling des
    // Benachrichtigungscenters laufen genau EINMAL, unabhängig davon, wie viele
    // Glockenknöpfe darin gerendert werden.
    <NotificationsProvider>
    <div className="app-shell">
      <DashboardSidebar
        page={page === "shipmentplan" ? "new" : page}
        navigateTo={navigateTo}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        onLogout={requestLogout}
      />
      <main className="main-content">
        <div className="mobile-topbar">
          {/* Betreiberentscheidung 2026-10-17: links das Hamburger-Symbol statt des
              Textknopfs „Menü“ — derselbe zugängliche Name, dazu aria-expanded und
              aria-controls auf den Drawer. */}
          <button
            type="button"
            className="hamburger-btn"
            aria-label="Menü – Navigation öffnen"
            title="Menü – Navigation öffnen"
            aria-expanded={sidebarOpen}
            aria-controls={SIDEBAR_NAV_ID}
            onClick={() => setSidebarOpen(true)}
          >
            <Icon n="menu" s={ICON_SIZE.lg} />
          </button>
          <BrandLogo variant="signet" tone="standard" className="topbar-brand" />
          {/* Menü, Marke, Suche, Mitteilungen. Unterhalb von 860 px ist die
              Topbar der EINE mobile Mount von „Mitteilungen" auf JEDER Seite, auch
              auf der Übersicht: seit dem Redesign (2026-10) läuft auch deren
              Utility-Zeile über den gemeinsamen Seitenkopf, der sich dort
              ausblendet. So ist in jeder Kombination aus Seite und Viewport genau
              EIN Einstieg sichtbar. */}
          <div className="topbar-right">
            <KopfsucheKnopf nutzerId={user?.id ?? null} onOeffnen={sucheOeffnen} ort="leiste" />
            <NotificationBell variant="topbar" navigateTo={navigateFromNotification} />
          </div>
        </div>

        {bookingToast && (
          <div className="alert-wrapper">
            <div className="alert alert-success">
              Sendung erfolgreich gebucht! Ihre Sendungsliste wurde aktualisiert.
            </div>
          </div>
        )}

        {/* F5: Ohne Liste trägt der Fehlerzustand der Liste (Sendungen) bzw. des Moduls (Übersicht) die Meldung samt
            „Erneut versuchen“; das Band stünde sonst doppelt da. */}
        {loadError && !(page === "shipments" && shipments.length === 0) && !(page === "overview" && shipments.length === 0) && (
          <div className="alert-wrapper">
            <div className="alert alert-error" role="alert">
              {loadError}{" "}
              <button type="button" className="btn btn-link btn-sm" onClick={fetchData}>Erneut laden</button>
            </div>
          </div>
        )}

        {/* Offline-/Versionshinweis. Im Bereich „Neue Sendung" kein
            Versionshinweis: der Vorgang lebt nur im Speicher des Tabs. */}
        <AppStatusNotice suppressUpdate={updateNoticeSuppressed({ page })} />

        {/* Der Utility-Cluster (Glocke + Benutzerchip) sitzt seit Paket A,
            Phase 3 IM Seitenkopf statt als freischwebender Mount darüber.
            Unterhalb von 860 px blendet er sich aus — dort trägt die Topbar
            die Glocke, und ein zweiter Chip wäre eine doppelte Identität. */}
        <ContentErrorBoundary key={page}>
        {PAGE_HEADERS[page] && (
          <DashboardSectionHeader
            eyebrow={PAGE_HEADERS[page].eyebrow}
            title={PAGE_HEADERS[page].title}
            subtitle={PAGE_HEADERS[page].subtitle}
            utility={utilityCluster}
          />
        )}

        {page === "overview" && (
          <Overview
            user={user}
            shipments={shipments}
            invoices={rechnungen.alle}
            invoiceSummary={rechnungen.summary}
            invoicesStatus={rechnungen.status}
            onInvoicesRetry={ladeRechnungen}
            credit={credit}
            serverStats={shipmentsStats}
            loading={loading}
            kpisReady={shipmentsLoaded}
            onNewShipment={() => navigateTo("new")}
            onAllShipments={() => navigateTo("shipments")}
            onOpenKpi={oeffneKennzahl}
            onKpiStand={uebernehmeKennzahlStand}
            shipmentsError={loadError}
            onShipmentsRetry={fetchData}
            onAllInvoices={() => navigateTo("invoices")}
            onOpenInvoices={(status) => oeffneGefiltert("invoices", { status })}
            onOpenShipment={(id) => oeffneGefiltert("shipments", { sendung: id })}
            onLogout={requestLogout}
            onNotificationNav={navigateFromNotification}
            onNavigate={navigateTo}
            carriers={carrierPortfolio}
            lagerStand={lagerStand}
            onLagerRetry={() => ladeLagerStand()}
            suche={kopfSuche}
          />
        )}

        {page === "new" && (
          <div className="page-body">
            <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
              <NewShipmentPage
                key={neueSendungKey}
                prefillAddress={addressPrefill}
                onPrefillApplied={() => setAddressPrefill(null)}
                prefillInventory={inventoryPrefill}
                onInventoryPrefillApplied={() => setInventoryPrefill(null)}
                resumeDraft={resumeDraft}
                onResumeApplied={() => setResumeDraft(null)}
                registerLeaveGuard={registerLeaveGuard}
                commitLeave={performNav}
                onOpenPlan={oeffneAuswahl}
              />
            </Suspense>
          </div>
        )}

        {page === "shipmentplan" && (
          <div className="page-body">
            <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
              <ShipmentPlanPage planId={planId} onOpenPlan={oeffneAuswahl}
                onNewShipment={() => navigateTo("new")} onShipments={() => navigateTo("shipments")} />
            </Suspense>
          </div>
        )}

        {page === "addressbook" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <AddressBookPage
              utility={utilityCluster}
              initialFilter={inventoryFilter?.page === "addressbook" ? inventoryFilter.filter : null}
              onFilterApplied={() => setInventoryFilter(null)}
              onUseForNewShipment={(patch) => { setAddressPrefill(patch); navigateTo("new"); }}
              sucheFokus={sucheFokus?.art === "adresse" ? sucheFokus : null}
            />
          </Suspense>
        )}

        {page === "drafts" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <DraftsPage
              utility={utilityCluster}
              onNewShipment={() => navigateTo("new")}
              onResumeFormDraft={(payload) => { setResumeDraft(payload); navigateTo("new"); }}
            />
          </Suspense>
        )}

        {page === "shipments" && sendungId && (
          <ShipmentsList
            key="einzelne"
            shipments={einzelne.shipments}
            loading={einzelne.status === "loading"}
            loadError={einzelne.status === "error" ? SHIPMENT_FILTER_TEXT.fehler : ""}
            onRetry={einzelne.laden}
            onNewShipment={() => navigateTo("new")}
            onCancellationRequested={handleCancellationRequested}
            einzelFilter={{ id: sendungId, status: einzelne.status }}
            onClearEinzel={entferneEinzelne}
          />
        )}
        {page === "shipments" && !sendungId && (
          // Mit Kennzahlfilter zeigt dieselbe Liste die gefilterten Zeilen des Servers — Tracking,
          // Dokumente und Stornierung bleiben dieselben Funktionen (E1–E4).
          <ShipmentsList
            shipments={shipmentsKpi ? kpiListe.shipments : shipments}
            loading={shipmentsKpi ? (kpiListe.key !== shipmentsKpi || kpiListe.status === "loading") : loading}
            loadError={shipmentsKpi ? (kpiListe.status === "error" ? KPI_TEXT.loadError : "") : loadError}
            onRetry={shipmentsKpi ? () => ladeKpiListe(shipmentsKpi) : fetchData}
            onNewShipment={() => navigateTo("new")}
            onCancellationRequested={handleCancellationRequested}
            hasMore={shipmentsKpi ? (kpiListe.status === "ready" && !!kpiListe.cursor) : !!shipmentsCursor}
            loadingMore={shipmentsKpi ? kpiMehrLaedt : shipmentsMoreLoading}
            loadMoreError={shipmentsKpi ? kpiMehrFehler : shipmentsMoreError}
            onLoadMore={shipmentsKpi ? ladeMehrKpi : loadMoreShipments}
            kpiFilter={shipmentsKpi
              ? { key: shipmentsKpi, status: kpiListe.key === shipmentsKpi ? kpiListe.status : "loading", total: kpiListe.total }
              : null}
            onClearKpi={entferneKennzahl}
            fokus={sucheFokus?.art === "sendung" ? sucheFokus : null}
            hinweis={shipmentsKpi ? null : <OpenPlansNotice onOpenPlan={oeffneAuswahl} />}
            startDokumente={startansicht.dokumente}
            onStartDokumenteZu={entferneStartDokumente}
          />
        )}

        {/* Kein .page-body-Wrapper: TrackingPage bringt mit .page-with-navbar
            bereits einen eigenen Seiten-Wrapper mit. Als direktes Kind von
            .main-content greift automatisch die bestehende Regel
            „.main-content > .page-with-navbar" (dashboard.css) — dieselbe,
            die CalculatorPage im DashboardLayout schon nutzt. Kein eigener
            PAGE_HEADERS-Eintrag: TrackingPage rendert ihre Überschrift selbst
            (sonst doppelter Seitenkopf, wie bei Übersicht/Profil). Backend-/
            Tracking-Logik unverändert — TrackingPage ruft weiterhin den
            öffentlichen, nicht authentifizierten Endpunkt auf. */}
        {page === "tracking" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <TrackingPage utility={utilityCluster} schnellwahl={trackingQuickPick(shipments)} startNummer={startansicht.nummer} />
          </Suspense>
        )}

        {page === "invoices"  && (
          <InvoicesList
            sicht={rechnungen.sicht}
            alle={rechnungen.alle}
            alleStatus={rechnungen.status}
            summary={rechnungen.summary}
            error={rechnungen.fehler}
            filter={invoicesFilter}
            onFilter={(status) => { setSucheFokus(null); setRechnungHinweis(""); setInvoicesFilter(status); }}
            hinweis={rechnungHinweis}
            onReload={reloadInvoices}
            refreshError={rechnungen.refreshError}
            onRetry={rechnungen.wiederholen}
            loadingMore={rechnungen.mehrLaedt}
            loadMoreError={rechnungen.mehrFehler}
            onLoadMore={rechnungen.mehrLaden}
            fokus={sucheFokus?.art === "rechnung" ? sucheFokus : null}
          />
        )}
        {page === "support" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <SupportRequestsView
              utility={utilityCluster}
              initialTicketId={supportTicketId}
              onTicketConsumed={() => setSupportTicketId(null)}
            />
          </Suspense>
        )}

        {page === "profile"   && <Profile user={user} utility={utilityCluster} />}

        {/* ── Lager & Aufträge ──────────────────────────────────────────────
            Fünf Bereiche, ein Muster: jede Seite bringt ihren eigenen
            <PageHeader> mit und läuft durch .page-body — deshalb wird sie hier
            NICHT zusätzlich gewickelt (sonst doppelter Rahmen, wie bei
            Adressbuch und Entwürfen).

            „Artikel versenden" und „Versand vorbereiten" setzen den
            Versand-Prefill und wechseln auf „Neue Sendung" — exakt derselbe
            Weg, den das Adressbuch seit jeher nimmt. Es entsteht kein zweiter
            Versandprozess. */}
        {page === "inventory" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <InventoryOverviewPage
              utility={utilityCluster}
              onNavigate={navigateTo}
              onNewShipment={() => navigateTo("new")}
            />
          </Suspense>
        )}
        {page === "products" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <ProductsPage
              utility={utilityCluster}
              onShipProduct={applyInventoryPrefill}
              initialFilter={inventoryFilter?.page === "products" ? inventoryFilter.filter : null}
              onFilterApplied={() => setInventoryFilter(null)}
            />
          </Suspense>
        )}
        {page === "stock" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <StockPage
              utility={utilityCluster}
              onNavigate={navigateTo}
              initialFilter={inventoryFilter?.page === "stock" ? inventoryFilter.filter : null}
              onFilterApplied={() => setInventoryFilter(null)}
            />
          </Suspense>
        )}
        {page === "orders" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <OrdersPage
              utility={utilityCluster}
              onNavigate={navigateTo}
              onPrepareShipment={applyInventoryPrefill}
              initialFilter={inventoryFilter?.page === "orders" ? inventoryFilter.filter : null}
              onFilterApplied={() => setInventoryFilter(null)}
            />
          </Suspense>
        )}
        {page === "deliverynotes" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <DeliveryNotesPage utility={utilityCluster} onNavigate={navigateTo} />
          </Suspense>
        )}
        {page === "movements" && (
          <Suspense fallback={<div className="loading-center"><span className="spinner spinner-dark" /></div>}>
            <MovementsPage
              utility={utilityCluster}
              onNavigate={navigateTo}
              onOpenShipment={(id) => oeffneGefiltert("shipments", { sendung: id })}
              initialFilter={inventoryFilter?.page === "movements" ? inventoryFilter.filter : null}
              onFilterApplied={() => setInventoryFilter(null)}
            />
          </Suspense>
        )}
        </ContentErrorBoundary>

        {/* Ein Footer für ALLE Kundenseiten. Die Übersicht trug bis hierher
            stattdessen eine werbliche Selbstbeschreibung statt eines Footers;
            die ist ersatzlos entfallen. */}
        <LegalLinks />
      </main>
    </div>
    {/* Vereinbarung zur Auftragsverarbeitung: eine Schranke für Aufträge, Lieferscheine und Kontakte. */}
    <AvvSchranke />
  </NotificationsProvider>
  );
}
