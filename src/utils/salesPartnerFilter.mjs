// Filter der Listen im Partnerportal (Kunden, Provisionen, Gutschriften, Team).
// Reine Logik, unter node testbar. Die Filter stehen in der Adresse — Neuladen
// und Lesezeichen zeigen dieselbe Auswahl; vom Suchtext steht dort nur die
// Kennung (utils/suchSpeicher.mjs). Gelesen werden nur die Namen und
// Werte der jeweiligen Ansicht; alles andere fällt weg. Gefiltert wird allein,
// was der Server geliefert hat: Summen und Stufen bleiben seine Werte.

import {
  MONEY_STAGES,
  PARTNER_PAGE_PARAM,
  commissionCounterpart,
  commissionLevelLabel,
  formatMonth,
  monthOptions,
  partnerTabSearch,
} from "./salesPartnerView.mjs";
import { SUCH_PARAMETER, merkeSuchwort, suchwort } from "./suchSpeicher.mjs";

export const FILTER_SUCHE_MAX = 80;
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const MONATE_ZURUECK = 12;

const wahl = (value, label) => Object.freeze({ value, label });
const KORREKTUR = "korrektur";

const KUNDENKONTO = Object.freeze([wahl("active", "Aktiv"), wahl("pending", "In Prüfung"), wahl("inactive", "Inaktiv")]);
const PARTNERSTATUS = Object.freeze([wahl("active", "Aktiv"), wahl("inactive", "Inaktiv")]);
const LEVEL = Object.freeze([wahl("ja", "Zählt"), wahl("nein", "Zählt nicht")]);
const STUFEN = Object.freeze(MONEY_STAGES.map((s) => wahl(s.state, s.label)));
const HERKUNFT = Object.freeze([...[0, 1, 2].map((e) => wahl(String(e), commissionLevelLabel(e))), wahl(KORREKTUR, "Korrekturen ohne Ebene")]);
const AUSZAHLUNG = Object.freeze([wahl("offen", "Noch nicht ausgezahlt"), wahl("ausgezahlt", "Ausgezahlt"), wahl("storniert", "Storniert und Storno")]);
const EBENEN = Object.freeze([wahl("1", "Ebene 1"), wahl("2", "Ebene 2")]);

const suche = (platzhalter) => Object.freeze({ key: "q", art: "suche", label: "Suche", platzhalter });
const auswahl = (key, label, alle, optionen) => Object.freeze({ key, art: "wahl", label, alle, optionen });
const monat = (alle) => Object.freeze({ key: "monat", art: "monat", label: "Monat", alle });

// Reihenfolge = Reihenfolge in der Leiste und in der Adresse.
const ANSICHTEN = Object.freeze({
  customers: Object.freeze([suche("Firma"), auswahl("status", "Kundenkonto", "Alle Konten", KUNDENKONTO), auswahl("level", "Kunden-Level", "Alle Kunden", LEVEL)]),
  commissions: Object.freeze([monat(null), suche("Kunde, Partner oder Vorgang"), auswahl("status", "Status", "Alle Stufen", STUFEN), auswahl("ebene", "Herkunft", "Alle Buchungen", HERKUNFT)]),
  "credit-notes": Object.freeze([monat("Alle Monate"), suche("Nummer der Gutschrift"), auswahl("status", "Auszahlung", "Alle Gutschriften", AUSZAHLUNG)]),
  team: Object.freeze([suche("Name"), auswahl("status", "Status", "Alle Partner", PARTNERSTATUS), auswahl("ebene", "Ebene", "Beide Ebenen", EBENEN)]),
});
const felderVon = (ansicht) => (Object.prototype.hasOwnProperty.call(ANSICHTEN, ansicht) ? ANSICHTEN[ansicht] : []);

const sucheBereinigt = (v) => v.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim().slice(0, FILTER_SUCHE_MAX).trim();

function gueltig(feld, roh) {
  if (typeof roh !== "string" || roh === "") return "";
  if (feld.art === "suche") return sucheBereinigt(roh);
  if (feld.art === "monat") return MONAT.test(roh) ? roh : "";
  return feld.optionen.some((o) => o.value === roh) ? roh : "";
}

/** Filterwerte einer Ansicht aus der Adresse: je Feld der gültige Wert oder "". */
export function partnerFilterWerte(ansicht, search) {
  const p = new URLSearchParams(typeof search === "string" ? search : "");
  return Object.fromEntries(felderVon(ansicht).map((f) => [f.key, gueltig(f, f.art === "suche" ? suchwort(p.get(SUCH_PARAMETER)) : p.get(f.key))]));
}

