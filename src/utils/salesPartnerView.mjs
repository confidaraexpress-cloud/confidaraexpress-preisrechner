// ── Anzeige-Modelle des Vertriebspartnerportals (/partner) ───────────────────
//
// Reine Lese- und Formatierungslogik für Übersicht, Kunden, Provisionen und
// Team. Die Oberfläche rechnet hier NICHTS aus, was der Server entscheidet:
// keine Provision, kein Level, keine Auszahlbarkeit, kein Monat aus der
// Browseruhr. Beträge kommen in Cent als ganze Zahl, Prozentwerte als
// Zeichenkette mit zwei Nachkommastellen („27.50"), Tage als „YYYY-MM-DD",
// Monate als „YYYY-MM".
//
// Verbindlich:
//   • Kein Rohwert im sichtbaren Text — Status, Typen und Ebenen laufen über
//     deutsche Labels; Unbekanntes über statusFallback („Unbekannter Status").
//   • Ein fehlendes oder falsch typisiertes Feld ergibt „—", nie 0 und nie
//     einen geschätzten Wert.
//   • Die Bemessungsgrundlage heißt „Provisionsfähige Basis" — nie „Gewinn"
//     oder „Reingewinn".
//
// Framework-frei (.mjs), damit `node --test` es ohne DOM prüfen kann.

import { money, isoDayDE } from "./formatters.js";
import { statusFallback } from "./statusFallback.mjs";

export const PARTNER_TEXTS = Object.freeze({
  payableNote: "Provision wird nach Zahlungseingang des Kunden auszahlbar.",
  basisLabel: "Provisionsfähige Basis",
  noAssessment: "Noch keine Monatsbewertung",
  // Nach dem Ende der Partnerschaft nennt der Server keine Level mehr; „noch keine“ verspräche eine.
  noAssessmentInactive: "Keine Bewertung bei inaktivem Konto",
  // Die Folgen eines inaktiven Kontos (UX-Paket 3): keine neuen Provisionen, die
  // Empfehlungslinks wirken nicht (der Server ordnet nur über aktive Partner zu).
  inactive: "Ihr Partnerkonto ist derzeit inaktiv. Es entstehen keine neuen Provisionen, und Ihre Empfehlungslinks sind ausgeschaltet. Bisherige Provisionen und Abrechnungen bleiben sichtbar.",
  capApplied: "Obergrenze angewendet",
  // Pre-Live-Testkonto (unveränderliche Testkennzeichnung des Servers).
  preliveBanner: "Testkonto – keine echten Provisionen, Gutschriften oder Auszahlungen.",
  statusLabel: "Ihr Partnerkonto:",
});

// ── Grundformen ─────────────────────────────────────────────────────────────
const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const int = (v) => (Number.isInteger(v) ? v : null);
const PROZENT = /^\d{1,3}(\.\d{1,4})?$/;
const pct = (v) => (typeof v === "string" && PROZENT.test(v.trim()) ? v.trim() : null);
const TAG = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONAT = /^(\d{4})-(0[1-9]|1[0-2])$/;

// Fehlt ein Feld ganz (älterer Server), ist das „unbekannt" (undefined); null ist dagegen eine Aussage.
const optInt = (o, feld) => (Object.prototype.hasOwnProperty.call(o, feld) ? int(o[feld]) : undefined);

const MONATSNAMEN = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August",
  "September", "Oktober", "November", "Dezember"];

// ── Formatierung ────────────────────────────────────────────────────────────

/** Cent (ganze Zahl) → „1.234,56 €"; alles andere „—". */
export function formatCents(cents) {
  return Number.isInteger(cents) ? money(cents / 100) : "—";
}

/** „27.50" → „27,50 %"; mindestens zwei Nachkommastellen, sonst „—". */
export function formatPercent(value) {
  const p = pct(value);
  if (!p) return "—";
  const [ganz, nach = ""] = p.split(".");
  const stellen = nach.length >= 2 ? nach : `${nach}00`.slice(0, 2);
  return `${ganz},${stellen} %`;
}

/** Bonus mit Vorzeichen: „+2,50 %". */
export function formatBonusPercent(value) {
  const f = formatPercent(value);
  return f === "—" ? f : `+${f}`;
}

/** „2026-09-15" → „15.09.2026"; alles andere „—" (kein Date-Parsing). */
export function formatIsoDate(value) {
  return typeof value === "string" && TAG.test(value.trim()) ? isoDayDE(value.trim()) : "—";
}

/** „2026-10" → „Oktober 2026"; alles andere „—". */
export function formatMonth(value) {
  const m = typeof value === "string" ? value.trim().match(MONAT) : null;
  return m ? `${MONATSNAMEN[Number(m[2]) - 1]} ${m[1]}` : "—";
}

/** „2026-10" → „Oktober" (nur der Monatsname); alles andere null. */
export function monthName(value) {
  const m = typeof value === "string" ? value.trim().match(MONAT) : null;
  return m ? MONATSNAMEN[Number(m[2]) - 1] : null;
}

/** Ganze Zahl mit Tausenderpunkt; alles andere „—". */
export function formatCount(value) {
  return Number.isInteger(value) ? new Intl.NumberFormat("de-DE").format(value) : "—";
}

/** Die Monate ab `month` rückwärts (reine Kalenderarithmetik, keine Uhr). */
export function monthsBack(month, count = 12) {
  const m = typeof month === "string" ? month.trim().match(MONAT) : null;
  if (!m || !Number.isInteger(count) || count < 1) return [];
  let jahr = Number(m[1]);
  let monat = Number(m[2]);
  const out = [];
  for (let i = 0; i < count; i += 1) {
    out.push(`${jahr}-${String(monat).padStart(2, "0")}`);
    monat -= 1;
    if (monat === 0) { monat = 12; jahr -= 1; }
  }
  return out;
}

