import React, { useCallback, useEffect, useRef, useState } from "react";
import { getAdminUserOwnPickups, saveAdminUserOwnPickup, setAdminUserOwnPickupLock } from "../../api/adminApi";
import { dtDE } from "../../utils/formatters";
import { AdminDisclosureCard } from "./AdminDisclosureCard";
import { AdminInfoTip } from "./AdminInfoTip";
import { ConfirmDialog } from "./ConfirmDialog";
import {
  ADMIN_OWN_PICKUP_TEXT as T, EMPTY_OWN_PICKUP, PICKUP_STATUS, PICKUP_TYPES, WEEKDAYS, heldTexts, lockTexts, ownPickupPayload, pickupSummary, productReleaseText, readAdminOwnPickups,
  releaseText, saveErrorOf, weekdaysText,
} from "../../utils/adminOwnPickupView.mjs";

/* ── Eigene UPS-Tagesabholung (Admin-Kundendetail, 2026-12-27) ────────────────
   Der Kunde bestätigt seine Tagesabholung selbst; hier stehen Sperre und Ausnahme (2026-12-28). Lädt eigenständig — ein Fehler hier blockiert die Seite nie; ein Server ohne diesen
   Weg (404) zeigt nichts. Hinterlegen schaltet den Weg nicht frei: Der Freigabestand steht darüber, vom Server. */
