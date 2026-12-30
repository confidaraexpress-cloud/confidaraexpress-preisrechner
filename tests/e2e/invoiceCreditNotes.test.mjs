// E2E: Gutschrift, Teilzahlung und offener Betrag einer Rechnung, Verwaltung und Kundensicht. Echter Dev-Server, echtes
// Chromium, GEMOCKTES Backend. Die Attrappe führt Belege und Zahlungen wie der Server und liefert jeden Betrag selbst;
// die Oberfläche darf nur anzeigen.
//
//   K1  51 Rechnungen, die offene (23,50 €) auf der Folgeseite, 5,00 € gutgeschrieben: Übersicht, Kennzahl, Filter und Suche
//       zeigen 18,50 € und dieselbe Rechnung; die Gutschrift ist ein eigener Beleg mit eigenem PDF
//   K2  Zwei Währungen: je eine Summe, der Weg führt nur in die eigene Währung und überlebt das Neuladen
//   K3  Server ohne diese Felder: Liste und Kennzahl wie bisher
//   A1  Teilzahlung bis zum Rest 0 und Aufheben: ein Klick, eine Buchung; bezahlt erst ohne Rest
//   A2  Gutschrift: Pflichtangaben, Höchstbetrag am Feld, PDF, Aufheben, Erstattung nach einer Zahlung
//   A3  Sammelrechnung mit drei Sendungen: ohne Auswahl keine Gutschrift, nur die gewählte sinkt
//   A4  Verbindungsabbruch: Die Wiederholung trägt denselben Schlüssel
//   A5  Server ohne diese Felder: keine neuen Aktionen, „Als bezahlt markieren“ wie bisher
//   A6  Stornoansicht: alle Belege der Sendung, Belegkorrektur und Erstattung getrennt
//   V   390 px: kein horizontaler Überlauf in Rechnungsdetail, Dialog und Rechnungsliste
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import path from "node:path";

const PORT = 5871, BASE = `http://127.0.0.1:${PORT}`;
const PDF = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
const BILDER = process.env.E2E_BILDER_DIR || "";   // nur für die Sichtprüfung gesetzt

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

const KUNDE = {
  id: 7, email: "einkauf@musterkunde.example", name: "Anna Berger", company_name: "Musterkunde GmbH", role: "customer",
  status: "approved", country: "DE", zip: "70173", city: "Stuttgart", street: "Königstraße 1", vat_id: "DE123456789",
};
const ADMIN = { id: 1, email: "admin@betreiber.example", company_name: "Betreiber", name: "Erika Verwaltung", role: "admin", status: "approved", country: "DE" };
const norm = (s) => s.replace(/\s+/g, " ");
const euro = (cent) => (cent / 100).toFixed(2);

// ── Attrappe: eine Rechnung mit Gutschriften und Zahlungen ───────────────────────────────────────────────────
function rechnung(ueber = {}) {
  return { id: 77, nummer: "CE-RE26-00077", brutto: 2350, waehrung: "EUR", gutschriften: [], zahlungen: [], sendungen: [], schluessel: new Map(), lfd: 0, ...ueber };
}
const summe = (liste) => liste.reduce((s, x) => s + x.cent, 0);
function stand(r) {
  const gut = -summe(r.gutschriften), bezahlt = summe(r.zahlungen);
  const forderung = r.brutto - gut;
  return { gut, bezahlt, offen: Math.max(0, forderung - bezahlt), erstatten: Math.max(0, bezahlt - forderung) };
}
const felder = (r) => {
  const s = stand(r);
  return { open_amount: euro(s.offen), credited_amount: euro(s.gut), paid_amount: euro(s.bezahlt), refund_due: euro(s.erstatten), is_fully_credited: s.gut === r.brutto };
};
const status = (r) => (stand(r).offen === 0 && stand(r).bezahlt > 0 ? "paid" : "unpaid");
const belege = (r) => r.gutschriften.map((g) => ({
  id: g.id, number: g.nummer, kind: g.art, amount: euro(g.cent), currency: r.waehrung, issued_on: "2026-08-02", shipment_id: g.sendung ?? null,
  reverses_id: g.zu ?? null, reversed: r.gutschriften.some((x) => x.zu === g.id), reason: g.grund, approved_by: g.freigabe,
}));

