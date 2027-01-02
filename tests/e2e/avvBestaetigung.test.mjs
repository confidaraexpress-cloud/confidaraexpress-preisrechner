// E2E: Vereinbarung zur Auftragsverarbeitung im Kundenbereich, Nachweis und Löschfrist in der Verwaltung.
// Echter Dev-Server, echtes Chromium, gemocktes Backend (helpers/avvMock.mjs).
//
//   A  Auftrag: Dialog vor dem Formular, Häkchen nie vorausgewählt, gesendet wird genau die angezeigte Fassung, danach das Formular
//   B  „Später“ und Escape: kein Formular, nichts gesendet, Fokus zurück am Auslöser
//   C  noch keine Fassung: Hinweis mit Ausweg, kein Formular; Kontakte bleiben möglich
//   D  Kontakte: eigener Absender ohne Dialog, Empfänger mit Dialog
//   E  Ablehnung erst beim Speichern (409): Dialog über dem Formular, genau eine Wiederholung, Eingaben bleiben
//   F  Fassung hat sich geändert: neue Fassung im selben Dialog, wieder ohne Häkchen; offener Ausgang: der Serverstand entscheidet
//   G  Wortlaut nicht ladbar: keine Bestätigung möglich, erneut versuchen
//   H  Konto: Angebot, Nachweis mit PDF und Verlauf; ohne Vereinbarung keine Karte
//   I  Stand nicht abrufbar: das Formular öffnet sich trotzdem (der Server schützt)
//   K  Verwaltung: Nachweis nur lesend; Löschfrist abgelaufen, Zurückstellung mit Grund, Serverfehler am Feld
//   L  Verwaltung: Fallliste mit Monatsnachweisen
//   N  Dialog nicht ladbar (Seite älter als die Auslieferung): Formular offen, Eingaben bleiben, Konto nennt den Ausweg
//   M  320 und 390 px: Dialog und Karten ohne Querüberlauf, Schaltflächen erreichbar
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { ADMIN, FEHLT, SHA, adminSonst, avvRouten, avvZustand, fristZustand } from "./helpers/avvMock.mjs";

const PORT = 5881, BASE = `http://127.0.0.1:${PORT}`;
const ORT = Object.freeze({ timezoneId: "Europe/Berlin", locale: "de-DE" });
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

let server, browser;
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

async function seite(zustand, ziel, { viewport = { width: 1440, height: 950 }, ...rest } = {}) {
  const page = await browser.newPage({ viewport, ...ORT });
  page.setDefaultTimeout(15000);
  await avvRouten(page, zustand, rest);
  await page.goto(`${BASE}${ziel}`, { waitUntil: "domcontentloaded" });
  return page;
}
const dialog = (page) => page.getByRole("dialog", { name: "Vereinbarung zur Auftragsverarbeitung" });
const auftragKnopf = (page) => page.getByRole("button", { name: "Auftrag erstellen" }).first();
const auftragFormular = (page) => page.getByRole("dialog", { name: /Auftrag/ }).filter({ hasNotText: "Auftragsverarbeitung" });
const haken = (page) => dialog(page).getByRole("checkbox");
const bestaetigen = (page) => dialog(page).getByRole("button", { name: "Vereinbarung bestätigen" });
const wortlautDa = (page) => dialog(page).getByText("§ 1 Gegenstand").waitFor({ timeout: 30000 });

test("A — Auftrag: erst die Vereinbarung, dann das Formular; gesendet wird genau die angezeigte Fassung", async () => {
  const z = avvZustand();
  const page = await seite(z, "/dashboard?page=orders");
  await auftragKnopf(page).click();
  await wortlautDa(page);
  assert.equal(await auftragFormular(page).count(), 0, "das Formular wartet");
  assert.equal(await haken(page).isChecked(), false);
  assert.match(norm(await dialog(page).innerText()), /Mit einem Auftrag speichern Sie Angaben zu Ihren Empfängern\..*Fassung 1\.0/);
  // Ohne Häkchen: Meldung am Feld, Fokus dort, nichts gesendet.
  await bestaetigen(page).click();
  await dialog(page).getByRole("alert").filter({ hasText: "Häkchen" }).waitFor();
  assert.equal(await haken(page).evaluate((el) => el === document.activeElement), true);
  assert.equal(z.accepts.length, 0);
  await haken(page).check();
  await bestaetigen(page).dblclick();
  await auftragFormular(page).waitFor();
  assert.equal(await dialog(page).count(), 0);
  assert.deepEqual(z.accepts, [{ version: "1.0", documentSha256: SHA["1.0"], accepted: true }], "genau eine Bestätigung");
  await page.close();
});

