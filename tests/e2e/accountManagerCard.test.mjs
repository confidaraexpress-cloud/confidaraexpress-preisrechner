// E2E: Persönlicher ConfidaraExpress-Ansprechpartner als Teil der Seitenleiste (Betreiberauftrag 2026-12-29; ersetzt die
// schwebende Karte von 2026-10-30). Echter Dev-Server, echtes Chromium, GEMOCKTES Backend — keine echte Person wird
// geladen, kein Rückruf ausgelöst.
//
//   A  Ein Ort, eine Karte: nach der Navigation in der scrollenden Leiste, nichts schwebt, kein Punkt, kein Puls, kein
//      reservierter Platz; offen nur bei genug Höhe, Foto authentifiziert, Kontaktwege als Verweise
//   B  Seitenwechsel und Scrollen: auf jeder Shell genau eine Karte, immer in der Leiste
//   C  1440 × 900 mit sechs Rechnungen: „Ansehen“ und „PDF herunterladen“ jeder Zeile mit Maus und Tastatur erreichbar,
//      bei offener und zugeklappter Karte
//   D  Weitere Ziele am rechten und unteren Rand frei: Artikel, Sendungen, Preisrechner mit Empfängerland und Straße
//   E  Auf- und Zuklappen: Fokus bleibt auf dem Knopf, Wahl je Gerät überlebt das Neuladen in beide Richtungen
//   F  ohne Zuordnung: Kundenservice ohne Person, Links und Fotoabruf — nur „Rückruf anfordern“
//   G  Foto nicht ladbar: Initialen der richtigen Person
//   H  Tastatur: nach der Navigation, vor dem Kontobereich, sichtbarer Fokus, geschlossene Wege nicht im Tabweg
//   I  Telefon (Touch, 390/360/320): im Menü; Rückruf → erstes Escape zum Auslöser, zweites zum Menüknopf; 44 px
//   J  859/860/861 px, 200 % Zoom, 24 px Browserschrift, kurze Fenster, Größenwechsel mit offenem Dialog
//   K  lange E-Mail-Adresse: Umbruch vor dem „@“
//   M  der Rückrufdialog liegt außerhalb der Leiste über allem
//   N  Adminwechsel und öffentliche Demo (keine Person, kein Fotoabruf)
//   O  Kontowechsel im selben Tab: neues Konto, neues Foto; eine Antwort von vor der Abmeldung kommt nie mehr an
//   P  Bytes passen nicht zur Version: Initialen statt eines fremden Bildes, beim nächsten Aufbau der Karte das richtige
//   Q  neue Fassung nach einer Auslieferung: nach dem Neuladen steht das neue Bild da
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DEV_SERVER_SPAWN, stopDevServer } from "./helpers/devServer.mjs";
import { chromium } from "playwright";
import { existsSync, readFileSync } from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PORT = 5591, BASE = `http://127.0.0.1:${PORT}`;

function chromiumExecutablePath() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH;
  return root && existsSync(path.join(root, "chromium")) ? path.join(root, "chromium") : undefined;
}

// Die echten Porträts; ihre Version ist wie auf dem Server die gekürzte SHA-256 der Bytes.
const ordner = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "src", "assets", "kontakte");
const FOTO = { miguel: readFileSync(path.join(ordner, "miguel.webp")), patrick: readFileSync(path.join(ordner, "patrick.webp")) };
const version = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex").slice(0, 12);
// 2 × 2 PNG (deckend): ein ladbares Bild, das zu keiner der beiden Versionen gehört.
const FREMD = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP4z8DwHwyBGEGEMWBgYAAAI5gMDX0fF0IAAAAASUVORK5CYII=", "base64");

const KUNDE = {
  id: 7, email: "einkauf@musterkunde.example", name: "Anna Berger", company_name: "Musterkunde GmbH", role: "customer",
  status: "approved", country: "DE", zip: "70173", city: "Stuttgart", street: "Königstraße 1", vat_id: "DE123456789",
  customer_number: "CE-K-10031", payment_term: 14,
};
const PATRICK = {
  key: "patrick", name: "Patrick Werner", phone: { display: "0175 4167701", href: "tel:+491754167701" },
  email: "p.werner@confidaraexpress.de", photo: { version: version(FOTO.patrick) },
};
const MIGUEL = {
  key: "miguel", name: "Miguel Vance", phone: { display: "0160 92717124", href: "tel:+4916092717124" },
  email: "m.vance@confidaraexpress.de", photo: { version: version(FOTO.miguel) },
};
const ARTIKEL = Array.from({ length: 30 }, (_, i) => ({
  id: String(100 + i), sku: `VT-${String(i + 1).padStart(3, "0")}`, name: `Ventilsatz Edelstahl Größe ${i + 1}`,
  weightKg: 1.25, status: "active", minStock: null,
  stock: { onHand: 10, reserved: 0, blocked: 0, available: 10 }, createdAt: "2026-10-30T08:00:00Z",
}));

