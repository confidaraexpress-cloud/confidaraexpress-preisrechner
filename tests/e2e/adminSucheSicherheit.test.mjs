// tests/e2e/adminSucheSicherheit.test.mjs — Admin-App (Betreiberauftrag 2026-11-22, D4/D7): die Suche über alle
// Kunden, Sendungen und Rechnungen, die Sicherheitsseite mit angemeldeten Geräten, die Passkey-Bestätigung kritischer
// Aktionen (428 STEP_UP_REQUIRED / PASSKEY_SETUP_REQUIRED) und die untere Leiste am Telefon.
//
// Alle Antworten kommen aus der Attrappe — kein Backend, kein Providercall, keine echte Sitzung. Die Felder folgen
// dem Vertrag von BE-1 (routes/admin/search.js, routes/auth.js /auth/security und /auth/sessions).
// Run: node --test tests/e2e/adminSucheSicherheit.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { generateKeyPairSync } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5498, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const ADMIN = { id: 1, email: "anna.admin@confidaraexpress.de", company_name: "ConfidaraExpress GmbH",
  name: "Anna Admin", role: "admin", status: "approved", country: "DE" };

const SUCHE = {
  types: ["customers", "shipments", "invoices"],
  customers: [
    { id: 311, customerNumber: "CE-K-10030", status: "approved", company: "Muster Logistik GmbH", name: "Max Mustermann",
      email: "einkauf@muster-logistik.de" },
    { id: 318, customerNumber: "CE-K-10031", status: "pending", company: "Musterhaus Möbel KG", name: "Erika Muster",
      email: "versand@musterhaus-moebel.de" },
  ],
  shipments: [
    { id: 90412, status: "booked", carrier: "DHL", fromCountry: "DE", toCountry: "AT", createdAt: "2026-11-20T09:12:00.000Z",
      orderConfirmationNumber: "CE-AB26-00042", businessOrderNumber: null, maskedTrackingNumber: "••••4471",
      isTestBooking: false, customerCompany: "Muster Logistik GmbH", customerNumber: "CE-K-10030", matchedBy: "tracking" },
    { id: 90377, status: "delivered", carrier: "UPS", fromCountry: "DE", toCountry: "DE", createdAt: "2026-11-18T14:40:00.000Z",
      orderConfirmationNumber: "CE-AB26-00077", businessOrderNumber: "PO-7781", maskedTrackingNumber: "••••0193",
      isTestBooking: true, customerCompany: "Muster Logistik GmbH", customerNumber: "CE-K-10030", matchedBy: "business_order" },
  ],
  invoices: [
    { id: 5521, invoiceNumber: "RE-2026-0001", documentType: "invoice", status: "unpaid", grossAmount: "1249.90",
      currency: "EUR", createdAt: "2026-11-01T06:00:00.000Z", isProductive: true, customerCompany: "Muster Logistik GmbH",
      customerNumber: "CE-K-10030" },
  ],
};
const NUR_SENDUNGEN = { types: ["shipments"], customers: [], shipments: SUCHE.shipments, invoices: [] };

const PASSKEY = { id: "pk-1", name: "Laptop Büro", synced: false, createdAt: "2026-11-22T07:00:00.000Z", lastUsedAt: null };
const OHNE_PASSKEY = { passkeys: [], recoveryCodesRemaining: 0, passkeyRequired: false,
  session: { secondFactor: false, method: "password", stepUpUntil: null } };
const MIT_PASSKEY = { passkeys: [PASSKEY], recoveryCodesRemaining: 8, passkeyRequired: false,
  session: { secondFactor: true, method: "passkey", stepUpUntil: null } };
// Nur, was der Server technisch erfasst (Browser/System aus dem User-Agent, Kanal, Anmeldeweg, Zeiten) — der dritte
// Eintrag hat keinen erkannten Browser und darf keinen erfundenen Gerätenamen bekommen.
const SITZUNGEN = { sessions: [
  { id: "s-2", current: false, device: "Safari auf iPhone", channel: "admin", method: "password",
    originHost: "admin.confidaraexpress.de", issuedAt: "2026-11-21T16:05:00.000Z", expiresAt: "2026-11-22T04:05:00.000Z" },
  { id: "s-1", current: true, device: "Chrome unter Windows", channel: "admin", method: "passkey",
    originHost: "admin.confidaraexpress.de", issuedAt: "2026-11-22T07:41:00.000Z", expiresAt: "2026-11-22T19:41:00.000Z" },
  { id: "s-3", current: false, device: null, channel: "admin", method: "password",
    originHost: null, issuedAt: "2026-11-20T08:00:00.000Z", expiresAt: "2026-11-20T20:00:00.000Z" },
] };
const OPTIONEN = { options: { challenge: "ZTJlLWNoYWxsZW5nZQ", rpId: "confidaraexpress.de", timeout: 60000,
  userVerification: "required", allowCredentials: [{ id: "cGstMQ", type: "public-key" }] } };

let server, browser;