function adminDetail(r, { neu }) {
  const s = stand(r);
  return {
    id: r.id, invoice_number: r.nummer, user_id: 7, customer_number: "CE-K-10042", shipment_id: null, invoice_source: "system", billing_mode: r.sendungen.length ? "consolidated_7d" : "single",
    amount: euro(r.brutto), gross_amount: euro(r.brutto), net_amount: "19.75", vat_amount: "3.75", vat_rate: 0.19, currency: r.waehrung, payment_term: 7,
    status: neu ? status(r) : "unpaid", document_status: "ready", email_status: "sent", is_productive: true, is_payable: neu ? s.offen > 0 : true, is_overdue: false, is_cancelled: false,
    document_mode: "production", is_test_document: false, document_mode_label: "production", due_date: "2099-01-31", created_at: "2026-08-01T10:00:00Z", issued_at: "2026-08-01T10:00:00Z",
    snapshot_company: "Musterkunde GmbH", snapshot_name: "Anna Berger", snapshot_email: "einkauf@musterkunde.example",
    ...(neu ? {
      ...felder(r), manual_source: null, shipments_total: r.sendungen.length,
      shipments: r.sendungen.map((x) => ({ id: x.id, order_confirmation_number: x.nummer, amount: euro(x.cent), insurance: euro(x.versicherung || 0) })),
      credit_notes: belege(r),
      payments: r.zahlungen.map((z) => ({ id: z.id, kind: z.art, amount: euro(z.cent), paid_on: "2026-08-02", reference: z.zweck || null, source: "recorded",
        reverses_id: z.zu ?? null, recorded_by: "Erika Verwaltung", recorded_at: "2026-08-02T09:00:00Z", reversed: r.zahlungen.some((x) => x.zu === z.id) })),
    } : {}),
  };
}

// Ein schreibender Vorgang wie am Server: derselbe Schlüssel bucht nie zweimal.
function vorgang(r, pfad, body) {
  const ablehnung = (status_, code, error, mehr = {}) => [status_, { code, error, ...mehr }];
  if (body.confirm !== true || !/^[A-Za-z0-9_-]{8,64}$/.test(body.idempotencyKey || "")) return ablehnung(400, "VALIDATION_FAILED", "Bitte prüfen Sie die Angaben.");
  if (r.schluessel.has(body.idempotencyKey)) return [200, { ...r.schluessel.get(body.idempotencyKey), replayed: true }];
  const s = stand(r);
  const id = ++r.lfd;
  let m;
  if (pfad === "payments" || pfad === "refunds") {
    const grenze = pfad === "payments" ? s.offen : s.erstatten;
    if (body.amountCents > grenze) return ablehnung(409, pfad === "payments" ? "PAYMENT_EXCEEDS" : "REFUND_EXCEEDS", `Der Betrag ist zu hoch. Möglich sind noch ${euro(grenze).replace(".", ",")} EUR.`, { maxCents: grenze });
    r.zahlungen.push({ id, art: pfad === "payments" ? "payment" : "refund", cent: pfad === "payments" ? body.amountCents : -body.amountCents, zweck: body.reference });
  } else if (pfad === "payment-reversals") {
    const z = r.zahlungen.find((x) => x.id === body.paymentId);
    if (!z) return ablehnung(404, "PAYMENT_NOT_FOUND", "Diese Buchung gibt es nicht.");
    r.zahlungen.push({ id, art: "reversal", cent: -z.cent, zu: z.id, zweck: body.reason });
  } else if (pfad === "credit-notes") {
    const sendung = r.sendungen.find((x) => x.id === body.shipmentId);
    if (r.sendungen.length && !sendung) return ablehnung(400, "CREDIT_NOTE_SHIPMENT_REQUIRED", "Bitte die Sendung auswählen.");
    const grenze = sendung ? sendung.cent + summe(r.gutschriften.filter((g) => g.sendung === sendung.id)) : r.brutto - s.gut;
    if (body.grossCents > grenze) return ablehnung(409, "CREDIT_NOTE_EXCEEDS", `Der Betrag ist zu hoch. Möglich sind noch ${euro(grenze).replace(".", ",")} EUR.`, { maxGrossCents: grenze });
    if (s.bezahlt > r.brutto - s.gut - body.grossCents && !body.acknowledgeRefund) return ablehnung(409, "CREDIT_NOTE_REFUND_ACK_REQUIRED", "Der Kunde hat bereits mehr gezahlt. Bitte bestätigen, dass die Differenz gesondert erstattet wird.");
    r.gutschriften.push({ id, art: "credit", cent: -body.grossCents, nummer: `CE-RK26-0000${id}`, sendung: sendung?.id, grund: body.reason, freigabe: body.approvedBy });
  } else if ((m = /^credit-notes\/(\d+)\/reversal$/.exec(pfad))) {
    const g = r.gutschriften.find((x) => x.id === Number(m[1]));
    r.gutschriften.push({ id, art: "reversal", cent: -g.cent, zu: g.id, nummer: `CE-RK26-0000${id}`, sendung: g.sendung, grund: body.reason, freigabe: body.approvedBy });
  } else return ablehnung(404, "INVOICE_NOT_FOUND", "Nicht gefunden");
  const antwort = { replayed: false, id };
  r.schluessel.set(body.idempotencyKey, antwort);
  return [201, antwort];
}