test("B — „Später“ und Escape lassen alles, wie es war", async () => {
  const z = avvZustand();
  const page = await seite(z, "/dashboard?page=orders");
  await auftragKnopf(page).click();
  await wortlautDa(page);
  await dialog(page).getByRole("button", { name: "Später" }).click();
  await dialog(page).waitFor({ state: "detached" });
  assert.equal(await auftragKnopf(page).evaluate((el) => el === document.activeElement), true, "Fokus zurück am Auslöser");
  await auftragKnopf(page).click();
  await wortlautDa(page);
  await page.keyboard.press("Escape");
  await dialog(page).waitFor({ state: "detached" });
  assert.equal(await auftragFormular(page).count(), 0);
  assert.equal(z.accepts.length, 0);
  await page.close();
});

test("C — ohne bereitstehende Fassung: Hinweis mit Ausweg statt eines Formulars, das nicht speichern kann", async () => {
  const z = avvZustand({ offered: null, blocked: FEHLT });
  const page = await seite(z, "/dashboard?page=orders");
  await auftragKnopf(page).click();
  const hinweis = page.getByRole("dialog", { name: "Noch nicht verfügbar" });
  await hinweis.waitFor();
  assert.match(norm(await hinweis.innerText()), /Preise vergleichen und Sendungen buchen können Sie schon jetzt/);
  await hinweis.getByRole("button", { name: "Verstanden" }).click();
  await hinweis.waitFor({ state: "detached" });
  assert.equal(await auftragFormular(page).count(), 0);
  await page.close();
});

test("D — Kontakte: der eigene Absender geht ohne Vereinbarung, ein Empfänger nicht", async () => {
  const z = avvZustand();
  const page = await seite(z, "/dashboard?page=addressbook");
  const formular = page.getByRole("dialog").filter({ hasText: "Straße" });
  const neu = page.locator(".page-body, main").first().getByRole("button", { name: /Neue Adresse|(Absender|Empfänger).*(anlegen|hinzufügen|speichern|erstellen)|Adresse (anlegen|hinzufügen)/ }).first();
  await page.getByRole("tab", { name: "Meine Adressen" }).click();
  await neu.click();
  await formular.waitFor();
  assert.equal(z.abfragen, 0, "eigene Absenderadresse ohne Rückfrage");
  await page.keyboard.press("Escape");
  await formular.waitFor({ state: "detached" });
  await page.getByRole("tab", { name: /Empfänger/ }).click();
  await neu.click();
  await wortlautDa(page);
  assert.equal(await formular.count(), 0);
  await haken(page).check();
  await bestaetigen(page).click();
  await formular.waitFor();
  await page.close();
});

test("E — Ablehnung beim Speichern: der Dialog liegt darüber, danach genau eine Wiederholung", async () => {
  // Der Stand war frei und wird gesperrt, während die Seite offen ist (neue Fassung veröffentlicht).
  const z = avvZustand({ offered: null });
  const page = await seite(z, "/dashboard?page=profile");
  await page.locator("#dn-mode").waitFor({ timeout: 30000 });
  z.offered = "1.0"; z.blocked = { orders: "DPA_REQUIRED", deliveryNotes: "DPA_REQUIRED", contacts: "DPA_REQUIRED" };
  await page.locator("#dn-mode").click();
  await page.locator("#dn-mode-confidara").click();
  await wortlautDa(page);
  await haken(page).check();
  await bestaetigen(page).click();
  await dialog(page).waitFor({ state: "detached" });
  await page.waitForFunction(() => !document.querySelector("[aria-busy='true']"));
  const patches = z.schreibend.filter((s) => s.p === "/kunde/profil");
  assert.equal(patches.length, 2, "abgelehnt, bestätigt, genau einmal wiederholt");
  assert.deepEqual(patches[0].body, patches[1].body);
  await page.close();
});

