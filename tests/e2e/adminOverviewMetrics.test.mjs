// E2E: Admin → Übersicht — Kennzahlen-Statusparameter und Partial-Success-
// Fehlertext (echter Dev-Server). Prüft, was eine Quelltextprüfung nicht
// erreicht: dass die fünf Kennzahlen-Requests exakt den realen
// Backend-Vertrag treffen (nicht nur irgendeine Querystring), dass ein
// einzelner Ausfall nicht mehr fälschlich "alle Kennzahlen" behauptet, und
// dass "Aktualisieren"/"Erneut versuchen" wirklich alle fünf neu laden.
//
// UX-Paket 2 (bewusste Ankeränderung): dieselben fünf Requests, aber die Werte
// stehen an zwei Stellen — Kunden und offene Rechnungen als ruhige Kennzahlen
// (`.adm-metric-value`), überfällige Rechnungen, Stornierungen und Support als
// Aufgaben unter „Zu erledigen" (`[data-task] .adm-ops-count`; eine 0 steht in
// der Zeile „Keine offenen Fälle", ein unbekannter Wert in „Anzahl nicht
// verfügbar"). `fuenfWerte` liest sie in der bisherigen Reihenfolge. Neu: die
// zwei Zähler des Partnerprogramms (offene Anträge, Versandnachweise).
//
// Die Mocks bilden den echten Backend-Vertrag nach (siehe routes/admin.js):
//   • GET /admin/cancellation-requests: status ∈ {pending,in_review,accepted,
//     rejected} oder — seit Package C — der Filterwert "open" (pending UND
//     in_review); jeder andere Wert → 400 CANCELLATION_STATUS_INVALID. Die
//     Kennzahl „Offene Stornierungen" sendet "open" und zeigt dessen Zähler.
//   • GET /admin/invoices: status wird NUR bei "unpaid"/"paid" gefiltert;
//     jeder andere Wert wird vom Backend still IGNORIERT — die Antwort bleibt
//     200, liefert aber den ungefilterten Gesamtbestand statt der erwarteten
//     Teilmenge. Ein regressiertes status:"open" würde hier keinen Fehler
//     werfen, sondern eine falsche (zu hohe) Zahl anzeigen — deshalb prüft
//     dieser Test den KONKRETEN Wert, nicht nur den Response-Status.
//   • GET /admin/support-requests: status=needs_action ist die Menge der Aufgabe (offen oder auf unsere Antwort wartend);
//     ein Backend ohne diesen Wert antwortet 400, dann zählt status=open.
//   • GET /admin/users?status=pending: der Zähler der Aufgabe „Freischaltungen“.
//   • „Kunden“: eigener Zähler GET /admin/metrics/customer-accounts (nur echte
//     Kundenkonten); das total von GET /admin/users ist bewusst eine andere Zahl.
//
// Alle Backendantworten sind gemockt; es wird KEIN echter Server verändert.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { pruefeRuheregeln } from "./helpers/ruhe.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5238, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const ADMIN = {
  id: 1, email: "admin@confidaraexpress.de", company_name: "ConfidaraExpress GmbH",
  name: "Anna Admin", role: "admin", status: "approved", country: "DE",
};

const CANCELLATION_VALID_STATUSES = new Set(["open", "pending", "in_review", "accepted", "rejected"]);

// Feste, voneinander verschiedene Zähler je Filter — so beweist ein Test, dass
// eine Kennzahl tatsächlich den zu IHREM Filter gehörenden Wert zeigt und
// nicht zufällig einen benachbarten (z. B. den ungefilterten Rechnungsbestand).
const TOTALS = { users: 11, usersPending: 1, customerAccounts: 9, invoicesUnpaid: 6, invoicesOverdue: 2, invoicesUnfiltered: 19,
  cancellationsPending: 4, cancellationsOpen: 7, support: 5, supportOpen: 3,
  // UX-Paket 2: offene Partneranträge und die Versandnachweis-Queue; der
  // ungefilterte Partnerbestand ist bewusst eine andere Zahl.
  partnersPending: 3, partnersUnfiltered: 23, dispatchEvidence: 8 };

