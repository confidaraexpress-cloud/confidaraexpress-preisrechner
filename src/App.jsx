import React, { Suspense } from "react";
import { Routes, Route, Navigate, Outlet, useLocation } from "react-router-dom";
import { ContentErrorBoundary } from "./components/common/ContentErrorBoundary";
import { useAuth } from "./context/AuthContext";
import { ShippingFlowProvider } from "./context/ShippingFlowContext";
import { ParcelShopFinderProvider } from "./context/ParcelShopFinderContext";
import { LoadingScreen } from "./components/common/LoadingScreen";
import { ScrollToTop } from "./components/common/ScrollToTop";
import { SeitenTitel } from "./components/common/SeitenTitel";
import { ProtectedRoute } from "./routes/ProtectedRoute";
import { AdminRoute } from "./routes/AdminRoute";
import { PartnerRoute } from "./routes/PartnerRoute";
import { landingPathFor } from "./utils/roleLanding.mjs";
import { NavbarLayout } from "./components/layout/NavbarLayout";
import { DashboardLayout } from "./components/layout/DashboardLayout";
import { AdminLayout } from "./components/layout/AdminLayout";
import { demoAusgangsziel } from "./demo/demoModus.mjs";
import { AuthSeite, EmailBestaetigungSeite, AdminAnmeldungSeite, PartnerAnmeldungSeite } from "./pages/authSeite";
import { statischeAuthSeite } from "./utils/kundenAuthPfad.mjs";
import { istAdminbereichPfad, istKundenbereichPfad } from "./utils/kundenBereichPfad.mjs";
import { aktuelleApp, appStartPfad, APP_KUNDE, pfadGehoertZurApp } from "./utils/appHost.mjs";

// Admin- und Partner-App (admin./partner.confidaraexpress.de, FE-2): welche App diese Seitenladung ist, steht mit dem
// Host fest und ändert sich nicht. Auf der Hauptdomain ist es der Kundenbereich — dort bleibt alles wie bisher.
const APP = aktuelleApp();

// Die Kunden-Anmeldung: eigener Codeabschnitt wie jede Seite, aber vorladbar (pages/authSeite.js) — main.jsx lädt
// sie vor dem ersten Rendern, damit sie das statische Seitengerüst ohne Ladefläche ersetzt (Abschnitt 5, 2026-10-27).
const AuthPage        = AuthSeite;
const EmailChangeConfirmPage = EmailBestaetigungSeite;
const CalculatorPage  = React.lazy(() => import("./pages/CalculatorPage"));
const BookingPage     = React.lazy(() => import("./pages/BookingPage"));
const DashboardPage   = React.lazy(() => import("./pages/DashboardPage"));
const TrackingPage    = React.lazy(() => import("./pages/TrackingPage"));
const ImpressumPage   = React.lazy(() => import("./pages/ImpressumPage"));
const DatenschutzPage = React.lazy(() => import("./pages/DatenschutzPage"));
const AGBPage         = React.lazy(() => import("./pages/AGBPage"));
const WiderrufPage    = React.lazy(() => import("./pages/WiderrufPage"));
const InsuranceInfoPage = React.lazy(() => import("./pages/InsuranceInfoPage"));

// Vertriebspartnerprogramm: öffentliche Partnerregistrierung (eigener Flow,
// nicht die Kundenregistrierung) und das Partnerportal (nur Rolle
// sales_partner, eigene schlanke Hülle statt DashboardLayout).
const PartnerRegisterPage = React.lazy(() => import("./pages/PartnerRegisterPage"));
const PartnerPortalPage   = React.lazy(() => import("./pages/PartnerPortalPage"));
// Vertriebspartnervereinbarung: öffentliche Leseseite im Rechtslayout. Die
// Vereinbarung selbst ist ausschließlich das registrierte Dokument des Servers.
const PartnerAgreementPage = React.lazy(() => import("./pages/PartnerAgreementPage"));
// Nachträgliche Zustimmung wartender Bewerber zu dieser Vereinbarung (öffentlich, im Partnerbereich).
const PartnerVereinbarungPage = React.lazy(() => import("./pages/PartnerVereinbarungPage"));

// Lager & Aufträge: DETAILseiten mit echter Route. Die fünf Listenbereiche
// laufen als page-State in DashboardPage (unverändertes Navigationsmodell);
// eine Entitäts-ID gehört aber nicht in einen page-String — dafür gibt es hier
// zwei echte Routen, genau wie im Adminbereich (/admin/users/:id).
const ProductDetailPage = React.lazy(() => import("./pages/inventory/ProductDetailPage"));
const OrderDetailPage   = React.lazy(() => import("./pages/inventory/OrderDetailPage"));

