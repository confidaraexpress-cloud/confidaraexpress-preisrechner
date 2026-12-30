// ── Admin: Konditionsangebot an einen Vertriebspartner ───────────────────────
//
// Für einen freigegebenen Partner gelten neue Konditionen nur mit seiner Zustimmung. Diese Datei trägt Texte,
// Vorbelegung und Kurzfassungen der Angebotskarte; den Request-Body baut buildConditionOfferDraft/-Body
// (adminSalesPartnerView.mjs), Vergleich und Zeilen kommen aus partnerConditionsView.mjs (dieselben wie im Portal).
//
// Framework-frei (.mjs), damit `node --test` es ohne DOM prüfen kann.

import { formatTimestamp, isIsoDate, levelRulesFormFrom, percentInputValue } from "./adminSalesPartnerView.mjs";
import { BASIS_TEXTS } from "./salesPartnerView.mjs";

const arr = (v) => (Array.isArray(v) ? v : []);
export const OFFER_CARD_ID = "adm-sp-offer-card";

export const CONDITION_OFFER_TEXTS = Object.freeze({
  title: "Konditionsangebot",
  overviewLabel: "Konditionsangebot",
  loadFailed: "Die Konditionsangebote konnten nicht geladen werden.",
  intro: "Neue Konditionen für einen freigegebenen Partner gelten erst, wenn er sie im Partnerportal annimmt. Ohne Annahme bleiben die bisherigen Konditionen.",
  noMail: "Der Partner sieht das Angebot im Portal. Es geht keine E-Mail hinaus.",
  none: "Kein offenes Angebot",
  create: "Angebot erstellen",
  replace: "Neue Fassung erstellen",
  withdraw: "Angebot zurückziehen",
  preview: "Vorschau prüfen",
  affected: "Betroffen sind künftige Buchungen dieser Kunden und Teampartner (heutiger Stand):",
  edit: "Eingaben ändern",
  submit: "Angebot verbindlich erstellen",
  confirmBox: "Ich bestätige dieses Angebot verbindlich für ConfidaraExpress.",
  confirmRequired: "Bitte bestätigen Sie das Angebot ausdrücklich.",
  created: "Das Angebot wurde erstellt. Der Partner kann es jetzt im Portal annehmen oder ablehnen.",
  withdrawn: "Das Angebot wurde zurückgezogen. Die bisherigen Konditionen gelten weiter.",
  notCreated: "Das Angebot wurde nicht erstellt. Bitte versuchen Sie es erneut.",
  notWithdrawn: "Das Angebot wurde nicht zurückgezogen. Bitte prüfen Sie den aktuellen Stand.",
  previewFailed: "Die Vorschau konnte nicht erstellt werden. Bitte versuchen Sie es erneut.",
  startPassed: "Der Beginn ist verstrichen, ohne dass der Partner angenommen hat. Die bisherigen Konditionen gelten weiter. Für eine Änderung ist eine neue Fassung nötig.",
  unilateral: "Vor der Zustimmungspflicht hinterlegt und unverändert vorgemerkt. Bitte klären, ob diese Fassungen mit dem Partner vereinbart sind:",
  totalCap: "Der Höchstsatz aller Ebenen betrifft auch andere Partner. Er bleibt unverändert und ist nicht Teil des Angebots.",
  levelsTitle: "Level-Regeln anpassen",
  currentTitle: "Heutige Konditionen dieses Partners",
  // Hinweis in den Karten Sätze, Level-Regeln und Obergrenze, solange eine Zustimmung nötig ist.
  pointer: "Für diesen Partner sind Änderungen nur über ein Konditionsangebot möglich, das er annimmt.",
  pointerAction: "Zum Konditionsangebot",
});

const SPERRE = Object.freeze({
  SALES_PARTNER_NOT_ACTIVE: "Ein Angebot ist nur für aktive Partner möglich.",
  SALES_PARTNER_AGREEMENT_MISSING: "Für diesen Partner liegt keine angenommene Vertriebspartnervereinbarung vor. Ein Angebot ist erst danach möglich.",
  CONDITION_BASIS_MISSING: "Für diesen Partner sind keine vollständigen Konditionen hinterlegt. Ein Angebot ist erst danach möglich.",
});
export const blockedText = (code) => (code ? (Object.prototype.hasOwnProperty.call(SPERRE, code) && SPERRE[code]) || "Ein Angebot ist derzeit nicht möglich." : null);

