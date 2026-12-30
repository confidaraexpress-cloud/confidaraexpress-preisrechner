import React, { useCallback, useEffect, useRef, useState } from "react";
import { Werte } from "../ui/Werte";
import { ListSkeleton } from "../ui/StateView";
import { InlineError, InventoryDialog } from "./InventoryShared";
import { getOrderShippingPrefill } from "../../api/inventoryApi";
import { formatUnits, inventoryErrorText, mapOrderPrefillToShipment } from "../../utils/inventoryView.mjs";
import {
  selectionRows, initialSelection, selectionOutdated, reviewSelection, selectionItems, selectionSummary,
} from "../../utils/orderSelectionView.mjs";

/* ── Mengenwahl eines Auftrags ───────────────────────────────────────────────
   Je offener Position: mitsenden oder nicht, und wie viel. Der Dialog lädt beim
   Öffnen die frische Versandvorlage und reicht am Ende dieselbe Übergabe weiter
   wie „Versand vorbereiten“ — nur mit Auswahl. Er bucht und reserviert nichts;
   geprüft wird serverseitig bei Preisberechnung und Buchung.

   Aufrufer: Auftragsdetail (neue Auswahl) und „Neue Sendung“ (Mengen ändern).
   `previousItems` belegt die Auswahl desselben Auftrags wieder vor. */
