// Governance für Paket A, Phase 1 — Foundation-Tokens und Legacy-Aliase.
//
// Phase 1 legt die semantische Tokenbasis (--ce-color-*, --ce-text-*, --ce-space-*,
// --ce-radius-*, --ce-elevation-*, --ce-z-*, --ce-motion-*, --ce-bp-*, --ce-size-*)
// und hängt die historischen Tokennamen darauf um. Sie migriert bewusst noch keine
// Komponente. Dieser Test hält genau das fest:
//
//   • Die Foundation ist vollständig und trägt die Werte der freigegebenen
//     Spezifikation — inklusive der vier Werte, an denen die ganze Farbwelt hängt.
//     Das sind #5367e8 (Marke), #111a33 (Primärtext), #434f6b (gedämpfter Text,
//     seit der Betreiberentscheidung 2026-11-13 in der Navy-Familie, seit
//     Premium-Typografie 2.0 eine Stufe dunkler)
//     und #8891a3 (Kante bedienbarer Elemente) — die ConfidaraExpress-Farbwelt;
//     die zwischenzeitliche Petrol-Fassung des Redesigns 2026-10 ist
//     zurückgenommen (Betreiberentscheidung).
//   • Die Legacy-Namen zeigen auf die vorgesehenen Foundation-Tokens, damit ein
//     Wertwechsel künftig an EINER Stelle passiert.
//   • Die beiden bisher undefinierten Tokens sind definiert.
//   • Kein Token ist zweimal mit widersprüchlichem Wert deklariert.
//
// Bewusst NICHT geprüft: dass jeder neue Token bereits referenziert wird. Die
// Foundation ist der Vertrag für Phase 2 (Primitives); ungenutzte Tokens sind hier
// der Normalfall, kein Fehler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pruefeImE2eLauf } from "../../scripts/governance.mjs";
import { readFileSync, readdirSync, statSync } from "node:fs";

const roh = readFileSync(new URL("./variables.css", import.meta.url), "utf8");

// Alle Bereichs-Stylesheets (ohne variables.css) und alle produktiven Quellen —
// Grundlage für die Prüfung „kein Alias ohne Aufrufer". Tests zählen bewusst
// NICHT als Aufrufer: eine Variable, die nur ihr eigener Test am Leben hält,
// ist tot.
const BEREICHS_CSS = readdirSync(new URL("./", import.meta.url))
  .filter((f) => f.endsWith(".css") && f !== "variables.css")
  .map((f) => readFileSync(new URL(`./${f}`, import.meta.url), "utf8"))
  .join("\n");
function quellen(verzeichnis, gesammelt = []) {
  for (const eintrag of readdirSync(verzeichnis)) {
    const pfad = new URL(`${eintrag}`, verzeichnis);
    if (statSync(pfad).isDirectory()) { quellen(new URL(`${eintrag}/`, verzeichnis), gesammelt); continue; }
    if (!/\.(jsx|js|mjs)$/.test(eintrag) || eintrag.includes(".test.")) continue;
    gesammelt.push(readFileSync(pfad, "utf8"));
  }
  return gesammelt;
}
const QUELL_JS = [
  ...quellen(new URL("../", import.meta.url)),
  readFileSync(new URL("../../index.html", import.meta.url), "utf8"),
].join("\n");
// Kommentare enthalten Tokennamen zu Dokumentationszwecken — vor dem Parsen weg.
const css = roh.replace(/\/\*[\s\S]*?\*\//g, "");

// Gesamtauftrag D (2026-10-24): die Rahmenstufen sind bewusste Neudefinitionen in @media-Blöcken — sie zählen
// nicht als Widerspruch (Test 1) und stehen ausdrücklich in Test 1b. Jede andere Neudefinition bleibt verboten.
const STUFEN_RE = /@media \(min-width: (\d+)px\) \{\s*:root \{([^}]*)\}\s*\}/g;
const stufen = [...css.matchAll(STUFEN_RE)].map(([, ab, rumpf]) => [Number(ab),
  Object.fromEntries([...rumpf.matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, n, w]) => [n, w.trim()]))]);
