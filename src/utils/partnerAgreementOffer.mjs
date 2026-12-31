// ── Folgefassung der Vertriebspartnervereinbarung: Angebot, Entscheidung, Verlauf ──
//
// GET /api/sales-partner/me/agreement nennt neben der geltenden Fassung (salesPartnerAgreement.mjs):
//   • offered: { version, effectiveFrom, effectiveTo|null, documentPath, documentSha256, declinedAt|null } | null
//   • history: [{ version, decision: accepted|declined, decidedAt, inForce, document|null }], älteste zuerst
// Ein Server ohne diesen Weg liefert beide Felder nicht; dann gibt es weder Angebot noch Verlauf.
//
// Lesen ist keine Zustimmung. Gesendet wird genau die angezeigte Fassung (Version und Prüfsumme), und als Erfolg gilt nur
// der Beleg des Servers: Es geht um eine Willenserklärung.

import { PARTNER_CONDITION_TEXTS } from "./partnerConditionsView.mjs";
import { ZUSTIMMUNG_TEXT } from "./partnerVereinbarung.mjs";
import { agreementDocumentPath, agreementVersionLabel, formatDateTime, normalizeAgreement, normalizePartnerAgreement } from "./salesPartnerAgreement.mjs";

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const str = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
const SHA256 = /^[0-9a-f]{64}$/i;

const { consentRequired, decline, back, notSaved } = PARTNER_CONDITION_TEXTS;
export const AGREEMENT_OFFER_TEXTS = Object.freeze({
  title: "Neue Fassung der Vertriebspartnervereinbarung",
  currentTitle: "Ihre geltende Fassung",
  historyTitle: "Verlauf",
  inForce: "Gilt derzeit",
  consentRequired,
  accept: "Zustimmen",
  decline,
  declineConfirm: "Ja, Fassung ablehnen",
  back,
  notSaved,
  unknown: "Es ist unklar, ob Ihre Entscheidung gespeichert wurde. Bitte laden Sie die Seite neu.",
  hintAction: "Fassung ansehen",
});
const T = AGREEMENT_OFFER_TEXTS;

// ── Normalisierung ──────────────────────────────────────────────────────────
/** Der Verlauf in der Reihenfolge des Servers; ohne Version oder bekannte Entscheidung kein Eintrag. */
export function normalizeAgreementHistory(raw) {
  return (Array.isArray(raw) ? raw : []).map(obj)
    .filter((h) => str(h.version) && (h.decision === "accepted" || h.decision === "declined"))
    .map((h) => ({
      version: str(h.version), decision: h.decision, decidedAt: str(h.decidedAt), inForce: h.inForce === true,
      documentPath: agreementDocumentPath(obj(h.document).documentPath),
    }));
}

// Ohne Prüfsumme oder lesbares Dokument gibt es nichts, dem jemand zustimmen könnte.
function normalizeOffered(raw) {
  const fassung = normalizeAgreement(raw);
  const documentSha256 = str(obj(raw).documentSha256);
  if (!fassung || !fassung.documentPath || !SHA256.test(documentSha256 || "")) return null;
  return { ...fassung, documentSha256, declinedAt: str(raw.declinedAt) };
}

/** GET /api/sales-partner/me/agreement mit Angebot und Verlauf. */
export function normalizeAgreementState(raw) {
  const d = obj(raw);
  return { ...normalizePartnerAgreement(raw), offered: normalizeOffered(d.offered), history: normalizeAgreementHistory(d.history) };
}

// ── Anzeige ─────────────────────────────────────────────────────────────────
// „Gilt weiter“ steht nur da, wenn es eine angenommene Fassung gibt.
const giltWeiter = (version) => (version ? `Ihre bisherige Fassung ${version} gilt weiter.` : null);
const saetze = (...teile) => teile.filter(Boolean).join(" ");
const am = (zeitpunkt) => { const t = formatDateTime(zeitpunkt); return t === "—" ? "" : ` am ${t}`; };

