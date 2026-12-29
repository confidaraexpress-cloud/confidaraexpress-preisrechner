import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { checkAdminProviderInvoice, recordAdminProviderInvoice } from "../../api/adminApi";
import { decodeText } from "../../utils/inventoryImportCsv.mjs";
import { INVOICE_CURRENCIES, MAX_INVOICE_ROWS, readProviderInvoiceText } from "../../utils/providerInvoiceText.mjs";
import {
  BILLING_OPTIONS, PROVIDER_INVOICE_TEXT as T, controlSum, emptyInvoiceRow, invoiceRowView, orderKey, providerInvoicePayload, readProviderInvoiceResult, readingNotes, sourceText,
} from "../../utils/adminProviderInvoiceView.mjs";

/* ── Später eingegangene Anbieterrechnung abgleichen (Buchungsklärung, 2026-12-29) ─────────────────────────────────
   Datei wählen oder Text einfügen → der Browser liest Auftragsnummern und Beträge, der Server ordnet zu und vergleicht
   (Vorschau) → „Übernehmen“ speichert die eindeutigen Aufträge. Jede Eingabe bleibt änderbar; jede Änderung verwirft die
   Vorschau. Unklares übernimmt der Server nie. */

const ID = "adm-provider-invoice";
const MAX_BYTES = 10 * 1024 * 1024;
let laufend = 0;
const mitSchluessel = (zeile) => ({ ...zeile, key: ++laufend });
const leer = () => ({ invoiceNumber: "", currency: "EUR", rows: [mitSchluessel(emptyInvoiceRow())] });

async function dateiText(datei) {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  if (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) {
    const { pdfText } = await import("./pdfBlatt.js");
    return pdfText(bytes);
  }
  return decodeText(bytes).text;
}

