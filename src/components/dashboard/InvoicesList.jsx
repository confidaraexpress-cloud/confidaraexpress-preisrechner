import React, { useCallback, useEffect, useRef, useState } from "react";
import { EmptyState, NoResultsState, ErrorState } from "../ui/StateView";
import { betragBekannt, PREIS_OFFEN, dateDE, isoDayDE } from "../../utils/formatters";
import { InvoicePdfPreviewModal } from "./InvoicePdfPreviewModal";
import { useNotifications } from "../../context/NotificationsContext";
import { downloadCustomerCreditNotePdf, downloadCustomerInvoicePdf, fetchCustomerInvoicePdf } from "../../utils/downloadInvoicePdf";
import {
  canDownloadInvoice, canPreviewInvoice, formatInvoiceAmount,
  hasPendingInvoiceDocuments, nextRefreshDelay, formatEmailSentAt,
  DOWNLOAD_ERROR_GENERIC,
} from "../../utils/invoiceView.mjs";
import {
  paymentStatus,
  documentStatusMeta, emailDeliveryMeta, unavailableActionReason,
  invoiceDateDay, invoiceDueLine, INVOICE_DATE_COLUMN, INVOICE_DUE_PREFIX,
  INVOICE_FILTERS, invoiceFilterParts, invoiceFilterValue,
  FILTER_EMPTY, FILTER_EMPTY_TEXT, LIST_EMPTY_TITLE, LIST_EMPTY_TEXT, LOADING_TEXT, LOAD_ERROR_TEXT, SUMMARY_UNKNOWN_TEXT,
  partialEmptyTitle, PARTIAL_HINT, rechnungenAnzahl, customerInvoiceSummary,
} from "../../utils/customerInvoiceView.mjs";
import { creditNoteText, creditNotesOf, openRestText, refundDueText } from "../../utils/invoiceBalance.mjs";
import { listeMitFokus } from "../../utils/kundenSuche.mjs";

// Rechnungsliste (Kunde) — Phase 5: Forderungsklassifizierung, sechs fachliche
// Bereiche, Premium-Statussystem, mobile Kartenansicht. Gefiltert wird auf dem Server
// (hooks/useRechnungen.js); `sicht` sagt, welche Zeilen stehen und ob es nur ein Teil ist.
//
// Zahlungsstatus/Dokumentmodus/Zeitraum/Betrag kommen AUSSCHLIESSLICH aus dem
// zentralen View-Model (customerInvoiceView.mjs) — keine eigene Fachlogik hier.
// „Ansehen"/„Herunterladen" erscheinen AKTIV nur bei serverseitigem
// download_available === true; die Policy wird NICHT im Frontend rekonstruiert.
//
// Redesign 2026-10: der Zahlungsstatus bleibt der EINE Hauptstatus der Zeile
// (ruhige Statusfläche ohne Punkt). Dokument- und Versandinformation stehen
// als leise Textzeilen statt als weitere Badgeflächen; die Aktionen sind
// Textaktionen „Ansehen" und „PDF herunterladen" ohne Symbole.

function StatusPill({ tone, label, title }) {
  return (
    <span className={`inv-status inv-status--${tone}`} title={title}>
      <span className="inv-status-text">{label}</span>
    </span>
  );
}

// ── Zusammenfassung oberhalb der Liste ──────────────────────────────────────
// Beide Zahlen führen in genau die Liste, die sie zählen (Filter „Offen“ bzw. „Überfällig“). Gibt es offene Beträge in
// mehreren Währungen, steht jede für sich, und der Weg führt nur in ihre Rechnungen.
function OffenerBetrag({ stand, nurDiese, onFilter }) {
  const weg = (status) => onFilter(invoiceFilterValue(status, nurDiese ? stand.currency : null));
  return (
    <div className="inv-summary-waehrung" data-waehrung={stand.currency}>
      <div className="inv-summary-amount">{formatInvoiceAmount(stand.openAmount, stand.currency)}</div>
      <div className="inv-summary-meta">
        <button type="button" className="btn-link inv-summary-ziel" onClick={() => weg("open")}>
          {stand.openCount} {stand.openCount === 1 ? "offene Rechnung" : "offene Rechnungen"}{nurDiese && <span className="sr-only"> in {stand.currency}</span>}
        </button>
        {stand.overdueCount > 0 && (
          <button type="button" className="btn-link inv-summary-ziel inv-summary-ziel--ueberfaellig" onClick={() => weg("overdue")}>
            davon {stand.overdueCount} überfällig{nurDiese && <span className="sr-only"> in {stand.currency}</span>}
          </button>
        )}
        {stand.nextDueDate && <span>Nächste Fälligkeit: <strong>{dateDE(stand.nextDueDate)}</strong></span>}
      </div>
    </div>
  );
}