async function setup(page, { security = OHNE_PASSKEY, search = SUCHE, searchStatus = 200, regenerate = null } = {}) {
  const state = { search: [], regenerate: 0, stepUpOptions: 0, stepUpVerify: 0, other: [] };
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/kundenbereich")) return json({ user: ADMIN });
    if (p.endsWith("/auth/security")) return json(security);
    if (p.endsWith("/auth/sessions")) return json(SITZUNGEN);
    if (p.endsWith("/admin/search")) {
      // Der Begriff kommt nur im Body (POST); eine Adresse mit Suchtext gälte hier als Fehler.
      assert.equal(`${req.method()} ${url.search}`, "POST ");
      const body = req.postDataJSON();
      state.search.push(body);
      if (searchStatus !== 200) return json({ error: "Interner Fehler" }, searchStatus);
      return json(typeof search === "function" ? search(body) : search);
    }
    if (p.endsWith("/auth/recovery-codes/regenerate") && req.method() === "POST") {
      state.regenerate += 1;
      return regenerate ? json(regenerate[1], regenerate[0]) : json({ recoveryCodes: ["AAAA-BBBB-CCCC"] });
    }
    if (p.endsWith("/auth/step-up/options")) { state.stepUpOptions += 1; return json(OPTIONEN); }
    if (p.endsWith("/auth/step-up/verify")) { state.stepUpVerify += 1; return json({ ok: true }); }
    state.other.push(p);
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  return state;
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
  if (server) stopDevServer(server, "SIGKILL");
});

const SUCH_ADRESSE = /\/admin\/suche\?s=[0-9a-f]{16}$/;
async function suchen(page, begriff) {
  await page.goto(`${BASE}/admin/suche`, { waitUntil: "networkidle" });
  const feld = page.locator('form[role="search"] input[type="search"]');
  await feld.fill(begriff);
  await feld.press("Enter");
}

test("1 — Suche: Kennung und Bereich stehen in der Adresse, der Begriff nie, der Bereich filtert serverseitig, Treffer führen zur Detailseite", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setup(page, { search: (body) => (body.types === "shipments" ? NUR_SENDUNGEN : SUCHE) });
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  // Der Einstieg steht im Kopf der Übersicht.
  await page.locator("#adm-suche-start").click();
  await page.waitForURL(`${BASE}/admin/suche`);
  const feld = page.locator('form[role="search"] input[type="search"]');
  await feld.waitFor({ state: "visible" });

  // Ein Zeichen: Hinweis, keine Anfrage.
  await feld.fill("m");
  await feld.press("Enter");
  await page.getByText("Bitte geben Sie mindestens 2 Zeichen ein.").waitFor({ state: "visible" });
  assert.equal(state.search.length, 0, "ein zu kurzer Begriff darf keine Suchanfrage auslösen");

  await feld.fill("muster");
  await feld.press("Enter");
  await page.waitForURL(SUCH_ADRESSE);
  await page.locator(".adm-suche-treffer").first().waitFor({ state: "visible" });
  assert.deepEqual(state.search, [{ q: "muster" }], "ohne Bereich sucht die Seite über alle Bereiche");
  const gruppen = await page.locator(".adm-suche-gruppe").evaluateAll((els) => els.map((e) => e.querySelectorAll(".adm-suche-treffer").length));
  assert.deepEqual(gruppen, [2, 2, 1], "Kunden, Sendungen, Rechnungen");
  const text = await page.locator(".adm-suche-gruppe").allInnerTexts();
  assert.ok(text.join(" ").includes("CE-AB26-00042"));
  assert.ok(text.join(" ").includes("••••4471"), "die Trackingnummer bleibt maskiert");
  assert.ok(text[1].includes("Testbuchung"), "die Testbuchung ist gekennzeichnet");
  assert.ok(text[2].includes("RE-2026-0001") && /1\.249,90\s€/.test(text[2]), `Rechnung ohne Nummer oder Betrag: ${text[2]}`);

  // Bereich „Sendungen“: Adresse, Zustand und Anfrage tragen ihn.
  await page.locator(".adm-suche-bereich", { hasText: "Sendungen" }).click();
  await page.waitForURL(/\/admin\/suche\?s=[0-9a-f]{16}&bereich=sendungen$/);
  await page.locator('.adm-suche-bereich[aria-pressed="true"]', { hasText: "Sendungen" }).waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".adm-suche-gruppe").length === 1);
  assert.deepEqual(state.search.at(-1), { q: "muster", types: "shipments" });

  // Ein Treffer führt zur bestehenden Detailseite; Zurück zeigt dieselbe Suche.
  await page.locator('a.adm-suche-treffer[href="/admin/shipments/90412"]').click();
  await page.waitForURL(`${BASE}/admin/shipments/90412`);
  await page.goBack();
  await page.locator('a.adm-suche-treffer[href="/admin/shipments/90412"]').waitFor();
  assert.equal(await feld.inputValue(), "muster");

  // Bewusste Verhaltensänderung (2026-12-30): Neuladen behält den Bereich, der Begriff wird nirgends gespeichert.
  const vorher = state.search.length;
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForURL(`${BASE}/admin/suche?bereich=sendungen`);
  await page.locator('.adm-suche-bereich[aria-pressed="true"]', { hasText: "Sendungen" }).waitFor();
  assert.equal(await feld.inputValue(), "");
  await page.getByText("Suchbegriffe werden nicht gespeichert. Bitte geben Sie den Begriff erneut ein.").waitFor();
  assert.equal(state.search.length, vorher, "ohne Begriff keine Anfrage");
  await page.close();
});

