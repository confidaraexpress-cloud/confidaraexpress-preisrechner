// E2E: Empfehlungslinks und öffentliche Partnerregistrierung.
//
// Echter Dev-Server, echtes Chromium, GEMOCKTES Backend (page.route) — es
// entsteht zu keinem Zeitpunkt eine echte Registrierung, kein echter Request
// verlässt den Browser. Geprüft wird:
//   1. /register?ref=… mit Freigabe → Code im Register-POST, Adresse ohne ref,
//      Code im Speicher der Art „customer" erst nach der Einwilligung.
//   2. Ohne Freigabe → nichts in localStorage, der Sitzungswert gilt trotzdem.
//   3. /registrieren ist ein Alias mit Suchteil (ohne ref).
//   4. /partner-registrieren geschlossen → neutraler Hinweis, kein Formular.
//   5. /partner-registrieren geöffnet → Absenden mit sponsorCode und
//      Vereinbarungsfassung, Erfolgshinweis, keine Anmeldung, Code gelöscht.
//   6. Keine Vermischung: ein Kundencode wird nie zum Sponsorcode.
//   7. Ein Serverabschluss während des Absendens schließt das Formular.
//   8. Pre-Live-Testweg: dasselbe Formular, Testhinweis statt Vertragsannahme,
//      Antrag ohne Fassung, Sponsorcode des Partnerlinks geht mit; der Hinweis
//      nennt die Zuordnung auch ohne Freigabe der Empfehlungslinks, ohne Frage.
//   9. Testweg nur auf ausdrückliche Nennung: ein produktiver Modus ohne
//      prüfbare Fassung bleibt geschlossen (nie stattdessen der Testweg).
//  10. Leeres Absenden (UX-Paket 6): jeder Fehler am Feld (aria-describedby),
//      Sammelhinweis, Fokus im ersten Feld, kein Request.
//  11. Ohne Einwilligung und nach Ablehnung liegt nie etwas im Speicher; die
//      Zuordnung im selben Besuch gelingt, nach einem Neuladen gibt es keine.
//  12. Einwilligung, späterer Besuch, Widerruf: beide Schlüssel sind gelöscht.
//  13. Hinweis bei 390 und 1440 Breite: per Tastatur bedienbar, ohne Überlauf.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { registrierungAbsenden } from "./helpers/registrierung.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5482, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

// Vertragsstand der öffentlichen Konfiguration: `agreementUrl` ist entfallen,
// die registrierte Fassung kommt als `agreement`. Geöffnet ist die
// Registrierung nur, wenn genau diese Fassung zugestimmt wird (die Seite
// /partnervereinbarung prüft salesPartnerAgreement.test.mjs).
const CONFIG_OFFEN = {
  registrationEnabled: true, registrationMode: "production", referralsEnabled: true, referralRetentionDays: 30,
  agreementVersion: "2026-10",
  agreement: { version: "2026-10", effectiveFrom: "2026-10-01", effectiveTo: null,
    documentPath: "/api/legal/sales_partner_agreement/2026-10" },
};

// Pre-Live-Testweg laut Backendvertrag: produktive Registrierung aus, Testweg offen, keine Fassung.
const CONFIG_PRELIVE = {
  registrationEnabled: false, registrationMode: "prelive_test", referralsEnabled: false, referralRetentionDays: 30,
  agreementVersion: null, agreement: null,
};
const PRELIVE_HINWEIS = "Pre-Live-Testbetrieb – diese Registrierung dient ausschließlich dem internen Funktionstest und begründet noch keine rechtsverbindliche Vertriebspartnervereinbarung.";

let server, browser;

// Backend-Mock. Jeder Request wird beantwortet; Bodies werden mitgeschnitten,
// aber nie protokolliert (sie enthalten Passwörter).
async function setup(page, { config = CONFIG_OFFEN, onPartnerRegister } = {}) {
  const calls = { register: [], partnerRegister: [], config: 0, other: [] };
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/api/sales-partner/public-config")) { calls.config += 1; return json(config); }
    if (p.endsWith("/api/sales-partner/register") && req.method() === "POST") {
      calls.partnerRegister.push(req.postDataJSON());
      if (onPartnerRegister) return onPartnerRegister(route, json);
      return json({ message: "Antrag eingegangen" });
    }
    if (p.endsWith("/register") && req.method() === "POST") {
      calls.register.push(req.postDataJSON());
      return json({ message: "Registrierung erfolgreich" });
    }
    calls.other.push(p);
    return json({});
  });
  return calls;
}

