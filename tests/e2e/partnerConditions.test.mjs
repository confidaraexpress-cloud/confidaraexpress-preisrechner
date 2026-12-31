// E2E: Konditionen und Vereinbarung eines Vertriebspartners ändern sich nur mit seiner Zustimmung.
//
// Echter Dev-Server, echtes Chromium, GEMOCKTES Backend (page.route), ein Zustand für beide Rollen.
//   1. Verwaltung bietet an → Partner nimmt an → Verwaltung sieht die vereinbarte Fassung. Beide Haken sind leer, ohne sie
//      geht nichts hinaus; gesendet wird genau die Fassung der Vorschau.
//   2. Statt der direkten Formulare steht der Verweis auf das Angebot; Zurückziehen und Ersetzen.
//   3. Der Stand ändert sich während der Bestätigung: kein Angebot, Eingaben bleiben, der neue Stand steht da.
//   4. Verbindungsabbruch in der Verwaltung: der neu geladene Stand entscheidet.
//   5. Gesperrt, verstrichener Beginn und ohne Angebot vorgemerkte Fassungen sind erkennbar.
//   6. Fehler stehen am Feld, ein Fehler in den Level-Regeln klappt sie auf.
//   7. Partner lehnt ab (mit Rückfrage); eine geänderte Fassung beginnt wieder ohne Haken.
//   8. Verbindungsabbruch beim Partner, gespeichert und nicht gespeichert; verstrichener Beginn ohne Aktion.
//   9. Server ohne Angebotsweg: Formulare bleiben, das Portal fragt nicht danach, keine Abmeldung.
//  10. 390 px: kein seitliches Scrollen, beschriftete Werte, 44-px-Ziele in beiden Rollen.
//  11. Folgefassung der Vereinbarung: Hinweis, leerer Haken, Doppelklick = eine Annahme, Verlauf in beiden Rollen.
//  12. Folgefassung geändert (alter Tab), abgelehnt mit Rückfrage, Verbindungsabbruch gespeichert und nicht gespeichert.
//  13. Folgefassung nicht mehr verfügbar; Server ohne Folgefassungen; 390 und 320 px.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { alsAdmin, alsPartner, angebot, folgefassung, neueWelt, vereinbarung } from "./helpers/partnerConditionsMock.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5875, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

let server, browser;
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

const glatt = (t) => t.replace(/\s+/g, " ").trim();
const text = async (page, sel) => glatt(await page.locator(sel).innerText());
async function bereich(page, id) {
  await page.locator(`#${id}`).waitFor({ state: "attached" });
  if (!(await page.locator(`#${id}`).evaluate((d) => d.open))) await page.locator(`#${id} > summary`).click();
  await page.waitForFunction((x) => document.getElementById(x)?.open === true, id);
}
async function admin(welt, opts = {}) {
  const page = await browser.newPage(opts);
  await alsAdmin(page, welt);
  await page.goto(`${BASE}/admin/partners/6`, { waitUntil: "networkidle" });
  return page;
}
async function konto(welt, opts = {}) {
  const page = await browser.newPage(opts);
  await alsPartner(page, welt);
  await page.goto(`${BASE}/partner?page=account`, { waitUntil: "networkidle" });
  return page;
}
const schreibend = (welt) => welt.aufrufe.filter(([a]) => a.startsWith("POST") && !a.endsWith("/preview"));
const zeile = (page, wurzel, key) => page.locator(`${wurzel} [data-kondition="${key}"] > *`).allInnerTexts().then((t) => t.map(glatt));

// Formular öffnen, Beginn und Grundprovision setzen, Vorschau abrufen.
async function vorschau(page, { ab = "2027-02-01", satz = "12" } = {}) {
  await bereich(page, "adm-sp-offer-card");
  await bereich(page, "adm-sp-offer-new");
  await page.fill("#adm-sp-offer-from", ab);
  await page.fill("#adm-sp-offer-base", satz);
  await page.click("#adm-sp-offer-preview-btn");
  await page.locator("#adm-sp-offer-preview").waitFor({ state: "visible" });
}
async function bestaetige(page) {
  await page.click("#adm-sp-offer-submit");
  await page.check("#adm-sp-offer-ack");
  await page.click("#adm-sp-offer-confirm");
}

