/* ── Passkeys im Browser (Admin, Betreiberauftrag 2026-11-22, D7) ───────────────────────────────────────────────────
   Der Server (@simplewebauthn/server) liefert Optionen als JSON mit base64url-Werten und erwartet die Antwort des
   Browsers in derselben Form. Diese Datei übersetzt in beide Richtungen — ohne Bibliothek, ohne eigene Kryptografie:
   Schlüssel erzeugt und signiert allein der Authenticator des Geräts; Fingerabdruck oder Gesicht verlassen das Gerät
   nie, hier kommt nur die Signatur an.

   Bewusst eigene Umrechnung statt PublicKeyCredential.parse…FromJSON/toJSON: die gibt es erst in jüngeren Browsern, und
   die Umrechnung ist hier in Node prüfbar (webauthn.test.mjs). */

const B64URL = /^[A-Za-z0-9_-]*$/;

/** base64url (ohne Füllzeichen) → ArrayBuffer. Wirft bei ungültiger Eingabe. */
export function base64urlZuPuffer(text) {
  if (typeof text !== "string" || !B64URL.test(text)) throw new TypeError("Ungültiger base64url-Wert");
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((text.length + 3) % 4);
  const roh = atob(b64);
  const bytes = new Uint8Array(roh.length);
  for (let i = 0; i < roh.length; i++) bytes[i] = roh.charCodeAt(i);
  return bytes.buffer;
}

