// E2E: Partnerportal und Rollenweiche.
//
// Echter Dev-Server, echtes Chromium, GEMOCKTES Backend (page.route). Der
// Kernvertrag: ein Vertriebspartner ruft keinen Kundenendpunkt (/kunde/*) auf —
// der Server antwortete dort mit 403, und das zentrale apiFetch meldete ab.
// Freigegeben sind laut Backendvertrag nur die Kontoendpunkte: PATCH
// /kunde/password und die E-Mail-Änderung. Abgefangen werden genau die Pfade,
// die der Client tatsächlich aufruft (/kunde/password, /api/kunde/email-change …);
// jeder andere Request auf /kunde/* wird mitgezählt und muss 0 bleiben.
//   1. Login als Partner → /partner, Kennzahlen sichtbar.
//   2. Partner öffnet /dashboard, /booking, /calculator, / und eine unbekannte
//      Adresse → jeweils /partner, ohne Abmeldung.
//   3. Bereiche: Kunden, Provisionen (Monatswechsel sendet den Monat), Team.
//   4. „Mein Team“ ist immer da (UX-Paket 1): ohne Einträge mit Leerzustand,
//      bei einem Ladefehler mit Fehlermeldung — nie unbemerkt verschwunden.
//   5. Ein Kunde auf /partner landet im Kundenbereich.
//   7. Konto: Passwortänderung (PATCH /kunde/password); ein 401 mit falschem
//      Passwort meldet nicht ab; kein anderer /kunde/*-Aufruf.
//   8. Pre-Live-Testkonto: dauerhafter Hinweis über allen Bereichen.
//   9. Login eines Testkontos bei abgeschaltetem Testmodus (403
//      ACCOUNT_PRELIVE_TEST_INACTIVE): der Text des Servers, kein Portal.
//  10. Link kopieren (UX-Paket 1): „Kopiert“ erst nach echtem Kopieren; scheitert
//      das Kopieren, steht eine verständliche Meldung da und der Link ist markiert.
//  11. Startseite (UX-Paket 3): Empfehlungslinks nur einsatzbereit, wenn sie wirken
//      (Kundenzuordnung aus, Registrierung geschlossen, Testkonto, inaktives Konto).
//  12. Startseite (UX-Paket 3): erster Besuch — die Links stehen vorn; ohne
//      Monatsbewertung Striche statt Nullen.
//  13. Startseite (UX-Paket 3): 390 px — alle sechs Bereiche ohne seitliches
//      Scrollen, Kundenlink früh erreichbar und in voller Breite.
//  14. Direktlinks (UX-Paket 6): Bereich als ?page=… in der Adresse, Neuladen
//      behält ihn, ein Wechsel legt keinen Verlaufseintrag an, Unbekanntes ergibt
//      die Übersicht.
//  15. Login-Rücksprung (UX-Paket 6): ein Gast auf /partner?page=team landet nach
//      dem Login im Team; ein Kundenziel bringt einen Partner ins Portal.
//  16. Konto (UX-Paket 6): Abrechnungsdaten zuerst, dann Vereinbarung,
//      Kontodaten, Sicherheit.
//  17. Team ohne Platzgrenze (2026-10-13): 1.000 Partner auf Ebene 2 bei 390 px —
//      alle als Karten, kein seitliches Scrollen, keine Platztexte.
//  19. Älterer Server ohne Stufen: die bisherige Anzeige bleibt, ohne Fehler.
//  20. Filter: in der Adresse, einzeln entfernbar, nie auf die Monatssumme.
//  21. Bewegung anhalten: im Fuß der Leiste, am Telefon im Konto.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5481, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const PARTNER = { id: 42, name: "Petra Partner", email: "petra@partner-vertrieb.de", status: "approved",
  role: "sales_partner", company_name: "Vertrieb Süd GmbH" };
const KUNDE = { id: 7, name: "Max Mustermann", email: "einkauf@muster-logistik.de", status: "approved",
  role: "customer", company_name: "Muster Logistik GmbH", country: "DE" };

const OVERVIEW = {
  partner: { name: "Petra Partner", status: "active", activeSince: "2026-03-01" },
  links: { code: "ABCD2345", customer: "https://confidaraexpress.de/register?ref=ABCD2345",
    partner: "https://confidaraexpress.de/partner-registrieren?ref=ABCD2345" },
  // Stimmig zur Zusammensetzung (UX-Paket 3): 15 + 5 + 7,5 = 27,5 ohne Obergrenze
  // (vorher 20 % Grundprovision bei 27,5 % ohne Obergrenze — ein Widerspruch im Testfall).
  rates: { basePercent: "15.00", level1Percent: "5.00", level2Percent: "2.50" },
  levels: { month: "2026-10", measuredMonth: "2026-09", activeCustomers: 12, shippedPackages: 1530,
    customerLevel: 2, customerBonusPercent: "5.00", packageLevel: 3, packageBonusPercent: "7.50",
    nextCustomerThreshold: 15, nextPackageThreshold: 2000,
    ownRatePercent: "27.50", capApplied: false },
  currentMonth: { month: "2026-10", commissionCents: 123456, payableCents: 45600, shipments: 80, packages: 95 },
  // Alle Monate, überschneidungsfrei: 778,56 + 300 + 156 + 4.120 = 5.354,56 €; noch auszuzahlen 300 + 156 = 456 €.
  balance: { waitingPaymentCents: 77856, readyCents: 30000, settledCents: 15600, paidOutCents: 412000, openCents: 45600 },
  customers: { assigned: 14 },
};
// Server vor den Geldstufen: dieselbe Übersicht ohne `balance` und ohne die Schwellen der nächsten Stufe.
const OVERVIEW_ALT = (() => {
  const { balance, ...rest } = OVERVIEW;
  const { nextCustomerThreshold, nextPackageThreshold, ...levels } = OVERVIEW.levels;
  return { ...rest, levels };
})();
// Öffentliche Konfiguration des Programms (wie salesPartnerRegistration.test.mjs):
// Registrierung produktiv offen, Kundenzuordnung eingeschaltet.
const CONFIG_OFFEN = {
  registrationEnabled: true, registrationMode: "production", referralsEnabled: true, referralRetentionDays: 30,
  agreementVersion: "2026-10",
  agreement: { version: "2026-10", effectiveFrom: "2026-10-01", effectiveTo: null,
    documentPath: "/api/legal/sales_partner_agreement/2026-10" },
};
const CUSTOMERS = { customers: [
  { ref: "K-1", companyName: "Acme GmbH", assignedSince: "2026-05-02", accountStatus: "active",
    currentMonth: { shipments: 3, packages: 4 }, previousMonth: { shipments: 5, packages: 6, active: true } },
  { ref: "K-2", companyName: "Nordlicht Handel GmbH", assignedSince: "2026-07-14", accountStatus: "active",
    currentMonth: { shipments: 1, packages: 1 }, previousMonth: { shipments: 1, packages: 1, active: false } },
  { ref: "K-3", companyName: "Bäckerei Öttl KG", assignedSince: "2026-10-05", accountStatus: "pending",
    currentMonth: { shipments: 0, packages: 0 }, previousMonth: { shipments: 0, packages: 0, active: false } },
] };
const commissions = (month) => ({
  month,
  // Die Buchungen ergeben die Summen: 44 € eigene Kunden, 8 € und 2 € Team, −4 € Korrektur = 50 €.
  totals: { accruedCents: 5000, payableCents: 600, byLevel: { 0: 4400, 1: 800, 2: 200 }, adjustmentCents: -400,
    stages: { waitingPaymentCents: 4400, readyCents: 400, settledCents: 200, paidOutCents: 0 } },
  entries: [
    { id: 1, reference: "CE-AB-1001", entryDate: `${month}-02`, level: 0, type: "accrual", basisCents: 10000, basisKind: "full",
      ratePercent: "27.50", amountCents: 2750, payable: true, state: "ready", customerName: "Acme GmbH", teamMemberName: null, note: null },
    { id: 2, reference: "CE-AB-1001", entryDate: `${month}-03`, level: 0, type: "reversal", basisCents: 10000, basisKind: "full",
      ratePercent: "27.50", amountCents: -2750, payable: true, state: "ready", customerName: "Acme GmbH", teamMemberName: null, note: "Storniert" },
    { id: 3, reference: "CE-AB-1002", entryDate: `${month}-06`, level: 0, type: "accrual", basisCents: 16000, basisKind: "full",
      ratePercent: "27.50", amountCents: 4400, payable: false, state: "waiting_payment", customerName: "Nordlicht Handel GmbH", teamMemberName: null, note: null },
    { id: 4, reference: "CE-AB-1003", entryDate: `${month}-08`, level: 1, type: "accrual", basisCents: 16000, basisKind: "after_own",
      ratePercent: "5.00", amountCents: 800, payable: true, state: "ready", customerName: null, teamMemberName: "Tom Team", note: null },
    { id: 5, reference: "CE-AB-1004", entryDate: `${month}-09`, level: 2, type: "accrual", basisCents: 8000, basisKind: "after_own",
      ratePercent: "2.50", amountCents: 200, payable: true, state: "settled", customerName: null, teamMemberName: "Tim Zwei", note: null },
    { id: 6, reference: "CE-AB-1005", entryDate: `${month}-10`, level: null, type: "adjustment", basisCents: null, basisKind: null,
      ratePercent: null, amountCents: -400, payable: true, state: "ready", customerName: null, teamMemberName: null, note: null },
  ],
});
// Server vor den Geldstufen: keine Stufen, keine Korrektursumme, keine Basisart.
const commissionsAlt = (month) => ({
  month,
  totals: { accruedCents: 5000, payableCents: 2000, byLevel: { 0: 4000, 1: 800, 2: 200 } },
  entries: commissions(month).entries.slice(0, 2).map(({ state, basisKind, ...e }) => ({ ...e, payable: e.type === "accrual" })),
});
// Betreiberentscheidung 2026-10-13: keine Platzgrenze je Ebene — der Server sendet weder `limits`
// noch `rank`. Ebene 1 mit 13 Partnern: der 11. und 12. zählen wie der 1., der 13. ist inaktiv.
const teamMitglied = (i, extra = {}) => ({ name: `Team ${i}`, status: "active", activeSince: "2026-06-01", relevant: true,
  commissionCurrentMonthCents: 500, commissionTotalCents: 9000, ...extra });
