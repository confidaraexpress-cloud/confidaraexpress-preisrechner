// ── Konditionen eines Vertriebspartners: Anzeige und Vergleich ───────────────
//
// Gemeinsame Lese- und Formatierungslogik für die Verwaltung (Konditionsangebot)
// und das Partnerportal (Konditionen im Konto). Beide Seiten zeigen dieselbe
// Fassung mit denselben Zahlen. Entschieden wird nur auf dem Server: ob ein
// Angebot angenommen werden kann, sagt `acceptable`, nicht die Browseruhr.
//
// Der Unterschied zweier Prozentwerte entsteht in Hundertstelprozentpunkten
// (ganze Zahlen), nie über Kommazahlen. Fehlt ein Wert, steht dort „—“.
//
// Framework-frei (.mjs), damit `node --test` es ohne DOM prüfen kann.

import { BASIS_TEXTS, formatBonusPercent, formatCount, formatIsoDate, formatPercent, statusMetaFrom } from "./salesPartnerView.mjs";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const int = (v) => (Number.isInteger(v) ? v : null);
const PROZENT = /^(\d{1,3})\.(\d{2})$/;
const pct = (v) => (typeof v === "string" && PROZENT.test(v.trim()) ? v.trim() : null);
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const tag = (v) => (typeof v === "string" && TAG.test(v) ? v : null);

export const CONDITION_TEXTS = Object.freeze({
  noCap: "ohne Grenze",
  same: "unverändert",
  today: "Heute",
  before: "Bisher",
  proposed: "Vorgeschlagen",
  agreed: "Vereinbart",
  difference: "Unterschied",
  allLevels: "Alle Level dieser Fassung",
  stays: "Früher gebuchte Sendungen behalten die bisherigen Konditionen, auch wenn sie später versendet oder bezahlt werden.",
});

/** Der Geltungssatz einer Fassung: der Buchungstag entscheidet. */
export const effectSentence = (effectiveFrom) =>
  `Gilt für Sendungen, die ab dem ${formatIsoDate(effectiveFrom)} gebucht werden. ${CONDITION_TEXTS.stays}`;

// ── Normalisierung ──────────────────────────────────────────────────────────
function normalizeLevels(raw) {
  const liste = arr(raw).map((l) => ({ level: int(obj(l).level), threshold: int(obj(l).threshold), bonusPercent: pct(obj(l).bonusPercent) }));
  return liste.length > 0 && liste.every((l) => l.level !== null && l.threshold !== null && l.bonusPercent) ? liste : null;
}

/** Vollständige Konditionen; fehlt einer der drei Sätze, null (nie ein Teilstand). */
export function normalizeTerms(raw) {
  const t = obj(raw);
  const saetze = { basePercent: pct(t.basePercent), level1Percent: pct(t.level1Percent), level2Percent: pct(t.level2Percent) };
  if (!saetze.basePercent || !saetze.level1Percent || !saetze.level2Percent) return null;
  const regel = obj(t.commissionRule);
  const lr = obj(t.levelRules);
  const customerLevels = normalizeLevels(lr.customerLevels);
  const packageLevels = normalizeLevels(lr.packageLevels);
  const min = int(lr.minPackagesForActiveCustomer);
  return {
    ...saetze,
    maxOwnRatePercent: pct(t.maxOwnRatePercent),
    maxTotalRatePercent: pct(t.maxTotalRatePercent),
    commissionRule: { version: int(regel.version), teamBasis: regel.teamBasis === "full" || regel.teamBasis === "after_own" ? regel.teamBasis : null },
    levelRules: customerLevels && packageLevels && min !== null ? { minPackagesForActiveCustomer: min, customerLevels, packageLevels } : null,
  };
}

const OFFER_STATUS = Object.freeze({
  offered: ["badge-yellow", "Wartet auf Antwort"],
  accepted: ["badge-green", "Angenommen"],
  declined: ["badge-red", "Abgelehnt"],
  withdrawn: ["badge-gray", "Zurückgezogen"],
  superseded: ["badge-gray", "Durch neue Fassung ersetzt"],
});

