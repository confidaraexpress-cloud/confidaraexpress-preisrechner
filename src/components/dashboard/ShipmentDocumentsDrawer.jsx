import React from "react";
import { useDialog } from "../../hooks/useDialog";
import { getShipmentDocuments } from "../../api/client";
import { downloadDocument, fetchDocument } from "../../utils/downloadDocument";
import { InvoicePdfPreviewModal } from "./InvoicePdfPreviewModal";
import { packageLabelHintText } from "../../utils/packageLabelHint.mjs";
import {
  DOC_STATUS, DOCUMENTS_TEXT, groupShipmentDocuments, shipmentDocumentsPrintNotice,
  documentViewState, documentDownloadPath, documentRetrievePath,
  documentLabel, documentNumber, documentFallbackFilename,
  documentCarrierReference, documentOrdinal, documentLabelSize,
  hasProcessingDocument, nextDocumentPollDelay,
} from "../../utils/shipmentDocumentsView.mjs";

/* ─────────────────────────────────────────────────────────────────────────────
   Dokumente-Drawer EINER Sendung.

   Die zentrale, leichte Dokumentansicht der Sendungsliste — bewusst KEINE
   Sendungsdetailseite: es gibt keine Route, keinen Deep-Link und keinen zweiten
   Ort, an dem Sendungsdaten dargestellt werden.

   ── Der Server ist die Wahrheit ────────────────────────────────────────────
   Welche Dokumente es gibt, sagt allein GET /api/shipments/:id/documents. Aus
   der Sendungszeile wird NICHTS abgeleitet — weder ob ein Label existiert noch
   ob es eine Proforma, einen Lieferschein oder eine Auftragsbestätigung gibt.

   ── Kein N+1 ───────────────────────────────────────────────────────────────
   Geladen wird ausschließlich beim Öffnen und ausschließlich für DIESE Sendung.
   Die Sendungsliste fragt beim Rendern keine Dokumente ab; der Drawer wird gar
   nicht erst gemountet, solange er zu ist (die Liste rendert ihn bedingt).

   ── Aufbau ─────────────────────────────────────────────────────────────────
   Kopf (Titel + Kontextnummer aus bereits vorhandenen Zeilendaten, ohne
   zusätzlichen Request, daneben die Textaktion „Schließen") · Gruppen aus der
   servergelieferten `category` · je Dokument EINE Zeile: links Name und
   optionale Belegnummer, rechts die Textaktionen „Herunterladen“ und „Ansehen“
   beziehungsweise ein ruhiger Zustandstext. Seit dem Redesign (2026-10) ohne Dateisymbole — der
   Name sagt, was das Dokument ist.
   ───────────────────────────────────────────────────────────────────────── */