test("2 — Suche: Serverfehler und Drosselung mit neutralem Text, „Erneut suchen“ fragt erneut", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setup(page, { searchStatus: 500 });
  await suchen(page, "muster");
  await page.getByText("Die Suche ist momentan nicht möglich. Bitte versuchen Sie es erneut.").waitFor({ state: "visible" });
  assert.doesNotMatch(await page.locator("main").innerText(), /Interner Fehler/, "kein Rohfehler des Servers");
  const vorher = state.search.length;
  const erneut = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith("/admin/search"));
  await page.getByRole("button", { name: "Erneut suchen" }).click();
  await erneut;
  assert.equal(state.search.length, vorher + 1, "„Erneut suchen“ hat nicht erneut gefragt");
  await page.close();

  const gedrosselt = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await setup(gedrosselt, { searchStatus: 429 });
  await suchen(gedrosselt, "muster");
  await gedrosselt.getByText("Zu viele Suchanfragen. Bitte warten Sie einen Moment.").waitFor({ state: "visible" });
  await gedrosselt.close();

  // Ein Server ohne diese Suche (404): verständlicher Hinweis, genau eine Anfrage, kein Ausweichen auf eine Adresse.
  const aelter = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const alt = await setup(aelter, { searchStatus: 404 });
  await suchen(aelter, "muster");
  await aelter.getByText("Die Suche ist gerade nicht verfügbar. Bitte öffnen Sie solange die Listen Kunden, Sendungen oder Rechnungen.").waitFor();
  assert.equal(alt.search.length, 1);
  await aelter.close();
});

test("3 — 390 px: untere Leiste mit vier Bereichen und „Mehr“, Suche oben, aktiver Bereich mit aria-current, kein seitliches Scrollen", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await setup(page);
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  const leiste = page.locator("nav.adm-tabs");
  await leiste.waitFor({ state: "visible" });
  const eintraege = await leiste.locator(".adm-tab").evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { text: e.innerText.trim(), links: r.left, rechts: r.right, hoehe: r.height, breite: r.width, unten: r.bottom,
      aktuell: e.getAttribute("aria-current") };
  }));
  assert.deepEqual(eintraege.map((e) => e.text), ["Übersicht", "Sendungen", "Kunden", "Rechnungen", "Mehr"]);
  for (const e of eintraege) {
    assert.ok(e.links >= 0 && e.rechts <= 390, `„${e.text}“ liegt außerhalb des Bildschirms`);
    assert.ok(e.hoehe >= 44 && e.breite >= 44, `„${e.text}“ ist kleiner als 44 px`);
    assert.ok(Math.abs(e.unten - 844) <= 1, `„${e.text}“ steht nicht am unteren Rand (${e.unten})`);
  }
  assert.equal(eintraege[0].aktuell, "page");

  // Titel und Suche stehen genau einmal: oben die Marke, solange die Überschrift zu sehen ist, danach der Titel.
  const titel = () => page.locator(".adm-topbar-title");
  await page.locator("main.adm-main h1").waitFor({ state: "visible" });
  assert.equal(await titel().count(), 0, "„Übersicht“ steht doppelt");
  assert.equal(await page.locator("#adm-suche-start").isVisible(), false, "die Suche steht doppelt");
  assert.equal(await page.locator(".adm-topbar a.adm-topbar-suche").isVisible(), true, "keine Suche");
  await page.locator("#adm-diag").evaluate((el) => el.scrollIntoView({ block: "end", behavior: "instant" }));
  await titel().waitFor({ state: "visible" });
  assert.equal((await titel().innerText()).trim(), "Übersicht");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await titel().waitFor({ state: "detached" });

  await leiste.locator(".adm-tab", { hasText: "Kunden" }).click();
  await page.waitForURL(`${BASE}/admin/users`);
  await leiste.locator('.adm-tab[aria-current="page"]', { hasText: "Kunden" }).waitFor();

  await page.locator(".adm-topbar a.adm-topbar-suche").click();
  await page.waitForURL(`${BASE}/admin/suche`);
  // React Router 7 wechselt in einer Transition: die Adresse steht vor dem Inhalt — erst die Suchseite abwarten.
  await page.locator(".adm-suche .adm-suche-form").waitFor({ state: "visible" });
  assert.equal(await leiste.locator('.adm-tab[aria-current="page"]').count(), 0, "die Suche ist kein Bereich der Leiste");
  assert.equal(await page.locator(".adm-topbar a.adm-topbar-suche").count(), 0, "auf der Suchseite steht die Suche doppelt");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, "die Seite scrollt seitlich");
  // Das Suchfeld ist am Telefon mindestens 16 px groß (kein Zoom beim Fokus).
  const schrift = await page.locator(".adm-suche-input").evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  assert.ok(schrift >= 16, `Suchfeld mit ${schrift} px`);
  // Nichts verschwindet hinter der Leiste: der Hauptbereich hält unten mindestens ihre Höhe frei.
  const frei = await page.locator("main.adm-main").evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
  assert.ok(frei >= 56, `Hauptbereich hält unten nur ${frei} px frei`);
  await page.close();
});