test("F — andere Fassung und offener Ausgang: nie eine Bestätigung ohne Beleg", async () => {
  const z = avvZustand({ accept: (st, body) => {
    if (body.version === "1.0") { st.offered = "2.0"; return [409, { error: "Die Fassung hat sich geändert.", code: "DPA_CHANGED" }]; }
    return null;
  } });
  const page = await seite(z, "/dashboard?page=orders");
  await auftragKnopf(page).click();
  await wortlautDa(page);
  await haken(page).check();
  await bestaetigen(page).click();
  await dialog(page).getByRole("alert").filter({ hasText: "andere Fassung" }).waitFor();
  await dialog(page).getByText("Fassung 2.0").first().waitFor();
  assert.equal(await haken(page).isChecked(), false, "eine andere Fassung beginnt ohne Häkchen");
  await page.close();

  // Antwort geht verloren, gespeichert ist sie: Der neu geladene Stand entscheidet.
  const offen = avvZustand({ accept: (st, body) => {
    st.history = [{ version: body.version, test: false, acceptedAt: "2027-02-02T09:00:00.000Z", pdfPath: null }]; st.offered = null;
    st.blocked = { orders: null, deliveryNotes: null, contacts: null };
    return [502, { error: "Bad Gateway" }];
  } });
  const p2 = await seite(offen, "/dashboard?page=orders");
  await auftragKnopf(p2).click();
  await wortlautDa(p2);
  await haken(p2).check();
  await bestaetigen(p2).click();
  await auftragFormular(p2).waitFor();
  assert.equal(offen.accepts.length, 1);
  await p2.close();

  // Nicht gespeichert: Meldung im Dialog, kein Formular.
  const nicht = avvZustand({ accept: () => [500, { error: "intern" }] });
  const p3 = await seite(nicht, "/dashboard?page=orders");
  await auftragKnopf(p3).click();
  await wortlautDa(p3);
  await haken(p3).check();
  await bestaetigen(p3).click();
  await dialog(p3).getByRole("alert").filter({ hasText: "nicht gespeichert" }).waitFor();
  assert.equal(await auftragFormular(p3).count(), 0);
  await p3.close();
});

test("G — ohne geladenen Wortlaut lässt sich nichts bestätigen", async () => {
  const z = avvZustand({ wortlaut: null });
  const page = await seite(z, "/dashboard?page=orders");
  await auftragKnopf(page).click();
  await dialog(page).getByText("Der Wortlaut konnte nicht geladen werden.").waitFor();
  assert.equal(await haken(page).isDisabled(), true);
  assert.equal(await bestaetigen(page).isDisabled(), true);
  z.wortlaut = "### § 1 Gegenstand\n\nText";
  await dialog(page).getByRole("button", { name: "Erneut versuchen" }).click();
  await wortlautDa(page);
  assert.equal(await haken(page).isDisabled(), false);
  await page.close();
});

