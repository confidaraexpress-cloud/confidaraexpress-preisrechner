// E2E: Teilversand eines Auftrags mit Mengenwahl — echter Dev-Server, echter Browser, echte Klicks.
//
//   M1  Pflichtfall in der Kundendemo: zehn offen → vier → sechs. Teilstatus, Rest, zwei Sendungen mit ihrem Inhalt,
//       zehn abgebucht. Keine Anfrage verlässt die Demo.
//   M2  Dialog: Vorbelegung mit dem Rest, Zusammenfassung, Abwählen, ungültige Mengen am Feld mit Fokus, Tastatur, Abbruch
//   M3  Übergabe: nur die gewählten Positionen, Gewicht zur Auswahl; „Mengen ändern“ lässt alle Eingaben stehen
//   M4  Der Auftrag hat sich geändert, bei der Preisberechnung: Hinweis, neue Auswahl an Ort und Stelle, Eingaben bleiben
//   M5  Dasselbe bei der Buchung: nichts beauftragt, Weg zum Auftrag, danach mit den alten Eingaben weiter
//   M6  Vollversand bleibt der schnelle Standard (ohne Auswahl); ein Server ohne Mengenwahl bekommt keine angeboten
//   M7  Doppelklick auf „Auswahl übernehmen“ und eine Position, die gerade gebucht wird
//   M8  390 px, 320 px und Telefon quer: Dialog ohne Querscrollen, Bedienelemente erreichbar und mindestens 44 px hoch
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { berechneAngebote, fuelleVersandformular, STANDARD_EMPFAENGER, STANDARD_PAKET, ueberSidebar } from "./helpers/newShipmentForm.mjs";

const PORT = 5873, BASE = `http://127.0.0.1:${PORT}`;
const FRIST = { timeout: 30000 };
const kurz = (ms) => new Promise((r) => setTimeout(r, ms));
const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

let server, browser;
test.before(async () => {
  server = spawn("npx", ["vite", "--host", "127.0.0.1", "--port", String(PORT), "--strictPort"], { stdio: "ignore", ...DEV_SERVER_SPAWN });
  const frist = Date.now() + 120000;
  for (;;) {
    try { if ((await fetch(`${BASE}/`)).ok) break; } catch { /* noch nicht da */ }
    if (Date.now() > frist) throw new Error("Vite-Dev-Server nicht gestartet");
    await kurz(250);
  }
  const wurzel = process.env.PLAYWRIGHT_BROWSERS_PATH;
  browser = await chromium.launch({ executablePath: wurzel && existsSync(path.join(wurzel, "chromium")) ? path.join(wurzel, "chromium") : undefined });
});
test.after(async () => {
  try { await browser?.close(); } catch { /* egal */ }
  if (server) stopDevServer(server, "SIGKILL");
});

// ── Gemeinsame Bedienung ─────────────────────────────────────────────────────────────────────────────────────
const dialogVon = (page) => page.getByRole("dialog", { name: "Mengen wählen" });
const zeile = (dialog, name) => dialog.locator(".ops-position", { hasText: name });
const mengenfeld = (dialog, name) => dialog.getByRole("textbox", { name: `Menge für ${name}` });
const summe = async (dialog) => norm(await dialog.locator(".ops-summe").innerText());
const uebernehmen = (dialog) => dialog.getByRole("button", { name: "Auswahl übernehmen" });
const hinweis = (page) => page.locator(".ns-lagerbezug");

async function oeffneWahl(page) {
  await page.getByRole("button", { name: "Mengen wählen", exact: true }).click();
  const d = dialogVon(page);
  await d.locator(".ops-position").first().waitFor(FRIST);
  return d;
}
/** Bestätigungsseite: Pflichthaken setzen und buchen. */
async function buche(page) {
  await page.getByRole("button", { name: /^Weiter/ }).first().click();
  await page.waitForSelector(".booking-blatt--buchung", FRIST);
  for (const feld of await page.locator(".booking-blatt input[type=checkbox]").all()) if (!(await feld.isChecked())) await feld.check();
  await page.getByRole("button", { name: /Kostenpflichtig buchen/ }).click();
}