test("1 — Angebot, Annahme und Stand in beiden Rollen; ohne ausdrückliche Bestätigung geht nichts hinaus", async () => {
  const welt = neueWelt();
  const a = await admin(welt);
  assert.equal(await text(a, "#adm-sp-overview-offer"), "Kein offenes Angebot");
  await vorschau(a);
  assert.deepEqual(await zeile(a, "#adm-sp-offer-preview-diff", "basePercent"), ["Grundprovision", "10,00 %", "12,00 %", "+2,00 Prozentpunkte"]);
  assert.deepEqual((await zeile(a, "#adm-sp-offer-preview-diff", "level1Percent")).slice(-1), ["unverändert"]);
  assert.match(await text(a, "#adm-sp-offer-affected"), /Zugeordnete Kunden 14/);
  assert.match(await text(a, "#adm-sp-offer-preview"), /ab dem 01\.02\.2027 gebucht werden\. Früher gebuchte Sendungen behalten/);
  await a.click("#adm-sp-offer-submit");
  assert.equal(await a.isChecked("#adm-sp-offer-ack"), false, "nichts ist vorausgewählt");
  await a.click("#adm-sp-offer-confirm");
  await a.locator("#adm-sp-offer-ack-error").waitFor({ state: "visible" });
  assert.equal(schreibend(welt).length, 0);
  await a.check("#adm-sp-offer-ack");
  await a.click("#adm-sp-offer-confirm");
  await a.locator("#adm-sp-offer-open").waitFor({ state: "visible" });
  const [, body] = schreibend(welt)[0];
  assert.deepEqual([body.confirmed, body.expectedVersion, body.termsSha256, body.replacesOfferId, body.effectiveFrom, body.terms.basePercent],
    [true, 1, "1".padStart(64, "a"), null, "2027-02-01", "12.00"]);
  assert.equal(await text(a, "#adm-sp-overview-offer"), "Fassung 1 wartet auf Antwort");

  // Der Partner sieht auf der Startseite nur den Hinweis, entschieden wird im Konto.
  const p = await browser.newPage();
  await alsPartner(p, welt);
  await p.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  assert.match(await text(p, "#spp-offer-hint"), /Angebot mit neuen Konditionen vor\. .*Bis Sie zustimmen, ändert sich nichts\./);
  await p.click("#spp-offer-hint-action");
  await p.locator("#spp-condition-offer").waitFor({ state: "visible" });
  // Das Ziel des Hinweises steht am Ende des Wegs oben im Fenster.
  await p.waitForFunction(() => { const y = document.getElementById("spp-conditions").getBoundingClientRect().top; return y >= 0 && y < 200; });
  assert.deepEqual(await zeile(p, "#spp-condition-offer-diff", "basePercent"), ["Grundprovision", "10,00 %", "12,00 %", "+2,00 Prozentpunkte"]);
  assert.equal(await p.isChecked("#spp-condition-consent"), false, "nichts ist vorausgewählt");
  await p.click("#spp-condition-accept");
  await p.locator("#spp-condition-consent-error").waitFor({ state: "visible" });
  assert.equal(schreibend(welt).length, 1, "ohne Haken keine Annahme");
  await p.check("#spp-condition-consent");
  await p.click("#spp-condition-accept");
  await p.locator("#spp-condition-message.alert-success").waitFor({ state: "visible" });
  assert.deepEqual(schreibend(welt)[1], ["POST 101/accept", { version: 1, termsSha256: "1".padStart(64, "a"), accepted: true }]);
  assert.equal(await p.locator("#spp-condition-offer").count(), 0);
  assert.match(await text(p, '[data-vereinbart="1"]'), /Fassung 1 ab 01\.02\.2027 Angenommen/);
  assert.deepEqual((await p.locator('[data-vereinbart="1"] thead th').allInnerTexts()).map(glatt), ["Kondition", "Bisher", "Vereinbart", "Unterschied"]);
  assert.match(await text(p, "#spp-condition-basePercent"), /10,00 %/, "bis zum Beginn gelten die bisherigen Sätze");
  await p.click("#spp-tab-overview");
  await p.locator("#spp-verdienst").waitFor({ state: "visible" });
  assert.equal(await p.locator("#spp-offer-hint").count(), 0, "der Hinweis endet mit der Entscheidung");
  assert.doesNotMatch(await p.locator("body").innerText(), /Anna Admin|Interne Notiz/, "kein Bearbeiter, keine Notiz im Portal");

  await a.click("#adm-sp-refresh");
  await a.locator('#adm-sp-offer-card [data-vereinbart="1"]').waitFor({ state: "visible" });
  assert.equal(await text(a, "#adm-sp-overview-offer"), "Fassung 1 gilt ab 01.02.2027");
  assert.deepEqual(welt.fremd.filter((f) => /rates|level-rules|caps/.test(f)), []);
  await p.close(); await a.close();
});