let server, browser;

// `state` ist mutierbar, damit ein Test zwischen Ladeversuchen (Retry) das
// Serververhalten ändern kann (z. B. cancellationsStatus 500 → 200).
async function setupRoutes(page, initial = {}) {
  const state = {
    cancellationsStatus: initial.cancellationsStatus ?? 200,
    invoicesStatus: initial.invoicesStatus ?? 200,
    calls: { users: [], customerAccounts: [], invoices: [], cancellations: [], support: [], partners: [], evidence: [] },
  };
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const json = (b, status = 200) =>
      route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });

    if (p.endsWith("/kundenbereich")) return json({ user: ADMIN });

    if (p.endsWith("/admin/metrics/customer-accounts")) {
      state.calls.customerAccounts.push(url.search);
      return json({ total: TOTALS.customerAccounts });
    }

    if (p.endsWith("/admin/users")) {
      state.calls.users.push(url.search);
      return json({ users: [], pagination: { total: url.searchParams.get("status") === "pending" ? TOTALS.usersPending : TOTALS.users } });
    }

    if (p.endsWith("/admin/invoices")) {
      state.calls.invoices.push(url.search);
      if (state.invoicesStatus !== 200) return json({ error: "Serverfehler" }, state.invoicesStatus);
      const status = url.searchParams.get("status");
      const overdue = url.searchParams.get("overdue");
      if (status === "unpaid") return json({ invoices: [], pagination: { total: TOTALS.invoicesUnpaid } });
      if (overdue === "true") return json({ invoices: [], pagination: { total: TOTALS.invoicesOverdue } });
      // Unbekannter/fehlender Statusfilter: das echte Backend ignoriert ihn
      // still und liefert den UNGEFILTERTEN Bestand — kein Fehler, aber eine
      // andere Zahl. Genau daran erkennt der Test ein regressiertes "open".
      return json({ invoices: [], pagination: { total: TOTALS.invoicesUnfiltered } });
    }

    if (p.endsWith("/admin/cancellation-requests")) {
      state.calls.cancellations.push(url.search);
      if (state.cancellationsStatus !== 200) return json({ error: "Serverfehler" }, state.cancellationsStatus);
      const status = url.searchParams.get("status");
      if (!CANCELLATION_VALID_STATUSES.has(status)) {
        return json({ error: "Ungültiger Status.", code: "CANCELLATION_STATUS_INVALID" }, 400);
      }
      // „open" (pending + in_review) hat einen anderen Zähler als „pending" allein — so
      // beweist der Test, welcher Filter tatsächlich ankam.
      return json({ cancellationRequests: [],
        pagination: { total: status === "open" ? TOTALS.cancellationsOpen : TOTALS.cancellationsPending } });
    }

    if (p.endsWith("/admin/support-requests")) {
      state.calls.support.push(url.search);
      const status = url.searchParams.get("status");
      if (initial.ohneNeedsAction && status === "needs_action") return json({ error: "Ungültiger Status." }, 400);
      return json({ supportRequests: [], pagination: { total: status === "needs_action" ? TOTALS.support : TOTALS.supportOpen } });
    }

    // Wie das echte Backend: Statusfilter nur für bekannte Werte, `total` am Wurzelobjekt.
    if (p.endsWith("/admin/sales-partners")) {
      state.calls.partners.push(url.search);
      const status = url.searchParams.get("status");
      return json({ partners: [], total: status === "pending" ? TOTALS.partnersPending : TOTALS.partnersUnfiltered,
        limit: Number(url.searchParams.get("limit")), offset: 0 });
    }
    if (p.endsWith("/admin/dispatch-evidence/queue")) {
      state.calls.evidence.push(url.search);
      return json({ items: [], total: TOTALS.dispatchEvidence, limit: Number(url.searchParams.get("limit")), offset: 0 });
    }

    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  return state;
}

