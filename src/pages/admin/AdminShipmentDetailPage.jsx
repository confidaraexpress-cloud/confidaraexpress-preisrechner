import React, { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { PageHeader } from "../../components/ui/PageHeader";
import { AdminBackLink } from "../../components/admin/AdminBackLink";
import { AdminDetailLink } from "../../components/admin/AdminDetailLink";
import { ConfirmDialog } from "../../components/admin/ConfirmDialog";
import { AdminFacts } from "../../components/admin/AdminFacts";
import {
  getAdminShipment, downloadAdminShipmentLabel, getAdminShipmentTracking,
  retryAdminShipmentEmailDelivery, sendAdminOrderConfirmationEmail, resendAdminOrderConfirmationEmail,
} from "../../api/adminApi";
import { money } from "../../utils/formatters";
import { formatInvoiceAmount } from "../../utils/invoiceView.mjs";
import { openRestText, refundDueText } from "../../utils/invoiceBalance.mjs";
import { resolveCarrierName } from "../../utils/carrierMap";
import { maskTail, shipmentStatusMeta } from "../../utils/adminShipments";
import { belegStatus } from "../../utils/adminInvoiceView.mjs";
import { orderConfirmationNumberOf, NUMBER_LABELS } from "../../utils/businessNumbers.mjs";
// Block D: der beim Buchen eingefrorene Leistungsname — dieselbe Quelle und Beschriftung wie im
// Kundenkonto (applied_tariff_display_name), wie Auftragsbestätigung und Rechnung.
import { shipmentServiceNameOf, SHIPMENT_SERVICE_LABEL } from "../../utils/shipmentServiceNameView.mjs";
import { eventWhenText } from "../../utils/trackingLegsView.mjs";
import {
  TRACKING_HINTS,
  TRACKING_LABELS,
  customerIdentity,
  customerDetailFields,
  detailSections,
  isTestBooking,
  isTestPhaseShipment,
  shipmentIdentity,
  shipmentInsuranceView,
  shipmentVoucherView,
  shippingModeLabel,
  trackingView,
} from "../../utils/adminShipmentView.mjs";
import {
  canRetryDelivery, deliveryStatusMeta, deliveryTypeLabel, sortDeliveries,
  deliveryOutcomeUnclear, DELIVERY_UNCLEAR_HINT, retryOutcomeMessage,
} from "../../utils/shipmentEmailDeliveryView.mjs";
import {
  documentsSummary, labelDownloadHint, reconciliationNotices, selectOperations,
  orderConfirmationMailAction, orderConfirmationMailOutcome, orderConfirmationMailError, ORDER_CONFIRMATION_MAIL_TEXT,
} from "../../utils/adminShipmentOperations.mjs";
import { declarationText } from "../../utils/adminOwnPickupView.mjs";
import { OwnPickupFindingAction } from "../../components/admin/OwnPickupFindingAction";
import { attemptLabel } from "../../utils/adminReconciliation.mjs";
// Block C: der beim Buchen gebundene Abgabe-Paketshop — nur aus dem Serverfeld `dropoff_location`.
import { boundDropoffLocationLine, DROPOFF_LOCATION_LABEL } from "../../utils/dropoffParcelShop.mjs";
import {
  trackStatusMeta, selectTracking, selectShipment,
  idOf, userIdOf, statusOf, carrierOf, serviceOf, dateOf, labelAvailOf,
  fromCountryOf, toCountryOf, fromZipOf, toZipOf, weightOf, pkgOf, refOf,
  packageLineTextsOf, packageLinesWeightText,
  jumingoOf, orderOf, invoiceOf, emailDeliveriesOf,
  fmtDateTime, fmtDate, dash, refDisplay, dimensions, routeStr, buildAddress,
  firstDefined,
} from "../../utils/adminShipmentDetailView.mjs";


const ERROR_MESSAGES = {
  429: "Zu viele Anfragen. Bitte versuchen Sie es in Kürze erneut.",
  500: "Die Sendung konnte nicht geladen werden. Bitte versuchen Sie es erneut.",
};
const GENERIC_ERROR = "Die Sendung konnte nicht geladen werden. Bitte versuchen Sie es erneut.";

// Fehlertexte für den Label-Download (verständlich, kein roher Backend-Body).
const LABEL_ERRORS = {
  404: "Label oder Sendung wurde nicht gefunden.",
  409: "Für diese Sendung ist noch kein Label verfügbar.",
  429: "Zu viele Labelabrufe. Bitte später erneut versuchen.",
  // 500 konsistent zur Kundenmeldung (labelErrors.mjs) — gleiche Ursache,
  // gleicher Wortlaut für Support-Rückfragen.
  500: "Das Versandlabel konnte momentan nicht geladen werden. Bitte versuchen Sie es später erneut.",
  502: "Der Labeldienst ist momentan nicht erreichbar.",
  default: "Label konnte nicht heruntergeladen werden.",
};

// Fehlertexte für die LIVE-Abfrage. Sie sagen ausdrücklich nichts über die
// gespeicherte Trackingnummer aus — 409 heißt „keine Live-Abfrage möglich",
// nicht „keine Trackingnummer vorhanden".
const TRACK_ERRORS = {
  404: "Sendung wurde nicht gefunden.",
  409: "Für diese Sendung ist keine Live-Abfrage beim Versanddienstleister möglich.",
  502: "Die Sendungsverfolgung ist gerade nicht erreichbar. Bitte versuchen Sie es später erneut.",
  default: "Die Sendungsverfolgung konnte nicht abgefragt werden. Bitte versuchen Sie es erneut.",
};

// Fehlertexte des erneuten Zustellversuchs. Der 409 ist der fachlich wichtige
// Fall: der Server nimmt einen Versuch NUR für eine tatsächlich fehlgeschlagene
// Zustellung an — hat der Worker sie zwischenzeitlich selbst zugestellt oder
// läuft sie gerade, ist der Knopf gegenstandslos.
const RETRY_ERRORS = {
  404: "Diese Zustellung gehört nicht zu dieser Sendung oder existiert nicht mehr.",
  409: "Diese Zustellung ist derzeit nicht wiederholbar. Bitte laden Sie die Seite neu.",
  429: "Zu viele Versuche. Bitte in Kürze erneut versuchen.",
  default: "Der Versand konnte nicht erneut angestoßen werden.",
};


// Gewähltes Labeldruckformat einer gebuchten Sendung. Nur die beiden belegten Werte werden
// benannt; alles andere — insbesondere NULL bei Sendungen aus der Zeit vor der Persistenz —
// erscheint als „Nicht erfasst". Kein stiller A4-Ersatz: das Format ging damals zwar mit dem
// A4-Default an den Provider, aber ein Client konnte auch A6 senden, ohne dass es festgehalten
// wurde. Ein Default würde genau diese Fälle rückwirkend falsch beschriften.
const LABEL_FORMAT_NAMES = { A4: "DIN A4", A6: "DIN A6" };
function labelFormatDisplay(value) {
  const key = typeof value === "string" ? value.trim().toUpperCase() : "";
  return LABEL_FORMAT_NAMES[key] || <span className="adm-muted">Nicht erfasst</span>;
}

function KV({ items }) {
  return (
    <dl className="adm-kv">
      {items.map(([k, v]) => (
        <div className="adm-kv-item" key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

// Rückmeldung einer Adminaktion. Ein Hinweis („läuft bereits", „noch nicht versandbereit") ist
// kein Fehler und wird nicht rot gezeigt (Paritätsaudit B1/B3).
function ActionMsg({ msg, id }) {
  if (!msg) return null;
  const cls = msg.type === "success" ? "alert-success" : msg.type === "info" ? "alert-info" : "alert-error";
  return <div id={id} className={`alert ${cls}`} role={msg.type === "error" ? "alert" : "status"}>{msg.text}</div>;
}

function AddressBlock({ title, addr }) {
  const built = buildAddress(addr);
  return (
    <div className="adm-addr">
      <div className="adm-addr-title">{title}</div>
      {built.state === "none" ? (
        <p className="adm-addr-note">Nicht verfügbar</p>
      ) : built.state === "anon" ? (
        <p className="adm-addr-note">Anonymisiert</p>
      ) : built.state === "string" ? (
        <p className="adm-addr-str">{built.text}</p>
      ) : (
        <dl className="adm-kv">
          {built.fields.map(([k, v]) => (
            <div className="adm-kv-item" key={k}>
              <dt>{k}</dt>
              <dd>{dash(v)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export default function AdminShipmentDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [showPii, setShowPii] = useState(false); // Adressen initial NICHT im DOM
  const [confirmLabel, setConfirmLabel] = useState(false); // Bestätigungsdialog
  const [labelBusy, setLabelBusy] = useState(false);       // Download läuft
  const [labelMsg, setLabelMsg] = useState(null);          // { type, text }
  const [trackBusy, setTrackBusy] = useState(false);       // Tracking-Abruf läuft
  const [trackData, setTrackData] = useState(null);        // nur minimierte Felder
  const [trackError, setTrackError] = useState(null);      // Fehlertext
  const [retryBusyId, setRetryBusyId] = useState(null);    // laufender Zustellversuch
  const [retryMsg, setRetryMsg] = useState(null);          // { type, text }
  const [ocMailOpen, setOcMailOpen] = useState(false);     // Dialog Auftragsbestätigungsmail
  const [ocMailBusy, setOcMailBusy] = useState(false);     // Versand läuft
  const [ocMailMsg, setOcMailMsg] = useState(null);        // { type, text }
  const [findingMsg, setFindingMsg] = useState(null);

  // Beim Wechsel auf eine andere Sendung Dialoge, Meldungen und Livedaten zurücksetzen. Bewusst NICHT
  // in `load`: nach einer Aktion lädt die Seite neu, und die Rückmeldung der Aktion muss danach
  // stehen bleiben — bis hierher löschte das Neuladen sie sofort wieder (Paritätsaudit B3).
  useEffect(() => {
    setShowPii(false); // jede Sendung startet eingeklappt; kein Merken (localStorage)
    setConfirmLabel(false);
    setLabelMsg(null);
    setTrackData(null); // kein Cache über Sendungen hinweg
    setTrackError(null);
    setRetryMsg(null);
    setRetryBusyId(null);
    setOcMailOpen(false);
    setOcMailMsg(null);
    setFindingMsg(null);
  }, [id]);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotFound(false);
    try {
      const r = await getAdminShipment(id);
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) return; // zentraler Redirect
        if (r.status === 404) { setNotFound(true); setData(null); return; }
        setError(ERROR_MESSAGES[r.status] || GENERIC_ERROR);
        setData(null);
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      setData(selectShipment(d));
    } catch {
      setError(GENERIC_ERROR);
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  // Rückweg zur Herkunft (UX-Paket 2), sonst zur Liste.
  const back = <AdminBackLink to="/admin/shipments" label="Zurück zu den Sendungen" />;

  if (loading) {
    return (
      <div className="adm-page">
        {back}
        <div className="table-card"><div className="loading-center" role="status" aria-live="polite"><span className="spinner spinner-dark" /> Sendung wird geladen…</div></div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="adm-page">
        {back}
        <div className="table-card">
          <div className="empty">
            <div className="empty-title">Die Sendung wurde nicht gefunden.</div>
            <p className="empty-text">
              Möglicherweise wurde sie entfernt oder die Adresse ist nicht mehr gültig.
            </p>
            <AdminBackLink className="btn btn-outline btn-sm" to="/admin/shipments" label="Zurück zur Sendungsliste" />
          </div>
        </div>
      </div>
    );
  }

  // Ladefehler: verständliche Meldung MIT direkter Wiederholung — kein
  // Stacktrace, kein roher Backendtext, keine Sackgasse.
  if (error || !data) {
    return (
      <div className="adm-page">
        {back}
        <div className="adm-loaderr">
          <div className="alert alert-error" role="alert">{error || GENERIC_ERROR}</div>
          <div className="adm-loaderr-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={load} disabled={loading}>
              Erneut versuchen
            </button>
            <AdminBackLink className="btn btn-outline btn-sm" to="/admin/shipments" label="Zurück zur Sendungsliste" />
          </div>
        </div>
      </div>
    );
  }

  const s = data;
  const ident = shipmentIdentity(s);
  const cust = customerIdentity(s);
  const kunde = customerDetailFields(s);
  const sections = detailSections(s);
  const emailDeliveries = sortDeliveries(emailDeliveriesOf(s));
  const [statusCls, statusLabel] = shipmentStatusMeta(statusOf(s));
  // EIN Tracking-View-Model für Kopfbereich, Versanddaten und Live-Block. Die
  // drei Zustände (gespeicherte Nummer / Live-Daten / Carrier-Link) kommen ab
  // hier ausschließlich von hier — es gibt keine zweite Bedingungslogik mehr.
  const track = trackingView(s, trackData);
  const invoice = invoiceOf(s);
  const insurance = shipmentInsuranceView(s);
  // Package C: die Betriebssicht — `null` bei einem Backend ohne `operations`.
  const ops = selectOperations(s);
  const opsNotices = reconciliationNotices(ops);
  const docSummary = documentsSummary(ops);
  // Paritätsaudit B1: Versand der Auftragsbestätigung — Aktion aus dem echten Mailstatus.
  const ocMail = ops ? orderConfirmationMailAction(ops.orderConfirmation) : null;
  const ocMailKind = ocMail?.kind || "send";
  const voucher = shipmentVoucherView(s);
  const labelAvailable = labelAvailOf(s) === true || labelAvailOf(s) === "true";

  const openLabelConfirm = () => { setLabelMsg(null); setConfirmLabel(true); };
  const confirmDownload = async () => {
    setConfirmLabel(false);
    setLabelBusy(true);
    setLabelMsg(null);
    try {
      // Blob-Download + sofortiges revokeObjectURL passieren in adminApi; hier
      // wird nichts vom Label gehalten (kein State, kein DOM, kein Log).
      await downloadAdminShipmentLabel(id);
      setLabelMsg({ type: "success", text: "Label wurde heruntergeladen." });
    } catch (e) {
      // 401/403 hat apiFetch bereits zentral behandelt (Logout/Redirect).
      if (e?.status !== 401 && e?.status !== 403) {
        setLabelMsg({ type: "error", text: LABEL_ERRORS[e?.status] || LABEL_ERRORS.default });
      }
    } finally {
      setLabelBusy(false);
    }
  };

  // Tracking wird NUR nach bewusstem Klick geladen. Jeder Klick lädt neu (kein
  // Cache). Es werden ausschließlich die minimierten Felder im State gehalten —
  // nie das rohe Objekt, kein Logging, keine Persistierung. Ereignisse gibt es nur
  // als ausgewertete, providerneutrale Transportabschnitte (selectTracking → legs).
  const loadTracking = async () => {
    setTrackBusy(true);
    setTrackError(null);
    setTrackData(null);
    try {
      const r = await getAdminShipmentTracking(id);
      if (!r.ok) {
        // 401/403 hat apiFetch bereits zentral behandelt (Logout/Redirect).
        if (r.status !== 401 && r.status !== 403) {
          setTrackError(TRACK_ERRORS[r.status] || TRACK_ERRORS.default);
        }
        return;
      }
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      setTrackData(selectTracking(d));
    } catch {
      setTrackError(TRACK_ERRORS.default);
    } finally {
      setTrackBusy(false);
    }
  };

  // Erneuter Zustellversuch EINER fehlgeschlagenen Zusatzmail. Es wird kein Body
  // gesendet: Empfänger, Betreff, Inhalt, Anhang und Trackinglink stehen
  // serverseitig fest. Nach dem Anstoßen wird die Detailseite neu geladen, statt
  // den Zustand lokal umzuschreiben — der maßgebliche Status steht in der
  // Datenbank, und der Worker kann ihn zwischenzeitlich weitergedreht haben.
  const retryDelivery = async (deliveryId) => {
    setRetryBusyId(deliveryId);
    setRetryMsg(null);
    try {
      const r = await retryAdminShipmentEmailDelivery(id, deliveryId);
      if (!r.ok) {
        if (r.status !== 401 && r.status !== 403) {
          setRetryMsg({ type: "error", text: RETRY_ERRORS[r.status] || RETRY_ERRORS.default });
        }
        return;
      }
      // JOB-2: ein unklarer Ausgang ist kein Erfolg — die Meldung sagt, was vor dem nächsten Versuch zu prüfen ist.
      let d;
      try { d = await r.json(); } catch { d = {}; }
      setRetryMsg(retryOutcomeMessage(d?.outcome));
      await load();
    } catch {
      setRetryMsg({ type: "error", text: RETRY_ERRORS.default });
    } finally {
      setRetryBusyId(null);
    }
  };

  // Paritätsaudit B1: gesendet wird erst nach dem Dialog; die Rückmeldung entsteht erst aus der
  // Serverantwort, danach wird der Stand neu geladen. Kein Body — Empfänger und Dokument stehen
  // serverseitig fest. Den Schutz vor einer zweiten Mail trägt der atomare Claim des Servers.
  const confirmOcMail = async () => {
    if (ocMailBusy) return;
    setOcMailBusy(true);
    setOcMailMsg(null);
    try {
      const r = ocMailKind === "resend"
        ? await resendAdminOrderConfirmationEmail(id)
        : await sendAdminOrderConfirmationEmail(id);
      let d = {};
      try { d = await r.json(); } catch { d = {}; }
      if (!r.ok) {
        if (r.status === 401 || r.status === 403) return; // zentraler Redirect
        setOcMailMsg(orderConfirmationMailError(r.status, d));
        if (r.status === 409) await load(); // der Status hat sich geändert — Aktion neu bestimmen
        return;
      }
      setOcMailMsg(orderConfirmationMailOutcome(d, ocMailKind));
      await load();
    } catch {
      setOcMailMsg({ type: "error", text: ORDER_CONFIRMATION_MAIL_TEXT.generic });
    } finally {
      setOcMailBusy(false);
      setOcMailOpen(false);
    }
  };

  // 3a) Buchung und Betrieb (Package C) — nur mit einem Backend, das `operations`
  // liefert. Adminintern: Anbieter, Anbieterreferenzen und Buchungsversuche. Keine
  // Belegbytes, keine Rohantworten; entschieden wird ausschließlich in der
  // Buchungsklärung, nicht hier.
  // Admin-Vereinfachung (2026-11-10): Die Betriebssicht steht oben, sobald ein Hinweis offen ist
  // (z. B. ungeklärte Buchung) — sonst weiter unten bei den Details. Genau eine Karte, nie doppelt.
  const opsCard = ops ? (
    <div className="adm-card" id="adm-ship-ops">
      <div className="adm-card-head">Buchung und Betrieb</div>
      <div className="adm-card-body">
        {opsNotices.map((n) => (
          <div key={n.kind} className={`adm-note ${n.tone === "info" ? "adm-note--info" : "adm-note--warning"} adm-opnote`} role="note">
            <span>
              {n.text}
              {n.to && <> <AdminDetailLink to={n.to}>Zur Buchungsklärung</AdminDetailLink></>}
            </span>
          </div>
        ))}
        <KV items={[
          ["Anbieter", ops.providerText],
          ["Buchungsreferenz des Anbieters", ops.providerBookingReference
            ? <span className="adm-mono">{ops.providerBookingReference}</span> : "—"],
          ["Leistung (Anbieter)", ops.providerServiceId ? <span className="adm-mono">{ops.providerServiceId}</span> : "—"],
          ["Gebucht am", fmtDateTime(ops.bookedAt)],
          ...(ops.ownPickup ? [["Übergabe", "Eigene UPS-Tagesabholung des Kunden. Kein Abholauftrag."]] : []),
          ...(ops.ownPickup && ops.ownPickupDeclaration ? [["Bestätigung der Übergabe", declarationText(ops.ownPickupDeclaration)]] : []),
          ["Trackingreferenzen", ops.trackingReferences.length > 0
            ? <span className="adm-mask">{ops.trackingReferences.map((t) => maskTail(t) || t).join(" · ")}</span>
            : "—"],
          ["Label gespeichert", docSummary.storedLabel ? "Ja" : "Nein"],
          /* INTERNAL-01: was CE über das Versandlabel wirklich weiß — nur bei einer gebuchten
             Sendung und nur mit einem Backend, das den Zustand liefert. Der Code eines
             gescheiterten Abrufs ist ein kurzer Servercode, nie eine Anbieterantwort. */
          ...(ops.labelAvailability ? [
            ["Versandlabel", <span className={`badge ${ops.labelAvailability.meta[0]}`} id="adm-ship-ops-label">
              {ops.labelAvailability.meta[1]}</span>],
            ...(ops.labelAvailability.lastFailedAt ? [["Letzter gescheiterter Labelabruf", <>
              {fmtDateTime(ops.labelAvailability.lastFailedAt)}
              {ops.labelAvailability.lastError && <> · <span className="adm-mono">{ops.labelAvailability.lastError}</span></>}
            </>]] : []),
            ...(ops.labelAvailability.lastNotReadyAt
              ? [["Letzte Anbieterantwort ohne Label", fmtDateTime(ops.labelAvailability.lastNotReadyAt)]] : []),
          ] : []),
          /* MF-03: nur bei einem PORTAL-Buchungsvorgang. Dort kann das Versandlabel
             erst nach der Bestellung entstehen — die Buchung steht trotzdem. Ohne
             Portalvorgang fehlen diese Zeilen vollstaendig. */
          ...(ops.portal ? [
            ["Portalvorgang", <span className="adm-mono">{ops.portal.portalService}{ops.portal.portalServiceId !== null ? ` · ${ops.portal.portalServiceId}` : ""}</span>],
            ["Auftragsreferenz (Portal)", ops.portal.orderReference
              ? <span className="adm-mono">{ops.portal.orderReference}</span> : "—"],
            ["Etikett beim Anbieter", ops.portal.labelStatusMeta
              ? <span className={`badge ${ops.portal.labelStatusMeta[0]}`}>{ops.portal.labelStatusMeta[1]}</span> : "—"],
            ["Zuletzt geprüft", fmtDateTime(ops.portal.lastCheckedAt)],
          ] : []),
          ["Anbieterbelege", docSummary.providerDocumentCount > 0
            ? ops.documents.providerDocuments.map((d) => d.typeText).join(" · ") : "Keine"],
          ["Rechnungsdokument", ops.invoice
            ? <span className={`badge ${ops.invoice.documentMeta[0]}`}>{ops.invoice.documentMeta[1]}</span> : "—"],
          ["Rechnungsmail", ops.invoice
            ? <span className={`badge ${ops.invoice.emailMeta[0]}`}>{ops.invoice.emailMeta[1]}</span> : "—"],
          ["Mail Auftragsbestätigung", ops.orderConfirmation
            ? <span className={`badge ${ops.orderConfirmation.emailMeta[0]}`}>{ops.orderConfirmation.emailMeta[1]}</span> : "—"],
          ["Stornierungsanfrage", ops.cancellation
            ? (
              <AdminDetailLink to={ops.cancellation.to} id="adm-ship-ops-cancellation">
                Anfrage #{ops.cancellation.id} · {ops.cancellation.statusMeta[1]}
              </AdminDetailLink>
            )
            : "Keine"],
        ]} />

        {/* Paritätsaudit B1: Versand der Auftragsbestätigung. Senden (pending), erneut
            versuchen (failed), bewusst erneut senden (sent) oder einen hängenden Versand
            übernehmen (sending) — jeweils erst nach dem Bestätigungsdialog. */}
        <ActionMsg msg={ocMailMsg} id="adm-ship-oc-mail-msg" />
        {ocMail && (
          <>
            {ocMail.unclear && <p className="adm-support-hint" id="adm-ship-oc-mail-hint">{ORDER_CONFIRMATION_MAIL_TEXT.sendingHint}</p>}
            <div className="adm-support">
              <button
                type="button"
                id="adm-ship-oc-mail-action"
                className="btn btn-outline btn-sm"
                onClick={() => { setOcMailMsg(null); setOcMailOpen(true); }}
                disabled={ocMailBusy}
              >
                {ocMail.label}
              </button>
            </div>
          </>
        )}

        {ops.shipmentPlan && (
          <div id="adm-ship-plan">
            <div className="adm-op-subtitle">Teil einer Auswahl mit {ops.shipmentPlan.parts.length} Sendungen — {ops.shipmentPlan.stateText}</div>
            <ul className="adm-opattempts">
              {ops.shipmentPlan.parts.map((t) => (
                <li className="adm-opattempt" key={t.position}>
                  <div className="adm-opattempt-main">
                    {t.shipmentId !== null && !t.isThis
                      ? <AdminDetailLink className="adm-opattempt-title" to={`/admin/shipments/${t.shipmentId}`}>Sendung {t.position}</AdminDetailLink>
                      : <span className="adm-opattempt-title">Sendung {t.position}{t.isThis ? " (diese)" : ""}</span>}
                    <span className="adm-opattempt-meta">{t.parcels === 1 ? "1 Paket" : `${t.parcels} Pakete`}, Kunde netto {t.netText}, Einkauf netto {t.purchaseText}, verbleibend {t.remainingText}</span>
                  </div>
                  <span className="adm-opattempt-badges"><span className={`badge ${t.unclear ? "badge-yellow" : "badge-gray"}`}>{t.statusText}</span></span>
                </li>
              ))}
            </ul>
            <p className="adm-addr-note mt-8">Zusammen: Kunde netto {ops.shipmentPlan.netText}, Einkauf netto {ops.shipmentPlan.purchaseText}, verbleibend {ops.shipmentPlan.remainingText}.
              {ops.shipmentPlan.jointText ? ` Gemeinsam in einer Sendung: Kunde netto ${ops.shipmentPlan.jointText}.` : ""}</p>
          </div>
        )}

        <div className="adm-op-subtitle">
          Buchungsversuche{ops.attemptsLimited ? ` — die neuesten ${ops.attempts.length} von ${ops.attemptsTotal}` : ""}
        </div>
        <ActionMsg msg={findingMsg} id="adm-ship-own-pickup-msg" />
        {ops.attempts.length === 0 ? (
          <p className="adm-addr-note">Keine Buchungsversuche erfasst.</p>
        ) : (
          <ul className="adm-opattempts">
            {ops.attempts.map((v) => (
              <li className="adm-opattempt" key={v.id}>
                <div className="adm-opattempt-main">
                  <AdminDetailLink className="adm-opattempt-title" to={`/admin/reconciliation/${encodeURIComponent(v.id)}`}>
                    {attemptLabel(v)}
                  </AdminDetailLink>
                  <span className="adm-opattempt-meta">
                    {v.providerText} · begonnen {fmtDateTime(v.createdAt)}
                    {v.providerBookingReference ? ` · Referenz ${v.providerBookingReference}` : ""}
                    {v.sentProviderReference ? ` · gesendet ${v.sentProviderReference}` : ""}
                  </span>
                  {v.invoiceMatchedAt && <span className="adm-opattempt-meta">Anbieterrechnung abgeglichen am {fmtDateTime(v.invoiceMatchedAt)}, ohne Abweichung</span>}
                  {v.ownPickupFindings.map((t) => <span className="adm-opattempt-meta" key={t}>{t}</span>)}
                  {/* Eine Anbieterrechnung kann auch nach einer unauffälligen Buchung noch eine Abholung zeigen. */}
                  {ops.ownPickup && ops.bookedAt && v.isLatest && (
                    <span><OwnPickupFindingAction attemptId={v.id} shipmentId={id}
                      onRecorded={(e) => { setFindingMsg({ type: "success", text: e.text }); load(); }} /></span>
                  )}
                </div>
                <span className="adm-opattempt-badges">
                  <span className={`badge ${v.stateMeta[0]}`}>{v.stateMeta[1]}</span>
                  {/* Ohne menschliche Entscheidung ist ein normal abgeschlossener Versuch
                      NICHT „ungeklärt" — ungeklärt ist nur der offene Fall. */}
                  {v.resolution
                    ? <span className={`badge ${v.resolutionMeta[0]}`}>{v.resolutionMeta[1]}</span>
                    : (ops.reconciliation.open && ops.reconciliation.attemptId === v.id
                      ? <span className="badge badge-yellow">Ungeklärt</span> : null)}
                  {v.isLatest && <span className="adm-chip">Neuester</span>}
                  {v.invoiceDrift && (
                    <span className={`badge ${v.invoiceDrift.reviewed ? "badge-gray" : "badge-yellow"}`}>
                      Rechnungsabweichung {v.invoiceDrift.reviewed ? "geprüft" : "ungeprüft"}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  ) : null;
  const opsOben = opsNotices.length > 0;

  return (
    <div className="adm-page">
      {/* 1) Kopfbereich — derselbe Seitenkopf wie in den Adminlisten. Die
          fachliche Sendungskennung ist der Titel; die interne ID ist ein
          technischer Schlüssel und steht unten bei den technischen Infos.

          Die Aktion „Kunde öffnen" stand hier bis Paket E ein ZWEITES Mal —
          identisch zu „Kundendetail öffnen" in der Karte „Kunde". Sie lebt
          jetzt nur noch dort, direkt neben den Kundendaten. */}
      <PageHeader
        variant="admin"
        backLink={back}
        title={ident.primary}
        subtitle={(
          <span className="adm-detail-sub">
            <span>{cust.primary}</span>
            {cust.secondary && <span>{cust.secondary}</span>}
          </span>
        )}
        meta={(
          <>
            <span className={`badge ${statusCls}`}>{statusLabel}</span>
            {/* Paritätsaudit B4: eine Testbuchung (Testlabel, Nullwertrechnung) ist auf einen Blick erkennbar. */}
            {isTestBooking(s) && <span className="badge badge-yellow" id="adm-ship-test-badge">Testbuchung</span>}
            {/* Canonical v2.60: echter Versandauftrag der internen Testphase — Beleg ist ein Testdokument. */}
            {isTestPhaseShipment(s) && <span className="badge badge-yellow" id="adm-ship-testphase-badge">Testdokument statt Rechnung</span>}
            {/* Versanddienstleister, Versandart und Strecke stehen seit der Admin-Vereinfachung
                (2026-11-10) in „auf einen Blick“ direkt darunter — hier nicht doppelt. */}
            <span className="adm-chip">{fmtDate(dateOf(s))}</span>
            {sections.label && <span className="badge badge-green">Label verfügbar</span>}
            {/* Aussage ausschließlich über die GESPEICHERTE Nummer — nicht
                über Live-Daten oder einen Carrier-Link. Gleiche Quelle wie
                die Zeile „Trackingnummer (gespeichert)" weiter unten. */}
            {sections.trackingNumber && (
              <span className="badge badge-green">{TRACKING_LABELS.storedBadge}</span>
            )}
          </>
        )}
      />

      {/* Das Wichtigste auf einen Blick — gespeicherte Werte der Sendung, nichts gerechnet. */}
      <AdminFacts
        id="adm-ship-facts"
        items={[
          { label: "Versand", value: carrierOf(s) ? resolveCarrierName(carrierOf(s)) : "Noch nicht gewählt", hint: shippingModeLabel(s) },
          routeStr(s) && routeStr(s) !== "—" ? { label: "Strecke", value: routeStr(s) } : null,
          pkgOf(s) != null ? {
            label: "Pakete",
            value: String(pkgOf(s)),
            hint: packageLineTextsOf(s) ? packageLinesWeightText(s) : (weightOf(s) != null ? `${weightOf(s)} kg` : undefined),
          } : null,
          firstDefined(s.price_final, s.priceFinal) != null ? { label: "Endpreis", value: money(firstDefined(s.price_final, s.priceFinal)) } : null,
          invoice ? {
            label: "Rechnung",
            value: dash(firstDefined(invoice.invoice_number, invoice.number)),
            hint: belegStatus(invoice).label,
          } : null,
        ]}
      />

      <div className="adm-cards">
        <div className="adm-card">
          <div className="adm-card-head">Label und Sendungsverfolgung</div>
          <div className="adm-card-body">
            {labelMsg && (
              <div className={`alert ${labelMsg.type === "success" ? "alert-success" : "alert-error"}`} role={labelMsg.type === "success" ? "status" : "alert"} style={{ marginBottom: 12 }}>
                {labelMsg.text}
              </div>
            )}
            <div className="adm-support">
              {labelAvailable ? (
                <button type="button" className="btn btn-outline btn-sm" onClick={openLabelConfirm} disabled={labelBusy}>
                  {labelBusy
                    ? <><span className="spinner spinner-dark" /> Wird geladen…</>
                    : <>Label herunterladen</>}
                </button>
              ) : (
                <button type="button" className="btn btn-outline btn-sm" disabled title={labelDownloadHint(ops)}>
                  Label herunterladen
                </button>
              )}
              {/* Live-Abfrage nur anbieten, wenn sie fachlich möglich ist (Aussage
                  des Backends bzw. Alt-Vertrag: ohne Sendungs-ID 409). Der Button
                  betrifft ausschließlich Live-Daten und Carrier-Link — nicht die
                  gespeicherte Trackingnummer. */}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={loadTracking}
                disabled={trackBusy || !track.lookup.possible}
                title={track.lookup.possible ? undefined : track.lookup.hint}
                aria-describedby={track.lookup.possible ? undefined : "adm-track-lookup-hint"}
              >
                {trackBusy
                  ? <><span className="spinner spinner-dark" /> Wird abgefragt…</>
                  : <>{TRACKING_LABELS.lookupAction}</>}
              </button>
            </div>
            {!labelAvailable && <p className="adm-support-hint" id="adm-label-hint">{labelDownloadHint(ops)}</p>}
            {!track.lookup.possible && (
              <p className="adm-support-hint" id="adm-track-lookup-hint">{track.lookup.hint}</p>
            )}
            <p className="adm-support-hint">Abrufe von Label und Sendungsverfolgung werden protokolliert.</p>

            {trackError && (
              <div className="alert alert-error" style={{ marginTop: 12 }}>
                {trackError}
              </div>
            )}
            {/* Live-Block — ausschließlich Zustand 2 und 3. Er trifft KEINE
                Aussage über die gespeicherte Trackingnummer; die steht zum
                Vergleich mit eigener Beschriftung mit drin. */}
            {track.live.loaded && (
              <div className="adm-track">
                <div className="adm-track-head">
                  <span className="adm-track-title">{TRACKING_LABELS.liveTitle}</span>
                  {(() => { const [c, l] = trackStatusMeta(track.live.status); return <span className={`badge ${c}`}>{l}</span>; })()}
                </div>
                {!track.live.hasData && <p className="adm-track-note">{track.live.hint}</p>}
                {track.live.pickupIssue && <p className="alert alert-warning" role="status">{track.live.pickupIssue}</p>}
                <dl className="adm-kv">
                  <div className="adm-kv-item">
                    <dt>{TRACKING_LABELS.liveStatus}</dt>
                    <dd>{track.live.status || "Noch kein Status geliefert"}</dd>
                  </div>
                  <div className="adm-kv-item">
                    <dt>{TRACKING_LABELS.liveNumber}</dt>
                    <dd className="adm-mask">{maskTail(track.live.number) || "Nicht geliefert"}</dd>
                  </div>
                  <div className="adm-kv-item">
                    <dt>{TRACKING_LABELS.storedNumber}</dt>
                    <dd className="adm-mask">
                      {track.stored.present
                        ? (maskTail(track.stored.number) || "Vorhanden")
                        : TRACKING_HINTS.noStoredNumber}
                    </dd>
                  </div>
                  <div className="adm-kv-item">
                    <dt>Versanddienstleister</dt>
                    <dd>{track.live.carrier ? resolveCarrierName(track.live.carrier) : "—"}</dd>
                  </div>
                  <div className="adm-kv-item"><dt>Quelle</dt><dd>{dash(track.live.source)}</dd></div>
                </dl>
                <div className="adm-track-link">
                  {track.link.available ? (
                    <a className="btn btn-outline btn-sm" href={track.link.url} target="_blank" rel="noopener noreferrer">
                      {TRACKING_LABELS.carrierLink} öffnen
                    </a>
                  ) : (
                    <span className="adm-support-hint">{track.link.hint}</span>
                  )}
                </div>
                {/* Transportabschnitte der Live-Antwort — providerneutral: je Abschnitt
                    Carrier, Nummer, Stand, Hinweise und Ereignisse mit Ort und Zeitangabe,
                    wie sie geliefert wurde. Keine Paketnummern, kein Anbieterlink. */}
                {track.live.legs.map((leg) => {
                  const [legKlasse, legText] = trackStatusMeta(leg.status);
                  const carrierName = leg.carrier ? resolveCarrierName(leg.carrier) : null;
                  return (
                    <div key={leg.key} className="adm-track adm-track-leg">
                      <div className="adm-track-head">
                        <span className="adm-track-title">
                          {[carrierName, leg.trackingReference ? maskTail(leg.trackingReference) : null].filter(Boolean).join(" · ") || TRACKING_LABELS.legTitle}
                        </span>
                        <span className={`badge ${legKlasse}`}>{legText}</span>
                      </div>
                      <dl className="adm-kv">
                        <div className="adm-kv-item"><dt>Versanddienstleister</dt><dd>{carrierName || "—"}</dd></div>
                        <div className="adm-kv-item">
                          <dt>{TRACKING_LABELS.liveNumber}</dt>
                          <dd className="adm-mask">{maskTail(leg.trackingReference) || "Nicht geliefert"}</dd>
                        </div>
                        <div className="adm-kv-item"><dt>{TRACKING_LABELS.liveStatus}</dt><dd>{leg.status || "Noch kein Status geliefert"}</dd></div>
                      </dl>
                      {leg.errorMessages.length > 0 && (
                        <div className="alert alert-error adm-track-leg-errors" style={{ marginTop: 12 }}>
                          {TRACKING_LABELS.legErrors}: {leg.errorMessages.join(" · ")}
                        </div>
                      )}
                      {leg.events.length > 0 ? (
                        <dl className="adm-kv adm-track-events" style={{ marginTop: 12 }}>
                          {leg.events.map((ev, i) => (
                            <div key={i} className="adm-kv-item">
                              <dt>{eventWhenText(ev) || TRACKING_LABELS.eventNoTime}</dt>
                              <dd>{ev.description}{ev.location ? ` · ${ev.location}` : ""}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : (
                        <p className="adm-track-note">{TRACKING_HINTS.noLegEvents}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {opsOben && opsCard}

        {/* 2) Kunde — fachliche Identität plus Sprung ins Kundenkonto. Bewusst
             ohne E-Mail/Kontoadresse: dafür ist die Kundendetailseite zuständig. */}
        {sections.customer && (
          <div className="adm-card">
            <div className="adm-card-head">Kunde</div>
            <div className="adm-card-body">
              <KV items={[
                ["Firmenname", kunde.companyMissing ? <span className="adm-muted">{kunde.company}</span> : kunde.company],
                ["Kundennummer", kunde.number],
                ["Ansprechpartner", dash(firstDefined(s.customer_name, s.customerName))],
              ]} />
              {userIdOf(s) != null && (
                <div className="adm-track-link">
                  <AdminDetailLink className="btn btn-outline btn-sm" to={`/admin/users/${encodeURIComponent(userIdOf(s))}`}>
                    Kundendetail öffnen
                  </AdminDetailLink>
                </div>
              )}
            </div>
          </div>
        )}

        {/* 3) Versanddaten */}
        <div className="adm-card">
          <div className="adm-card-head">Versanddaten</div>
          <div className="adm-card-body">
            <KV items={[
              // Block D: der gebuchte Leistungsname — nie die Preisklasse als Name.
              [SHIPMENT_SERVICE_LABEL, shipmentServiceNameOf(s) || "—"],
              ["Route", routeStr(s)],
              ["PLZ (Von → Bis)", (fromZipOf(s) || toZipOf(s)) ? `${dash(fromZipOf(s))} → ${dash(toZipOf(s))}` : "—"],
              // Unterschiedliche Pakete (Canonical v2.79): Gesamtgewicht, Zahl und jede Paketzeile —
              // gemeinsame Maße gibt es dann nicht.
              ...(packageLineTextsOf(s) ? [
                ["Gewicht", packageLinesWeightText(s)],
                ["Pakete", pkgOf(s) != null ? String(pkgOf(s)) : "—"],
                ...packageLineTextsOf(s).map((text, i) => [`Paketzeile ${i + 1}`, text]),
              ] : [
                ["Gewicht", weightOf(s) != null ? `${weightOf(s)} kg` : "—"],
                ["Maße (L × B × H)", dimensions(s)],
                ["Pakete", pkgOf(s) != null ? String(pkgOf(s)) : "—"],
              ]),
              // Block C: nur bei einer Paketshopabgabe mit gebundenem Shop — sonst keine Zeile.
              ...(boundDropoffLocationLine(s) ? [[DROPOFF_LOCATION_LABEL, boundDropoffLocationLine(s)]] : []),
              // Gewähltes Labeldruckformat. „Nicht erfasst" ist ausdrücklich NICHT dasselbe wie
              // A4: Sendungen aus der Zeit vor der Persistenz haben keinen gespeicherten Wert,
              // und ein stiller A4-Ersatz würde eine Kundenwahl behaupten, die niemand kennt.
              ["Labelformat", labelFormatDisplay(s.label_format)],
              // Nummern strikt getrennt benannt: „Auftragsbestätigung" ist AUSSCHLIESSLICH die
              // CE-Vorgangsnummer (CE-AB…). Die externe JUMiNGO-Ordernummer trägt weiter unten
              // eine eigene, unmissverständliche Beschriftung — sie hieß hier einmal
              // „Bestell-Nr." und war damit von der CE-Nummer nicht unterscheidbar.
              // Die interne Bestellnummer (CE-BS…) wird auch im Admin nicht mehr angezeigt:
              // sie bezeichnet denselben Vorgang und stand hier als zweite Nummer daneben.
              [NUMBER_LABELS.orderConfirmation, orderConfirmationNumberOf(s)
                ? <span className="adm-mono">{orderConfirmationNumberOf(s)}</span> : "—"],
              [NUMBER_LABELS.adminCustomerReference, refDisplay(refOf(s))],
              // Beschriftung sagt ausdrücklich „gespeichert": das ist die bei
              // ConfidaraExpress hinterlegte Nummer, NICHT das Ergebnis einer
              // Live-Abfrage beim Carrier. Beide standen vorher unter demselben
              // Wort „Trackingnummer" und schienen sich zu widersprechen.
              [TRACKING_LABELS.storedNumber, track.stored.present
                ? <span className="adm-mask">{maskTail(track.stored.number) || "Vorhanden"}</span>
                : <span className="adm-muted">{TRACKING_HINTS.noStoredNumber}</span>],
              [NUMBER_LABELS.jumingoOrder, <span className="adm-mask">{maskTail(orderOf(s)) || "—"}</span>],
              ["JUMiNGO-Shipment-ID", <span className="adm-mask">{maskTail(jumingoOf(s)) || "—"}</span>],
            ]} />
          </div>
        </div>

        {/* 3) Preisbereich (nur Anzeige) */}
        <div className="adm-card">
          <div className="adm-card-head">Preis</div>
          <div className="adm-card-body">
            <KV items={[
              ["Ursprungspreis", firstDefined(s.price_original, s.priceOriginal) != null ? money(firstDefined(s.price_original, s.priceOriginal)) : "—"],
              ["Netto", firstDefined(s.price_netto, s.price_net, s.priceNet) != null ? money(firstDefined(s.price_netto, s.price_net, s.priceNet)) : "—"],
              ["MwSt.", firstDefined(s.price_vat, s.priceVat, s.vat) != null ? money(firstDefined(s.price_vat, s.priceVat, s.vat)) : "—"],
              ["Endpreis", firstDefined(s.price_final, s.priceFinal) != null ? money(firstDefined(s.price_final, s.priceFinal)) : "—"],
              // Paritätsaudit B4: nur bei einem bestätigten Gutschein — sonst keine Zeile.
              ...(voucher ? [
                ["Gutschein", <span className="adm-mono" id="adm-ship-voucher-code">{voucher.code}</span>],
                ...(voucher.discountGross != null ? [["Gutscheinnachlass (brutto)", money(voucher.discountGross)]] : []),
              ] : []),
            ]} />
          </div>
        </div>

        {/* 3b) Versicherung — NUR wenn die Sendung eine Absicherung trägt. Reine Anzeige
             der gespeicherten Werte; eine leere Karte würde eine Absicherung behaupten. */}
        {insurance && (
          <div className="adm-card">
            <div className="adm-card-head">Versicherung</div>
            <div className="adm-card-body">
              <KV items={[
                ["Art", insurance.typeLabel],
                ["Versicherter Betrag", insurance.insuredAmount != null ? money(insurance.insuredAmount) : "—"],
                ["Preis (steuerfrei)", insurance.premiumGross != null ? money(insurance.premiumGross) : "—"],
                ...(insurance.excessValue != null ? [["Selbstbeteiligung", money(insurance.excessValue)]] : []),
                ...(insurance.goodsAreNew != null ? [["Ware neu", insurance.goodsAreNew]] : []),
                ...(insurance.goodsAreFragile != null ? [["Ware zerbrechlich", insurance.goodsAreFragile]] : []),
              ]} />
            </div>
          </div>
        )}

        {/* 4) Rechnungsbereich */}
        <div className="adm-card">
          <div className="adm-card-head">Rechnung</div>
          <div className="adm-card-body">
            {invoice ? (
              <KV items={[
                ["Rechnungs-ID", dash(firstDefined(invoice.id, invoice.invoice_id))],
                ["Nummer", dash(firstDefined(invoice.invoice_number, invoice.number))],
                ["Betrag", formatInvoiceAmount(firstDefined(invoice.amount, invoice.total), invoice.currency)],
                ...(openRestText(invoice) ? [["Noch offen", openRestText(invoice)]] : []),
                ...(refundDueText(invoice) ? [["Noch zu erstatten", refundDueText(invoice)]] : []),
                ["Status", <span key="status" className={`badge ${belegStatus(invoice).cls}`}>{belegStatus(invoice).label}</span>],
                ["Fällig", fmtDate(firstDefined(invoice.due_date, invoice.dueDate))],
                ["Bezahlt am", fmtDate(firstDefined(invoice.paid_at, invoice.paidAt))],
              ]} />
            ) : (
              <p className="adm-addr-note">Keine Rechnung verknüpft</p>
            )}
          </div>
        </div>

        {/* 4b) Zusätzliche E-Mail-Zustellungen — NUR wenn der Kunde welche bestellt
             hat. Der Normalfall ist die leere Liste; eine leere Karte würde eine
             Funktion behaupten, die diese Sendung gar nicht nutzt (dieselbe Regel
             wie bei der Zollkarte weiter unten). Sachliche Statusanzeige, keine
             neue Adminseite, kein Menüpunkt, kein Dashboardmodul. */}
        {emailDeliveries.length > 0 && (
          <div className="adm-card">
            <div className="adm-card-head">Zusätzliche E-Mail-Zustellungen</div>
            <div className="adm-card-body">
              <ActionMsg msg={retryMsg} id="adm-ship-retry-msg" />
              {emailDeliveries.map((row) => {
                const [cls, text, roh] = deliveryStatusMeta(row.status, row.error_code);
                return (
                  <div className="adm-maildel" key={row.id}>
                    <div className="adm-maildel-main">
                      <div className="adm-maildel-type">{deliveryTypeLabel(row.notification_type)}</div>
                      {/* Die Adresse steht vollständig: ein Supportfall lebt genau davon,
                          und diese Seite liefert ohnehin auditiert Adressdaten aus. */}
                      <div className="adm-maildel-to">{dash(row.recipient_email)}</div>
                      <div className="adm-maildel-meta">
                        {row.status === "sent" && row.sent_at
                          ? `Gesendet am ${fmtDateTime(row.sent_at)}`
                          : row.status === "pending" && row.next_attempt_at
                            ? `Nächster Versuch: ${fmtDateTime(row.next_attempt_at)}`
                            : deliveryOutcomeUnclear(row)
                              ? DELIVERY_UNCLEAR_HINT
                              : null}
                      </div>
                    </div>
                    <div className="adm-maildel-side">
                      {/* Rohwert höchstens im title, nie im sichtbaren Text. */}
                      <span className={`badge ${cls}`} title={roh || undefined}>{text}</span>
                      {canRetryDelivery(row) && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => retryDelivery(row.id)}
                          disabled={retryBusyId != null}
                        >
                          {retryBusyId === row.id ? "Wird angestoßen …" : "Erneut versuchen"}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
              <p className="adm-support-hint">
                Diese Nachrichten gehen zusätzlich an die vom Kunden angegebenen Adressen.
                Empfänger, Betreff, Inhalt und Anhang stehen serverseitig fest und sind hier
                nicht veränderbar.
              </p>
            </div>
          </div>
        )}

        {/* 5) Adressbereich / PII — standardmäßig eingeklappt */}
        <div className="adm-card">
          <div className="adm-card-head">Adressdaten</div>
          <div className="adm-card-body">
            <div className="adm-pii-warn">
              <span>
                Diese Daten enthalten personenbezogene Absender- und Empfängerinformationen.
                Der Detailzugriff wird protokolliert.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setShowPii((v) => !v)}
              aria-expanded={showPii}
            >
              {showPii ? "Adressdaten ausblenden" : "Adressdaten anzeigen"}
            </button>

            {showPii && (
              <div className="adm-addr-grid" style={{ marginTop: 16 }}>
                <AddressBlock title="Absender" addr={firstDefined(s.sender_address, s.senderAddress)} />
                <AddressBlock title="Empfänger" addr={firstDefined(s.recipient_address, s.recipientAddress)} />
              </div>
            )}
          </div>
        </div>

        {/* Zoll — NUR bei tatsächlicher Zollrelevanz, nie als leere Karte bei
             Inlandssendungen. Es werden ausschließlich gespeicherte Werte gezeigt;
             die fachliche Zollprüfung bleibt vollständig im Backend. */}
        {sections.customs && (
          <div className="adm-card">
            <div className="adm-card-head">Zoll</div>
            <div className="adm-card-body">
              <KV items={[
                ["Zollrelevant", "Ja — Sendung verlässt den EU-Zollraum"],
                ["Warenwert", firstDefined(s.goods_value, s.goodsValue) != null
                  ? money(firstDefined(s.goods_value, s.goodsValue)) : "—"],
                ["Ursprungsland", dash(fromCountryOf(s))],
                ["Zielland", dash(toCountryOf(s))],
              ]} />
              <p className="adm-support-hint">
                Warenpositionen und Handelsrechnung werden im Buchungsvorgang erfasst und sind
                hier bewusst nicht dupliziert.
              </p>
            </div>
          </div>
        )}

        {!opsOben && opsCard}

        {/* Technische Informationen — eingeklappt, natives <details>. Seit dem
            Redesign (2026-10) als letzter Abschnitt: erst die fachlichen Daten
            und die Support-Aktionen, dann die technischen Schlüssel. */}
        <details className="adm-card adm-tech">
          <summary className="adm-card-head adm-tech-summary">
            Technische Informationen
            <span className="adm-tech-caret" aria-hidden="true" />
          </summary>
          <div className="adm-card-body">
            <KV items={[
              ["Interne Sendungs-ID", dash(idOf(s))],
              ["Interne Kunden-ID", dash(userIdOf(s))],
              ["Interner Status", dash(statusOf(s))],
              ["Versandart (roh)", dash(serviceOf(s))],
              ["JUMiNGO-Sendungs-ID", jumingoOf(s) ? <span className="adm-mask">{maskTail(jumingoOf(s))}</span> : "—"],
              ["JUMiNGO-Ordernummer", orderOf(s) ? <span className="adm-mask">{maskTail(orderOf(s))}</span> : "—"],
              ["Erstellt am", fmtDateTime(dateOf(s))],
              ["Zuletzt getrackt", fmtDateTime(firstDefined(s.last_tracked_at, s.lastTrackedAt))],
            ]} />
          </div>
        </details>
      </div>

      {/* Bestätigungsdialog — Download erst nach bewusster Bestätigung. Bis
          Paket E war er handgebaut und hatte weder Fokusfalle noch
          Fokusrückgabe noch Escape; er läuft jetzt über die gemeinsame
          ConfirmDialog-Komponente. Der Wortlaut ist unverändert. */}
      {confirmLabel && (
        <ConfirmDialog
          title="Label herunterladen"
          text="Dieses Label enthält Absender- und Empfängeradressen. Der Download wird protokolliert."
          confirmLabel="Download bestätigen"
          onCancel={() => setConfirmLabel(false)}
          onConfirm={confirmDownload}
        />
      )}

      {/* Paritätsaudit B1: Bestätigung vor jedem Versand der Auftragsbestätigung. */}
      {ocMailOpen && ocMail && (
        <ConfirmDialog
          title={ocMailKind === "resend" ? "Auftragsbestätigung erneut senden?"
            : ocMail.unclear ? "Hängenden Versand übernehmen?" : "Auftragsbestätigung per E-Mail senden?"}
          text={ocMailKind === "resend"
            ? "Die Auftragsbestätigung wurde bereits versendet. Möchten Sie sie bewusst ein zweites Mal an die E-Mail-Adresse des Kundenkontos senden?"
            : ocMail.unclear ? ORDER_CONFIRMATION_MAIL_TEXT.sendingHint
            : "Sendet die Auftragsbestätigung an die E-Mail-Adresse des Kundenkontos."}
          subline={ops?.orderConfirmation?.confirmationNumber
            ? `Auftragsbestätigung ${ops.orderConfirmation.confirmationNumber}` : undefined}
          note="Die Aktion wird im Protokoll festgehalten. Es entsteht keine neue Auftragsbestätigung und keine neue Nummer."
          confirmLabel={ocMailKind === "resend" ? "Erneut senden" : ocMail.unclear ? "Versand übernehmen" : "Senden"}
          busy={ocMailBusy}
          busyLabel="Wird gesendet…"
          onCancel={() => { if (!ocMailBusy) setOcMailOpen(false); }}
          onConfirm={confirmOcMail}
        />
      )}
    </div>
  );
}