const TEAM = {
  level1: [teamMitglied(1, { name: "Tom Team" }), ...Array.from({ length: 11 }, (_, i) => teamMitglied(i + 2)),
    teamMitglied(13, { status: "inactive", activeSince: null, relevant: false, commissionCurrentMonthCents: 0 })],
  level2: [] };
const TEAM_LEER = { level1: [], level2: [] };

let server, browser;

// Antworten des Passwortendpunkts in Aufrufreihenfolge (Standard: Erfolg).
// `buchungen`: Antwort der Provisionen je Monat; `config` darf eine Liste sein (Aufrufreihenfolge, das letzte Element bleibt).
async function setup(page, { user = PARTNER, team = TEAM, token = true, passwordResponses = [], overview = OVERVIEW, login = null,
  config = CONFIG_OFFEN, buchungen = commissions } = {}) {
  const state = { kunde: [], commissionMonths: [], partnerCalls: [], other: [], password: [], emailChange: [], configCalls: 0 };
  const pwAntworten = [...passwordResponses];
  const configs = Array.isArray(config) ? [...config] : [config];
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    // Freigegebene Kontoendpunkte — exakt die Pfade des Clients (api/client.js,
    // PasswordChangeSection.jsx). Der Body wird nur strukturell geprüft.
    if (p.endsWith("/kunde/password") && req.method() === "PATCH") {
      state.password.push(Object.keys(req.postDataJSON() || {}).sort());
      const [status, body] = pwAntworten.shift() || [200, { message: "Passwort geändert" }];
      return json(body, status);
    }
    // R3: vorne verankert — der frühere, fehlerhafte Pfad ohne /api fällt damit in den
    // /kunde/-Zähler unten und ließe den Test scheitern, statt still mitzulaufen.
    if (/^\/api\/kunde\/email-change(\/resend)?$/.test(p)) {
      state.emailChange.push(`${req.method()} ${p}`);
      return json({ ok: true });
    }
    if (p.includes("/kunde/") || p.endsWith("/kunde")) {
      state.kunde.push(p);
      // Wie der echte Server bei einem Partner: verboten.
      if (user.role === "sales_partner") return json({ error: "Nicht erlaubt", code: "ROLE_NOT_PERMITTED" }, 403);
      return json({});
    }
    if (p.endsWith("/login") && req.method() === "POST") return login ? json(login[1], login[0]) : json({ token: "e2e-partner-token" });
    // Eigener Eingang des Partnerbereichs (Betreiberauftrag 2026-11-22, POST /auth/partner-login).
    if (p.endsWith("/auth/partner-login") && req.method() === "POST") return login ? json(login[1], login[0]) : json({ token: "e2e-partner-token" });
    if (p.endsWith("/kundenbereich")) {
      return json({ message: "OK", user, pendingEmailChange: null, companyLogo: null, billingCapabilities: null,
        ...(user.role === "sales_partner" ? { salesPartner: { status: "active" } } : {}) });
    }
    if (p.startsWith("/api/sales-partner/me/")) state.partnerCalls.push(p + url.search);
    if (p.endsWith("/api/sales-partner/me/overview")) return json(overview);
    if (p.endsWith("/api/sales-partner/me/team")) return team === "fehler" ? json({ error: "Fehler" }, 500) : json(team);
    if (p.endsWith("/api/sales-partner/me/customers")) return json(CUSTOMERS);
    if (p.endsWith("/api/sales-partner/me/commissions")) {
      const month = url.searchParams.get("month");
      state.commissionMonths.push(month);
      return json(buchungen(month || "2026-10"));
    }
    // Öffentliche Programmkonfiguration (UX-Paket 3: ob die Links wirken).
    if (p.endsWith("/api/sales-partner/public-config")) {
      state.configCalls += 1;
      const c = configs.length > 1 ? configs.shift() : configs[0];
      return c === "fehler" ? json({ error: "Fehler" }, 500) : json(c);
    }
    state.other.push(p);
    return json({});
  });
  if (token) await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-partner-token"));
  return state;
}

const pfad = (page) => new URL(page.url()).pathname;
const glatt = (t) => t.replace(/\s+/g, " ").trim();
const stufen = async (page, wurzel) => (await page.locator(`${wurzel} [data-stufe]:has(dt)`).evaluateAll((els) =>
  els.map((e) => [e.querySelector("dt").textContent, e.querySelector("dd").textContent]))).map((z) => z.map(glatt));

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { ...DEV_SERVER_SPAWN, stdio: "ignore" });
  const deadline = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht bereit */ }
    if (Date.now() > deadline) throw new Error("Vite-Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) {
    stopDevServer(server, "SIGKILL");
  }
});

