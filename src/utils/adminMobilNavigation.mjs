// Mobile Navigation des Adminbereichs (Betreiberauftrag 2026-11-22, D4): unter 900 px trägt eine feste Leiste unten die
// vier Hauptbereiche und „Mehr“ (öffnet die vollständige Navigation als Drawer); die Suche steht oben in der Leiste.
// Reine Hilfen ohne React — welcher Eintrag aktiv ist und welcher Titel oben steht, folgt allein aus dem Pfad.

export const ADMIN_SUCHE_PFAD = "/admin/suche";
export const ADMIN_SICHERHEIT_PFAD = "/admin/sicherheit";

export const ADMIN_TABS = Object.freeze([
  Object.freeze({ id: "uebersicht", to: "/admin", label: "Übersicht", icon: "uebersicht" }),
  Object.freeze({ id: "sendungen", to: "/admin/shipments", label: "Sendungen", icon: "paket" }),
  Object.freeze({ id: "kunden", to: "/admin/users", label: "Kunden", icon: "kunden" }),
  Object.freeze({ id: "rechnungen", to: "/admin/invoices", label: "Rechnungen", icon: "rechnung" }),
]);

// Welcher Bereich der Navigation zu einer Seite gehört, samt Titel der oberen Leiste. Längere Pfade stehen vor kürzeren:
// die Vorschau-PDFs liegen unter /admin/invoices, sind aber ein eigener Bereich. Rechtstexte öffnen sich von dort, die
// Falllisten der Aufgaben gehören zur Übersicht. Suche und Sicherheit sind kein Bereich der Navigation.
const SEITEN = Object.freeze([
  [ADMIN_SUCHE_PFAD, null, "Suche"],
  [ADMIN_SICHERHEIT_PFAD, null, "Sicherheit"],
  ["/admin/aufgaben", "/admin", "Übersicht"],
  ["/admin/invoices/backfill", "/admin/invoices/backfill", "Vorschau-PDFs"],
  ["/admin/legal-drafts", "/admin/invoices/backfill", "Vorschau-PDFs"],
  ["/admin/shipments", "/admin/shipments", "Sendungen"],
  ["/admin/users", "/admin/users", "Kunden"],
  ["/admin/invoices", "/admin/invoices", "Rechnungen"],
  ["/admin/support-requests", "/admin/support-requests", "Supportanfragen"],
  ["/admin/cancellation-requests", "/admin/cancellation-requests", "Stornierungsanfragen"],
  ["/admin/reconciliation", "/admin/reconciliation", "Buchungsklärung"],
  ["/admin/billing-mode-requests", "/admin/billing-mode-requests", "Sammelrechnungsanträge"],
  ["/admin/partners", "/admin/partners", "Vertriebspartner"],
  ["/admin/public-calculator", "/admin/public-calculator", "Preisrechner"],
  ["/admin/audit-logs", "/admin/audit-logs", "Protokoll"],
]);

const sauber = (pathname) => String(pathname || "").replace(/\/+$/, "") || "/";
const unter = (pfad, basis) => pfad === basis || pfad.startsWith(`${basis}/`);
const seite = (pfad) => (pfad === "/admin" ? ["/admin", "/admin", "Übersicht"] : SEITEN.find(([basis]) => unter(pfad, basis)));

/** Ziel des aktiven Navigationseintrags — auch auf Detailseiten; null, wenn die Seite zu keinem Bereich gehört. */
export function aktiverAdminBereich(pathname) {
  return seite(sauber(pathname))?.[1] ?? null;
}

/** Aktiver Eintrag der unteren Leiste: einer der vier Bereiche, „mehr“ für alle übrigen Adminseiten, null für die Suche. */
export function aktiverAdminTab(pathname) {
  const pfad = sauber(pathname);
  if (!unter(pfad, "/admin") || unter(pfad, ADMIN_SUCHE_PFAD)) return null;
  const bereich = aktiverAdminBereich(pfad);
  return ADMIN_TABS.find((t) => t.to === bereich)?.id ?? "mehr";
}

/** Titel der oberen Leiste am Telefon: der Bereich der aktuellen Seite, sonst „Adminbereich“. */
export function adminLeistenTitel(pathname) {
  return seite(sauber(pathname))?.[2] ?? "Adminbereich";
}