export function normalizeOffer(raw) {
  const o = obj(raw);
  const proposedTerms = normalizeTerms(o.proposedTerms);
  if (int(o.id) === null || int(o.version) === null || !tag(o.effectiveFrom) || !proposedTerms) return null;
  return {
    id: o.id,
    version: o.version,
    status: str(o.status),
    effectiveFrom: o.effectiveFrom,
    previousTerms: normalizeTerms(o.previousTerms),
    proposedTerms,
    termsSha256: str(o.termsSha256),
    agreementVersion: str(o.agreementVersion),
    offeredAt: str(o.offeredAt),
    closedAt: str(o.closedAt),
    startPassed: o.startPassed === true,
    // Nur ein ausdrückliches true des Servers macht ein Angebot annehmbar.
    acceptable: o.acceptable === true,
    reason: str(o.reason),
    offeredBy: str(o.offeredBy),
    closeReason: str(o.closeReason),
  };
}

const angebote = (v) => arr(v).map(normalizeOffer).filter(Boolean);

/** GET /api/sales-partner/me/conditions */
export function normalizeConditions(raw) {
  const d = obj(raw);
  const v = obj(d.currentVersion);
  return {
    current: normalizeTerms(d.current),
    currentVersion: int(v.version) !== null ? { version: v.version, effectiveFrom: tag(v.effectiveFrom) } : null,
    upcoming: angebote(d.upcoming),
    openOffer: d.openOffer ? normalizeOffer(d.openOffer) : null,
    history: angebote(d.history),
  };
}

/** GET /admin/sales-partners/:id/condition-offers — null, wenn der Server den Angebotsweg nicht kennt. */
export function normalizeAdminConditions(raw) {
  const d = obj(raw);
  if (typeof d.consentRequired !== "boolean") return null;
  const a = obj(d.affected);
  const frueh = obj(d.earliestStart);
  return {
    ...normalizeConditions(d),
    consentRequired: d.consentRequired,
    blockedCode: str(d.blockedCode),
    unilateralUpcoming: arr(d.unilateralUpcoming).map((u) => ({ kind: str(obj(u).kind), scope: str(obj(u).scope), validFrom: tag(obj(u).validFrom) }))
      .filter((u) => u.validFrom),
    affected: normalizeAffected(a),
    earliestStart: { any: tag(frueh.any), levels: tag(frueh.levels) },
    commissionRules: arr(d.commissionRules).map((r) => ({ version: int(obj(r).version), validFrom: tag(obj(r).validFrom), teamBasis: str(obj(r).teamBasis) }))
      .filter((r) => r.version !== null),
  };
}

function normalizeAffected(a) {
  return { customers: int(a.customers), teamLevel1: int(a.teamLevel1), teamLevel2: int(a.teamLevel2) };
}

/** POST …/condition-offers/preview — die ausgeschriebene Fassung, die bestätigt wird. */
export function normalizePreview(raw) {
  const d = obj(raw);
  const proposedTerms = normalizeTerms(d.proposedTerms);
  if (int(d.version) === null || !tag(d.effectiveFrom) || !proposedTerms || !str(d.termsSha256)) return null;
  return {
    version: d.version, effectiveFrom: d.effectiveFrom, termsSha256: d.termsSha256,
    currentTerms: normalizeTerms(d.currentTerms), previousTerms: normalizeTerms(d.previousTerms), proposedTerms,
    affected: normalizeAffected(obj(d.affected)),
  };
}

// ── Vergleich ───────────────────────────────────────────────────────────────
const punkte = (v) => { const m = typeof v === "string" ? v.match(PROZENT) : null; return m ? Number(m[1]) * 100 + Number(m[2]) : null; };
const vorzeichen = (n) => (n > 0 ? "+" : "−");
const punkteText = (n) => {
  const b = Math.abs(n);
  return `${vorzeichen(n)}${Math.floor(b / 100)},${String(b % 100).padStart(2, "0")} Prozentpunkte`;
};
const zahlText = (n) => `${vorzeichen(n)}${formatCount(Math.abs(n))}`;

