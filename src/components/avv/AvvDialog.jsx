import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { InventoryDialog } from "../inventory/InventoryShared";
import { LegalBlocks } from "../legal/LegalMarkdown";
import { ErrorState, LoadingState } from "../ui/StateView";
import { FormAlert } from "../ui/FormAlert";
import { bestaetigeAvv, getAvvWortlaut } from "../../api/avvApi";
import { AvvPdfKnopf } from "./AvvPdfKnopf";
import { legalDocumentModel } from "../../utils/legalMarkdown.mjs";
import {
  AVV_TEXTE as T, avvAnlass, avvBestaetigt, avvBody, avvErgebnis, avvFehltText, avvSatz,
} from "../../utils/avvView.mjs";

/* ── Vereinbarung lesen und bestätigen ───────────────────────────────────────
   Der Wortlaut scrollt, Häkchen und Schaltflächen bleiben stehen. Das Häkchen ist nie vorausgewählt; erst mit geladenem
   Wortlaut lässt sich bestätigen. Liegt inzwischen eine andere Fassung vor, erscheint sie hier und beginnt wieder ohne
   Häkchen. Ist der Ausgang offen, entscheidet der neu geladene Stand des Servers. */
function Wortlaut({ offered, onGeladen }) {
  const [stand, setStand] = useState({ laedt: true, fehler: false, markdown: null });
  const [versuch, setVersuch] = useState(0);
  const titelId = useId();
  useEffect(() => {
    const ac = new AbortController();
    setStand({ laedt: true, fehler: false, markdown: null });
    onGeladen(false);
    (async () => {
      try {
        const r = await getAvvWortlaut(offered.contentPath, { signal: ac.signal });
        const d = r.ok ? await r.json() : null;
        if (ac.signal.aborted) return;
        // Nur der Wortlaut genau der angebotenen Fassung.
        const passt = d && d.version === offered.version && d.documentSha256 === offered.documentSha256
          && typeof d.markdown === "string" && d.markdown.trim() !== "";
        setStand({ laedt: false, fehler: !passt, markdown: passt ? d.markdown : null });
        onGeladen(Boolean(passt));
      } catch {
        if (!ac.signal.aborted) setStand({ laedt: false, fehler: true, markdown: null });
      }
    })();
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offered.contentPath, offered.documentSha256, versuch]);
  const modell = useMemo(() => (stand.markdown ? legalDocumentModel(stand.markdown) : null), [stand.markdown]);

  return (
    <section className="avv-wortlaut" aria-labelledby={titelId}>
      <div className="avv-wortlaut-kopf">
        <h3 className="avv-wortlaut-titel" id={titelId}>{T.wortlaut}</h3>
        <AvvPdfKnopf pfad={offered.pdfPath} version={offered.version} />
      </div>
      {stand.laedt && <LoadingState text={T.wortlautLaedt} />}
      {stand.fehler && (
        <ErrorState title={T.wortlautFehler}
          action={<button type="button" className="btn btn-outline btn-sm" onClick={() => setVersuch((v) => v + 1)}>Erneut versuchen</button>} />
      )}
      {modell && <div className="avv-text"><LegalBlocks blocks={modell.blocks} /></div>}
    </section>
  );
}

function Bestaetigen({ scope, stand, ladeStand, onSchliessen, onBestaetigt }) {
  const [offered, setOffered] = useState(stand.offered);
  const [neueFassung, setNeueFassung] = useState(Boolean(stand.inForce && !stand.inForce.test));
  const [geladen, setGeladen] = useState(false);
  const [haken, setHaken] = useState(false);
  const [fehlt, setFehlt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const laeuft = useRef(false);
  const hakenRef = useRef(null);
  const scrollRef = useRef(null);
  const id = useId();

  const bestaetigen = async (e) => {
    e.preventDefault();
    if (laeuft.current || !geladen) return;
    if (!haken) { setFehlt(true); hakenRef.current?.focus(); return; }
    laeuft.current = true;
    setBusy(true); setFehler("");
    let ergebnis = "unklar";
    try {
      const r = await bestaetigeAvv(avvBody(offered));
      let body = null;
      try { body = await r.json(); } catch { body = null; }
      ergebnis = avvErgebnis(r.status, body, offered);
    } catch { /* keine Antwort: Der Ausgang ist offen. */ }
    if (ergebnis === "unklar" || ergebnis === "geaendert") {
      const neu = await ladeStand();
      if (avvBestaetigt(neu, offered.version)) ergebnis = "gespeichert";
      else if (ergebnis === "geaendert" && neu && neu.offered) {
        setOffered(neu.offered); setHaken(false); setNeueFassung(true); setFehler(T.geaendert);
        scrollRef.current?.scrollTo?.({ top: 0 });
      } else setFehler(neu ? T.nichtGespeichert : T.unklar);
    } else if (typeof ergebnis === "object") setFehler(ergebnis.fehler);
    laeuft.current = false;
    setBusy(false);
    if (ergebnis === "gespeichert") onBestaetigt();
  };

  return (
    <InventoryDialog open onClose={onSchliessen} title={T.titel} size="lg" busy={busy} scrollBody>
      <form className="inv-form avv-dialog" onSubmit={bestaetigen} noValidate data-fassung={offered.version}>
        {/* Scrollbarer Bereich mit eigenem Tastaturhalt: Der Wortlaut ist lang und enthält keine Bedienelemente. */}
        <div className="inv-form-scroll avv-scroll" ref={scrollRef} tabIndex={0} role="group" aria-label={T.wortlaut}>
          <p className="avv-anlass">{avvAnlass(scope, neueFassung)}</p>
          <p className="avv-fassung">
            Fassung {offered.version}
            {offered.test && <span className="badge badge-yellow">{T.test}</span>}
          </p>
          {offered.test && <p className="avv-hinweis">{T.testHinweis}</p>}
          <Wortlaut offered={offered} onGeladen={setGeladen} />
        </div>
        <div className="inv-form-actions avv-abschluss">
          {fehler && <FormAlert tone="error" message={fehler} />}
          <label className="avv-satz">
            <input type="checkbox" id={`${id}-haken`} ref={hakenRef} checked={haken} disabled={busy || !geladen}
              aria-invalid={fehlt ? "true" : undefined} aria-describedby={fehlt ? `${id}-haken-fehler` : undefined}
              onChange={(e) => { setHaken(e.target.checked); setFehlt(false); }} />
            <span>{avvSatz(offered.version)}</span>
          </label>
          {fehlt && <p className="field-error" id={`${id}-haken-fehler`} role="alert">{T.hakenFehlt}</p>}
          <div className="avv-aktionen">
            <button type="button" className="btn btn-outline avv-spaeter" onClick={onSchliessen} disabled={busy}>{T.spaeter}</button>
            <button type="submit" className="btn btn-primary" disabled={busy || !geladen} aria-busy={busy ? "true" : undefined}>
              {busy ? T.laeuft : T.bestaetigen}
            </button>
          </div>
        </div>
      </form>
    </InventoryDialog>
  );
}

export default function AvvDialog({ art, scope, ...rest }) {
  if (art === "fehlt") {
    return (
      <InventoryDialog open onClose={rest.onSchliessen} title={T.fehltTitel} size="sm"
        footer={<button type="button" className="btn btn-primary" onClick={rest.onSchliessen}>{T.schliessen}</button>}>
        <p className="avv-anlass">{avvFehltText(scope)}</p>
      </InventoryDialog>
    );
  }
  return <Bestaetigen scope={scope} {...rest} />;
}