/** Darf die Verwaltung Sätze, Regeln und Obergrenze eines freigegebenen Partners direkt fortschreiben?
 *  true: ja (Testkonto oder ein Server ohne Angebotsweg) · false: nur mit Angebot · null: noch unbekannt. */
export function directChangesAllowed(state) {
  if (state && state.absent === true) return true;
  return state && state.data ? state.data.consentRequired !== true : null;
}

/** Kurzfassung der Karte und des Überblicks. */
export function conditionOfferSummary(data) {
  const o = data && data.openOffer;
  if (o) return o.startPassed ? `Fassung ${o.version}: Beginn verstrichen` : `Fassung ${o.version} wartet auf Antwort`;
  const k = data && data.upcoming[0];
  return k ? `Fassung ${k.version} gilt ab ${formatTimestamp(k.effectiveFrom)}` : CONDITION_OFFER_TEXTS.none;
}

/** Braucht die Karte Aufmerksamkeit? Verstrichener Beginn oder ohne Angebot vorgemerkte Fassungen. */
export const offerAttention = (data) => !!data && ((data.openOffer !== null && data.openOffer.startPassed) || data.unilateralUpcoming.length > 0);

const ART = Object.freeze({ rates: "Provisionssätze", levelRules: "Level-Regeln", cap: "Obergrenze" });
export const unilateralText = (u) =>
  `${ART[u.kind] || "Konditionen"} ab ${formatTimestamp(u.validFrom)}${u.scope === "global" ? " (allgemeine Fassung)" : ""}`;

/** Vorbelegung: bei einem offenen Angebot dessen Vorschlag, sonst die heutigen Konditionen. Der Beginn wird nur aus
 *  einem noch möglichen Vorschlag übernommen, die Berechnung der Teamprovision bleibt „unverändert“. */
export function conditionFormFrom(data, startDefaults = null) {
  const offen = data?.openOffer || null;
  const t = offen ? offen.proposedTerms : data?.current;
  const frueh = data?.earliestStart?.any;
  return {
    effectiveFrom: offen && isIsoDate(frueh) && offen.effectiveFrom >= frueh ? offen.effectiveFrom : "",
    basePercent: percentInputValue(t?.basePercent),
    level1Percent: percentInputValue(t?.level1Percent),
    level2Percent: percentInputValue(t?.level2Percent),
    maxOwnRatePercent: percentInputValue(t?.maxOwnRatePercent),
    commissionRuleVersion: "",
    levels: levelRulesFormFrom(t?.levelRules || startDefaults?.rules || null),
    reason: "",
  };
}

const TEAMBASIS = Object.freeze({ full: "Volle Basis", after_own: BASIS_TEXTS.afterOwn });
/** Wahl der Teamberechnung: nur, wenn am gewählten Beginn allgemein eine andere Fassung gilt als heute für den Partner. */
export function commissionRuleOption(data, effectiveFrom) {
  if (!data?.current || !isIsoDate(effectiveFrom)) return null;
  const regel = arr(data.commissionRules).filter((r) => !r.validFrom || r.validFrom <= effectiveFrom)
    .sort((a, b) => (a.validFrom || "").localeCompare(b.validFrom || "")).pop();
  if (!regel || regel.version === data.current.commissionRule.version || !TEAMBASIS[regel.teamBasis]) return null;
  return { value: String(regel.version), label: TEAMBASIS[regel.teamBasis] };
}

export function startHint(earliest) {
  if (!isIsoDate(earliest?.any)) return "Der Beginn liegt immer nach dem heutigen Tag.";
  const level = isIsoDate(earliest.levels) ? `, bei geänderten Level-Regeln an einem Monatsersten, frühestens am ${formatTimestamp(earliest.levels)}` : "";
  return `Frühestens am ${formatTimestamp(earliest.any)}${level}.`;
}

/** Feldfehler des Servers an das Feld des Formulars; `levelRules` öffnet die Level-Regeln. */
const FELDER = new Set(["effectiveFrom", "basePercent", "level1Percent", "level2Percent", "maxOwnRatePercent", "commissionRuleVersion", "levelRules"]);
export function serverFieldError(body, text) {
  const feld = body && typeof body === "object" ? body.field : null;
  return typeof feld === "string" && FELDER.has(feld) ? { [feld]: text } : null;
}

export const levelErrorKeys = (errors) => Object.keys(errors || {}).filter((k) => errors[k] && /^(levelRules|minPackages|customerLevels|packageLevels)/.test(k));