/** Auswahlliste für Monatsfilter: [{ value: "2026-10", label: "Oktober 2026" }, …]. */
export function monthOptions(month, count = 12) {
  return monthsBack(month, count).map((value) => ({ value, label: formatMonth(value) }));
}

// ── Statuslabels ────────────────────────────────────────────────────────────
/** [Badge-Klasse, Label] aus einer Zuordnung — ausschließlich über EIGENE
 *  Schlüssel (ein Wert wie „constructor" trifft so nie den Objektprototyp),
 *  sonst statusFallback: „Unbekannter Status", der Rohwert nur im title. */
export function statusMetaFrom(map, value) {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(map, value)
    ? map[value]
    : statusFallback(value);
}

const PARTNER_STATUS_META = Object.freeze({
  active: ["badge-green", "Aktiv"],
  inactive: ["badge-gray", "Inaktiv"],
  pending: ["badge-yellow", "In Prüfung"],
  rejected: ["badge-red", "Abgelehnt"],
});
export const partnerStatusMeta = (status) => statusMetaFrom(PARTNER_STATUS_META, status);

const CUSTOMER_STATUS_META = Object.freeze({
  active: ["badge-green", "Aktiv"],
  pending: ["badge-yellow", "In Prüfung"],
  inactive: ["badge-gray", "Inaktiv"],
});
export const customerAccountStatusMeta = (status) => statusMetaFrom(CUSTOMER_STATUS_META, status);

const COMMISSION_TYPE_META = Object.freeze({
  accrual: ["badge-blue", "Provision"],
  reversal: ["badge-red", "Rücknahme"],
  adjustment: ["badge-yellow", "Korrektur"],
});
export const commissionTypeMeta = (type) => statusMetaFrom(COMMISSION_TYPE_META, type);

const LEVEL_LABELS = Object.freeze({ 0: "Eigene Kunden", 1: "Team Ebene 1", 2: "Team Ebene 2" });
export const commissionLevelLabel = (level) =>
  (Number.isInteger(level) && Object.prototype.hasOwnProperty.call(LEVEL_LABELS, level) ? LEVEL_LABELS[level] : "—");

/** „Level 3" für 0 … 5, sonst „—". */
export const levelText = (level) => (Number.isInteger(level) && level >= 0 && level <= 5 ? `Level ${level}` : "—");

// ── Geldstufen ──────────────────────────────────────────────────────────────
// Jede Buchung steht beim Server in genau EINER Stufe; die vier Beträge ergeben deshalb zusammen den ganzen Verdienst.
// Dieselben Namen im Portal, in der Buchungsliste und im Adminbereich.
export const MONEY_STAGES = Object.freeze([
  Object.freeze({ key: "waitingPayment", state: "waiting_payment", field: "waitingPaymentCents", label: "Wartet auf Kundenzahlung", badge: "badge-yellow",
    text: "Der Kunde hat die Rechnung zu dieser Sendung noch nicht bezahlt." }),
  Object.freeze({ key: "ready", state: "ready", field: "readyCents", label: "Bereit zur Abrechnung", badge: "badge-blue",
    text: "Kommt auf Ihre nächste Gutschrift – Voraussetzung sind bestätigte Abrechnungsdaten unter „Konto“." }),
  Object.freeze({ key: "settled", state: "settled", field: "settledCents", label: "Abgerechnet", badge: "badge--progress",
    text: "Steht auf einer Gutschrift und ist noch nicht ausgezahlt; zu sehen unter „Gutschriften“." }),
  Object.freeze({ key: "paidOut", state: "paid_out", field: "paidOutCents", label: "Ausgezahlt", badge: "badge-green",
    text: "Die Auszahlung zu dieser Gutschrift ist vermerkt." }),
]);
const stageOf = (state) => MONEY_STAGES.find((s) => s.state === state) || null;

/** Die vier Beträge des Servers — nur vollständig, sonst null (dann gilt die bisherige Anzeige). */
export function normalizeStages(raw) {
  const d = obj(raw);
  const out = Object.fromEntries(MONEY_STAGES.map((s) => [s.key, int(d[s.field])]));
  return Object.values(out).every((v) => v !== null) ? out : null;
}

/** Die vier Stufen zur Anzeige: { rows, bar, totalCents }. `bar` sind die Anteile für den Balken; ohne positiven
 *  Gesamtbetrag oder mit einem negativen Teilbetrag gibt es keinen (null) — die Beträge stehen immer als Text. */
export function moneyStages(stages) {
  if (!stages) return null;
  const rows = MONEY_STAGES.map((s) => ({ key: s.key, label: s.label, text: s.text, cents: stages[s.key], value: formatCents(stages[s.key]) }));
  const totalCents = rows.reduce((summe, r) => summe + r.cents, 0);
  const bar = totalCents > 0 && rows.every((r) => r.cents >= 0)
    ? rows.map((r) => ({ key: r.key, share: r.cents / totalCents })) : null;
  return { rows, bar, totalCents };
}

/** Status einer Buchung als [Badge-Klasse, Label] — null, wenn der Server keine Stufe nennt. */
export function entryStageMeta(entry) {
  const s = entry ? stageOf(entry.state) : null;
  return s ? [s.badge, s.label] : null;
}