// Sechs Rechnungen und zwölf Sendungen: genug Zeilen, dass eine früher schwebende Karte rechts unten Aktionen verdeckt hätte.
const RECHNUNGEN = Array.from({ length: 6 }, (_, i) => ({
  id: 500 + i, invoice_number: `CE-RE26-0030${6 - i}`, invoice_date: `2026-12-${10 + i}`, issue_date: `2026-12-${10 + i}T08:00:00Z`,
  created_at: `2026-12-${10 + i}T08:00:00Z`, due_date: `2027-01-${10 + i}`, status: i === 0 ? "unpaid" : "paid", gross_amount: 23.5 + i,
  net_amount: 20, currency: "EUR", shipment_id: 900 + i, document_status: "ready", download_available: true,
}));
const SENDUNGEN = Array.from({ length: 12 }, (_, i) => ({
  id: 900 + i, order_confirmation_number: `CE-AB26-0031${i}`, status: "booked", customer_status: "in_transit", carrier: "UPS", service_name: "Standard",
  receiver_company: `Empfänger ${i + 1} GmbH`, receiver_name: "Wareneingang", receiver_city: "München", receiver_zip: "80331", receiver_country: "DE",
  price_final: 12.9 + i, weight_kg: 4, created_at: "2026-12-20T08:00:00Z", booked_at: "2026-12-20T08:05:00Z", tracking_number: `1Z000000000${100 + i}`, label_ready: true,
}));

let server, browser;

async function seite({ am = PATRICK, foto = 200, viewport = { width: 1440, height: 900 }, kontext = {}, ziel = "/dashboard", schrift = null, vorher = null, rechnungen = [], sendungen = [], fotoAntwort = null, konten = null } = {}) {
  const context = await browser.newContext({ viewport, ...kontext });
  const page = await context.newPage();
  const zustand = { am, fotoAbrufe: [], fehler: [] };
  page.on("pageerror", (e) => zustand.fehler.push(String(e)));
  if (schrift) {
    // Browsereinstellung „Schriftgröße“ (nicht html { font-size }): nur sie verändert em in Medienabfragen.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Page.setFontSizes", { fontSizes: { standard: schrift, fixed: Math.round(schrift * 0.8125) } });
  }
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const pfad = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) });
    const wer = (req.headers().authorization || "").replace("Bearer ", "");
    const konto = konten && konten[wer];
    if (pfad.endsWith("/login")) return json({ token: "e2e-token-b" });
    if (pfad.endsWith("/auth/logout")) return json({ ok: true, revoked: true });
    if (pfad.endsWith("/kundenbereich")) return json({ user: konto ? { ...KUNDE, ...konto.user } : KUNDE, pendingEmailChange: null, companyLogo: null, accountManager: konto ? konto.am : zustand.am });
    if (pfad.endsWith("/api/kunde/account-manager/photo")) {
      zustand.fotoAbrufe.push(req.headers().authorization || "");
      if (foto !== 200) return json({ error: "Kein Foto vorhanden.", code: "ACCOUNT_MANAGER_NOT_ASSIGNED" }, foto);
      const am = konto ? konto.am : zustand.am;
      const bytes = fotoAntwort ? await fotoAntwort({ wer, am, nr: zustand.fotoAbrufe.length }) : FOTO[am.key];
      return route.fulfill({ status: 200, contentType: "image/webp", body: bytes, headers: { "cache-control": "private, no-store" } }).catch(() => {});
    }
    if (pfad.endsWith("/api/kunde/products")) return json({ products: ARTIKEL, nextCursor: null });
    const detail = pfad.match(/\/api\/kunde\/products\/(\d+)$/);
    if (detail) return json({ product: ARTIKEL.find((a) => a.id === detail[1]) || ARTIKEL[0], balances: [], movements: [], blocks: [] });
    if (pfad.includes("/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    if (pfad.endsWith("/kunde/invoices")) return json({ invoices: rechnungen, summary: null, nextCursor: null });
    if (pfad.endsWith("/kunde/shipments")) return json({ shipments: sendungen, stats: {}, nextCursor: null });
    return json({ items: [], users: [], shipments: [], invoices: [], drafts: [], addresses: [], warehouses: [], summary: null, nextCursor: null, pagination: { total: 0 } });
  });
  await page.addInitScript((v) => {
    localStorage.setItem("ce_token", "e2e-token");
    if (v) for (const [k, w] of Object.entries(v)) localStorage.setItem(k, w);
  }, vorher);
  await page.goto(`${BASE}${ziel}`, { waitUntil: "domcontentloaded" });
  await page.locator(".pp-ansprech").waitFor({ state: "attached", timeout: 30000 });
  return { context, page, zustand };
}

