// 3D-Symbolfamilie: drei ausgearbeitete Größen, echte Tiefe in der Zeichnung, eine Lichtrichtung, keine IDs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as S from "./raumsymbole.mjs";

const css = readFileSync(new URL("../../styles/symbole.css", import.meta.url), "utf8").replace(/\r\n/g, "\n");
const komponente = readFileSync(new URL("./RaumSymbol.jsx", import.meta.url), "utf8");
const MOTIVE = Object.entries(S).filter(([, m]) => m && typeof m === "object" && typeof m.flaechen === "function");

const PFLICHT = ["abholung", "tagesabholung", "paketshop", "express", "paketgruppe", "tarifvergleich", "dokumente",
  "sendungsverfolgung", "rechnung", "sammelrechnung", "adressbuch", "konto", "lager", "wareneingang", "auftraege",
  "rueckruf", "email", "kunden", "team", "provision", "aufgaben", "administration"];

test("1 — alle Kernmotive sind da, jedes trägt seinen eigenen Namen", () => {
  for (const n of PFLICHT) assert.ok(MOTIVE.some(([k]) => k === n), `Motiv ${n} fehlt`);
  for (const [k, m] of MOTIVE) assert.equal(m.name, k);
});

test("2 — räumlich gezeichnet: Vorder- und Schattenseite in jeder Größe, Oberseite spätestens ab der mittleren", () => {
  const SEITEN = { o: /^(p|h|w)?o$/, l: /^(p|h|w)?l$/, r: /^(p|h|w|a)?r$/ };
  for (const [n, m] of MOTIVE) for (const s of [0, 1, 2]) {
    const rollen = m.flaechen(s).map(([r]) => r);
    assert.ok(rollen.some((r) => SEITEN.l.test(r)), `${n}, Stufe ${s}: ohne beleuchtete Seite`);
    assert.ok(rollen.some((r) => SEITEN.r.test(r)), `${n}, Stufe ${s}: ohne Schattenseite`);
    if (s > 0) assert.ok(rollen.some((r) => SEITEN.o.test(r)), `${n}, Stufe ${s}: ohne Oberseite`);
  }
});

test("3 — drei Größen: klein nie aufwendiger als mittel, groß immer mit Bodenschatten und mehr Einzelheiten", () => {
  assert.deepEqual([16, 20, 21, 24, 32, 33, 40, 64].map(S.stufeFuer), [0, 0, 1, 1, 1, 2, 2, 2]);
  for (const [n, m] of MOTIVE) {
    const [k, mi, g] = [0, 1, 2].map((s) => m.flaechen(s));
    assert.ok(k.length <= mi.length && mi.length < g.length, `${n}: ${k.length}/${mi.length}/${g.length} Flächen`);
    assert.ok(g.some(([r]) => r === "s"), `${n}: groß ohne Boden`);
    assert.ok(!k.some(([r]) => r === "s" || r === "g"), `${n}: klein mit Schatten oder Glanz`);
  }
});

test("4 — jede Rolle hat eine Farbe, keine Fläche bringt Farbe, Stil oder ID mit", () => {
  const rollen = new Set(MOTIVE.flatMap(([, m]) => [0, 1, 2].flatMap((s) => m.flaechen(s).map(([r]) => r))));
  for (const r of rollen) assert.match(css, new RegExp(`\\.rs-${r}\\b[^{]*\\{`), `Rolle ${r} ohne Farbe in symbole.css`);
  for (const [n, m] of MOTIVE) for (const px of [18, 24, 48]) {
    const markup = S.symbolMarkup(m, px);
    assert.doesNotMatch(markup, /\sid=|url\(#|style=|fill=|NaN|undefined/, `${n} @${px}`);
    assert.match(markup, /aria-hidden="true" focusable="false"/);
  }
  assert.doesNotMatch(komponente, /dangerouslySetInnerHTML|useId/);
});

test("5 — jede Zeichnung liegt vollständig in ihrem Bildausschnitt", () => {
  for (const [n, m] of MOTIVE) for (const s of [0, 1, 2]) {
    const [x0, y0, b, h] = m.rahmen[s].split(" ").map(Number);
    for (const [rolle, pfad] of m.flaechen(s)) {
      // Endpunkte absoluter M- und L-Befehle; Bögen und relative Teile prüft die Sichtung.
      for (const [, x, y] of pfad.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) {
        assert.ok(+x >= x0 - 0.6 && +x <= x0 + b + 0.6 && +y >= y0 - 0.6 && +y <= y0 + h + 0.6,
          `${n}, Stufe ${s}, ${rolle}: ${x}/${y} außerhalb ${m.rahmen[s]}`);
      }
    }
  }
});

test("6 — Übergabearten, Adressbuch und Konto sind verschiedene Zeichnungen", () => {
  for (const gruppe of [["abholung", "tagesabholung", "paketshop"], ["adressbuch", "konto", "kunden", "team"], ["paket", "paketgruppe", "neueSendung"]]) {
    for (const s of [0, 1, 2]) {
      const bilder = gruppe.map((n) => JSON.stringify(S[n].flaechen(s)));
      assert.equal(new Set(bilder).size, gruppe.length, gruppe.join(", "));
    }
  }
});

test("7 — Bewegung: nur transform und opacity, Schleifen mit langer Ruhe, nie gegen den Wunsch nach Ruhe", () => {
  const keyframes = [...css.matchAll(/@keyframes (rs-[a-z-]+) \{([\s\S]*?)\n\}/g)];
  assert.ok(keyframes.length >= 8);
  for (const [, name, rumpf] of keyframes) {
    for (const [, eigenschaft] of rumpf.matchAll(/([a-z-]+)\s*:/g)) assert.ok(["transform", "opacity"].includes(eigenschaft), `${name}: ${eigenschaft}`);
    if (/schleife|lichtlauf/.test(name)) {
      const ruhe = rumpf.match(/0%, (\d+)%, 100% \{/);
      assert.ok(ruhe && Number(ruhe[1]) <= 30, `${name}: Ruhephase zu kurz`);
    }
  }
  const benutzt = [...css.matchAll(/--rs-[bs]: (rs-[a-z-]+)/g)].map((m) => m[1]);
  for (const b of benutzt) assert.ok(keyframes.some(([, n]) => n === b), `${b} ohne Keyframes`);
  // Jede Animation steht unter der Wunschabfrage; die Ruheregeln greifen für alles mit data-lebt.
  const ausserhalb = css.replace(/@media [^{]*no-preference\) \{[\s\S]*?\n\}/g, "");
  assert.doesNotMatch(ausserhalb, /animation:(?!\s*none)/);
  assert.match(css, /:root\[data-bewegung="aus"\] \[data-lebt\] \* \{ animation: none !important; \}/);
  assert.match(css, /\[data-lebt\]\[data-ruht\] \* \{ animation-play-state: paused !important; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\) \{\s*\[data-lebt\],\s*\[data-lebt\] \* \{ animation: none !important; \}/);
});