const speicher = (page) => page.evaluate(() => ({
  customer: localStorage.getItem("ce_ref_customer_v1"),
  partner: localStorage.getItem("ce_ref_partner_v1"),
  token: localStorage.getItem("ce_token"),
}));

// Die Kundenregistrierung in drei Schritten (Premium UX 4.0, A3): Zugang, Unternehmen (Firma, USt-IdNr. — Pflicht seit
// Auftrag 2 / P10 —, Versandvolumen — Pflicht seit Phase 1), Prüfen mit beiden Pflichterklärungen (Unternehmer, AGB),
// dann „Konto beantragen“ — über den gemeinsamen Bedienvertrag.
// Die ausdrückliche Einwilligung auf der Registrierungsseite; erst sie legt den Code in den Speicher.
async function empfehlungSpeichern(page, schluessel) {
  const knopf = page.locator("#auth-referral").getByRole("button", { name: "Empfehlung speichern", exact: true });
  await knopf.waitFor({ state: "visible" });
  assert.deepEqual(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("ce_ref_"))), [],
    "vor der Einwilligung liegt nichts im Speicher");
  await knopf.click();
  await page.waitForFunction((k) => localStorage.getItem(k) !== null, schluessel);
}

async function kundenformularAbsenden(page) {
  await page.waitForSelector("#reg-name");
  await registrierungAbsenden(page);
}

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

test("1 — /register?ref=… mit Freigabe und Einwilligung: Code im Register-POST, Adresse ohne ref, Kundenspeicher belegt", async () => {
  const page = await browser.newPage();
  const calls = await setup(page);
  await page.goto(`${BASE}/register?ref=ABCDEFGH`, { waitUntil: "networkidle" });
  assert.equal(new URL(page.url()).search, "", `ref steht noch in der Adresse: ${page.url()}`);
  assert.equal(new URL(page.url()).pathname, "/register");
  await empfehlungSpeichern(page, "ce_ref_customer_v1");
  const vorher = await speicher(page);
  assert.equal(JSON.parse(vorher.customer).code, "ABCDEFGH");
  assert.ok(JSON.parse(vorher.customer).consentAt > 0, "der Zeitpunkt der Einwilligung steht im Eintrag");
  assert.equal(vorher.partner, null, "ein Kundencode belegt nie den Partnerschlüssel");

  await kundenformularAbsenden(page);
  await page.waitForFunction(() => document.querySelector(".auth-alert-success") !== null);
  assert.equal(calls.register.length, 1);
  assert.equal(calls.register[0].referralCode, "ABCDEFGH");
  assert.equal(calls.register[0].company_name, "Muster Logistik GmbH", "der bisherige Payload bleibt");
  assert.equal(calls.register[0].monthly_shipment_volume, "11_50", "das Versandvolumen reist mit dem Empfehlungscode");
  assert.equal("sponsorCode" in calls.register[0], false);
  const nachher = await speicher(page);
  assert.equal(nachher.customer, null, "nach Erfolg ist der Kundencode gelöscht");
  await page.close();
});

test("2 — ohne Freigabe landet nichts in localStorage; der Sitzungswert wird trotzdem gesendet", async () => {
  const page = await browser.newPage();
  const calls = await setup(page, { config: { ...CONFIG_OFFEN, referralsEnabled: false } });
  await page.goto(`${BASE}/register?ref=abcdefgh`, { waitUntil: "networkidle" });
  assert.equal(new URL(page.url()).search, "");
  await page.waitForTimeout(300);
  assert.ok(calls.config >= 1, "die Konfiguration wurde nicht abgefragt");
  const s = await speicher(page);
  assert.equal(s.customer, null, "ohne Freigabe darf nichts gespeichert werden");
  assert.equal(s.partner, null);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  assert.deepEqual(keys.filter((k) => k.startsWith("ce_ref_")), []);
  assert.equal(await page.locator("#auth-referral").count(), 0, "bei ausgeschalteter Funktion erscheint keine Frage");

  await kundenformularAbsenden(page);
  await page.waitForFunction(() => document.querySelector(".auth-alert-success") !== null);
  assert.equal(calls.register[0].referralCode, "ABCDEFGH", "Großbuchstaben, nur aus dem Arbeitsspeicher");
  await page.close();
});