test("4 — Sicherheit: Hinweis ohne Passkey, Geräte nur mit erfassten Angaben, kurzer Weg im niedrigen Fenster", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await setup(page, { security: OHNE_PASSKEY });
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  const hinweis = page.locator("#adm-passkey-hinweis");
  await hinweis.waitFor({ state: "visible" });
  assert.match(await hinweis.innerText(), /Die biometrische Prüfung bleibt auf Ihrem Gerät\./);
  // 1440 × 900: die Identitätszeile führt zur Sicherheit, der kurze Weg bleibt ausgeblendet.
  assert.equal(await page.locator("a.adm-identity-link").isVisible(), true);
  assert.equal(await page.locator("a.adm-foot-sicherheit").isVisible(), false);
  await hinweis.getByRole("link", { name: "Passkey einrichten" }).click();
  await page.waitForURL(`${BASE}/admin/sicherheit`);

  const geraete = page.locator(".ce-geraet");
  await geraete.first().waitFor({ state: "visible" });
  const zeilen = await geraete.allInnerTexts();
  assert.equal(zeilen.length, 3);
  assert.match(zeilen[0], /Chrome unter Windows[\s\S]*Dieses Gerät/, "die aktuelle Sitzung steht zuerst und ist markiert");
  assert.match(zeilen[1], /Safari auf iPhone/);
  assert.match(zeilen[2], /Browser nicht erkannt/, "ein nicht erkannter Browser bekommt keinen erfundenen Namen");
  assert.equal(await page.getByRole("button", { name: "Auf allen Geräten abmelden" }).count(), 1);
  await page.close();

  // 1366 × 768: ohne Identitätszeile steht „Sicherheit“ neben „Zum Kundenbereich“, „Abmelden“ neben der Bewegung —
  // zwei Zeilen wie zuvor, keine zusätzliche Höhe, nichts über den Rand.
  const niedrig = await browser.newPage({ viewport: { width: 1366, height: 768 } });
  await setup(niedrig, { security: MIT_PASSKEY });
  await niedrig.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  const kurz = niedrig.locator("a.adm-foot-sicherheit");
  await kurz.waitFor({ state: "visible" });
  assert.equal(await niedrig.locator("a.adm-identity-link").isVisible(), false);
  const fuss = await niedrig.evaluate(() => {
    const seite = document.querySelector(".adm-side").getBoundingClientRect();
    return [...document.querySelectorAll(".adm-side-foot > *")].filter((e) => e.offsetParent !== null).map((e) => {
      const r = e.getBoundingClientRect();
      return { text: e.innerText.trim(), zeile: Math.round(r.top + r.height / 2), drin: r.left >= seite.left && r.right <= seite.right };
    });
  });
  assert.deepEqual(fuss.map((f) => f.text), ["Zum Kundenbereich", "Sicherheit", "Abmelden", "Bewegung anhalten"]);
  assert.ok(fuss.every((f) => f.drin), "ein Fußeintrag ragt aus der Leiste");
  assert.equal(new Set(fuss.map((f) => f.zeile)).size, 2, `der Fuß hat nicht genau zwei Zeilen: ${JSON.stringify(fuss)}`);
  assert.equal(fuss[0].zeile, fuss[1].zeile, "„Sicherheit“ steht nicht neben „Zum Kundenbereich“");
  assert.equal(await niedrig.evaluate(() => { const n = document.querySelector(".adm-nav"); return n.scrollHeight > n.clientHeight + 1; }), false,
    "die Navigation scrollt im niedrigen Fenster");
  // Mit Passkey erscheint kein Hinweis.
  await niedrig.waitForTimeout(300);
  assert.equal(await niedrig.locator("#adm-passkey-hinweis").count(), 0);
  await kurz.click();
  await niedrig.waitForURL(`${BASE}/admin/sicherheit`);
  // aria-current folgt dem abgeschlossenen Wechsel (Transition), nicht schon der Adresse.
  await niedrig.locator('a.adm-foot-sicherheit[aria-current="page"]').waitFor();
  await niedrig.close();
});