export function OwnPickupSection({ userId }) {
  const [stand, setStand] = useState({ status: "loading", data: null });
  const [offen, setOffen] = useState(null);          // null | "neu" | id
  const [meldung, setMeldung] = useState(null);
  const [sperrt, setSperrt] = useState(false);
  const [sperreFragen, setSperreFragen] = useState(false);
  const [sperrFehler, setSperrFehler] = useState("");
  const lebt = useRef(true);
  useEffect(() => { lebt.current = true; return () => { lebt.current = false; }; }, []);

  const laden = useCallback(async () => {
    setStand({ status: "loading", data: null });
    try {
      const r = await getAdminUserOwnPickups(userId);
      const data = r.ok ? readAdminOwnPickups(await r.json()) : null;
      if (lebt.current) setStand({ status: r.status === 404 ? "missing" : data ? "ready" : "error", data });
    } catch { if (lebt.current) setStand({ status: "error", data: null }); }
  }, [userId]);
  useEffect(() => { laden(); }, [laden]);

  const speichern = async (id, form) => {
    setMeldung(null);
    try {
      const r = await saveAdminUserOwnPickup(userId, id, ownPickupPayload(form));
      let d = null; try { d = await r.json(); } catch { d = null; }
      const data = r.ok ? readAdminOwnPickups(d) : null;
      if (!lebt.current) return "";
      if (!data) return saveErrorOf(r.status, d);
      setStand({ status: "ready", data }); setOffen(null); setMeldung(T.saved);
      return "";
    } catch { return T.saveError; }
  };

  const setzeSperre = async (locked) => {
    setSperrt(true); setSperrFehler(""); setMeldung(null);
    let data = null;
    try {
      const r = await setAdminUserOwnPickupLock(userId, locked);
      data = r.ok ? readAdminOwnPickups(await r.json()) : null;
    } catch { data = null; }
    if (!lebt.current) return;
    if (data) { setStand({ status: "ready", data }); setMeldung(locked ? T.lockSaved : T.unlockSaved); } else setSperrFehler(T.lockError);
    setSperrt(false); setSperreFragen(false);
  };

  if (stand.status === "missing") return null;
  const selbst = stand.data ? stand.data.selfService : null;
  const sperre = lockTexts(stand.data ? stand.data.pickups : []);
  const angehalten = stand.data ? heldTexts(stand.data.release) : [];
  const tarife = stand.data ? stand.data.release.products : [];
  const aktiv = stand.data ? stand.data.pickups.filter((p) => p.status !== "revoked") : [];
  return (
    <AdminDisclosureCard id="adm-own-pickup" title={T.title}
      summary={stand.status === "ready" ? [selbst && selbst.locked ? "gesperrt" : null, aktiv.length === 0 ? "keine hinterlegt" : `${aktiv.length} hinterlegt`].filter(Boolean).join(", ") : null}>
      {stand.status === "loading" && <p className="adm-support-hint" role="status"><span className="spinner spinner-dark" /> Wird geladen …</p>}
      {stand.status === "error" && (
        <div className="adm-note adm-note--error" role="alert"><span>{T.loadError}</span>{" "}
          <button type="button" className="btn btn-outline btn-sm" onClick={laden}>Erneut laden</button></div>
      )}
      {stand.data && (
        <>
          <p className="adm-support-hint">{T.help} <AdminInfoTip label="Unterschied zu Smart Pickup">{T.smartHint}</AdminInfoTip></p>
          <p className="adm-note mt-8" id="adm-own-pickup-release"><span>{releaseText(stand.data.release)}</span></p>
          {tarife.length > 0 && <ul className="adm-support-hint mt-8" id="adm-own-pickup-tarife">{tarife.map((p) => <li key={p.product}>{productReleaseText(p)}</li>)}</ul>}
          {angehalten.length > 0 && <div className="adm-note adm-note--error mt-8" id="adm-own-pickup-angehalten">{angehalten.map((t) => <p key={t}>{t}</p>)}</div>}
          {selbst && (
            <div className="adm-sp-history-item mt-8" id="adm-own-pickup-sperre">
              {selbst.locked && <p><strong>{T.locked}</strong>{selbst.lockedAt ? ` seit ${dtDE(selbst.lockedAt)}` : ""}</p>}
              <p className="adm-support-hint">{selbst.locked ? sperre.hint : T.lockFreeHint}</p>
              <button type="button" className="btn btn-outline btn-sm" id="adm-own-pickup-sperren" disabled={sperrt}
                onClick={() => { setSperrFehler(""); if (selbst.locked) setzeSperre(false); else setSperreFragen(true); }}>
                {selbst.locked ? T.unlock : T.lock}
              </button>
              {sperrFehler && <div className="adm-note adm-note--error mt-8" role="alert"><span>{sperrFehler}</span></div>}
            </div>
          )}
          <p className="adm-support-hint mt-8">{T.entryHint}</p>
          {meldung && <p className="profile-saved mt-8" role="status">{meldung}</p>}
          {stand.data.pickups.length === 0 && <p className="adm-addr-note mt-8">{T.empty}</p>}
          {stand.data.pickups.map((p) => (offen === p.id ? (
            <Formular key={p.id} start={p.form} onSave={(f) => speichern(p.id, f)} onCancel={() => setOffen(null)} vorhanden />
          ) : (
            <div className="adm-sp-history-item mt-8" key={p.id}>
              <p><strong>{pickupSummary(p)}</strong> <span className={`badge ${p.status === "active" ? "badge-green" : "badge-gray"}`}>{PICKUP_STATUS[p.status]}</span></p>
              <p className="adm-support-hint">{PICKUP_TYPES.find(([k]) => k === p.form.pickupType)[1]}, {weekdaysText(p.form.weekdays)}, Übergabe bis {p.form.latestHandover} Uhr{p.accountMatches ? "" : ". Gilt für ein anderes Anbieterkonto und wird deshalb nicht angeboten"}</p>
              {p.status !== "revoked" && <button type="button" className="btn btn-outline btn-sm" disabled={offen !== null} onClick={() => { setMeldung(null); setOffen(p.id); }}>Bearbeiten</button>}
            </div>
          )))}
          {offen === "neu"
            ? <Formular start={EMPTY_OWN_PICKUP} onSave={(f) => speichern(null, f)} onCancel={() => setOffen(null)} />
            : <button type="button" className="btn btn-outline btn-sm mt-8" id="adm-own-pickup-neu" disabled={offen !== null || !stand.data.release.accountKnown} onClick={() => { setMeldung(null); setOffen("neu"); }}>{T.add}</button>}
          {sperreFragen && (
            <ConfirmDialog title={T.lock} text={sperre.confirm} confirmLabel={T.lock} busy={sperrt}
              onCancel={() => setSperreFragen(false)} onConfirm={() => setzeSperre(true)} />
          )}
        </>
      )}
    </AdminDisclosureCard>
  );
}