// Zustand der Karte: Ort, Form, sichtbare Teile.
async function karte(page) {
  return page.evaluate(() => {
    const alle = document.querySelectorAll(".pp-ansprech");
    const k = alle[0];
    const sichtbar = (e) => Boolean(e) && e.getClientRects().length > 0;
    const rect = (e) => { if (!sichtbar(e)) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    const wege = k.querySelector(".pp-ansprech-wege");
    const nav = document.querySelector(".pp-side-scroll nav");
    const leiste = k.closest(".pp-side-in, aside");
    const kette = []; for (let e = k; e && e !== leiste; e = e.parentElement) kette.push(getComputedStyle(e).position);
    const img = k.querySelector("img.pp-ansprech-foto");
    return {
      anzahl: alle.length,
      inLeiste: Boolean(k.closest(".pp-side-scroll")),
      nachNavigation: Boolean(nav && (nav.compareDocumentPosition(k) & Node.DOCUMENT_POSITION_FOLLOWING)),
      schwebt: kette.some((p) => p === "fixed" || p === "absolute" || p === "sticky"),
      reste: document.querySelectorAll(".pp-ansprech-dock, .pp-ansprech-punkt, .pp-ansprech-puls").length
        + (getComputedStyle(document.documentElement).getPropertyValue("--ce-ansprech-hoehe").trim() ? 1 : 0),
      bewegt: k.getAnimations({ subtree: true }).length,
      offen: k.getAttribute("data-offen"), bereich: k.getAttribute("aria-label"), klasse: k.className,
      rect: rect(k), bild: rect(k.querySelector(".pp-ansprech-bild")), wege: rect(wege),
      leiste: rect(document.querySelector(".pp-side-scroll")),
      expanded: k.querySelector(".pp-ansprech-zeile")?.getAttribute("aria-expanded") ?? null,
      text: k.innerText.replace(/\s+/g, " ").trim(),
      tel: sichtbar(wege) ? wege.querySelector('a[href^="tel:"]')?.getAttribute("href") ?? null : null,
      mail: sichtbar(wege) ? wege.querySelector('a[href^="mailto:"]')?.getAttribute("href") ?? null : null,
      rueckruf: Boolean(k.querySelector(".pp-ansprech-rueckruf")),
      img: img ? { blob: (img.getAttribute("src") || "").startsWith("blob:"), geladen: img.complete && img.naturalWidth > 0, alt: img.getAttribute("alt") } : null,
      initialen: k.querySelector(".pp-ansprech-initialen")?.textContent ?? null,
      ueberlauf: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      innenUeberlauf: k.scrollWidth - k.clientWidth,
    };
  });
}

// Version der Bytes, die gerade zu sehen sind; null, solange die Initialen stehen.
async function gezeigt(page) {
  const bytes = await page.evaluate(async () => {
    const bild = document.querySelector("img.pp-ansprech-foto");
    if (!bild || !bild.complete || bild.naturalWidth === 0) return null;
    return [...new Uint8Array(await (await fetch(bild.src)).arrayBuffer())];
  });
  return bytes && version(Buffer.from(bytes));
}
const fotoDa = (page) => page.waitForFunction(() => { const i = document.querySelector("img.pp-ansprech-foto"); return i && i.complete && i.naturalWidth > 0; }, null, { timeout: 15000 });

const zeile = (page) => page.locator(".pp-ansprech-zeile");
const rueckruf = (page) => page.getByRole("button", { name: "Rückruf anfordern", exact: true });
const fokusKlasse = (page) => page.evaluate(() => document.activeElement?.className || "");

// html trägt scroll-behavior: smooth — Tests scrollen sofort und warten, bis die Position ruht.
async function ruhig(page) {
  let vorher = -1;
  for (let i = 0; i < 40; i++) {
    const jetzt = await page.evaluate(() => window.scrollY);
    if (jetzt === vorher) return;
    vorher = jetzt;
    await page.waitForTimeout(60);
  }
}

// Der Klickpunkt der Schaltfläche gehört ihr: an Mitte und Ecken liegt sie (oder ein Kind) oben, im sichtbaren Bereich.
async function frei(locator) {
  return locator.evaluate((e) => {
    const r = e.getBoundingClientRect();
    const punkte = [[0.5, 0.5], [0.08, 0.2], [0.92, 0.2], [0.08, 0.8], [0.92, 0.8]].map(([x, y]) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y));
    return { frei: punkte.every((o) => o && (o === e || e.contains(o))), oben: r.top, unten: r.bottom, h: window.innerHeight };
  });
}

// Maus: in den sichtbaren Bereich holen und prüfen. Tastatur: Fokus setzen, der Browser scrollt selbst.
async function erreichbar(page, locator, was) {
  await locator.evaluate((e) => e.scrollIntoView({ block: "nearest", behavior: "instant" }));
  await ruhig(page);
  const maus = await frei(locator);
  assert.ok(maus.frei && maus.oben >= -1 && maus.unten <= maus.h + 1, `${was} mit der Maus verdeckt: ${JSON.stringify(maus)}`);
  await locator.focus();
  await ruhig(page);
  const taste = await frei(locator);
  assert.ok(taste.frei && taste.oben >= -1 && taste.unten <= taste.h + 1, `${was} beim Tastaturfokus verdeckt: ${JSON.stringify(taste)}`);
}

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