// ── M1: Pflichtfall in der Demo ──────────────────────────────────────────────────────────────────────────────
test("M1 — zehn offen, vier versenden, danach sechs: Teilstatus, Rest, zwei Sendungen, zehn abgebucht", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "de-DE", timezoneId: "Europe/Berlin" });
  const nachDraussen = [], fehler = [];
  await ctx.route("**/*", (route) => {
    const ziel = new URL(route.request().url());
    if (/^(data|blob):$/.test(ziel.protocol) || (ziel.origin === BASE && !["fetch", "xhr"].includes(route.request().resourceType()))) return route.continue();
    if (ziel.origin === BASE && !/^\/(api|kunde|kundenbereich)/.test(ziel.pathname)) return route.continue();
    nachDraussen.push(`${route.request().method()} ${ziel.origin}${ziel.pathname}`);
    return route.abort();
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => fehler.push(String(e)));
  try {
    await page.goto(`${BASE}/demo?ziel=auftraege`, { waitUntil: "domcontentloaded" });
    const zumAuftrag = async () => {
      await page.locator("button:visible, a:visible").filter({ hasText: /^SIM-AU26-00007$/ }).first().click();
      await page.waitForSelector(".inv-order-main", FRIST);
    };
    const positionen = () => page.locator(".inv-order-main tbody tr").evaluateAll((zeilen) => zeilen.map((z) => [...z.cells].slice(1, 4).map((c) => c.textContent.trim())));
    const sendungen = () => page.locator(".inv-sendung-inhalt:visible").evaluateAll((l) => l.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
    const versende = async () => {
      await hinweis(page).waitFor(FRIST);
      await fuelleVersandformular(page, { empfaenger: STANDARD_EMPFAENGER, paket: { ...STANDARD_PAKET, packageCount: "1" } });
      await berechneAngebote(page);
      await page.locator(".offer-card:not(.offer-card--unavailable)", { hasText: "DHL" }).first().locator("button.offer-cta-btn").click();
      await page.waitForSelector(".booking-wrap", FRIST);
      const blatt = norm(await page.locator(".shipment-summary-card").innerText());
      await buche(page);
      await page.waitForSelector(".booking-success-title", FRIST);
      return blatt;
    };

    await page.waitForFunction(() => /SIM-AU26-00007/.test(document.querySelector("main")?.innerText || ""), null, FRIST);
    await zumAuftrag();
    assert.deepEqual(await positionen(), [["10", "0", "10"], ["2", "0", "2"]]);

    let d = await oeffneWahl(page);
    await mengenfeld(d, "Barcode-Scanner Pro").fill("4");
    await d.getByRole("checkbox", { name: /Etikettendrucker/ }).uncheck();
    assert.equal(await summe(d), "Diese Sendung 4 × Barcode-Scanner Pro Im Auftrag bleiben 8 Einheiten offen.");
    await uebernehmen(d).click();
    await hinweis(page).waitFor(FRIST);
    assert.match(norm(await hinweis(page).innerText()), /^Versand aus Auftrag SIM-AU26-00007: 4 × Barcode-Scanner Pro\. Bitte Paketdaten prüfen/);
    assert.equal(await page.locator("#ns-weight").inputValue(), "1.6", "Gewicht der gewählten vier Stück");
    assert.match(await versende(), /Aus dem Auftrag 4 × Barcode-Scanner Pro/);

    await ueberSidebar(page, "Aufträge");
    await zumAuftrag();
    assert.deepEqual(await positionen(), [["10", "4", "6"], ["2", "0", "2"]]);
    assert.match(norm(await page.locator(".ce-page-header").innerText()), /Teilweise versendet/);
    assert.deepEqual(await sendungen(), ["4 × Barcode-Scanner Pro"]);

    d = await oeffneWahl(page);
    assert.equal(await mengenfeld(d, "Barcode-Scanner Pro").inputValue(), "6", "vorbelegt ist der neue Rest");
    assert.match(await summe(d), /Danach ist im Auftrag nichts mehr offen\.$/);
    await uebernehmen(d).click();
    await versende();

    await ueberSidebar(page, "Aufträge");
    await zumAuftrag();
    assert.deepEqual(await positionen(), [["10", "10", "0"], ["2", "2", "0"]]);
    assert.match(norm(await page.locator(".ce-page-header").innerText()), /Versendet/);
    assert.deepEqual(await sendungen(), ["6 × Barcode-Scanner Pro2 × Etikettendrucker 4 Zoll", "4 × Barcode-Scanner Pro"]);
    for (const name of ["Mengen wählen", "Versand vorbereiten"]) assert.equal(await page.getByRole("button", { name, exact: true }).count(), 0, name);

    // Zehn Stück sind abgebucht: 64 waren im Lager, 54 sind es noch.
    await ueberSidebar(page, "Bestand");
    await page.waitForFunction(() => /Barcode-Scanner Pro[\s\S]{0,80}\b54\b/.test(document.querySelector("main")?.innerText || ""), null, FRIST);
    assert.deepEqual(nachDraussen, []);
    assert.deepEqual(fehler, []);
  } finally { await ctx.close(); }
});