function Formular({ start, onSave, onCancel, vorhanden = false }) {
  const [f, setF] = useState(start);
  const [busy, setBusy] = useState(false);
  const [fehler, setFehler] = useState("");
  const [beenden, setBeenden] = useState(false);
  const setze = (k) => (e) => { const w = e.target.value; setFehler(""); setF((a) => ({ ...a, [k]: w })); };
  const feld = (k, label, extra = {}) => (
    <div className="field">
      <label className="field-label" htmlFor={`adm-op-${k}`}>{label}</label>
      <input className="field-input" id={`adm-op-${k}`} value={f[k]} onChange={setze(k)} autoComplete="off" {...extra} />
    </div>
  );
  const senden = async () => {
    if (busy) return;
    setBusy(true); setFehler("");
    const text = await onSave(f);
    if (text) { setFehler(text); setBusy(false); }
  };
  const absenden = (e) => { e.preventDefault(); if (f.status === "revoked") setBeenden(true); else senden(); };
  return (
    <form className="adm-sp-history-item mt-8" onSubmit={absenden} noValidate aria-label={vorhanden ? "Abholung bearbeiten" : T.add}>
      <div className="vpl-werte">
        <div className="field">
          <label className="field-label" htmlFor="adm-op-pickupType">Art der Abholung</label>
          <select className="field-input" id="adm-op-pickupType" value={f.pickupType} onChange={setze("pickupType")}>
            {PICKUP_TYPES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}
          </select>
        </div>
        {vorhanden && (
          <div className="field">
            <label className="field-label" htmlFor="adm-op-status">Status</label>
            <select className="field-input" id="adm-op-status" value={f.status} onChange={setze("status")}>
              {Object.entries(PICKUP_STATUS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
            </select>
          </div>
        )}
        {feld("company", "Firma (optional)")}
        {feld("streetAndNumber", "Straße und Hausnummer")}
        {feld("postalCode", "Postleitzahl", { inputMode: "numeric", maxLength: 5 })}
        {feld("city", "Ort")}
        {feld("latestHandover", "Übergabe spätestens", { type: "time" })}
        {feld("validFrom", "Gilt ab", { type: "date" })}
        {feld("validUntil", "Gilt bis (optional)", { type: "date" })}
        {feld("excludedDates", "Ausfalltage (optional)", { placeholder: "24.12.2027, 31.12.2027" })}
      </div>
      <fieldset className="vpl-feldgruppe">
        <legend>Abholtage</legend>
        {WEEKDAYS.map(([n, t]) => (
          <label className="vpl-wahl" key={n} htmlFor={`adm-op-tag-${n}`}>
            <input type="checkbox" id={`adm-op-tag-${n}`} checked={f.weekdays.includes(n)}
              onChange={(e) => { const an = e.target.checked; setFehler(""); setF((a) => ({ ...a, weekdays: an ? [...a.weekdays, n] : a.weekdays.filter((x) => x !== n) })); }} />{t}
          </label>
        ))}
      </fieldset>
      <div className="field mt-8">
        <label className="field-label" htmlFor="adm-op-evidenceNote">Beleg</label>
        <input className="field-input" id="adm-op-evidenceNote" value={f.evidenceNote} onChange={setze("evidenceNote")} maxLength={300} aria-describedby="adm-op-beleg-hinweis" />
        <p className="field-hint" id="adm-op-beleg-hinweis">{T.evidenceHint}</p>
      </div>
      {fehler && <div className="adm-note adm-note--error mt-8" role="alert"><span>{fehler}</span></div>}
      <div className="vpl-aktionen">
        <button type="submit" className="btn btn-primary btn-sm" id="adm-op-speichern" disabled={busy}>{busy ? "Wird gespeichert …" : T.save}</button>
        <button type="button" className="btn btn-link btn-sm" onClick={onCancel} disabled={busy}>Abbrechen</button>
      </div>
      {beenden && (
        <ConfirmDialog title="Abholung beenden" text="Der Kunde kann diese Abholung danach nicht mehr wählen. Beenden lässt sich nicht rückgängig machen; eine neue Abholung kann hinterlegt werden."
          confirmLabel="Abholung beenden" busy={busy} onCancel={() => setBeenden(false)} onConfirm={() => { setBeenden(false); senden(); }} />
      )}
    </form>
  );
}
