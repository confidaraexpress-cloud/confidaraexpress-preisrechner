// Browser-Smokes: der Trackinglink der ZUSÄTZLICHEN Versand-E-Mails (Go-Live Paket 3).
//
// ─── Warum es diesen Smoke gibt ─────────────────────────────────────────────────────────────
// Paket 3 verschickt an eine zusätzliche E-Mail-Adresse einen Link der Form
//
//     https://confidaraexpress.de/tracking?nummer=<Carrier-Trackingnummer>
//
// Diese Adresse kann einer Person gehören, die KEIN ConfidaraExpress-Konto hat — einem
// Logistikdienstleister, einem Lager, einem Kunden des Kunden. Ein Link, der beim Öffnen
// auf die Anmeldung führt, wäre für genau diesen Empfänger wertlos.
//
// Eine Zusicherung wie `expect(url).toContain("/tracking?nummer=")` beweist das NICHT: sie
// prüft die Zeichenkette, nicht die Erreichbarkeit. Deshalb wird hier ohne Anmeldung ein
// echter Browser auf einen echten Dev-Server geschickt.
//
// Backend vollständig gemockt. Keine echte Buchung, keine echte Mail, kein echter Provider.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5261, BASE = `http://127.0.0.1:${PORT}`;
const NUMMER = "07350000123456";

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

// Antwort der ÖFFENTLICHEN Trackingroute (GET /api/tracking/public/:key) im neutralen Vertrag:
// ausschließlich normalisierter Stand, Carrier, Nummer und Abschnitte — keine Sendungskennung,
// kein Rohobjekt, keine Adressen, keine Preise, keine Kontodaten.
const TRACKING_OK = {
  tracking: null,
  trackingAvailable: true,
  trackingNumber: NUMMER,
  trackingStatus: "in_transit",
  trackingStatusText: null,
  carrier: "DPD",
  carrierTrackingPage: "https://carrier.example/track/07350000123456",
  liveTracking: true,
  source: "live",
  trackingLegs: [{
    carrier: "DPD", trackingReference: NUMMER, status: "in_transit",
    carrierTrackingPage: "https://carrier.example/track/07350000123456",
    events: [
      { status: "pending", description: "Sendung übernommen", location: "DE", dateTime: { date: "2026-08-20", time: "09:15" } },
      { status: "in_transit", description: "Unterwegs", location: "AT", dateTime: { date: "2026-08-21", time: "07:40" } },
    ],
  }],
};

let server, browser;
const kurz = (ms) => new Promise((r) => setTimeout(r, ms));

// Alles, was ein zusätzlicher Empfänger NIE sehen darf. Die Begriffe stammen aus den
// Feldern, die andere (authentifizierte) Endpunkte führen.
const VERBOTEN = [
  "Musterstr", "Max Mustermann", "Muster GmbH",       // Absender-/Empfänger-PII
  "EUR", "Rechnung", "Betrag", "Netto", "MwSt",       // Preis-/Belegdaten
  "CE-BS", "CE-RE", "CE-AB",                          // interne Belegnummern
  "@example.de", "@unternehmen.de",                   // E-Mail-Adressen
  "JUMiNGO", "JUMINGO", "jumingo",                    // Providerinterna
];

