// Texte des Empfehlungshinweises auf den Registrierungsseiten: Zuordnung, Frage nach der Speicherung im Browser,
// Bestätigung und Widerruf. Die Regeln der Speicherung stehen in referralCapture.mjs, die Darstellung in
// components/auth/ReferralNotice.jsx.
//
// Beide Wahlen sind gleichrangig; ohne Zustimmung läuft die Registrierung unverändert. Der erste Satz sagt, wer danach
// was sieht: beim Kunden der zugeordnete Partner, beim Partner die beiden Ebenen über ihm.

export const REFERRAL_NOTICE_TEXT = Object.freeze({
  lead: Object.freeze({
    customer: "Sie nutzen einen Empfehlungslink. Mit der Registrierung ordnen wir Ihr Konto dem Vertriebspartner zu, der Sie zuerst empfohlen hat. Er sieht dann Ihren Firmennamen, den Beginn der Zuordnung, den Status Ihres Kontos und die Anzahl Ihrer Sendungen und Pakete. Zu jeder Sendung, für die er eine Provision erhält, sieht er Datum, Berechnungsgrundlage, Satz und Betrag und ob die Rechnung bezahlt ist.",
    partner: "Sie nutzen einen Empfehlungslink. Mit Ihrem Antrag verbinden wir Sie mit dem Vertriebspartner, der Sie zuerst empfohlen hat. Nach der Freigabe sehen er und der Partner, der ihn geworben hat, Ihren Namen, ob Ihr Partnerkonto aktiv ist und seit wann. Zu ihren Provisionen aus Ihrer Vermittlung sehen sie Datum, Berechnungsgrundlage, Satz und Betrag und außerdem, ob die Rechnung des Kunden bezahlt ist.",
  }),
  ask: (dauer) => `Möchten Sie sich erst später registrieren? Dann kann Ihr Browser die Empfehlung ${dauer} speichern: die Codes der Empfehlungslinks, die Sie öffnen, und den Zeitpunkt. Das ist freiwillig. Sie können es hier jederzeit widerrufen.`,
  remembered: (dauer) => `Ihr Browser speichert die Empfehlung ${dauer}.`,
  visit: "Die Empfehlung gilt für diesen Besuch. Ihr Browser speichert sie nicht.",
  declined: "Die Empfehlung wird nicht gespeichert. Sie gilt nur für diesen Besuch.",
  blocked: "Ihr Browser lässt das Speichern nicht zu. Die Empfehlung gilt nur für diesen Besuch.",
  deleted: "Die gespeicherte Empfehlung ist gelöscht.",
  save: "Empfehlung speichern",
  dontSave: "Nicht speichern",
  revoke: "Nicht mehr speichern",
});

const T = REFERRAL_NOTICE_TEXT;
const dauer = (tage) => (tage === 1 ? "für einen Tag" : `bis zu ${tage} Tage`);
const SPEICHERN = Object.freeze({ action: "remember", label: T.save });

/** Anzeige zu einem Zustand aus referralNoticeState: { lead, text, actions } oder null (nichts anzeigen).
 *  `deleted`: in diesem Besuch wurde hier gelöscht und es liegt kein Code mehr vor. */
export function referralNoticeView({ kind, state, days, deleted = false }) {
  const lead = T.lead[kind] ?? null;
  switch (state) {
    case "ask":
      return { lead, text: T.ask(dauer(days)), actions: [SPEICHERN, { action: "forget", label: T.dontSave }] };
    case "remembered":
      return { lead, text: T.remembered(dauer(days)), actions: [{ action: "forget", label: T.revoke }] };
    case "declined":
      return { lead, text: T.declined, actions: [SPEICHERN] };
    case "visit":
      return { lead, text: T.visit, actions: [] };
    case "blocked":
      return { lead, text: T.blocked, actions: [] };
    default:
      return deleted ? { lead: null, text: T.deleted, actions: [] } : null;
  }
}