test("1 — Login als Vertriebspartner führt ins Partnerportal, nie in den Kundenbereich", async () => {
  const page = await browser.newPage();
  const state = await setup(page, { token: false });
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#auth-email", "petra@partner-vertrieb.de");
  await page.fill("#auth-password", "EinSicheresPasswort2026");
  await page.locator("button.auth-cta").click();
  await page.waitForURL(`${BASE}/partner`);
  await page.locator('[data-kpi="ownRate"]').waitFor({ state: "visible" });
  assert.match(await page.locator('[data-kpi="ownRate"]').innerText(), /27,50 %/);
  assert.match(await page.locator("#spp-month-amount").innerText(), /1\.234,56/);
  assert.match(await page.locator("#spp-status").innerText(), /Ihr Partnerkonto:\s*Aktiv/);
  assert.match(await page.locator("#spp-link-customer").innerText(), /register\?ref=ABCD2345/);
  assert.equal(await page.locator("#spp-link-partner button", { hasText: "Kopieren" }).count(), 1);
  assert.equal(await page.locator("#spp-prelive-banner").count(), 0, "kein Testhinweis für ein echtes Konto");
  assert.deepEqual(state.kunde, [], `Kundenendpunkte aufgerufen: ${state.kunde.join(", ")}`);

  // Bewusste Ankeränderung (Betreiberauftrag 2026-11-22, §4: der tatsächliche Verdienst am deutlichsten): der Verdienst
  // des Monats ist die Hauptzahl oben (vorher die vierte Kennzahl); darunter die drei übrigen Kennzahlen, jede mit Monat.
  assert.deepEqual(await page.locator(".spp-kpi").evaluateAll((els) => els.map((e) => e.dataset.kpi)),
    ["customers", "packages", "ownRate", "team"]);
  const band = await page.locator(".spp-kpis").innerText();
  for (const t of ["Meine Kunden", "14", "aktuell zugeordnet", "Aktiv im September: 12", "Pakete im September", "1.530",
    "zählen für Ihr Paket-Level im Oktober", "Meine Provision", "Ihr Satz im Oktober", "Mein Team", "Ebene 1: 13, Ebene 2: 0"]) {
    assert.ok(band.includes(t), `Kennzahlen ohne „${t}“`);
  }
  const held = await page.locator('#spp-verdienst[data-kpi="earned"]').innerText();
  assert.ok(held.includes("Im Oktober verdient"));
  // Bewusste Ankeränderung (Betreiberauftrag 2026-12-29): statt „davon auszahlbar“ der Stand über alle Monate in vier
  // überschneidungsfreien Stufen. Ihre Summe ist der ganze Verdienst; „Noch auszuzahlen“ enthält nichts Ausgezahltes.
  assert.doesNotMatch(held, /davon auszahlbar/);
  assert.deepEqual(await stufen(page, "#spp-balance-stages"), [["Wartet auf Kundenzahlung", "778,56 €"], ["Bereit zur Abrechnung", "300,00 €"],
    ["Abgerechnet", "156,00 €"], ["Ausgezahlt", "4.120,00 €"]]);
  assert.equal(glatt(await page.locator("#spp-balance-total").innerText()), "5.354,56 €");
  assert.equal(glatt(await page.locator("#spp-balance-open").innerText()), "456,00 €");
  // Die Hauptaktion: Kundenlink (primär) und Partnerlink — mit Zusage erst, wenn die Konfiguration sie trägt.
  await page.locator("#spp-link-customer", { hasText: "werden Ihnen zugeordnet" }).waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-link-customer button.btn-primary", { hasText: "Kundenlink kopieren" }).count(), 1);
  assert.equal(await page.locator("#spp-link-partner button.btn-outline", { hasText: "Partnerlink kopieren" }).count(), 1);
  // Der technische Empfehlungscode steht nicht in der Übersicht (Betreiberentscheidung).
  assert.doesNotMatch(await page.locator("#spp-tabpanel").innerText(), /Empfehlungscode/);
  // Zusammensetzung: drei Bestandteile, der Satz vom Server, ohne Obergrenze kein Grenzhinweis.
  const teile = await page.locator("#spp-composition .spp-compose-row").evaluateAll((els) =>
    els.map((e) => [e.querySelector("dt").textContent.trim(), e.querySelector("dd").textContent.trim()]));
  assert.deepEqual(teile, [["Grundprovision", "15,00 %"], ["Kundenbonus · Level 2", "+5,00 %"],
    ["Paketbonus · Level 3", "+7,50 %"], ["Ihr Satz im Oktober", "27,50 %"]]);
  // Der Weg zur nächsten Stufe: Stand, Schwelle, Abstand — als Text, nicht nur als Balken.
  const weg = await page.locator("#spp-composition").innerText();
  for (const t of ["12 aktive Kunden im September", "Level 3 ab 15 aktiven Kunden, es fehlten 3", "Level 4 ab 2.000 Paketen, es fehlten 470"]) {
    assert.ok(weg.includes(t), `Bonusfortschritt ohne „${t}“`);
  }
  assert.equal(await page.locator("#spp-cap-note").count(), 0);
  // Geldbegriffe aufklappbar: der Verdienst und die vier getrennten Stufen, benannt wie in der Aufstellung.
  await page.locator("#spp-money-terms summary").click();
  assert.deepEqual(await page.locator("#spp-money-terms dt").allInnerTexts(),
    ["Verdient", "Wartet auf Kundenzahlung", "Bereit zur Abrechnung", "Abgerechnet", "Ausgezahlt"]);
  // Reihenfolge (2026-11-22): oben Verdienst und Links nebeneinander, darunter die Kennzahlen.
  const [heldTop, linksTop, kpiTop] = await page.evaluate(() => ["#spp-verdienst", "#spp-links", "#spp-kpi-section"]
    .map((s) => document.querySelector(s).getBoundingClientRect().top));
  assert.ok(Math.abs(heldTop - linksTop) < 2, "Verdienst und Links stehen nicht nebeneinander oben");
  assert.ok(linksTop < kpiTop, "die Kennzahlen stehen nicht unter Verdienst und Links");
  await page.close();
});

test("2 — Partner auf Kundenrouten, Startseite und unbekannter Adresse → /partner, ohne Abmeldung", async () => {
  const page = await browser.newPage();
  const state = await setup(page);
  for (const ziel of ["/dashboard", "/dashboard?page=invoices", "/booking", "/calculator", "/inventory/products/5", "/", "/gibt-es-nicht"]) {
    await page.goto(`${BASE}${ziel}`, { waitUntil: "networkidle" });
    await page.locator("#spp-tab-overview").waitFor({ state: "visible" });
    assert.equal(pfad(page), "/partner", `${ziel} führte nach ${page.url()}`);
  }
  assert.deepEqual(state.kunde, [], `Kundenendpunkte aufgerufen: ${state.kunde.join(", ")}`);
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-partner-token", "der Partner wurde abgemeldet");
  await page.close();
});