test("A — eine Karte in der Leiste nach der Navigation: nichts schwebt, kein Punkt, kein Puls; offen nur mit genug Höhe", async () => {
  for (const [w, h, offen] of [[1920, 1080, "ja"], [1440, 1000, "ja"], [1440, 900, "nein"], [1366, 768, "nein"], [1280, 720, "nein"]]) {
    const { context, page, zustand } = await seite({ viewport: { width: w, height: h } });
    await fotoDa(page);
    const m = await karte(page);
    const wo = `${w}×${h}`;
    assert.deepEqual([m.anzahl, m.inLeiste, m.nachNavigation, m.schwebt, m.reste, m.bewegt], [1, true, true, false, 0, 0], wo);
    assert.deepEqual([m.offen, m.expanded], [offen, offen === "ja" ? "true" : "false"], wo);
    assert.equal(m.text, offen === "ja"
      ? "Patrick Werner Ihr Ansprechpartner Telefon: 0175 4167701 E-Mail: p.werner@confidaraexpress.de Rückruf anfordern"
      : "Patrick Werner Ihr Ansprechpartner", wo);
    assert.deepEqual([m.tel, m.mail], offen === "ja" ? ["tel:+491754167701", "mailto:p.werner@confidaraexpress.de"] : [null, null], wo);
    assert.equal(m.bereich, "Ihr persönlicher Ansprechpartner");
    assert.deepEqual([m.img.blob, m.img.geladen, m.img.alt], [true, true, ""]);
    assert.deepEqual(zustand.fotoAbrufe, ["Bearer e2e-token"], "genau ein Abruf mit Anmeldung");
    assert.ok(m.rect.l >= m.leiste.l && m.rect.r <= m.leiste.r + 0.5, `${wo}: innerhalb der Leiste ${JSON.stringify([m.rect, m.leiste])}`);
    assert.ok(m.ueberlauf <= 0 && m.innenUeberlauf <= 0, wo);
    assert.doesNotMatch(m.text, /online|verfügbar|erreichbar/i, "keine Aussage über Erreichbarkeit");
    assert.deepEqual(zustand.fehler, []);
    await context.close();
  }
});

test("B — Seitenwechsel und Scrollen: auf jeder Shell genau eine Karte, immer in der Leiste", async () => {
  const { context, page } = await seite({ ziel: "/dashboard?page=products", viewport: { width: 1440, height: 1000 } });
  await page.locator(".inv-list-table--artikel").first().waitFor({ state: "attached" });
  await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
  await ruhig(page);
  assert.ok(await page.evaluate(() => window.scrollY) > 200, "die Seite ist gescrollt");
  let m = await karte(page);
  assert.deepEqual([m.anzahl, m.inLeiste, m.schwebt, m.reste], [1, true, false, 0]);
  for (const ziel of ["/calculator", "/inventory/products/101", "/dashboard"]) {
    await page.goto(`${BASE}${ziel}`, { waitUntil: "domcontentloaded" });
    await page.locator(".pp-ansprech").waitFor({ state: "attached", timeout: 30000 });
    m = await karte(page);
    assert.deepEqual([m.anzahl, m.offen, m.inLeiste, m.nachNavigation, m.schwebt], [1, "ja", true, true, false], ziel);
  }
  await context.close();
});

test("C — 1440 × 900 mit sechs Rechnungen: jede Aktion mit Maus und Tastatur erreichbar, Karte offen und zu", async () => {
  for (const wahl of ["auf", "zu"]) {
    const { context, page } = await seite({ ziel: "/dashboard?page=invoices", rechnungen: RECHNUNGEN, vorher: { ce_ansprechpartner_karte: wahl } });
    await page.getByRole("button", { name: /^Rechnung CE-RE26-00301 ansehen/ }).first().waitFor({ timeout: 30000 });
    assert.equal((await karte(page)).offen, wahl === "auf" ? "ja" : "nein");
    for (const r of RECHNUNGEN) {
      for (const name of [new RegExp(`^Rechnung ${r.invoice_number} ansehen`), `Rechnung ${r.invoice_number} als PDF herunterladen`]) {
        const knopf = page.getByRole("button", { name }).first();
        assert.equal(await knopf.isEnabled(), true, `${name}`);
        await erreichbar(page, knopf, `${wahl}: ${name}`);
      }
    }
    await context.close();
  }
});

