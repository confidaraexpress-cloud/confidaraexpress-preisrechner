// Warten auf einen Buchungsplatz (utils/bookingQueue.mjs): Wiederholt wird NUR nach „kein Platz frei“ — nach jeder Antwort,
// hinter der eine Bestellung stehen kann, bleibt es bei genau einer Anfrage.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOOK_FEHLER, mapBookThrownError } from "./bookingErrors.mjs";
import {
  ANGENOMMEN_NACH_MS, bucheSobaldPlatzFrei, istKeinPlatzFrei, KEIN_PLATZ_CODE, pauseMs, wartesteuerung, WARTEN_HOECHSTENS_MS, WARTEN_TEXT,
} from "./bookingQueue.mjs";

const VOLL = { r: { status: 503 }, d: { code: KEIN_PLATZ_CODE, retryAfterSeconds: 5 } };
const GEBUCHT = { r: { status: 201, ok: true }, d: { id: 1 } };

/** Steuerung ohne echte Wartezeit; `inPause(n)` läuft in der n-ten Pause, `dauer(ms, n)` lässt die Uhr weiterlaufen. */
function aufbau({ antworten, inPause = () => {}, uhrSprung = (ms) => ms, online, nochDa }) {
  const steuerung = wartesteuerung();
  const z = { aufrufe: 0, pausen: [], phasen: [], jetzt: 0, steuerung };
  const schnell = {
    get ende() { return steuerung.ende; },
    async pause(ms) { z.pausen.push(ms); z.jetzt += uhrSprung(ms, z.pausen.length); await inPause(z.pausen.length, steuerung); },
  };
  z.lauf = () => bucheSobaldPlatzFrei(async () => {
    const a = antworten[Math.min(z.aufrufe++, antworten.length - 1)];
    if (typeof a === "function") return a(z);
    if (a instanceof Error) throw a;
    return a;
  }, { steuerung: schnell, onPhase: (p) => z.phasen.push(p), jetzt: () => z.jetzt, zufall: () => 0.5, ...(online && { online: () => online(z) }), ...(nochDa && { nochDa: () => nochDa(z) }) });
  return z;
}

test("Q1 — kein Platz, kein Platz, gebucht: drei Anfragen, danach Schluss", async () => {
  const z = aufbau({ antworten: [VOLL, VOLL, GEBUCHT] });
  const e = await z.lauf();
  assert.deepEqual([z.aufrufe, e.d, e.ende, z.pausen, z.phasen], [3, { id: 1 }, null, [5000, 5000], ["wartet", "wartet"]]);
});

test("Q2 — jede andere Antwort beendet sofort: genau EINE Anfrage", async () => {
  for (const [name, a] of Object.entries({
    "503 ohne Code": { r: { status: 503 }, d: { error: "Service Unavailable" } },
    "503 unlesbar (HTML des Proxys)": { r: { status: 503 }, d: null },
    "503 mit anderem Code": { r: { status: 503 }, d: { code: "PROVIDER_UNAVAILABLE" } },
    "503 mit ähnlichem Code": { r: { status: 503 }, d: { code: "BOOKING_CAPACITY" } },
    "502": { r: { status: 502 }, d: null },
    "504": { r: { status: 504 }, d: null },
    "500 mit dem Code": { r: { status: 500 }, d: { code: KEIN_PLATZ_CODE } },
    "202 offener Ausgang": { r: { status: 202 }, d: { code: "BOOKING_PENDING" } },
    "409 Buchung läuft": { r: { status: 409 }, d: { code: "BOOKING_IN_PROGRESS" } },
    "429": { r: { status: 429 }, d: { error: "x", retryAfterSeconds: 5 } },
    "gebucht": GEBUCHT,
  })) {
    const z = aufbau({ antworten: [a] });
    const e = await z.lauf();
    assert.deepEqual([z.aufrufe, z.pausen.length, e.ende], [1, 0, null], name);
    assert.equal(e.r, a.r, name);
  }
});

test("Q3 — Zeitlimit und Verbindungsabbruch gehen an die Seite, auch nach einer Wartezeit", async () => {
  for (const antworten of [[new Error("timeout")], [VOLL, new Error("timeout")]]) {
    const z = aufbau({ antworten });
    await assert.rejects(z.lauf(), /timeout/);
    assert.equal(z.aufrufe, antworten.length, "nach dem Abbruch wird nie erneut gesendet");
  }
});

