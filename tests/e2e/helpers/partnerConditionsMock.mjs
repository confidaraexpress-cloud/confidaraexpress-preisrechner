// Gemocktes Backend für Konditionsangebote und die Folgefassung der Vereinbarung (partnerConditions.test.mjs). EIN Zustand
// für beide Rollen: Was die Verwaltung anbietet, sieht der Partner, und seine Entscheidung steht danach in der Verwaltung. Die Prüfungen des echten Servers
// sind nur so weit nachgebildet, wie die Oberfläche auf sie reagieren muss.
export const API = "**/api.confidaraexpress.de/**";
export const ADMIN = { id: 1, email: "admin@confidaraexpress.de", company_name: "ConfidaraExpress GmbH", name: "Anna Admin", role: "admin", status: "approved", country: "DE" };
export const PARTNER = { id: 42, name: "Petra Partner", email: "petra@partner-vertrieb.de", status: "approved", role: "sales_partner", company_name: "Vertrieb Süd GmbH" };

const BONI = ["2.50", "5.00", "7.50", "10.00", "12.50"];
const stufen = (liste) => liste.map((threshold, i) => ({ level: i + 1, threshold, bonusPercent: BONI[i] }));
export const REGELN = { minPackagesForActiveCustomer: 3, customerLevels: stufen([3, 6, 10, 15, 25]), packageLevels: stufen([100, 250, 500, 1000, 2000]) };
export const HEUTE = { basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50", maxOwnRatePercent: null, maxTotalRatePercent: null,
  commissionRule: { version: 1, teamBasis: "full" }, levelRules: REGELN };
export const FRUEHESTENS = { any: "2026-12-31", levels: "2027-01-01" };

export function neueWelt(extra = {}) {
  return {
    current: structuredClone(HEUTE), offers: [], consentRequired: true, blockedCode: null, unilateralUpcoming: [], partnerStatus: "active",
    // Server vor den Konditionsangeboten: der Pfad fehlt (404) und die Übersicht trägt das Feld nicht.
    alt: false,
    // { offered, history } aus vereinbarung(); null = Server ohne Folgefassungen, die Antworten tragen die Felder nicht.
    vereinbarung: null,
    // Einmalige Störung der nächsten schreibenden Anfrage: { status, body } oder "abbruch" (gespeichert, Antwort verloren)
    // bzw. "vorher-abbruch" (nichts gespeichert).
    stoerung: null,
    aufrufe: [], fremd: [],
    ...extra,
  };
}

export function angebot(welt, { terms = {}, effectiveFrom = "2027-02-01", status = "offered", startPassed = false, ...rest } = {}) {
  const version = welt.offers.length + 1;
  const o = { id: 100 + version, version, status, effectiveFrom, previousTerms: structuredClone(welt.current), proposedTerms: { ...structuredClone(welt.current), ...terms },
    termsSha256: String(version).padStart(64, "a"), agreementVersion: "2026-10", offeredAt: "2026-12-30T09:15:00.000Z", closedAt: null, startPassed,
    reason: null, offeredBy: "Anna Admin", closeReason: null, supersedesId: null, ...rest };
  welt.offers.unshift(o);
  return o;
}

const dokument = (version) => ({ version, effectiveFrom: "2026-10-01", documentPath: `/api/legal/sales_partner_agreement/${version}` });
export const folgefassung = (version) => ({ ...dokument(version), title: "Vertriebspartnervereinbarung", effectiveFrom: "2027-02-01", effectiveTo: null,
  documentSha256: version.replace(/\D/g, "").padStart(64, "c"), declinedAt: null });
/** Angenommen ist 1.0; angeboten wird die genannte Fassung. */
export const vereinbarung = (version) => ({ offered: folgefassung(version),
  history: [{ version: "1.0", decision: "accepted", decidedAt: "2026-10-01T09:30:00.000Z", inForce: true, document: dokument("1.0") }] });

function vereinbarungsstand(welt) {
  if (!welt.vereinbarung) return { acceptedVersion: "2026-10", acceptedAt: "2026-10-01T09:30:00Z", document: null };
  const { history, offered } = welt.vereinbarung;
  const gilt = history.find((h) => h.inForce);
  return { preliveTest: false, acceptedVersion: gilt.version, acceptedAt: gilt.decidedAt, document: gilt.document, history, offered };
}
function entscheideFassung(welt, body, decision) {
  const v = welt.vereinbarung;
  if (!v.offered) return [404, { error: "roher Text", code: "SALES_PARTNER_AGREEMENT_UNAVAILABLE" }];
  if (body.version !== v.offered.version || body.documentSha256 !== v.offered.documentSha256) return [409, { error: "roher Text", code: "AGREEMENT_CHANGED" }];
  const decidedAt = "2027-02-02T08:00:00.000Z";
  if (decision === "accepted") v.history.forEach((h) => { h.inForce = false; });
  v.history.push({ version: body.version, decision, decidedAt, inForce: decision === "accepted", document: dokument(body.version) });
  v.offered = decision === "accepted" ? null : { ...v.offered, declinedAt: decidedAt };
  return [200, { ok: true, alreadyDecided: false, version: body.version, decision, decidedAt }];
}

