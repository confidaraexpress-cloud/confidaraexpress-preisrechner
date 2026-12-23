import { test } from "node:test";
import assert from "node:assert/strict";
import { BOOKING_LIMIT_TEXT, bookingLimitSaveError, parseBookingLimitInput, selectBookingLimit } from "./bookingLimitView.mjs";

const ANTWORT = { bookingLimit: 60, custom: true, defaultBookingLimit: 30, maxBookingLimit: 120, priceQuoteLimit: 240, windowMinutes: 15 };

test("Antwort: nur vollständig; sonst null (älteres Backend)", () => {
  assert.deepEqual(selectBookingLimit(ANTWORT), { limit: 60, custom: true, standard: 30, max: 120, quotes: 240, windowMinutes: 15 });
  for (const f of ["bookingLimit", "defaultBookingLimit", "maxBookingLimit", "priceQuoteLimit", "windowMinutes"]) {
    for (const wert of [undefined, null, 0, -1, 1.5, "60"]) assert.equal(selectBookingLimit({ ...ANTWORT, [f]: wert }), null, `${f}=${wert}`);
  }
  assert.equal(selectBookingLimit(null), null);
});

test("Eingabe: ganze Zahl innerhalb der Grenzen des Servers, sonst eine Meldung mit genau diesen Grenzen", () => {
  const g = selectBookingLimit(ANTWORT);
  assert.deepEqual(parseBookingLimitInput(" 90 ", g), { ok: true, value: 90 });
  assert.deepEqual([parseBookingLimitInput("30", g).ok, parseBookingLimitInput("120", g).ok], [true, true]);
  for (const falsch of ["", "29", "121", "45,5", "45.5", "1e2", "-40", "abc", null]) {
    const r = parseBookingLimitInput(falsch, g);
    assert.equal(r.ok, false, String(falsch));
    assert.match(r.error, /zwischen 30 und 120/);
  }
  assert.equal(parseBookingLimitInput("60", g).error, BOOKING_LIMIT_TEXT.unchanged(g));
});

test("Speicherfehler: Text des Servers nur bei fachlichen Antworten; 428 heißt nicht gespeichert", () => {
  assert.equal(bookingLimitSaveError(400, { error: "Ungültig." }), "Ungültig.");
  assert.equal(bookingLimitSaveError(500, { error: "Fehler" }), BOOKING_LIMIT_TEXT.failed);
  assert.equal(bookingLimitSaveError(428, { error: "x" }), BOOKING_LIMIT_TEXT.notConfirmed);
  assert.equal(bookingLimitSaveError(409, null), BOOKING_LIMIT_TEXT.failed);
});
