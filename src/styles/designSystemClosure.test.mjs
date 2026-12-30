// Abschluss-Governance des Designsystems (Pakete A–E).
//
// Diese Datei prüft nicht ein einzelnes Paket, sondern den Endzustand: dass es
// systemweit GENAU EIN Designsystem gibt und dass sich kein toter Bestand mehr
// ansammeln kann. Sie ist bewusst die einzige Stelle, an der die
// bereichsübergreifenden Verbote zentral stehen — die Paket-Tests bleiben für
// ihre jeweiligen Bereichsausnahmen zuständig.
//
// Zwei dokumentierte Ausnahmen, jede mit eigener Begründung und eigener
// Governance:
//   • auth.css                — Glaswelt des Auth-Bereichs (eigenes Paket,
//                               vom Redesign 2026-10 ausdrücklich unberührt)
//   • dashboard-premium.css   — Sidebar-Chrome (appShellChrome.test.mjs)
// overview.css ist seit dem Redesign 2026-10 KEINE Ausnahme mehr: die
// Übersicht trägt kein Eigenmaterial (KPI-Karten mit Verlauf/Schatten) mehr
// und unterliegt damit denselben Verboten wie jede Bereichsdatei.
//
// Run: node --test src/styles/designSystemClosure.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";

const STYLES = new URL("./", import.meta.url);
const SRC = new URL("../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8");
const ohneKommentare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const ALLE_CSS = readdirSync(STYLES).filter((f) => f.endsWith(".css")).sort();
const css = Object.fromEntries(ALLE_CSS.map((f) => [f, ohneKommentare(read(`./${f}`))]));
const variables = css["variables.css"];

/** Alle produktiven Quelldateien (ohne Tests). */
function quellen(verzeichnis = SRC, gesammelt = []) {
  for (const eintrag of readdirSync(verzeichnis)) {
    const pfad = new URL(eintrag, verzeichnis);
    if (statSync(pfad).isDirectory()) { quellen(new URL(`${eintrag}/`, verzeichnis), gesammelt); continue; }
    if (!/\.(jsx|js|mjs)$/.test(eintrag) || eintrag.includes(".test.")) continue;
    gesammelt.push([eintrag, readFileSync(pfad, "utf8")]);
  }
  return gesammelt;
}
const QUELLEN = quellen();
const QUELLTEXT = QUELLEN.map(([, t]) => t).join("\n");

// Bereichsdateien, die ihr eigenes, geprüftes Material tragen.
const EIGENMATERIAL = ["auth.css", "dashboard-premium.css"];
const MIGRIERT = ALLE_CSS.filter((f) => f !== "variables.css" && f !== "fonts.css" && !EIGENMATERIAL.includes(f));

/* ══════════ 1 — eine Markenfarbe, eine Textfarbrolle ═════════════════════ */

test("1 — es gibt genau eine Markenfarbe und ein Legacy-Blau zeigt darauf", () => {
  // Indigo #5367e8 ist die EINE Markenfarbe (ConfidaraExpress-Farbwelt).
  assert.match(variables, /--ce-color-brand:\s*#5367e8;/);
  // Jeder verbliebene Blaualias löst auf die Marke auf (--blue3 und
  // --accent-blue sind mit ihrem letzten Aufrufer entfallen, Redesign 2026-10).
  for (const [alias, ziel] of [["blue", "ce-color-brand-active"], ["blue2", "ce-color-brand"],
                               ["blue-light", "ce-color-brand-soft"]]) {
    assert.match(variables, new RegExp(`--${alias}:\\s*var\\(--${ziel}\\);`), `--${alias} zeigt nicht auf --${ziel}`);
  }
  // Und in den migrierten Blättern taucht kein rohes Legacy-Blau mehr auf.
  const LEGACY_BLAU = /#1d4ed8|#2563eb|#1e40af|rgba\(\s*29\s*,\s*78\s*,\s*216/i;
  const treffer = MIGRIERT.filter((f) => LEGACY_BLAU.test(css[f])).map((f) => f);
  assert.deepEqual(treffer, [], `Legacy-Blau als Literal: ${treffer.join(", ")}`);
});

/* ══════════ 2 — kein toter Tokenbestand ═════════════════════════════════ */

test("2 — jeder Legacy-Alias hat einen produktiven Aufrufer", () => {
  const namen = [...variables.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1])
    .filter((n) => !n.startsWith("--ce-"));
  const bereichsCss = MIGRIERT.concat(EIGENMATERIAL).map((f) => css[f]).join("\n");
  const ohne = namen.filter((n) => {
    const muster = new RegExp(n.replace(/-/g, "\\-") + "(?![\\w-])");
    return !muster.test(bereichsCss) && !muster.test(QUELLTEXT);
  });
  assert.deepEqual([...new Set(ohne)], [],
    `Legacy-Aliase ohne produktiven Aufrufer:\n  ${[...new Set(ohne)].join("\n  ")}`);
});