export const agreementOfferMeta = (offered) =>
  (offered.declinedAt ? ["badge-red", "Abgelehnt"] : ["badge-yellow", "Ihre Entscheidung steht aus"]);

export function agreementOfferText(offered, acceptedVersion) {
  if (!offered.declinedAt) {
    return saetze("Sie entscheiden frei.", acceptedVersion && `Solange Sie nicht zustimmen, gilt Ihre bisherige Fassung ${acceptedVersion} weiter.`);
  }
  return saetze(`Sie haben diese Fassung${am(offered.declinedAt)} abgelehnt.`, giltWeiter(acceptedVersion), "Sie können der neuen Fassung weiterhin zustimmen.");
}

export const declineQuestion = (acceptedVersion) => saetze("Möchten Sie diese Fassung ablehnen?", giltWeiter(acceptedVersion));

/** Eine Zeile des Verlaufs: „Fassung 1.0: angenommen am 04.01.2027, 10:30“. */
export const historyText = (h) =>
  `${agreementVersionLabel(h.version)}: ${h.decision === "accepted" ? "angenommen" : "abgelehnt"}${am(h.decidedAt)}`;

export const overviewAgreementText = (hint) =>
  `${agreementVersionLabel(hint.version)}. Bitte lesen Sie das Dokument und entscheiden Sie, ob Sie zustimmen.`;

// ── Entscheidung ────────────────────────────────────────────────────────────
/** Body beider Entscheidungen: genau die angezeigte Fassung. */
export const agreementDecisionBody = (offered, decision) => ({
  version: offered.version, documentSha256: offered.documentSha256, ...(decision === "accepted" ? { accepted: true } : {}),
});

const FEHLER = Object.freeze({
  AGREEMENT_CONFIRMATION_REQUIRED: consentRequired,
  AGREEMENT_CHANGED: "Inzwischen liegt eine andere Fassung vor. Bitte lesen Sie sie und entscheiden Sie neu.",
  SALES_PARTNER_AGREEMENT_UNAVAILABLE: "Diese Fassung steht nicht mehr zur Entscheidung.",
  AGREEMENT_ALREADY_ACCEPTED: "Sie haben dieser Fassung bereits zugestimmt. Ablehnen ist nicht mehr möglich.",
  SALES_PARTNER_NOT_ACTIVE: "Ihr Partnerkonto ist inaktiv. Entscheiden können Sie nur mit einem aktiven Konto.",
});

/** Antwort → { kind: "saved", already } | { kind: "unclear" } | { kind: "error", text }. Unklar ist auch ein Erfolg ohne
 *  Beleg für genau diese Entscheidung; dann sagt der neu geladene Stand, was gespeichert ist. */
export function agreementDecisionOutcome(status, body, offered, decision) {
  const d = obj(body);
  if (status === 200 && d.ok === true && d.version === offered.version && d.decision === decision) {
    return { kind: "saved", already: d.alreadyDecided === true };
  }
  if (status < 400 || status >= 500) return { kind: "unclear" };
  if (status === 429) return { kind: "error", text: ZUSTIMMUNG_TEXT.zuViele };
  const code = str(d.code);
  return { kind: "error", text: (code && Object.hasOwn(FEHLER, code) && FEHLER[code]) || notSaved };
}

/** Die letzte Entscheidung zu einer Fassung aus dem frisch geladenen Stand; ohne Entscheidung null. */
export const agreementDecisionIn = (state, version) =>
  (state ? state.history : []).filter((h) => h.version === version).at(-1)?.decision ?? null;

export function agreementSavedText(version, decision, already) {
  if (decision === "accepted") {
    return already ? `Der Fassung ${version} hatten Sie bereits zugestimmt.` : `Sie haben der Vertriebspartnervereinbarung in der Fassung ${version} zugestimmt.`;
  }
  return already ? `Die Fassung ${version} hatten Sie bereits abgelehnt.` : `Sie haben die Fassung ${version} abgelehnt.`;
}