async function neueSeite(opts = {}) {
  const state = { publicCalls: [], authCalls: [], ...opts };
  const ctx = await browser.newContext({ viewport: opts.viewport || { width: 1280, height: 1000 } });
  await ctx.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const p = url.pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });

    if (p.startsWith("/api/tracking/public/")) {
      state.publicCalls.push({ path: p, auth: req.headers()["authorization"] || null });
      if (state.publicFails) return json({ error: "Sendung nicht gefunden" }, 404);
      const nummer = decodeURIComponent(p.split("/").pop());
      const antwort = state.antworten?.[nummer];
      if (antwort) {
        if (antwort.delayMs) await kurz(antwort.delayMs);
        if (antwort.warteAuf) await antwort.warteAuf;
        // Hat die Seite die Anfrage inzwischen abgebrochen, gibt es nichts mehr zu beantworten.
        if (antwort.abbruch) return route.abort("failed").catch(() => {});
        if (antwort.text !== undefined) return route.fulfill({ status: 200, contentType: "application/json", body: antwort.text }).catch(() => {});
        return json(antwort.body ?? { error: "Sendung nicht gefunden" }, antwort.status ?? 200).catch(() => {});
      }
      return json(state.publicBody || TRACKING_OK);
    }
    // Jeder ANDERE Backendruf wird protokolliert: eine öffentliche Seite darf keinen
    // authentifizierten Endpunkt brauchen.
    state.authCalls.push(p);
    return json({ error: "unauthorized" }, 401);
  });
  const page = await ctx.newPage();
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  return { ctx, page, fehler, state };
}

test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], {
    stdio: "ignore", ...DEV_SERVER_SPAWN,
  });
  const deadline = Date.now() + 60000;
  for (;;) {
    try { const r = await fetch(BASE); if (r.ok || r.status < 500) break; } catch { /* noch nicht da */ }
    if (Date.now() > deadline) throw new Error("Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 300));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  if (browser) await browser.close();
  if (server) {
    // Die Prozessgruppe, nicht nur das Kind: npx startet `sh -c vite`,
    // das seinerseits node startet. Ein Signal an den npx-Prozess laesst
    // den Enkel — den eigentlichen Dev-Server — auf seinem Port stehen.
    stopDevServer(server, "SIGKILL");
  }
});

// ─────────────────────────────────────────────────────────────────────────────