// ── Kundensicht: 50 bezahlte Rechnungen vor der einen offenen, dazu auf Wunsch eine in Schweizer Franken ──────
const tag = (i) => new Date(Date.UTC(2026, 10, 30) - i * 86400000).toISOString();
function kundenzeilen({ offene, franken, neu }) {
  const zeile = (i, r) => ({
    id: 700 - i, invoice_number: `CE-RE26-00${351 - i}`, invoice_date: tag(i).slice(0, 10), issue_date: tag(i), created_at: tag(i), due_date: "2099-01-15",
    net_amount: 20, currency: r.waehrung, shipment_id: 900 - i, document_status: "ready", download_available: true, status: status(r),
    amount: euro(r.brutto), gross_amount: euro(r.brutto), ...(neu ? { ...felder(r), is_payable: stand(r).offen > 0, credit_notes: belege(r) } : {}),
  });
  const bezahlt = Array.from({ length: 50 }, (_, i) => zeile(i, { brutto: 10000 + i * 100, waehrung: "EUR", gutschriften: [], zahlungen: [{ cent: 10000 + i * 100 }] }));
  return [...bezahlt, zeile(50, offene), ...(franken ? [zeile(51, rechnung({ brutto: 4000, waehrung: "CHF" }))] : [])];
}
const istOffen = (z) => (z.open_amount === undefined ? z.status !== "paid" : Number(z.open_amount) > 0);
function kundenantwort(alle, url, { neu }) {
  const st = url.searchParams.get("status"), waehrung = url.searchParams.get("currency");
  const limit = Number(url.searchParams.get("limit") || 50), ab = Number(url.searchParams.get("cursor") || 0);
  const treffer = alle.filter((z) => (!st || (st === "paid" ? z.status === "paid" : st === "open" ? istOffen(z) : false)) && (!waehrung || z.currency === waehrung));
  const offene = alle.filter(istOffen);
  const je = [...new Set(offene.map((z) => z.currency))].sort((a, b) => (a !== "EUR") - (b !== "EUR")).map((w) => {
    const eigene = offene.filter((z) => z.currency === w);
    return { currency: w, open_amount: eigene.reduce((s, z) => s + Number(z.open_amount ?? z.gross_amount), 0), open_count: eigene.length, overdue_count: 0, next_due_date: "2099-01-15" };
  });
  return {
    invoices: treffer.slice(ab, ab + limit), nextCursor: treffer.length > ab + limit ? String(ab + limit) : null,
    summary: { open_amount: je[0]?.open_amount ?? 0, open_count: offene.length, overdue_count: 0, next_due_date: "2099-01-15", currency: "EUR", mixed_currency: je.length > 1, ...(neu ? { by_currency: je } : {}) },
    ...(st ? { filter: { status: st, total: treffer.length, ...(waehrung ? { currency: waehrung } : {}) } } : {}),
  };
}

const STORNO = {
  cancellationRequest: { id: 12, status: "accepted", reason: "Termin entfällt", createdAt: "2026-08-01T10:00:00Z", decidedAt: "2026-08-02T08:00:00Z" },
  shipment: { id: 11, orderConfirmationNumber: "CE-AB26-00011", status: "booked", priceFinal: 20 },
  customer: { id: 7, companyName: "Musterkunde GmbH", customerNumber: "CE-K-10042" },
};

let server, browser;