test("D — weitere Ziele am Rand bleiben frei: Artikel, Sendungen, Empfängerland und Straße im Preisrechner", async () => {
  for (const [viewport, kontext] of [[{ width: 1366, height: 768 }, {}], [{ width: 390, height: 844 }, { hasTouch: true, isMobile: true }]]) {
    const vorher = { ce_ansprechpartner_karte: "auf" };
    let { context, page } = await seite({ viewport, kontext, vorher, ziel: "/dashboard?page=products" });
    const ansicht = viewport.width > 900 ? ".inv-list-table--artikel" : ".inv-list-cards--artikel";
    const aktionen = page.locator(`${ansicht} :is(.inv-row-actions, .inv-card-actions)`);
    await aktionen.first().waitFor({ timeout: 30000 });
    for (const name of ["Bearbeiten", "Versenden", "Löschen"]) {
      await erreichbar(page, aktionen.last().getByRole("button", { name: new RegExp(`^${name}`) }), `${viewport.width} px ${name}`);
    }
    await context.close();
    ({ context, page } = await seite({ viewport, kontext, vorher, ziel: "/dashboard?page=shipments", sendungen: SENDUNGEN }));
    const knoepfe = page.locator(viewport.width > 900 ? ".shipment-table tbody tr:last-child button" : ".shipment-cards > :last-child button");
    await knoepfe.first().waitFor({ timeout: 30000 });
    for (let i = 0; i < await knoepfe.count(); i++) await erreichbar(page, knoepfe.nth(i), `${viewport.width} px Sendung, Aktion ${i + 1}`);
    await context.close();
    ({ context, page } = await seite({ viewport, kontext, vorher, ziel: "/calculator" }));
    const felder = page.locator("main input:visible, main select:visible, main [role=combobox]:visible");
    await felder.first().waitFor({ timeout: 30000 });
    for (let i = 0; i < await felder.count(); i++) {
      await felder.nth(i).focus();
      await ruhig(page);
      const f = await felder.nth(i).evaluate((e) => {
        const r = e.getBoundingClientRect(); const o = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { karte: Boolean(o && o.closest(".pp-ansprech")), sichtbar: r.bottom > 0 && r.top < window.innerHeight };
      });
      assert.deepEqual(f, { karte: false, sichtbar: true }, `${viewport.width} px Preisrechner, Feld ${i + 1}`);
    }
    await context.close();
  }
});

test("E — Auf- und Zuklappen: Fokus bleibt auf dem Knopf, die Wahl überlebt das Neuladen in beide Richtungen", async () => {
  const { context, page } = await seite();
  assert.equal((await karte(page)).offen, "nein", "Vorbedingung: 900 px Höhe beginnen als eine Zeile");
  const speicher = () => page.evaluate(() => localStorage.getItem("ce_ansprechpartner_karte"));
  assert.equal(await speicher(), null);
  await zeile(page).click();
  let m = await karte(page);
  assert.deepEqual([m.offen, m.expanded, await speicher(), await fokusKlasse(page)], ["ja", "true", "auf", "pp-ansprech-zeile"]);
  assert.ok(m.wege && m.wege.b <= 900, `die Kontaktwege rücken in den sichtbaren Teil: ${JSON.stringify(m.wege)}`);
  await page.reload({ waitUntil: "domcontentloaded" });
  await zeile(page).waitFor();
  assert.equal((await karte(page)).offen, "ja", "geöffnet bleibt geöffnet");
  await zeile(page).click();
  assert.deepEqual([(await karte(page)).offen, await speicher()], ["nein", "zu"]);
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.reload({ waitUntil: "domcontentloaded" });
  await zeile(page).waitFor();
  assert.equal((await karte(page)).offen, "nein", "die eigene Wahl gilt auch im hohen Fenster");
  await context.close();
});

test("F — ohne Zuordnung: Kundenservice ohne Person, Links und Fotoabruf — nur „Rückruf anfordern“", async () => {
  const { context, page, zustand } = await seite({ am: null, vorher: { ce_ansprechpartner_karte: "auf" } });
  const m = await karte(page);
  assert.match(m.klasse, /pp-ansprech--service/);
  assert.equal(m.text, "ConfidaraExpress Kundenservice Rückruf anfordern");
  assert.equal(m.bereich, "ConfidaraExpress Kundenservice");
  assert.deepEqual([m.tel, m.mail, m.img, m.initialen, m.rueckruf], [null, null, null, null, true]);
  assert.equal(await page.locator(".pp-ansprech a").count(), 0, "kein Link, auch nicht ins Supportpostfach");
  assert.deepEqual(zustand.fotoAbrufe, []);
  await context.close();
});

test("G — Foto nicht ladbar: Initialen der richtigen Person", async () => {
  const { context, page, zustand } = await seite({ foto: 404 });
  await page.waitForTimeout(400);
  const m = await karte(page);
  assert.deepEqual([m.img, m.initialen], [null, "PW"]);
  assert.equal(zustand.fotoAbrufe.length, 1);
  await context.close();
});

test("H — Tastatur: nach der Navigation, vor dem Kontobereich; geschlossene Wege stehen nicht im Tabweg", async () => {
  const { context, page } = await seite();
  // Kennung: Schema des Verweises (tel/mailto) oder die letzte Klasse; der Kontobereich heißt „konto“.
  const weg = async () => {
    await zeile(page).focus();
    await page.keyboard.press("Shift+Tab");
    assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest(".pp-side-scroll nav"))), true, "davor steht die Navigation");
    const reihe = [];
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press("Tab");
      const s = await page.evaluate(() => {
        const e = document.activeElement; const st = getComputedStyle(e);
        const href = e.getAttribute("href") || "";
        return {
          k: e.closest(".pp-ansprech") ? (/^(tel|mailto):/.test(href) ? href.split(":")[0] : e.className.split(" ").pop()) : "konto",
          umriss: (st.outlineStyle !== "none" && parseFloat(st.outlineWidth) >= 2) || st.boxShadow !== "none",
        };
      });
      reihe.push(s);
      if (s.k === "konto") break;
    }
    return reihe;
  };
  let reihe = await weg();
  assert.deepEqual(reihe.map((r) => r.k), ["pp-ansprech-zeile", "konto"], "zugeklappt nur eine Station");
  await zeile(page).focus();
  await page.keyboard.press("Enter");
  assert.equal((await karte(page)).offen, "ja", "Enter klappt auf");
  reihe = await weg();
  assert.deepEqual(reihe.map((r) => r.k), ["pp-ansprech-zeile", "tel", "mailto", "pp-ansprech-rueckruf", "konto"]);
  assert.ok(reihe.slice(0, 4).every((r) => r.umriss), JSON.stringify(reihe));
  await context.close();
});

