// ── Buchungsgrenze eines Kontos (Admin) — reine Anzeigelogik ──────────────────────────
//
// Wie viele Buchungsversuche ein Konto je Zeitfenster hat und wie viele Preisabfragen daraus folgen. Alle Zahlen
// (Standard, Höchstwert, Fenster, Preisabfragen) kommen vom Server (Backend `lib/accountBookingLimit.js`); hier steht
// keine zweite Fassung. Ohne vollständige Antwort (älteres Backend) ergibt sich `null` — dann steht nichts.

const FELDER = ["bookingLimit", "defaultBookingLimit", "maxBookingLimit", "priceQuoteLimit", "windowMinutes"];

export function selectBookingLimit(body) {
  if (!body || typeof body !== "object") return null;
  if (!FELDER.every((f) => Number.isSafeInteger(body[f]) && body[f] > 0)) return null;
  return { limit: body.bookingLimit, custom: body.custom === true, standard: body.defaultBookingLimit,
    max: body.maxBookingLimit, quotes: body.priceQuoteLimit, windowMinutes: body.windowMinutes };
}

export const BOOKING_LIMIT_TEXT = Object.freeze({
  title: "Buchungsgrenze",
  info: "Schützt vor Fehlbedienung und Missbrauch. Eine höhere Grenze hebt die Preisabfragen des Kontos mit an. Der Buchungsrahmen in Euro bleibt davon unberührt.",
  loading: "Buchungsgrenze wird geladen …",
  loadError: "Die Buchungsgrenze konnte nicht geladen werden.",
  reload: "Erneut laden",
  standardBadge: "Standard",
  customBadge: "Angehoben",
  stats: Object.freeze({ bookings: "Buchungen", quotes: "Preisabfragen" }),
  per: (min) => `je ${min} Minuten`,
  fieldLabel: (min) => `Buchungen je ${min} Minuten`,
  hint: (g) => `Zwischen ${g.standard} (Standard) und ${g.max}. Gilt sofort.`,
  invalid: (g) => `Bitte eine ganze Zahl zwischen ${g.standard} und ${g.max} eingeben.`,
  unchanged: (g) => `Die Buchungsgrenze steht bereits auf ${g.limit}.`,
  save: "Grenze speichern",
  saving: "Wird gespeichert…",
  confirmTitle: "Buchungsgrenze ändern?",
  confirmText: (g, neu) => `Das Konto kann künftig bis zu ${neu} statt ${g.limit} Buchungen je ${g.windowMinutes} Minuten auslösen. Die Änderung gilt sofort und wird protokolliert.`,
  confirmLabel: "Grenze setzen",
  saved: (g) => `Buchungsgrenze auf ${g.limit} gesetzt.`,
  notConfirmed: "Die Änderung wurde nicht bestätigt und deshalb nicht gespeichert.",
  failed: "Die Buchungsgrenze konnte nicht geändert werden. Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.",
  history: "Änderungsverlauf im Protokoll",
});

/** Admineingabe → ganze Zahl innerhalb der Grenzen des Servers. */
export function parseBookingLimitInput(raw, g) {
  const s = String(raw ?? "").trim();
  const n = /^\d{1,6}$/.test(s) ? Number(s) : NaN;
  if (!Number.isSafeInteger(n) || n < g.standard || n > g.max) return { ok: false, error: BOOKING_LIMIT_TEXT.invalid(g) };
  if (n === g.limit) return { ok: false, error: BOOKING_LIMIT_TEXT.unchanged(g) };
  return { ok: true, value: n };
}

export function bookingLimitSaveError(status, body) {
  if (status === 428) return BOOKING_LIMIT_TEXT.notConfirmed;
  const e = body && typeof body === "object" && typeof body.error === "string" ? body.error.trim() : "";
  return (status === 400 || status === 409 || status === 429) && e ? e : BOOKING_LIMIT_TEXT.failed;
}
