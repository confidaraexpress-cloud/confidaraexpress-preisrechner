// Die Einstiege in die Kundendemo: feste Liste erlaubter Kennungen und die Kartentexte der Rechnerseite.
//
// Die neun Karten des öffentlichen Preisrechners (preisrechner/index.html) verlinken /demo?ziel=<kennung>. Die Demo kennt
// nur diese Kennungen; alles andere führt auf ihre Übersicht. Die Liste trägt keine Daten und keine Adressen der
// Anwendung: Was ein Ziel öffnet, entscheidet allein die Demo. Reine Daten ohne Importe, damit Tests und Build sie lesen.

/** Name des Parameters an /demo. */
export const DEMO_ZIEL_PARAMETER = "ziel";

const karte = (kennung, gruppe, motiv, titel, text) => Object.freeze({ kennung, gruppe, motiv, titel, text });

/** Reihenfolge und Texte der Karten; `motiv` ist der Name in components/ui/raumsymbole.mjs. */
export const DEMO_ZIEL_KARTEN = Object.freeze([
  karte("tarifvergleich", "versand", "tarifvergleich", "Tarifvergleich", "Preise und Laufzeiten direkt nebeneinander."),
  karte("buchung", "versand", "buchung", "Buchung", "Ein Angebot bis zur Bestätigung durchspielen."),
  karte("versanddokumente", "versand", "dokumente", "Versanddokumente", "Versandlabel und Begleitpapiere öffnen."),
  karte("sendungsverfolgung", "versand", "sendungsverfolgung", "Sendungsverfolgung", "Den Weg eines Pakets Schritt für Schritt sehen."),
  karte("rechnungen", "versand", "rechnung", "Rechnungen", "Offene und bezahlte Rechnungen einsehen."),
  karte("adressbuch", "versand", "adressbuch", "Adressbuch", "Empfänger einmal anlegen, immer wieder nutzen."),
  karte("bestand", "logistik", "bestand", "Artikel und Bestand", "Den Bestand Ihres eigenen Lagers prüfen."),
  karte("bewegungen", "logistik", "wareneingang", "Einbuchungen und Korrekturen", "Wareneingänge und Korrekturen mit Verlauf."),
  karte("auftraege", "logistik", "auftraege", "Aufträge", "Aufträge erfassen und als Sendung vorbereiten."),
]);

/** Die erlaubten Kennungen als Nachschlagetabelle ohne geerbte Schlüssel (Prüfung mit Object.hasOwn). */
export const DEMO_ZIELE = Object.freeze(Object.fromEntries(DEMO_ZIEL_KARTEN.map((k) => [k.kennung, k])));

/** Adresse einer Karte auf der Hauptdomain. */
export const demoZielAdresse = (kennung) => `https://confidaraexpress.de/demo?${DEMO_ZIEL_PARAMETER}=${kennung}`;