test("2 — Verweis statt direkter Formulare; Zurückziehen und Ersetzen", async () => {
  const welt = neueWelt();
  const a = await admin(welt);
  for (const [karte, formular, zeiger] of [["adm-sp-rates-card", "adm-sp-rates-new", "adm-sp-rates-pointer"],
    ["adm-sp-levels-card", "adm-sp-levels-new", "adm-sp-levels-pointer"], ["adm-sp-partner-cap-card", "adm-sp-pcap-new", "adm-sp-pcap-pointer"]]) {
    await bereich(a, karte);
    assert.equal(await a.locator(`#${formular}`).count(), 0, `${formular}: Änderungen laufen über das Angebot`);
    assert.match(await text(a, `#${zeiger}`), /nur über ein Konditionsangebot möglich/);
  }
  assert.equal(await a.locator("#adm-sp-rates-history").count(), 1, "der Verlauf bleibt");
  await a.click("#adm-sp-rates-pointer button");
  assert.equal(await a.locator("#adm-sp-offer-card").evaluate((d) => d.open), true);

  await vorschau(a);
  await bestaetige(a);
  await a.locator("#adm-sp-offer-open").waitFor({ state: "visible" });
  // Neue Fassung: vorbelegt mit dem offenen Vorschlag, ersetzt genau dieses Angebot.
  await bereich(a, "adm-sp-offer-new");
  assert.deepEqual([await a.inputValue("#adm-sp-offer-from"), await a.inputValue("#adm-sp-offer-base")], ["2027-02-01", "12,00"]);
  await vorschau(a, { satz: "13" });
  await a.click("#adm-sp-offer-submit");
  assert.match(await a.locator(".adm-modal").innerText(), /Ersetzt das bisher offene Angebot/);
  await a.check("#adm-sp-offer-ack");
  await a.click("#adm-sp-offer-confirm");
  await a.locator("#adm-sp-offer-open h3", { hasText: "Fassung 2" }).waitFor({ state: "visible" });
  assert.equal(schreibend(welt)[1][1].replacesOfferId, 101);
  await a.click("#adm-sp-offer-withdraw");
  await a.click("#adm-sp-offer-withdraw-confirm");
  await a.locator("#adm-sp-offer-message.alert-success").waitFor({ state: "visible" });
  assert.deepEqual(schreibend(welt)[2], ["POST condition-offers/102/withdraw", { version: 2 }]);
  assert.equal(await a.locator("#adm-sp-offer-open").count(), 0, "die Rückmeldung erscheint erst mit dem neuen Stand");
  await bereich(a, "adm-sp-offer-history");
  assert.deepEqual((await a.locator("#adm-sp-offer-history .adm-sp-history-item > summary").allInnerTexts()).map(glatt),
    ["Fassung 2 ab 01.02.2027 · Zurückgezogen", "Fassung 1 ab 01.02.2027 · Durch neue Fassung ersetzt"]);
  await a.close();
});

test("3 — der Stand ändert sich während der Bestätigung: kein Angebot, die Eingaben bleiben", async () => {
  const welt = neueWelt();
  const a = await admin(welt);
  await vorschau(a, { satz: "12,5" });
  welt.stoerung = { status: 409, body: { error: "Das Angebot hat sich geändert. Bitte die aktuelle Fassung prüfen.", code: "CONDITION_OFFER_CHANGED" },
    dabei: () => angebot(welt, { terms: { basePercent: "11.00" } }) };
  await bestaetige(a);
  await a.locator("#adm-sp-offer-message.alert-error").waitFor({ state: "visible" });
  assert.match(await text(a, "#adm-sp-offer-message"), /hat sich geändert/);
  await a.locator("#adm-sp-offer-open").waitFor({ state: "visible" });
  assert.deepEqual((await zeile(a, "#adm-sp-offer-open-diff", "basePercent")).slice(1, 3), ["10,00 %", "11,00 %"], "der andere Stand steht da");
  assert.equal(await a.inputValue("#adm-sp-offer-base"), "12,5", "die Eingaben sind nicht verloren");
  assert.equal(await a.locator(".adm-modal").count(), 0);
  await a.close();
});