// Wartet, bis alle Zahlen stehen: kein Ladegerüst, keine „…" und keine Zeile „Wird noch geladen".
async function warteAufZahlen(page) {
  await page.waitForFunction(() => !document.querySelector("#adm-todo-loading")
    && !document.querySelector("#adm-todo .ce-skeleton, #adm-todo [aria-busy='true']")
    && ![...document.querySelectorAll(".adm-metric-value, #adm-todo .adm-ops-count")]
      .some((e) => e.textContent.trim() === "…"));
}

async function openOverview(page) {
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  await page.locator(".adm-metric").first().waitFor({ state: "visible" });
  await warteAufZahlen(page);
}

// Wert einer Aufgabe unter „Zu erledigen": Karte (> 0), „Keine offenen Fälle" (0)
// oder „Anzahl nicht verfügbar" (—). Ein fehlender Eintrag wäre ein Fehler („?").
async function aufgabenWert(page, key, label) {
  const karte = page.locator(`#adm-todo [data-task="${key}"] .adm-ops-count`);
  if (await karte.count()) return (await karte.textContent()).trim();
  if (await page.locator("#adm-todo-done", { hasText: label }).count()) return "0";
  if (await page.locator("#adm-todo-unavailable", { hasText: label }).count()) return "—";
  return "?";
}

// Filterhinweis und Adresse wechseln beim Zeichnen, der Abruf startet erst danach: auf den Abruf warten, statt das
// Protokoll sofort zu lesen. Kommt er nicht, scheitert der Fall mit der zuletzt gesendeten Abfrage.
async function letzterAbruf(aufrufe, erfuellt, wo) {
  const passt = () => aufrufe.length > 0 && erfuellt(new URLSearchParams(aufrufe.at(-1)));
  for (const bis = Date.now() + 10000; !passt() && Date.now() < bis;) await new Promise((r) => setTimeout(r, 25));
  assert.ok(passt(), `${wo}: zuletzt ${aufrufe.at(-1)}`);
}

// Die fünf Kennzahlen-Requests in der bisherigen Reihenfolge: Kunden, offene
// Rechnungen (Kennzahlen), überfällige Rechnungen, Stornierungen, Support (Aufgaben).
async function fuenfWerte(page) {
  const kennzahlen = (await page.locator(".adm-metric-value").allTextContents()).map((w) => w.trim());
  return [...kennzahlen,
    await aufgabenWert(page, "invoicesOverdue", "Überfällige Rechnungen"),
    await aufgabenWert(page, "cancellations", "Stornierungsanfragen"),
    await aufgabenWert(page, "support", "Supportanfragen")];
}


test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"],
    { stdio: "ignore", ...DEV_SERVER_SPAWN });
  const deadline = Date.now() + 90000;
  for (;;) {
    try { const r = await fetch(`${BASE}/`); if (r.ok) break; } catch { /* noch nicht bereit */ }
    if (Date.now() > deadline) throw new Error("Vite-Dev-Server nicht gestartet");
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({ executablePath: chromiumExecutablePath() });
});

test.after(async () => {
  try { await browser?.close(); } catch { /* egal */ }
  if (server) {
    stopDevServer(server, "SIGKILL");
  }
});

console.log("\nAlle fünf Kennzahlen — korrekte Parameter, kein Fehlerbanner\n");

