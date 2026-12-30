import React from "react";
import { CONDITION_TEXTS, conditionRows, levelRows } from "../../utils/partnerConditionsView.mjs";

/* ── Konditionen im Vergleich ────────────────────────────────────────────────
   Dieselbe Darstellung in der Verwaltung und im Partnerportal: je Kondition der
   bisherige und der vorgeschlagene Wert und der Unterschied in Worten. Eine
   geänderte Zeile trägt ihr Gewicht im Text („+2,00 Prozentpunkte“), nicht nur
   in der Farbe. Mobil wird jede Zeile ein Block mit beschrifteten Werten.
   Texte und Zahlen kommen aus utils/partnerConditionsView.mjs. */
export function KonditionenVergleich({ from, to, atStart = null, effectiveFrom = null, fromLabel = CONDITION_TEXTS.today, toLabel = CONDITION_TEXTS.proposed, caption, id }) {
  const zeilen = conditionRows({ from, to, atStart, effectiveFrom });
  if (zeilen.length === 0) return null;
  return (
    <table className="kon-tabelle" id={id}>
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Kondition</th>
          <th scope="col">{fromLabel}</th>
          <th scope="col">{toLabel}</th>
          <th scope="col">{CONDITION_TEXTS.difference}</th>
        </tr>
      </thead>
      <tbody>
        {zeilen.map((z) => (
          <tr key={z.key} data-kondition={z.key} className={z.changed ? "kon-geaendert" : undefined}>
            <th scope="row">{z.label}</th>
            <td data-label={fromLabel}>{z.from}</td>
            <td data-label={toLabel}>{z.to}</td>
            <td data-label={CONDITION_TEXTS.difference}>
              {z.difference}
              {z.note && <span className="kon-notiz">{z.note}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Alle Kunden- und Paket-Level einer Fassung, eingeklappt. */
export function KonditionenLevel({ terms, title = CONDITION_TEXTS.allLevels, id }) {
  const zeilen = levelRows(terms);
  if (zeilen.length === 0) return null;
  return (
    <details className="kon-level" id={id}>
      <summary>{title}</summary>
      <table className="kon-tabelle kon-tabelle--level">
        <caption className="sr-only">Schwelle und Bonus je Level für aktive Kunden und versendete Pakete.</caption>
        <thead>
          <tr><th scope="col">Level</th><th scope="col">Aktive Kunden</th><th scope="col">Versendete Pakete</th></tr>
        </thead>
        <tbody>
          {zeilen.map((z) => (
            <tr key={z.level}>
              <th scope="row">{`Level ${z.level}`}</th>
              <td data-label="Aktive Kunden">{z.customers}</td>
              <td data-label="Versendete Pakete">{z.packages}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

export default KonditionenVergleich;