// Premium-Redesign Etappe 1 (Betreiberentscheidung 2026-10-27): Der Bereichs-Scope Kunde/Auth ist die zweite
// bewusste Neudefinition. Er besteht aus genau EINEM Block am Dateiende, hat den eigenen Prüffall 1c, und seine
// Komponentenregeln stehen in premium-redesign.css (premiumRedesign.test.mjs). Admin und Partner lesen ihn nie.
const BEREICH_RE = /:root\[data-ce-bereich="kunde"\],\s*:root\[data-ce-bereich="auth"\],\s*:root\[data-ce-bereich="preisrechner"\]\s*\{([^}]*)\}/g;
const bereichsBloecke = [...css.matchAll(BEREICH_RE)];
const cssOhneStufen = css.replace(STUFEN_RE, "").replace(BEREICH_RE, "");

// Alle Deklarationen einsammeln (Werte dürfen mehrzeilig sein, etwa Verläufe).
const deklarationen = [...cssOhneStufen.matchAll(/--([\w-]+):\s*([^;]+);/g)]
  .map(([, name, wert]) => [name, wert.replace(/\s+/g, " ").trim()]);

const werte = new Map();
const doppelt = [];
for (const [name, wert] of deklarationen) {
  if (werte.has(name) && werte.get(name) !== wert) doppelt.push(`--${name}`);
  else werte.set(name, wert);
}

// Wert eines Tokens, ein var()-Verweis wird aufgelöst.
function wert(name, tiefe = 0) {
  const v = werte.get(name);
  if (v === undefined) return undefined;
  const verweis = v.match(/^var\(--([\w-]+)\)$/);
  return verweis && tiefe < 5 ? wert(verweis[1], tiefe + 1) : v;
}
// Rohwert ohne Auflösung — für die Alias-Prüfung.
const roheZuweisung = (name) => werte.get(name);

test("1 — kein Token doppelt mit widersprüchlichem Wert", () => {
  assert.deepEqual(doppelt, [], `mehrfach mit unterschiedlichem Wert deklariert: ${doppelt.join(", ")}`);
});

test("1b — Rahmenstufen (Gesamtauftrag D): Kunden 1200 / 1440 / 1680, Admin 1440 / 1680 / 1920, Buchung 800 + 32 + 368", () => {
  assert.equal(werte.get("ce-size-content"), "1200px");
  assert.equal(werte.get("ce-size-content-admin"), "1440px");
  assert.deepEqual(stufen, [
    [1680, { "ce-size-content": "1440px", "ce-size-content-admin": "1680px" }],
    [2240, { "ce-size-content": "1680px", "ce-size-content-admin": "1920px" }],
  ]);
  // Die zweispaltige Buchung füllt genau den Grundrahmen — Titel, Schritte und Spalten auf einer Kante.
  const px = (n) => Number(String(werte.get(n)).replace("px", ""));
  assert.equal(px("ce-size-booking") + px("ce-space-7") + px("ce-size-booking-side"), px("ce-size-content"));
  // Keine weitere Stufe in der Tokendatei — Stufen wachsen nur hier und nur bewusst.
  assert.equal((css.match(/@media/g) || []).length, stufen.length);
});

test("1c — Bereichs-Scope (Premium-Redesign Etappe 1): ein Block, nur Kunde, Auth und Preisrechner, nur vorhandene oder eigene Tokens", () => {
  assert.equal(bereichsBloecke.length, 1, "genau ein Bereichsblock :root[data-ce-bereich=kunde|auth|preisrechner]");
  const namen = [...bereichsBloecke[0][1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, n]) => n);
  // Er überschreibt nur Tokens, die es außerhalb schon gibt, oder führt eigene --ce-pr-* ein.
  const fremd = namen.filter((n) => !n.startsWith("ce-pr-") && !werte.has(n));
  assert.deepEqual(fremd, [], `Bereichsblock überschreibt unbekannte Tokens: ${fremd.join(", ")}`);
  // Rahmen, Abstände und die Admin-Familie bleiben unberührt; das Layout ändert sich nicht über Tokens.
  const tabu = namen.filter((n) => /^(ce-size-|ce-space-|ce-page-gutter|adm-)/.test(n));
  assert.deepEqual(tabu, [], `Bereichsblock darf diese Familien nicht berühren: ${tabu.join(", ")}`);
  // Ohne Attribut gilt nichts davon: der Block hängt nie an :root allein.
  assert.doesNotMatch(bereichsBloecke[0][0], /:root\s*\{/);
});