function InvoiceSummaryCard({ invoices, summary, status, onReload, onFilter, loading }) {
  const view = customerInvoiceSummary(invoices, summary, status);
  return (
    <div className="inv-summary">
      <div className="inv-summary-row">
        <div>
          {view.state === "open" && (
            <>
              <p className="inv-summary-label">{view.byCurrency.length > 1 ? "Offene Beträge" : "Offener Betrag"}</p>
              {view.byCurrency.map((w) => <OffenerBetrag key={w.currency} stand={w} nurDiese={view.byCurrency.length > 1} onFilter={onFilter} />)}
              {view.mixedCurrency && (
                <p className="inv-summary-note">Es liegen zusätzlich Rechnungen in einer anderen Währung vor, die hier nicht mitgerechnet sind.</p>
              )}
            </>
          )}
          {view.state === "noOpen" && <p className="inv-summary-title">Keine offenen Forderungen</p>}
          {view.state === "unknown" && <p className="inv-summary-title">{SUMMARY_UNKNOWN_TEXT}</p>}
          {(view.state === "loading" || view.state === "error" || view.state === "empty") && <p className="inv-summary-label">Offener Betrag</p>}
          {view.state === "loading" && <span className="inv-summary-platz" aria-hidden="true" />}
          {(view.state === "error" || view.state === "empty") && <div className="inv-summary-amount">{view.state === "empty" ? formatInvoiceAmount(0) : "—"}</div>}
        </div>
        {typeof onReload === "function" && (
          <button type="button" className="btn btn-outline btn-sm" onClick={onReload} disabled={loading} aria-label="Rechnungsliste aktualisieren">
            Aktualisieren
          </button>
        )}
      </div>
    </div>
  );
}

// ── Zellen (gemeinsam für Desktop-Tabelle und Mobilkarte genutzt) ──────────
function InvoiceNumberBlock({ inv }) {
  // Nur die Rechnungsnummer. Die Auftragsbestätigungsnummer (CE-AB…) stand hier als
  // zweite Zeile und ist kundenseitig entfallen: sie bezeichnet den AUFTRAG, nicht die
  // Zahlungsforderung, und die Rechnungsansicht soll die Rechnung zeigen. Der Vorgang
  // bleibt über die Auftragsbestätigung selbst und die Sendungsliste auffindbar.
  //
  // Es wird nur die ANZEIGE entfernt: `service_snapshot.orderConfirmationNumber` bleibt
  // im Backend, in der Rechnungsantwort, im PDF-Metablock und in der Adminsicht
  // unverändert erhalten. `orderConfirmationNumberOf()` (businessNumbers.mjs) behält
  // seine übrigen Aufrufer.
  //
  // Kein Platzhalter und kein „—“ an der frei gewordenen Stelle: der frühere Rückfalltext
  // „Ohne Vorgangsnummer“ beschrieb eine Datenlücke, die den Kunden nichts angeht.
  return (
    <div className="inv-cell-number">
      <span className="inv-cell-number-value">{inv.invoice_number}</span>
    </div>
  );
}

// Spalte „Datum" (Phase 1, Betreiberentscheidung 2026-11-06): ausschließlich das Ausstellungsdatum, kein Vorsatz.
// Der Tag kommt als kanonischer Kalendertag ("YYYY-MM-DD") aus invoiceDateDay und wird mit isoDayDE rein textuell
// formatiert. dateDE würde daraus wieder ein Date bauen und in der Zeitzone des Betrachters rendern — das Portal
// zeigte dann ein anderes Datum als das PDF.
function DateCell({ inv }) {
  return <span className="inv-date">{isoDayDE(invoiceDateDay(inv))}</span>;
}

// Fehlt der Betrag, steht „Preis noch offen“ — nie „0,00 €“ (formatters.js).
const betragText = (inv) => {
  const betrag = inv.gross_amount ?? inv.amount;
  return betragBekannt(betrag) ? formatInvoiceAmount(betrag, inv.currency) : PREIS_OFFEN;
};

