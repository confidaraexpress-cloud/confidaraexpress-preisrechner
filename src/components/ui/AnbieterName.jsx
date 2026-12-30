import React from "react";
import { anbieterTon } from "../../utils/carrierTon.mjs";

/* Name eines Versanddienstleisters. `farbig` nur im öffentlichen Rechner und in der Demo — dort trägt der Name die
   markennahe Farbe statt eines Logos; angemeldete Bereiche zeigen die Originallogos und den Namen in Textfarbe. */
export function AnbieterName({ name, farbig = false }) {
  const ton = farbig ? anbieterTon(name) : null;
  return ton ? <span className="ce-anbieter" data-anbieter={ton}>{name}</span> : <>{name}</>;
}

/* Derselbe Name innerhalb eines Satzes oder einer Zeile („UPS — Standard“): nur er trägt die Farbe. */
export function AnbieterText({ text, anbieter, farbig = false }) {
  const stelle = farbig && anbieter ? text.indexOf(anbieter) : -1;
  if (stelle < 0) return <>{text}</>;
  return <>{text.slice(0, stelle)}<AnbieterName name={anbieter} farbig />{text.slice(stelle + anbieter.length)}</>;
}