test("5 — Passkey-Bestätigung: 428 öffnet sie; Abbrechen führt die Aktion nicht aus und wiederholt sie nicht", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setup(page, { security: MIT_PASSKEY,
    regenerate: [428, { error: "Bestätigung erforderlich", code: "STEP_UP_REQUIRED" }] });
  await page.goto(`${BASE}/admin/sicherheit`, { waitUntil: "networkidle" });
  await page.locator("#adm-codes-erneuern").click();
  await page.locator("#adm-codes-bestaetigen").click();
  const dialog = page.locator('[role="dialog"]', { hasText: "Aktion bestätigen" });
  await dialog.waitFor({ state: "visible" });
  assert.equal(await dialog.locator("#adm-stepup-bestaetigen").innerText(), "Mit Passkey bestätigen");
  await dialog.getByRole("button", { name: "Abbrechen" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.getByText("Die Aktion wurde nicht bestätigt und deshalb nicht ausgeführt.").first().waitFor({ state: "visible" });
  assert.equal(state.regenerate, 1, "die Aktion wurde nach dem Abbruch wiederholt");
  assert.equal(state.stepUpVerify, 0, "ohne Bestätigung keine Prüfung");
  assert.equal(await page.locator("#adm-codes-neu").count(), 0, "ohne Bestätigung keine neuen Codes");
  await page.close();
});

test("6 — Passkey fehlt für eine kritische Aktion (428 PASSKEY_SETUP_REQUIRED): Hinweis auf der Sicherheitsseite, keine Abmeldung", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setup(page, { security: MIT_PASSKEY,
    regenerate: [428, { error: "Passkey erforderlich", code: "PASSKEY_SETUP_REQUIRED" }] });
  await page.goto(`${BASE}/admin/sicherheit`, { waitUntil: "networkidle" });
  await page.locator("#adm-codes-erneuern").click();
  await page.locator("#adm-codes-bestaetigen").click();
  await page.getByText("Für diese Aktion ist ein Passkey erforderlich. Bitte richten Sie zuerst einen Passkey ein.").waitFor({ state: "visible" });
  assert.equal(new URL(page.url()).pathname, "/admin/sicherheit");
  assert.equal(state.regenerate, 1);
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-token", "die Sitzung blieb nicht bestehen");
  await page.close();
});

test("7 — Anmeldung mit Wiederherstellungscode: auch mit Deep Link landet sie auf „Sicherheit“ und zeigt den Hinweis zum letzten Code", async () => {
  // Sicherheitsprüfung FE-1, B1: der Hinweis „letzter Code verwendet“ darf nicht auf einer Seite enden, die ihn nicht zeigt.
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const state = { recovery: [] };
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/auth/admin-login/recovery")) { state.recovery.push(req.postDataJSON()); return json({ token: "e2e-token-neu", recoveryCodesRemaining: 0 }); }
    if (p.endsWith("/auth/admin-login")) {
      return json({ secondFactorRequired: true, loginTicket: "LT-0123456789abcdefghijklmnop", recoveryAvailable: true,
        passkeyOptions: OPTIONEN.options });
    }
    if (p.endsWith("/kundenbereich")) return json({ user: ADMIN });
    if (p.endsWith("/auth/security")) return json({ ...MIT_PASSKEY, recoveryCodesRemaining: 0 });
    if (p.endsWith("/auth/sessions")) return json(SITZUNGEN);
    return json({});
  });
  // Ohne Sitzung auf eine Detailseite: der Routenschutz merkt sich das Ziel und schickt zur Anmeldung.
  await page.goto(`${BASE}/admin/invoices/5521`, { waitUntil: "domcontentloaded" });
  await page.waitForURL((u) => u.pathname === "/admin/login");
  await page.getByLabel("E-Mail-Adresse", { exact: true }).fill("anna.admin@confidaraexpress.de");
  await page.getByLabel("Passwort", { exact: true }).fill("Sicheres-Admin-Passwort-2026");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.getByRole("button", { name: "Wiederherstellungscode verwenden" }).click();
  await page.getByLabel("Wiederherstellungscode", { exact: true }).fill("AAAA-BBBB-CCCC");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/admin/sicherheit");
  await page.getByText("Sie haben Ihren letzten Wiederherstellungscode verwendet.", { exact: false }).first().waitFor({ state: "visible" });
  assert.equal(state.recovery.length, 1);
  assert.equal(state.recovery[0].loginTicket, "LT-0123456789abcdefghijklmnop");
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-token-neu");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein seitliches Scrollen");
  await page.close();
});

test("8 — Pflichtschalter ohne Passkey: die Anmeldung führt auch mit Deep Link zur Einrichtung, nicht zum gemerkten Ziel", async () => {
  // Gleiche Ursache wie 7: die Weiterleitung beim Rendern nahm immer das gemerkte Ziel und überschrieb „Sicherheit“.
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/auth/admin-login")) return json({ token: "e2e-token-pflicht", passkeySetupRequired: true });
    if (p.endsWith("/kundenbereich")) return json({ user: ADMIN });
    if (p.endsWith("/auth/security")) return json(OHNE_PASSKEY);
    if (p.endsWith("/auth/sessions")) return json(SITZUNGEN);
    return json({});
  });
  await page.goto(`${BASE}/admin/invoices/5521`, { waitUntil: "domcontentloaded" });
  await page.waitForURL((u) => u.pathname === "/admin/login");
  await page.getByLabel("E-Mail-Adresse", { exact: true }).fill("anna.admin@confidaraexpress.de");
  await page.getByLabel("Passwort", { exact: true }).fill("Sicheres-Admin-Passwort-2026");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.locator(".adm-sicherheit-pflicht").waitFor({ state: "visible" });
  assert.equal(new URL(page.url()).pathname, "/admin/sicherheit");
  await page.close();
});