test("I — Telefon: im Menü; das erste Escape führt zum Auslöser im Menü, das zweite zum Menüknopf", async () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 360, height: 740 }, { width: 320, height: 690 }]) {
    const { context, page } = await seite({ viewport, kontext: { hasTouch: true, isMobile: true, deviceScaleFactor: 3 } });
    const wo = `${viewport.width} px`;
    const menue = page.getByRole("button", { name: "Menü – Navigation öffnen" });
    assert.equal(await page.evaluate(() => { const r = document.querySelector(".pp-ansprech").getBoundingClientRect(); const o = document.elementFromPoint(innerWidth / 2, innerHeight - 40); return r.right > 0 && r.left < innerWidth && Boolean(o && o.closest(".pp-ansprech")); }), false, `${wo}: bei geschlossenem Menü liegt nichts über der Seite`);
    await menue.tap();
    await page.waitForTimeout(400);
    let m = await karte(page);
    assert.deepEqual([m.offen, m.inLeiste, m.schwebt], ["nein", true, false], wo);
    await zeile(page).scrollIntoViewIfNeeded();
    await zeile(page).tap();
    await rueckruf(page).waitFor();
    m = await karte(page);
    assert.equal(m.offen, "ja", wo);
    assert.ok(m.ueberlauf <= 0 && m.innenUeberlauf <= 0, wo);
    const ziele = await page.locator(".pp-ansprech-zeile, .pp-ansprech-weg, .pp-ansprech-rueckruf").evaluateAll((es) => es.map((e) => Math.round(e.getBoundingClientRect().height)));
    assert.equal(ziele.length, 4);
    assert.ok(ziele.every((h) => h >= 44), `${wo}: Touch-Ziele ${ziele}`);
    await rueckruf(page).tap();
    await page.getByRole("dialog", { name: "Rückruf anfordern" }).waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Rückruf anfordern" }).waitFor({ state: "detached" });
    assert.match(await fokusKlasse(page), /pp-ansprech-rueckruf/, `${wo}: erstes Escape → Auslöser im Menü`);
    assert.equal(await rueckruf(page).isVisible(), true, `${wo}: das Menü bleibt offen`);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => document.activeElement?.classList.contains("hamburger-btn"), null, { timeout: 3000 });
    await context.close();
  }
});

test("J — Schwelle 860 px, Zoom, große Schrift, kurze Fenster und Größenwechsel mit offenem Dialog", async () => {
  for (const [breite, schublade] of [[859, true], [860, true], [861, false]]) {
    const { context, page } = await seite({ viewport: { width: breite, height: 1112 } });
    const m = await karte(page);
    const menue = await page.getByRole("button", { name: "Menü – Navigation öffnen" }).isVisible();
    assert.deepEqual([menue, m.offen, m.schwebt, m.anzahl], [schublade, schublade ? "nein" : "ja", false, 1], `${breite} px`);
    assert.ok(m.ueberlauf <= 0, `${breite} px`);
    await context.close();
  }
  // Kurze Fenster (auch 200 % Zoom auf 1920 × 1080 = 960 × 540): eine Zeile, aufgeklappt scrollt die Leiste bis zum Rückruf.
  for (const viewport of [{ width: 1440, height: 560 }, { width: 960, height: 540 }]) {
    const { context, page } = await seite({ viewport });
    assert.equal((await karte(page)).offen, "nein", JSON.stringify(viewport));
    await zeile(page).scrollIntoViewIfNeeded();
    await zeile(page).click();
    await erreichbar(page, rueckruf(page), `${viewport.width}×${viewport.height} Rückruf`);
    assert.ok((await karte(page)).ueberlauf <= 0);
    await context.close();
  }
  let { context, page } = await seite({ schrift: 24 });
  let m = await karte(page);
  assert.equal(m.offen, "nein", "24 px Browserschrift zählt wie ein kurzes Fenster");
  await zeile(page).click();
  m = await karte(page);
  assert.ok(m.ueberlauf <= 0 && m.innenUeberlauf <= 0, JSON.stringify([m.ueberlauf, m.innenUeberlauf]));
  assert.equal(await page.locator('.pp-ansprech-weg[href^="tel:"]').evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e.lastChild); return r.getClientRects().length; }), 1, "die Telefonnummer bricht nie");
  await context.close();
  // Fenster unter die Schwelle verkleinert, während der Dialog offen ist: der Auslöser ist verborgen, der Menüknopf übernimmt.
  ({ context, page } = await seite({ viewport: { width: 1440, height: 1000 } }));
  await rueckruf(page).click();
  await page.getByRole("dialog", { name: "Rückruf anfordern" }).waitFor();
  await page.setViewportSize({ width: 600, height: 900 });
  await page.keyboard.press("Escape");
  await page.waitForFunction(() => document.activeElement?.classList.contains("hamburger-btn"), null, { timeout: 3000 });
  await context.close();
});