test("alle fünf Requests treffen den realen Vertrag; die Werte stammen aus der jeweils gefilterten Antwort", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page);
  await openOverview(page);

  const werte = await fuenfWerte(page);
  // Reihenfolge laut ADMIN_METRICS: Kunden, offene Rechnungen, überfällige
  // Rechnungen, Stornierungen, Support.
  assert.deepEqual(werte, ["9", "6", "2", "7", "5"]);
  // „Kunden“ zeigt den eigenen Zähler (9), nicht das total der Kundenliste (11) — und fragt die Liste
  // dafür gar nicht erst ab.
  assert.notEqual(werte[0], String(TOTALS.users));
  // Die Kundenliste wird genau einmal gefragt: für die Aufgabe „Freischaltungen“, nur mit ihrem Filter und ihrem Zähler.
  assert.equal(state.calls.users.length, 1, "die Kennzahl liest wieder die Kundenliste");
  const konten = new URLSearchParams(state.calls.users[0]);
  assert.deepEqual([konten.get("status"), konten.get("limit")], ["pending", "1"]);
  assert.equal(await aufgabenWert(page, "accountsPending", "Freischaltungen"), String(TOTALS.usersPending));
  // Kunden und offene Rechnungen sind Bestand (Kennzahlen), der Rest Aufgaben.
  assert.equal(await page.locator(".adm-metric-value").count(), 2);

  // Offene Rechnungen zeigt den GEFILTERTEN Bestand (6), nicht den
  // ungefilterten (19) — das beweist, dass status=unpaid tatsächlich ankam.
  assert.notEqual(werte[1], String(TOTALS.invoicesUnfiltered));

  // Kein Fehlerbanner und keine volle Fehlerkarte bei vollem Erfolg.
  assert.equal(await page.locator(".adm-inline-error").count(), 0);
  assert.equal(await page.locator(".ce-state--error").count(), 0);
  assert.equal(await page.locator(".adm-metrics").count(), 1, "die Kennzahlenliste fehlt");

  // Rechnungen senden "open" nie; Stornierungen senden seit Package C genau "open"
  // (pending UND in_review) — und nicht mehr "pending" allein.
  assert.ok(state.calls.invoices.every((qs) => !qs.includes("status=open")),
    `invoices sendete status=open: ${state.calls.invoices}`);
  assert.ok(state.calls.cancellations.length > 0
    && state.calls.cancellations.every((qs) => qs.includes("status=open") && !qs.includes("status=pending")),
    `cancellations sendete nicht status=open: ${state.calls.cancellations}`);
  assert.ok(state.calls.invoices.some((qs) => qs.includes("status=unpaid")),
    "invoices sendete nie status=unpaid");
  // Support zählt genau die Menge, die der Klick öffnet: Anfragen mit Handlungsbedarf — in einem Abruf.
  assert.equal(state.calls.support.length, 1);
  assert.equal(new URLSearchParams(state.calls.support[0]).get("status"), "needs_action");

  // Jede Aufgabe ist EIN Link über die ganze Karte; ihr Ziel trägt den Filter, der gezählt wurde.
  const ziele = Object.fromEntries(await page.locator("#adm-todo .adm-todo > li").evaluateAll((els) => els.map((li) => {
    const a = li.querySelectorAll("a, button");
    const [k, l] = [li.getBoundingClientRect(), a[0]?.getBoundingClientRect()];
    return [li.dataset.task || li.dataset.queue,
      { links: a.length, href: a[0]?.getAttribute("href"), ganz: l ? l.width >= k.width - 4 && l.height >= k.height - 4 : false }];
  })));
  for (const [key, z] of Object.entries(ziele)) {
    assert.equal(z.links, 1, `${key}: nicht genau ein Ziel`);
    assert.ok(z.ganz, `${key}: der Link füllt die Karte nicht`);
  }
  assert.deepEqual(["accountsPending", "invoicesOverdue", "cancellations", "support", "partnerApplications"].map((k) => ziele[k]?.href),
    ["/admin/users?status=pending", "/admin/invoices?overdue=true", "/admin/cancellation-requests?status=open",
      "/admin/support-requests?status=needs_action", "/admin/partners?status=pending"]);

  // Die Zielseite liest den Filter, zeigt ihn als entfernbaren Hinweis und fragt den Server nach derselben Menge.
  await page.locator('#adm-todo [data-task="invoicesOverdue"] a').click();
  await page.waitForURL(`${BASE}/admin/invoices?overdue=true`);
  const hinweis = page.locator('.adm-chip[data-filter="overdue"]');
  await hinweis.waitFor({ state: "visible" });
  await letzterAbruf(state.calls.invoices, (q) => q.get("overdue") === "true", "überfällige Rechnungen");
  await hinweis.click();
  await page.waitForURL(`${BASE}/admin/invoices`);
  await hinweis.waitFor({ state: "detached" });
  await letzterAbruf(state.calls.invoices, (q) => !q.has("overdue"), "alle Rechnungen");

  // Kennzahl „Kunden“: die Liste fragt genau die gezählten Kundenkonten ab; entfernt man den Filter, wieder alle Konten.
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });
  const kunden = page.locator('a.adm-metric[href="/admin/users?konto=kunden"]');
  assert.equal((await kunden.locator(".adm-metric-value").innerText()).trim(), String(TOTALS.customerAccounts));
  await kunden.click();
  await page.waitForURL(`${BASE}/admin/users?konto=kunden`);
  const konto = page.locator('.adm-chip[data-filter="konto"]');
  await konto.waitFor({ state: "visible" });
  await letzterAbruf(state.calls.users, (q) => q.get("role") === "customer", "nur Kundenkonten");
  await konto.click();
  await page.waitForURL(`${BASE}/admin/users`);
  await konto.waitFor({ state: "detached" });
  await letzterAbruf(state.calls.users, (q) => !q.has("role"), "alle Konten");
  await page.close();
});

