// Setzt die 3D-Symbole in das statische Seitengerüst ein (Build und Entwicklungsserver, vite.preisrechner.config.js).
//
// Im HTML steht nur ein Platzhalter: <!-- symbol: tarifvergleich 56 -->, optional mit „lebt“ für ein ruhig bewegtes
// Symbol. Die Zeichnung kommt aus derselben Quelle wie im Kundenbereich (raumsymbole.mjs) — es gibt keine Kopie, die
// abweichen könnte. Ein unbekanntes Motiv bricht den Build ab, statt eine leere Stelle auszuliefern.
import * as MOTIVE from "../src/components/ui/raumsymbole.mjs";

const PLATZHALTER = /<!-- symbol: ([A-Za-z]+) (\d+)( lebt)? -->/g;

export function setzeSymboleEin(html) {
  const fertig = html.replace(PLATZHALTER, (_alles, name, px, lebt) => {
    const motiv = Object.hasOwn(MOTIVE, name) ? MOTIVE[name] : null;
    if (!motiv || typeof motiv.flaechen !== "function") throw new Error(`Seitengerüst: Symbol „${name}“ gibt es nicht`);
    return MOTIVE.symbolMarkup(motiv, Number(px), { lebt: Boolean(lebt) });
  });
  if (/<!--\s*symbol\b/i.test(fertig)) throw new Error("Seitengerüst: unlesbarer Symbol-Platzhalter");
  return fertig;
}

export const symboleImSeitengeruest = {
  name: "preisrechner-symbole",
  transformIndexHtml: { order: "pre", handler: setzeSymboleEin },
};