test("3 — Bereiche: Kunden, Provisionen mit Monatswechsel, Team; Rücknahme erkennbar", async () => {
  const page = await browser.newPage();
  const state = await setup(page);
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });

  // Bewusste Ankeränderung (2026-11-22, D4): die Bereiche sind Verweise der Seitenleiste mit aria-current (kein Reiterfeld).
  await page.locator("#spp-tab-customers").click();
  await page.locator("text=Acme GmbH").first().waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-tab-customers").getAttribute("aria-current"), "page");
  // UX-Paket 6: Kundenkonto und Kunden-Level getrennt erklärt — mit den Monaten der Übersicht.
  const erklaerung = await page.locator("#spp-customers-explain").innerText();
  assert.match(erklaerung, /Kundenkonto[\s\S]*freigeschaltet/);
  assert.match(erklaerung, /im September genug Pakete versendet und zählt deshalb als aktiver Kunde für Ihr Kunden-Level im Oktober/);
  assert.deepEqual((await page.locator("#spp-customers-table th").allInnerTexts()).map((t) => t.trim()),
    ["Firma", "Kundenkonto", "Oktober (bisher)", "September", "Zählt für Ihr Kunden-Level"]);
  const kunde = await page.locator("#spp-customers-table tbody tr").first().innerText();
  for (const t of ["Acme GmbH", "Zugeordnet seit 02.05.2026", "Aktiv", "3 Sendungen · 4 Pakete", "5 Sendungen · 6 Pakete", "Ja"]) {
    assert.ok(kunde.includes(t), `Kundenzeile ohne „${t}“: ${kunde}`);
  }

  // „Verdienst“ fasst Provisionen und Gutschriften zusammen; geöffnet wird die Ansicht Provisionen.
  await page.locator("#spp-tab-earnings").click();
  await page.locator("#spp-commission-totals").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-tab-commissions").getAttribute("aria-current"), "page");
  // UX-Paket 6: Monat, verdient und auszahlbar zuerst — dann die Buchungen.
  assert.equal(await page.locator("#spp-commission-title").innerText(), "Verdient im Oktober 2026");
  assert.match(await page.locator("#spp-commission-earned").innerText(), /^50,00\s€$/);
  // Stufen und Herkunft gehen beide in der Monatssumme auf; die Korrektur ohne Ebene steht für sich.
  assert.deepEqual(await stufen(page, "#spp-commission-stages"), [["Wartet auf Kundenzahlung", "44,00 €"], ["Bereit zur Abrechnung", "4,00 €"],
    ["Abgerechnet", "2,00 €"], ["Ausgezahlt", "0,00 €"]]);
  assert.deepEqual((await page.locator("#spp-commission-origin > div").allInnerTexts()).map(glatt),
    ["Eigene Kunden 44,00 €", "Team Ebene 1 8,00 €", "Team Ebene 2 2,00 €", "Korrekturen -4,00 €"]);
  assert.equal(await page.locator("#spp-commission-payable").count(), 0);
  const [summeOben, tabelleOben] = await page.evaluate(() => ["#spp-commission-totals", "#spp-commission-table"]
    .map((s) => document.querySelector(s).getBoundingClientRect().top));
  assert.ok(summeOben < tabelleOben, "die Summe steht nicht vor den Buchungen");
  const buchungen = await page.locator("#spp-commission-table tbody").innerText();
  assert.match(buchungen, /Rücknahme/);
  for (const t of ["Bereit zur Abrechnung", "Wartet auf Kundenzahlung", "Abgerechnet", "Basis nach Direktprovision", "Keiner Ebene zugeordnet"]) {
    assert.ok(buchungen.includes(t), `Buchungen ohne „${t}“`);
  }
  assert.doesNotMatch(buchungen, /—\s*·|Ebene —/);
  assert.match(await page.locator("#spp-tabpanel").innerText(), /Provisionsfähige Basis/);
  assert.doesNotMatch(await page.locator("#spp-tabpanel").innerText(), /Gewinn/);
  assert.equal(await page.locator("#spp-commission-table tr.spp-row-correction").count(), 2, "Rücknahme und Korrektur sind markiert");
  await page.selectOption("#spp-month", "2026-09");
  await page.waitForFunction(() => document.querySelector("#spp-tabpanel")?.innerText.includes("02.09.2026"));
  assert.ok(state.commissionMonths.includes("2026-09"), `Monat nicht gesendet: ${JSON.stringify(state.commissionMonths)}`);
  assert.equal(await page.locator("#spp-commission-title").innerText(), "Verdient im September 2026");

  await page.locator("#spp-tab-team").click();
  await page.locator("#spp-team-1").waitFor({ state: "visible" });
  // Bewusste Ankeränderung (Betreiberentscheidung 2026-10-13): keine Platzgrenze — alle aktiven Partner
  // zählen, auch der 11. und 12.; vorher „Ja – Platz 1 von 10“ und „(höchstens 10)“.
  const ebene1 = await page.locator("#spp-team-1").innerText();
  assert.match(ebene1, /Direkt geworben \(Ebene 1\)/);
  assert.match(ebene1, /13 Partner · 12 zählen für Ihre Teamprovision/);
  assert.equal(await page.locator("#spp-team-1 tbody tr").count(), 13, "alle Partner der Ebene");
  const zeile = (n) => page.locator(`#spp-team-1 tbody tr:nth-child(${n})`).innerText();
  assert.match(await zeile(11), /Team 11[\s\S]*Ja/);
  assert.match(await zeile(12), /Team 12[\s\S]*Ja/);
  assert.match(await zeile(13), /Team 13[\s\S]*Nein – nur aktive Partner zählen/);
  assert.match(ebene1, /Teamprovision im Oktober/);
  assert.doesNotMatch(ebene1, /Rang|Platz|höchstens|von 10|die ersten/);
  assert.match(await page.locator("#spp-team-2").innerText(), /Weitere Partner \(Ebene 2\)[\s\S]*Partner, die Ihre direkt geworbenen Partner geworben haben\./);
  assert.match(await page.locator("#spp-team-explain").innerText(),
    /^Für Ihre Teamprovision zählen alle berechtigten aktiven Partner auf Ebene 1 und Ebene 2\. Ihre Sätze: 5,00 % auf Ebene 1 und 2,50 % auf Ebene 2\.$/);
  assert.deepEqual(state.kunde, []);
  await page.close();
});

test("4 — „Mein Team“ ist immer da: ohne Einträge mit Leerzustand, bei einem Ladefehler mit Fehlermeldung", async () => {
  // Bewusste Ankeränderung (UX-Paket 1, Betreiberentscheidung): früher gab es ohne
  // Teameinträge keinen Teambereich, und ein Ladefehler ließ ihn still verschwinden.
  const page = await browser.newPage();
  await setup(page, { team: TEAM_LEER });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-tab-overview").waitFor({ state: "visible" });
  // Bewusste Ankeränderung (2026-11-22, D4): fünf Bereiche — Provisionen und Gutschriften sind die zwei Ansichten von
  // „Verdienst“ (vorher sechs Reiter).
  assert.deepEqual(await page.locator(".spp-nav .spp-nitem").evaluateAll((els) => els.map((e) => e.id)),
    ["spp-tab-overview", "spp-tab-customers", "spp-tab-earnings", "spp-tab-team", "spp-tab-account"]);
  await page.locator("#spp-tab-earnings").click();
  await page.locator("#spp-tab-credit-notes").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-tab-commissions").count(), 1);
  await page.locator("#spp-tab-team").click();
  // Bewusste Ankeränderung (Betreiberauftrag 2026-12-29): ein leeres Team zeigt EINEN Leerzustand mit dem nächsten Schritt
  // statt zweier leerer Ebenen; die Filterleiste erscheint erst mit Einträgen.
  await page.locator("#spp-team-empty").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-team-1, #spp-team-2, #spp-team-filter").count(), 0);
  await page.locator("#spp-team-link").click();
  await page.locator('#spp-tab-overview[aria-current="page"]').waitFor();
  await page.close();

  const fehler = await browser.newPage();
  await setup(fehler, { team: "fehler" });
  await fehler.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await fehler.locator("#spp-tab-team").waitFor({ state: "visible" });
  await fehler.locator("#spp-tab-team").click();
  await fehler.locator("#spp-tabpanel [role=\"alert\"]").waitFor({ state: "visible" });
  assert.match(await fehler.locator("#spp-tabpanel").innerText(), /Ihr Team konnte nicht geladen werden\./);
  assert.equal(await fehler.locator("#spp-tabpanel button", { hasText: "Erneut versuchen" }).count(), 1);
  await fehler.close();
});

test("5 — Abmelden aus dem Portal führt zur Anmeldung und entfernt das Token", async () => {
  const page = await browser.newPage();
  await setup(page);
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  // Bewusste Ankeränderung (2026-11-22): die eigene Anmeldung des Partnerbereichs (/partner/login).
  await page.locator("#spp-logout").click();
  await page.waitForURL(`${BASE}/partner/login`);
  await page.waitForFunction(() => localStorage.getItem("ce_token") === null);
  await page.close();
});