test("Support an einem Backend ohne „Handlungsbedarf“: der bisherige Zähler, kein Fehlerbanner", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page, { ohneNeedsAction: true });
  await openOverview(page);
  assert.equal(await aufgabenWert(page, "support", "Supportanfragen"), String(TOTALS.supportOpen));
  assert.deepEqual(state.calls.support.map((qs) => new URLSearchParams(qs).get("status")), ["needs_action", "open"]);
  assert.equal(await page.locator(".adm-inline-error").count(), 0);
  await page.close();
});

test("gescheiterte Aktualisierung: die letzten Zahlen bleiben mit „Stand … Uhr“ und „Erneut versuchen“", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page);
  await openOverview(page);
  state.invoicesStatus = 500;
  state.cancellationsStatus = 500;
  await page.getByRole("button", { name: "Aktualisieren" }).click();
  const banner = page.locator(".adm-inline-error");
  await banner.waitFor({ state: "visible" });
  await warteAufZahlen(page);
  assert.deepEqual(await fuenfWerte(page), ["9", "6", "2", "7", "5"], "eine gescheiterte Aktualisierung löscht Zahlen");
  assert.match(await page.locator('#adm-todo [data-task="cancellations"]').textContent(), /Stand \d{2}:\d{2} Uhr/);
  assert.equal(await page.locator("#adm-todo-empty").count(), 0);
  assert.equal(await banner.getByRole("button", { name: "Erneut versuchen" }).isEnabled(), true);
  await page.close();
});

// Package C (dokumentierte Ankeränderung): bis dahin bewies dieser Fall, dass "open"
// am Stornovertrag scheiterte. Das Backend kennt "open" jetzt als pending UND in_review;
// der Fall beweist, dass die Kennzahl GENAU diesen Zähler zeigt — nicht den von pending.
console.log("\nStornierungen — „offen“ heißt pending UND in_review (Package C)\n");

test("„Offene Stornierungen“ zeigt den Zähler von status=open, nicht den von pending allein", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page);
  await openOverview(page);

  const werte = await fuenfWerte(page);
  assert.equal(werte[3], String(TOTALS.cancellationsOpen), "Stornierungen zeigt nicht den Zähler von status=open");
  assert.notEqual(werte[3], String(TOTALS.cancellationsPending));
  assert.equal(state.calls.cancellations.length, 1);
  assert.match(state.calls.cancellations[0], /status=open/);
  await page.close();
});

console.log("\nRechnungen — gefilterter statt ungefilterter Bestand\n");

test("„Offene Rechnungen“ zeigt den mit status=unpaid gefilterten Zähler, nicht den Gesamtbestand", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page);
  await openOverview(page);

  const werte = await fuenfWerte(page);
  assert.equal(werte[1], String(TOTALS.invoicesUnpaid));
  assert.notEqual(werte[1], String(TOTALS.invoicesUnfiltered));
  // Zwei Requests an /admin/invoices (offene + überfällige), keiner mit "open".
  assert.equal(state.calls.invoices.length, 2);
  assert.ok(state.calls.invoices.every((qs) => !qs.includes("status=open")));
  await page.close();
});

console.log("\nPartial-Failure — nur die betroffene Kennzahl fehlt\n");

