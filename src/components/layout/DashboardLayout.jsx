import React, { useState } from "react";
import { Outlet, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { DashboardSidebar, SIDEBAR_NAV_ID } from "./DashboardSidebar";
import { DashboardSectionHeader } from "./DashboardSectionHeader";
import { LegalLinks } from "./LegalLinks";
import { NotificationsProvider } from "../../context/NotificationsContext";
import { NotificationBell } from "../notifications/NotificationBell";
import { UtilityCluster } from "../ui/PageHeader";
import { UserChip } from "../ui/UserChip";
import { BrandLogo } from "../ui/BrandLogo";
import { Icon, ICON_SIZE } from "../ui/Icon";
import { ContentErrorBoundary } from "../common/ContentErrorBoundary";
import { AppStatusNotice } from "../common/AppStatusNotice";
import { updateNoticeSuppressed } from "../../utils/appVersionCheck.mjs";
import { dashboardRouteTarget } from "../../utils/dashboardRouteTarget.mjs";
import { useCeBereich } from "../../hooks/useCeBereich";
import { KundenSuche } from "./KundenSuche";
import { KopfsucheKnopf } from "./KopfsucheKnopf";
import { sucheUebergeben } from "../../utils/kundenSuche.mjs";

// Seitenköpfe der beiden route-basierten Versandseiten (Paket B) — dasselbe
// Prinzip wie PAGE_HEADERS in DashboardPage.jsx, nur für die zwei Seiten, die
// über echte Routen statt page-State laufen. Eyebrow "Versand" einheitlich
// über den ganzen Versandprozess (Preisrechner, Buchung).
const ROUTE_HEADERS = {
  calculator: {
    eyebrow: "Versand",
    title: "Versandkostenrechner",
    subtitle: "Preise der Versanddienstleister für Ihre Sendung vergleichen.",
  },
  booking: {
    eyebrow: "Versand",
    title: "Sendung buchen",
    subtitle: "Angaben prüfen, dann verbindlich buchen.",
    // Titel und Untertitel auf der Achse der zentrierten Buchungsspalte (Feinschliff 2026-10);
    // die Utility-Zeile bleibt am gemeinsamen Rahmen.
    className: "ce-page-header--booking",
  },
};

export function DashboardLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Premium-Redesign Etappe 1: Bereichs-Scope des Kundenbereichs (hooks/useCeBereich.js).
  useCeBereich("kunde");
  // Phase 1 (Thema 6, Variante A): auf der Erfolgsseite der Buchung zeigt der Seitenkopf nur die Werkzeugzeile —
  // die Bestätigung trägt die einzige h1. Die Buchungsseite setzt den Wert über den Outlet-Kontext und setzt ihn beim
  // Verlassen zurück (BookingPage, Schritt 3).
  const [kopfNurWerkzeuge, setKopfNurWerkzeuge] = useState(false);


  // Sidebar-Markierung für die route-basierten Seiten. Die beiden Detailseiten
  // des Lagermoduls markieren bewusst ihren LISTENbereich (Artikel bzw.
  // Aufträge) — der Kunde soll sehen, wo er sich befindet, und der Bereich hat
  // keinen eigenen Navigationseintrag.
  const activePage =
    location.pathname === "/calculator" ? "calculator" :
    location.pathname === "/booking"    ? "booking"    :
    location.pathname.startsWith("/inventory/products") ? "products" :
    location.pathname.startsWith("/inventory/orders")   ? "orders"   : "";

  // Dieselbe Signatur wie DashboardPage.navigateTo. Einen Verlassen-Guard gibt
  // es auf diesen Routen nicht — die Folgeaktion des Ziels läuft sofort. Die
  // Ticket-ID einer Supportmitteilung reist in der Adresse mit (F1).
  const navigateTo = (id, filter = null, onCommit = null) => {
    setSidebarOpen(false);
    navigate(dashboardRouteTarget(id, filter));
    if (onCommit) onCommit();
  };

  // Kopfsuche (Premium-Redesign): ein Treffer öffnet seinen Bereich im Dashboard und wird dort hervorgehoben. Im
  // Router-State steht nur der Verweis (Art, Kennung); das Objekt übergibt utils/kundenSuche.mjs im Arbeitsspeicher.
  const sucheOeffnen = (fokus, ziel) => {
    if (!fokus || !ziel) return;
    setSidebarOpen(false);
    navigate("/dashboard", { state: { page: ziel, sucheFokus: sucheUebergeben(fokus) } });
  };
  const kopfSuche = (
    <>
      <KundenSuche nutzerId={user?.id ?? null} onOeffnen={sucheOeffnen} />
      <KopfsucheKnopf nutzerId={user?.id ?? null} onOeffnen={sucheOeffnen} ort="kopf" />
    </>
  );

  // EIN Abmeldeweg dieser Shell für Sidebar und Profilmenü — derselbe wie bisher (hier ist kein Verlassen-Schutz
  // registriert; „Neue Sendung“ lebt in DashboardPage).
  const abmelden = () => {
    setSidebarOpen(false);
    logout();
    navigate("/login");
  };

  return (
    // Der Provider umschließt die gesamte Shell: Zustand und Polling des
    // Benachrichtigungscenters laufen dadurch genau EINMAL, unabhängig davon,
    // wie viele Glockenknöpfe darin gerendert werden.
    <NotificationsProvider>
    <div className="app-shell">
      <DashboardSidebar
        page={activePage}
        navigateTo={navigateTo}
        sidebarOpen={sidebarOpen}
        setSidebarOpen={setSidebarOpen}
        onLogout={abmelden}
      />
      <main className="main-content">
        {/* Menü, Marke, Mitteilungen — keine zweite Identität neben der Sidebar (Paket A,
            Phase 3). Menü und Mitteilungen als Symbolknöpfe mit unverändertem zugänglichem
            Namen, dazu aria-expanded/aria-controls (Betreiberentscheidung 2026-10-17). */}
        <div className="mobile-topbar">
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
          <div className="topbar-right">
            <KopfsucheKnopf nutzerId={user?.id ?? null} onOeffnen={sucheOeffnen} ort="leiste" />
            <NotificationBell variant="topbar" navigateTo={navigateTo} />
          </div>
        </div>
        {/* Offline-/Versionshinweis. Auf der Buchungsseite kein
            Versionshinweis: ein Neuladen kostete den laufenden Vorgang. */}
        <AppStatusNotice suppressUpdate={updateNoticeSuppressed({ pathname: location.pathname })} />
        <ContentErrorBoundary key={location.pathname}>
        {ROUTE_HEADERS[activePage] && (
          <DashboardSectionHeader
            eyebrow={ROUTE_HEADERS[activePage].eyebrow}
            title={kopfNurWerkzeuge && activePage === "booking" ? null : ROUTE_HEADERS[activePage].title}
            subtitle={kopfNurWerkzeuge && activePage === "booking" ? null : ROUTE_HEADERS[activePage].subtitle}
            className={[ROUTE_HEADERS[activePage].className, kopfNurWerkzeuge && activePage === "booking" ? "ce-page-header--nur-werkzeuge" : ""].filter(Boolean).join(" ")}
            utility={(
              <UtilityCluster>
                {kopfSuche}
                <NotificationBell variant="page" navigateTo={navigateTo} />
                <UserChip user={user} onNavigate={navigateTo} onLogout={abmelden} />
              </UtilityCluster>
            )}
          />
        )}
        {/* Die Detailseiten des Lagermoduls bringen ihren eigenen <PageHeader>
            mit (Titel = Artikel- bzw. Auftragsnummer, Zurück-Link in den Kopf).
            Sie bekommen deshalb KEINEN ROUTE_HEADERS-Eintrag — sonst stünden
            zwei Seitenköpfe übereinander — wohl aber denselben Utility-Cluster
            wie jede andere Kundenseite, damit Glocke und Benutzerchip überall an
            derselben Stelle sitzen. */}
        <Outlet context={{
          navigateTo,
          setKopfNurWerkzeuge,
          utility: (
            <UtilityCluster>
              {kopfSuche}
              <NotificationBell variant="page" navigateTo={navigateTo} />
              <UserChip user={user} onNavigate={navigateTo} onLogout={abmelden} />
            </UtilityCluster>
          ),
        }} />
        </ContentErrorBoundary>
        <LegalLinks />
      </main>
      </div>
    </NotificationsProvider>
  );
}