// Zahl und Prozentzeichen bleiben beim Umbruch in schmalen Spalten zusammen.
const bonus = (v) => formatBonusPercent(v).replace(" %", "\u00a0%");
const grenze = (v) => (v ? formatPercent(v) : CONDITION_TEXTS.noCap);
const TEAMBASIS = Object.freeze({ full: "Volle Basis", after_own: BASIS_TEXTS.afterOwn });
const basisText = (r) => (r && TEAMBASIS[r.teamBasis]) || "—";
const regelwert = (t, feld) => (t && t.levelRules ? t.levelRules[feld] : null);
const stufe = (t, feld, i) => (t && t.levelRules ? t.levelRules[feld][i] || null : null);
const schwelle = (l, einzahl, mehrzahl) => `ab ${formatCount(l.threshold)} ${l.threshold === 1 ? einzahl : mehrzahl}`;
const kundenstufe = (l) => (l ? `${schwelle(l, "aktivem Kunden", "aktiven Kunden")}: ${bonus(l.bonusPercent)}` : "—");
const paketstufe = (l) => (l ? `${schwelle(l, "Paket", "Paketen")}: ${bonus(l.bonusPercent)}` : "—");

const satzDiff = (a, b) => (punkte(a) === null || punkte(b) === null ? "—" : punkteText(punkte(b) - punkte(a)));
const grenzeDiff = (a, b) => (!a ? "neue Grenze" : !b ? "Grenze entfällt" : satzDiff(a, b));
const stufenDiff = (a, b) => {
  if (!a || !b) return "geändert";
  const teile = [];
  if (a.threshold !== b.threshold) teile.push(`Schwelle ${zahlText(b.threshold - a.threshold)}`);
  if (a.bonusPercent !== b.bonusPercent) teile.push(`Bonus ${satzDiff(a.bonusPercent, b.bonusPercent)}`);
  return teile.join(", ");
};

const STUFEN = [0, 1, 2, 3, 4];
// Alle Angaben einer Fassung in fester Reihenfolge. `immer`: steht auch unverändert im Vergleich.
const FELDER = Object.freeze([
  { key: "basePercent", label: "Grundprovision", wert: (t) => t.basePercent, text: formatPercent, diff: satzDiff, immer: true },
  { key: "level1Percent", label: "Teamprovision Ebene 1", wert: (t) => t.level1Percent, text: formatPercent, diff: satzDiff, immer: true },
  { key: "level2Percent", label: "Teamprovision Ebene 2", wert: (t) => t.level2Percent, text: formatPercent, diff: satzDiff, immer: true },
  { key: "maxOwnRatePercent", label: "Höchstsatz Eigenprovision", wert: (t) => t.maxOwnRatePercent, text: grenze, diff: grenzeDiff, immer: true },
  { key: "maxTotalRatePercent", label: "Höchstsatz aller Ebenen", wert: (t) => t.maxTotalRatePercent, text: grenze, diff: grenzeDiff },
  { key: "commissionRule", label: "Berechnung der Teamprovision", wert: (t) => t.commissionRule.teamBasis, text: (v) => basisText({ teamBasis: v }), diff: () => "geändert", immer: true },
  { key: "minPackages", label: "Mindestpakete je aktivem Kunden", wert: (t) => regelwert(t, "minPackagesForActiveCustomer"),
    text: (v) => formatCount(v), diff: (a, b) => (Number.isInteger(a) && Number.isInteger(b) ? zahlText(b - a) : "geändert") },
  ...STUFEN.map((i) => ({ key: `customerLevel${i + 1}`, label: `Kunden-Level ${i + 1}`, wert: (t) => stufe(t, "customerLevels", i), text: kundenstufe, diff: stufenDiff })),
  ...STUFEN.map((i) => ({ key: `packageLevel${i + 1}`, label: `Paket-Level ${i + 1}`, wert: (t) => stufe(t, "packageLevels", i), text: paketstufe, diff: stufenDiff })),
]);

