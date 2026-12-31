// ── Empfehlungscode aus dem Link erfassen (Vertriebspartnerprogramm) ─────────
//
// Ein Vertriebspartner teilt zwei Links: einen für Kunden (/register?ref=…)
// und einen für neue Partner (/partner-registrieren?ref=…). Diese Datei liest
// den Code beim Start der Anwendung — VOR dem ersten Rendern, nach dem Muster
// von startPwaInstallCapture —, entfernt ihn sofort aus der Adresszeile und
// hält ihn bis zur Registrierung bereit.
//
// Verbindliche Regeln:
//   • Gelesen wird ausschließlich auf /register und /registrieren (Art
//     „customer") sowie /partner-registrieren (Art „partner"). Jede andere
//     Adresse bleibt unangetastet.
//   • Format: genau 8 Zeichen aus dem Codealphabet des Servers (ohne 0, 1, I,
//     L, O, U). Die Eingabe ist case-insensitiv, gehalten wird der Code in Großbuchstaben. Ein
//     ungültiger Wert belegt nichts — der Parameter verschwindet trotzdem aus
//     der Adresszeile.
//   • Zunächst NUR im Arbeitsspeicher; damit gelingt die Zuordnung im selben
//     Besuch. In localStorage landet ein Code erst, wenn beides vorliegt: die
//     ausdrückliche Freigabe der öffentlichen Konfiguration (referralsEnabled
//     === true mit gültiger Aufbewahrungsdauer) UND die ausdrückliche
//     Einwilligung auf der Registrierungsseite (remember). Der Zeitpunkt der
//     Einwilligung steht im Eintrag; ein Eintrag ohne ihn wird nie verwendet
//     und beim Start gelöscht.
//   • Ablehnung und Widerruf (forget) löschen beide Schlüssel; der Code des
//     laufenden Besuchs bleibt. Sagt der Server ausdrücklich „keine Freigabe",
//     werden gespeicherte Codes ebenfalls entfernt. Ein gescheiterter Abruf
//     ändert nichts (weder speichern noch löschen).
//   • Getrennte Schlüssel je Art, Wert { code, capturedAt, consentAt } und nur
//     bei mehreren Codes zusätzlich `more` (je { code, capturedAt }); Ablauf
//     nach der Aufbewahrungsdauer der Konfiguration (ohne geladene
//     Konfiguration die Vertragsdauer von 30 Tagen).
//   • Der erste gültige Klick gewinnt: ein vorhandener, nicht abgelaufener
//     Code wird nicht überschrieben. Weitere Codes stehen mit ihrem Zeitpunkt
//     dahinter (höchstens fünf): Welcher Code gilt, weiß nur der Server — gilt
//     der erste nicht, zählt der nächste.
//   • Keine Vermischung: die Kundenregistrierung liest nur „customer", die
//     Partnerregistrierung nur „partner"; nach Erfolg wird genau der passende
//     Code gelöscht.
//
// Die Gültigkeit eines Codes kennt ausschließlich der Server — und keine
// Antwort verrät sie. Diese Datei prüft nur die Form.
//
// Framework-frei (.mjs) und ohne Netzzugriff: die Konfiguration lädt der
// Aufrufer (main.jsx übergibt den öffentlichen Abruf aus api/partnerApi.js).

import { referralPersistenceAllowed, retentionDaysOf } from "./salesPartnerPublicConfig.mjs";

export const REFERRAL_PARAM = "ref";
export const REFERRAL_CODE_PATTERN = /^[2-9A-HJKMNP-TV-Z]{8}$/;
export const MAX_REFERRAL_CANDIDATES = 5;
export const REFERRAL_KINDS = Object.freeze(["customer", "partner"]);
export const REFERRAL_STORAGE_KEYS = Object.freeze({
  customer: "ce_ref_customer_v1",
  partner: "ce_ref_partner_v1",
});
// Vertragswert der Aufbewahrung — gilt nur für die Ablaufprüfung, solange in
// dieser Sitzung keine Konfiguration geladen wurde. Er erlaubt NIE ein
// Speichern; dafür braucht es die Freigabe des Servers und die Einwilligung.
export const CONTRACT_RETENTION_DAYS = 30;

const REGISTRIERUNGSPFADE = Object.freeze({
  "/register": "customer",
  "/registrieren": "customer",
  "/partner-registrieren": "partner",
});
// Der Weg, auf dem ein Code einer Art geteilt wird (Admin: „Codes und Links").
const LINKPFADE = Object.freeze({ customer: "/register", partner: "/partner-registrieren" });

