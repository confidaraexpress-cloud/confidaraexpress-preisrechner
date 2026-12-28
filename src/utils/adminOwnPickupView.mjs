// Eigene UPS-Tagesabholung und geführte Aufteilung in der Verwaltung — Texte und Antwortprüfung (2026-12-27).
//
// Hinterlegt wird eine Abholung nur mit Beleg (UPS-Vertrag des Kunden). Hinterlegen schaltet nichts frei: Ob der Weg
// beim Anbieter bestätigt und eingeschaltet ist, sagt der Server in `release`.
import { centsText } from "./shipmentPlanView.mjs";

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const liste = (v) => (Array.isArray(v) ? v : []);
const cent = (v) => (Number.isSafeInteger(v) ? v : null);

export const ADMIN_OWN_PICKUP_TEXT = Object.freeze({
  title: "Eigene UPS-Tagesabholung",
  help: "Der Kunde hat an dieser Adresse einen eigenen Vertrag über eine tägliche UPS-Abholung und gibt Pakete dort mit. Wir beauftragen dann keine Abholung.",
  loadError: "Die hinterlegten Abholungen konnten nicht geladen werden.",
  saveError: "Die Abholung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
  empty: "Keine eigene Abholung hinterlegt.",
  add: "Abholung hinterlegen",
  save: "Speichern",
  saved: "Gespeichert.",
  evidenceHint: "Zum Beispiel: UPS-Vertrag vom 12.01.2027 lag vor. Keine Vertragsnummern oder Zugangsdaten.",
  smartHint: "Smart Pickup löst eine Abholung nur bei Bedarf aus. Kunden können sie nicht wählen.",
});

export const WEEKDAYS = Object.freeze([[1, "Mo"], [2, "Di"], [3, "Mi"], [4, "Do"], [5, "Fr"]]);
export const PICKUP_TYPES = Object.freeze([["daily", "Täglich (Daily Pickup)"], ["smart", "Smart Pickup"]]);
export const PICKUP_STATUS = Object.freeze({ active: "Aktiv", paused: "Pausiert", revoked: "Beendet" });
const FAKTEN = Object.freeze({
  acceptedWithoutCollection: "Annahme ohne Abholauftrag", labelValidSameDay: "Etikett am selben Tag gültig",
  carrierTakesParcel: "Mitnahme durch UPS", noCollectionFee: "kein Abholzuschlag",
});

const angaben = (v) => liste(v).filter((f) => typeof f === "string").map((f) => FAKTEN[f] || "weitere Anbieterangabe");

export const EMPTY_OWN_PICKUP = Object.freeze({
  pickupType: "daily", status: "active", company: "", streetAndNumber: "", postalCode: "", city: "", weekdays: Object.freeze([1, 2, 3, 4, 5]),
  latestHandover: "", validFrom: "", validUntil: "", excludedDates: "", evidenceNote: "",
});

/** Liest die Antwort. `null` bei unbekannter Form — nie eine halbe Karte. */
export function readAdminOwnPickups(body) {
  const d = objekt(body);
  if (!d || !Array.isArray(d.ownPickups) || !objekt(d.release)) return null;
  const r = d.release;
  return {
    pickups: d.ownPickups.map(objekt).filter((p) => p && Number.isSafeInteger(p.id)).map((p) => ({
      id: p.id, status: Object.hasOwn(PICKUP_STATUS, p.status) ? p.status : "revoked",
      accountMatches: p.accountMatches === true,
      form: {
        pickupType: p.pickupType === "smart" ? "smart" : "daily", status: p.status, company: p.company || "", streetAndNumber: p.streetAndNumber || "",
        postalCode: p.postalCode || "", city: p.city || "", weekdays: liste(p.weekdays).filter(Number.isInteger), latestHandover: p.latestHandover || "",
        validFrom: p.validFrom || "", validUntil: p.validUntil || "", excludedDates: liste(p.excludedDates).join(", "), evidenceNote: p.evidenceNote || "",
      },
    })),
    release: { enabled: r.enabled === true, confirmed: r.providerConfirmed === true, testOnly: r.testOnly === true, accountKnown: r.accountKnown === true,
      missing: angaben(r.missingFacts), unobserved: angaben(r.unobservedFacts) },
  };
}

