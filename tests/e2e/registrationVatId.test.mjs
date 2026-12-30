// E2E: Auftrag 2 / P10 (2026-10-17) — die USt-IdNr. ist bei jeder Neuregistrierung Pflicht.
// Echter Dev-Server, echtes Chromium, GEMOCKTES Backend — es entsteht keine echte Registrierung. Vom Request-Body wird
// nur die USt-IdNr. festgehalten, nie das Passwort. Die verbindliche Prüfung misst Backend register-vat-id-pg.
//
// Seit Premium UX 4.0 (A3, 2026-11-22) steht die USt-IdNr. im zweiten Schritt „Ihr Unternehmen“; „Weiter“ prüft den
// Schritt im Browser und sendet nichts, erst „Konto beantragen“ im dritten Schritt sendet. Die Suiten gehen über den
// gemeinsamen Bedienvertrag (helpers/registrierung.mjs).
//
//   A  Feld „USt-IdNr.“ mit Pflichtstern, required, Hinweis — ohne Musterwert
//   B  leer verlassen: verständlicher Fehler am Feld; „Weiter“ hält an (Fokus am Feld), keine Anfrage
//   C  falsches Format: Formatfehler am Feld; Korrektur nimmt ihn weg, danach geht es weiter
//   D  der Server lehnt ab (VAT_ID_INVALID mit Feld): zurück in den Schritt, Meldung direkt am Feld, kein Banner
//   E  zulässige Nummer mit Leerzeichen: Anfrage mit normalisierter Nummer, Registrierung erfolgreich
//   F  nach Auswahl eines öffentlichen Versandangebots: Registrierung mit USt-IdNr. funktioniert; danach der bestehende
//      Hinweis, dass die Auswahl nach der Freischaltung neu berechnet wird
//   G  390 px: Feld, Hinweis und Fehler innerhalb des Formulars, kein horizontaler Überlauf
//   H  Paket D: ohne USt-IdNr. — Option, Rechtsform statt Nummer; „Weiter“ hält ohne Rechtsform an; die Zusammenfassung
//      nennt Option und Rechtsform; der Server erhält Kennzeichen und Rechtsform
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import {
  SCHRITT, absendeKnopf, aktuellerSchritt, erklaerungenAnhaken, fuelleUnternehmen, fuelleZugang, weiter, weiterKnopf,
} from "./helpers/registrierung.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5285, BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = `h1.${"T".repeat(120)}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

let server, browser;

async function seite({ serverLehntAb = false, viewport = { width: 1440, height: 1000 } } = {}) {
  const page = await browser.newPage({ viewport });
  const zustand = { ustIds: [] };
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (p.endsWith("/api/legal/current")) {
      return json({ setId: 3, setKey: "SET-2026-08", documents: [
        { type: "terms", version: "2026-08", label: "Allgemeine Geschäftsbedingungen", url: "/api/legal/terms/2026-08" },
        { type: "privacy", version: "2026-07", label: "Datenschutzerklärung", url: "/api/legal/privacy/2026-07" }] });
    }
    if (p.endsWith("/register")) {
      const b = JSON.parse(req.postData() || "{}");
      zustand.ustIds.push(b.vat_id);
      if (serverLehntAb) return json({ error: "Die USt-IdNr. hat kein gültiges Format. Sie beginnt mit dem Länderkürzel, für Deutschland DE und 9 Ziffern.", code: "VAT_ID_INVALID", field: "vat_id" }, 400);
      return json({ message: "Registrierung erfolgreich" });
    }
    if (p.endsWith("/login")) return json({ message: "Erfolgreich angemeldet", token: "e2e-token" });
    if (p.endsWith("/kundenbereich")) return json({ user: { id: 1, email: "neu@muster.example", company_name: "Muster GmbH", name: "Max Mustermann",
      role: "customer", status: "approved", country: "DE", zip: "73207", customer_number: "CE-K-10030" } });
    if (p.includes("/api/shipping/launch-scope")) return json({ countries: [{ code: "DE", name: "Deutschland" }] });
    return json({});
  });
  return { page, zustand, fehler };
}

