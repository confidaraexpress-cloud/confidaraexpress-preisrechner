import React from "react";
import { gruppen, stufeFuer, STUFEN_NAME } from "./raumsymbole.mjs";

/* 3D-Symbol der gemeinsamen Familie (raumsymbole.mjs). `m` ist das Motiv, `s` die Kantenlänge in Pixeln; daraus folgt
   die Detailstufe. Farben und Bewegung stehen in styles/symbole.css. Ohne `title` dekorativ, der Text daneben trägt den
   Namen. `lebt` lässt das Symbol ruhig wiederkehrend bewegen, `licht` legt einen Lichtlauf über seine Teile. */
export function RaumSymbol({ m, s = 24, title, lebt = false, licht = false, className = "", innenRef }) {
  const stufe = stufeFuer(s);
  const teile = gruppen(m, stufe);
  return (
    <svg
      ref={innenRef}
      className={`rs rs--${m.name}${className ? ` ${className}` : ""}`}
      data-stufe={STUFEN_NAME[stufe]}
      data-lebt={lebt ? "" : undefined}
      width={s}
      height={s}
      viewBox={m.rahmen[stufe]}
      focusable="false"
      {...(title ? { role: "img", "aria-label": title } : { "aria-hidden": "true" })}
    >
      {teile.map((g, i) => (
        <g key={i} className={`rs-t rs-t${g.teil}`}>
          {g.flaechen.map(([rolle, pfad], k) => <path key={k} className={`rs-${rolle}`} d={pfad} />)}
          {licht && g.teil > 0 && (
            <g className={`rs-lauf rs-lauf${g.teil}`}>
              {g.flaechen.filter(([rolle]) => rolle[0] !== "z" && rolle !== "s").map(([, pfad], k) => <path key={k} d={pfad} />)}
            </g>
          )}
        </g>
      ))}
    </svg>
  );
}
