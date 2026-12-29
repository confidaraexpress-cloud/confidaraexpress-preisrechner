import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { getAdminOwnPickupExposure } from "../../api/adminApi";
import { ErrorState, ListSkeleton } from "../ui/StateView";
import { dtDE, isoDayDE } from "../../utils/formatters";
import { OwnPickupFindingAction } from "./OwnPickupFindingAction";
import { OWN_PICKUP_EXPOSURE_TEXT as T, productHoldText, productLabel, readOwnPickupExposure } from "../../utils/adminOwnPickupView.mjs";

/* ── Daily Pickup: Stand je Tarif und Aufträge, die eine spätere Rechnung treffen kann (Buchungsklärung, 2026-12-29) ──
   Lädt eigenständig wie „Gesperrte Sendungen“: Ein Fehler hier blockiert die übrige Seite nie, ein Server ohne diese Liste
   zeigt nichts. Nur lesend bis auf den nachgetragenen Befund. */

const ID = "adm-own-pickup-exposure";
const Sendung = ({ o }) => <Link className="adm-recon-no" to={`/admin/shipments/${encodeURIComponent(o.shipmentId)}`}>Sendung #{o.shipmentId}</Link>;
const Befund = ({ o }) => (
  <div className="adm-recon-ship">
    {o.findings.length === 0 ? <span className="adm-muted">{T.noFinding}</span> : o.findings.map((f) => <span key={f}>{f}</span>)}
    {o.reviewed && <span className="adm-recon-sub">{T.reviewed}</span>}
  </div>
);
const tag = (d) => (d ? isoDayDE(d) : "—");

export function OwnPickupExposureSection({ refreshKey }) {
  const [state, setState] = useState({ loading: true, error: "", data: null, known: true });
  const [message, setMessage] = useState(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const laden = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const r = await getAdminOwnPickupExposure();
      const d = r.ok ? await r.json().catch(() => null) : null;
      if (!mounted.current) return;
      const data = readOwnPickupExposure(d);
      // 404 oder eine unbekannte Antwort: Der Server kennt die Liste (noch) nicht — kein Fehler, kein Abschnitt.
      const known = !(r.status === 404 || (r.ok && !data));
      setState({ loading: false, error: known && !data ? T.loadError : "", data, known });
    } catch {
      if (mounted.current) setState((s) => ({ ...s, loading: false, error: T.loadError, data: null }));
    }
  }, []);
  useEffect(() => { laden(); }, [laden, refreshKey]);

  const { loading, error, data, known } = state;
  if (!known) return null;
  const nachgetragen = (ergebnis) => { setMessage(ergebnis.text); laden(); };
  const aktion = (o) => <OwnPickupFindingAction attemptId={o.attemptId} shipmentId={o.shipmentId} onRecorded={nachgetragen} />;
  const angehalten = data ? data.products.map(productHoldText).filter(Boolean) : [];

  return (
    <section id={ID} aria-labelledby={`${ID}-title`}>
      <div className="adm-section-head">
        <div>
          <h2 className="adm-section-title" id={`${ID}-title`}>{T.title}</h2>
          <p className="adm-section-sub">{T.sub}</p>
        </div>
      </div>
      {message && <div className="alert alert-success" role="status">{message}</div>}
      {angehalten.map((t) => <div className="alert alert-error" key={t} data-own-pickup-hold>{t}</div>)}
      {loading && !data ? (
        <div className="table-card"><ListSkeleton rows={2} label={T.loading} /></div>
      ) : error ? (
        <div className="ce-card">
          <ErrorState title={error} action={<button type="button" className="btn btn-primary btn-sm" onClick={laden}>Erneut versuchen</button>} />
        </div>
      ) : data.orders.length === 0 ? (
        <p className="adm-muted">{T.empty}</p>
      ) : (
        <>
          <div className="table-card adm-recon-table">
            <table>
              <caption className="sr-only">Daily-Pickup-Sendungen, die eine spätere Anbieterrechnung betreffen kann.</caption>
              <thead>
                <tr><th scope="col">Sendung</th><th scope="col">Tarif</th><th scope="col">Gebucht</th><th scope="col">Übergabe</th><th scope="col">Stand</th><th scope="col">Aktion</th></tr>
              </thead>
              <tbody>
                {data.orders.map((o) => (
                  <tr key={o.attemptId}>
                    <td><Sendung o={o} /></td><td>{productLabel(o.product, data.products)}</td>
                    <td className="adm-recon-time">{o.bookedAt ? dtDE(o.bookedAt) : "—"}</td><td className="adm-recon-time">{tag(o.handoverDate)}</td>
                    <td><Befund o={o} /></td><td>{aktion(o)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="adm-recon-cards">
            {data.orders.map((o) => (
              <li className="adm-scard" key={o.attemptId}>
                <div className="adm-scard-head"><Sendung o={o} /></div>
                <dl className="adm-scard-kv">
                  <div><dt>Tarif</dt><dd>{productLabel(o.product, data.products)}</dd></div>
                  <div><dt>Gebucht</dt><dd>{o.bookedAt ? dtDE(o.bookedAt) : "—"}</dd></div>
                  <div><dt>Übergabe</dt><dd>{tag(o.handoverDate)}</dd></div>
                  <div><dt>Stand</dt><dd><Befund o={o} /></dd></div>
                </dl>
                <div className="adm-scard-actions">{aktion(o)}</div>
              </li>
            ))}
          </ul>
          {data.total > data.orders.length && <p className="adm-muted mt-8">{data.orders.length} von {data.total} Sendungen, die neuesten zuerst.</p>}
        </>
      )}
    </section>
  );
}