// ── Übersicht ───────────────────────────────────────────────────────────────
export function normalizeOverview(raw) {
  const d = obj(raw);
  const partner = obj(d.partner);
  const links = obj(d.links);
  const rates = obj(d.rates);
  const lv = d.levels && typeof d.levels === "object" && !Array.isArray(d.levels) ? d.levels : null;
  const cm = obj(d.currentMonth);
  return {
    partner: { name: str(partner.name), status: str(partner.status), activeSince: str(partner.activeSince) },
    links: { code: str(links.code), customer: str(links.customer), partner: str(links.partner) },
    rates: { basePercent: pct(rates.basePercent), level1Percent: pct(rates.level1Percent), level2Percent: pct(rates.level2Percent) },
    levels: lv ? {
      month: str(lv.month),
      measuredMonth: str(lv.measuredMonth),
      activeCustomers: int(lv.activeCustomers),
      shippedPackages: int(lv.shippedPackages),
      customerLevel: int(lv.customerLevel),
      customerBonusPercent: pct(lv.customerBonusPercent),
      packageLevel: int(lv.packageLevel),
      packageBonusPercent: pct(lv.packageBonusPercent),
      nextCustomerThreshold: optInt(lv, "nextCustomerThreshold"),
      nextPackageThreshold: optInt(lv, "nextPackageThreshold"),
      ownRatePercent: pct(lv.ownRatePercent),
      capApplied: lv.capApplied === true,
    } : null,
    currentMonth: {
      month: str(cm.month),
      commissionCents: int(cm.commissionCents),
      payableCents: int(cm.payableCents),
      shipments: int(cm.shipments),
      packages: int(cm.packages),
    },
    // Über alle Monate. openCents: abrechnungsreif und abgerechnet, aber noch nicht ausgezahlt.
    balance: { stages: normalizeStages(d.balance), openCents: int(obj(d.balance).openCents) },
    customersAssigned: int(obj(d.customers).assigned),
    // Nur exakt true: ein Testkonto des Pre-Live-Testmodus.
    preliveTest: d.preliveTest === true,
    // Kennt der Server Konditionsangebote (das Feld ist da, auch als null)? Erst dann fragt das Konto danach.
    conditionsAvailable: Object.prototype.hasOwnProperty.call(d, "conditionOffer"),
    conditionOffer: normalizeOfferHint(d.conditionOffer),
    // Folgefassung der Vereinbarung, über die der Partner noch nicht entschieden hat; ein älterer Server nennt keine.
    agreementOffer: str(obj(d.agreementOffer).version) ? { version: str(d.agreementOffer.version) } : null,
  };
}

/** Hinweis auf ein offenes, annehmbares Konditionsangebot { version, effectiveFrom } oder null. */
function normalizeOfferHint(raw) {
  const o = obj(raw);
  const effectiveFrom = str(o.effectiveFrom);
  return int(o.version) !== null && effectiveFrom && TAG.test(effectiveFrom) ? { version: o.version, effectiveFrom } : null;
}

// Die Monate der Startseite — ausschließlich aus der Antwort, nie aus der
// Browseruhr: der laufende Monat (`levels.month` bzw. `currentMonth.month`) und
// der Messmonat (`levels.measuredMonth`; per Definition der Vormonat, deshalb
// ohne Bewertung aus dem laufenden Monat abgeleitet — reine Kalenderarithmetik).
function startMonate(o) {
  const lv = o.levels;
  const laufend = (lv && lv.month) || o.currentMonth.month;
  const gemessen = (lv && lv.measuredMonth) || (laufend ? monthsBack(laufend, 2)[1] || null : null);
  return { laufend: monthName(laufend), gemessen: monthName(gemessen) };
}

const ohneBewertung = (o) => (o.partner.status === "inactive" ? PARTNER_TEXTS.noAssessmentInactive : PARTNER_TEXTS.noAssessment);

/** Die vier Kennzahlen der Startseite (UX-Paket 3). Jede nennt ihren Zeitraum:
 *  Kunden heute, Pakete und aktive Kunden im Messmonat, der Satz und der
 *  Verdienst im laufenden Monat. Werte ausschließlich aus der Antwort; ein
 *  unbekannter Wert ist „—", nie 0. */
export function overviewKpis(overview) {
  const o = overview || normalizeOverview(null);
  const lv = o.levels;
  const { laufend, gemessen } = startMonate(o);
  return [
    { key: "customers", label: "Meine Kunden", value: formatCount(o.customersAssigned), hint: "aktuell zugeordnet",
      detail: lv && gemessen ? `Aktiv im ${gemessen}: ${formatCount(lv.activeCustomers)}` : null },
    { key: "packages", label: gemessen ? `Pakete im ${gemessen}` : "Pakete im Vormonat",
      value: lv ? formatCount(lv.shippedPackages) : "—",
      hint: lv ? (laufend ? `zählen für Ihr Paket-Level im ${laufend}` : null) : ohneBewertung(o) },
    { key: "ownRate", label: "Meine Provision", value: lv ? formatPercent(lv.ownRatePercent) : "—",
      hint: lv ? (laufend ? `Ihr Satz im ${laufend}` : "Ihr aktueller Satz") : ohneBewertung(o),
      detail: lv && lv.capApplied ? PARTNER_TEXTS.capApplied : null },
    { key: "earned", label: laufend ? `Im ${laufend} verdient` : "Diesen Monat verdient",
      value: formatCents(o.currentMonth.commissionCents),
      hint: `davon auszahlbar: ${formatCents(o.currentMonth.payableCents)}` },
  ];
}

/** „So setzt sich Ihre Provision zusammen" — drei Bestandteile und der Satz,
 *  alle vom Server. Die Oberfläche addiert nichts: der Satz ist `ownRatePercent`;
 *  greift eine Obergrenze, sagt das ein eigener Satz. */