test("2 — die Farb-Foundation ist vollständig", () => {
  const pflicht = [
    "ce-color-brand", "ce-color-brand-hover", "ce-color-brand-active", "ce-color-brand-ink",
    "ce-color-brand-soft", "ce-color-brand-border", "ce-color-brand-violet",
    "ce-color-text-primary", "ce-color-text-secondary", "ce-color-text-muted",
    "ce-color-text-placeholder", "ce-color-text-disabled", "ce-color-text-inverse",
    "ce-color-text-inverse-soft",
    "ce-color-bg-canvas-top", "ce-color-bg-canvas-mid", "ce-color-bg-canvas-bottom",
    "ce-color-bg-light-brand", "ce-color-bg-light-violet", "ce-color-bg-atmosphere",
    "ce-color-surface", "ce-color-surface-subtle", "ce-color-surface-muted",
    "ce-color-surface-raised", "ce-color-surface-inverse", "ce-color-surface-inverse-edge",
    "ce-color-border-subtle", "ce-color-border-default", "ce-color-border-strong",
    "ce-color-border-interactive", "ce-color-border-interactive-hover", "ce-color-border-focus",
    "ce-color-overlay", "ce-color-overlay-drawer", "ce-color-focus-ring",
    "ce-color-danger-solid", "ce-color-success-solid",
  ];
  const fehlend = pflicht.filter((t) => wert(t) === undefined);
  assert.deepEqual(fehlend, [], `fehlende Farbtokens: ${fehlend.join(", ")}`);
});

test("3 — die vier tragenden Farbwerte stimmen exakt (ConfidaraExpress-Farbwelt)", () => {
  // Redesign 2026-10: die Farben sind die ursprünglichen ConfidaraExpress-Werte
  // (Stand vor dem Redesign); die zwischenzeitliche Petrol-Farbwelt ist
  // zurückgenommen (Betreiberentscheidung).
  assert.equal(wert("ce-color-brand"), "#5367e8", "Markenakzent");
  assert.equal(wert("ce-color-text-primary"), "#111a33", "Navy / Primärtext");
  // Betreiberentscheidung 2026-11-13: Neben- und gedämpfter Text in der Navy-Familie — deutlich dunkler und
  // kontrastreicher (vorher #5f6d80 und #667284). Premium-Typografie 2.0 (Betreiberauftrag 2026-11-13): gedämpfter
  // Text eine Stufe dunkler (vorher #4a5672), damit er auf jeder hellen Fläche über 7:1 liegt.
  assert.equal(wert("ce-color-text-muted"), "#434f6b", "gedämpfter Text");
  assert.equal(wert("ce-color-border-interactive"), "#8891a3", "Kante bedienbarer Elemente");
  // Die abgeleiteten Markenzustände hängen an denselben Entscheidungen.
  assert.equal(wert("ce-color-brand-hover"), "#4658d9");
  assert.equal(wert("ce-color-brand-active"), "#3b4cc4");
  assert.equal(wert("ce-color-brand-ink"), "#3d4fcf");
  assert.equal(wert("ce-color-brand-soft"), "#eef0fd");
  assert.equal(wert("ce-color-brand-soft-hover"), "#e3e7fb");
  assert.equal(wert("ce-color-text-secondary"), "#3a4662");
  assert.equal(wert("ce-color-border-focus"), "#5367e8", "Fokus");
  // Violett bleibt zweiter Markenton (Auszeichnungen), nie Aktionsfarbe.
  assert.equal(wert("ce-color-brand-violet"), "#7a5ce6", "zweiter Markenton");
});

test("4 — der Grund ist eine kühle, helle Rampe aus den Flächentönen der Farbwelt", () => {
  // Veredelung 2026-10: statt des warmen Ivory ein kühler Verlauf aus
  // vorhandenen Flächentönen — Surface Subtle → Surface Muted → der bisherige
  // Endton (Ladebildschirm, App-Start). Keine neuen Farbwerte.
  assert.equal(wert("ce-color-bg-canvas-top"), "#f8f9fc");
  assert.equal(wert("ce-color-bg-canvas-top"), wert("ce-color-surface-subtle"), "Kopf = Surface Subtle");
  assert.equal(wert("ce-color-bg-canvas-mid"), "#f2f4f8");
  assert.equal(wert("ce-color-bg-canvas-mid"), wert("ce-color-surface-muted"), "Mitte = Surface Muted");
  assert.equal(wert("ce-color-bg-canvas-bottom"), "#eff0f2");
  assert.equal(wert("ce-color-surface"), "#ffffff");
  // Die Chrome-Tokens der App-Shell speisen sich aus derselben Quelle.
  for (const [chrome, quelle] of [
    ["ce-app-bg", "ce-color-bg-atmosphere"],
    ["ce-app-bg-mid", "ce-color-bg-canvas-mid"],
    ["ce-app-bg-bottom", "ce-color-bg-canvas-bottom"],
  ]) {
    assert.equal(roheZuweisung(chrome), `var(--${quelle})`, `--${chrome} muss auf --${quelle} zeigen`);
  }
});

