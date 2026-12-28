import { useCallback, useState } from "react";
import { offerKey, sameOffer } from "../utils/offerIdentity.mjs";
import { OWN_DAILY_PICKUP, handoverChoiceOf, offerForHandover, showsOwnPickup } from "../utils/ownPickupOffer.mjs";

// Die gewählte Übergabe je Angebot (offerKey → Wahl) für „Neue Sendung“ und den Rechner — eine Fassung für beide Seiten.
//
// Die Wahl lebt im Seitenzustand und am Angebot des Vorgangs, den die Seite ohnehin sichert (`selected`, dazu
// `handoverBound` am Listeneintrag nach der Buchungsseite): So übersteht sie Rückkehr und Neuladen. Kein Aufräumen bei
// einer neuen Liste — deren Angebote tragen neue Schlüssel.
export function useHandoverChoices({ tariffs, selected, setSelected }) {
  const [choices, setChoices] = useState(() => {
    const anfang = {};
    for (const t of Array.isArray(tariffs) ? tariffs : []) {
      if (t && t.handoverBound === OWN_DAILY_PICKUP && offerKey(t)) anfang[offerKey(t)] = OWN_DAILY_PICKUP;
    }
    const wahl = showsOwnPickup(selected) ? OWN_DAILY_PICKUP : handoverChoiceOf(selected);
    if (offerKey(selected) && wahl) anfang[offerKey(selected)] = wahl;
    return anfang;
  });
  // Stabil, damit die memoisierten Karten nicht alle neu rendern. `tariff` ist das Angebot der Liste, nicht seine Ansicht.
  const choose = useCallback((tariff, wahl) => {
    const k = offerKey(tariff);
    if (!k) return;
    setChoices((p) => ({ ...p, [k]: wahl }));
    setSelected((s) => (sameOffer(s, tariff) ? offerForHandover(tariff, wahl) : s));
  }, [setSelected]);
  return [choices, choose];
}