test("3 — /registrieren leitet auf /register und behält den übrigen Suchteil", async () => {
  const page = await browser.newPage();
  await setup(page);
  await page.goto(`${BASE}/registrieren?utm_source=flyer&ref=ABCDEFGH`, { waitUntil: "networkidle" });
  await page.waitForSelector("#reg-name");
  const url = new URL(page.url());
  assert.equal(url.pathname, "/register");
  assert.equal(url.search, "?utm_source=flyer");
  await empfehlungSpeichern(page, "ce_ref_customer_v1");
  await page.close();
});

test("4 — /partner-registrieren geschlossen: neutraler Hinweis, kein Formular", async () => {
  const page = await browser.newPage();
  await setup(page, { config: { ...CONFIG_OFFEN, registrationEnabled: false } });
  await page.goto(`${BASE}/partner-registrieren`, { waitUntil: "networkidle" });
  await page.waitForSelector("#sp-state");
  const text = await page.locator("#sp-state").innerText();
  assert.match(text, /Die Registrierung für Vertriebspartner ist derzeit nicht geöffnet\./);
  assert.equal(await page.locator("#sp-form").count(), 0, "kein Formular ohne Freigabe");
  await page.close();
});

test("5 — /partner-registrieren geöffnet: Absenden mit Sponsorcode, Erfolg ohne Anmeldung", async () => {
  const page = await browser.newPage();
  const calls = await setup(page);
  await page.goto(`${BASE}/partner-registrieren?ref=wxyz6789`, { waitUntil: "networkidle" });
  assert.equal(new URL(page.url()).search, "");
  await page.waitForSelector("#sp-form");
  await empfehlungSpeichern(page, "ce_ref_partner_v1");
  assert.equal(await page.locator("#sp-name-error").count(), 0, "die Wahl per Maus löst am leeren Namensfeld keinen Fehler aus");

  await page.fill("#sp-name", "Petra Partner");
  await page.fill("#sp-email", "petra@partner-vertrieb.de");
  await page.fill("#sp-password", "EinSicheresPasswort2026");
  await page.fill("#sp-password-repeat", "EinSicheresPasswort2026");
  await page.fill("#sp-company", "Vertrieb Süd GmbH");
  // Bewusste Ankeränderung (UX-Paket 6): ohne Zustimmung ist der Knopf nicht mehr
  // grundlos grau — das Absenden nennt den Fehler an der Zustimmung, setzt den
  // Fokus dorthin und schickt nichts.
  assert.equal(await page.locator("#sp-submit").isDisabled(), false);
  await page.locator("#sp-submit").click();
  await page.locator("#sp-agreement-error").waitFor({ state: "visible" });
  assert.equal(await page.locator("#sp-agreement-error").innerText(), "Bitte bestätigen Sie die Vertriebspartnervereinbarung.");
  assert.equal(await page.locator("#sp-agreement").getAttribute("aria-describedby"), "sp-agreement-error");
  assert.equal(await page.locator("#sp-check").innerText(), "Bitte prüfen Sie die markierten Angaben.");
  await page.waitForFunction(() => document.activeElement?.id === "sp-agreement");
  assert.equal(calls.partnerRegister.length, 0, "ohne Zustimmung kein Request");
  await page.locator("#sp-agreement").click();
  assert.equal(await page.locator("#sp-agreement").getAttribute("aria-checked"), "true");
  assert.equal(await page.locator("#sp-check").count(), 0, "der Sammelhinweis verschwindet, sobald alles passt");
  assert.equal(await page.locator("#sp-agreement-error").count(), 0, "die Meldung verschwindet mit dem Ankreuzen");
  assert.equal(await page.locator("#sp-agreement").getAttribute("aria-invalid"), null);
  await page.locator("#sp-submit").click();

  await page.waitForSelector("#sp-state");
  const erfolg = await page.locator("#sp-state").innerText();
  assert.match(erfolg, /wird geprüft/);
  // Eindeutiger Erfolg mit dem nächsten Schritt — ohne Anmeldeknopf vor der Freigabe.
  assert.match(erfolg, /Vorher ist keine Anmeldung möglich\./);
  assert.match(erfolg, /Über die Freigabe informieren wir Sie per E-Mail\./);
  assert.equal(await page.locator("#sp-state button, #sp-state a").count(), 0, "kein Anmeldeweg vor der Freigabe");
  assert.equal(calls.partnerRegister.length, 1);
  const body = calls.partnerRegister[0];
  assert.equal(body.sponsorCode, "WXYZ6789");
  assert.equal(body.acceptedAgreementVersion, "2026-10");
  assert.equal(body.companyName, "Vertrieb Süd GmbH");
  assert.equal("phone" in body, false, "leere optionale Felder werden nicht gesendet");
  assert.equal("referralCode" in body, false);
  const s = await speicher(page);
  assert.equal(s.token, null, "nach der Partnerregistrierung wird nicht angemeldet");
  assert.equal(s.partner, null, "nach Erfolg ist der Partnercode gelöscht");
  await page.close();
});

