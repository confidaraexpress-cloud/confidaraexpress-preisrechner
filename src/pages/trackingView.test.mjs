// Tests für die reine TrackingPage-Anzeige-Logik (src/pages/trackingView.mjs).
// Beweist: der JUMiNGO-Envelope tracking.status ("success"/"ok"/"completed") steuert die Anzeige
// NIE; „Zugestellt"/Stufe 3 nur bei echtem Transport-„delivered"; sichere Fallbacks nach unten.
// Run: node --test src/pages/trackingView.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  resolveTransportStatus, resolveTrackingNumber, statusLabelFor, resolveStepIndex, buildTrackingView, heroTimeLegs, STATUS_STEPS,
} from "./trackingView.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── 1) neutraler Vertrag: pending + Nummer + keine Events → NICHT delivered, „Daten übermittelt", Stufe 0
test("(1) trackingStatus=pending + Nummer + keine Events → Daten übermittelt, stepIndex 0, nicht delivered", () => {
  const result = { trackingNumber: "1Z02W93E6890484666", trackingStatus: "pending", tracking: null, trackingLegs: [] };
  assert.equal(resolveTransportStatus(result), "pending");
  const v = buildTrackingView(result, { hasEvents: false });
  assert.equal(v.isDelivered, false);
  assert.equal(v.heroStatus, "Daten übermittelt");
  assert.equal(v.stepIndex, 0);
  assert.notEqual(v.heroStatus, "Zugestellt");
});

// ── 2) kein trackingStatus, keine Events → neutral, nicht delivered
test("(2) kein Transportstatus, keine Events → neutraler Zustand, nicht delivered", () => {
  const result = { tracking: null, trackingLegs: [] };
  assert.equal(resolveTransportStatus(result), null, "kein Transportstatus vorhanden → null");
  const v = buildTrackingView(result, { hasEvents: false });
  assert.equal(v.isDelivered, false);
  assert.notEqual(v.heroStatus, "Zugestellt");
  assert.equal(v.stepIndex, 0);
});

// ── 3) trackingStatus=delivered → „Zugestellt", Stufe 3
test("(3) trackingStatus=delivered → Zugestellt, stepIndex 3", () => {
  const v = buildTrackingView({ trackingStatus: "delivered" }, { hasEvents: false });
  assert.equal(v.isDelivered, true);
  assert.equal(v.heroStatus, "Zugestellt");
  assert.equal(v.stepIndex, 3);
});

// ── 4) Ein Rohobjekt eines Anbieters wird NIE gelesen — weder Status noch Nummer
test("(4) tracking.data.status=delivered im Rohobjekt → wird ignoriert, nie Zugestellt", () => {
  const roh = { tracking: { status: "success", trackingNumber: "RAW1", data: { status: "delivered", tracking_number: "RAW2" } },
    data: { status: "delivered" } };
  assert.equal(resolveTransportStatus(roh), null, "ein verschachtelter Rohstatus wurde gelesen");
  assert.equal(resolveTrackingNumber(roh), null, "eine verschachtelte Rohnummer wurde gelesen");
  const v = buildTrackingView(roh, { hasEvents: false });
  assert.notEqual(v.heroStatus, "Zugestellt");
  assert.equal(v.stepIndex, 0);
});

// ── 5) transit → „Unterwegs", Stufe 1
test("(5) transit → Unterwegs, stepIndex 1", () => {
  assert.equal(statusLabelFor("transit"), "Unterwegs");
  assert.equal(resolveStepIndex("transit"), 1);
  assert.equal(statusLabelFor("in_transit"), "Unterwegs");
  assert.equal(resolveStepIndex("in_transit"), 1);
  const v = buildTrackingView({ trackingStatus: "transit" }, { hasEvents: true });
  assert.equal(v.heroStatus, "Unterwegs");
  assert.equal(v.stepIndex, 1);
});

// ── 6) out_for_delivery → „In Zustellung", Stufe 2
test("(6) out_for_delivery → In Zustellung, stepIndex 2", () => {
  assert.equal(statusLabelFor("out_for_delivery"), "In Zustellung");
  assert.equal(resolveStepIndex("out_for_delivery"), 2);
  const v = buildTrackingView({ trackingStatus: "out_for_delivery" }, { hasEvents: true });
  assert.equal(v.heroStatus, "In Zustellung");
  assert.equal(v.stepIndex, 2);
});

// ── 7) unbekannter Status → sicherer Fallback, Stufe 0
test("(7) unbekannter Status → statusLabel null, stepIndex 0, nie Zugestellt", () => {
  assert.equal(statusLabelFor("wibble"), null);
  assert.equal(resolveStepIndex("wibble"), 0);
  const v = buildTrackingView({ trackingStatus: "wibble", trackingNumber: "X1" }, { hasEvents: false });
  assert.equal(v.isDelivered, false);
  assert.equal(v.stepIndex, 0);
  assert.notEqual(v.heroStatus, "Zugestellt");
});

