import React, { useRef, useState } from "react";
import { AdminDetailLink } from "./AdminDetailLink";
import { ConfirmDialog } from "./ConfirmDialog";
import { DateField } from "./DateField";
import { Field } from "../ui/Field";
import {
  createInvoiceCreditNote, recordInvoicePayment, recordInvoiceRefund, reverseInvoiceCreditNote, reverseInvoicePayment,
} from "../../api/adminApi";
import { downloadAdminCreditNotePdf } from "../../utils/downloadInvoicePdf";
import { newIdempotencyKey } from "../../utils/idempotencyKey.mjs";
import { berlinToday } from "../../utils/manualInvoiceView.mjs";
import { useDialogFehler } from "../../hooks/useDialogFehler";
import { LEDGER_TEXT, VORGANG, gutschriftVersicherung, ledgerError, leeresFormular, vorgangBody } from "../../utils/adminInvoiceLedgerView.mjs";

// Zahlungen, Erstattungen und Gutschriften einer Rechnung (Admin). Anzeige und Dialoge; Regeln, Texte und Nutzdaten stehen
// in utils/adminInvoiceLedgerView.mjs, entschieden wird auf dem Server. Jeder geöffnete Dialog trägt einen eigenen
// Vorgangsschlüssel: Doppelklick und Wiederholung nach einem Verbindungsabbruch buchen nur einmal.

const SENDEN = Object.freeze({
  zahlung: (id, _ziel, body) => recordInvoicePayment(id, body),
  erstattung: (id, _ziel, body) => recordInvoiceRefund(id, body),
  aufhebung: (id, _ziel, body) => reverseInvoicePayment(id, body),
  gutschrift: (id, _ziel, body) => createInvoiceCreditNote(id, body),
  gutschriftAufheben: (id, ziel, body) => reverseInvoiceCreditNote(id, ziel, body),
});

const FELDER = Object.freeze([
  ["shipmentId", "adm-ledger-shipment"], ["amount", "adm-ledger-amount"], ["insurance", "adm-ledger-insurance"], ["paidOn", "adm-ledger-date"],
  ["reference", "adm-ledger-reference"], ["reason", "adm-ledger-reason"], ["approvedBy", "adm-ledger-approved"], ["acknowledgeRefund", "adm-ledger-refund-ack"],
]);

