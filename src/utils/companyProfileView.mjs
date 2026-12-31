/* utils/companyProfileView.mjs — die Anbieterangaben des Impressums aus der Serverantwort (Schritt 3, 2026-10-19).
   Reine Funktionen: kein Netz, kein Zustand, kein React.
   ─── DER SERVER ENTSCHEIDET, OB ES EINEN ANBIETER GIBT ────────────────────────
   GET /api/legal/company-profile liefert die zentralen Ausstellerangaben (Backend INVOICE_ISSUER_*) NUR, wenn dieser
   Aussteller einen gültigen Beleg ausstellen dürfte — sonst `{ status: "pre_formation" }`. Bei der Gründung werden
   die echten Angaben deshalb einmal in der Umgebung eingetragen; das Impressum folgt ohne neue Programmierung.
   ─── FAIL CLOSED ──────────────────────────────────────────────────────────────
   Jede andere Antwort (Fehler, fremde Form, fehlende Pflichtangabe) ergibt `null`: die Seite zeigt dann die
   Vorbereitungsdarstellung aus src/config/companyProfile.js — nie eine halbe oder erfundene Firmenangabe. */

const PFLICHT = Object.freeze(["name", "street", "postalCode", "city", "email"]);
const OPTIONAL = Object.freeze(["legalForm", "country", "phone", "managingDirectors", "seat", "registerCourt", "registerNumber", "vatId"]);
const LAENDER = Object.freeze({ DE: "Deutschland" });

const text = (w) => (typeof w === "string" && w.trim() !== "" ? w.trim() : null);

/** Die Anbieterangaben in genau der Form des Vertrags — oder `null`. */
export function readCompanyProfile(antwort) {
  if (!antwort || typeof antwort !== "object" || antwort.status !== "issuer") return null;
  const p = antwort.profile;
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const out = {};
  for (const k of PFLICHT) { const v = text(p[k]); if (v === null) return null; out[k] = v; }
  for (const k of OPTIONAL) out[k] = text(p[k]);
  // Ein eingetragener Anbieter nennt beide Registerangaben — oder keine.
  if ((out.registerCourt === null) !== (out.registerNumber === null)) return null;
  return Object.freeze(out);
}

/** Firmenzeile nach der Regel der Belege (Backend lib/invoicePdfFormat.js, formatCompanyName): Trägt der Name die
    Rechtsform schon, bleibt er; endet er auf ihre Kurzform („… UG“), wird sie ausgeschrieben; sonst folgt sie dem
    Namen. Verglichen wird an Wortgrenzen — „AG“ steckt nicht in „Testagentur“. */
export function companyNameLine({ name, legalForm }) {
  if (!legalForm) return name;
  const alsWort = (wort, ende) => new RegExp(`(^|[^\\p{L}\\p{N}])${wort.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}${ende}`, "iu");
  if (alsWort(legalForm, "([^\\p{L}\\p{N}]|$)").test(name)) return name;
  const kurzform = legalForm.split(/\s+/)[0];
  const stamm = kurzform !== legalForm && alsWort(kurzform, "$").test(name) ? name.slice(0, -kurzform.length).replace(/[\s,]+$/, "") : name;
  return `${stamm} ${legalForm}`.trim();
}

/** Ländername für die Anschrift — ein ISO-Code wird ausgeschrieben, sonst der Wert selbst. */
export function countryName(country) {
  if (!country) return "Deutschland";
  return Object.prototype.hasOwnProperty.call(LAENDER, country.toUpperCase()) ? LAENDER[country.toUpperCase()] : country;
}