test("K — lange E-Mail-Adresse: Umbruch vor dem „@“, kein Überlauf", async () => {
  const lang = { ...PATRICK, email: "patrick.werner.kundenbetreuung@confidaraexpress.de" };
  const { context, page } = await seite({ am: lang, vorher: { ce_ansprechpartner_karte: "auf" } });
  const teile = await page.locator('.pp-ansprech-weg[href^="mailto:"]').evaluate((a) => {
    const r = document.createRange();
    return [...a.childNodes].filter((k) => k.nodeType === Node.TEXT_NODE && k.textContent.trim())
      .map((k) => { r.selectNodeContents(k); return { text: k.textContent, zeilen: r.getClientRects().length, oben: r.getBoundingClientRect().top }; });
  });
  assert.deepEqual(teile.map((t) => t.text), ["patrick.werner.kundenbetreuung", "@confidaraexpress.de"]);
  assert.ok(teile[1].oben > teile[0].oben, "die Domain steht in der nächsten Zeile");
  assert.equal(teile[1].zeilen, 1, "die Domain bricht nicht");
  assert.ok((await karte(page)).innenUeberlauf <= 0);
  await context.close();
});

test("M — der Rückrufdialog liegt außerhalb der Leiste über allem", async () => {
  for (const [viewport, kontext] of [[{ width: 1440, height: 1000 }, {}], [{ width: 390, height: 844 }, { hasTouch: true, isMobile: true }]]) {
    const { context, page } = await seite({ viewport, kontext, vorher: { ce_ansprechpartner_karte: "auf" } });
    if (viewport.width < 861) { await page.getByRole("button", { name: "Menü – Navigation öffnen" }).tap(); await page.waitForTimeout(400); }
    await rueckruf(page).scrollIntoViewIfNeeded();
    await rueckruf(page).click();
    const dialog = page.getByRole("dialog", { name: "Rückruf anfordern" });
    await dialog.waitFor();
    const l = await dialog.evaluate((d) => {
      const r = d.getBoundingClientRect();
      const punkte = [[0.5, 0.5], [0.05, 0.1], [0.95, 0.1], [0.05, 0.9], [0.95, 0.9]].map(([x, y]) => document.elementFromPoint(r.left + r.width * x, r.top + r.height * y));
      return { inLeiste: Boolean(d.closest("aside")), oben: punkte.every((e) => e && d.contains(e)) };
    });
    assert.deepEqual(l, { inLeiste: false, oben: true }, `${viewport.width} px`);
    await context.close();
  }
});

test("N — Adminwechsel und öffentliche Demo (keine Person, kein Fotoabruf, kein Rückruf)", async () => {
  let { context, page, zustand } = await seite({ am: MIGUEL, vorher: { ce_ansprechpartner_karte: "auf" } });
  assert.match((await karte(page)).text, /Miguel Vance Ihr Ansprechpartner Telefon: 0160 92717124 E-Mail: m\.vance@confidaraexpress\.de/);
  zustand.am = PATRICK;
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => document.querySelector(".pp-ansprech")?.innerText.includes("Patrick Werner"));
  assert.doesNotMatch((await karte(page)).text, /Miguel/);
  await context.close();
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    ({ context, page, zustand } = await seite({ ziel: "/demo/dashboard", am: PATRICK, viewport }));
    await page.locator(".demo-leiste").waitFor();
    const m = await karte(page);
    assert.match(m.klasse, /pp-ansprech--service/);
    // Die Demo hat kein Konto: kein Rückrufwunsch (Startklar), damit auch nichts aufzuklappen.
    assert.deepEqual([m.rueckruf, m.expanded, m.schwebt, m.anzahl], [false, null, false, 1]);
    assert.deepEqual(zustand.fotoAbrufe, [], "die Demo erreicht den Server nie");
    await context.close();
  }
});