test("4 — Verbindungsabbruch in der Verwaltung: der neu geladene Stand entscheidet", async () => {
  const welt = neueWelt();
  const a = await admin(welt);
  await vorschau(a);
  welt.stoerung = "vorher-abbruch";
  await bestaetige(a);
  await a.locator("#adm-sp-offer-message.alert-error").waitFor({ state: "visible" });
  assert.equal(welt.offers.length, 0);
  assert.equal(await a.locator("#adm-sp-offer-preview").isVisible(), true, "die Vorschau bleibt für den nächsten Versuch");
  welt.stoerung = "abbruch";
  await bestaetige(a);
  await a.locator("#adm-sp-offer-message.alert-success").waitFor({ state: "visible" });
  assert.equal(welt.offers.length, 1, "gespeichert, obwohl die Antwort verloren ging");
  assert.equal(await a.locator("#adm-sp-offer-open").isVisible(), true);
  welt.stoerung = "abbruch";
  await a.click("#adm-sp-offer-withdraw");
  await a.click("#adm-sp-offer-withdraw-confirm");
  await a.locator("#adm-sp-offer-message.alert-success", { hasText: "zurückgezogen" }).waitFor({ state: "visible" });
  await a.close();
});

test("5 — gesperrt, verstrichener Beginn und ohne Angebot vorgemerkte Fassungen sind erkennbar", async () => {
  const gesperrt = await admin(neueWelt({ blockedCode: "SALES_PARTNER_AGREEMENT_MISSING" }));
  await bereich(gesperrt, "adm-sp-offer-card");
  assert.match(await text(gesperrt, "#adm-sp-offer-blocked"), /keine angenommene Vertriebspartnervereinbarung/);
  assert.equal(await gesperrt.locator("#adm-sp-offer-new").count(), 0);
  await gesperrt.close();

  const welt = neueWelt({ unilateralUpcoming: [{ kind: "rates", id: 4, scope: "partner", validFrom: "2027-03-01", createdAt: "2026-11-01T10:00:00Z" }] });
  angebot(welt, { terms: { basePercent: "12.00" }, effectiveFrom: "2026-12-30", startPassed: true });
  const a = await admin(welt);
  await a.locator("#adm-sp-offer-unilateral").waitFor({ state: "visible" });
  assert.match(await text(a, "#adm-sp-offer-unilateral"), /Provisionssätze ab 01\.03\.2027/);
  assert.match(await text(a, "#adm-sp-offer-open"), /Beginn verstrichen .*bisherigen Konditionen gelten weiter\. Für eine Änderung ist eine neue Fassung nötig\./);
  assert.equal(await text(a, "#adm-sp-overview-offer"), "Fassung 1: Beginn verstrichen");
  await bereich(a, "adm-sp-offer-new");
  assert.deepEqual([await a.inputValue("#adm-sp-offer-from"), await a.inputValue("#adm-sp-offer-base")], ["", "12,00"], "ein neuer Beginn wird bewusst gewählt");
  await a.close();
});

test("6 — Fehler am Feld; ein Fehler in den Level-Regeln klappt sie auf; die Teamberechnung ist nur bei Unterschied wählbar", async () => {
  const welt = neueWelt();
  const a = await admin(welt);
  await bereich(a, "adm-sp-offer-card");
  await bereich(a, "adm-sp-offer-new");
  assert.equal(await a.locator("#adm-sp-offer-rule").count(), 0);
  await a.fill("#adm-sp-offer-from", "2026-12-30");
  await a.fill("#adm-sp-offer-base", "120");
  await a.locator("#adm-sp-offer-min-packages").evaluate((el) => { el.closest("details").open = true; });
  await a.fill("#adm-sp-offer-min-packages", "0");
  await a.locator("#adm-sp-offer-levels > summary").click();
  await a.click("#adm-sp-offer-preview-btn");
  assert.match(await text(a, "#adm-sp-offer-effectiveFrom-error"), /früheste mögliche Beginn ist der 31\.12\.2026/);
  assert.equal(await a.locator("#adm-sp-offer-basePercent-error").isVisible(), true);
  assert.equal(await a.locator("#adm-sp-offer-min-packages").isVisible(), true, "der Fehler steht nicht im Verborgenen");
  assert.equal(welt.aufrufe.filter(([x]) => x.endsWith("/preview")).length, 0);
  await a.fill("#adm-sp-offer-base", "10");
  await a.fill("#adm-sp-offer-min-packages", "2");
  await a.fill("#adm-sp-offer-from", "2027-02-10");
  await a.selectOption("#adm-sp-offer-rule", "2");
  welt.stoerung = { status: 400, body: { error: "Geänderte Stufen gelten je Monat. Bitte einen Monatsersten als Beginn wählen.", code: "VALID_FROM_INVALID", field: "effectiveFrom" } };
  await a.click("#adm-sp-offer-preview-btn");
  await a.locator("#adm-sp-offer-effectiveFrom-error", { hasText: "Monatsersten" }).waitFor({ state: "visible" });
  await a.fill("#adm-sp-offer-from", "2027-02-01");
  await a.click("#adm-sp-offer-preview-btn");
  await a.locator("#adm-sp-offer-preview").waitFor({ state: "visible" });
  assert.deepEqual((await zeile(a, "#adm-sp-offer-preview-diff", "commissionRule")).slice(1), ["Volle Basis", "Basis nach Direktprovision", "geändert"]);
  assert.deepEqual((await zeile(a, "#adm-sp-offer-preview-diff", "minPackages")).slice(1), ["3", "2", "−1"]);
  await a.close();
});