test("Stornierungen scheitert (500), die anderen vier bleiben real sichtbar — Banner exakt „Einige Zahlen konnten nicht geladen werden.“", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await setupRoutes(page, { cancellationsStatus: 500 });
  await openOverview(page);

  const werte = await fuenfWerte(page);
  assert.deepEqual(werte, ["9", "6", "2", "—", "5"]);

  // Die unbekannte Zahl steht ausdrücklich als „Anzahl nicht verfügbar" da — nie als 0.
  const unbekannt = await page.locator("#adm-todo-unavailable").textContent();
  assert.match(unbekannt, /Anzahl nicht verfügbar:/);
  assert.match(unbekannt, /Stornierungsanfragen/);
  const erledigt = page.locator("#adm-todo-done");
  if (await erledigt.count()) {
    assert.doesNotMatch(await erledigt.textContent(), /Stornierungsanfragen/, "die gescheiterte Zahl wird als erledigt (0) ausgegeben");
  }
  // Der Weg zur Liste bleibt: der Admin kann selbst nachsehen.
  assert.equal(await page.locator("#adm-todo-unavailable a", { hasText: "Stornierungsanfragen" }).getAttribute("href"),
    "/admin/cancellation-requests?status=open");

  // Die Kennzahlen bleiben vollständig sichtbar — keine volle Fehlerkarte.
  assert.equal(await page.locator(".adm-metrics").count(), 1);
  assert.equal(await page.locator(".ce-state--error").count(), 0, "die volle Fehlerkarte ersetzt fälschlich die Übersicht");

  const banner = page.locator(".adm-inline-error");
  await banner.waitFor({ state: "visible" });
  assert.equal((await banner.locator("span").first().textContent()).trim(),
    "Einige Zahlen konnten nicht geladen werden.");
  await page.close();
});

console.log("\nVollständiger Fehlerfall — eine Fehlerkarte statt lauter „—“\n");

test("scheitern alle Abrufe, zeigt die volle Fehlerkarte exakt „Die Übersicht konnte nicht geladen werden.“", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  // Vollständiger Ausfall: ALLE Kennzahlen-Endpunkte antworten 500 (nur die
  // Identitätsprüfung bleibt erreichbar, sonst käme man gar nicht auf die Seite).
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p.endsWith("/kundenbereich")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ user: ADMIN }) });
    }
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "Serverfehler" }) });
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  await page.goto(`${BASE}/admin`, { waitUntil: "networkidle" });

  const fehlerkarte = page.locator(".ce-state--error");
  await fehlerkarte.waitFor({ state: "visible" });
  assert.equal((await page.locator(".ce-state--error .ce-state-title").textContent()).trim(),
    "Die Übersicht konnte nicht geladen werden.");
  // Ohne jeden Wert ersetzt die Fehlerkarte Aufgaben und Kennzahlen — keine Zahl wird behauptet.
  assert.equal(await page.locator(".adm-metrics").count(), 0);
  assert.equal(await page.locator("#adm-todo").count(), 0);
  // Die Bereiche darunter bleiben trotzdem erreichbar.
  assert.ok(await page.locator(".adm-tile").count() >= 6);
  await page.close();
});

console.log("\nRetry — lädt wirklich alle fünf neu, nicht nur die gescheiterte\n");