test("5 — alle zehn Statusgruppen sind vollständig (Fläche, Text, Kante)", () => {
  const gruppen = [
    "neutral", "info", "progress", "success", "warning",
    "overdue", "error", "blocked", "cancelled", "archived",
  ];
  const fehlend = [];
  for (const g of gruppen) {
    for (const teil of ["surface", "fg", "border"]) {
      const name = `ce-color-status-${g}-${teil}`;
      if (wert(name) === undefined) fehlend.push(`--${name}`);
    }
  }
  assert.deepEqual(fehlend, [], `unvollständige Statusgruppen: ${fehlend.join(", ")}`);
});

test("6 — Typografie-, Abstands-, Radius-, Tiefen-, Ebenen-, Bewegungs- und Maßfamilien sind vollständig", () => {
  const fehlend = [];
  const pruefe = (namen) => namen.forEach((n) => { if (wert(n) === undefined) fehlend.push(`--${n}`); });

  pruefe(["ce-font-display", "ce-font-sans", "ce-font-numeric"]);

  const stufen = [
    "display-xl", "display-l", "title-page", "title-section", "title-card",
    "body-l", "body", "body-s", "label", "micro", "numeric-display",
  ];
  for (const s of stufen) {
    pruefe([
      `ce-text-${s}-size`, `ce-text-${s}-size-mobile`,
      `ce-text-${s}-weight`, `ce-text-${s}-line`, `ce-text-${s}-tracking`,
    ]);
  }
  pruefe(Array.from({ length: 13 }, (_, i) => `ce-space-${i}`));
  pruefe(["ce-radius-0", "ce-radius-xs", "ce-radius-sm", "ce-radius-md", "ce-radius-lg", "ce-radius-xl", "ce-radius-full"]);
  pruefe([
    "ce-elevation-0", "ce-elevation-1", "ce-elevation-2", "ce-elevation-3",
    "ce-elevation-material-raised", "ce-elevation-material-signature", "ce-elevation-focus-ring",
  ]);
  pruefe([
    "ce-z-base", "ce-z-raised", "ce-z-sticky", "ce-z-dropdown", "ce-z-topbar",
    "ce-z-drawer", "ce-z-overlay", "ce-z-dialog", "ce-z-toast", "ce-z-emergency",
  ]);
  pruefe([
    "ce-motion-instant", "ce-motion-fast", "ce-motion-standard", "ce-motion-slow",
    "ce-motion-ease-standard", "ce-motion-ease-entrance",
  ]);
  pruefe(["ce-bp-sm", "ce-bp-md", "ce-bp-shell", "ce-bp-lg", "ce-bp-xl", "ce-bp-2xl"]);
  pruefe([
    "ce-size-content", "ce-size-content-wide", "ce-size-content-admin",
    "ce-size-form", "ce-size-prose", "ce-size-sidebar", "ce-size-sidebar-admin",
    "ce-size-dialog-sm", "ce-size-dialog-md", "ce-size-dialog-lg", "ce-size-dialog-xl",
  ]);

  assert.deepEqual(fehlend, [], `fehlende Foundation-Tokens: ${fehlend.join(", ")}`);
});