test("6 — keine Vermischung: ein Kundencode wird nie zum Sponsorcode", async () => {
  const page = await browser.newPage();
  const calls = await setup(page);
  await page.goto(`${BASE}/register?ref=AAAA2222`, { waitUntil: "domcontentloaded" });
  await empfehlungSpeichern(page, "ce_ref_customer_v1");
  await page.goto(`${BASE}/partner-registrieren`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#sp-form");
  await page.fill("#sp-name", "Paul Partner");
  await page.fill("#sp-email", "paul@partner-vertrieb.de");
  await page.fill("#sp-password", "EinSicheresPasswort2026");
  await page.fill("#sp-password-repeat", "EinSicheresPasswort2026");
  await page.locator("#sp-agreement").press("Space");
  // Erst mit vollständigem Formular absenden: Sonst wartet der Fall bis zum Zeitlimit auf einen Antrag, der nie ausging.
  assert.deepEqual([await page.locator("#sp-name").inputValue(), await page.locator("#sp-agreement").getAttribute("aria-checked")], ["Paul Partner", "true"]);
  await page.locator("#sp-submit").click();
  await page.waitForSelector("#sp-state", { timeout: 10000 });
  assert.equal(calls.partnerRegister.length, 1);
  assert.equal("sponsorCode" in calls.partnerRegister[0], false, "der Kundencode darf nicht als Sponsorcode mitgehen");
  const s = await speicher(page);
  assert.notEqual(s.customer, null, "der Kundencode bleibt für die Kundenregistrierung erhalten");
  await page.close();
});

test("7 — ein Serverabschluss während des Absendens schließt das Formular (fail-closed)", async () => {
  const page = await browser.newPage();
  await setup(page, {
    onPartnerRegister: (route, json) => json({ code: "SALES_PARTNER_REGISTRATION_DISABLED", error: "x" }, 404),
  });
  await page.goto(`${BASE}/partner-registrieren`, { waitUntil: "networkidle" });
  await page.waitForSelector("#sp-form");
  await page.fill("#sp-name", "Paul Partner");
  await page.fill("#sp-email", "paul@partner-vertrieb.de");
  await page.fill("#sp-password", "EinSicheresPasswort2026");
  await page.fill("#sp-password-repeat", "EinSicheresPasswort2026");
  await page.locator("#sp-agreement").click();
  await page.locator("#sp-submit").click();
  await page.waitForSelector("#sp-state");
  assert.match(await page.locator("#sp-state").innerText(), /nicht geöffnet/);
  assert.equal(await page.locator("#sp-form").count(), 0);
  await page.close();
});

test("8 — Pre-Live-Testweg: dasselbe Formular, Testhinweis statt Vertragsannahme, Antrag ohne Fassung", async () => {
  const page = await browser.newPage();
  const calls = await setup(page, { config: CONFIG_PRELIVE });
  await page.goto(`${BASE}/partner-registrieren?ref=testab23`, { waitUntil: "networkidle" });
  await page.waitForSelector("#sp-form");
  for (const id of ["#sp-name", "#sp-email", "#sp-password", "#sp-password-repeat", "#sp-company", "#sp-phone", "#sp-submit"]) {
    assert.equal(await page.locator(id).count(), 1, `Feld ${id} wie im produktiven Formular`);
  }
  assert.equal(await page.locator("#sp-prelive-notice").innerText(), PRELIVE_HINWEIS);
  assert.equal(await page.locator("#sp-agreement").count(), 0, "keine (vorgetäuschte) Vertrags-Checkbox");
  assert.equal(await page.locator("#sp-agreement-link").count(), 0, "kein Link auf eine nicht existierende Vereinbarung");
  // Der Code ordnet auch ohne Freigabe der Empfehlungslinks zu: Der Hinweis steht da, gespeichert und gefragt wird nichts.
  const hinweis = page.locator("#auth-referral");
  assert.match(await hinweis.innerText(), /sehen er und der Partner, der ihn geworben hat,[\s\S]*Die Empfehlung gilt für diesen Besuch\. Ihr Browser speichert sie nicht\./);
  assert.equal(await hinweis.getByRole("button").count(), 0);

  await page.fill("#sp-name", "Tina Test");
  await page.fill("#sp-email", "tina@intern.example");
  await page.fill("#sp-password", "EinSicheresPasswort2026");
  await page.fill("#sp-password-repeat", "EinSicheresPasswort2026");
  await page.fill("#sp-phone", "+49 30 123456");
  assert.equal(await page.locator("#sp-submit").isDisabled(), false, "ohne Vertragsannahme absendbar");
  await page.locator("#sp-submit").click();

  await page.waitForSelector("#sp-state");
  const erfolg = await page.locator("#sp-state").innerText();
  assert.match(erfolg, /Antrag eingegangen/);
  assert.match(erfolg, /wird geprüft/);
  // Testweg: keine Zusage einer Freigabemail (der Versandschutz hält sie zurück).
  assert.doesNotMatch(erfolg, /per E-Mail/);
  assert.equal(await page.locator("#sp-state button, #sp-state a").count(), 0, "kein Anmeldeweg vor der Freigabe");
  assert.equal(calls.partnerRegister.length, 1);
  const body = calls.partnerRegister[0];
  assert.equal("acceptedAgreementVersion" in body, false, "keine Zustimmung zu einer Fassung");
  assert.equal(body.sponsorCode, "TESTAB23", "der Code des Partnerlinks geht mit");
  assert.equal(body.phone, "+49 30 123456");
  for (const k of ["isTest", "preliveTest", "prelive_test", "registrationMode"]) assert.equal(k in body, false, `${k} bestimmt nie der Client`);
  const st = await speicher(page);
  assert.equal(st.token, null, "kein Login nach dem Antrag");
  assert.equal(st.partner, null, "ohne Freigabe der Empfehlungslinks nichts im localStorage");
  await page.close();
});

test("9 — Testweg nur auf ausdrückliche Nennung: produktiver Modus ohne prüfbare Fassung bleibt geschlossen", async () => {
  const page = await browser.newPage();
  await setup(page, { config: { ...CONFIG_OFFEN, agreementVersion: null, agreement: null } });
  await page.goto(`${BASE}/partner-registrieren`, { waitUntil: "networkidle" });
  await page.waitForSelector("#sp-state");
  assert.match(await page.locator("#sp-state").innerText(), /Die Registrierung für Vertriebspartner ist derzeit nicht geöffnet./);
  assert.equal(await page.locator("#sp-form").count(), 0);
  assert.equal(await page.locator("#sp-prelive-notice").count(), 0);
  await page.close();
});

test("10 — leeres Absenden: jeder Fehler am Feld, Sammelhinweis, Fokus im ersten Feld, kein Request (UX-Paket 6)", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const calls = await setup(page);
  await page.goto(`${BASE}/partner-registrieren`, { waitUntil: "networkidle" });
  await page.waitForSelector("#sp-form");
  assert.equal(await page.locator("#sp-required-hint").innerText(), "Pflichtfelder sind mit * markiert.");
  // Der Hinweis steht vor dem ersten Feld.
  const [hinweis, feld] = await page.evaluate(() => ["#sp-required-hint", "#sp-name"]
    .map((s) => document.querySelector(s).getBoundingClientRect().top));
  assert.ok(hinweis < feld, "der Pflichtfeldhinweis steht nicht vor den Feldern");

  await page.locator("#sp-submit").click();
  await page.locator("#sp-check").waitFor({ state: "visible" });
  await page.waitForFunction(() => document.activeElement?.id === "sp-name");
  for (const [feldId, fehlerId] of [["#sp-name", "sp-name-error"], ["#sp-email", "sp-email-error"],
    ["#sp-password", "sp-password-error"], ["#sp-agreement", "sp-agreement-error"]]) {
    assert.equal(await page.locator(feldId).getAttribute("aria-invalid"), "true", `${feldId} nicht als fehlerhaft markiert`);
    assert.equal(await page.locator(feldId).getAttribute("aria-describedby"), fehlerId, `${feldId} verweist nicht auf seine Meldung`);
    assert.ok((await page.locator(`#${fehlerId}`).innerText()).trim().length > 0, `${fehlerId} ist leer`);
  }
  // Optionale Felder bleiben ohne Fehler.
  for (const optional of ["#sp-company", "#sp-phone"]) {
    assert.equal(await page.locator(optional).getAttribute("aria-invalid"), null);
  }
  assert.equal(calls.partnerRegister.length, 0, "ein unvollständiger Antrag wird nicht gesendet");
  // Eine Eingabe nimmt die Meldung ihres Felds zurück.
  await page.fill("#sp-name", "Petra Partner");
  assert.equal(await page.locator("#sp-name-error").count(), 0);
  assert.equal(await page.locator("#sp-name").getAttribute("aria-describedby"), null);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, "die Seite scrollt seitlich");
  await page.close();

  // Der erste Klick geht nicht verloren: bei 768 px liegt „Antrag stellen“ am
  // unteren Rand, das (automatisch fokussierte) Namensfeld meldet beim
  // Verlassen seinen Fehler — der Knopf darf sich zwischen Drücken und
  // Loslassen nicht verschieben (im Browser gemessen, UX-Paket 6).
  const tablet = await browser.newPage({ viewport: { width: 768, height: 1024 } });
  const anfragen = await setup(tablet);
  await tablet.goto(`${BASE}/partner-registrieren`, { waitUntil: "networkidle" });
  await tablet.waitForSelector("#sp-form");
  assert.equal(await tablet.evaluate(() => document.activeElement?.id), "sp-name");
  await tablet.locator("#sp-submit").click();
  await tablet.locator("#sp-check").waitFor({ state: "visible", timeout: 5000 });
  await tablet.waitForFunction(() => document.activeElement?.id === "sp-name");
  assert.ok(await tablet.locator(".auth-field-error").count() >= 4, "nicht alle Pflichtfehler stehen am Feld");
  assert.equal(anfragen.partnerRegister.length, 0);
  await tablet.close();
});