async function seite({ ziel, als = ADMIN, r = rechnung(), neu = true, franken = false, breite = 1440, eingriff = null, storno = null } = {}) {
  const context = await browser.newContext({ viewport: { width: breite, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  const z = { r, schreiben: [], abrufe: [], pdfs: [], fehler: [], bezahlt: 0 };
  page.on("pageerror", (e) => z.fehler.push(String(e)));
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname, m = req.method();
    const json = (b, code = 200) => route.fulfill({ status: code, contentType: "application/json", body: JSON.stringify(b) }).catch(() => {});
    let t;
    if (p.endsWith("/kundenbereich")) return json({ user: als, pendingEmailChange: null, companyLogo: null, accountManager: null });
    if ((t = /\/(admin|kunde)\/invoices\/(\d+)\/credit-notes\/(\d+)\/pdf$/.exec(p))) {
      z.pdfs.push([t[1], Number(t[3])]);
      return route.fulfill({ status: 200, contentType: "application/pdf", body: PDF, headers: {
        "content-disposition": `attachment; filename="rechnungskorrektur-CE-RK26-0000${t[3]}.pdf"`, "access-control-expose-headers": "Content-Disposition" } });
    }
    if (p.endsWith("/kunde/invoices")) { z.abrufe.push(url.search); return json(kundenantwort(kundenzeilen({ offene: r, franken, neu }), url, { neu })); }
    if ((t = /\/admin\/invoices\/77\/(.+)$/.exec(p)) && m === "POST") {
      const body = req.postDataJSON();
      z.schreiben.push([t[1], body]);
      const [code, antwort] = vorgang(r, t[1], body);
      if (eingriff && (await eingriff(z.schreiben.length)) === "abbruch") return route.abort("connectionreset");
      await new Promise((f) => setTimeout(f, 150));
      return json(antwort, code);
    }
    if (p.startsWith("/admin/invoices/77") && m === "PATCH") { z.bezahlt++; return json({ message: "ok" }); }
    if (p.endsWith("/admin/invoices/77")) return json({ invoice: adminDetail(r, { neu }) });
    if (/\/admin\/cancellation-requests\/12$/.test(p)) return json(storno);
    if (p.includes("/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    return json({ items: [], users: [], shipments: [], stats: {}, drafts: [], addresses: [], summary: null, nextCursor: null, pagination: { total: 0 } });
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  await page.goto(`${BASE}${ziel}`, { waitUntil: "domcontentloaded" });
  return { context, page, z };
}

const zeilen = (page) => page.locator(".inv-table tbody tr");
const text = async (page, sel) => norm(await page.locator(sel).first().innerText());
const bild = async (page, name) => { if (BILDER) await page.screenshot({ path: path.join(BILDER, `${name}.png`), fullPage: true }); };
const ueberlauf = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const nachVorgang = async (page, meldung) => {
  await page.locator(".alert", { hasText: meldung }).first().waitFor({ timeout: 15000 });
  await page.locator("#adm-inv-payments").waitFor({ timeout: 15000 });
};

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

const MIT_GUTSCHRIFT = () => rechnung({ gutschriften: [{ id: 4, art: "credit", cent: -500, nummer: "CE-RK26-00004", grund: "Falsch berechnet", freigabe: "Erika Nordmann" }] });

test("K1 — 23,50 € minus 5,00 € Gutschrift: Übersicht, Kennzahl, Filter und Suche zeigen dieselben 18,50 €", async () => {
  const { context, page, z } = await seite({ ziel: "/dashboard", als: KUNDE, r: MIT_GUTSCHRIFT() });
  const uebersicht = page.locator(".ov-inv-waehrung");
  await uebersicht.waitFor({ timeout: 30000 });
  assert.match(norm(await uebersicht.innerText()), /^18,50 € 1 offene Rechnung/);
  await uebersicht.getByRole("button", { name: "1 offene Rechnung" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  const zeile = norm(await zeilen(page).first().innerText());
  assert.match(zeile, /CE-RE26-00301/);
  assert.match(zeile, /23,50 € noch offen 18,50 €/, "der Rechnungsbetrag bleibt der des Belegs");
  assert.match(zeile, /Gutschrift \(Rechnungskorrektur\)/);
  assert.match(zeile, /CE-RK26-00004/);
  assert.match(await text(page, ".inv-summary-waehrung"), /^18,50 € 1 offene Rechnung/);
  await bild(page, "kunde-rechnung-gutschrift-1440");
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.locator('.inv-table [data-gutschrift="4"] button').click()]);
  assert.equal(pdf.suggestedFilename(), "rechnungskorrektur-CE-RK26-00004.pdf");
  assert.deepEqual(z.pdfs, [["kunde", 4]]);
  // Suche: findet die Rechnung auch über die Nummer der Gutschrift und nennt die Belegwährung.
  await page.getByRole("search").getByRole("combobox").fill("CE-RK26-00004");
  const treffer = page.getByRole("option").filter({ hasText: "CE-RE26-00301" }).first();
  await treffer.waitFor({ timeout: 10000 });
  assert.match(norm(await treffer.innerText()), /23,50 €/);
  assert.ok(z.abrufe.every((a) => a.includes("open_amounts=1")), "jeder Abruf verlangt die Beträge des Belegs samt Rest");
  assert.deepEqual(z.fehler, []);
  await context.close();
});

test("K2 — zwei Währungen: getrennte Summen, der Weg führt nur in die eigene Währung und überlebt das Neuladen", async () => {
  const { context, page, z } = await seite({ ziel: "/dashboard?page=invoices", als: KUNDE, r: MIT_GUTSCHRIFT(), franken: true });
  await page.locator('.inv-summary-waehrung[data-waehrung="CHF"]').waitFor({ timeout: 30000 });
  assert.deepEqual((await page.locator(".inv-summary-amount").allInnerTexts()).map(norm), ["18,50 €", "40,00 CHF"]);
  await bild(page, "kunde-zwei-waehrungen-1440");
  await page.locator('.inv-summary-waehrung[data-waehrung="CHF"] button').first().click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1);
  assert.match(norm(await zeilen(page).first().innerText()), /40,00 CHF/);
  assert.match(z.abrufe.at(-1), /status=open/);
  assert.match(z.abrufe.at(-1), /currency=CHF/);
  assert.equal(norm(await page.locator(".inv-filter-stand").innerText()), "1 Rechnung in CHF");
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1, null, { timeout: 30000 });
  assert.equal(norm(await page.locator(".inv-filter-stand").innerText()), "1 Rechnung in CHF");
  await page.getByRole("button", { name: "Alle Währungen anzeigen" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 2);
  assert.deepEqual(z.fehler, []);
  await context.close();
});

test("K3 — Server ohne diese Felder: Kennzahl und Liste wie bisher, keine Gutschrift, kein Rest", async () => {
  const { context, page, z } = await seite({ ziel: "/dashboard?page=invoices&status=open", als: KUNDE, neu: false });
  await page.waitForFunction(() => document.querySelectorAll(".inv-table tbody tr").length === 1, null, { timeout: 30000 });
  assert.match(await text(page, ".inv-summary-waehrung"), /^23,50 € 1 offene Rechnung/);
  assert.equal(await page.locator(".inv-amount-rest, .inv-gutschriften").count(), 0);
  assert.deepEqual(z.fehler, []);
  await context.close();
});

test("A1 — Teilzahlung bis zum Rest 0, Aufheben als Gegenbuchung: ein Doppelklick bucht einmal", async () => {
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77" });
  await page.locator("#adm-ledger-pay").waitFor({ timeout: 30000 });
  assert.match(await text(page, "#adm-inv-payment"), /Noch offen 23,50 € Bezahlt 0,00 € Gutgeschrieben 0,00 €/);
  await page.click("#adm-ledger-pay");
  await page.click("#adm-ledger-confirm");
  await page.getByText("Bitte einen Betrag größer als 0 angeben.").waitFor();
  assert.equal(z.schreiben.length, 0, "ohne Betrag ging eine Buchung hinaus");
  await page.fill("#adm-ledger-amount", "100");
  await page.click("#adm-ledger-confirm");
  await page.getByText("Der Betrag ist zu hoch. Möglich sind noch 23,50 EUR.").waitFor();
  await page.fill("#adm-ledger-amount", "10,00");
  await page.fill("#adm-ledger-reference", "Kontoauszug 14");
  await bild(page, "admin-zahlung-dialog-1440");
  await page.locator("#adm-ledger-confirm").dblclick();
  await nachVorgang(page, "Zahlung erfasst.");
  assert.equal(z.r.zahlungen.length, 1, "der Doppelklick buchte zweimal");
  assert.match(await text(page, "#adm-inv-facts"), /Noch offen 13,50 € nach Teilzahlung/);
  assert.equal(await page.locator(".badge", { hasText: /^Offen$/ }).count(), 1, "eine Teilzahlung macht die Rechnung nicht bezahlt");
  await page.click("#adm-ledger-pay");
  await page.fill("#adm-ledger-amount", "13,50");
  await page.click("#adm-ledger-confirm");
  await page.locator(".adm-ledger-zeile").nth(1).waitFor({ timeout: 15000 });
  assert.equal(await page.locator("#adm-ledger-pay").count(), 0, "ohne Rest keine weitere Zahlung");
  assert.equal(await page.locator(".badge", { hasText: /^Bezahlt$/ }).count(), 1);
  assert.match(await text(page, "#adm-inv-payment"), /Noch offen 0,00 € Bezahlt 23,50 €/);
  await page.getByRole("button", { name: /^Zahlung 13,50.*aufheben$/ }).click();
  await page.fill("#adm-ledger-reason", "Rücklastschrift");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Buchung aufgehoben.");
  assert.match(await text(page, "#adm-inv-payment"), /Noch offen 13,50 € Bezahlt 10,00 €/);
  assert.equal(await page.locator(".adm-ledger-zeile--aufgehoben").count(), 1, "die aufgehobene Zahlung bleibt im Verlauf stehen");
  await bild(page, "admin-zahlungsverlauf-1440");
  assert.deepEqual(z.schreiben.map(([p]) => p), ["payments", "payments", "payments", "payment-reversals"]);
  assert.deepEqual(z.fehler, []);
  await context.close();
});

test("A2 — Gutschrift mit Pflichtangaben, Höchstbetrag, PDF und Aufhebung; nach einer Zahlung folgt die Erstattung", async () => {
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77" });
  await page.locator("#adm-ledger-credit").waitFor({ timeout: 30000 });
  await page.click("#adm-ledger-credit");
  await page.click("#adm-ledger-confirm");
  await page.getByText("Bitte die freigebende Person angeben.").waitFor();
  assert.equal(z.schreiben.length, 0);
  assert.match(await text(page, ".adm-modal"), /keine E-Mail versendet und kein Geld zurückgezahlt/);
  await page.fill("#adm-ledger-reason", "Falsch berechnet");
  await page.fill("#adm-ledger-approved", "Erika Nordmann");
  await page.fill("#adm-ledger-amount", "24");
  await page.click("#adm-ledger-confirm");
  await page.getByText("Der Betrag ist zu hoch. Möglich sind noch 23,50 EUR.").waitFor();
  await page.fill("#adm-ledger-amount", "5,00");
  assert.equal(await page.getByText("Der Betrag ist zu hoch.").count(), 0, "nach der Änderung steht die alte Meldung noch da");
  await bild(page, "admin-gutschrift-dialog-1440");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Gutschrift ausgestellt.");
  assert.match(await text(page, "#adm-inv-facts"), /Betrag 23,50 € brutto Noch offen 18,50 € nach Gutschrift/);
  assert.match(await text(page, "#adm-inv-credit-notes"), /Gutschrift CE-RK26-0000\d .*Falsch berechnet.*freigegeben durch Erika Nordmann.*5,00 €/);
  await bild(page, "admin-rechnung-gutschrift-1440");
  const [pdf] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: /als PDF herunterladen$/ }).first().click()]);
  assert.match(pdf.suggestedFilename(), /^rechnungskorrektur-CE-RK26-/);
  // 18,50 € gezahlt, danach weitere 4,00 € gutgeschrieben: Die Differenz ist zu erstatten, nicht verrechnet.
  await page.click("#adm-ledger-pay");
  await page.fill("#adm-ledger-amount", "18,50");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Zahlung erfasst.");
  await page.click("#adm-ledger-credit");
  await page.fill("#adm-ledger-amount", "4");
  await page.fill("#adm-ledger-reason", "Kulanz");
  await page.fill("#adm-ledger-approved", "Erika Nordmann");
  await page.click("#adm-ledger-confirm");
  await page.locator(".field-error", { hasText: "gesondert erstattet" }).waitFor();
  await page.check("#adm-ledger-refund-ack");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Gutschrift ausgestellt.");
  assert.match(await text(page, "#adm-inv-facts"), /Noch zu erstatten 4,00 €/);
  await page.click("#adm-ledger-refund");
  assert.match(await text(page, ".adm-modal"), /Das System überweist nichts/);
  await page.fill("#adm-ledger-amount", "4,00");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Erstattung erfasst.");
  assert.equal(await page.locator("#adm-ledger-refund").count(), 0);
  // Aufheben: Gegenbeleg, die Summe ist wieder offen, ein zweites Aufheben gibt es nicht.
  await page.getByRole("button", { name: /^Gutschrift CE-RK26-.* aufheben$/ }).first().click();
  await page.fill("#adm-ledger-reason", "Irrtum");
  await page.fill("#adm-ledger-approved", "Erika Nordmann");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Gutschrift aufgehoben.");
  assert.equal(await page.getByRole("button", { name: /^Gutschrift CE-RK26-.* aufheben$/ }).count(), 1);
  assert.match(await text(page, "#adm-inv-facts"), /Noch offen 5,00 €/);
  assert.deepEqual(z.fehler, []);
  await context.close();
});

