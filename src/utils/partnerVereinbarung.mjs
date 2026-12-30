/* ── Nachträgliche Zustimmung zur Vertriebspartnervereinbarung (/partner/vereinbarung) ──────────────────────────────
   Für Bewerber, deren Antrag ohne Vertragsannahme eingegangen ist: Fassung lesen, mit E-Mail und Passwort des Antrags
   ausweisen, aktiv zustimmen (POST /api/sales-partner/accept-agreement). Ob für ein Konto eine Zustimmung offen ist,
   entscheidet der Server — erst nach dem richtigen Passwort und ohne Grund. Diese Datei liest seine Antworten; sie
   formuliert keinen Vertragstext: der Satz der Zustimmung ist der der Registrierung (partnerVereinbarung.test.mjs Z2). */
import { mapLoginError } from "./authErrors.mjs";
import { PARTNER_REG_TEXTS } from "./registrationValidation.mjs";
import { readAgreementResponse } from "./salesPartnerAgreement.mjs";

export const ZUSTIMMUNG_TEXT = Object.freeze({
  seitentitel: "Zustimmung zur Vertriebspartnervereinbarung",
  einleitung: "Sie haben sich als Vertriebspartner beworben und der Vereinbarung noch nicht zugestimmt? Das holen Sie hier nach.",
  dokument: "Vertriebspartnervereinbarung",
  lesen: "Vertriebspartnervereinbarung lesen",
  neuerTab: "(öffnet in einem neuen Tab)",
  titel: "Vereinbarung zustimmen",
  text: "Weisen Sie sich mit den Zugangsdaten aus Ihrer Bewerbung aus.",
  email: "E-Mail-Adresse",
  passwort: "Passwort",
  absenden: "Zustimmen",
  laeuft: "Wird gespeichert …",
  fehltEingabe: "Bitte geben Sie E-Mail-Adresse und Passwort ein.",
  andereFassung: "Inzwischen gilt eine andere Fassung. Bitte lesen Sie sie und stimmen Sie erneut zu.",
  nichtOffen: "Für dieses Konto ist keine Zustimmung offen. Bitte wenden Sie sich an den Support.",
  zuViele: "Zu viele Versuche. Bitte warten Sie 15 Minuten und versuchen Sie es dann erneut.",
  serverfehler: "Ihre Zustimmung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
  unklar: "Wir konnten nicht feststellen, ob Ihre Zustimmung gespeichert wurde. Bitte versuchen Sie es erneut; eine bereits gespeicherte Zustimmung bleibt bestehen.",
  keineTitel: "Derzeit nichts zu bestätigen",
  keine: "Im Moment ist keine Fassung der Vertriebspartnervereinbarung veröffentlicht. Sie müssen nichts tun.",
  ladefehlerTitel: "Vereinbarung nicht geladen",
  ladefehler: "Die aktuelle Fassung konnte nicht geladen werden. Bitte versuchen Sie es erneut.",
  erneut: "Erneut versuchen",
  laedt: "Die aktuelle Fassung wird geladen …",
  fertigTitel: "Zustimmung gespeichert",
  fertig: "Wir prüfen Ihren Antrag und melden uns per E-Mail.",
  fertigBereits: "Dieser Fassung hatten Sie bereits zugestimmt. Wir prüfen Ihren Antrag und melden uns per E-Mail.",
  zurAnmeldungFrage: "Ihr Konto ist schon freigeschaltet?",
  zurAnmeldung: "Zur Anmeldung",
});

/** GET /api/sales-partner/agreement → { phase: bereit | keine | ohneDokument | fehler, agreement }. */
export function vereinbarungsStand(raw) {
  const { ok, agreement } = readAgreementResponse(raw);
  if (!ok) return { phase: "fehler", agreement: null };
  if (!agreement) return { phase: "keine", agreement: null };
  return { phase: agreement.documentPath ? "bereit" : "ohneDokument", agreement };
}

export function zustimmungsSatz(version) {
  return `Ich akzeptiere die Vertriebspartnervereinbarung in der Fassung ${version}.`;
}

/** Erste fehlende Angabe oder null. Als Zustimmung gilt nur ein echtes true. */
export function zustimmungsFehler({ email, password, zugestimmt }) {
  if (typeof email !== "string" || email.trim() === "") return { feld: "email", text: ZUSTIMMUNG_TEXT.fehltEingabe };
  if (typeof password !== "string" || password === "") return { feld: "password", text: ZUSTIMMUNG_TEXT.fehltEingabe };
  if (zugestimmt !== true) return { feld: "zustimmung", text: PARTNER_REG_TEXTS.agreementRequired };
  return null;
}

export function zustimmungsBody({ email, password, version }) {
  return { email: email.trim(), password, acceptedAgreementVersion: version };
}

/** Antwort des Servers → gespeichert | nichtVerfuegbar | andereFassung | fehler (mit Feld für den Fokus). */
export function zustimmungsAntwort(status, body) {
  const d = body && typeof body === "object" ? body : {};
  const fehler = (text, feld = null) => ({ art: "fehler", feld, text });
  if (status === 200) {
    const version = typeof d.acceptedVersion === "string" ? d.acceptedVersion.trim() : "";
    // Ohne den Beleg des Servers keine Erfolgsmeldung: hier geht es um eine Willenserklärung.
    if (d.code !== "AGREEMENT_ACCEPTED" || version === "") return fehler(ZUSTIMMUNG_TEXT.unklar);
    return { art: "gespeichert", version, acceptedAt: typeof d.acceptedAt === "string" ? d.acceptedAt : null, bereits: d.alreadyAccepted === true };
  }
  if (d.code === "SALES_PARTNER_AGREEMENT_UNAVAILABLE") return { art: "nichtVerfuegbar" };
  if (d.code === "AGREEMENT_REQUIRED") return { art: "andereFassung" };
  if (status === 401) return fehler(mapLoginError(401, null), "password");
  if (status === 403) return fehler(ZUSTIMMUNG_TEXT.nichtOffen);
  if (status === 429) return fehler(ZUSTIMMUNG_TEXT.zuViele);
  return fehler(ZUSTIMMUNG_TEXT.serverfehler);
}