const offen = (welt) => welt.offers.find((o) => o.status === "offered") || null;
const sicht = (o, admin) => {
  const { reason, offeredBy, closeReason, supersedesId, ...rest } = o;
  return { ...rest, changes: [], acceptable: o.status === "offered" && !o.startPassed, ...(admin ? { reason, offeredBy, closeReason, supersedesId } : {}) };
};
const stand = (welt, admin) => ({
  current: welt.current, currentVersion: null, upcoming: welt.offers.filter((o) => o.status === "accepted").map((o) => sicht(o, admin)),
  openOffer: offen(welt) ? sicht(offen(welt), admin) : null, history: welt.offers.map((o) => sicht(o, admin)),
});
const schliesse = (o, status) => { o.status = status; o.closedAt = "2026-12-30T10:20:00.000Z"; };
const zahl = (v) => (v === null || v === undefined ? null : Number(v).toFixed(2));

async function schreibe(route, welt, aktion) {
  const s = welt.stoerung;
  welt.stoerung = null;
  if (s && typeof s === "object") { s.dabei?.(); return route.fulfill({ status: s.status, contentType: "application/json", body: JSON.stringify(s.body) }); }
  if (s === "vorher-abbruch") return route.abort("connectionreset");
  const [status, body] = aktion();
  if (s === "abbruch") return route.abort("connectionreset");
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
}