const DREI = () => rechnung({ brutto: 6000, sendungen: [{ id: 11, nummer: "CE-AB26-00011", cent: 2000 }, { id: 12, nummer: "CE-AB26-00012", cent: 2500 }, { id: 13, nummer: "CE-AB26-00013", cent: 1500 }] });

test("A3 — Sammelrechnung mit drei Sendungen: Auswahl ist Pflicht, gutgeschrieben wird nur ihr Anteil", async () => {
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77", r: DREI() });
  await page.locator("#adm-inv-shipments").waitFor({ timeout: 30000 });
  assert.deepEqual((await page.locator("#adm-inv-shipments li").allInnerTexts()).map(norm), ["CE-AB26-00011 20,00 €", "CE-AB26-00012 25,00 €", "CE-AB26-00013 15,00 €"]);
  assert.equal(await page.locator("#adm-inv-shipments a").first().getAttribute("href"), "/admin/shipments/11");
  await page.click("#adm-ledger-credit");
  await page.fill("#adm-ledger-amount", "20,00");
  await page.fill("#adm-ledger-reason", "Sendung storniert");
  await page.fill("#adm-ledger-approved", "Erika Nordmann");
  await page.click("#adm-ledger-confirm");
  await page.getByText("Bitte die Sendung auswählen, die gutgeschrieben wird.").waitFor();
  await page.selectOption("#adm-ledger-shipment", "13");
  await page.click("#adm-ledger-confirm");
  await page.getByText("Der Betrag ist zu hoch. Möglich sind noch 15,00 EUR.").waitFor();
  await page.selectOption("#adm-ledger-shipment", "11");
  await bild(page, "admin-sammelrechnung-dialog-1440");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Gutschrift ausgestellt.");
  assert.match(await text(page, "#adm-inv-facts"), /Betrag 60,00 € brutto Noch offen 40,00 €/);
  assert.match(await text(page, "#adm-inv-credit-notes"), /Sendung CE-AB26-00011/);
  assert.equal(z.schreiben.at(-1)[1].shipmentId, 11);
  await bild(page, "admin-sammelrechnung-1440");
  assert.deepEqual(z.fehler, []);
  await context.close();
});