// ── Nachgebildeter Server für die übrigen Fälle ──────────────────────────────────────────────────────────────
const morgen = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(Date.now() + 36 * 3600 * 1000));
const ANGEBOT = {
  id: 21, offerId: "erec000000000000000000000000000021", publicCarrierId: "dhl", publicCarrierName: "DHL Express", publicServiceName: "Standardversand",
  serviceType: "pickup", currency: "EUR", netPrice: 10.8, vatAmount: 2.05, finalPrice: 12.85, transitDaysMin: 1, transitDaysMax: 2, deliveryTime: "1–2 Tage",
  availableForDate: true, bookable: true, pickupDate: `${morgen}T00:00:00Z`, pickupTimeFrom: "09:00", pickupTimeUntil: "17:00", trackingAvailable: true,
  printerRequired: false, requiredPriceInputs: [], insuranceAvailable: false, insuranceDetails: null,
};
const EMPFAENGER = { company: "Empfänger GmbH", firstName: "Erika", lastName: "Muster", fullName: "Erika Muster", streetAndNumber: "Zielweg 9", addressAddition: null,
  postalCode: "20095", city: "Hamburg", country: "DE", phone: null, email: null };

async function setup(page, { mengenwahl = true, positionen } = {}) {
  const p = { calc: [], book: [], vorlagen: 0, buchung: () => ({ status: 200, body: {} }),
    pos: positionen || [{ id: "5", name: "Artikel A", sku: "ART-1", kg: 0.5, menge: 10, offen: 10 }, { id: "6", name: "Artikel B", sku: "ART-2", kg: 1.25, menge: 5, offen: 5 }] };
  const kopf = () => ({ id: "500", orderNumber: "CE-AU26-00001", status: p.pos.some((x) => x.offen < x.menge) ? "partially_shipped" : "open", warehouseId: "10",
    warehouseName: "Hauptlager", customerReference: null, recipient: EMPFAENGER, notes: null, itemCount: p.pos.length, totalQuantity: 15, openQuantity: 15,
    shippedQuantity: 0, createdAt: "2026-08-10T10:00:00Z", updatedAt: "2026-08-10T10:00:00Z", cancelledAt: null });
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const pfad = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    if (pfad.endsWith("/kundenbereich")) return json({ user: { id: 1, email: "max@example.com", company_name: "Muster GmbH", name: "Max Mustermann", role: "customer", status: "approved", country: "DE", zip: "10115", customer_number: "CE-K-10030" } });
    if (pfad.endsWith("/kunde/credit")) return json({ error: "Nicht gefunden" }, 404);
    if (pfad.endsWith("/api/legal/booking-context")) return json({ enabled: false });
    if (pfad.endsWith("/kunde/shipments")) return json({ shipments: [], nextCursor: null });
    if (pfad.includes("/kunde/invoices")) return json({ invoices: [], summary: null });
    if (pfad.includes("/kunde/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    if (pfad.includes("/api/shipping/launch-scope")) return json({ countries: ["DE"], partialCountries: [] });
    if (pfad.endsWith("/shipping-prefill")) {
      p.vorlagen += 1;
      const offen = p.pos.filter((x) => x.offen > 0);
      return json({ order: { id: "500", orderNumber: "CE-AU26-00001", customerReference: null }, recipient: EMPFAENGER, warehouseId: "10", ...(mengenwahl ? { partialSelection: true } : {}),
        suggestedWeightKg: offen.reduce((s, x) => s + x.offen * x.kg, 0), weightComplete: true,
        items: offen.map((x) => ({ orderItemId: x.id, productId: `1${x.id}`, quantity: x.offen, sku: x.sku, name: x.name, unitWeightKg: x.kg,
          ...(mengenwahl ? { orderedQuantity: x.menge, shippedQuantity: x.menge - x.offen, inBooking: x.inBooking === true } : {}) })) });
    }
    if (/\/api\/kunde\/orders\/\d+$/.test(pfad)) {
      return json({ ...(mengenwahl ? { partialSelection: true } : {}), order: kopf(), shipments: [], items: p.pos.map((x) => ({ id: x.id, productId: `1${x.id}`, productStatus: "active",
        quantity: x.menge, sku: x.sku, name: x.name, unitWeightKg: x.kg, reservedQuantity: x.offen, shippedQuantity: x.menge - x.offen, releasedQuantity: 0 })) });
    }
    if (pfad.endsWith("/api/kunde/orders")) return json({ orders: [kopf()], nextCursor: null });
    if (pfad.includes("/api/jumingo/calculate-price")) {
      const body = req.postDataJSON();
      p.calc.push(body);
      const veraltet = (body.inventory?.items || []).find((x) => p.pos.find((y) => y.id === x.orderItemId)?.offen !== x.expectedOpen);
      if (veraltet) return json({ error: "Der Auftrag hat sich seit Ihrer Auswahl geändert. Bitte wählen Sie die Mengen erneut.", code: "ORDER_REMAINDER_CHANGED", details: { orderItemId: veraltet.orderItemId } }, 409);
      return json({ ceShipmentId: 4991, tariffs: [ANGEBOT], availableShippingModes: ["standard"], publicCarriers: [{ id: "dhl", name: "DHL Express" }],
        customsRequired: false, fromCountryCode: "DE", toCountryCode: "DE", exportDeclaration: null });
    }
    if (pfad.includes("/api/jumingo/draft/pickup-window")) return json({ pickupWindow: null, availableFrom: `${morgen}T09:00:00Z`, availableUntil: `${morgen}T17:00:00Z`, minimumMinutes: 120, adjustable: true });
    if (pfad.includes("/api/jumingo/book")) { p.book.push(req.postDataJSON()); const a = p.buchung(); return json(a.body, a.status); }
    if (pfad.includes("/api/kunde/")) return json({ items: [], drafts: [], addresses: [], nextCursor: null, pagination: { total: 0 } });
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
  return p;
}

async function auftragsseite(opt, viewport = { width: 1440, height: 950 }) {
  const page = await browser.newPage({ viewport, ...(viewport.width < 600 ? { hasTouch: true, isMobile: true } : {}) });
  const fehler = [];
  page.on("pageerror", (e) => fehler.push(String(e)));
  const p = await setup(page, opt);
  await page.goto(`${BASE}/inventory/orders/500`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".inv-order-main", FRIST);
  return { page, p, fehler };
}
const EIGENE = { "ns-r-phone": "+49401234567", "ns-r-email": "erika@example.com", "ns-length": "44", "ns-width": "33", "ns-height": "22", "ns-declaredContent": "Ersatzteile" };
const eingaben = async (page) => Object.fromEntries(await Promise.all(Object.keys(EIGENE).map(async (id) => [id, await page.locator(`#${id}`).inputValue()])));
const fuelle = (page) => fuelleVersandformular(page, { empfaenger: { phone: EIGENE["ns-r-phone"], email: EIGENE["ns-r-email"] },
  paket: { packageCount: "1", length: "44", width: "33", height: "22" } });

test("M2 — Dialog: Rest vorbelegt, Zusammenfassung, Abwählen, Fehler am Feld, Tastatur und Abbruch", async () => {
  const { page, p, fehler } = await auftragsseite();
  const ausloeser = page.getByRole("button", { name: "Mengen wählen", exact: true });
  let d = await oeffneWahl(page);
  const feld = mengenfeld(d, "Artikel A");
  assert.deepEqual([await feld.inputValue(), await mengenfeld(d, "Artikel B").inputValue()], ["10", "5"]);
  assert.equal(await summe(d), "Diese Sendung 10 × Artikel A und 5 × Artikel B Danach ist im Auftrag nichts mehr offen.");
  assert.match(norm(await zeile(d, "Artikel A").innerText()), /von 10 Bestellt 10, versendet 0, offen 10\. Danach offen: 0\./);

  for (const [wert, satz] of [["0", "Bitte eine Menge größer null angeben."], ["-1", "Bitte eine ganze Zahl angeben."], ["1,5", "Bitte eine ganze Zahl angeben."],
    ["11", "Höchstens 10 sind noch offen."]]) {
    await feld.fill(wert);
    assert.equal(norm(await zeile(d, "Artikel A").locator(".inv-field-error").innerText()), satz, wert);
    assert.equal(await feld.getAttribute("aria-invalid"), "true");
    assert.match(await summe(d), /Bitte prüfen Sie die markierten Mengen\.$/);
  }
  // Leer ist beim Tippen noch kein Fehler, beim Absenden schon — der Fokus steht dann am Feld, der Dialog bleibt offen.
  await feld.fill("");
  assert.equal(await d.locator(".inv-field-error").count(), 0);
  await uebernehmen(d).click();
  assert.equal(norm(await zeile(d, "Artikel A").locator(".inv-field-error").innerText()), "Bitte geben Sie eine Menge ein.");
  assert.equal(await feld.evaluate((el) => el === document.activeElement), true);

  await d.getByRole("button", { name: "Alle abwählen" }).click();
  assert.match(await summe(d), /Bitte wählen Sie mindestens eine Position\.$/);
  assert.equal(await feld.isDisabled(), true);
  await uebernehmen(d).click();
  assert.equal(await d.count(), 1, "ohne Auswahl geht es nicht weiter");

  // Tastatur: Leertaste wählt, Escape bricht ab und gibt den Fokus zurück. Nichts wurde angefragt.
  await d.getByRole("checkbox", { name: /Artikel A/ }).focus();
  await page.keyboard.press("Space");
  assert.equal(await feld.inputValue(), "10", "ein geleertes Feld beginnt wieder mit dem Rest");
  await page.keyboard.press("Tab");
  assert.equal(await feld.evaluate((el) => el === document.activeElement), true, "vom Ankreuzfeld direkt zur Menge");
  await page.keyboard.press("Escape");
  await d.waitFor({ state: "detached" });
  assert.equal(await ausloeser.evaluate((el) => el === document.activeElement), true, "der Fokus kehrt zum Auslöser zurück");
  assert.deepEqual([p.calc.length, p.book.length, new URL(page.url()).pathname], [0, 0, "/inventory/orders/500"]);

  // Erneutes Öffnen lädt frisch und beginnt nach dem Abbruch wieder mit dem Rest; Eingabetaste übernimmt.
  p.pos[0].offen = 9;
  d = await oeffneWahl(page);
  assert.deepEqual([await mengenfeld(d, "Artikel A").inputValue(), p.vorlagen], ["9", 2]);
  await mengenfeld(d, "Artikel A").fill("4");
  await page.keyboard.press("Enter");
  await hinweis(page).waitFor(FRIST);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("M3 — nur die gewählte Position geht mit; „Mengen ändern“ lässt Kontaktdaten, Maße und ein eigenes Gewicht stehen", async () => {
  const { page, p, fehler } = await auftragsseite();
  let d = await oeffneWahl(page);
  await mengenfeld(d, "Artikel A").fill("4");
  await d.getByRole("checkbox", { name: /Artikel B/ }).uncheck();
  await uebernehmen(d).click();
  await hinweis(page).waitFor(FRIST);
  assert.equal(await page.locator("#ns-weight").inputValue(), "2");
  await fuelle(page);
  await berechneAngebote(page);
  assert.deepEqual(p.calc[0].inventory, { orderId: "500", orderNumber: "CE-AU26-00001",
    items: [{ orderItemId: "5", quantity: 4, expectedOpen: 10, name: "Artikel A", sku: "ART-1" }] });

  // Mengen ändern: vorbelegt mit der Auswahl; das Gewicht folgt, alles andere bleibt, die alten Angebote sind weg.
  await page.getByRole("button", { name: "Mengen ändern" }).click();
  d = dialogVon(page);
  await d.locator(".ops-position").first().waitFor(FRIST);
  assert.equal(await mengenfeld(d, "Artikel A").inputValue(), "4");
  assert.equal(await d.getByRole("checkbox", { name: /Artikel B/ }).isChecked(), false);
  await d.getByRole("checkbox", { name: /Artikel B/ }).check();
  await mengenfeld(d, "Artikel B").fill("2");
  await uebernehmen(d).click();
  await d.waitFor({ state: "detached" });
  assert.match(norm(await hinweis(page).innerText()), /: 4 × Artikel A und 2 × Artikel B\. /);
  assert.deepEqual([await page.locator("#ns-weight").inputValue(), await page.locator(".offer-card").count()], ["4.5", 0]);
  assert.deepEqual(await eingaben(page), EIGENE);

  // Ein selbst eingegebenes Gewicht bleibt.
  await page.locator("#ns-weight").fill("5.2");
  await page.getByRole("button", { name: "Mengen ändern" }).click();
  await mengenfeld(dialogVon(page), "Artikel A").fill("3");
  await uebernehmen(dialogVon(page)).click();
  await dialogVon(page).waitFor({ state: "detached" });
  assert.equal(await page.locator("#ns-weight").inputValue(), "5.2");
  await berechneAngebote(page);
  assert.deepEqual(p.calc[1].inventory.items.map((x) => [x.orderItemId, x.quantity]), [["5", 3], ["6", 2]]);

  // Auch ohne Gewichtsänderung gelten die alten Angebote nicht für neue Mengen.
  await page.getByRole("button", { name: "Mengen ändern" }).click();
  await mengenfeld(dialogVon(page), "Artikel A").fill("2");
  await uebernehmen(dialogVon(page)).click();
  await dialogVon(page).waitFor({ state: "detached" });
  assert.deepEqual([await page.locator("#ns-weight").inputValue(), await page.locator(".offer-card").count()], ["5.2", 0]);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("M4 — geänderter Auftrag bei der Preisberechnung: Hinweis, neue Auswahl an Ort und Stelle, Eingaben bleiben", async () => {
  const { page, p, fehler } = await auftragsseite();
  let d = await oeffneWahl(page);
  await mengenfeld(d, "Artikel A").fill("7");
  await d.getByRole("checkbox", { name: /Artikel B/ }).uncheck();
  await uebernehmen(d).click();
  await fuelle(page);
  p.pos[0].offen = 6;   // ein anderes Fenster hat inzwischen vier versendet
  await page.locator(".offers-calc-cta button").first().click();
  await page.locator("#ns-mengen-veraltet").waitFor(FRIST);
  assert.match(norm(await page.locator(".alert-error").innerText()), /^Der Auftrag hat sich seit Ihrer Auswahl geändert\. Bitte wählen Sie die Mengen erneut\.$/);
  assert.equal(await page.locator(".offer-card").count(), 0);

  await page.getByRole("button", { name: "Mengen neu wählen" }).click();
  d = dialogVon(page);
  await d.locator(".ops-position").first().waitFor(FRIST);
  assert.match(norm(await d.innerText()), /Der Auftrag hat sich seit Ihrer letzten Auswahl geändert/);
  assert.equal(await mengenfeld(d, "Artikel A").inputValue(), "7", "die eigene Eingabe bleibt sichtbar");
  assert.equal(norm(await zeile(d, "Artikel A").locator(".inv-field-error").innerText()), "Höchstens 6 sind noch offen.");
  await mengenfeld(d, "Artikel A").fill("6");
  await uebernehmen(d).click();
  await d.waitFor({ state: "detached" });
  assert.equal(await page.locator("#ns-mengen-veraltet").count(), 0);
  assert.deepEqual(await eingaben(page), EIGENE);
  await berechneAngebote(page);
  assert.deepEqual(p.calc.map((x) => x.inventory.items.map((y) => [y.quantity, y.expectedOpen])), [[[7, 10]], [[6, 6]]]);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("M5 — geänderter Auftrag bei der Buchung: nichts beauftragt, Weg zum Auftrag, danach mit den alten Eingaben weiter", async () => {
  const { page, p, fehler } = await auftragsseite();
  p.buchung = () => ({ status: 409, body: { error: "Der Auftrag hat sich seit Ihrer Auswahl geändert. Es wurde nichts beauftragt. Bitte wählen Sie die Mengen erneut.",
    code: "ORDER_REMAINDER_CHANGED", details: { name: "Artikel A", available: 6, requested: 4 } } });
  let d = await oeffneWahl(page);
  await mengenfeld(d, "Artikel A").fill("4");
  await d.getByRole("checkbox", { name: /Artikel B/ }).uncheck();
  await uebernehmen(d).click();
  await fuelle(page);
  await berechneAngebote(page);
  await page.locator(".offer-card button.offer-cta-btn").first().click();
  await page.waitForSelector(".booking-wrap", FRIST);
  assert.match(norm(await page.locator(".shipment-summary-card").innerText()), /Aus dem Auftrag 4 × Artikel A/);
  p.pos[0].offen = 6;
  await buche(page);
  const flaeche = page.locator("#booking-inventory-conflict");
  await flaeche.waitFor(FRIST);
  assert.match(norm(await flaeche.innerText()), /^Der Auftrag hat sich seit Ihrer Auswahl geändert\. Es wurde nichts beauftragt und nichts berechnet\./);
  assert.equal(await page.getByRole("button", { name: /Kostenpflichtig buchen/ }).count(), 0);
  await flaeche.getByRole("button", { name: "Auftrag prüfen" }).click();
  await page.waitForURL((u) => u.pathname === "/inventory/orders/500", FRIST);
  await page.waitForSelector(".inv-order-main", FRIST);
  d = await oeffneWahl(page);
  assert.deepEqual([await mengenfeld(d, "Artikel A").inputValue(), await d.getByRole("checkbox", { name: /Artikel B/ }).isChecked()], ["4", false], "die letzte Auswahl ist vorbelegt");
  await uebernehmen(d).click();
  await hinweis(page).waitFor(FRIST);
  assert.deepEqual(await eingaben(page), EIGENE);
  await berechneAngebote(page);
  assert.deepEqual(p.calc[1].inventory.items.map((x) => [x.quantity, x.expectedOpen]), [[4, 6]]);
  assert.equal(p.book.length, 1);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("M6 — Vollversand ohne Auswahl bleibt ein Klick; ein Server ohne Mengenwahl bekommt keine angeboten", async () => {
  for (const mengenwahl of [true, false]) {
    const { page, p, fehler } = await auftragsseite({ mengenwahl });
    assert.equal(await page.getByRole("button", { name: "Mengen wählen", exact: true }).count(), mengenwahl ? 1 : 0);
    await page.getByRole("button", { name: "Versand vorbereiten", exact: true }).click();
    await hinweis(page).waitFor(FRIST);
    assert.equal(await page.getByRole("button", { name: "Mengen ändern" }).count(), 0);
    assert.equal(await page.locator("#ns-weight").inputValue(), "11.25");
    await fuelle(page);
    await berechneAngebote(page);
    assert.deepEqual(p.calc[0].inventory, { orderId: "500", orderNumber: "CE-AU26-00001" });
    assert.deepEqual(fehler, []);
    await page.close();
  }
});

test("M7 — Doppelklick übernimmt einmal; eine gerade gebuchte Position ist gesperrt und erklärt", async () => {
  const { page, p, fehler } = await auftragsseite();
  p.pos[0].inBooking = true;
  const d = await oeffneWahl(page);
  assert.equal(await d.getByRole("checkbox", { name: /Artikel A/ }).isDisabled(), true);
  assert.match(norm(await zeile(d, "Artikel A").innerText()), /Für diese Position wird gerade eine Sendung gebucht\.$/);
  await uebernehmen(d).dblclick();
  await hinweis(page).waitFor(FRIST);
  assert.match(norm(await hinweis(page).innerText()), /: 5 × Artikel B\. /);
  await fuelle(page);
  await berechneAngebote(page);
  assert.deepEqual([p.calc.length, p.calc[0].inventory.items.map((x) => x.orderItemId)], [1, ["6"]]);
  assert.deepEqual(fehler, []);
  await page.close();
});

test("M8 — schmale Geräte: Dialog ohne Querscrollen, alles erreichbar und groß genug", async () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 640 }, { width: 844, height: 390 }]) {
    const { page, fehler } = await auftragsseite({ positionen: [
      { id: "5", name: "Versandkarton extra verstärkt für den Außenhandel, Bündel mit 25 Stück", sku: "ML-ELEKTRONIK-2026-000101", kg: 0.5, menge: 1000000, offen: 1000000 },
      { id: "6", name: "Artikel B", sku: "ART-2", kg: 1.25, menge: 5, offen: 5 }, { id: "8", name: "Artikel C", sku: "ART-3", kg: 1, menge: 5, offen: 5 }] }, viewport);
    const d = await oeffneWahl(page);
    await page.waitForFunction(() => document.querySelector(".ce-dialog").getAnimations({ subtree: true }).every((a) => a.playState !== "running"), null, FRIST);
    const mass = await page.evaluate(() => {
      const dialog = document.querySelector(".ce-dialog"), r = dialog.getBoundingClientRect(), scroll = dialog.querySelector(".inv-form-scroll");
      return { links: r.left, rechts: r.right, unten: r.bottom, breite: innerWidth, hoehe: innerHeight, quer: scroll.scrollWidth - scroll.clientWidth,
        seite: document.documentElement.scrollWidth - innerWidth,
        klein: [...dialog.querySelectorAll("button, input[type=text]")].filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent || e.id),
        wahl: [...dialog.querySelectorAll(".ops-wahl")].map((e) => e.getBoundingClientRect().height) };
    });
    assert.ok(mass.links >= 0 && mass.rechts <= mass.breite && mass.unten <= mass.hoehe + 0.5, JSON.stringify(mass));
    assert.ok(mass.quer <= 0 && mass.seite <= 0, JSON.stringify(mass));
    if (viewport.width < 600) assert.deepEqual(mass.klein, [], `${viewport.width}px: zu kleine Bedienelemente`);
    // Das letzte Feld lässt sich erreichen und liegt beim Bedienen frei.
    const letztes = mengenfeld(d, "Artikel C");
    await letztes.fill("3");
    assert.equal(await letztes.evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el; }), true);
    await uebernehmen(d).click();
    await hinweis(page).waitFor(FRIST);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, true);
    assert.deepEqual(fehler, []);
    await page.close();
  }
});
