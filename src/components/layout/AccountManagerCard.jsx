import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "../../context/AuthContext";
import { BrandLogo } from "../ui/BrandLogo";
import { Icon, ICON_SIZE } from "../ui/Icon";
import { getAccountManagerPhotoUrl } from "../../api/accountManagerApi";
import { CallbackRequestDialog } from "../support/CallbackRequestDialog";
import { istDemo } from "../../demo/demoModus.mjs";
import {
  ANSPRECH_TEXT, PLATZ_FUER_KARTE, ansprechpartnerAnsicht, karteOffen, karteWahl, karteWahlMerken,
} from "../../utils/accountManagerView.mjs";
import { rueckrufAnbieten } from "../../utils/callbackRequest.mjs";

/* Der persönliche ConfidaraExpress-Ansprechpartner als Teil der Seitenleiste (Betreiberentscheidung 2026-12-29).

   Er steht im Scrollbereich der Leiste direkt unter der Navigation, mobil also im Menü. Er liegt damit nie über dem
   Seiteninhalt und braucht weder reservierten Platz noch eine eigene Ebene.

   EIN Knopf trägt beide Zustände: Foto, Name und „Ihr Ansprechpartner“ in einer Zeile, darunter aufgeklappt Telefon,
   E-Mail und „Rückruf anfordern“. Der Knopf bleibt beim Umschalten stehen, der Fokus also auch. Ohne eigene Wahl ist
   der Kontakt offen, wo die Fensterhöhe reicht; die Wahl merkt sich das Gerät.

   Quelle ist ausschließlich das Serverfeld `accountManager` aus /kundenbereich (AuthContext). Ohne Zuordnung, auch in
   Admin und öffentlicher Demo, steht hier der Kundenservice ohne Person und ohne Kontaktdaten. Kein Zeichen an der
   Karte sagt etwas über Erreichbarkeit.

   Der Rückrufdialog hängt per Portal am <body>: Mobil ist die Leiste eine Schublade mit transform, die position: fixed
   einfinge, und ihre Fokusfalle gälte sonst auch im Dialog. */

const DETAILS_ID = "ce-ansprechpartner";

function medienAbo(query) {
  return (melden) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
    const mql = window.matchMedia(query);
    if (typeof mql.addEventListener !== "function") return () => {};
    mql.addEventListener("change", melden);
    return () => mql.removeEventListener("change", melden);
  };
}
const abonnierePlatz = medienAbo(PLATZ_FUER_KARTE);
const platzFuerKarte = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(PLATZ_FUER_KARTE).matches;

function geraetespeicher() {
  try { return window.localStorage; } catch { return null; }
}

// Foto je Version: bis es da ist (oder wenn es fehlt), stehen die Initialen DIESER Person — nie ein anderes Bild.
function useFoto(version) {
  const [foto, setFoto] = useState({ version: null, url: null, fehler: false });
  useEffect(() => {
    if (!version) return undefined;
    let aktiv = true;
    getAccountManagerPhotoUrl(version).then((url) => { if (aktiv) setFoto({ version, url, fehler: false }); });
    return () => { aktiv = false; };
  }, [version]);
  const url = version && foto.version === version && !foto.fehler ? foto.url : null;
  const fehlgeschlagen = () => setFoto({ version, url: null, fehler: true });
  return [url, fehlgeschlagen];
}

function Bild({ ansicht, fotoUrl, onFehler }) {
  if (ansicht.art !== "person") {
    return (
      <span className="pp-ansprech-bild pp-ansprech-bild--marke" aria-hidden="true">
        <BrandLogo variant="signet" tone="reverse" alt="" />
      </span>
    );
  }
  return (
    <span className="pp-ansprech-bild">
      {fotoUrl ? (
        <img className="pp-ansprech-foto" src={fotoUrl} alt="" width={48} height={48} decoding="async" onError={onFehler} />
      ) : (
        <span className="pp-ansprech-initialen" aria-hidden="true">{ansicht.initialen}</span>
      )}
    </span>
  );
}