async function oeffnen(page) {
  await page.goto(`${BASE}/register`, { waitUntil: "networkidle" });
  await page.waitForSelector("#reg-name");
}

// Bis in den Schritt „Ihr Unternehmen“: Zugang füllen, weiter; dort Firma, Versandvolumen und — falls angegeben — die
// Nummer. Das Versandvolumen wird VOR der USt-IdNr. gewählt: eine ungültige Nummer zeigt ihren Fehler beim Verlassen des
// Felds und verschiebt die Gruppe darunter genau zwischen Maus-Down und Maus-Up.
async function fuelle(page, ustId) {
  await fuelleZugang(page, { name: "Anna Berger", email: "einkauf@musterkunde.example" });
  await weiter(page);
  await fuelleUnternehmen(page, { firma: "Musterkunde GmbH", ustId: ustId === undefined ? null : ustId });
}
// Vom Schritt „Ihr Unternehmen“ bis zum Absenden: weiter, beide Erklärungen, „Konto beantragen“.
async function absenden(page) {
  await weiter(page);
  await erklaerungenAnhaken(page);
  await absendeKnopf(page).click();
}
const cta = (page) => absendeKnopf(page);
const feldFehler = (page) => page.locator("#reg-vat").locator("xpath=ancestor::div[contains(@class,'auth-field')][1]").locator(".auth-field-error");
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const imFokus = (page) => page.evaluate(() => document.activeElement?.id || "");

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { ...DEV_SERVER_SPAWN, stdio: "ignore" });
  const frist = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht bereit */ }
    if (Date.now() > frist) throw new Error("Vite-Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) stopDevServer(server, "SIGKILL");
});

