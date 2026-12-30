// Preise und Kalendertage der Oberfläche: ein fehlender Betrag ist kein Nullbetrag, und ein Datum hängt nicht an der
// Zeitzone des Geräts.
import test from "node:test";
import assert from "node:assert/strict";
import { money, moneyOderOffen, betragBekannt, PREIS_OFFEN, dateDE, dtDE, isoDayDE } from "./formatters.js";
import { calendarDay } from "./businessDate.mjs";
import { dateShort, dateTimeShort } from "./inventoryFormat.mjs";
import { sendungsdatum } from "./shipmentDateView.mjs";

const inZone = (tz, fn) => {
  const vorher = process.env.TZ;
  try { process.env.TZ = tz; return fn(); }
  finally { if (vorher === undefined) delete process.env.TZ; else process.env.TZ = vorher; }
};
const ZONEN = ["UTC", "Europe/Berlin", "America/New_York", "Pacific/Auckland"];

test("1 — fehlender Betrag heißt „Preis noch offen“, nur eine bestätigte Null „0,00 €“", () => {
  for (const v of [null, undefined, "", "  ", "abc", NaN, Infinity, false, true, [], {}]) {
    assert.equal(moneyOderOffen(v), PREIS_OFFEN, String(v));
    assert.equal(betragBekannt(v), false, String(v));
  }
  for (const v of [0, "0", "0.00"]) assert.equal(moneyOderOffen(v), money(0), String(v));
  assert.equal(moneyOderOffen("23.50"), money(23.5));
});

test("2 — Tagesdatum: gleicher Tag in jeder Zeitzone des Geräts, zweistellig wie auf dem Beleg", () => {
  for (const tz of ZONEN) inZone(tz, () => {
    assert.equal(dateDE("2026-12-31"), "31.12.2026", tz);                       // reines Kalenderdatum
    assert.equal(dateDE("2026-12-28T23:30:00.000Z"), "29.12.2026", tz);         // in Berlin bereits der 29.
    assert.equal(dateDE("2026-07-31T21:59:00.000Z"), "31.07.2026", tz);         // Sommerzeit, eine Minute vor Mitternacht
    assert.equal(dateShort("2026-12-28T23:30:00.000Z"), "29.12.2026", tz);
    assert.match(dtDE("2026-12-28T23:30:00.000Z"), /^29\.12\.2026, 00:30$/, tz);
    assert.match(dateTimeShort("2026-12-28T23:30:00.000Z"), /^29\.12\.2026, 00:30$/, tz);
  });
});

test("3 — ohne gültigen Wert ein Strich, nie „Invalid Date“", () => {
  for (const v of [null, undefined, "", "kein Datum"]) {
    assert.equal(dateDE(v), "—", String(v));
    assert.equal(calendarDay(v), null, String(v));
  }
  assert.equal(isoDayDE("2026-01-05"), "05.01.2026");
});

test("4 — „Gebucht am“ nur mit Buchungszeitpunkt; sonst heißt dasselbe Datum „Angelegt am“", () => {
  const montag = "2026-12-21T09:00:00.000Z", mittwoch = "2026-12-23T09:00:00.000Z";
  assert.deepEqual(sendungsdatum({ created_at: montag, booked_at: mittwoch }), { gebucht: true, label: "Gebucht am", wert: "23.12.2026", zeitpunkt: mittwoch });
  assert.deepEqual(sendungsdatum({ createdAt: montag, bookedAt: mittwoch }), { gebucht: true, label: "Gebucht am", wert: "23.12.2026", zeitpunkt: mittwoch });
  // Buchung in Klärung (null) und älterer Server (Feld fehlt): kein erfundener Buchungstag.
  for (const s of [{ created_at: montag, booked_at: null }, { createdAt: montag }]) {
    assert.deepEqual(sendungsdatum(s), { gebucht: false, label: "Angelegt am", wert: "21.12.2026", zeitpunkt: montag });
  }
  assert.equal(sendungsdatum({}), null);
  assert.equal(sendungsdatum(null), null);
});
