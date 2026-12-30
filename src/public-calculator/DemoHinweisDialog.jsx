import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useDialog } from "../hooks/useDialog.js";
import { RaumSymbol } from "../components/ui/RaumSymbol.jsx";
import { sendungsverfolgung } from "../components/ui/raumsymbole.mjs";
import {
  DEMO_HINWEIS_TEXTE as TEXT, DEMO_URL, adresseOhneHerkunft, demoHinweisMerker, demoHinweisZeigen, kommtAusDemo,
} from "./demoHinweis.mjs";

// ── Demo-Hinweis: der Entscheidungsdialog beim ersten Öffnen (P2, Betreiberentscheidung 2026-11-04) ─────────────
// „Kunden-Dashboard kostenlos testen“ — oben eine kleine Bühne mit der Oberfläche, darunter zwei Aktionen: „Dashboard
// testen“ ist die Hauptaktion, ein echter Link in die Demo (derselbe Tab, erster Fokus); „Zum Preisrechner“ schließt den
// Dialog. Escape und ein Klick auf den Schleier wirken wie „Zum Preisrechner“. Einmal je Tab-Sitzung: gemerkt wird,
// sobald der Dialog erscheint (demoHinweis.mjs) — Reload und Zurück-Taste zeigen ihn nicht erneut, ebenso wenig die
// Rückkehr aus der Demo.
//
// Fokusfalle, Escape und Fokusrückgabe liefert der gemeinsame Hook useDialog; danach steht der Fokus auf dem Titel
// des Rechners. Der Dialog liegt per Portal am Ende von <body>, als Geschwister des Rechners (main.jsx): Öffnen und
// Schließen berühren weder Formular noch Ergebnisse noch eine laufende Preisabfrage. Entschieden wird einmal beim
// ersten Rendern, also vor jeder Eingabe — das Seitengerüst ist bis dahin nicht bedienbar (inert). Blatt und Schleier
// erscheinen ohne Bewegung, ohne zusätzliche Anfrage; ruhig bewegt ist nur das Symbol auf der Bühne.

const merker = demoHinweisMerker();

// Die Oberfläche in klein: Seitenleiste, die vier Kennzahlen der Demo und eine Sendung auf dem Weg. Reine Zeichnung aus
// HTML, CSS und SVG — für Hilfstechnik verborgen, der Text darunter sagt alles.
const MINI_KARTEN = [["Aktiv", 4], ["Unterwegs", 2], ["Zugestellt", 3], ["Verzögert", 1]];
function Buehne() {
  return (
    <div className="pc-mini" aria-hidden="true">
      <div className="pc-mini-fenster">
        <div className="pc-mini-leiste">
          <span className="pc-mini-marke" />
          <span className="pc-mini-punkt pc-mini-punkt--aktiv" />
          <span className="pc-mini-punkt" />
          <span className="pc-mini-punkt pc-mini-punkt--kurz" />
          <span className="pc-mini-punkt" />
          <span className="pc-mini-punkt pc-mini-punkt--kurz" />
        </div>
        <div className="pc-mini-flaeche">
          <div className="pc-mini-karten">
            {MINI_KARTEN.map(([name, wert]) => (
              <span className="pc-mini-karte" key={name}>{name}<span className="pc-mini-wert">{wert}</span></span>
            ))}
          </div>
          <div className="pc-mini-strecke">
            <svg viewBox="0 0 250 74" focusable="false">
              <path className="pc-mini-bogen" d="M22 48Q62 8 104 26" />
              <path className="pc-mini-bogen pc-mini-bogen--rest" d="M104 26Q148 20 186 48" />
              <circle className="pc-mini-ort" cx="22" cy="48" r="5" />
              <circle className="pc-mini-ort pc-mini-ort--ziel" cx="186" cy="48" r="5" />
              <text className="pc-mini-name" x="12" y="68">Stuttgart</text>
              <text className="pc-mini-name" x="186" y="68" textAnchor="middle">Paris</text>
            </svg>
          </div>
        </div>
      </div>
      <RaumSymbol m={sendungsverfolgung} s={64} lebt />
    </div>
  );
}

export function DemoHinweisDialog() {
  const [offen, setOffen] = useState(() => demoHinweisZeigen({
    entschieden: merker.entschieden(),
    ausDemo: kommtAusDemo(window.location.search),
  }));
  const schleier = useRef(null);
  const demo = useRef(null);
  const rechnerTitel = useRef(document.getElementById("pc-calculator-title"));
  const druckAufSchleier = useRef(false);

  const zumRechner = () => setOffen(false);
  const ref = useDialog({ open: offen, onClose: zumRechner, returnFocusTo: rechnerTitel });

  // Der erste Fokus gehört der Hauptaktion „Dashboard testen“ — ausdrücklich, nicht nur als erstes Element des Blatts.
  useEffect(() => {
    if (!offen) return;
    merker.merken();
    if (demo.current) demo.current.focus();
  }, [offen]);

  // Rückkehr aus der Demo: kein Dialog, und die Adresse verliert den Parameter (ein Reload fragt nicht). Scheitert
  // das Umschreiben der Adresse, bleibt sie, wie sie ist — der Rechner darf daran nie scheitern.
  useEffect(() => {
    if (!kommtAusDemo(window.location.search)) return;
    merker.merken();
    const ohne = adresseOhneHerkunft(window.location.href);
    if (!ohne) return;
    try { window.history.replaceState(window.history.state, "", ohne); } catch { /* die Adresse bleibt */ }
  }, []);

  // Verlässt die Seite den Tab (etwa über „Dashboard testen“), ist der Dialog schon verborgen; kehrt sie aus dem
  // Verlaufscache zurück (Zurück-Taste), steht der Rechner ohne Dialog da.
  useEffect(() => {
    if (!offen) return undefined;
    const beimVerlassen = () => { if (schleier.current) schleier.current.hidden = true; };
    const beimZurueckkehren = (e) => { if (e.persisted) setOffen(false); };
    window.addEventListener("pagehide", beimVerlassen);
    window.addEventListener("pageshow", beimZurueckkehren);
    return () => {
      window.removeEventListener("pagehide", beimVerlassen);
      window.removeEventListener("pageshow", beimZurueckkehren);
    };
  }, [offen]);

  if (!offen) return null;
  // Der Schleier schließt nur, wenn der Klick auch auf ihm begann — ein Ziehen aus dem Blatt heraus schließt nicht.
  return createPortal(
    <div className="pc-dialog-schleier" ref={schleier}
      onPointerDown={(e) => { druckAufSchleier.current = e.target === e.currentTarget; }}
      onClick={(e) => {
        if (druckAufSchleier.current && e.target === e.currentTarget) zumRechner();
        druckAufSchleier.current = false;
      }}>
      <div ref={ref} className="pc-dialog" id="pc-demo-hinweis" role="dialog" aria-modal="true"
        aria-labelledby="pc-demo-hinweis-titel" aria-describedby="pc-demo-hinweis-text" tabIndex={-1}>
        <Buehne />
        <div className="pc-dialog-koerper">
          <h2 className="pc-dialog-titel" id="pc-demo-hinweis-titel">{TEXT.titel}</h2>
          <p className="pc-dialog-text" id="pc-demo-hinweis-text">{TEXT.text}</p>
          <div className="pc-dialog-aktionen">
            <a className="pc-button pc-button--primary" id="pc-demo-hinweis-demo" href={DEMO_URL} ref={demo}>{TEXT.demo}</a>
            <button type="button" className="pc-button pc-button--secondary" id="pc-demo-hinweis-rechner" onClick={zumRechner}>
              {TEXT.rechner}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
