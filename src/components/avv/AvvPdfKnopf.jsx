import React, { useState } from "react";
import { downloadDocument } from "../../utils/downloadDocument";
import { AVV_TEXTE as T } from "../../utils/avvView.mjs";

// PDF einer Fassung über den Pfad des Servers; ohne Pfad keine Schaltfläche. `mitFassung` nennt sie im zugänglichen Namen,
// wo mehrere Fassungen stehen.
export function AvvPdfKnopf({ pfad, version, mitFassung = false }) {
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  if (!pfad) return null;
  const laden = async () => {
    if (busy) return;
    setBusy(true); setFehler("");
    try { await downloadDocument(pfad, { fallbackFilename: T.pdfDatei }); }
    catch (e) { setFehler(e?.message || "Das PDF konnte nicht geladen werden."); }
    finally { setBusy(false); }
  };
  return (
    <span className="avv-pdf">
      <button type="button" className="btn btn-outline btn-sm" onClick={laden} disabled={busy} aria-busy={busy ? "true" : undefined}>
        {T.pdf}{mitFassung && <span className="sr-only"> (Fassung {version})</span>}
      </button>
      {fehler && <span className="field-error" role="alert">{fehler}</span>}
    </span>
  );
}
