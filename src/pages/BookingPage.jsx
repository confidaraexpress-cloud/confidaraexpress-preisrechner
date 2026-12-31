import React, { useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useNavigate, useLocation, useOutletContext } from "react-router-dom";
import { useDialog } from "../hooks/useDialog";
import { useShippingFlow } from "../context/ShippingFlowContext";
import { packageSummaryLine, packageSummaryLineTexts, buildPartyPayload } from "../utils/newShipmentForm.mjs";
import { hasExtraPackageLines, packageLinesKey } from "../utils/packageLines.mjs";
import { PackageLinesDisclosure } from "../components/booking/PackageLinesDisclosure";
import { bookingBillingNotice, isConsolidatedBilling, BILLING_MODE_TEXT, BILLING_MODE_UNAVAILABLE_CODE } from "../utils/billingModeView.mjs";
import { apiFetch, repriceInsurance, checkVoucher, loadPriceInputOptions, bindPriceInputs } from "../api/client";
import { FormAlert } from "../components/ui/FormAlert";
import { Icon } from "../components/ui/Icon";
import { mapBookRestError, mapBookThrownError, mapBookUnreadableSuccess, istOffenerAusgang,
  fordertNeuberechnung, erlaubtSpaeterenVersuch, istUnklarerAusgang, BOOK_FEHLER, OFFER_ALREADY_USED_TEXT,
  referenceRejectionText, lagerkonfliktBeimBuchen, preisangabenFehlenHandlung,
  PARCELSHOP_REQUIRED_TEXT, paketshopFehlt, zusatzmailFehler, repriceFehlerText } from "../utils/bookingErrors.mjs";
import { selectionContentText } from "../utils/orderSelectionView.mjs";
import { customerText, normalizeApiError } from "../utils/apiError.mjs";
// Paket F: der Buchungsrahmen — Vorab-Hinweis (reine Anzeige) und der 409-Befund „ausgeschöpft".
import { bookingCreditHint, creditLimitExceededText, isCreditLimitExceeded, selectCredit } from "../utils/creditLimitView.mjs";
import {
  labelFormatOptionsOf, restoredLabelFormat, labelFormatBookPayload, labelDeliveryInfo,
} from "../utils/labelFormatOptions.mjs";
import { restoredInsuranceState, insuranceRestoreKey } from "../utils/insuranceRestore.mjs";
import { sameOffer } from "../utils/offerIdentity.mjs";
import { sameDayUnavailableBookingText, SAME_DAY_COLLECTION_UNAVAILABLE_CODE } from "../utils/sameDayCollectionView.mjs";
import { tariffWithAcceptedShippingPrice, replaceOffer } from "../utils/acceptedOfferPrice.mjs";
import {
  sanitizeReferenceInput, referenceInputProblem, referenceLength, referenceLabelHint, REFERENCE_MAX_LENGTH,
} from "../utils/referenceNumber.mjs";
import {
  RESIDENTIAL_STATUS, RESIDENTIAL_ACTION, RESIDENTIAL_TEXT,
  offerRequiresResidentialChoice, offerRevisionOf, optionsRequestBody, readPriceInputOptions,
  bindRequestBody, readPriceInputBinding, tariffWithPriceInputBinding, tariffMatchesOptionsBinding,
  optionsAfterBinding, residentialBookPayload, residentialErrorAction, conflictRevisionOf,
  isRebindRequired, isPriceInputsRequired, residentialModuleView, residentialBlocksBooking,
  offerResidentialSurchargeFree,
} from "../utils/residentialPriceInputs.mjs";
import { bookingContentPayload, providerContentDescription } from "../utils/shipmentDeclarations.mjs";
// TG124 DPD PaketShop: die verbindliche Abgabe-Shop-Auswahl (Finder-Kontext) + ihre Buchungssperre/Payload.
import { useParcelShopFinder } from "../context/ParcelShopFinderContext";
import { dropoffShopBlocksBooking, dropoffParcelShopBookPayload, offerRequiresDropoffParcelShop } from "../utils/dropoffParcelShop.mjs";
import { offerSupportsAccessPointSearch } from "../utils/carrierMap";
import {
  priceChangeAnsicht, preisIstBestaetigbar, pendingPriceChangeNotice,
  PREISAENDERUNG_TITEL, PREISAENDERUNG_TEXT,
  PREISAENDERUNG_NEU_BERECHNEN, PREISAENDERUNG_FORTFAHREN,
} from "../utils/priceChangeView.mjs";
import { countries } from "../utils/countries";
import { money } from "../utils/formatters";
import { publicCarrierDisplay, publicServiceName, publicDropoffLabel } from "../utils/carrierMap";
import { carrierServiceLabel } from "../utils/carrierServiceLabel.mjs";
import { carrierLogoAnzeige } from "../utils/carrierLogoView.mjs";
import { AnbieterText } from "../components/ui/AnbieterName";
import { useAuth } from "../context/AuthContext";
// Nur die Formatprüfung des Kontofelds — die Buchungsentscheidung selbst trifft
// ausschließlich das Backend (422 EORI_REQUIRED). Hier wird nur entschieden, ob die
// Erfassungsfläche im Zollabschnitt gezeigt wird.
import { hasUsableEori } from "../utils/eori.mjs";
import { getBookingModules } from "../utils/bookingModules";
import { pickupWindowBlocksBooking, formatDuration } from "../utils/pickupWindowClient";
import { buildCustomsInvoiceMeta } from "../utils/customsInvoiceMeta";
import { PROFORMA, COMMERCIAL, isCommercialOnly, resolveInvoiceMode, canSelectProforma, customsInvoiceFieldsValid, commercialInvoiceMutationBusy } from "../utils/customsInvoiceMode";
import { useCommercialInvoice } from "../hooks/useCommercialInvoice";
import { useInvoiceDeliveryMode } from "../hooks/useInvoiceDeliveryMode";
import { useProformaDocument } from "../hooks/useProformaDocument";
import { OfferSummaryModule } from "../components/booking/OfferSummaryModule";
import { DropoffNoticeModule } from "../components/booking/DropoffNoticeModule";
import { PickupWindowModule } from "../components/booking/PickupWindowModule";
import { SaveDraftAction } from "../components/booking/SaveDraftAction";
import { ShipmentSummaryModule } from "../components/booking/ShipmentSummaryModule";
import { AdditionalOptionsModule } from "../components/booking/AdditionalOptionsModule";
import { ResidentialPriceInputModule } from "../components/booking/ResidentialPriceInputModule";
import { CustomsModule } from "../components/booking/CustomsModule";
import { InsuranceModule, InsuranceCoverNotice } from "../components/booking/InsuranceModule";
import { PriceSummaryModule } from "../components/booking/PriceSummaryModule";
import { BookingLiveSummary } from "../components/booking/BookingLiveSummary";
import { BookingStickySummary } from "../components/booking/BookingStickySummary";
import { TermsModule } from "../components/booking/TermsModule";
import { BookingActionModule } from "../components/booking/BookingActionModule";
import { VoucherModule } from "../components/booking/VoucherModule";
import { useLegalBookingContext } from "../hooks/useLegalBookingContext";
import {
  legalGateBlocks, legalBookingPayload, isLegalSetChanged,
  legalSetChangedBetween, LEGAL_SET_CHANGED_TEXT,
} from "../utils/legalBookingView.mjs";
import {
  VOUCHER_STATUS, readVoucherResponse, voucherPriceLines,
  voucherInvalidationKey, shouldInvalidateVoucher, normalizeVoucherInput, voucherAvailableFor,
} from "../utils/voucherView.mjs";
import {
  buildBookingPriceView, priceViewBlocksBooking, insuranceCardPrice, PRICE_STATUS,
  isInsuredType,
} from "../utils/bookingPriceView.mjs";
import {
  INSURANCE_TYPE_TRANSIT_COVER, isCoverValueModel, coverExcessValue, coverValueForTariff,
  coverRepriceNotice, offerCardInsurance,
  goodsAnswerError, tristateAnswer, buildCoverRepricePayload, buildCoverBookInsurancePayload,
  coverRepriceErrorText, coverBookErrorText, coverBookErrorRequiresReprice, isCoverBookError,
  insuranceTypeForTariff, insuredPriceChangeView, priceChangeBreakdownLines, COVER_PRICE_CHANGE_TEXT,
} from "../utils/coverInsuranceView.mjs";
import { COVER_INSURANCE_TEXT, INSURANCE_TEXT } from "../utils/insuranceTerms.mjs";
// Betreiberentscheidungen E1/E2 (2026-11-10): Grenzen der gestuften Zusatzversicherung, vom Server je Stufe genannt.
import {
  maxInsuredValueFor, insuredValueError, underinsuranceHint, defaultInsuredValue,
} from "../utils/tierInsuranceCover.mjs";
import {
  INVOICES_DASHBOARD_TARGET, invoiceDeliveryHint, BOOKING_CONFIRMATION_LINE, INVOICE_AUTOCREATE_LINE,
  PROFILE_DASHBOARD_TARGET,
} from "../utils/bookingSuccessView.mjs";
import { bookingProfileNotice, bookingProfileGateText } from "../utils/bookingProfileView.mjs";
import { shipmentEmailError, buildShipmentEmailPayload } from "../utils/shipmentEmailOptions.mjs";
import { carrierAppliesLabel } from "../utils/labelHandling.mjs";
import { buildDraftBookingOptions } from "../utils/draftBookingOptions.mjs";
import { showsExternalDeliveryNoteField, DELIVERY_NOTE_TEXT } from "../utils/profileView.mjs";
import { BookingSuccessStep } from "../components/booking/BookingSuccessStep";
// Phase 1 (Thema 6): Neuladen nach Abschluss — ein kleiner Vermerk im Navigationszustand statt des gebuchten
// Angebots; keine Speichertechnik, kein erneuter Abruf, keine erneute Buchung.
import {
  completedBookingNavState, hasCompletedBookingState, readCompletedBookingState, BOOKING_COMPLETION_TEXT,
} from "../utils/bookingCompletionMarker.mjs";
import { readBookingNavState } from "../utils/bookingNavState.mjs";
import { orderConfirmationNumberOf } from "../utils/businessNumbers.mjs";
import { bucheSobaldPlatzFrei, wartesteuerung } from "../utils/bookingQueue.mjs";
import { usePickupWindow } from "../hooks/usePickupWindow";
import { pickupWindowForBooking } from "../utils/pickupContractView.mjs";
import {
  OWN_PICKUP_CHANGED_CODE, OWN_PICKUP_CONFIRMATION_CODE, OWN_PICKUP_TEXT, OWN_PICKUP_UNAVAILABLE_CODE, isOwnPickupTariff,
  ownPickupConfirmationKey, ownPickupConfirmationPayload, ownPickupDayText, ownPickupErrorText, ownPickupNotAvailable, readOwnPickupStatus,
  tariffWithHandover, tariffWithoutHandoverWish,
} from "../utils/ownPickupView.mjs";
import { COLLECTION, OWN_DAILY_PICKUP, handoverChoiceOf, ownPickupDayOf } from "../utils/ownPickupOffer.mjs";
import { getOwnPickupStatus, selectOwnPickup } from "../api/ownPickupApi";
import { OwnPickupPanel } from "../components/booking/OwnPickupPanel";
import { OwnPickupConfirmation } from "../components/booking/OwnPickupConfirmation";
import { VatModeToggle } from "../components/offers/VatModeToggle";
import { normalizeVatMode, VAT_TEXT } from "../utils/vatDisplayView.mjs";
import { CopyableNumber } from "../components/ui/CopyableNumber";
import { Werte } from "../components/ui/Werte";

// Serverseitige /book-Guard-Codes der Zollrechnung → klare deutsche Meldungen
// (keine Backend-Rohtexte/Stacks). Verhalten je Code steuert doBook (zurück zum
// Customs-Schritt, ggf. commercial erzwingen, genau EIN Status-GET).
const COMMERCIAL_INVOICE_BOOK_ERRORS = {
  COMMERCIAL_INVOICE_METADATA_INCOMPLETE: "Rechnungsnummer und Rechnungsdatum müssen gemeinsam angegeben werden.",
  COMMERCIAL_INVOICE_METADATA_REQUIRED: "Bei gewerblichen Waren sind Rechnungsnummer und Rechnungsdatum erforderlich.",
  COMMERCIAL_INVOICE_DOCUMENT_REQUIRED: "Für die eigene Handelsrechnung muss zuerst eine PDF erfolgreich hinterlegt werden.",
  COMMERCIAL_INVOICE_MODE_CONFLICT: "Für diese Sendung ist noch eine eigene Handelsrechnung hinterlegt. Entfernen Sie diese oder vervollständigen Sie die Angaben zur Handelsrechnung.",
};

