// ─────────────────────────────────────────────────────────────────────────────
// Der Weg in die Buchung: Angaben im Verlaufseintrag, gebunden an das Konto.
//
// Angebot, Formular und Zollangaben reisen im Navigationszustand (location.state) auf die Buchungsseite. Der Browser
// behält ihn im Verlauf des Tabs, auch nach dem Abmelden. Meldete sich danach ein anderes Konto an, zeigte „Zurück“
// die Anschriften des vorigen. Deshalb trägt der Eintrag die Kennung seines Kontos, und die Seite übernimmt ihn nur
// für genau dieses. Neuladen und Browser-Vorwärts desselben Kontos bleiben unverändert.
// ─────────────────────────────────────────────────────────────────────────────
import { kontoKennung } from "./bookingCompletionMarker.mjs";

/** Der Zustand für `navigate("/booking", …)`. Ohne Konto entsteht ein Eintrag, den die Buchungsseite verwirft. */
export const bookingNavState = (daten, userId) => ({ ...daten, konto: kontoKennung(userId) });

/** Der Navigationszustand, wenn er zum angemeldeten Konto gehört — sonst null (fremdes Konto, keine Kennung). */
export function readBookingNavState(navState, userId) {
  const konto = kontoKennung(userId);
  return konto && navState && typeof navState === "object" && navState.konto === konto ? navState : null;
}
