import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  AVV_TEXTE, avvAnlass, avvBestaetigt, avvBody, avvEntscheidung, avvErgebnis, avvFehltText, avvFruehere, avvKarteSichtbar, avvSatz, normalizeAvvStand,
} from "./avvView.mjs";

const SHA = "a".repeat(64);
const BASIS = "/api/kunde/data-processing-agreement";
const angebot = (o = {}) => ({ title: "AVV", version: "1.0", test: false, effectiveFrom: "2027-02-01", documentSha256: SHA, contentPath: `${BASIS}/1.0`, pdfPath: `${BASIS}/1.0/pdf`, ...o });
const abschluss = (o = {}) => ({ version: "1.0", test: false, acceptedAt: "2027-02-02T09:00:00.000Z", pdfPath: `${BASIS}/1.0/pdf`, ...o });
const frei = { orders: null, deliveryNotes: null, contacts: null };
const gesperrt = { orders: "DPA_REQUIRED", deliveryNotes: "DPA_REQUIRED", contacts: "DPA_REQUIRED" };
const stand = (o = {}) => normalizeAvvStand({ offered: null, inForce: null, history: [], blocked: frei, ...o });

test("1 — Normalisierung: unbrauchbare Antwort ist kein Stand, ein unvollständiges Angebot kein Angebot", () => {
  for (const roh of [null, [], "x", {}, { blocked: null }]) assert.equal(normalizeAvvStand(roh), null);
  assert.equal(stand({ offered: angebot() }).offered.version, "1.0");
  for (const kaputt of [{ documentSha256: "kurz" }, { contentPath: "https://fremd.example/x" }, { contentPath: null }, { version: "" }]) {
    assert.equal(stand({ offered: angebot(kaputt) }).offered, null, JSON.stringify(kaputt));
  }
  // Ein fremder Dokumentpfad wird nie zum Link; der Nachweis selbst bleibt stehen.
  assert.equal(stand({ history: [abschluss({ pdfPath: "//fremd.example/x" })] }).history[0].pdfPath, null);
});

test("2 — Entscheidung je Bereich: gesperrt wird nur auf ein Wort des Servers", () => {
  assert.equal(avvEntscheidung(null, "orders"), "frei", "ohne Stand nie sperren");
  assert.equal(avvEntscheidung(stand(), "orders"), "frei");
  const noetig = stand({ offered: angebot(), blocked: gesperrt });
  for (const s of ["orders", "deliveryNotes", "contacts"]) assert.equal(avvEntscheidung(noetig, s), "bestaetigen");
  const fehlt = stand({ blocked: { orders: "DPA_NOT_AVAILABLE", deliveryNotes: "DPA_NOT_AVAILABLE", contacts: null } });
  assert.equal(avvEntscheidung(fehlt, "orders"), "fehlt");
  assert.equal(avvEntscheidung(fehlt, "contacts"), "frei");
  assert.equal(avvEntscheidung(stand({ blocked: { orders: "IRGENDWAS" } }), "orders"), "frei");
});

test("3 — Bestätigung: gesendet wird genau die angezeigte Fassung, als Erfolg gilt nur der Beleg dafür", () => {
  const o = stand({ offered: angebot() }).offered;
  assert.deepEqual(avvBody(o), { version: "1.0", documentSha256: SHA, accepted: true });
  assert.equal(avvErgebnis(201, { accepted: { version: "1.0" } }, o), "gespeichert");
  assert.equal(avvErgebnis(200, { accepted: { version: "1.0" } }, o), "gespeichert");
  for (const [s, b] of [[200, null], [201, { accepted: { version: "2.0" } }], [500, {}], [502, null]]) assert.equal(avvErgebnis(s, b, o), "unklar");
  assert.equal(avvErgebnis(409, { code: "DPA_CHANGED" }, o), "geaendert");
  assert.deepEqual(avvErgebnis(429, {}, o), { fehler: AVV_TEXTE.zuViele });
  assert.deepEqual(avvErgebnis(400, { error: "intern" }, o), { fehler: AVV_TEXTE.nichtGespeichert });
  assert.equal(avvBestaetigt(stand({ history: [abschluss()] }), "1.0"), true);
  assert.equal(avvBestaetigt(null, "1.0"), false);
});

test("4 — Konto: ohne Angebot und Nachweis keine Karte; frühere Bestätigungen ohne die geltende", () => {
  assert.equal(avvKarteSichtbar(null), false);
  assert.equal(avvKarteSichtbar(stand()), false);
  assert.equal(avvKarteSichtbar(stand({ offered: angebot() })), true);
  const s = stand({ inForce: abschluss({ version: "2.0" }), history: [abschluss({ version: "2.0" }), abschluss(), abschluss({ version: "0.1", test: true })] });
  assert.deepEqual(avvFruehere(s).map((h) => h.version), ["1.0", "0.1"]);
});

test("5 — Texte: benennen die Fassung, versprechen keinen Termin und kommen ohne Technikbegriffe aus", () => {
  assert.match(avvSatz("1.0"), /Fassung 1\.0/);
  for (const s of ["orders", "deliveryNotes"]) {
    assert.match(avvFehltText(s), /sobald die Vereinbarung/);
    assert.doesNotMatch(avvFehltText(s), /\d/, "kein Termin");
  }
  for (const t of [...Object.values(AVV_TEXTE), avvAnlass("orders"), avvAnlass(null), avvAnlass("contacts", true)]) assert.doesNotMatch(t, /Server|Backend|API|Code/, t);
});

test("6 — jeder Schreibweg mit Angaben zu Empfängern geht durch die Schranke, der Dialog wählt nichts vor", () => {
  const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(lies("../api/inventoryApi.js"), /mitAvv\("orders", \(\) => apiFetch\(`\/api\/kunde\/orders`/);
  assert.equal(lies("../api/deliveryNotesApi.js").match(/mitAvv\("deliveryNotes"/g).length, 3);
  assert.equal(lies("../api/addressBookApi.js").match(/mitAvv\("contacts"/g).length, 2);
  assert.match(lies("../components/dashboard/DeliveryNoteCard.jsx"), /mitAvv\("deliveryNotes"/);
  assert.match(lies("../pages/DashboardPage.jsx"), /<AvvSchranke \/>/);
  assert.match(lies("../components/avv/AvvDialog.jsx"), /const \[haken, setHaken\] = useState\(false\)/);
});
