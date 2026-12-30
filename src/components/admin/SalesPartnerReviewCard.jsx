import React, { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { AdminDisclosureCard } from "./AdminDisclosureCard";
import { Icon } from "../ui/Icon";
import { returnState } from "../../utils/adminBackLink.mjs";
import { sectionSummary } from "../../utils/adminPartnerDetailView.mjs";
import {
  REVIEW_PAGE_SIZE,
  REVIEW_TEXTS,
  appendReview,
  contractEndView,
  normalizeReview,
  reviewAttention,
  reviewGroups,
  reviewPartial,
  reviewSummary,
} from "../../utils/adminPartnerReview.mjs";
import { getAdminSalesPartnerReview } from "../../api/adminApi";

const START = { loading: true, error: "", data: null, absent: false };

// Ein Fall: die ganze Zeile führt zur Sendung, der Rückweg zum Partner wird mitgegeben.
function Fall({ row, from }) {
  const inhalt = (
    <>
      <span className="adm-sp-fall-nr">{row.shipmentId != null ? `Sendung #${row.shipmentId}` : "Ohne Sendung"}</span>
      <span className="adm-sp-fall-text">
        {row.detail && <span>{row.detail}</span>}
        {row.adjustment && <span className="adm-sp-fall-korrektur">{row.adjustment}</span>}
        <span className="adm-sp-sub">{row.meta}</span>
      </span>
    </>
  );
  return (
    <li>
      {row.shipmentId != null
        ? <Link className="adm-sp-fall" to={`/admin/shipments/${encodeURIComponent(row.shipmentId)}`} state={from}>{inhalt}<Icon n="chevronRight" s={16} /></Link>
        : <div className="adm-sp-fall">{inhalt}</div>}
    </li>
  );
}

/* ── „Zu klären“ eines Vertriebspartners (Admin) ─────────────────────────────
   Provisionsfälle, die ein Mensch entscheiden muss, nach Grund geordnet, dazu der Hinweis auf offene Beträge nach dem
   Ende der Partnerschaft. Ausschließlich lesend: Rücknahme und Korrekturbuchung stehen im Bereich „Provisionen“.
   Bei offenen Fällen klappt der Bereich von selbst auf; er lädt seitenweise und nennt einen Teilbestand als solchen.
   Kennt der Server die Liste noch nicht (404), erscheint der Bereich nicht. `onState` meldet den Stand an den
   Überblick, `refreshKey` lädt neu. */
export function SalesPartnerReviewCard({ partnerId, refreshKey = 0, onState }) {
  const from = returnState(useLocation());
  const [state, setState] = useState(START);
  const [mehr, setMehr] = useState({ loading: false, error: false });
  const lauf = useRef(0);

  const load = useCallback(async () => {
    const meinLauf = ++lauf.current;
    setState((s) => ({ ...s, loading: true, error: "" }));
    setMehr({ loading: false, error: false });
    try {
      const r = await getAdminSalesPartnerReview(partnerId, { limit: REVIEW_PAGE_SIZE });
      if (meinLauf !== lauf.current) return;
      if (r.status === 401 || r.status === 403) return;
      if (r.status === 404) { setState({ loading: false, error: "", data: null, absent: true }); return; }
      if (!r.ok) throw new Error("review_unavailable");
      const data = normalizeReview(await r.json());
      if (meinLauf === lauf.current) setState({ loading: false, error: "", data, absent: false });
    } catch {
      if (meinLauf === lauf.current) setState({ loading: false, error: REVIEW_TEXTS.loadFailed, data: null, absent: false });
    }
  }, [partnerId]);

  useEffect(() => { load(); return () => { lauf.current += 1; }; }, [load, refreshKey]);
  useEffect(() => { onState?.(state); }, [state, onState]);

  const weitere = async () => {
    const meinLauf = lauf.current;
    setMehr({ loading: true, error: false });
    try {
      const r = await getAdminSalesPartnerReview(partnerId, { limit: REVIEW_PAGE_SIZE, offset: state.data.items.length });
      if (!r.ok) throw new Error("review_unavailable");
      const seite = normalizeReview(await r.json());
      if (meinLauf !== lauf.current) return;
      setState((s) => (s.data ? { ...s, data: appendReview(s.data, seite) } : s));
      setMehr({ loading: false, error: false });
    } catch {
      if (meinLauf === lauf.current) setMehr({ loading: false, error: true });
    }
  };

  if (state.absent) return null;
  const data = state.data;
  const ende = data ? contractEndView(data.contractEnd) : null;
  const teil = reviewPartial(data);

  return (
    <AdminDisclosureCard id="adm-sp-review-card" title={REVIEW_TEXTS.title} summary={sectionSummary(state, reviewSummary)} attention={reviewAttention(data)}>
      {state.loading && !data ? (
        <div className="loading-center" role="status"><span className="spinner spinner-dark" /> Wird geladen…</div>
      ) : !data ? (
        <>
          <div className="alert alert-error" role="alert">{state.error || REVIEW_TEXTS.loadFailed}</div>
          <button type="button" className="btn btn-outline btn-sm" id="adm-sp-review-retry" onClick={load}>Erneut versuchen</button>
        </>
      ) : (
        <div className="adm-sp-stack">
          {ende && (
            <div className="adm-note adm-note--warning adm-sp-ende" id="adm-sp-review-contract-end">
              <strong>{ende.title}</strong>
              <span>{ende.text}</span>
              <dl>
                {ende.rows.map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}
              </dl>
            </div>
          )}
          {data.items.length === 0 ? (
            <p className="adm-support-hint" id="adm-sp-review-empty">{REVIEW_TEXTS.empty}</p>
          ) : (
            <>
              <p className="adm-support-hint">{REVIEW_TEXTS.intro}</p>
              {reviewGroups(data.items).map((g) => (
                <section className="adm-sp-faelle" key={g.key} data-grund={g.key} aria-labelledby={`adm-sp-fall-${g.key}`}>
                  <h3 id={`adm-sp-fall-${g.key}`}>{g.title}</h3>
                  <p>{g.text}</p>
                  <ul>{g.rows.map((row) => <Fall key={row.key} row={row} from={from} />)}</ul>
                </section>
              ))}
              {mehr.error && <div className="alert alert-error" role="alert">{REVIEW_TEXTS.moreFailed}</div>}
              {teil && (
                <div className="adm-sp-actions">
                  <span className="adm-support-hint" role="status">{teil}</span>
                  <button type="button" className="btn btn-outline btn-sm" id="adm-sp-review-more" onClick={weitere} disabled={mehr.loading}>
                    {REVIEW_TEXTS.more}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </AdminDisclosureCard>
  );
}

export default SalesPartnerReviewCard;