function LedgerDialog({ vorgang, invoiceId, ledger, subline, onClose, onDone }) {
  const { art, ziel = null, bezug = "" } = vorgang;
  const v = VORGANG[art];
  const schluessel = useRef(newIdempotencyKey());
  const [form, setForm] = useState(() => leeresFormular(art));
  const [errors, setErrors] = useState({});
  const [meldung, setMeldung] = useState("");
  const [busy, setBusy] = useState(false);
  const { meldungRef, zeigeFehler } = useDialogFehler(FELDER, errors, meldung);
  // Eine geänderte Angabe ist wieder ungeprüft: Ihre alte Fehlermeldung verschwindet.
  const setze = (feld) => (wert) => { setForm((f) => ({ ...f, [feld]: wert })); setErrors((e) => (e[feld] ? { ...e, [feld]: "" } : e)); };

  const senden = async () => {
    if (busy) return;
    const geprueft = vorgangBody(art, form, ledger, { key: schluessel.current, ziel });
    if (!geprueft.ok) zeigeFehler();
    setErrors(geprueft.errors || {});
    setMeldung("");
    if (!geprueft.ok) return;
    setBusy(true);
    try {
      const r = await SENDEN[art](invoiceId, ziel, geprueft.body);
      const d = await r.json().catch(() => ({}));
      if (r.ok) { onDone(v.fertig); return; }
      if (r.status === 401 || r.status === 403) return;   // zentrale Abmeldung
      const e = ledgerError(r.status, d);
      zeigeFehler();
      setErrors(e.errors);
      setMeldung(e.text);
    } catch {
      zeigeFehler();
      setMeldung(LEDGER_TEXT.netz);
    } finally {
      setBusy(false);
    }
  };

  const mitBetrag = art === "zahlung" || art === "erstattung" || art === "gutschrift";
  const mitDatum = art === "zahlung" || art === "erstattung";
  const mitFreigabe = art === "gutschrift" || art === "gutschriftAufheben";
  const versicherung = art === "gutschrift" ? gutschriftVersicherung(ledger, form.shipmentId) : null;
  return (
    <ConfirmDialog
      title={v.titel} text={v.text(ledger)} subline={bezug ? `${subline} · ${bezug}` : subline} note={LEDGER_TEXT.protokoll}
      confirmLabel={v.bestaetigen} irreversible busy={busy} busyLabel={v.laeuft} confirmId="adm-ledger-confirm"
      onCancel={() => { if (!busy) onClose(); }} onConfirm={senden}
    >
      {meldung && <p className="field-error" role="alert" id="adm-ledger-fehler" tabIndex={-1} ref={meldungRef}>{meldung}</p>}
      {art === "gutschrift" && ledger.sammel && (
        <Field id="adm-ledger-shipment" as="select" label="Sendung" required value={form.shipmentId} onChange={setze("shipmentId")} error={errors.shipmentId}
          hint="Gutgeschrieben wird nur diese Sendung, höchstens ihr Anteil. Alle anderen bleiben unverändert.">
          <option value="">Bitte wählen</option>
          {ledger.sendungen.map((s) => <option key={s.id} value={String(s.id)}>{`${s.nummer}, ${s.betrag}`}</option>)}
        </Field>
      )}
      {mitBetrag && (
        <Field id="adm-ledger-amount" label={art === "gutschrift" ? "Betrag brutto" : "Betrag"} required inputMode="decimal" unit={ledger.einheit}
          value={form.amount} onChange={setze("amount")} error={errors.amount} />
      )}
      {versicherung && (
        <Field id="adm-ledger-insurance" label="Davon steuerfreie Zusatzversicherung" optional inputMode="decimal" unit={ledger.einheit}
          value={form.insurance} onChange={setze("insurance")} error={errors.insurance} hint={`Auf der Rechnung: ${versicherung}. Leer lassen, wenn nur der Versand gutgeschrieben wird.`} />
      )}
      {mitDatum && (
        <>
          <DateField id="adm-ledger-date" label={art === "zahlung" ? "Eingegangen am" : "Zurückgezahlt am"} required max={berlinToday()}
            value={form.paidOn} onChange={setze("paidOn")} invalid={!!errors.paidOn} />
          {errors.paidOn && <p className="field-error" role="alert">{errors.paidOn}</p>}
          <Field id="adm-ledger-reference" label="Verwendungszweck oder Kontoauszug" optional maxLength={140}
            value={form.reference} onChange={setze("reference")} error={errors.reference} />
        </>
      )}
      {!mitDatum && (
        <Field id="adm-ledger-reason" as="textarea" rows={2} required maxLength={art === "aufhebung" ? 140 : 300}
          label={mitFreigabe ? "Begründung (steht auf dem Beleg)" : "Begründung"}
          value={form.reason} onChange={setze("reason")} error={errors.reason} />
      )}
      {mitFreigabe && (
        <Field id="adm-ledger-approved" label="Freigegeben durch (zweite Person)" required maxLength={120}
          value={form.approvedBy} onChange={setze("approvedBy")} error={errors.approvedBy} />
      )}
      {/* Ging die Zahlung erst ein, nachdem die Seite geladen war, verlangt der Server die Bestätigung: Dann erscheint sie hier. */}
      {art === "gutschrift" && (ledger.paid > 0 || errors.acknowledgeRefund || form.acknowledgeRefund) && (
        <label className="adm-mi-radio" htmlFor="adm-ledger-refund-ack">
          <input type="checkbox" id="adm-ledger-refund-ack" checked={form.acknowledgeRefund} onChange={(e) => setze("acknowledgeRefund")(e.target.checked)} />
          <span>Der Kunde hat bereits gezahlt. Eine zu viel gezahlte Summe erstatte ich gesondert.</span>
        </label>
      )}
      {errors.acknowledgeRefund && <p className="field-error" role="alert">{errors.acknowledgeRefund}</p>}
    </ConfirmDialog>
  );
}

function Zeile({ zeile, children }) {
  return (
    <li className={`adm-ledger-zeile${zeile.aufgehoben ? " adm-ledger-zeile--aufgehoben" : ""}`} data-eintrag={zeile.id}>
      <div className="adm-ledger-angaben">
        <span className="adm-ledger-titel">{zeile.titel}{zeile.aufgehoben && <span className="badge badge-gray">{LEDGER_TEXT.aufgehoben}</span>}</span>
        <span className="adm-ledger-neben">{[zeile.datum, ...zeile.angaben].join(" · ")}</span>
      </div>
      <span className="adm-ledger-betrag">{zeile.betrag}</span>
      {children && <div className="adm-ledger-weg">{children}</div>}
    </li>
  );
}

