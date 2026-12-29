// Farbige Anbieternamen: exakte Zuordnung, neutraler Klartext bei Unbekanntem, lesbare Farben, keine Demo-Module.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { anbieterTon } from "./carrierTon.mjs";

const css = readFileSync(new URL("../styles/anbieter.css", import.meta.url), "utf8");
const TOENE = ["ups", "dhl", "dpd", "gls", "tnt", "fedex", "der-kurier", "trans-o-flex"];
const hell = (hex) => {
  const k = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * k[0] + 0.7152 * k[1] + 0.0722 * k[2];
};
const kontrast = (a, b) => { const [x, y] = [hell(a), hell(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("1 — Kennungen und Namen führen zum selben Ton, nie über Wortteile", () => {
  for (const [wert, ton] of [["ups", "ups"], ["UPS", "ups"], ["dhl", "dhl"], ["DHL Express", "dhl"], ["dhlexpress", "dhl"], ["DPD", "dpd"],
    ["GLS", "gls"], ["TNT", "tnt"], ["FedEx", "fedex"], ["DER KURIER", "der-kurier"], ["der-kurier", "der-kurier"], ["trans-o-flex", "trans-o-flex"]]) {
    assert.equal(anbieterTon(wert), ton, wert);
  }
  for (const wert of ["Versandpartner", "other", "", null, undefined, 5, {}, "constructor", "UPS Standard", "Supsi"]) assert.equal(anbieterTon(wert), null, String(wert));
});

test("2 — jeder Ton ist auf hellem und auf dunklem Untergrund lesbar", () => {
  for (const ton of TOENE) {
    const [hellTon, dunkelTon] = [...css.matchAll(new RegExp(`\\[data-anbieter="${ton}"\\] \\{ --an-tinte: (#[0-9a-f]{6})`, "g"))].map((m) => m[1]);
    for (const grund of ["#ffffff", "#eaf2ff"]) assert.ok(kontrast(hellTon, grund) >= 4.5, `${ton} auf ${grund}: ${kontrast(hellTon, grund).toFixed(2)}`);
    for (const grund of ["#0b1b3d", "#12306b"]) assert.ok(kontrast(dunkelTon, grund) >= 4.5, `${ton} auf ${grund}: ${kontrast(dunkelTon, grund).toFixed(2)}`);
  }
});

test("3 — der Baustein bleibt ohne Logo und ohne Demo-Modul (der öffentliche Rechner nutzt ihn mit)", () => {
  for (const datei of ["./carrierTon.mjs", "../components/ui/AnbieterName.jsx"]) {
    const src = readFileSync(new URL(datei, import.meta.url), "utf8");
    assert.doesNotMatch(src, /from "[^"]*(?:demo|assets|carrierMap)/, datei);
    assert.doesNotMatch(src, /<img|<svg/, datei);
  }
});
