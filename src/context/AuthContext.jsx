import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { API, apiFetch, setAuthErrorHandler, token as getToken } from "../api/client";
import { clearShippingFlowStorage } from "../utils/shippingFlowStorage";
import { clearCompanyLogoCache } from "../api/companyLogoApi";
import { clearAccountManagerPhotoCache } from "../api/accountManagerApi";
import { leereSuchworte, ohneSuchtext } from "../utils/suchSpeicher.mjs";
import { AuthSeite, AdminAnmeldungSeite, PartnerAnmeldungSeite } from "../pages/authSeite";
import { PARTNER_LOGIN_PATH } from "../utils/partnerAnmeldung.mjs";
import { anmeldeseiteFuer, ohneSitzungsweiterleitung } from "../utils/adminAnmeldung.mjs";

// Die Anmeldeseite vorladen, bevor die Anwendung dorthin wechselt (Abmelden, abgelaufene Sitzung): so rendert sie
// ohne Ladefläche des Seitenwechsels. Ein Fehler hier ist folgenlos — die Route lädt dann selbst.
const anmeldungVorladen = () => { AuthSeite.vorladen().catch(() => {}); };

const AuthContext = createContext(null);

// Formt die /kundenbereich-Antwort in das User-Objekt. Das additive Feld
// `pendingEmailChange` (ausstehende Login-E-Mail-Änderung) liegt laut Backend-
// Vertrag TOP-LEVEL neben `user`; es wird bewusst in das User-Objekt gefaltet,
// damit es die einzige Quelle der Wahrheit ist, Reloads übersteht (AuthContext
// lädt /kundenbereich beim Mount) und über updateUser/refreshUser synchron
// bleibt — ohne neue globale State-Bibliothek. Defensiv: falls das Backend es
// je unter `user` liefert, wird auch das übernommen; sonst null.
// Formt die /kundenbereich-Antwort in das User-Objekt (Fortsetzung): das
// Firmenlogo kommt — wie `pendingEmailChange` — TOP-LEVEL neben `user` und wird
// aus demselben Grund in das User-Objekt gefaltet: eine Quelle, überlebt Reloads,
// bleibt über updateUser/refreshUser synchron. Geliefert werden ausschließlich
// METADATEN (Version, Typ, Größe, Maße), nie das Bild selbst.
// Defensiv gegen ein Backend OHNE dieses Feld: dann steht hier null, und die
// Oberfläche zeigt unverändert die Initiale — kein Fehler, kein leerer Kasten.
// Dasselbe für die Wählbarkeit der Abrechnungsarten (`billingCapabilities`): TOP-LEVEL
// geliefert, in das User-Objekt gefaltet. Fehlt sie (älteres Backend), steht hier null —
// die Karte wertet das als „Sammelrechnung nicht neu wählbar" (fail-closed).
// Vertriebspartner (Rolle `sales_partner`): `salesPartner` ({ status }) kommt
// ebenfalls TOP-LEVEL und wird gleich gefaltet; bei Kunden und Admins fehlt es
// und steht als null im Objekt — für sie ändert sich nichts.
// F1: die Buchungsbereitschaft des Kontos (`bookingProfile`: { complete, missingFields })
// kommt ebenfalls TOP-LEVEL und wird gleich gefaltet. Fehlt sie (älteres Backend), steht
// hier null — dann erscheint kein Hinweis; entschieden wird ohnehin beim Buchen.
// v2.90: der persönliche ConfidaraExpress-Ansprechpartner (`accountManager`: Name, Telefon, E-Mail, Fotoversion)
// kommt ebenfalls TOP-LEVEL und wird gleich gefaltet. Fehlt er (keine Zuordnung, Admin, Demo, älteres Backend),
// steht hier null — die Seitenleiste zeigt dann den allgemeinen Kundenservice. Ein Adminwechsel wird mit dem
// nächsten Abruf von /kundenbereich sichtbar (Start, Anmeldung, Neuladen, refreshUser).
function userFromKundenbereich(d) {
  const u = (d && d.user) || {};
  const partner = d?.salesPartner ?? u.salesPartner ?? null;
  const pending = d?.pendingEmailChange ?? u.pendingEmailChange ?? null;
  const logo = d?.companyLogo ?? u.companyLogo ?? null;
  const bookingProfile = d?.bookingProfile ?? u.bookingProfile ?? null;
  const billing = d?.billingCapabilities ?? u.billingCapabilities ?? null;
  const accountManager = d?.accountManager ?? u.accountManager ?? null;
  return { ...u, accountManager, salesPartner: partner, pendingEmailChange: pending, companyLogo: logo, bookingProfile, billingCapabilities: billing };
}