// Abmelden in der Leiste, dann als zweites Konto anmelden: dieselbe Seite, kein Neuladen, der Modulspeicher lebt weiter.
async function kontoWechseln(page) {
  await page.evaluate(() => { window.__selbeSeite = true; });
  await page.getByRole("button", { name: "Abmelden", exact: true }).click();
  await page.locator('input[type="email"]').waitFor();
  await page.fill('input[type="email"]', "versand@zweitkunde.example");
  await page.fill('input[type="password"]', "geheim-123");
  await page.getByRole("button", { name: /^Anmelden$/ }).last().click();
  await page.waitForFunction(() => document.querySelector(".pp-ansprech")?.innerText.includes("Miguel Vance"));
  assert.equal(await page.evaluate(() => window.__selbeSeite), true, "die Seite wurde neu geladen, der Fall prüft nichts");
}
const ZWEI_KONTEN = {
  "e2e-token": { user: {}, am: PATRICK },
  "e2e-token-b": { user: { id: 8, email: "versand@zweitkunde.example", name: "Jonas Keller", company_name: "Zweitkunde GmbH", customer_number: "CE-K-10032" }, am: MIGUEL },
};

test("O — Kontowechsel im selben Tab: nie das Foto des vorigen Kontos, auch nicht aus einer verspäteten Antwort", async () => {
  // Zuerst mit fertigem Foto des ersten Kontos.
  let { context, page, zustand } = await seite({ konten: ZWEI_KONTEN });
  await fotoDa(page);
  assert.equal(await gezeigt(page), PATRICK.photo.version);
  await kontoWechseln(page);
  await fotoDa(page);
  assert.equal(await gezeigt(page), MIGUEL.photo.version);
  assert.deepEqual(zustand.fotoAbrufe, ["Bearer e2e-token", "Bearer e2e-token-b"], "das zweite Konto holt sein eigenes Foto");
  assert.deepEqual(zustand.fehler, []);
  await context.close();

  // Dann mit einer Antwort an das erste Konto, die erst nach dem Foto des zweiten eintrifft.
  let freigeben;
  const spaet = new Promise((r) => { freigeben = r; });
  ({ context, page, zustand } = await seite({ konten: ZWEI_KONTEN, fotoAntwort: async ({ am, nr }) => { if (nr === 1) await spaet; return FOTO[am.key]; } }));
  await page.waitForFunction(() => document.querySelector(".pp-ansprech-initialen")?.textContent === "PW");
  await page.evaluate(() => {
    window.__urls = { neu: 0, frei: 0 };
    const neu = URL.createObjectURL.bind(URL), frei = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (b) => { window.__urls.neu += 1; return neu(b); };
    URL.revokeObjectURL = (u) => { window.__urls.frei += 1; return frei(u); };
  });
  await kontoWechseln(page);
  await fotoDa(page);
  const erste = page.waitForEvent("requestfinished", (r) => r.url().endsWith("/api/kunde/account-manager/photo"));
  freigeben();
  await erste;
  await page.waitForTimeout(300);
  assert.equal(await gezeigt(page), MIGUEL.photo.version, "das spätere Bild des ersten Kontos hat das zweite verdrängt");
  assert.deepEqual(await page.evaluate(() => window.__urls), { neu: 1, frei: 0 }, "die überholte Antwort darf den Speicher nicht mehr anfassen");
  assert.equal(zustand.fotoAbrufe.length, 2);
  await context.close();
});

test("P — Bytes passen nicht zur Version: Initialen statt eines fremden Bildes, danach das richtige", async () => {
  for (const [was, fremd] of [["Foto der anderen Person", FOTO.miguel], ["beliebiges Bild", FREMD]]) {
    const { context, page, zustand } = await seite({ fotoAntwort: ({ am, nr }) => (nr === 1 ? fremd : FOTO[am.key]) });
    for (let i = 0; i < 100 && zustand.fotoAbrufe.length === 0; i++) await page.waitForTimeout(50);
    await page.waitForTimeout(300);
    assert.deepEqual([await gezeigt(page), (await karte(page)).initialen], [null, "PW"], was);
    // Nichts davon ist gespeichert: Der nächste Aufbau der Karte fragt neu und zeigt das passende Foto.
    await page.evaluate(() => { window.history.pushState({}, "", "/calculator"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await fotoDa(page);
    assert.equal(await gezeigt(page), PATRICK.photo.version, was);
    assert.equal(zustand.fotoAbrufe.length, 2, was);
    await context.close();
  }
});

test("Q — neue Fassung nach einer Auslieferung: nach dem Neuladen steht das neue Bild da, ohne Zwischenspeicher", async () => {
  const alt = { ...PATRICK, photo: { version: version(FREMD) } };
  let ausgeliefert = false;
  const { context, page, zustand } = await seite({ am: alt, fotoAntwort: ({ am }) => (ausgeliefert ? FOTO[am.key] : FREMD) });
  await fotoDa(page);
  assert.equal(await gezeigt(page), version(FREMD));
  ausgeliefert = true;
  zustand.am = PATRICK;
  await page.reload({ waitUntil: "domcontentloaded" });
  await fotoDa(page);
  assert.equal(await gezeigt(page), PATRICK.photo.version);
  assert.equal(zustand.fotoAbrufe.length, 2, "das Foto kommt nach dem Neuladen vom Server, nicht aus einem Zwischenspeicher");
  assert.deepEqual(await page.evaluate(() => [Object.keys(localStorage), Object.keys(sessionStorage)].flat().filter((k) => /foto|photo/i.test(k))), []);
  await context.close();
});
