// Mailstand der Aktivierungsmail, getrennt vom Kontostand (GET /admin/users/:id, Feld `activationEmail`).
// Freigeschaltet heißt nicht benachrichtigt, und „an den Maildienst übergeben“ heißt nicht zugestellt. Ob erneut gesendet
// werden darf und ob es dafür eine ausdrückliche Bestätigung braucht, entscheidet allein der Server.

const STAND = Object.freeze({
  not_recorded: { badge: "badge-gray", label: "Nicht erfasst",
    text: "Für dieses Konto ist kein Versand der Aktivierungsmail festgehalten." },
  pending: { badge: "badge-yellow", label: "Noch nicht gesendet",
    text: "Die Aktivierungsmail ist vorgemerkt, aber noch nicht gesendet." },
  sending: { badge: "badge-blue", label: "Wird gesendet",
    text: "Der Versand läuft. Bitte aktualisieren Sie den Stand in einem Moment." },
  sent: { badge: "badge-blue", label: "An den Maildienst übergeben",
    text: "Ob die Mail im Postfach des Kunden angekommen ist, ist damit nicht bestätigt." },
  failed: { badge: "badge-red", label: "Nicht gesendet",
    text: "Der Maildienst hat die Aktivierungsmail abgelehnt. Bitte prüfen Sie die Login-E-Mail und senden Sie erneut." },
  unclear: { badge: "badge-yellow", label: "Ausgang unklar",
    text: "Der Kunde kann die Aktivierungsmail bereits erhalten haben. Bitte fragen Sie im Zweifel nach." },
  suppressed: { badge: "badge-gray", label: "Im Testbetrieb nicht gesendet",
    text: "Der Testbetrieb hat den Versand unterdrückt. Der Kunde hat keine Mail erhalten." },
});
const UNBEKANNT = { badge: "badge-gray", label: "Stand nicht erkennbar", text: "Bitte laden Sie die Seite neu." };

const zahl = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const zeit = (v) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : null);

/** Der Stand aus einer Antwort, die ihn trägt; `null`, wenn das Feld fehlt oder das Konto keine Aktivierungsmail hat. */
export function readActivationEmail(antwort) {
  const roh = antwort && typeof antwort === "object" ? antwort.activationEmail : null;
  if (!roh || typeof roh !== "object" || typeof roh.status !== "string") return null;
  const bekannt = Object.hasOwn(STAND, roh.status);
  const revision = zahl(roh.revision);
  const versuche = zahl(roh.attempts) ?? 0;
  return {
    status: roh.status, ...(bekannt ? STAND[roh.status] : UNBEKANNT),
    revision, versuche,
    letzterVersuch: zeit(roh.lastAttemptAt), uebergeben: zeit(roh.handedOverAt),
    // Ohne erkannten Stand oder ohne Fassung wird nie gesendet.
    erneutMoeglich: bekannt && revision !== null && roh.resendAllowed === true,
    bestaetigung: roh.confirmationRequired === true,
    grund: roh.confirmationReason === "already_sent" || roh.confirmationReason === "outcome_unknown" ? roh.confirmationReason : null,
  };
}

export const ACTIVATION_EMAIL_TEXT = Object.freeze({
  titel: "Aktivierungsmail",
  erlaeuterung: "Der Mailstand ist unabhängig vom Kontostand: Das Konto ist auch ohne diese Mail nutzbar.",
  aktualisieren: "Stand aktualisieren",
  nichtMoeglich: "Senden ist erst möglich, wenn das Konto freigeschaltet ist.",
  laeuft: "Wird gesendet…",
});

export const activationEmailButton = (mail) =>
  (mail && mail.versuche > 0 ? "Aktivierungsmail erneut senden" : "Aktivierungsmail senden");

/** Dialogtext vor dem Versand. Ein zweiter Versand nennt, was der Kunde schon haben kann. */
export function activationEmailDialog(mail) {
  const titel = `${activationEmailButton(mail).replace(/ senden$/, "")} senden?`;
  if (mail?.grund === "already_sent") {
    return { titel, bestaetigen: "Noch einmal senden",
      text: "Die Aktivierungsmail wurde bereits an den Maildienst übergeben. Der Kunde erhält sie dann ein zweites Mal." };
  }
  if (mail?.grund === "outcome_unknown" || mail?.status === "unclear") {
    return { titel, bestaetigen: "Erneut senden",
      text: "Der letzte Ausgang ist unklar. Der Kunde kann die Mail schon erhalten haben und bekommt sie dann doppelt." };
  }
  return { titel, bestaetigen: "Jetzt senden", text: "Der Kunde erhält die Nachricht, dass sein Konto freigeschaltet ist." };
}

const AUSGANG = Object.freeze({
  sent: { type: "success", text: "Die Aktivierungsmail wurde an den Maildienst übergeben. Eine Zustellung ist damit nicht bestätigt." },
  failed: { type: "error", text: "Die Aktivierungsmail wurde nicht gesendet. Bitte prüfen Sie die Login-E-Mail und versuchen Sie es erneut." },
  unclear: { type: "info", text: "Der Ausgang ist unklar. Der Kunde kann die Mail erhalten haben. Bitte prüfen Sie den Stand, bevor Sie erneut senden." },
  suppressed: { type: "info", text: "Der Testbetrieb hat den Versand unterdrückt. Der Kunde hat keine Mail erhalten." },
});
const ABGELEHNT = Object.freeze({
  ACTIVATION_EMAIL_NOT_APPLICABLE: "Für dieses Konto gibt es keine Aktivierungsmail.",
  ACTIVATION_EMAIL_ACCOUNT_NOT_APPROVED: "Das Konto ist nicht freigeschaltet. Bitte schalten Sie es zuerst frei.",
  ACTIVATION_EMAIL_IN_PROGRESS: "Die Aktivierungsmail wird gerade gesendet. Bitte aktualisieren Sie den Stand in einem Moment.",
  ACTIVATION_EMAIL_STATE_CHANGED: "Der Stand hat sich inzwischen geändert. Es wurde nichts gesendet. Bitte prüfen Sie den aktuellen Stand.",
  ACTIVATION_EMAIL_CONFIRMATION_REQUIRED: "Der Kunde kann die Mail schon haben. Es wurde nichts gesendet. Bitte bestätigen Sie den erneuten Versand.",
});

/** Rückmeldung je Ausgang. `status` null: keine Antwort — dann ist der Ausgang unbekannt, nie „nicht gesendet“. */
export function activationEmailMessage(status, antwort) {
  const d = antwort && typeof antwort === "object" ? antwort : {};
  if (status === 200) return AUSGANG[d.outcome] || AUSGANG.unclear;
  if (status === 409) return { type: "info", text: ABGELEHNT[d.code] || ABGELEHNT.ACTIVATION_EMAIL_STATE_CHANGED };
  if (status === 400) return { type: "error", text: "Es wurde nichts gesendet. Bitte laden Sie die Seite neu." };
  if (status === 404) return { type: "error", text: "Dieses Konto gibt es nicht mehr. Es wurde nichts gesendet." };
  if (status === 429) return { type: "error", text: "Es wurden gerade mehrere Aktivierungsmails angefordert. Bitte versuchen Sie es später erneut." };
  return AUSGANG.unclear;
}