export function commissionComposition(overview) {
  const o = overview || normalizeOverview(null);
  const lv = o.levels;
  const { laufend, gemessen } = startMonate(o);
  return {
    rows: [
      { key: "base", label: "Grundprovision", value: formatPercent(o.rates.basePercent) },
      { key: "customerBonus", label: lv ? `Kundenbonus · ${levelText(lv.customerLevel)}` : "Kundenbonus",
        value: lv ? formatBonusPercent(lv.customerBonusPercent) : "—" },
      { key: "packageBonus", label: lv ? `Paketbonus · ${levelText(lv.packageLevel)}` : "Paketbonus",
        value: lv ? formatBonusPercent(lv.packageBonusPercent) : "—" },
    ],
    total: { label: laufend ? `Ihr Satz im ${laufend}` : "Ihr Satz", value: lv ? formatPercent(lv.ownRatePercent) : "—" },
    capNote: lv && lv.capApplied ? "Ihr Satz ist durch eine Obergrenze begrenzt; die Summe der Bestandteile liegt darüber." : null,
    basis: !lv ? (o.partner.status === "inactive" ? `${PARTNER_TEXTS.noAssessmentInactive}.` : `${PARTNER_TEXTS.noAssessment} – die Boni stehen fest, sobald der Vormonat bewertet ist.`)
      : gemessen && laufend
        ? `Die Level ergeben sich aus Ihren aktiven Kunden und versendeten Paketen im ${gemessen} und gelten im ${laufend}.`
        : null,
    team: `Teamprovision: ${formatPercent(o.rates.level1Percent)} auf Ebene 1 und ${formatPercent(o.rates.level2Percent)} auf Ebene 2`,
    // Nur bei aktivem Konto (der Server liefert das Datum ohnehin nur dann).
    activeSince: o.partner.status === "active" && formatIsoDate(o.partner.activeSince) !== "—"
      ? `Aktiv seit ${formatIsoDate(o.partner.activeSince)}` : null,
  };
}

export const BALANCE_TEXTS = Object.freeze({
  total: "Insgesamt verdient",
  open: "Noch auszuzahlen",
  minus: "Der Minusbetrag stammt aus einer Korrektur. Er wird mit Ihrer nächsten Gutschrift verrechnet.",
});

/** Verdienst über alle Monate für die Übersicht: vier Stufen, ihre Summe und „Noch auszuzahlen" (Serverwert, enthält
 *  nie Ausgezahltes). Ohne vollständige Angaben null. */
export function overviewBalance(overview) {
  const o = overview || normalizeOverview(null);
  const stufen = moneyStages(o.balance.stages);
  if (!stufen || o.balance.openCents === null) return null;
  return { ...stufen, total: formatCents(stufen.totalCents), open: formatCents(o.balance.openCents), minus: o.balance.openCents < 0 };
}

const HOECHSTES_LEVEL = 5;
const BONUS_ARTEN = Object.freeze({
  customerBonus: { wert: "activeCustomers", schwelle: "nextCustomerThreshold", level: "customerLevel", eins: "aktiver Kunde", mehrere: "aktive Kunden", dativ: "aktiven Kunden" },
  packageBonus: { wert: "shippedPackages", schwelle: "nextPackageThreshold", level: "packageLevel", eins: "Paket", mehrere: "Pakete", dativ: "Paketen" },
});

/** Bonusfortschritt je Bestandteil (customerBonus, packageBonus): Stand im Messmonat und was zur nächsten Stufe fehlte.
 *  Der Messmonat ist abgeschlossen — deshalb Vergangenheit statt eines „noch", das ein Weiterzählen verspräche.
 *  Ohne die Schwellen des Servers null; keine Stufe wird geschätzt. */
