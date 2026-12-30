import React, { useCallback, useEffect, useRef, useState } from "react";
import { ConfirmDialog } from "./ConfirmDialog";
import { DateField } from "./DateField";
import { AdminDisclosureCard, AdminSubDisclosure } from "./AdminDisclosureCard";
import { LevelRulesEditor } from "./SalesPartnerLevelRules";
import { KonditionenLevel, KonditionenVergleich } from "../common/KonditionenVergleich";
import {
  createAdminConditionOffer,
  getAdminConditionOffers,
  previewAdminConditionOffer,
  withdrawAdminConditionOffer,
} from "../../api/adminApi";
import {
  CAP_TEXTS,
  MAX_OFFER_NOTE_LENGTH,
  adminActionErrorText,
  buildConditionOfferBody,
  buildConditionOfferDraft,
  formatTimestamp,
} from "../../utils/adminSalesPartnerView.mjs";
import { allVersionsLabel, sectionSummary } from "../../utils/adminPartnerDetailView.mjs";
import {
  CONDITION_OFFER_TEXTS as T,
  OFFER_CARD_ID,
  blockedText,
  commissionRuleOption,
  conditionFormFrom,
  conditionOfferSummary,
  levelErrorKeys,
  offerAttention,
  serverFieldError,
  startHint,
  unilateralText,
} from "../../utils/adminConditionOffer.mjs";
import {
  CONDITION_TEXTS,
  changedLabels,
  effectSentence,
  normalizeAdminConditions,
  normalizePreview,
  offerStatusMeta,
  offerTitle,
  termsRows,
} from "../../utils/partnerConditionsView.mjs";
import { formatCount } from "../../utils/salesPartnerView.mjs";

const SAETZE = [
  ["basePercent", "Grundprovision in % (Pflicht)", "adm-sp-offer-base"],
  ["level1Percent", "Teamprovision Ebene 1 in % (Pflicht)", "adm-sp-offer-l1"],
  ["level2Percent", "Teamprovision Ebene 2 in % (Pflicht)", "adm-sp-offer-l2"],
];

const koerper = async (r) => { try { return await r.json(); } catch { return null; } };

function Marke({ offer }) {
  const [cls, label] = offerStatusMeta(offer);
  return <span className={`badge ${cls}`}>{label}</span>;
}

// Wen die Änderung betrifft: der heutige Stand, die Fassung gilt nur für künftige Buchungen.
function Betroffene({ affected }) {
  return (
    <dl className="adm-kv" id="adm-sp-offer-affected">
      <div className="adm-kv-item"><dt>Zugeordnete Kunden</dt><dd>{formatCount(affected.customers)}</dd></div>
      <div className="adm-kv-item"><dt>Partner auf Ebene 1</dt><dd>{formatCount(affected.teamLevel1)}</dd></div>
      <div className="adm-kv-item"><dt>Partner auf Ebene 2</dt><dd>{formatCount(affected.teamLevel2)}</dd></div>
    </dl>
  );
}

function Verlaufseintrag({ offer }) {
  return (
    <li>
      <details className="adm-sp-history-item" data-fassung={offer.version}>
        <summary>{offerTitle(offer)} · {offerStatusMeta(offer)[1]}</summary>
        <div className="adm-sp-stack">
          <dl className="adm-kv">
            <div className="adm-kv-item"><dt>Geändert</dt><dd>{changedLabels(offer)}</dd></div>
            <div className="adm-kv-item"><dt>Für ConfidaraExpress bestätigt</dt><dd>{formatTimestamp(offer.offeredAt, { withTime: true })}{offer.offeredBy ? `, ${offer.offeredBy}` : ""}</dd></div>
            <div className="adm-kv-item"><dt>Abgeschlossen</dt><dd>{formatTimestamp(offer.closedAt, { withTime: true })}{offer.closeReason === "partner_deactivated" ? ", Partner deaktiviert" : ""}</dd></div>
            <div className="adm-kv-item"><dt>Interne Notiz</dt><dd>{offer.reason || "—"}</dd></div>
          </dl>
          <KonditionenVergleich from={offer.previousTerms} to={offer.proposedTerms} fromLabel={CONDITION_TEXTS.before}
            toLabel={offer.status === "accepted" ? CONDITION_TEXTS.agreed : undefined}
            caption={`Vergleich der Fassung ${offer.version}`} />
          <KonditionenLevel terms={offer.proposedTerms} />
        </div>
      </details>
    </li>
  );
}

