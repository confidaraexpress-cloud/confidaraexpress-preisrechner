/* Eigene UPS-Tagesabholung („Daily Pickup“) — gemeinsamer Mock der zwei Endpunkte für die Browser-E2E-Suiten.
 *
 * Er verhält sich wie der Vertrag (docs/frontend-vertraege.md): Preisstand, gesetzte Wahl, Konflikt bei veraltetem Stand.
 * Ein Wechsel erhöht den Preisstand und hebt die Bindung der Lieferadresse auf. Beide Zustände teilen sich deshalb den
 * Zustand der Lieferadresse (helpers/residentialPriceInputs.mjs): `lz` nennt die Beträge des geltenden Weges.
 * Es entsteht nie ein echter Request. NACH dem Sammel-Mock einer Suite registrieren.
 */
import { invalidiereLieferadresse } from "./residentialPriceInputs.mjs";

const deutsch = (iso) => iso.split("-").reverse().join(".");
/** Der Bestätigungstext des Servers für genau diesen Übergabetag (Fassungen vom 2026-12-29). */
export const bestaetigungFuer = (tag, heute) => Object.freeze({
  version: tag === heute ? "tagesabholung-heute-2026-12-29" : "tagesabholung-tag-2026-12-29",
  text: `Ich übergebe das Paket ${tag === heute ? `heute, am ${deutsch(tag)},` : `am ${deutsch(tag)}`} an meine bestehende UPS-Tagesabholung an dieser Absenderadresse.${tag === heute ? " Die heutige Abholung steht noch bevor." : ""}`,
  hint: "Wir beauftragen keine zusätzliche Abholung.",
});
/** Was ein Server vor den Übergabetagen antwortet: nur heute, ohne `today` und `note`, mit der alten Fassung. */
export const ALTE_BESTAETIGUNG = Object.freeze({
  version: "tagesabholung-2026-12-28",
  text: "Ich habe an dieser Absenderadresse eine eigene feste UPS-Tagesabholung und kann das Paket heute noch vor der Abholung übergeben.",
  hint: "Wir beauftragen keine zusätzliche Abholung.",
});

/** `eigen`: `{ geschaeft, privat }` — die Preise ohne beauftragte Abholung. `heute`: der Berliner Tag, `tag`: der Übergabetag. */
export function eigeneAbholungZustand({ lz, eigen, heute, tag = heute, note = null, alterServer = false }) {
  return {
    lz, eigen, heute, tag, note, alterServer, regulaer: { geschaeft: lz.geschaeft, privat: lz.privat, sameDay: lz.sameDay },
    selected: false, confirmed: false, gesperrt: null, statusCalls: [], selectCalls: [], statusStatus: 200, wechsel: 0,
  };
}

/** Der Server lehnt den Weg ab jetzt ab — die Bindung am Angebot bleibt, bis der Kunde sie zurücknimmt. */
export const sperreEigeneAbholung = (z, reason, message) => { z.gesperrt = { reason, message }; };

const bestaetigung = (z) => (z.alterServer ? ALTE_BESTAETIGUNG : bestaetigungFuer(z.tag, z.heute));
const ablehnung = (z) => ({ error: z.gesperrt.message, code: "OWN_PICKUP_UNAVAILABLE", reason: z.gesperrt.reason });

function statusAntwort(z) {
  const available = z.gesperrt === null;
  return {
    offered: true, available, selected: z.selected && available, bound: z.selected,
    ...(available ? {} : { reason: z.gesperrt.reason, message: z.gesperrt.message }),
    senderAddress: { company: "Muster GmbH", streetAndNumber: "Hauptstrasse 1", postalCode: "73207", city: "Plochingen", country: "DE" },
    shippingDate: available ? z.tag : null, ...(z.alterServer ? {} : { today: z.tag === z.heute, note: z.note }), selectableUntil: null, confirmation: { ...bestaetigung(z) },
    confirmed: z.selected && available && z.confirmed, additionalCollectionOrdered: false, offerRevision: z.lz.revision,
  };
}

function setze(z, eigene) {
  Object.assign(z.lz, eigene ? { geschaeft: z.eigen.geschaeft, privat: z.eigen.privat, sameDay: null } : z.regulaer);
  z.selected = eigene; z.confirmed = false; z.wechsel += 1;
  invalidiereLieferadresse(z.lz, String(z.wechsel).repeat(32).slice(0, 32));
}

export async function mockeEigeneAbholung(page, z) {
  await page.route("**/api/offers/own-pickup/*", async (route) => {
    const req = route.request();
    const pfad = new URL(req.url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) }).catch(() => {});
    let body = {};
    try { body = JSON.parse(req.postData() || "{}"); } catch { body = {}; }
    const konflikt = { error: "Das Angebot wurde zwischenzeitlich geändert.", code: "OFFER_CHANGED", offerRevision: z.lz.revision };
    if (pfad.endsWith("/status")) {
      z.statusCalls.push(body);
      if (z.statusHalten) await z.statusHalten;
      if (z.statusStatus !== 200) return json(z.statusStatus, { error: "Nicht gefunden." });
      if (body.offerId !== z.lz.offerId) return json(200, { offered: false, available: false, selected: false, offerRevision: body.offerRevision });
      return body.offerRevision === z.lz.revision ? json(200, statusAntwort(z)) : json(409, konflikt);
    }
    z.selectCalls.push(body);
    if (z.halten) await z.halten;   // der Server antwortet erst, wenn der Test es will
    if (body.offerId !== z.lz.offerId || body.offerRevision !== z.lz.revision) return json(409, konflikt);
    if (body.selected === false) {
      if (z.selected) setze(z, false);
      return json(200, { selected: false, offerRevision: z.lz.revision, shippingDate: null });
    }
    if (body.confirmAtBooking !== true) return json(422, { error: "Bitte bestätigen Sie die Übergabe.", code: "OWN_PICKUP_CONFIRMATION_REQUIRED" });
    if (z.gesperrt) return json(409, ablehnung(z));
    setze(z, true);
    return json(200, { selected: true, confirmed: false, offerRevision: z.lz.revision, shippingDate: z.tag });
  });
}

/**
 * Die Schranke der Buchung: `null` heißt „darf gebucht werden“. Eine eigene Tagesabholung braucht die ausdrückliche
 * Bestätigung in der erwarteten Fassung, jede andere Buchung darf keine tragen.
 */
export function buchungsAblehnung(z, body) {
  if (!z.selected) return body.ownPickupConfirmation === undefined ? null : { status: 400, json: { error: "Unerwartete Angabe." } };
  if (z.gesperrt) return { status: 409, json: ablehnung(z) };
  const b = body.ownPickupConfirmation;
  if (!z.confirmed && !(b && b.confirmed === true && b.version === bestaetigung(z).version)) {
    return { status: 422, json: { error: "Bitte bestätigen Sie die Übergabe an Ihre eigene UPS-Tagesabholung.", code: "OWN_PICKUP_CONFIRMATION_REQUIRED", confirmation: { ...bestaetigung(z) } } };
  }
  z.confirmed = true;
  return null;
}
