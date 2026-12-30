import React from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { AdminAnmeldungSeite } from "../../pages/authSeite";
import { accountInitials, accountDisplayName } from "../../utils/accountIdentity.mjs";
import { BrandLogo } from "../ui/BrandLogo";
import { ICON_SIZE } from "../ui/Icon";
import { NavSymbol } from "./NavSymbol";
import { useNavigationDrawer } from "../../hooks/useNavigationDrawer";
import { BewegungSchalter } from "../common/BewegungSchalter";
import { kundenportalZiel } from "../../utils/appHost.mjs";
import { aktiverAdminBereich } from "../../utils/adminMobilNavigation.mjs";

// Kennung der Adminsidebar — Ziel von aria-controls am Menüknopf der mobilen Topbar
// (AdminLayout). Darunter ist sie ein Drawer (admin.css, `@media (max-width: 900px)`).
export const ADMIN_NAV_ID = "ce-adminnavigation";
const DRAWER_BIS_PX = 900;

// Aktive Adminnavigation (URL-basiert): der Bereich der aktuellen Seite, auch auf
// Detailseiten (aktiverAdminBereich) — bewusst KEINE Vermischung mit dem
// State-basierten Kunden-Dashboard.
//
// Admin-Vereinfachung (Betreiberauftrag 2026-11-10): die drei Hauptbereiche
// Kunden, Sendungen und Rechnungen stehen direkt unter der Übersicht, darunter
// zwei benannte Gruppen. Jede Adminseite ist jetzt über die Navigation
// erreichbar — auch Sammelrechnungsanträge und Preisrechner, die vorher nur über
// Kacheln der Übersicht zu finden waren. Je Eintrag ein dekoratives Symbol vor dem
// Text (wie die Hauptpunkte der Kunden-Sidebar, E7); der Name bleibt Text.
//
// Die Symbole sind Motive der gemeinsamen 3D-Familie (NavSymbol, raumsymbole.mjs);
// ihre Bewegung beim Zeigen und im Fokus steht in styles/symbole.css.
const NAV_GROUPS = [
  {
    label: null,
    items: [
      { to: "/admin", label: "Übersicht", icon: "uebersicht" },
      { to: "/admin/users", label: "Kunden", icon: "kunden" },
      { to: "/admin/shipments", label: "Sendungen", icon: "paket" },
      { to: "/admin/invoices", label: "Rechnungen", icon: "rechnung" },
    ],
  },
  {
    label: "Zu erledigen",
    items: [
      { to: "/admin/support-requests", label: "Supportanfragen", icon: "support" },
      { to: "/admin/cancellation-requests", label: "Stornierungsanfragen", icon: "storno" },
      { to: "/admin/reconciliation", label: "Buchungsklärung", icon: "klaerung" },
      { to: "/admin/billing-mode-requests", label: "Sammelrechnungsanträge", icon: "sammelrechnung" },
    ],
  },
  {
    label: "Vertrieb und Verwaltung",
    items: [
      // Vertriebspartnerprogramm: Anträge, Partner, Versandnachweise, Gutschriften, Einstellungen.
      { to: "/admin/partners", label: "Vertriebspartner", icon: "partner" },
      { to: "/admin/public-calculator", label: "Preisrechner", icon: "preisrechner" },
      { to: "/admin/invoices/backfill", label: "Vorschau-PDFs", icon: "drucken" },
      { to: "/admin/audit-logs", label: "Protokoll", icon: "protokoll" },
    ],
  },
];

// Bewusst noch NICHT verlinkt — folgen in späteren, separaten Schritten. Als
// deaktivierte Einträge sichtbar (Roadmap erkennbar), aber keine funktionierenden
// Links, die ins Leere führen. Aktuell leer (Rechnungen sind live).
const SOON_NAV = [];

