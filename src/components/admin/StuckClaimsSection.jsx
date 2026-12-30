import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAbschnittSprung } from "../../hooks/useAbschnittSprung";
import { listAdminStuckClaims, releaseAdminStuckClaim } from "../../api/adminApi";
import { ErrorState, ListSkeleton } from "../ui/StateView";
import { dtDE } from "../../utils/formatters";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  STUCK_CLAIMS_SECTION_ID, STUCK_CLAIMS_TEXT as T, nextReloadMs, releaseOutcome, selectStuckClaims, stuckClaimState,
} from "../../utils/stuckClaims.mjs";

/* ── Gesperrte Sendungen (Buchungsklärung) ─────────────────────────────────────
   Sendungen, deren Buchung vor der Bestellung abbrach. Lädt eigenständig: ein Fehler hier blockiert die Liste der
   Buchungsversuche nie, und ein Backend ohne diese Liste zeigt nichts. Der Server prüft bei der Freigabe jede
   Bedingung erneut unter Sperre und verlangt die Passkey-Bestätigung (Step-up über apiFetch). */

function Kunde({ item }) {
  if (!item.companyName && !item.customerNumber) return <span className="adm-muted">Nicht verfügbar</span>;
  return (
    <div className="adm-recon-ship">
      <span>{item.companyName || item.customerNumber}</span>
      {item.companyName && item.customerNumber && <span className="adm-recon-sub">{item.customerNumber}</span>}
    </div>
  );
}

function Zustand({ item }) {
  const z = stuckClaimState(item);
  return (
    <div className="adm-recon-ship">
      <span><span className={`badge ${z.cls}`}>{z.label}</span></span>
      {z.hint && <span className="adm-recon-sub">{z.hint}</span>}
    </div>
  );
}

const Sendung = ({ item }) => (
  <Link className="adm-recon-no" to={`/admin/shipments/${encodeURIComponent(item.shipmentId)}`}>Sendung #{item.shipmentId}</Link>
);
const beginn = (item) => (item.startUnknown || !item.claimedAt ? T.startUnknown : dtDE(item.claimedAt));

/* `bereit`: die Liste darüber steht. Die Diagnose der Übersicht verlinkt mit #adm-stuck-claims hierher — der Sprung
   wartet auf beide Listen, damit der Abschnitt danach nicht wieder aus dem Bild rutscht. */
