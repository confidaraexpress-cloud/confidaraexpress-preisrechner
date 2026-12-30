// Bekannte Adressen, eigene Seitenköpfe und echte 404 (2026-12-24): src/App.jsx ↔ nginx.conf ↔ seitenKoepfe.mjs ↔
// Sitemap ↔ index.html. Gemessen wird der Quelltext; der Build bricht selbst ab, wenn ein Kopf nicht genau passt.
//
// Run: node --test src/utils/seitenKoepfe.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HAUPTADRESSE, SEITEN_KOEPFE, STANDARD_TITEL, seitenKopf, titelNachWechsel } from "./seitenKoepfe.mjs";
import { seitenDokument, seitenDokumente } from "./seitenDokumente.mjs";
import { COMPANY_PROFILE } from "../config/companyProfile.js";
import { INSURANCE_INFO_PAGE } from "./insuranceInfo.mjs";
import { AGREEMENT_TEXTS } from "./salesPartnerAgreement.mjs";

const lies = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const INDEX = lies("index.html");
const HAUPTBLOCK = lies("nginx.conf").replace(/^\s*#.*$/gm, "").split(/^server \{$/m)[1];

/** Alle locations des Hauptblocks, ein- und mehrzeilig, in Dateireihenfolge. */
const ORTE = (() => {
  const zeilen = HAUPTBLOCK.split("\n");
  const orte = [];
  for (let i = 0; i < zeilen.length; i++) {
    const m = zeilen[i].match(/^ {4}location (?:(=|\^~|~\*|~) )?(\S+) \{(.*)$/);
    if (!m) continue;
    let inhalt = m[3];
    if (!/\}\s*$/.test(inhalt)) while (!/^ {4}\}$/.test(zeilen[++i])) inhalt += `\n${zeilen[i]}`;
    orte.push({ mod: m[1] || "", muster: m[2], inhalt });
  }
  return orte;
})();

/** Auflösung wie nginx: exakt, dann längstes Präfix (^~ beendet die Suche), sonst erster regulärer Ausdruck. */
function ortFuer(uri) {
  const exakt = ORTE.find((o) => o.mod === "=" && o.muster === uri);
  if (exakt) return exakt;
  const praefix = ORTE.filter((o) => (o.mod === "" || o.mod === "^~") && uri.startsWith(o.muster))
    .sort((a, b) => b.muster.length - a.muster.length)[0];
  if (praefix?.mod === "^~") return praefix;
  return ORTE.find((o) => o.mod.startsWith("~") && new RegExp(o.muster, o.mod === "~*" ? "i" : "").test(uri)) || praefix;
}

/** Welches Dokument die Adresse bekommt: „anwendung", „seiten/<name>.html", „<gerüst>.html" oder „404". */
function dokument(uri) {
  const { mod, muster, inhalt } = ortFuer(uri);
  if (mod === "" && muster === "/") return "404";
  if (/rewrite \^ \/index\.html last;/.test(inhalt)) return "anwendung";
  if (/rewrite \^ \/seiten\/demo\.html last;/.test(inhalt)) return "seiten/demo.html";
  if (/rewrite \^\/\(\[\^\/\]\+\) \/seiten\/\$1\.html last;/.test(inhalt)) return `seiten/${uri.split("/")[1]}.html`;
  const geruest = inhalt.match(/try_files \/([\w-]+\.html) =404;/);
  return geruest ? geruest[1] : `sonst: ${muster}`;
}

