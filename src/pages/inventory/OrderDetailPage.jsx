import React, { useEffect, useState, useCallback } from "react";
import { Link, useParams, useNavigate, useOutletContext } from "react-router-dom";
import { PageHeader } from "../../components/ui/PageHeader";
import { Werte } from "../../components/ui/Werte";
import { ErrorState, ListSkeleton } from "../../components/ui/StateView";
import { InlineError, InventoryDialog, ProductRef } from "../../components/inventory/InventoryShared";
import OrderPartialShipDialog from "../../components/inventory/OrderPartialShipDialog";
import { useShippingFlow } from "../../context/ShippingFlowContext";
import { getOrder, cancelOrder, getOrderShippingPrefill } from "../../api/inventoryApi";
import {
  orderStatusView, formatUnits, formatKg, inventoryErrorText,
  isOrderShippable, mapOrderPrefillToShipment, orderSummary, dateShort as dDE,
  orderShipmentStatus, orderShipmentItems, hasReleasedQuantity,
} from "../../utils/inventoryView.mjs";
// Vorhandener Auflöser aus dem Preisrechner — „DE" ist eine Eingabehilfe, kein
// Text, den man einem Empfänger vorlegt. Keine zweite Länderdatenquelle.
import { countryName } from "../../utils/calculatorValidation.mjs";
// Sendungsstatus kommt aus dem BESTEHENDEN Bauteil — der Lagerbereich führt
// kein zweites Statusmodell für Sendungen und keine zweite Badge-Abbildung. Er nennt
// denselben Kundenstand wie die Sendungsliste (zugestellt, verzögert, storniert).
import { ShipmentStatus } from "../../components/ui/ShipmentStatus";
import { AnbieterName } from "../../components/ui/AnbieterName";
import { resolveCarrierName } from "../../utils/carrierMap";
import { carrierLogoAnzeige } from "../../utils/carrierLogoView.mjs";
import { sendungsdatum } from "../../utils/shipmentDateView.mjs";
import { shipmentHref } from "../../utils/shipmentIdFilter.mjs";
import { downloadDeliveryNote } from "../../utils/downloadDeliveryNote";
// TG-F6: mehrere Trackingnummern einer Sendung — vom Server geliefert, hier nur angezeigt.
import { multiTrackingReferencesOf } from "../../utils/trackingReferencesView.mjs";

/* ── Auftragsdetail (echte Route /inventory/orders/:id) ──────────────────────
   Zeigt Auftrag, Positionen mit Reservierungsstand und die verbundenen
   Sendungen. Die Sendungen kommen über shipment_items — der Auftrag hält
   bewusst KEINE Sendungsreferenz, damit Teilversand (mehrere Sendungen je
   Auftrag) möglich bleibt.

   Hauptaktion ist „Versand vorbereiten". Sie erzeugt keine Sendung: sie holt
   den serverseitig bestimmten Prefill und übergibt ihn dem bestehenden Prozess
   „Neue Sendung". Bei abgeschlossenem oder storniertem Auftrag entfällt sie.
   Sie versendet den ganzen offenen Rest; „Mengen wählen" daneben öffnet die
   Auswahl je Position und mündet in denselben Prozess. Die zweite Aktion
   erscheint nur, wenn der Server eine Auswahl verarbeitet (partialSelection).

   Aufbau (Redesign 2026-10): Zurück (Text) → Identität + Status → Positionen
   als zentrale Arbeitsfläche, Empfänger/Referenz sekundär daneben →
   verbundene Sendungen mit Lieferscheinen. Ist der Abschnitt zu schmal für
   die Tabelle (Container inv-detail), stehen Positionen und Sendungen als
   beschriftete Karten untereinander — dieselben Daten,
   dieselben Handler, jede Zahl bleibt erreichbar. */
// Anzeigename statt des Serverschlüssels; in der Demo in der Farbe des Anbieters.
const anbieter = (raw) => (raw ? <AnbieterName name={resolveCarrierName(raw)} farbig={carrierLogoAnzeige(null).farbig} /> : "—");