const refSchluessel = (page) => page.evaluate(() => [localStorage, sessionStorage]
  .flatMap((s) => Object.keys(s)).filter((k) => k.startsWith("ce_ref_")));

test("11 — Ablehnung: nichts im Speicher, Zuordnung im selben Besuch, nach einem Neuladen keine", async () => {
  const page = await browser.newPage();
  const calls = await setup(page);
  await page.goto(`${BASE}/register?ref=ABCDEFGH`, { waitUntil: "networkidle" });
  const hinweis = page.locator("#auth-referral");
  await hinweis.waitFor({ state: "visible" });
  assert.match(await hinweis.innerText(), /ordnen wir Ihr Konto dem Vertriebspartner zu, der Sie zuerst empfohlen hat/);
  assert.match(await hinweis.innerText(), /bis zu 30 Tage/);
  assert.deepEqual(await refSchluessel(page), [], "die Freigabe allein speichert nichts");
  await hinweis.getByRole("button", { name: "Nicht speichern", exact: true }).click();
  await page.waitForFunction(() => /Sie gilt nur für diesen Besuch\./.test(document.querySelector("#auth-referral-status")?.textContent || ""));
  assert.deepEqual(await refSchluessel(page), []);
  await kundenformularAbsenden(page);
  await page.waitForFunction(() => document.querySelector(".auth-alert-success") !== null);
  assert.equal(calls.register[0].referralCode, "ABCDEFGH", "im selben Besuch bleibt die Zuordnung");
  await page.close();

  const spaeter = await browser.newPage();
  await setup(spaeter);
  await spaeter.goto(`${BASE}/register?ref=ABCDEFGH`, { waitUntil: "networkidle" });
  await spaeter.locator("#auth-referral").waitFor({ state: "visible" });
  await spaeter.reload({ waitUntil: "networkidle" });
  await spaeter.waitForSelector("#reg-name");
  assert.equal(await spaeter.locator("#auth-referral").count(), 0, "ohne Einwilligung überlebt der Code kein Neuladen");
  assert.deepEqual(await refSchluessel(spaeter), []);
  await spaeter.close();
});