function DocumentRow({ doc, onDownload, onView, onRetrieve, busy }) {
  const zustand = documentViewState(doc);
  // EXTRA: ein Beleg, der noch nicht in ConfidaraExpress liegt, beim Anbieter aber abrufbar ist.
  const abruf = documentRetrievePath(doc);
  const nummer = documentNumber(doc);
  // TG-F5: die Carrier-Sendungsnummer unterscheidet mehrere Etiketten derselben Sendung. Sie
  // steht nur, wo es keine Belegnummer gibt — und nie als leerer Platzhalter.
  const referenz = nummer ? null : documentCarrierReference(doc);
  const name = documentLabel(doc);
  return (
    <li className="sdoc-row">
      <span className="sdoc-row-text">
        <span className="sdoc-row-name">{name}</span>
        {/* Fehlt die Nummer, bleibt hier KEIN leerer Platzhalter stehen. */}
        {nummer && <span className="sdoc-row-number mono">{nummer}</span>}
        {referenz && <span className="sdoc-row-number mono">{referenz}</span>}
      </span>
      <span className="sdoc-row-action">
        {zustand === DOC_STATUS.READY && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onDownload(doc)}
            disabled={busy}
          >
            {busy
              ? <><span className="spinner spinner-dark" /> {DOCUMENTS_TEXT.downloading}</>
              : DOCUMENTS_TEXT.download}
          </button>
        )}
        {zustand === DOC_STATUS.READY && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onView(doc)} aria-label={`${name} ansehen`}>
            {DOCUMENTS_TEXT.view}
          </button>
        )}
        {/* Zustände tragen TEXT, nicht nur Farbe — und der Fehlerfall ist ruhig:
            ein roter Alarm neben einer erfolgreich gebuchten Sendung läse sich
            wie ein Problem mit der Sendung selbst. Ein Wiederholen gibt es
            bewusst nicht: der Kunde kann am Zustand des Belegs nichts ändern —
            außer beim ausdrücklichen Abruf darunter (EXTRA), den der Server nur
            für einen beim Anbieter abrufbaren Beleg anbietet. */}
        {zustand === DOC_STATUS.PROCESSING && (
          <span className="sdoc-row-state" role="status">
            <span className="spinner spinner-dark" aria-hidden="true" /> {DOCUMENTS_TEXT.processing}
          </span>
        )}
        {zustand === DOC_STATUS.FAILED && (
          <span className="sdoc-row-state sdoc-row-state--muted">{DOCUMENTS_TEXT.failed}</span>
        )}
        {/* EXTRA: noch nicht in ConfidaraExpress, beim Anbieter abrufbar — der Zustand bleibt als
            Text stehen, der Abruf ist eine eigene, ausdrückliche Aktion (nie „Herunterladen"). Hier
            ändert der Kunde tatsächlich etwas: ein gelungener Abruf legt den Beleg ab. */}
        {abruf && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => onRetrieve(doc)}
            disabled={busy}
          >
            {busy
              ? <><span className="spinner spinner-dark" /> {DOCUMENTS_TEXT.retrieving}</>
              : DOCUMENTS_TEXT.retrieve}
          </button>
        )}
        {/* INTERNAL-02: in CE entsteht keines mehr (etwa ein außerhalb von CE bereitgestelltes
            Versandlabel) — ruhiger Text, kein Download, kein „wird erstellt". */}
        {zustand === DOC_STATUS.UNAVAILABLE && (
          <span className="sdoc-row-state sdoc-row-state--muted">{DOCUMENTS_TEXT.unavailable}</span>
        )}
      </span>
    </li>
  );
}

