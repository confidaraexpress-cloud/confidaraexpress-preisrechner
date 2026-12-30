// Navigationssymbole aus der gemeinsamen 3D-Familie (Betreiberauftrag 2026-12-29): in allen drei Portalen dieselbe
// Zeichnung für dieselbe Sache, dekorativ vor dem Text, mit eigener Bewegung beim Zeigen und beim Tastaturfokus.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as MOTIVE from "../ui/raumsymbole.mjs";
import { ADMIN_TABS } from "../../utils/adminMobilNavigation.mjs";
import { PARTNER_BEREICHE } from "../../utils/salesPartnerView.mjs";

const lies = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const css = lies("../../styles/symbole.css");
const eintraege = (src) => [...src.matchAll(/label: "([^"]+)",\s*icon: "([A-Za-z]+)"/g)].map((m) => ({ name: m[1], icon: m[2] }));
const KUNDE = eintraege(lies("./DashboardSidebar.jsx"));
const ADMIN = eintraege(lies("./AdminSidebar.jsx"));
const PARTNER = PARTNER_BEREICHE.map((b) => ({ name: b.label, icon: b.icon }));
const TABS = ADMIN_TABS.map((t) => ({ name: t.label, icon: t.icon }));

test("1 — jeder Eintrag der ersten Ebene trägt ein vorhandenes Motiv", () => {
  assert.equal(KUNDE.length, 8);
  assert.equal(ADMIN.length, 12);
  assert.equal(PARTNER.length, 5);
  for (const { name, icon } of [...KUNDE, ...ADMIN, ...PARTNER, ...TABS]) assert.equal(typeof MOTIVE[icon]?.flaechen, "function", `${name}: Motiv ${icon} fehlt`);
});

test("2 — ein Motiv steht je Navigation einmal und bedeutet überall dasselbe", () => {
  for (const nav of [KUNDE, ADMIN, PARTNER, TABS]) assert.equal(new Set(nav.map((e) => e.icon)).size, nav.length);
  const BEDEUTUNG = { "Meine Kunden": "Kunden", "Mein Team": "Team" };
  const bedeutungen = new Map();
  for (const { name, icon } of [...KUNDE, ...ADMIN, ...PARTNER, ...TABS]) {
    const sache = BEDEUTUNG[name] ?? name;
    assert.equal(bedeutungen.get(icon) ?? sache, sache, `${icon} steht für „${bedeutungen.get(icon)}“ und „${sache}“`);
    bedeutungen.set(icon, sache);
  }
  const iconVon = (nav, name) => nav.find((e) => e.name === name).icon;
  assert.notEqual(iconVon(KUNDE, "Adressbuch"), iconVon(KUNDE, "Konto"));
  assert.equal(iconVon(PARTNER, "Konto"), iconVon(KUNDE, "Konto"));
});

test("3 — alle Navigationen zeichnen in der Navigationsgröße und nur über NavSymbol", () => {
  for (const datei of ["./DashboardSidebar.jsx", "./AdminSidebar.jsx", "./PartnerLayout.jsx", "./AdminLayout.jsx"]) {
    const src = lies(datei);
    for (const [, groesse] of src.matchAll(/<NavSymbol n=\{[^}]+\} s=\{ICON_SIZE\.(\w+)\}/g)) assert.equal(groesse, "lg", datei);
    assert.match(src, /aria-hidden="true"><NavSymbol /, `${datei}: Symbol nicht dekorativ`);
  }
  assert.match(lies("./NavSymbol.jsx"), /<RaumSymbol m=\{MOTIVE\[n\]\} s=\{s\} className="nav-sym" \/>/);
});

test("4 — jedes Navigationssymbol antwortet auf Fokus und Zeigen, ohne von selbst zu laufen", () => {
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\) \{\s*:is\(a, button, summary, \[data-rs-wirt\]\):focus-visible \.rs-t \{ animation: var\(--rs-b\)/);
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\) and \(prefers-reduced-motion: no-preference\) \{\s*:is\(a, button, summary, \[data-rs-wirt\]\):hover \.rs-t \{ animation: var\(--rs-b\)/);
  for (const { icon } of [...KUNDE, ...ADMIN, ...PARTNER]) {
    const teile = new Set(MOTIVE[icon].flaechen(1).map((f) => f[2] ?? 0));
    const bewegt = teile.has(2) || new RegExp(`\\.rs--${icon}\\)? \\.rs-t1?\\b`).test(css) || new RegExp(`\\.rs--${icon}[,)][^{]*\\.rs-t1 \\{`).test(css);
    assert.ok(bewegt, `${icon}: kein bewegtes Teil`);
  }
  for (const datei of ["./DashboardSidebar.jsx", "./AdminSidebar.jsx", "./PartnerLayout.jsx", "./AdminLayout.jsx", "./NavSymbol.jsx"]) {
    assert.doesNotMatch(lies(datei), /<NavSymbol[^>]*lebt/, `${datei}: Navigationssymbol in Dauerbewegung`);
  }
});