test("12 — Einwilligung, späterer Besuch ohne Link, Widerruf: beide Schlüssel sind gelöscht", async () => {
  const kontext = await browser.newContext();
  const page = await kontext.newPage();
  const calls = await setup(page);
  await page.goto(`${BASE}/partner-registrieren?ref=WXYZ6789`, { waitUntil: "networkidle" });
  await empfehlungSpeichern(page, "ce_ref_partner_v1");
  await page.goto(`${BASE}/register?ref=ABCDEFGH`, { waitUntil: "networkidle" });
  const speichern = page.locator("#auth-referral").getByRole("button", { name: "Empfehlung speichern", exact: true });
  await speichern.waitFor({ state: "visible" });
  await speichern.click();
  await page.waitForFunction(() => localStorage.getItem("ce_ref_customer_v1") !== null);

  // Späterer Besuch: eine neue Seite ohne Link im selben Browser.
  const spaeter = await kontext.newPage();
  const spaeterCalls = await setup(spaeter);
  await spaeter.goto(`${BASE}/register`, { waitUntil: "networkidle" });
  const hinweis = spaeter.locator("#auth-referral");
  await hinweis.waitFor({ state: "visible" });
  assert.match(await hinweis.innerText(), /Ihr Browser speichert die Empfehlung bis zu 30 Tage\./);
  await hinweis.getByRole("button", { name: "Nicht mehr speichern", exact: true }).click();
  await spaeter.waitForFunction(() => document.querySelector("#auth-referral-status")?.textContent === "Die gespeicherte Empfehlung ist gelöscht.");
  assert.deepEqual(await refSchluessel(spaeter), [], "der Widerruf löscht beide Arten");
  assert.equal(await hinweis.getByRole("button").count(), 0);
  await kundenformularAbsenden(spaeter);
  await spaeter.waitForFunction(() => document.querySelector(".auth-alert-success") !== null);
  assert.equal("referralCode" in spaeterCalls.register[0], false, "nach dem Widerruf wird nichts mehr übermittelt");
  assert.equal("referralCandidates" in spaeterCalls.register[0], false);
  assert.equal(calls.register.length, 0);
  await kontext.close();
});

