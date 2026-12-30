/* ── Suchwörter nur im Arbeitsspeicher ──────────────────────────────────────
   Gesucht wird nach Namen, Firmen und E-Mail-Adressen. In der Adresse steht statt des Wortes eine zufällige Kennung
   (?s=…), das Wort dazu kennt allein dieser Tab. Zurück aus einem Detail zeigt dieselbe Suche; nach dem Neuladen, in
   einem neuen Tab oder nach dem Abmelden ist das Suchfeld leer. Bewusst kein Browserspeicher und kein Verlaufszustand:
   beide überleben den Tab. Zufällig, damit eine frühere Adresse nach dem Neuladen nie auf ein anderes Wort zeigt. */

export const SUCH_PARAMETER = "s";
export const SUCHWORT_HINWEIS = "Suchbegriffe werden nicht gespeichert. Bitte geben Sie den Begriff erneut ein.";
/** Der Server kennt die Suche (noch) nicht: Die Liste bleibt nutzbar, ohne Suchbegriff. */
export const SUCHE_FEHLT_HINWEIS = "Die Suche ist gerade nicht verfügbar. Sie sehen die Liste ohne Suchbegriff. Bitte versuchen Sie es später erneut.";
const HOECHSTENS = 200;
const woerter = new Map(); // Kennung → Wort, zuletzt benutzte am Ende

const neueKennung = () => Array.from(globalThis.crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Kennung zu einem Suchwort; dasselbe Wort behält seine Kennung. Leer bleibt leer. */
export function merkeSuchwort(wort) {
  const w = String(wort ?? "").trim();
  if (!w) return "";
  let kennung = "";
  for (const [k, v] of woerter) if (v === w) { kennung = k; break; }
  if (!kennung) kennung = neueKennung();
  woerter.delete(kennung);
  woerter.set(kennung, w);
  while (woerter.size > HOECHSTENS) woerter.delete(woerter.keys().next().value);
  return kennung;
}

/** Suchwort zu einer Kennung — unbekannt oder vergessen: "". */
export function suchwort(kennung) {
  const w = woerter.get(kennung);
  if (w === undefined) return "";
  woerter.delete(kennung);
  woerter.set(kennung, w);
  return w;
}

/** Beim Abmelden und Sitzungsende: Das nächste Konto in diesem Tab sieht keine fremde Suche. */
export const leereSuchworte = () => woerter.clear();

/**
 * Suchteil einer Adresse ohne Suchtext: Das frühere ?q=… und eine Kennung, die dieser Tab nicht kennt, fallen weg.
 * Alles andere bleibt; ohne Fund kommt die Eingabe unverändert zurück.
 */
export function ohneSuchtext(search) {
  const text = typeof search === "string" ? search : "";
  const p = new URLSearchParams(text);
  const unbekannt = p.has(SUCH_PARAMETER) && suchwort(p.get(SUCH_PARAMETER)) === "";
  if (!p.has("q") && !unbekannt) return text;
  p.delete("q");
  if (unbekannt) p.delete(SUCH_PARAMETER);
  const s = p.toString();
  return s ? `?${s}` : "";
}
