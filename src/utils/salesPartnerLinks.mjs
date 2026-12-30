// ── Empfehlungslinks der Partner-Startseite (UX-Paket 3) ─────────────────────
//
// Ein Link gilt nur als einsatzbereit, wenn er tatsächlich wirkt. Der Server
// ordnet einen Kunden nur über einen AKTIVEN, echten Partner zu und nur bei
// eingeschalteter Kundenzuordnung (`referralsEnabled` der öffentlichen
// Konfiguration); einen Bewerber nur bei geöffneter Partnerregistrierung im
// passenden Bereich (echt → produktiv oder Bewerbung, Testkonto → Testweg). Ist
// die Konfiguration nicht bekannt, gibt es keinen Link: solange sie lädt, steht
// dort „wird geprüft", nach einem Fehler ein Hinweis mit „Erneut versuchen". Der
// technische Empfehlungscode erscheint auf der Startseite nicht
// (Betreiberentscheidung). Der Adminbereich zeigt dieselben Zustände.
//
// Eigenes Modul: es liest die öffentliche Konfiguration (salesPartnerPublicConfig
// → salesPartnerAgreement → salesPartnerView); in salesPartnerView selbst wäre
// das ein Importkreis.
//
// Framework-frei (.mjs), damit `node --test` es ohne DOM prüfen kann.

import { normalizeOverview } from "./salesPartnerView.mjs";
import { partnerRegistrationMode } from "./salesPartnerPublicConfig.mjs";

export const LINK_TEXTS = Object.freeze({
  title: "Kunden und Partner werben",
  customerTitle: "Kunden werben",
  customerButton: "Kundenlink kopieren",
  customerShare: "Kundenlink teilen",
  customerHint: "Neue Geschäftskunden, die sich über diesen Link registrieren, werden Ihnen zugeordnet.",
  partnerTitle: "Partner werben",
  partnerButton: "Partnerlink kopieren",
  partnerShare: "Partnerlink teilen",
  partnerHint: "Wer sich über diesen Link als Vertriebspartner bewirbt, gehört nach der Freigabe zu Ihrem Team.",
  checking: "Der Link wird geprüft …",
  checkFailed: "Ob die Empfehlungslinks derzeit gelten, ließ sich nicht prüfen. Bitte versuchen Sie es erneut, bevor Sie einen Link teilen.",
  retry: "Erneut versuchen",
  inactive: "Ihre Empfehlungslinks gelten nur bei aktivem Partnerkonto.",
  unavailable: "Dieser Link ist derzeit nicht verfügbar.",
  referralsOff: "Die Zuordnung neuer Kunden über Empfehlungslinks ist derzeit nicht aktiv.",
  registrationClosed: "Die Registrierung für neue Vertriebspartner ist derzeit nicht geöffnet.",
  preliveCustomer: "Testkonto: Über den Kundenlink werden keine Kunden zugeordnet.",
  prelivePartner: "Testkonto: Der Partnerlink wirkt nur im Testweg der Registrierung, und der ist derzeit nicht geöffnet.",
  firstVisit: "So starten Sie: Teilen Sie Ihren Kundenlink mit Geschäftskunden.",
});

/**
 * Zustand beider Links. `publicConfig` ist das Ergebnis von
 * loadSalesPartnerPublicConfig() ({ ok, config }) oder null, solange es lädt.
 * Ergebnis: { notice } für ein inaktives Konto bzw. { notice, retry: true } nach
 * einem gescheiterten Abruf, sonst { customer, partner } mit je
 * { ready, url, hint } bzw. { ready: false, notice }. Einen Link gibt es nur,
 * wenn die geladene Konfiguration ihn trägt.
 */
export function partnerLinkStates(overview, publicConfig) {
  const o = overview || normalizeOverview(null);
  if (o.partner.status !== "active") return { notice: LINK_TEXTS.inactive, customer: null, partner: null };
  if (!publicConfig) {
    const laedt = { ready: false, pending: true, notice: LINK_TEXTS.checking };
    return { notice: null, customer: laedt, partner: laedt };
  }
  if (publicConfig.ok !== true || !publicConfig.config) return { notice: LINK_TEXTS.checkFailed, retry: true, customer: null, partner: null };
  const cfg = publicConfig.config;
  const test = o.preliveTest === true;

  let customer;
  if (!o.links.customer) customer = { ready: false, notice: LINK_TEXTS.unavailable };
  else if (test) customer = { ready: false, notice: LINK_TEXTS.preliveCustomer };
  else if (cfg.referralsEnabled !== true) customer = { ready: false, notice: LINK_TEXTS.referralsOff };
  else customer = { ready: true, url: o.links.customer, hint: LINK_TEXTS.customerHint };

  // Ein Bewerber kommt nur über einen Sponsor desselben Bereichs ins Team: ein
  // echter Partner im produktiven Weg und in der Bewerbung (der Server merkt den
  // Sponsor in beiden vor), ein Testkonto im Testweg.
  const weg = partnerRegistrationMode(cfg);
  const wirkt = test ? weg === "prelive_test" : weg === "production" || weg === "application";
  let partner;
  if (!o.links.partner) partner = { ready: false, notice: LINK_TEXTS.unavailable };
  else if (!wirkt) partner = { ready: false, notice: test ? LINK_TEXTS.prelivePartner : LINK_TEXTS.registrationClosed };
  else partner = { ready: true, url: o.links.partner, hint: LINK_TEXTS.partnerHint };

  return { notice: null, customer, partner };
}