test("A3b — Sendungswechsel: Ein Versicherungsanteil der vorigen Sendung blockiert nicht und stiehlt keinen Fokus", async () => {
  const r = DREI();
  r.sendungen[1].versicherung = 500;
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77", r });
  await page.locator("#adm-ledger-credit").waitFor({ timeout: 30000 });
  await page.click("#adm-ledger-credit");
  await page.selectOption("#adm-ledger-shipment", "12");
  await page.fill("#adm-ledger-insurance", "5,00");
  await page.fill("#adm-ledger-amount", "4,00");
  await page.selectOption("#adm-ledger-shipment", "11");
  assert.equal(await page.locator("#adm-ledger-insurance").count(), 0);
  await page.click("#adm-ledger-confirm");
  await page.waitForFunction(() => document.activeElement?.id === "adm-ledger-reason", null, { timeout: 5000 });
  await page.selectOption("#adm-ledger-shipment", "12");
  await page.click("#adm-ledger-reason");
  await page.keyboard.type("Storno");
  assert.equal(await page.inputValue("#adm-ledger-reason"), "Storno", "der Fokus ist beim Tippen gesprungen");
  await page.selectOption("#adm-ledger-shipment", "11");
  await page.fill("#adm-ledger-approved", "Erika Nordmann");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Gutschrift ausgestellt.");
  const [, gesendet] = z.schreiben.at(-1);
  assert.deepEqual([gesendet.shipmentId, gesendet.grossCents, "insuranceCents" in gesendet], [11, 400, false]);
  assert.deepEqual(z.fehler, []);
  await context.close();
});

