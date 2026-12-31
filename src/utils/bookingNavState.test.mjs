// Der Navigationszustand der Buchungsseite gehört zu genau einem Konto (C-3, Prüfung vom 31.12.2026).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bookingNavState, readBookingNavState } from "./bookingNavState.mjs";
import { completedBookingNavState } from "./bookingCompletionMarker.mjs";

const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const DATEN = { tariff: { id: "t-1" }, ceShipmentId: 4241, form: { r_street: "Hafenstr. 12" }, customs: null };

test("1 — dasselbe Konto bekommt seine Angaben zurück, auch als Text statt Zahl", () => {
  const zustand = bookingNavState(DATEN, 42);
  assert.deepEqual({ ...zustand, konto: undefined }, { ...DATEN, konto: undefined }, "die Angaben bleiben unverändert");
  assert.equal(readBookingNavState(zustand, 42), zustand, "derselbe Verweis: keine neue Ableitung je Rendern");
  assert.equal(readBookingNavState(JSON.parse(JSON.stringify(zustand)), "42").form.r_street, "Hafenstr. 12", "nach dem Neuladen");
});

test("2 — fremde oder fehlende Kennung wird verworfen", () => {
  assert.equal(readBookingNavState(bookingNavState(DATEN, 42), 7), null, "anderes Konto");
  assert.equal(readBookingNavState(DATEN, 42), null, "Eintrag ohne Kennung");
  assert.equal(readBookingNavState({ ...DATEN, konto: "" }, ""), null, "leer ist keine Kennung");
  for (const id of [undefined, null, "", " ", NaN, {}]) {
    assert.equal(readBookingNavState(bookingNavState(DATEN, 42), id), null, `ohne angemeldetes Konto: ${String(id)}`);
    assert.equal(readBookingNavState(bookingNavState(DATEN, id), id), null, `ohne Kennung mitgegeben: ${String(id)}`);
  }
  for (const kaputt of [null, undefined, "text", 5, []]) assert.equal(readBookingNavState(kaputt, 42), null);
});

test("3 — der Vermerk einer abgeschlossenen Buchung ist kein Angebotszustand", () => {
  assert.equal(readBookingNavState(completedBookingNavState({ userId: 42 }), 42), null);
});

test("4 — jeder Weg in die Buchung gibt die Kennung mit, die Buchungsseite liest nur über die Prüfung", () => {
  const neu = lies("../pages/NewShipmentPage.jsx");
  assert.match(neu, /navigate\("\/booking", \{ state: bookingNavState\(\{ tariff, ceShipmentId, form, customs \}, user\?\.id\), replace: ausRueckkehr \}\);/);
  assert.equal((neu.match(/navigate\("\/booking"/g) || []).length, 1);
  const seite = lies("../pages/BookingPage.jsx").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.match(seite, /const navState = readBookingNavState\(location\.state, user\?\.id\);/);
  // Ungeprüft liest die Seite den Verlauf nur für den Vermerk, der sein Konto selbst prüft.
  assert.deepEqual(seite.match(/[^\n]*location\.state[^\n]*/g).map((z) => z.trim()), [
    "const navState = readBookingNavState(location.state, user?.id);",
    "() => (tariff ? null : readCompletedBookingState(location.state, { userId: user?.id })),",
    "[tariff, location.state, user?.id],",
  ]);
  assert.match(lies("../demo/demoEinstieg.mjs"), /zu: "\/booking", state: bookingNavState\(demoBeispielbuchung\(\), demoKontoId\(\)\)/);
});
