// Wohin eine Adresse unter /demo führt: /demo?ziel=<kennung> (Karten des Preisrechners) und /demo?page=<bereich>.
//
// Angenommen wird nur, was in der festen Liste steht (demoZiele.mjs, Bereiche des Dashboards). Alles andere — unbekannt,
// leer, doppelt, manipuliert — führt auf die Übersicht der Demo; der Wert selbst erscheint nirgends. Vorbereitet wird ein
// Ziel ausschließlich im Arbeitsspeicher der Demo; der Verlaufseintrag trägt nur, was die Zielseite auch sonst mitbekommt.
import { DEMO_ZIELE, DEMO_ZIEL_PARAMETER } from "./demoZiele.mjs";
import { demoBeispieladresse, demoBerechnen, demoKontoId } from "./demoBackend.mjs";
import { safeReturnTarget } from "../utils/loginReturnTarget.mjs";
import { mapAddressToShipmentFormPatch } from "../utils/addressShipmentMapping.mjs";
import { createEmptyShipmentForm } from "../utils/newShipmentForm.mjs";
import { bookingNavState } from "../utils/bookingNavState.mjs";

const UEBERSICHT = Object.freeze({ zu: "/dashboard", state: null });
/** Beispielsendung mit Dokumenten und vollständigem Verlauf (demoBackend.mjs, sendungen()). */
export const DEMO_BEISPIELSENDUNG = Object.freeze({ id: "7003", nummer: "DEMO00340434161090001" });

const PAKET = Object.freeze({ packageCount: "1", weight: "4", length: "30", width: "20", height: "15" });
const RECHNERFORMULAR = Object.freeze({
  from_country: "DE", from_zip: "70173", from_city: "Stuttgart", to_country: "DE", to_zip: "10115", to_city: "Berlin",
  ...PAKET, max_price: "", latestDeliveryDate: "", latestDeliveryTime: "",
});

/** Genau ein `ziel` aus der Liste — sonst null. */
export function leseDemoZiel(search) {
  const werte = new URLSearchParams(search).getAll(DEMO_ZIEL_PARAMETER);
  return werte.length === 1 && Object.hasOwn(DEMO_ZIELE, werte[0]) ? werte[0] : null;
}

/** Beispielvergleich des Rechners: 4 kg von Stuttgart nach Berlin, berechnet wie jede Preisabfrage der Demo. */
export function demoBeispielvergleich() {
  const antwort = demoBerechnen({ ...RECHNERFORMULAR });
  return { form: { ...RECHNERFORMULAR }, tariffs: antwort.tariffs, publicCarriers: antwort.publicCarriers, ceShipmentId: antwort.ceShipmentId,
    calculatedAt: Date.now(), quotedAt: typeof antwort.quotedAt === "string" ? antwort.quotedAt : null };
}

/** Beispielbuchung: UPS Standard mit vollständigen Adressen aus dem Adressbuch der Demo. */
function demoBeispielbuchung() {
  const form = {
    ...createEmptyShipmentForm(), ...PAKET,
    ...mapAddressToShipmentFormPatch(demoBeispieladresse(1), "s"), ...mapAddressToShipmentFormPatch(demoBeispieladresse(4), "r"),
    declaredContent: "Ersatzteile", declaredGoodsValue: "450",
  };
  const antwort = demoBerechnen({ from_country: "DE", from_zip: form.s_zip, to_country: "DE", to_zip: form.r_zip, ...PAKET });
  return { tariff: antwort.tariffs.find((t) => t.publicCarrierId === "ups"), ceShipmentId: antwort.ceShipmentId, form, customs: null };
}

const bereich = (page, mehr) => () => ({ zu: "/dashboard", state: { page, ...mehr } });
const PLAENE = {
  tarifvergleich: () => ({ zu: "/calculator", state: { demoZiel: "tarifvergleich" } }),
  buchung: () => ({ zu: "/booking", state: bookingNavState(demoBeispielbuchung(), demoKontoId()) }),
  versanddokumente: bereich("shipments", { dokumente: DEMO_BEISPIELSENDUNG.id }),
  sendungsverfolgung: bereich("tracking", { nummer: DEMO_BEISPIELSENDUNG.nummer }),
  rechnungen: bereich("invoices"),
  adressbuch: bereich("addressbook"),
  bestand: bereich("stock"),
  bewegungen: bereich("movements"),
  auftraege: bereich("orders"),
};

/** Ziel der Startadresse der Demo: `zu` (relativ zu /demo) und der Zustand des ersetzten Verlaufseintrags. */
export function demoEinstieg(search) {
  const params = new URLSearchParams(search);
  if (params.has(DEMO_ZIEL_PARAMETER)) {
    const ziel = leseDemoZiel(search);
    return ziel ? PLAENE[ziel]() : UEBERSICHT;
  }
  if (params.getAll("page").length !== 1) return UEBERSICHT;
  return { zu: safeReturnTarget(`/dashboard?${params}`) || "/dashboard", state: null };
}
