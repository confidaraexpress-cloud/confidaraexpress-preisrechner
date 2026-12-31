/* ── Köpfe der öffentlichen Leseseiten (2026-12-24) ───────────────────────────────────────────────────────────────────
   Bis dahin bekam jede Adresse dieselbe index.html: gleicher Titel, gleiche Beschreibung und „maßgeblich ist /login".
   Suchmaschinen hielten Impressum, Rechtsseiten und Startseite deshalb für Kopien der Anmeldung. Jetzt trägt jede
   öffentliche Leseseite ihren eigenen Kopf. Die Dokumente entstehen im Build aus der fertigen index.html
   (vite.config.js → dist/seiten/<name>.html) — dieselbe Anwendung, sichtbar ändert sich nichts.

   Eine Quelle für Build, nginx.conf (seitenKoepfe.test.mjs gleicht ab), Sitemap und den Titel beim Seitenwechsel.

   `indexieren: false`:
     • /agb und /datenschutz: Die veröffentlichten Fassungen nennen noch die frühere Unternehmensform (Canonical 5.6/5.7).
       Sie bleiben für jeden Besucher erreichbar, sollen aber nicht neu in Suchergebnissen erscheinen, bis die neuen
       Fassungen veröffentlicht sind. Danach: Eintrag auf true, Adresse in public/sitemap.xml aufnehmen.
     • /demo setzt noindex schon heute selbst (DemoApp.jsx); hier steht es ab dem ersten Byte.
     • /partnervereinbarung und /partner-registrieren sind Einladungswege, keine Suchziele — wie bisher. */
export const HAUPTADRESSE = "https://confidaraexpress.de";
export const STANDARD_TITEL = "ConfidaraExpress | Kundenportal";

export const SEITEN_KOEPFE = Object.freeze([
  { pfad: "/impressum", titel: "Impressum | ConfidaraExpress", indexieren: true,
    beschreibung: "Impressum von ConfidaraExpress: Anbieter, Anschrift, Telefon und E-Mail des B2B-Versandportals." },
  { pfad: "/widerruf", titel: "Hinweise für Geschäftskunden | ConfidaraExpress", indexieren: true,
    beschreibung: "Hinweise für Geschäftskunden von ConfidaraExpress: Angebot nur für Unternehmer, Stornierung, Kündigung und Widerruf einer Einwilligung." },
  { pfad: "/versicherungsinformationen", titel: "Informationen zur Transportversicherung | ConfidaraExpress", indexieren: true,
    beschreibung: "Wie die optionale Transportversicherung bei ConfidaraExpress funktioniert, welche Voraussetzungen und Grenzen gelten können und was im Schadenfall zu tun ist." },
  { pfad: "/agb", titel: "Allgemeine Geschäftsbedingungen | ConfidaraExpress", indexieren: false,
    beschreibung: "Allgemeine Geschäftsbedingungen von ConfidaraExpress, dem Versandportal für Geschäftskunden." },
  { pfad: "/datenschutz", titel: "Datenschutzerklärung | ConfidaraExpress", indexieren: false,
    beschreibung: "Datenschutzerklärung von ConfidaraExpress, dem Versandportal für Geschäftskunden." },
  { pfad: "/partnervereinbarung", titel: "Vertriebspartnervereinbarung | ConfidaraExpress", indexieren: false,
    beschreibung: "Vertriebspartnervereinbarung von ConfidaraExpress." },
  { pfad: "/partner-registrieren", titel: "Vertriebspartner werden | ConfidaraExpress", indexieren: false,
    beschreibung: "Als Vertriebspartner von ConfidaraExpress registrieren." },
  { pfad: "/demo", titel: STANDARD_TITEL, indexieren: false,
    beschreibung: "Öffentliche Demo des ConfidaraExpress-Kundenportals mit Beispieldaten." },
].map(Object.freeze));

const normiert = (pfad) => {
  if (typeof pfad !== "string") return "";
  const p = pfad.toLowerCase();
  return p.length > 1 && p.endsWith("/") ? p.slice(0, -1) : p;
};

export function seitenKopf(pfad) {
  const p = normiert(pfad);
  return SEITEN_KOEPFE.find((k) => k.pfad === p) || null;
}

/* Der Tab-Titel nach einem Wechsel innerhalb der Anwendung: Eine Leseseite zeigt ihren Titel, und wer sie verlässt,
   bekommt wieder den allgemeinen. Alle übrigen Titel (z. B. die der Anmeldung) bleiben, wie sie sind. */
export function titelNachWechsel(pfad, bisher) {
  const kopf = seitenKopf(pfad);
  if (kopf) return kopf.titel;
  return SEITEN_KOEPFE.some((k) => k.titel === bisher) ? STANDARD_TITEL : bisher;
}
