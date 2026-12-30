/* ── Adresse der Adminlisten ────────────────────────────────────────────────
   Filter und Seite einer Adminliste stehen in der Adresse: Neuladen, Zurück aus einem Detail und die Links der Übersicht
   zeigen dieselbe Liste. Ein Suchtext steht dort nie, nur seine Kennung (utils/suchSpeicher.mjs). Hier steht je Liste, welcher Parameter welches Filterfeld trägt; die erlaubten Werte
   kommen aus den Auswahllisten der Seiten (eine Fassung). Ein unbekannter Wert gilt als „kein Filter“ und wird nie an
   den Server gereicht. Reine Hilfen ohne React. */
import { INVOICE_STATUS_FILTER_OPTIONS } from "./adminInvoiceView.mjs";
import { SUPPORT_CATEGORY_FILTER_OPTIONS, SUPPORT_SEARCH_MAX, SUPPORT_STATUS_FILTER_OPTIONS } from "./adminSupportView.mjs";
import { CANCELLATION_STATUS_FILTER_OPTIONS } from "./adminCancellations.mjs";
import { RECONCILIATION_PROVIDER_FILTER_OPTIONS } from "./adminReconciliation.mjs";
import { KONTO_FILTER_OPTIONS, STATUS_FILTER_OPTIONS } from "./adminCustomerView.mjs";
import { CREDIT_FILTER_OPTIONS } from "./creditLimitView.mjs";
import { HAS_TRACKING_OPTIONS, SHIPMENT_STATUS_FILTER_OPTIONS } from "./adminShipmentView.mjs";
import { BILLING_MODE_REQUEST_FILTER_OPTIONS } from "./adminBillingModeRequests.mjs";
import { SUCH_PARAMETER, merkeSuchwort, suchwort } from "./suchSpeicher.mjs";

const KENNUNG = /^[1-9]\d{0,14}$/;
const TAG = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01])$/;
export const SEITEN_PARAMETER = "seite";

const auswahl = (param, optionen, standard = "") =>
  Object.freeze({ param, standard, gilt: (v) => optionen.some((o) => o.value === v) });
const schalter = (param) => Object.freeze({ param, standard: false, schalter: true, gilt: (v) => v === "true" });
const muster = (param, regel) => Object.freeze({ param, standard: "", gilt: (v) => regel.test(v) });
const text = (param, max) => Object.freeze({ param, standard: "", max, gilt: (v) => v !== "" });
const suche = (max) => Object.freeze({ param: SUCH_PARAMETER, standard: "", max, suche: true, gilt: (v) => v !== "" });

export const ADMIN_LISTEN = Object.freeze({
  // Fallliste einer Aufgabe (/admin/aufgaben/:key): die Aufgabe steht im Pfad, in der Adresse nur die Seite.
  faelle: Object.freeze({ pfad: "/admin/aufgaben", felder: Object.freeze({}) }),
  rechnungen: Object.freeze({
    pfad: "/admin/invoices",
    felder: Object.freeze({
      status: auswahl("status", INVOICE_STATUS_FILTER_OPTIONS),
      overdue: schalter("overdue"),
      user_id: muster("kunde", KENNUNG),
    }),
  }),
  support: Object.freeze({
    pfad: "/admin/support-requests",
    felder: Object.freeze({
      status: auswahl("status", SUPPORT_STATUS_FILTER_OPTIONS),
      category: auswahl("kategorie", SUPPORT_CATEGORY_FILTER_OPTIONS),
      q: suche(SUPPORT_SEARCH_MAX),
      userId: muster("userId", KENNUNG),
    }),
  }),
  stornos: Object.freeze({
    pfad: "/admin/cancellation-requests",
    felder: Object.freeze({ status: auswahl("status", CANCELLATION_STATUS_FILTER_OPTIONS) }),
  }),
  klaerung: Object.freeze({
    pfad: "/admin/reconciliation",
    felder: Object.freeze({
      overdue: schalter("overdue"),
      provider: auswahl("anbieter", RECONCILIATION_PROVIDER_FILTER_OPTIONS),
    }),
  }),
  kunden: Object.freeze({
    pfad: "/admin/users",
    felder: Object.freeze({
      status: auswahl("status", STATUS_FILTER_OPTIONS, "all"),
      frame: auswahl("rahmen", CREDIT_FILTER_OPTIONS, "all"),
      konto: auswahl("konto", KONTO_FILTER_OPTIONS, "all"),
      query: suche(100),
    }),
  }),
  sendungen: Object.freeze({
    pfad: "/admin/shipments",
    felder: Object.freeze({
      status: auswahl("status", SHIPMENT_STATUS_FILTER_OPTIONS),
      carrier: text("dienstleister", 40),
      created_from: muster("von", TAG),
      created_to: muster("bis", TAG),
      has_tracking: auswahl("verfolgung", HAS_TRACKING_OPTIONS, "all"),
      user_id: muster("kunde", KENNUNG),
    }),
  }),
  antraege: Object.freeze({
    pfad: "/admin/billing-mode-requests",
    felder: Object.freeze({ status: auswahl("status", BILLING_MODE_REQUEST_FILTER_OPTIONS, "pending") }),
  }),
});

const felderVon = (liste) => ADMIN_LISTEN[liste]?.felder || {};
const parameter = (search) => new URLSearchParams(typeof search === "string" ? search : "");

/** Filter und Seite aus der Adresse — nur gültige Werte, alles andere fällt auf den Standard zurück. */
export function listeAusAdresse(liste, search) {
  const p = parameter(search);
  const filter = {};
  for (const [name, f] of Object.entries(felderVon(liste))) {
    const roh = ((f.suche ? suchwort(p.get(f.param)) : p.get(f.param)) || "").trim().slice(0, f.max || 100);
    const gueltig = roh !== "" && f.gilt(roh);
    filter[name] = f.schalter ? gueltig : gueltig ? roh : f.standard;
  }
  const seite = p.get(SEITEN_PARAMETER) || "";
  return { filter, seite: /^[1-9]\d{0,4}$/.test(seite) ? Number(seite) : 1 };
}

/**
 * Adresse mit geänderten Filtern. Ungenannte Felder und fremde Parameter bleiben, Standardwerte stehen nie in der
 * Adresse. Ohne Angabe beginnt ein geänderter Filter auf Seite 1.
 */
export function adresseDerListe(liste, search, aenderung = {}, seite = 1) {
  const p = parameter(search);
  for (const [name, f] of Object.entries(felderVon(liste))) {
    if (!Object.prototype.hasOwnProperty.call(aenderung, name)) continue;
    const wert = aenderung[name];
    const v = f.schalter ? (wert === true ? "true" : "") : String(wert ?? "").trim().slice(0, f.max || 100);
    if (v !== "" && v !== f.standard && f.gilt(v)) p.set(f.param, f.suche ? merkeSuchwort(v) : v); else p.delete(f.param);
  }
  if (Number.isInteger(seite) && seite > 1) p.set(SEITEN_PARAMETER, String(seite)); else p.delete(SEITEN_PARAMETER);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Standardfilter einer Liste — für „Filter zurücksetzen“. */
export function leererFilter(liste) {
  return Object.fromEntries(Object.entries(felderVon(liste)).map(([name, f]) => [name, f.standard]));
}

/** Pfad zu einer gefilterten Liste, z. B. listenZiel("rechnungen", { overdue: true }). */
export function listenZiel(liste, filter = {}) {
  return `${ADMIN_LISTEN[liste].pfad}${adresseDerListe(liste, "", filter)}`;
}
