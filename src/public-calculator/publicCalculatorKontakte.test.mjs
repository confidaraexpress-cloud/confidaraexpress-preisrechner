// Öffentlicher Preisrechner — die beiden Ansprechpartner (Betreiberentscheidung 2026-12-30).
//
//   • Zwei gleichwertige Karten: Porträt, Name, E-Mail-Adresse. Keine Telefonnummer, keine Funktion, kein Rang.
//   • Die Porträts werden unverändert ausgeliefert (Prüfsumme und Maße wie in src/assets/kontakte/HERKUNFT.md) und tragen
//     nur Bilddaten: keine Kommentare, keine Aufnahmedaten, keine Pfade.
//   • Lädt ein Porträt nicht, bleiben die Initialen stehen: Sie liegen unter dem Bild, ohne Skript und ohne Handler.
//
// Run: node --test src/public-calculator/publicCalculatorKontakte.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HTML = fs.readFileSync(path.join(WURZEL, "preisrechner", "index.html"), "utf8");
const ORDNER = path.join(WURZEL, "src", "assets", "kontakte");
const KONTAKTE = [
  { name: "Miguel Vance", mail: "m.vance@confidaraexpress.de", bild: "miguel.webp", initialen: "MV" },
  { name: "Patrick Werner", mail: "p.werner@confidaraexpress.de", bild: "patrick.webp", initialen: "PW" },
];

const karten = () => [...HTML.matchAll(/<li class="pc-kontakt">([\s\S]*?)<\/li>/g)].map((m) => m[1]);

test("zwei gleich aufgebaute Karten: Porträt, Name, E-Mail — keine Telefonnummer, keine Funktion", () => {
  const gefunden = karten();
  assert.equal(gefunden.length, 2);
  for (const [i, k] of KONTAKTE.entries()) {
    assert.equal(gefunden[i].replace(/\s+/g, " ").trim(),
      `<span class="pc-kontakt-bild"><span class="pc-kontakt-initialen" aria-hidden="true">${k.initialen}</span>`
      + `<img class="pc-kontakt-foto" src="../src/assets/kontakte/${k.bild}" alt="" width="288" height="288" loading="lazy" decoding="async" /></span> `
      + `<h3 class="pc-kontakt-name">${k.name}</h3> `
      + `<a class="pc-kontakt-mail" href="mailto:${k.mail}"><!-- symbol: email 24 --><span>${k.mail.replace("@", "@<wbr>")}</span></a>`);
  }
  assert.match(HTML, /<h2 class="pc-section-title" id="pc-service-title">Ihre Ansprechpartner<\/h2>/);
});

test("Porträts unverändert: 288 × 288 (72 px bei vierfacher Dichte), Prüfsumme wie im Nachweis, nur Bilddaten", () => {
  const nachweis = fs.readFileSync(path.join(ORDNER, "HERKUNFT.md"), "utf8");
  assert.deepEqual(fs.readdirSync(ORDNER).sort(), ["HERKUNFT.md", "miguel.webp", "patrick.webp"]);
  for (const k of KONTAKTE) {
    const daten = fs.readFileSync(path.join(ORDNER, k.bild));
    const summe = crypto.createHash("sha256").update(daten).digest("hex");
    assert.ok(nachweis.includes(`\`${k.bild}\``) && nachweis.includes(summe), `${k.bild}: Prüfsumme steht nicht im Nachweis`);
    assert.deepEqual(webpMasse(daten), { breite: 288, hoehe: 288 }, k.bild);
    assert.ok(nachweis.includes(`| ${daten.length.toLocaleString("de-DE").replace(".", " ")} |`), `${k.bild}: Größe steht nicht im Nachweis`);
    assert.deepEqual(webpBloecke(daten), ["VP8 "], `${k.bild}: nur der Bilddatenblock`);
    assert.doesNotMatch(daten.toString("latin1"), /Exif|xpacket|adobe|c2pa|GPS|[A-Z]:[\\/]Users|\/home\//i, `${k.bild}: Begleittext`);
  }
  assert.doesNotMatch(nachweis, /[A-Z]:[\\/]|\/Users\/|\/home\/|\.png|\.jpe?g/i, "keine internen Pfade und Quelldateien");
});

test("Initialen liegen unter dem Bild und brauchen kein Skript", () => {
  const css = fs.readFileSync(path.join(WURZEL, "src", "styles", "rechner-seite.css"), "utf8");
  assert.match(css, /\.pc-kontakt-bild \{[^}]*position: relative;/);
  assert.match(css, /\.pc-page \.pc-kontakt-foto \{[^}]*position: absolute;[^}]*inset: 0;/);
  assert.doesNotMatch(css.match(/\.pc-kontakt-initialen \{([^}]*)\}/)[1], /display: none|visibility|opacity: 0/);
  assert.doesNotMatch(HTML, /onerror/i);
});

// Blöcke der Datei: Neben den Bilddaten gäbe es sonst EXIF, XMP oder ICC.
function webpBloecke(b) {
  const arten = [];
  for (let i = 12; i + 8 <= b.length;) {
    const laenge = b.readUInt32LE(i + 4);
    arten.push(b.toString("latin1", i, i + 4));
    i += 8 + laenge + (laenge % 2);
  }
  return arten;
}

// Maße aus dem WebP-Kopf (VP8, VP8L, VP8X).
function webpMasse(b) {
  const art = b.toString("latin1", 12, 16);
  if (art === "VP8X") return { breite: 1 + b.readUIntLE(24, 3), hoehe: 1 + b.readUIntLE(27, 3) };
  if (art === "VP8L") { const v = b.readUInt32LE(21); return { breite: 1 + (v & 0x3fff), hoehe: 1 + ((v >> 14) & 0x3fff) }; }
  return { breite: b.readUInt16LE(26) & 0x3fff, hoehe: b.readUInt16LE(28) & 0x3fff };
}