test("T1 — der Link aus der Mail öffnet OHNE Anmeldung die Trackingseite", async () => {
  const { ctx, page, fehler, state } = await neueSeite();
  // Ausdrücklich KEIN Token: genau der Zustand des zusätzlichen Empfängers.
  await page.goto(`${BASE}/tracking?nummer=${NUMMER}`, { waitUntil: "networkidle" });

  // Kein Redirect auf die Anmeldung.
  assert.equal(new URL(page.url()).pathname, "/tracking", `umgeleitet auf ${page.url()}`);
  assert.equal(await page.evaluate(() => localStorage.getItem("ce_token")), null,
    "der Smoke lief versehentlich angemeldet");

  // Die Seite hat die Nummer aus dem Queryparameter selbst abgefragt.
  assert.equal(state.publicCalls.length, 1, `erwartet 1 öffentlicher Trackingruf, war ${state.publicCalls.length}`);
  assert.ok(state.publicCalls[0].path.endsWith(`/api/tracking/public/${NUMMER}`),
    `falscher Pfad: ${state.publicCalls[0].path}`);
  assert.equal(state.publicCalls[0].auth, null, "der öffentliche Abruf sendet einen Authorization-Header");

  // Und es wurde KEIN authentifizierter Endpunkt gebraucht.
  assert.deepEqual(state.authCalls, [], `öffentliche Seite ruft geschützte Endpunkte: ${state.authCalls.join(", ")}`);
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("T2 — die Sendung ist tatsächlich sichtbar, nicht nur die leere Suchmaske", async () => {
  const { ctx, page, fehler } = await neueSeite();
  await page.goto(`${BASE}/tracking?nummer=${NUMMER}`, { waitUntil: "networkidle" });

  const text = await page.locator("body").innerText();
  assert.ok(text.includes(NUMMER), "die Trackingnummer steht nicht auf der Seite");
  // Das Suchfeld trägt die Nummer bereits — der Empfänger muss nichts abtippen.
  const feldwert = await page.locator('input[type="text"], input:not([type])').first().inputValue();
  assert.equal(feldwert, NUMMER, `das Suchfeld ist nicht vorbelegt (war: "${feldwert}")`);
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("T3 — es werden KEINE privaten Kunden- oder Belegdaten angezeigt", async () => {
  const { ctx, page, fehler } = await neueSeite();
  await page.goto(`${BASE}/tracking?nummer=${NUMMER}`, { waitUntil: "networkidle" });

  const text = await page.locator("body").innerText();
  for (const wort of VERBOTEN) {
    assert.ok(!text.includes(wort), `„${wort}" steht auf der öffentlichen Trackingseite`);
  }
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("T4 — eine unbekannte Nummer ergibt eine ruhige Meldung, keinen Absturz", async () => {
  const { ctx, page, fehler } = await neueSeite({ publicFails: true });
  await page.goto(`${BASE}/tracking?nummer=UNBEKANNT999`, { waitUntil: "networkidle" });

  const text = await page.locator("body").innerText();
  assert.ok(/nicht gefunden|nicht verfügbar|prüf/i.test(text), `keine verständliche Meldung: ${text.slice(0, 200)}`);
  // Auch der Fehlerfall verrät nichts über andere Sendungen.
  for (const wort of VERBOTEN) assert.ok(!text.includes(wort), `„${wort}" im Fehlerfall sichtbar`);
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("T5 — auch auf einem Telefon ohne horizontalen Überlauf bedienbar", async () => {
  const { ctx, page, fehler } = await neueSeite({ viewport: { width: 390, height: 780 } });
  await page.goto(`${BASE}/tracking?nummer=${NUMMER}`, { waitUntil: "networkidle" });

  const ueberlauf = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(ueberlauf <= 0, `horizontaler Überlauf: ${ueberlauf}px`);
  assert.ok((await page.locator("body").innerText()).includes(NUMMER), "die Sendung fehlt auf 390 px");
  assert.deepEqual(fehler, []);
  await ctx.close();
});

// ── Mehrere Abfragen nacheinander ─────────────────────────────────────────────────────────────
// Angezeigt wird ausschließlich die zuletzt gesuchte Nummer, gleich in welcher Reihenfolge die Antworten eintreffen.
const A = "00340000000000000011", B = "00340000000000000022";
const sendung = (nummer, stand = "in_transit") => ({
  ...TRACKING_OK, trackingNumber: nummer, trackingStatus: stand, carrierTrackingPage: null,
  trackingLegs: [{ carrier: "DPD", trackingReference: nummer, status: stand, carrierTrackingPage: null, events: [
    { status: stand, description: `Ereignis zu ${nummer}`, location: "DE", dateTime: { date: "2026-08-21", time: "07:40" } },
  ] }],
});
const feld = (page) => page.locator("#tracking-number-input");
const suche = async (page, nummer) => { await feld(page).fill(nummer); await feld(page).press("Enter"); };

async function pruefeNur(page, nummer, wobei) {
  const andere = nummer === A ? B : A;
  await page.waitForSelector(".track-title", { timeout: 10000 });
  assert.equal(await page.locator(".tracking-id-value").innerText(), nummer, wobei);
  assert.deepEqual(await page.locator(".track-title").allTextContents(), [`Ereignis zu ${nummer}`], wobei);
  assert.ok(!(await page.locator("body").innerText()).includes(andere), `${wobei}: die andere Nummer steht noch auf der Seite`);
  assert.equal(await page.locator(".tracking-search-error").count(), 0, `${wobei}: ein Fehler der anderen Abfrage erscheint`);
  assert.equal((await page.locator(".tracking-search-btn").innerText()).trim(), "Verfolgen", `${wobei}: die Abfrage lädt weiter`);
}

// Mit `ohneAbbruch` trifft die alte Antwort trotz Abbruch ein: Dann schützt allein der Bezug zur aktuellen Anfrage.
for (const ohneAbbruch of [false, true]) {
  for (const [name, spaet] of [["ok", { body: sendung(A) }], ["404", { status: 404 }], ["leer", { text: "" }], ["Abbruch", { abbruch: true }]]) {
    test(`T6 — A spät (${name}), B zuerst: es bleibt bei B${ohneAbbruch ? " (Antwort trifft trotzdem ein)" : ""}`, async () => {
      const { ctx, page, fehler, state } = await neueSeite({ antworten: { [A]: { ...spaet, delayMs: 1200 }, [B]: { body: sendung(B) } } });
      if (ohneAbbruch) await page.addInitScript(() => { AbortController.prototype.abort = () => {}; });
      await page.goto(`${BASE}/tracking`, { waitUntil: "domcontentloaded" });
      await suche(page, A);
      assert.equal(await page.locator(".tracking-search-btn").isDisabled(), true, "dieselbe laufende Nummer lässt sich erneut absenden");
      await feld(page).fill(B);
      assert.equal(await page.locator(".tracking-search-btn").isDisabled(), false, "während des Ladens ist keine andere Nummer möglich");
      await page.click(".tracking-search-btn");
      await pruefeNur(page, B, "B ist da");
      await kurz(1500);
      await pruefeNur(page, B, "nach der späten Antwort zu A");
      assert.deepEqual(state.publicCalls.map((c) => c.path.split("/").pop()), [A, B]);
      assert.deepEqual(fehler, []);
      await ctx.close();
    });
  }

  test(`T7 — A antwortet, während B noch lädt: B lädt weiter und erscheint allein; danach die Gegenrichtung${ohneAbbruch ? " (Antwort trifft trotzdem ein)" : ""}`, async () => {
    const { ctx, page, fehler, state } = await neueSeite({ antworten: { [A]: { body: sendung(A), delayMs: 500 }, [B]: { body: sendung(B), delayMs: 1500 } } });
    if (ohneAbbruch) await page.addInitScript(() => { AbortController.prototype.abort = () => {}; });
    await page.goto(`${BASE}/tracking`, { waitUntil: "domcontentloaded" });
    await suche(page, A);
    await suche(page, B);
    await kurz(900);
    assert.equal(await page.locator(".tracking-result").count(), 0, "die Antwort zu A erscheint unter der Nummer B");
    assert.match(await page.locator(".tracking-search-btn").innerText(), /Suche/, "die Antwort zu A hat das Laden von B beendet");
    await pruefeNur(page, B, "B nach A");
    // Gegenrichtung: von B zurück zu A, das alte Ergebnis verschwindet sofort.
    await suche(page, A);
    assert.equal(await page.locator(".tracking-result").count(), 0, "das Ergebnis zu B steht unter der Suche nach A");
    await pruefeNur(page, A, "A nach B");
    // A, B und wieder A: Die erste Abfrage zu A zählt nicht mehr, die zweite schon.
    await suche(page, B); await suche(page, A);
    await pruefeNur(page, A, "A → B → A");
    await kurz(1700);
    await pruefeNur(page, A, "A → B → A, nach der späten Antwort zu B");
    assert.deepEqual(state.publicCalls.map((c) => c.path.split("/").pop()), [A, B, A, B, A]);
    assert.deepEqual(fehler, []);
    await ctx.close();
  });
}

test("T8 — dreimal Enter auf dieselbe Nummer ist eine Abfrage; danach ist sie wiederholbar", async () => {
  const { ctx, page, fehler, state } = await neueSeite({ antworten: { [A]: { body: sendung(A), delayMs: 600 } } });
  await page.goto(`${BASE}/tracking`, { waitUntil: "domcontentloaded" });
  await feld(page).fill(A);
  for (let i = 0; i < 3; i++) await feld(page).press("Enter");
  await pruefeNur(page, A, "drei Enter");
  assert.equal(state.publicCalls.length, 1);
  await feld(page).press("Enter");
  await page.waitForFunction(() => /Suche/.test(document.querySelector(".tracking-search-btn").textContent), null, { timeout: 5000 });
  await pruefeNur(page, A, "erneute Suche");
  assert.equal(state.publicCalls.length, 2);
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("T9 — Verlassen während der Abfrage bricht sie ab; die Rückkehr zeigt keine alte Sendung", async () => {
  // Die Antwort kommt erst nach der Rückkehr. So hängt nichts davon ab, wie schnell die Anmeldeseite lädt.
  let gibAntwortFrei;
  const warteAuf = new Promise((r) => { gibAntwortFrei = r; });
  const { ctx, page, fehler } = await neueSeite({ antworten: { [A]: { body: sendung(A), warteAuf } } });
  const abgebrochen = [];
  page.on("requestfailed", (r) => { if (r.url().includes("/api/tracking/public/")) abgebrochen.push(r.failure()?.errorText); });
  await page.goto(`${BASE}/tracking`, { waitUntil: "domcontentloaded" });
  await suche(page, A);
  await page.locator("button.navbar-login-btn").click();
  await page.waitForURL(/\/login$/, { timeout: 15000 });
  // Die Adresse wechselt vor der Seite: Verlassen ist die Sendungsverfolgung erst, wenn die Anmeldeseite geladen ist.
  await feld(page).waitFor({ state: "detached", timeout: 15000 });
  for (let i = 0; i < 40 && !abgebrochen.length; i++) await kurz(50);
  assert.deepEqual(abgebrochen, ["net::ERR_ABORTED"], "die Abfrage läuft nach dem Verlassen weiter");
  await page.goBack();
  await feld(page).waitFor({ timeout: 15000 });
  gibAntwortFrei();
  await kurz(600);
  assert.equal(await page.locator(".tracking-result, .tracking-search-error").count(), 0);
  assert.equal(await feld(page).inputValue(), "");
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("T12 — Direktlink A läuft noch, die Suche nach B ist schneller: die späte Störung zu A ändert nichts", async () => {
  for (const spaet of [{ status: 502, body: { error: "x" } }, { body: sendung(A, "delivered") }]) {
    const { ctx, page, fehler, state } = await neueSeite({ antworten: { [A]: { ...spaet, delayMs: 1500 }, [B]: { body: sendung(B) } } });
    await page.addInitScript(() => { AbortController.prototype.abort = () => {}; });
    await page.goto(`${BASE}/tracking?nummer=${A}`, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => /Suche/.test(document.querySelector(".tracking-search-btn")?.textContent || ""), null, { timeout: 15000 });
    await suche(page, B);
    await pruefeNur(page, B, "B ist da");
    await kurz(1800);
    await pruefeNur(page, B, "nach der späten Antwort zum Direktlink");
    assert.equal(await page.locator(".tracking-hero-status").innerText(), "Unterwegs");
    assert.deepEqual(state.publicCalls.map((c) => c.path.split("/").pop()), [A, B]);
    assert.deepEqual(fehler, []);
    await ctx.close();
  }
});

test("T11 — jeder Stand hat seine eigene Aussage: Meldungen ohne Stand, abgelaufen, gespeicherter Stand, Störung, ungültige Nummer", async () => {
  const meldung = [{ status: null, description: "Information received", location: "DE", dateTime: { date: "2026-08-22", time: "10:15" } }];
  const antwort = (trackingStatus, events, over = {}) => ({ body: { ...sendung(A, trackingStatus), trackingStatus, trackingLegs: events.length ? [{ carrier: "DPD", trackingReference: A, status: trackingStatus, carrierTrackingPage: null, events }] : [], ...over } });
  const lokal = { liveTracking: false, source: "local" };
  const { ctx, page, fehler, state } = await neueSeite({ antworten: { [A]: antwort("unknown", meldung) } });
  await page.goto(`${BASE}/tracking?nummer=${A}`, { waitUntil: "domcontentloaded" });
  const stufen = () => page.locator(".tracking-steps .step-circle.active, .tracking-steps .step-circle.done").count();
  for (const [name, a, kopf, anzahl] of [
    ["unbekannt mit Meldungen", antwort("unknown", meldung), "Meldungen des Versanddienstleisters", 0],
    ["abgelaufen", antwort("expired", meldung), "Keine neuen Meldungen", 0],
    ["gespeichert unterwegs", antwort("in_transit", [], lokal), "Unterwegs", 2],
    ["gespeicherte Ausnahme", antwort("exception", [], lokal), "Ausnahme", 0],
    ["Störung ohne Stand", antwort(null, [], lokal), "Stand derzeit nicht abrufbar", 0],
    ["noch keine Meldung", antwort("pending", []), "Daten übermittelt", 1],
  ]) {
    state.antworten[A] = a;
    if (name !== "unbekannt mit Meldungen") await feld(page).press("Enter");
    await page.waitForSelector(`.tracking-hero-status >> text="${kopf}"`, { timeout: 15000 });
    assert.equal(await stufen(), anzahl, name);
    assert.ok(!/Zugestellt|erfolgreich/.test(await page.locator(".tracking-hero").innerText()), name);
  }
  // Unmögliche Eingabe, unbekannte Nummer und Störung sind drei verschiedene Auskünfte.
  for (const [status, text] of [[400, /gültige Trackingnummer/], [404, /./], [502, /aktuell nicht verfügbar/]]) {
    state.antworten[A] = { status, body: { error: "x" } };
    await feld(page).press("Enter");
    await page.waitForSelector(".tracking-search-error", { timeout: 10000 });
    const meldungstext = await page.locator(".tracking-search-error").innerText();
    assert.match(meldungstext, text);
    if (status === 404) assert.doesNotMatch(meldungstext, /gültige Trackingnummer|aktuell nicht verfügbar/);
    assert.equal(await page.locator(".tracking-result").count(), 0);
  }
  assert.deepEqual(fehler, []);
  await ctx.close();
});

test("T10 — „Zugestellt“ trägt nur die Zeit der Zustellung; eine Antwort ohne Inhalt ist ein Fehler, keine Sendung", async () => {
  const ereignis = (status, description, time) => ({ status, description, location: "DE", dateTime: { date: "2026-08-22", time } });
  const zugestellt = (events) => ({ ...sendung(A, "delivered"), trackingLegs: [{ carrier: "DPD", trackingReference: A, status: "delivered", carrierTrackingPage: null, events }] });
  const { ctx, page, fehler, state } = await neueSeite({ antworten: {
    [A]: { body: zugestellt([ereignis("delivered", "Zugestellt", "10:15"), ereignis("in_transit", "Nachträglicher Scan", "18:40")]) },
  } });
  await page.goto(`${BASE}/tracking?nummer=${A}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".tracking-hero-status", { timeout: 15000 });
  assert.equal(await page.locator(".tracking-hero-status").innerText(), "Zugestellt");
  assert.equal(await page.locator(".tracking-hero-when").innerText(), "22.08.2026 · 10:15 Uhr", "die Zeit eines Transitscans steht als Zustellzeit da");
  // Kein Ereignis nennt die Zustellung: Der Stand bleibt, eine Zustellzeit wird nicht behauptet.
  state.antworten[A] = { body: zugestellt([ereignis(null, "Teilweise zugestellt", "18:40")]) };
  await feld(page).press("Enter");
  await page.waitForSelector("text=Teilweise zugestellt", { timeout: 10000 });
  assert.equal(await page.locator(".tracking-hero-status").innerText(), "Zugestellt");
  assert.equal(await page.locator(".tracking-hero-when").count(), 0, "eine unbelegte Zustellzeit");
  for (const text of ["null", "[]", "\"ok\""]) {
    state.antworten[A] = { text };
    await feld(page).press("Enter");
    await page.waitForSelector(".tracking-search-error", { timeout: 10000 });
    assert.equal(await page.locator(".tracking-search-error").innerText(), "Tracking aktuell nicht verfügbar.", text);
    assert.equal(await page.locator(".tracking-result").count(), 0, text);
  }
  assert.deepEqual(fehler, []);
  await ctx.close();
});