test("7 — Skalenwerte entsprechen der Spezifikation", () => {
  assert.equal(wert("ce-space-0"), "0");
  for (const [i, px] of [[1, 4], [2, 8], [3, 12], [4, 16], [5, 20], [6, 24], [7, 32], [8, 40], [9, 48], [10, 64], [11, 80], [12, 96]]) {
    assert.equal(wert(`ce-space-${i}`), `${px}px`, `--ce-space-${i}`);
  }
  // Zwei Radienstufen (Redesign 2026-10): 8 px Controls/Badges, 12 px
  // Karten/Tabellen/Dialoge/Drawer — die vier Rollennamen bleiben bestehen.
  // Dazu 4 px allein für das quadratische Auswahlfeld der Mehrfachauswahl
  // (Feinschliff 2026-10): bei 16 px Kantenlänge wären 8 px fast ein Kreis.
  assert.equal(wert("ce-radius-xs"), "4px");
  assert.equal(wert("ce-radius-sm"), "8px");
  assert.equal(wert("ce-radius-md"), "8px");
  assert.equal(wert("ce-radius-lg"), "12px");
  assert.equal(wert("ce-radius-xl"), "12px");
  assert.equal(wert("ce-radius-full"), "9999px");
  assert.equal(wert("ce-size-content"), "1200px");
  assert.equal(wert("ce-size-form"), "760px");
  assert.equal(wert("ce-size-sidebar"), "248px");
  assert.equal(wert("ce-bp-shell"), "860px");
  // Keine Halbpixel in der Typografieskala.
  for (const [name, v] of werte) {
    if (/^ce-text-.*-size(-mobile)?$/.test(name)) {
      assert.match(v, /^\d+px$/, `--${name} ist keine ganze Pixelzahl: ${v}`);
      assert.ok(parseInt(v, 10) >= 11, `--${name} unterschreitet die Untergrenze von 11px: ${v}`);
    }
  }
});

test("8 — die bisher undefinierten Tokens sind definiert", () => {
  // --border-strong wurde bis Phase 1 nur über Inline-Fallbacks benutzt und
  // lief faktisch ins Leere; es ist weiterhin produktiv im Einsatz.
  assert.equal(roheZuweisung("border-strong"), "var(--ce-color-border-strong)");
  assert.equal(wert("border-strong"), "#c3cad6");
  // --shadow-card-lg war der zweite dieser Fälle (notifications.css). Mit der
  // Migration von notifications.css auf --ce-elevation-* im Abschlusspaket hat
  // es seinen letzten Aufrufer verloren und ist entfernt — die Zusicherung
  // wandert damit von „ist definiert" auf „ist nachweislich abgelöst".
  assert.equal(werte.has("shadow-card-lg"), false,
    "--shadow-card-lg ist ohne Aufrufer und darf nicht wieder definiert werden");
  assert.equal(/--shadow-card-lg/.test(BEREICHS_CSS), false,
    "ein Stylesheet liest --shadow-card-lg wieder");
});

test("9 — Legacy-Tokens zeigen auf die vorgesehenen Foundation-Tokens", () => {
  // Die Tabelle listet die Aliase, die es noch GIBT. Sechs Einträge sind im
  // Abschlusspaket entfallen, weil ihr letzter produktiver Aufrufer verschwand:
  // --accent, --radius-xl, --accent-blue-strong, --accent-blue-soft,
  // --accent-blue-border und --shadow-card-hover (dessen einziger Nutzer die
  // abgelöste Regel .kpi-card:hover war). Die Prüfung am Ende dieses Tests hält
  // fest, dass sich kein neuer toter Alias ansammelt.
  //
  // Redesign 2026-10: neun weitere Aliase haben mit der Umstellung der
  // Bereiche ihren letzten Aufrufer verloren und sind entfallen — --blue3,
  // --gray600, --success-bg, --warn-bg, --danger-bg, --legal-text,
  // --text-tertiary, --accent-blue und --shadow-card (Karten sind flach).
  const abbildung = {
    navy: "ce-color-text-primary",
    blue: "ce-color-brand-active",
    blue2: "ce-color-brand",
    "blue-light": "ce-color-brand-soft",
    white: "ce-color-surface",
    success: "ce-color-success-solid",
    warn: "ce-color-status-warning-fg",
    danger: "ce-color-danger-solid",
    border: "ce-color-border-default",
    border2: "ce-color-border-strong",
    "radius-lg": "ce-radius-lg",
    "radius-full": "ce-radius-full",
    "sidebar-width": "ce-size-sidebar",
    surface: "ce-color-surface",
    "surface-subtle": "ce-color-surface-subtle",
    "surface-muted": "ce-color-surface-muted",
    "border-subtle": "ce-color-border-subtle",
    "text-primary": "ce-color-text-primary",
    "text-secondary": "ce-color-text-secondary",
    "shadow-overlay": "ce-elevation-3",
    "ce-kpi-navy": "ce-color-text-primary",
    "ce-kpi-active": "ce-color-brand",
  };
  const abweichungen = [];
  for (const [alt, neu] of Object.entries(abbildung)) {
    const ist = roheZuweisung(alt);
    if (ist !== `var(--${neu})`) abweichungen.push(`--${alt}: ${ist} (erwartet var(--${neu}))`);
  }
  assert.deepEqual(abweichungen, [], `falsch abgebildete Legacy-Tokens:\n  ${abweichungen.join("\n  ")}`);

  // Stärker als zuvor: KEIN Legacy-Alias darf ohne produktiven Aufrufer
  // weiterleben. Die fünf Aliase --accent, --radius-xl, --accent-blue-strong,
  // --accent-blue-soft und --accent-blue-border standen nur noch in dieser
  // Tabelle; sie sind im Abschlusspaket entfernt worden. Diese Prüfung
  // verhindert, dass sich erneut toter Bestand ansammelt.
  const ohneAufrufer = [];
  for (const [name] of werte) {
    if (name.startsWith("ce-")) continue;              // Foundation: Vertrag, darf ungenutzt sein
    const muster = new RegExp("--" + name.replace(/[-]/g, "\\-") + "(?![\\w-])");
    if (!muster.test(BEREICHS_CSS) && !muster.test(QUELL_JS)) ohneAufrufer.push(`--${name}`);
  }
  assert.deepEqual(ohneAufrufer, [],
    `Legacy-Aliase ohne produktiven Aufrufer:\n  ${ohneAufrufer.join("\n  ")}`);
});