// Der Rechnungsbetrag bleibt der des Belegs. Nach einer Gutschrift oder Teilzahlung steht darunter, was noch zu zahlen ist.
function AmountBlock({ inv }) {
  const rest = openRestText(inv);
  return (
    <div>
      <span className="inv-amount-value">{betragText(inv)}</span>
      {rest && <span className="inv-amount-rest">noch offen {rest}</span>}
    </div>
  );
}

// Gutschriften einer Rechnung: eigene Belege mit eigenem PDF. Auch eine aufgehobene bleibt abrufbar.
function CreditNotes({ inv, downloadingId, onDownload }) {
  const belege = creditNotesOf(inv);
  if (belege.length === 0) return null;
  return (
    <ul className="inv-gutschriften">
      {belege.map((g) => {
        const { titel, text } = creditNoteText(g);
        const laedt = downloadingId === `gutschrift-${g.id}`;
        return (
          <li key={g.id} className="inv-gutschrift" data-gutschrift={g.id}>
            <span className="inv-gutschrift-text"><strong>{titel}</strong> {text}</span>
            <button
              type="button" className="btn btn-ghost btn-sm" onClick={() => onDownload(inv, g)}
              disabled={downloadingId != null} aria-label={`${titel} ${g.number} als PDF herunterladen`}
            >
              {laedt ? <><span className="spinner spinner-dark spinner-sm" /> Wird geladen …</> : "PDF herunterladen"}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

// Zahlungsstatus mit der Fälligkeit als zweiter Zeile (nur offene und überfällige Forderungen; überfällig im
// Fehlerton). Das Fälligkeitsdatum steht nirgends sonst in der Zeile — die Spalte „Datum" trägt nur das
// Ausstellungsdatum.
function PaymentStatusCell({ inv }) {
  const [tone, label] = paymentStatus(inv);
  const faellig = invoiceDueLine(inv);
  const erstattung = refundDueText(inv);
  return (
    <div className="inv-status-cell">
      <StatusPill tone={tone} label={label} />
      {faellig && (
        <span className={`inv-status-due${faellig.overdue ? " inv-period-due--overdue" : ""}`}>
          {INVOICE_DUE_PREFIX} {isoDayDE(faellig.day)}
        </span>
      )}
      {erstattung && <span className="inv-status-due">Erstattung steht aus: {erstattung}</span>}
    </div>
  );
}

// Dokumentinformation als ruhige Textzeile(n) — keine zweite Badgefläche neben dem
// Zahlungsstatus. Der Ton färbt allein den Fehlerfall (critical); alles andere bleibt
// leiser Sekundärtext.
function DocumentInfo({ tone, label }) {
  return <span className={`inv-doc-line inv-doc-line--${tone}`}>{label}</span>;
}

function ActionButtons({ inv, downloadingId, onView, onDownload }) {
  const busy = downloadingId === inv.id;
  if (canDownloadInvoice(inv)) {
    return (
      <div className="inv-actions">
        <div className="inv-actions-row">
          {canPreviewInvoice(inv) && (
            <button
              type="button" className="btn btn-ghost btn-sm" onClick={() => onView(inv)}
              disabled={downloadingId != null} aria-label={`Rechnung ${inv.invoice_number} ansehen`}
            >
              Ansehen
            </button>
          )}
          <button
            type="button" className="btn btn-ghost btn-sm" onClick={() => onDownload(inv)}
            disabled={downloadingId != null} aria-label={`Rechnung ${inv.invoice_number} als PDF herunterladen`}
          >
            {busy ? <><span className="spinner spinner-dark spinner-sm" /> Wird geladen …</> : "PDF herunterladen"}
          </button>
        </div>
      </div>
    );
  }
  const reason = unavailableActionReason(inv);
  return <div className="inv-actions">{reason && <span className="inv-action-reason">{reason}</span>}</div>;
}

// Dokument und Aktion in einer Zelle (Desktop-Tabelle): bereit → die beiden Aktionen in einer Zeile; sonst der
// Dokumentstatus und der Grund. Der abgeschlossene Mailversand steht darunter. Dieselben Helfer wie bisher —
// keine Information entfällt, nur die Doppelung „PDF bereit“ neben den Aktionen.
function DocumentActionsCell({ inv, downloadingId, onView, onDownload, onDownloadCreditNote }) {
  const bereit = canDownloadInvoice(inv);
  const [docTone, docLabel] = documentStatusMeta(inv);
  const mail = emailDeliveryMeta(inv);
  const sentAt = mail ? formatEmailSentAt(inv.email_sent_at) : "";
  return (
    <div className="inv-doc-cell inv-doc-cell--aktionen">
      {!bereit && <DocumentInfo tone={docTone} label={docLabel} />}
      <ActionButtons inv={inv} downloadingId={downloadingId} onView={onView} onDownload={onDownload} />
      {mail && <span className="inv-doc-note">{sentAt ? `${mail[1]} ${sentAt.replace(/^Versendet /, "")}` : mail[1]}</span>}
      <CreditNotes inv={inv} downloadingId={downloadingId} onDownload={onDownloadCreditNote} />
    </div>
  );
}

// ── Mobilkarte ───────────────────────────────────────────────────────────────
// Reihenfolge nach Bedeutung: Nummer und Zahlungsstatus, dann der Betrag, dann
// die Daten — Dokument- und Versandinformation zuletzt als leiser Text.
function InvoiceCard({ inv, downloadingId, onView, onDownload, onDownloadCreditNote, gesucht = false }) {
  const [payTone, payLabel] = paymentStatus(inv);
  const faellig = invoiceDueLine(inv);
  const [docTone, docLabel] = documentStatusMeta(inv);
  const mail = emailDeliveryMeta(inv);
  const rest = openRestText(inv);
  const erstattung = refundDueText(inv);
  return (
    <li className={`inv-card${gesucht ? " ce-suche-fokus" : ""}`} data-suche-fokus={gesucht ? String(inv.id) : undefined}>
      <div className="inv-card-head">
        <InvoiceNumberBlock inv={inv} />
        <StatusPill tone={payTone} label={payLabel} />
      </div>
      <dl className="inv-card-kv">
        <div className="inv-card-kv-row inv-card-kv-row--amount"><dt>Betrag</dt><dd>{betragText(inv)}</dd></div>
        {rest && <div className="inv-card-kv-row"><dt>Noch offen</dt><dd>{rest}</dd></div>}
        {erstattung && <div className="inv-card-kv-row"><dt>Erstattung steht aus</dt><dd>{erstattung}</dd></div>}
        {/* Phase 1: der Feldname „Datum" steht außerhalb, im Wert nur das Datum. Die Fälligkeit ist ein eigenes
            Feld (nur offene und überfällige Forderungen); das Leistungsdatum steht im PDF. */}
        <div className="inv-card-kv-row"><dt>{INVOICE_DATE_COLUMN}</dt><dd>{isoDayDE(invoiceDateDay(inv))}</dd></div>
        {faellig && <div className="inv-card-kv-row"><dt>Fällig</dt><dd className={faellig.overdue ? "inv-period-due--overdue" : undefined}>{isoDayDE(faellig.day)}</dd></div>}
        <div className="inv-card-kv-row"><dt>Dokument</dt><dd><DocumentInfo tone={docTone} label={docLabel} /></dd></div>
        {/* Zeile nur bei tatsächlich erfolgtem Versand — kein interner Betriebszustand. */}
        {mail && <div className="inv-card-kv-row"><dt>E-Mail</dt><dd><DocumentInfo tone={mail[0]} label={mail[1]} /></dd></div>}
      </dl>
      <div className="inv-card-actions">
        <ActionButtons inv={inv} downloadingId={downloadingId} onView={onView} onDownload={onDownload} />
      </div>
      <CreditNotes inv={inv} downloadingId={downloadingId} onDownload={onDownloadCreditNote} />
    </li>
  );
}

// Trefferzahl unter den Filtern. Mit bestätigtem Filter die Zahl des Servers; ist nur ein Teil geprüft, steht genau das da.
// Gilt der Filter nur für eine Währung (Weg aus der Kennzahl), steht sie dabei, mit dem Weg zurück zu allen.
function FilterStand({ sicht, filter, onFilter }) {
  const teile = invoiceFilterParts(filter);
  let text = "";
  // Ohne Treffer sagt es die Fläche darunter; hier wird derselbe Satz nur angesagt.
  const nurAnsage = sicht.teilbestand && sicht.invoices.length === 0;
  if (nurAnsage) text = partialEmptyTitle(sicht.geladen);
  else if (sicht.teilbestand) text = `${rechnungenAnzahl(sicht.invoices.length)} in den ${sicht.geladen} geladenen. ${PARTIAL_HINT}`;
  else if (sicht.total !== null && sicht.total > 0) {
    text = sicht.invoices.length < sicht.total ? `${sicht.invoices.length} von ${rechnungenAnzahl(sicht.total)}` : rechnungenAnzahl(sicht.total);
  }
  const waehrung = teile?.currency ?? null;
  return (
    <>
      <p className={nurAnsage ? "sr-only" : "inv-filter-stand"} role="status" aria-live="polite">{text}{waehrung && text ? ` in ${waehrung}` : ""}</p>
      {waehrung && <button type="button" className="btn-link inv-summary-ziel" onClick={() => onFilter(teile.status)}>Alle Währungen anzeigen</button>}
    </>
  );
}

// Ein Knopf für die nächste Seite. Ohne Treffer im geladenen Teil steht er in der Hinweisfläche, sonst unter der Liste.
function MehrLaden({ onLoadMore, loadingMore }) {
  return (
    <button type="button" className="btn btn-outline" onClick={onLoadMore} disabled={loadingMore}>
      {loadingMore ? "Wird geladen …" : "Weitere Rechnungen laden"}
    </button>
  );
}

export function InvoicesList({ sicht, alle, alleStatus, summary, error, filter = "", onFilter, hinweis = "", onReload, onRetry, refreshError, loadingMore, loadMoreError, onLoadMore, fokus = null }) {
  const { refresh: refreshNotifications } = useNotifications();
  const loading = sicht.status === "loading";
  const { invoices, hasMore } = sicht;
  const [downloadingId, setDownloadingId] = useState(null);
  const [downloadError, setDownloadError] = useState("");
  const [previewInvoice, setPreviewInvoice] = useState(null); // { id, invoice_number } | null

  // Zurückhaltende Auto-Aktualisierung (unverändert aus Phase 3/4): NUR solange mindestens eine
  // sichtbare Rechnung auf ihr Dokument wartet (pending_document|generating). Backoff 5/10/20/30/45 s,
  // danach Stopp. Im Hintergrund-Tab wird nicht gepollt; beim Zurückwechseln wird — falls noch etwas
  // wartet — sofort einmal aktualisiert und der Backoff fortgesetzt.
  const refreshAttemptRef = useRef(0);
  const timerRef = useRef(null);
  const [tabVisible, setTabVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const onVisibility = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);
  useEffect(() => {
    if (loading || typeof onReload !== "function") return undefined;
    if (!hasPendingInvoiceDocuments(invoices)) { refreshAttemptRef.current = 0; return undefined; }
    if (!tabVisible) return undefined;
    const delay = nextRefreshDelay(refreshAttemptRef.current);
    if (delay == null) return undefined;
    timerRef.current = setTimeout(() => {
      refreshAttemptRef.current += 1;
      onReload();
    }, delay);
    return () => { if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; } };
  }, [invoices, loading, onReload, tabVisible]);

  // Manuell = non-silent: Der Klick meldet einen Fehlschlag sichtbar (siehe
  // reloadInvoices in DashboardPage); das Auto-Refresh oben ruft onReload()
  // ohne Optionen und bleibt bewusst still. Eigener Busy-Zustand, damit der
  // Button während des Abrufs erkennbar gesperrt ist.
  const [reloadBusy, setReloadBusy] = useState(false);
  const manualReload = async () => {
    if (reloadBusy) return;
    refreshAttemptRef.current = 0;
    setDownloadError("");
    setReloadBusy(true);
    try { await onReload?.({ silent: false }); }
    finally { setReloadBusy(false); }
  };

  // Ein erfolgreicher PDF-Abruf erledigt serverseitig die Meldung „Neue Rechnung
  // verfügbar" (Response-'finish' auf der Kundenroute). Das Frontend entscheidet das
  // NICHT — es holt anschließend nur den neuen Stand, damit die Glocke nicht bis zum
  // nächsten Poll veraltet ist. Nach einem FEHLGESCHLAGENEN Abruf wird bewusst nicht
  // aktualisiert: dort hat sich serverseitig auch nichts geändert.
  const handleDownload = async (inv) => {
    if (downloadingId != null) return;
    setDownloadError("");
    setDownloadingId(inv.id);
    try {
      await downloadCustomerInvoicePdf(inv.id, inv.invoice_number);
      refreshNotifications();
    } catch (e) {
      setDownloadError(e?.message || DOWNLOAD_ERROR_GENERIC);
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCreditNoteDownload = async (inv, g) => {
    if (downloadingId != null) return;
    setDownloadError("");
    setDownloadingId(`gutschrift-${g.id}`);
    try {
      await downloadCustomerCreditNotePdf(inv.id, g.id, g.number);
    } catch (e) {
      setDownloadError(e?.message || DOWNLOAD_ERROR_GENERIC);
    } finally {
      setDownloadingId(null);
    }
  };

  // Die Vorschau lädt dasselbe vollständige PDF über denselben Kundenendpunkt und
  // erledigt die Meldung deshalb ebenso — auch hier wird nur nachgeladen.
  const previewFetcher = useCallback(() => {
    if (!previewInvoice) return Promise.reject(new Error(DOWNLOAD_ERROR_GENERIC));
    return fetchCustomerInvoicePdf(previewInvoice.id, previewInvoice.invoice_number)
      .then((blob) => { refreshNotifications(); return blob; });
  }, [previewInvoice, refreshNotifications]);

  const list = Array.isArray(invoices) ? invoices : [];
  // Kopfsuche (Premium-Redesign): der gesuchte Beleg steht hervorgehoben in der Liste — stand er nicht in den
  // geladenen Seiten, vorn. Die Zusammenfassung rechnet weiter nur mit den geladenen Rechnungen.
  const anzeige = listeMitFokus(list, fokus);
  const fokusId = fokus && fokus.id != null ? String(fokus.id) : null;
  useEffect(() => {
    if (!fokusId || loading) return;
    const ziel = [...document.querySelectorAll("[data-suche-fokus]")].find((e) => e.getAttribute("data-suche-fokus") === fokusId && e.offsetParent !== null);
    if (!ziel) return;
    if (typeof ziel.scrollIntoView === "function") ziel.scrollIntoView({ block: "center" });
    // Aus einer Benachrichtigung ist der Fokus frei: Er geht auf „Ansehen“ dieser Rechnung, Enter öffnet sie.
    if (document.activeElement === document.body) ziel.querySelector("button:not(:disabled)")?.focus({ preventScroll: true });
  }, [fokusId, loading]);
  const leer = !loading && !error && list.length === 0;
  // Ohne eine einzige Rechnung gibt es nichts zu filtern; mit aktivem Filter bleibt der Rückweg immer sichtbar.
  const mitFiltern = filter !== "" || list.length > 0;
  const filterStatus = invoiceFilterParts(filter)?.status ?? "";

  return (
    <>
      <div className="page-body">
        <InvoiceSummaryCard invoices={alle} summary={summary} status={alleStatus} onReload={manualReload} onFilter={onFilter} loading={loading || reloadBusy} />
        {refreshError && (
          <div className="alert alert-error mb-16" role="alert">
            Die Rechnungsliste konnte nicht aktualisiert werden. Sie sehen den zuletzt geladenen Stand. Bitte versuchen Sie es erneut.
          </div>
        )}
        {hinweis && <div className="alert alert-info mb-16" role="status">{hinweis}</div>}

        {mitFiltern && (
          <div className="inv-filterzeile">
          <div className="inv-filters ce-segment" role="group" aria-label="Rechnungen filtern">
            {INVOICE_FILTERS.map((f) => (
              <button
                key={f.value || "all"}
                type="button"
                className={`inv-filter-chip ce-segment-option${filterStatus === f.value ? " inv-filter-chip--active" : ""}`}
                aria-pressed={filterStatus === f.value}
                onClick={() => onFilter(f.value)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <FilterStand sicht={sicht} filter={filter} onFilter={onFilter} />
          </div>
        )}

        {downloadError && (
          <div className="alert alert-error mb-16" role="alert">
            {downloadError}
          </div>
        )}

        {loading ? (
          <div className="loading-center" role="status" aria-live="polite"><span className="spinner spinner-dark" /> {LOADING_TEXT}</div>
        ) : error ? (
          <ErrorState
            title={error || LOAD_ERROR_TEXT}
            action={<button type="button" className="btn btn-primary btn-sm" onClick={onRetry}>Erneut versuchen</button>}
          />
        ) : leer && filter === "" && anzeige.length === 0 ? (
          <EmptyState title={LIST_EMPTY_TITLE} text={LIST_EMPTY_TEXT} />
        ) : anzeige.length === 0 ? (
          <NoResultsState
            title={sicht.teilbestand ? partialEmptyTitle(sicht.geladen) : (FILTER_EMPTY[filterStatus] || FILTER_EMPTY_TEXT)}
            text={sicht.teilbestand ? PARTIAL_HINT : undefined}
            action={sicht.teilbestand
              ? <MehrLaden onLoadMore={onLoadMore} loadingMore={loadingMore} />
              : <button type="button" className="btn btn-outline btn-sm" onClick={() => onFilter("")}>Alle Rechnungen anzeigen</button>}
            secondaryAction={sicht.teilbestand ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => onFilter("")}>Alle Rechnungen anzeigen</button> : undefined}
          />
        ) : (
          <>
            {/* Desktop: fünf Bereiche — Dokument und Aktion stehen in EINER Spalte (Audit B.4): ist das PDF
                bereit, stehen „Ansehen“ und „PDF herunterladen“ in einer Zeile, und „PDF bereit“ doppelt die
                Aktion nicht mehr; sonst steht dort der Dokumentstatus mit seiner Erklärung. Der Mailversand bleibt
                als Zusatzzeile. Kein horizontales Scrollen. */}
            <div className="table-card inv-table inv-table--dokument">
              <table>
                <caption className="sr-only">
                  Rechnungen — Rechnung, Datum, Betrag, Zahlungsstatus mit Fälligkeit und Dokument mit Aktionen.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Rechnung</th>
                    <th scope="col">{INVOICE_DATE_COLUMN}</th>
                    <th scope="col" className="ce-num">Betrag</th>
                    <th scope="col">Zahlungsstatus</th>
                    <th scope="col">Dokument</th>
                  </tr>
                </thead>
                <tbody>
                  {anzeige.map((inv) => (
                    <tr
                      key={inv.id}
                      className={fokusId !== null && String(inv.id) === fokusId ? "ce-suche-fokus" : undefined}
                      data-suche-fokus={fokusId !== null && String(inv.id) === fokusId ? fokusId : undefined}
                    >
                      <td><InvoiceNumberBlock inv={inv} /></td>
                      <td><DateCell inv={inv} /></td>
                      <td className="ce-num"><AmountBlock inv={inv} /></td>
                      <td><PaymentStatusCell inv={inv} /></td>
                      <td><DocumentActionsCell inv={inv} downloadingId={downloadingId} onView={(i) => setPreviewInvoice({ id: i.id, invoice_number: i.invoice_number })} onDownload={handleDownload} onDownloadCreditNote={handleCreditNoteDownload} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobil: Kartenansicht statt Tabelle. */}
            <ul className="inv-cards">
              {anzeige.map((inv) => (
                <InvoiceCard
                  key={inv.id} inv={inv} downloadingId={downloadingId}
                  gesucht={fokusId !== null && String(inv.id) === fokusId}
                  onView={(i) => setPreviewInvoice({ id: i.id, invoice_number: i.invoice_number })}
                  onDownload={handleDownload}
                  onDownloadCreditNote={handleCreditNoteDownload}
                />
              ))}
            </ul>
          </>
        )}

        {/* Nachladen weiterer Seiten (Phase 1 Betriebsreife): sichtbar nur, solange der
            Server einen nextCursor meldet — auch bei aktiver Suche, denn ältere Treffer
            liegen dann erst in den noch nicht geladenen Seiten. Kein Scroll-Trigger. */}
        {hasMore && !(sicht.teilbestand && anzeige.length === 0) && (
          <div className="ce-load-more"><MehrLaden onLoadMore={onLoadMore} loadingMore={loadingMore} /></div>
        )}
        {loadMoreError && <p className="ce-load-more-error" role="alert">{loadMoreError}</p>}
      </div>

      {previewInvoice && (
        <InvoicePdfPreviewModal
          title={`Rechnung ${previewInvoice.invoice_number}`}
          fetchPdf={previewFetcher}
          onDownload={() => downloadCustomerInvoicePdf(previewInvoice.id, previewInvoice.invoice_number)}
          onClose={() => setPreviewInvoice(null)}
        />
      )}
    </>
  );
}