// ── 8) Envelope-Werte success/ok/completed dürfen NIEMALS „Zugestellt" erzeugen
test("(8) Envelope-Werte success/ok/completed → nie Zugestellt / nie Stufe 3", () => {
  for (const env of ["success", "ok", "completed", "SUCCESS", "Success"]) {
    // als reiner Statuswert:
    assert.equal(statusLabelFor(env), null, `${env}: kein Label`);
    assert.equal(resolveStepIndex(env), 0, `${env}: Stufe 0`);
    // als Envelope im Result (tracking.status) — darf die Sicht nicht steuern:
    const v = buildTrackingView({ tracking: { status: env, data: { steps: [] } }, trackingNumber: "N1" }, { hasEvents: false });
    assert.equal(v.isDelivered, false, `${env}: nicht delivered`);
    assert.notEqual(v.heroStatus, "Zugestellt", `${env}: Hero nicht Zugestellt`);
    assert.notEqual(v.stepIndex, 3, `${env}: nicht Stufe 3`);
  }
});

// ── 9) echte Delivered-Sendung bleibt korrekt delivered (auch neben Envelope + mit Events)
test("(9) echte Delivered-Sendung bleibt Zugestellt/Stufe 3", () => {
  const result = {
    trackingStatus: "delivered", tracking: null,
    trackingLegs: [{ carrier: "UPS", status: "delivered",
      events: [{ status: "delivered", description: "Zugestellt", location: null, dateTime: { date: "2026-07-10", time: "10:10" } }] }],
  };
  const v = buildTrackingView(result, { hasEvents: true });
  assert.equal(v.isDelivered, true);
  assert.equal(v.heroStatus, "Zugestellt");
  assert.equal(v.stepIndex, 3);
  // delivered bleibt auch bei AUSNAHMSWEISE leerer Eventliste sichtbar:
  const vEmpty = buildTrackingView({ trackingStatus: "delivered" }, { hasEvents: false });
  assert.equal(vEmpty.heroStatus, "Zugestellt");
  assert.equal(vEmpty.stepIndex, 3);
});