test("10 — es gibt genau EINE Radienfamilie im Produkt", () => {
  // Diese Zusicherung war in Phase 1 die Gegenrichtung: --radius-sm (6px) und
  // --radius (10px) DURFTEN damals ausdrücklich neben der Skala stehen, weil
  // ihre Umhängung eine sichtbare Formänderung bedeutet hätte. Mit dem
  // Abschlusspaket ist die Umhängung vollzogen — die Zusicherung dreht sich
  // deshalb um und ist damit strenger als vorher: sie verbietet, was sie
  // vorher erlaubte.
  assert.equal(roheZuweisung("radius-sm"), "var(--ce-radius-sm)");
  assert.equal(wert("radius-sm"), "8px");
  assert.equal(roheZuweisung("radius"), "var(--ce-radius-md)");
  assert.equal(wert("radius"), "8px");

  // Und projektweit liegt jeder Radius auf der Skala. Ausgenommen bleibt der
  // Auth-Bereich mit seiner eigenen, dokumentierten Glaswelt.
  const SKALA = new Set(["0", "50%", "inherit", "999px", "9999px",
    ...["0", "xs", "sm", "md", "lg", "xl", "full"].map((n) => `var(--ce-radius-${n})`),
    ...["", "-sm", "-lg", "-full"].map((n) => `var(--radius${n})`)]);
  // Zwei dokumentierte Ausnahmen, jede mit eigener Governance:
  //   auth.css              — die Glaswelt des Auth-Bereichs (eigenes Paket)
  //   dashboard-premium.css — Shell-Chrome (appShellChrome.test.mjs)
  // overview.css ist seit dem Redesign 2026-10 keine Ausnahme mehr — die
  // Übersicht nutzt ausschließlich die Radienskala.
  // premium-redesign.css — Bereichsebene des Premium-Redesigns (premiumRedesign.test.mjs): eigene Radien
  //                          --ce-pr-radius-* nur unter dem Bereichsattribut.
  // premium-editorial.css — Editorial-Ebene (2026-10-28, premiumRedesign.test.mjs 12): dieselben Bereichsradien,
  //                          nur unter dem Attribut des Kundenbereichs.
  const EIGENMATERIAL = ["auth.css", "dashboard-premium.css", "premium-redesign.css", "premium-editorial.css"];
  const fremd = [];
  for (const f of readdirSync(new URL("./", import.meta.url))) {
    if (!f.endsWith(".css") || f === "variables.css" || EIGENMATERIAL.includes(f)) continue;
    const css = readFileSync(new URL(`./${f}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/border-radius:\s*([^;}]+)/g)) {
      const v = m[1].trim();
      if (SKALA.has(v) || v.startsWith("var(--auth")) continue;
      // Premium-Redesign Konzept A: der Preisrechner trägt den Bereichsblock (data-ce-bereich="preisrechner")
      // und damit die Radien der Bereichsebene. Die Seite liegt seit 2026-12-30 in zwei Dateien.
      if ((f === "public-calculator.css" || f === "rechner-seite.css") && /^var\(--ce-pr-radius-[\w-]+\)$/.test(v)) continue;
      // Die Paketbühne (Konzept B) gehört zur Bereichsebene: jede ihrer Regeln hängt am Bereichsattribut
      // (premiumRedesign.test.mjs, 9) — sie trägt deshalb dieselben Radien.
      if (f === "paketbuehne.css" && /^var\(--ce-pr-radius-[\w-]+\)$/.test(v)) continue;
      // Confidara Obsidian (Betreiberauftrag 2026-11-15): Auch die Gestaltungsebene des Kundenbereichs hängt mit jeder
      // Regel am Bereichsattribut (kundeObsidian.test.mjs) und trägt deshalb die Bereichsradien — keine freien Werte.
      if ((f === "kunde-obsidian.css" || f === "kunde-arbeit.css") && /^var\(--ce-pr-radius-[\w-]+\)$/.test(v)) continue;
      // Der Griff einer Bildlaufleiste ist Browser-Chrome, keine Fläche des
      // Designsystems: er ist 4 px breit, ein 8-px-Radius wäre größer als das
      // Element. Das ist die EINZIGE zugelassene Ausnahme.
      const regel = css.slice(css.lastIndexOf("}", m.index) + 1, m.index);
      if (/::-webkit-scrollbar-thumb/.test(regel)) continue;
      // Auth-Regeln liegen auch außerhalb von auth.css (responsive.css) —
      // die Ausnahme gilt dem Scope, nicht der Datei.
      if (/\.auth-/.test(regel)) continue;
      fremd.push(`${f}: ${v}`);
    }
  }
  assert.deepEqual(fremd, [], `Radien außerhalb der Skala:\n  ${fremd.join("\n  ")}`);

  // Dieselbe Regel gilt für die Tiefe: --shadow-sm, --shadow und --shadow-lg
  // trugen eigene, nicht auf der Skala liegende Werte. Alle drei haben im
  // Abschlusspaket ihren letzten Aufrufer verloren (--shadow-lg zuletzt: das
  // Filter-Dropdown des Angebotsvergleichs liegt jetzt auf --shadow-overlay).
  // Damit ist die Zusicherung strenger als vorher — sie fordert nicht mehr
  // einen bestimmten Altwert, sondern die Abwesenheit des Tokens.
  for (const tot of ["shadow-sm", "shadow", "shadow-lg", "shadow-blue"]) {
    assert.equal(werte.has(tot), false, `--${tot} ist ohne Aufrufer und muss entfallen`);
  }
});

test("11 — die Foundation ist die einzige Quelle: keine zweite Definition außerhalb variables.css", () => {
  // Bereichsstylesheets dürfen Foundation-Tokens lesen, aber nicht neu belegen.
  const dateien = [
    "dashboard-premium.css", "dashboard.css", "overview.css", "admin.css",
    "auth.css", "calculator.css", "offers.css", "notifications.css",
    "addressbook.css", "drafts.css", "support.css", "cancellation.css", "email-change.css",
  ];
  const treffer = [];
  for (const datei of dateien) {
    const inhalt = readFileSync(new URL(`./${datei}`, import.meta.url), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of inhalt.matchAll(/--(ce-(?:color|font|text|space|radius|elevation|z|motion|bp|size)-[\w-]+):\s*[^;]+;/g)) {
      treffer.push(`${datei}: --${m[1]}`);
    }
  }
  assert.deepEqual(treffer, [], `Foundation-Tokens dürfen nur in variables.css definiert werden: ${treffer.join(", ")}`);
});

test("12 — die DM-Sans-Gewichtsfrage (O1) ist durch einen echten Messtest abgesichert", () => {
  const pfad = new URL("../../tests/e2e/fontWeightAxis.test.mjs", import.meta.url);
  const inhalt = readFileSync(pfad, "utf8");
  assert.match(inhalt, /font-synthesis:none|font-synthesis: none/,
    "ohne abgeschaltete Kunstfettung wäre die Gewichtsmessung nicht aussagekräftig");
  assert.match(inhalt, /fvar/, "die binäre Achsenprüfung fehlt");
  assert.ok(pruefeImE2eLauf("tests/e2e/fontWeightAxis.test.mjs"),
    "der Gewichtstest muss im e2e-Lauf mitlaufen");
});