const TAG_MS = 24 * 60 * 60 * 1000;
const istArt = (kind) => REFERRAL_KINDS.includes(kind);

/** Bereinigter Code in Großbuchstaben oder null. */
export function normalizeReferralCode(raw) {
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return REFERRAL_CODE_PATTERN.test(code) ? code : null;
}

/** Art der Registrierung zu einem Pfad oder null (dann wird nichts gelesen). */
export function referralKindForPath(pathname) {
  if (typeof pathname !== "string" || pathname === "") return null;
  const pfad = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return Object.prototype.hasOwnProperty.call(REGISTRIERUNGSPFADE, pfad) ? REGISTRIERUNGSPFADE[pfad] : null;
}

/** Liest `ref` aus einem Suchteil und liefert den Rest ohne `ref`.
 *  Rückgabe: { present, code, search } — `search` beginnt mit „?" oder ist leer. */
export function stripReferralParam(search) {
  const params = new URLSearchParams(typeof search === "string" ? search : "");
  if (!params.has(REFERRAL_PARAM)) {
    const rest = params.toString();
    return { present: false, code: null, search: rest ? `?${rest}` : "" };
  }
  const code = normalizeReferralCode(params.get(REFERRAL_PARAM));
  params.delete(REFERRAL_PARAM);
  const rest = params.toString();
  return { present: true, code, search: rest ? `?${rest}` : "" };
}

/** Relativer Link, unter dem ein Code seiner Art geteilt wird — oder null. */
export function referralLinkPath(kind, code) {
  const sauber = normalizeReferralCode(code);
  if (!istArt(kind) || !sauber) return null;
  return `${LINKPFADE[kind]}?${REFERRAL_PARAM}=${sauber}`;
}

/** Mehrere Klicklisten zu einer: nach Klickzeit, jeder Code einmal (sein erster Klick), höchstens fünf. */
function zusammen(...listen) {
  const gesehen = new Set();
  return listen.flat()
    .sort((a, b) => a.capturedAt - b.capturedAt)
    .filter(({ code }) => !gesehen.has(code) && gesehen.add(code))
    .slice(0, MAX_REFERRAL_CANDIDATES);
}

// ── Speicherzugriff — jede Ausnahme (gesperrter Speicher) bleibt folgenlos ──
function eintragAus(wert) {
  if (!wert || typeof wert !== "object") return null;
  const code = normalizeReferralCode(wert.code);
  const { capturedAt } = wert;
  return code && wert.code === code && Number.isFinite(capturedAt) && capturedAt > 0 ? { code, capturedAt } : null;
}

/** Gespeicherte Codes einer Art ({ roh, liste, consentAt }); ohne Eintrag roh = null. */
function lesen(storage, kind) {
  const leer = { roh: null, liste: [], consentAt: null };
  if (!storage) return leer;
  let roh = null;
  try { roh = storage.getItem(REFERRAL_STORAGE_KEYS[kind]); } catch { return leer; }
  if (roh === null || roh === undefined) return leer;
  let wert = null;
  try { wert = JSON.parse(roh); } catch { wert = null; }
  const weitere = wert && typeof wert === "object" && Array.isArray(wert.more) ? wert.more : [];
  const consentAt = Number.isFinite(wert?.consentAt) && wert.consentAt > 0 ? wert.consentAt : null;
  return { roh, liste: zusammen([wert, ...weitere].map(eintragAus).filter(Boolean)), consentAt };
}

// Ohne Zeitpunkt der Einwilligung wird nichts geschrieben.
function schreiben(storage, kind, liste, consentAt) {
  if (!storage || liste.length === 0 || !consentAt) return;
  const [erster, ...weitere] = liste;
  const wert = weitere.length > 0 ? { ...erster, more: weitere, consentAt } : { ...erster, consentAt };
  try { storage.setItem(REFERRAL_STORAGE_KEYS[kind], JSON.stringify(wert)); } catch { /* gesperrt: dann eben nicht */ }
}

function entfernen(storage, kind) {
  if (!storage) return;
  try { storage.removeItem(REFERRAL_STORAGE_KEYS[kind]); } catch { /* gesperrt: nichts zu tun */ }
}

function abgelaufen(eintrag, jetzt, tage) {
  // Ein Zeitstempel aus der Zukunft ist kein „frischer" Klick, sondern ein
  // manipulierter oder verrutschter Wert — er verlängerte die Aufbewahrung.
  if (eintrag.capturedAt > jetzt) return true;
  return jetzt - eintrag.capturedAt >= tage * TAG_MS;
}