export function AuthProvider({ children }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [authed, setAuthed] = useState(false);
  // Ohne gespeichertes Token gibt es nichts zu prüfen: dann startet die Anwendung ohne Ladezustand (Audit B.1 —
  // vorher stand jeder Besucher der Anmeldung zuerst auf einem weißen Ladebildschirm). Mit Token wie bisher.
  const [loadingUser, setLoadingUser] = useState(() => Boolean(getToken()));
  const [sessionExpired, setSessionExpired] = useState(false);

  // Central auth-error handler: a 401/403 on a protected request (blocked /
  // pending / deleted account, or an expired token) resets the auth state and
  // redirects to /login with a one-time notice. Guarded against redirect loops
  // (no navigation when already on /login). Ausnahme: die ÖFFENTLICHE
  // Bestätigungsseite /confirm-email-change darf NICHT weggeleitet werden —
  // sie arbeitet mit einem eigenen E-Mail-Token und muss auch bei stale/abge-
  // laufener Session erreichbar bleiben. Das ist KEINE generelle Abschwächung
  // des 401-Handlings: Token/State werden weiterhin bereinigt, nur die
  // Weiterleitung entfällt für genau diese eine öffentliche Route.
  useEffect(() => {
    setAuthErrorHandler(() => {
      localStorage.removeItem("ce_token");
      clearShippingFlowStorage();   // dieselbe Bereinigung wie beim Abmelden
      clearCompanyLogoCache();      // Object-URL des Firmenlogos freigeben
      clearAccountManagerPhotoCache(); // … und des Fotos des Ansprechpartners
      leereSuchworte();             // Suchbegriffe dieses Tabs vergessen
      setAuthed(false);
      setUser(null);
      setSessionExpired(true);
      const path = window.location.pathname;
      // Im Adminbereich führt das Sitzungsende auf die Admin-Anmeldung (Canonical v2.130), sonst wie bisher auf /login.
      const ziel = anmeldeseiteFuer(path);
      if (ziel === "/admin/login") AdminAnmeldungSeite.vorladen().catch(() => {});
      else if (ziel === PARTNER_LOGIN_PATH) PartnerAnmeldungSeite.vorladen().catch(() => {});
      else anmeldungVorladen();
      if (!ohneSitzungsweiterleitung(path)) {
        // Die gerade offene Adresse geht als Rücksprungwunsch mit; die Anmeldeseite
        // steuert sie nach dem Login nur an, wenn die Allowlist sie erlaubt. Suchtext geht nicht mit.
        navigate(ziel, { replace: true, state: { from: `${path}${ohneSuchtext(window.location.search)}` } });
      }
    });
    return () => setAuthErrorHandler(null);
  }, [navigate]);

  // Sitzungsprüfung beim App-Start. Vorher löschte JEDER Fehlschlag das Token
  // (`catch(() => localStorage.removeItem("ce_token"))`) — ein Netz-Blip oder
  // ein 500 loggte den Kunden damit KOMMENTARLOS aus. Jetzt wird das Token nur
  // noch bei einem echten Auth-Fehler verworfen (401/403 — das erledigt bereits
  // der zentrale apiFetch-Handler samt sessionExpired-Hinweis). Netzwerk-/
  // Serverfehler und unlesbare Antworten setzen stattdessen sessionCheckFailed:
  // ProtectedRoute zeigt dann einen erklärten Zustand mit manuellem „Erneut
  // versuchen" — bewusst KEIN automatischer Retry (keine Endlosschleife).
  const [sessionCheckFailed, setSessionCheckFailed] = useState(false);

  const checkSession = useCallback(async () => {
    const t = getToken();
    if (!t) { setLoadingUser(false); return; }
    setLoadingUser(true);
    setSessionCheckFailed(false);
    try {
      const r = await apiFetch(`/kundenbereich`, { auth: true });
      if (r.status === 401 || r.status === 403) { setLoadingUser(false); return; } // zentraler Handler: Token weg + Hinweis
      if (!r.ok) { setSessionCheckFailed(true); setLoadingUser(false); return; }   // 5xx: Token BEHALTEN
      let d = null;
      try { d = await r.json(); } catch { d = null; }
      if (!d) { setSessionCheckFailed(true); setLoadingUser(false); return; }      // unlesbare Antwort ≠ ungültige Sitzung
      setUser(userFromKundenbereich(d));
      setAuthed(true);
      setLoadingUser(false);
    } catch {
      setSessionCheckFailed(true);                                                 // Netzfehler: Token BEHALTEN
      setLoadingUser(false);
    }
  }, []);

  useEffect(() => { checkSession(); }, [checkSession]);

  const login = useCallback(async (t) => {
    try {
      const r = await fetch(`${API}/kundenbereich`, {
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${t}` },
      });
      if (!r.ok) throw new Error();
      const d = await r.json();
      const angemeldet = userFromKundenbereich(d);
      setUser(angemeldet);
      setAuthed(true);
      setSessionExpired(false);
      // Das Benutzerobjekt statt `true` (weiterhin truthy): AuthPage wählt damit
      // das rollenabhängige Ziel, ohne auf den nächsten Render zu warten.
      return angemeldet;
    } catch {
      localStorage.removeItem("ce_token");
      return false;
    }
  }, []);

  const logout = useCallback(() => {
    anmeldungVorladen();
    // AUD-009 (Audit 2026-11-10): die Sitzung auch SERVERSEITIG beenden — das Token dieser Sitzung wird
    // widerrufen und ist danach nicht mehr verwendbar (nur diese Sitzung, andere Geräte bleiben angemeldet).
    // Best effort: offline oder bei einem Fehler wird lokal trotzdem abgemeldet; das Token läuft dann regulär ab.
    // Ohne `auth: true`: ein 401/403 dieser Anfrage (Token bereits ungültig, z. B. nach einem Passwortwechsel)
    // darf nicht den zentralen Sitzungs-abgelaufen-Hinweis auslösen — das ist eine gewollte Abmeldung.
    const tokenZumWiderruf = getToken();
    if (tokenZumWiderruf) {
      apiFetch("/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${tokenZumWiderruf}` }, timeoutMs: 5000 }).catch(() => {});
    }
    localStorage.removeItem("ce_token");
    // Temporären Versandvorgang mit abräumen: er enthält Adress- und
    // Sendungsdaten. Der Speicherschlüssel wird hier SYNCHRON entfernt; den
    // Zustand im Arbeitsspeicher leert der ShippingFlowProvider über seinen
    // authed-Wächter. Bewusst eine reine Funktion ohne React — keine Kopplung
    // von client.js oder AuthContext an einen weiteren Kontext.
    clearShippingFlowStorage();
    // Das Firmenlogo liegt als Object-URL im Arbeitsspeicher des Tabs. Es
    // überlebte sonst den Kontowechsel im selben Tab — dieselbe Bereinigung wie
    // beim zentralen 401/403-Handler oben. Ebenso das Foto des Ansprechpartners.
    clearCompanyLogoCache();
    clearAccountManagerPhotoCache();
    leereSuchworte();
    setAuthed(false);
    setUser(null);
    setSessionExpired(false);
    setSessionCheckFailed(false);
  }, []);

  const updateUser = useCallback((partial) => {
    setUser(prev => ({ ...prev, ...partial }));
  }, []);

  // Kontrollierter Refetch von /kundenbereich (Serverwahrheit). Wird nach Start/
  // Resend/Abbruch der E-Mail-Änderung aufgerufen, um den Pending-Zustand mit dem
  // Server zu synchronisieren. Nutzt `auth: true` — ein echter Session-401 löst
  // hier korrekt den globalen Logout aus. Liefert { ok }.
  const refreshUser = useCallback(async () => {
    try {
      const r = await apiFetch(`/kundenbereich`, { auth: true });
      if (!r.ok) return { ok: false };
      const d = await r.json();
      setUser(userFromKundenbereich(d));
      setAuthed(true);
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, authed, loadingUser, sessionExpired, sessionCheckFailed, retrySessionCheck: checkSession, login, logout, updateUser, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