export default function OrderDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const ctx = useOutletContext() || {};

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notFound, setNotFound] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [mengenOffen, setMengenOffen] = useState(false);
  // Läuft zu diesem Auftrag schon ein Versandvorgang mit Mengenwahl, beginnt der Dialog mit ihr.
  const { shipment: vorgang } = useShippingFlow();
  const letzteWahl = vorgang?.inventoryContext?.orderId === String(id) ? vorgang.inventoryContext.items || null : null;
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [cancelling, setCancelling] = useState(false);
  // Lieferschein-Download je Sendung: die laufende Sendungs-ID und ein
  // Fehlerzustand. Beides zeilenbezogen — ein Fehler an einer Sendung darf die
  // anderen Zeilen nicht betreffen.
  const [dnBusyId, setDnBusyId] = useState(null);
  const [dnError, setDnError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setNotFound(false);
    try {
      const res = await getOrder(id);
      if (res.status === 404) { setNotFound(true); return; }
      if (!res.ok) { setError(inventoryErrorText(await res.json().catch(() => null), "Der Auftrag konnte nicht geladen werden.")); return; }
      setData(await res.json());
    } catch { setError("Der Auftrag konnte nicht geladen werden."); }
    finally { setLoading(false); }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const ladeLieferschein = async (s) => {
    if (!s?.id || !s?.deliveryNote || dnBusyId) return;
    setDnBusyId(s.id); setDnError("");
    try {
      await downloadDeliveryNote(s.id, s.deliveryNote.number);
    } catch (e) {
      if (e?.status !== 401 && e?.status !== 403) setDnError(e.message);
    }
    setDnBusyId(null);
  };

  // Drei Fälle, klar getrennt (welcher Lieferschein gilt, entscheidet der Server — Canonical v2.88):
  //   maßgeblicher Lieferschein in ConfidaraExpress (ConfidaraExpress oder eigene Fassung)
  //                          → Nummer (eigene Fassung ohne Nummer: „Eigener Lieferschein“) als Downloadaktion
  //   nur eine eigene Nummer → als Text (kein PDF in ConfidaraExpress, also kein Knopf)
  //   keiner                 → Gedankenstrich, keine leere Zeile
  const renderDeliveryNoteCell = (s) => {
    if (s.deliveryNote) {
      const eigen = s.deliveryNote.source === "own";
      const text = s.deliveryNote.number || (eigen ? "Eigener Lieferschein" : "Lieferschein");
      return (
        <>
          <button
            type="button"
            className="btn btn-link inv-cell-link"
            onClick={() => ladeLieferschein(s)}
            disabled={dnBusyId === s.id}
          >
            {dnBusyId === s.id ? "Wird geladen …" : text}
          </button>
          {eigen && s.deliveryNote.number && <div className="inv-cell-meta">Eigener Lieferschein</div>}
        </>
      );
    }
    if (s.externalDeliveryNoteNumber) {
      return <span className="inv-cell-meta">Eigener Lieferschein {s.externalDeliveryNoteNumber}</span>;
    }
    return <span className="inv-cell-meta">—</span>;
  };

  // Die Vorgangsnummer führt zu GENAU dieser Sendung (Sendungsliste mit entfernbarem Filter); dort stehen Dokumente,
  // Sendungsverfolgung und Stornierung.
  const renderNummer = (s, cls) => (
    <Link className={`btn btn-link ${cls}`} to={shipmentHref(s.id)}>
      <span className="sr-only">Sendung </span>
      {s.orderConfirmationNumber ? <span className="ce-wert">{s.orderConfirmationNumber}</span> : "ohne Vorgangsnummer"}
      <span className="sr-only"> anzeigen</span>
    </Link>
  );
  const renderDatum = (s) => {
    const d = sendungsdatum(s);
    return d ? `${d.label} ${d.wert}` : "—";
  };
  const renderInhalt = (s) => {
    const inhalt = orderShipmentItems(s) || [];
    if (inhalt.length === 0) return <span className="inv-cell-meta">—</span>;
    return (
      <ul className="inv-sendung-inhalt">
        {inhalt.map((it) => <li key={it.key}><span className="inv-sendung-menge">{formatUnits(it.menge)} ×</span> <span>{it.name}</span></li>)}
      </ul>
    );
  };

  // Der Prefill reist im History-State zum Dashboard und wird dort genau
  // EINMAL gelesen und sofort aus der History entfernt.
  const uebergeben = (payload) => navigate("/dashboard", { state: { page: "new", inventoryPrefill: payload } });

  const versandVorbereiten = async () => {
    setPreparing(true);
    setError("");
    try {
      const res = await getOrderShippingPrefill(id);
      if (!res.ok) { setError(inventoryErrorText(await res.json().catch(() => null), "Die Versandvorbereitung ist fehlgeschlagen.")); return; }
      const payload = mapOrderPrefillToShipment(await res.json());
      if (!payload) { setError("Die Versandvorbereitung ist fehlgeschlagen."); return; }
      uebergeben(payload);
    } catch { setError("Die Versandvorbereitung ist fehlgeschlagen."); }
    finally { setPreparing(false); }
  };

  const stornieren = async () => {
    setCancelling(true);
    setCancelError("");
    try {
      const res = await cancelOrder(id);
      // Paritätsaudit BI1: der Grund steht IM Dialog — die Seitenmeldung lag bis hierher hinter dem
      // offenen Dialog. Ein bereits versendeter Auftrag (409 ORDER_ALREADY_SHIPPED) hat seinen
      // eigenen Satz (inventoryErrors.mjs).
      if (!res.ok) { setCancelError(inventoryErrorText(await res.json().catch(() => null), "Der Auftrag konnte nicht storniert werden.")); return; }
      setCancelOpen(false);
      await load();
    } catch { setCancelError("Der Auftrag konnte nicht storniert werden."); }
    finally { setCancelling(false); }
  };

  const zurueck = (
    <button type="button" className="btn btn-link ce-page-header-back adm-back inv-back" onClick={() => navigate("/dashboard?page=orders")}>
      Zurück zu den Aufträgen
    </button>
  );

  if (notFound) {
    return (
      <div className="page-body">
        <PageHeader title="Auftrag" backLink={zurueck} utility={ctx.utility} />
        <ErrorState
          title="Auftrag nicht gefunden"
          text="Dieser Auftrag existiert nicht oder gehört nicht zu Ihrem Konto."
          action={<button type="button" className="btn btn-primary" onClick={() => navigate("/dashboard?page=orders")}>Zur Auftragsliste</button>}
        />
      </div>
    );
  }

  const o = data?.order;
  const [statusCls, statusText, statusRoh] = o ? orderStatusView(o.status) : ["", "", null];
  const versandbereit = isOrderShippable(o);
  // Ein Satz statt dreier Zahlen nebeneinander: „Positionen" zählt Positionen,
  // die beiden anderen Werte zählen Mengen (siehe utils/inventoryView.mjs).
  const zusammenfassung = orderSummary(o);
  const mitFreigabe = hasReleasedQuantity(data?.items);
  const mitInhalt = (data?.shipments || []).some((s) => orderShipmentItems(s) !== null);
  const stornierbar = o && o.status !== "cancelled" && o.status !== "shipped";

  return (
    <div className="page-body">
      <PageHeader
        title={o
          // Die Auftragsnummer ist eine Kennung: Sie bricht nie und wird auf schmalen Geräten kleiner, bis sie passt.
          ? <span className="ce-wert ce-titel-kennung" style={{ "--ce-kennung-zeichen": String(o.orderNumber).length }}>{o.orderNumber}</span>
          : "Auftrag"}
        subtitle={o?.customerReference ? <>Ihre Referenz: <Werte>{o.customerReference}</Werte></> : undefined}
        backLink={zurueck}
        utility={ctx.utility}
        meta={o && (
          <>
            <span className={`badge ${statusCls}`} title={statusRoh ? `Serverwert: ${statusRoh}` : undefined}>{statusText}</span>
            {zusammenfassung && <span className="inv-order-summary">{zusammenfassung}</span>}
          </>
        )}
        actions={o && (
          <>
            {stornierbar && (
              <button type="button" className="btn btn-outline" onClick={() => { setCancelError(""); setCancelOpen(true); }}>Auftrag stornieren</button>
            )}
            {versandbereit && data.partialSelection === true && (
              <button type="button" className="btn btn-outline" disabled={preparing} onClick={() => setMengenOffen(true)}>Mengen wählen</button>
            )}
            {versandbereit && (
              <button type="button" className="btn btn-primary" disabled={preparing} onClick={versandVorbereiten}>
                {preparing ? "Wird vorbereitet …" : "Versand vorbereiten"}
              </button>
            )}
          </>
        )}
      />

      <InlineError text={error} onRetry={load} />
      {loading && <ListSkeleton rows={4} label="Auftrag wird geladen" />}

      {!loading && o && (
        <>
          <div className="inv-order-layout">
          <section className="ce-card inv-detail-section inv-order-main">
            <h2 className="inv-section-title">Positionen</h2>
            <div className="ce-table-container inv-detail-table inv-detail-table--wide">
              <table className="ce-list-table">
                <caption className="sr-only">Auftragspositionen mit Reservierungsstand</caption>
                <thead>
                  <tr>
                    {/* Identität links: der Artikelname führt, die SKU steht
                        sekundär darunter — eine eigene, schmale SKU-Spalte
                        zerbrach lange Nummern in der 2/3-Spalte zeichenweise. */}
                    <th scope="col">Artikel</th>
                    <th scope="col" className="ce-num">Bestellt</th>
                    <th scope="col" className="ce-num">Versendet</th>
                    {mitFreigabe && <th scope="col" className="ce-num">Freigegeben</th>}
                    <th scope="col" className="ce-num">Noch offen</th>
                    <th scope="col" className="ce-num">Stückgewicht</th>
                  </tr>
                </thead>
                <tbody>
                  {(data.items || []).map((it) => (
                    <tr key={it.id}>
                      <td>
                        <div className="inv-cell-stack">
                          <ProductRef productId={it.productId} name={it.name} titleClass="inv-cell-title" linkClass="inv-cell-link" navigate={navigate} />
                          <span className="inv-cell-meta"><span className="inv-cell-sku"><Werte>{it.sku}</Werte></span></span>
                        </div>
                      </td>
                      <td className="ce-num">{formatUnits(it.quantity)}</td>
                      <td className="ce-num">{formatUnits(it.shippedQuantity)}</td>
                      {mitFreigabe && <td className="ce-num">{formatUnits(it.releasedQuantity)}</td>}
                      <td className="ce-num inv-menge-offen">{formatUnits(it.reservedQuantity)}</td>
                      <td className="ce-num">{it.unitWeightKg != null ? formatKg(it.unitWeightKg) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Dieselben Positionen als beschriftete Karten, wenn die Tabelle nicht passt —
                Bestellt, Versendet, Noch offen und Stückgewicht bleiben
                vollständig lesbar, statt in einer abgeschnittenen Tabelle zu
                verschwinden. */}
            <ul className="inv-detail-cards" aria-label="Auftragspositionen">
              {(data.items || []).map((it) => (
                <li key={it.id} className="inv-detail-card">
                  <ProductRef productId={it.productId} name={it.name} titleClass="inv-card-title" navigate={navigate} />
                  <span className="inv-cell-meta"><span className="inv-cell-sku"><Werte>{it.sku}</Werte></span></span>
                  <dl className="inv-card-facts">
                    <div><dt>Bestellt</dt><dd>{formatUnits(it.quantity)}</dd></div>
                    <div><dt>Versendet</dt><dd>{formatUnits(it.shippedQuantity)}</dd></div>
                    {mitFreigabe && <div><dt>Freigegeben</dt><dd>{formatUnits(it.releasedQuantity)}</dd></div>}
                    <div><dt>Noch offen</dt><dd className="inv-menge-offen">{formatUnits(it.reservedQuantity)}</dd></div>
                    <div><dt>Stückgewicht</dt><dd>{it.unitWeightKg != null ? formatKg(it.unitWeightKg) : "—"}</dd></div>
                  </dl>
                </li>
              ))}
            </ul>
            <p className="inv-form-note">
              Noch offene Ware ist für diesen Auftrag reserviert und liegt weiterhin im Lager.
              Aus dem Lager entfernt wird sie erst mit der Buchung der Sendung.
              {mitFreigabe && " Freigegebene Ware gehört nicht mehr zum Auftrag und ist wieder verfügbar."}
            </p>
          </section>

          <section className="ce-card inv-detail-section inv-order-aside">
            <h2 className="inv-section-title">Empfänger</h2>
            <address className="inv-address">
              {o.recipient?.company && <>{o.recipient.company}<br /></>}
              {o.recipient?.fullName}<br />
              {o.recipient?.streetAndNumber}<br />
              {o.recipient?.addressAddition && <>{o.recipient.addressAddition}<br /></>}
              {o.recipient?.postalCode} {o.recipient?.city}<br />
              {o.recipient?.country ? countryName(o.recipient.country) : null}
            </address>
            <dl className="inv-detail-list">
              <div><dt>Lager</dt><dd>{o.warehouseName}</dd></div>
              <div><dt>Erstellt</dt><dd>{dDE(o.createdAt)}</dd></div>
              {o.cancelledAt && <div><dt>Storniert</dt><dd>{dDE(o.cancelledAt)}</dd></div>}
              {o.notes && <div><dt>Notiz</dt><dd>{o.notes}</dd></div>}
            </dl>
          </section>
          </div>

          <section className="ce-card inv-detail-section">
            <h2 className="inv-section-title">Verbundene Sendungen</h2>
            {dnError && <InlineError text={dnError} />}
            {(!data.shipments || data.shipments.length === 0)
              ? <p className="inv-cell-meta">Für diesen Auftrag wurde noch keine Sendung gebucht.</p>
              : (
                <>
                <div className="ce-table-container inv-detail-table inv-detail-table--wide">
                  <table className="ce-list-table">
                    <caption className="sr-only">Sendungen zu diesem Auftrag</caption>
                    <thead>
                      <tr>
                        {/* CE-AB… ist die Vorgangsnummer der Versandbuchung, die
                            Carrier-Nummer ist die Trackingnummer. Nicht zu verwechseln mit
                            der Auftragsnummer des LAGERauftrags (CE-AU…) — die steht oben
                            am Auftrag selbst, nicht je Sendung. */}
                        <th scope="col">Auftragsbestätigung</th>
                        <th scope="col">Versanddienstleister</th>
                        <th scope="col">Trackingnummer</th>
                        {mitInhalt && <th scope="col">Inhalt</th>}
                        <th scope="col">Status</th>
                        <th scope="col">Lieferschein</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.shipments.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <div className="inv-cell-stack">
                              {renderNummer(s, "inv-cell-link")}
                              <span className="inv-cell-meta">{renderDatum(s)}</span>
                            </div>
                          </td>
                          <td>{anbieter(s.carrier)}</td>
                          {/* TG-F6: bei mehreren Trackingnummern stehen ALLE untereinander;
                              eine Einzelnummer bleibt, wie sie war. */}
                          <td className="inv-cell-meta">
                            {multiTrackingReferencesOf(s)
                              ? multiTrackingReferencesOf(s).map((nr) => (
                                  <span key={nr} style={{ display: "block", wordBreak: "break-all" }}>{nr}</span>
                                ))
                              : (s.trackingNumber || "—")}
                          </td>
                          {mitInhalt && <td>{renderInhalt(s)}</td>}
                          <td><ShipmentStatus shipment={orderShipmentStatus(s)} /></td>
                          {/* Je Sendung ein eigener Lieferschein — bei Teilversand hat jede
                              Sendung ihren. Deshalb hier in der Zeile und nicht als ein
                              Kasten oben am Auftrag, der nur einen Wert tragen könnte.
                              Confidara-Lieferschein: Nummer + Download.
                              Eigener Lieferschein: nur die Nummer als Text — es liegt kein
                              PDF in Confidara, also wird auch kein Download behauptet. */}
                          <td>{renderDeliveryNoteCell(s)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {/* Mobil dieselben Sendungen als Karten: Identität und Status
                    zuerst, Trackingnummern vollständig, Lieferschein mit
                    derselben Downloadaktion. */}
                <ul className="inv-detail-cards" aria-label="Sendungen zu diesem Auftrag">
                  {data.shipments.map((s) => (
                    <li key={s.id} className="inv-detail-card">
                      <div className="inv-card-head">
                        {renderNummer(s, "inv-card-title")}
                        <ShipmentStatus shipment={orderShipmentStatus(s)} />
                      </div>
                      {mitInhalt && renderInhalt(s)}
                      <dl className="inv-card-facts">
                        <div><dt>Versanddienstleister</dt><dd>{anbieter(s.carrier)}</dd></div>
                        <div>
                          <dt>Trackingnummer</dt>
                          <dd>
                            {multiTrackingReferencesOf(s)
                              ? multiTrackingReferencesOf(s).map((nr) => (
                                  <span key={nr} className="inv-tracking-nr">{nr}</span>
                                ))
                              : <span className="inv-tracking-nr">{s.trackingNumber || "—"}</span>}
                          </dd>
                        </div>
                        <div><dt>Lieferschein</dt><dd>{renderDeliveryNoteCell(s)}</dd></div>
                        <div><dt>{sendungsdatum(s)?.label || "Gebucht am"}</dt><dd>{sendungsdatum(s)?.wert || "—"}</dd></div>
                      </dl>
                    </li>
                  ))}
                </ul>
                </>
              )}
            <p className="inv-form-note">
              Versandlabel und Sendungsverfolgung öffnen Sie über die Nummer der Sendung oder unter{" "}
              <button type="button" className="btn btn-link inv-cell-link"
                      onClick={() => navigate("/dashboard?page=shipments")}>Sendungen</button>.
            </p>
          </section>
        </>
      )}

      {mengenOffen && (
        <OrderPartialShipDialog orderId={id} previousItems={letzteWahl} onClose={() => setMengenOffen(false)}
          onChoose={(payload) => { setMengenOffen(false); uebergeben(payload); }} />
      )}

      <InventoryDialog
        open={cancelOpen}
        onClose={() => { if (!cancelling) setCancelOpen(false); }}
        title="Auftrag stornieren"
        size="sm"
        busy={cancelling}
        footer={
          <>
            <button type="button" className="btn btn-outline" onClick={() => setCancelOpen(false)} disabled={cancelling}>Abbrechen</button>
            <button type="button" className="btn btn-danger" onClick={stornieren} disabled={cancelling}>
              {cancelling ? "Wird storniert …" : "Auftrag stornieren"}
            </button>
          </>
        }
      >
        <InlineError text={cancelError} />
        <p>
          Die noch reservierte Menge wird freigegeben und steht sofort wieder zur Verfügung.
          Der physische Bestand ändert sich dadurch nicht.
        </p>
        <p className="inv-cell-meta">Bereits versendete Positionen bleiben unverändert.</p>
      </InventoryDialog>
    </div>
  );
}