/** Suchteil einer Ansicht mit ihren Filtern: „?page=customers&status=active". */
export function partnerFilterSearch(ansicht, werte) {
  const p = new URLSearchParams(partnerTabSearch(ansicht));
  if (p.has(PARTNER_PAGE_PARAM)) {
    for (const f of felderVon(ansicht)) {
      const v = gueltig(f, werte ? werte[f.key] : "");
      if (v && f.art === "suche") p.set(SUCH_PARAMETER, merkeSuchwort(v));
      else if (v) p.set(f.key, v);
    }
  }
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Bereinigte Form der Adresse: Ansicht und ihre gültigen Filter, sonst nichts. */
export const partnerAnsichtSearch = (ansicht, search) => partnerFilterSearch(ansicht, partnerFilterWerte(ansicht, search));

const mitStufen = (entries) => (entries || []).some((e) => e.state);

/** Felder der Leiste mit ihren Auswahlwerten. Nennt der Server keine Stufen, entfällt deren Filter. */
export function filterFelder(ansicht, { entries, creditNotes, monate } = {}) {
  return felderVon(ansicht)
    .filter((f) => !(ansicht === "commissions" && f.key === "status" && !mitStufen(entries)))
    .map((f) => (f.art !== "monat" ? f : {
      ...f,
      optionen: monate || [...new Set((creditNotes || []).map((c) => c.periodMonth).filter(Boolean))].sort().reverse()
        .map((value) => ({ value, label: formatMonth(value) })),
    }));
}

/** Monat der Provisionen: der gewünschte, solange er nicht nach dem Servermonat liegt; sonst der Servermonat. */
export function monatsWahl(serverMonat, gewuenscht) {
  if (!serverMonat) return { monat: gewuenscht || null, optionen: [] };
  const gilt = gewuenscht && gewuenscht <= serverMonat ? gewuenscht : serverMonat;
  const optionen = monthOptions(serverMonat, MONATE_ZURUECK);
  if (!optionen.some((o) => o.value === gilt)) optionen.push({ value: gilt, label: formatMonth(gilt) });
  return { monat: gilt, optionen };
}

/** Die gesetzten Filter als { key, text }; ein Wert gleich `standard` ist keiner. */
export function aktiveFilter(felder, werte, standard = {}) {
  return felder.filter((f) => werte[f.key] && werte[f.key] !== standard[f.key]).map((f) => {
    const w = werte[f.key];
    const label = f.art === "suche" ? w : (f.optionen.find((o) => o.value === w)?.label ?? (f.art === "monat" ? formatMonth(w) : w));
    return { key: f.key, text: `${f.label}: ${label}` };
  });
}

/** „3 von 14 Kunden". */
export const trefferText = (treffer, gesamt, [eins, mehrere]) => `${treffer} von ${gesamt} ${gesamt === 1 ? eins : mehrere}`;

const klein = (v) => (typeof v === "string" ? v.toLocaleLowerCase("de") : "");
const enthaelt = (q, ...texte) => { const s = klein(q); return !s || texte.some((t) => klein(t).includes(s)); };

export const filterCustomers = (liste, w) => liste.filter((c) =>
  enthaelt(w.q, c.companyName) && (!w.status || c.accountStatus === w.status)
  && (!w.level || (c.previous.active === true) === (w.level === "ja")));

export function filterCommissions(entries, w) {
  const status = mitStufen(entries) ? w.status : "";
  const ebene = (e) => (e.level === null ? KORREKTUR : String(e.level));
  return entries.filter((e) => enthaelt(w.q, e.reference, commissionCounterpart(e))
    && (!status || e.state === status) && (!w.ebene || ebene(e) === w.ebene));
}

export function filterTeam(team, w) {
  const passt = (ebene) => (m) => enthaelt(w.q, m.name) && (!w.status || m.status === w.status) && (!w.ebene || w.ebene === ebene);
  return { ...team, level1: team.level1.filter(passt("1")), level2: team.level2.filter(passt("2")) };
}

const auszahlung = (cn) => {
  if (cn.kind === "cancellation" || cn.cancelled === true) return "storniert";
  if (cn.payoutStatus === "paid") return "ausgezahlt";
  return cn.payoutStatus === "open" ? "offen" : "";
};
export const filterCreditNotes = (liste, w) => liste.filter((cn) =>
  enthaelt(w.q, cn.number) && (!w.monat || cn.periodMonth === w.monat) && (!w.status || auszahlung(cn) === w.status));