const gleich = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Zeilen eines Vergleichs { key, label, from, to, difference, changed, note }.
 *  `from`: geltende Konditionen, `to`: vorgeschlagene. `atStart`: was am Beginn ohne das Angebot gälte; weicht es vom
 *  heutigen Stand ab, sagt das eine Notiz, statt dem Angebot eine Änderung zuzuschreiben, die ohnehin kommt. */
export function conditionRows({ from, to, atStart = null, effectiveFrom = null }) {
  if (!from || !to) return [];
  return FELDER.flatMap((f) => {
    const [a, b] = [f.wert(from), f.wert(to)];
    const c = atStart ? f.wert(atStart) : a;
    const changed = !gleich(a, b);
    const ohnehin = !gleich(a, c);
    // Eine nirgends gesetzte Gesamtgrenze und unveränderte Level stehen nicht im Vergleich.
    if (!f.immer && !changed && !ohnehin && !(f.key === "maxTotalRatePercent" && a)) return [];
    const note = !ohnehin ? null : gleich(b, c)
      ? `Gilt ab ${formatIsoDate(effectiveFrom)} auch ohne dieses Angebot.`
      : `Ohne dieses Angebot ab ${formatIsoDate(effectiveFrom)}: ${f.text(c)}`;
    return [{ key: f.key, label: f.label, from: f.text(a), to: f.text(b), difference: changed ? f.diff(a, b) : CONDITION_TEXTS.same, changed, note }];
  });
}

/** Die Konditionen einer Fassung als Zeilen { key, k, v } (ohne die einzelnen Level). */
export function termsRows(terms) {
  if (!terms) return [];
  return FELDER.filter((f) => f.immer || f.key === "minPackages" || (f.key === "maxTotalRatePercent" && terms.maxTotalRatePercent))
    .map((f) => ({ key: f.key, k: f.label, v: f.text(f.wert(terms)) }));
}

/** Alle Level einer Fassung { level, customers, packages }; ohne Level-Regeln []. */
export function levelRows(terms) {
  if (!terms || !terms.levelRules) return [];
  return STUFEN.map((i) => ({ level: i + 1, customers: kundenstufe(stufe(terms, "customerLevels", i)), packages: paketstufe(stufe(terms, "packageLevels", i)) }));
}

const istLevelRegel = (key) => key === "minPackages" || /Level\d$/.test(key);
/** Kurzfassung der geänderten Angaben: „Grundprovision, Level-Regeln“. */
export function changedLabels(offer) {
  const namen = conditionRows({ from: offer.previousTerms, to: offer.proposedTerms }).filter((z) => z.changed)
    .map((z) => (istLevelRegel(z.key) ? "Level-Regeln" : z.label));
  return [...new Set(namen)].join(", ") || "—";
}

// ── Stand eines Angebots ────────────────────────────────────────────────────
/** [Klasse, Label]; ein offenes Angebot mit verstrichenem Beginn ist nicht mehr annehmbar. */
export function offerStatusMeta(offer, { partner = false } = {}) {
  if (offer && offer.status === "offered" && offer.startPassed) return ["badge-gray", "Beginn verstrichen"];
  if (partner && offer && offer.status === "offered") return ["badge-yellow", "Ihre Entscheidung steht aus"];
  return statusMetaFrom(OFFER_STATUS, offer ? offer.status : null);
}

export const offerTitle = (offer) => `Fassung ${offer.version} ab ${formatIsoDate(offer.effectiveFrom)}`;