test("Q3b — bricht die Verbindung NACH einer Wartezeit ab, sagt die Seite das — nicht „entgegengenommen“; ohne Wartezeit bleibt alles wie bisher", async () => {
  const vorher = await aufbau({ antworten: [new Error("timeout")] }).lauf().catch((e) => e);
  assert.equal(vorher.nachWarten, undefined);
  assert.equal(mapBookThrownError(vorher), BOOK_FEHLER.PRUEFUNG_LAEUFT);
  const danach = await aufbau({ antworten: [VOLL, new TypeError("Failed to fetch")] }).lauf().catch((e) => e);
  assert.equal(danach.cause.message, "Failed to fetch");
  assert.equal(mapBookThrownError(danach), BOOK_FEHLER.WARTEN_UNTERBROCHEN);
  assert.match(BOOK_FEHLER.WARTEN_UNTERBROCHEN.message, /NICHT erneut ab, auch nicht über ein neues Angebot/);
  assert.doesNotMatch(BOOK_FEHLER.WARTEN_UNTERBROCHEN.message, /entgegengenommen|nichts beauftragt/);
  // Lief die erneute Anfrage länger, war sie angenommen: es gilt der übliche Text (Zeitlimit nach 150 s).
  for (const [ms, soll] of [[ANGENOMMEN_NACH_MS - 1, "WARTEN_UNTERBROCHEN"], [ANGENOMMEN_NACH_MS, "PRUEFUNG_LAEUFT"], [150000, "PRUEFUNG_LAEUFT"]]) {
    const e = await aufbau({ antworten: [VOLL, (s) => { s.jetzt += ms; throw new Error("timeout"); }] }).lauf().catch((x) => x);
    assert.equal(mapBookThrownError(e), BOOK_FEHLER[soll], `Abbruch nach ${ms} ms`);
  }
  assert.equal(BOOK_FEHLER.WARTEN_UNTERBROCHEN.retryable, false);
});

test("Q3c — ohne Verbindung wird nicht gesendet, sondern weiter gewartet; Abbruch und Obergrenze gelten auch dann", async () => {
  const z = aufbau({ antworten: [VOLL, GEBUCHT], online: (s) => s.pausen.length === 0 || s.pausen.length >= 4 });
  const e = await z.lauf();
  assert.deepEqual([z.aufrufe, z.pausen.length, e.ende, e.d], [2, 4, null, { id: 1 }]);
  const beendet = aufbau({ antworten: [VOLL, GEBUCHT], online: (s) => s.pausen.length === 0, inPause: (n, s) => { if (n === 3) s.beenden(); } });
  assert.deepEqual([(await beendet.lauf()).ende, beendet.aufrufe], ["beendet", 1]);
  const nieWieder = aufbau({ antworten: [VOLL, GEBUCHT], online: (s) => s.pausen.length === 0 });
  assert.deepEqual([(await nieWieder.lauf()).ende, nieWieder.aufrufe], ["ohneVerbindung", 1]);
  const vonAnfang = aufbau({ antworten: [GEBUCHT], online: () => false });
  assert.deepEqual([(await vonAnfang.lauf()).ende, vonAnfang.aufrufe], ["ohneVerbindung", 0], "offline geht auch die erste Anfrage nicht hinaus");
});

test("Q3d — hat der Kunde die Buchungsseite verlassen, wird nichts mehr gesendet, auch wenn sie noch im Dokument steht", async () => {
  const z = aufbau({ antworten: [VOLL, GEBUCHT], nochDa: () => false });
  assert.deepEqual([(await z.lauf()).ende, z.aufrufe], ["beendet", 1]);
});

test("Q4 — „Nicht weiter warten“ und Verlassen in der Pause: kein weiterer Aufruf", async () => {
  for (const [tun, ende] of [["beenden", "beendet"], ["verlassen", "verlassen"]]) {
    const z = aufbau({ antworten: [VOLL], inPause: (n, s) => { if (n === 2) s[tun](); } });
    const e = await z.lauf();
    assert.deepEqual([z.aufrufe, e.ende], [2, ende]);
  }
});

test("Q5 — Beenden während einer laufenden Anfrage: deren Antwort gilt — gebucht bleibt gebucht", async () => {
  const gebucht = aufbau({ antworten: [VOLL, (z) => { z.steuerung.beenden(); return GEBUCHT; }] });
  const e = await gebucht.lauf();
  assert.deepEqual([gebucht.aufrufe, e.ende, e.d], [2, null, { id: 1 }], "eine angenommene Buchung darf nicht als beendet gelten");
  const voll = aufbau({ antworten: [(z) => { z.steuerung.beenden(); return VOLL; }] });
  assert.deepEqual([(await voll.lauf()).ende, voll.aufrufe, voll.pausen.length], ["beendet", 1, 0]);
});