/* ── Admin · Konditionsangebot eines Vertriebspartners ───────────────────────
   Der einzige Weg, die Konditionen eines freigegebenen Partners zu ändern: Eingaben → Vorschau des Servers (heute,
   vorgeschlagen, Unterschied, Betroffene, Beginn) → ausdrückliche Bestätigung für ConfidaraExpress. Gesendet wird genau
   die bestätigte Fassung (Version und Prüfsumme); hat sich der Stand inzwischen geändert, entsteht kein Angebot. Bis zur
   Entscheidung des Partners lässt es sich zurückziehen oder durch eine neue Fassung ersetzen. Reißt die Verbindung ab,
   entscheidet der neu geladene Stand, ob das Angebot steht. Kennt der Server den Weg nicht, erscheint die Karte nicht.
   `onState` meldet den Stand an die Seite (Überblick und die Karten Sätze, Level-Regeln, Obergrenze). */
export function SalesPartnerConditionOfferCard({ partnerId, startDefaults = null, refreshKey = 0, onState }) {
  const [state, setState] = useState({ loading: true, error: "", data: null, absent: false });
  const [offen, setOffen] = useState(false);
  const [form, setForm] = useState(() => conditionFormFrom(null));
  const [levelOffen, setLevelOffen] = useState(false);
  const [errors, setErrors] = useState({});
  const [vorschau, setVorschau] = useState(null);      // { draft, preview, replacesOfferId }
  const [dialog, setDialog] = useState(null);          // "create" | "withdraw"
  const [bestaetigt, setBestaetigt] = useState(false);
  const [bestaetigungFehlt, setBestaetigungFehlt] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const inFlight = useRef(false);
  const lauf = useRef(0);

  const load = useCallback(async () => {
    const meinLauf = ++lauf.current;
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const r = await getAdminConditionOffers(partnerId);
      if (meinLauf !== lauf.current || r.status === 401 || r.status === 403) return null;
      if (!r.ok && r.status !== 404) throw new Error("conditions_unavailable");
      const data = r.ok ? normalizeAdminConditions(await koerper(r)) : null;
      if (meinLauf !== lauf.current) return null;
      setState({ loading: false, error: "", data, absent: data === null });
      return data;
    } catch {
      if (meinLauf === lauf.current) setState({ loading: false, error: T.loadFailed, data: null, absent: false });
      return null;
    }
  }, [partnerId]);

  useEffect(() => { load(); return () => { lauf.current += 1; }; }, [load, refreshKey]);
  useEffect(() => { onState?.(state); }, [state, onState]);

  if (state.absent) return null;
  const data = state.data;
  const angebot = data?.openOffer || null;
  const gesperrt = blockedText(data?.blockedCode);
  const regelwahl = commissionRuleOption(data, form.effectiveFrom);

  const setFeld = (k, v) => { setForm((f) => ({ ...f, [k]: v })); setErrors((e) => ({ ...e, [k]: undefined })); };
  const formular = (auf) => {
    if (auf) { setForm(conditionFormFrom(data, startDefaults)); setErrors({}); setVorschau(null); setMessage(null); setLevelOffen(false); }
    setOffen(auf);
  };
  const zeigeFehler = (e) => { setErrors(e); if (levelErrorKeys(e).length > 0) setLevelOffen(true); };

  // Eine Aktion nach der anderen; 401/403 behandelt der zentrale Client.
  const einmal = async (fn) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try { await fn(); } finally { inFlight.current = false; setBusy(false); }
  };

  const pruefen = (e) => {
    e.preventDefault();
    setMessage(null);
    const gebaut = buildConditionOfferDraft(regelwahl ? form : { ...form, commissionRuleVersion: "" }, { earliest: data?.earliestStart.any });
    if (!gebaut.ok) { zeigeFehler(gebaut.errors); return; }
    setErrors({});
    einmal(async () => {
      try {
        const r = await previewAdminConditionOffer(partnerId, gebaut.body);
        if (r.status === 401 || r.status === 403) return;
        const antwort = await koerper(r);
        const preview = r.ok ? normalizePreview(antwort) : null;
        if (preview) { setVorschau({ draft: gebaut.body, preview, replacesOfferId: angebot?.id ?? null }); return; }
        const text = r.ok ? T.previewFailed : adminActionErrorText(r.status, antwort, T.previewFailed);
        const amFeld = serverFieldError(antwort, text);
        if (amFeld) zeigeFehler(amFeld); else setMessage({ type: "error", text });
      } catch { setMessage({ type: "error", text: T.previewFailed }); }
    });
  };

  const oeffneDialog = (art) => { setBestaetigt(false); setBestaetigungFehlt(false); setMessage(null); setDialog(art); };
  const erstellt = () => { setOffen(false); setVorschau(null); setMessage({ type: "success", text: T.created }); };

  const erstellen = () => {
    const body = buildConditionOfferBody({ ...vorschau, confirmed: bestaetigt });
    if (!body) { setBestaetigungFehlt(true); return; }
    einmal(async () => {
      try {
        const r = await createAdminConditionOffer(partnerId, body);
        if (r.status === 401 || r.status === 403) return;
        const fehltext = r.ok ? null : adminActionErrorText(r.status, await koerper(r), T.notCreated);
        // Erst der neue Stand, dann die Rückmeldung: sie widerspricht nie dem, was darunter steht.
        await load();
        if (r.ok) erstellt();
        else { setVorschau(null); setMessage({ type: "error", text: fehltext }); }
      } catch {
        // Antwort verloren: steht genau diese Fassung, ist das Angebot erstellt.
        const stand = await load();
        if (stand?.openOffer?.termsSha256 === body.termsSha256) erstellt();
        else setMessage({ type: "error", text: T.notCreated });
      } finally { setDialog(null); }
    });
  };

  const zurueckziehen = () => einmal(async () => {
    try {
      const r = await withdrawAdminConditionOffer(partnerId, angebot.id, angebot.version);
      if (r.status === 401 || r.status === 403) return;
      const meldung = r.ok ? { type: "success", text: T.withdrawn } : { type: "error", text: adminActionErrorText(r.status, await koerper(r), T.notWithdrawn) };
      await load();
      setMessage(meldung);
    } catch {
      const stand = await load();
      const jetzt = stand?.history.find((o) => o.id === angebot.id)?.status;
      setMessage(jetzt === "withdrawn" ? { type: "success", text: T.withdrawn } : { type: "error", text: T.notWithdrawn });
    } finally { setDialog(null); }
  });

  const fehler = (k) => (errors[k] ? <span className="field-error" id={`adm-sp-offer-${k}-error`}>{errors[k]}</span> : null);
  const feldFehler = (k) => ({ "aria-invalid": errors[k] ? "true" : undefined, "aria-describedby": errors[k] ? `adm-sp-offer-${k}-error` : undefined });

  let inhalt;
  if (state.loading && !data) {
    inhalt = <div className="loading-center" role="status"><span className="spinner spinner-dark" /> Wird geladen…</div>;
  } else if (!data) {
    inhalt = (
      <>
        <div className="alert alert-error" role="alert">{state.error || T.loadFailed}</div>
        <button type="button" className="btn btn-outline btn-sm" onClick={load}>Erneut versuchen</button>
      </>
    );
  } else {
    inhalt = (
      <div className="adm-sp-stack">
        {data.unilateralUpcoming.length > 0 && (
          <div className="adm-note adm-note--warning adm-sp-note" id="adm-sp-offer-unilateral">
            <div>
              <p>{T.unilateral}</p>
              <ul className="kon-liste">{data.unilateralUpcoming.map((u, i) => <li key={`${u.kind}-${i}`}>{unilateralText(u)}</li>)}</ul>
            </div>
          </div>
        )}

        {angebot && (
          <div className="kon-block" id="adm-sp-offer-open">
            <div className="kon-kopf">
              <h3 className="kon-titel">{offerTitle(angebot)}</h3>
              <Marke offer={angebot} />
            </div>
            <p className="kon-text">{angebot.startPassed ? T.startPassed : effectSentence(angebot.effectiveFrom)}</p>
            <KonditionenVergleich id="adm-sp-offer-open-diff" from={data.current || angebot.previousTerms} atStart={angebot.previousTerms}
              to={angebot.proposedTerms} effectiveFrom={angebot.effectiveFrom} caption="Heutige und angebotene Konditionen" />
            <KonditionenLevel terms={angebot.proposedTerms} />
            <p className="kon-text">
              Bestätigt für ConfidaraExpress am {formatTimestamp(angebot.offeredAt, { withTime: true })}{angebot.offeredBy ? ` durch ${angebot.offeredBy}` : ""}.
              {angebot.reason ? ` Interne Notiz: ${angebot.reason}` : ""}
            </p>
            <div className="kon-aktionen">
              <button type="button" className="btn btn-outline btn-sm" id="adm-sp-offer-withdraw" onClick={() => oeffneDialog("withdraw")}>{T.withdraw}</button>
            </div>
          </div>
        )}

        {data.upcoming.map((o) => (
          <div className="kon-block" key={o.id} data-vereinbart={o.version}>
            <div className="kon-kopf"><h3 className="kon-titel">{offerTitle(o)}</h3><Marke offer={o} /></div>
            <p className="kon-text">{effectSentence(o.effectiveFrom)}</p>
            <KonditionenVergleich from={o.previousTerms} to={o.proposedTerms} fromLabel={CONDITION_TEXTS.before} toLabel={CONDITION_TEXTS.agreed} caption={`Vereinbarte Fassung ${o.version}`} />
          </div>
        ))}

        {gesperrt ? <p className="kon-text" id="adm-sp-offer-blocked">{gesperrt}</p> : (
          <p className="kon-text" id="adm-sp-offer-intro">{T.intro} {T.noMail}</p>
        )}

        <div className="adm-sp-folds">
          {!gesperrt && (
            <AdminSubDisclosure id="adm-sp-offer-new" title={angebot ? T.replace : T.create} open={offen} onOpenChange={formular}>
              {vorschau ? (
                <div className="adm-sp-stack" id="adm-sp-offer-preview">
                  <h3 className="kon-titel">Vorschau: {offerTitle(vorschau.preview)}</h3>
                  <p className="kon-text">{effectSentence(vorschau.preview.effectiveFrom)}</p>
                  <KonditionenVergleich id="adm-sp-offer-preview-diff" from={vorschau.preview.currentTerms || vorschau.preview.previousTerms}
                    atStart={vorschau.preview.previousTerms} to={vorschau.preview.proposedTerms} effectiveFrom={vorschau.preview.effectiveFrom}
                    caption="Heutige und vorgeschlagene Konditionen" />
                  <KonditionenLevel terms={vorschau.preview.proposedTerms} />
                  <p className="kon-text">{T.affected}</p>
                  <Betroffene affected={vorschau.preview.affected} />
                  <div className="kon-aktionen">
                    <button type="button" className="btn btn-primary btn-sm" id="adm-sp-offer-submit" onClick={() => oeffneDialog("create")}>{T.submit}</button>
                    <button type="button" className="btn btn-outline btn-sm" id="adm-sp-offer-edit" onClick={() => setVorschau(null)}>{T.edit}</button>
                  </div>
                </div>
              ) : (
                <form className="adm-sp-stack" onSubmit={pruefen} noValidate>
                  <div className="adm-sp-form">
                    <div className="adm-sp-datefield">
                      <DateField id="adm-sp-offer-from" label="Gültig ab (Pflicht)" value={form.effectiveFrom} min={data.earliestStart.any || undefined}
                        invalid={!!errors.effectiveFrom} required onChange={(v) => setFeld("effectiveFrom", v)} />
                      <span className="adm-edit-hint">{startHint(data.earliestStart)}</span>
                      {fehler("effectiveFrom")}
                    </div>
                    {SAETZE.map(([k, label, id]) => (
                      <div className="adm-edit-field" key={k}>
                        <label className="adm-edit-label" htmlFor={id}>{label}</label>
                        <input id={id} className="field-input" type="text" inputMode="decimal" autoComplete="off" aria-required="true"
                          value={form[k]} onChange={(e) => setFeld(k, e.target.value)} {...feldFehler(k)} />
                        {fehler(k)}
                      </div>
                    ))}
                    <div className="adm-edit-field">
                      <label className="adm-edit-label" htmlFor="adm-sp-offer-own">{CAP_TEXTS.ownLabel}</label>
                      <input id="adm-sp-offer-own" className="field-input" type="text" inputMode="decimal" autoComplete="off"
                        value={form.maxOwnRatePercent} onChange={(e) => setFeld("maxOwnRatePercent", e.target.value)} {...feldFehler("maxOwnRatePercent")} />
                      <span className="adm-edit-hint">{CAP_TEXTS.ownEffect}</span>
                      {fehler("maxOwnRatePercent")}
                    </div>
                    {regelwahl && (
                      <div className="adm-edit-field">
                        <label className="adm-edit-label" htmlFor="adm-sp-offer-rule">Berechnung der Teamprovision</label>
                        <select id="adm-sp-offer-rule" className="field-input" value={form.commissionRuleVersion}
                          onChange={(e) => setFeld("commissionRuleVersion", e.target.value)} {...feldFehler("commissionRuleVersion")}>
                          <option value="">Wie bisher vereinbart</option>
                          <option value={regelwahl.value}>{regelwahl.label}</option>
                        </select>
                        {fehler("commissionRuleVersion")}
                      </div>
                    )}
                    <div className="adm-edit-field adm-sp-form-wide">
                      <label className="adm-edit-label" htmlFor="adm-sp-offer-reason">Interne Notiz (optional)</label>
                      <input id="adm-sp-offer-reason" className="field-input" type="text" maxLength={MAX_OFFER_NOTE_LENGTH}
                        value={form.reason} onChange={(e) => setFeld("reason", e.target.value)} {...feldFehler("reason")} />
                      <span className="adm-edit-hint">Der Partner sieht diese Notiz nicht.</span>
                      {fehler("reason")}
                    </div>
                  </div>
                  <AdminSubDisclosure id="adm-sp-offer-levels" title={T.levelsTitle} open={levelOffen} onOpenChange={setLevelOffen}>
                    {fehler("levelRules")}
                    <LevelRulesEditor value={form.levels} onChange={(levels) => { setFeld("levels", levels); }} errors={errors} idPrefix="adm-sp-offer" />
                  </AdminSubDisclosure>
                  {data.current?.maxTotalRatePercent && <p className="adm-edit-hint" id="adm-sp-offer-total-note">{T.totalCap}</p>}
                  <div className="kon-aktionen">
                    <button type="submit" className="btn btn-primary btn-sm" id="adm-sp-offer-preview-btn" disabled={busy} aria-busy={busy ? "true" : undefined}>{T.preview}</button>
                  </div>
                </form>
              )}
            </AdminSubDisclosure>
          )}
          {data.current && (
            <AdminSubDisclosure id="adm-sp-offer-current" title={T.currentTitle}>
              <dl className="adm-kv">
                {termsRows(data.current).map((z) => <div className="adm-kv-item" key={z.key}><dt>{z.k}</dt><dd>{z.v}</dd></div>)}
              </dl>
              <KonditionenLevel terms={data.current} title="Kunden- und Paket-Level" />
            </AdminSubDisclosure>
          )}
          {data.history.length > 0 && (
            <AdminSubDisclosure id="adm-sp-offer-history" title={allVersionsLabel(data.history.length)}>
              <ul className="adm-sp-history">{data.history.map((o) => <Verlaufseintrag key={o.id} offer={o} />)}</ul>
            </AdminSubDisclosure>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      <AdminDisclosureCard id={OFFER_CARD_ID} title={T.title} summary={sectionSummary(state, conditionOfferSummary)} attention={offerAttention(data)}>
        {message && (
          <div className={`alert ${message.type === "success" ? "alert-success" : "alert-error"}`} id="adm-sp-offer-message"
            role={message.type === "success" ? "status" : "alert"}>
            {message.text}
          </div>
        )}
        {inhalt}
      </AdminDisclosureCard>

      {dialog === "create" && vorschau && (
        <ConfirmDialog
          title="Angebot verbindlich erstellen"
          text={effectSentence(vorschau.preview.effectiveFrom)}
          subline={`Fassung ${vorschau.preview.version}: ${changedLabels({ previousTerms: vorschau.preview.previousTerms, proposedTerms: vorschau.preview.proposedTerms })}`}
          note={`${vorschau.replacesOfferId !== null ? "Ersetzt das bisher offene Angebot. " : ""}Bis der Partner entscheidet, können Sie das Angebot zurückziehen. Nach seiner Annahme ist es für beide Seiten verbindlich.`}
          confirmLabel={T.submit}
          busy={busy}
          confirmId="adm-sp-offer-confirm"
          onCancel={() => { if (!busy) setDialog(null); }}
          onConfirm={erstellen}
        >
          <label className="adm-sp-choice">
            <input type="checkbox" id="adm-sp-offer-ack" checked={bestaetigt} disabled={busy}
              aria-invalid={bestaetigungFehlt ? "true" : undefined} aria-describedby={bestaetigungFehlt ? "adm-sp-offer-ack-error" : undefined}
              onChange={(e) => { setBestaetigt(e.target.checked); setBestaetigungFehlt(false); }} />
            {T.confirmBox}
          </label>
          {bestaetigungFehlt && <span className="field-error" id="adm-sp-offer-ack-error" role="alert">{T.confirmRequired}</span>}
        </ConfirmDialog>
      )}
      {dialog === "withdraw" && angebot && (
        <ConfirmDialog
          title="Angebot zurückziehen"
          text={`${offerTitle(angebot)} lässt sich danach nicht mehr annehmen. Die bisherigen Konditionen gelten weiter.`}
          note="Das Angebot bleibt im Verlauf sichtbar. Die Aktion wird protokolliert."
          confirmLabel="Zurückziehen"
          busy={busy}
          confirmId="adm-sp-offer-withdraw-confirm"
          onCancel={() => { if (!busy) setDialog(null); }}
          onConfirm={zurueckziehen}
        />
      )}
    </>
  );
}

/** Verweis in den Karten Sätze, Level-Regeln und Obergrenze, solange eine Änderung die Zustimmung des Partners braucht. */
export function ConditionOfferPointer({ id, onOpen }) {
  return (
    <div className="adm-note adm-note--info adm-sp-note adm-sp-next" id={id}>
      <p className="adm-sp-next-text">{T.pointer}</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={() => onOpen(OFFER_CARD_ID)}>{T.pointerAction}</button>
    </div>
  );
}

export default SalesPartnerConditionOfferCard;