export default function BookingPage() {
  const { user } = useAuth();
  // Setzt das Backend, wenn eine Zollbuchung ohne hinterlegte EORI abgelehnt wurde
  // (422 EORI_REQUIRED). Der Zollabschnitt zeigt dann dieselbe Inline-Fläche wie bei
  // einem leeren Kontofeld — der Versandvorgang bleibt dabei vollständig erhalten.
  const [eoriRequired, setEoriRequired] = useState(false);
  const navigate = useNavigate();
  // TG124: der app-weite Paketshop-Finder hält die verbindliche Abgabe-Shop-Auswahl (offerbezogen).
  const parcelShopFinder = useParcelShopFinder();
  const location = useLocation();
  // Der Verlauf des Tabs überlebt das Abmelden: Angaben gelten nur für das Konto, das sie mitgegeben hat.
  const navState = readBookingNavState(location.state, user?.id);

  // ── Quelle des Vorgangs, in dieser Reihenfolge ─────────────────────────────
  //   1. location.state       — der reguläre Handoff aus „Neue Sendung".
  //                             Bleibt unverändert bestehen: React Router legt
  //                             ihn in history.state.usr ab, wodurch Reload und
  //                             Browser-Vorwärts schon bisher funktionierten.
  //   2. ShippingFlowContext  — der laufende Vorgang. Greift, wenn diese Seite
  //                             ohne state erreicht wird (z. B. Browser-Vorwärts
  //                             nach einem Provider-Neuaufbau). Sendungsbezug ist
  //                             die lokale Sendung ODER die JUMiNGO-Referenz: ein
  //                             Angebot eines anderen Anbieters trägt keine
  //                             JUMiNGO-Referenz, aber immer die lokale Sendung.
  //   3. sicherer leerer Zustand — „Kein Angebot ausgewählt", unverändert.
  const { shipment: flowShipment, booking: flowBooking, setBooking: setFlowBooking,
          setScope: setFlowScope, setStep: setFlowStep, clearFlow, discardedShipments } = useShippingFlow();
  // Der Kunde hat die Angaben zu diesem Angebot inzwischen geändert (Browser-Zurück, Eingabe, Vorwärts): Es gilt nicht
  // mehr, und auch kein anderes tritt still an seine Stelle.
  const angebotVerworfen = Boolean(navState?.tariff) && discardedShipments.has(String(navState.ceShipmentId));
  const laufendeBuchungsdaten = useMemo(() => {
    if (angebotVerworfen) return null;
    if (navState?.tariff) return navState;
    if (flowShipment?.selected && flowShipment.ceShipmentId != null) {
      return {
        tariff: flowShipment.selected,
        // Der CE-Sendungshandle ist die einzige Sendungskennung des Vorgangs — auch auf
        // diesem Weg (Reload/Browser-Vorwärts).
        ceShipmentId: flowShipment.ceShipmentId,
        form: flowShipment.form,
        customs: flowShipment.customs,
      };
    }
    // Phase 1: der Vermerk einer abgeschlossenen Buchung ist kein Angebotszustand.
    return navState && !hasCompletedBookingState(navState) ? navState : null;
  }, [navState, flowShipment, angebotVerworfen]);
  // Der Erfolgsbildschirm lebt aus dem Stand zum Buchungszeitpunkt. `clearFlow()` leert den
  // laufenden Vorgang unmittelbar nach der Buchung; wurde diese Seite ohne location.state
  // erreicht (Quelle 2), wäre ihre einzige Quelle danach leer — und eine bereits gebuchte
  // Sendung zeigte „Kein Angebot ausgewählt" statt der Bestätigung. Vor einer Buchung ist der
  // Stand null und ändert nichts.
  const [gebuchteBuchungsdaten, setGebuchteBuchungsdaten] = useState(null);
  const bookingData = laufendeBuchungsdaten ?? gebuchteBuchungsdaten;

  // ── Netto/Brutto-Anzeige (Betreiberentscheidung 2026-10-02) ──────────────────
  // Dieselbe Wahl wie in der Angebotsliste: gelesen aus dem laufenden Vorgang, ohne Vorgang netto. Sie ist
  // REINE DARSTELLUNG — kein Request, keine Neubepreisung, keine Bindung, kein anderer Buchungsbetrag; der
  // Buchungskörper kennt sie nicht. Lokal gehalten, damit der Erfolgsschritt dieselbe Darstellung behält,
  // nachdem `clearFlow()` den Vorgang geleert hat; eine Änderung hier gilt im laufenden Vorgang weiter
  // (Rückweg in die Angebotsliste).
  const [vatMode, setVatMode] = useState(() => normalizeVatMode(flowShipment?.vatMode));
  const waehleVatMode = useCallback((mode) => {
    const naechster = normalizeVatMode(mode);
    setVatMode(naechster);
    if (flowShipment) setFlowScope("shipment", { vatMode: naechster });
  }, [flowShipment, setFlowScope]);
  // Providerneutraler Labelvertrag des ausgewaehlten Angebots. Bei carrier-at-pickup darf
  // weder ein alter UI-Zustand noch ein wiederhergestellter Entwurf ein PDF-Label versprechen.
  const carrierLabelAtPickup = carrierAppliesLabel(bookingData?.tariff);

  // TG22 Paket B — Schritt und Absicherung gehören zu GENAU EINEM Angebot. Einmal beim Mount
  // bestimmt: stimmt der gespeicherte Angebotsschlüssel nicht mit diesem Angebot überein (anderes
  // Angebot gewählt, Entwurf, älterer Vorgang), startet die Seite neutral — Schritt 1, keine
  // Absicherung, keine Werte, keine Antworten — und löst deshalb auch keine Neubepreisung aus.
  const startzustandRef = useRef(null);
  if (startzustandRef.current === null) {
    startzustandRef.current = restoredInsuranceState(flowBooking, bookingData?.tariff);
  }
  const startzustand = startzustandRef.current;

  // Schritt 1 oder 2 aus dem laufenden Vorgang; Schritt 3 (Erfolgsbildschirm)
  // wird NIE wiederhergestellt — er gehört zu einer abgeschlossenen Buchung.
  const [step, setStep] = useState(() => startzustand.step);
  // Kundengewähltes Abholzeitfenster (nur Pickup): Laden, Auswahl und Speichern gehören der Seite und überstehen den
  // Schrittwechsel (hooks/usePickupWindow.js). `pickupHydration` blockiert die Buchung, solange geladen wird ODER ein
  // Ladefehler vorliegt. pickupWindowChanged hält die /book-409-Antwort (neue frische Carrier-Grenzen) für den Spezialdialog.
  const { pickupWindow, waehle: waehlePickupWindow, hydration: pickupHydration, ladeErneut: ladePickupErneut, anzeigeGilt: pickupAnzeigeGilt, saveState: pickupSaveState, saver: pickupSaver } =
    usePickupWindow({ tariff: bookingData?.tariff, ceShipmentId: bookingData?.ceShipmentId, step });
  const [pickupWindowChanged, setPickupWindowChanged] = useState(null); // { availableFrom, availableUntil, minimumMinutes, adjustable } | null
  const [pickupResetting, setPickupResetting] = useState(false);
  const [pickupResetError, setPickupResetError] = useState("");
  const [loading, setLoading] = useState(false);
  // Kein Buchungsplatz frei: die Buchung wartet und wird selbst erneut gesendet (utils/bookingQueue.mjs).
  const [wartet, setWartet] = useState(false);
  const [wartenEndet, setWartenEndet] = useState(false);
  const warteRef = useRef(null);
  const [error, setError] = useState("");
  const [booking, setBooking] = useState(null);
  const [agbAccepted, setAgbAccepted] = useState(false);
  // Separate Pflichtbestätigung „keine ausgeschlossenen Güter" (eigenständig,
  // ersetzt/schwächt die AGB-Bestätigung nicht). Reines Frontend-Buchungs-Gate.
  const [prohibitedGoodsAccepted, setProhibitedGoodsAccepted] = useState(false);
  // Legal-Buchungsschranke (Paket 4-B). Bei ausgeschalteter Schranke (Standard) liefert der
  // Server `enabled:false`, und alles Weitere verhält sich exakt wie vor diesem Paket.
  const { legalContext, reloadLegalContext } = useLegalBookingContext();
  // Wechselt das gültige Set, verfallen BEIDE Bestätigungen. Eine Zustimmung zu Fassung A ist
  // keine Zustimmung zu Fassung B — auch dann nicht, wenn der Wechsel still passiert, während
  // die Seite offen steht. Der Vergleich läuft über den zuletzt GESEHENEN Schlüssel; beim
  // ersten Laden gibt es keinen Vorgänger und damit auch nichts zurückzusetzen.
  const gesehenerSetKey = useRef(null);
  useEffect(() => {
    const vorher = { setKey: gesehenerSetKey.current };
    if (legalSetChangedBetween(vorher, legalContext)) {
      setAgbAccepted(false);
      setProhibitedGoodsAccepted(false);
    }
    if (legalContext.setKey) gesehenerSetKey.current = legalContext.setKey;
  }, [legalContext]);
  // Blockiert die Schranke die Bestellung? Nur solange geladen wird oder der Kontext nicht
  // auslieferbar ist. Bei ausgeschalteter Schranke ist der Wert false — der bestehende
  // Gate-Vertrag bleibt damit unverändert.
  const legalBlocksBooking = legalGateBlocks(legalContext);
  const [prohibitedShowError, setProhibitedShowError] = useState(false);
  const [conflict, setConflict] = useState("");
  /* Paket F: der Buchungsrahmen des Kontos. Beim Öffnen der Seite einmal gelesen — für den
     Vorab-Hinweis unter dem Bestellknopf (reine Anzeige: der Server entscheidet beim Buchen
     erneut unter Sperre). Still bei jedem Fehler: ein altes Backend ohne die Route oder ein
     Netzfehler nimmt der Buchung nichts. `creditNotice` ist der 409-Befund „ausgeschöpft":
     nichts beauftragt, nichts berechnet — eigener Zustand neben `conflict`, weil die
     HANDLUNG eine andere ist (Rechnungen begleichen statt Sendungsliste). */
  const [credit, setCredit] = useState(null);
  const [creditNotice, setCreditNotice] = useState("");
  useEffect(() => {
    let aktiv = true;
    apiFetch("/kunde/credit", { auth: true })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (aktiv) setCredit(selectCredit(d)); })
      .catch(() => { /* still — kein Hinweis ist besser als ein falscher */ });
    return () => { aktiv = false; };
  }, []);
  /* TG-7: „es wurde nichts beauftragt, aber dieses Angebot traegt nicht mehr".
     Eigener Zustand neben `conflict`, weil die HANDLUNG eine andere ist —
     neu berechnen statt in die Sendungsliste sehen. */
  const [recalcNotice, setRecalcNotice] = useState("");
  // Lagerkonflikt der Buchung (409 vor der Bestellung): `{ text, ziel }` aus `lagerkonfliktBeimBuchen`.
  const [inventoryNotice, setInventoryNotice] = useState(null);
  // TG22 Paket B: 422 BUSINESS_PROFILE_INCOMPLETE — Profilangaben fehlen. Eigener Zustand, weil die
  // Handlung eine andere ist (Profil ergänzen) und der Bestellknopf danach wieder gilt.
  const [profileHint, setProfileHint] = useState("");
  // BEL-4: 422 BILLING_MODE_UNAVAILABLE — das Konto führt die Sammelrechnung, die derzeit nicht
  // läuft. Eigener Zustand, weil die Handlung eine andere ist (Abrechnung im Profil umstellen,
  // nicht Angaben ergänzen); beauftragt wurde nichts.
  const [billingModeHint, setBillingModeHint] = useState("");
  const [addressError, setAddressError] = useState("");
  // Download-Zustände und -Handler der Erfolgsdokumente (Label, Auftragsbestätigung,
  // Lieferschein, Proforma) leben wortgleich in components/booking/BookingSuccessDocuments.
  // Rechnungs-Zustellmodus + Proforma-Beleg des Erfolgsscreens: beide Polls sind
  // wortgleich in eigene Hooks gezogen (Reihenfolge = bisherige Effektreihenfolge).
  const { invoiceDeliveryMode } = useInvoiceDeliveryMode({ step, booking });
  const { proformaEntry } = useProformaDocument({ step, booking });

  // ── F3: Preisdrift OHNE Versicherung — /book 409 PRICE_CHANGED ──────────────
  // Der Backend-Gate im none-Pfad vergleicht price_final. Hat sich der Preis seit
  // der Angebotsberechnung geändert, antwortet /book mit 409
  // { code:"PRICE_CHANGED", oldPrice, newPrice }. `priceChange` steuert den
  // Premium-Dialog; `confirmedFinalPriceRef` hält den vom Nutzer bewusst
  // bestätigten neuen Preis, der beim erneuten /book als price_final gesendet
  // wird (ausschließlich none-Pfad — der Versicherungspfad bleibt unberührt).
  const [priceChange, setPriceChange] = useState(null); // { oldPrice, newPrice } | null
  // TG22 Golden Offer Contract: der Dialog ZEIGT die Preisänderung nur — er ist nicht ihr Zustand.
  // Schließt der Kunde ihn (Escape, Hintergrund), bleibt `priceChange` stehen: der bisherige Preis
  // gilt nicht wieder, und der Bestellknopf bleibt durch den Hinweis ersetzt. Gemerkt wird nur,
  // WELCHE Preisänderung weggeklickt wurde — jede neue Serverantwort öffnet den Dialog erneut.
  const [dismissedPriceChange, setDismissedPriceChange] = useState(null);
  const priceChangeDialogOpen = !!priceChange && dismissedPriceChange !== priceChange;
  // Rückgabeziel des Fokus: den Bestellknopf gibt es nach dem Schließen nicht mehr, den Hinweis
  // an seiner Stelle schon.
  const priceChangeActionRef = useRef(null);
  const confirmedFinalPriceRef = useRef(null);
  // TG22 Paket A — die ausdrückliche Übernahme eines neuen Preises bei versicherter Buchung:
  // läuft sie gerade, ist sie gescheitert (der Dialog bleibt offen, erneut versuchen oder neu
  // berechnen), oder wurde sie übernommen (Hinweis, danach bucht der Kunde selbst)?
  const [priceAccepting, setPriceAccepting] = useState(false);
  const [priceAcceptError, setPriceAcceptError] = useState("");
  const [priceAcceptNotice, setPriceAcceptNotice] = useState("");

  // Fokusfalle/-rückgabe/Escape der beiden Konfliktdialoge (Paket B, globales
  // Dialogsystem). Escape/Backdrop schließen NEUTRAL (nur die Anzeige) — sie
  // lösen weder eine Neuberechnung noch eine Buchung aus; die fachliche
  // Entscheidung bleibt ausschließlich den zwei Aktionen im Dialog vorbehalten.
  // Muss vor jedem frühen Return stehen (Hook-Reihenfolge).
  const priceDriftRef = useDialog({
    open: priceChangeDialogOpen,
    onClose: () => { setDismissedPriceChange(priceChange); setPriceAcceptError(""); },
    closeOnEscape: !priceAccepting,
    returnFocusTo: priceChangeActionRef,
  });
  // TG22 Paket A: ein geschlossener Preisdialog trägt keinen Übernahmefehler weiter.
  useEffect(() => { if (!priceChange) setPriceAcceptError(""); }, [priceChange]);
  // closeOnEscape: !pickupResetting — dieselbe Regel wie überall im Projekt:
  // Escape schließt nicht während ein Request läuft (Draft-Reset läuft hier).
  const pickupDriftRef = useDialog({
    open: !!pickupWindowChanged,
    onClose: () => setPickupWindowChanged(null),
    closeOnEscape: !pickupResetting,
  });

  // ── Versicherung (F1/F2): Auswahl + Live-Repricing + Übergabe an /book ──────
  // Startwerte aus dem laufenden Vorgang (reine Frontendzustände). Bewusst NICHT
  // wiederhergestellt: AGB- und Gefahrgutbestätigung (Einwilligungen werden neu
  // gegeben), Zoll-/Handelsrechnungsfelder (hängen am serverseitigen
  // Dokumentstatus) und das Abholzeitfenster (liegt autoritativ am Backend-Draft).
  // "none" | "standard" | "premium" | "transit_cover" — eine gespeicherte Auswahl gilt nur,
  // wenn sie zum Modell DIESES Tarifs passt (Stufen oder Versicherungswert); sonst "none".
  // TG22 Paket B: nur, wenn der gespeicherte Stand zu DIESEM Angebot gehört (startzustand oben).
  const [insuranceType, setInsuranceType]   = useState(() => startzustand.insuranceType);
  // Warenwert und Versicherungswert sind bewusst GETRENNT — eigener State, eigene
  // Validierung, eigene Payload-Felder: goodsValue → details.value_amount,
  // insuranceValue → value → extra_insurance_value. Beide als String-Eingabe.
  // ─── Der Warenwert wird NICHT hier erhoben ──────────────────────────────────
  // Er steht seit Paket 9A im Sendungsformular und ist damit bereits VOR dem
  // Angebotsvergleich erklärt und serverseitig eingefroren. Ihn hier ein zweites Mal
  // editierbar zu machen erzeugte eine zweite Wahrheit über denselben Sachverhalt: der
  // Vergleich beruhte auf dem einen Wert, die Buchung auf dem anderen — und der Server
  // lehnt die Abweichung fail closed ab, ohne dass der Kunde den Grund sähe.
  //
  // Deshalb: derselbe Wert, nur angezeigt. Im Stufenmodell bleibt der VERSICHERUNGSwert
  // daneben unverändert frei wählbar — das ist eine andere Angabe mit einer anderen Bedeutung.
  // Bei der zusätzlichen Transportabsicherung IST der Warenwert der Versicherungswert
  // (TG22 Paket B); dort gibt es kein zweites Feld.
  //
  // Der Rückfall auf den Vorgangswert trägt einen fortgesetzten Vorgang aus der Zeit
  // davor; er erfindet nichts, sondern liest, was dieser Vorgang bereits hatte.
  const [goodsValue, setGoodsValue]         = useState(
    () => String(bookingData?.form?.declaredGoodsValue ?? flowBooking?.goodsValue ?? ""));
  const [insuranceValue, setInsuranceValue] = useState(startzustand.insuranceValue); // Versicherungswert (EUR)
  // Zusätzliche Transportabsicherung: die beiden Pflichtfragen zur Ware. DREIWERTIG und
  // ohne Vorbelegung — `null` heißt „noch nicht beantwortet" und ist keine Antwort.
  const [goodsAreNew, setGoodsAreNew]         = useState(() => startzustand.goodsAreNew);
  const [goodsAreFragile, setGoodsAreFragile] = useState(() => startzustand.goodsAreFragile);
  // Progressive Disclosure: der Versicherungswert spiegelt den Warenwert, bis der
  // Nutzer ihn bewusst anpasst (insValueManual); das Feld ist bei Bedarf einblendbar
  // (insValueRevealed) und wird bei Warenwert über dem Maximum automatisch gezeigt.
  const [insValueManual, setInsValueManual]     = useState(startzustand.insValueManual);
  const [insValueRevealed, setInsValueRevealed] = useState(false);
  // Anzeigezeitpunkt der Wertfehler (dieselbe Regel wie bei Zollangaben und
  // Zusatzempfängern): Die Auswahl „Standard"/„Premium" BLENDET die Felder erst
  // ein — sofort „Bitte geben Sie den Warenwert an." darunter zu schreiben,
  // meldet einen Fehler für etwas, das der Kunde noch gar nicht tun konnte.
  // Sichtbar wird der Fehler nach der ersten echten Interaktion mit dem Feld
  // (Verlassen) oder beim Versuch weiterzugehen bzw. zu buchen.
  //
  // WICHTIG: Das betrifft ausschließlich die ANZEIGE. `insValid` und damit
  // Reprice-Gate und Buchungs-Gate rechnen unverändert mit den Rohfehlern —
  // eine unvollständige Eingabe blockiert also weiterhin, sie schreit nur nicht
  // vorher.
  const [insShowErrors, setInsShowErrors] = useState(false);
  const [repriceResult, setRepriceResult]   = useState(null);
  const [repriceLoading, setRepriceLoading] = useState(false);
  const [repriceError, setRepriceError]     = useState("");
  // TG22 Paket B: eine Aussage der Neubepreisung, die KEIN Fehler ist (Grundabsicherung enthalten,
  // Höchstdeckung überschritten) — neutral angezeigt, nie in der Fehlerfarbe.
  const [repriceNotice, setRepriceNotice]   = useState("");
  const [repriceStale, setRepriceStale]     = useState(false);
  const repriceSeq   = useRef(0);   // ignoriert veraltete Antworten
  const repriceAbort = useRef(null); // bricht In-Flight-Requests ab
  // JUM-06: eine versicherte Neubepreisung im Stufenmodell schreibt die Versicherung in den
  // Anbieterentwurf (PUT). Wählt der Kunde danach „keine“, muss der Entwurf wieder ohne Versicherung
  // bepreist werden — sonst liest /book den versicherten Einkauf und lehnt mit „Preis geändert“ ab.
  const entwurfVersichert = useRef(false);
  const [entwurfRuecksetzung, setEntwurfRuecksetzung] = useState(false);

  // Beobachtungsziel der kompakten Sticky-Zusammenfassung: Sie erscheint genau
  // dann, wenn die große Live-Zusammenfassung nach oben aus dem Sichtfeld
  // läuft. Reine Darstellungsreferenz — kein Zustand, keine Buchungslogik.
  const liveSummaryRef = useRef(null);

  const [form, setForm] = useState({
    content: flowBooking?.content || "",
    reference: flowBooking?.reference || "",
  });
  const upd = (k, v) => setForm(p => ({ ...p, [k]: v }));
  // TG22 Paket B: Feldfehler der Referenznummer aus einer serverseitigen Ablehnung
  // (400 INVALID_REFERENCE_NUMBER). Jede neue Eingabe nimmt ihn zurück.
  const [referenceError, setReferenceError] = useState("");
  // Referenzauftrag 2026-11-05 (B5): bei der Eingabe gehen nur unsichtbare Steuerzeichen; Sichtbares bleibt, wie
  // es eingegeben wurde — kein stilles Kürzen auf 35, kein Entfernen von < >. Passt die Referenz nicht zur
  // Buchungsschranke, steht die Meldung sofort am Feld (`referenzProblem`, unten nach dem Schalter), und gebucht
  // wird erst danach.
  const updReference = (v) => { setReferenceError(""); upd("reference", sanitizeReferenceInput(v)); };

  // ── Zusatzoption: Labeldruckformat (A4/A6) ──────────────────────────────────
  // Reiner /book-Payload-Wert (Default A4), NUR A4|A6. Kein Einfluss auf Preis
  // oder Reprice — bewusst NICHT in den Reprice-Deps und ohne Stale-Gate.
  // TG22 Paket B: wählbar nur, was DIESES Angebot anbietet (`labelFormatOptions`). Ein
  // gespeichertes Format wird nur übernommen, wenn das Angebot es kennt.
  const [labelFormat, setLabelFormat] = useState(() => restoredLabelFormat(bookingData?.tariff, flowBooking?.labelFormat));

  /* ── Progressive Disclosure der Zusatzoptionen ────────────────────────────
     Beide Schalter sind reiner UI-Zustand. Sie werden EINMAL beim Mount aus den
     ohnehin vorhandenen Werten abgeleitet (Entwurf, laufender Vorgang,
     Zurücknavigation) — es entsteht keine zweite Businesswahrheit neben
     `form.reference` und `labelFormat`, und ein gespeicherter Wert kann nicht
     unsichtbar mitgebucht werden. Danach laufen sie eigenständig, damit ein
     eingeschalteter, aber noch leerer Bereich offen bleibt. */
  //
  // Zwei Quellen, ODER-verknüpft — und die Reihenfolge ist Absicht: ein vorhandener
  // WERT öffnet seinen Bereich IMMER, unabhängig von jeder gespeicherten
  // Schalterstellung. Damit kann kein Wert unsichtbar im Formular liegen. Die
  // gespeicherte Stellung fügt nur den Fall hinzu, den der Wert nicht ausdrücken
  // kann: „eingeschaltet, aber noch leer" (bzw. „Format ändern an, A4 gewählt").
  // Genau dieser Fall ging beim Fortsetzen eines Entwurfs bisher verloren.
  const [referenceEnabled, setReferenceEnabled] = useState(
    () => flowBooking?.referenceEnabled === true || !!(flowBooking?.reference || "").trim());
  // Referenzauftrag 2026-11-05 (B5): passt die Referenz zur Buchungsschranke? Nur bei aktiver Option — eine
  // ausgeschaltete Referenz wird nicht gebucht und sperrt deshalb nichts. Steht bewusst NACH dem Schalter-State.
  const referenzProblem = referenceEnabled ? referenceInputProblem(form.reference) : null;
  const [labelFormatEnabled, setLabelFormatEnabled] = useState(
    () => flowBooking?.labelFormatEnabled === true || (flowBooking?.labelFormat || "A4") !== "A4");

  // Ausschalten behält die Eingabe im Formular — versehentliches Ausschalten
  // vernichtet nichts, und beim Wiedereinschalten steht sie wieder da. Gebucht
  // wird sie trotzdem nur bei aktiver Option (siehe /book-Payload unten).
  const toggleReference = (on) => setReferenceEnabled(on);

  // Anders als bei der Referenznummer: A4 ist ein aktiv gesendeter Wert, kein
  // Weglassen. „Format ändern" aus heißt deshalb, dass wirklich wieder der
  // Standard gilt — sonst bliebe A6 unsichtbar gebucht.
  const toggleLabelFormat = (on) => {
    setLabelFormatEnabled(on);
    if (!on) setLabelFormat("A4");
  };

  /* ── Zusatzempfänger für Versandinformationen ─────────────────────────────
     Zwei unabhängige Optionen: nur Tracking bzw. Tracking UND Versandlabel als
     PDF. Beide verhalten sich wie die Referenznummer — der Wert bleibt beim
     Ausschalten im Formular stehen (versehentliches Ausschalten vernichtet
     nichts), gebucht wird er nur bei aktiver Option. Anders als beim Labelformat
     gibt es hier keinen Standardwert, der sonst unsichtbar mitliefe: fehlt das
     Feld im Payload, passiert schlicht nichts.

     Auch hier werden die Schalter beim Mount aus den vorhandenen Werten
     abgeleitet — keine zweite Wahrheit neben der Adresse selbst. */
  const [trackingEmail, setTrackingEmail] = useState(flowBooking?.trackingEmail || "");
  const [trackingEmailEnabled, setTrackingEmailEnabled] = useState(
    () => flowBooking?.trackingEmailEnabled === true || !!(flowBooking?.trackingEmail || "").trim());
  const [labelTrackingEmail, setLabelTrackingEmail] = useState(flowBooking?.labelTrackingEmail || "");
  const [labelTrackingEmailEnabled, setLabelTrackingEmailEnabled] = useState(
    () => flowBooking?.labelTrackingEmailEnabled === true || !!(flowBooking?.labelTrackingEmail || "").trim());
  const effectiveLabelTrackingEmailEnabled = !carrierLabelAtPickup && labelTrackingEmailEnabled;
  // Fehler erscheinen erst, wenn der Kunde weitergehen will — nicht schon beim
  // Einschalten eines noch leeren Feldes (dieselbe Regel wie bei den Zollangaben).
  const [emailShowErrors, setEmailShowErrors] = useState(false);
  // Paritätsaudit A5: ein Feldfehler des Servers zu einer Zusatzadresse ({ feld, text }) steht an
  // genau dieser Option — bis der Kunde dort etwas ändert.
  const [zusatzmailServerFehler, setZusatzmailServerFehler] = useState(null);
  useEffect(() => { setZusatzmailServerFehler(null); },
    [trackingEmail, trackingEmailEnabled, labelTrackingEmail, labelTrackingEmailEnabled]);
  const zusatzmailFeldFehler = (feld) => (zusatzmailServerFehler?.feld === feld ? zusatzmailServerFehler.text : null);

  /* ── Art der Lieferadresse (TG22 Residential) ────────────────────────────────
     Nur für ein Angebot, dessen `requiredPriceInputs` die Angabe nennt — und erst NACH der
     Angebotsauswahl. Der Server bepreist beide Möglichkeiten (Optionen), der Kunde wählt, der
     Server bindet die Wahl am Angebot; erst dann ist es buchbar. Hier wird nichts gerechnet —
     Regeln und Prüfungen stehen in utils/residentialPriceInputs.mjs.

     DREIWERTIG: `resBoundValue` ist true (Privatadresse), false (Geschäftsadresse) oder null
     (nicht bestätigt). Er gilt erst, wenn die Optionsantwort ihn bestätigt oder eine Bindung
     soeben gelungen ist — nie aus dem Sendungsformular und nie aus einem Clientspeicher. */
  const [resStatus, setResStatus]             = useState(RESIDENTIAL_STATUS.IDLE);
  const [resOptions, setResOptions]           = useState(null);
  const [resBoundValue, setResBoundValue]     = useState(null);
  const [resPendingValue, setResPendingValue] = useState(null);
  const [resErrorKind, setResErrorKind]       = useState(null);
  const [resNotice, setResNotice]             = useState("");
  const resSeq     = useRef(0);      // ignoriert veraltete Antworten
  const resAbort   = useRef(null);   // bricht laufende Anfragen ab
  const resBinding = useRef(false);  // genau EINE Bindung zur Zeit (Doppelklick)

  /* ── Eigene UPS-Tagesabholung (2026-12-27) ───────────────────────────────────
     Dritte Übergabeart neben Abholung und Paketshop. Ob sie für dieses Angebot heute gilt, sagt allein der Server;
     ohne sein `offered` erscheint nichts. Die Wahl steht am Angebot, nicht im Browser.
     2026-12-28: Gewählt wird schon an der Tarifkarte (`handoverChoice`, ein Wunsch). Diese Seite löst ihn genau einmal
     gegen den Server auf, bevor die Lieferadresse einen Preis bindet, und verlangt vor der Buchung EINE Bestätigung. */
  const [ownPickup, setOwnPickup]           = useState(undefined);   // undefined: wird gelesen, null: kein Stand
  const [ownPickupBusy, setOwnPickupBusy]   = useState(false);
  const [ownPickupError, setOwnPickupError] = useState("");
  const [uebergabeOffen, setUebergabeOffen] = useState(false);   // der Wunsch ließ sich nicht übernehmen: Der Kunde wählt neu
  const wunschVersucht = useRef(false);   // ein Wunsch wird höchstens einmal von selbst übernommen
  const [ownPickupBestaetigt, setOwnPickupBestaetigt] = useState(null);   // Schlüssel des bestätigten Stands
  const [ownPickupConfirmError, setOwnPickupConfirmError] = useState("");
  const ownPickupRejected = useRef("");   // die Ablehnung, die gerade als Seitenmeldung steht
  const [ownPickupRound, setOwnPickupRound] = useState(0);   // nach einer Ablehnung erneut nachfragen

  /* ── Eigene Lieferscheinnummer ──────────────────────────────────────────────
     Sichtbar NUR bei Kontomodus „Eigenes Lieferscheinsystem" UND nur bei einer
     Sendung mit Lagerbezug: ohne Warendaten gäbe es gar keinen Lieferschein, auf
     den sich eine Nummer beziehen könnte. Bewusst KEIN Schalter und KEIN neuer
     Schritt — ein einzelnes optionales Feld in den bereits vorhandenen
     Zusatzangaben, wie die Referenznummer daneben.

     Der Lagerbezug wird am Vorgang erkannt (derselbe inventoryContext, den auch
     „Neue Sendung" führt) — nicht an einem eigenen Flag. */
  const hasInventoryContext = !!flowShipment?.inventoryContext;
  const showExternalDeliveryNote = showsExternalDeliveryNoteField(user, hasInventoryContext);
  const [externalDeliveryNoteNumber, setExternalDeliveryNoteNumber] =
    useState(flowBooking?.externalDeliveryNoteNumber || "");

  // Validiert wird NUR die jeweils aktive Option; ein ausgeschalteter, evtl.
  // ungültiger Restwert darf die Buchung nicht blockieren, weil er auch nicht
  // gesendet wird. Das Frontend ersetzt die serverseitige Prüfung nicht.
  const trackingEmailProblem      = shipmentEmailError(trackingEmailEnabled, trackingEmail);
  const labelTrackingEmailProblem = shipmentEmailError(effectiveLabelTrackingEmailEnabled, labelTrackingEmail);
  const shipmentEmailsValid = !trackingEmailProblem && !labelTrackingEmailProblem;
  // Eine beanstandete Zusatzoption: Die Meldung steht oben, der Fokus geht an das Feld. Auf schmalen Bildschirmen öffnet
  // der Fehler zugleich die Optionengruppe — deshalb erst nach dem nächsten Bild.
  const zumOptionsfeld = (id) => window.requestAnimationFrame(() => document.getElementById(id)?.focus());
  const zurZusatzadresse = () => zumOptionsfeld(trackingEmailProblem ? "booking-tracking-email-toggle-input" : "booking-label-email-toggle-input");

  // ── Zollangaben (Phase 2): State im Orchestrator, nur bei customsRequired ───
  const makeCustomsItem = () => ({
    description: "", value: "", quantity: "1", unitOfMeasurement: "PCS",
    netWeight: "", originCountry: bookingData?.form?.s_country || "DE", hsTariffNumber: "",
  });
  const [customsExportReason, setCustomsExportReason] = useState("");
  const [customsItems, setCustomsItems]               = useState(() => [makeCustomsItem()]);
  const [customsShowErrors, setCustomsShowErrors]     = useState(false);
  const addCustomsItem    = () => setCustomsItems(items => [...items, makeCustomsItem()]);
  const removeCustomsItem = (idx) => setCustomsItems(items => items.length > 1 ? items.filter((_, i) => i !== idx) : items);
  const updCustomsItem    = (idx, key, value) => setCustomsItems(items => items.map((it, i) => i === idx ? { ...it, [key]: value } : it));
  // Optionale Zollrechnungs-Metadaten (nur customs_invoice; ohne Einfluss auf Kundenpreis/-rechnung).
  const [customsInvoiceNumber, setCustomsInvoiceNumber] = useState("");
  const [customsInvoiceDate,   setCustomsInvoiceDate]   = useState("");
  const [customsInvoiceRemark, setCustomsInvoiceRemark] = useState("");
  // Interner Confidara-Rechnungstyp (nur UI/Validierung; KEIN /book-Key, KEIN
  // JUMiNGO-Feld). customsInvoiceMode ist die bewusste Nutzerpräferenz für nicht
  // gewerbliche Exportgründe (Default proforma); der effektive Modus wird abgeleitet.
  const [customsInvoiceMode, setCustomsInvoiceMode]     = useState(PROFORMA);
  const [proformaBlockedHint, setProformaBlockedHint]   = useState("");

  /* ── Spiegelung der Buchungsoptionen in den laufenden Vorgang ────────────
     Nur reine Frontendzustände, keine Serverdaten. Schritt 3 (Erfolg) wird
     bewusst nicht gespiegelt — nach der Buchung wird der Vorgang ohnehin
     gelöscht. Abhängigkeiten sind die Werte selbst → keine Schleife.

     Die Referenznummer wird nur gespiegelt, solange ihre Option aktiv ist: der
     Vorgang hält damit genau das, was auch gebucht würde, und die Ableitung des
     Schalters beim nächsten Mount bleibt richtig. Der bei ausgeschalteter Option
     lokal gehaltene Wert ist bewusst nur für die laufende Ansicht gedacht. */
  // TG22 Paket B: der Schlüssel, zu dem der gespiegelte Absicherungsstand gehört. TG22 Residential:
  // `offerKey` PLUS Preisstand — nach einer neuen Bindung der Lieferadresse kommt keine alte
  // Absicherung zurück. Das Sendungshandle gehört nicht dazu (utils/insuranceRestore.mjs).
  const insuranceOfferKey = insuranceRestoreKey(bookingData?.tariff);
  useEffect(() => {
    if (step === 3) return;
    setFlowBooking({
      step, labelFormat, reference: referenceEnabled ? form.reference : "", content: form.content,
      insuranceType, goodsValue, insuranceValue, insValueManual,
      // Dreiwertig gespiegelt — eine bewusste Antwort „Nein" ist ein Wert und überlebt die Rückkehr.
      goodsAreNew, goodsAreFragile,
      insuranceOfferKey,
      // Dieselbe Regel wie bei der Referenznummer: gespiegelt wird nur, was auch
      // gebucht würde — sonst stünde ein bewusst ausgeschalteter Bereich nach der
      // Rückkehr wieder offen.
      trackingEmail: trackingEmailEnabled ? trackingEmail : "",
      labelTrackingEmail: effectiveLabelTrackingEmailEnabled ? labelTrackingEmail : "",
      // Dieselbe Regel: gespiegelt wird nur, was auch gesendet würde. Ist das Feld
      // gar nicht sichtbar (anderer Kontomodus oder Sendung ohne Lagerbezug), bleibt
      // der Vorgang leer — ein unsichtbarer Restwert darf nie mitgebucht werden.
      externalDeliveryNoteNumber: showExternalDeliveryNote ? externalDeliveryNoteNumber : "",
      // Die Schalterstellungen selbst — der Teil, den ein Wert nicht ausdrücken kann.
      // Sie tragen KEINE Buchungswirkung: der Payload verlangt zusätzlich einen nicht
      // leeren Wert, und ein ausgeschalteter Bereich spiegelt oben ohnehin leer.
      referenceEnabled, trackingEmailEnabled,
      labelTrackingEmailEnabled: effectiveLabelTrackingEmailEnabled, labelFormatEnabled,
    });
  // Reihenfolge ohne Bedeutung für React — die vier E-Mail-Abhängigkeiten stehen
  // aber bewusst am Ende: sharedShipmentEmailOptions.test.mjs (6) verankert dort.
  // Aus demselben Grund steht `labelFormatEnabled` mittendrin und nicht hinter
  // `labelFormat`: progressiveBookingOptions.test.mjs (14) verankert den Anfang.
  }, [step, labelFormat, referenceEnabled, form.reference, form.content, insuranceType,
      goodsValue, insuranceValue, insValueManual, labelFormatEnabled, setFlowBooking,
      showExternalDeliveryNote, externalDeliveryNoteNumber, goodsAreNew, goodsAreFragile, insuranceOfferKey,
      carrierLabelAtPickup, effectiveLabelTrackingEmailEnabled, trackingEmailEnabled, trackingEmail, labelTrackingEmailEnabled, labelTrackingEmail]);

  const tariff = bookingData?.tariff;

  // ── Phase 1 (Thema 6, Variante A): Erfolgsseite ohne konkurrierenden Seitenkopf ──────────────────────────────
  // Auf Schritt 3 zeigt der Seitenkopf der App-Shell nur die Werkzeugzeile — die Bestätigung trägt die einzige h1.
  // Der Kanal kommt aus dem Outlet-Kontext von DashboardLayout; ohne ihn (etwa außerhalb der Shell) bleibt alles wie
  // bisher.
  const shellKontext = useOutletContext();
  const setKopfNurWerkzeuge = shellKontext && typeof shellKontext.setKopfNurWerkzeuge === "function"
    ? shellKontext.setKopfNurWerkzeuge : null;
  useEffect(() => {
    if (!setKopfNurWerkzeuge) return undefined;
    setKopfNurWerkzeuge(step === 3);
    return () => setKopfNurWerkzeuge(false);
  }, [step, setKopfNurWerkzeuge]);
  // Neuladen nach dem Buchungserfolg: ohne Angebot, aber mit gültigem Vermerk dieses Kontos „Buchung abgeschlossen"
  // statt des bereits gebuchten Angebots oder „Kein Angebot ausgewählt" — nur Anzeige, kein Abruf, keine Wiederholung.
  const abgeschlosseneBuchung = useMemo(
    () => (tariff ? null : readCompletedBookingState(location.state, { userId: user?.id })),
    [tariff, location.state, user?.id],
  );
  // TG22 Paket B: welche Labelformate DIESES Angebot zur Wahl stellt (leer = keine Auswahl, kein
  // labelFormat im /book) und in welchen Formaten es das Label ohnehin liefert.
  const labelFormatOptions = labelFormatOptionsOf(tariff);
  const labelInfo = labelDeliveryInfo(tariff);
  /* WELCHE Zusatzangaben dieses Angebot braucht, sagt der SERVER — als providerneutrale
     Liste am Angebot selbst. Hier wird nichts abgeleitet: kein Providervergleich, kein
     Schluss aus der Uebergabeart, kein Rueckfall auf "sicherheitshalber fragen".

     Fehlt das Feld (aelteres Bundle, wiederhergestellter Vorgang, Tarif ohne Angebot),
     ist die Liste leer und es wird nichts verlangt. Das ist Absicht: die Sperre liegt
     serverseitig, und ein zu vorsichtiges Frontend erzeugt hier keinen Schutz, sondern
     nur eine Pflichtfrage fuer ein Angebot, dessen Preis gar nicht daran haengt. */
  const noetigeAdressangaben = tariff?.requiredPriceInputs;
  /* TG22 Residential: nennt die Liste die Art der Lieferadresse, erscheint in Schritt 1 die Auswahl
     (Optionen vom Server, Bindung am Server). Bis eine Wahl gebunden ist, ist der Preis vorläufig,
     die Absicherung nicht verfügbar und die Buchung gesperrt. Ein Angebot ohne diese Angabe bekommt
     weder Frage noch Anfrage. */
  const residentialRequired = offerRequiresResidentialChoice(tariff);
  const residentialBlocks = residentialBlocksBooking({
    required: residentialRequired, status: resStatus, boundValue: resBoundValue, tariff, options: resOptions,
  });

  // TG124 DPD PaketShop: die gebundene Abgabe-Shop-Auswahl (aus dem Finder-Kontext) und die daraus folgende
  // Buchungssperre. Für Angebote ohne (suchbare) Shopabgabe ist beides neutral — false bzw. {} im Payload.
  const dropoffSupportsShopSearch = offerSupportsAccessPointSearch(tariff);
  const dropoffShopRequired = offerRequiresDropoffParcelShop(tariff, dropoffSupportsShopSearch);
  const selectedDropoffShop = parcelShopFinder && typeof parcelShopFinder.selectedShopFor === "function"
    ? parcelShopFinder.selectedShopFor(tariff) : null;
  const dropoffShopBlocks = dropoffShopBlocksBooking(tariff, selectedDropoffShop, dropoffSupportsShopSearch);

  // Paketdaten (Anzahl/Gewicht/Maße) als fertiger Anzeige-String — einmal
  // abgeleitet, in Step 1 (ShipmentSummaryModule) und Step 2 (Zusammenfassung)
  // verwendet. Der Kunde soll Gewicht UND Abmessungen vor der verbindlichen
  // Bestellung noch einmal kontrollieren können; die Ableitung liegt rein und
  // getestet in newShipmentForm.mjs. Kein erzwungener Platzhalter: null, wenn
  // nichts vorliegt.
  const packageInfo = packageSummaryLine(bookingData?.form);
  // Unterschiedliche Pakete (Canonical v2.79): die Zeilen für „Pakete anzeigen“ — bei gleichen Paketen null.
  const packageLineTexts = packageSummaryLineTexts(bookingData?.form);

  // ── Versicherung: abgeleitete Werte, Validierung, Repricing ────────────────
  const asNum = (v) => { const n = typeof v === "number" ? v : Number(String(v).replace(",", ".")); return Number.isFinite(n) ? n : null; };
  const asPos = (v) => { const n = asNum(v); return n != null && n > 0 ? n : null; };
  const asStr = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);

  // Dünne Sichtbarkeits-/Modul-Konfiguration: aus belegten Tarif- (pro-Tarif) und
  // Routen-Feldern (Top-Level customsRequired) — bildet das bisherige Verhalten ab.
  // `modules.insurance` ersetzt das frühere `insurable`-Gate, `modules.customs`
  // schaltet die Zollangaben nur bei backendseitig zollpflichtiger Route.
  const modules = getBookingModules(tariff, bookingData?.customs);
  const isInsured = isInsuredType(insuranceType);
  // Welches Absicherungsmodell dieser Tarif trägt, sagt der Server am Tarif
  // (insuranceDetails.selectionModel) — Stufen oder zusätzliche Transportabsicherung.
  const coverModel = isCoverValueModel(tariff);
  const goodsValueNum     = asNum(goodsValue);
  const insuranceValueNum = asNum(insuranceValue);
  // TG22 Paket B: der Versicherungswert der zusätzlichen Transportabsicherung IST der Warenwert —
  // vom Server am Tarif genannt, sonst der eingefrorene Warenwert des Vorgangs. Er ist keine
  // Eingabe; der Server vergleicht einen mitgesendeten Wert nur noch mit dem Warenwert.
  const coverValueNum = coverModel ? coverValueForTariff(tariff, goodsValue) : null;
  // Ob und welche Absicherung dieser Tarif für diesen Warenwert anbietet — DIESELBE Entscheidung wie
  // auf der Angebotskarte. Ohne kaufbaren Zusatz kann der Tarif trotzdem etwas sagen: die enthaltene
  // Grundabsicherung, die Höchstdeckung oder (E1, 2026-11-10) die Grenze der gestuften
  // Zusatzversicherung. Eine Information statt „nicht verfügbar".
  const insuranceOffer = offerCardInsurance(tariff);
  // E2: der höchste wählbare Versicherungswert der gewählten Stufe — der Warenwert in ganzen Euro, vom Server genannt.
  const tierMax = coverModel ? null : maxInsuredValueFor(tariff, insuranceType);
  // Inhaltsbeschreibung: das sichtbare Feld wurde aus dem Versicherungsbereich
  // ENTFERNT. Der technische contentDescription-Vertrag bleibt UNVERÄNDERT — es wird
  // weiter der bestehende sichere Default (Sendungsinhalt → "Paket") an /reprice und
  // /book übergeben. Kein neues öffentliches Feld, keine Zoll-/Backend-Änderung.
  // Eingabe-Audit A11: an der Wortgrenze auf 35 Zeichen — dieselbe Regel wie im Backend; „Neue Sendung“ zeigt sie vorab.
  const contentDescription = providerContentDescription(form.content.trim() || "Paket");

  // Read-only Anzeigewerte (Reprice-Response bevorzugt, sonst Tarif-Felder).
  const insDetails   = tariff?.insuranceDetails && typeof tariff.insuranceDetails === "object" ? tariff.insuranceDetails : null;
  const insStdPrice  = asPos(insDetails?.extraInsurancePriceBruttoPreselect);
  const insPremPrice = asPos(insDetails?.extraInsurancePremiumPriceBruttoPreselect);

  // insCards (Kartenpreise) werden nach dem zentralen Price-View-Model gebaut —
  // sie hängen von der bestätigten/gewählten Stufe ab (siehe unten, nach insValid).

  // Clientseitige Validierung (nur Standard/Premium), GETRENNT nach Backend-
  // Grenzen. Warenwert (goodsValue): 1..9.999.999. Versicherungswert (value): ganze
  // Euro von 1 bis zum Warenwert (E2, Höchstwert vom Server je Stufe; die frühere feste
  // 20.000-€-Grenze ist entfallen). Komma-Eingaben werden unterstützt. contentDescription
  // ist per maxLength/slice bereits ≤ 35 → keine separate Fehlermeldung nötig.
  // Im Deckungsbetragsmodell ist der Warenwert eine reine Anzeige der eingefrorenen
  // Sendungsangabe — er wird dort nicht erneut verlangt. TG22 Paket B: er ist zugleich der
  // Versicherungswert; ohne gültigen Betrag gibt es nichts zu bepreisen.
  const goodsValueError =
    !isInsured                 ? "" :
    coverModel                 ? "" :
    !goodsValue.trim()         ? "Bitte geben Sie den Warenwert an." :
    goodsValueNum == null      ? "Bitte geben Sie einen gültigen Betrag ein." :
    goodsValueNum <= 0         ? "Der Warenwert muss größer als 0 € sein." :
    goodsValueNum > 9999999    ? "Der Warenwert darf höchstens 9.999.999 € betragen." :
    "";
  const insValueError =
    !isInsured                 ? "" :
    coverModel                 ? (coverValueNum == null ? COVER_INSURANCE_TEXT.coverValueMissing : "") :
    insuredValueError(insuranceValue, tierMax);
  const insValid = !isInsured || (goodsValueError === "" && insValueError === "");
  // Die beiden Pflichtfragen der zusätzlichen Transportabsicherung — eigene Bedingung
  // NEBEN insValid. Solange eine Frage offen ist, gibt es weder Neubepreisung noch
  // Buchung; ein unbeantwortetes „neu?" wird nie still zu „nein".
  const goodsAreNewError     = isInsured && coverModel ? goodsAnswerError(goodsAreNew) : "";
  const goodsAreFragileError = isInsured && coverModel ? goodsAnswerError(goodsAreFragile) : "";
  const goodsAnswersValid = goodsAreNewError === "" && goodsAreFragileError === "";

  // ── Gutschein (JUMiNGO-Testgutschein, Version 1) ────────────────────────────
  // Kleiner, endlicher State — kein zusätzliches State-Management. Das Frontend entscheidet
  // NIE selbst über Gültigkeit oder Rabatthöhe: `voucher` enthält ausschließlich das, was der
  // Server bestätigt hat (utils/voucherView.mjs). Es gibt hier bewusst keine Codeliste und
  // keine Prozentrechnung.
  const [voucherInput,  setVoucherInput]  = useState("");
  const [voucher,       setVoucher]       = useState({ status: VOUCHER_STATUS.IDLE, code: null, percent: null, totals: null });
  const voucherAbort = useRef(null);

  // Preis-/tarifrelevanter Fingerabdruck des aktuellen Vorgangs. Ändert er sich, verfällt ein
  // angewendeter Gutschein sofort — sonst stünde ein bestätigter Betrag neben einer inzwischen
  // anderen Sendung. Referenznummer, Labelformat und die E-Mail-Optionen stehen bewusst NICHT
  // darin (sie ändern den Preis nicht).
  const voucherKey = voucherInvalidationKey({
    tariffId: tariff?.id, shipperTariffId: tariff?.shipper_tariff_id, serviceType: tariff?.serviceType,
    insuranceType, insuranceValue, goodsValue,
    weight: bookingData?.form?.weight, length: bookingData?.form?.length,
    width: bookingData?.form?.width, height: bookingData?.form?.height,
    packageCount: bookingData?.form?.packageCount,
    // Weitere Paketzeilen (Canonical v2.79) sind ebenso preisbildend — leer, solange es keine gibt.
    packageLines: hasExtraPackageLines(bookingData?.form) ? packageLinesKey(bookingData?.form) : "",
    senderCountry: form.s_country, senderZip: form.s_zip,
    recipientCountry: form.r_country, recipientZip: form.r_zip,
    shippingDate: bookingData?.form?.shippingDate,
    pickupWindow: pickupWindow ? `${pickupWindow.from ?? ""}-${pickupWindow.until ?? ""}` : "",
  });
  const voucherKeyRef = useRef(voucherKey);
  useEffect(() => {
    if (shouldInvalidateVoucher(voucherKeyRef.current, voucherKey)) {
      voucherKeyRef.current = voucherKey;
      // Laufende Prüfung abbrechen: ihr Ergebnis gehörte zu einem überholten Zustand.
      if (voucherAbort.current) voucherAbort.current.abort();
      setVoucher((prev) => (prev.status === VOUCHER_STATUS.IDLE ? prev
        : { status: VOUCHER_STATUS.IDLE, code: null, percent: null, totals: null }));
    } else {
      voucherKeyRef.current = voucherKey;
    }
  }, [voucherKey]);

  // Laufende Gutscheinprüfung beim Verlassen abbrechen.
  useEffect(() => () => { if (voucherAbort.current) voucherAbort.current.abort(); }, []);

  const applyVoucher = async () => {
    const code = normalizeVoucherInput(voucherInput);
    if (!code) return;
    if (voucherAbort.current) voucherAbort.current.abort();
    const controller = new AbortController();
    voucherAbort.current = controller;
    setVoucher({ status: VOUCHER_STATUS.CHECKING, code: null, percent: null, totals: null });
    try {
      const r = await checkVoucher({
        ceShipmentId:    bookingData?.ceShipmentId,
        tariffId:        tariff?.id,
        shipperTariffId: tariff?.shipper_tariff_id,
        voucherCode:     code,
        // Zollblock aus DERSELBEN Quelle wie die Buchung — bei EU/DE leer.
        ...buildCustomsPayload(),
      }, { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!r.ok) { setVoucher({ status: VOUCHER_STATUS.ERROR, code: null, percent: null, totals: null }); return; }
      const body = await r.json().catch(() => null);
      setVoucher(readVoucherResponse(body));
    } catch (e) {
      // Ein Abbruch ist kein Fehler des Nutzers und erzeugt keine Meldung.
      if (e && e.name === "AbortError") return;
      setVoucher({ status: VOUCHER_STATUS.ERROR, code: null, percent: null, totals: null });
    }
  };

  const removeVoucher = () => {
    if (voucherAbort.current) voucherAbort.current.abort();
    setVoucherInput("");
    setVoucher({ status: VOUCHER_STATUS.IDLE, code: null, percent: null, totals: null });
  };

  const voucherApplied  = voucher.status === VOUCHER_STATUS.APPLIED;
  const voucherChecking = voucher.status === VOUCHER_STATUS.CHECKING;
  // Ohne Tarifkennung kann kein Code geprüft werden — dann gibt es kein Gutscheinfeld
  // (utils/voucherView.mjs). Entschieden an der Form des Angebots, nicht an seiner Herkunft.
  const voucherVerfuegbar = voucherAvailableFor(tariff);

  // ── Zentrales Price-View-Model (Paket B) ────────────────────────────────────
  // EINZIGE Preisquelle für Live-Leiste, Versicherungskarten, Preiszusammenfassung
  // und Buchungs-Gate. Kein Preselect wird lokal zum Gesamtpreis addiert; der
  // Gesamtbetrag stammt immer aus dem Tarif (none) ODER 1:1 aus repriceResult.totals.
  const priceView = buildBookingPriceView({
    tariff, insuranceType, repriceResult, repriceLoading, repriceStale, repriceError,
    insValid: insValid && goodsAnswersValid,
    // TG22 Golden Offer Contract: eine offene Preisänderung entwertet den bestätigten Preis auf
    // JEDER Fläche und sperrt die Buchung — auch nachdem der Dialog geschlossen wurde.
    priceChangePending: !!priceChange,
    // TG22 Residential: ohne gebundene Art der Lieferadresse ist der Preis vorläufig, Buchung gesperrt.
    priceInputsRequired: residentialBlocks,
    // JUM-06: der Anbieterentwurf wird gerade ohne Versicherung neu bepreist.
    draftResetPending: entwurfRuecksetzung,
  });

  // Kartenpreise: „ab"-Preselect ODER — nur für die AUSGEWÄHLTE, bestätigte Stufe —
  // der exakte Aufpreis aus dem Reprice. Keine zweite Reprice-Anfrage für die andere Stufe.
  // Im Deckungsbetragsmodell genau zwei Karten: die Absicherung (Preis erst nach den
  // Angaben des Kunden, nie ein „ab"-Betrag) und „keine". Keine Stufen.
  const insCards = coverModel ? [
    { id: INSURANCE_TYPE_TRANSIT_COVER, name: COVER_INSURANCE_TEXT.cardName, price: insuranceCardPrice({ cardType: INSURANCE_TYPE_TRANSIT_COVER, selectedType: insuranceType, view: priceView, preselectGross: null }) },
    { id: "none", name: COVER_INSURANCE_TEXT.noneName, price: insuranceCardPrice({ cardType: "none", selectedType: insuranceType, view: priceView, preselectGross: null }) },
  ] : [
    { id: "standard", name: "Standardversicherung",    price: insuranceCardPrice({ cardType: "standard", selectedType: insuranceType, view: priceView, preselectGross: insStdPrice }) },
    { id: "premium",  name: "Premiumversicherung",     price: insuranceCardPrice({ cardType: "premium",  selectedType: insuranceType, view: priceView, preselectGross: insPremPrice }) },
    { id: "none",     name: "Keine zusätzliche Transportversicherung", price: insuranceCardPrice({ cardType: "none",     selectedType: insuranceType, view: priceView, preselectGross: null }) },
  // E1 (2026-11-10): nur die Stufen, die der Server für diesen Warenwert anbietet — „keine" immer.
  ].filter((karte) => karte.id === "none" || insuranceOffer.tiers.includes(karte.id));

  // Progressive Disclosure des Versicherungswert-Felds. Im Deckungsbetragsmodell gibt es KEIN
  // Versicherungswert-Feld: der Wert IST der Warenwert (TG22 Paket B). Die frühere Teilversicherung
  // über 20.000 € (Feld automatisch offen, „bis 20.000 €") gibt es seit E1 nicht mehr: über der
  // Grenze bietet der Server keine Stufe an.
  const insValueFieldVisible = !coverModel && (insValueRevealed || insValueManual);

  // Der Warenwert ist die eingefrorene Sendungsangabe und hier nur sichtbar (das Feld ist gesperrt).
  const handleGoodsValueChange = (v) => { setGoodsValue(v); };
  const handleInsuranceValueChange = (v) => { setInsuranceValue(v); setInsValueManual(true); };
  // JUM-06: Muss der Anbieterentwurf ohne Versicherung neu bepreist werden, sobald diese Auswahl
  // gilt? Genau dann, wenn „keine“ gewählt ist und im Stufenmodell zuvor versichert bepreist
  // wurde. Eine Quelle für den Auswahl-Handler UND den Rücksetz-Effekt darunter.
  const entwurfRuecksetzungNoetig = (typ) => typ === "none" && !coverModel && entwurfVersichert.current;
  const handleSelectInsuranceType = (id) => {
    // Die Buchungssperre gilt ab dem Wechsel selbst, im selben Render wie die neue Auswahl. Der
    // Effekt startet die Rücksetzung erst nach diesem Render; ohne die Sperre hier war „Kostenpflichtig
    // buchen“ dazwischen kurz frei. Nur bei einem echten Wechsel — ohne Wechsel läuft der Effekt
    // nicht, und niemand löste die Sperre wieder.
    if (id !== insuranceType && entwurfRuecksetzungNoetig(id)) setEntwurfRuecksetzung(true);
    setInsuranceType(id);
    // Vorbelegung = voller Warenwert; im Stufenmodell in ganzen Euro, wie der Server ihn je Stufe nennt (E2).
    if (isInsuredType(id) && !insValueManual) setInsuranceValue(coverModel ? goodsValue : defaultInsuredValue(tariff, id));
  };
  // Antwort auf eine der beiden Pflichtfragen — ausschließlich true/false.
  const handleGoodsAnswer = (feld, wert) => {
    if (feld === "goodsAreNew") setGoodsAreNew(tristateAnswer(wert));
    else if (feld === "goodsAreFragile") setGoodsAreFragile(tristateAnswer(wert));
  };

  // Reprice-Request mit Seq-/Abort-Schutz: veraltete Antworten überschreiben den
  // State nie. Sendet insuranceType FLACH, keine Client-Preise (Backend-Vertrag).
  const runReprice = async (type, goodsNum, insNum, content) => {
    const seq = ++repriceSeq.current;
    if (repriceAbort.current) repriceAbort.current.abort();
    const ac = new AbortController(); repriceAbort.current = ac;
    setRepriceLoading(true); setRepriceError(""); setRepriceNotice(""); setPriceAcceptNotice("");
    try {
      // Deckungsbetragsmodell: höchstens vier Felder — der Server liest Sendung, Warenwert, Preis
      // und Selbstbeteiligung aus dem gespeicherten Angebot. Der Versicherungswert ist der Warenwert
      // (TG22 Paket B) und reist nur als Konsistenzwächter mit. Stufenmodell: der bisherige Körper,
      // ergänzt um die Angebotskennung, an der der Server den Vertrag erkennt.
      if (!coverModel && (type === "standard" || type === "premium")) entwurfVersichert.current = true;
      const r = await repriceInsurance(coverModel
        ? buildCoverRepricePayload({ offerId: tariff?.offerId, coverValue: coverValueNum, goodsAreNew, goodsAreFragile })
        : {
            ceShipmentId:        bookingData?.ceShipmentId,
            tariffId:            tariff?.id,
            shipperTariffId:     tariff?.shipper_tariff_id,
            insuranceType:       type,
            goodsValue:          goodsNum,
            extraInsuranceValue: insNum,
            contentDescription:  content,
            ...(tariff?.offerId ? { offerId: tariff.offerId } : {}),
          }, { signal: ac.signal });
      if (seq !== repriceSeq.current) return; // veraltet → ignorieren
      if (r.status === 401 || r.status === 403) { setRepriceLoading(false); return; } // zentraler Auth-Redirect
      let d = null; try { d = await r.json(); } catch { d = null; }
      // TG22 Paket B: auch während des Lesens kann eine Eingabe die Antwort überholt haben.
      if (seq !== repriceSeq.current) return;
      if (!r.ok) {
        setRepriceResult(null); setRepriceStale(true);
        // TG22 Paket B: ein VERBRAUCHTES Angebot heißt „es kann ein Auftrag bestehen" — kein
        // „neu berechnen", sondern der Weg in die Sendungsliste. Die Konfliktfläche ersetzt den
        // Bestellknopf; die Absicherung zeigt denselben Satz.
        if (d?.code === "OFFER_ALREADY_USED") {
          setRepriceError(OFFER_ALREADY_USED_TEXT);
          setConflict(OFFER_ALREADY_USED_TEXT);
          setRepriceLoading(false);
          return;
        }
        // TG22/TG23 Same-Day: die Abholung heute trägt nicht. Nichts bepreist, nichts beauftragt — die Fläche
        // ersetzt den Bestellknopf, und der Weg führt zu einem späteren Abholtag (neu berechnen). Den Satz
        // bestimmt die Art der Antwort.
        if (eigeneAbholungAbgelehnt(d)) { setRepriceError(""); setRepriceLoading(false); return; }
        if (d?.code === SAME_DAY_COLLECTION_UNAVAILABLE_CODE) {
          setRepriceError(sameDayUnavailableBookingText(d));
          setRecalcNotice(sameDayUnavailableBookingText(d));
          setRepriceLoading(false);
          return;
        }
        // TG22 Paket B: der Server sagt, dass es für diesen Warenwert keinen kaufbaren Zusatz gibt
        // (Grundabsicherung enthalten oder Höchstdeckung überschritten). Das ist KEIN Fehler: die
        // Aussage steht neutral an der Absicherung, nichts bleibt als „wird aktualisiert" stehen,
        // und gebucht wird ohne zusätzliche Transportabsicherung.
        const hinweis = coverModel ? coverRepriceNotice(d) : null;
        if (hinweis) {
          setRepriceStale(false); setRepriceNotice(hinweis);
          setRepriceLoading(false);
          return;
        }
        // TG22 Residential: die Art der Lieferadresse ist nicht (mehr) gebunden, oder der Preis hat sich
        // geändert und verlangt eine neue Bestätigung. Kein Dialog, keine Übernahme — zurück an die
        // Auswahl, die Optionen werden neu geladen.
        if (residentialRequired && (isRebindRequired(d) || isPriceInputsRequired(d))) {
          setRepriceError("");
          forderNeubindung(isRebindRequired(d) ? RESIDENTIAL_TEXT.rebind : RESIDENTIAL_TEXT.required);
          setRepriceLoading(false);
          return;
        }
        // 400 PRICE_INPUTS_MISSING: dieselbe Handlung wie bei der Buchung (utils/bookingErrors.mjs) — fehlt allein
        // die Art der Lieferadresse, neu wählen; sonst neu berechnen. Nie „Angaben zur Versicherung ungültig".
        const fehlendePreisangaben = preisangabenFehlenHandlung(d, { lieferadressartAbfragbar: residentialRequired });
        if (fehlendePreisangaben) {
          if (fehlendePreisangaben.aktion === "neubindung") {
            setRepriceError("");
            forderNeubindung(RESIDENTIAL_TEXT.required);
          } else {
            setRepriceError(fehlendePreisangaben.text);
            setRecalcNotice(fehlendePreisangaben.text);
          }
          setRepriceLoading(false);
          return;
        }
        // TG22 Paket A: eine versicherte Preisänderung mit beiden Serverbeträgen ist keine
        // Fehlermeldung, sondern eine Entscheidung des Kunden — derselbe Dialog wie bei der Buchung.
        const versicherteAenderung = coverModel && d?.code === "PRICE_CHANGED" ? insuredPriceChangeView(d, undefined) : null;
        if (versicherteAenderung && preisIstBestaetigbar(versicherteAenderung)) {
          setRepriceError(""); setPriceAcceptError("");
          setPriceChange(versicherteAenderung);
          setRepriceLoading(false);
          return;
        }
        // Paritätsaudit O1: ohne Deckungsmodell entscheidet zuerst der Code (bookingErrors.mjs), erst
        // danach die bisherige Kette nach Status.
        setRepriceError(coverModel ? coverRepriceErrorText(r.status, d) : (repriceFehlerText(d) || (
          r.status === 400 ? (asStr(d?.error) || "Die Angaben zur Versicherung sind ungültig.") :
          r.status === 409 ? "Der Preis hat sich geändert. Bitte aktualisieren Sie den Versicherungspreis." :
          r.status === 429 ? "Zu viele Anfragen. Bitte später erneut versuchen." :
          "Versicherungspreis konnte nicht bestätigt werden."
        )));
        setRepriceLoading(false);
        return;
      }
      setRepriceResult(d); setRepriceStale(false); setRepriceLoading(false);
    } catch (e) {
      if (e?.name === "AbortError") return;        // durch neueren Request ersetzt
      if (seq !== repriceSeq.current) return;
      setRepriceResult(null); setRepriceStale(true);
      setRepriceError("Versicherungspreis konnte nicht bestätigt werden.");
      setRepriceLoading(false);
    }
  };

  // Auto-Reprice bei Typwechsel oder Wertänderung (debounced 500 ms). Jede
  // Änderung markiert das letzte Ergebnis als veraltet → Buchung erst nach
  // frischem Reprice. contentDescription beeinflusst den Preis nicht und ist
  // bewusst NICHT in den Deps.
  //
  // TG22 Paket B — Race: JEDE relevante Änderung macht eine laufende Neubepreisung ungültig,
  // nicht erst der nächste Start nach 500 ms. Vorher konnte eine Antwort zu den ALTEN Werten
  // genau in dieser Debounce-Lücke eintreffen, `repriceStale` auf false setzen und den
  // Bestellknopf mit einem Preis freigeben, der zu den neuen Eingaben nicht gehört. Deshalb:
  // Sequenz hochzählen und abbrechen, bevor irgendetwas anderes passiert. Nur die Antwort des
  // jeweils neuesten Aufrufs darf Ergebnis und `repriceStale = false` setzen.
  useEffect(() => {
    repriceSeq.current++;
    if (repriceAbort.current) repriceAbort.current.abort();
    setRepriceLoading(false);
    setEntwurfRuecksetzung(false);
    if (insuranceType === "none") {
      setRepriceResult(null); setRepriceStale(false); setRepriceError(""); setRepriceNotice("");
      // JUM-06: der Entwurf trägt noch die Versicherung einer früheren Neubepreisung — einmal ohne
      // Versicherung neu bepreisen. Bis der Server das bestätigt, ist die Buchung gesperrt; scheitert
      // es, bleibt alles wie bisher (die Buchung prüft den Preis ohnehin serverseitig). Gesperrt ist
      // die Buchung schon seit dem Auswahl-Handler; hier wird die Sperre nur bestätigt.
      if (entwurfRuecksetzungNoetig(insuranceType)) {
        const seq = repriceSeq.current;
        const ac = new AbortController(); repriceAbort.current = ac;
        setEntwurfRuecksetzung(true);
        repriceInsurance({
          ceShipmentId:       bookingData?.ceShipmentId,
          tariffId:           tariff?.id,
          shipperTariffId:    tariff?.shipper_tariff_id,
          insuranceType:      "none",
          contentDescription,
          ...(tariff?.offerId ? { offerId: tariff.offerId } : {}),
        }, { signal: ac.signal })
          .then((r) => { if (seq === repriceSeq.current && r && r.ok) entwurfVersichert.current = false; })
          .catch(() => {})
          .finally(() => { if (seq === repriceSeq.current) setEntwurfRuecksetzung(false); });
      }
      return;
    }
    // TG22 Residential: vor der Bindung der Lieferadresse wird die Absicherung nicht bepreist — kein
    // Request. Wird die Wahl gebunden, läuft dieser Effekt erneut (Abhängigkeit unten).
    if (residentialBlocks) {
      setRepriceResult(null); setRepriceStale(false); setRepriceError(""); setRepriceNotice("");
      return;
    }
    setRepriceStale(true);
    // Zusätzliche Transportabsicherung: ohne beide Antworten zur Ware wird nicht bepreist —
    // der Anbieter bepreist genau diese Angaben, und eine fehlende ist keine.
    if (!insValid || !goodsAnswersValid) { setRepriceResult(null); return; }
    const id = setTimeout(() => runReprice(insuranceType, goodsValueNum, insuranceValueNum, contentDescription), 500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [insuranceType, goodsValue, insuranceValue, goodsAreNew, goodsAreFragile, residentialBlocks]);

  // Laufende Requests beim Unmount abbrechen.
  useEffect(() => () => { if (repriceAbort.current) repriceAbort.current.abort(); }, []);

  // Buchung bei versicherter Auswahl nur mit BESTÄTIGTEM Preis-View (Basis ODER
  // frischer Reprice). Identisch zum bisherigen Gate — jetzt aus der einen Quelle.
  const insuranceBlocksBooking = priceViewBlocksBooking(priceView);
  // P0: Abholfenster-Hydrierung blockiert die Buchung (nur Pickup) — laufend ODER Ladefehler.
  // Gemeinsame Wahrheit für Button-Deaktivierung (BookingActionModule) und doBook-Guard.
  const pickupHydrationBlocks = pickupWindowBlocksBooking({ serviceType: tariff?.serviceType, hydration: pickupHydration });

  // ── Zoll: Validierung (nur wenn Route zollpflichtig) ────────────────────────
  const customsRequired = modules.customs;
  const hsRequired = tariff?.hsTariffNumberRequired === true;

  // ── Zoll-Handelsrechnung: Statusautomat (GET/Upload/Delete) — nur bei
  // zollpflichtiger Route mit dem CE-Sendungshandle. Der Hook lädt den Status
  // einmal und hält present/absent/… vor. ──────────────────────────────────────
  const ci = useCommercialInvoice({ shipmentId: bookingData?.ceShipmentId, enabled: customsRequired });
  const commercialOnly = isCommercialOnly(customsExportReason); // „Commercial"/Verkauf → Handelsrechnung zwingend
  const docActive = ci.status === "present" || ci.status === "uploading" || ci.status === "deleting";
  // Effektiver Rechnungstyp: gewerblich ODER Dokument aktiv → commercial; sonst
  // die bewusste Nutzerpräferenz (Default proforma) via resolveInvoiceMode.
  const invoiceMode = docActive ? COMMERCIAL : resolveInvoiceMode(customsExportReason, customsInvoiceMode);

  // Radio-Wechsel: Proforma bei gewerblich (disabled) oder bei vorhandenem/aktivem
  // Dokument (H-Regel) NICHT still zulassen — stattdessen klarer Hinweis.
  const selectInvoiceMode = (m) => {
    if (m === PROFORMA) {
      if (commercialOnly) return;
      if (!canSelectProforma(customsExportReason, ci.status)) {
        setProformaBlockedHint("Entfernen Sie zuerst die hinterlegte Handelsrechnung, bevor Sie zur Proforma-Rechnung wechseln.");
        return;
      }
      setProformaBlockedHint(""); setCustomsInvoiceMode(PROFORMA);
    } else {
      setProformaBlockedHint(""); setCustomsInvoiceMode(COMMERCIAL);
    }
  };

  // Exportgrund-Wechsel persistiert die gespeicherte Präferenz gemäß Confidara-
  // Regel: gewerblich → commercial; Wechsel weg von gewerblich darf commercial
  // behalten (resolveInvoiceMode ist idempotent, sobald der Effekt gelaufen ist).
  useEffect(() => {
    setCustomsInvoiceMode((prev) => resolveInvoiceMode(customsExportReason, prev));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customsExportReason]);

  // Ein bestätigtes Dokument fixiert commercial (H-Regel): bleibt nach einem
  // späteren Delete erhalten, bis der Nutzer bewusst Proforma wählt.
  useEffect(() => {
    if (ci.status === "present") setCustomsInvoiceMode(COMMERCIAL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ci.status]);

  const intPos = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0; };
  const validateCustomsItem = (it) => {
    const e = {};
    if (!it.description.trim())                   e.description = "Warenbeschreibung erforderlich.";
    if (asPos(it.value) == null)                  e.value = "Warenwert größer als 0 erforderlich.";
    if (!intPos(it.quantity))                     e.quantity = "Ganze Zahl größer als 0.";
    if (asPos(it.netWeight) == null)              e.netWeight = "Gewicht größer als 0 erforderlich.";
    if (!it.originCountry)                        e.originCountry = "Ursprungsland erforderlich.";
    if (hsRequired && !it.hsTariffNumber.trim())  e.hsTariffNumber = "HS-Code erforderlich.";
    return e;
  };
  const customsItemErrors = customsItems.map(validateCustomsItem);
  const customsExportReasonError = customsRequired && !customsExportReason ? "Bitte wählen Sie einen Exportgrund." : "";
  // Optionales Rechnungsdatum: leer erlaubt; wenn gesetzt, exakt YYYY-MM-DD + echte
  // Kalendergültigkeit (spiegelt die Backend-Regel; <input type="date"> liefert i. d. R.
  // valide Werte, getippte/ungültige werden hier defensiv abgefangen). invoiceNumber/
  // -Remark sind reine Freitext-Optionalfelder ohne clientseitige Formatpflicht.
  const isValidISODate = (s) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  };
  // ── EINE Quelle fuer den customsData-Block ────────────────────────────────
  // Genutzt von der Buchung (/book) UND von der Gutschein-Vorschau (/cart-total).
  // Beide brauchen denselben Block: /cart/total bepreist den Zustand, den die Sendung BEIM
  // PROVIDER hat — ohne Zolldaten bleibt eine Drittlandsendung dort `missing_data`, der
  // Warenkorb unbepreist, und der Testgutschein hat nichts, worauf er sich beziehen koennte.
  //
  // Es wird NICHTS zusaetzlich erfasst: die Werte stammen unveraendert aus den bereits
  // ausgefuellten Zollfeldern dieser Seite. Bei EU/DE (customsRequired === false) liefert die
  // Funktion ein LEERES Objekt — der Payload beider Aufrufer ist dann byte-identisch zu vorher.
  const buildCustomsPayload = () => (customsRequired
    ? {
        customsData: {
          exportReason: customsExportReason,
          currency: "EUR",
          items: customsItems.map((it) => ({
            description:   it.description.trim(),
            quantity:      Number(it.quantity),
            netWeight:     Number(String(it.netWeight).replace(",", ".")),
            value:         Number(String(it.value).replace(",", ".")),
            originCountry: it.originCountry,
            unitOfMeasurement: it.unitOfMeasurement,
            ...(it.hsTariffNumber.trim() ? { hsTariffNumber: it.hsTariffNumber.trim() } : {}),
          })),
          // Rechnungs-Metadaten je nach internem Modus (KEIN invoiceMode-Key, KEIN
          // document/Upload-Key): Proforma sendet invoiceNumber/invoiceDate NICHT
          // (nur remarks), Commercial sendet Nummer (getrimmt) + Datum + remarks.
          // Der Helper laesst leere Werte weg (kein "" / kein null).
          ...buildCustomsInvoiceMeta({
            invoiceNumber: invoiceMode === COMMERCIAL ? customsInvoiceNumber : "",
            invoiceDate:   invoiceMode === COMMERCIAL ? customsInvoiceDate : "",
            invoiceRemark: customsInvoiceRemark,
          }),
        },
      }
    : {});

  // Rechnungsnummer/-datum sind NUR im commercial-Modus sichtbar UND dann Pflicht.
  // In proforma keine Zusatzpflicht (Felder sind ausgeblendet).
  const commercialActive = customsRequired && invoiceMode === COMMERCIAL;
  const invoiceNumberError = commercialActive && !customsInvoiceNumber.trim()
    ? "Bitte geben Sie die Rechnungsnummer an." : "";
  const invoiceDateTrim = customsInvoiceDate.trim();
  const invoiceDateValid = invoiceDateTrim !== "" && isValidISODate(invoiceDateTrim);
  const customsInvoiceDateError = commercialActive
    ? (!invoiceDateTrim
        ? "Bitte geben Sie das Rechnungsdatum an."
        : !invoiceDateValid ? "Bitte ein gültiges Datum (Format TT.MM.JJJJ) wählen." : "")
    : "";
  // ── A. Fachliche Zollrechnungs-Metadaten (dokument-UNABHÄNGIG) ──────────────
  // Die Handelsrechnungs-PDF ist optional; der Dokumentstatus ist NICHT Teil der
  // fachlichen Gültigkeit. Proforma stellt keine Zusatzpflicht, commercial
  // verlangt Rechnungsnummer + gültiges Datum (die PDF darf fehlen).
  const customsInvoiceMetaValid = customsInvoiceFieldsValid({
    mode: invoiceMode, invoiceNumber: customsInvoiceNumber, invoiceDateValid,
  });
  // ── B. Optionale Dokument-MUTATION (Upload/Löschen läuft) ───────────────────
  // Nur eine tatsächlich laufende Mutation schützt kurzfristig gegen einen Race
  // (Doppel-Submit während Upload/Löschen). Nur im commercial-Modus möglich →
  // Proforma wird nie durch einen Dokumentstatus blockiert. Initiales Loading
  // (idle/checking) und ein Statusfehler (error) blockieren bewusst NICHT.
  const commercialInvoiceBusy = commercialActive && commercialInvoiceMutationBusy(ci.status);
  const customsInvoiceBusyMessage =
    ci.status === "uploading" ? "Die Handelsrechnung wird noch hochgeladen. Bitte warten Sie einen Moment." :
    ci.status === "deleting"  ? "Die Handelsrechnung wird noch entfernt. Bitte warten Sie einen Moment." :
    "";
  // Fachliche Zollformular-Gültigkeit (A): Exportgrund + Warenpositionen (inkl.
  // HS-Code, wenn tarifbedingt erforderlich) + Rechnungsmetadaten. KEIN
  // Dokumentstatus. Die kurzfristige Mutations-Sperre (B) ist bewusst getrennt.
  const customsFieldsValid = !customsRequired || (
    !customsExportReasonError &&
    customsItems.length >= 1 &&
    customsItemErrors.every(e => Object.keys(e).length === 0) &&
    customsInvoiceMetaValid
  );
  const customsValid = customsFieldsValid && !commercialInvoiceBusy;

  // EINE gemeinsame Quelle mit dem Preisrechner (utils/newShipmentForm.mjs).
  // Diese Funktion trug bis hierher eine EIGENE Feldliste — und in ihr fehlte `state`.
  // Ergebnis live: die Oberfläche zeigte „New York", /calculate-price sendete state:"NY",
  // der Vorgang trug r_state bis hierher, und /book bekam ihn trotzdem nicht.
  const buildParty = (p) => buildPartyPayload(bookingData?.form, p);

  const fmtAddr = (p) => {
    const f = bookingData?.form || {};
    const parts = [];
    if (f[`${p}_company`])  parts.push(f[`${p}_company`]);
    // Die Kontaktperson aus den strukturierten Feldern; für einen fortgesetzten
    // Altvorgang bleibt der gespeicherte Gesamtname die Rückfallanzeige. Zerlegt wird
    // er nirgends — hier wird nur gelesen, was vorliegt.
    const person = [f[`${p}_firstName`], f[`${p}_lastName`]].filter(Boolean).join(" ");
    parts.push(person || f[`${p}_fullName`]);
    parts.push(f[`${p}_street`]);
    if (f[`${p}_addition`]) parts.push(f[`${p}_addition`]);
    const zipCity = [f[`${p}_zip`], f[`${p}_city`]].filter(Boolean).join(" ");
    if (zipCity) parts.push(zipCity);
    const cName = countries.find(c => c.code === f[`${p}_country`])?.name || f[`${p}_country`];
    parts.push(cName);
    return parts.filter(Boolean).join(", ");
  };

  // Warten auf einen Buchungsplatz: Verlässt der Kunde die Seite, wird nichts mehr gesendet. Ändert er währenddessen eine
  // Angabe oder nimmt eine Bestätigung zurück, endet das Warten — gesendet würde sonst der Stand von vor der Änderung.
  useEffect(() => () => { warteRef.current?.verlassen(); }, []);
  const beendeWarten = () => { setWartenEndet(true); warteRef.current?.beenden(); };
  // Solange die Buchung wartet oder läuft, fragt der Browser vor dem Schließen oder Neuladen nach. Wer trotzdem geht:
  // eine wartende Buchung wird nicht gesendet; eine laufende führt der Server zu Ende, sie steht unter „Sendungen".
  useEffect(() => {
    if (!loading) return undefined;
    const warnen = (e) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warnen);
    return () => window.removeEventListener("beforeunload", warnen);
  }, [loading]);
  useEffect(() => { warteRef.current?.beenden(); },
    [agbAccepted, prohibitedGoodsAccepted, insuranceType, insuranceValue, goodsAreNew, goodsAreFragile, ownPickupBestaetigt]);

  const doBook = async (optionen) => {
    if (!agbAccepted) return;
    // TG22 Golden Offer Contract: eine offene Preisänderung sperrt die Buchung. Weiter bucht nur die
    // bewusste Bestätigung im Dialog („Zum neuen Preis fortfahren"), die sie im selben Zug schließt —
    // ein Klick auf den Bestellknopf trägt diese Kennung nie.
    if (priceChange && optionen?.nachPreisbestaetigung !== true) return;
    // Legal-Buchungsschranke: solange der Kontext lädt oder nicht auslieferbar ist, wird nicht
    // bestellt. Rein defensiv — der Bestellknopf ist ohnehin deaktiviert. KEIN Rückfall auf die
    // statischen AGB-Seiten: bei aktiver Schranke ist die versionierte Fassung die einzige,
    // die serverseitig als Nachweis entsteht.
    if (legalBlocksBooking) return;
    // Während einer laufenden Gutscheinprüfung nicht buchen: der angezeigte Betrag steht
    // in diesem Moment nicht fest. Rein defensiv — der Bestellknopf ist ohnehin deaktiviert.
    if (voucherChecking) return;
    // Ausschlussgüter-Bestätigung ist Pflicht — zweite Sicherung gegen einen
    // programmatisch ausgelösten Submit (der Buchen-Button ist zusätzlich
    // deaktiviert). Fehlt sie, klare, an der Checkbox aria-verknüpfte Meldung.
    if (!prohibitedGoodsAccepted) {
      setProhibitedShowError(true);
      return;
    }
    // Eigene UPS-Tagesabholung: ohne die ausdrückliche Bestätigung für genau diesen Stand entsteht kein Request. Ein noch
    // offener Übergabewunsch gehört in Schritt 1.
    if (uebergabeWunsch) { setStep(1); setError(OWN_PICKUP_TEXT.choose); return; }
    if (isOwnPickupTariff(tariff) && !uebergabeBestaetigt) {
      setOwnPickupConfirmError(OWN_PICKUP_TEXT.confirmMissing);
      document.getElementById("own-pickup-bestaetigung")?.focus();
      return;
    }
    // Abholzeitfenster: nicht buchen, solange das gespeicherte Fenster noch geladen
    // wird ODER ein Ladefehler vorliegt (kein unbemerktes Buchen mit einem anderen
    // als dem angezeigten Fenster). Nur Pickup betroffen; der finale /book bleibt
    // zusätzlich der autoritative fail-closed Gate (409 PICKUP_WINDOW_CHANGED).
    if (pickupHydrationBlocks) {
      setError(pickupHydration.error
        ? "Das gespeicherte Abholzeitfenster konnte nicht geladen werden. Bitte laden Sie es erneut."
        : "Das Abholzeitfenster wird noch geladen. Bitte einen Moment warten.");
      return;
    }
    // Zweite Hälfte der Absicherung für die Zusatzempfänger (erste ist goToStep2).
    // Das Backend lehnt eine ungültige Adresse ohnehin VOR der Buchung ab; hier
    // wird der Kunde zurück zu Schritt 1 geführt, wo das Feld sichtbar ist.
    if (!shipmentEmailsValid) {
      setEmailShowErrors(true);
      setStep(1);
      setError("Bitte prüfen Sie die zusätzliche E-Mail-Adresse, bevor Sie buchen.");
      zurZusatzadresse();
      return;
    }
    // Referenzauftrag 2026-11-05 (B5): eine Referenz, die die Buchungsschranke ablehnen würde (über 35 Zeichen,
    // < >), wird nicht mehr still gekürzt — ohne Korrektur entsteht KEIN Request. Zurück an das Feld.
    if (referenzProblem) {
      setReferenceError(referenzProblem.message);
      setStep(1);
      setError("Bitte prüfen Sie die Referenznummer, bevor Sie buchen.");
      zumOptionsfeld("booking-reference");
      return;
    }
    // TG22 Residential — zweite Hälfte der doppelten Absicherung (die erste ist das Weiter-Gate):
    // ohne gebundene Art der Lieferadresse entsteht KEIN Request. Zurück an die Auswahl.
    if (residentialBlocks) {
      setStep(1);
      setError(RESIDENTIAL_TEXT.required);
      return;
    }
    // TG124: ohne gewählten DPD-Abgabe-Paketshop entsteht KEIN Request. Zurück an die Auswahl (Schritt 1).
    if (dropoffShopBlocks) {
      setStep(1);
      setError("Bitte wählen Sie einen DPD-Paketshop für die Abgabe, bevor Sie buchen.");
      return;
    }
    // Bei versicherter Auswahl nur mit frischem, gültigem Reprice buchen (die
    // exakt gerepricte Auswahl wird gebucht — nie ein veralteter Stand).
    // Zusätzliche Transportabsicherung: ohne beide Antworten zur Ware keine Buchung. Eigene
    // Bedingung vor dem unveränderten Preis-Gate darunter — der Kunde soll lesen, WAS fehlt,
    // nicht nur, dass der Preis nicht bestätigt ist.
    if (isInsured && !goodsAnswersValid) {
      setInsShowErrors(true);
      setError(COVER_INSURANCE_TEXT.answersMissing);
      return;
    }
    if (isInsured && (repriceStale || !repriceResult || repriceLoading || !insValid)) {
      // Falls die Ursache ein leerer/ungültiger Wert ist: den Feldfehler
      // sichtbar machen, damit der Kunde auf Schritt 1 sieht, WAS fehlt.
      // Die Gate-Bedingung selbst ist unverändert.
      if (!insValid) setInsShowErrors(true);
      setError("Bitte aktualisieren Sie den Versicherungspreis, bevor Sie buchen.");
      return;
    }
    // Bei zollpflichtiger Sendung erst buchen, wenn die FACHLICHEN Zollangaben
    // vollständig sind (dieselbe zentrale Regel wie das Weiter-Gate). Der optionale
    // Dokumentstatus (PDF) ist NICHT Teil dieser Prüfung; nur eine tatsächlich
    // laufende Upload-/Löschmutation schützt kurzfristig gegen einen Race. Gilt auch
    // bei direktem Funktionsaufruf → kein /book-Request.
    if (customsRequired && !customsValid) {
      setCustomsShowErrors(true);
      setError(
        commercialInvoiceBusy
          ? customsInvoiceBusyMessage
          : "Bitte vervollständigen Sie die Angaben zum Wareninhalt."
      );
      return;
    }
    setError(""); setConflict(""); setAddressError(""); setRecalcNotice(""); setInventoryNotice(null); setCreditNotice(""); setPriceAcceptNotice(""); setProfileHint(""); setBillingModeHint(""); setLoading(true);
    try {
      warteRef.current = wartesteuerung();
      const startadresse = window.location.pathname;
      // Gab es den Entwurf beim Laden nicht, kann er inzwischen mit der gespeicherten Auswahl zurück sein (Buchung vor der
      // Bestellung zurückgenommen). Dann zeigt die Seite sie, und der Kunde entscheidet.
      if (tariff?.serviceType === "pickup" && !(await pickupAnzeigeGilt())) {
        setError("Ihr Abholzeitfenster wurde neu geladen. Es wurde noch nichts gebucht. Bitte prüfen Sie die Zeit und buchen Sie dann.");
        setLoading(false);
        return;
      }
      // Erst muss der Entwurf das gewählte Abholzeitfenster tragen; sonst wird nicht gebucht. Meist steht es längst,
      // dann geht hier keine Anfrage hinaus. 404: der Entwurf ist kein Entwurf mehr (etwa in einem anderen Fenster
      // gebucht) — was dann gilt, sagt die Antwort der Buchung, nicht das Speichern.
      if (tariff?.serviceType === "pickup" && !(await pickupSaver.sofort()) && pickupSaver.letzterStatus !== 404) {
        setError(navigator.onLine === false ? BOOK_FEHLER.KEINE_VERBINDUNG : BOOK_FEHLER.ABHOLFENSTER_NICHT_GESPEICHERT);
        setLoading(false);
        return;
      }
      // Das Fenster, das der Kunde sieht — dieselbe Quelle wie die Zusammenfassung. Der Server bucht genau dieses.
      const gezeigtesAbholfenster = pickupWindowForBooking(tariff, pickupWindow);
      // /book erwartet insuranceSelection VERSCHACHTELT (nicht wie /reprice flach).
      // confirmedTotalGross ist reines Drift-Gate (nie Preisquelle) — nur bei
      // Standard/Premium senden. Für "none" nur { type: "none" }.
      // Zusätzliche Transportabsicherung: `transit_cover` mit denselben Angaben wie bei der
      // Neubepreisung und dem dort bestätigten Gesamtbetrag. Der Server bucht ausschließlich
      // die an das Angebot gebundene Auswahl; die Werte hier sind ein Konsistenzwächter.
      const insurancePayload = isInsured && coverModel
        ? buildCoverBookInsurancePayload({ coverValue: coverValueNum, goodsAreNew, goodsAreFragile, repriceResult })
        : isInsured
        ? {
            insuranceSelection: {
              type:               repriceResult?.selectedInsurance || insuranceType,
              value:              insuranceValueNum, // → extra_insurance_value
              goodsValue:         goodsValueNum,     // → details.value_amount
              contentDescription,
            },
            confirmedTotalGross: repriceResult?.totals?.customerTotalGross,
          }
        : { insuranceSelection: { type: "none" } };
      // customsData NUR bei zollpflichtiger Route (Backend-Vertrag). Sonst bleibt
      // der bestehende Payload unverändert (EU/DE ohne customsData).
      // Gebaut vom gemeinsamen Erbauer — dieselbe Quelle wie die Gutschein-Vorschau.
      const customsPayload = buildCustomsPayload();
      // EINE Anfrage. Erneut gesendet wird sie nur, wenn der Server nachweislich nichts beauftragt hat, weil gerade
      // kein Buchungsplatz frei war — Regel, Grenzen und Begründung: utils/bookingQueue.mjs.
      const sendeBuchung = async () => {
        const r = await apiFetch(`/api/jumingo/book`, {
          // 150 s: die serverseitige /book-Kette spricht den Provider mehrfach
          // (Rates + PUT + cart/total + Order) mit Einzeltimeouts von in Summe
          // deutlich über 100 s. Ein kürzeres Clientlimit würde eine noch
          // laufende, gültige Buchung als Fehler anzeigen. Nach einem Timeout wird
          // NIE erneut gesendet — er heißt hier „Ausgang unbekannt" (mapBookThrownError).
          method: "POST", auth: true, timeoutMs: 150000,
          body: JSON.stringify({
            // Der CE-Sendungshandle — die Providerreferenz löst der Server selbst auf.
            ceShipmentId:    bookingData?.ceShipmentId,
            // Die providerneutrale Angebotskennung. SIE bestimmt serverseitig, ueber wen
            // gebucht wird — der Server schlaegt Provider und Tarif dazu selbst nach. Sie
            // sagt fuer sich genommen nichts aus: kein Provider, kein Preis, kein Tarif.
            //
            // `tariffId`/`shipperTariffId` bleiben unveraendert daneben stehen. Sie WAEHLEN
            // nichts mehr aus, sie stimmen nur zu: der Server vergleicht sie gegen seinen
            // eigenen Datensatz und lehnt bei Abweichung ab. Fehlt die Kennung (ein Angebot
            // aus einem aelteren Bundle), laeuft alles exakt wie bisher.
            offerId:         tariff?.offerId,
            tariffId:        tariff?.id,
            shipperTariffId: tariff?.shipper_tariff_id,
            // F3: Bei bewusst bestätigter Preisänderung (nur none-Pfad) den neuen
            // Serverpreis als price_final senden — sonst der ursprüngliche
            // Tarifpreis. Der Versicherungspfad nutzt weiterhin tariff.finalPrice
            // (Drift-Gate dort ist confirmedTotalGross, unverändert).
            price_final:     (!isInsured && confirmedFinalPriceRef.current != null)
                               ? confirmedFinalPriceRef.current
                               : tariff?.finalPrice,
            sender:          buildParty("s"),
            recipient:       buildParty("r"),
            weight:          bookingData?.form?.weight,
            // `content` bleibt unveränderter Teil des /book-Payloads. Das wirkungs-
            // lose Eingabefeld wurde aus „Sendungsdetails" entfernt; der State
            // `form.content` bleibt bewusst intern bestehen (Default "") und dient
            // weiterhin als Fallback der Versicherungs-Inhaltsbeschreibung
            // (contentDescription). Kein neu erzeugter content-Wert in diesem Slice.
            //
            // AUSNAHME seit TG-7: verlangt das Angebot die vorab erhobenen Angaben, wird
            // das Feld GAR NICHT gesendet — dort liest der Server es nicht als Beschreibung,
            // sondern als Behauptung über die eingefrorene Inhaltsangabe. Die Regel und ihre
            // Begründung stehen in utils/shipmentDeclarations.mjs, nicht hier.
            ...bookingContentPayload(form.content, noetigeAdressangaben),
            // Optionale Referenznummer nur senden, wenn die Option aktiv ist UND
            // nach trim ein Wert vorliegt → leerer Fall lässt den bestehenden
            // Payload unverändert. Der Schalter ist damit die einzige Stelle, an
            // der ein noch im Formular liegender Wert wirksam wird.
            ...(referenceEnabled && form.reference.trim() ? { referenceNumber: form.reference.trim() } : {}),
            // Optionale Zusatzempfänger — nur bei aktiver Option und befülltem Feld.
            // Gesendet wird die Adresse selbst, NICHT der Schalterzustand: eine
            // vorhandene Adresse IST die Aktivierung (so der Backendvertrag).
            ...buildShipmentEmailPayload({
              trackingEmailEnabled, trackingEmail,
              labelTrackingEmailEnabled: effectiveLabelTrackingEmailEnabled, labelTrackingEmail,
            }),
            // Eigene Lieferscheinnummer — nur wenn das Feld überhaupt sichtbar war und
            // etwas darinsteht. Ein unsichtbarer Restwert wird nie mitgebucht. Der Wert
            // geht ausschließlich in die lokale Sendung, nie an den Provider.
            ...(showExternalDeliveryNote && externalDeliveryNoteNumber.trim()
              ? { externalDeliveryNoteNumber: externalDeliveryNoteNumber.trim() } : {}),
            // Labeldruckformat — reiner Fulfillment-Parameter ohne Preis-/Drift-Einfluss.
            // TG22 Paket B: NUR, wenn dieses Angebot eine Formatwahl anbietet und der Wert eine
            // seiner Optionen ist (utils/labelFormatOptions.mjs). Sonst fehlt das Feld ganz.
            ...labelFormatBookPayload(tariff, labelFormat),
            ...(gezeigtesAbholfenster ? { pickupWindow: gezeigtesAbholfenster } : {}),
            // Gutschein: NUR der Code, und nur wenn er serverseitig bestätigt wurde. Es werden
            // ausdrücklich KEINE Beträge, Prozentwerte oder Rabatthöhen mitgesendet — der Server
            // ignorierte sie ohnehin und prüft den Gutschein unmittelbar vor der Bestellung
            // erneut vollständig gegen den Provider. Der Code ist ein Wunsch, keine Zusage.
            ...(voucherApplied && voucher.code ? { voucherCode: voucher.code } : {}),
            // Legal-Buchungsschranke: NUR bei aktiver Schranke entstehen hier Felder — der
            // gesehene Setschlüssel und die beiden Bestätigungen. Ist die Schranke aus (Standard),
            // bleibt das Objekt leer und der Payload exakt der bisherige. Gesendet wird weder ein
            // Zeitpunkt noch eine Dokument-ID: beides bestimmt der Server.
            ...legalBookingPayload(legalContext, { agbAccepted, prohibitedGoodsAccepted }),
            // TG22 Residential: für ein Angebot mit Art der Lieferadresse der Preisstand (Pflicht) und die
            // gebundene Wahl als reiner Konsistenzwächter — nie ein Wert aus dem Sendungsformular. Steht
            // VOR der Absicherung: deren bestätigter Preisstand aus der Neubepreisung gilt dann.
            ...residentialBookPayload(tariff),
            // Eigene UPS-Tagesabholung: die eine Bestätigung (Fassung und Ja) — gespeichert und geprüft wird sie am Server.
            ...(isOwnPickupTariff(tariff) && !ownPickup.confirmed ? ownPickupConfirmationPayload(ownPickup) : {}),
            // TG124: der serverseitig zu bindende Abgabe-Paketshop — nur bei Bedarf + gültiger Auswahl.
            ...dropoffParcelShopBookPayload(tariff, selectedDropoffShop, dropoffSupportsShopSearch),
            ...insurancePayload,
            ...customsPayload,
          }),
        });
        // Body defensiv lesen: leerer Body oder eine HTML-Fehlerseite (Proxy/502)
        // warf hier früher einen rohen JSON-Parserfehler bis ins Kundenbanner.
        let d = null;
        try { d = await r.json(); } catch { d = null; }
        return { r, d };
      };
      const { r, d, ende } = await bucheSobaldPlatzFrei(sendeBuchung, {
        steuerung: warteRef.current,
        onPhase: (phase) => setWartet(phase === "wartet"),
        online: () => navigator.onLine !== false,
        nochDa: () => window.location.pathname === startadresse,
      });
      setWartet(false); setWartenEndet(false);
      if (ende === "verlassen") return;
      if (ende === "beendet" || ende === "ohneVerbindung") {
        setError(ende === "beendet" ? BOOK_FEHLER.WARTEN_BEENDET : BOOK_FEHLER.KEINE_VERBINDUNG);
        setLoading(false);
        return;
      }
      // Serverseitiger Zollrechnungs-Guard (stabile Codes, statusunabhängig). Zurück
      // zum Customs-/Übersichtsschritt, Felder markieren, KEIN Auto-Retry/-Upload/
      // -Delete/-Book. Bei DOCUMENT_REQUIRED/MODE_CONFLICT genau EIN kontrollierter GET.
      // Zoll-EORI fehlt: zurück an den Zollabschnitt, wo die Nummer direkt erfasst und
      // über die bestehende Profil-API gespeichert werden kann. Bewusst KEIN Sprung in
      // die Kontoeinstellungen — der Vorgang lebt nur im Arbeitsspeicher und wäre weg.
      // Ebenso bewusst NICHT im Adressen- oder Preiszweig: deren Handlungsanweisung
      // („Preise neu berechnen") repariert hier nichts.
      // Die Bestätigung der eigenen UPS-Tagesabholung fehlt oder gilt für einen älteren Stand: nichts gebucht, erneut
      // bestätigen. Der Stand wird dabei neu gelesen.
      if (d?.code === OWN_PICKUP_CONFIRMATION_CODE) {
        setOwnPickupBestaetigt(null);
        setOwnPickupConfirmError(ownPickupErrorText(r.status, d));
        setOwnPickupRound((n) => n + 1);
        setLoading(false);
        return;
      }
      if (d?.code === "EORI_REQUIRED") {
        setLoading(false);
        setEoriRequired(true);
        setStep(1);
        setError(typeof d.error === "string" && d.error.trim() ? d.error.trim() : "");
        return;
      }
      if (d?.code && COMMERCIAL_INVOICE_BOOK_ERRORS[d.code]) {
        setLoading(false);
        setStep(1);
        setCustomsShowErrors(true);
        setError(COMMERCIAL_INVOICE_BOOK_ERRORS[d.code]);
        if (d.code === "COMMERCIAL_INVOICE_METADATA_INCOMPLETE"
          || d.code === "COMMERCIAL_INVOICE_METADATA_REQUIRED"
          || d.code === "COMMERCIAL_INVOICE_DOCUMENT_REQUIRED") {
          setCustomsInvoiceMode(COMMERCIAL); // commercial erzwingen/erhalten
        }
        if (d.code === "COMMERCIAL_INVOICE_DOCUMENT_REQUIRED"
          || d.code === "COMMERCIAL_INVOICE_MODE_CONFLICT") {
          ci.refreshStatus(); // genau EIN GET; present-Effekt setzt danach ggf. commercial
        }
        return;
      }
      // ─── CE-19: OFFENER AUSGANG — muss VOR allem anderen abgefangen werden ───────────
      // Das ist der schwerste Befund des Pakets, und er ist ein ERFOLGSpfad-Problem:
      // Transglobal beantwortet einen mehrdeutigen oder klärungspflichtigen Ausgang mit
      // `202 BOOKING_PENDING`. Ein 202 hat `r.ok === true` und einen lesbaren Objektbody —
      // er lief damit an JEDEM Fehlerzweig vorbei bis zur Erfolgszuweisung ganz unten und
      // zeigte dem Kunden den ERFOLGSBILDSCHIRM für eine Buchung, deren Ausgang niemand
      // kennt. Weder `if (!r.ok)` noch die 409-/400-Zweige konnten ihn je sehen.
      //
      // (Der Aufruf der Erfolgszuweisung wird hier bewusst NICHT als Literal genannt: die
      // zugehörige Prüfung misst die Reihenfolge über indexOf auf genau diesem Namen, und
      // ein Kommentar oberhalb der echten Stelle würde ihren Messpunkt verschieben — die
      // im Projekt bereits belegte Falle.)
      //
      // Der Zustand wird als `conflict` gesetzt, nicht als `error`: nur der Konfliktzweig
      // ERSETZT den Buchen-Button durch „Zu meinen Sendungen". Der Kunde kann die Buchung
      // damit strukturell nicht erneut absenden — und genau darauf kommt es an, weil beim
      // Anbieter unter Umständen bereits eine echte, kostenpflichtige Sendung liegt.
      // Ein blosser Hinweistext liesse den Knopf stehen.
      //
      // `clearFlow()` wird bewusst NICHT gerufen: der Vorgang ist nicht abgeschlossen.
      if (istOffenerAusgang(r.status, d)) {
        setConflict(BOOK_FEHLER.PRUEFUNG_LAEUFT.message);
        setLoading(false);
        return;
      }
      if (r.status === 409) {
        // P0 — Abholzeitfenster-Drift: das gespeicherte individuelle Fenster ist
        // gegen den frischen Tarif nicht mehr gültig. Eigener Code (NICHT Duplikat/
        // Preis) → Spezialdialog mit den neuen verfügbaren Grenzen; Buchung gestoppt,
        // das Fenster wird NICHT still überschrieben. Erst nach bewusster Bestätigung
        // wird der Wunsch verworfen (NULL/NULL) und eine erneute Buchung erlaubt.
        // Paket 4-B — Fassungswechsel zwischen Anzeige und Bestellung. Eigener Pfad, bewusst
        // VOR allen anderen 409-Zweigen: er darf niemals im Duplikat-, Preisdrift- oder
        // Versicherungszweig landen, denn deren Handlungsanweisungen („Zu meinen Sendungen",
        // „Preis aktualisieren") reparieren hier nichts. Es wird NICHT automatisch erneut
        // gebucht — der Kunde muss die neue Fassung sehen und selbst erneut bestätigen.
        if (isLegalSetChanged(r.status, d)) {
          setAgbAccepted(false);
          setProhibitedGoodsAccepted(false);
          setProhibitedShowError(false);
          reloadLegalContext();          // neue Fassung holen und anzeigen
          setStep(2);                    // zurück an die Bestätigungsstelle
          setError(LEGAL_SET_CHANGED_TEXT);
          setLoading(false);
          return;
        }
        if (d?.code === "PICKUP_WINDOW_CHANGED") {
          setPickupWindowChanged({
            availableFrom: d.availableFrom,
            availableUntil: d.availableUntil,
            minimumMinutes: d.minimumMinutes,
            adjustable: d.adjustable,
          });
          setLoading(false);
          return;
        }
        // F3 — Preisdrift OHNE Versicherung: zuerst und getrennt von Duplikat-/
        // Versicherungskonflikten abfangen. Nur dieser Konflikt trägt den Code
        // "PRICE_CHANGED" (Duplikate/Versicherungsdrift tun das nicht) → sauber
        // unterscheidbar, kein Duplikat-Text. Öffnet den Preisdrift-Dialog.
        // Welche der drei Antwortformen vorliegt, entscheidet der KÖRPER — nie ein
        // Requestfeld. Ohne bestätigbares Preispaar entsteht kein Vergleich und kein
        // Bestätigungsknopf, sondern der neutrale Hinweis mit Neuberechnung; sonst bleibt
        // der bestehende Bestätigungsweg Zeile für Zeile derselbe. Begründung in
        // utils/priceChangeView.mjs.
        // TG22 Residential — VOR dem Preisänderungs- und dem Absicherungszweig: für ein Angebot mit Art
        // der Lieferadresse gibt es bei einer Preisänderung keine Übernahme, und eine fehlende oder
        // veraltete Bindung repariert keine Neubepreisung. Zurück an die Auswahl; Optionen neu laden.
        if (eigeneAbholungAbgelehnt(d)) { setLoading(false); return; }
        if (residentialRequired && (isRebindRequired(d) || isPriceInputsRequired(d)
            || d?.code === "PRICE_CONFIRMATION_REQUIRED" || d?.code === "OFFER_PRICE_CONFLICT" || d?.code === OWN_PICKUP_CHANGED_CODE
            || (d?.code === "SHIPMENT_DECLARATIONS_MISMATCH" && Array.isArray(d?.fields)
                && d.fields.includes("deliveryIsResidential")))) {
          forderNeubindung(isRebindRequired(d) ? RESIDENTIAL_TEXT.rebind
            : isPriceInputsRequired(d) ? RESIDENTIAL_TEXT.required : RESIDENTIAL_TEXT.reconfirm);
          setLoading(false);
          return;
        }
        if (d?.code === "PRICE_CHANGED") {
          // Versicherte Buchung mit Deckungsbetrag: der Server nennt den neuen GESAMTbetrag,
          // der bisherige steht in der letzten Neubepreisung. „Fortfahren" bepreist und bindet
          // dann neu, statt dieselbe Anfrage erneut zu senden (utils/coverInsuranceView.mjs).
          if (isInsured && coverModel) {
            setPriceAcceptError("");
            setPriceChange(insuredPriceChangeView(d, repriceResult?.totals?.customerTotalGross));
            setLoading(false);
            return;
          }
          setPriceChange(priceChangeAnsicht(d));
          setLoading(false);
          return;
        }
        // ─── CE-19: 409-Codes, die NICHT „bereits verarbeitet" bedeuten ───────────────
        // `OFFER_NOT_BOOKABLE`, `BOOKING_FAILED` und `BOOKING_IN_PROGRESS` fielen bisher
        // in den Sammelzweig ganz unten und bekamen den Text „Diese Sendung wurde bereits
        // verarbeitet" — bei `OFFER_NOT_BOOKABLE` eine falsche Ursache UND eine falsche
        // Handlung: es wurde gerade NICHTS beauftragt, und die richtige Handlung ist neu
        // berechnen. Bei versicherter Buchung landeten sie sogar im Reprice-Zweig darunter
        // und forderten eine Versicherungsaktualisierung, die nichts repariert.
        // Der Zweig steht deshalb VOR beiden.
        //
        // ─── TG-7: „nichts beauftragt" bekommt die Handlung „neu berechnen" ──────────
        // `BOOKING_IN_PROGRESS` bleibt im Konfliktzweig: dort LÄUFT eine Buchung, und
        // die Sendungsliste ist genau der richtige Ort. Die übrigen Codes dieser Klasse
        // (Angebot nicht mehr buchbar, sauber gescheitert, bereits verwendet, passt
        // nicht zu den Daten, abweichende oder fehlende Sendungsangaben) haben nichts
        // ausgelöst — sie führen zur Neuberechnung. Welche Codes das sind, sagt
        // `bookingErrors.mjs`; hier steht keine zweite Liste.
        // Paket F: der Buchungsrahmen des Kontos ist ausgeschöpft (409 CREDIT_LIMIT_EXCEEDED). Es wurde
        // nichts beauftragt und nichts berechnet; die Handlung ist weder „Sendungsliste" noch „neu
        // berechnen", sondern offene Rechnungen begleichen (oder ein höherer Rahmen). Der Text entsteht
        // aus den Beträgen der Antwort. Die Buchungsseite bleibt stehen.
        if (isCreditLimitExceeded(d)) {
          setCreditNotice(creditLimitExceededText(d));
          setLoading(false);
          return;
        }
        if (d?.code === "BOOKING_IN_PROGRESS") {
          setConflict(mapBookRestError(r.status, d).message);
          setLoading(false);
          return;
        }
        // Buchungssicherheit: ein VERBRAUCHTES Angebot heißt, beim Anbieter liegt ein Auftrag oder
        // kann einer liegen (gebucht, unklarer Ausgang, klärungspflichtig). Kein erneuter Versuch,
        // keine Neuberechnung — die Konfliktfläche ersetzt den Bestellknopf durch „Zu meinen
        // Sendungen".
        if (d?.code === "OFFER_ALREADY_USED") {
          setConflict(mapBookRestError(r.status, d).message);
          setLoading(false);
          return;
        }
        if (fordertNeuberechnung(d)) {
          setRecalcNotice(mapBookRestError(r.status, d).message);
          setLoading(false);
          return;
        }
        // Paritätsaudit A4: ohne gültigen Abgabe-Paketshop beauftragt der Server nichts. Zurück an die
        // Shopauswahl wie beim clientseitigen Gate — VOR den Absicherungszweigen, eine Neubepreisung
        // löst das nicht, und VOR dem Sammelzweig, der „bereits verarbeitet“ behaupten würde.
        if (paketshopFehlt(r.status, d)) {
          setStep(1);
          setError(PARCELSHOP_REQUIRED_TEXT);
          setLoading(false);
          return;
        }
        // Lagerkonflikt: die Bestandsreservierung läuft VOR der Bestellung und ist gescheitert — nichts
        // beauftragt (utils/bookingErrors.mjs). Bis hierher lief dieser 409 in den Sammelzweig unten („bereits
        // verarbeitet", „Zu meinen Sendungen") oder bei versicherter Buchung in eine Neubepreisung, die nichts
        // löst. Deshalb VOR den Absicherungszweigen: Bestand bzw. Auftrag prüfen, danach neu berechnen.
        const lagerkonflikt = lagerkonfliktBeimBuchen(r.status, d, flowShipment?.inventoryContext?.orderId);
        if (lagerkonflikt) {
          setInventoryNotice(lagerkonflikt);
          setLoading(false);
          return;
        }
        // Final Bookability Closure: nichts beauftragt, dieselbe Buchung trägt später wieder (die Sendung
        // ist nach dem Hinterlegen der Handelsrechnung noch nicht versandbereit). Bis hierher lief dieser
        // 409 in den Sammelzweig ganz unten — „bereits verarbeitet" samt „Zu meinen Sendungen", wo nichts
        // steht — oder bei versicherter Buchung in eine Neubepreisung, die nichts repariert. Der Hinweis
        // lässt den Bestellknopf stehen.
        if (erlaubtSpaeterenVersuch(d)) {
          setError(mapBookRestError(r.status, d));
          setLoading(false);
          return;
        }
        // Zusätzliche Transportabsicherung: fehlende oder abweichende Bindung, fehlende
        // Betragsbestätigung oder nicht mehr verfügbare Absicherung. Die Auswahl bleibt
        // stehen — sie wird hier weder still verworfen noch still gebucht. Wo ein neuer Preis
        // die Ursache behebt, wird sofort neu bepreist; gebucht wird erst nach erneutem Klick.
        // Nur die Codes der Absicherung selbst — ein fremder 409 läuft weiter unten.
        if (isInsured && coverModel && isCoverBookError(d)) {
          setRepriceResult(null); setRepriceStale(true);
          setError(coverBookErrorText(d));
          if (coverBookErrorRequiresReprice(d) && insValid && goodsAnswersValid) {
            runReprice(insuranceType, goodsValueNum, insuranceValueNum, contentDescription);
          }
          setLoading(false);
          return;
        }
        // Bei versicherter Buchung deutet 409 auf Preis-Drift → Reprice erzwingen
        // (auf der Seite bleiben). Ohne Versicherung bleibt das bisherige
        // Duplikat-Verhalten (Sendung bereits verarbeitet) unverändert.
        if (isInsured) {
          setRepriceResult(null); setRepriceStale(true);
          setError(asStr(d?.error) || "Der Preis hat sich geändert. Bitte aktualisieren Sie den Versicherungspreis und bestätigen Sie erneut.");
          // TG22 Paket B: ein 409 ohne Code bei versicherter Buchung bekam bis hierher nur den Hinweis
          // „bitte aktualisieren" — ohne dass eine Aktualisierung lief; der Knopf blieb gesperrt, bis
          // der Kunde einen Wert änderte. Jetzt läuft dieselbe Neubepreisung wie bei jeder
          // Wertänderung. Gebucht wird danach erst auf einen neuen, bewussten Klick.
          if (insValid && goodsAnswersValid) {
            runReprice(insuranceType, goodsValueNum, insuranceValueNum, contentDescription);
          }
          setLoading(false);
          return;
        }
        // `asStr` statt `d.error`: der Wert wird als React-Kind gerendert, und ein Objekt
        // wäre dort kein Text, sondern ein Renderfehler. `d` selbst kann zudem `null`
        // sein (409 mit unlesbarem Körper) — dann wirft schon der Feldzugriff.
        setConflict(asStr(d?.error) || "Diese Sendung wurde bereits verarbeitet oder befindet sich bereits in Bearbeitung.");
        setLoading(false);
        return;
      }
      if (r.status === 401 || r.status === 403) { setLoading(false); return; } // globaler Auth-Redirect übernimmt
      if (r.status === 400 || r.status === 422) {
        // TG22 Paket B — Codes mit eigener Handlung, VOR den Feld-, Zoll- und Adresszweigen:
        //   BUSINESS_PROFILE_INCOMPLETE (422): Profil vervollständigen — keine Abmeldung.
        //   BILLING_MODE_UNAVAILABLE    (422): BEL-4, Abrechnung im Profil umstellen — keine Abmeldung.
        //   LABEL_FORMAT_NOT_SUPPORTED  (400): nichts beauftragt, das Angebot trägt → neu berechnen.
        //   INVALID_REFERENCE_NUMBER    (400): Feldfehler an der Referenznummer, zurück zu Schritt 1. Mit
        //                                      `reason: "not_accepted_for_offer"` (Portal-Referenzauftrag 2026-11-06)
        //                                      hat der Tarif die Referenz nicht unverändert übernommen — eigener Satz.
        if (d?.code === "BUSINESS_PROFILE_INCOMPLETE") {
          // F1: nennt die Antwort die fehlenden Felder (`missingFields`), sagt der Hinweis genau
          // diese; sonst bleibt der Text des Fehlerkatalogs.
          setProfileHint(bookingProfileGateText(d, normalizeApiError({ status: r.status, body: d }).message));
          setLoading(false);
          return;
        }
        // Ohne diesen Zweig liefe die Antwort in den Adresszweig unten — falsche Ursache, falsche Handlung.
        if (d?.code === BILLING_MODE_UNAVAILABLE_CODE) {
          setBillingModeHint(asStr(customerText(d)) || BILLING_MODE_TEXT.bookingUnavailable);
          setLoading(false);
          return;
        }
        // 400 PRICE_INPUTS_MISSING (Transglobal, Revalidierung vor dem Claim): es fehlen preisrelevante Angaben,
        // nicht die Anschrift. Fehlt allein die Art der Lieferadresse und fragt diese Seite sie ab, zurück an genau
        // diese Auswahl (Optionen neu laden, neu binden, neu bestätigen); sonst neu berechnen. Ohne diesen Zweig
        // liefe die Antwort in den Adresszweig unten — falsche Ursache, falsche Handlung.
        const fehlendePreisangaben = preisangabenFehlenHandlung(d, { lieferadressartAbfragbar: residentialRequired });
        if (fehlendePreisangaben) {
          if (fehlendePreisangaben.aktion === "neubindung") forderNeubindung(RESIDENTIAL_TEXT.required);
          else setRecalcNotice(fehlendePreisangaben.text);
          setLoading(false);
          return;
        }
        if (fordertNeuberechnung(d)) {
          setRecalcNotice(mapBookRestError(r.status, d).message);
          setLoading(false);
          return;
        }
        if (d?.code === "INVALID_REFERENCE_NUMBER") {
          setReferenceEnabled(true);
          setReferenceError(referenceRejectionText(d));
          setStep(1);
          setError("Bitte prüfen Sie die Referenznummer, bevor Sie buchen.");
          setLoading(false);
          return;
        }
        // `customerText` statt `d.error`: manche Antworten legen ihren Maschinenschlüssel
        // in `error` (`invoice_data_incomplete`) — der stand dem Kunden bis TG-7 wörtlich
        // im Banner. Für jede Antwort mit echtem Klartext ist das Ergebnis unverändert.
        const backendMsg = asStr(customerText(d));
        // Zusatzempfänger: das Backend prüft die beiden Adressen serverseitig VOR
        // jedem Providerkontakt und nennt im Ablehnungsfall das Feld. Diese Fälle
        // dürfen NICHT in den Adressen-Zweig darunter laufen — der würde „Absender-
        // oder Empfängeradresse … Preise neu berechnen" behaupten, also die falsche
        // Ursache UND eine Handlung, die nichts repariert. Die serverseitige Regel
        // ist strenger als die clientseitige (sie weist zusätzlich Adresslisten und
        // Steuerzeichen ab); dieser Zweig ist also erreichbar, obwohl der Client
        // vorher geprüft hat.
        // Paritätsaudit A5: der Grund steht am betroffenen Feld (auch LABEL_EMAIL_NOT_AVAILABLE, das
        // seit Backend #432 `field: "labelTrackingEmail"` trägt), oben nur der Hinweis, wo zu prüfen ist.
        const zusatzmail = zusatzmailFehler(d, backendMsg);
        if (zusatzmail) {
          setEmailShowErrors(true);
          setZusatzmailServerFehler(zusatzmail.feldText ? { feld: zusatzmail.feld, text: zusatzmail.feldText } : null);
          setStep(1);
          setError(zusatzmail.text);
          setLoading(false);
          return;
        }
        // Bei zollpflichtiger Sendung stammt ein 400 typischerweise aus dem
        // Customs-Gate → konkrete Backend-Meldung anzeigen und auf der Seite
        // bleiben (NICHT in den Adressen-"neu berechnen"-Flow leiten).
        if (customsRequired) {
          setCustomsShowErrors(true);
          setError(backendMsg || "Die Zollangaben sind unvollständig oder ungültig. Bitte prüfen Sie die Angaben zum Wareninhalt.");
          setLoading(false);
          return;
        }
        // Fehlende Rechnungs-Pflichtdaten sind KEIN Adressfehler. Der Adresszweig
        // darunter böte „Adressen vervollständigen & neu berechnen" an — beides
        // repariert hier nichts, und die Angaben liegen im Konto, nicht im Formular.
        // Deshalb der normale Hinweisbereich: der Vorgang bleibt vollständig stehen,
        // und nach dem Ergänzen im Konto ist dieselbe Buchung erneut auslösbar.
        if (d?.error === "invoice_data_incomplete") {
          setError(backendMsg || "Für die Buchung fehlen noch Rechnungsdaten.");
          setLoading(false);
          return;
        }
        // Sonst wie bisher: das Backend lehnt unvollständige/ungültige Adressdaten
        // früh ab → kundentaugliche Meldung + Rückführung zur Adresseingabe.
        setAddressError(
          backendMsg ||
          "Die Absender- oder Empfängeradresse ist unvollständig oder ungültig. Bitte vervollständigen Sie alle Pflichtfelder und berechnen Sie die Preise neu."
        );
        setLoading(false);
        return;
      }
      if (!r.ok) {
        // Restpfad (404/429/5xx/unlesbarer Body): früher ein Sammelwurf mit
        // rohem d.error — jetzt klare, unterscheidbare Meldungen. Der Kunde
        // bleibt auf Schritt 2, alle Angaben bleiben erhalten.
        // TG22 Paket B: ein 5xx OHNE Code ist nach dem Absenden der finalen Buchung ein offener
        // Ausgang — beim Anbieter kann bereits bestellt sein. Er ERSETZT den Bestellknopf durch
        // „Zu meinen Sendungen" (Konflikt), statt neben einem weiterhin bedienbaren Knopf zu warnen.
        // P0-01: ein 5xx MIT einem Code „nichts beauftragt" (BOOKING_FAILED, PROVIDER_UNAVAILABLE …) ist
        // KEIN offener Ausgang — der Server hat bewiesen, dass nichts bestellt wurde. Er bekommt dieselbe
        // Fläche wie der 409 dieser Klasse: „Angebote neu berechnen" statt des Bestellknopfs.
        if (fordertNeuberechnung(d)) {
          setRecalcNotice(mapBookRestError(r.status, d).message);
          setLoading(false);
          return;
        }
        const fehler = mapBookRestError(r.status, d);
        if (istUnklarerAusgang(fehler)) {
          setConflict(fehler.message);
          setLoading(false);
          return;
        }
        setError(fehler);
        setLoading(false);
        return;
      }
      if (!d || typeof d !== "object") {
        // 2xx ohne lesbares Buchungsobjekt: KEIN Erfolg, keine Navigation — aber der Server hat mit
        // Erfolg geantwortet, gebucht sein KANN also. TG22 Paket B: offener Ausgang, kein Retry.
        setConflict(mapBookUnreadableSuccess().message);
        setLoading(false);
        return;
      }
      setGebuchteBuchungsdaten(bookingData);
      setBooking(d); setStep(3);
      // Der Vorgang ist abgeschlossen: temporären Zustand (Context UND
      // sessionStorage) löschen. Der Erfolgsbildschirm lebt ab hier
      // ausschließlich aus `booking` — Sendungs-/Geschäftsnummer, Label und
      // Rechnungshinweis bleiben davon unberührt sichtbar.
      clearFlow();
      // Phase 1 (Thema 6): den Navigationszustand ersetzen — das gebuchte Angebot fällt heraus. Ein Neuladen zeigt
      // dann „Buchung abgeschlossen" statt eines Buchungsformulars für ein bereits gebuchtes Angebot.
      navigate(`${location.pathname}${location.search}`, {
        replace: true,
        state: completedBookingNavState({ userId: user?.id, orderConfirmationNumber: orderConfirmationNumberOf(d) }),
      });
    } catch (e) {
      // Netzabbruch/Timeout: kein „Failed to fetch" mehr im Banner.
      // TG22 Paket B: ein Zeitlimit oder Verbindungsabbruch der FINALEN Buchung sagt nicht, ob
      // bestellt wurde. Offener Ausgang: der Bestellknopf wird ersetzt, nie „erneut versuchen".
      setWartet(false); setWartenEndet(false);
      setConflict(mapBookThrownError(e).message);
    }
    setLoading(false);
  };

  // F3 — „Angebote neu berechnen": den nun veralteten Buchungs-Flow bewusst
  // verlassen und zur „+ Neue Sendung"-Seite führen, wo frische Angebote
  // berechnet werden. Kein erneuter /book, keine alte Buchung, keine kaputte
  // Navigation (gleicher Zielpfad wie „Zurück").
  const handlePriceChangeRecalculate = () => {
    setPriceChange(null);
    // TG22 Golden Offer Contract: die gespeicherten Angebote tragen den alten Preis. Blieben sie im
    // Vorgang, stünde dieselbe Karte mit demselben Preis wieder da — und dieselbe Buchung scheiterte
    // an derselben Stelle erneut. Verworfen werden nur die Angebote; Formular und Angaben bleiben,
    // neu berechnet wird bewusst über „Angebote berechnen".
    setFlowScope("shipment", { tariffs: [], selected: null, calculatedAt: null });
    setFlowStep("form");
    navigate("/dashboard?page=new");
  };

  // TG22 Golden Offer Contract — nach einer übernommenen Preisänderung trägt das ANGEBOT den neuen
  // Versandpreis: auf dieser Seite (ausgewähltes Angebot, Preis ohne Absicherung) und in der
  // Angebotsliste des Vorgangs (Zurück zum Vergleich). Übernommen werden ausschließlich die
  // Versandbeträge der Serverantwort — gerechnet wird nichts (utils/acceptedOfferPrice.mjs).
  const uebernimmAngebotspreis = (totals) => {
    const neu = tariffWithAcceptedShippingPrice(tariff, totals);
    if (!neu) return;
    if (flowShipment) {
      setFlowScope("shipment", {
        tariffs: replaceOffer(flowShipment.tariffs, neu),
        ...(sameOffer(flowShipment.selected, neu) ? { selected: neu } : {}),
      });
    }
    if (navState?.tariff && !verlassen()) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: { ...navState, tariff: neu } });
    }
  };

  // TG22 Paket A — „Neuen Preis übernehmen" bei versicherter Buchung. Der Server bepreist frisch und
  // bindet Versandpreis und Absicherung NUR, wenn der frische Gesamtbetrag exakt dem gezeigten neuen
  // Preis entspricht. Danach wird NICHT gebucht: die Seite zeigt den neuen Stand, und der Kunde bucht
  // selbst. Wandert der Preis erneut, erscheint derselbe Dialog mit den neuen Werten — jede Runde ist
  // eine eigene Entscheidung, es gibt keine Schleife. Scheitert die Übernahme, bleibt der Dialog offen:
  // erneut versuchen oder neu berechnen.
  const acceptInsuredPriceChange = async (neuerPreis) => {
    if (priceAccepting) return;
    if (!insValid || !goodsAnswersValid) {
      setPriceAcceptError(COVER_PRICE_CHANGE_TEXT.acceptFailed);
      return;
    }
    const seq = ++repriceSeq.current;
    if (repriceAbort.current) repriceAbort.current.abort();
    const ac = new AbortController(); repriceAbort.current = ac;
    setPriceAccepting(true); setPriceAcceptError(""); setPriceAcceptNotice(""); setRepriceError("");
    try {
      const r = await repriceInsurance(buildCoverRepricePayload({
        offerId: tariff?.offerId, coverValue: coverValueNum, goodsAreNew, goodsAreFragile,
        acceptPriceChange: { expectedTotalGross: neuerPreis },
      }), { signal: ac.signal });
      if (seq !== repriceSeq.current) return;
      if (r.status === 401 || r.status === 403) return;
      let d = null; try { d = await r.json(); } catch { d = null; }
      if (r.ok) {
        setRepriceResult(d); setRepriceStale(false);
        setPriceChange(null);
        setPriceAcceptNotice(COVER_PRICE_CHANGE_TEXT.accepted);
        uebernimmAngebotspreis(d?.totals);
        return;
      }
      setRepriceResult(null); setRepriceStale(true);
      // TG22 Paket B: verbraucht — der Dialog schließt, die Konfliktfläche führt in die Sendungen.
      if (d?.code === "OFFER_ALREADY_USED") {
        setPriceChange(null);
        setConflict(OFFER_ALREADY_USED_TEXT);
        return;
      }
      // TG22/TG23 Same-Day: eine Übernahme ändert nichts daran, dass die Abholung heute nicht trägt.
      if (eigeneAbholungAbgelehnt(d)) { setPriceChange(null); return; }
      if (d?.code === SAME_DAY_COLLECTION_UNAVAILABLE_CODE) {
        setPriceChange(null);
        setRecalcNotice(sameDayUnavailableBookingText(d));
        return;
      }
      // TG22 Residential: für ein Angebot mit Art der Lieferadresse lehnt der Server die Übernahme ab und
      // verlangt eine neue Bestätigung der Lieferadresse — der Dialog schließt, die Auswahl lädt neu.
      if (residentialRequired && (isRebindRequired(d) || isPriceInputsRequired(d))) {
        setPriceChange(null);
        forderNeubindung(isRebindRequired(d) ? RESIDENTIAL_TEXT.rebind : RESIDENTIAL_TEXT.required);
        return;
      }
      // 400 PRICE_INPUTS_MISSING: der Dialog schließt; dieselbe Handlung wie bei Buchung und Neubepreisung.
      const fehlendePreisangaben = preisangabenFehlenHandlung(d, { lieferadressartAbfragbar: residentialRequired });
      if (fehlendePreisangaben) {
        setPriceChange(null);
        if (fehlendePreisangaben.aktion === "neubindung") forderNeubindung(RESIDENTIAL_TEXT.required);
        else setRecalcNotice(fehlendePreisangaben.text);
        return;
      }
      const erneut = d?.code === "PRICE_CHANGED" ? insuredPriceChangeView(d, undefined) : null;
      if (erneut && preisIstBestaetigbar(erneut)) {
        setPriceChange(erneut);
        return;
      }
      setPriceAcceptError(coverRepriceErrorText(r.status, d));
    } catch (e) {
      if (e?.name === "AbortError") return;
      if (seq !== repriceSeq.current) return;
      setRepriceResult(null); setRepriceStale(true);
      setPriceAcceptError(COVER_PRICE_CHANGE_TEXT.acceptFailed);
    } finally {
      if (seq === repriceSeq.current) setPriceAccepting(false);
    }
  };

  // F3 — „Zum neuen Preis fortfahren": den bestätigten neuen Preis als price_final
  // festhalten und erneut buchen. Der nächste /book sendet nie wieder den alten
  // Preis. Ändert sich der Preis erneut, öffnet doBook den Dialog mit den neuen
  // Werten; bei Erfolg greift der normale Erfolgspfad. Keine Endlosschleife —
  // jede Bestätigung nutzt den aktuellen Serverpreis, der Nutzer entscheidet
  // je Runde bewusst.
  const continueWithNewPrice = () => {
    // Zweite Hälfte derselben Absicherung wie die Sichtbarkeit des Knopfes: auch ein
    // programmatischer Aufruf darf ohne bestätigbares Preispaar nichts auslösen.
    if (!preisIstBestaetigbar(priceChange)) return;
    // Versicherte Buchung mit Deckungsbetrag: NEU bepreisen und neu binden. Es wird hier
    // bewusst NICHT sofort gebucht und NIE auf den unversicherten price_final-Weg
    // ausgewichen — der Kunde sieht den bestätigten Gesamtbetrag und bucht erneut.
    if (priceChange.insured) {
      acceptInsuredPriceChange(priceChange.newPrice);
      return;
    }
    const np = asNum(priceChange?.newPrice);
    if (np == null) return;                  // ungültiger newPrice → nur Neuberechnung möglich
    confirmedFinalPriceRef.current = np;     // neuer price_final für den nächsten /book
    setPriceChange(null);
    doBook({ nachPreisbestaetigung: true });
  };

  // ── TG22 Residential: Art der Lieferadresse laden und binden ──────────────────
  // Nach einer gelungenen Bindung trägt das ANGEBOT die Serverwerte der Bindung — auf dieser Seite, in
  // der Angebotsliste des Vorgangs und im Verlaufseintrag. Übernommen wird ausschließlich, was die
  // Bindungsantwort nennt (utils/residentialPriceInputs.mjs); gerechnet wird nichts.
  // Verlassen ist die Seite, sobald sich ihre Adresse ändert: Bis die nächste geladen ist, steht sie noch. Eine späte
  // Antwort des Servers darf den Kunden dann nicht zurückholen.
  const seiteOffen = useRef(true);
  const seitenAdresse = useRef(window.location.pathname);
  useEffect(() => { seiteOffen.current = true; return () => { seiteOffen.current = false; }; }, []);
  const verlassen = () => !seiteOffen.current || window.location.pathname !== seitenAdresse.current;
  const uebernimmGebundenesAngebot = (neu) => {
    if (!neu) return;
    if (flowShipment) {
      setFlowScope("shipment", {
        tariffs: replaceOffer(flowShipment.tariffs, neu),
        ...(sameOffer(flowShipment.selected, neu) ? { selected: neu } : {}),
      });
    }
    if (navState?.tariff && !verlassen()) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: { ...navState, tariff: neu } });
    }
  };

  // Ein abgelehnter Stand — über den CODE entschieden: erneut versuchen, neu berechnen oder (verbraucht)
  // in die Sendungen. Nie ein lokaler Ersatzpreis.
  const setzeZuschlagsfehler = (status, d) => {
    eigeneAbholungAbgelehnt(d);
    const aktion = residentialErrorAction(status, d);
    setResStatus(RESIDENTIAL_STATUS.ERROR);
    setResErrorKind(aktion);
    setResPendingValue(null);
    if (aktion === RESIDENTIAL_ACTION.USED) setConflict(OFFER_ALREADY_USED_TEXT);
  };

  // Lädt die Optionen zum aktuellen Preisstand. Nennt ein Konflikt den aktuellen Stand, wird damit genau
  // EINMAL erneut geladen. `verwerfeBindung`: eine bestehende Bindung wird nicht übernommen — der Kunde
  // bestätigt die Wahl ausdrücklich neu (Preisänderung, fehlende oder veraltete Bindung).
  const ladeZuschlagsoptionen = async ({ revision, verwerfeBindung = false, erneut = false } = {}) => {
    const seq = ++resSeq.current;
    if (resAbort.current) resAbort.current.abort();
    resBinding.current = false;
    const body = optionsRequestBody(tariff, revision);
    if (!body) { setzeZuschlagsfehler(0, { code: "OFFER_NOT_FOUND" }); return; }
    const ac = new AbortController(); resAbort.current = ac;
    setResStatus(RESIDENTIAL_STATUS.LOADING); setResErrorKind(null); setResPendingValue(null);
    try {
      const r = await loadPriceInputOptions(body, { signal: ac.signal });
      if (seq !== resSeq.current) return;
      if (r.status === 401 || r.status === 403) return;
      let d = null; try { d = await r.json(); } catch { d = null; }
      if (seq !== resSeq.current) return;
      if (!r.ok) {
        const aktuell = conflictRevisionOf(d);
        if (!erneut && d?.code === "OFFER_PRICE_CONFLICT" && aktuell !== null && aktuell !== body.offerRevision) {
          ladeZuschlagsoptionen({ revision: aktuell, verwerfeBindung, erneut: true });
          return;
        }
        setzeZuschlagsfehler(r.status, d);
        return;
      }
      const optionen = readPriceInputOptions(d, tariff);
      if (!optionen) { setzeZuschlagsfehler(0, null); return; }
      setResOptions(optionen);
      if (!verwerfeBindung && optionen.boundValue !== null) {
        if (tariffMatchesOptionsBinding(tariff, optionen)) {
          setResBoundValue(optionen.boundValue);
          setResStatus(RESIDENTIAL_STATUS.READY);
          return;
        }
        bindeZuschlag(optionen.boundValue, optionen, { still: true });
        return;
      }
      setResBoundValue(null);
      setResStatus(RESIDENTIAL_STATUS.READY);
      setStep((s) => (s === 2 ? 1 : s));
    } catch (e) {
      if (e?.name === "AbortError") return;
      if (seq !== resSeq.current) return;
      setzeZuschlagsfehler(0, null);
    }
  };

  // Bindet die gewählte Art der Lieferadresse. Genau EINE Bindung zur Zeit; beide Karten sind gesperrt.
  // `still`: stellt eine am Server bereits bestehende Bindung am Angebot wieder her (Reload, zweiter
  // Tab) — derselbe Endpunkt, dieselbe Wahl, am Server ohne Änderung.
  const bindeZuschlag = async (wert, optionen, { still = false } = {}) => {
    if (resBinding.current) return;
    const body = bindRequestBody({ tariff, options: optionen, value: wert });
    if (!body) { setzeZuschlagsfehler(0, null); return; }
    resBinding.current = true;
    const seq = ++resSeq.current;
    if (resAbort.current) resAbort.current.abort();
    const ac = new AbortController(); resAbort.current = ac;
    const vorherigerStand = offerRevisionOf(tariff);
    const hatteAbsicherung = insuranceType !== "none";
    setResStatus(RESIDENTIAL_STATUS.BINDING); setResPendingValue(wert); setResErrorKind(null);
    if (!still) setResNotice("");
    try {
      const r = await bindPriceInputs(body, { signal: ac.signal });
      if (seq !== resSeq.current) return;
      if (r.status === 401 || r.status === 403) return;
      let d = null; try { d = await r.json(); } catch { d = null; }
      if (seq !== resSeq.current) return;
      if (!r.ok) {
        const aktion = residentialErrorAction(r.status, d);
        if (aktion === RESIDENTIAL_ACTION.RELOAD) {
          setResNotice(RESIDENTIAL_TEXT.reconfirm);
          ladeZuschlagsoptionen({ revision: conflictRevisionOf(d) ?? undefined, verwerfeBindung: true });
          return;
        }
        if (still && aktion === RESIDENTIAL_ACTION.RETRY) {
          setResBoundValue(null); setResPendingValue(null); setResStatus(RESIDENTIAL_STATUS.READY);
          return;
        }
        setzeZuschlagsfehler(r.status, d);
        return;
      }
      // Die Bindung wird gegen die Option geprüft, die der Kunde bestätigt hat — auch deren Zuschlag (0,00 € oder Betrag).
      const bindung = readPriceInputBinding(d, { tariff, value: wert, options: optionen });
      const neu = bindung ? tariffWithPriceInputBinding(tariff, bindung) : null;
      if (!neu) { setzeZuschlagsfehler(0, null); return; }
      setResOptions(optionsAfterBinding(optionen, bindung));
      setResBoundValue(bindung.value);
      setResPendingValue(null);
      setResStatus(RESIDENTIAL_STATUS.READY);
      setError((alt) => (alt === RESIDENTIAL_TEXT.required ? "" : alt));
      // Eine neue Bindung (neuer Preisstand) hebt jede Absicherung auf — auch serverseitig. Keine alte
      // Auswahl, kein alter Preis, keine alten Antworten.
      if (bindung.insuranceReset || bindung.offerRevision !== vorherigerStand) {
        setInsuranceType("none");
        setGoodsAreNew(null); setGoodsAreFragile(null);
        setRepriceResult(null); setRepriceStale(false); setRepriceError(""); setRepriceNotice("");
        if (bindung.insuranceReset || hatteAbsicherung) setResNotice(RESIDENTIAL_TEXT.insuranceReset);
      }
      uebernimmGebundenesAngebot(neu);
    } catch (e) {
      if (e?.name === "AbortError") return;
      if (seq !== resSeq.current) return;
      if (still) { setResBoundValue(null); setResPendingValue(null); setResStatus(RESIDENTIAL_STATUS.READY); return; }
      setzeZuschlagsfehler(0, null);
    } finally {
      if (seq === resSeq.current) resBinding.current = false;
    }
  };

  // Verlangt der Server eine neue Bestätigung (Preisänderung, fehlende oder veraltete Bindung): die
  // bisherige Wahl gilt nicht mehr. Der Kunde wählt in Schritt 1 erneut — ohne Übernahmeweg.
  const forderNeubindung = (hinweis) => {
    setResBoundValue(null);
    setResPendingValue(null);
    setRepriceResult(null); setRepriceStale(false);
    setResNotice(hinweis || "");
    setStep(1);
    ladeZuschlagsoptionen({ verwerfeBindung: true });
  };

  // ── Eigene UPS-Tagesabholung: Stand lesen, wählen, zurücknehmen ────────────────────────────────
  const uebergabeOfferId = tariff?.serviceType === "pickup" && typeof tariff.offerId === "string" ? tariff.offerId : null;
  const uebergabeRevision = offerRevisionOf(tariff);   // ein frisches Angebot nennt noch keinen Preisstand: 0
  const uebergabeWunsch = handoverChoiceOf(tariff);    // die Wahl an der Tarifkarte, bis der Server sie trägt
  // Die Bestätigung gilt für genau einen Stand: Angebot, Preisstand, Versandtag, Wortlaut. Ändert sich etwas, ist sie weg.
  const bestaetigungsSchluessel = ownPickupConfirmationKey(uebergabeOfferId, uebergabeRevision, ownPickup);
  const uebergabeBestaetigt = bestaetigungsSchluessel !== null
    && (ownPickup.confirmed || ownPickupBestaetigt === bestaetigungsSchluessel);

  // Der gewünschte Weg trägt nicht: Es wird nichts umgestellt. Die Fläche nennt den Grund, der Kunde wählt neu.
  const wunschOffenLassen = (stand) => { if (stand) setOwnPickup(stand); setUebergabeOffen(true); };
  const wunschErledigt = (neu) => { wunschVersucht.current = false; setUebergabeOffen(false); setError((alt) => (alt === OWN_PICKUP_TEXT.choose ? "" : alt)); uebernimmGebundenesAngebot(neu); };
  // Löst die Wahl der Tarifkarte gegen den Serverstand auf. Von selbst höchstens EIN Aufruf — sie war ausdrücklich.
  const loeseWunsch = (stand) => {
    if (uebergabeWunsch === COLLECTION && !(stand && stand.bound)) {
      setOwnPickup(stand);
      wunschErledigt(tariffWithoutHandoverWish(tariff));
      return;
    }
    if (uebergabeWunsch === OWN_DAILY_PICKUP && stand && stand.selected) {
      setOwnPickup(stand);
      wunschErledigt(tariffWithHandover(tariff,
        { selected: true, offerRevision: uebergabeRevision, shippingDate: stand.shippingDate }, { samePrice: true }));
      return;
    }
    // Der Tag an der Karte und der des Servers müssen übereinstimmen. Sonst wird nichts still verschoben: Der Kunde wählt neu.
    const gewuenschterTag = uebergabeWunsch === OWN_DAILY_PICKUP ? ownPickupDayOf(tariff) : null;
    if (gewuenschterTag && stand && stand.available && stand.shippingDate !== gewuenschterTag) {
      wunschOffenLassen(stand);
      setOwnPickupError(OWN_PICKUP_TEXT.dayChanged);
      return;
    }
    const geht = uebergabeWunsch === COLLECTION || (stand && stand.available);
    if (!geht || wunschVersucht.current) { wunschOffenLassen(stand || ownPickupNotAvailable(OWN_PICKUP_TEXT.notOffered)); return; }
    wunschVersucht.current = true;
    setOwnPickup(stand);
    aendereUebergabe(uebergabeWunsch === COLLECTION ? { selected: false } : { selected: true, confirmAtBooking: true });
  };

  useEffect(() => {
    if (!uebergabeOfferId || !(residentialRequired || uebergabeWunsch) || step === 3) return undefined;
    const abbruch = new AbortController();
    getOwnPickupStatus({ offerId: uebergabeOfferId, offerRevision: uebergabeRevision }, { signal: abbruch.signal }).then(async (r) => {
      let d = null; try { d = await r.json(); } catch { d = null; }
      if (abbruch.signal.aborted || verlassen() || r.status === 401 || r.status === 403) return;
      // 409: ein neuer Preisstand ist unterwegs — die Bindung der Lieferadresse holt ihn, danach fragt dieser Effekt erneut.
      // Solange ein Wunsch offen ist, wartet diese Bindung; dann übernimmt die Seite den genannten Stand selbst.
      if (r.status === 409) {
        const aktuell = conflictRevisionOf(d);
        if (uebergabeWunsch && aktuell !== null && aktuell !== uebergabeRevision) uebernimmGebundenesAngebot({ ...tariff, offerRevision: aktuell });
        else if (uebergabeWunsch) wunschOffenLassen(ownPickupNotAvailable(OWN_PICKUP_TEXT.loadError));
        else setOwnPickup((s) => s ?? null);
        return;
      }
      const stand = r.ok ? readOwnPickupStatus(d) : null;
      if (uebergabeWunsch) {
        if (r.ok) loeseWunsch(stand); else wunschOffenLassen(ownPickupNotAvailable(OWN_PICKUP_TEXT.loadError));
        return;
      }
      // Das Angebot trägt die eigene Abholung, der Server bietet sie nicht mehr an: Der Kunde muss sie zurücknehmen können.
      setOwnPickup(stand || (isOwnPickupTariff(tariff)
        ? { ...ownPickupNotAvailable(r.ok ? OWN_PICKUP_TEXT.notOffered : OWN_PICKUP_TEXT.loadError), bound: true } : null));
      // Der Server führt die Wahl. Weicht das Angebot auf dieser Seite ab (Neuladen, zweiter Tab), folgt es ihm.
      if (stand && stand.bound !== isOwnPickupTariff(tariff) && (stand.selected || !stand.bound)) {
        uebernimmGebundenesAngebot(tariffWithHandover(tariff,
          { selected: stand.selected, offerRevision: uebergabeRevision, shippingDate: stand.shippingDate }, { samePrice: true }));
      }
    }).catch(() => {
      // Ohne Antwort bleibt die gewöhnliche Abholung, wie sie ist. Ein Wunsch bleibt offen, statt still zu verfallen.
      if (abbruch.signal.aborted) return;
      if (uebergabeWunsch) wunschOffenLassen(ownPickupNotAvailable(OWN_PICKUP_TEXT.loadError));
      else setOwnPickup((s) => s ?? null);
    });
    return () => abbruch.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uebergabeOfferId, uebergabeRevision, uebergabeWunsch, residentialRequired, step === 3, ownPickupRound]);

  const aendereUebergabe = async (angaben) => {
    if (ownPickupBusy || !uebergabeOfferId) return;
    // Verlässt der Kunde die Seite vor der Antwort, bleibt seine Karte, wie sie ist. Beim nächsten Öffnen wird ihre Wahl
    // sichtbar gegen den Serverstand aufgelöst; gebucht wird nur mit der Bestätigung.
    setOwnPickupBusy(true); setOwnPickupError("");
    try {
      const r = await selectOwnPickup({ offerId: uebergabeOfferId, offerRevision: uebergabeRevision, ...angaben });
      let d = null; try { d = await r.json(); } catch { d = null; }
      if (verlassen()) { setOwnPickupBusy(false); return; }
      const neu = r.ok ? tariffWithHandover(tariff, d) : null;
      if (!neu) {
        if (r.status !== 401 && r.status !== 403) { setOwnPickupError(ownPickupErrorText(r.status, d)); setOwnPickupRound((n) => n + 1); }
      } else {
        // Neuer Preisstand: Die Lieferadresse wird neu bestätigt. Eine gewählte Absicherung hebt erst diese Bindung auf und
        // sagt es dem Kunden (bindeZuschlag) — hier wird nichts still abgewählt.
        // Bis der neue Stand gelesen ist, gilt keine frühere Bestätigung.
        setOwnPickup((s) => (s ? { ...s, selected: d.selected, bound: d.selected, confirmed: false } : s));
        const erledigt = ownPickupRejected.current;
        if (erledigt) setError((alt) => (alt === erledigt ? "" : alt));
        // Eine erste Übernahme von der Tarifkarte ist keine Änderung: Die Lieferadresse wurde noch nicht bestätigt.
        const geaendert = !uebergabeWunsch;
        wunschErledigt(neu);
        setResBoundValue(null); setResPendingValue(null); setResNotice(geaendert ? OWN_PICKUP_TEXT.rebind : "");
        setRepriceResult(null); setRepriceStale(false);
        setResStatus(RESIDENTIAL_STATUS.IDLE);   // der Ladeeffekt holt die Preise der neuen Übergabe
      }
    } catch {
      if (verlassen()) { setOwnPickupBusy(false); return; }
      setOwnPickupError(OWN_PICKUP_TEXT.failed);
      if (uebergabeWunsch) setUebergabeOffen(true);
    }
    setOwnPickupBusy(false);
  };
  const waehleEigeneAbholung = () => aendereUebergabe({ selected: true, confirmAtBooking: true });
  // Steht die Wahl am Server, nimmt er sie zurück; sonst entfällt nur der Wunsch.
  const waehleRegulaereAbholung = () => {
    if (ownPickup && ownPickup.bound) { aendereUebergabe({ selected: false }); return; }
    if (uebergabeWunsch) { setOwnPickupError(""); wunschErledigt(tariffWithoutHandoverWish(tariff)); }
  };
  const pruefeUebergabeErneut = () => { wunschVersucht.current = false; setOwnPickupError(""); setOwnPickupRound((n) => n + 1); };

  // Die eigene Abholung trägt nicht mehr (zu spät, pausiert, andere Adresse): nichts gebucht, nichts beauftragt. Der
  // Kunde wählt in Schritt 1 selbst neu — nie wechselt die Seite von sich aus zur beauftragten Abholung.
  function eigeneAbholungAbgelehnt(d) {
    if (d?.code !== OWN_PICKUP_UNAVAILABLE_CODE) return false;
    ownPickupRejected.current = ownPickupErrorText(409, d);
    setError(ownPickupRejected.current);
    setOwnPickupRound((n) => n + 1);
    setStep(1);
    return true;
  }

  const waehleLieferadresse = (wert) => {
    if (resStatus !== RESIDENTIAL_STATUS.READY || !resOptions) return;
    bindeZuschlag(wert, resOptions);
  };
  const erneutZuschlagLaden = () => { setResNotice(""); ladeZuschlagsoptionen(); };

  // Die Optionen laden automatisch, sobald ein solches Angebot auf der Seite steht — kein Knopf, kein
  // lokaler Rückfall. Nach der Buchung (Schritt 3) nicht mehr.
  // Erst die Übergabe, dann der Preis: Ein Wechsel der Übergabe hebt die Bindung der Lieferadresse auf.
  useEffect(() => {
    if (uebergabeWunsch) return;
    if (!residentialRequired || step === 3 || resStatus !== RESIDENTIAL_STATUS.IDLE) return;
    ladeZuschlagsoptionen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [residentialRequired, step, resStatus, uebergabeWunsch]);
  useEffect(() => () => { if (resAbort.current) resAbort.current.abort(); }, []);
  // Steht die Seite noch? Ein Speichern, das erst nach dem Verlassen antwortet, darf nicht hierher zurückspringen.
  const adressart = residentialModuleView({
    status: resStatus, options: resOptions, boundValue: resBoundValue, pendingValue: resPendingValue,
    errorKind: resErrorKind, notice: resNotice,
    // Ob die Angabe nach dem Vertrag einen Zuschlag trägt, sagt allein das Serverfeld des Angebots.
    surchargeFree: offerResidentialSurchargeFree(tariff),
    // Netto/Brutto: nur die Reihenfolge der beiden Serverbeträge auf den Karten.
    vatMode,
  });
  // Wartet die Übergabe auf den Kunden, lädt hier nichts — der Abschnitt sagt, was zuerst kommt.
  const residentialView = uebergabeWunsch && uebergabeOffen
    ? { ...adressart, showLoading: false, notice: OWN_PICKUP_TEXT.choose } : adressart;

  // P0 — „Angebote neu berechnen" aus dem Abholfenster-Dialog: den nun veralteten
  // Buchungs-Flow bewusst verlassen und frische Angebote berechnen (gleiches Ziel
  // wie „Zurück"). Kein erneuter /book, kein Draft-Reset.
  const handlePickupWindowRecalculate = () => {
    setPickupWindowChanged(null);
    navigate("/dashboard?page=new");
  };

  // P0 — „Neues Zeitfenster übernehmen": den gespeicherten individuellen Wunsch
  // bewusst verwerfen (Draft NULL/NULL → volles frisches Carrier-Fenster) und den
  // Dialog schließen. KEIN Auto-Rebook — erst nach dieser Bestätigung ist eine
  // erneute Buchung möglich (der Nutzer klickt bewusst erneut „Kostenpflichtig
  // buchen"). Schlägt das Zurücksetzen fehl, bleibt der Dialog offen: der alte
  // Wunsch bliebe sonst gespeichert und würde beim nächsten /book erneut 409 → das
  // ist fail-closed und wird als Fehler im Dialog gemeldet.
  //
  // Mit dem Wunsch wechseln auch die Grenzen des Angebots auf dieser Seite: Zusammenfassung und nächste Buchung nennen
  // das NEUE Fenster. Blieben die alten Grenzen stehen, zeigte die Seite ein Fenster, das es nicht mehr gibt.
  const acceptNewPickupWindow = async () => {
    const sid = bookingData?.ceShipmentId;
    const { availableFrom, availableUntil, minimumMinutes, adjustable } = pickupWindowChanged;
    const startadresse = window.location.pathname;
    setPickupResetError("");
    setPickupResetting(true);
    try {
      if (sid) {
        waehlePickupWindow(null);
        const gespeichert = await pickupSaver.sofort();
        // Die Adresse wechselt sofort, die Seite steht aber noch, bis die nächste geladen ist: beides zählt als verlassen.
        if (!seiteOffen.current || window.location.pathname !== startadresse) return;
        const status = pickupSaver.letzterStatus;
        if (!gespeichert && (status === 401 || status === 403)) { setPickupResetting(false); return; } // zentraler Auth-Redirect
        if (!gespeichert) { setPickupResetting(false); setPickupResetError("Das Zeitfenster konnte nicht zurückgesetzt werden. Bitte erneut versuchen."); return; }
      }
      uebernimmGebundenesAngebot({
        ...tariff, pickupTimeFrom: availableFrom, pickupTimeUntil: availableUntil,
        pickupWindowAdjustable: adjustable === true, pickupWindowMinMinutes: minimumMinutes,
      });
      setPickupWindowChanged(null);
      setPickupResetting(false);
    } catch {
      setPickupResetting(false);
      setPickupResetError("Das Zeitfenster konnte nicht zurückgesetzt werden. Bitte erneut versuchen.");
    }
  };

  /* ── Sichtbares „Zurück" ─────────────────────────────────────────────────
     Es führt IMMER zum Angebotsvergleich — unabhängig davon, was im
     Browserverlauf davor liegt.

     Die frühere Fassung nutzte `navigate(-1)`, sobald ein Flow-Marker im
     location.state lag. Das war fachlich falsch: welcher Dashboard-Bereich
     hinter dem vorherigen History-Eintrag steckt, ist nicht garantiert. Die
     Sidebar-Navigation setzt nur den lokalen page-State und fasst die History
     überhaupt nicht an — wer über „Übersicht", „Rechnungen", „Entwürfe" oder
     „Profil" zu „Neue Sendung" gewechselt war, landete deshalb mit einem
     Klick auf „Zurück" wieder dort statt bei seinen Angeboten.

     Jetzt wird gezielt navigiert. `replace: true`, damit kein Kreislauf
     Angebote → Buchung → Zurück → Buchung entsteht und die History bei
     wiederholtem Zurückgehen nicht wächst. Es werden KEINE personenbezogenen
     Daten in den History-Eintrag kopiert — nur der Zielbereich und der
     Rückkehrwunsch; die Sendungsdaten kommen aus dem ShippingFlowContext. */
  const goBackToOffers = () => {
    setFlowStep("offers");
    navigate("/dashboard", {
      replace: true,
      state: { page: "new", returnTarget: "offers" },
    });
  };

  /* Die Adresse ist vollständig, wenn Anschrift UND Kontaktperson stehen.
     Geprüft wird `firstName`/`lastName` statt des früheren `fullName`: seit dem
     Versandkontaktvertrag ist der Gesamtname keine Eingabe mehr, sondern eine
     abgeleitete Größe — ein Gate darauf wäre bei jeder neuen Sendung dauerhaft zu
     und die Buchungsseite bliebe leer. */
  const addrVollstaendig = (p) => {
    const f = bookingData?.form || {};
    return !!f[`${p}_firstName`] && !!f[`${p}_lastName`] &&
           !!f[`${p}_street`]    && !!f[`${p}_zip`] && !!f[`${p}_city`];
  };
  const addrReady = addrVollstaendig("s") && addrVollstaendig("r");

  if (!tariff && abgeschlosseneBuchung) return (
    <div className="page-with-navbar booking-no-tariff">
      <div className="booking-abgeschlossen" role="status">
        <h2 className="booking-abgeschlossen-titel">{BOOKING_COMPLETION_TEXT.title}</h2>
        <p className="booking-abgeschlossen-text">{BOOKING_COMPLETION_TEXT.lead}</p>
        {abgeschlosseneBuchung.orderConfirmationNumber && (
          <p className="booking-abgeschlossen-nummer">
            {BOOKING_COMPLETION_TEXT.numberLabel} <span className="ce-wert">{abgeschlosseneBuchung.orderConfirmationNumber}</span>
          </p>
        )}
        <div className="booking-abgeschlossen-aktionen">
          <button className="btn btn-primary" onClick={() => navigate("/dashboard?page=shipments")}>{BOOKING_COMPLETION_TEXT.shipments}</button>
          <button className="btn btn-outline" onClick={() => navigate("/calculator")}>
            {BOOKING_COMPLETION_TEXT.newShipment}
          </button>
        </div>
      </div>
    </div>
  );

  if (!tariff) return (
    <div className="page-with-navbar booking-no-tariff">
      <div className="text-center">
        <p className="text-muted mb-16">Kein Angebot ausgewählt</p>
        {angebotVerworfen ? (
          <>
            <p className="mb-16">Die Angaben zur Sendung wurden geändert. Bitte vergleichen Sie die Angebote neu.</p>
            <button className="btn btn-primary" onClick={() => navigate("/dashboard?page=new")}>Zu den Angaben</button>
          </>
        ) : (
          <button className="btn btn-primary" onClick={() => navigate("/calculator")}>Zum Versandkostenrechner</button>
        )}
      </div>
    </div>
  );

  if (!addrReady) return (
    <div className="page-with-navbar booking-no-tariff">
      <div className="text-center">
        <p className="text-muted mb-16">Adressdaten unvollständig — bitte im Versandkostenrechner ausfüllen</p>
        <button className="btn btn-primary" onClick={() => navigate("/calculator")}>Zum Versandkostenrechner</button>
      </div>
    </div>
  );

  // Weiter-Gate (Step 1 → 2): bei zollpflichtiger Sendung erst fortfahren, wenn die
  // Zollangaben vollständig sind — inkl. commercial (Nummer/Datum/bestätigtes Dokument).
  // Erste Hälfte der doppelten Absicherung; die zweite ist der Guard in doBook.
  const goToStep2 = () => {
    // Abholfenster-Ladefehler: auf Step 1 bleiben, wo die Fehlermeldung des Moduls
    // (mit Reload-Hinweis) sichtbar ist. Ein laufender Ladevorgang ist kurz und wird
    // hier nicht blockiert — der finale Buchungs-Guard fängt beide Fälle ohnehin ab.
    if (tariff?.serviceType === "pickup" && pickupHydration.error) {
      setError("Das gespeicherte Abholzeitfenster konnte nicht geladen werden. Bitte laden Sie es erneut, bevor Sie fortfahren.");
      return;
    }
    // Die Übergabe ist noch offen, oder die gewählte trägt heute nicht mehr: erst neu wählen.
    if (uebergabeWunsch || (isOwnPickupTariff(tariff) && ownPickup && !ownPickup.selected)) {
      setError(OWN_PICKUP_TEXT.choose);
      document.querySelector("#booking-own-pickup input, #booking-own-pickup button")?.focus();
      return;
    }
    // Zusatzempfänger: eine aktivierte Option braucht eine gültige Adresse. Der
    // Fehler wird erst hier sichtbar — ein gerade eingeschaltetes, noch leeres
    // Feld soll nicht sofort rot sein. Das Backend prüft dieselbe Regel erneut
    // und lehnt VOR der Buchung ab; dies erspart dem Kunden nur den Umweg.
    if (!shipmentEmailsValid) {
      setEmailShowErrors(true);
      setError("Bitte prüfen Sie die zusätzliche E-Mail-Adresse, bevor Sie fortfahren.");
      zurZusatzadresse();
      return;
    }
    // Referenzauftrag 2026-11-05 (B5): dieselbe Regel wie beim Buchen — erste Hälfte der doppelten Absicherung.
    if (referenzProblem) {
      setReferenceError(referenzProblem.message);
      setError("Bitte prüfen Sie die Referenznummer, bevor Sie fortfahren.");
      zumOptionsfeld("booking-reference");
      return;
    }
    // TG22 Residential: ohne gebundene Art der Lieferadresse geht es nicht weiter — der Preis ist
    // vorläufig und die Absicherung nicht verfügbar. Der Server prüft dieselbe Regel erneut.
    if (residentialBlocks) {
      setError(RESIDENTIAL_TEXT.required);
      return;
    }
    // Versicherungswerte: ab hier sind fehlende/ungültige Beträge kein „noch
    // nicht ausgefüllt" mehr, sondern ein echter Befund — sie werden sichtbar.
    // Das Weiter-Gate selbst bleibt unverändert (es hat Versicherungswerte nie
    // blockiert; das tut der Buchungs-Guard).
    if (!insValid) setInsShowErrors(true);
    // Dasselbe für die beiden Pflichtfragen der zusätzlichen Transportabsicherung.
    if (!goodsAnswersValid) setInsShowErrors(true);
    if (customsRequired && !customsValid) {
      setCustomsShowErrors(true);
      // Blockiert wird ausschließlich wegen unvollständiger FACHLICHER Zollangaben
      // ODER einer aktuell laufenden Dokument-Mutation (Upload/Löschen). Ein
      // fehlendes/ungeklärtes/fehlerhaftes Dokument blockiert NICHT (PDF optional).
      setError(
        commercialInvoiceBusy
          ? customsInvoiceBusyMessage
          : "Bitte vervollständigen Sie die Zollangaben, bevor Sie fortfahren."
      );
      return;
    }
    setError(""); setStep(2);
  };

  const steps = [
    { titel: "Übersicht", zeile: "Daten prüfen" },
    { titel: "Buchung", zeile: "Verbindlich buchen" },
    { titel: "Fertig", zeile: "Bestätigung erhalten" },
  ];

  return (
    <div className="page-with-navbar">
      <div className="booking-wrap">
        {/* Seitentitel kommt aus dem PageHeader der App-Shell (DashboardLayout,
            ROUTE_HEADERS.booking) — kein zweiter Titel hier (Paket B). */}

        {/* Buchungsschritte als Premium-Card-Stepper (Variante C, Betreiberentscheidung 2026-11-14,
            buchungsschritte.css): eine Karte je Schritt mit Titel und Unterzeile. Der aktive Schritt steht in
            Blautönen (aria-current="step"), ein erledigter trägt einen Haken und für Screenreader den Zusatz
            „abgeschlossen", ein offener seine Nummer. Reine Anzeige — keine Navigation, kein Knopf, kein Link.
            Phase 1 (Variante A): Auf der Erfolgsseite entfällt die Leiste, die Bestätigung selbst ist der Abschluss. */}
        {step !== 3 && (
        <div className="steps-bar mb-24">
          <ol className="bk-schritte" aria-label="Buchungsfortschritt">
            {steps.map((s, i) => {
              const zustand = i + 1 < step ? "erledigt" : i + 1 === step ? "aktiv" : "offen";
              return (
                <li key={s.titel} className={`bk-schritt bk-schritt--${zustand}`} aria-current={zustand === "aktiv" ? "step" : undefined}>
                  <span className="bk-karte">
                    <span className="bk-marke" aria-hidden={zustand === "erledigt" ? "true" : undefined}>
                      {zustand === "erledigt" ? <Icon n="check" s={18} /> : i + 1}
                    </span>
                    <span className="bk-text">
                      <span className="bk-titel">{s.titel}{zustand === "erledigt" && <span className="sr-only"> (abgeschlossen)</span>}</span>
                      <span className="bk-zeile">{s.zeile}</span>
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
        )}

        {/* Permanente Live-Zusammenfassung (Schritt 1 + 2) — dieselbe Preisquelle
            wie Karten und Preiszusammenfassung (zentrales Price-View-Model).
            Sie scrollt normal mit; sobald sie oben aus dem Sichtfeld läuft,
            übernimmt die kompakte Leiste darunter. Der Wrapper trägt nur die
            Referenz für deren IntersectionObserver — er hat weder Rahmen noch
            Innenabstand, der Außenabstand der Leiste bleibt unverändert. */}
        {(step === 1 || step === 2) && (
          <>
            {/* Netto/Brutto: derselbe Umschalter wie in der Angebotsliste — reine Darstellung. Er steht über
                der Live-Leiste und nicht in ihr: die Leisten bleiben Zusammenfassungen ohne Bedienelemente. */}
            {/* Gesamtauftrag D: ab 1600 px stehen Umschalter und Live-Zusammenfassung als Seitenspalte neben der
                Arbeitsspalte (calculator.css). Darunter sind die beiden Wrapper reine Blöcke ohne eigene Gestalt. */}
            <div className="booking-side">
              <div className="booking-side-inner">
                <div className="booking-vat-row">
                  <span className="booking-vat-label" id="booking-vat-label">{VAT_TEXT.toggleLabel}</span>
                  <VatModeToggle vatMode={vatMode} onChange={waehleVatMode} labelledBy="booking-vat-label" />
                </div>
                <div ref={liveSummaryRef}>
                  <BookingLiveSummary tariff={tariff} priceView={priceView} pickupWindow={pickupWindow} vatMode={vatMode} />
                </div>
              </div>
            </div>
            <BookingStickySummary tariff={tariff} priceView={priceView} observeRef={liveSummaryRef} vatMode={vatMode} />
          </>
        )}

        {error && (typeof error === "object"
          ? <FormAlert tone="error" title={error.title} message={error.message} className="mb-16" />
          : <div className="alert alert-error mb-16" role="alert">{error}</div>)}
        {priceAcceptNotice && (
          <div className="alert alert-success mb-16" role="status" id="price-change-accepted">{priceAcceptNotice}</div>
        )}

        {/* ── Step 1: Übersicht ── */}
        {/* Premium-Redesign (2026-10-27): die Abschnitte eines Schritts stehen auf EINEM Blatt, getrennt durch
            Haarlinien statt vieler einzelner Karten; die Aktionen bilden den Fuß des Blatts. Nur Gestalt — Module,
            Reihenfolge, Texte und Bedingungen sind unverändert. */}
        {step === 1 && (
          <div className="booking-blatt booking-blatt--uebersicht">
            <OfferSummaryModule tariff={tariff} priceView={priceView} />

            {tariff.serviceType === "dropoff" && (
              <DropoffNoticeModule
                tariff={tariff}
                senderPrefill={{
                  postCode: bookingData?.form?.s_zip,
                  city:     bookingData?.form?.s_city,
                  country:  bookingData?.form?.s_country,
                  street:   bookingData?.form?.s_street,
                }}
                required={dropoffShopRequired}
                selectedShop={selectedDropoffShop}
              />
            )}

            {/* Einheitlicher Abholtermin: der Abschnitt steht bei JEDER Fahrerabholung — welche Variante
                (Regler, fester Zeitraum, „bereit ab", nur Datum) entscheidet das Modul an den Angebotsfeldern. */}
            {ownPickup && (
              <div className="calc-panel mb-16" id="booking-own-pickup">
                <div className="calc-panel-body">
                  <OwnPickupPanel status={ownPickup} busy={ownPickupBusy} error={ownPickupError}
                    chosen={uebergabeWunsch ? (uebergabeOffen ? null : uebergabeWunsch) : ownPickup.selected ? OWN_DAILY_PICKUP : COLLECTION}
                    collectionDay={tariff.pickupDate || tariff.collectionDate || null}
                    onSelect={waehleEigeneAbholung} onDeselect={waehleRegulaereAbholung}
                    onRetry={uebergabeWunsch || !ownPickup.available ? pruefeUebergabeErneut : null} />
                </div>
              </div>
            )}
            {tariff.serviceType === "pickup" && !isOwnPickupTariff(tariff) && !uebergabeWunsch && (
              <PickupWindowModule
                tariff={tariff}
                value={pickupWindow}
                onChange={waehlePickupWindow}
                hydration={pickupHydration}
                onReload={() => { setError(""); ladePickupErneut(); }}
                saveState={pickupSaveState}
              />
            )}

            <ShipmentSummaryModule
              senderAddr={fmtAddr("s")}
              recipientAddr={fmtAddr("r")}
              packageInfo={packageInfo}
              packageLines={packageLineTexts}
              orderContent={selectionContentText(flowShipment?.inventoryContext?.orderId ? flowShipment.inventoryContext.items : null)}
            />

            {/* Art der Lieferadresse — preisrelevant, deshalb VOR den optionalen Zusatzangaben. Nur für
                ein Angebot, das die Angabe nennt; sonst entsteht der Abschnitt gar nicht. */}
            {residentialRequired && (
              <ResidentialPriceInputModule
                view={residentialView}
                onSelect={waehleLieferadresse}
                onRetry={erneutZuschlagLaden}
                onRecalculate={handlePriceChangeRecalculate}
                onNavigateShipments={() => navigate("/dashboard?page=shipments")}
              />
            )}

            <AdditionalOptionsModule
              reference={form.reference}
              onReferenceChange={updReference}
              referenceEnabled={referenceEnabled}
              onReferenceEnabledChange={toggleReference}
              referenceError={referenceError || (referenzProblem ? referenzProblem.message : "")}
              referenceLength={referenceLength(form.reference)}
              referenceMaxLength={REFERENCE_MAX_LENGTH}
              // Referenzauftrag 2026-11-05 (B3): was mit der Referenz bei DIESEM Angebot geschieht — allein aus dem
              // Angebot (serverseitig bestimmt), kein Anbietername, keine eigene Ableitung.
              referenceLabelHint={referenceLabelHint({
                referenceOnLabel: tariff?.referenceOnLabel,
                referenceLabelVerifiedLength: tariff?.referenceLabelVerifiedLength,
                value: form.reference,
              })}
              labelFormatOptions={labelFormatOptions}
              labelDeliveryInfo={labelInfo}
              labelHandling={tariff?.labelHandling}
              labelFormatEnabled={labelFormatEnabled}
              onLabelFormatEnabledChange={toggleLabelFormat}
              trackingEmail={trackingEmail}
              onTrackingEmailChange={setTrackingEmail}
              trackingEmailEnabled={trackingEmailEnabled}
              onTrackingEmailEnabledChange={setTrackingEmailEnabled}
              trackingEmailError={(emailShowErrors && trackingEmailProblem) || zusatzmailFeldFehler("trackingEmail")}
              labelTrackingEmail={labelTrackingEmail}
              onLabelTrackingEmailChange={setLabelTrackingEmail}
              labelTrackingEmailEnabled={effectiveLabelTrackingEmailEnabled}
              onLabelTrackingEmailEnabledChange={setLabelTrackingEmailEnabled}
              labelTrackingEmailError={(emailShowErrors && labelTrackingEmailProblem) || zusatzmailFeldFehler("labelTrackingEmail")}
              labelFormat={labelFormat}
              onLabelFormatChange={setLabelFormat}
              showExternalDeliveryNote={showExternalDeliveryNote}
              externalDeliveryNoteNumber={externalDeliveryNoteNumber}
              onExternalDeliveryNoteNumberChange={setExternalDeliveryNoteNumber}
              deliveryNoteText={DELIVERY_NOTE_TEXT}
            />

            {modules.customs && (
              <CustomsModule
                exportReason={customsExportReason}
                onExportReasonChange={setCustomsExportReason}
                items={customsItems}
                onItemChange={updCustomsItem}
                onAddItem={addCustomsItem}
                onRemoveItem={removeCustomsItem}
                hsRequired={hsRequired}
                itemErrors={customsItemErrors}
                exportReasonError={customsExportReasonError}
                showErrors={customsShowErrors}
                invoiceMode={invoiceMode}
                onSelectInvoiceMode={selectInvoiceMode}
                commercialOnly={commercialOnly}
                proformaHint={docActive ? proformaBlockedHint : ""}
                invoiceNumber={customsInvoiceNumber}
                onInvoiceNumberChange={setCustomsInvoiceNumber}
                invoiceNumberError={invoiceNumberError}
                invoiceDate={customsInvoiceDate}
                onInvoiceDateChange={setCustomsInvoiceDate}
                invoiceDateError={customsInvoiceDateError}
                invoiceRemark={customsInvoiceRemark}
                onInvoiceRemarkChange={setCustomsInvoiceRemark}
                ci={{
                  status: ci.status,
                  message: ci.message,
                  messageType: ci.messageType,
                  errorScope: ci.errorScope,
                  onFileSelected: ci.upload,
                  onRemove: ci.remove,
                  onRetryStatus: ci.refreshStatus,
                }}
                user={user}
                eoriRequired={eoriRequired || !hasUsableEori(user?.eori_number)}
                onEoriSaved={() => { setEoriRequired(false); setError(""); }}
              />
            )}

            <SaveDraftAction
              // AUSSCHLIESSLICH der ConfidaraExpress-Sendungshandle (shipments.id).
              // Hier stand bookingData.shipmentId — die JUMiNGO-Referenz
              // ("s_"+32 Hex). POST /api/kunde/drafts/:id/save löst aber nur
              // shipments.id auf, und hasSavableShipmentId() verwarf die
              // Providerform korrekt: die Aktion war dadurch dauerhaft unsichtbar.
              shipmentId={bookingData?.ceShipmentId}
              // Entwurfszustand der „Zusätzlichen Optionen" — Schalter UND Werte.
              // Ohne diese Prop speicherte der Sendungsentwurf Adressen, Paket und
              // Versanddatum, aber KEINE der vier Optionen: ein fortgesetzter
              // Entwurf öffnete den Bereich leer, obwohl der Kunde ihn ausgefüllt
              // hatte. Die Invariante „aus heißt leer" setzt der Erbauer durch,
              // nicht diese Aufrufstelle — ein ausgeschalteter Schalter kann
              // deshalb keinen versteckten Wert mitspeichern.
              bookingOptions={buildDraftBookingOptions({
                referenceEnabled,
                reference: form.reference,
                trackingEmailEnabled,
                trackingEmail,
                labelTrackingEmailEnabled: effectiveLabelTrackingEmailEnabled,
                labelTrackingEmail,
                // TG22 Paket B: eine aktive Formatwahl nur, wenn dieses Angebot überhaupt eine anbietet.
                labelFormatEnabled: labelFormatOptions.length > 0 && labelFormatEnabled,
                labelFormat,
              })}
              onNavigateDrafts={() => navigate("/dashboard?page=drafts")}
              // Auch der zweite Entwurfspfad beendet nach bestätigtem Erfolg
              // den aktiven temporären ShippingFlow (seit dem Paket „leerer
              // Nullzustand" nur noch der Context — es wird nichts mehr in den
              // sessionStorage gespiegelt)
              // — derselbe Grund wie beim Formularentwurf: der Vorgang ist
              // jetzt sicher unter „Entwürfe" gespeichert, „Neue Sendung" darf
              // ihn nicht mehr resurrektieren. `location.state` (bookingData)
              // bleibt unangetastet — diese Seite bleibt bis zur nächsten
              // Navigation vollständig funktionsfähig.
              onSaved={clearFlow}
            />

            <div className="flex gap-12 booking-blatt-fuss">
              <button className="btn btn-outline" onClick={goBackToOffers}>Zurück</button>
              <button className="btn btn-primary btn-grow" onClick={goToStep2}>
                Weiter: Buchung
              </button>
            </div>
          </div>
        )}

        {/* ── Step 2: Buchung ── */}
        {step === 2 && (
          <div className="booking-blatt booking-blatt--buchung">
            <div className="calc-panel booking-confirm-panel mb-16">
              <div className="calc-panel-header booking-confirm-header">
                <h3>Verbindliche Bestellung</h3>
              </div>
              <div className="calc-panel-body">
                {/* ── Zusatzversicherung (Modul) — Sichtbarkeit über die Config ──
                    TG22 Residential: vor der Bindung der Lieferadresse gibt es keine Absicherung. */}
                {residentialRequired && residentialBlocks ? (
                  <p className="booking-ins-unavailable" id="insurance-after-residential">
                    {RESIDENTIAL_TEXT.insuranceAfterChoice}
                  </p>
                ) : insuranceOffer.insurable ? (
                  <InsuranceModule
                    insCards={insCards}
                    insuranceType={insuranceType}
                    onSelectType={handleSelectInsuranceType}
                    isInsured={isInsured}
                    tariff={tariff}
                    goodsValue={goodsValue}
                    onGoodsValueChange={handleGoodsValueChange}
                    onGoodsValueBlur={() => setInsShowErrors(true)}
                    goodsValueError={insShowErrors ? goodsValueError : ""}
                    // Aus dem Sendungsformular übernommen und dort bereits bepreist —
                    // hier nur noch sichtbar, nicht änderbar.
                    goodsValueLocked
                    insuranceValue={insuranceValue}
                    onInsuranceValueChange={handleInsuranceValueChange}
                    onInsuranceValueBlur={() => setInsShowErrors(true)}
                    insValueError={insShowErrors ? insValueError : ""}
                    insValueFieldVisible={insValueFieldVisible}
                    onRevealInsValue={() => setInsValueRevealed(true)}
                    insuranceValueMax={tierMax}
                    // E2: eine Teilversicherung sieht nie wie eine volle aus.
                    underinsuranceHint={!coverModel && isInsured ? underinsuranceHint(insuranceValue, goodsValue) : ""}
                    repriceError={repriceError}
                    repriceNotice={repriceNotice}
                    isRepricing={priceView.isRepricing}
                    isStale={priceView.isStale}
                    repriceConfirmed={priceView.status === PRICE_STATUS.REPRICE_CONFIRMED}
                    coverModel={coverModel}
                    excessValue={coverExcessValue(tariff)}
                    goodsAreNew={goodsAreNew}
                    goodsAreFragile={goodsAreFragile}
                    onGoodsAnswerChange={handleGoodsAnswer}
                    goodsAnswerErrors={insShowErrors
                      ? { goodsAreNew: goodsAreNewError, goodsAreFragile: goodsAreFragileError }
                      : {}}
                  />
                ) : insuranceOffer.notice ? (
                  <InsuranceCoverNotice
                    text={insuranceOffer.notice.text}
                    title={coverModel ? COVER_INSURANCE_TEXT.sectionTitle : INSURANCE_TEXT.sectionTitle}
                  />
                ) : (
                  <p className="booking-ins-unavailable">
                    Für diesen Tarif ist keine Zusatzversicherung verfügbar.
                  </p>
                )}

                <div className="booking-confirm-box">
                  <div className="booking-confirm-row">
                    <span className="text-sm text-muted">Versanddienstleister</span>
                    <span className="text-sm font-bold booking-confirm-val"><AnbieterText anbieter={publicCarrierDisplay(tariff).name} farbig={carrierLogoAnzeige(null).farbig}
                      text={carrierServiceLabel(publicCarrierDisplay(tariff).name, publicServiceName(tariff), " — ")} /></span>
                  </div>
                  {tariff.serviceType && (
                    <div className="booking-confirm-row">
                      <span className="text-sm text-muted">Serviceart</span>
                      <span className="text-sm font-bold booking-confirm-val">
                        {isOwnPickupTariff(tariff) ? `${OWN_PICKUP_TEXT.own}, ${ownPickupDayText(tariff.handoverDate)}` : tariff.serviceType === "pickup" ? "Abholung" : "Shopabgabe"}{publicDropoffLabel(tariff) ? ` · ${publicDropoffLabel(tariff)}` : ""}
                      </span>
                    </div>
                  )}
                  <div className="booking-confirm-row">
                    <span className="text-sm text-muted">Absender</span>
                    <span className="text-sm font-bold booking-confirm-val">{fmtAddr("s")}</span>
                  </div>
                  <div className={`booking-confirm-row${packageInfo ? "" : " mb-16"}`}>
                    <span className="text-sm text-muted">Empfänger</span>
                    <span className="text-sm font-bold booking-confirm-val">{fmtAddr("r")}</span>
                  </div>
                  {packageInfo && (
                    <div className={`booking-confirm-row mb-16${packageLineTexts ? " booking-confirm-row--extra" : ""}`}>
                      <span className="text-sm text-muted">Paket</span>
                      <span className="text-sm font-bold booking-confirm-val"><Werte>{packageInfo}</Werte></span>
                      {packageLineTexts && <PackageLinesDisclosure lines={packageLineTexts} />}
                    </div>
                  )}
                  <PriceSummaryModule
                    priceView={priceView}
                    paymentTerm={user?.payment_term || 7}
                    consolidated={isConsolidatedBilling(user)}
                    voucherLines={voucherApplied ? voucherPriceLines({ voucher, fallbackGross: priceView.totalGross }) : null}
                    vatMode={vatMode}
                  />
                  {/* Gutscheinfeld: unter der Preisaufstellung, VOR Bestätigungen und
                      Bestellknopf. Bewusst innerhalb derselben Übersichtskarte. */}
                  {voucherVerfuegbar && (
                    <VoucherModule
                      status={voucher.status}
                      code={voucher.code}
                      percent={voucher.percent}
                      inputCode={voucherInput}
                      onInputChange={setVoucherInput}
                      onApply={applyVoucher}
                      onRemove={removeVoucher}
                      disabled={loading}
                    />
                  )}
                </div>
                {voucherApplied && (
                  <div className="booking-test-note" role="note">
                    <span>
                      Testsendung: Diese Buchung wird als Test ausgeführt. Das erzeugte
                      Versandlabel ist ein <strong>Testlabel</strong> und darf nicht für den
                      realen Versand verwendet werden.
                    </span>
                  </div>
                )}
                {modules.printerNote && (
                  <div className="booking-printer-note" role="note">
                    <span>
                      Für diesen Tarif ist ein Drucker erforderlich, da das Versandlabel
                      vor Übergabe ausgedruckt werden muss.
                    </span>
                  </div>
                )}
                {isOwnPickupTariff(tariff) && (
                  <OwnPickupConfirmation status={ownPickup} checked={uebergabeBestaetigt} disabled={loading}
                    error={uebergabeBestaetigt ? "" : ownPickupConfirmError} onRetry={pruefeUebergabeErneut}
                    onChange={(ja) => { setOwnPickupBestaetigt(ja ? bestaetigungsSchluessel : null); if (ja) setOwnPickupConfirmError(""); }} />
                )}
                <TermsModule
                  legalContext={legalContext}
                  accepted={agbAccepted}
                  onChange={setAgbAccepted}
                  prohibitedAccepted={prohibitedGoodsAccepted}
                  onProhibitedChange={(v) => { setProhibitedGoodsAccepted(v); if (v) setProhibitedShowError(false); }}
                  prohibitedError={prohibitedShowError && !prohibitedGoodsAccepted
                    ? "Bitte bestätigen Sie, dass die Sendung keine ausgeschlossenen Gegenstände enthält."
                    : ""}
                />
                <BookingActionModule
                  error={error}
                  conflict={conflict}
                  addressError={addressError}
                  recalcNotice={recalcNotice}
                  inventoryNotice={inventoryNotice}
                  onNavigateInventory={(ziel) => navigate(ziel === "order"
                    ? `/inventory/orders/${flowShipment.inventoryContext.orderId}` : `/dashboard?page=${ziel}`)}
                  loading={loading}
                  wartet={wartet}
                  wartenEndet={wartenEndet}
                  onWartenBeenden={beendeWarten}
                  agbAccepted={agbAccepted}
                  prohibitedGoodsAccepted={prohibitedGoodsAccepted}
                  insuranceBlocksBooking={insuranceBlocksBooking}
                  pickupBlocksBooking={pickupHydrationBlocks}
                  pickupLoading={pickupHydrationBlocks && pickupHydration.loading}
                  pickupLoadError={pickupHydrationBlocks && pickupHydration.error}
                  onReloadPickup={ladePickupErneut}
                  dropoffShopBlocksBooking={dropoffShopBlocks}
                  voucherChecking={voucherChecking}
                  legalBlocksBooking={legalBlocksBooking}
                  // F1: schon VOR dem Klick, wenn das Konto laut Backend noch nicht buchungsbereit
                  // ist; nach einer 422-Antwort deren Text. Der Bestellknopf bleibt — das Backend
                  // entscheidet, und ein im anderen Tab ergänztes Profil darf nicht gesperrt werden.
                  profileHint={profileHint || bookingProfileNotice(user?.bookingProfile)}
                  billingModeHint={billingModeHint}
                  // Paket F: Buchungsrahmen — Vorab-Hinweis (Anzeige) und der 409-Befund mit dem Weg zu den Rechnungen.
                  creditHint={bookingCreditHint(credit, priceView.totalGross)}
                  creditNotice={creditNotice}
                  onNavigateInvoices={() => navigate("/dashboard?page=invoices")}
                  onNavigateProfile={() => navigate(PROFILE_DASHBOARD_TARGET)}
                  onBook={doBook}
                  onNavigateShipments={() => navigate("/dashboard?page=shipments")}
                  onNavigateNew={() => navigate("/dashboard?page=new")}
                  onRecalculate={handlePriceChangeRecalculate}
                  priceChangeNotice={pendingPriceChangeNotice(priceChange)}
                  onReviewPriceChange={() => setDismissedPriceChange(null)}
                  priceChangeActionRef={priceChangeActionRef}
                  userEmail={user?.email}
                />
              </div>
            </div>
            <button className="btn btn-outline btn-full booking-blatt-zurueck" onClick={() => setStep(1)} disabled={loading}>Zurück zur Übersicht</button>
          </div>
        )}

        {/* ── Step 3: Buchung erfolgreich ── */}
        {/* Schritt 3 — der Erfolgsbildschirm. Oberfläche, Texte und Bedingungen liegen
            WÖRTLICH in components/booking/BookingSuccessStep.jsx; hier steht nur noch,
            WANN er erscheint und WAS er bekommt. Die Komponente lädt nichts nach: nach
            einer bezahlten Bestellung darf diese Anzeige von keinem Request abhängen. */}
        {step === 3 && booking && (
          <BookingSuccessStep
            booking={booking}
            bookingData={bookingData}
            tariff={tariff}
            priceView={priceView}
            user={user}
            invoiceDeliveryMode={invoiceDeliveryMode}
            proformaEntry={proformaEntry}
            navigate={navigate}
            clearFlow={clearFlow}
            vatMode={vatMode}
            reference={referenceEnabled && typeof form.reference === "string" && form.reference.trim() ? form.reference.trim() : null}
          />
        )}

      </div>

      {/* ── F3: Preisdrift-Dialog („Preisänderung erkannt") — Premium-Overlay ──
          Erscheint bei /book-Antwort 409 PRICE_CHANGED (none-Pfad). Ruhige,
          nicht-aggressive Optik; der Nutzer entscheidet bewusst zwischen
          Neuberechnung und Fortfahren zum neuen Preis. */}
      {priceChangeDialogOpen && (
        <div
          className="price-drift-overlay"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !priceAccepting) { setDismissedPriceChange(priceChange); setPriceAcceptError(""); } }}
        >
          <div
            className="price-drift-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="price-drift-title"
            aria-describedby="price-drift-desc"
            ref={priceDriftRef}
          >
            <h2 id="price-drift-title" className="price-drift-title">{PREISAENDERUNG_TITEL}</h2>
            <p id="price-drift-desc" className="price-drift-desc">
              {priceChange.insured ? COVER_PRICE_CHANGE_TEXT.intro : PREISAENDERUNG_TEXT[priceChange.kind]}
            </p>

            {/* Der Vergleich erscheint NUR, wenn beide Beträge tatsächlich in der
                Antwort standen. Fehlt einer, gäbe `money()` ihn als „0,00 €" aus —
                also zwei erfundene Zahlen in genau dem Dialog, der um eine
                Preisbestätigung bittet. */}
            {preisIstBestaetigbar(priceChange) && (
              <div className="price-drift-compare">
                <div className="price-drift-col">
                  {/* Beide Beträge sind Bruttobeträge des Servers — ausdrücklich so benannt, weil die Seite
                      auch in der Nettoanzeige stehen kann (Netto/Brutto, 2026-10-02). */}
                  <span className="price-drift-col-label">Bisheriger Preis ({VAT_TEXT.gross})</span>
                  <span className="price-drift-old">{money(priceChange.oldPrice)}</span>
                </div>
                <div className="price-drift-col price-drift-col--new">
                  <span className="price-drift-col-label">Neuer Preis ({VAT_TEXT.gross})</span>
                  <span className="price-drift-new">{money(priceChange.newPrice)}</span>
                </div>
              </div>
            )}

            {/* TG22 Paket A: die serverseitige Zusammensetzung — was sich geändert hat (Versand oder
                Absicherung) und was gleich blieb. Ohne Serverangabe keine Zeilen. */}
            {priceChange.insured && priceChangeBreakdownLines(priceChange).length > 0 && (
              <ul className="price-drift-breakdown">
                {priceChangeBreakdownLines(priceChange).map((zeile) => (
                  <li key={zeile.id} className="price-drift-breakdown-row" data-changed={zeile.changed ? "true" : "false"}>
                    <span className="price-drift-breakdown-label">{zeile.label}</span>
                    <span className="price-drift-breakdown-value">
                      {zeile.changed
                        ? <>{money(zeile.oldGross)} → {money(zeile.newGross)}</>
                        : <>{money(zeile.newGross)} · {COVER_PRICE_CHANGE_TEXT.unchanged}</>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {priceAcceptError && (
              <p className="field-error price-drift-error" role="alert">{priceAcceptError}</p>
            )}

            <div className="price-drift-actions">
              <button
                type="button"
                id="price-drift-recalculate"
                className="btn btn-outline price-drift-btn"
                onClick={handlePriceChangeRecalculate}
                disabled={loading || priceAccepting}
              >
                {PREISAENDERUNG_NEU_BERECHNEN}
              </button>
              {/* Ohne bestätigbares Paar gibt es diesen Knopf GAR NICHT — nicht als
                  deaktivierte Fassung. Ein gesperrter Knopf behauptete einen Weg, den
                  der Server für dieses Angebot nicht anbietet. */}
              {preisIstBestaetigbar(priceChange) && (
                <button
                  type="button"
                  id="price-drift-accept"
                  className="btn btn-primary price-drift-btn"
                  onClick={continueWithNewPrice}
                  disabled={loading || priceAccepting}
                >
                  {priceChange.insured
                    ? (priceAccepting ? <><span className="spinner" /> {COVER_PRICE_CHANGE_TEXT.accepting}</> : COVER_PRICE_CHANGE_TEXT.acceptLabel)
                    : (loading ? <><span className="spinner" /> Wird gebucht…</> : PREISAENDERUNG_FORTFAHREN)}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── P0: Abholzeitfenster-Drift-Dialog („Abholzeitfenster geändert") ──
          Erscheint bei /book-Antwort 409 PICKUP_WINDOW_CHANGED. Zeigt die neuen
          verfügbaren Grenzen, stoppt die Buchung und überschreibt das gewählte
          Fenster NICHT still. Der Nutzer entscheidet bewusst: Angebote neu
          berechnen ODER das neue vollständige Fenster übernehmen (Draft NULL/NULL,
          erst danach erneut buchbar). Bewusst KEINE generische Duplikatmeldung. */}
      {pickupWindowChanged && (
        <div
          className="price-drift-overlay"
          role="presentation"
          onMouseDown={(e) => { if (e.target === e.currentTarget && !pickupResetting) setPickupWindowChanged(null); }}
        >
          <div
            className="price-drift-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pickup-drift-title"
            aria-describedby="pickup-drift-desc"
            ref={pickupDriftRef}
          >
            <h2 id="pickup-drift-title" className="price-drift-title">Abholzeitfenster geändert</h2>
            <p id="pickup-drift-desc" className="price-drift-desc">
              Das bisher angezeigte Abholzeitfenster ist nicht mehr verfügbar. Es wurde nichts gebucht.
            </p>

            {/* Ohne neues Fenster (der Tarif nennt keines mehr) steht hier keine erfundene Zeit — nur der Satz darunter. */}
            {pickupWindowChanged.availableFrom && pickupWindowChanged.availableUntil ? (
              <div className="price-drift-compare" style={{ justifyContent: "center" }}>
                <div className="price-drift-col price-drift-col--new">
                  <span className="price-drift-col-label">{pickupWindowChanged.adjustable === false ? "Abholzeitfenster jetzt" : "Neu verfügbar"}</span>
                  <span className="price-drift-new">{pickupWindowChanged.availableFrom}–{pickupWindowChanged.availableUntil} Uhr</span>
                </div>
              </div>
            ) : (
              <p className="price-drift-desc">Für diesen Tarif nennt der Versanddienstleister kein Abholzeitfenster mehr.</p>
            )}
            {pickupWindowChanged.adjustable === false && pickupWindowChanged.availableFrom && pickupWindowChanged.availableUntil && (
              <p className="price-drift-desc">Dieses Zeitfenster ist fest vorgegeben und kann nicht eingeengt werden.</p>
            )}
            {Number.isFinite(pickupWindowChanged.minimumMinutes) && pickupWindowChanged.minimumMinutes > 0 && (
              <p className="price-drift-desc">Mindestdauer des Fensters: {formatDuration(pickupWindowChanged.minimumMinutes)}</p>
            )}

            {pickupResetError && <div className="alert alert-error mb-16">{pickupResetError}</div>}

            <div className="price-drift-actions">
              <button
                type="button"
                className="btn btn-outline price-drift-btn"
                onClick={handlePickupWindowRecalculate}
                disabled={pickupResetting}
              >
                Angebote neu berechnen
              </button>
              {/* Ohne neue Zeiten gibt es nichts zu übernehmen — dann bleibt nur die Neuberechnung. */}
              {pickupWindowChanged.availableFrom && pickupWindowChanged.availableUntil && (
                <button
                  type="button"
                  className="btn btn-primary price-drift-btn"
                  onClick={acceptNewPickupWindow}
                  disabled={pickupResetting}
                >
                  {pickupResetting ? <><span className="spinner" /> Wird übernommen…</> : "Neues Zeitfenster übernehmen"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