test("6 — ein Kunde auf /partner landet im Kundenbereich", async () => {
  const page = await browser.newPage();
  const state = await setup(page, { user: KUNDE });
  await page.goto(`${BASE}/partner`, { waitUntil: "domcontentloaded" });
  await page.waitForURL((u) => u.pathname === "/dashboard");
  assert.deepEqual(state.partnerCalls, [], "ein Kunde darf keine Partnerendpunkte aufrufen");
  await page.close();
});

test("7 — Konto: Passwortänderung, ein falsches Passwort meldet nicht ab, keine andere Kundenroute", async () => {
  const page = await browser.newPage();
  const state = await setup(page, {
    passwordResponses: [
      [401, { error: "Das aktuelle Passwort ist falsch.", code: "CURRENT_PASSWORD_INVALID" }],
      [200, { message: "Passwort wurde geändert." }],
    ],
  });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-tab-account").click();
  await page.locator("#spp-account").waitFor({ state: "visible" });
  const konto = await page.locator("#spp-account").innerText();
  assert.match(konto, /Petra Partner/);
  assert.match(konto, /Vertrieb Süd GmbH/);
  assert.match(konto, /petra@partner-vertrieb\.de/);
  assert.equal(await page.getByRole("button", { name: "E-Mail-Adresse ändern" }).count(), 1, "E-Mail-Änderung fehlt");

  // Formular öffnen: der Fokus liegt im ersten Feld (Verhalten der Kontoeinstellungen).
  await page.getByRole("button", { name: "Passwort ändern" }).click();
  await page.locator("#pf-pw-current").waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "pf-pw-current");

  // 1. Versuch: falsches aktuelles Passwort → Feldmeldung, KEINE Abmeldung.
  await page.fill("#pf-pw-current", "FalschesPasswort1");
  await page.fill("#pf-pw-new", "NeuesSicheresPasswort2026");
  await page.fill("#pf-pw-confirm", "NeuesSicheresPasswort2026");
  await page.locator(".profile-password-form .btn-primary").click();
  await page.locator(".profile-password-form").getByText("Das aktuelle Passwort ist nicht korrekt.").waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-partner-token", "der Partner wurde abgemeldet");
  assert.equal(pfad(page), "/partner");

  // 2. Versuch: korrekt → Quittung, Formular geschlossen.
  await page.fill("#pf-pw-current", "AltesPasswort2026");
  await page.locator(".profile-password-form .btn-primary").click();
  await page.getByText("Passwort erfolgreich geändert.").waitFor({ state: "visible" });
  assert.equal(await page.locator("#pf-pw-current").count(), 0, "das Formular bleibt nach dem Erfolg offen");

  assert.equal(state.password.length, 2);
  assert.deepEqual(state.password[1], ["currentPassword", "newPassword", "newPasswordConfirm"]);
  assert.deepEqual(state.kunde, [], `andere Kundenendpunkte aufgerufen: ${state.kunde.join(", ")}`);
  assert.deepEqual(state.emailChange, [], "ohne Nutzeraktion darf keine E-Mail-Änderung angestoßen werden");
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-partner-token");
  await page.close();
});

test("8 — Pre-Live-Testkonto: dauerhafter Hinweis über allen Bereichen", async () => {
  const page = await browser.newPage();
  const state = await setup(page, { overview: { ...OVERVIEW, preliveTest: true } });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-prelive-banner").waitFor({ state: "visible" });
  const text = "Testkonto – keine echten Provisionen, Gutschriften oder Auszahlungen.";
  assert.equal(await page.locator("#spp-prelive-banner").innerText(), text);
  // Der Hinweis steht über den Bereichen und bleibt beim Wechsel stehen.
  const reihenfolge = await page.evaluate(() => {
    const hinweis = document.querySelector("#spp-prelive-banner");
    const inhalt = document.querySelector("#spp-tabpanel");
    return !!(hinweis.compareDocumentPosition(inhalt) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  assert.equal(reihenfolge, true, "Hinweis vor den Bereichen");
  for (const bereich of ["customers", "earnings", "account"]) {
    await page.locator(`#spp-tab-${bereich}`).click();
    await page.locator(`#spp-tab-${bereich}[aria-current="page"]`).waitFor();
    assert.equal(await page.locator("#spp-prelive-banner").innerText(), text, `Hinweis fehlt im Bereich ${bereich}`);
  }
  assert.deepEqual(state.kunde, []);
  await page.close();
});

test("9 — Login eines Testkontos bei abgeschaltetem Testmodus: Text des Servers, kein Portal", async () => {
  const page = await browser.newPage();
  await setup(page, { token: false,
    login: [403, { error: "Dieses Testkonto ist derzeit nicht aktiv.", code: "ACCOUNT_PRELIVE_TEST_INACTIVE" }] });
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle" });
  await page.fill("#auth-email", "pia@test.example");
  await page.fill("#auth-password", "EinSicheresPasswort2026");
  await page.locator("button.auth-cta").click();
  await page.locator(".auth-alert-error").waitFor({ state: "visible" });
  assert.equal(await page.locator(".auth-alert-error").innerText(), "Dieses Testkonto ist derzeit nicht aktiv.");
  assert.equal(pfad(page), "/login");
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), null);
  await page.close();
});

test("10 — Link kopieren: „Kopiert“ erst nach echtem Kopieren; Fehlschlag mit Meldung und markiertem Link", async () => {
  // Erfolg: mit Schreibrecht auf die Zwischenablage landet genau der Link dort.
  const ctx = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"] });
  const page = await ctx.newPage();
  await setup(page);
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-link-customer button", { hasText: "Kopieren" }).click();
  await page.waitForFunction(() => document.querySelector('#spp-link-customer [role="status"]')?.textContent === "Kopiert");
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), OVERVIEW.links.customer);
  await ctx.close();

  // Fehlschlag: Clipboard-API lehnt ab, der ältere Weg kopiert nicht — keine falsche Erfolgsmeldung.
  const fehler = await browser.newPage();
  await setup(fehler);
  await fehler.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error("NotAllowedError")) },
    });
    document.execCommand = () => false;
  });
  await fehler.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await fehler.locator("#spp-link-partner button", { hasText: "Kopieren" }).click();
  const status = fehler.locator('#spp-link-partner [role="status"]');
  await fehler.waitForFunction(() => /Kopieren nicht möglich/.test(document.querySelector('#spp-link-partner [role="status"]')?.textContent || ""));
  assert.equal(await status.innerText(), "Kopieren nicht möglich – der Text ist markiert. Bitte manuell kopieren.");
  assert.doesNotMatch(await status.innerText(), /^Kopiert$/);
  assert.equal(await fehler.evaluate(() => String(window.getSelection())), OVERVIEW.links.partner, "der Link ist zum manuellen Kopieren markiert");
  await fehler.close();
});

