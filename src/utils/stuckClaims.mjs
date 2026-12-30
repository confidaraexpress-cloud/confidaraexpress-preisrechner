// ── Gesperrte Sendungen ohne offenen Buchungsversuch (Admin) — reine Anzeigelogik ────
//
// Der Buchungsablauf sperrt eine Sendung, bevor er den Anbieter ruft. Endet er dazwischen, bleibt sie gesperrt, obwohl
// kein Versuch offen ist: bestellt wurde nichts, der Kunde kommt aber nicht weiter. Der Server entscheidet unter Sperre,
// ob eine Freigabe zulässig ist (Backend `lib/booking/claimRelease.js`, Architekturdoku §30); hier wird nur angezeigt,
// was er sagt. Eine Antwort ohne `items` (älteres Backend) ergibt `null` — dann steht auf der Seite nichts.

import { formatCountdown } from "./adminReconciliation.mjs";

const ganzzahl = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

/** Anker des Abschnitts in der Buchungsklärung; die Diagnose der Übersicht verlinkt hierher (adminOperations.mjs). */
export const STUCK_CLAIMS_SECTION_ID = "adm-stuck-claims";

export const STUCK_CLAIMS_TEXT = Object.freeze({
  title: "Gesperrte Sendungen",
  sub: "Die Buchung brach ab, bevor beim Anbieter bestellt wurde. Der Kunde kann diese Sendungen erst nach der Freigabe erneut buchen.",
  loading: "Gesperrte Sendungen werden geladen …",
  empty: "Keine Sendung ist gesperrt.",
  error: "Die gesperrten Sendungen konnten nicht geladen werden.",
  failed: "Die Sendung konnte nicht freigegeben werden. Bitte prüfen Sie die Verbindung und versuchen Sie es erneut.",
  notConfirmed: "Die Aktion wurde nicht bestätigt und deshalb nicht ausgeführt.",
  startUnknown: "Beginn unbekannt",
  action: "Freigeben",
  busy: "Wird freigegeben …",
  confirmTitle: "Sendung freigeben?",
  confirmText: "Die Sendung wird wieder ein Entwurf und reservierter Lagerbestand wird frei. Der Kunde kann sie danach erneut buchen. Es wird nichts bestellt oder storniert.",
  confirmNote: "Die Freigabe wird protokolliert.",
  released: (id) => `Sendung #${id} ist freigegeben.`,
});

/** Die Listenantwort in Anzeigeform; `null`, wenn der Server diese Liste nicht kennt. */
export function selectStuckClaims(body) {
  if (!body || typeof body !== "object" || !Array.isArray(body.items)) return null;
  const items = body.items.map((z) => {
    const id = z && typeof z === "object" ? ganzzahl(z.shipmentId) : null;
    if (id === null) return null;
    return {
      shipmentId: id, customerNumber: text(z.customerNumber), companyName: text(z.companyName), claimedAt: text(z.claimedAt),
      startUnknown: z.startUnknown === true, active: z.activeInThisProcess === true, releasable: z.releasable === true,
      retryAfterSeconds: ganzzahl(z.retryAfterSeconds),
    };
  }).filter(Boolean);
  return { items, total: Number.isSafeInteger(body.total) && body.total >= items.length ? body.total : items.length };
}

/** Zustand einer Zeile: Wort und Stufe — nur `releasable` bietet die Aktion an. */
export function stuckClaimState(item) {
  if (item.releasable) return { cls: "badge-green", label: "Freigabe möglich", hint: null };
  if (item.active) return { cls: "badge-gray", label: "Wird gerade gebucht", hint: "Bitte warten, bis der Vorgang beendet ist." };
  if (item.startUnknown) return { cls: "badge-gray", label: "Keine Freigabe", hint: "Alte Sperre ohne Zeitpunkt – bitte dem Entwicklerteam melden." };
  if (item.retryAfterSeconds !== null) return { cls: "badge-yellow", label: `Wartezeit ${formatCountdown(item.retryAfterSeconds)}`, hint: null };
  return { cls: "badge-gray", label: "Keine Freigabe", hint: null };
}

/** Kürzeste Wartezeit der Liste in Millisekunden (für das erneute Laden) oder `null`. */
export function nextReloadMs(items) {
  const warten = items.filter((i) => !i.releasable && i.retryAfterSeconds !== null).map((i) => i.retryAfterSeconds);
  return warten.length ? (Math.min(...warten) + 1) * 1000 : null;
}

/** Ergebnis der Freigabe. `message` des Servers ist für Administratoren geschrieben; der rohe Code erscheint nie. */
export function releaseOutcome(status, body, shipmentId) {
  const b = body && typeof body === "object" ? body : {};
  if (status === 200) return { type: "success", text: STUCK_CLAIMS_TEXT.released(shipmentId), reload: true };
  if (status === 428) return { type: "info", text: STUCK_CLAIMS_TEXT.notConfirmed, reload: false };
  if (status === 429) return { type: "error", text: "Zu viele Admin-Aktionen. Bitte kurz warten.", reload: false };
  if (status === 404) return { type: "info", text: "Die Sendung wurde nicht gefunden. Die Liste ist neu geladen.", reload: true };
  if (status === 409) return { type: "info", text: text(b.message) || "Die Sendung bleibt gesperrt. Die Liste ist neu geladen.", reload: true };
  return { type: "error", text: STUCK_CLAIMS_TEXT.failed, reload: false };
}
