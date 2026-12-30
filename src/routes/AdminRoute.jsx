import React, { useEffect } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { LoadingScreen } from "../components/common/LoadingScreen";
import { aktuelleApp, APP_ADMIN } from "../utils/appHost.mjs";
import { AppKontoHinweis } from "./AppKontoHinweis";
import { ohneSuchtext } from "../utils/suchSpeicher.mjs";

// Admin-App (admin.confidaraexpress.de, FE-2): der Host ändert sich während einer Seitenladung nicht.
const IN_ADMIN_APP = aktuelleApp() === APP_ADMIN;

// ── AdminRoute — reines UX-Gate ──────────────────────────────────────────────
// Versteckt den Adminbereich vor Nicht-Admins. Dies ist AUSDRÜCKLICH KEIN
// Sicherheitsersatz: Alle /admin/*-Endpunkte sind serverseitig durch
// requireAdmin geschützt und bleiben die autoritative Autorisierung. Ein
// manipulierter Client käme an dieser Route zwar „vorbei", erhielte von jedem
// Admin-Endpunkt aber 401/403 → zentraler Logout/Redirect via apiFetch.
//
// Die Rolle stammt aus GET /kundenbereich (user.role) über den AuthContext —
// kein clientseitiges JWT-Decoding, kein zusätzlicher Request. Kein Logging von
// Nutzerdaten.
export function AdminRoute({ children }) {
  const { authed, loadingUser, user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Kein Suchtext in der Adresse einer Adminseite: ein früheres Lesezeichen mit ?q=… oder eine Kennung, deren Wort dieser
  // Tab nicht mehr kennt, fällt weg (utils/suchSpeicher.mjs); Filter, Seite und Herkunft bleiben. Erst wenn die Seite
  // steht: AdminSuchePage erkennt an der ersten Adresse, dass ein Begriff vergessen wurde, und sagt es.
  const { pathname, search, hash, state } = location;
  const sauber = ohneSuchtext(search);
  useEffect(() => {
    if (!loadingUser && sauber !== search) navigate({ pathname, search: sauber, hash }, { replace: true, state });
  }, [loadingUser, sauber, search, pathname, hash, state, navigate]);

  // Während der initiale /kundenbereich-Check läuft: neutraler Ladezustand —
  // verhindert ein Aufblitzen des Redirects, bevor die Rolle bekannt ist. Dunkel wie das Adminpanel danach
  // (Confidara Leitstand Nacht, admin-nacht.css) — nur Darstellung.
  if (loadingUser) return <LoadingScreen dunkel />;

  // Nicht eingeloggt → Admin-Anmeldung (Canonical v2.130); die Adresse geht als Rücksprungwunsch mit
  // (geprüft wird sie erst auf der Seite, siehe adminReturnTarget in utils/loginReturnTarget.mjs).
  if (!authed) return <Navigate to="/admin/login" replace state={{ from: `${location.pathname}${ohneSuchtext(location.search)}` }} />;

  // Eingeloggt, aber keine Admin-Rolle → zurück in den Kundenbereich. Bewusst
  // ohne Hinweis, dass /admin existiert (keine Informationspreisgabe). In der Admin-App gibt es keinen Kundenbereich
  // (die Hostweiche brächte das Konto im Kreis hierher zurück) — dort ein Hinweis mit Abmelden; der Host selbst nennt
  // die App ohnehin.
  if (user?.role !== "admin" && IN_ADMIN_APP) return <AppKontoHinweis app={APP_ADMIN} onLogout={logout} />;
  if (user?.role !== "admin") return <Navigate to="/dashboard" replace />;

  return children;
}
