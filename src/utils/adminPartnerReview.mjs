// ── Admin · Partnerdetail: „Zu klären“ ───────────────────────────────────────
//
// Anzeigelogik der Klärliste eines Vertriebspartners (GET …/sales-partners/:id/review). Der Server nennt je Fall einen
// Grund und die zugehörigen Werte; hier entstehen daraus Gruppen mit Sachverhalt und nächstem Handgriff. Die Liste
// ändert nichts: Rücknahme und Korrekturbuchung bleiben eigene Aktionen im Bereich „Provisionen“.
//
// Ein unbekannter Grund bleibt ein Fall („Bitte prüfen“) und verschwindet nicht; ein fehlender Wert steht als „—“.
//
// Framework-frei (.mjs), damit `node --test` es ohne DOM prüfen kann.

import { formatCents, formatCount, formatPercent } from "./salesPartnerView.mjs";
import { formatTimestamp } from "./adminSalesPartnerView.mjs";

export const REVIEW_PAGE_SIZE = 50;

export const REVIEW_TEXTS = Object.freeze({
  title: "Zu klären",
  intro: "Diese Fälle brauchen eine Entscheidung. Hier wird nichts von selbst geändert: Rücknahme und Korrekturbuchung finden Sie unter „Provisionen“.",
  none: "Nichts zu klären",
  empty: "Zu diesem Partner gibt es derzeit keinen offenen Fall.",
  loadFailed: "Die offenen Fälle konnten nicht geladen werden.",
  moreFailed: "Weitere Fälle konnten nicht geladen werden.",
  more: "Weitere Fälle anzeigen",
  contractTitle: "Partnerschaft beendet, Beträge noch offen",
  contractTitleInactive: "Partner nicht aktiv, Beträge noch offen",
  stepText: (count) => (count === 1 ? "Ein Provisionsfall ist zu klären." : `${formatCount(count)} Provisionsfälle sind zu klären.`),
  stepAction: "Fälle ansehen",
});

const arr = (v) => (Array.isArray(v) ? v : []);
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const int = (v) => (Number.isSafeInteger(v) ? v : null);
const kennung = (v) => (Number.isSafeInteger(v) && v > 0 ? v : null);
const own = (map, key) => typeof key === "string" && Object.prototype.hasOwnProperty.call(map, key);
const prozent = (v) => formatPercent(v).replace(/ %$/, "\u00a0%");

function normalizeItem(raw) {
  const x = obj(raw);
  if (!str(x.reason)) return null;
  const cap = x.cap && typeof x.cap === "object" ? obj(x.cap) : null;
  const gutschrift = x.creditNote && typeof x.creditNote === "object" ? obj(x.creditNote) : null;
  const rechnung = x.invoice && typeof x.invoice === "object" ? obj(x.invoice) : null;
  return {
    reason: str(x.reason),
    shipmentId: kennung(x.shipmentId),
    decisionId: kennung(x.decisionId),
    dispatchDate: str(x.dispatchDate),
    commissionCents: int(x.commissionCents),
    adjustmentCents: int(x.adjustmentCents),
    occurredAt: str(x.occurredAt),
    deferralReason: str(x.deferralReason),
    cap: cap ? { scope: str(cap.scope), totalRatePercent: str(cap.totalRatePercent), maxTotalRatePercent: str(cap.maxTotalRatePercent) } : null,
    creditNote: gutschrift ? { number: str(gutschrift.number), payoutStatus: str(gutschrift.payoutStatus) } : null,
    invoice: rechnung ? { id: kennung(rechnung.id), number: str(rechnung.number), netCents: int(rechnung.netCents) } : null,
    shipmentNetCents: int(x.shipmentNetCents),
  };
}

/** Antwort der Klärliste. `total` ist die Zahl des Servers; ohne sie gilt die Zahl der gelieferten Fälle. */
export function normalizeReview(raw) {
  const d = obj(raw);
  const items = arr(d.items).map(normalizeItem).filter(Boolean);
  const ende = d.contractEnd && typeof d.contractEnd === "object" ? obj(d.contractEnd) : null;
  return {
    items,
    total: Number.isSafeInteger(d.total) && d.total >= items.length ? d.total : items.length,
    contractEnd: ende ? {
      endedOn: str(ende.endedOn),
      ended: ende.deactivationReason === "contract_ended",
      hasOpenItems: ende.hasOpenItems === true,
      waitingPaymentCents: int(ende.waitingPaymentCents),
      readyCents: int(ende.readyCents),
      settledCents: int(ende.settledCents),
      undecidedShipments: int(ende.undecidedShipments),
    } : null,
  };
}

/** Folgeseite anhängen. Kommt ein Fall zweimal (die Liste hat sich zwischen zwei Abrufen verschoben), steht er einmal. */
export function appendReview(bisher, neu) {
  const bekannt = new Set(bisher.items.map(fallKey));
  return { ...neu, items: [...bisher.items, ...neu.items.filter((i) => !bekannt.has(fallKey(i)))] };
}

