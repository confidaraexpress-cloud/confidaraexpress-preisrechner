import React, { useEffect, useRef } from "react";
import { canSubmitBooking } from "../../utils/bookingGate";
import { PREISAENDERUNG_ANSEHEN, PREISAENDERUNG_NEU_BERECHNEN } from "../../utils/priceChangeView.mjs";
import { LAGERKONFLIKT_ZIEL_TEXT } from "../../utils/bookingErrors.mjs";
import { WARTEN_TEXT } from "../../utils/bookingQueue.mjs";
import { PickupLoadError } from "./PickupWindowModule";

// Buchungsaktion — Fehlermeldung, Konflikt-/Adressfehler-Zweige und der
// verbindliche Buchen-Button. REINE DARSTELLUNG; alle Zustände/Handler kommen
// aus dem Orchestrator (BookingPage). Der Button ist über canSubmitBooking
// deaktiviert — dieselbe Freigabe-Bedingung, die auch der Guard in doBook nutzt
// (AGB + Ausschlussgüter-Bestätigung + bestehende Gates).
export function BookingActionModule({
  error, conflict, addressError, recalcNotice, inventoryNotice, loading, agbAccepted, prohibitedGoodsAccepted, insuranceBlocksBooking, pickupBlocksBooking, voucherChecking,
  legalBlocksBooking, profileHint, billingModeHint, dropoffShopBlocksBooking,
  priceChangeNotice, onReviewPriceChange, priceChangeActionRef,
  // Paket F: Buchungsrahmen — Vorab-Hinweis (reine Anzeige) und der 409-Befund „ausgeschöpft".
  creditHint = null, creditNotice = "", onNavigateInvoices,
  // Kein Buchungsplatz frei: die Buchung wartet und wird selbst erneut gesendet (utils/bookingQueue.mjs).
  wartet = false, wartenEndet = false, onWartenBeenden,
  // Das gespeicherte Abholzeitfenster lädt noch bzw. ließ sich nicht laden: der gesperrte Knopf braucht einen Grund.
  pickupLoading = false, pickupLoadError = false, onReloadPickup,
  onBook, onNavigateShipments, onNavigateNew, onRecalculate, onNavigateProfile, onNavigateInventory, userEmail,
}) {
  // Während einer laufenden Gutscheinprüfung ist der anzuzeigende Endbetrag nicht bestimmt —
  // solange darf nicht bestellt werden. Die bestehende Gate-Funktion bleibt unverändert;
  // diese Bedingung kommt additiv dazu.
  // Legal-Buchungsschranke (Paket 4-B): solange der Kontext lädt oder nicht auslieferbar ist,
  // steht nicht fest, welche Fassungen gelten — dann darf nicht bestellt werden. Bei
  // ausgeschalteter Schranke ist der Wert false und dieser Ausdruck unverändert.
  const bookingAllowed = canSubmitBooking({ agbAccepted, prohibitedGoodsAccepted, loading, insuranceBlocksBooking, pickupBlocksBooking, dropoffShopBlocksBooking })
    && voucherChecking !== true
    && legalBlocksBooking !== true;
  // „Nicht weiter warten“ verschwindet mit der Wartefläche. Der Fokus geht danach auf die Meldung darüber — nie auf den
  // Bestellknopf: eine gehaltene oder doppelt gedrückte Eingabetaste würde sonst kostenpflichtig buchen.
  const meldung = useRef(null);
  const fokusZurueck = useRef(false);
  useEffect(() => {
    if (loading || !fokusZurueck.current) return;
    fokusZurueck.current = false;
    meldung.current?.focus({ preventScroll: true });
  }, [loading]);
  const wartenBeenden = () => {
    if (wartenEndet) return;
    fokusZurueck.current = true;
    onWartenBeenden();
  };
  // Steht statt des Bestellknopfs eine Ersatzfläche (nichts beauftragt oder Ausgang offen), entfällt der Satz
  // über die Bestätigung nach der Buchung: neben „Die Buchung wurde nicht durchgeführt“ widerspräche er
  // (Audit, Zustände). Dieselbe Reihenfolge wie die Kette unten.
  const ersatzflaeche = Boolean(creditNotice || conflict || priceChangeNotice || inventoryNotice || recalcNotice || addressError);
  return (
    <>
      {/* ─── CE-19: der Fehlerzustand trägt ZWEI Formen ────────────────────────────────
          Die fachlichen Zweige der Buchungsseite setzen eine Zeichenkette; der Restpfad
          setzt seit der Fehlerklassifizierung ein Objekt `{ title, message, retryable }`
          aus `utils/bookingErrors.mjs`. Diese Stelle rendert bis hierher ausschliesslich
          `{error}` — ein Objekt als React-Kind ist aber kein Text, sondern ein
          Renderfehler („Objects are not valid as a React child"), und er trifft genau die
          Antworten, die dem Kunden etwas Wichtiges zu sagen haetten (404/429/5xx).
          Beide Formen werden deshalb ausdruecklich behandelt. */}
      {error && (typeof error === "string"
        ? <div className="alert alert-error">{error}</div>
        : <div ref={meldung} tabIndex={-1} className="alert alert-error" role="alert">
            {error.title ? <strong>{error.title}</strong> : null}
            {error.title && error.message ? " " : null}
            {error.message ? <span>{error.message}</span> : null}
          </div>)}
      {/* ─── TG22 Paket B: Unternehmensprofil unvollständig (422) ────────────────────────
          Keine abgelaufene Sitzung und kein Buchungsfehler: es fehlen Angaben im Profil. Der
          Kunde bleibt angemeldet, der Vorgang bleibt stehen, und der Weg ins Profil steht
          direkt am Hinweis. Der Bestellknopf bleibt — nach dem Ergänzen ist dieselbe
          Buchung erneut auslösbar. */}
      {profileHint && (
        <div className="booking-conflict-box booking-conflict-box--vor-aktion" role="alert" id="booking-profile-incomplete">
          <p className="booking-conflict-text">{profileHint}</p>
          <button type="button" className="btn btn-outline btn-full" onClick={onNavigateProfile}>
            Unternehmensprofil vervollständigen
          </button>
        </div>
      )}
      {/* ─── BEL-4: Sammelrechnung derzeit nicht verfügbar (422) ─────────────────────────
          Dieselbe Fläche wie oben, eine andere Handlung: das Konto führt die Sammelrechnung,
          und der Sammellauf läuft nicht. Beauftragt wurde nichts; nach dem Wechsel auf die
          Einzelrechnung im Profil ist dieselbe Buchung erneut auslösbar. */}
      {billingModeHint && (
        <div className="booking-conflict-box booking-conflict-box--vor-aktion" role="alert" id="booking-billing-mode-unavailable">
          <p className="booking-conflict-text">{billingModeHint}</p>
          <button type="button" className="btn btn-outline btn-full" onClick={onNavigateProfile}>
            Abrechnung im Profil ändern
          </button>
        </div>
      )}
      {creditNotice ? (
        /* ─── Paket F: der Buchungsrahmen ist ausgeschöpft (409 CREDIT_LIMIT_EXCEEDED) ────────
           Nichts beauftragt, nichts berechnet. Die Handlung ist weder die Sendungsliste (dort steht
           nichts) noch eine Neuberechnung (derselbe Rahmen lehnte erneut ab), sondern: offene
           Rechnungen begleichen — oder ein höherer Rahmen. Diese Fläche ERSETZT den Bestellknopf. */
        <div className="booking-conflict-box" role="alert" id="booking-credit-limit">
          <p className="booking-conflict-text">{creditNotice}</p>
          <button type="button" className="btn btn-primary btn-full" onClick={onNavigateInvoices}>
            Zu meinen Rechnungen
          </button>
        </div>
      ) : conflict ? (
        <div className="booking-conflict-box">
          <p className="booking-conflict-text">{conflict}</p>
          <button className="btn btn-primary btn-full" onClick={onNavigateShipments}>
            Zu meinen Sendungen
          </button>
        </div>
      ) : priceChangeNotice ? (
        /* ─── TG22 Golden Offer Contract: eine OFFENE Preisänderung ──────────────────
           Der Server hat eine Preisänderung gemeldet, und der Kunde hat den Dialog
           geschlossen, ohne zu entscheiden. Der bisherige Preis gilt damit NICHT wieder:
           dieser Hinweis ersetzt den Bestellknopf, bis der neue Preis übernommen oder neu
           berechnet wurde. Den Dialog erneut öffnen kann nur, wer etwas zu bestätigen hat —
           ohne bestätigbares Preispaar bleibt allein die Neuberechnung. */
        <div className="booking-conflict-box" id="booking-price-change-pending">
          <p className="booking-conflict-text">{priceChangeNotice.text}</p>
          <div className="booking-conflict-actions">
            {priceChangeNotice.reviewable && (
              <button
                type="button"
                id="booking-price-change-review"
                ref={priceChangeActionRef}
                className="btn btn-primary btn-full"
                onClick={onReviewPriceChange}
              >
                {PREISAENDERUNG_ANSEHEN}
              </button>
            )}
            <button
              type="button"
              id="booking-price-change-recalculate"
              ref={priceChangeNotice.reviewable ? undefined : priceChangeActionRef}
              className={`btn ${priceChangeNotice.reviewable ? "btn-outline" : "btn-primary"} btn-full`}
              onClick={onRecalculate}
            >
              {PREISAENDERUNG_NEU_BERECHNEN}
            </button>
          </div>
        </div>
      ) : inventoryNotice ? (
        /* ─── Lagerkonflikt der Buchung: nichts beauftragt ────────────────────────────
           Die Bestandsreservierung läuft VOR der Bestellung und ist gescheitert. Der Korrekturweg führt in
           das Lagermodul (Bestand bzw. Auftrag), danach berechnet der Kunde die Angebote neu. Wie die
           Neuberechnungsfläche darunter ERSETZT diese Fläche den Bestellknopf: dieselbe Buchung scheiterte
           erneut. Eine laufende Prüfung wird nicht behauptet, und „Zu meinen Sendungen" führte ins Leere. */
        <div className="booking-conflict-box" role="alert" id="booking-inventory-conflict">
          <p className="booking-conflict-text">{inventoryNotice.text}</p>
          <div className="booking-conflict-actions">
            {inventoryNotice.ziel && LAGERKONFLIKT_ZIEL_TEXT[inventoryNotice.ziel] && (
              <button
                type="button"
                className="btn btn-primary btn-full"
                onClick={() => onNavigateInventory(inventoryNotice.ziel)}
              >
                {LAGERKONFLIKT_ZIEL_TEXT[inventoryNotice.ziel]}
              </button>
            )}
            <button
              type="button"
              className={`btn ${inventoryNotice.ziel ? "btn-outline" : "btn-primary"} btn-full`}
              onClick={onRecalculate}
            >
              Angebote neu berechnen
            </button>
          </div>
        </div>
      ) : recalcNotice ? (
        /* ─── TG-7: nichts beauftragt, aber das Angebot trägt nicht mehr ──────────────
           Bis hierher liefen diese Fälle durch den Konfliktzweig darüber und boten „Zu
           meinen Sendungen" an. Das ist die falsche Handlung UND eine falsche Auskunft:
           es wurde nichts bestellt, in der Sendungsliste steht also nichts, das man dort
           nachsehen könnte. Der Text sagte bereits „bitte neu berechnen" — nur der Knopf
           führte woandershin.

           Wie der Konfliktzweig ERSETZT auch dieser den Bestellknopf: mit derselben
           Angebotskennung entstünde ohnehin dieselbe Ablehnung. */
        <div className="booking-conflict-box">
          <p className="booking-conflict-text">{recalcNotice}</p>
          <button className="btn btn-primary btn-full" onClick={onRecalculate}>
            Angebote neu berechnen
          </button>
        </div>
      ) : addressError ? (
        <div className="booking-conflict-box">
          <p className="booking-conflict-text">{addressError}</p>
          <button className="btn btn-primary btn-full" onClick={onNavigateNew}>
            Adressen vervollständigen &amp; neu berechnen
          </button>
        </div>
      ) : (
        <>
          {pickupLoadError && <PickupLoadError onReload={onReloadPickup} />}
          <button className="btn btn-primary btn-full booking-book-btn" onClick={onBook} disabled={!bookingAllowed}>
            {loading
              ? <><span className="spinner" /> {wartet ? WARTEN_TEXT.knopf : "Sendung wird gebucht…"}</>
              : "Kostenpflichtig buchen"}
          </button>
          {pickupLoading && <p className="text-sm text-muted mt-8" role="status">Das Abholzeitfenster wird geladen…</p>}
        </>
      )}
      {/* Die Statusfläche steht immer im Dokument: Vorlesehilfen melden nur Änderungen in einer vorhandenen Fläche. */}
      <div role="status" className={wartet ? "booking-conflict-box booking-warte-box" : undefined}>
        {wartet && (
          <>
            <p className="booking-conflict-text">{WARTEN_TEXT.hinweis}</p>
            <button type="button" className="btn btn-outline btn-full" onClick={wartenBeenden} aria-disabled={wartenEndet || undefined}>
              {wartenEndet ? WARTEN_TEXT.endet : WARTEN_TEXT.beenden}
            </button>
          </>
        )}
      </div>
      {/* Paket F: Vorab-Hinweis zum Buchungsrahmen — nur, wenn der Betrag den Spielraum übersteigt
          oder der Rahmen ausgeschöpft ist. Der Bestellknopf bleibt: der Server entscheidet unter
          Sperre, und eine inzwischen beglichene Rechnung darf nicht gesperrt werden. */}
      {creditHint && !creditNotice && (
        <p className="booking-credit-hint" id="booking-credit-hint" role="status">{creditHint}</p>
      )}
      {!ersatzflaeche && (
        <p className="booking-email-note">
          Nach der Buchung erhalten Sie eine Bestätigung per <span className="ce-wert">E-Mail</span> an {userEmail}
        </p>
      )}
    </>
  );
}