// ── Texte und Fehler im Partnerportal ───────────────────────────────────────
export const PARTNER_CONDITION_TEXTS = Object.freeze({
  title: "Konditionen",
  subtitle: "Ihre Provision und Angebote dazu",
  loading: "Konditionen werden geladen …",
  loadError: "Ihre Konditionen konnten nicht geladen werden.",
  none: "Für Ihr Konto sind noch keine Konditionen hinterlegt.",
  currentTitle: "Ihre aktuellen Konditionen",
  offerTitle: "Angebot mit neuen Konditionen",
  free: "Sie entscheiden frei. Solange Sie nicht zustimmen, gelten Ihre bisherigen Konditionen weiter.",
  consentRequired: "Bitte bestätigen Sie zuerst Ihre Zustimmung.",
  accept: "Angebot annehmen",
  decline: "Ablehnen",
  declineAsk: "Möchten Sie dieses Angebot ablehnen? Ihre bisherigen Konditionen gelten weiter.",
  declineConfirm: "Ja, Angebot ablehnen",
  back: "Zurück",
  startPassed: "Der vorgesehene Beginn ist verstrichen. Dieses Angebot lässt sich nicht mehr annehmen. Ihre bisherigen Konditionen gelten weiter.",
  declined: "Sie haben das Angebot abgelehnt. Ihre bisherigen Konditionen gelten weiter.",
  notSaved: "Ihre Entscheidung wurde nicht gespeichert. Bitte versuchen Sie es erneut.",
  unknown: "Es ist unklar, ob Ihre Entscheidung gespeichert wurde. Bitte laden Sie die Konditionen neu.",
  agreementNote: "Ihre Vertriebspartnervereinbarung gilt im Übrigen unverändert.",
  hintTitle: "Für Sie liegt ein Angebot mit neuen Konditionen vor.",
  hintAction: "Angebot ansehen",
});

export const consentSentence = (offer) =>
  `Ich stimme den neuen Konditionen (Fassung ${offer.version}) für Sendungen zu, die ab dem ${formatIsoDate(offer.effectiveFrom)} gebucht werden.`;
export const acceptedSentence = (offer) =>
  `Sie haben die neuen Konditionen angenommen. Sie gelten für Sendungen, die ab dem ${formatIsoDate(offer.effectiveFrom)} gebucht werden.`;
export const overviewOfferText = (hint) =>
  `Es würde für Sendungen gelten, die ab dem ${formatIsoDate(hint.effectiveFrom)} gebucht werden. Bis Sie zustimmen, ändert sich nichts.`;

const PARTNER_FEHLER = Object.freeze({
  CONDITION_OFFER_CHANGED: "Das Angebot wurde inzwischen geändert. Bitte prüfen Sie den aktuellen Stand.",
  CONDITION_OFFER_CLOSED: "Dieses Angebot ist nicht mehr offen. Bitte prüfen Sie den aktuellen Stand.",
  CONDITION_OFFER_START_PASSED: PARTNER_CONDITION_TEXTS.startPassed,
  CONDITION_OFFER_STALE: "Ihre bisherigen Konditionen haben sich seit dem Angebot geändert. Es lässt sich deshalb nicht mehr annehmen. Ihre bisherigen Konditionen gelten weiter.",
  SALES_PARTNER_NOT_ACTIVE: "Ihr Partnerkonto ist derzeit inaktiv. Ein Angebot lässt sich nur mit einem aktiven Konto annehmen.",
});
/** Fester Satz je Code; alles andere „nicht gespeichert“ (kein Servertext). */
export function partnerDecisionError(body) {
  const code = str(obj(body).code);
  return (code && Object.prototype.hasOwnProperty.call(PARTNER_FEHLER, code) && PARTNER_FEHLER[code]) || PARTNER_CONDITION_TEXTS.notSaved;
}

/** Stand eines Angebots nach einer verlorenen Antwort — aus den frisch geladenen Konditionen. */
export const offerStatusIn = (conditions, offerId) => arr(conditions?.history).find((o) => o.id === offerId)?.status || null;

/** Body beider Entscheidungen: genau die angezeigte Fassung. */
export const decisionBody = (offer, decision) => ({
  version: offer.version, termsSha256: offer.termsSha256, ...(decision === "accepted" ? { accepted: true } : {}),
});