// Zahlungsstand, Verlauf und die beiden Buchungen; steht in der Karte „Zahlung“.
export function InvoicePayments({ ledger, invoiceId, subline, onDone }) {
  const [vorgang, setVorgang] = useState(null);
  const knopf = (art, id) => (
    <button type="button" id={id} className="btn btn-outline btn-sm" onClick={() => setVorgang({ art })}>{VORGANG[art].oeffnen}</button>
  );
  const aufheben = (ziel, bezug) => (
    <button type="button" className="btn btn-ghost btn-sm" aria-label={`${bezug} aufheben`} onClick={() => setVorgang({ art: "aufhebung", ziel, bezug })}>{VORGANG.aufhebung.oeffnen}</button>
  );
  return (
    <div className="adm-ledger" id="adm-inv-payments">
      {(ledger.kannZahlung || ledger.kannErstattung) && (
        <div className="adm-support">
          {ledger.kannZahlung && knopf("zahlung", "adm-ledger-pay")}
          {ledger.kannErstattung && knopf("erstattung", "adm-ledger-refund")}
        </div>
      )}
      <h3 className="adm-ledger-kopf">{LEDGER_TEXT.verlaufTitel}</h3>
      {ledger.altzahlung ? (
        <div className="adm-ledger-hinweis"><p>{LEDGER_TEXT.altzahlung}</p>{aufheben(null, "Zahlung")}</div>
      ) : ledger.zahlungen.length === 0 ? (
        <p className="adm-support-hint">{LEDGER_TEXT.verlaufLeer}</p>
      ) : (
        <ol className="adm-ledger-liste">
          {ledger.zahlungen.map((z) => (
            <Zeile key={z.id} zeile={z}>{z.aufhebbar && aufheben(z.id, `${z.titel} ${z.betrag}`)}</Zeile>
          ))}
        </ol>
      )}
      {vorgang && (
        <LedgerDialog vorgang={vorgang} invoiceId={invoiceId} ledger={ledger} subline={subline}
          onClose={() => setVorgang(null)} onDone={(t) => { setVorgang(null); onDone(t); }} />
      )}
    </div>
  );
}

// Gutschriften der Rechnung als eigene Karte.
export function InvoiceCreditNotes({ ledger, invoiceId, subline, onDone }) {
  const [vorgang, setVorgang] = useState(null);
  const [laedt, setLaedt] = useState(null);
  const [fehler, setFehler] = useState("");
  const pdf = async (g) => {
    if (laedt !== null) return;
    setLaedt(g.id);
    setFehler("");
    try { await downloadAdminCreditNotePdf(invoiceId, g.id, g.number); }
    catch { setFehler(LEDGER_TEXT.pdfFehler); }
    finally { setLaedt(null); }
  };
  return (
    <div className="adm-card" id="adm-inv-credit-notes">
      <div className="adm-card-head">{LEDGER_TEXT.gutschriftTitel}</div>
      <div className="adm-card-body">
        {fehler && <p className="field-error" role="alert">{fehler}</p>}
        <p className="adm-support-hint adm-ledger-vorspann">
          {ledger.fullyCredited ? LEDGER_TEXT.gutschriftVoll : LEDGER_TEXT.gutschriftHinweis}
        </p>
        {ledger.gutschriften.length > 0 && (
          <ol className="adm-ledger-liste">
            {ledger.gutschriften.map((g) => (
              <Zeile key={g.id} zeile={g}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => pdf(g)} disabled={laedt !== null} aria-label={`${g.titel} als PDF herunterladen`}>
                  {laedt === g.id ? "Wird geladen…" : "PDF herunterladen"}
                </button>
                {g.aufhebbar && ledger.gutschriftAufhebbar && (
                  <button type="button" className="btn btn-ghost btn-sm" aria-label={`${g.titel} aufheben`}
                    onClick={() => setVorgang({ art: "gutschriftAufheben", ziel: g.id, bezug: `${g.titel}, ${g.betrag}` })}>Aufheben</button>
                )}
              </Zeile>
            ))}
          </ol>
        )}
        {ledger.kannGutschrift && (
          <div className="adm-support">
            <button type="button" id="adm-ledger-credit" className="btn btn-outline btn-sm" onClick={() => setVorgang({ art: "gutschrift" })}>{VORGANG.gutschrift.oeffnen}</button>
          </div>
        )}
      </div>
      {vorgang && (
        <LedgerDialog vorgang={vorgang} invoiceId={invoiceId} ledger={ledger} subline={subline}
          onClose={() => setVorgang(null)} onDone={(t) => { setVorgang(null); onDone(t); }} />
      )}
    </div>
  );
}

// Die Sendungen einer Sammelrechnung, jede mit eigenem Weg.
export function InvoiceShipments({ ledger }) {
  const mehr = ledger.sendungenGesamt - ledger.sendungen.length;
  return (
    <>
      <p className="adm-support-hint adm-ledger-vorspann">
        Sammelrechnung mit {ledger.sendungenGesamt} {ledger.sendungenGesamt === 1 ? "Sendung" : "Sendungen"}
      </p>
      <ul className="adm-ledger-liste" id="adm-inv-shipments">
        {ledger.sendungen.map((s) => (
          <li key={s.id} className="adm-ledger-zeile">
            <AdminDetailLink className="adm-ledger-titel" to={`/admin/shipments/${encodeURIComponent(s.id)}`}>{s.nummer}</AdminDetailLink>
            <span className="adm-ledger-betrag">{s.betrag}</span>
          </li>
        ))}
      </ul>
      {mehr > 0 && <p className="adm-support-hint">Weitere {mehr} Sendungen sind hier nicht aufgeführt.</p>}
    </>
  );
}