test("H — Konto: Angebot, Nachweis mit PDF und Verlauf; ohne Vereinbarung keine Karte", async () => {
  const karte = (p) => p.locator("#konto-auftragsverarbeitung");
  const z = avvZustand({ offered: "2.0", bestaetigt: ["1.0", "0.1"] });
  const page = await seite(z, "/dashboard?page=profile");
  await karte(page).waitFor({ timeout: 30000 });
  assert.match(norm(await karte(page).innerText()), /Neue Fassung.*Fassung 2\.0\. Ihre bestätigte Fassung 1\.0 bleibt gespeichert\./);
  assert.match(norm(await karte(page).locator("[data-avv=bestaetigt]").innerText()), /Fassung 1\.0, bestätigt am 02\.02\.2027/);
  assert.match(norm(await karte(page).locator("[data-avv=verlauf]").innerText()), /Fassung 0\.1.*Testfassung/);
  const [datei] = await Promise.all([page.waitForEvent("download"), karte(page).getByRole("button", { name: "PDF herunterladen (Fassung 1.0)" }).click()]);
  assert.match(datei.suggestedFilename(), /\.pdf$/);
  await karte(page).getByRole("button", { name: "Ansehen und bestätigen" }).click();
  await wortlautDa(page);
  assert.match(norm(await dialog(page).innerText()), /liegt in einer neuen Fassung vor/);
  await haken(page).check();
  await bestaetigen(page).click();
  await karte(page).getByText("Fassung 2.0, bestätigt am").waitFor();
  assert.equal(await karte(page).locator("[data-avv=angebot]").count(), 0);
  await page.close();

  const ohne = await seite(avvZustand({ offered: null }), "/dashboard?page=profile");
  await ohne.locator("#dn-mode").waitFor({ timeout: 30000 });
  await ohne.waitForLoadState("networkidle");
  assert.equal(await karte(ohne).count(), 0);
  await ohne.close();
});

test("I — Stand nicht abrufbar: die Oberfläche sperrt nicht auf Verdacht", async () => {
  const page = await seite(avvZustand({ standStatus: 500 }), "/dashboard?page=orders");
  await auftragKnopf(page).click();
  await auftragFormular(page).waitFor();
  await page.close();
});

test("K — Verwaltung: Nachweis nur lesend, abgelaufene Frist offen, Zurückstellung nur mit Grund", async () => {
  const puts = [];
  const { st, sonst } = adminSonst({
    avv: avvZustand({ offered: null, bestaetigt: ["1.0"] }), puts,
    frist: fristZustand({ dueOn: "2026-12-07", due: true, basis: "not_approved" }),
    putAntwort: (b) => (b.contractEndedOn === "2020-01-01" ? [400, { error: "Das Vertragsende liegt vor der Registrierung.", code: "RETENTION_INVALID", field: "contractEndedOn" }] : null),
  });
  const page = await seite(avvZustand(), "/admin/users/7", { user: ADMIN, sonst });
  const avv = page.locator("#adm-avv"), frist = page.locator("#adm-loeschfrist");
  await avv.waitFor({ timeout: 30000 });
  assert.match(norm(await avv.locator("summary").innerText()), /Fassung 1\.0 bestätigt/);
  await avv.locator("summary").click();
  assert.match(norm(await avv.innerText()), /Fassung 1\.0, bestätigt am 02\.02\.2027, 10:00/);
  assert.equal(await avv.getByRole("button", { name: /bestätigen/ }).count(), 0, "die Verwaltung bestätigt nie für den Kunden");

  await frist.getByText("Zu löschen oder zu anonymisieren seit 07.12.2026.").waitFor();
  assert.equal(await frist.evaluate((el) => el.open), true, "eine abgelaufene Frist öffnet den Bereich");
  await frist.getByLabel("Zurückgestellt bis").fill("2027-03-31");
  await frist.getByRole("button", { name: "Löschfrist speichern" }).click();
  await frist.getByRole("alert").filter({ hasText: "Grund" }).waitFor();
  assert.equal(puts.length, 0);
  await frist.getByLabel("Grund der Zurückstellung").selectOption("open_claim");
  await frist.getByLabel("Vertragsende").fill("2020-01-01");
  await frist.getByRole("button", { name: "Löschfrist speichern" }).click();
  await frist.getByRole("alert").filter({ hasText: "vor der Registrierung" }).waitFor();
  await frist.getByLabel("Vertragsende").fill("");
  await frist.getByRole("button", { name: "Löschfrist speichern" }).click();
  await frist.getByRole("status").filter({ hasText: "Löschfrist gespeichert." }).waitFor();
  assert.deepEqual(puts.at(-1), { contractEndedOn: null, holdUntil: "2027-03-31", holdReason: "open_claim" });
  assert.match(norm(await frist.locator("summary").innerText()), /Zurückgestellt bis 31\.03\.2027/);
  assert.equal(st.frist.due, false);
  await page.close();
});

