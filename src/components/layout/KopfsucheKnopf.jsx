import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon, ICON_SIZE } from "../ui/Icon";
import { useDialog } from "../../hooks/useDialog";
import { SUCHE_TEXTE } from "../../utils/kundenSuche.mjs";
import { KundenSuche } from "./KundenSuche";

/* Die Kopfsuche auf schmalen Bildschirmen: Unter 1024 px ist neben den Benachrichtigungen kein Platz für ein Feld. Ein
   Symbolknopf öffnet dieselbe Suche (KundenSuche) als Blatt am oberen Rand — mit Fokus im Feld, Escape und
   Fokusrückgabe über useDialog. Es ist keine zweite Suche: Quellen, Treffer und Ziele sind dieselben.
   `ort`: „leiste“ = mobile Kopfzeile (bis 860 px), „kopf“ = Werkzeugzeile des Seitenkopfs (861 bis 1023 px). */
export function KopfsucheKnopf({ nutzerId, onOeffnen, ort = "leiste" }) {
  const [offen, setOffen] = useState(false);
  const ausloeser = useRef(null);
  return (
    <>
      <button ref={ausloeser} type="button" className={`ce-suche-knopf ce-suche-knopf--${ort}`} aria-label="Suchen"
              title="Suchen" aria-haspopup="dialog" aria-expanded={offen} onClick={() => setOffen(true)}>
        <Icon n="search" s={ICON_SIZE.lg} />
      </button>
      {offen && createPortal(
        <SucheDialog nutzerId={nutzerId} onOeffnen={onOeffnen} onClose={() => setOffen(false)} returnFocusTo={ausloeser} />,
        document.body,
      )}
    </>
  );
}

function SucheDialog({ nutzerId, onOeffnen, onClose, returnFocusTo }) {
  const ref = useDialog({ onClose, returnFocusTo });
  return (
    <div className="ce-dialog-overlay ce-suche-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="ce-suche-blatt" role="dialog" aria-modal="true" aria-label={SUCHE_TEXTE.label}>
        <KundenSuche nutzerId={nutzerId} hinweis={SUCHE_TEXTE.einstieg}
                     onOeffnen={(fokus, ziel) => { onClose(); onOeffnen?.(fokus, ziel); }} />
        <button type="button" className="btn btn-link ce-suche-schliessen" onClick={onClose}>Schließen</button>
      </div>
    </div>
  );
}

export default KopfsucheKnopf;