/* ── Warten auf den Passkey (Vorfall 2026-12-23) ─────────────────────────────────────────────────────────────────────
   Zwei Fälle: Die Bestätigung selbst bleibt aus (Fälle 9, 11, 12), oder eine Passwort-Manager-Erweiterung überdeckt
   navigator.credentials (Fall 13). Diese Attrappe hier antwortet nie und beachtet auch kein Abbruchsignal; die spätere Antwort lässt sich auslösen. */
const anfrageBleibtHaengen = () => {
  window.__anfragen = 0;
  CredentialsContainer.prototype.get = function () {
    window.__anfragen += 1;
    return new Promise((fertig) => {
      const puffer = () => new Uint8Array([1, 2, 3]).buffer;
      window.__spaeteAntwort = () => fertig({ id: "cGstMQ", rawId: puffer(), type: "public-key",
        response: { clientDataJSON: puffer(), authenticatorData: puffer(), signature: puffer(), userHandle: null } });
    });
  };
};

async function anmeldungMitPasskey(page, { optionen = OPTIONEN.options } = {}) {
  const state = { passkey: [], recovery: [] };
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/auth/admin-login/passkey")) { state.passkey.push(req.postDataJSON()); return json({ token: "e2e-token-passkey" }); }
    if (p.endsWith("/auth/admin-login/recovery")) { state.recovery.push(req.postDataJSON()); return json({ token: "e2e-token-code", recoveryCodesRemaining: 7 }); }
    if (p.endsWith("/auth/admin-login")) {
      return json({ secondFactorRequired: true, loginTicket: "LT-0123456789abcdefghijklmnop", recoveryAvailable: true, passkeyOptions: optionen });
    }
    if (p.endsWith("/kundenbereich")) return json({ user: ADMIN });
    if (p.endsWith("/auth/security")) return json({ ...MIT_PASSKEY, recoveryCodesRemaining: 7 });
    if (p.endsWith("/auth/sessions")) return json(SITZUNGEN);
    return json({});
  });
  return state;
}

async function bisZumPasskey(page, basis = BASE) {
  await page.goto(`${basis}/admin/login`, { waitUntil: "domcontentloaded" });
  await page.getByLabel("E-Mail-Adresse", { exact: true }).fill("anna.admin@confidaraexpress.de");
  await page.getByLabel("Passwort", { exact: true }).fill("Sicheres-Admin-Passwort-2026");
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.getByRole("button", { name: "Mit Passkey bestätigen" }).waitFor({ state: "visible" });
}

/** Virtueller Authenticator des Browsers mit dem Passkey „pk-1“ für localhost. */
async function virtuellerAuthenticator(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: { protocol: "ctap2", transport: "internal",
    hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } });
  const schluessel = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "der" }).toString("base64");
  await cdp.send("WebAuthn.addCredential", { authenticatorId, credential: { credentialId: Buffer.from("pk-1").toString("base64"),
    isResidentCredential: false, rpId: "localhost", privateKey: schluessel, signCount: 0 } });
}