export function ShipmentDocumentsDrawer({ shipmentId, contextNumber, onClose }) {
  const [groups, setGroups] = React.useState(null);   // null = noch nichts geladen
  // Der Druckhinweis des Servers zu mehrseitigen Belegen. `null` = keiner nötig.
  const [printNotice, setPrintNotice] = React.useState(null);
  // Der Klebehinweis bei unterschiedlichen Paketen (Canonical v2.79). `null` = keiner.
  const [labelHint, setLabelHint] = React.useState(null);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState(false);
  const [downloadError, setDownloadError] = React.useState("");
  const [busyPath, setBusyPath] = React.useState("");
  const [vorschau, setVorschau] = React.useState(null);   // Dokument in der PDF-Vorschau
  const [versuch, setVersuch] = React.useState(0);    // erzwingt einen neuen Ladelauf
  const timerRef = React.useRef(null);

  const drawerRef = useDialog({ open: true, onClose });

  // ── Laden und gedeckeltes Nachladen ───────────────────────────────────────
  // Erster Abruf sofort beim Öffnen, danach nur solange mindestens ein Dokument
  // noch entsteht — kurzer fester Takt, hartes Zeitbudget. Kein Intervall, kein
  // globales Polling, keine Zustandsänderung nach dem Schließen: der Effekt
  // hängt am gemounteten Drawer, und `abgebrochen` schneidet jede noch laufende
  // Antwort ab.
  React.useEffect(() => {
    if (!shipmentId) return undefined;
    let abgebrochen = false;
    let attempt = 0;
    let gezeigt = false; // steht bereits eine Liste im Drawer?

    const lauf = async () => {
      let antwort = null; // null = Abruf nicht auswertbar (Netz, Status, kaputter Body)
      try {
        const r = await getShipmentDocuments(shipmentId);
        if (r.ok) {
          const d = await r.json().catch(() => null);
          antwort = {
            gruppen: groupShipmentDocuments(d),
            druckhinweis: shipmentDocumentsPrintNotice(d),
            klebehinweis: packageLabelHintText(d && d.packageLabelHint),
          };
        }
      } catch { /* still bleiben — der Fehlerzustand entsteht unten, genau einmal */ }
      if (abgebrochen) return;

      if (antwort) {
        gezeigt = true;
        setGroups(antwort.gruppen);
        setPrintNotice(antwort.druckhinweis);
        setLabelHint(antwort.klebehinweis);
        setLoadError(false);
        setLoading(false);
        // Nachgeladen wird NUR, solange tatsächlich noch ein Beleg entsteht.
        if (!hasProcessingDocument(antwort.gruppen)) return;
      } else if (!gezeigt) {
        // Nichts zu zeigen: ruhige Fehlerfläche mit „Erneut versuchen". Hier wird
        // NICHT still weitergefragt — sonst liefe im Hintergrund ein Takt, während
        // der Kunde vor einem Knopf sitzt, der dasselbe tut.
        setLoading(false);
        setLoadError(true);
        return;
      }
      // Sonst: die Liste steht bereits — ein einzelner misslungener Abruf nimmt sie
      // nicht weg, der nächste Takt versucht es im Budget erneut.

      const delay = nextDocumentPollDelay(attempt);
      if (delay == null) return; // Budget erschöpft — der ruhige Hinweis bleibt stehen
      attempt += 1;
      timerRef.current = setTimeout(lauf, delay);
    };

    setLoading(true);
    setLoadError(false);
    lauf();
    return () => {
      abgebrochen = true;
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };
  }, [shipmentId, versuch]);

  // Vorschau und Download nutzen denselben Serverpfad und dieselben Prüfungen.
  const abrufOptionen = (doc) => ({ fallbackFilename: documentFallbackFilename(doc.type, documentOrdinal(doc), documentLabelSize(doc)) });
  const vorschauLaden = React.useCallback(() => fetchDocument(documentDownloadPath(vorschau)), [vorschau]);

  const handleDownload = async (doc) => {
    // AUSSCHLIESSLICH der servergelieferte Pfad — er wird hier nicht gebaut und
    // nicht aus Typ/Nummer/Sendungs-ID rekonstruiert. `documentDownloadPath`
    // gibt ihn nur bei `ready` und nur nach dem Sicherheits-Guard heraus.
    const pfad = documentDownloadPath(doc);
    if (!pfad || busyPath) return;
    setBusyPath(pfad);
    setDownloadError("");
    try {
      await downloadDocument(pfad, { fallbackFilename: documentFallbackFilename(doc.type, documentOrdinal(doc), documentLabelSize(doc)) });
    } catch (e) {
      if (e?.status !== 401 && e?.status !== 403) setDownloadError(e.message); // globaler Auth-Redirect übernimmt sonst
    }
    setBusyPath("");
  };

  // EXTRA: der ausdrückliche Abruf beim Anbieter — derselbe Serverweg wie ein Download, aber erst
  // sein Erfolg macht den Beleg bereit. Danach wird die Liste neu geladen, damit sie den abgelegten
  // Beleg als `ready` zeigt (ein reiner GET).
  const handleRetrieve = async (doc) => {
    const pfad = documentRetrievePath(doc);
    if (!pfad || busyPath) return;
    setBusyPath(pfad);
    setDownloadError("");
    let abgelegt = false;
    try {
      await downloadDocument(pfad, { fallbackFilename: documentFallbackFilename(doc.type, documentOrdinal(doc), documentLabelSize(doc)) });
      abgelegt = true;
    } catch (e) {
      if (e?.status !== 401 && e?.status !== 403) setDownloadError(e.message); // globaler Auth-Redirect übernimmt sonst
    }
    setBusyPath("");
    if (abgelegt) setVersuch((n) => n + 1);
  };

  const leer = Array.isArray(groups) && groups.length === 0;

  return (
    <div
      className="ce-drawer-overlay"
      role="presentation"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={drawerRef}
        className="ce-drawer sdoc-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="sdoc-drawer-title"
      >
        <div className="ce-drawer-head">
          <div className="sdoc-head-text">
            <h2 id="sdoc-drawer-title" className="sdoc-title">{DOCUMENTS_TEXT.title}</h2>
            {/* Kontext aus bereits vorhandenen Zeilendaten — kein zusätzlicher Request. */}
            {contextNumber && <p className="sdoc-subtitle mono">{contextNumber}</p>}
          </div>
          {/* Textaktion statt Kreuz. Der zugängliche Name („Dokumente schließen")
              enthält das sichtbare Wort. */}
          <button type="button" className="btn btn-ghost btn-sm sdoc-close" aria-label={DOCUMENTS_TEXT.close} onClick={onClose}>
            Schließen
          </button>
        </div>

        <div className="ce-drawer-body sdoc-body">
          {downloadError && (
            <div className="alert alert-error mb-16" role="alert">{downloadError}</div>
          )}

          {loading && groups === null ? (
            // Ruhiges Skeleton im Drawer — die Sendungsliste dahinter bleibt bedienbar.
            <ul className="sdoc-skeleton" aria-label={DOCUMENTS_TEXT.loading}>
              {[0, 1, 2].map((i) => <li key={i} className="sdoc-skeleton-row ce-skeleton" />)}
            </ul>
          ) : loadError && groups === null ? (
            <div className="sdoc-state" role="status">
              <p className="sdoc-state-text">{DOCUMENTS_TEXT.loadError}</p>
              {/* „Erneut versuchen" ist hier zulässig: es ist ein reiner GET, er
                  ändert nichts und die Sendungsdaten bleiben erhalten. */}
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setVersuch((n) => n + 1)}>
                {DOCUMENTS_TEXT.retry}
              </button>
            </div>
          ) : leer ? (
            <div className="sdoc-state" role="status">
              <p className="sdoc-state-text">{DOCUMENTS_TEXT.empty}</p>
            </div>
          ) : (
            (groups || []).map((gruppe) => (
              <section className="sdoc-group" key={gruppe.key}>
                <h3 className="sdoc-group-title">{gruppe.label}</h3>
                <ul className="sdoc-list">
                  {gruppe.documents.map((doc, i) => (
                    <DocumentRow
                      key={`${doc.type}-${documentOrdinal(doc) ?? i}`}
                      doc={doc}
                      onDownload={handleDownload}
                      onView={setVorschau}
                      onRetrieve={handleRetrieve}
                      busy={busyPath !== ""
                        && (busyPath === documentDownloadPath(doc) || busyPath === documentRetrievePath(doc))}
                    />
                  ))}
                </ul>
                {/* Der Druckhinweis steht bei den VERSANDbelegen — dort, wo die Etiketten
                    stehen, auf die er sich bezieht. Er kommt wörtlich vom Server; welche
                    Seite wohin gehört, druckt der Carrier auf das Dokument selbst. */}
                {printNotice && gruppe.key === "SHIPPING" && (
                  <p className="sdoc-group-note">{printNotice}</p>
                )}
                {labelHint && gruppe.key === "SHIPPING" && (
                  <p className="sdoc-group-note sdoc-group-note--hint" id="sdoc-label-hint">{labelHint}</p>
                )}
              </section>
            ))
          )}
        </div>
      </div>
      {vorschau && (
        <InvoicePdfPreviewModal
          title={documentLabel(vorschau)}
          fetchPdf={vorschauLaden}
          onDownload={() => downloadDocument(documentDownloadPath(vorschau), abrufOptionen(vorschau))}
          onClose={() => setVorschau(null)}
        />
      )}
    </div>
  );
}
