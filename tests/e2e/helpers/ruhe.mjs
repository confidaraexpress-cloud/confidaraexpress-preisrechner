/* Wartet, bis laufende endliche Animationen zu Ende sind — Öffnungsbewegungen, Farbwechsel, Drehungen.
 *
 * Zwei Arten von Animationen enden nie von selbst und dürfen keine Suite aufhalten:
 *   · wiederkehrende (Symbole, Ladeanzeigen): `finished` kommt nicht,
 *   · angehaltene: styles/symbole.css hält Bewegung außerhalb des Sichtfelds und im Hintergrundtab an; eine
 *     einmalige Bewegung bleibt dort mitten im Lauf stehen, und auch ihr `finished` kommt nicht.
 * `page.evaluate` hat kein Zeitlimit: Wer auf `finished` solcher Animationen wartet, wartet für immer. Gezählt wird
 * deshalb nur, was gerade läuft, und höchstens bis zur Frist. Die längste einmalige Bewegung der Oberfläche dauert
 * unter einer Sekunde. Liefert false, wenn danach noch etwas läuft; die Prüfung am Element entscheidet dann selbst.
 */
export function bewegungZuEnde(page, { in: bereich = null, fristMs = 3000 } = {}) {
  return page.evaluate(async ({ bereich, fristMs }) => {
    const laeuft = () => document.getAnimations().some((a) => a.playState === "running"
      && Number.isFinite(a.effect?.getComputedTiming().endTime)
      && (!bereich || a.effect.target?.closest?.(bereich)));
    const ende = performance.now() + fristMs;
    while (laeuft()) {
      if (performance.now() > ende) return false;
      await new Promise((r) => setTimeout(r, 20));
    }
    return true;
  }, { bereich, fristMs });
}

/** Stellt den Tab in den Hintergrund oder zurück; ein unsichtbarer Testbrowser meldet das nicht von selbst. */
export function tabImHintergrund(page, verborgen) {
  return page.evaluate((v) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (v ? "hidden" : "visible") });
    document.dispatchEvent(new Event("visibilitychange"));
  }, verborgen);
}

/**
 * Prüft jede wiederkehrende Bewegung (`data-lebt`) der offenen Seite: Sie läuft im Sichtfeld und steht im
 * Hintergrundtab sowie außerhalb des Sichtfelds. Liefert die Namen der geprüften Elemente; wirft mit Name und Lage.
 */
export async function pruefeRuheregeln(page) {
  const elemente = await page.locator("[data-lebt]:visible").all();
  const geprueft = [];
  for (const element of elemente) {
    const name = await element.evaluate((el) => el.getAttribute("class"));
    // Wartet, bis die Dauerbewegung wie erwartet läuft oder steht.
    const erwarte = async (soll, lage) => {
      const ist = await element.evaluate(async (el, erwartet) => {
        const stand = () => {
          const zustaende = el.getAnimations({ subtree: true })
            .filter((a) => a.effect.getTiming().iterations === Infinity).map((a) => a.playState);
          return zustaende.length === 0 ? "keine Bewegung" : [...new Set(zustaende)].sort().join("+");
        };
        for (let i = 0; i < 100 && stand() !== erwartet; i += 1) await new Promise((r) => setTimeout(r, 20));
        return stand();
      }, soll);
      if (ist !== soll) throw new Error(`${name}, ${lage}: ${ist} statt ${soll}`);
    };
    await element.evaluate((el) => el.scrollIntoView({ block: "center", behavior: "instant" }));
    await erwarte("running", "im Sichtfeld");
    await tabImHintergrund(page, true);
    await erwarte("paused", "Tab im Hintergrund");
    await tabImHintergrund(page, false);
    await erwarte("running", "Tab wieder vorn");
    // Wegscrollen: an das Ende der Seite, das weiter entfernt ist.
    const weg = await element.evaluate((el) => {
      let rahmen = el.parentElement;
      while (rahmen && !(rahmen.scrollHeight > rahmen.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(rahmen).overflowY))) rahmen = rahmen.parentElement;
      rahmen ??= document.scrollingElement;
      const unten = rahmen.scrollHeight - rahmen.clientHeight;
      rahmen.scrollTo({ top: rahmen.scrollTop < unten / 2 ? unten : 0, behavior: "instant" });
      const r = el.getBoundingClientRect();
      return r.bottom < -40 || r.top > innerHeight + 40;
    });
    if (!weg) throw new Error(`${name}: lässt sich nicht aus dem Bild scrollen, die Prüfung braucht ein niedrigeres Fenster`);
    await erwarte("paused", "außerhalb des Sichtfelds");
    geprueft.push(name);
  }
  return geprueft;
}