export function StuckClaimsSection({ refreshKey, bereit = true }) {
  const { hash } = useLocation();
  const [sprung, setSprung] = useState(hash === `#${STUCK_CLAIMS_SECTION_ID}`);
  const abschnittRef = useRef(null);
  const titelRef = useRef(null);
  const [state, setState] = useState({ loading: true, error: "", data: null, known: true });
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const mounted = useRef(true);
  const inFlight = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const laden = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const r = await listAdminStuckClaims();
      const d = r.ok ? await r.json().catch(() => null) : null;
      if (!mounted.current) return;
      const data = selectStuckClaims(d);
      // 404 oder eine Antwort ohne Liste: das Backend kennt die Funktion (noch) nicht — kein Fehler, kein Abschnitt.
      const known = !(r.status === 404 || (r.ok && !data));
      setState({ loading: false, error: known && !data ? T.error : "", data, known });
    } catch {
      if (mounted.current) setState((s) => ({ ...s, loading: false, error: T.error, data: null }));
    }
  }, []);
  useEffect(() => { laden(); }, [laden, refreshKey]);

  const { loading, error, data, known } = state;
  useAbschnittSprung(sprung && bereit && !loading, abschnittRef, titelRef, () => setSprung(false), { oben: true });
  // Läuft eine Wartezeit ab, lädt die Liste einmal neu — die Freigabe erscheint ohne Zutun.
  useEffect(() => {
    const ms = data ? nextReloadMs(data.items) : null;
    if (ms === null) return undefined;
    const t = setTimeout(laden, ms);
    return () => clearTimeout(t);
  }, [data, laden]);

  const freigeben = async () => {
    if (inFlight.current || !pending) return;
    inFlight.current = true;
    const id = pending.shipmentId;
    setBusy(true); setMessage(null);
    try {
      const r = await releaseAdminStuckClaim(id);
      const d = await r.json().catch(() => null);
      if (!mounted.current || r.status === 401 || r.status === 403) return;
      const ergebnis = releaseOutcome(r.status, d, id);
      setPending(null);
      setMessage(ergebnis);
      if (ergebnis.reload) await laden();
    } catch {
      if (mounted.current) { setPending(null); setMessage({ type: "error", text: T.failed }); }
    } finally {
      inFlight.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  if (!known) return null;
  const items = data ? data.items : [];
  const aktion = (item) => item.releasable && (
    <button type="button" className="btn btn-outline btn-sm" disabled={busy}
      aria-label={`${T.action}: Sendung #${item.shipmentId}`} onClick={() => { setMessage(null); setPending(item); }}>
      {T.action}
    </button>
  );

  return (
    <section id={STUCK_CLAIMS_SECTION_ID} ref={abschnittRef} aria-labelledby={`${STUCK_CLAIMS_SECTION_ID}-title`}>
      <div className="adm-section-head">
        <div>
          <h2 className="adm-section-title" id={`${STUCK_CLAIMS_SECTION_ID}-title`} ref={titelRef} tabIndex={-1}>{T.title}</h2>
          <p className="adm-section-sub">{T.sub}</p>
        </div>
      </div>
      {message && (
        <div className={`alert alert-${message.type}`} role={message.type === "error" ? "alert" : "status"}>{message.text}</div>
      )}
      {loading && !data ? (
        <div className="table-card"><ListSkeleton rows={2} label={T.loading} /></div>
      ) : error ? (
        <div className="ce-card">
          <ErrorState title={error} action={<button type="button" className="btn btn-primary btn-sm" onClick={laden}>Erneut versuchen</button>} />
        </div>
      ) : items.length === 0 ? (
        <p className="adm-muted">{T.empty}</p>
      ) : (
        <>
          <div className="table-card adm-recon-table">
            <table>
              <caption className="sr-only">Gesperrte Sendungen — Sendung, Kunde, Beginn der Sperre, Zustand und Aktion.</caption>
              <thead>
                <tr>
                  <th scope="col">Sendung</th><th scope="col">Kunde</th><th scope="col">Gesperrt seit</th>
                  <th scope="col">Zustand</th><th scope="col">Aktion</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.shipmentId}>
                    <td><Sendung item={item} /></td>
                    <td><Kunde item={item} /></td>
                    <td className="adm-recon-time">{beginn(item)}</td>
                    <td><Zustand item={item} /></td>
                    <td>{aktion(item) || <span className="adm-muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="adm-recon-cards">
            {items.map((item) => (
              <li className="adm-scard" key={item.shipmentId}>
                <div className="adm-scard-head"><Sendung item={item} /></div>
                <dl className="adm-scard-kv">
                  <div><dt>Kunde</dt><dd><Kunde item={item} /></dd></div>
                  <div><dt>Gesperrt seit</dt><dd>{beginn(item)}</dd></div>
                  <div><dt>Zustand</dt><dd><Zustand item={item} /></dd></div>
                </dl>
                {item.releasable && <div className="adm-scard-actions">{aktion(item)}</div>}
              </li>
            ))}
          </ul>
          {data.total > items.length && <p className="adm-muted mt-8">{items.length} von {data.total} gesperrten Sendungen, die ältesten zuerst.</p>}
        </>
      )}
      {pending && (
        <ConfirmDialog
          title={T.confirmTitle}
          subline={[`Sendung #${pending.shipmentId}`, pending.companyName].filter(Boolean).join(" · ")}
          text={T.confirmText}
          note={T.confirmNote}
          confirmLabel={T.action}
          busyLabel={T.busy}
          irreversible
          busy={busy}
          onCancel={() => { if (!busy) setPending(null); }}
          onConfirm={freigeben}
        />
      )}
    </section>
  );
}