export function ProviderInvoiceSection({ onRecorded }) {
  const [offen, setOffen] = useState(false);
  const [form, setForm] = useState(leer);
  const [text, setText] = useState("");
  const [ergebnis, setErgebnis] = useState(null);
  const [fehler, setFehler] = useState(null);
  const [laeuft, setLaeuft] = useState(null);
  const [meldung, setMeldung] = useState("");
  const [hinweise, setHinweise] = useState([]);   // Auffälliges beim Lesen; bleibt stehen, bis neu gelesen wird
  const [summen, setSummen] = useState(null);     // Summenzeilen der gelesenen Rechnung; ohne gelesene Rechnung keine Kontrollsumme
  const datei = useRef(null);
  const lebt = useRef(true);
  const unterwegs = useRef(false);
  const meldungRef = useRef(null);
  useEffect(() => { lebt.current = true; return () => { lebt.current = false; }; }, []);
  // Der Knopf „übernehmen“ verschwindet mit dem Speichern — der Fokus geht auf das Ergebnis.
  useEffect(() => { if (meldung) meldungRef.current?.focus(); }, [meldung]);

  const aendere = (patch) => { setForm((f) => ({ ...f, ...patch })); setErgebnis(null); setFehler(null); setMeldung(""); };
  const aendereZeile = (key, patch) => aendere({ rows: form.rows.map((z) => (z.key === key ? { ...z, ...patch } : z)) });
  const umschalten = () => {
    if (!offen) { setForm(leer()); setText(""); setErgebnis(null); setFehler(null); setMeldung(""); setHinweise([]); setSummen(null); }
    setOffen(!offen);
  };

  const sende = async (speichern, stand = form) => {
    if (unterwegs.current) return;
    const anfrage = providerInvoicePayload(stand);
    if (anfrage.error) {
      setFehler(anfrage);
      const zeile = stand.rows[anfrage.index];
      document.getElementById(anfrage.field === "number" ? `${ID}-number` : `${ID}-${anfrage.field}-${zeile.key}`)?.focus();
      return;
    }
    unterwegs.current = true; setLaeuft(speichern ? "save" : "check"); setFehler(null); setMeldung("");
    try {
      const r = await (speichern ? recordAdminProviderInvoice : checkAdminProviderInvoice)(anfrage.body);
      const d = await r.json().catch(() => null);
      if (!lebt.current || r.status === 401 || r.status === 403) return;
      const a = readProviderInvoiceResult(r.status, d, { saving: speichern });
      if (!a.ok) { if (speichern) setErgebnis(null); setFehler({ error: a.text }); return; }
      setErgebnis(a);
      if (a.recorded) { setMeldung(a.summary); if (onRecorded) onRecorded(); }
    } catch {
      if (lebt.current) { if (speichern) setErgebnis(null); setFehler({ error: speichern ? T.saveUnclear : T.failed }); }
    } finally {
      unterwegs.current = false;
      if (lebt.current) setLaeuft(null);
    }
  };

  // Gelesenes füllt die Zeilen, und die Vorschau folgt ohne weiteren Klick; fehlt etwas, steht es am Feld.
  const uebernehmeText = (inhalt) => {
    let gelesen;
    try { gelesen = readProviderInvoiceText(inhalt); } catch { setErgebnis(null); setHinweise([]); setSummen(null); setFehler({ error: T.textTooLong }); return; }
    setHinweise(readingNotes(gelesen, MAX_INVOICE_ROWS)); setSummen(gelesen.rows.length === 0 ? null : gelesen.totals);
    if (gelesen.rows.length === 0) { setErgebnis(null); setFehler({ error: T.nothingRead }); return; }
    const stand = { invoiceNumber: gelesen.invoiceNumber, currency: gelesen.currency,
      rows: gelesen.rows.slice(0, MAX_INVOICE_ROWS).map((z) => mitSchluessel({ ...emptyInvoiceRow(), ...z })) };
    aendere(stand);
    sende(false, stand);
  };
  const waehleDatei = async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_BYTES) { setFehler({ error: T.fileTooLarge }); return; }
    setLaeuft("read"); setFehler(null); setMeldung("");
    let inhalt = null, grund = T.fileUnreadable;
    try { inhalt = await dateiText(f); } catch (err) { if (err?.code === "TOO_MANY_PAGES") grund = T.tooManyPages; }
    if (!lebt.current) return;
    setLaeuft(null);
    if (inhalt === null) { setErgebnis(null); setHinweise([]); setFehler({ error: grund }); }
    else uebernehmeText(inhalt);
  };

  const beschaeftigt = laeuft !== null;
  const zeilenfehler = (z, feld) => (fehler && fehler.field === feld && form.rows[fehler.index]?.key === z.key ? fehler.error : null);
  const fertig = ergebnis && ergebnis.recorded;
  const kontrolle = summen ? controlSum(form.rows, summen, form.currency) : null;

  return (
    <section id={ID} aria-labelledby={`${ID}-title`}>
      <div className="adm-section-head">
        <div>
          <h2 className="adm-section-title" id={`${ID}-title`}>{T.title}</h2>
          <p className="adm-section-sub">{T.sub}</p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" id={`${ID}-toggle`} aria-expanded={offen} disabled={beschaeftigt} onClick={umschalten}>
          {offen ? T.close : T.open}
        </button>
      </div>
      {offen && (
        <div className="ce-card adm-invoice">
          <div className="adm-invoice-source">
            <div>
              <input ref={datei} id={`${ID}-file`} className="sr-only" type="file" accept=".pdf,.csv,.txt,application/pdf,text/csv,text/plain"
                tabIndex={-1} aria-hidden="true" onChange={waehleDatei} />
              <button type="button" className="btn btn-primary btn-sm" disabled={beschaeftigt} onClick={() => datei.current?.click()}>
                {laeuft === "read" ? T.reading : T.file}
              </button>
              <p className="field-hint">{T.fileHint}</p>
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${ID}-text`}>{T.paste}</label>
              <textarea className="field-input" id={`${ID}-text`} rows={3} value={text} disabled={beschaeftigt} spellCheck={false}
                onChange={(e) => setText(e.target.value)}
                onPaste={(e) => { const feld = e.currentTarget; setTimeout(() => { if (lebt.current) uebernehmeText(feld.value); }, 0); }}
                onBlur={() => { if (text.trim() && form.rows.every((z) => !z.orderReference)) uebernehmeText(text); }} />
            </div>
          </div>

          <div className="adm-invoice-head">
            <div className="field">
              <label className="field-label" htmlFor={`${ID}-number`}>{T.number}</label>
              <input className={`field-input${fehler?.field === "number" ? " field-input-error" : ""}`} id={`${ID}-number`} autoComplete="off" maxLength={64}
                value={form.invoiceNumber} disabled={beschaeftigt} aria-invalid={fehler?.field === "number" ? true : undefined}
                aria-describedby={fehler ? `${ID}-error` : undefined} onChange={(e) => aendere({ invoiceNumber: e.target.value })} />
            </div>
            <div className="field">
              <label className="field-label" htmlFor={`${ID}-currency`}>{T.currency}</label>
              <select className="field-input" id={`${ID}-currency`} value={form.currency} disabled={beschaeftigt} onChange={(e) => aendere({ currency: e.target.value })}>
                {INVOICE_CURRENCIES.map((w) => <option key={w}>{w}</option>)}
              </select>
            </div>
          </div>

          {hinweise.map((h) => <p className="adm-invoice-result adm-invoice-result--warn" key={h} role="status" data-invoice-note>{h}</p>)}
          <ul className="adm-invoice-rows">
            {form.rows.map((z, i) => {
              const r = ergebnis ? ergebnis.results.get(orderKey(z.orderReference)) : null;
              const sicht = r ? invoiceRowView(r) : null;
              const name = `${z.orderReference || `Zeile ${i + 1}`}`;
              return (
                <li className="adm-invoice-row" key={z.key}>
                  <div className="field">
                    <label className="field-label" htmlFor={`${ID}-order-${z.key}`}>{T.order}</label>
                    <input className={`field-input${zeilenfehler(z, "order") ? " field-input-error" : ""}`} id={`${ID}-order-${z.key}`} autoComplete="off" maxLength={64}
                      value={z.orderReference} disabled={beschaeftigt} aria-invalid={zeilenfehler(z, "order") ? true : undefined}
                      aria-describedby={zeilenfehler(z, "order") ? `${ID}-error` : undefined} onChange={(e) => aendereZeile(z.key, { orderReference: e.target.value, source: null })} />
                  </div>
                  <div className="field">
                    <label className="field-label" htmlFor={`${ID}-amount-${z.key}`}>{T.amount}</label>
                    <input className={`field-input${zeilenfehler(z, "amount") ? " field-input-error" : ""}`} id={`${ID}-amount-${z.key}`} inputMode="decimal" autoComplete="off"
                      value={z.amount} disabled={beschaeftigt} aria-invalid={zeilenfehler(z, "amount") ? true : undefined}
                      aria-describedby={zeilenfehler(z, "amount") ? `${ID}-error` : undefined} onChange={(e) => aendereZeile(z.key, { amount: e.target.value, note: null })} />
                  </div>
                  <label className="adm-invoice-check">
                    <input type="checkbox" checked={z.collectionCharged} disabled={beschaeftigt} onChange={(e) => aendereZeile(z.key, { collectionCharged: e.target.checked, collectionNote: null })} />
                    <span>{T.collection}</span>
                  </label>
                  <button type="button" className="btn btn-ghost btn-sm" aria-label={`${T.removeRow}: ${name}`} disabled={beschaeftigt || form.rows.length === 1}
                    onClick={() => aendere({ rows: form.rows.filter((x) => x.key !== z.key) })}>{T.removeRow}</button>
                  {(r?.status === "decision_needed" || z.billing) && (
                    <div className="field adm-invoice-billing">
                      <label className="field-label" htmlFor={`${ID}-billing-${z.key}`}>{T.billing}</label>
                      <select className="field-input" id={`${ID}-billing-${z.key}`} value={z.billing} disabled={beschaeftigt} onChange={(e) => aendereZeile(z.key, { billing: e.target.value })}>
                        <option value="">Bitte wählen</option>
                        {BILLING_OPTIONS.map(([w, label]) => <option key={w} value={w}>{label}</option>)}
                      </select>
                    </div>
                  )}
                  {z.source && <p className="field-hint" data-invoice-source>{sourceText(z.source)}</p>}
                  {[z.note, z.collectionNote].filter(Boolean).map((h) => <p className="adm-invoice-result" key={h} data-invoice-row-note>{h}</p>)}
                  {sicht && (
                    <p className={`adm-invoice-result adm-invoice-result--${sicht.tone}`} data-invoice-status={r.status}>
                      {sicht.text}
                      {Number.isSafeInteger(r.shipmentId) && <> <Link to={`/admin/shipments/${encodeURIComponent(r.shipmentId)}`}>Sendung #{r.shipmentId}</Link></>}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
          {kontrolle && <p className={`adm-invoice-result adm-invoice-result--${kontrolle.ok ? "ok" : "warn"}`} role="status" data-invoice-sum={kontrolle.ok ? "ok" : "abweichend"}>{kontrolle.text}</p>}

          {fehler && <div className="alert alert-error" id={`${ID}-error`} role="alert">{fehler.error}</div>}
          {meldung && <div className="alert alert-success" role="status" ref={meldungRef} tabIndex={-1}>{meldung}</div>}
          <div className="adm-invoice-actions">
            <button type="button" className="btn btn-ghost btn-sm" disabled={beschaeftigt || form.rows.length >= MAX_INVOICE_ROWS}
              onClick={() => aendere({ rows: [...form.rows, mitSchluessel(emptyInvoiceRow())] })}>{T.addRow}</button>
            <button type="button" className={`btn btn-sm ${ergebnis && !fertig && ergebnis.savable > 0 ? "btn-outline" : "btn-primary"}`} id={`${ID}-check`} disabled={beschaeftigt}
              onClick={() => sende(false)}>{laeuft === "check" ? T.checking : T.check}</button>
            {ergebnis && !fertig && ergebnis.savable > 0 && (
              <button type="button" className="btn btn-primary btn-sm" id={`${ID}-save`} disabled={beschaeftigt} onClick={() => sende(true)}>
                {laeuft === "save" ? T.saving : `${ergebnis.savable === 1 ? "1 Auftrag" : `${ergebnis.savable} Aufträge`} übernehmen`}
              </button>
            )}
          </div>
          {ergebnis && !fertig && ergebnis.savable > 0 && <p className="field-hint">{T.saveHint}{ergebnis.holds ? ` ${T.holdHint}` : ""}</p>}
        </div>
      )}
    </section>
  );
}