/** ArrayBuffer oder TypedArray → base64url ohne Füllzeichen. */
export function pufferZuBase64url(puffer) {
  const bytes = puffer instanceof ArrayBuffer ? new Uint8Array(puffer) : new Uint8Array(puffer.buffer, puffer.byteOffset, puffer.byteLength);
  let roh = "";
  for (let i = 0; i < bytes.length; i++) roh += String.fromCharCode(bytes[i]);
  return btoa(roh).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const zugangsdaten = (liste) => (Array.isArray(liste) ? liste : []).map((c) => ({
  type: c.type || "public-key",
  id: base64urlZuPuffer(c.id),
  ...(Array.isArray(c.transports) && c.transports.length ? { transports: c.transports } : {}),
}));

/** Server-JSON → PublicKeyCredentialCreationOptions (Einrichtung). */
export function erstellOptionen(json) {
  if (!json || typeof json !== "object" || !json.user || !json.rp) throw new TypeError("Unvollständige Einrichtungsoptionen");
  const { challenge, user, excludeCredentials, hints, ...rest } = json;
  return {
    ...rest,
    challenge: base64urlZuPuffer(challenge),
    user: { ...user, id: base64urlZuPuffer(user.id) },
    excludeCredentials: zugangsdaten(excludeCredentials),
  };
}

/** Server-JSON → PublicKeyCredentialRequestOptions (Anmeldung und Bestätigung). */
export function anfrageOptionen(json) {
  if (!json || typeof json !== "object" || typeof json.challenge !== "string") throw new TypeError("Unvollständige Anfrageoptionen");
  const { challenge, allowCredentials, hints, ...rest } = json;
  return { ...rest, challenge: base64urlZuPuffer(challenge), allowCredentials: zugangsdaten(allowCredentials) };
}

const erweiterungen = (cred) => {
  try { return typeof cred.getClientExtensionResults === "function" ? cred.getClientExtensionResults() : {}; } catch { return {}; }
};

/** Ergebnis von navigator.credentials.create → RegistrationResponseJSON. */
export function registrierungAlsJson(cred) {
  const r = cred.response;
  const antwort = {
    clientDataJSON: pufferZuBase64url(r.clientDataJSON),
    attestationObject: pufferZuBase64url(r.attestationObject),
  };
  if (typeof r.getTransports === "function") {
    try { antwort.transports = r.getTransports(); } catch { /* optional */ }
  }
  return {
    id: cred.id,
    rawId: pufferZuBase64url(cred.rawId),
    type: cred.type,
    response: antwort,
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
    clientExtensionResults: erweiterungen(cred),
  };
}

/** Ergebnis von navigator.credentials.get → AuthenticationResponseJSON. */
export function bestaetigungAlsJson(cred) {
  const r = cred.response;
  return {
    id: cred.id,
    rawId: pufferZuBase64url(cred.rawId),
    type: cred.type,
    response: {
      clientDataJSON: pufferZuBase64url(r.clientDataJSON),
      authenticatorData: pufferZuBase64url(r.authenticatorData),
      signature: pufferZuBase64url(r.signature),
      ...(r.userHandle ? { userHandle: pufferZuBase64url(r.userHandle) } : {}),
    },
    authenticatorAttachment: cred.authenticatorAttachment || undefined,
    clientExtensionResults: erweiterungen(cred),
  };
}

/** Kann dieser Browser überhaupt Passkeys? (Die Plattform kann trotzdem keinen Authenticator haben.) */
export function passkeysVerfuegbar(umgebung = globalThis) {
  return Boolean(umgebung && umgebung.PublicKeyCredential && umgebung.navigator && umgebung.navigator.credentials
    && typeof umgebung.navigator.credentials.get === "function");
}

/* Fragt den Browser selbst, nicht eine Erweiterung. Passwort-Manager (belegt an Bitwarden 2026.11) legen eigene Fassungen
   von get und create auf navigator.credentials und halten die Anfrage fest, bis jemand in ihrem Fenster antwortet; der
   Passkey des Geräts kam dadurch nie an die Reihe. Die Funktionen des Browsers liegen unverändert am Prototyp.
   Folge: Admin-Passkeys liegen auf dem Gerät oder Handy, nie im Tresor einer Erweiterung, in dem oft auch das Passwort
   steht. Prüfungen von Browser und Server bleiben dieselben. */
function browserAnfrage(art, optionen) {
  const behaelter = navigator.credentials;
  const Klasse = globalThis.CredentialsContainer;
  const original = Klasse && Klasse.prototype[art];
  return typeof original === "function" && behaelter instanceof Klasse
    ? original.call(behaelter, optionen)
    : behaelter[art](optionen);
}

/** Nach dieser Zeit ohne Antwort erklärt die Oberfläche, wo das Bestätigungsfenster sein kann. */
export const PASSKEY_HINWEIS_NACH_MS = 6 * 1000;
/** Spätestens dann endet das Warten: Anmeldeticket und Herausforderung gelten auf dem Server höchstens fünf Minuten. */
export const PASSKEY_HOECHSTDAUER_MS = 5 * 60 * 1000;

export const PASSKEY_TEXTE = Object.freeze({
  abgebrochen: "Die Bestätigung wurde abgebrochen oder ist abgelaufen. Bitte versuchen Sie es erneut.",
  schonVorhanden: "Auf diesem Gerät ist bereits ein Passkey für Ihr Konto gespeichert.",
  falscheAdresse: "Passkeys sind auf dieser Adresse nicht verfügbar. Bitte öffnen Sie den Adminbereich über confidaraexpress.de.",
  nichtUnterstuetzt: "Dieser Browser unterstützt keine Passkeys. Bitte verwenden Sie einen aktuellen Browser oder einen Wiederherstellungscode.",
  allgemein: "Der Passkey konnte nicht verwendet werden. Bitte versuchen Sie es erneut.",
  keineAntwort: "Es kam keine Bestätigung an. Bitte versuchen Sie es erneut.",
  wartehinweis: "Kein Bestätigungsfenster zu sehen? Es kann hinter einem anderen Fenster liegen oder zu Ihrem Passwort-Manager gehören. Sie können die Bestätigung abbrechen und es erneut versuchen.",
  abbrechen: "Bestätigung abbrechen",
});

/** Fehler des Browsers (DOMException) → verständlicher Satz. Nie die Rohmeldung. */
export function passkeyFehlertext(fehler, { einrichtung = false } = {}) {
  const name = fehler && fehler.name;
  if (name === "NotAllowedError" || name === "AbortError") return PASSKEY_TEXTE.abgebrochen;
  if (name === "TimeoutError") return PASSKEY_TEXTE.keineAntwort;
  if (name === "InvalidStateError") return einrichtung ? PASSKEY_TEXTE.schonVorhanden : PASSKEY_TEXTE.allgemein;
  if (name === "SecurityError") return PASSKEY_TEXTE.falscheAdresse;
  if (name === "NotSupportedError") return PASSKEY_TEXTE.nichtUnterstuetzt;
  return PASSKEY_TEXTE.allgemein;
}

/* Wartet auf den Browser, aber nie unbegrenzt und immer abbrechbar. Ein Browser oder eine Erweiterung dazwischen
   muss weder das Abbruchsignal noch die Zeitvorgabe der Optionen beachten; deshalb entscheidet hier das Rennen und
   nicht allein das Signal. Eine Antwort nach dem Ende wird verworfen und nie an den Server geschickt. */
async function mitAbbruch(aufruf, { signal, hoechstdauerMs = PASSKEY_HOECHSTDAUER_MS } = {}) {
  const fehlerMit = (name, zusatz) => Object.assign(new Error("Passkey-Anfrage beendet"), { name }, zusatz);
  const selbst = () => fehlerMit("AbortError", { selbstAbgebrochen: true });
  if (signal && signal.aborted) throw selbst();
  const regler = new AbortController();
  let uhr;
  let beiAbbruch;
  const ende = new Promise((_, ablehnen) => {
    beiAbbruch = () => { ablehnen(selbst()); regler.abort(); };
    if (signal) signal.addEventListener("abort", beiAbbruch, { once: true });
    uhr = setTimeout(() => { ablehnen(fehlerMit("TimeoutError")); regler.abort(); }, hoechstdauerMs);
  });
  try {
    return await Promise.race([aufruf(regler.signal), ende]);
  } finally {
    clearTimeout(uhr);
    if (signal) signal.removeEventListener("abort", beiAbbruch);
  }
}

/** Fragt den Authenticator nach einer Bestätigung (Anmeldung, Step-up) und liefert die JSON-Antwort. */
export async function passkeyBestaetigen(optionenJson, { signal, hoechstdauerMs } = {}) {
  if (!passkeysVerfuegbar()) { const e = new Error("nicht unterstützt"); e.name = "NotSupportedError"; throw e; }
  const publicKey = anfrageOptionen(optionenJson);
  const cred = await mitAbbruch((s) => browserAnfrage("get", { publicKey, signal: s }), { signal, hoechstdauerMs });
  if (!cred) { const e = new Error("keine Antwort"); e.name = "NotAllowedError"; throw e; }
  return bestaetigungAlsJson(cred);
}

/** Legt mit dem Authenticator einen neuen Passkey an und liefert die JSON-Antwort. */
export async function passkeyErstellen(optionenJson, { signal, hoechstdauerMs } = {}) {
  if (!passkeysVerfuegbar()) { const e = new Error("nicht unterstützt"); e.name = "NotSupportedError"; throw e; }
  const publicKey = erstellOptionen(optionenJson);
  const cred = await mitAbbruch((s) => browserAnfrage("create", { publicKey, signal: s }), { signal, hoechstdauerMs });
  if (!cred) { const e = new Error("keine Antwort"); e.name = "NotAllowedError"; throw e; }
  return registrierungAlsJson(cred);
}
