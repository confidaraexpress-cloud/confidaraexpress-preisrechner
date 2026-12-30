// Suchwörter stehen nur im Arbeitsspeicher; in der Adresse steht eine zufällige Kennung.
//
// Run: node --test src/utils/suchSpeicher.test.mjs
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { SUCH_PARAMETER, leereSuchworte, merkeSuchwort, ohneSuchtext, suchwort } from "./suchSpeicher.mjs";

const WORT = "zz-synth Beispiel@example.test";
beforeEach(() => leereSuchworte());

test("1 — Kennung: zufällig, ohne Bezug zum Wort, für dasselbe Wort dieselbe", () => {
  const k = merkeSuchwort(`  ${WORT} `);
  assert.match(k, /^[0-9a-f]{16}$/);
  assert.equal(suchwort(k), WORT);
  assert.equal(merkeSuchwort(WORT), k, "die Adresse derselben Suche muss gleich bleiben");
  assert.notEqual(merkeSuchwort("zz-synth"), k);
  // Kein Zähler: nach dem Vergessen bekommt dasselbe Wort eine andere Kennung, die alte zeigt auf nichts.
  leereSuchworte();
  assert.equal(suchwort(k), "");
  assert.notEqual(merkeSuchwort(WORT), k);
});

test("2 — leer und unbekannt: keine Kennung, kein Wort", () => {
  for (const leer of ["", "   ", null, undefined]) assert.equal(merkeSuchwort(leer), "");
  for (const k of ["", null, undefined, "abc", "__proto__", "constructor", "0"]) assert.equal(suchwort(k), "");
});

test("3 — höchstens 200 Wörter; die gerade benutzte Suche bleibt", () => {
  const erste = merkeSuchwort("erste"), zweite = merkeSuchwort("zweite");
  for (let i = 0; i < 199; i++) { merkeSuchwort(`wort ${i}`); suchwort(erste); }
  assert.equal(suchwort(erste), "erste", "die benutzte Suche wurde verdrängt");
  assert.equal(suchwort(zweite), "", "die älteste unbenutzte Suche bleibt liegen");
});

test("4 — Adresse bereinigen: altes ?q= und unbekannte Kennungen weg, Filter und Seite bleiben", () => {
  const k = merkeSuchwort(WORT);
  assert.equal(ohneSuchtext(`?status=open&${SUCH_PARAMETER}=${k}&seite=2`), `?status=open&${SUCH_PARAMETER}=${k}&seite=2`);
  assert.equal(ohneSuchtext("?status=open&q=zz-synth&seite=2"), "?status=open&seite=2");
  assert.equal(ohneSuchtext(`?q=zz-synth&${SUCH_PARAMETER}=${k}`), `?${SUCH_PARAMETER}=${k}`);
  assert.equal(ohneSuchtext(`?${SUCH_PARAMETER}=0011223344556677`), "");
  assert.equal(ohneSuchtext("?q="), "");
  for (const unveraendert of ["", "?status=open", "?kunde=7&dienstleister=ups"]) assert.equal(ohneSuchtext(unveraendert), unveraendert);
  assert.equal(ohneSuchtext(undefined), "");
  const einmal = ohneSuchtext("?q=a&s=b&status=open");
  assert.equal(ohneSuchtext(einmal), einmal, "zweimal bereinigt ergibt dieselbe Adresse");
});

test("5 — Wächter: kein Browserspeicher, keine Suche in einer Adresse der Verwaltung oder des Partnerportals", () => {
  const lies = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
  const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const speicher = ohneKommentare(lies("./suchSpeicher.mjs"));
  assert.doesNotMatch(speicher, /localStorage|sessionStorage|indexedDB|history|document|console/);
  // Kein Admin- oder Partnermodul schreibt oder liest ein Suchwort als Adressparameter.
  const orte = ["../pages/admin", "../components/admin", "../components/partner", "../pages", "../hooks", "."]
    .flatMap((d) => readdirSync(new URL(`${d}/`, import.meta.url)).filter((f) => /\.(jsx?|mjs)$/.test(f) && !/\.test\./.test(f)).map((f) => `${d}/${f}`));
  assert.ok(orte.length > 200, "der Wächter sieht den Quelltext nicht");
  for (const ort of orte.filter((o) => o !== "./suchSpeicher.mjs")) {
    assert.doesNotMatch(ohneKommentare(lies(ort)), /[?&]q=|(?:get|set)\(["'`]q["'`]/, ort);
  }
  // Die Suchen der Verwaltung senden den Begriff im Body.
  const api = ohneKommentare(lies("../api/adminApi.js"));
  assert.doesNotMatch(api, /[?&]q=/);
  for (const m of api.matchAll(/const [A-Z_]+_PARAMS = \[[^\]]*\]/g)) assert.doesNotMatch(m[0], /"q"/, m[0]);
  for (const pfad of ["/admin/search", "/admin/support-requests/search", "/admin/sales-partners/search",
    "/admin/manual-invoices/customers/search", "/admin/manual-invoices/sources/search"]) {
    assert.ok(api.includes(`"${pfad}"`), pfad);
  }
  // Abmelden und Sitzungsende leeren den Speicher.
  assert.equal((ohneKommentare(lies("../context/AuthContext.jsx")).match(/leereSuchworte\(\);/g) || []).length, 2);
});