test("L — Verwaltung: Fallliste und Nachweise der monatlichen Prüfung", async () => {
  const { sonst } = adminSonst({ runs: [{ month: "2027-01", checkedAt: "2027-01-04T06:00:00.000Z", contractEndedDue: 0, pendingDue: 1, onHold: 0, blockedWithoutEnd: 0, partnerApplicationsOpen: 0 }] });
  const page = await seite(avvZustand(), "/admin/aufgaben/retention_due", { user: ADMIN, sonst });
  await page.getByRole("heading", { name: "Löschfrist abgelaufen", level: 1 }).waitFor({ timeout: 30000 });
  await page.getByRole("link", { name: /Kunde 7/ }).waitFor();
  const nachweise = page.getByRole("region", { name: "Monatliche Prüfungen" });
  await nachweise.getByText("Januar 2027").waitFor();
  assert.match(norm(await nachweise.innerText()), /geprüft am 04\.01\.2027, 07:00.*Nie freigeschaltet, Frist abgelaufen 1/);
  await page.close();
});

test("N — lässt sich der Dialog nicht laden, bleiben Seite und Eingaben stehen", async () => {
  const z = avvZustand();
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 }, ...ORT });
  page.setDefaultTimeout(15000);
  await avvRouten(page, z, {});
  let gesperrt = 0;
  await page.route(/AvvDialog\.jsx/, (route) => { gesperrt += 1; return route.abort(); });
  await page.goto(`${BASE}/dashboard?page=addressbook`, { waitUntil: "domcontentloaded" });
  const formular = page.getByRole("dialog").filter({ hasText: "Straße" });
  await page.getByRole("tab", { name: /Empfänger/ }).click();
  await page.locator(".page-body, main").first().getByRole("button", { name: /Neue Adresse|Empfänger.*(anlegen|hinzufügen|speichern|erstellen)|Adresse (anlegen|hinzufügen)/ }).first().click();
  await formular.waitFor({ timeout: 30000 });
  assert.ok(gesperrt > 0, "der Dialog wurde angefordert und nicht ausgeliefert");
  assert.equal(await dialog(page).count(), 0);
  // Der Server lehnt ab: Die Eingabe bleibt, die Oberfläche auch.
  await page.goto(`${BASE}/dashboard?page=profile`, { waitUntil: "domcontentloaded" });
  await page.locator("#dn-mode").waitFor({ timeout: 30000 });
  await page.locator("#dn-mode").click();
  await page.locator("#dn-mode-confidara").click();
  await page.getByText(/Bitte bestätigen Sie zuerst die Vereinbarung/).first().waitFor();
  assert.equal(z.schreibend.filter((s) => s.p === "/kunde/profil").length, 1, "keine Wiederholung ohne Bestätigung");
  const karte = page.locator("#konto-auftragsverarbeitung");
  await karte.getByRole("button", { name: "Ansehen und bestätigen" }).click();
  await karte.getByRole("alert").filter({ hasText: "ließ sich nicht öffnen" }).waitFor();
  assert.equal(z.accepts.length, 0);
  await page.close();
});

test("M — schmale Breiten: nichts läuft quer über, die Bestätigung bleibt erreichbar", async () => {
  for (const viewport of [{ width: 320, height: 640 }, { width: 390, height: 844 }]) {
    const page = await seite(avvZustand(), "/dashboard?page=orders", { viewport });
    await auftragKnopf(page).click();
    await wortlautDa(page);
    const b = await bestaetigen(page).boundingBox();
    assert.ok(b && b.y + b.height <= viewport.height + 1 && b.height >= 44, `${viewport.width}: Schaltfläche im Bild (${JSON.stringify(b)})`);
    assert.equal(await dialog(page).evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true, `${viewport.width}: Dialog ohne Querüberlauf`);
    await page.close();
    const konto = await seite(avvZustand({ offered: "2.0", bestaetigt: ["1.0", "0.1"] }), "/dashboard?page=profile", { viewport });
    await konto.locator("#konto-auftragsverarbeitung").waitFor({ timeout: 30000 });
    assert.equal(await konto.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${viewport.width}: Konto ohne Querüberlauf`);
    await konto.close();
  }
});
