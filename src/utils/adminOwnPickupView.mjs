// Eigene UPS-Tagesabholung und geführte Aufteilung in der Verwaltung — Texte und Antwortprüfung (2026-12-27).
//
// Seit 2026-12-28 braucht der Kunde keinen Eintrag: Er bestätigt seine Tagesabholung je Buchung selbst. Die Verwaltung
// behält den Ausnahmeweg — eine mit Beleg hinterlegte Abholung geht der Erklärung vor — und die Sperre je Konto. Ob der
// Weg beim Anbieter bestätigt und eingeschaltet ist, sagt der Server in `release`.
import { centsText } from "./shipmentPlanView.mjs";
import { dtDE, isoDayDE } from "./formatters.js";
import { parseMoneyInput } from "./productFormNumbers.mjs";

const objekt = (v) => (v !== null && typeof v === "object" && !Array.isArray(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const liste = (v) => (Array.isArray(v) ? v : []);
const cent = (v) => (Number.isSafeInteger(v) ? v : null);

export const ADMIN_OWN_PICKUP_TEXT = Object.freeze({
  title: "Eigene UPS-Tagesabholung",
  help: "Der Kunde wählt Daily Pickup selbst am UPS-Tarif und bestätigt seine eigene Tagesabholung mit jeder Buchung. Ein Eintrag hier ist nicht nötig.",
  entryHint: "Hinterlegen Sie eine Abholung nur, wenn der UPS-Vertrag vorlag und Tage oder Uhrzeit festliegen sollen. Der Eintrag gilt nur für genau diese Adresse und geht dort der Erklärung des Kunden vor.",
  lock: "Selbstbedienung sperren",
  unlock: "Sperre aufheben",
  locked: "Selbstbedienung gesperrt",
  lockFreeHint: "Der Kunde kann Daily Pickup selbst wählen.",
  lockHint: "Der Kunde kann Daily Pickup nicht wählen. Reguläre Abholungen und andere Tarife sind nicht betroffen.",
  lockConfirm: "Der Kunde kann Daily Pickup danach nicht mehr wählen, auch nicht mit einer noch offenen Auswahl. Gebuchte Sendungen bleiben unverändert.",
  lockEntryHint: "Der Kunde kann Daily Pickup nicht mehr selbst erklären. Die hinterlegte aktive Abholung bleibt wählbar. Pausieren Sie sie, um Daily Pickup ganz zu stoppen.",
  lockEntryConfirm: "Der Kunde kann Daily Pickup danach nicht mehr selbst erklären. Die hinterlegte aktive Abholung bleibt wählbar. Pausieren Sie sie zusätzlich, um Daily Pickup ganz zu stoppen. Gebuchte Sendungen bleiben unverändert.",
  lockSaved: "Selbstbedienung gesperrt.",
  unlockSaved: "Sperre aufgehoben.",
  lockError: "Die Sperre konnte nicht geändert werden. Bitte versuchen Sie es erneut.",
  loadError: "Die hinterlegten Abholungen konnten nicht geladen werden.",
  saveError: "Die Abholung konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
  empty: "Keine Abholung hinterlegt. Der Kunde kann Daily Pickup trotzdem wählen, solange die Selbstbedienung nicht gesperrt ist.",
  add: "Abholung hinterlegen",
  save: "Speichern",
  saved: "Gespeichert.",
  evidenceHint: "Zum Beispiel: UPS-Vertrag vom 12.01.2027 lag vor. Keine Vertragsnummern oder Zugangsdaten.",
  smartHint: "Smart Pickup löst eine Abholung nur bei Bedarf aus. Ein Eintrag dieser Art schließt Daily Pickup für genau diese Adresse aus. Für das ganze Konto gilt nur die Sperre.",
});

export const WEEKDAYS = Object.freeze([[1, "Mo"], [2, "Di"], [3, "Mi"], [4, "Do"], [5, "Fr"]]);
export const PICKUP_TYPES = Object.freeze([["daily", "Täglich (Daily Pickup)"], ["smart", "Smart Pickup"]]);
export const PICKUP_STATUS = Object.freeze({ active: "Aktiv", paused: "Pausiert", revoked: "Beendet" });
const FAKTEN = Object.freeze({
  acceptedWithoutCollection: "Annahme ohne Abholauftrag", labelValidSameDay: "Etikett am selben Tag gültig",
  labelValidLaterDay: "Etikett an einem späteren Tag gültig", carrierTakesParcel: "Mitnahme durch UPS", noCollectionFee: "kein Abholzuschlag",
});

const angaben = (v) => liste(v).filter((f) => typeof f === "string").map((f) => FAKTEN[f] || "weitere Anbieterangabe");

const ganzzahl = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const haltVon = (o) => ({ held: ["all", "account"].includes(o.held) ? o.held : null, heldBy: text(o.heldBy) });

/** Der Stand je Tarif (2026-12-29). Ein älterer Server nennt keine Tarife: dann leer, und es gilt der Gesamtstand. */
const leseTarife = (release) => liste(release.products).map(objekt).filter((p) => p && ganzzahl(p.product)).map((p) => ({
  product: p.product, name: text(p.name) || `Tarif ${p.product}`,
  parcels: objekt(p.parcels) && ganzzahl(p.parcels.min) && ganzzahl(p.parcels.max) ? { min: p.parcels.min, max: p.parcels.max } : null,
  confirmed: p.providerConfirmed === true, testOnly: p.testOnly === true, missing: angaben(p.missingFacts), unobserved: angaben(p.unobservedFacts), ...haltVon(p),
}));

export const EMPTY_OWN_PICKUP = Object.freeze({
  pickupType: "daily", status: "active", company: "", streetAndNumber: "", postalCode: "", city: "", weekdays: Object.freeze([1, 2, 3, 4, 5]),
  latestHandover: "", validFrom: "", validUntil: "", excludedDates: "", evidenceNote: "",
});

/** Liest die Antwort. `null` bei unbekannter Form — nie eine halbe Karte. */
export function readAdminOwnPickups(body) {
  const d = objekt(body);
  if (!d || !Array.isArray(d.ownPickups) || !objekt(d.release)) return null;
  const r = d.release;
  const s = objekt(d.selfService);
  return {
    // `null`: ein Server ohne diese Sperre — dann gibt es hier auch keinen Schalter.
    selfService: s && typeof s.locked === "boolean" ? { locked: s.locked, lockedAt: text(s.lockedAt) } : null,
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
      missing: angaben(r.missingFacts), unobserved: angaben(r.unobservedFacts), ...haltVon(r), products: leseTarife(r) },
  };
}

/** Die Sperre betrifft die Erklärung des Kunden. Eine hinterlegte aktive Abholung gilt weiter; dann steht das dabei. */
export function lockTexts(pickups) {
  const eintrag = pickups.some((p) => p.status === "active" && p.form.pickupType === "daily" && p.accountMatches);
  return eintrag
    ? { hint: ADMIN_OWN_PICKUP_TEXT.lockEntryHint, confirm: ADMIN_OWN_PICKUP_TEXT.lockEntryConfirm }
    : { hint: ADMIN_OWN_PICKUP_TEXT.lockHint, confirm: ADMIN_OWN_PICKUP_TEXT.lockConfirm };
}

const ANGEHALTEN = Object.freeze({
  collection: "Der Anbieter hat zu einer Daily-Pickup-Sendung eine Abholung gebucht oder berechnet.",
  invoice_amount: "Die Anbieterrechnung zu einer Daily-Pickup-Sendung liegt über dem bestätigten Einkauf.",
});

const halteSatz = (s) => (s.held === null ? null : `${s.held === "all" ? "Für alle Kunden angehalten" : "Für diesen Kunden angehalten"}: ${
  ANGEHALTEN[s.heldBy] || "Zu einer Daily-Pickup-Sendung ist ein Befund aus der Anbieterantwort offen."} Bitte klären Sie den Fall in der Betriebssicht.`);

/** Automatisch angehalten: Ein Anbieterbefund ist offen. Aufgehoben wird das über die Klärung, nicht hier. */
export const productHoldText = (p) => (p.held === null ? null : `${p.name}. ${halteSatz(p)}`);
/** Alle Sperren eines Kontos: je Tarif ein Satz, bei einem älteren Server der eine für den ganzen Weg. */
export const heldTexts = (release) => (release.products.length > 0 ? release.products.map(productHoldText) : [halteSatz(release)]).filter(Boolean);

/** Eine Zeile je Tarif: Paketzahl und Freigabe. */
export function productReleaseText(p) {
  const pakete = p.parcels ? (p.parcels.min === p.parcels.max ? (p.parcels.max === 1 ? "1 Paket" : `${p.parcels.max} Pakete`) : `${p.parcels.min} bis ${p.parcels.max} Pakete`) : null;
  const stand = p.testOnly ? "nur in der Testumgebung" : p.confirmed ? "freigegeben" : `gesperrt${p.missing.length > 0 ? `, nicht belegt: ${p.missing.join(", ")}` : ""}`;
  return `${p.name}: ${stand}${pakete ? `, ${pakete} je Sendung` : ""}`;
}
export const productLabel = (product, products) => (products.find((p) => p.product === product) || {}).name || (product ? `Tarif ${product}` : "Unbekannt");

// ── Buchungsklärung: welche Aufträge kann eine spätere Rechnung noch treffen? (2026-12-29) ────────────────────────
export const OWN_PICKUP_EXPOSURE_TEXT = Object.freeze({
  title: "Daily Pickup: spätere Rechnungen",
  sub: "Gebuchte Sendungen ohne Abholauftrag, zu denen die Anbieterrechnung fehlt, ein Befund offen ist oder deren Tarif gerade angehalten ist. Eine Sperre nach dem ersten Befund schützt nur neue Buchungen.",
  empty: "Keine Sendung mit fehlender Rechnung oder offenem Befund.",
  loading: "Sendungen werden geladen", loadError: "Die Liste zu Daily Pickup konnte nicht geladen werden.",
  noFinding: "Kein eigener Befund, Tarif angehalten", reviewed: "Geprüft",
  record: "Rechnungsbefund nachtragen", dialogTitle: "Rechnungsbefund nachtragen", save: "Befund speichern",
  dialogText: "Nur eintragen, was auf der Rechnung des Anbieters steht. Neue Daily-Pickup-Buchungen dieses Tarifs werden angehalten, bis der Fall geprüft ist. Kundenpreis und Buchung ändern sich nicht.",
  findingLabel: "Was zeigt die Rechnung?", amountLabel: "Gesamtbetrag des Auftrags netto in Euro (optional)",
  findingMissing: "Bitte wählen Sie, was die Rechnung zeigt.", amountInvalid: "Bitte geben Sie den Betrag wie 12,34 ein oder lassen Sie das Feld leer.",
  amountNotHigher: "Der Betrag liegt nicht über dem erwarteten Einkauf. Bitte prüfen Sie Betrag und Auswahl.",
  saved: "Befund gespeichert. Er steht jetzt in der Betriebssicht zur Prüfung.", exists: "Dieser Befund war bereits eingetragen.",
  amountUpdated: "Rechnungsbetrag ergänzt. Der Befund war bereits eingetragen.",
  notBooked: "Diese Sendung ist nicht mit Daily Pickup gebucht.", busy: "Der Fall wird gerade bearbeitet. Bitte versuchen Sie es erneut.",
  saveError: "Der Befund konnte nicht gespeichert werden. Bitte versuchen Sie es erneut.",
});
export const LATE_FINDING_OPTIONS = Object.freeze([
  ["collection_charged", "Eine Abholung ist berechnet"], ["collection_booked", "Eine Abholung wurde ausgeführt oder gebucht"], ["fee_deviation", "Der Betrag ist höher als erwartet"],
]);

/** Liest die Liste. `null` bei unbekannter Form: Dann gibt es den Abschnitt nicht. */
export function readOwnPickupExposure(body) {
  const d = objekt(body);
  if (!d || !objekt(d.release) || !Array.isArray(d.orders)) return null;
  const orders = d.orders.map(objekt).filter((o) => o && ganzzahl(o.shipmentId) && ganzzahl(o.attemptId)).map((o) => ({
    shipmentId: o.shipmentId, attemptId: o.attemptId, product: ganzzahl(o.product), bookedAt: text(o.bookedAt), handoverDate: text(o.handoverDate),
    findings: ownPickupFindingTexts(o.findings), reviewed: o.reviewed === true && liste(o.findings).length > 0,
  }));
  return { products: leseTarife(d.release), orders, total: Number.isSafeInteger(d.total) && d.total > orders.length ? d.total : orders.length };
}

/** Eingaben → Anfragekörper oder Fehlertext. Geprüft wird auf dem Server erneut. */
export function lateFindingPayload(finding, amount) {
  const T = OWN_PICKUP_EXPOSURE_TEXT;
  if (!LATE_FINDING_OPTIONS.some(([wert]) => wert === finding)) return { error: T.findingMissing };
  const betrag = parseMoneyInput(amount);
  if (betrag.invalid) return { error: T.amountInvalid };
  return { body: { finding, ...(betrag.empty ? {} : { actualNet: betrag.value }) } };
}

export function lateFindingOutcome(status, body) {
  const T = OWN_PICKUP_EXPOSURE_TEXT;
  const d = objekt(body) || {};
  if (status === 200 && d.status === "recorded") return { ok: true, text: d.amountUpdated === true ? T.amountUpdated : d.alreadyRecorded === true ? T.exists : T.saved };
  if (status === 400 && d.code === "invoice_amount_not_higher") return { ok: false, text: T.amountNotHigher };
  if (status === 409) return { ok: false, text: d.reason === "own_pickup_not_booked" || d.code === "own_pickup_not_booked" ? T.notBooked : T.busy };
  return { ok: false, text: T.saveError };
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
  return `Für Geschäftskunden zur Selbstbedienung freigegeben.${offen}`;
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

/** Wer die Tagesabholung einer Sendung bestätigt hat — die Erklärung des Kunden ist keine Prüfung durch uns. */
export function declarationText(d) {
  if (!d) return null;
  const wann = `${d.confirmedAt ? ` am ${dtDE(d.confirmedAt)}` : ""}${d.handoverDate ? `, für den ${isoDayDE(d.handoverDate)}` : ""}`;
  return d.source === "customer" ? `Vom Kunden bei der Buchung selbst erklärt${wann}. Der Vertrag wurde nicht geprüft.` : `Hinterlegte Abholung, vom Kunden bestätigt${wann}.`;
}

export const saveErrorOf = (status, body) => ((status === 400 || status === 409) && text((objekt(body) || {}).error)) || ADMIN_OWN_PICKUP_TEXT.saveError;

// ── Betriebssicht: zu welcher Aufteilung gehört eine Sendung? ─────────────────────────────────────────────────────
const TEILSTATUS = Object.freeze({
  open: "Offen", rejected: "Nicht gebucht", running: "Wird gebucht", unclear: "Ungeklärt", booked: "Gebucht", label_ready: "Versandlabel bereit", missing: "Fehlt",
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
/** Für wen ein offener Befund Daily Pickup anhält — dieselbe Regel wie der Server (lib/ownPickup/hold.js): je Tarif. */
export const ownPickupHoldText = (arten) => (liste(arten).some((a) => a === "collection_booked" || a === "collection_charged")
  ? "Daily Pickup ist bei diesem Tarif für alle Kunden angehalten, bis dieser Befund geprüft ist."
  : "Daily Pickup ist bei diesem Tarif für diesen Kunden angehalten, bis dieser Befund geprüft ist. Sind zwei Kunden betroffen, gilt das für alle.");