const partnerdetail = (welt) => ({
  partner: { id: 6, name: "Petra Partner", email: PARTNER.email, companyName: "Vertrieb Süd GmbH", phone: null, status: welt.partnerStatus,
    loginStatus: "approved", referralCode: "ABCD2345", sponsor: null, sponsorCodeUsed: null, agreementVersion: vereinbarungsstand(welt).acceptedVersion,
    agreementAcceptedAt: vereinbarungsstand(welt).acceptedAt, createdAt: "2026-10-01T09:30:00Z", approvedAt: "2026-10-06T10:00:00Z", contractEndedOn: null, deactivationReason: null },
  rates: { current: { id: 1, validFrom: "2026-10-06", basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50", reason: null, createdAt: "2026-10-06T10:00:00Z" },
    history: [{ id: 1, validFrom: "2026-10-06", basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50", reason: null, createdAt: "2026-10-06T10:00:00Z" }] },
  statusHistory: [{ status: "active", effectiveDate: "2026-10-06", reason: null, createdAt: "2026-10-06T10:00:00Z" }],
  levelRules: { mode: "global", current: null, history: [] }, team: { level1: [], level2: [] }, customers: [], assessments: [],
  agreementHistory: welt.vereinbarung?.history,
});

/** Antwort auf GET …/condition-offers der Verwaltung. */
export const adminAngebote = (welt) => ({ consentRequired: welt.consentRequired, blockedCode: welt.blockedCode, ...stand(welt, true), unilateralUpcoming: welt.unilateralUpcoming,
  affected: { customers: 14, teamLevel1: 3, teamLevel2: 1 }, earliestStart: FRUEHESTENS,
  commissionRules: [{ version: 1, validFrom: "2026-01-01", teamBasis: "full" }, { version: 2, validFrom: "2027-01-01", teamBasis: "after_own" }] });

export async function alsAdmin(page, welt) {
  await page.route(API, async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/kundenbereich")) return json({ user: ADMIN });
    if (p.endsWith("/admin/sales-partner-prelive/status")) return json({ enabled: false, counts: null });
    if (p.endsWith("/admin/sales-partners/6") && req.method() === "GET") return json(partnerdetail(welt));
    if (p.includes("/admin/sales-partners/6/condition-offers")) {
      const body = req.method() === "POST" ? req.postDataJSON() : null;
      welt.aufrufe.push([`${req.method()} ${p.split("/6/")[1]}`, body]);
      if (welt.alt) return json({ error: "Nicht gefunden" }, 404);
      if (req.method() === "GET") return json(adminAngebote(welt));
      const version = welt.offers.length + 1;
      const terms = body.terms ? { ...body.terms, maxOwnRatePercent: zahl(body.terms.maxOwnRatePercent), maxTotalRatePercent: null,
        commissionRule: body.terms.commissionRuleVersion === 2 ? { version: 2, teamBasis: "after_own" } : welt.current.commissionRule } : null;
      if (terms) delete terms.commissionRuleVersion;
      if (p.endsWith("/preview")) {
        return schreibe(route, welt, () => [200, { version, effectiveFrom: body.effectiveFrom, currentTerms: welt.current, previousTerms: welt.current, proposedTerms: terms,
          changes: [], termsSha256: String(version).padStart(64, "a"), affected: { customers: 14, teamLevel1: 3, teamLevel2: 1 } }]);
      }
      if (p.endsWith("/withdraw")) {
        return schreibe(route, welt, () => { schliesse(offen(welt), "withdrawn"); return [200, { ok: true, alreadyDecided: false }]; });
      }
      return schreibe(route, welt, () => {
        if (offen(welt)) schliesse(offen(welt), "superseded");
        const o = angebot(welt, { terms, effectiveFrom: body.effectiveFrom, reason: body.reason || null });
        return [200, { ok: true, alreadyOffered: false, offer: sicht(o, true) }];
      });
    }
    if (p.endsWith("/admin/sales-partner-caps")) return json({ current: null, history: [] });
    if (p.endsWith("/6/review")) return json({ error: "Nicht gefunden" }, 404);
    if (p.endsWith("/6/billing-details")) return json({ status: "incomplete", billingDetails: null, missingFields: [], accountEmail: PARTNER.email });
    if (p.endsWith("/6/credit-notes")) return json({ creditNotes: [] });
    if (p.endsWith("/6/commissions")) return json({ month: "2026-12", totals: { accruedCents: 0, payableCents: 0 }, entries: [] });
    welt.fremd.push(`${req.method()} ${p}`);
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-admin-token"));
}

export async function alsPartner(page, welt) {
  await page.route(API, async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/kundenbereich")) return json({ message: "OK", user: PARTNER, pendingEmailChange: null, companyLogo: null, billingCapabilities: null, salesPartner: { status: "active" } });
    if (p.endsWith("/me/overview")) {
      const o = offen(welt);
      return json({
        partner: { name: "Petra Partner", status: "active", activeSince: "2026-10-06" },
        links: { code: "ABCD2345", customer: "https://confidaraexpress.de/register?ref=ABCD2345", partner: "https://confidaraexpress.de/partner-registrieren?ref=ABCD2345" },
        rates: { basePercent: "10.00", level1Percent: "5.00", level2Percent: "2.50" },
        levels: { month: "2026-12", measuredMonth: "2026-11", activeCustomers: 4, shippedPackages: 120, customerLevel: 1, customerBonusPercent: "2.50", packageLevel: 1,
          packageBonusPercent: "2.50", nextCustomerThreshold: 6, nextPackageThreshold: 250, ownRatePercent: "15.00", capApplied: false },
        currentMonth: { month: "2026-12", commissionCents: 48250, payableCents: 12000, shipments: 31, packages: 44 },
        balance: { waitingPaymentCents: 36250, readyCents: 12000, settledCents: 0, paidOutCents: 90500, openCents: 12000 },
        customers: { assigned: 14 },
        ...(welt.alt ? {} : { conditionOffer: o && !o.startPassed ? { id: o.id, version: o.version, effectiveFrom: o.effectiveFrom } : null }),
        ...(welt.vereinbarung ? { agreementOffer: welt.vereinbarung.offered && !welt.vereinbarung.offered.declinedAt ? { version: welt.vereinbarung.offered.version } : null } : {}),
      });
    }
    if (p.endsWith("/me/conditions")) {
      welt.aufrufe.push(["GET me/conditions", null]);
      return welt.alt ? json({ error: "Nicht gefunden" }, 404) : json(stand(welt, false));
    }
    const wahl = p.match(/\/me\/condition-offers\/(\d+)\/(accept|decline)$/);
    if (wahl && req.method() === "POST") {
      welt.aufrufe.push([`POST ${wahl[1]}/${wahl[2]}`, req.postDataJSON()]);
      return schreibe(route, welt, () => {
        const o = welt.offers.find((x) => x.id === Number(wahl[1]));
        schliesse(o, wahl[2] === "accept" ? "accepted" : "declined");
        return [200, { ok: true, alreadyDecided: false, offer: sicht(o, false) }];
      });
    }
    if (p.endsWith("/me/team")) return json({ level1: [], level2: [] });
    if (p.endsWith("/me/credit-notes")) return json({ creditNotes: [], openBalanceCents: 0 });
    if (p.endsWith("/me/billing-details")) return json({ status: "confirmed", billingDetails: null, missingFields: [], accountEmail: PARTNER.email });
    if (p.endsWith("/me/agreement")) return json(vereinbarungsstand(welt));
    const fassung = p.match(/\/me\/agreement\/(accept|decline)$/);
    if (fassung && req.method() === "POST") {
      const body = req.postDataJSON();
      welt.aufrufe.push([`POST agreement/${fassung[1]}`, body]);
      return schreibe(route, welt, () => entscheideFassung(welt, body, fassung[1] === "accept" ? "accepted" : "declined"));
    }
    if (p.endsWith("/sales-partner/public-config")) return json({ registrationEnabled: true, registrationMode: "production", referralsEnabled: true, referralRetentionDays: 30, agreementVersion: "2026-10" });
    welt.fremd.push(`${req.method()} ${p}`);
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-partner-token"));
}
