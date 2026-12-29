import React from "react";
import { ICON_SIZE } from "../ui/Icon";
import { RaumSymbol } from "../ui/RaumSymbol";
import * as MOTIVE from "../ui/raumsymbole.mjs";

/* Navigationssymbol der drei Portale: ein Motiv der gemeinsamen 3D-Familie (raumsymbole.mjs) mit der Klasse nav-sym.
   Ein Motiv hat in allen Navigationen dieselbe Bedeutung (navSymbol.test.mjs). Bewegung beim Zeigen und beim
   Tastaturfokus: styles/symbole.css. Rein dekorativ, den Namen trägt der Text daneben. */
export function NavSymbol({ n, s = ICON_SIZE.lg }) {
  return <RaumSymbol m={MOTIVE[n]} s={s} className="nav-sym" />;
}