test("11 — Empfehlungslinks nur einsatzbereit, wenn sie wirken (UX-Paket 3)", async () => {
  // Kundenzuordnung aus: kein Kopierknopf, keine Adresse, ein klarer Satz.
  let page = await browser.newPage();
  let state = await setup(page, { config: { ...CONFIG_OFFEN, referralsEnabled: false } });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-link-customer", { hasText: "Die Zuordnung neuer Kunden über Empfehlungslinks ist derzeit nicht aktiv." })
    .waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-link-customer button").count(), 0, "Knopf für einen Link, der nicht wirkt");
  assert.doesNotMatch(await page.locator("#spp-link-customer").innerText(), /register\?ref=/);
  assert.equal(await page.locator("#spp-link-partner button", { hasText: "Partnerlink kopieren" }).count(), 1);
  assert.equal(state.configCalls, 1, "die Konfiguration wird einmal je Seite geladen");
  await page.close();

  // Registrierung geschlossen: kein Partnerlink zum Kopieren.
  page = await browser.newPage();
  await setup(page, { config: { ...CONFIG_OFFEN, registrationEnabled: false, registrationMode: "closed", agreementVersion: null, agreement: null } });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-link-partner", { hasText: "Die Registrierung für neue Vertriebspartner ist derzeit nicht geöffnet." })
    .waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-link-partner button").count(), 0);
  assert.equal(await page.locator("#spp-link-customer button", { hasText: "Kundenlink kopieren" }).count(), 1);
  await page.close();

  // Konfiguration nicht ladbar (bewusste Ankeränderung, Betreiberauftrag 2026-12-29): kein Link, den niemand geprüft hat —
  // stattdessen der Hinweis und „Erneut versuchen“; gelingt es, sind beide Links da.
  page = await browser.newPage();
  state = await setup(page, { config: ["fehler", CONFIG_OFFEN] });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-links-retry").waitFor({ state: "visible" });
  assert.match(await page.locator("#spp-links-notice").innerText(), /ließ sich nicht prüfen/);
  assert.equal(await page.locator("#spp-link-customer, #spp-link-partner").count(), 0);
  assert.doesNotMatch(await page.locator("#spp-links").innerText(), /\?ref=|ABCD2345/);
  await page.locator("#spp-links-retry").click();
  await page.locator("#spp-link-customer button", { hasText: "Kundenlink kopieren" }).waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-link-partner button", { hasText: "Partnerlink kopieren" }).count(), 1);
  assert.equal(state.configCalls, 2, "genau eine Wiederholung");
  await page.close();

  // Inaktives Konto: Folgen im Hinweis, ein Satz statt der Links.
  page = await browser.newPage();
  await setup(page, { overview: { ...OVERVIEW, partner: { ...OVERVIEW.partner, status: "inactive" },
    links: { code: null, customer: null, partner: null } } });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-links-notice").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-links-notice").innerText(), "Ihre Empfehlungslinks gelten nur bei aktivem Partnerkonto.");
  assert.equal(await page.locator("#spp-links button").count(), 0);
  assert.match(await page.locator(".spp-notice", { hasText: "inaktiv" }).innerText(), /keine neuen Provisionen/);
  await page.close();

  // Testkonto: der Kundenlink ordnet nie zu; der Partnerlink wirkt nur im (hier geschlossenen) Testweg.
  page = await browser.newPage();
  await setup(page, { overview: { ...OVERVIEW, preliveTest: true } });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-link-customer", { hasText: "Testkonto: Über den Kundenlink werden keine Kunden zugeordnet." })
    .waitFor({ state: "visible" });
  assert.match(await page.locator("#spp-link-partner").innerText(), /Testkonto: Der Partnerlink wirkt nur im Testweg der Registrierung/);
  assert.equal(await page.locator("#spp-links button").count(), 0);
  await page.close();
});

test("12 — erster Besuch: die Links stehen vorn; ohne Monatsbewertung Striche statt Nullen (UX-Paket 3)", async () => {
  const page = await browser.newPage();
  await setup(page, { overview: { ...OVERVIEW, levels: null, customers: { assigned: 0 },
    currentMonth: { month: "2026-10", commissionCents: 0, payableCents: 0, shipments: 0, packages: 0 } } });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-start-hint").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-start-hint").innerText(), "So starten Sie: Teilen Sie Ihren Kundenlink mit Geschäftskunden.");
  const [linksTop, kpiTop] = await page.evaluate(() => ["#spp-links", "#spp-kpi-section"]
    .map((s) => document.querySelector(s).getBoundingClientRect().top));
  assert.ok(linksTop < kpiTop, "beim ersten Besuch stehen die Links nicht vorn");
  // Echte Nullen bleiben 0; Unbekanntes ist ein Strich mit Hinweis.
  const wert = (k) => page.locator(`[data-kpi="${k}"] .spp-kpi-value`).innerText();
  assert.equal(await wert("customers"), "0");
  assert.equal(await wert("packages"), "—");
  assert.equal(await wert("ownRate"), "—");
  assert.match(await page.locator('[data-kpi="earned"] #spp-month-amount').innerText(), /^0,00\s€$/);
  assert.match(await page.locator('[data-kpi="packages"]').innerText(), /Noch keine Monatsbewertung/);
  assert.match(await page.locator("#spp-level-basis").innerText(), /^Noch keine Monatsbewertung/);
  await page.close();
});

// Bewusste Ankeränderung (2026-11-22, D4): fünf Bereiche in der festen Leiste unten statt sechs Reitern; die
// Kennzahlen stehen am Telefon als Zeilen untereinander (seit 2026-12-29 vier: dazu „Mein Team“).
test("13 — 390 px: alle fünf Bereiche ohne seitliches Scrollen, Kundenlink früh und in voller Breite (UX-Paket 3)", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await setup(page);
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-link-customer button").waitFor({ state: "visible" });
  const tabs = await page.locator(".spp-nav .spp-nitem").evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { text: e.textContent.trim(), links: r.left, rechts: r.right, hoehe: r.height, unten: r.bottom };
  }));
  assert.equal(tabs.length, 5);
  for (const t of tabs) assert.ok(t.unten <= 844 + 1, `„${t.text}“ liegt nicht in der Leiste unten`);
  for (const t of tabs) {
    assert.ok(t.links >= 0 && t.rechts <= 390, `„${t.text}“ liegt außerhalb des Bildschirms (${t.links}–${t.rechts})`);
    assert.ok(t.hoehe >= 44, `„${t.text}“ ist kleiner als 44 px`);
  }
  const leiste = await page.locator(".spp-nav").evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }));
  assert.ok(leiste.scroll <= leiste.client + 1, `die Leiste scrollt seitlich (${leiste.scroll} > ${leiste.client})`);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, "die Seite scrollt seitlich");
  // Kennzahlen als Zeilen untereinander, die Hauptaktion in voller Breite und früh erreichbar.
  const kpi = await page.locator(".spp-kpi").evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { oben: Math.round(r.top), links: r.left, rechts: r.right };
  }));
  assert.equal(kpi.length, 4);
  assert.ok(kpi.every((k, i) => i === 0 || kpi[i - 1].oben < k.oben), "die Kennzahlen stehen nicht untereinander");
  for (const k of kpi) assert.ok(k.links >= 0 && k.rechts <= 390, "eine Kennzahl ragt aus dem Bildschirm");
  const knopf = await page.locator("#spp-link-customer button").evaluate((el) => {
    const r = el.getBoundingClientRect();
    const karte = el.closest(".spp-card").getBoundingClientRect();
    return { breite: r.width, karte: karte.width, oben: r.top + window.scrollY, hoehe: r.height };
  });
  assert.ok(knopf.breite >= knopf.karte - 64, `der Kopierknopf ist nicht in voller Breite (${knopf.breite} von ${knopf.karte})`);
  assert.ok(knopf.hoehe >= 44, "der Kopierknopf ist kleiner als 44 px");
  assert.ok(knopf.oben < 844 * 1.5, `der Kundenlink liegt zu tief (${Math.round(knopf.oben)} px)`);
  await page.close();
});