test("7 — Ablehnen mit Rückfrage; eine geänderte Fassung beginnt wieder ohne Haken", async () => {
  const welt = neueWelt();
  angebot(welt, { terms: { basePercent: "12.00" } });
  const p = await konto(welt);
  await p.check("#spp-condition-consent");
  welt.stoerung = { status: 409, body: { error: "roher Text", code: "CONDITION_OFFER_CHANGED" },
    dabei: () => { welt.offers[0].status = "superseded"; angebot(welt, { terms: { basePercent: "9.00" } }); } };
  await p.click("#spp-condition-accept");
  await p.locator("#spp-condition-message.alert-error").waitFor({ state: "visible" });
  assert.equal(await text(p, "#spp-condition-message"), "Das Angebot wurde inzwischen geändert. Bitte prüfen Sie den aktuellen Stand.");
  await p.locator('#spp-condition-offer[data-fassung="2"]').waitFor({ state: "visible" });
  assert.equal(await p.isChecked("#spp-condition-consent"), false, "die Zustimmung galt der alten Fassung");
  assert.deepEqual((await zeile(p, "#spp-condition-offer-diff", "basePercent")).slice(1), ["10,00 %", "9,00 %", "−1,00 Prozentpunkte"]);
  const vorher = schreibend(welt).length;
  await p.click("#spp-condition-decline");
  assert.match(await text(p, "#spp-condition-decline-ask"), /ablehnen\? Ihre bisherigen Konditionen gelten weiter\./);
  assert.equal(schreibend(welt).length, vorher, "erst die Rückfrage, dann die Ablehnung");
  await p.click("#spp-condition-decline-confirm");
  await p.locator("#spp-condition-message.alert-success").waitFor({ state: "visible" });
  assert.deepEqual(schreibend(welt).at(-1), ["POST 102/decline", { version: 2, termsSha256: "2".padStart(64, "a") }]);
  assert.match(await text(p, "#spp-condition-history"), /Fassung 2 ab 01\.02\.2027: Abgelehnt am 30\.12\.2026/);
  await p.close();
});

test("8 — Verbindungsabbruch beim Partner: gespeichert oder nicht, die Seite sagt es; verstrichener Beginn ohne Aktion", async () => {
  const welt = neueWelt();
  angebot(welt, { terms: { basePercent: "12.00" } });
  const p = await konto(welt);
  welt.stoerung = "vorher-abbruch";
  await p.check("#spp-condition-consent");
  await p.click("#spp-condition-accept");
  await p.locator("#spp-condition-message.alert-error").waitFor({ state: "visible" });
  assert.equal(await text(p, "#spp-condition-message"), "Ihre Entscheidung wurde nicht gespeichert. Bitte versuchen Sie es erneut.");
  assert.equal(welt.offers[0].status, "offered");
  welt.stoerung = "abbruch";
  await p.check("#spp-condition-consent");
  await p.click("#spp-condition-accept");
  await p.locator("#spp-condition-message.alert-success").waitFor({ state: "visible" });
  assert.equal(welt.offers[0].status, "accepted");
  await p.close();

  const alt = neueWelt();
  angebot(alt, { terms: { basePercent: "12.00" }, startPassed: true });
  const q = await konto(alt);
  assert.match(await text(q, "#spp-condition-offer"), /Beginn verstrichen .*lässt sich nicht mehr annehmen\. Ihre bisherigen Konditionen gelten weiter\./);
  assert.equal(await q.locator("#spp-condition-accept, #spp-condition-decline, #spp-condition-consent").count(), 0);
  await q.close();
});

