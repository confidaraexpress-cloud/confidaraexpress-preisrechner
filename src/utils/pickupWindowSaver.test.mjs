import { test } from "node:test";
import assert from "node:assert/strict";
import { pickupWindowSaver } from "./pickupWindowSaver.mjs";

const auftrag = (von, bis, offerId = "a1") => ({ ceShipmentId: 7, offerId, pickupTimeFrom: von, pickupTimeUntil: bis });
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

/** Ein Server, dessen Antworten der Test einzeln freigibt. */
function server() {
  const anfragen = [];
  return {
    anfragen,
    speichere: (a) => new Promise((fertig, fehler) => {
      anfragen.push({ zeiten: `${a.pickupTimeFrom}-${a.pickupTimeUntil}`, ok: () => fertig({ ok: true }), abgelehnt: () => fertig({ ok: false }), weg: () => fehler(new Error("Netz")) });
    }),
  };
}
const sofortOk = (liste) => async (a) => { liste.push(`${a.pickupTimeFrom}-${a.pickupTimeUntil}`); return { ok: true }; };

test("S1 — mehrere Schritte am Regler: nach der Ruhe geht genau die letzte Auswahl hinaus", async () => {
  const gesendet = [], status = [];
  const s = pickupWindowSaver(sofortOk(gesendet), { verzoegerungMs: 20, onStatus: (x) => status.push(x) });
  s.setze(auftrag("10:00", "17:00")); s.setze(auftrag("10:15", "17:00")); s.setze(auftrag("10:30", "17:00"));
  assert.deepEqual(gesendet, [], "nicht vor der Ruhe");
  await warte(60);
  assert.deepEqual(gesendet, ["10:30-17:00"]);
  assert.deepEqual(status, ["saving", "saved"]);
});

test("S2 — DER BEFUND: sofort() sendet, was noch in der Ruhezeit liegt, und die Uhr sendet es nicht noch einmal", async () => {
  const gesendet = [];
  const s = pickupWindowSaver(sofortOk(gesendet), { verzoegerungMs: 30 });
  s.setze(auftrag("12:00", "15:00"));
  assert.equal(await s.sofort(), true);
  assert.deepEqual(gesendet, ["12:00-15:00"]);
  await warte(60);
  assert.equal(gesendet.length, 1);
});

test("S3 — ohne Auswahl oder mit bestätigtem Stand: keine Anfrage, sofort() ist sofort wahr", async () => {
  const gesendet = [];
  const s = pickupWindowSaver(sofortOk(gesendet), { verzoegerungMs: 5 });
  assert.equal(await s.sofort(), true);
  s.setze(auftrag("12:00", "15:00")); await s.sofort();
  s.setze(auftrag("12:00", "15:00"));
  assert.equal(await s.sofort(), true);
  await warte(20);
  assert.equal(gesendet.length, 1);
});

test("S4 — nie zwei Anfragen zugleich: eine Auswahl während des Speicherns geht danach hinaus und gewinnt", async () => {
  const srv = server();
  const s = pickupWindowSaver(srv.speichere, { verzoegerungMs: 5 });
  s.setze(auftrag("10:00", "14:00"));
  const ergebnis = s.sofort();
  s.setze(auftrag("11:00", "15:00")); s.setze(auftrag("12:00", "16:00"));
  await warte(20);
  assert.equal(srv.anfragen.length, 1, "die zweite wartet auf die erste");
  srv.anfragen[0].ok(); await warte(5);
  assert.deepEqual(srv.anfragen.map((a) => a.zeiten), ["10:00-14:00", "12:00-16:00"], "der Zwischenstand entfällt");
  srv.anfragen[1].ok();
  assert.equal(await ergebnis, true, "sofort() meldet erst, wenn der LETZTE Stand steht");
});

test("S5 — abgelehnt oder keine Antwort: false; der nächste Aufruf versucht denselben Stand erneut", async () => {
  for (const art of ["abgelehnt", "weg"]) {
    const srv = server(), status = [];
    const s = pickupWindowSaver(srv.speichere, { onStatus: (x) => status.push(x) });
    s.setze(auftrag("12:00", "15:00"));
    const erster = s.sofort(); srv.anfragen[0][art]();
    assert.equal(await erster, false, art);
    assert.deepEqual(status, ["saving", "error"]);
    const zweiter = s.sofort(); srv.anfragen[1].ok();
    assert.equal(await zweiter, true, art);
  }
});

test("S6 — nach einem Fehler gilt der Stand als unbekannt: auch die vorher bestätigte Auswahl wird erneut gesendet", async () => {
  const srv = server();
  const s = pickupWindowSaver(srv.speichere);
  s.setze(auftrag("10:00", "14:00")); let p = s.sofort(); srv.anfragen[0].ok(); await p;
  s.setze(auftrag("12:00", "16:00")); p = s.sofort(); srv.anfragen[1].weg(); await p;
  s.setze(auftrag("10:00", "14:00")); p = s.sofort();
  assert.equal(srv.anfragen.length, 3, "der Server könnte 12:00–16:00 gespeichert haben");
  srv.anfragen[2].ok(); assert.equal(await p, true);
});

test("S7 — scheitert ein überholter Stand, zählt nur das Ergebnis des letzten", async () => {
  const srv = server();
  const s = pickupWindowSaver(srv.speichere);
  s.setze(auftrag("10:00", "14:00")); const p = s.sofort();
  s.setze(auftrag("12:00", "16:00"));
  srv.anfragen[0].weg(); await warte(5);
  srv.anfragen[1].ok();
  assert.equal(await p, true);
});

test("S8 — dieselben Zeiten an einem anderen Angebot sind ein anderer Stand; null verwirft Ausstehendes", async () => {
  const gesendet = [];
  const s = pickupWindowSaver(sofortOk(gesendet), { verzoegerungMs: 10 });
  s.setze(auftrag("12:00", "15:00", "a1")); await s.sofort();
  s.setze(auftrag("12:00", "15:00", "b2")); await s.sofort();
  assert.equal(gesendet.length, 2);
  s.setze(auftrag("13:00", "16:00", "b2")); s.setze(null);
  await warte(30);
  assert.equal(await s.sofort(), true);
  assert.equal(gesendet.length, 2);
});