test("14 — Direktlinks: Bereich in der Adresse, Neuladen behält ihn, Unbekanntes ergibt die Übersicht (UX-Paket 6)", async () => {
  const page = await browser.newPage();
  const state = await setup(page);
  // Direkt in einen Bereich — ohne Umweg über die Übersicht.
  await page.goto(`${BASE}/partner?page=commissions`, { waitUntil: "networkidle" });
  await page.locator("#spp-commission-totals").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-tab-commissions").getAttribute("aria-current"), "page");
  assert.equal(await page.locator("#spp-tab-earnings").getAttribute("aria-current"), "page");
  assert.equal(page.url(), `${BASE}/partner?page=commissions`);

  // Ein Bereichswechsel schreibt die Adresse — ersetzend, ohne neuen Verlaufseintrag.
  const verlauf = await page.evaluate(() => history.length);
  await page.locator("#spp-tab-team").click();
  await page.waitForURL(`${BASE}/partner?page=team`);
  // „Verdienst“ öffnet die Provisionen; der Umschalter wechselt zu den Gutschriften.
  await page.locator("#spp-tab-earnings").click();
  await page.waitForURL(`${BASE}/partner?page=commissions`);
  await page.locator("#spp-tab-credit-notes").click();
  await page.waitForURL(`${BASE}/partner?page=credit-notes`);
  assert.equal(await page.evaluate(() => history.length), verlauf, "ein Bereichswechsel legt einen Verlaufseintrag an");

  // Neuladen: derselbe Bereich.
  await page.reload({ waitUntil: "networkidle" });
  await page.locator('#spp-tab-credit-notes[aria-current="page"]').waitFor();
  assert.equal(page.url(), `${BASE}/partner?page=credit-notes`);

  // Die Übersicht braucht keinen Parameter.
  await page.locator("#spp-tab-overview").click();
  await page.waitForURL(`${BASE}/partner`);

  // Unbekannte Werte ergeben die Übersicht; die Adresse wird auf die gültige Form gebracht.
  for (const [ziel, erwartet, tab] of [
    ["/partner?page=evil", "/partner", "overview"],
    ["/partner?page=Team", "/partner", "overview"],
    ["/partner?page=__proto__", "/partner", "overview"],
    ["/partner?page=overview", "/partner", "overview"],
    ["/partner?page=team&next=https://evil.example", "/partner?page=team", "team"],
  ]) {
    await page.goto(`${BASE}${ziel}`, { waitUntil: "networkidle" });
    await page.locator(`#spp-tab-${tab}[aria-current="page"]`).waitFor();
    await page.waitForURL(`${BASE}${erwartet}`);
    assert.equal(page.url(), `${BASE}${erwartet}`, `${ziel} wurde nicht bereinigt`);
  }
  assert.deepEqual(state.kunde, [], `Kundenendpunkte aufgerufen: ${state.kunde.join(", ")}`);
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-partner-token");
  await page.close();
});

test("15 — Login-Rücksprung: Gast auf /partner?page=team landet nach dem Login im Team; Kundenziele nie (UX-Paket 6)", async () => {
  const page = await browser.newPage();
  const state = await setup(page, { token: false });
  // Bewusste Ankeränderung (2026-11-22): die Schutzroute führt Gäste auf die Anmeldung des Partnerbereichs.
  await page.goto(`${BASE}/partner?page=team`, { waitUntil: "networkidle" });
  await page.waitForURL(`${BASE}/partner/login`);
  await page.fill("#spp-login-email", "petra@partner-vertrieb.de");
  await page.fill("#spp-login-password", "EinSicheresPasswort2026");
  await page.locator("#spp-login-submit").click();
  await page.waitForURL(`${BASE}/partner?page=team`);
  await page.locator("#spp-team-1").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-tab-team").getAttribute("aria-current"), "page");
  assert.deepEqual(state.kunde, []);
  await page.close();

  // Ein Kundenziel (Lesezeichen aus der Kundenzeit) führt einen Partner ins Portal — nie dorthin.
  const lesezeichen = await browser.newPage();
  const zustand = await setup(lesezeichen, { token: false });
  await lesezeichen.goto(`${BASE}/dashboard?page=invoices`, { waitUntil: "networkidle" });
  await lesezeichen.waitForURL(`${BASE}/login`);
  await lesezeichen.fill("#auth-email", "petra@partner-vertrieb.de");
  await lesezeichen.fill("#auth-password", "EinSicheresPasswort2026");
  await lesezeichen.locator("button.auth-cta").click();
  await lesezeichen.waitForURL(`${BASE}/partner`);
  await lesezeichen.locator('#spp-tab-overview[aria-current="page"]').waitFor();
  assert.deepEqual(zustand.kunde, [], `Kundenendpunkte aufgerufen: ${zustand.kunde.join(", ")}`);
  await lesezeichen.close();
});

test("16 — Konto: Abrechnungsdaten zuerst, dann Vereinbarung, Kontodaten, Sicherheit (UX-Paket 6)", async () => {
  const page = await browser.newPage();
  const state = await setup(page);
  await page.goto(`${BASE}/partner?page=account`, { waitUntil: "networkidle" });
  await page.locator("#spp-account").waitFor({ state: "visible" });
  const titel = (await page.locator("#spp-account > section > .profile-card-head > .table-card-title").allInnerTexts())
    .map((t) => t.trim());
  assert.deepEqual(titel, ["Abrechnungsdaten", "Vereinbarung", "Kontodaten", "Sicherheit"]);
  assert.deepEqual(state.kunde, []);
  await page.close();
});

test("17 — Team ohne Platzgrenze (2026-10-13): 1.000 Partner auf Ebene 2 bei 390 px — alle als Karten, kein seitliches Scrollen", async () => {
  const gross = {
    level1: [TEAM.level1[0]],
    level2: Array.from({ length: 1000 }, (_, i) => teamMitglied(i + 1, { name: `Partner ${i + 1}`, activeSince: "2026-07-01" })),
  };
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const state = await setup(page, { team: gross });
  await page.goto(`${BASE}/partner?page=team`, { waitUntil: "networkidle" });
  await page.locator("#spp-team-2").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-team-2 .ce-list-card").count(), 1000, "alle 1.000 Partner, keine Anzeigegrenze");
  assert.match(await page.locator("#spp-team-2-summary").innerText(), /^1000 Partner · 1000 zählen für Ihre Teamprovision$/);
  const letzter = page.locator("#spp-team-2 .ce-list-card").nth(999);
  await letzter.scrollIntoViewIfNeeded();
  assert.match(await letzter.innerText(), /Partner 1000[\s\S]*Zählt für Ihre Teamprovision\s*Ja/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, "die Seite scrollt seitlich");
  assert.doesNotMatch(await page.locator("#spp-tabpanel").innerText(), /Platz|höchstens|die ersten|Reihenfolge/);
  assert.deepEqual(state.kunde, []);
  await page.close();
});