test("9 — Server ohne Angebotsweg: die Formulare bleiben, das Portal fragt nicht danach und meldet nicht ab", async () => {
  const welt = neueWelt({ alt: true });
  const a = await admin(welt);
  assert.equal(await a.locator("#adm-sp-offer-card").count(), 0);
  assert.equal(await a.locator("#adm-sp-overview-offer").count(), 0);
  for (const [karte, formular] of [["adm-sp-rates-card", "adm-sp-rates-new"], ["adm-sp-levels-card", "adm-sp-levels-new"], ["adm-sp-partner-cap-card", "adm-sp-pcap-new"]]) {
    await bereich(a, karte);
    assert.equal(await a.locator(`#${formular}`).count(), 1, formular);
  }
  await a.close();
  welt.aufrufe.length = 0;
  const p = await konto(welt);
  await p.locator("#spp-agreement").waitFor({ state: "visible" });
  assert.equal(await p.locator("#spp-conditions").count(), 0);
  assert.deepEqual(welt.aufrufe, []);
  assert.equal(new URL(p.url()).pathname, "/partner");
  await p.close();

  // Vor der Freigabe legt die Verwaltung die Konditionen fest: Formular da, kein Abruf von Angeboten.
  const antrag = neueWelt({ partnerStatus: "pending" });
  const b = await admin(antrag);
  await bereich(b, "adm-sp-levels-card");
  assert.equal(await b.locator("#adm-sp-levels-new").count(), 1);
  assert.deepEqual(antrag.aufrufe, []);
  await b.close();
});

test("10 — 390 px: kein seitliches Scrollen, beschriftete Werte, 44-px-Ziele in beiden Rollen", async () => {
  const opts = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
  const welt = neueWelt();
  angebot(welt, { terms: { basePercent: "12.00", maxOwnRatePercent: "30.00" } });
  const p = await konto(welt, opts);
  const a = await admin(welt, opts);
  await bereich(a, "adm-sp-offer-card");
  await bereich(a, "adm-sp-offer-new");
  for (const [page, wurzel] of [[p, "#spp-conditions"], [a, "#adm-sp-offer-card"]]) {
    await page.locator(`${wurzel} .kon-tabelle`).first().waitFor({ state: "visible" });
    const m = await page.evaluate((w) => {
      const el = document.querySelector(w);
      const zelle = el.querySelector(".kon-tabelle td");
      return {
        breite: document.documentElement.scrollWidth,
        label: getComputedStyle(zelle, "::before").content,
        klein: [...el.querySelectorAll("button, summary, input:not([type=checkbox]), select, label.spp-zustimmung-satz, label.adm-sp-choice")].filter((e) => e.checkVisibility())
          .map((e) => ({ t: (e.textContent || e.id).trim().slice(0, 40), h: Math.round(e.getBoundingClientRect().height) })).filter((x) => x.h < 44),
      };
    }, wurzel);
    assert.ok(m.breite <= 390, `${wurzel}: die Seite scrollt seitlich (${m.breite})`);
    assert.equal(m.label, '"Heute"');
    assert.deepEqual(m.klein, [], `${wurzel}: Ziele unter 44 px`);
    await page.setViewportSize({ width: 320, height: 800 });
    await page.waitForTimeout(200);
    const schmal = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(schmal <= 320, `${wurzel}: bei 320 px scrollt die Seite seitlich (${schmal})`);
  }
  await p.close(); await a.close();
});

const fassungen = (welt) => welt.aufrufe.filter(([a]) => a.startsWith("POST agreement/"));
const sha = (version) => folgefassung(version).documentSha256;