// Admin (separater, URL-basierter Bereich — hinter AdminRoute-UX-Gate;
// serverseitig zusätzlich durch requireAdmin geschützt).
const AdminOverviewPage  = React.lazy(() => import("./pages/admin/AdminOverviewPage"));
const AdminOperationsCasesPage = React.lazy(() => import("./pages/admin/AdminOperationsCasesPage"));
const AuditLogPage       = React.lazy(() => import("./pages/admin/AuditLogPage"));
const AdminShipmentsPage = React.lazy(() => import("./pages/admin/AdminShipmentsPage"));
const AdminShipmentDetailPage = React.lazy(() => import("./pages/admin/AdminShipmentDetailPage"));
const AdminUsersPage = React.lazy(() => import("./pages/admin/AdminUsersPage"));
const AdminUserDetailPage = React.lazy(() => import("./pages/admin/AdminUserDetailPage"));
const AdminInvoicesPage = React.lazy(() => import("./pages/admin/AdminInvoicesPage"));
const AdminBackfillPage = React.lazy(() => import("./pages/admin/AdminBackfillPage"));
const AdminLegalDraftsPage = React.lazy(() => import("./pages/admin/AdminLegalDraftsPage"));
// Geschützte Seitenvorschau der künftigen Rechtsseiten — öffentlicher Rahmen, nur Admins.
const LegalPreviewPage = React.lazy(() => import("./pages/LegalPreviewPage"));
const AdminInvoiceDetailPage = React.lazy(() => import("./pages/admin/AdminInvoiceDetailPage"));
// Auftrag 2 / P1: „Neue Rechnung erstellen" — Entwurf, Vorschau, bewusstes Ausstellen.
const AdminManualInvoicePage = React.lazy(() => import("./pages/admin/AdminManualInvoicePage"));
const AdminCancellationRequestsPage = React.lazy(() => import("./pages/admin/AdminCancellationRequestsPage"));
// P5 (2026-11-04): Anträge auf Sammelrechnung — Liste; entschieden wird im Kundendetail.
const AdminBillingModeRequestsPage = React.lazy(() => import("./pages/admin/AdminBillingModeRequestsPage"));
const AdminCancellationRequestDetailPage = React.lazy(() => import("./pages/admin/AdminCancellationRequestDetailPage"));
const AdminSupportRequestsPage = React.lazy(() => import("./pages/admin/AdminSupportRequestsPage"));
const AdminSupportRequestDetailPage = React.lazy(() => import("./pages/admin/AdminSupportRequestDetailPage"));
const AdminReconciliationPage = React.lazy(() => import("./pages/admin/AdminReconciliationPage"));
const AdminReconciliationDetailPage = React.lazy(() => import("./pages/admin/AdminReconciliationDetailPage"));
// Vertriebspartnerverwaltung: Liste, Detail, globale Einstellungen, Versandnachweise,
// der Abrechnungslauf (Gutschriften je abgeschlossenem Monat) und der
// Pre-Live-Testmodus (interne Tests; Inhalte nur bei aktivem Serverschalter).
const AdminSalesPartnersPage        = React.lazy(() => import("./pages/admin/AdminSalesPartnersPage"));
const AdminSalesPartnerDetailPage   = React.lazy(() => import("./pages/admin/AdminSalesPartnerDetailPage"));
const AdminSalesPartnerSettingsPage = React.lazy(() => import("./pages/admin/AdminSalesPartnerSettingsPage"));
const AdminDispatchEvidencePage     = React.lazy(() => import("./pages/admin/AdminDispatchEvidencePage"));
const AdminSalesPartnerCreditNotesPage = React.lazy(() => import("./pages/admin/AdminSalesPartnerCreditNotesPage"));
const AdminSalesPartnerPrelivePage  = React.lazy(() => import("./pages/admin/AdminSalesPartnerPrelivePage"));
const AdminPublicCalculatorPage     = React.lazy(() => import("./pages/admin/AdminPublicCalculatorPage"));
// Admin-/Partner-Apps (Betreiberauftrag 2026-11-22): Sicherheit (Passkeys, Codes, Geräte) und Suche über alle Daten.
const AdminSicherheitPage           = React.lazy(() => import("./pages/admin/AdminSicherheitPage"));
const AdminSuchePage                = React.lazy(() => import("./pages/admin/AdminSuchePage"));
const PublicQuoteHandoffPage        = React.lazy(() => import("./pages/PublicQuoteHandoffPage"));