test("18 — Teilen auf Touchgeräten: „…teilen“ vorn, nur die Adresse, Abbruch ohne Meldung, Fehler nennt Kopieren", async () => {
  // Touchgerät mit System-Teilen (nachgebildet). Am Desktop ohne groben Zeiger bleibt Kopieren die Hauptaktion (Test 10).
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => {
    window.__geteilt = [];
    window.__teilenAntwort = "ok";
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: (daten) => {
        window.__geteilt.push(daten);
        if (window.__teilenAntwort === "abbruch") return Promise.reject(new DOMException("geschlossen", "AbortError"));
        if (window.__teilenAntwort === "fehler") return Promise.reject(new DOMException("nicht erlaubt", "NotAllowedError"));
        return Promise.resolve();
      },
    });
  });
  const page = await ctx.newPage();
  await setup(page);
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  const kunde = page.locator("#spp-link-customer");
  const teilen = kunde.locator("button.spp-linkcopy-teilen");
  await teilen.waitFor({ state: "visible" });
  assert.equal((await teilen.innerText()).trim(), "Kundenlink teilen");
  // Teilen steht vor Kopieren; Kopieren bleibt als Rückfall daneben.
  const knoepfe = await kunde.locator(".spp-linkcopy-knoepfe button").allInnerTexts();
  assert.deepEqual(knoepfe.map((t) => t.trim()), ["Kundenlink teilen", "Kundenlink kopieren"]);
  const status = kunde.locator('[role="status"]');

  await teilen.click();
  await page.waitForFunction(() => document.querySelector('#spp-link-customer [role="status"]')?.textContent === "Link geteilt.");
  assert.deepEqual(await page.evaluate(() => window.__geteilt), [{ title: "ConfidaraExpress", url: OVERVIEW.links.customer }],
    "geteilt wird genau die Adresse, kein Werbetext");

  // Abbruch: keine Meldung (auch keine Fehlermeldung).
  await page.waitForFunction(() => document.querySelector('#spp-link-customer [role="status"]')?.textContent === "");
  await page.evaluate(() => { window.__teilenAntwort = "abbruch"; });
  await teilen.click();
  await page.waitForFunction(() => window.__geteilt.length === 2);
  await page.waitForTimeout(150);
  assert.equal(await status.innerText(), "");

  // Fehler: die Meldung nennt den Weg über Kopieren; der Partnerlink teilt seine eigene Adresse.
  await page.evaluate(() => { window.__teilenAntwort = "fehler"; });
  await page.locator("#spp-link-partner button.spp-linkcopy-teilen").click();
  await page.waitForFunction(() => /kopieren/i.test(document.querySelector('#spp-link-partner [role="status"]')?.textContent || ""));
  assert.equal(await page.locator('#spp-link-partner [role="status"]').innerText(), "Teilen war nicht möglich. Bitte kopieren Sie den Link.");
  assert.equal(await page.evaluate(() => window.__geteilt[2].url), OVERVIEW.links.partner);
  await ctx.close();
});

test("19 — ein Server ohne Geldstufen: die bisherige Anzeige, keine leeren Stufen und keine Nullen", async () => {
  const page = await browser.newPage();
  await setup(page, { overview: OVERVIEW_ALT, buchungen: commissionsAlt });
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  await page.locator("#spp-payable-note").waitFor({ state: "visible" });
  assert.match(await page.locator("#spp-month-payable").innerText(), /^davon auszahlbar: 456,00\s€$/);
  assert.match(await page.locator("#spp-payable-note").innerText(), /Provision wird nach Zahlungseingang des Kunden auszahlbar\./);
  assert.equal(await page.locator("#spp-balance").count(), 0);
  // Ohne Schwellen kein geschätzter Weg zur nächsten Stufe.
  assert.doesNotMatch(await page.locator("#spp-composition").innerText(), /es fehlte/);

  await page.goto(`${BASE}/partner?page=commissions`, { waitUntil: "networkidle" });
  assert.match(await page.locator("#spp-commission-payable").innerText(), /^davon auszahlbar: 20,00\s€$/);
  assert.equal(await page.locator("#spp-commission-stages").count(), 0);
  const buchungen = await page.locator("#spp-commission-table tbody").innerText();
  assert.match(buchungen, /Auszahlbar[\s\S]*Noch nicht auszahlbar/);
  assert.doesNotMatch(buchungen, /Basis nach Direktprovision/);
  await page.close();
});

// Die Adresse wechselt vor dem nächsten Bild: auf die Zeilen warten statt sie sofort zu zählen.
const zeilen = (page, tabelle, n) => page.waitForFunction(([t, soll]) => document.querySelectorAll(`${t} tbody tr`).length === soll, [tabelle, n]);

const PARTNER_SUCHE = /\/partner\?page=customers&s=[0-9a-f]{16}$/;

test("20 — Filter: in der Adresse (vom Suchtext nur eine Kennung), einzeln entfernbar, „keine Treffer“ getrennt von „keine Einträge“; Summen bleiben", async () => {
  const page = await browser.newPage();
  await setup(page);
  await page.goto(`${BASE}/partner?page=customers`, { waitUntil: "networkidle" });
  await page.fill("#spp-customers-filter-q", "nordlicht");
  await page.waitForURL(PARTNER_SUCHE);
  await zeilen(page, "#spp-customers-table", 1);
  assert.match(await page.locator("#spp-customers-filter .spp-filter-treffer").innerText(), /1 von 3/);

  // Bewusste Verhaltensänderung (2026-12-30): Neuladen beginnt mit leerem Suchfeld, der Text wird nirgends gespeichert.
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForURL(`${BASE}/partner?page=customers`);
  assert.equal(await page.inputValue("#spp-customers-filter-q"), "");
  await zeilen(page, "#spp-customers-table", 3);

  await page.fill("#spp-customers-filter-q", "nordlicht");
  await page.waitForURL(PARTNER_SUCHE);
  await zeilen(page, "#spp-customers-table", 1);
  // Der Chip entfernt ihn und gibt den Fokus an die Trefferzeile, nicht an den Seitenanfang.
  await page.locator('#spp-customers-filter .spp-chip[data-filter="q"]').click();
  await page.waitForURL(`${BASE}/partner?page=customers`);
  await zeilen(page, "#spp-customers-table", 3);
  // Das Feld leert sich mit dem nächsten Bildaufbau und bleibt leer: Der entfernte Suchtext kehrt nicht zurück.
  await page.waitForFunction(() => document.querySelector("#spp-customers-filter-q").value === "");
  await page.waitForTimeout(500);
  assert.equal(await page.inputValue("#spp-customers-filter-q"), "");
  assert.equal(page.url(), `${BASE}/partner?page=customers`);
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("spp-filter-stand")), true);

  // Nichts gefunden ist nicht „noch keine Kunden“.
  await page.fill("#spp-customers-filter-q", "gibt es nicht");
  await page.locator("#spp-customers-gefiltert-leer").waitFor({ state: "visible" });
  assert.equal(await page.locator("#spp-customers-empty").count(), 0);

  // Provisionen: der Filter wirkt auf die Buchungen, nie auf die Monatssumme.
  await page.goto(`${BASE}/partner?page=commissions&q=Tom`, { waitUntil: "networkidle" });
  await page.waitForURL(`${BASE}/partner?page=commissions`); // ein Suchtext aus einem früheren Lesezeichen gilt nicht
  await page.fill("#spp-commission-filter-q", "Tom");
  await zeilen(page, "#spp-commission-table", 1);
  assert.equal(glatt(await page.locator("#spp-commission-earned").innerText()), "50,00 €");
  // Beim Wechsel des Bereichs bleibt kein fremder Filter stehen.
  await page.locator("#spp-tab-team").click();
  await page.waitForURL(`${BASE}/partner?page=team`);
  await page.close();
});

test("21 — Bewegung anhalten: ein Schalter im Fuß der Leiste, am Telefon im Konto; er gilt für jeden Bereich", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await setup(page);
  await page.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  const schalter = page.locator(".ce-bewegung-schalter:visible");
  assert.equal(await schalter.count(), 1);
  assert.equal(glatt(await schalter.innerText()), "Bewegung anhalten");
  await schalter.click();
  assert.equal(glatt(await schalter.innerText()), "Bewegung starten");
  const laufend = () => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running"
    && a.effect?.getComputedTiming().iterations === Infinity).length);
  assert.equal(await laufend(), 0, "eine Dauerbewegung läuft trotz angehaltener Bewegung");
  await page.locator("#spp-tab-team").click();
  await page.waitForURL(`${BASE}/partner?page=team`);
  assert.equal(glatt(await schalter.innerText()), "Bewegung starten");
  assert.equal(await laufend(), 0, "im nächsten Bereich läuft die Bewegung wieder");
  await page.close();

  const telefon = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await setup(telefon);
  await telefon.goto(`${BASE}/partner?page=account`, { waitUntil: "networkidle" });
  const mobil = telefon.locator(".ce-bewegung-schalter:visible");
  assert.equal(await mobil.count(), 1);
  assert.ok((await mobil.boundingBox()).height >= 44, "der Schalter ist kleiner als 44 px");
  await telefon.close();
});