const EINSTELLUNGEN = "in den Partner-Einstellungen";
const NACHGERECHNET = "Der nächste Provisionslauf rechnet die Sendungen dann nach.";
const ZURUECKGESTELLT = Object.freeze({
  partner_rules_invalid: ["Eigene Level-Regeln nicht verwendbar", `Legen Sie unter „Level-Regeln“ eine gültige Version an. ${NACHGERECHNET}`],
  global_rules_missing: ["Globale Level-Regeln fehlen", `Legen Sie die Regeln ${EINSTELLUNGEN} an. ${NACHGERECHNET}`],
  global_rules_invalid: ["Globale Level-Regeln nicht verwendbar", `Legen Sie ${EINSTELLUNGEN} eine gültige Version an. ${NACHGERECHNET}`],
  partner_cap_invalid: ["Individuelle Obergrenze nicht verwendbar", `Legen Sie unter „Individuelle Obergrenze“ eine gültige Version an. ${NACHGERECHNET}`],
  global_cap_invalid: ["Globale Obergrenze nicht verwendbar", `Legen Sie ${EINSTELLUNGEN} eine gültige Version an. ${NACHGERECHNET}`],
});

// Je Grund: Überschrift, Sachverhalt mit nächstem Handgriff (einmal je Gruppe) und die Angabe zur einzelnen Sendung.
const GRUENDE = Object.freeze({
  cap_exceeded: {
    title: "Obergrenze überschritten",
    text: "Die Sätze aller Ebenen lagen zusammen über der Obergrenze, deshalb ist keine Provision entstanden. Prüfen Sie Sätze und Obergrenze. Steht dem Partner etwas zu, buchen Sie es als Korrektur.",
    detail: (f) => {
      const c = f.cap || {};
      const grenze = c.scope === "partner" ? "individuelle Obergrenze" : c.scope === "global" ? "globale Obergrenze" : "Obergrenze";
      return c.totalRatePercent && c.maxTotalRatePercent ? `${prozent(c.totalRatePercent)} statt höchstens ${prozent(c.maxTotalRatePercent)} (${grenze})` : null;
    },
  },
  cancellation_accepted: {
    title: "Sendung storniert, Provision noch gebucht",
    text: "Das Storno wurde nach der Provisionsentscheidung angenommen. Prüfen Sie, ob die Provision zurückzunehmen ist.",
    detail: (f) => `Gebucht: ${formatCents(f.commissionCents)}`,
  },
  payment_withdrawn: {
    title: "Abgerechnet, aber nicht mehr bezahlt",
    text: "Die Provision steht auf einer Gutschrift, für die Sendung liegt aber keine gültige Zahlung mehr vor. Klären Sie zuerst die Zahlung des Kunden.",
    detail: (f) => {
      const g = f.creditNote || {};
      return `${formatCents(f.commissionCents)} auf Gutschrift${g.number ? ` ${g.number}` : ""}${g.payoutStatus === "paid" ? ", bereits als ausgezahlt vermerkt" : ""}`;
    },
  },
  supplementary_invoice: {
    title: "Zusatzrechnung nach der Entscheidung",
    text: "Nach der Provisionsentscheidung kam eine Zusatzrechnung dazu. Sie ist in der Provision nicht berücksichtigt. Prüfen Sie, ob die Provision anzupassen ist.",
    detail: (f) => {
      const r = f.invoice || {};
      return `Zusatzrechnung${r.number ? ` ${r.number}` : ""}${Number.isInteger(r.netCents) ? ` über ${formatCents(r.netCents)} netto` : ""}, gebuchte Provision ${formatCents(f.commissionCents)}`;
    },
  },
  customer_credit_note: {
    title: "Kunde hat eine Gutschrift erhalten",
    text: "Nach der Provisionsentscheidung wurde dem Kunden ein Teil der Rechnung gutgeschrieben. Prüfen Sie, ob die Provision anzupassen ist.",
    detail: (f) => {
      const r = f.invoice || {};
      const betrag = Number.isInteger(r.netCents) ? `${formatCents(r.netCents)} netto gutgeschrieben` : "Gutschrift";
      const sendung = Number.isInteger(f.shipmentNetCents) ? `, Sendung ${formatCents(f.shipmentNetCents)} netto` : "";
      return `${betrag}${r.number ? ` zu Rechnung ${r.number}` : ""}${sendung}, gebuchte Provision ${formatCents(f.commissionCents)}`;
    },
  },
  invoice_amount_differs: {
    title: "Rechnung weicht vom Sendungsbetrag ab",
    text: "Die Provision beruht auf dem Betrag der Sendung, die Rechnung nennt einen anderen Nettobetrag. Prüfen Sie, welcher Betrag gilt, und ob die Provision anzupassen ist.",
    detail: (f) => {
      const r = f.invoice || {};
      const betrag = Number.isInteger(r.netCents) ? ` über ${formatCents(r.netCents)} netto` : "";
      const sendung = Number.isInteger(f.shipmentNetCents) ? `, Sendung ${formatCents(f.shipmentNetCents)} netto` : "";
      return `Rechnung${r.number ? ` ${r.number}` : ""}${betrag}${sendung}, gebuchte Provision ${formatCents(f.commissionCents)}`;
    },
  },
});