test("A3c — Zahlung geht ein, während die Seite offen ist: Die verlangte Bestätigung erscheint im Dialog", async () => {
  const r = rechnung();
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77", r });
  await page.locator("#adm-ledger-credit").waitFor({ timeout: 30000 });
  await page.click("#adm-ledger-credit");
  assert.equal(await page.locator("#adm-ledger-refund-ack").count(), 0);
  r.zahlungen.push({ id: 41, art: "payment", cent: 2350, zweck: "Kontoauszug 14" });
  await page.fill("#adm-ledger-amount", "5,00");
  await page.fill("#adm-ledger-reason", "Falsch berechnet");
  await page.fill("#adm-ledger-approved", "Erika Nordmann");
  await page.click("#adm-ledger-confirm");
  await page.check("#adm-ledger-refund-ack");
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Gutschrift ausgestellt.");
  assert.deepEqual(z.schreiben.map(([, body]) => body.acknowledgeRefund), [false, true]);
  assert.equal(r.gutschriften.length, 1);
  await context.close();
});

test("A4 — Verbindungsabbruch nach der Buchung: Die Wiederholung bucht nicht ein zweites Mal", async () => {
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77", eingriff: async (nr) => (nr === 1 ? "abbruch" : null) });
  await page.locator("#adm-ledger-pay").waitFor({ timeout: 30000 });
  await page.click("#adm-ledger-pay");
  await page.fill("#adm-ledger-amount", "10");
  await page.click("#adm-ledger-confirm");
  await page.locator("#adm-ledger-fehler").waitFor({ timeout: 15000 });
  assert.match(await text(page, "#adm-ledger-fehler"), /nicht doppelt gebucht/);
  await page.click("#adm-ledger-confirm");
  await nachVorgang(page, "Zahlung erfasst.");
  assert.equal(z.schreiben.length, 2);
  assert.equal(z.schreiben[0][1].idempotencyKey, z.schreiben[1][1].idempotencyKey);
  assert.equal(z.r.zahlungen.length, 1);
  await context.close();
});

test("A5 — Server ohne diese Felder: keine neuen Aktionen, „Als bezahlt markieren“ wie bisher", async () => {
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77", neu: false });
  await page.locator("#adm-inv-payment").waitFor({ timeout: 30000 });
  assert.match(await text(page, "#adm-inv-payment"), /Das kann nicht rückgängig gemacht werden\./);
  assert.equal(await page.locator("#adm-inv-payments, #adm-inv-credit-notes, #adm-ledger-pay").count(), 0);
  await page.locator("#adm-inv-payment button").first().click();
  await page.locator(".adm-modal").getByRole("button", { name: "Als bezahlt markieren" }).click();
  await page.waitForFunction(() => !document.querySelector(".adm-modal"));
  assert.equal(z.bezahlt, 1);
  assert.equal(z.schreiben.length, 0);
  assert.deepEqual(z.fehler, []);
  await context.close();
});

const stornobeleg = (ueber) => ({
  id: 77, invoiceNumber: "CE-RE26-00077", kind: "consolidated", status: "unpaid", amount: "60.00", currency: "EUR", shipmentsCount: 3, shipmentAmount: "20.00",
  isProductive: true, isCancelled: false, isOverdue: false, isPayable: true, cancellationNumber: null, cancellationDate: null,
  openAmount: "40.00", creditedAmount: "20.00", paidAmount: "0.00", refundDue: "0.00", refundedAmount: "0.00", isFullyCredited: false,
  creditNotes: [{ id: 4, number: "CE-RK26-00004", kind: "credit", amount: "-20.00", currency: "EUR", issuedOn: "2026-08-02", isReversed: false }], ...ueber,
});