export function AdminSidebar({ open, onClose }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const aktiv = aktiverAdminBereich(useLocation().pathname);

  // Abmelden aus dem Adminpanel führt auf die Admin-Anmeldung (Canonical v2.130); die Sitzung beendet logout()
  // auch serverseitig. Die Seite ist vorgeladen, damit kein Ladebildschirm dazwischen steht.
  const handleLogout = () => { AdminAnmeldungSeite.vorladen().catch(() => {}); logout(); navigate("/admin/login"); };
  // „Zum Kundenbereich“: in der Admin-App (admin.confidaraexpress.de) gibt es ihn nicht — dort öffnet er
  // confidaraexpress.de in einem eigenen Tab, mit eigener Anmeldung (je Origin ein eigener Speicher, kein geteiltes
  // Token). Auf der Hauptdomain unverändert ein Seitenwechsel (utils/appHost.mjs).
  const kundenbereich = kundenportalZiel("/dashboard");
  const kundenbereichExtern = kundenbereich !== "/dashboard";
  const goDashboard = () => {
    onClose?.();
    if (kundenbereichExtern) window.open(kundenbereich, "_blank", "noopener,noreferrer");
    else navigate(kundenbereich);
  };

  // Geöffneter Drawer (unter 900 px) wie ein Dialog: Fokus hinein, Tab bleibt im Drawer, Escape
  // schließt, danach Fokus zurück auf den Menüknopf; wird das Fenster breiter als die Schwelle,
  // schließt er (useNavigationDrawer). Geschlossen ist der Drawer per CSS unsichtbar und damit
  // nicht per Tab erreichbar; die feste Spalte ab 901 px bleibt unberührt.
  const drawerRef = useNavigationDrawer({ open, onClose, drawerMaxPx: DRAWER_BIS_PX });

  return (
    <>
      {open && <div className="adm-side-overlay" onClick={onClose} aria-hidden="true" />}
      <aside
        ref={drawerRef}
        id={ADMIN_NAV_ID}
        className={`adm-side${open ? " adm-side-open" : ""}`}
        aria-label="Adminbereich Seitenleiste"
      >
        <div className="adm-brand">
          {/* Dieselbe Marke aus demselben Bauteil wie im Kundenportal — die
              Originalkomposition, auf der Navy-Seitenleiste der Blue-Light-Familie
              in der Fassung für dunkle Flächen. Kein eigenes Adminlogo: „Adminbereich" ist
              separater UI-Text und nicht Bestandteil der Marke; deshalb gibt der
              Aufrufer ihn mit. Er macht den Adminkontext auf jeder Seite sichtbar. */}
          <BrandLogo
            variant="lockup"
            tone="reverse"
            sub={<span className="adm-brand-tag">Adminbereich</span>}
          />
          <button type="button" className="adm-side-close" onClick={onClose} aria-label="Menü schließen">
            Schließen
          </button>
        </div>

        <nav className="adm-nav" aria-label="Adminnavigation">
          {NAV_GROUPS.map((group, i) => {
            const eintraege = group.items.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                onClick={onClose}
                aria-current={aktiv === item.to ? "page" : undefined}
                className={`adm-nitem${aktiv === item.to ? " adm-nitem-on" : ""}`}
              >
                <span className={`adm-nitem-icon adm-nitem-icon--${item.icon}`} aria-hidden="true"><NavSymbol n={item.icon} s={ICON_SIZE.lg} /></span>
                <span>{item.label}</span>
              </Link>
            ));
            if (!group.label) return <React.Fragment key="start">{eintraege}</React.Fragment>;
            // Gruppenüberschrift als Text; die Gruppe ist für Screenreader benannt.
            const id = `adm-nsec-${i}`;
            return (
              <div key={id} className="adm-ngroup" role="group" aria-labelledby={id}>
                <div className="adm-nsec" id={id}>{group.label}</div>
                {eintraege}
              </div>
            );
          })}

          {SOON_NAV.length > 0 && (
            <>
              <div className="adm-nsec">Bald verfügbar</div>
              {SOON_NAV.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  className="adm-nitem adm-nitem-soon"
                  disabled
                  aria-disabled="true"
                  title="Folgt in einem späteren Schritt"
                >
                  <span>{item.label}</span>
                  <span className="adm-soon-badge">bald</span>
                </button>
              ))}
            </>
          )}
        </nav>

        {/* Zwei Textaktionen: der Bereichswechsel ist die häufigere und trägt
            deshalb die Markenfarbe; „Abmelden" bleibt neutral. Seit der
            Admin-Vereinfachung (2026-11-10) steht die Identität des angemeldeten
            Admins hier unten neben „Abmelden" statt über der Navigation — die
            Navigation bekommt den Platz für alle Bereiche. Eine Initialenquelle
            für das ganze Produkt (Paket D). */}
        <div className="adm-side-foot">
          {/* Seit den Admin-/Partner-Apps (2026-11-22) führt die Identitätszeile zur Sicherheit des eigenen Kontos
              (Passkeys, Wiederherstellungscodes, angemeldete Geräte) — ohne zusätzliche Zeile: das Höhenbudget der
              Seitenleiste bei 1440 × 900 lässt keine weitere zu. */}
          <NavLink
            to="/admin/sicherheit"
            onClick={onClose}
            className={({ isActive }) => `adm-identity adm-identity-link${isActive ? " adm-identity-on" : ""}`}
            title="Sicherheit und Geräte"
          >
            <span className="adm-identity-avatar" aria-hidden="true">{accountInitials(user)}</span>
            <div className="adm-identity-text">
              <span className="adm-identity-name">{accountDisplayName(user, "Administrator")}</span>
              <span className="sr-only">, Administrator — Sicherheit und Geräte</span>
            </div>
          </NavLink>
          <button type="button" className="adm-foot-btn adm-foot-btn-switch" onClick={goDashboard}
            title={kundenbereichExtern ? "Öffnet confidaraexpress.de in einem neuen Tab, mit eigener Anmeldung" : undefined}>
            <span>Zum Kundenbereich</span>
            {kundenbereichExtern && <span className="sr-only">, öffnet confidaraexpress.de in einem neuen Tab</span>}
          </button>
          {/* Niedrige Desktopfenster (bis 860 px Höhe) blenden die Identitätszeile aus; dort führt dieser kurze Verweis in
              derselben Zeile wie „Abmelden“ zur Sicherheit. Sonst ist er ausgeblendet (admin.css) — nie zwei sichtbare
              Wege nebeneinander, keine zusätzliche Zeile im Höhenbudget. */}
          <NavLink to="/admin/sicherheit" onClick={onClose} className="adm-foot-btn adm-foot-sicherheit">
            <span>Sicherheit</span>
          </NavLink>
          <button type="button" className="adm-foot-btn" onClick={handleLogout}>
            <span>Abmelden</span>
          </button>
          {/* Hält die wiederkehrende Bewegung der Symbole an — neben „Abmelden“, ohne eigene Zeile im Höhenbudget. */}
          <BewegungSchalter className="adm-foot-btn adm-foot-bewegung" />
        </div>
      </aside>
    </>
  );
}