test("3 — keine Bereichsdatei liest eine Variable, die es nicht gibt", () => {
  const definiert = new Set([...variables.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]));
  // Lokale Custom Properties, die eine Regel selbst setzt, zählen ebenfalls.
  for (const f of ALLE_CSS) {
    for (const m of css[f].matchAll(/(--[\w-]+):\s*[^;]+;/g)) definiert.add(m[1]);
  }
  const fehlend = [];
  for (const f of ALLE_CSS) {
    for (const m of css[f].matchAll(/var\((--[\w-]+)\s*(,|\))/g)) {
      // Mit Fallback ist es eine bewusste Absicherung, ohne Fallback ein Fehler.
      if (m[2] === ")" && !definiert.has(m[1])) fehlend.push(`${f}: ${m[1]}`);
    }
  }
  assert.deepEqual([...new Set(fehlend)], [],
    `undefinierte Variablen ohne Fallback:\n  ${[...new Set(fehlend)].join("\n  ")}`);
});

/* ══════════ 4 — Material: Radius, Tiefe, Overlay, Glow ══════════════════ */

test("4 — kein freier Schatten und kein farbiger Glow außerhalb des Auth-Bereichs", () => {
  // (a) Tiefe steht als Wert NUR in variables.css. Eine Regel schreibt keinen
  //     Farbwert in ihren Schatten — sie verweist. Das ist die schärfere
  //     Fassung: sie prüft nicht, aus welcher Datei ein Schatten kommt,
  //     sondern dass überhaupt keiner frei geschrieben wird.
  const frei = [];
  for (const f of ALLE_CSS) {
    if (f === "variables.css" || f === "auth.css") continue;   // Werteablage · Glaswelt
    for (const m of css[f].matchAll(/box-shadow:\s*([^;}]+)/g)) {
      const v = m[1].trim().replace(/\s+/g, " ");
      if (/#[0-9a-f]{3,8}\b|rgba?\(/i.test(v)) frei.push(`${f}: ${v.slice(0, 60)}`);
    }
  }
  assert.deepEqual(frei, [], `frei geschriebene Schatten:\n  ${frei.join("\n  ")}`);

  // (a') Dasselbe für filter: (Titelstile Signatur/Relief, 2026-11-13): Auch eine Prägung aus drop-shadow() steht
  //      als Wert nur in variables.css; eine Regel verweist auf ein Token.
  const freiFilter = [];
  for (const f of ALLE_CSS) {
    if (f === "variables.css" || f === "auth.css") continue;
    for (const m of css[f].matchAll(/(?<![\w-])filter:\s*([^;}]+)/g)) {
      const v = m[1].trim().replace(/\s+/g, " ");
      if (/#[0-9a-f]{3,8}\b|rgba?\(/i.test(v)) freiFilter.push(`${f}: ${v.slice(0, 60)}`);
    }
  }
  assert.deepEqual(freiFilter, [], `frei geschriebene Filterfarben:\n  ${freiFilter.join("\n  ")}`);

  // (b) Kein farbiger Glow. Jeder Schattenton der Ablage ist neutral (Navy
  //     rgba(17,26,51)) oder weißes Streiflicht. Einzige Ausnahme:
  //     --auth-blue-glow, das Signaturlicht des Auth-Bereichs.
  const bunt = [];
  for (const m of variables.matchAll(/(--[\w-]*(?:shadow|elevation|glow)[\w-]*):\s*([^;]+);/g)) {
    if (m[1].startsWith("--auth-")) continue;
    for (const c of m[2].matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)) {
      const [r, g, b] = [+c[1], +c[2], +c[3]];
      const neutralGrau = Math.max(r, g, b) - Math.min(r, g, b) < 45;
      const navy = b > r && b < 90 && r < 40;
      if (!neutralGrau && !navy) bunt.push(`${m[1]}: rgb(${r},${g},${b})`);
    }
  }
  assert.deepEqual(bunt, [], `farbiger Schatten:\n  ${bunt.join("\n  ")}`);

  // (c) Einzige weitere, ausdrücklich begrenzte Farbquelle: das Material der Hauptüberschriften (--ce-titel-*,
  //     Betreiberentscheidung D2 vom 2026-11-13). Erlaubt sind Navy-Stufen (Blau überwiegt, Rot unter 80), Weiß,
  //     helle Blautöne der Bühnenfüllung (Blau ≥ 240, Rot ≥ 190), Schwarz, Logo-Blau rgb(0,74,252) und
  //     Markenviolett rgb(122,92,230) — sonst nichts. Die Prägung besteht nur aus drop-shadow(), ohne blur().
  const titelTokens = [...variables.matchAll(/(--ce-titel-[\w-]+):\s*([^;]+);/g)];
  assert.ok(titelTokens.length >= 11, "die Titeltokens fehlen");
  const hexZuRgb = (h) => {
    const x = h.length <= 4 ? [...h.slice(1)].map((c) => c + c).join("") : h.slice(1, 7);
    return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16));
  };
  const erlaubt = ([r, g, b]) =>
    (r === 255 && g === 255 && b === 255) || (r === 0 && g === 0 && b === 0) ||
    (r === 0 && g === 74 && b === 252) || (r === 122 && g === 92 && b === 230) ||
    (b > r && b > g && r < 80) || (b >= 240 && r >= 190);
  const fremdeTitelfarbe = [];
  for (const [, name, wert] of titelTokens) {
    const farben = [...wert.matchAll(/#[0-9a-f]{3,8}\b/gi)].map((m) => hexZuRgb(m[0]))
      .concat([...wert.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/g)].map((c) => [+c[1], +c[2], +c[3]]));
    for (const rgb of farben) if (!erlaubt(rgb)) fremdeTitelfarbe.push(`${name}: rgb(${rgb.join(",")})`);
    if (/-praegung$/.test(name)) {
      assert.doesNotMatch(wert, /blur\(/, `${name}: blur() in der Prägung`);
      assert.match(wert.trim(), /^(drop-shadow\([^()]*(\([^()]*\)[^()]*)?\)\s*)+$/, `${name}: nur drop-shadow()`);
    }
  }
  assert.deepEqual(fremdeTitelfarbe, [], `fremde Farbe im Titelmaterial:\n  ${fremdeTitelfarbe.join("\n  ")}`);

  // backdrop-filter und Blur ausschließlich im Auth-Bereich — und in der Gestaltungsebene des Kundenbereichs
  // (Confidara Obsidian, Betreiberauftrag 2026-11-15): dort genau EINE Weichzeichnung als Token
  // (--ce-ob-glas-weichzeichnung) und die Unschärfe der einmaligen Begrüßung (@keyframes ce-ob-gruss). Beide
  // begrenzt kundeObsidian.test.mjs; jede andere Stelle der Datei bleibt dieser Regel unterworfen.
  // Confidara Leitstand Nacht (Betreiberauftrag 2026-11-17): ebenso genau EIN Token in der Adminebene
  // (--adm-glas-weichzeichnung), begrenzt durch adminNacht.test.mjs.
  for (const f of ALLE_CSS) {
    if (f === "auth.css") continue;
    const obsidian = f === "kunde-obsidian.css";
    for (const m of css[f].matchAll(/backdrop-filter:\s*([^;}]+)/g)) {
      if (obsidian && m[1].trim() === "var(--ce-ob-glas-weichzeichnung)") continue;
      if (f === "admin-nacht.css" && m[1].trim() === "var(--adm-glas-weichzeichnung)") continue;
      // Partnerportal (Betreiberauftrag 2026-11-22): ebenso genau EIN Token (--pn-glas-weichzeichnung), partnerNacht.test.mjs.
      if (f === "partner-nacht.css" && m[1].trim() === "var(--pn-glas-weichzeichnung)") continue;
      assert.equal(m[1].trim(), "none", `${f}: backdrop-filter ${m[1]}`);
    }
    const ohneBegruessung = obsidian ? css[f].replace(/@keyframes ce-ob-gruss \{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/, "") : css[f];
    assert.doesNotMatch(ohneBegruessung, /filter:\s*blur\(/, `${f}: Blur außerhalb des Auth-Bereichs`);
  }
});

test("5 — es gibt genau einen Overlayton", () => {
  const eigen = [];
  for (const f of ALLE_CSS) {
    for (const m of css[f].matchAll(/([-\w.]*overlay[-\w.]*)\s*\{([^}]*)\}/gi)) {
      if (/position:\s*fixed/.test(m[2]) && /background:\s*(rgba|#)/.test(m[2])) {
        eigen.push(`${f}: ${m[1]}`);
      }
    }
  }
  assert.deepEqual(eigen, [], `eigener Overlayton:\n  ${eigen.join("\n  ")}`);
  // Ein Overlayton in Navy; der Navigations-Drawer etwas dichter.
  assert.match(variables, /--ce-color-overlay:\s*rgba\(17, 26, 51, 0\.45\);/);
  assert.match(variables, /--ce-color-overlay-drawer:\s*rgba\(17, 26, 51, 0\.55\);/);
});

/* ══════════ 6 — Schrift ═════════════════════════════════════════════════ */

test("6 — es wird nur die eine benutzte Schriftfamilie geladen", () => {
  const fonts = ohneKommentare(read("./fonts.css"));
  const familien = [...new Set([...fonts.matchAll(/font-family:\s*'([^']+)'/g)].map((m) => m[1]))].sort();
  // Premium-Redesign (Betreiberentscheidung 2026-10-27): Instrument Sans für Kunde, Anmeldung und Preisrechner.
  // Seit D1/D3 (Betreiberentscheidung 2026-11-13) für die ganze Plattform; DM Sans und Cormorant sind entfernt.
  // Blue Light (Betreiberauftrag „Final Master Release“, 2026-11-16): dazu Host Grotesk, die Titelschrift der Plattform.
  assert.deepEqual(familien, ["Host Grotesk", "Instrument Sans"]);
  // Confidara Obsidian (Betreiberauftrag 2026-11-15): Der Kundenbereich liest weiter Instrument Sans für die Arbeit und
  // lädt dazu zwei Familien (OFL, lokal) aus kunde-schriften.css — Host Grotesk für Überschriften, Instrument Serif für
  // die Begrüßung; nur im Hauptbündel, nie im Preisrechner. Rollen, Lizenzen und Bündel prüft kundeObsidian.test.mjs.
  const kundeSchriften = ohneKommentare(read("./kunde-schriften.css"));
  // Seit Blue Light trägt kunde-schriften.css nur noch Instrument Serif (Host Grotesk steht in fonts.css).
  assert.deepEqual([...new Set([...kundeSchriften.matchAll(/font-family:\s*'([^']+)'/g)].map((m) => m[1]))].sort(),
    ["Instrument Serif"]);
  // Jede geladene Datei existiert, und es liegt keine ungenutzte Datei herum.
  const geladen = new Set([...`${fonts}\n${kundeSchriften}`.matchAll(/url\('\.\.\/assets\/fonts\/([^']+)'\)/g)].map((m) => m[1]));
  const vorhanden = new Set(readdirSync(new URL("../assets/fonts/", import.meta.url)));
  for (const d of geladen) assert.ok(vorhanden.has(d), `fonts.css bzw. kunde-schriften.css lädt ${d}, die Datei fehlt`);
  for (const d of vorhanden) assert.ok(geladen.has(d), `${d} liegt ungenutzt im Repository`);
  // Kein UI-Gewicht über 700 — die Achse der Schriftdatei (400–700). Bis 2026-11-13 galt außerhalb des
  // Premium-Bereichs 600; seit D1 liest die ganze Plattform Instrument Sans mit derselben Gewichtsleiter.
  for (const f of ALLE_CSS) {
    for (const m of css[f].matchAll(/font-weight:\s*(\d+|bold|bolder)/g)) {
      if (f === "fonts.css") continue;
      const w = m[1] === "bold" || m[1] === "bolder" ? 700 : Number(m[1]);
      assert.ok(w <= 700, `${f}: font-weight ${m[1]}`);
    }
  }
  // Jede @font-face-Regel deklariert genau die Achse der Datei — kein Gewicht, das die Datei nicht trägt.
  const achsen = [...fonts.matchAll(/font-weight:\s*([^;]+);/g)].map((m) => m[1].trim());
  // Blue Light (2026-11-16): Instrument Sans 400–700, Host Grotesk (Titelschrift der Plattform) 300–800.
  assert.deepEqual(achsen, ["400 700", "400 700", "300 800", "300 800"],
    `Gewichtsangaben der @font-face-Regeln: ${achsen.join(", ")}`);
});

/* ══════════ 7 — Abhängigkeiten ══════════════════════════════════════════ */

test("7 — es gibt keine ungenutzte UI-Abhängigkeit", () => {
  const pkg = JSON.parse(read("../../package.json"));
  // Vite und @vitejs/plugin-react sind Buildwerkzeuge: seit 2026-11-17 unter devDependencies (dieselben Pakete).
  const deps = Object.keys(pkg.dependencies || {}).sort();
  assert.deepEqual(deps, ["fflate", "maplibre-gl", "pdfjs-dist", "react", "react-dom", "react-router-dom", "read-excel-file", "saxen"]);
  // Keine fremde Iconbibliothek — das Produkt hat sein eigenes System.
  for (const [name, inhalt] of QUELLEN) {
    assert.doesNotMatch(inhalt, /from\s+["'](lucide-react|react-icons|@heroicons|@tabler\/icons|feather-icons)/,
      `${name}: fremde Iconbibliothek`);
  }
  assert.ok(existsSync(new URL("../components/ui/Icon.jsx", import.meta.url)));
  // Und das Lockfile kennt sie ebenfalls nicht mehr.
  assert.doesNotMatch(read("../../package-lock.json"), /"node_modules\/lucide-react"/,
    "lucide-react steht noch im Lockfile");

  // maplibre-gl (BSD-3-Clause) trägt die Karte des Paketshop-Finders und ist die
  // EINZIGE Kartenbibliothek des Projekts. Die Zusicherung dieses Tests heißt
  // „keine UNGENUTZTE Abhängigkeit" — genau daran war lucide-react gescheitert.
  // Deshalb wird hier belegt, dass sie tatsächlich importiert wird, und zwar
  // dynamisch (eigener Chunk, damit die Buchungsseite sie nicht mitlädt).
  const engine = read("../utils/mapEngine.js");
  assert.match(engine, /\bimport\("maplibre-gl"\)/, "maplibre-gl wird nicht dynamisch geladen");
  const statisch = QUELLEN.filter(([, t]) => /^import\s[^\n]*from\s+["']maplibre-gl["']/m.test(t));
  assert.deepEqual(statisch.map(([n]) => n), [],
    "maplibre-gl darf nur dynamisch importiert werden — sonst landet sie im Hauptbündel");
  // Und es gibt keine zweite Kartenbibliothek daneben.
  for (const [name, inhalt] of QUELLEN) {
    assert.doesNotMatch(inhalt, /from\s+["'](mapbox-gl|leaflet|react-leaflet|react-map-gl|ol)["']/,
      `${name}: zweite Kartenbibliothek`);
  }

  // Artikelimport (.xlsx): read-excel-file (MIT) liest die Zellwerte über den Export
  // „universal“ (ohne Web Worker, ohne eval); fflate (MIT) und saxen (MIT) — dieselben
  // Bibliotheken, die read-excel-file selbst nutzt — prüfen vorab die Entpackgrößen und
  // markieren Formelzellen. Alle drei werden tatsächlich genutzt, und zwar nur dynamisch
  // aus dem Lesemodul (eigener Chunk, nie im Hauptbündel).
  const lesemodul = read("../utils/inventoryImportXlsx.mjs");
  for (const lib of ["read-excel-file/universal", "fflate", "saxen"]) {
    assert.match(lesemodul, new RegExp(`\\bimport\\("${lib.replace("/", "\\/")}"\\)`), `${lib} wird nicht dynamisch geladen`);
  }
  const statischImport = QUELLEN.filter(([, t]) => /^import\s[^\n]*from\s+["'](read-excel-file[^"']*|fflate|saxen)["']/m.test(t));
  assert.deepEqual(statischImport.map(([n]) => n), [],
    "die Importbibliotheken dürfen nur dynamisch geladen werden — sonst landen sie im Hauptbündel");
  // Keine zweite Tabellenbibliothek daneben.
  for (const [name, inhalt] of QUELLEN) {
    assert.doesNotMatch(inhalt, /from\s+["'](xlsx|exceljs|papaparse|sheetjs)["']/, `${name}: zweite Tabellenbibliothek`);
  }

  // Rechnungseditor (2026-11-21): pdfjs-dist (Apache-2.0) zeichnet das echte Rechnungs-PDF des Servers auf Canvas —
  // dieselbe Datei, die ausgestellt würde, statt einer nachgebauten HTML-Ansicht. Sie wird tatsächlich genutzt, nur
  // dynamisch aus pdfBlatt.js (eigener Chunk, nie im Hauptbündel); der Worker ist eine Datei vom eigenen Ursprung.
  const blatt = read("../components/admin/pdfBlatt.js");
  assert.match(blatt, /\bimport\("pdfjs-dist"\)/, "pdfjs-dist wird nicht dynamisch geladen");
  assert.match(blatt, /from "pdfjs-dist\/build\/pdf\.worker\.min\.mjs\?url"/, "der Worker kommt nicht als eigene Datei");
  const statischPdf = QUELLEN.filter(([, t]) => /^import\s[^\n]*from\s+["']pdfjs-dist["']/m.test(t));
  assert.deepEqual(statischPdf.map(([n]) => n), [], "pdfjs-dist darf nur dynamisch importiert werden");
  // Keine zweite PDF-Bibliothek daneben.
  for (const [name, inhalt] of QUELLEN) {
    assert.doesNotMatch(inhalt, /from\s+["'](react-pdf|@react-pdf\/renderer|pdf-lib|jspdf)["']/, `${name}: zweite PDF-Bibliothek`);
  }
});

/* ══════════ 8 — Zustände und Beschriftungen ═════════════════════════════ */

test("8 — kein Emoji als Bedienelement, keine unbeschrifteten Iconbuttons", () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/u;
  const mitEmoji = QUELLEN.filter(([, t]) => emoji.test(t)).map(([n]) => n);
  assert.deepEqual(mitEmoji, [], `Emoji in Quelldateien: ${mitEmoji.join(", ")}`);

  const ohneLabel = [];
  for (const [name, t] of QUELLEN) {
    for (const m of t.matchAll(/<button\b([^>]*)>\s*(?:\{[^{}]*\}\s*)?<Icon\b[^/]*\/>\s*<\/button>/g)) {
      if (!/aria-label|title=/.test(m[1])) ohneLabel.push(name);
    }
  }
  assert.deepEqual([...new Set(ohneLabel)], [], `Iconbuttons ohne Beschriftung: ${ohneLabel.join(", ")}`);
});

test("9 — jede Tabelle ist beschriftet und jede Zahlenspalte markiert", () => {
  const ohneCaption = [];
  for (const [name, t] of QUELLEN) {
    for (const m of t.matchAll(/<table\b[^>]*>/g)) {
      if (!/<caption/.test(t.slice(m.index, m.index + 400))) ohneCaption.push(name);
    }
  }
  assert.deepEqual([...new Set(ohneCaption)], [], `Tabellen ohne <caption>: ${ohneCaption.join(", ")}`);
  // Die beiden Zahlenmarker richten rechts aus und laufen tabellarisch.
  for (const [datei, sel] of [["primitives.css", ".ce-num"], ["admin.css", ".adm-num"]]) {
    const block = css[datei].match(new RegExp(`\\${sel} \\{([^}]*)\\}`))[1];
    assert.match(block, /text-align:\s*right/, `${sel}: nicht rechtsbündig`);
    assert.match(block, /font-variant-numeric:\s*tabular-nums/, `${sel}: keine Tabellenziffern`);
    assert.match(block, /font-feature-settings:\s*"tnum"/, `${sel}: tnum fehlt`);
  }
});

/* ══════════ 10 — Fokus und Menüs ════════════════════════════════════════ */

test("10 — jedes Aktionsmenü gibt den Fokus an seinen Trigger zurück", () => {
  // Alle drei Kebab-Menüs des Produkts. Sie öffnen Dialoge; ohne diese Rückgabe
  // merkt sich der Dialog den verschwindenden Menüeintrag und der Fokus landet
  // nach dem Schließen auf <body>.
  for (const pfad of ["components/addressbook/AddressActionsMenu.jsx",
                      "components/drafts/DraftActionsMenu.jsx",
                      "components/admin/CustomerRowActions.jsx"]) {
    const src = read(`../${pfad}`);
    assert.match(src, /triggerRef\.current\?\.focus\(\);\s*\n\s*(fn|onDelete|onSelect)\?\./,
      `${pfad}: Fokusrückgabe fehlt oder steht nach der Aktion`);
    assert.match(src, /e\.key === "Escape"/, `${pfad}: Escape fehlt`);
  }
  // Der gemeinsame Dialoghook liefert Falle, Escape und Rückgabe.
  const hook = read("../hooks/useDialog.js");
  for (const zusicherung of [/e\.key !== "Tab"/, /e\.key === "Escape"/,
                             /rueckgabeRef\.current = .*document\.activeElement/, /ziel\.focus\(\)/]) {
    assert.match(hook, zusicherung, "useDialog ist unvollständig");
  }
  // Zusätzlich seit dem Kartenfenster: ein EXPLIZITES Rückgabeziel. Der Normalfall
  // (activeElement beim Öffnen) versagt, wenn der Auslöser im selben Render
  // deaktiviert wird — der Browser blurrt ihn dann, und der Fokus landet auf
  // <body>. Genau das passierte am Suchknopf des Paketshop-Finders, der Fenster
  // UND Ladevorgang zugleich startet.
  assert.match(hook, /returnFocusTo/, "useDialog kennt kein explizites Rückgabeziel");
  assert.match(hook, /zielRef\.current\?\.current \|\| document\.activeElement/,
    "das explizite Ziel muss Vorrang vor activeElement haben");
});

/* ══════════ 11 — Grenzen ════════════════════════════════════════════════ */

test("11 — weder API noch Routen wurden im Abschlusspaket verändert", () => {
  const api = read("../api/adminApi.js");
  const client = read("../api/client.js");
  const app = read("../App.jsx");
  // Die Transportschicht bleibt die eine Stelle.
  assert.match(client, /export const API = import\.meta\.env\.VITE_API_URL/);
  assert.match(client, /localStorage\.getItem\("ce_token"\)/);
  // Adminverträge unberührt.
  // Bewusste Ankeränderung (Admin-/Partner-Apps 2026-11-22): GET /admin/users filtert serverseitig nach Status (BE-1).
  // 2026-12-30: dazu `role` (einziger Wert customer) für die gezählten Konten der Kennzahl „Kunden“.
  assert.match(api, /const USER_PARAMS = \["limit", "offset", "status", "role"\];/);
  assert.match(api, /const SETTABLE_USER_STATUS = \["pending", "approved", "blocked"\];/);
  assert.match(api, /const ANONYMIZE_CONFIRM = "ANONYMIZE_USER";/);
  // Routenbestand vollständig — und zwar GENAU dieser. Der Vergleich läuft in
  // beide Richtungen: keine Route ist verschwunden und keine dazugekommen.
  const ROUTEN = ["/login", "/register", "/confirm-email-change", "/calculator", "/booking",
                  "/tracking", "/impressum", "/datenschutz", "/agb", "/widerruf",
                  // Informationen zur Transportversicherung — bewusst als eigene
                  // Leseseite neben den Rechtsseiten, verlinkt aus dem
                  // Versicherungsdetails-Dialog. Kein Sidebar-Eintrag.
                  "/versicherungsinformationen", "/dashboard",
                  // Öffentliche Kundenbereich-Demo (Betreiberentscheidung 2026-10-27): lädt die Seite neu, die
                  // Demo selbst läuft in einer eigenen Seitenladung (src/demo/).
                  "/demo/*",
                  "/admin", "/admin/users", "/admin/users/:id",
                  // Fallliste einer Betriebsaufgabe (2026-12-29), nur aus „Zu erledigen“ erreichbar.
                  "/admin/aufgaben/:key",
                  "/admin/shipments", "/admin/shipments/:id",
                  "/admin/invoices", "/admin/invoices/backfill", "/admin/legal-drafts", "/admin/invoices/:id",
                  "/admin/cancellation-requests", "/admin/cancellation-requests/:id",
                  // Package C: die Buchungsklärung (Liste + ein Vorgang).
                  "/admin/reconciliation", "/admin/reconciliation/:attemptId",
                  "/admin/support-requests", "/admin/support-requests/:id",
                  "/admin/audit-logs",
                  // Lager & Aufträge: NUR die beiden Detailseiten sind Routen.
                  // Die fünf Listenbereiche laufen als page-State — eine
                  // Entitäts-ID gehört nicht in einen page-String.
                  "/inventory/products/:id", "/inventory/orders/:id",
                  // Vertriebspartnerprogramm (bewusste Ankeränderung, +7):
                  // öffentliche Partnerregistrierung und der Alias der
                  // Kundenregistrierung (Auth-Bereich), das Partnerportal
                  // (nur Rolle sales_partner; seine vier Bereiche sind
                  // page-State) und die Adminverwaltung — Liste, Detail und
                  // zwei statische Unterseiten (Einstellungen, Versandnachweise).
                  "/partner-registrieren", "/registrieren", "/partner",
                  "/admin/partners", "/admin/partners/settings",
                  "/admin/partners/dispatch-evidence", "/admin/partners/:id",
                  // Vertriebspartnervereinbarung (bewusste Ankeränderung, +1):
                  // öffentliche Leseseite im Rechtslayout, verlinkt aus der
                  // Partnerregistrierung. Sie zeigt Fassung und Gültigkeit und
                  // verlinkt das registrierte Dokument — kein Vertragstext.
                  "/partnervereinbarung",
                  // Abrechnungslauf der Vertriebspartner (bewusste Ankeränderung,
                  // +1): dritte statische Adminunterseite neben Einstellungen und
                  // Versandnachweisen, vor '/:id' registriert.
                  "/admin/partners/credit-notes",
                  // Pre-Live-Testmodus der Vertriebspartner (bewusste
                  // Ankeränderung, +1): vierte statische Adminunterseite, vor
                  // '/:id' registriert; Inhalte nur bei aktivem Serverschalter.
                  "/admin/partners/prelive",
                  // Geschützte Seitenvorschau der Rechtstexte (bewusste Ankeränderung,
                  // +1): öffentlicher Rahmen wie /agb, aber hinter AdminRoute; die
                  // Daten liefert ausschließlich /admin/legal-publications.
                  "/vorschau/rechtstexte/:seite",
                  // Öffentlicher Preisrechner (bewusste Ankeränderung, +2): die öffentlich
                  // erreichbare Übernahmeseite der Tarifwahl (Token nur im Fragment und im
                  // Modulspeicher) und die Adminseite für Aufschlag und Schalter — nur über
                  // die Karte der Adminübersicht erreichbar, kein Sidebar-Eintrag.
                  "/preisrechner-uebernahme", "/admin/public-calculator",
                  // Manuell erstellte Rechnungen (Auftrag 2 / P1, bewusste Ankeränderung, +1): der
                  // Editor eines Entwurfs („new" oder Entwurfs-ID) am bestehenden Adminrahmen, erreichbar
                  // über „Neue Rechnung erstellen" in der Rechnungsliste — kein Sidebar-Eintrag.
                  "/admin/invoices/manual/:draftId",
                  // Sammelrechnungsanträge (P5, bewusste Ankeränderung, +1): die Liste am bestehenden Adminrahmen;
                  // entschieden wird im Kundendetail — kein Sidebar-Eintrag (Höhenbudget).
                  "/admin/billing-mode-requests",
                  // Admin-Anmeldung (Canonical v2.130, bewusste Ankeränderung, +1): öffentlich erreichbar, nur zum
                  // Anmelden; im Auth-Bereich, außerhalb von AdminRoute und AdminLayout.
                  "/admin/login",
                  // Admin-/Partner-Apps (Betreiberauftrag 2026-11-22, bewusste Ankeränderung, +3): die Anmeldung des
                  // Partnerbereichs (öffentlich, Auth-Rahmen) sowie Sicherheit und Suche am bestehenden Adminrahmen.
                  "/partner/login", "/admin/sicherheit", "/admin/suche",
                  // Nachträgliche Zustimmung zur Vertriebspartnervereinbarung (Betreiberauftrag 2026-12-29, bewusste
                  // Ankeränderung, +1): öffentlich im Auth-Rahmen neben der Partner-Anmeldung.
                  "/partner/vereinbarung",
                  "*"];
  const gefunden = [...app.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(gefunden.sort(), [...ROUTEN].sort(), "der Routenbestand hat sich verändert");

  // Entwürfe, Adressbuch, Tracking und Support sind bewusst KEINE Routen,
  // sondern Werte des lokalen page-States (CLAUDE.md, Navigationsmodell). Das
  // Abschlusspaket hat daran nichts gedreht.
  const dash = read("../pages/DashboardPage.jsx");
  // Der bestehende Bestand ist unverändert; das Lagermodul hängt seine fünf
  // Listenbereiche additiv HINTEN an, statt einen bestehenden Wert zu ersetzen.
  // Lieferscheinverwaltung (dokumentierte Ankeränderung, Canonical v2.88): +1 „deliverynotes“, ebenfalls hinten.
  assert.match(dash, /\["overview", "new", "drafts", "addressbook", "shipments", "invoices", "profile", "tracking", "support",\s*\n?\s*"inventory", "products", "stock", "orders", "movements", "deliverynotes", "shipmentplan"\]/,
    "der page-State des Dashboards hat sich verändert");
  for (const p of ["drafts", "addressbook"]) {
    assert.ok(!app.includes(`path="/${p}"`), `${p} ist zu einer Route geworden`);
  }
  // Keine Datei baut sich eine eigene Transportschicht: die Basis-URL kommt
  // ausschließlich aus client.js (nie als Literal), und das JWT wird nur dort
  // GELESEN. Schreiben/Löschen bleibt bewusst bei AuthContext und AuthPage —
  // das ist der Bestand, nicht die Abweichung.
  for (const [name, t] of QUELLEN) {
    if (name === "adminApi.js") continue;                  // nennt sie in einem Kommentar
    assert.doesNotMatch(t, /["'`]https:\/\/api\.confidaraexpress\.de/, `${name}: API-URL als Literal`);
    if (name === "client.js") continue;
    assert.doesNotMatch(t, /localStorage\.getItem\(\s*["']ce_token["']\s*\)/,
      `${name}: liest das JWT an client.js vorbei`);
  }
});

/* ══════════ 12 — Selbsttest ═════════════════════════════════════════════ */

test("12 — die Prüflogik greift tatsächlich", () => {
  assert.ok(ALLE_CSS.length >= 20, `nur ${ALLE_CSS.length} Stylesheets gefunden`);
  assert.ok(QUELLEN.length >= 100, `nur ${QUELLEN.length} Quelldateien gefunden`);
  assert.ok(variables.length > 5000, "variables.css wurde beim Entkommentieren zerlegt");
  // Kommentare werden entfernt (sonst prüften mehrere Tests Prosa).
  assert.equal(ohneKommentare("/* #ff0000 */ .a { color: #00ff00; }").includes("#ff0000"), false);
  // Und ein eingeschmuggeltes Emoji würde auffallen.
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test("Versand 🚚"), true);
});