/** Der Freigabestand in einem Satz. */
export function releaseText(release) {
  if (release.testOnly) return "Testumgebung: Kunden können den Weg wählen, der Anbieter ist nachgebildet oder ein Testsystem.";
  if (!release.confirmed) {
    return `Für Kunden noch gesperrt. Beim Anbieter nicht bestätigt${release.missing.length > 0 ? `: ${release.missing.join(", ")}` : ""}.`;
  }
  if (!release.enabled) return "Nach den Anbieterunterlagen möglich, in dieser Umgebung aber ausgeschaltet.";
  // Freigegeben nach Unterlagen: Was noch an keiner echten Sendung zu sehen war, steht dabei.
  const offen = release.unobserved.length > 0
    ? ` Grundlage sind Unterlagen des Anbieters und von UPS. An einer echten Sendung noch nicht geprüft: ${release.unobserved.join(", ")}. Bitte die erste Sendung nachverfolgen.` : "";
  return `Für Kunden mit hinterlegter Abholung freigegeben.${offen}`;
}

export const pickupSummary = (p) => `${p.form.streetAndNumber}, ${p.form.postalCode} ${p.form.city}`;
export const weekdaysText = (tage) => WEEKDAYS.filter(([n]) => tage.includes(n)).map(([, t]) => t).join(", ");

/** Formular → Anfragekörper. Geprüft wird auf dem Server; hier werden nur Leerwerte und die Ausfalltage übersetzt. */
export function ownPickupPayload(f) {
  const tage = f.excludedDates.split(/[\s,;]+/).filter(Boolean).map((t) => {
    const m = t.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
    return m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : t;
  });
  return {
    pickupType: f.pickupType, status: f.status, streetAndNumber: f.streetAndNumber.trim(), postalCode: f.postalCode.trim(), city: f.city.trim(),
    weekdays: [...f.weekdays].sort(), latestHandover: f.latestHandover, validFrom: f.validFrom, excludedDates: tage, evidenceNote: f.evidenceNote.trim(),
    ...(f.company.trim() ? { company: f.company.trim() } : {}), ...(f.validUntil ? { validUntil: f.validUntil } : {}),
  };
}

export const saveErrorOf = (status, body) => ((status === 400 || status === 409) && text((objekt(body) || {}).error)) || ADMIN_OWN_PICKUP_TEXT.saveError;

// ── Betriebssicht: zu welcher Aufteilung gehört eine Sendung? ─────────────────────────────────────────────────────
const TEILSTATUS = Object.freeze({
  open: "Offen", rejected: "Nicht gebucht", running: "Wird gebucht", unclear: "Ungeklärt", booked: "Gebucht", label_ready: "Label bereit", missing: "Fehlt",
});
const PLANSTATUS = Object.freeze({ prepared: "Vorbereitet", confirmed: "Bestätigt", completed: "Abgeschlossen", cancelled: "Beendet" });
const betragOder = (n) => (n === null ? "unbekannt" : centsText(n));

export function readPlanOperations(p) {
  const d = objekt(p);
  if (!d || !text(d.planId) || !Array.isArray(d.parts) || d.parts.length === 0) return null;
  const parts = d.parts.map(objekt).filter(Boolean).map((t) => ({
    position: t.position, shipmentId: Number.isSafeInteger(t.shipmentId) ? t.shipmentId : null, isThis: t.isThisShipment === true,
    statusText: TEILSTATUS[t.status] || "Unbekannt", unclear: t.status === "unclear", parcels: t.parcels,
    netText: betragOder(cent(t.netCents)), purchaseText: betragOder(cent(t.purchaseNetCents)), remainingText: betragOder(cent(t.remainingNetCents)),
  }));
  const s = objekt(d.totals) || {};
  return {
    planId: d.planId, stateText: PLANSTATUS[d.state] || "Unbekannt", parts, ownPickup: d.handoverMode === "own_daily_pickup",
    netText: betragOder(cent(s.netCents)), purchaseText: betragOder(cent(s.purchaseNetCents)), remainingText: betragOder(cent(s.remainingNetCents)),
    jointText: objekt(d.joint) ? `${betragOder(cent(d.joint.netCents))}${d.joint.exact === true ? "" : " (vorläufig)"}` : null,
  };
}

const BEFUND = Object.freeze({
  collection_booked: "Der Anbieter hat trotz eigener Tagesabholung eine Abholung gebucht.",
  collection_charged: "Der Anbieter berechnet eine Abholung, obwohl keine bestellt wurde.",
  fee_deviation: "Die Anbieterrechnung liegt über dem bestätigten Einkauf.",
  fee_unknown: "Zu dieser Buchung liegt keine Anbieterrechnung vor. Ein Abholzuschlag ist nicht ausgeschlossen.",
});
export const ownPickupFindingTexts = (arten) => liste(arten).map((a) => BEFUND[a]).filter(Boolean);