function grundVon(fall) {
  if (fall.reason === "deferred") {
    const bekannt = own(ZURUECKGESTELLT, fall.deferralReason);
    const [title, text] = bekannt ? ZURUECKGESTELLT[fall.deferralReason]
      : ["Voraussetzung für die Berechnung fehlt", `Prüfen Sie Level-Regeln und Obergrenzen. ${NACHGERECHNET}`];
    return { key: `deferred-${bekannt ? fall.deferralReason : "unbekannt"}`, title, text: `Für diese Sendungen ist noch keine Provision gebucht. ${text}`, detail: () => null };
  }
  if (own(GRUENDE, fall.reason)) return { key: fall.reason, ...GRUENDE[fall.reason] };
  return { key: "unbekannt", title: "Bitte prüfen", detail: () => null,
    text: "Diese Ansicht kennt den Grund nicht näher. Öffnen Sie die Sendung und die Provisionen des Partners." };
}

const fallKey = (i) => [i.reason, i.shipmentId, i.decisionId, i.invoice?.id ?? ""].join("-");

/** Die Fälle nach Grund geordnet: [{ key, title, text, rows: [{ key, shipmentId, detail, meta, adjustment }] }].
 *  Reihenfolge wie vom Server (älteste Sendung zuerst), eine Gruppe steht an der Stelle ihres ersten Falls. */
export function reviewGroups(items) {
  const gruppen = new Map();
  for (const fall of arr(items)) {
    const g = grundVon(fall);
    if (!gruppen.has(g.key)) gruppen.set(g.key, { key: g.key, title: g.title, text: g.text, rows: [] });
    const meta = [`Versandtag ${formatTimestamp(fall.dispatchDate)}`];
    if (fall.occurredAt) meta.push(`festgestellt am ${formatTimestamp(fall.occurredAt)}`);
    gruppen.get(g.key).rows.push({
      key: fallKey(fall),
      shipmentId: fall.shipmentId,
      detail: g.detail(fall),
      meta: meta.join(", "),
      // Eine Korrektur zur Sendung blendet den Fall nicht aus: Ob sie ihn erledigt, entscheidet der Admin.
      adjustment: fall.adjustmentCents ? `Korrektur zu dieser Sendung bereits gebucht: ${formatCents(fall.adjustmentCents)}` : null,
    });
  }
  return [...gruppen.values()];
}

/** Hinweis zu einem nicht mehr aktiven Partner: was noch offen ist — oder null. */
export function contractEndView(contractEnd) {
  if (!contractEnd || contractEnd.hasOpenItems !== true) return null;
  const zeilen = [
    ["Wartet auf Kundenzahlung", contractEnd.waitingPaymentCents],
    ["Bereit zur Abrechnung", contractEnd.readyCents],
    ["Abgerechnet, noch nicht ausgezahlt", contractEnd.settledCents],
  ].filter(([, cents]) => cents !== 0).map(([label, cents]) => ({ label, value: formatCents(cents) }));
  if (contractEnd.undecidedShipments) zeilen.push({ label: "Sendungen ohne Provisionsentscheidung", value: formatCount(contractEnd.undecidedShipments) });
  return {
    title: contractEnd.ended ? REVIEW_TEXTS.contractTitle : REVIEW_TEXTS.contractTitleInactive,
    text: contractEnd.ended && contractEnd.endedOn ? `Vertragsende: ${formatTimestamp(contractEnd.endedOn)}. Noch nicht ausgezahlt:` : "Noch nicht ausgezahlt:",
    rows: zeilen,
  };
}

/** Kopfzeile des Bereichs. */
export function reviewSummary(data) {
  const n = data.total;
  const offen = data.contractEnd && data.contractEnd.hasOpenItems === true ? "offene Beträge nach Ende" : null;
  if (n === 0) return offen ? `Keine Fälle, ${offen}` : REVIEW_TEXTS.none;
  const faelle = n === 1 ? "1 Fall" : `${formatCount(n)} Fälle`;
  return offen ? `${faelle}, ${offen}` : faelle;
}

/** Braucht der Bereich Aufmerksamkeit? Dann klappt er von selbst auf. */
export const reviewAttention = (data) => !!data && (data.total > 0 || (!!data.contractEnd && data.contractEnd.hasOpenItems === true));

/** „50 von 120 Fällen" — null, solange alle da sind. */
export const reviewPartial = (data) => (data && data.items.length < data.total
  ? `${formatCount(data.items.length)} von ${formatCount(data.total)} Fällen angezeigt` : null);