/**
 * Zustand der Erfassung. `storage` ist ein localStorage-artiges Objekt (oder
 * null), `now` liefert Millisekunden, `onChange` erfährt jede Änderung des
 * Hinweiszustands. Alles injizierbar, damit die Regeln ohne Browser prüfbar sind.
 */
export function createReferralStore({ storage = null, now = () => Date.now(), onChange = () => {} } = {}) {
  const speicher = { customer: [], partner: [] };
  // null = in dieser Sitzung keine Serveraussage; true/false = geladene Aussage.
  let freigabe = null;
  let tage = null;
  // Die Wahl dieses Besuchs: null, "declined" oder "blocked" (der Browser ließ das Speichern nicht zu).
  let wahl = null;

  // Unlesbares, Abgelaufenes und alles ohne Einwilligung belegt nichts und verschwindet beim Lesen aus dem Speicher.
  const gueltigGespeichert = (kind) => {
    const { roh, liste, consentAt } = lesen(storage, kind);
    if (roh === null) return [];
    const jetzt = now();
    const gueltig = consentAt ? liste.filter((e) => !abgelaufen(e, jetzt, tage ?? CONTRACT_RETENTION_DAYS)) : [];
    if (gueltig.length === 0) entfernen(storage, kind);
    else if (gueltig.length < liste.length) schreiben(storage, kind, gueltig, consentAt);
    return gueltig;
  };

  const loeschen = () => { for (const kind of REFERRAL_KINDS) entfernen(storage, kind); };

  const kandidaten = (kind) => {
    if (!istArt(kind)) return [];
    return zusammen(freigabe !== false ? gueltigGespeichert(kind) : [], speicher[kind]);
  };

  return {
    /** Nimmt einen Code der Art in den Arbeitsspeicher. Ungültig → nichts. */
    capture(kind, raw) {
      if (!istArt(kind)) return false;
      const code = normalizeReferralCode(raw);
      if (!code) return false;
      speicher[kind] = zusammen(speicher[kind], [{ code, capturedAt: now() }]);
      return true;
    },

    /** Liegt für irgendeine Art ein Speichereintrag vor (gleich welcher Güte)? */
    hasStoredEntries() {
      if (!storage) return false;
      return REFERRAL_KINDS.some((kind) => {
        try { return storage.getItem(REFERRAL_STORAGE_KEYS[kind]) !== null; } catch { return false; }
      });
    },

    /** Entfernt abgelaufene und unlesbare Einträge (ohne Netz). */
    sweep() {
      for (const kind of REFERRAL_KINDS) gueltigGespeichert(kind);
    },

    /** Ergebnis des Konfigurationsabrufs anwenden: { ok, config }. */
    applyConfigResult(result) {
      if (!result || result.ok !== true) return;          // Ausfall: nichts ändern
      if (!referralPersistenceAllowed(result.config)) {
        freigabe = false;
        tage = null;
        loeschen();
        onChange();
        return;
      }
      freigabe = true;
      tage = retentionDaysOf(result.config.referralRetentionDays);
      // Eine laufende Einwilligung umfasst weitere geöffnete Links; ohne sie bleibt alles im Arbeitsspeicher.
      for (const kind of REFERRAL_KINDS) {
        const vorhanden = gueltigGespeichert(kind);
        if (vorhanden.length === 0) continue;
        const alle = zusammen(vorhanden, speicher[kind]);
        if (alle.length > vorhanden.length) schreiben(storage, kind, alle, lesen(storage, kind).consentAt);
      }
      onChange();
    },

    /** Einwilligung: die Codes dieser Art speichern. false, wenn nichts gespeichert wurde. */
    remember(kind) {
      if (!istArt(kind) || freigabe !== true) return false;
      schreiben(storage, kind, kandidaten(kind), now());
      const gespeichert = gueltigGespeichert(kind).length > 0;
      wahl = gespeichert ? null : "blocked";
      onChange();
      return gespeichert;
    },

    /** Ablehnung oder Widerruf: beide Schlüssel löschen, der laufende Besuch behält seinen Code. */
    forget() {
      loeschen();
      wahl = "declined";
      onChange();
    },

    /** Was die Registrierungsseite zeigt: "none" | "visit" | "ask" | "remembered" | "declined" | "blocked".
     *  Ohne Freigabe wird nichts gespeichert; der Partnercode dieses Besuchs ordnet trotzdem zu — das sagt "visit".
     *  Ein Kundencode wird ohne Freigabe nicht ausgewertet, dann gibt es nichts zu sagen. */
    noticeState(kind) {
      if (!istArt(kind)) return "none";
      if (freigabe !== false && gueltigGespeichert(kind).length > 0) return "remembered";
      if (speicher[kind].length === 0) return "none";
      if (freigabe !== true) return kind === "partner" ? "visit" : "none";
      return wahl ?? "ask";
    },

    /** Aufbewahrungsdauer in Tagen, die der Hinweis nennt. */
    retentionDays() {
      return tage ?? CONTRACT_RETENTION_DAYS;
    },

    /** Der Code, den eine Registrierung dieser Art mitsendet — oder null. */
    codeFor(kind) {
      return kandidaten(kind)[0]?.code ?? null;
    },

    /** Alle gemerkten Codes dieser Art nach Klickzeit: [{ code, capturedAt }]. */
    candidatesFor(kind) {
      return kandidaten(kind);
    },

    /** Nach erfolgreicher Registrierung: genau diese Art vergessen. */
    clear(kind) {
      if (!istArt(kind)) return;
      speicher[kind] = [];
      entfernen(storage, kind);
      onChange();
    },
  };
}