// ── 10) Neue Suche setzt altes Resultat weiterhin zurück (setResult(null) in track())
test("(10) track() setzt result vor dem fetch zurück (kein Stale-Ergebnis)", () => {
  const src = readFileSync(join(__dirname, "TrackingPage.jsx"), "utf8");
  const trackFn = src.slice(src.indexOf("const track = async"), src.indexOf("const [searchParams]"));
  const resetIdx = trackFn.indexOf("setResult(null)");
  // Seit dem Premium-Redesign (Kundenbereich-Demo) läuft die öffentliche Abfrage über apiFetch — derselbe Abruf,
  // ohne Zeitlimit; in der Demo beantwortet ihn die Datenquelle des Browsers.
  const fetchIdx = trackFn.search(/await (api)?[fF]etch\(/);
  assert.ok(resetIdx > 0, "setResult(null) muss im track-Handler vorhanden sein");
  assert.ok(fetchIdx > resetIdx, "setResult(null) muss VOR dem fetch stehen (altes Ergebnis verworfen)");
  // Dieselbe laufende Nummer startet nichts Neues, und nach dem Abruf setzt allein die aktuelle Anfrage den Zustand.
  assert.match(trackFn, /laufend\.current\?\.key === trackingKey\) return;/);
  assert.match(trackFn, /signal: anfrage\.controller\.signal/);
  assert.match(trackFn, /if \(laufend\.current !== anfrage\) return;/);
  assert.doesNotMatch(trackFn.slice(fetchIdx), /set(Result|Error|Loading|SearchedKey)\(/, "nach dem Abruf wird an der Anfrage vorbei Zustand gesetzt");
});

// ── Zusätzliche Härtung: undelivered darf NICHT als delivered (Stufe 3) gelten
test("(H) undelivered → Nicht zustellbar, stepIndex 0 (kein Substring-Treffer auf 'delivered')", () => {
  assert.equal(statusLabelFor("undelivered"), "Nicht zustellbar");
  assert.equal(resolveStepIndex("undelivered"), 0);
  assert.equal(buildTrackingView({ trackingStatus: "undelivered" }, { hasEvents: true }).stepIndex, 0);
});

test("(H2) nur exakte Standwerte: ein Satz, der eine Stufe nur erwähnt, ergibt keine Stufe und kein Label", () => {
  for (const satz of ["nicht zugestellt", "not delivered", "partially delivered", "teilweise zugestellt", "wird heute zugestellt",
    "zugestellt", "in transit", "nicht unterwegs", "returned to sender", "constructor", "toString", "hasOwnProperty"]) {
    assert.equal(resolveStepIndex(satz), 0, satz);
    assert.equal(statusLabelFor(satz), null, satz);
    // Meldungen liegen vor, ihr Stand ist unbekannt: keine Stufe, auch nicht die erste.
    const v = buildTrackingView({ trackingStatus: satz, trackingNumber: "1Z" }, { hasEvents: true });
    assert.deepEqual([v.heroStatus, v.isDelivered, v.stepIndex, v.problem], ["Meldungen des Versanddienstleisters", false, -1, false], satz);
  }
  assert.equal(resolveStepIndex(" Delivered "), 3);
});

const sicht = (over, hasEvents) => {
  const v = buildTrackingView({ trackingNumber: "1Z", liveTracking: true, ...over }, { hasEvents });
  return [v.heroStatus, v.stepIndex, v.problem];
};

test("(F1) Meldungen ohne benennbaren Stand: nie „Daten übermittelt“, keine geratene Stufe", () => {
  for (const s of ["unknown", null, undefined, ""]) assert.deepEqual(sicht({ trackingStatus: s }, true), ["Meldungen des Versanddienstleisters", -1, false], String(s));
  assert.deepEqual(sicht({ trackingStatus: "pending" }, true), ["Daten übermittelt", 0, false], "„In Vorbereitung“ ist ein benannter Stand");
  for (const hasEvents of [true, false]) assert.deepEqual(sicht({ trackingStatus: "expired" }, hasEvents), ["Keine neuen Meldungen", -1, false]);
});

test("(F2) der Stand des Servers gilt auch ohne Ereignisse — bei einer Störung kein Rückschritt", () => {
  for (const liveTracking of [true, false]) {
    assert.deepEqual(sicht({ trackingStatus: "in_transit", liveTracking }, false), ["Unterwegs", 1, false]);
    assert.deepEqual(sicht({ trackingStatus: "exception", liveTracking }, false), ["Ausnahme", -1, true]);
    assert.deepEqual(sicht({ trackingStatus: "delivered", liveTracking }, false), ["Zugestellt", 3, false]);
    assert.deepEqual(sicht({ trackingStatus: "pending", liveTracking }, false), ["Daten übermittelt", 0, false]);
  }
});

test("(F3) weder Stand noch Ereignisse: erreichbar „Daten übermittelt“, bei einer Störung „Stand derzeit nicht abrufbar“", () => {
  for (const s of ["unknown", null, "wibble"]) {
    assert.deepEqual(sicht({ trackingStatus: s }, false), ["Daten übermittelt", 0, false]);
    assert.deepEqual(sicht({ trackingStatus: s, liveTracking: false }, false), ["Stand derzeit nicht abrufbar", -1, false]);
  }
  assert.equal(sicht({ trackingStatus: null, trackingNumber: null }, false)[0], "Tracking noch nicht verfügbar");
});

test("(F4) jeder Kopf hat einen Satz; „Zugestellt“ spricht nur von dieser Trackingnummer", () => {
  for (const [over, hasEvents] of [[{ trackingStatus: "unknown" }, true], [{ trackingStatus: "expired" }, true], [{ trackingStatus: null, liveTracking: false }, false]]) {
    const { heroDesc } = buildTrackingView({ trackingNumber: "1Z", ...over }, { hasEvents });
    assert.ok(heroDesc && heroDesc.endsWith("."), JSON.stringify(over));
  }
  assert.equal(buildTrackingView({ trackingNumber: "1Z", trackingStatus: "delivered" }, {}).heroDesc, "Zu dieser Trackingnummer ist die Zustellung gemeldet.");
});

test("(Z) Zeit im Kopf: unter „Zugestellt“ zählen nur Ereignisse, die der Server als Zustellung ausweist", () => {
  const zustellung = { status: "delivered", description: "DELIVERED" }, scan = { status: "in_transit", description: "Zugestellt" }, ohneStand = { status: null, description: "Zugestellt" };
  const legs = [{ key: "leg-0", carrier: "UPS", events: [zustellung, scan, ohneStand] }];
  assert.deepEqual(heroTimeLegs(legs, true).map((l) => l.events), [[zustellung]]);
  assert.equal(heroTimeLegs(legs, false), legs, "vor der Zustellung zählen alle Ereignisse");
  assert.deepEqual(heroTimeLegs([{ events: [scan, ohneStand] }], true)[0].events, []);
  assert.deepEqual(heroTimeLegs(null, true), []);
});

// ── Struktur: genau vier Stufen, korrekte Reihenfolge
test("(S) STATUS_STEPS: vier Stufen in korrekter Reihenfolge", () => {
  assert.deepEqual(STATUS_STEPS, ["Daten übermittelt", "Unterwegs", "In Zustellung", "Zugestellt"]);
});