export default function OrderPartialShipDialog({ orderId, previousItems = null, onClose, onChoose }) {
  const [vorlage, setVorlage] = useState(null);
  const [zeilen, setZeilen] = useState(null);
  const [wahl, setWahl] = useState({});
  const [fehler, setFehler] = useState("");
  const [laden, setLaden] = useState(true);
  const [geprueft, setGeprueft] = useState(false);
  const [beruehrt, setBeruehrt] = useState({});
  const uebergeben = useRef(false);
  const formRef = useRef(null);

  const lade = useCallback(async () => {
    setLaden(true); setFehler("");
    try {
      const res = await getOrderShippingPrefill(orderId);
      const body = await res.json().catch(() => null);
      if (!res.ok) { setFehler(inventoryErrorText(body, "Die offenen Mengen konnten nicht geladen werden.")); return; }
      const rows = selectionRows(body);
      if (!rows || !mapOrderPrefillToShipment(body)) { setFehler("Die offenen Mengen konnten nicht geladen werden."); return; }
      setVorlage(body); setZeilen(rows); setWahl(initialSelection(rows, previousItems));
    } catch { setFehler("Die offenen Mengen konnten nicht geladen werden."); }
    finally { setLaden(false); }
  }, [orderId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { lade(); }, [lade]);

  const setze = (id, aenderung) => setWahl((w) => ({ ...w, [id]: { ...w[id], ...aenderung } }));
  // Wieder ankreuzen füllt ein geleertes Feld mit dem Rest — sonst stünde sofort ein Fehler da.
  const umschalten = (z, on) => setze(z.id, on && !String(wahl[z.id].amount).trim() ? { on, amount: String(z.open) } : { on });

  const pruefung = zeilen ? reviewSelection(zeilen, wahl) : null;
  const waehlbar = zeilen ? zeilen.filter((z) => !z.inBooking) : [];
  const alleGewaehlt = waehlbar.every((z) => wahl[z.id]?.on);
  const summe = pruefung ? selectionSummary(pruefung) : null;
  // Ein leeres Feld ist beim Tippen kein Fehler, erst nach dem Verlassen oder Absenden.
  const sichtbarerFehler = (z) => (z.error && (geprueft || beruehrt[z.id] || String(wahl[z.id].amount).trim()) ? z.error : null);

  const absenden = (e) => {
    e.preventDefault();
    if (!pruefung || uebergeben.current) return;
    setGeprueft(true);
    const items = selectionItems(pruefung);
    if (!items) {
      const ziel = pruefung.rows.find((z) => z.error);
      formRef.current?.querySelector(ziel ? `#ops-menge-${ziel.id}` : "input[type=checkbox]:not(:disabled)")?.focus();
      return;
    }
    uebergeben.current = true;
    onChoose(mapOrderPrefillToShipment(vorlage, items));
  };

  return (
    <InventoryDialog
      open
      onClose={onClose}
      title="Mengen wählen"
      size="md"
      scrollBody
      footer={
        <>
          <button type="button" className="btn btn-outline" onClick={onClose}>Abbrechen</button>
          <button type="submit" form="ops-form" className="btn btn-primary" disabled={!pruefung || waehlbar.length === 0}>Auswahl übernehmen</button>
        </>
      }
    >
      <form id="ops-form" className="inv-form ops-form" onSubmit={absenden} noValidate ref={formRef}>
        <div className="inv-form-scroll">
          <InlineError text={fehler} onRetry={lade} />
          {laden && <ListSkeleton rows={2} label="Offene Mengen werden geladen" />}
          {!laden && pruefung && (
            <>
              <p className="inv-form-note">Wählen Sie, was in diese Sendung kommt. Der Rest bleibt für den Auftrag reserviert.</p>
              {selectionOutdated(zeilen, previousItems) && (
                <p className="inv-field-hint" role="status">Der Auftrag hat sich seit Ihrer letzten Auswahl geändert. Bitte prüfen Sie die Mengen.</p>
              )}
              {waehlbar.length > 1 && (
                <button type="button" className="btn btn-link ops-alle"
                        onClick={() => setWahl((w) => Object.fromEntries(zeilen.map((z) => [z.id, { ...w[z.id], on: !z.inBooking && !alleGewaehlt }])))}>
                  {alleGewaehlt ? "Alle abwählen" : "Alle auswählen"}
                </button>
              )}
              <ul className="inv-positions">
                {pruefung.rows.map((z) => {
                  const problem = sichtbarerFehler(z);
                  return (
                    <li key={z.id} className={`inv-position ops-position${z.on ? "" : " ops-position--aus"}`}>
                      <div className="ops-wahl">
                        <input type="checkbox" id={`ops-an-${z.id}`} checked={z.on} disabled={z.inBooking}
                               aria-describedby={`ops-stand-${z.id}`} onChange={(e) => umschalten(z, e.target.checked)} />
                        <label htmlFor={`ops-an-${z.id}`}>
                          <span className="inv-position-name">{z.name}</span>
                          {z.sku && <span className="inv-cell-meta"><span className="inv-cell-sku"><Werte>{z.sku}</Werte></span></span>}
                        </label>
                      </div>
                      <div className="ops-menge">
                        <label className="field-label" htmlFor={`ops-menge-${z.id}`}>Menge<span className="sr-only"> für {z.name}</span></label>
                        <input id={`ops-menge-${z.id}`} className="field-input" type="text" inputMode="numeric" autoComplete="off" maxLength={9}
                               value={wahl[z.id].amount} disabled={!z.on}
                               aria-invalid={problem ? "true" : undefined}
                               aria-describedby={`${problem ? `ops-fehler-${z.id} ` : ""}ops-stand-${z.id}`}
                               onChange={(e) => setze(z.id, { amount: e.target.value })}
                               onBlur={() => setBeruehrt((b) => ({ ...b, [z.id]: true }))} />
                        <span className="ops-von">von {formatUnits(z.open)}</span>
                      </div>
                      {problem && <p className="inv-field-error ops-zeile" id={`ops-fehler-${z.id}`}>{problem}</p>}
                      <p className="inv-position-preview" id={`ops-stand-${z.id}`}>
                        {z.inBooking
                          ? "Für diese Position wird gerade eine Sendung gebucht."
                          : `Bestellt ${formatUnits(z.ordered)}, versendet ${formatUnits(z.shipped)}, offen ${formatUnits(z.open)}.`}
                        {!z.inBooking && z.on && z.remaining !== null && ` Danach offen: ${formatUnits(z.remaining)}.`}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>
        {!laden && pruefung && (
          <div className="inv-stock-explain ops-summe" role="status">
            <p className="inv-stock-explain-title">Diese Sendung</p>
            {summe.content && <p>{summe.content}</p>}
            <p className={geprueft && !pruefung.ok ? "inv-field-error" : undefined}>{summe.rest}</p>
          </div>
        )}
      </form>
    </InventoryDialog>
  );
}