test("A6 — Stornoansicht: jeder Beleg der Sendung mit eigenem Weg, Belegkorrektur und Erstattung getrennt", async () => {
  const zusatz = stornobeleg({ id: 78, invoiceNumber: "CE-RE26-00078", kind: "supplementary", amount: "4.00", shipmentsCount: 1, shipmentAmount: null, openAmount: "4.00", creditedAmount: "0.00", creditNotes: [] });
  const storno = { ...STORNO, invoice: stornobeleg(), invoices: [stornobeleg(), zusatz] };
  const { context, page, z } = await seite({ ziel: "/admin/cancellation-requests/12", storno });
  await page.locator(".adm-folge-belege").first().waitFor({ timeout: 30000 });
  const liste = norm(await page.locator(".adm-folge-belege").first().innerText());
  assert.match(liste, /Sammelrechnung mit 3 Sendungen, Anteil dieser Sendung 20,00 €/);
  assert.match(liste, /CE-RK26-00004/);
  assert.match(liste, /CE-RE26-00078/);
  assert.deepEqual(await page.locator(".adm-folge-belege a").evaluateAll((as) => as.map((a) => a.getAttribute("href"))), ["/admin/invoices/77", "/admin/invoices/78"]);
  await bild(page, "admin-stornoansicht-1440");
  assert.deepEqual(z.fehler, []);
  await context.close();
});

test("A7 — niedriges Fenster: Eine abgelehnte Eingabe holt das erste fehlerhafte Feld ins Bild", async () => {
  const { context, page, z } = await seite({ ziel: "/admin/invoices/77" });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator("#adm-ledger-credit").waitFor({ timeout: 30000 });
  await page.click("#adm-ledger-credit");
  const imBild = (id) => page.waitForFunction((ziel) => {
    const e = document.activeElement, r = e?.getBoundingClientRect();
    return e?.id === ziel && r.top >= 0 && r.bottom <= window.innerHeight;
  }, id, { timeout: 5000 });
  await page.click("#adm-ledger-confirm");
  await imBild("adm-ledger-amount");
  // Beim Korrigieren bleibt der Fokus im Feld; der nächste Versuch führt zum nächsten Fehler.
  await page.keyboard.type("5,00");
  assert.equal(await page.inputValue("#adm-ledger-amount"), "5,00");
  await page.click("#adm-ledger-confirm");
  await imBild("adm-ledger-reason");
  assert.equal(z.schreiben.length, 0);
  await context.close();
});

test("V — 390 px: kein horizontaler Überlauf, Dialog und Wege bedienbar", async () => {
  const r = DREI();
  r.gutschriften.push({ id: 40, art: "credit", cent: -500, nummer: "CE-RK26-00040", sendung: 12, grund: "Falsch berechnet, Gewicht wurde vom Zusteller doppelt berechnet", freigabe: "Erika Nordmann" });
  r.zahlungen.push({ id: 41, art: "payment", cent: 1000, zweck: "Kontoauszug 14" });
  const a = await seite({ ziel: "/admin/invoices/77", r, breite: 390 });
  await a.page.locator("#adm-ledger-credit").waitFor({ timeout: 30000 });
  assert.equal(await ueberlauf(a.page), 0);
  await bild(a.page, "admin-rechnung-390");
  await a.page.click("#adm-ledger-credit");
  assert.equal(await ueberlauf(a.page), 0);
  const knopf = await a.page.locator("#adm-ledger-confirm").boundingBox();
  assert.ok(knopf && knopf.x >= 0 && knopf.x + knopf.width <= 390, `die Bestätigung ist nicht erreichbar: ${JSON.stringify(knopf)}`);
  assert.ok(knopf.height >= 40, `Zielhöhe ${knopf.height}`);
  if (BILDER) { await a.page.waitForTimeout(600); await a.page.screenshot({ path: path.join(BILDER, "admin-gutschrift-dialog-390.png") }); }
  await a.context.close();
  const k = await seite({ ziel: "/dashboard?page=invoices&status=open", als: KUNDE, r: MIT_GUTSCHRIFT(), franken: true, breite: 390 });
  await k.page.locator(".inv-card .inv-gutschrift").first().waitFor({ timeout: 30000 });
  assert.equal(await ueberlauf(k.page), 0);
  assert.match(norm(await k.page.locator(".inv-card").first().innerText()), /Noch offen 18,50 €/);
  await bild(k.page, "kunde-rechnungen-390");
  await k.context.close();
  const s = await seite({ ziel: "/admin/cancellation-requests/12", storno: { ...STORNO, invoice: stornobeleg(), invoices: [stornobeleg()] }, breite: 390 });
  await s.page.locator(".adm-folge-belege").first().waitFor({ timeout: 30000 });
  assert.equal(await ueberlauf(s.page), 0);
  await bild(s.page, "admin-stornoansicht-390");
  await s.context.close();
});
