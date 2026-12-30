import React from "react";
import { DEMO_TEXTE, DEMO_ZIELE } from "./demoModus.mjs";

/* Die Demo-Leiste: auf jeder Seite der Demo am unteren Rand. Sie sagt, was hier gilt (Beispieldaten, alles
   simuliert), und bietet die zwei Wege hinaus — registrieren oder die Demo beenden. Beide sind echte Links, also
   neue Seitenladungen: die Demo-Welt endet damit vollständig. Auf dem Telefon stehen die kurzen Beschriftungen. */
export function DemoLeiste() {
  return (
    <aside className="demo-leiste" aria-label="Hinweis zur Demo" role="note">
      <div className="demo-leiste-innen">
        <p className="demo-leiste-text">
          <span className="demo-leiste-marke"><span>Demo<span className="demo-leiste-daten">{DEMO_TEXTE.leiste.slice("Demo".length)}</span></span></span>
          <span className="demo-leiste-zusatz">{DEMO_TEXTE.leisteZusatz}</span>
        </p>
        <div className="demo-leiste-aktionen">
          <a className="demo-leiste-knopf demo-leiste-knopf--primaer" aria-label={DEMO_TEXTE.registrieren} href={DEMO_ZIELE.registrieren}>
            <span className="demo-leiste-lang">{DEMO_TEXTE.registrieren}</span>
            <span className="demo-leiste-kurz">{DEMO_TEXTE.registrierenKurz}</span>
          </a>
          <a className="demo-leiste-knopf" aria-label={DEMO_TEXTE.beenden} href={DEMO_ZIELE.preisrechner}>
            <span className="demo-leiste-lang">{DEMO_TEXTE.beenden}</span>
            <span className="demo-leiste-kurz">{DEMO_TEXTE.beendenKurz}</span>
          </a>
        </div>
      </div>
    </aside>
  );
}

export default DemoLeiste;