test("9 — Anmeldung, die Passkey-Anfrage bleibt hängen: Hinweis, Abbruch, neuer Versuch und Wiederherstellungscode gehen", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  await page.addInitScript(anfrageBleibtHaengen);
  const state = await anmeldungMitPasskey(page);
  await bisZumPasskey(page);
  const knopf = page.getByRole("button", { name: "Mit Passkey bestätigen" });
  const hinweis = page.getByText("Kein Bestätigungsfenster zu sehen?", { exact: false });

  await knopf.click();
  await page.getByRole("button", { name: "Warte auf Bestätigung …" }).waitFor({ state: "visible" });
  const abbrechen = page.getByRole("button", { name: "Bestätigung abbrechen" });
  await abbrechen.waitFor({ state: "visible" });
  assert.equal(await hinweis.count(), 0, "der Hinweis erscheint erst nach einigen Sekunden");
  await hinweis.waitFor({ state: "visible", timeout: 15000 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein seitliches Scrollen");

  await abbrechen.click();
  await knopf.waitFor({ state: "visible" });
  assert.equal(await knopf.isEnabled(), true);
  await page.waitForFunction(() => document.activeElement?.textContent?.includes("Mit Passkey bestätigen"));
  assert.equal(await page.locator(".auth-admin-meldung--fehler").count(), 0, "ein selbst gewählter Abbruch ist kein Fehler");

  // Neuer Versuch, dann Wechsel zum Code mitten im Warten: früher blieb „Anmelden“ hier gesperrt.
  await knopf.click();
  await abbrechen.waitFor({ state: "visible" });
  assert.equal(await page.evaluate(() => window.__anfragen), 2);
  await page.getByRole("button", { name: "Wiederherstellungscode verwenden" }).click();
  await page.getByLabel("Wiederherstellungscode", { exact: true }).fill("AAAA-BBBB-CCCC-DDDD");
  // Antwortet die Erweiterung jetzt doch noch, darf daraus keine Anmeldung mehr werden.
  await page.evaluate(() => window.__spaeteAntwort());
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  await page.waitForURL((u) => u.pathname === "/admin/sicherheit");
  assert.equal(state.recovery.length, 1);
  assert.equal(state.passkey.length, 0, "eine verspätete Passkey-Antwort wurde gesendet");
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-token-code");
  await page.close();
});

test("10 — Anmeldung mit Passkey: ein echter (virtueller) Authenticator bestätigt, die Antwort geht mit dem Ticket an den Server", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await virtuellerAuthenticator(page);
  const state = await anmeldungMitPasskey(page, { optionen: { ...OPTIONEN.options, rpId: "localhost" } });
  // Passkeys brauchen einen Hostnamen, keine IP-Adresse.
  await bisZumPasskey(page, `http://localhost:${PORT}`);
  await page.getByRole("button", { name: "Mit Passkey bestätigen" }).click();
  await page.waitForURL((u) => u.pathname === "/admin");
  assert.equal(state.passkey.length, 1);
  assert.equal(state.passkey[0].loginTicket, "LT-0123456789abcdefghijklmnop");
  assert.equal(state.passkey[0].response.id, "cGstMQ");
  const daten = JSON.parse(Buffer.from(state.passkey[0].response.response.clientDataJSON, "base64url").toString("utf8"));
  assert.equal(daten.type, "webauthn.get");
  assert.equal(daten.challenge, OPTIONEN.options.challenge);
  assert.ok(state.passkey[0].response.response.signature.length > 40);
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), "e2e-token-passkey");
  await page.close();
});

test("11 — Bestätigung kritischer Aktionen, die Passkey-Anfrage bleibt hängen: „Abbrechen“ und Escape gehen, die Aktion läuft nicht", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(anfrageBleibtHaengen);
  const state = await setup(page, { security: MIT_PASSKEY,
    regenerate: [428, { error: "Bestätigung erforderlich", code: "STEP_UP_REQUIRED" }] });
  await page.goto(`${BASE}/admin/sicherheit`, { waitUntil: "networkidle" });
  const dialog = page.locator('[role="dialog"]', { hasText: "Aktion bestätigen" });
  for (const [n, schliessen] of [[1, () => dialog.getByRole("button", { name: "Abbrechen" }).click()], [2, () => page.keyboard.press("Escape")]]) {
    await page.locator("#adm-codes-erneuern").click();
    await page.locator("#adm-codes-bestaetigen").click();
    await dialog.waitFor({ state: "visible" });
    await dialog.locator("#adm-stepup-bestaetigen").click();
    await page.waitForFunction((z) => window.__anfragen === z, n);
    await dialog.getByRole("button", { name: "Warte auf Bestätigung …" }).click();
    assert.equal(await page.evaluate(() => window.__anfragen), n, "ein zweiter Klick darf keine zweite Anfrage starten");
    if (n === 1) await dialog.getByText("Kein Bestätigungsfenster zu sehen?", { exact: false }).waitFor({ state: "visible", timeout: 15000 });
    await schliessen();
    await dialog.waitFor({ state: "detached" });
    await page.evaluate(() => window.__spaeteAntwort());
    await page.getByText("Die Aktion wurde nicht bestätigt und deshalb nicht ausgeführt.").first().waitFor({ state: "visible" });
    assert.equal(state.regenerate, n, "die Aktion wurde ohne Bestätigung wiederholt");
    assert.equal(state.stepUpVerify, 0, "eine verspätete Antwort wurde geprüft");
  }
  await page.close();
});