test("Q6 — nach einer Stunde wird nicht mehr gesendet, auch nicht nach dem Aufwecken eines zugeklappten Geräts", async () => {
  assert.equal(WARTEN_HOECHSTENS_MS, 60 * 60 * 1000);
  const lang = aufbau({ antworten: [VOLL] });
  assert.equal((await lang.lauf()).ende, "abgelaufen");
  assert.equal(lang.aufrufe, WARTEN_HOECHSTENS_MS / 5000 + 1);
  const zugeklappt = aufbau({ antworten: [VOLL, GEBUCHT], uhrSprung: () => 3 * 60 * 60 * 1000 });
  const e = await zugeklappt.lauf();
  assert.deepEqual([e.ende, zugeklappt.aufrufe], ["abgelaufen", 1], "eine Buchung, mit der niemand mehr rechnet");
  // Auch eine kürzere Ruhe zählt, obwohl die Stunde längst nicht um ist …
  const mittagspause = aufbau({ antworten: [VOLL, GEBUCHT], uhrSprung: () => 20 * 60 * 1000 });
  assert.deepEqual([(await mittagspause.lauf()).ende, mittagspause.aufrufe], ["abgelaufen", 1]);
  // … ein Tab im Hintergrund nicht: der Browser weckt ihn etwa einmal je Minute, das Warten geht weiter.
  const hintergrund = aufbau({ antworten: [VOLL, VOLL, GEBUCHT], uhrSprung: () => 60 * 1000 });
  assert.deepEqual([(await hintergrund.lauf()).ende, hintergrund.aufrufe], [null, 3]);
});

test("Q6b — vor der ersten Anfrage verlassen oder beendet: es wird gar nichts gesendet", async () => {
  for (const art of ["beenden", "verlassen"]) {
    const a = aufbau({ antworten: [GEBUCHT] });
    a.steuerung[art]();
    assert.deepEqual([(await a.lauf()).ende, a.aufrufe], [a.steuerung.ende, 0], art);
  }
});

test("Q7 — die Pausen streuen um den Hinweis des Servers und bleiben in festen Grenzen", () => {
  assert.deepEqual([pauseMs({ retryAfterSeconds: 5 }, () => 0), pauseMs({ retryAfterSeconds: 5 }, () => 1)], [3000, 7000]);
  assert.equal(pauseMs({ retryAfterSeconds: 10 }, () => 0.5), 10000);
  for (const s of [undefined, null, "x", 0, -1, 9999, Infinity]) assert.equal(pauseMs({ retryAfterSeconds: s }, () => 0.5), 5000, String(s));
  assert.equal(pauseMs(null, () => 0.5), 5000);
  assert.equal(istKeinPlatzFrei(503, "BOOKING_CAPACITY_REACHED"), false);
});

test("Q8 — die echte Pause endet sofort, wenn der Kunde das Warten beendet", async () => {
  const s = wartesteuerung();
  const beginn = Date.now();
  const p = s.pause(60000);
  s.beenden();
  await p;
  await s.pause(60000);
  assert.ok(Date.now() - beginn < 5000);
  assert.equal(s.ende, "beendet");
  s.verlassen();
  assert.equal(s.ende, "verlassen", "Verlassen geht vor: danach ändert die Seite nichts mehr");
});

test("Q9 — Verdrahtung: Verlassen und geänderte Angaben beenden das Warten; die Anzeige behauptet nichts Falsches", () => {
  const seite = readFileSync(new URL("../pages/BookingPage.jsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(seite, /useEffect\(\(\) => \(\) => \{ warteRef\.current\?\.verlassen\(\); \}, \[\]\);/);
  assert.match(seite, /warteRef\.current\?\.beenden\(\); \},\n\s*\[agbAccepted, prohibitedGoodsAccepted, insuranceType, insuranceValue, goodsAreNew, goodsAreFragile, ownPickupBestaetigt\]\);/);
  assert.match(seite, /if \(ende === "verlassen"\) return;/);
  assert.match(seite, /if \(ende === "beendet" \|\| ende === "ohneVerbindung"\) \{\s*setError\(ende === "beendet" \? BOOK_FEHLER\.WARTEN_BEENDET : BOOK_FEHLER\.KEINE_VERBINDUNG\);\s*setLoading\(false\);\s*return;/);
  assert.match(seite, /online: \(\) => navigator\.onLine !== false,\s*nochDa: \(\) => window\.location\.pathname === startadresse,/);
  // Vor der Zulassung liegen Netz und Anmeldung (bis zu 5 s im Andrang): „wird gebucht“ steht erst danach fest.
  assert.ok(ANGENOMMEN_NACH_MS > 5000);
  // Während des Wartens kann gerade eine Anfrage laufen — „nichts beauftragt“ wäre in diesem Moment nicht belegt.
  assert.doesNotMatch(Object.values(WARTEN_TEXT).join(" "), /nichts beauftragt|nichts berechnet|BOOKING_|Anbieter|Server/i);
});
