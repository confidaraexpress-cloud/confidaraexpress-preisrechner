import React from "react";
import { createPortal } from "react-dom";
import { NachtkartenLichter } from "../components/ui/NachtkartenLichter.jsx";
import { useLebendig } from "../hooks/useLebendig.js";
import { KARTE_VB, kartenStrecke } from "../utils/nachtkarteRoute.mjs";

// ── Die Strecken auf der Nachtkarte (Konzept A) ──────────────────────────────
// Ohne Eingabe liegen fünf leise Beispielstrecken ab Stuttgart auf der Karte des Seitengerüsts (#pc-hero-map-canvas); ein
// Lichtimpuls läuft reihum über sie, dazwischen ruht die Karte. Sobald Absender und Empfänger je eine PLZ oder einen Ort
// tragen, treten sie zurück: Die eigene Strecke zeichnet sich einmal neu (Schlüssel), der Impuls läuft danach
// wiederkehrend über sie. Ein Ortsname der Eingabe erscheint nur bei genau bekanntem Ort (utils/nachtkarteRoute.mjs).
//
// Rein dekorativ (aria-hidden): die Angaben stehen im Formular. Lichter und Impuls hängen gemeinsam an data-lebt und sind
// anhaltbar; die einmalige Zeichnung liegt bewusst außerhalb, sonst bliebe die Linie angehalten unsichtbar. Bei
// reduzierter Bewegung stehen die Linien still (public-calculator.css).
const VIEWBOX = `${KARTE_VB.x} ${KARTE_VB.y} ${KARTE_VB.w} ${KARTE_VB.h}`;
const lage = (p) => ({ left: `${p.left}%`, top: `${p.top}%` });
const stuetzStil = (punkte) => Object.fromEntries(punkte.flatMap((p, i) => [[`--pc-l${i}x`, `${p.x}px`], [`--pc-l${i}y`, `${p.y}px`]]));

// Reihenfolge des Impulses, nicht der Lage: aufeinanderfolgende Strecken liegen weit auseinander.
const RUHE_STRECKEN = [["FR", "Paris"], ["PL", "Warschau"], ["IT", "Mailand"], ["DK", "Kopenhagen"], ["AT", "Wien"]]
  .map(([land, ort]) => kartenStrecke({ from_country: "DE", from_city: "Stuttgart", to_country: land, to_city: ort }))
  .filter(Boolean);
/** Wo der Name eines Beispielziels steht: südlich des Starts darunter, sonst neben dem Ort auf der abgewandten Seite. */
const namensLage = ({ von, nach }) => {
  if (nach.top - von.top > Math.abs(nach.left - von.left)) return " pc-ruhe-name--unten";
  return nach.left < von.left ? " pc-ruhe-name--links" : "";
};
// Ein Umlauf dauert 15 s (public-calculator.css): alle 3 s eine Beispielstrecke, alle 5 s die eigene.
const RUHE_ABSTAND_S = 3;
const EIGENE_STARTS_S = [4, 9, 14];

const Licht = ({ className, licht, start }) => (
  <g className={className} style={{ ...stuetzStil(licht), ...(start === undefined ? {} : { "--pc-start": `${start}s` }) }}>
    <circle r="9" className="pc-route-licht-schein" />
    <circle r="2.6" className="pc-route-licht-kern" />
  </g>
);

export function NachtkartenRoute({ host, form }) {
  const lebendig = useLebendig();
  if (!host) return null;
  const strecke = kartenStrecke(form);
  const vonLinks = strecke && strecke.von.left <= strecke.nach.left;
  return createPortal(
    <>
      <div className="pc-karte-leben" data-lebt="" ref={lebendig} aria-hidden="true">
        <NachtkartenLichter className="pc-karte-lichter" />
        <svg className="pc-ruhe-strecken" viewBox={VIEWBOX} focusable="false">
          <defs>
            <radialGradient id="pc-route-licht-schein">
              <stop offset="0" className="pc-route-licht-stop-kern" />
              <stop offset="1" className="pc-route-licht-stop-rand" />
            </radialGradient>
          </defs>
          {!strecke && RUHE_STRECKEN.map((s) => <path key={s.schluessel} className="pc-ruhe-linie" d={s.pfad} />)}
          {!strecke && RUHE_STRECKEN.map((s, i) => (
            <g key={s.schluessel}>
              <circle className="pc-ruhe-ring" cx={s.nach.x} cy={s.nach.y} r="6" style={{ "--pc-start": `${i * RUHE_ABSTAND_S}s` }} />
              <circle className="pc-ruhe-ort" cx={s.nach.x} cy={s.nach.y} r="2.6" />
              <Licht className="pc-impuls" licht={s.licht} start={i * RUHE_ABSTAND_S} />
            </g>
          ))}
          {!strecke && RUHE_STRECKEN.length > 0 && (
            <circle className="pc-ruhe-ort pc-ruhe-ort--start" cx={RUHE_STRECKEN[0].von.x} cy={RUHE_STRECKEN[0].von.y} r="4" />
          )}
          {strecke && strecke.licht.length > 0 && EIGENE_STARTS_S.map((start) => (
            <Licht key={`${strecke.schluessel}-${start}`} className="pc-impuls pc-impuls--eigen" licht={strecke.licht} start={start} />
          ))}
        </svg>
        {!strecke && RUHE_STRECKEN.length > 0 && (
          <span className="pc-ruhe-name pc-ruhe-name--start" style={lage(RUHE_STRECKEN[0].von)}>{RUHE_STRECKEN[0].von.name}</span>
        )}
        {!strecke && RUHE_STRECKEN.map((s) => (
          <span key={s.schluessel} className={`pc-ruhe-name${namensLage(s)}`} style={lage(s.nach)}>
            {s.nach.name}
          </span>
        ))}
      </div>
      {strecke && (
        <div className="pc-route-overlay" key={strecke.schluessel} aria-hidden="true">
          <svg className="pc-route-svg" viewBox={VIEWBOX} focusable="false">
            <path className="pc-route-halo" d={strecke.pfad} pathLength="1" />
            <path className="pc-route-line" d={strecke.pfad} pathLength="1" />
            {strecke.licht.length > 0 && <Licht className="pc-route-licht" licht={strecke.licht} />}
          </svg>
          <span className="pc-route-dot pc-route-dot--start" style={lage(strecke.von)} />
          <span className="pc-route-dot pc-route-dot--ziel" style={lage(strecke.nach)} />
          {strecke.von.name && (
            <span className={`pc-route-name${vonLinks ? " pc-route-name--links" : ""}`} style={lage(strecke.von)}>{strecke.von.name}</span>
          )}
          {strecke.nach.name && (
            <span className={`pc-route-name${vonLinks ? "" : " pc-route-name--links"}`} style={lage(strecke.nach)}>{strecke.nach.name}</span>
          )}
        </div>
      )}
    </>,
    host,
  );
}