test("12 — nach fünf Minuten ohne Antwort: Anmeldung zurück zum Passwort, Einrichtung ohne abgelaufene Optionen; Abbruch behält den Fokus", async () => {
  // Ticket und Herausforderung gelten auf dem Server fünf Minuten; danach darf kein Versuch mehr mit ihnen starten.
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(anfrageBleibtHaengen);
  await page.clock.install();
  const state = await anmeldungMitPasskey(page);
  await bisZumPasskey(page);
  await page.getByRole("button", { name: "Mit Passkey bestätigen" }).click();
  await page.getByRole("button", { name: "Bestätigung abbrechen" }).waitFor({ state: "visible" });
  await page.clock.fastForward(5 * 60 * 1000 + 1000);
  await page.getByText("Die Anmeldung ist abgelaufen.", { exact: false }).waitFor({ state: "visible" });
  assert.equal(await page.getByRole("button", { name: "Anmelden", exact: true }).isEnabled(), true);
  assert.equal(state.passkey.length, 0);
  await page.close();

  const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await seite.addInitScript(() => { CredentialsContainer.prototype.create = () => new Promise(() => {}); });
  await seite.clock.install();
  await setup(seite, { security: MIT_PASSKEY });
  await seite.route("**/auth/passkeys/**", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ options: {
    challenge: "ZTJl", rp: { id: "confidaraexpress.de", name: "ConfidaraExpress" }, user: { id: "AQID", name: "a", displayName: "a" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }] } }) }));
  await seite.goto(`${BASE}/admin/sicherheit`, { waitUntil: "domcontentloaded" });
  const weiterer = seite.locator("#adm-passkey-weiterer");
  const erneut = seite.locator(".adm-sicherheit-fehlerblock").getByRole("button", { name: "Erneut versuchen" });
  await weiterer.click();
  await seite.getByRole("button", { name: "Bestätigung abbrechen" }).click();
  await seite.clock.runFor(50);
  await erneut.waitFor({ state: "visible" });
  assert.equal(await weiterer.evaluate((el) => el === document.activeElement), true, "der Fokus ging beim Abbrechen verloren");
  await erneut.click();
  await seite.getByRole("button", { name: "Bestätigung abbrechen" }).waitFor({ state: "visible" });
  await seite.clock.fastForward(5 * 60 * 1000 + 1000);
  await seite.getByText("Es kam keine Bestätigung an.", { exact: false }).waitFor({ state: "visible" });
  assert.equal(await erneut.count(), 0, "mit abgelaufenen Optionen darf kein neuer Passkey entstehen");
  assert.equal(await weiterer.isEnabled(), true);
  await seite.close();
});

test("13 — eine Erweiterung überdeckt navigator.credentials: Anmeldung, Bestätigung und Einrichtung erreichen trotzdem den Browser", async () => {
  const ueberdecken = () => {
    window.__erweiterung = 0;
    const festhalten = () => { window.__erweiterung += 1; return new Promise(() => {}); };
    navigator.credentials.get = festhalten;
    navigator.credentials.create = festhalten;
  };
  const lokal = `http://localhost:${PORT}`;
  const optionen = { ...OPTIONEN.options, rpId: "localhost" };

  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.addInitScript(ueberdecken);
  await virtuellerAuthenticator(page);
  const anmeldung = await anmeldungMitPasskey(page, { optionen });
  await bisZumPasskey(page, lokal);
  assert.equal(await page.evaluate(() => ["get", "create"].every((n) => Object.hasOwn(navigator.credentials, n))), true, "die Überdeckung ist nicht aktiv");
  await page.getByRole("button", { name: "Mit Passkey bestätigen" }).click();
  await page.waitForURL((u) => u.pathname === "/admin");
  assert.equal(anmeldung.passkey.length, 1);
  assert.equal(await page.evaluate(() => window.__erweiterung), 0, "die Anmeldung ging an die Erweiterung");
  await page.close();

  const seite = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await seite.addInitScript(ueberdecken);
  await virtuellerAuthenticator(seite);
  const state = await setup(seite, { security: MIT_PASSKEY,
    regenerate: [428, { error: "Bestätigung erforderlich", code: "STEP_UP_REQUIRED" }] });
  const eingerichtet = [];
  await seite.route("**/auth/step-up/options", (route) => { state.stepUpOptions += 1; return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ options: optionen }) }); });
  await seite.route("**/auth/passkeys/registration/**", (route) => {
    if (route.request().url().endsWith("/verify")) {
      eingerichtet.push(route.request().postDataJSON());
      return route.fulfill({ status: 201, contentType: "application/json", body: JSON.stringify({ passkey: { ...PASSKEY, id: 2 } }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ options: { challenge: "ZTJl",
      rp: { id: "localhost", name: "ConfidaraExpress" }, user: { id: "AQID", name: "a", displayName: "a" }, pubKeyCredParams: [{ type: "public-key", alg: -7 }] } }) });
  });
  await seite.goto(`${lokal}/admin/sicherheit`, { waitUntil: "networkidle" });
  const geprueft = seite.waitForRequest((r) => r.url().endsWith("/auth/step-up/verify") && r.method() === "POST");
  await seite.locator("#adm-codes-erneuern").click();
  await seite.locator("#adm-codes-bestaetigen").click();
  await seite.locator("#adm-stepup-bestaetigen").click();
  assert.equal((await geprueft).postDataJSON().response.id, "cGstMQ");
  assert.equal(await seite.evaluate(() => window.__erweiterung), 0, "die Bestätigung ging an die Erweiterung");
  await seite.goto(`${lokal}/admin/sicherheit`, { waitUntil: "networkidle" });
  const angelegt = seite.waitForRequest((r) => r.url().endsWith("/auth/passkeys/registration/verify") && r.method() === "POST");
  await seite.locator("#adm-passkey-weiterer").click();
  await angelegt;
  await seite.waitForTimeout(100);
  assert.equal(eingerichtet.length, 1);
  assert.equal(await seite.evaluate(() => window.__erweiterung), 0, "die Einrichtung ging an die Erweiterung");
  await seite.close();
});