test("A — Feld „USt-IdNr.“: Pflichtstern, required, Hinweis, kein Musterwert", async () => {
  const { page, fehler } = await seite();
  await oeffnen(page);
  await fuelleZugang(page, { name: "Anna Berger", email: "einkauf@musterkunde.example" });
  await weiter(page);
  await page.waitForSelector("#reg-vat");
  assert.equal(norm(await page.locator('label[for="reg-vat"]').innerText()), "USt-IdNr. *");
  assert.equal(await page.locator("#reg-vat").getAttribute("required"), "");
  assert.equal(await page.locator("#reg-vat").getAttribute("aria-required"), "true");
  assert.equal(await page.locator("#reg-vat").getAttribute("placeholder"), null);
  assert.match(norm(await page.locator("#reg-vat-hint").innerText()), /keine behördliche Bestätigung/);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("B — leer verlassen: Fehler am Feld, „Weiter“ hält an, keine Anfrage", async () => {
  const { page, zustand } = await seite();
  await oeffnen(page);
  await fuelle(page);
  await page.locator("#reg-vat").focus();
  await page.locator("#reg-company").focus();
  assert.equal(norm(await feldFehler(page).innerText()), "Bitte geben Sie die USt-IdNr. Ihres Unternehmens an.");
  assert.equal(await page.locator("#reg-vat").getAttribute("aria-invalid"), "true");
  assert.match(await page.locator("#reg-vat").getAttribute("aria-describedby"), /reg-vat-error/, "der Fehler ist nicht mit dem Feld verbunden");
  // „Weiter“ prüft den Schritt: ohne USt-IdNr. bleibt das Formular im Schritt „Ihr Unternehmen“, der Fokus geht ans Feld.
  await weiterKnopf(page).click();
  await page.waitForTimeout(300);
  assert.equal(await aktuellerSchritt(page), SCHRITT.unternehmen, "ohne USt-IdNr. ging es weiter");
  assert.equal(await imFokus(page), "reg-vat", "der Fokus steht nicht am fehlerhaften Feld");
  assert.equal(zustand.ustIds.length, 0);
  await page.close();
});

test("C — falsches Format: Formatfehler am Feld, Korrektur nimmt ihn weg", async () => {
  const { page, zustand } = await seite();
  await oeffnen(page);
  await fuelle(page, "DE12345");
  await page.locator("#reg-vat").focus();
  await page.locator("#reg-company").focus();
  assert.match(norm(await feldFehler(page).innerText()), /kein gültiges Format/);
  await weiterKnopf(page).click();
  await page.waitForTimeout(300);
  assert.equal(await aktuellerSchritt(page), SCHRITT.unternehmen, "mit falschem Format ging es weiter");
  await page.fill("#reg-vat", "DE123456789");
  assert.equal(await feldFehler(page).count(), 0, "der Fehler bleibt nach der Korrektur stehen");
  await weiter(page);
  await erklaerungenAnhaken(page);
  assert.equal(await cta(page).isDisabled(), false);
  assert.equal(zustand.ustIds.length, 0);
  await page.close();
});

test("D — Ablehnung durch den Server: Meldung direkt am Feld, kein Banner", async () => {
  const { page, zustand } = await seite({ serverLehntAb: true });
  await oeffnen(page);
  await fuelle(page, "DE123456789");
  await absenden(page);
  // Die Meldung des Servers führt zurück in den Schritt des Felds — an das Feld, nicht in ein Banner.
  await feldFehler(page).waitFor({ timeout: 10000 });
  assert.match(norm(await feldFehler(page).innerText()), /kein gültiges Format/);
  assert.equal(await aktuellerSchritt(page), SCHRITT.unternehmen, "der Fehler steht nicht im Schritt des Felds");
  assert.equal(await imFokus(page), "reg-vat", "der Fokus steht nicht am abgelehnten Feld");
  assert.equal(await page.locator(".auth-alert-error").count(), 0, "die Feldmeldung steht als Banner");
  assert.deepEqual(zustand.ustIds, ["DE123456789"]);
  await page.close();
});

test("E — zulässige Nummer mit Leerzeichen: normalisiert gesendet, Registrierung erfolgreich", async () => {
  const { page, zustand, fehler } = await seite();
  await oeffnen(page);
  await fuelle(page, " de 123 456 789 ");
  await absenden(page);
  await page.locator(".auth-alert-success").first().waitFor({ timeout: 10000 });
  assert.deepEqual(zustand.ustIds, ["DE123456789"]);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("F — nach Auswahl eines öffentlichen Versandangebots: Registrierung mit USt-IdNr. funktioniert", async () => {
  const { page, zustand, fehler } = await seite();
  await page.goto(`${BASE}/preisrechner-uebernahme#t=${TOKEN}`, { waitUntil: "domcontentloaded" });
  await page.waitForURL(/\/register$/, { timeout: 30000 });
  await page.waitForSelector("#auth-handoff-pending", { timeout: 10000 });
  await fuelle(page, "ATU12345678");
  await absenden(page);
  await page.locator(".auth-alert-success").first().waitFor({ timeout: 10000 });
  assert.deepEqual(zustand.ustIds, ["ATU12345678"]);
  // Bestehender Vertrag (Preisrechner-Go-Live): das neue Konto wartet auf die Freischaltung, die Übernahme entfällt mit
  // Hinweis — P10 ändert daran nichts.
  await page.locator("#auth-handoff-dropped").waitFor({ timeout: 10000 });
  // Inzwischen freigeschaltet, im selben Tab angemeldet: Es gibt nichts mehr zu übernehmen, der Kundenbereich beginnt mit
  // der Übersicht und nicht mit der Übernahmeseite „Keine Tarifauswahl“.
  await page.fill('input[type="email"]', "neu@muster.example");
  await page.fill('input[type="password"]', "geheim-123");
  await page.getByRole("button", { name: /^Anmelden$/ }).last().click();
  await page.waitForURL(/\/dashboard/, { timeout: 20000 });
  assert.equal(await page.locator("#handoff-page").count(), 0);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("G — 390 px: Feld, Hinweis und Fehler innerhalb des Formulars, kein Überlauf", async () => {
  const { page } = await seite({ viewport: { width: 390, height: 900 } });
  await oeffnen(page);
  await fuelle(page);
  await page.locator("#reg-vat").focus();
  await page.locator("#reg-company").focus();
  for (const sel of ["#reg-vat", "#reg-vat-hint"]) {
    const b = await page.locator(sel).boundingBox();
    assert.ok(b && b.x >= 0 && b.x + b.width <= 390, `${sel} ragt aus dem Bild`);
  }
  const f = await feldFehler(page).boundingBox();
  assert.ok(f && f.x + f.width <= 390, "der Fehler ragt aus dem Bild");
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
  await page.close();
});

test("H — Paket D: ohne USt-IdNr. — Option, Rechtsform statt Nummer, Sitz Deutschland; der Server erhält Kennzeichen und Rechtsform", async () => {
  const { page, fehler } = await seite();
  const koerper = [];
  // Neuere Routen gewinnen: diese fängt die Registrierung mit dem ganzen Körper ab.
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    if (!new URL(req.url()).pathname.endsWith("/register")) return route.fallback();
    koerper.push(JSON.parse(req.postData() || "{}"));
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ message: "Registrierung erfolgreich" }) });
  });
  await oeffnen(page);
  await fuelle(page);
  // Die Option sitzt direkt unter dem USt-Feld; sie blendet das Nummernfeld aus und zeigt die Rechtsform.
  assert.equal(await page.locator("#reg-vat").count(), 1);
  await page.locator("#reg-vat-absent").click();
  assert.equal(await page.locator("#reg-vat").count(), 0, "das Nummernfeld bleibt sichtbar");
  await page.waitForSelector("#reg-legal-form");
  assert.equal(norm(await page.locator("#reg-vat-absent").innerText()), "Keine USt-IdNr. vorhanden");
  assert.match(norm(await page.locator("#reg-vat-absent-hint").innerText()), /Sitz in Deutschland.*manuell/);
  // Ohne Rechtsform hält „Weiter“ im Schritt an; der Grund steht an der Rechtsform.
  await weiterKnopf(page).click();
  await page.locator("#reg-legal-form-error").waitFor({ timeout: 5000 });
  assert.equal(await aktuellerSchritt(page), SCHRITT.unternehmen, "ohne Rechtsform ging es weiter");
  // Zurück zur Nummer: Option abwählen (Tastatur) — das Nummernfeld kehrt zurück, die Rechtsform verschwindet.
  await page.locator("#reg-vat-absent").focus();
  await page.keyboard.press("Space");
  assert.equal(await page.locator("#reg-vat").count(), 1);
  assert.equal(await page.locator("#reg-legal-form").count(), 0);
  await page.locator("#reg-vat-absent").click();
  await page.waitForSelector("#reg-legal-form");
  await page.selectOption("#reg-legal-form", "gbr");
  await weiter(page);
  // Die Zusammenfassung nennt die Option und die Rechtsform — keine Nummer.
  const uebersicht = norm(await page.locator(".auth-reg-uebersicht").innerText());
  assert.ok(uebersicht.includes("Keine USt-IdNr. vorhanden"), uebersicht);
  assert.ok(uebersicht.includes("Gesellschaft bürgerlichen Rechts (GbR)"), uebersicht);
  await erklaerungenAnhaken(page);
  assert.equal(await cta(page).isDisabled(), false, "mit Rechtsform gesperrt");
  await cta(page).click();
  // Nach dem Absenden ersetzt die Erfolgsmeldung das Formular — danach gibt es nichts mehr zu klicken.
  await page.locator(".auth-alert-success").first().waitFor({ timeout: 10000 });
  assert.equal(koerper.length, 1);
  assert.deepEqual([koerper[0].vat_id, koerper[0].vat_id_absent, koerper[0].legal_form, koerper[0].country], ["", true, "gbr", "DE"]);
  assert.deepEqual(fehler, []);
  await page.close();
});