test("13 — der Hinweis bei 390 und 1440 Breite: per Tastatur bedienbar, gleich große Wahlen, kein Überlauf", async () => {
  const bilder = process.env.CE_REF_BILDER;
  for (const width of [390, 1440]) {
    for (const [pfad, name] of [["/register?ref=ABCDEFGH", "kunde"], ["/partner-registrieren?ref=WXYZ6789", "partner"]]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await setup(page);
      await page.goto(`${BASE}${pfad}`, { waitUntil: "networkidle" });
      const hinweis = page.locator("#auth-referral");
      await hinweis.waitFor({ state: "visible" });
      if (bilder) await page.screenshot({ path: path.join(bilder, `empfehlung-${name}-${width}-frage.png`), fullPage: true });
      const knoepfe = await hinweis.getByRole("button").evaluateAll((liste) => liste.map((b) => {
        const s = getComputedStyle(b);
        return { h: b.getBoundingClientRect().height, farbe: s.color, grund: s.backgroundColor, rand: s.borderColor };
      }));
      assert.equal(knoepfe.length, 2);
      assert.deepEqual({ ...knoepfe[0], h: 0 }, { ...knoepfe[1], h: 0 }, "keine Wahl ist hervorgehoben");
      for (const k of knoepfe) assert.ok(k.h >= 44, `Trefferfläche ${k.h}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= width, "seitlicher Überlauf");

      await hinweis.getByRole("button", { name: "Empfehlung speichern", exact: true }).focus();
      await page.keyboard.press("Enter");
      await hinweis.getByRole("button", { name: "Nicht mehr speichern", exact: true }).waitFor({ state: "visible" });
      assert.equal(await page.evaluate(() => document.activeElement?.id), "auth-referral", "der Fokus bleibt am Hinweis");
      if (bilder) await page.screenshot({ path: path.join(bilder, `empfehlung-${name}-${width}-gespeichert.png`), fullPage: true });
      await page.close();
    }
  }
});