const ROUTEN = [...new Set([...lies("src/App.jsx").matchAll(/<Route [^>]*\bpath="([^"]+)"/g)].map((m) => m[1]))].filter((p) => p !== "*");

test("1 — jede Route der Anwendung hat eine Adresse mit 200, auch mit Schrägstrich am Ende", () => {
  assert.ok(ROUTEN.length >= 40, `zu wenige Routen erkannt: ${ROUTEN.length}`);
  for (const route of ROUTEN) {
    const adresse = route.replace(/:[A-Za-z]+/g, "7").replace("/*", "");
    for (const uri of [adresse, `${adresse}/`]) {
      assert.match(dokument(uri), /^(anwendung|seiten\/[\w-]+\.html|(login|register|admin-login)\.html)$/, `${uri} (Route ${route}) — in nginx.conf ergänzen`);
    }
  }
  assert.equal(dokument("/"), "anwendung");
  assert.equal(dokument("/DASHBOARD"), "anwendung", "der Router unterscheidet Groß- und Kleinschreibung nicht");
});

test("2 — Einstiege aus E-Mails, Empfehlungen und der installierten App bleiben erreichbar", () => {
  const start = new URL(JSON.parse(lies("public/manifest.webmanifest")).start_url, HAUPTADRESSE).pathname;
  for (const uri of [start, "/login", "/register", "/admin/login", "/confirm-email-change", "/dashboard", "/partner", "/tracking",
    "/partner-registrieren", "/preisrechner-uebernahme", "/registrieren"]) assert.notEqual(dokument(uri), "404", uri);
});

test("3 — unbekannte Adressen antworten mit 404; der Inhalt bleibt die Anwendung", () => {
  for (const uri of ["/gibtsnicht", "/loginx", "/login/x", "/dashboard/x", "/impressum/x", "/preisrechner", "/.env", "/wp-login.php", "/adminx", "/demos"]) {
    assert.equal(dokument(uri), "404", uri);
  }
  const { inhalt } = ORTE.find((o) => o.mod === "" && o.muster === "/");
  assert.match(inhalt, /^\s*try_files \$uri =404;$/m);
  assert.match(inhalt, /^\s*error_page 404 \/index\.html;$/m, "ohne =200: der Status bleibt 404");
  assert.doesNotMatch(HAUPTBLOCK, /try_files \$uri \$uri\/ \/index\.html/);
});

test("4 — Leseseiten: Tabelle ↔ nginx, Dokumente nur intern, vollständiger Headerblock", () => {
  const liste = HAUPTBLOCK.match(/location ~\* \^\/\(([^)]+)\)\/\?\$ \{ rewrite \^\/\(\[\^\/\]\+\) \/seiten\//)[1].split("|");
  assert.deepEqual([...liste, "demo"].sort(), SEITEN_KOEPFE.map((k) => k.pfad.slice(1)).sort());
  for (const k of SEITEN_KOEPFE) assert.equal(dokument(k.pfad), `seiten${k.pfad}.html`);
  assert.equal(dokument("/demo/dashboard"), "seiten/demo.html");
  const block = ORTE.find((o) => o.muster === "/seiten/");
  assert.equal(block.mod, "^~");
  assert.match(block.inhalt, /^\s*internal;$/m);
  assert.match(block.inhalt, /^\s*try_files \$uri \/index\.html;$/m);
  const koepfe = (s) => (s.match(/^\s*add_header .+ always;$/gm) || []).map((z) => z.trim());
  assert.equal(koepfe(block.inhalt).length, 7);
  // Bewusste Ankeränderung (2026-12-30): /index.html trägt genau einen Header mehr — noindex für angemeldete Bereiche.
  const start = koepfe(ORTE.find((o) => o.mod === "=" && o.muster === "/index.html").inhalt);
  assert.deepEqual(start.filter((z) => !koepfe(block.inhalt).includes(z)), ["add_header X-Robots-Tag $ce_robots always;"]);
  assert.deepEqual(koepfe(block.inhalt), start.filter((z) => !z.startsWith("add_header X-Robots-Tag ")));
});

test("5 — jede Leseseite: eigener Titel mit der Überschrift der Seite, eigene Beschreibung", () => {
  const h1 = (datei) => lies(`src/pages/${datei}.jsx`).match(/<h1 [^>]*>([^<{]+)<\/h1>/)[1];
  const ueberschrift = { "/impressum": h1("ImpressumPage"), "/widerruf": h1("WiderrufPage"), "/agb": h1("AGBPage"), "/datenschutz": h1("DatenschutzPage"),
    "/partner-registrieren": h1("PartnerRegisterPage"), "/versicherungsinformationen": INSURANCE_INFO_PAGE.title, "/partnervereinbarung": AGREEMENT_TEXTS.title };
  for (const k of SEITEN_KOEPFE) {
    if (k.pfad !== "/demo") assert.equal(k.titel, `${ueberschrift[k.pfad]} | ConfidaraExpress`, k.pfad);
    assert.ok(k.beschreibung.length >= 40 && k.beschreibung.length <= 170, `${k.pfad}: ${k.beschreibung.length} Zeichen`);
    assert.doesNotMatch(k.titel + k.beschreibung, /GbR|UG\b|GmbH/, "keine Rechtsform im Seitenkopf");
  }
  assert.equal(new Set(SEITEN_KOEPFE.map((k) => k.titel)).size, SEITEN_KOEPFE.length);
  assert.equal(new Set(SEITEN_KOEPFE.map((k) => k.beschreibung)).size, SEITEN_KOEPFE.length);
  // Solange die veröffentlichten Rechtstexte die frühere Unternehmensform nennen, bleiben sie aus Suchergebnissen heraus.
  for (const [pfad, datei] of [["/agb", "AGBPage"], ["/datenschutz", "DatenschutzPage"]]) {
    if (/GbR/.test(lies(`src/pages/${datei}.jsx`))) assert.equal(seitenKopf(pfad).indexieren, false, `${pfad} nennt noch die GbR`);
  }
});

test("6 — Startseite: maßgeblich ist „/“, Titel beginnt mit dem Namen, Unternehmensangabe wie im Impressum", () => {
  assert.ok(INDEX.includes(`<link rel="canonical" href="${HAUPTADRESSE}/" />`));
  assert.ok(INDEX.includes(`<meta property="og:url" content="${HAUPTADRESSE}/" />`));
  // Die Ausfallüberwachung sucht „<title>ConfidaraExpress" auf der Startseite.
  assert.ok(INDEX.includes(`<title>${STANDARD_TITEL}</title>`) && STANDARD_TITEL.startsWith("ConfidaraExpress"));
  assert.doesNotMatch(INDEX, /<meta name="robots"/);
  const daten = JSON.parse(INDEX.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
  assert.deepEqual(daten, { "@context": "https://schema.org", "@type": "Organization", name: COMPANY_PROFILE.brand, url: `${HAUPTADRESSE}/`,
    logo: `${HAUPTADRESSE}/app-icon-512-v1.png`, email: COMPANY_PROFILE.email, telephone: `+49${COMPANY_PROFILE.phone.replace(/^0/, "")}` });
  readFileSync(new URL("../../public/app-icon-512-v1.png", import.meta.url));
  for (const datei of ["index.html", "login.html", "register.html"]) {
    assert.ok(lies(datei).includes(`<meta property="og:image" content="${HAUPTADRESSE}/app-icon-512-v1.png" />`), datei);
  }
});

test("7 — Sitemap: genau die Seiten, die in Suchergebnissen erscheinen sollen", () => {
  const adressen = [...lies("public/sitemap.xml").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const soll = ["/", "/login", "/register", ...SEITEN_KOEPFE.filter((k) => k.indexieren).map((k) => k.pfad)].map((p) => HAUPTADRESSE + p);
  assert.deepEqual(adressen.sort(), soll.sort());
  assert.doesNotMatch(lies("public/sitemap.xml").replace(/<!--[\s\S]*?-->/g, ""), /lastmod|priority|changefreq/);
});

test("8 — die Dokumente im Build: eigener Kopf, sonst wortgleich; eine fehlende oder doppelte Stelle bricht ab", () => {
  const dokumente = new Map(seitenDokumente(INDEX));
  assert.equal(dokumente.size, SEITEN_KOEPFE.length);
  for (const k of SEITEN_KOEPFE) {
    const html = dokumente.get(`seiten${k.pfad}.html`);
    assert.ok(html.includes(`<title>${k.titel}</title>`) && html.includes(`<link rel="canonical" href="${HAUPTADRESSE}${k.pfad}" />`));
    assert.equal((html.match(/<title>/g) || []).length, 1);
    assert.equal(html.includes('<meta name="robots" content="noindex" />'), !k.indexieren, k.pfad);
    assert.doesNotMatch(html, /application\/ld\+json/, "die Unternehmensangabe steht nur auf der Startseite");
    assert.equal(html.slice(html.indexOf("<body>")), INDEX.slice(INDEX.indexOf("<body>")), "der Seiteninhalt ist derselbe");
  }
  const kopf = SEITEN_KOEPFE[0];
  assert.throws(() => seitenDokument(INDEX.replace(/<link rel="canonical"[^>]*>/, ""), kopf), /massgeblich 0×/);
  assert.throws(() => seitenDokument(INDEX.replace("</head>", "<title>x</title></head>"), kopf), /titel 2×/);
  assert.throws(() => seitenDokument(INDEX.replace("</head>", '<meta name="robots" content="noindex" /></head>'), kopf), /robots/);
  assert.match(seitenDokument(INDEX, { ...kopf, titel: 'A & "B" <C> $1' }), /<title>A &amp; &quot;B&quot; &lt;C&gt; \$1<\/title>/);
  assert.match(lies("vite.config.js"), /seitenDokumente\(String\(index\.source\)\)/);
});

test("9 — Tab-Titel beim Seitenwechsel: Leseseiten zeigen ihren, alle anderen Titel bleiben unberührt", () => {
  assert.equal(titelNachWechsel("/impressum", STANDARD_TITEL), "Impressum | ConfidaraExpress");
  assert.equal(titelNachWechsel("/Impressum/", STANDARD_TITEL), "Impressum | ConfidaraExpress");
  assert.equal(titelNachWechsel("/login", "Impressum | ConfidaraExpress"), STANDARD_TITEL);
  assert.equal(titelNachWechsel("/agb", "Impressum | ConfidaraExpress"), "Allgemeine Geschäftsbedingungen | ConfidaraExpress");
  assert.equal(titelNachWechsel("/dashboard", "Anmelden | ConfidaraExpress"), "Anmelden | ConfidaraExpress");
  assert.equal(titelNachWechsel("/admin/users", "ConfidaraExpress Admin"), "ConfidaraExpress Admin");
  assert.equal(titelNachWechsel(undefined, "x"), "x");
  assert.match(lies("src/App.jsx"), /<ScrollToTop \/>\s*<SeitenTitel \/>/);
});
