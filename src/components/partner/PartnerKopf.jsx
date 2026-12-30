import React from "react";
import { RaumSymbol } from "../ui/RaumSymbol";
import { useLebendig } from "../../hooks/useLebendig";

export const KOPFSYMBOL = 52;

/** Großes Symbol eines Kartenkopfs; mit `lebt` läuft das Licht darüber und pausiert außerhalb des Sichtfelds. */
export function PartnerSymbol({ m, s = KOPFSYMBOL, lebt = false, className = "" }) {
  const lebendig = useLebendig();
  return (
    <span className={`spp-symbol${className ? ` ${className}` : ""}`}>
      <RaumSymbol m={m} s={s} lebt={lebt} licht={lebt} innenRef={lebt ? lebendig : undefined} />
    </span>
  );
}

/** Kartentitel mit kleinem Motiv der gemeinsamen Symbolfamilie. */
export function PartnerKartentitel({ m, id, children }) {
  return (
    <h2 className="spp-card-title spp-card-title--symbol" id={id}>
      <PartnerSymbol m={m} s={24} className="spp-symbol--titel" />
      <span>{children}</span>
    </h2>
  );
}

/** Kopf einer Liste: Motiv, eine Aussage, die Erklärung und bei Bedarf ein Fortschritt. */
export function PartnerKopf({ m, lebt = false, titel, id, children }) {
  return (
    <section className="ce-card spp-kopf" id={id} aria-labelledby={`${id}-titel`}>
      <PartnerSymbol m={m} lebt={lebt} />
      <div className="spp-kopf-text">
        <h2 className="spp-card-title" id={`${id}-titel`}>{titel}</h2>
        {children}
      </div>
    </section>
  );
}

/** Stand eines Bonus und was zur nächsten Stufe fehlte; der Balken ist dekorativ, der Text trägt die Aussage. */
export function PartnerFortschritt({ stand, className = "" }) {
  if (!stand) return null;
  return (
    <span className={`spp-fortschritt${stand.top ? " spp-fortschritt--voll" : ""}${className ? ` ${className}` : ""}`}>
      <span className="spp-fortschritt-text">
        <span>{stand.stand}</span>
        {stand.ziel && <span className="spp-fortschritt-ziel">{stand.ziel}</span>}
      </span>
      {stand.share !== null && (
        <span className="spp-fortschritt-balken" aria-hidden="true"><span style={{ width: `${Math.round(stand.share * 100)}%` }} /></span>
      )}
    </span>
  );
}
