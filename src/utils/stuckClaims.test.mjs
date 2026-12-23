import { test } from "node:test";
import assert from "node:assert/strict";
import { STUCK_CLAIMS_TEXT, nextReloadMs, releaseOutcome, selectStuckClaims, stuckClaimState } from "./stuckClaims.mjs";

const Z = (over = {}) => ({ shipmentId: 41, customerNumber: "CE-K-1", companyName: "Muster GmbH", claimedAt: "2026-12-23T08:00:00Z",
  ageSeconds: 7200, startUnknown: false, activeInThisProcess: false, releasable: true, retryAfterSeconds: null, ...over });

test("Liste: nur gültige Zeilen; ohne items (älteres Backend) null — nie eine leere Liste behaupten", () => {
  const r = selectStuckClaims({ total: 3, items: [Z(), Z({ shipmentId: "x" }), null, Z({ shipmentId: 42, companyName: " " })] });
  assert.deepEqual(r.items.map((i) => i.shipmentId), [41, 42]);
  assert.equal(r.items[1].companyName, null);
  assert.equal(r.total, 3);
  for (const falsch of [null, undefined, {}, [], { items: {} }, "x"]) assert.equal(selectStuckClaims(falsch), null, JSON.stringify(falsch));
  assert.deepEqual(selectStuckClaims({ items: [] }), { items: [], total: 0 });
});

test("Zustand: die Aktion gibt es nur bei releasable; jeder andere Zustand nennt seinen Grund", () => {
  const zustand = (o) => stuckClaimState(selectStuckClaims({ items: [Z(o)] }).items[0]);
  assert.equal(zustand({}).label, "Freigabe möglich");
  assert.equal(zustand({ releasable: false, activeInThisProcess: true }).label, "Wird gerade gebucht");
  assert.match(zustand({ releasable: false, startUnknown: true, claimedAt: null }).hint, /Entwicklerteam/);
  assert.equal(zustand({ releasable: false, retryAfterSeconds: 125 }).label, "Wartezeit 2:05 min");
  assert.equal(zustand({ releasable: "true" }).label, "Keine Freigabe", "nur ein echtes true bietet die Aktion an");
});

test("erneutes Laden: nach der kürzesten Wartezeit, sonst gar nicht", () => {
  const items = (l) => selectStuckClaims({ items: l }).items;
  assert.equal(nextReloadMs(items([Z({ releasable: false, retryAfterSeconds: 90 }), Z({ shipmentId: 2, releasable: false, retryAfterSeconds: 30 })])), 31000);
  assert.equal(nextReloadMs(items([Z(), Z({ shipmentId: 2, releasable: false, startUnknown: true })])), null);
});

test("Ergebnis: Servertext bei 409, nie der rohe Code; ohne Passkey-Bestätigung ausdrücklich nicht ausgeführt", () => {
  assert.deepEqual(releaseOutcome(200, { status: "released" }, 41), { type: "success", text: "Sendung #41 ist freigegeben.", reload: true });
  const k = releaseOutcome(409, { error: "claim_too_young", message: "Die Sperre ist noch zu jung." }, 41);
  assert.deepEqual([k.text, k.reload], ["Die Sperre ist noch zu jung.", true]);
  assert.doesNotMatch(releaseOutcome(409, { error: "offer_consumed" }, 41).text, /offer_consumed/);
  assert.equal(releaseOutcome(428, {}, 41).text, STUCK_CLAIMS_TEXT.notConfirmed);
  for (const s of [500, 502]) assert.deepEqual([releaseOutcome(s, { error: "Fehler" }, 41).type, releaseOutcome(s, null, 41).reload], ["error", false]);
});

test("kein Text nennt einen Einkaufsanbieter", () => {
  assert.doesNotMatch(JSON.stringify(STUCK_CLAIMS_TEXT), /jumingo|transglobal/i);
});