test("11 — Folgefassung der Vereinbarung: Hinweis, leerer Haken, Doppelklick nimmt einmal an, Verlauf in beiden Rollen", async () => {
  const welt = neueWelt({ vereinbarung: vereinbarung("1.1") });
  const p = await browser.newPage();
  await alsPartner(p, welt);
  await p.goto(`${BASE}/partner`, { waitUntil: "networkidle" });
  assert.match(await text(p, "#spp-agreement-hint"), /Neue Fassung der Vertriebspartnervereinbarung Fassung 1\.1\. Bitte lesen Sie das Dokument/);
  await p.click("#spp-agreement-hint-action");
  await p.locator("#spp-agreement-offer").waitFor({ state: "visible" });
  await p.waitForFunction(() => { const y = document.getElementById("spp-agreement-section").getBoundingClientRect().top; return y >= 0 && y < 200; });
  assert.match(await text(p, "#spp-agreement-offer"), /Ihre Entscheidung steht aus .*Sie entscheiden frei\. Solange Sie nicht zustimmen, gilt Ihre bisherige Fassung 1\.0 weiter\./);
  assert.match(await p.getAttribute("#spp-agreement-offer-document", "href"), /\/api\/legal\/sales_partner_agreement\/1\.1$/);
  assert.equal(await p.locator("#spp-agreement-history").count(), 0, "ein einzelner Eintrag steht schon als geltende Fassung da");
  assert.equal(await p.isChecked("#spp-agreement-consent"), false, "nichts ist vorausgewählt");
  await p.click("#spp-agreement-accept");
  await p.locator("#spp-agreement-consent-error").waitFor({ state: "visible" });
  assert.deepEqual(fassungen(welt), [], "Ansehen und Klicken ohne Haken senden nichts");

  await p.check("#spp-agreement-consent");
  await p.locator("#spp-agreement-accept").evaluate((b) => { b.click(); b.click(); });
  await p.locator("#spp-agreement-message.alert-success").waitFor({ state: "visible" });
  assert.deepEqual(fassungen(welt), [["POST agreement/accept", { version: "1.1", documentSha256: sha("1.1"), accepted: true }]]);
  assert.equal(await text(p, "#spp-agreement-message"), "Sie haben der Vertriebspartnervereinbarung in der Fassung 1.1 zugestimmt.");
  assert.equal(await p.locator("#spp-agreement-offer").count(), 0);
  assert.match(await p.getAttribute("#spp-agreement-document", "href"), /\/1\.1$/, "geltend ist jetzt die neue Fassung");
  const verlauf = (await p.locator("#spp-agreement-history li").allInnerTexts()).map(glatt);
  assert.equal(verlauf.length, 2);
  assert.match(verlauf[0], /^Fassung 1\.0: angenommen am 01\.10\.2026, \d\d:30 (?!Gilt derzeit)/);
  assert.match(verlauf[1], /^Fassung 1\.1: angenommen am 02\.02\.2027, \d\d:00 Gilt derzeit/);
  assert.deepEqual(await p.locator("#spp-agreement-history a").evaluateAll((l) => l.map((a) => new URL(a.href).pathname)),
    ["/api/legal/sales_partner_agreement/1.0", "/api/legal/sales_partner_agreement/1.1"]);
  await p.click("#spp-tab-overview");
  await p.locator("#spp-verdienst").waitFor({ state: "visible" });
  assert.equal(await p.locator("#spp-agreement-hint").count(), 0, "der Hinweis endet mit der Entscheidung");
  await p.close();

  const a = await admin(welt);
  await bereich(a, "adm-sp-master-card");
  assert.equal(await a.locator("#adm-sp-agreement-history li").count(), 2);
  assert.match(await text(a, "#adm-sp-agreement-history"), /Fassung 1\.1: angenommen am 02\.02\.2027, \d\d:00 Gilt derzeit/);
  assert.equal(await a.locator("#adm-sp-agreement-history button").count(), 0, "die Verwaltung entscheidet nicht für den Partner");
  await a.close();
});

