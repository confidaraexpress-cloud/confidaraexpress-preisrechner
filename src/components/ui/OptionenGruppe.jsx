import React, { useId, useState } from "react";
import { Werte } from "./Werte";

/* Aufklappbare Gruppe für selten genutzte Optionen auf schmalen Bildschirmen (bis 860 px). Ab 861 px ist der Kopf
   ausgeblendet und der Inhalt steht offen da (kunde-arbeit.css) — es gibt keine zweite Darstellung und keine
   Abfrage der Breite im Code.

   Zugeklappt sagt der Kopf in Worten, was vom Standard abweicht: Eine gesetzte Einschränkung bleibt sichtbar, ohne die
   Gruppe zu öffnen. `erzwungen` hält sie offen, solange ein Feld darin geprüft werden muss — eine Fehlermeldung steht
   nie in einer geschlossenen Gruppe. Der Inhalt bleibt im DOM; Werte und Schalter liegen weiter beim Aufrufer. */
export function OptionenKopf({ titel, abweichungen = [], leerText, offen, onToggle, inhaltId = undefined, pruefen = false, innenRef = undefined, onMouseDown = undefined }) {
  const kurz = abweichungen.filter(Boolean);
  return (
    <button ref={innenRef} type="button" className="ce-optgruppe-kopf" aria-expanded={offen} aria-controls={inhaltId}
            data-abweichung={kurz.length > 0 ? "true" : undefined} data-pruefen={pruefen ? "true" : undefined} onMouseDown={onMouseDown} onClick={onToggle}>
      <span className="ce-optgruppe-text">
        <span className="ce-optgruppe-titel">{titel}</span>
        <span className="ce-optgruppe-kurz">
          {pruefen ? "Bitte Angaben prüfen" : kurz.length > 0 ? <Werte>{kurz.join(", ")}</Werte> : leerText}
        </span>
      </span>
      <span className="ce-optgruppe-klappe" aria-hidden="true" />
    </button>
  );
}

export function OptionenGruppe({ titel, abweichungen, leerText, erzwungen = false, children }) {
  const id = useId();
  const [auf, setAuf] = useState(false);
  // Einmal wegen eines Fehlers geöffnet bleibt sie offen: Mit der Korrektur verschwindet die Meldung, nicht das Feld, in
  // dem gerade geschrieben wird.
  if (erzwungen && !auf) setAuf(true);
  const offen = auf || erzwungen;
  return (
    <div className="ce-optgruppe" data-offen={offen ? "true" : "false"}>
      <OptionenKopf titel={titel} abweichungen={abweichungen} leerText={leerText} pruefen={erzwungen}
                    offen={offen} inhaltId={id} onToggle={() => setAuf(!offen)} />
      <div className="ce-optgruppe-inhalt" id={id}>{children}</div>
    </div>
  );
}