// ── Anbindung an den Browser ─────────────────────────────────────────────────
function browserSpeicher(win) {
  try {
    const s = win.localStorage;
    return s && typeof s.getItem === "function" ? s : null;
  } catch {
    return null;
  }
}

let aktiv = null;
// Unabhängig von der Instanz: die Oberfläche meldet sich an, sobald sie rendert.
const zuhoerer = new Set();

/**
 * Einmal beim Start (main.jsx) aufrufen. Liest den Code der aktuellen Adresse,
 * entfernt `ref` sofort per history.replaceState und lädt — nur wenn es etwas
 * zu entscheiden gibt — die öffentliche Konfiguration über `loadConfig`
 * (liefert { ok, config }).
 */
export function startReferralCapture({ win = typeof window === "undefined" ? null : window, loadConfig, now } = {}) {
  if (aktiv || !win) return aktiv;
  aktiv = createReferralStore({ storage: browserSpeicher(win), now: now || (() => Date.now()), onChange: () => { for (const f of zuhoerer) f(); } });

  const loc = win.location || {};
  const kind = referralKindForPath(loc.pathname);
  let erfasst = false;
  if (kind) {
    const { present, code, search } = stripReferralParam(loc.search);
    if (present) {
      try {
        win.history.replaceState(win.history.state, "", `${loc.pathname}${search}${loc.hash || ""}`);
      } catch { /* ohne History-API bleibt nur die Adresszeile stehen */ }
      erfasst = code ? aktiv.capture(kind, code) : false;
    }
  }
  aktiv.sweep();

  const store = aktiv;
  if (typeof loadConfig === "function" && (erfasst || (kind && store.hasStoredEntries()))) {
    Promise.resolve()
      .then(() => loadConfig())
      .then((ergebnis) => store.applyConfigResult(ergebnis), () => { /* Ausfall: nichts ändern */ });
  }
  return aktiv;
}

/** Code der Art für die Registrierung — null ohne Erfassung. */
export function referralCodeFor(kind) {
  return aktiv ? aktiv.codeFor(kind) : null;
}

/** Alle gemerkten Codes der Art nach Klickzeit — leer ohne Erfassung. */
export function referralCandidatesFor(kind) {
  return aktiv ? aktiv.candidatesFor(kind) : [];
}

/** Nach erfolgreicher Registrierung der Art aufrufen. */
export function clearReferral(kind) {
  if (aktiv) aktiv.clear(kind);
}

// Für den Hinweis auf den Registrierungsseiten (components/auth/ReferralNotice.jsx).
export const referralNoticeState = (kind) => (aktiv ? aktiv.noticeState(kind) : "none");
export const referralRetentionDays = () => (aktiv ? aktiv.retentionDays() : CONTRACT_RETENTION_DAYS);
export const rememberReferral = (kind) => (aktiv ? aktiv.remember(kind) : false);
export function forgetReferrals() {
  if (aktiv) aktiv.forget();
}
export function subscribeReferral(f) {
  zuhoerer.add(f);
  return () => zuhoerer.delete(f);
}

/** Nur für Tests: die Modulinstanz zurücksetzen. */
export function __resetReferralCaptureForTests() {
  aktiv = null;
}