test("12 — Folgefassung: geänderter Stand beginnt ohne Haken, Ablehnen mit Rückfrage, Verbindungsabbruch", async () => {
  const welt = neueWelt({ vereinbarung: vereinbarung("1.1") });
  const p = await konto(welt);
  // Alter Tab: Inzwischen ist eine andere Fassung ausgewählt.
  welt.vereinbarung.offered = folgefassung("1.2");
  await p.check("#spp-agreement-consent");
  await p.click("#spp-agreement-accept");
  await p.locator("#spp-agreement-message.alert-error").waitFor({ state: "visible" });
  assert.equal(await text(p, "#spp-agreement-message"), "Inzwischen liegt eine andere Fassung vor. Bitte lesen Sie sie und entscheiden Sie neu.");
  await p.locator('#spp-agreement-offer[data-fassung="1.2"]').waitFor({ state: "visible" });
  assert.equal(await p.isChecked("#spp-agreement-consent"), false, "die Zustimmung galt der alten Fassung");
  assert.equal(welt.vereinbarung.history.length, 1);

  await p.click("#spp-agreement-decline");
  assert.match(await text(p, "#spp-agreement-decline-ask"), /ablehnen\? Ihre bisherige Fassung 1\.0 gilt weiter\./);
  assert.equal(fassungen(welt).length, 1, "erst die Rückfrage, dann die Ablehnung");
  welt.stoerung = "abbruch";
  await p.click("#spp-agreement-decline-confirm");
  await p.locator("#spp-agreement-message.alert-success").waitFor({ state: "visible" });
  assert.equal(await text(p, "#spp-agreement-message"), "Sie haben die Fassung 1.2 abgelehnt.");
  assert.deepEqual(fassungen(welt).at(-1), ["POST agreement/decline", { version: "1.2", documentSha256: sha("1.2") }]);
  assert.match(await text(p, "#spp-agreement-offer"), /Abgelehnt .*Ihre bisherige Fassung 1\.0 gilt weiter\. Sie können der neuen Fassung weiterhin zustimmen\./);
  assert.equal(await p.locator("#spp-agreement-decline").count(), 0);

  // Nicht gespeichert: Die Seite sagt es, der Haken bleibt für den nächsten Versuch.
  await p.check("#spp-agreement-consent");
  welt.stoerung = "vorher-abbruch";
  await p.click("#spp-agreement-accept");
  await p.locator("#spp-agreement-message.alert-error").waitFor({ state: "visible" });
  assert.equal(await text(p, "#spp-agreement-message"), "Ihre Entscheidung wurde nicht gespeichert. Bitte versuchen Sie es erneut.");
  await p.check("#spp-agreement-consent");
  await p.click("#spp-agreement-accept");
  await p.locator("#spp-agreement-message.alert-success").waitFor({ state: "visible" });
  assert.deepEqual(welt.vereinbarung.history.map((h) => [h.version, h.decision, h.inForce]),
    [["1.0", "accepted", false], ["1.2", "declined", false], ["1.2", "accepted", true]]);
  await p.close();
});

test("13 — Folgefassung nicht mehr verfügbar; Server ohne Folgefassungen; 390 und 320 px", async () => {
  const welt = neueWelt({ vereinbarung: vereinbarung("1.1") });
  const p = await konto(welt, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const pruefe = async (stelle) => {
    for (const width of [390, 320]) {
      await p.setViewportSize({ width, height: 844 });
      await p.waitForTimeout(200);
      const m = await p.evaluate(() => ({ breite: document.documentElement.scrollWidth,
        klein: [...document.querySelectorAll("#spp-agreement-section button, #spp-agreement-section a, #spp-agreement-section label.spp-zustimmung-satz")]
          .filter((e) => e.checkVisibility()).map((e) => [e.id || e.textContent.trim().slice(0, 40), Math.round(e.getBoundingClientRect().height)]).filter(([, h]) => h < 44) }));
      assert.ok(m.breite <= width, `${stelle}: bei ${width} px scrollt die Seite seitlich (${m.breite})`);
      assert.deepEqual(m.klein, [], `${stelle}: Ziele unter 44 px`);
    }
  };
  await p.locator("#spp-agreement-offer").waitFor({ state: "visible" });
  await pruefe("Angebot");
  welt.vereinbarung.history.push({ version: "1.1", decision: "declined", decidedAt: "2027-02-02T08:00:00.000Z", inForce: false, document: null });
  welt.vereinbarung.offered = null;
  await p.check("#spp-agreement-consent");
  await p.click("#spp-agreement-accept");
  await p.locator("#spp-agreement-message.alert-error").waitFor({ state: "visible" });
  assert.equal(await text(p, "#spp-agreement-message"), "Diese Fassung steht nicht mehr zur Entscheidung.");
  assert.equal(await p.locator("#spp-agreement-offer").count(), 0);
  assert.equal(await p.locator("#spp-agreement-history li").count(), 2);
  await pruefe("Verlauf");
  await p.close();

  const alt = await konto(neueWelt());
  await alt.locator("#spp-agreement-version").waitFor({ state: "visible" });
  assert.equal(await alt.locator("#spp-agreement-offer, #spp-agreement-history, #spp-agreement-message").count(), 0);
  assert.equal(new URL(alt.url()).pathname, "/partner");
  await alt.close();
});