test("„Erneut versuchen“ lädt alle fünf Kennzahlen neu; nach Erfolg verschwindet der Banner vollständig", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page, { cancellationsStatus: 500 });
  await openOverview(page);

  const banner = page.locator(".adm-inline-error");
  await banner.waitFor({ state: "visible" });
  assert.equal(state.calls.customerAccounts.length, 1);
  assert.equal(state.calls.invoices.length, 2);
  assert.equal(state.calls.cancellations.length, 1);
  assert.equal(state.calls.support.length, 1);

  // Stornierungen erholt sich — der nächste Ladeversuch muss das zeigen.
  state.cancellationsStatus = 200;
  await banner.getByRole("button", { name: /Erneut versuchen/ }).click();
  await page.waitForTimeout(400);

  // Alle vier übrigen Endpunkte wurden ERNEUT aufgerufen, nicht nur der
  // vorher gescheiterte — der Retry lädt bewusst die volle Kennzahlenreihe.
  assert.equal(state.calls.customerAccounts.length, 2, "Kunden wurde beim Retry nicht neu geladen");
  assert.equal(state.calls.invoices.length, 4, "Rechnungen wurden beim Retry nicht neu geladen");
  assert.equal(state.calls.cancellations.length, 2, "Stornierungen wurde beim Retry nicht neu geladen");
  assert.equal(state.calls.support.length, 2, "Support wurde beim Retry nicht neu geladen");

  await page.waitForSelector(".adm-inline-error", { state: "detached", timeout: 5000 });
  assert.equal(await page.locator(".adm-inline-error").count(), 0, "der Banner blieb nach vollständigem Erfolg stehen");
  assert.equal(await page.locator(".ce-state--error").count(), 0);

  await warteAufZahlen(page);
  const werte = await fuenfWerte(page);
  assert.deepEqual(werte, ["9", "6", "2", "7", "5"]);
  await page.close();
});

test("„Aktualisieren“ im Seitenkopf löst denselben vollständigen Ladevorgang aus", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page);
  await openOverview(page);
  assert.equal(state.calls.customerAccounts.length, 1);

  await page.getByRole("button", { name: /Aktualisieren/ }).click();
  await page.waitForTimeout(400);
  assert.equal(state.calls.customerAccounts.length, 2, "Aktualisieren lud die Kunden-Kennzahl nicht neu");
  assert.equal(state.calls.cancellations.length, 2, "Aktualisieren lud die Stornierungen nicht neu");
  assert.equal(state.calls.partners.length, 2, "Aktualisieren lud die Partneranträge nicht neu");
  assert.equal(state.calls.evidence.length, 2, "Aktualisieren lud die Versandnachweise nicht neu");
  await page.close();
});

console.log("\nZu erledigen — die zwei Zähler des Partnerprogramms (UX-Paket 2)\n");

test("Partneranträge und Versandnachweise: Zähler der vorhandenen Listen mit pageSize 1, direkter Weg zur Bearbeitung", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const state = await setupRoutes(page);
  await openOverview(page);

  // Genau ein Abruf je Zähler, nur mit Vertragsparametern und nur dem Zähler (limit=1).
  assert.equal(state.calls.partners.length, 1);
  const antraege = new URLSearchParams(state.calls.partners[0]);
  assert.deepEqual([antraege.get("status"), antraege.get("limit"), antraege.get("offset")], ["pending", "1", "0"]);
  assert.equal(state.calls.evidence.length, 1);
  const nachweise = new URLSearchParams(state.calls.evidence[0]);
  assert.deepEqual([nachweise.get("limit"), nachweise.get("offset")], ["1", "0"]);

  // Der Wert ist der gefilterte Zähler (3), nicht der Partnerbestand (23).
  assert.equal(await aufgabenWert(page, "partnerApplications", "Partneranträge"), String(TOTALS.partnersPending));
  assert.equal(await aufgabenWert(page, "dispatchEvidence", "Versandnachweise"), String(TOTALS.dispatchEvidence));
  assert.equal(await page.locator('[data-task="partnerApplications"] a').getAttribute("href"), "/admin/partners?status=pending");
  assert.equal(await page.locator('[data-task="dispatchEvidence"] a').getAttribute("href"), "/admin/partners/dispatch-evidence");

  // Der Weg führt direkt in die gefilterte Liste der offenen Anträge.
  await page.locator('[data-task="partnerApplications"] a', { hasText: "Anträge prüfen" }).click(); // die Karte ist der Link
  await page.waitForURL(`${BASE}/admin/partners?status=pending`);
  await page.close();
});

test("Wiederkehrende Bewegung ruht im Hintergrundtab und außerhalb des Sichtfelds", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 420 } });
  await setupRoutes(page);
  await openOverview(page);
  const geprueft = await pruefeRuheregeln(page);
  assert.ok(geprueft.some((n) => n.includes("adm-todo-zeichen")), geprueft.join(", "));
  await page.close();
});
