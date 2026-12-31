// E2E: der ganze Weg eines neuen Geschäftskunden im Browser — Demo, Rechtsseiten, Registrierung, Warten auf die
// Freigabe, Anmeldung, Sperre. Echter Dev-Server, echtes Chromium, nachgebildetes Backend mit einem Zustand über alle
// Seiten: kein echtes Konto, keine Mail, keine Anfrage nach draußen. Dieselbe Kette am echten Server mit PostgreSQL
// belegt im Backend tests/registration-evidence-pg.test.js (R12).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { STANDARD, registrierungAbsenden } from "./helpers/registrierung.mjs";

const PORT = 5879, BASE = `http://127.0.0.1:${PORT}`;
const FRIST = { timeout: 30000 };
const API = "https://api.confidaraexpress.de";
let server, browser;

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { ...DEV_SERVER_SPAWN, stdio: "ignore" });
  for (const ende = Date.now() + 90000; ; await new Promise((r) => setTimeout(r, 250))) {
    try { if ((await fetch(`${BASE}/`)).ok) break; } catch { /* noch nicht bereit */ }
    if (Date.now() > ende) throw new Error("Vite-Dev-Server nicht gestartet");
  }
  const wurzel = process.env.PLAYWRIGHT_BROWSERS_PATH;
  browser = await chromium.launch({ executablePath: wurzel && existsSync(path.join(wurzel, "chromium")) ? path.join(wurzel, "chromium") : undefined });
});
test.after(async () => { if (browser) await browser.close(); if (server) stopDevServer(server, "SIGKILL"); });

const DOKUMENTE = { setId: 3, setKey: "SET-2026-08", documents: [
  { type: "terms", version: "2026-08", label: "Allgemeine Geschäftsbedingungen", url: "/api/legal/terms/2026-08" },
  { type: "privacy", version: "2026-07", label: "Datenschutzerklärung", url: "/api/legal/privacy/2026-07" }] };

/** Ein Server für alle Tabs: Das Konto entsteht durch die Registrierung, `status` ändert nur die Verwaltung. */
async function anschliessen(ctx, st) {
  await ctx.route((url) => url.origin !== BASE, async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== API) { st.nachDraussen.push(url.origin); return route.abort(); }
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    const p = url.pathname, k = st.konto;
    if (p === "/api/legal/current") return json(DOKUMENTE);
    if (p === "/api/legal/company-profile") return json({ status: "pre_formation" });
    if (p === "/register") {
      const b = req.postDataJSON();
      st.registrierungen.push([b.businessCustomerConfirmed, b.termsAcknowledged, b.legalSetKey]);
      st.konto = { id: 4711, email: b.email, passwort: b.password, firma: b.company_name, name: b.name, status: "pending" };
      return json({ message: "Registrierung eingegangen", code: "REGISTRATION_RECEIVED" });
    }
    if (p === "/login") {
      const b = req.postDataJSON();
      if (!k || b.email !== k.email || b.password !== k.passwort) return json({ error: "E-Mail oder Passwort falsch", code: "INVALID_CREDENTIALS" }, 401);
      if (k.status === "pending") return json({ error: "Konto wartet auf Freigabe durch Admin", code: "ACCOUNT_PENDING_APPROVAL" }, 403);
      if (k.status === "blocked") return json({ error: "Konto gesperrt", code: "ACCOUNT_BLOCKED" }, 403);
      return json({ message: "Erfolgreich angemeldet", token: "e2e-kunde" });
    }
    if (p === "/kundenbereich") {
      if ((req.headers().authorization || "") !== "Bearer e2e-kunde") return json({ error: "Token fehlt", code: "SESSION_EXPIRED" }, 401);
      if (k.status !== "approved") return json({ error: "Konto gesperrt", code: "ACCOUNT_BLOCKED" }, 403);
      return json({ message: "OK", user: { id: k.id, name: k.name, email: k.email, status: "approved", role: "customer", company_name: k.firma, country: "DE" },
        pendingEmailChange: null, companyLogo: null, billingCapabilities: null });
    }
    return json({});
  });
}

test("Demo → Rechtsseiten → Registrierung → Freigabe abwarten → Anmeldung → Sperre", async () => {
  const st = { konto: null, registrierungen: [], nachDraussen: [] };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await anschliessen(ctx, st);
  const page = await ctx.newPage();
  const token = () => page.evaluate(() => localStorage.getItem("ce_token"));
  const anmelden = async () => {
    await page.goto(`${BASE}/login`, { waitUntil: "domcontentloaded" });
    await page.fill("#auth-email", STANDARD.email);
    await page.fill("#auth-password", STANDARD.passwort);
    await page.locator("button.auth-cta").click();
  };
  try {
    // Alle vier Rechtsseiten verlassen die Demo und sind ohne Anmeldung lesbar.
    for (const [ziel, titel] of [["impressum", /Impressum/], ["datenschutz", /Datenschutz/], ["agb", /Geschäftsbedingungen|AGB/], ["widerruf", /Geschäftskunden/]]) {
      await page.goto(`${BASE}/demo/${ziel}`, { waitUntil: "domcontentloaded" });
      await page.waitForURL(`${BASE}/${ziel}`, FRIST);
      await page.getByRole("heading", { level: 1, name: titel }).waitFor(FRIST);
      assert.equal(await page.locator("html[data-ce-demo]").count(), 0, `${ziel} gehört nicht zur Demo`);
    }
    await page.goto(`${BASE}/demo`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".ov-page", FRIST);
    await page.goto(new URL(await page.locator(".demo-leiste").getByRole("link", { name: "Geschäftskonto registrieren" }).getAttribute("href"), BASE).href, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#reg-name", FRIST);

    await registrierungAbsenden(page);
    await page.getByText(/geprüft|Freischaltung|Freigabe/i).first().waitFor(FRIST);
    assert.deepEqual(st.registrierungen, [[true, true, "SET-2026-08"]], "genau eine Anfrage mit beiden Erklärungen und der gesehenen Fassung");
    assert.equal(await token(), null, "die Registrierung meldet nicht an");

    await anmelden();
    await page.getByText("Ihr Konto wurde noch nicht freigeschaltet.").waitFor(FRIST);
    assert.equal(await token(), null);
    // Ein Direktaufruf führt vor der Freigabe zur Anmeldung.
    await page.goto(`${BASE}/dashboard`, { waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/login/, FRIST);

    st.konto.status = "approved";
    await anmelden();
    await page.waitForURL(/\/dashboard/, FRIST);
    await page.getByText(STANDARD.firma).first().waitFor(FRIST);
    assert.equal(await token(), "e2e-kunde");

    // Nach der Sperre endet auch die offene Sitzung, eine neue Anmeldung nennt den Grund.
    st.konto.status = "blocked";
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForURL(/\/login/, FRIST);
    assert.equal(await token(), null, "die gesperrte Sitzung bleibt gespeichert");
    await anmelden();
    await page.getByText("Ihr Konto wurde gesperrt.").waitFor(FRIST);
    assert.deepEqual(st.nachDraussen, [], "Anfrage an einen fremden Host");
  } finally { await ctx.close(); }
});