/* Der Auth-Bereich hat als einziger Bereich KEIN Layout — Login, Registrierung
   und die E-Mail-Bestätigung hängen direkt an <Routes>. Damit auch dort ein
   Renderfehler oder ein nicht mehr ladbarer Codeabschnitt keine weiße Seite
   erzeugt, bekommen sie über eine pfadlose Layoutroute ihre eigene Grenze.
   Bewusst `.container` als Rahmen: die Glaswelt des Auth-Bereichs ist genau
   das, was in diesem Fall nicht gerendert werden konnte. */
function AuthAreaBoundary() {
  const { pathname } = useLocation();
  return (
    <ContentErrorBoundary key={pathname} bereich="auth" wrapperClassName="container">
      <Outlet />
    </ContentErrorBoundary>
  );
}

/* Alias /registrieren → /register. Der Suchteil geht vollständig mit (der
   Empfehlungscode selbst ist zu diesem Zeitpunkt schon erfasst und aus der
   Adresse entfernt — main.jsx, utils/referralCapture.mjs). */
function RegistrierenAlias() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: "/register", search, hash }} replace />;
}

/* Öffentliche Kundenbereich-Demo: sie läuft nur in einer EIGENEN Seitenladung (main.jsx, demo/demoStart.mjs), mit
   abgeschirmtem Speicher und ohne Netz. Führt ein Link innerhalb der Anwendung nach /demo, lädt diese Route die
   Seite deshalb neu, statt die Demo in der laufenden (womöglich angemeldeten) Anwendung zu öffnen. */
function DemoNeuLaden() {
  const { pathname, search, hash } = useLocation();
  React.useEffect(() => {
    window.location.replace(demoAusgangsziel(pathname, search, hash, window.location.origin));
  }, [pathname, search, hash]);
  return <LoadingScreen />;
}