// Keine eigene Fehlergrenze: das Projekt hat genau eine (ContentErrorBoundary, errorBoundaryCoverage-Test 1). Die Karte
// rendert nur geprüfte Ansichtsdaten (ansprechpartnerAnsicht fällt bei allem Unvollständigen auf den Kundenservice zurück).
export function AccountManagerCard() {
  const { user } = useAuth();
  const ansicht = ansprechpartnerAnsicht(user ? user.accountManager : null);
  const person = ansicht.art === "person";
  const rueckruf = rueckrufAnbieten(user, istDemo());
  const aufklappbar = person || rueckruf;
  const platz = useSyncExternalStore(abonnierePlatz, platzFuerKarte, () => true);
  const [wahl, setWahl] = useState(() => karteWahl(geraetespeicher()));
  const offen = aufklappbar && karteOffen({ wahl, platz });
  const [fotoUrl, fotoFehler] = useFoto(ansicht.fotoVersion);
  const [rueckrufOffen, setRueckrufOffen] = useState(false);

  const detailsRef = useRef(null);
  const rueckrufRef = useRef(null);
  const vomNutzer = useRef(false);
  const warRueckruf = useRef(false);

  const umschalten = () => {
    vomNutzer.current = !offen;
    setWahl(offen ? "zu" : "auf");
    karteWahlMerken(geraetespeicher(), offen ? "zu" : "auf");
  };

  // Nach dem Aufklappen durch den Nutzer rücken die Kontaktwege in den sichtbaren Teil der Leiste.
  useEffect(() => {
    if (!offen || !vomNutzer.current) return;
    vomNutzer.current = false;
    detailsRef.current?.scrollIntoView({ block: "nearest" });
  }, [offen]);

  // Der Dialog gibt den Fokus an seinen Auslöser zurück. Ist der inzwischen verborgen (Fenster unter die
  // Schubladenschwelle verkleinert), übernimmt der Menüknopf: der Fokus fällt nie auf die Seite.
  useEffect(() => {
    if (rueckrufOffen) { warRueckruf.current = true; return; }
    if (!warRueckruf.current) return;
    warRueckruf.current = false;
    const aktiv = document.activeElement;
    if (!aktiv || aktiv === document.body) document.querySelector(".mobile-topbar .hamburger-btn")?.focus();
  }, [rueckrufOffen]);

  const DetailTag = person ? "address" : "div";
  const zeile = (
    <>
      <Bild ansicht={ansicht} fotoUrl={fotoUrl} onFehler={fotoFehler} />
      <span className="pp-ansprech-text">
        <span className="pp-ansprech-name">{ansicht.name}</span>
        <span className="pp-ansprech-rolle">{person ? ANSPRECH_TEXT.zeile : ansicht.rolle}</span>
      </span>
    </>
  );

  return (
    <section className={`pp-ansprech pp-ansprech--${person ? "person" : "service"}`}
      aria-label={person ? ANSPRECH_TEXT.bereichPerson : ANSPRECH_TEXT.bereichService}
      data-offen={offen ? "ja" : "nein"} data-ansprechpartner={person ? ansicht.key : undefined}>
      {aufklappbar ? (
        <button type="button" className="pp-ansprech-zeile" onClick={umschalten}
          aria-expanded={offen ? "true" : "false"} aria-controls={DETAILS_ID}>
          {zeile}
          <span className="pp-ansprech-pfeil" aria-hidden="true"><Icon n="chevron" s={ICON_SIZE.sm} /></span>
        </button>
      ) : (
        <div className="pp-ansprech-zeile pp-ansprech-zeile--fest">{zeile}</div>
      )}
      {aufklappbar && (
        <DetailTag ref={detailsRef} id={DETAILS_ID} className="pp-ansprech-wege" hidden={!offen}>
          {person && (
            <>
              <a className="pp-ansprech-weg" href={ansicht.telefon.href}>
                <span className="sr-only">{ANSPRECH_TEXT.telefon}</span>{ansicht.telefon.anzeige}
              </a>
              <a className="pp-ansprech-weg" href={ansicht.email.href}>
                <span className="sr-only">{ANSPRECH_TEXT.email}</span>{ansicht.email.lokal}<wbr />{ansicht.email.domain}
              </a>
            </>
          )}
          {rueckruf && (
            <button ref={rueckrufRef} type="button" className="pp-ansprech-rueckruf" aria-haspopup="dialog"
              onClick={() => setRueckrufOffen(true)}>
              <Icon n="phoneIncoming" s={ICON_SIZE.sm} />
              <span>{ANSPRECH_TEXT.rueckruf}</span>
            </button>
          )}
        </DetailTag>
      )}
      {rueckrufOffen && createPortal(
        <CallbackRequestDialog user={user} onClose={() => setRueckrufOffen(false)} returnFocusTo={rueckrufRef} />,
        document.body,
      )}
    </section>
  );
}