export function bonusProgress(overview) {
  const o = overview || normalizeOverview(null);
  const lv = o.levels;
  if (!lv) return null;
  const { gemessen } = startMonate(o);
  const im = gemessen ? `im ${gemessen}` : "im Vormonat";
  const out = {};
  for (const [key, a] of Object.entries(BONUS_ARTEN)) {
    const wert = lv[a.wert];
    const schwelle = lv[a.schwelle];
    if (wert === null || schwelle === undefined) continue;
    const stand = `${formatCount(wert)} ${wert === 1 ? a.eins : a.mehrere} ${im}`;
    if (schwelle === null) {
      if (lv[a.level] === HOECHSTES_LEVEL) out[key] = { stand, ziel: "Höchste Stufe erreicht", share: 1, top: true };
      else out[key] = { stand, ziel: null, share: null, top: false };
    } else if (schwelle > wert) {
      const fehlt = schwelle - wert;
      const level = lv[a.level] === null ? "Nächste Stufe" : `Level ${lv[a.level] + 1}`;
      out[key] = { stand, ziel: `${level} ab ${formatCount(schwelle)} ${a.dativ}, es ${fehlt === 1 ? "fehlte" : "fehlten"} ${formatCount(fehlt)}`,
        share: wert / schwelle, top: false };
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Größe des Teams für die Übersicht — gezählt aus der Teamliste des Servers; ohne sie „—". */
export function teamKpi(team) {
  if (!team) return { value: "—", hint: null };
  const [e1, e2] = [arr(team.level1).length, arr(team.level2).length];
  return { value: formatCount(e1 + e2),
    hint: e1 + e2 === 0 ? "noch keine Partner geworben" : `Ebene 1: ${formatCount(e1)}, Ebene 2: ${formatCount(e2)}` };
}

// Empfehlungslinks der Startseite: utils/salesPartnerLinks.mjs (eigenes Modul,
// weil es die öffentliche Konfiguration liest — die wiederum dieses Modul nutzt).

/** Erster Besuch: aktives Konto, noch keine Kunden und kein Verdienst im
 *  laufenden Monat — beides als echter Serverwert 0 (unbekannt zählt nicht). */
export function isFirstVisit(overview) {
  const o = overview || normalizeOverview(null);
  return o.partner.status === "active" && o.customersAssigned === 0 && o.currentMonth.commissionCents === 0;
}

// ── Geldbegriffe (UX-Paket 3) ───────────────────────────────────────────────
// Verdient und danach die vier Stufen, nie zusammengelegt. „Ausgezahlt" ist ein
// Vermerk zur Gutschrift, keine Bankautomatik; ohne bestätigte Abrechnungsdaten
// entsteht keine Gutschrift. Die Namen stammen aus MONEY_STAGES.
export const MONEY_TERMS_TITLE = "So kommt die Provision zu Ihnen";
export const MONEY_TERMS = Object.freeze([
  Object.freeze(["Verdient", "Alle Provisionsbuchungen eines Monats – aus Sendungen Ihrer Kunden und Ihres Teams, einschließlich Korrekturen."]),
  ...MONEY_STAGES.map((s) => Object.freeze([s.label, s.text])),
]);

// ── Meine Kunden ────────────────────────────────────────────────────────────
// Bewusst nur, was der Vertrag liefert: Firma, Zuordnung, Status, Mengen. Keine
// Adresse, keine Rechnung, kein Preis.
export function normalizeCustomers(raw) {
  return arr(obj(raw).customers).map((c) => {
    const row = obj(c);
    const cur = obj(row.currentMonth);
    const prev = obj(row.previousMonth);
    return {
      ref: str(row.ref),
      companyName: str(row.companyName),
      assignedSince: str(row.assignedSince),
      accountStatus: str(row.accountStatus),
      current: { shipments: int(cur.shipments), packages: int(cur.packages) },
      previous: { shipments: int(prev.shipments), packages: int(prev.packages), active: prev.active === true },
    };
  }).filter((row) => row.ref || row.companyName);
}

// ── Meine Kunden: Anzeige (UX-Paket 6) ──────────────────────────────────────
// Zwei Dinge, die nicht verwechselt werden dürfen: das KUNDENKONTO (ob
// ConfidaraExpress den Kunden freigeschaltet hat — Aktiv, In Prüfung, Inaktiv)
// und die LEVEL-AKTIVITÄT (ob der Kunde im Vormonat genug Pakete versendet hat;
// das zählt für Ihr Kunden-Level im laufenden Monat, die Schwelle prüft allein
// der Server). Die Monatsnamen stammen aus der Übersicht, nie aus der Uhr.

/** Laufender Monat und Vormonat (Messmonat) als Namen — oder null. */
export function partnerMonths(overview) {
  const { laufend, gemessen } = startMonate(overview || normalizeOverview(null));
  return { laufend, vormonat: gemessen };
}

export const CUSTOMER_TEXTS = Object.freeze({
  accountLabel: "Kundenkonto",
  levelLabel: "Zählt für Ihr Kunden-Level",
  assignedSince: "Zugeordnet seit",
  emptyTitle: "Noch keine zugeordneten Kunden",
  emptyText: "Sobald Ihnen Kunden zugeordnet sind, erscheinen sie hier.",
  emptyTextTest: "Testkonto: Testkunden werden Ihnen über den Adminbereich zugeordnet und erscheinen dann hier.",
  emptyAction: "Zum Kundenlink",
});

/** Kopf der Kundenliste: Zahl der zugeordneten Kunden und wie viele davon für das Kunden-Level zählen. */
export function customersSummary(customers, overview) {
  const liste = arr(customers);
  const n = liste.length;
  const zaehlen = liste.filter((c) => c.previous.active === true).length;
  const { laufend } = partnerMonths(overview);
  const level = laufend ? `für Ihr Kunden-Level im ${laufend}` : "für Ihr Kunden-Level";
  if (n === 1) return { titel: "1 Kunde ist Ihnen zugeordnet", text: `Er zählt ${zaehlen === 1 ? "" : "noch nicht "}${level}.` };
  const davon = zaehlen === 0 ? "zählt derzeit keiner" : zaehlen === 1 ? "zählt 1" : `zählen ${formatCount(zaehlen)}`;
  return { titel: `${formatCount(n)} Kunden sind Ihnen zugeordnet`, text: `Davon ${davon} ${level}.` };
}

/** Die zwei Begriffe zur Kundenliste, mit den Monaten der Übersicht. */
export function customerTerms(months) {
  const vormonat = months && months.vormonat ? `im ${months.vormonat}` : "im Vormonat";
  const laufend = months && months.laufend ? `im ${months.laufend}` : "im laufenden Monat";
  return [
    [CUSTOMER_TEXTS.accountLabel, "Ob ConfidaraExpress das Konto des Kunden freigeschaltet hat."],
    [CUSTOMER_TEXTS.levelLabel,
      `Der Kunde hat ${vormonat} genug Pakete versendet und zählt deshalb als aktiver Kunde für Ihr Kunden-Level ${laufend}.`],
  ];
}

/** Spaltenköpfe der Mengen: „Oktober (bisher)" und „September" — ohne Übersicht neutral. */
export function customerMonthLabels(months) {
  return {
    current: months && months.laufend ? `${months.laufend} (bisher)` : "Laufender Monat",
    previous: months && months.vormonat ? months.vormonat : "Vormonat",
  };
}

/** „3 Sendungen · 4 Pakete" (Einzahl richtig); ein unbekannter Wert als „—",
 *  sind beide unbekannt, nur „—". */
export function shipmentsPackagesText(m) {
  const s = m && Number.isInteger(m.shipments) ? m.shipments : null;
  const p = m && Number.isInteger(m.packages) ? m.packages : null;
  if (s === null && p === null) return "—";
  return `${formatCount(s)} ${s === 1 ? "Sendung" : "Sendungen"} · ${formatCount(p)} ${p === 1 ? "Paket" : "Pakete"}`;
}

/** Zählt der Kunde für das Kunden-Level? Nur der Serverwert. */
export const customerLevelText = (c) => (c && c.previous && c.previous.active === true ? "Ja" : "Nein");

// ── Provisionen ─────────────────────────────────────────────────────────────
const BASIS_ARTEN = Object.freeze(["full", "after_own"]);
export const BASIS_TEXTS = Object.freeze({
  afterOwn: "Basis nach Direktprovision",
  afterOwnExplain: "Bei Teambuchungen mit „Basis nach Direktprovision“ wird zuerst die Direktprovision des Partners abgezogen, der den Kunden geworben hat. Ihr Teamsatz gilt für den Rest. Teambuchungen ohne diesen Hinweis rechnen mit der vollen Basis.",
});
/** Stufe und Rechenbasis einer Buchung — nur bekannte Werte des Servers, sonst null. „after_own": Basis nach Abzug der
 *  Direktprovision (Teambuchungen ab der neuen Regel). */
export const entryState = (raw) => (stageOf(raw) ? raw : null);
export const entryBasisKind = (raw) => (BASIS_ARTEN.includes(raw) ? raw : null);
/** Trägt die Buchung eine Basis nach Abzug der Direktprovision? Nur Teambuchungen, nur auf Aussage des Servers. */
export const isAfterOwnBasis = (entry) => !!entry && entry.basisKind === "after_own" && (entry.level === 1 || entry.level === 2);

function normalizeCommissionEntry(raw) {
  const e = obj(raw);
  if (Object.keys(e).length === 0) return null;
  return {
    id: e.id ?? null,
    reference: str(e.reference),
    entryDate: str(e.entryDate),
    level: [0, 1, 2].includes(e.level) ? e.level : null,
    type: str(e.type),
    basisCents: int(e.basisCents),
    basisKind: entryBasisKind(e.basisKind),
    ratePercent: pct(e.ratePercent),
    amountCents: int(e.amountCents),
    payable: e.payable === true,
    state: entryState(e.state),
    customerName: str(e.customerName),
    teamMemberName: str(e.teamMemberName),
    note: str(e.note),
  };
}

/** Summen eines Monats — dieselbe Lesart im Portal und in der Partnerakte des Adminbereichs. */
export function normalizeCommissionTotals(raw) {
  const t = obj(raw);
  const by = obj(t.byLevel);
  return {
    accruedCents: int(t.accruedCents),
    payableCents: int(t.payableCents),
    byLevel: { 0: int(by["0"]), 1: int(by["1"]), 2: int(by["2"]) },
    adjustmentCents: int(t.adjustmentCents),
    stages: normalizeStages(t.stages),
  };
}

export function normalizeCommissions(raw) {
  const d = obj(raw);
  return {
    month: str(d.month),
    totals: normalizeCommissionTotals(d.totals),
    entries: arr(d.entries).map(normalizeCommissionEntry).filter(Boolean),
  };
}

/** Gegenüber einer Buchung: der Kunde (Ebene 0) bzw. das Teammitglied (Ebene 1/2).
 *  Eine Teambuchung nennt nie einen Kundennamen — auch dann nicht, wenn eine
 *  Antwort ihn enthielte (Kunden des Teams sind nicht Ihre Kunden; UX-Paket 6).
 *  Eine unbekannte Ebene ergibt „—". */
export function commissionCounterpart(entry) {
  if (!entry) return "—";
  if (entry.level === 0) return entry.customerName || "—";
  if (entry.level === 1 || entry.level === 2) return entry.teamMemberName || "—";
  return "—";
}

/** Rücknahmen und Korrekturen sind sichtbar markiert. */
export const isCorrectionEntry = (entry) => !!entry && (entry.type === "reversal" || entry.type === "adjustment");

/** Herkunft einer Buchung: [Kunde bzw. Teammitglied, Ebene]. Unbekanntes entfällt; eine Korrektur ohne Kunde und Ebene
 *  sagt genau das, statt zweimal „—" zu zeigen. */
export function commissionOrigin(entry) {
  const teile = [commissionCounterpart(entry), commissionLevelLabel(entry ? entry.level : null)].filter((t) => t !== "—");
  return teile.length > 0 ? teile : ["Keiner Ebene zugeordnet"];
}

// UX-Paket 6: ein Satz statt „Ja/Nein" — dieselben Geldbegriffe wie MONEY_TERMS.
// Nennt der Server die Stufe der Buchung, gilt sie; sonst die bisherige Unterscheidung.
export const payableLabel = (entry) => entryStageMeta(entry)?.[1] || (entry && entry.payable === true ? "Auszahlbar" : "Noch nicht auszahlbar");

/** „100,00 € · Satz 27,50 %" — ein unbekannter Teil entfällt (eine Korrektur hat
 *  oft weder Basis noch Satz), fehlt beides: „—". Nichts wird nachgerechnet. */
export function commissionBasisText(entry) {
  const basis = entry && Number.isInteger(entry.basisCents) ? formatCents(entry.basisCents) : null;
  const satz = entry && pct(entry.ratePercent) ? `Satz ${formatPercent(entry.ratePercent)}` : null;
  return [basis, satz].filter(Boolean).join(" · ") || "—";
}

/** Kopf der Provisionen (UX-Paket 6): Monat und verdienter Betrag zuerst, darunter die Aufteilung nach Ebenen und — nur
 *  bei einem Betrag ungleich 0 — die Korrekturen, damit die Aufteilung sichtbar aufgeht (100 € und −10 € ergeben 90 €).
 *  Dazu die vier Geldstufen des Monats; ohne sie „davon auszahlbar". Alles Summen des Servers. */
export function commissionSummary(data) {
  const d = data || normalizeCommissions(null);
  return {
    title: d.month ? `Verdient im ${formatMonth(d.month)}` : "Verdient",
    earned: formatCents(d.totals.accruedCents),
    payable: `davon auszahlbar: ${formatCents(d.totals.payableCents)}`,
    breakdown: [
      ...[0, 1, 2].map((level) => ({
        key: `level${level}`, label: commissionLevelLabel(level), value: formatCents(d.totals.byLevel[level]),
      })),
      ...(d.totals.adjustmentCents ? [{ key: "adjustment", label: "Korrekturen", value: formatCents(d.totals.adjustmentCents) }] : []),
    ],
    stages: moneyStages(d.totals.stages),
  };
}

// ── Mein Team ───────────────────────────────────────────────────────────────
function normalizeMember(raw) {
  const m = obj(raw);
  return {
    id: m.id ?? null,
    name: str(m.name),
    status: str(m.status),
    activeSince: str(m.activeSince),
    relevant: m.relevant === true,
    commissionCurrentMonthCents: int(m.commissionCurrentMonthCents),
    commissionTotalCents: int(m.commissionTotalCents),
  };
}

export function normalizeTeam(raw) {
  const d = obj(raw);
  return {
    // Übergang Backend vor Frontend: ein Server, der noch eine Platzgrenze meldet
    // (`limits`, Vertrag bis 2026-10-13), entscheidet auch nach ihr — dann nennt
    // die Erklärung keine Regel „alle zählen" (teamExplanation).
    serverReportsLimit: d.limits != null,
    level1: arr(d.level1).map(normalizeMember),
    level2: arr(d.level2).map(normalizeMember),
  };
}

// UX-Paket 6: die zwei Ebenen mit verständlichen Namen. Für die Teamprovision
// zählt jeder aktive Partner beider Ebenen — ohne Platzgrenze und ohne
// Reihenfolge (Betreiberentscheidung 2026-10-13). Ob ein Partner zählt, sagt
// allein `relevant` des Servers.
export const TEAM_TEXTS = Object.freeze({
  level1Title: "Direkt geworben (Ebene 1)",
  level2Title: "Weitere Partner (Ebene 2)",
  level2Note: "Partner, die Ihre direkt geworbenen Partner geworben haben.",
  emptyLevel: "Auf dieser Ebene gibt es noch keine Vertriebspartner.",
  emptyTitle: "Noch keine Partner in Ihrem Team",
  emptyText: "Teilen Sie Ihren Partnerlink. Wer sich darüber als Vertriebspartner bewirbt, gehört nach der Freigabe zu Ihrem Team und erscheint hier.",
  emptyAction: "Zum Partnerlink",
  countsLabel: "Zählt für Ihre Teamprovision",
  rule: "Für Ihre Teamprovision zählen alle berechtigten aktiven Partner auf Ebene 1 und Ebene 2.",
  ruleByMember: "Ob ein Partner für Ihre Teamprovision zählt, steht bei jedem Partner.",
});

/** „Ja" / „Nein – nur aktive Partner zählen" / „Nein" — allein das Kennzeichen des Servers. */
export function relevanceLabel(member) {
  if (!member) return "Nein";
  if (member.relevant === true) return "Ja";
  if (member.status === "inactive") return "Nein – nur aktive Partner zählen";
  return "Nein";
}

/** Name einer Ebene: „Direkt geworben (Ebene 1)" / „Weitere Partner (Ebene 2)". */
export const teamLevelTitle = (level) => (level === 1 ? TEAM_TEXTS.level1Title : TEAM_TEXTS.level2Title);

/** „13 Partner in Ihrem Team" — gezählt aus beiden Ebenen der Serverliste. */
export const teamTitle = (team) => `${formatCount(arr(team?.level1).length + arr(team?.level2).length)} Partner in Ihrem Team`;

/** Belegung einer Ebene: „3 Partner · 2 zählen für Ihre Teamprovision" — gezählt werden nur
 *  die Kennzeichen des Servers, ohne Obergrenze. */
export function teamLevelSummary(level, team) {
  const liste = level === 1 ? arr(team?.level1) : arr(team?.level2);
  if (liste.length === 0) return TEAM_TEXTS.emptyLevel;
  const zaehlen = liste.filter((m) => m && m.relevant === true).length;
  return `${liste.length} Partner · ${zaehlen} ${zaehlen === 1 ? "zählt" : "zählen"} für Ihre Teamprovision`;
}

/** Erklärung über dem Team: die Regel der Teamprovision und die Sätze der Übersicht. Meldet der
 *  Server noch eine Platzgrenze, steht statt der Regel nur der Verweis auf die Kennzeichen. */
export function teamExplanation(team, overview) {
  const regel = team && team.serverReportsLimit ? TEAM_TEXTS.ruleByMember : TEAM_TEXTS.rule;
  const r = overview && overview.rates ? overview.rates : null;
  const saetze = r && r.level1Percent && r.level2Percent
    ? ` Ihre Sätze: ${formatPercent(r.level1Percent)} auf Ebene 1 und ${formatPercent(r.level2Percent)} auf Ebene 2.` : "";
  return `${regel}${saetze}`;
}

/** Beschriftung der Teamprovision des laufenden Monats: „Teamprovision im Oktober". */
export const teamMonthLabel = (months) => (months && months.laufend ? `Teamprovision im ${months.laufend}` : "Teamprovision im laufenden Monat");

// ── Bereiche des Portals (page-State, keine eigenen Routen) ──────────────────
export const PARTNER_TABS = Object.freeze([
  Object.freeze({ id: "overview", label: "Übersicht" }),
  Object.freeze({ id: "customers", label: "Meine Kunden" }),
  Object.freeze({ id: "commissions", label: "Provisionen" }),
  // Gutschriften (Selbstabrechnung) direkt nach den Provisionen, aus denen sie
  // entstehen; Steuer- und Bankdaten stehen nur im Konto, nicht hier. Seit
  // UX-Paket 6 heißt der Bereich wie im Adminbereich „Gutschriften" — „Abrechnung…"
  // war mit den Abrechnungsdaten im Konto verwechselbar.
  Object.freeze({ id: "credit-notes", label: "Gutschriften" }),
  Object.freeze({ id: "team", label: "Mein Team" }),
  // Login-E-Mail und Passwort: dieselben Bausteine wie in den
  // Kontoeinstellungen der Kunden (Backendvertrag: für Partner freigegeben);
  // dazu Abrechnungsdaten und Vertrag über eigene Partnerendpunkte.
  Object.freeze({ id: "account", label: "Konto" }),
]);

// Betreiberentscheidung (UX-Paket 1, 2026-10-08): „Mein Team" ist IMMER da —
// auch ohne Teammitglieder, beim Laden und bei einem Ladefehler. Früher hing der
// Bereich an den Einträgen und verschwand bei einem Fehler unbemerkt; Lade-,
// Fehler- und Leerzustand zeigt jetzt PartnerTeamPanel.
export const visiblePartnerTabs = () => PARTNER_TABS;

// ── Fünf Bereiche der Partner-App (Betreiberauftrag 2026-11-22, D4) ─────────
// Seitenleiste am Desktop und untere Leiste am Telefon zeigen dieselben fünf
// Bereiche: Übersicht, Kunden, Verdienst, Team, Konto. „Verdienst" fasst
// Provisionen und Gutschriften zusammen — beide bleiben eigene Ansichten mit
// eigener Adresse (?page=commissions bzw. ?page=credit-notes), ein Umschalter
// wechselt zwischen ihnen. Die sechs Kennungen aus PARTNER_TABS bleiben damit
// gültig (Rücksprung nach dem Login, Lesezeichen, Verweise).
export const PARTNER_BEREICHE = Object.freeze([
  // label: Seitenleiste und Seitentitel; kurz: untere Leiste am Telefon (fünf Ziele in 360 px).
  Object.freeze({ id: "overview", label: "Übersicht", kurz: "Übersicht", icon: "uebersicht", ansichten: Object.freeze(["overview"]) }),
  Object.freeze({ id: "customers", label: "Meine Kunden", kurz: "Kunden", icon: "kunden", ansichten: Object.freeze(["customers"]) }),
  Object.freeze({ id: "earnings", label: "Verdienst", kurz: "Verdienst", icon: "provision", ansichten: Object.freeze(["commissions", "credit-notes"]) }),
  Object.freeze({ id: "team", label: "Mein Team", kurz: "Team", icon: "team", ansichten: Object.freeze(["team"]) }),
  Object.freeze({ id: "account", label: "Konto", kurz: "Konto", icon: "konto", ansichten: Object.freeze(["account"]) }),
]);

/** Bereich einer Ansicht (Kennung aus PARTNER_TABS) — unbekannt → Übersicht. */
export function partnerBereichVon(ansicht) {
  return PARTNER_BEREICHE.find((b) => b.ansichten.includes(ansicht)) || PARTNER_BEREICHE[0];
}

/** Ziel eines Bereichs: seine erste Ansicht (Verdienst öffnet mit den Provisionen). */
export const partnerBereichSearch = (bereichId) => {
  const b = PARTNER_BEREICHE.find((x) => x.id === bereichId);
  return partnerTabSearch(b ? b.ansichten[0] : "overview");
};

/** Die beiden Ansichten im Bereich „Verdienst" (Umschalter). */
export const VERDIENST_ANSICHTEN = Object.freeze([
  Object.freeze({ id: "commissions", label: "Provisionen" }),
  Object.freeze({ id: "credit-notes", label: "Gutschriften" }),
]);

// ── Direktlinks (UX-Paket 6) ────────────────────────────────────────────────
// Der Bereich steht als `?page=<Kennung>` in der Adresse — nach dem Muster des
// Kunden-Dashboards, ohne neue Route. Nur eine Kennung aus PARTNER_TABS gilt;
// alles andere ergibt die Übersicht. Die Rücksprungprüfung nach dem Login nutzt
// dieselbe Liste (utils/loginReturnTarget.mjs, Paritätstest).
export const PARTNER_PAGE_PARAM = "page";

/** Bereich aus dem Suchteil der Adresse — nur eine bekannte Kennung, sonst null. */
export function partnerTabFromSearch(search) {
  const wert = new URLSearchParams(typeof search === "string" ? search : "").get(PARTNER_PAGE_PARAM);
  return PARTNER_TABS.some((t) => t.id === wert) ? wert : null;
}

/** Suchteil für einen Bereich: „?page=team"; die Übersicht ohne Parameter. */
export const partnerTabSearch = (id) => (id && id !== "overview" && PARTNER_TABS.some((t) => t.id === id) ? `?${PARTNER_PAGE_PARAM}=${id}` : "");

/** Link in einen Bereich des Portals (für Verweise zwischen den Bereichen). */
export const partnerTabPath = (id) => `/partner${partnerTabSearch(id)}`;

// ── Konto ───────────────────────────────────────────────────────────────────
// Nur lesend: Stammdaten ändert ein Partner hier nicht (PATCH /kunde/profil ist
// eine Kundenfunktion). Fehlende Werte stehen als „Nicht angegeben".
const anzeige = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export function partnerAccountRows(user) {
  const u = obj(user);
  const zeile = (key, k, roh) => {
    const v = anzeige(roh);
    return { key, k, v: v || "Nicht angegeben", empty: !v };
  };
  return [
    zeile("name", "Name", u.name),
    zeile("company", "Firma", u.company_name),
  ];
}

export function partnerLoginEmailRow(user) {
  const v = anzeige(obj(user).email);
  return { key: "email", k: "Login-E-Mail", v: v || "Nicht angegeben", empty: !v };
}
