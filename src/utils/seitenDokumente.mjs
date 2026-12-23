/* ── Dokumente der öffentlichen Leseseiten (2026-12-24) ───────────────────────────────────────────────────────────────
   Baut aus der FERTIGEN index.html die Fassung mit dem Kopf einer Leseseite (seitenKoepfe.mjs). Jede ausgetauschte Stelle
   muss genau einmal vorkommen — sonst bricht der Build ab, statt still einen falschen Kopf auszuliefern. Die
   Unternehmensangabe für Suchmaschinen (JSON-LD) steht nur auf der Startseite und entfällt hier.
   Nur für den Build (Node), nicht im Bündel der Anwendung. */
import { HAUPTADRESSE, SEITEN_KOEPFE } from "./seitenKoepfe.mjs";

const maskiert = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const STELLEN = Object.freeze({
  titel: /<title>[^<]*<\/title>/g,
  beschreibung: /<meta name="description" content="[^"]*" \/>/g,
  massgeblich: /<link rel="canonical" href="[^"]*" \/>/g,
  ogAdresse: /<meta property="og:url" content="[^"]*" \/>/g,
  ogTitel: /<meta property="og:title" content="[^"]*" \/>/g,
  ogBeschreibung: /<meta property="og:description" content="[^"]*" \/>/g,
  twitterTitel: /<meta name="twitter:title" content="[^"]*" \/>/g,
  twitterBeschreibung: /<meta name="twitter:description" content="[^"]*" \/>/g,
  unternehmen: /\s*<script type="application\/ld\+json">[^<]*<\/script>/g,
});

export function seitenDokument(indexHtml, kopf) {
  const titel = maskiert(kopf.titel);
  const beschreibung = maskiert(kopf.beschreibung);
  const adresse = `${HAUPTADRESSE}${kopf.pfad}`;
  const neu = {
    titel: `<title>${titel}</title>`,
    beschreibung: `<meta name="description" content="${beschreibung}" />${kopf.indexieren ? "" : '\n    <meta name="robots" content="noindex" />'}`,
    massgeblich: `<link rel="canonical" href="${adresse}" />`,
    ogAdresse: `<meta property="og:url" content="${adresse}" />`,
    ogTitel: `<meta property="og:title" content="${titel}" />`,
    ogBeschreibung: `<meta property="og:description" content="${beschreibung}" />`,
    twitterTitel: `<meta name="twitter:title" content="${titel}" />`,
    twitterBeschreibung: `<meta name="twitter:description" content="${beschreibung}" />`,
    unternehmen: "",
  };
  let html = String(indexHtml);
  if (/<meta name="robots"/.test(html)) throw new Error(`seiten${kopf.pfad}.html: index.html trägt schon eine robots-Angabe`);
  for (const [stelle, muster] of Object.entries(STELLEN)) {
    const treffer = html.match(muster) || [];
    if (treffer.length !== 1) throw new Error(`seiten${kopf.pfad}.html: ${stelle} ${treffer.length}× in index.html statt genau 1×`);
    html = html.replace(muster, () => neu[stelle]);
  }
  return html;
}

/** Alle Dokumente als [Dateiname im Build, Inhalt]. */
export function seitenDokumente(indexHtml) {
  return SEITEN_KOEPFE.map((k) => [`seiten${k.pfad}.html`, seitenDokument(indexHtml, k)]);
}
