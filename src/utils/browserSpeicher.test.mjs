// Wächter: Was die Anwendung dauerhaft im Browser ablegt, steht in der Datenschutzerklärung. Eine neue Schreibstelle
// macht diesen Test rot; dann gehört zuerst geklärt, ob sie eine Einwilligung und eine neue Textfassung braucht.
//   node --test src/utils/browserSpeicher.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const wurzel = fileURLToPath(new URL("../../", import.meta.url));
const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
const SCHREIBT = /\.setItem\s*\(|caches\.open\s*\(|document\.cookie\s*=|indexedDB\s*\.\s*open|cookieStore/;

// Datei → was sie ablegt. Die Anmeldung selbst (ce_token) hat je Zugang eine Schreibstelle.
const BEKANNT = {
  "public/app-sw.js": "Offline-Seite der App",
  "public/sw.js": "Offline-Seite",
  "src/demo/demoStart.mjs": "Anmeldekennung der Demo (nur Arbeitsspeicher der Demo)",
  "src/pages/AdminAnmeldungPage.jsx": "Anmeldekennung",
  "src/pages/AuthPage.jsx": "Anmeldekennung",
  "src/pages/PartnerAnmeldungPage.jsx": "Anmeldekennung",
  "src/pages/admin/AdminSicherheitPage.jsx": "Anmeldekennung",
  "src/public-calculator/demoHinweis.mjs": "Hinweis auf die Demo bereits gesehen",
  "src/utils/accountManagerView.mjs": "Karte des Ansprechpartners auf- oder zugeklappt",
  "src/utils/pwaInstallPrompt.js": "Hinweis auf die App bereits gesehen",
  "src/utils/referralCapture.mjs": "Empfehlungscode, nur nach Einwilligung",
};

function dateien(ordner) {
  return readdirSync(path.join(wurzel, ordner), { withFileTypes: true }).flatMap((e) => {
    const rel = `${ordner}/${e.name}`;
    if (e.isDirectory()) return dateien(rel);
    return /\.(js|mjs|jsx|html)$/.test(e.name) && !/\.test\./.test(e.name) ? [rel] : [];
  });
}

test("jede Stelle, die im Browser speichert, ist bekannt; keine setzt ein Cookie", () => {
  const seiten = readdirSync(wurzel).filter((n) => n.endsWith(".html"));
  const treffer = [...dateien("src"), ...dateien("public"), ...seiten]
    .filter((d) => SCHREIBT.test(ohneKommentare(readFileSync(path.join(wurzel, d), "utf8"))));
  assert.deepEqual(treffer.sort(), Object.keys(BEKANNT).sort());
  for (const d of treffer) {
    assert.doesNotMatch(ohneKommentare(readFileSync(path.join(wurzel, d), "utf8")), /document\.cookie\s*=|cookieStore/, d);
  }
});

test("der Empfehlungscode hat genau eine Schreibstelle, und sie verlangt den Zeitpunkt der Einwilligung", () => {
  const quelle = ohneKommentare(readFileSync(path.join(wurzel, "src/utils/referralCapture.mjs"), "utf8"));
  assert.equal((quelle.match(/\.setItem\s*\(/g) || []).length, 1);
  assert.match(quelle, /function schreiben\(storage, kind, liste, consentAt\) \{\s*if \(!storage \|\| liste\.length === 0 \|\| !consentAt\) return;/);
});
