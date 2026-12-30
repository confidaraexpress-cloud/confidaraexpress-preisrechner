// Persönlicher ConfidaraExpress-Ansprechpartner in der Seitenleiste (Betreiberentscheidung 2026-12-29) — reine
// Ansichtslogik ohne React, damit sie ohne DOM prüfbar bleibt.
//
// Quelle ist allein das Serverfeld `accountManager` aus GET /kundenbereich (AuthContext faltet es ins Benutzerobjekt):
// Name, Telefon (Anzeige und tel:-Ziel), E-Mail und die Fotoversion. Das Frontend kennt keine Personen und keine
// Kontaktdaten der Ansprechpartner — fehlt das Feld oder ist es unvollständig, zeigt die Karte den allgemeinen
// ConfidaraExpress-Kundenservice, nie eine geratene Person (auch die öffentliche Demo, die null liefert).

export const ANSPRECH_TEXT = Object.freeze({
  rolle: "Ihr persönlicher Ansprechpartner",
  // Zweite Zeile unter dem Namen: kurz genug für die Leiste, ohne umzubrechen.
  zeile: "Ihr Ansprechpartner",
  serviceName: "ConfidaraExpress",
  serviceRolle: "Kundenservice",
  // Name des Bereichs (Orientierungspunkt) — mit Person bzw. ohne Zuordnung.
  bereichPerson: "Ihr persönlicher Ansprechpartner",
  bereichService: "ConfidaraExpress Kundenservice",
  // Nummer und Adresse sind selbst die Verweise; ihre Art steht nur vorgelesen davor.
  telefon: "Telefon: ",
  email: "E-Mail: ",
  rueckruf: "Rückruf anfordern",
});

// Gerätebezogene Vorliebe, kein Kontodatum: „zu“ oder „auf“, sonst entscheidet die Fensterhöhe. Es wird nichts über die
// Person oder das Konto abgelegt.
export const KARTE_SPEICHER_SCHLUESSEL = "ce_ansprechpartner_karte";

const SCHLUESSEL_RE = /^[a-z]{2,32}$/;
const EMAIL_RE = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,190}\.[a-z]{2,24}$/i;
const TEL_HREF_RE = /^tel:\+[1-9][0-9]{6,14}$/;
const VERSION_RE = /^[0-9a-f]{6,64}$/;

const text = (w, max) => (typeof w === "string" && w.trim() !== "" && w.length <= max ? w.trim() : null);

// Die Fotoversion ist der Anfang der SHA-256 der Bilddatei. Passen die Bytes nicht dazu, gehören sie zu einer anderen
// Person oder Fassung (etwa während einer Auslieferung), und die Karte bleibt bei den Initialen. Ohne WebCrypto
// (unverschlüsselte Adresse in der Entwicklung) entfällt die Probe.
export async function fotoPasstZurVersion(bytes, version, subtle = globalThis.crypto?.subtle) {
  if (!subtle) return true;
  const summe = new Uint8Array(await subtle.digest("SHA-256", bytes));
  return Array.from(summe, (b) => b.toString(16).padStart(2, "0")).join("").startsWith(version);
}

export function initialen(name) {
  const worte = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (worte.length === 0) return "";
  const erste = worte[0][0] || "";
  const letzte = worte.length > 1 ? worte[worte.length - 1][0] || "" : "";
  return `${erste}${letzte}`.toUpperCase();
}

// Lokaler Teil und Domain getrennt: die Karte setzt dazwischen eine Umbruchstelle (<wbr>) vor dem „@“ — passt die
// Adresse nicht in die Zeile (große Schrift), bricht sie nur dort und nie mitten im Namen oder in der Domain.
export function emailTeile(email) {
  const i = email.indexOf("@");
  return { lokal: email.slice(0, i), domain: email.slice(i) };
}

// Ansicht der Karte. art "person": alle Angaben vollständig und plausibel; sonst art "service".
export function ansprechpartnerAnsicht(accountManager) {
  const am = accountManager && typeof accountManager === "object" ? accountManager : null;
  const name = am ? text(am.name, 80) : null;
  const anzeige = am && am.phone ? text(am.phone.display, 30) : null;
  const href = am && am.phone && typeof am.phone.href === "string" && TEL_HREF_RE.test(am.phone.href) ? am.phone.href : null;
  const email = am && typeof am.email === "string" && EMAIL_RE.test(am.email) ? am.email : null;
  const key = am && typeof am.key === "string" && SCHLUESSEL_RE.test(am.key) ? am.key : null;
  if (!name || !anzeige || !href || !email || !key) {
    return Object.freeze({
      art: "service", name: ANSPRECH_TEXT.serviceName, rolle: ANSPRECH_TEXT.serviceRolle,
      initialen: "", telefon: null, email: null, fotoVersion: null,
    });
  }
  const version = am.photo && typeof am.photo.version === "string" && VERSION_RE.test(am.photo.version) ? am.photo.version : null;
  return Object.freeze({
    art: "person", key, name, rolle: ANSPRECH_TEXT.rolle, initialen: initialen(name),
    telefon: Object.freeze({ anzeige, href }),
    email: Object.freeze({ adresse: email, href: `mailto:${email}`, ...emailTeile(email) }),
    fotoVersion: version,
  });
}

// Vorliebe „auf“ oder „zu“. Jeder Zugriff kann werfen (privates Fenster, gesperrter Speicher) — dann gilt der Standard,
// und die Karte funktioniert unverändert.
export function karteWahl(speicher) {
  try {
    const wert = speicher ? speicher.getItem(KARTE_SPEICHER_SCHLUESSEL) : null;
    return wert === "zu" || wert === "auf" ? wert : null;
  } catch { return null; }
}

export function karteWahlMerken(speicher, wahl) {
  try {
    if (speicher && (wahl === "zu" || wahl === "auf")) speicher.setItem(KARTE_SPEICHER_SCHLUESSEL, wahl);
  } catch { /* Vorliebe nicht speicherbar: sie gilt dann nur bis zum Neuladen */ }
}

// Startzustand ohne eigene Wahl: aufgeklappt, wo die feste Leiste steht und die Fensterhöhe für Navigation und Kontakt
// reicht (in em, damit eine große Browserschrift wie wenig Platz zählt). Im Menü des Telefons beginnt der Kontakt als
// eine Zeile, damit die Navigation vollständig sichtbar bleibt.
export const PLATZ_FUER_KARTE = "(min-width: 861px) and (min-height: 60em)";

export function karteOffen({ wahl, platz }) {
  return wahl ? wahl === "auf" : Boolean(platz);
}