export default function App() {
  const { authed, loadingUser, user } = useAuth();
  const { pathname } = useLocation();
  // Hostweiche der Apps: eine App zeigt nur ihre eigenen Seiten (utils/appHost.mjs). Alles andere — Kundenbereich,
  // Registrierung, Demo, Startseite — führt auf ihren Start, noch vor der Sitzungsprüfung: so baut die Admin-App nie
  // eine Seite des Kundenbereichs in ihrem eigenen Speicher auf. nginx liefert auf den App-Hosts ohnehin nur das
  // Startdokument der App; diese Weiche ist die zweite, unabhängige Schicht.
  if (APP !== APP_KUNDE && !pfadGehoertZurApp(APP, pathname)) return <Navigate to={appStartPfad(APP)} replace />;
  // Die Sitzungsprüfung eines gespeicherten Tokens hält die Anwendung an — auf jedem Pfad, wie bisher: liefe die
  // Anmeldung daneben, überschriebe eine verspätete Antwort eine neue Anmeldung oder die E-Mail-Bestätigung. Ohne
  // Token gibt es keine Prüfung und keinen Ladebildschirm (AuthContext, Audit B.1). Auf den Seiten mit statischem
  // Gerüst steht er auf dessen dunklem Grund statt auf hellem. Auf den Pfaden des Kundenbereichs (Confidara Premium
  // Blue Light) steht er — wie die Ladefläche des Seitenwechsels unten — auf dessen Blauweiß: nur Darstellung, keine Weiche.
  // Auf den Pfaden des Adminpanels (Confidara Leitstand Nacht) steht er dunkel wie das Panel danach.
  const kundenPfad = istKundenbereichPfad(pathname);
  const adminPfad = istAdminbereichPfad(pathname);
  if (loadingUser) return <LoadingScreen dunkel={statischeAuthSeite(pathname) !== null || adminPfad} kunde={kundenPfad} />;

  return (
    // ShippingFlowProvider steht bewusst AUSSERHALB von <Routes> und INNERHALB
    // des AuthProviders (main.jsx). Grund: „Neue Sendung"/Angebotsvergleich
    // laufen als page-State in DashboardPage (/dashboard), die Buchung als
    // eigene Route in DashboardLayout (/booking) — zwei getrennte Teilbäume.
    // Alles unterhalb von <Routes> wird beim Wechsel abgehängt; nur hier
    // überlebt der laufende Versandvorgang den Sprung in beide Richtungen.
    <ShippingFlowProvider>
    {/* Der Paketshop-Finder hat GENAU EIN Fenster für die ganze Anwendung.
        Er steht hier, weil sein Einstieg an zwei getrennten Routen-Teilbäumen
        sitzt: an der Angebotskarte (/dashboard) und an der Buchungsseite
        (/booking). Innerhalb von <Routes> montiert, wäre er beim Wechsel
        abgehängt — und Radius sowie Öffnungszeitenmerkmal, die als persönliche
        Suchpräferenz erhalten bleiben sollen, wären jedes Mal weg.
        Er hält KEINE Buchungsdaten und schreibt nichts in den Versandvorgang. */}
    <ParcelShopFinderProvider>
    <Suspense fallback={<LoadingScreen dunkel={adminPfad} kunde={kundenPfad} />}>
      <ScrollToTop />
      <SeitenTitel />
      <Routes>
        <Route element={<AuthAreaBoundary />}>
          <Route path="/login"    element={<AuthPage />} />
          <Route path="/register" element={<AuthPage />} />
          {/* Admin-Anmeldung (Canonical v2.130): öffentlich erreichbar, ausschließlich zum Anmelden — außerhalb von
              AdminRoute und AdminLayout; der Server gibt nur Adminkonten ein Token. */}
          <Route path="/admin/login" element={<AdminAnmeldungSeite />} />
          {/* Anmeldung des Partnerbereichs (Betreiberauftrag 2026-11-22): öffentlich, nur zum Anmelden; der Server gibt
              über /auth/partner-login nur Vertriebspartnern ein Token. */}
          <Route path="/partner/login" element={<PartnerAnmeldungSeite />} />
          <Route path="/partner/vereinbarung" element={<PartnerVereinbarungPage />} />

          {/* Öffentliche Bestätigung der Login-E-Mail-Änderung (E-Mail-Token, kein
              Login nötig; eigene Auth-Ästhetik, nicht im Dashboard). */}
          <Route path="/confirm-email-change" element={<EmailChangeConfirmPage />} />

          {/* Öffentliche Partnerregistrierung und der deutschsprachige Alias
              der Kundenregistrierung. */}
          <Route path="/partner-registrieren" element={<PartnerRegisterPage />} />
          <Route path="/registrieren" element={<RegistrierenAlias />} />
        </Route>

        {/* Protected: calculator + booking inside dashboard layout (sidebar visible).
            Buchung lief bis Paket B unter dem öffentlichen NavbarLayout — Route und
            Buchungslogik sind unverändert, nur der umgebende Rahmen wechselt auf die
            App-Shell (siehe DashboardLayout.jsx). */}
        <Route element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
          <Route path="/calculator" element={<CalculatorPage />} />
          <Route path="/booking"    element={<BookingPage />} />
          {/* Detailseiten des Lagermoduls — dieselbe App-Shell, dieselbe
              Sidebar, derselbe Seitenkopf-Mechanismus wie /calculator. */}
          <Route path="/inventory/products/:id" element={<ProductDetailPage />} />
          <Route path="/inventory/orders/:id"   element={<OrderDetailPage />} />
        </Route>

        {/* Public: tracking + legal pages. */}
        <Route element={<NavbarLayout />}>
          <Route path="/tracking"    element={<TrackingPage />} />
          <Route path="/impressum"   element={<ImpressumPage />} />
          <Route path="/datenschutz" element={<DatenschutzPage />} />
          <Route path="/agb"         element={<AGBPage />} />
          <Route path="/widerruf"    element={<WiderrufPage />} />
          {/* Informationen zur Transportversicherung — Leseseite neben den
              Rechtsseiten; verlinkt aus dem Versicherungsdetails-Dialog. */}
          <Route path="/versicherungsinformationen" element={<InsuranceInfoPage />} />
          {/* Vertriebspartnervereinbarung — Fassung, Gültigkeit und der Link
              auf das registrierte Dokument (verlinkt aus der Partnerregistrierung). */}
          <Route path="/partnervereinbarung" element={<PartnerAgreementPage />} />
          {/* Öffentlicher Preisrechner: Übernahme der Tarifwahl nach dem Login (öffentlich erreichbar,
              die Seite entscheidet je Anmeldung und Rolle). */}
          <Route path="/preisrechner-uebernahme" element={<PublicQuoteHandoffPage />} />
          {/* Geschützte Vorschau der künftigen Rechtsseiten: derselbe öffentliche Rahmen
              wie /agb (die Vorschau soll aussehen wie die Seite), aber nur für Admins —
              die Daten liefert ausschließlich /admin/legal-publications (requireAdmin). */}
          <Route path="/vorschau/rechtstexte/:seite" element={<AdminRoute><LegalPreviewPage /></AdminRoute>} />
        </Route>

        <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />

        {/* Partnerportal: ausschließlich Rolle sales_partner (PartnerRoute).
            Die vier Bereiche laufen als page-State in der Seite. */}
        <Route path="/partner" element={<PartnerRoute><PartnerPortalPage /></PartnerRoute>} />

        {/* Admin: eigenes Layout, URL-basiert, hinter AdminRoute (UX-Gate).
            requireAdmin schützt die /admin/*-Endpunkte serverseitig. */}
        <Route element={<AdminRoute><AdminLayout /></AdminRoute>}>
          <Route path="/admin"              element={<AdminOverviewPage />} />
          <Route path="/admin/aufgaben/:key" element={<AdminOperationsCasesPage />} />
          <Route path="/admin/users"        element={<AdminUsersPage />} />
          <Route path="/admin/users/:id"    element={<AdminUserDetailPage />} />
          <Route path="/admin/shipments"    element={<AdminShipmentsPage />} />
          <Route path="/admin/shipments/:id" element={<AdminShipmentDetailPage />} />
          <Route path="/admin/invoices"     element={<AdminInvoicesPage />} />
          {/* Statische Route vor '/:id' — React Router rankt statisch > dynamisch; Reihenfolge zusätzlich klar. */}
          <Route path="/admin/invoices/backfill" element={<AdminBackfillPage />} />
          <Route path="/admin/legal-drafts" element={<AdminLegalDraftsPage />} />
          <Route path="/admin/invoices/:id" element={<AdminInvoiceDetailPage />} />
          <Route path="/admin/invoices/manual/:draftId" element={<AdminManualInvoicePage />} />
          <Route path="/admin/cancellation-requests"     element={<AdminCancellationRequestsPage />} />
          <Route path="/admin/cancellation-requests/:id" element={<AdminCancellationRequestDetailPage />} />
          <Route path="/admin/billing-mode-requests"     element={<AdminBillingModeRequestsPage />} />
          {/* Package C: Buchungsklärung — ungeklärte Buchungsvorgänge beider Anbieter. */}
          <Route path="/admin/reconciliation"            element={<AdminReconciliationPage />} />
          <Route path="/admin/reconciliation/:attemptId" element={<AdminReconciliationDetailPage />} />
          <Route path="/admin/support-requests"     element={<AdminSupportRequestsPage />} />
          <Route path="/admin/support-requests/:id" element={<AdminSupportRequestDetailPage />} />
          {/* Vertriebspartner — statische Unterseiten vor '/:id'. */}
          <Route path="/admin/partners"                   element={<AdminSalesPartnersPage />} />
          <Route path="/admin/partners/settings"          element={<AdminSalesPartnerSettingsPage />} />
          <Route path="/admin/partners/dispatch-evidence" element={<AdminDispatchEvidencePage />} />
          <Route path="/admin/partners/credit-notes"      element={<AdminSalesPartnerCreditNotesPage />} />
          <Route path="/admin/partners/prelive"           element={<AdminSalesPartnerPrelivePage />} />
          <Route path="/admin/partners/:id"               element={<AdminSalesPartnerDetailPage />} />
          <Route path="/admin/public-calculator" element={<AdminPublicCalculatorPage />} />
          <Route path="/admin/audit-logs"   element={<AuditLogPage />} />
          <Route path="/admin/sicherheit"   element={<AdminSicherheitPage />} />
          <Route path="/admin/suche"        element={<AdminSuchePage />} />
        </Route>

        <Route path="/demo/*" element={<DemoNeuLaden />} />

        {/* Startziel rollenabhängig: Vertriebspartner ins Partnerportal,
            alle anderen unverändert in den Kundenbereich. */}
        <Route index element={<Navigate to={authed ? landingPathFor(user) : "/login"} replace />} />
        <Route path="*" element={<Navigate to={authed ? landingPathFor(user) : "/login"} replace />} />
      </Routes>
    </Suspense>
    </ParcelShopFinderProvider>
    </ShippingFlowProvider>
  );
}
