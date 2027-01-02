import React, { useState, useRef, useEffect, useSyncExternalStore } from "react";
import { PageHeader } from "../ui/PageHeader";
import { StatusBadge } from "../ui/StatusBadge";
import { apiFetch } from "../../api/client";
import { normalizeThrownError } from "../../utils/apiError.mjs";
import { countries } from "../../utils/countries";
import { useLaunchScope } from "../../hooks/useLaunchScope";
import { CUSTOMS_UI_ENABLED } from "../../config/launchMode.mjs";
import { useAuth } from "../../context/AuthContext";
import { EmailChangeSection } from "./EmailChangeSection";
// Die Passwortänderung ist eine eigene Abschnittskomponente (wortgleich ausgelagert),
// damit das Partnerportal sie ebenfalls nutzen kann.
import { PasswordChangeSection } from "./PasswordChangeSection";
// Die drei Einstellungskarten mit eigener Speicherstrecke (Lieferschein,
// Abrechnungsart, Firmenlogo) sind eigenständige Abschnittskomponenten nach dem
// Vorbild der EmailChangeSection — jede trägt ihren Zustand selbst.
import { DeliveryNoteCard } from "./DeliveryNoteCard";
import { AvvKarte } from "../avv/AvvKarte";
import { BillingModeCard } from "./BillingModeCard";
import { CompanyLogoCard } from "./CompanyLogoCard";
import { AppInstallCard } from "./AppInstallCard";
import { SettingsSection } from "./ProfileCardHead";
import {
  companyBaseline, contactBaseline,
  buildCompanyPatch, buildContactPatch,
  validateCompanyForm, validateContactForm, isFormValid,
  canSaveCompany, canSaveContact, isEditActionDisabled, contactSaveConfirmed, companySaveConfirmed,
  companyAddressLine, paymentTermValue, PROFILE_TEXT,
  mapApiProfileError,
} from "../../utils/profileView.mjs";
import { customerNumberOf, NOT_ASSIGNED_TEXT, NUMBER_LABELS } from "../../utils/businessNumbers.mjs";
// Phase 1 (Canonical v2.117): monatliches Versandvolumen — Anzeige und Auswahl aus derselben Quelle wie die Registrierung.
import { SHIPMENT_VOLUME_OPTIONS, SHIPMENT_VOLUME_QUESTION, SHIPMENT_VOLUME_TEXT, shipmentVolumeLabel } from "../../utils/shipmentVolume.mjs";
// Nur der Hilfetext des EORI-Felds. Formatprüfung und Normalisierung laufen bereits in
// profileView.mjs (companyBaseline/buildCompanyPatch/validateCompanyForm) — hier steht
// keine zweite Regel.
import { EORI_HINT, eoriFieldError } from "../../utils/eori.mjs";
import { accountInitials, accountDisplayName } from "../../utils/accountIdentity.mjs";
import { bookingProfileNotice } from "../../utils/bookingProfileView.mjs";
import { CopyableNumber } from "../ui/CopyableNumber";
import { AddressSuggestInput } from "../address/AddressSuggestInput";
import { AddressStatusLine } from "../address/AddressStatusLine";
import { useAddressValidation } from "../../hooks/useAddressValidation";
import { applyAddressSuggestion, cityFromSuggestion, countryFirstHint } from "../../utils/addressValidationView.mjs";
import { cityPlaceholder, postalCodePlaceholder } from "../../utils/addressPlaceholders.mjs";
import { postalCodeInputMode } from "../../utils/postalCode.mjs";
import { profilAbschnittAbonnieren, profilAbschnittEinloesen, profilAbschnittWunsch } from "../../utils/profilAbschnitt.mjs";
import { useAbschnittSprung } from "../../hooks/useAbschnittSprung";

// Benötigt Backend: PATCH /kunde/profil — bereichsweise Teilupdates:
//   Unternehmensdaten → { company_name, vat_id, eori_number, street, zip, city, country }
//   Ansprechpartner   → { name, contact_email, contact_phone }
// Response: { user: { ...aktualisiertes User-Objekt } }
//
// Die Passwortänderung (PATCH /kunde/password) steht in PasswordChangeSection.jsx.
//
// Auftrag 2 / P8 (2026-10-17): Kontakt-E-Mail und Telefon des Ansprechpartners sind optional und eigene
// Stammdaten (users.contact_email / users.contact_phone) — NICHT die Login-E-Mail. „Gespeichert" erscheint nur,
// wenn die Serverantwort die gesendeten Werte trägt (contactSaveConfirmed); ein Backend, das die Felder still
// ignoriert, zeigt so keinen falschen Erfolg.

export function Profile({ user, utility }) {
  const { updateUser } = useAuth();

  // Bereichsweise Bearbeitung: höchstens EINE Karte gleichzeitig im Edit-Modus.
  const [editCard, setEditCard] = useState(null);   // null | "company" | "contact"
  const [companyForm, setCompanyForm] = useState(null);
  const [contactForm, setContactForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [cardError, setCardError] = useState("");
  // Feldbezogene Fehler (Client-Validierung und Backend-`field`) — werden direkt am
  // betroffenen Eingabefeld angezeigt statt nur als Kartenmeldung.
  const [fieldErrors, setFieldErrors] = useState({});
  const [savedCard, setSavedCard] = useState("");    // dezente gemeinsame Erfolgsmeldung

  // Lieferschein, Abrechnungsart und Firmenlogo sind eigenständige
  // Abschnittskomponenten (DeliveryNoteCard, BillingModeCard, CompanyLogoCard)
  // mit je eigenem Zustand und eigener Speicherstrecke — siehe Imports oben.

  const companyBtnRef = useRef(null);
  const contactBtnRef = useRef(null);
  const refocusRef = useRef(null);

  // „Sicherheit & Passwort“ im Profilmenü (2026-11-08): die Kontoeinstellungen öffnen und in den Abschnitt „Sicherheit“
  // springen. Der Wunsch ist gemeldeter Zustand (utils/profilAbschnitt.mjs): er greift beim Mount UND bei schon offenen
  // Kontoeinstellungen; eingelöst wird er genau einmal, ausgerichtet und fokussiert über den gemeinsamen Sprung.
  const sicherheitRef = useRef(null);
  const sicherheitTitelRef = useRef(null);
  const abschnittWunsch = useSyncExternalStore(profilAbschnittAbonnieren, profilAbschnittWunsch, () => null);
  const [sicherheitSprung, setSicherheitSprung] = useState(false);
  useEffect(() => {
    if (abschnittWunsch !== "sicherheit" || !profilAbschnittEinloesen("sicherheit")) return;
    setSicherheitSprung(true);
  }, [abschnittWunsch]);
  useAbschnittSprung(sicherheitSprung, sicherheitRef, sicherheitTitelRef, () => setSicherheitSprung(false), { oben: true });

  // Fokus nach Schließen (Speichern/Abbrechen) zurück auf den jeweiligen
  // „Bearbeiten"-Button (Accessibility §20). Kein Fokus-Diebstahl beim Erst-Mount.
  useEffect(() => {
    if (editCard === null && refocusRef.current) {
      const el = refocusRef.current === "company" ? companyBtnRef.current : contactBtnRef.current;
      el?.focus();
      refocusRef.current = null;
    }
  }, [editCard]);

  const companyBase = companyBaseline(user);
  const contactBase = contactBaseline(user);
  // Nur die Länder, die ConfidaraExpress heute anbietet — die Liste kommt vom Server
  // (GET /api/shipping/launch-scope), nicht aus einer zweiten Aufzählung im Client.
  // Die ANZEIGE eines gespeicherten Landes läuft weiter über die volle Liste: ein Konto,
  // das noch ein nicht mehr angebotenes Land trägt, soll seinen Wert lesbar sehen und
  // nicht plötzlich einen rohen Ländercode.
  const { countries: launchCountries } = useLaunchScope();
  // Adressvorschläge und -prüfung der Geschäftsanschrift (zugleich Rechnungsanschrift) —
  // dieselbe zentrale Logik wie in allen Adressformularen; nur aktiv, solange die Karte
  // „Unternehmensdaten“ bearbeitet wird. Das Speichern hängt nicht am Ergebnis.
  const companyAddressCheck = useAddressValidation({
    country: companyForm?.country, postalCode: companyForm?.zip,
    city: companyForm?.city, street: companyForm?.street,
    enabled: editCard === "company" && companyForm !== null,
  });
  useEffect(() => {
    if (companyAddressCheck.cityOptions.length === 1 && companyForm && !String(companyForm.city || "").trim()) {
      setCompanyForm((p) => (p && !String(p.city || "").trim() ? { ...p, city: companyAddressCheck.cityOptions[0] } : p));
    }
  }, [companyAddressCheck.cityOptions]); // eslint-disable-line react-hooks/exhaustive-deps
  const applyCompanyAddress = (item) => {
    const patch = applyAddressSuggestion({ country: companyForm?.country, street: companyForm?.street }, item);
    if (!patch.street) return;
    companyAddressCheck.markSelected(patch.street);
    updCompany("street", patch.street);
    if (patch.postalCode) updCompany("zip", patch.postalCode);
    if (patch.city) updCompany("city", patch.city);
  };
  const countryName = countries.find(c => c.code === user?.country)?.name;
  const paymentTerm = paymentTermValue(user);
  // Kundennummer ausschließlich aus dem API-Feld customer_number — nie aus user.id abgeleitet.
  const customerNumber = customerNumberOf(user);
  const addressLine = companyAddressLine(user);
  // F1: was dem Konto für eine Buchung noch fehlt (Status vom Backend, null = kein Hinweis).
  const bookingNotice = bookingProfileNotice(user?.bookingProfile);

  const startCompanyEdit = () => {
    setCompanyForm(companyBaseline(user));
    setCardError(""); setFieldErrors({}); setSavedCard(""); setEditCard("company");
  };
  const startContactEdit = () => {
    setContactForm(contactBaseline(user));
    setCardError(""); setFieldErrors({}); setSavedCard(""); setEditCard("contact");
  };
  const cancelEdit = () => {
    refocusRef.current = editCard;
    setCardError(""); setFieldErrors({});
    setCompanyForm(null); setContactForm(null);
    setEditCard(null);
  };

  const clearFieldError = (k) => setFieldErrors(p => {
    if (!p[k]) return p;
    const n = { ...p }; delete n[k]; return n;
  });
  const updCompany = (k, v) => { clearFieldError(k); setCompanyForm(p => ({ ...p, [k]: v })); };
  const updContact = (k, v) => { clearFieldError(k); setContactForm(p => ({ ...p, [k]: v })); };

  const saveCard = async (which) => {
    const form = which === "company" ? companyForm : contactForm;
    const errors = which === "company" ? validateCompanyForm(form, companyBase) : validateContactForm(form);
    // Ungültige Pflichtfelder werden gar nicht erst abgesendet.
    if (!isFormValid(errors)) { setFieldErrors(errors); setCardError(Object.values(errors)[0]); return; }
    const patch = which === "company" ? buildCompanyPatch(form) : buildContactPatch(form);

    if (saving) return; // Doppelklick-/Mehrfachversand-Schutz
    setSaving(true); setCardError(""); setFieldErrors({});
    try {
      // auth: true → ein echter Session-401 löst korrekt den globalen Logout aus.
      // Fachliche Validierungsfehler kommen als 400 zurück und loggen NICHT aus.
      const r = await apiFetch(`/kunde/profil`, {
        method: "PATCH",
        auth: true,
        body: JSON.stringify(patch),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        // Feldbezogene Backendfehler (z. B. geleerter Firmenname) am richtigen Feld
        // zeigen; alles andere bleibt die allgemeine Kartenmeldung.
        const { fieldErrors: fe, generalError } = mapApiProfileError(d);
        setFieldErrors(fe);
        setCardError(generalError || Object.values(fe)[0] || "");
        setSaving(false);
        return;
      }
      // Serverwahrheit aus der PATCH-Antwort (RETURNING-Zeile) übernehmen. updateUser
      // merged über den bestehenden State → pendingEmailChange bleibt erhalten.
      // F1: die Buchungsbereitschaft steht TOP-LEVEL neben `user` und wird mit ihr neu
      // gesetzt — sonst bliebe der Hinweis nach dem Ergänzen der Anschrift stehen.
      if (d.user) updateUser({ ...d.user, bookingProfile: d.bookingProfile ?? null });
      if (which === "contact" && !contactSaveConfirmed(patch, d.user)) {
        // Die Karte bleibt offen, die Eingaben bleiben stehen — kein „Gespeichert" für nicht übernommene Werte.
        setCardError(PROFILE_TEXT.contactSaveNotConfirmed);
        setSaving(false);
        return;
      }
      // Phase 1: dasselbe für das Versandvolumen — ein Server ohne das Feld verwirft es still.
      if (which === "company" && !companySaveConfirmed(patch, d.user)) {
        setCardError(SHIPMENT_VOLUME_TEXT.notConfirmed);
        setSaving(false);
        return;
      }
      refocusRef.current = which;
      setSavedCard(which);
      setCompanyForm(null); setContactForm(null);
      setEditCard(null);
    } catch (e) {
      // Editmodus offen lassen, Eingaben erhalten, verständliche Meldung zeigen.
      // Zentrale Transportklassifizierung statt rohem e.message: ein
      // Verbindungsabbruch hieß hier vorher wortwörtlich „Failed to fetch".
      setCardError(normalizeThrownError(e).message);
    }
    setSaving(false);
  };

  // ── Render-Helfer ──────────────────────────────────────────────────────────
  // Der gemeinsame Abschnitt (SettingsSection) kommt aus ProfileCardHead.jsx —
  // dieselbe Fassung nutzen auch die drei ausgelagerten Einstellungsabschnitte.
  // „Bearbeiten" steht als umrandeter Knopf rechts im Kopf der Karte (Premium UX 4.0, A5); der
  // zugängliche Name nennt zusätzlich den Bereich und enthält das sichtbare Wort.
  const editButton = (card, ref, onClick, label) => (
    <button
      type="button"
      ref={ref}
      className="btn btn-outline btn-sm profile-card-edit-action"
      onClick={onClick}
      disabled={isEditActionDisabled(editCard, card)}
      aria-label={label}
    >
      Bearbeiten
    </button>
  );

  const renderRows = (items) => items.map((it, i) => (
    <div key={i} className={`profile-row${i < items.length - 1 ? " profile-row-border" : ""}`}>
      <span className="profile-row-key">{it.k}</span>
      <span className={`profile-row-val${it.empty ? " profile-row-empty" : ""}`}>{it.v}</span>
    </div>
  ));

  // Pflichtfeld-Sternchen (rein visuell; das Eingabefeld trägt required/aria-required).
  const req = <span className="profile-req" aria-hidden="true">*</span>;
  const fieldErr = (k) => fieldErrors[k]
    ? <span className="profile-field-error" role="alert">{fieldErrors[k]}</span>
    : null;
  // Gemeinsame Props für die beiden B2B-Pflichtfelder.
  const requiredProps = (k) => ({
    required: true,
    "aria-required": "true",
    "aria-invalid": fieldErrors[k] ? "true" : undefined,
    className: `field-input${fieldErrors[k] ? " field-input-error" : ""}`,
  });

  const renderCardActions = (which, canSave) => (
    <div className="profile-form-actions">
      <button type="button" className="btn btn-outline" onClick={cancelEdit} disabled={saving}>Abbrechen</button>
      <button type="button" className="btn btn-primary" onClick={() => saveCard(which)} disabled={!canSave}>
        {saving ? <><span className="spinner" /> Wird gespeichert…</> : "Speichern"}
      </button>
    </div>
  );

  const renderCompanyCard = () => {
    const editing = editCard === "company";
    return (
      <SettingsSection
        title={PROFILE_TEXT.companyTitle}
        subtitle={PROFILE_TEXT.companySubtitle}
        action={!editing && editButton("company", companyBtnRef, startCompanyEdit, "Unternehmensdaten bearbeiten")}
      >
        {editing ? (
          <div className="profile-form-body profile-inline-form">
            {cardError && (
              <div className="alert alert-error mb-16" role="alert">{cardError}</div>
            )}
            <p className="profile-required-hint">
              Firmenname ist eine Pflichtangabe — ConfidaraExpress ist eine reine Geschäftskundenplattform.
            </p>
            <div className="field">
              <label className="field-label" htmlFor="pf-company-name">Firmenname {req}</label>
              <input id="pf-company-name" {...requiredProps("company_name")} value={companyForm.company_name}
                onChange={e => updCompany("company_name", e.target.value)}
                autoComplete="organization" />
              {fieldErr("company_name")}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pf-vat">USt-ID</label>
              <input id="pf-vat" className="field-input" value={companyForm.vat_id}
                onChange={e => updCompany("vat_id", e.target.value)} placeholder="DE123456789" />
            </div>
            {/* ── Launch-Modus: die EORI-Nummer wird nicht erfasst ──────────────────────
                Sie identifiziert den Ausführer gegenüber dem Zoll und wird ausschließlich
                für eine zollpflichtige Sendung gebraucht. Solange ConfidaraExpress keinen
                Drittlandversand anbietet, wäre das Feld eine Abfrage ohne Verwendung — und
                ein Stammdatum, das der Kunde pflegt, ohne dass es je gelesen wird.

                Der gespeicherte Wert bleibt unangetastet: `users.eori_number` wird nicht
                geleert, nicht migriert und beim Speichern der Unternehmenskarte nicht
                überschrieben (`buildCompanyPatch` sendet nur geänderte Felder, und dieses
                kann sich ohne Eingabefeld nicht ändern). Für Customs V2 fällt hier nur die
                Bedingung weg — Feld, Hilfetext, Formatprüfung und `utils/eori.mjs` sind
                vollständig erhalten. */}
            {CUSTOMS_UI_ENABLED && <div className="field">
              {/* Optional — bewusst OHNE Pflichtsternchen: die EORI ist ein Stammdatum,
                  kein Registrierungserfordernis. Verlangt wird sie ausschließlich beim
                  Buchen einer zollpflichtigen Sendung, und dort sagt es die Buchungsseite.
                  Der Hilfetext nennt den Zweck und behauptet NICHT, die Eingabe sei damit
                  behördlich geprüft — geprüft wird nur das Format. */}
              <label className="field-label" htmlFor="pf-eori">EORI-Nummer</label>
              <input id="pf-eori" className="field-input" value={companyForm.eori_number}
                onChange={e => updCompany("eori_number", e.target.value)}
                placeholder="DE123456789012345" autoComplete="off"
                aria-describedby="pf-eori-hint" />
              <span className="field-hint" id="pf-eori-hint">{EORI_HINT}</span>
              {/* Der Formatfehler kommt hier AUCH aus der Clientprüfung, nicht nur aus einer
                  Backendantwort: ein ungültiges Format sperrt den Speichern-Knopf, und ein
                  gesperrter Knopf ohne Begründung ist genau das Muster, das dieses Projekt
                  an anderer Stelle als Fehler festgehalten hat. Gezeigt wird er erst, wenn
                  tatsächlich etwas eingetippt wurde — ein leeres Feld ist gültig. Ein
                  Backendfehler am selben Feld hat Vorrang (er ist die Serverwahrheit). */}
              {fieldErr("eori_number")
                || (eoriFieldError(companyForm.eori_number)
                  ? <span className="profile-field-error" role="alert">{eoriFieldError(companyForm.eori_number)}</span>
                  : null)}
            </div>}
            {/* Land ZUERST (wie in „Neue Sendung“): Adressvorschläge gelten immer für ein Land.
                Stand es hinter PLZ und Ort, suchte eine ausländische Anschrift noch im zuvor
                gespeicherten Land. */}
            <div className="field">
              <label className="field-label" htmlFor="pf-country">Land</label>
              <select id="pf-country" className="field-input field-select" value={companyForm.country}
                onChange={e => updCompany("country", e.target.value)}>
                {launchCountries.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pf-street">Straße & Hausnummer</label>
              <AddressSuggestInput id="pf-street" value={companyForm.street}
                onChange={(v) => updCompany("street", v)}
                onSelect={applyCompanyAddress}
                suggestions={companyAddressCheck.streetOptions}
                loading={companyAddressCheck.streetLoading}
                noResults={companyAddressCheck.streetNoResults}
                hint={countryFirstHint(companyForm.country) || undefined} />
            </div>
            <div className="field-row field-row-2">
              <div className="field">
                <label className="field-label" htmlFor="pf-zip">PLZ</label>
                <input id="pf-zip" className="field-input" value={companyForm.zip}
                  onChange={e => updCompany("zip", e.target.value)} autoComplete="postal-code"
                  placeholder={postalCodePlaceholder(companyForm.country)} inputMode={postalCodeInputMode(companyForm.country)} />
              </div>
              <div className="field">
                <label className="field-label" htmlFor="pf-city">Stadt</label>
                <AddressSuggestInput id="pf-city" value={companyForm.city}
                  onChange={(v) => updCompany("city", v)}
                  onSelect={(item) => updCompany("city", cityFromSuggestion(item))}
                  suggestions={companyAddressCheck.cityOptions}
                  placeholder={cityPlaceholder(companyForm.country)} />
              </div>
            </div>
            {/* Ergebnis der Adressprüfung — ein Hinweis, nie eine Sperre des Speicherns. */}
            <AddressStatusLine
              status={companyAddressCheck.status}
              reason={companyAddressCheck.reason}
              citySuggestions={companyAddressCheck.cityOptions}
              onPickCity={(c) => updCompany("city", c)}
            />
            {/* Phase 1 (Canonical v2.117): dieselben acht Angaben wie bei der Registrierung. „Keine Angabe" gibt es
                nur, solange nichts gewählt ist — ein gesetzter Wert lässt sich ändern, aber nicht leeren (der Server
                lehnt es ab, und buildCompanyPatch sendet ohne Wahl nichts). */}
            <div className="field">
              <label className="field-label" htmlFor="pf-volume">{SHIPMENT_VOLUME_QUESTION}</label>
              <select id="pf-volume" className="field-input field-select" value={companyForm.monthly_shipment_volume}
                onChange={e => updCompany("monthly_shipment_volume", e.target.value)}>
                {!shipmentVolumeLabel(companyBase.monthly_shipment_volume) && <option value="">{SHIPMENT_VOLUME_TEXT.none}</option>}
                {SHIPMENT_VOLUME_OPTIONS.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
              </select>
              {fieldErr("monthly_shipment_volume")}
            </div>
            {renderCardActions("company", canSaveCompany(companyForm, companyBase, saving))}
          </div>
        ) : (
          <div className="profile-section-body">
            {renderRows([
              { k: "Firmenname", v: user?.company_name || "Nicht angegeben", empty: !user?.company_name },
              { k: "USt-ID", v: user?.vat_id || "Noch nicht hinterlegt", empty: !user?.vat_id },
              // Im Launch-Modus gibt es kein Eingabefeld dafür (siehe oben) — eine Zeile
              // „Noch nicht hinterlegt" für etwas, das man nicht hinterlegen kann, wäre eine
              // Aufforderung ins Leere. Der gespeicherte Wert bleibt in der Datenbank.
              ...(CUSTOMS_UI_ENABLED
                ? [{ k: "EORI-Nummer", v: user?.eori_number || "Noch nicht hinterlegt", empty: !user?.eori_number }]
                : []),
              { k: "Adresse", v: addressLine || "Keine Adresse hinterlegt", empty: !addressLine },
              { k: "Land", v: countryName || "Nicht angegeben", empty: !countryName },
              // Phase 1: Bestandskonten ohne Angabe sehen „Keine Angabe" — keine Sperre, keine Aufforderung.
              {
                k: "Monatliches Versandvolumen",
                v: shipmentVolumeLabel(user?.monthly_shipment_volume) || SHIPMENT_VOLUME_TEXT.none,
                empty: !shipmentVolumeLabel(user?.monthly_shipment_volume),
              },
            ])}
            {/* F1: die Rechnungsanschrift bleibt im Profil optional — gebucht werden kann aber
                erst mit ihr. Der Hinweis nennt die fehlenden Angaben dort, wo sie gepflegt werden. */}
            {bookingNotice && (
              <div className="profile-hint" role="note" id="profile-booking-readiness">
                <div className="profile-hint-text"><p>{bookingNotice}</p></div>
              </div>
            )}
          </div>
        )}
      </SettingsSection>
    );
  };

  const renderContactCard = () => {
    const editing = editCard === "contact";
    return (
      <SettingsSection
        title={PROFILE_TEXT.contactTitle}
        subtitle={PROFILE_TEXT.contactSubtitle}
        action={!editing && editButton("contact", contactBtnRef, startContactEdit, "Ansprechpartner bearbeiten")}
      >
        {editing ? (
          <div className="profile-form-body profile-inline-form">
            {cardError && (
              <div className="alert alert-error mb-16" role="alert">{cardError}</div>
            )}
            <p className="profile-required-hint">
              Der Ansprechpartner ist eine Pflichtangabe und kann nicht entfernt werden.
            </p>
            <div className="field">
              <label className="field-label" htmlFor="pf-name">Name {req}</label>
              <input id="pf-name" {...requiredProps("name")} value={contactForm.name}
                onChange={e => updContact("name", e.target.value)}
                autoComplete="name" />
              {fieldErr("name")}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pf-contact-email">{PROFILE_TEXT.contactEmailLabel}</label>
              <input id="pf-contact-email" type="email" inputMode="email" value={contactForm.contact_email}
                className={`field-input${fieldErrors.contact_email ? " field-input-error" : ""}`}
                aria-invalid={fieldErrors.contact_email ? "true" : undefined}
                aria-describedby="pf-contact-hint"
                onChange={e => updContact("contact_email", e.target.value)}
                autoComplete="email" maxLength={254} />
              {fieldErr("contact_email")}
            </div>
            <div className="field">
              <label className="field-label" htmlFor="pf-contact-phone">{PROFILE_TEXT.contactPhoneLabel}</label>
              <input id="pf-contact-phone" type="tel" inputMode="tel" value={contactForm.contact_phone}
                className={`field-input${fieldErrors.contact_phone ? " field-input-error" : ""}`}
                aria-invalid={fieldErrors.contact_phone ? "true" : undefined}
                aria-describedby="pf-contact-hint"
                onChange={e => updContact("contact_phone", e.target.value)}
                autoComplete="tel" maxLength={30} />
              {fieldErr("contact_phone")}
            </div>
            <p className="profile-hint" id="pf-contact-hint">{PROFILE_TEXT.contactOptionalHint}</p>
            {renderCardActions("contact", canSaveContact(contactForm, contactBase, saving))}
          </div>
        ) : (
          <div className="profile-section-body">
            {renderRows([
              { k: "Name", v: user?.name || "Nicht angegeben", empty: !user?.name },
              { k: PROFILE_TEXT.contactEmailLabel, v: user?.contact_email || "Nicht angegeben", empty: !user?.contact_email },
              { k: PROFILE_TEXT.contactPhoneLabel, v: user?.contact_phone || "Nicht angegeben", empty: !user?.contact_phone },
            ])}
          </div>
        )}
      </SettingsSection>
    );
  };

  // Der Kontostatus steht genau EINMAL — im Identitätskopf. Dieser Abschnitt
  // trägt die Zahlungsbedingungen (vorher doppelt: Status und Zahlungsziel
  // standen zusätzlich als Chips im Kopf).
  const renderAccountCard = () => (
    <SettingsSection title={PROFILE_TEXT.accountTitle} subtitle="Informationen zu Ihrem Geschäftskonto">
      <div className="profile-section-body">
        {renderRows([
          { k: PROFILE_TEXT.paymentMethodLabel, v: PROFILE_TEXT.paymentMethodValue },
          { k: PROFILE_TEXT.paymentTermLabel, v: paymentTerm, empty: !user?.payment_term },
        ])}
        <div className="profile-hint">
          <div className="profile-hint-text"><p>{PROFILE_TEXT.paymentHint}</p></div>
        </div>
      </div>
    </SettingsSection>
  );

  // Sprungziel des Profilmenüs („Sicherheit & Passwort“): Login-E-Mail und Passwortänderung stehen hier.
  const renderSecurityCard = () => (
    <SettingsSection title="Sicherheit" subtitle="Schützen Sie Ihr Konto" id="profil-sicherheit"
      className="profile-card--sprungziel" abschnittRef={sicherheitRef} titelRef={sicherheitTitelRef}>
      <div className="profile-section-body">
        {renderRows([
          { k: "Login-E-Mail", v: user?.email || "Nicht angegeben", empty: !user?.email },
        ])}
        {/* Login-E-Mail ändern: direkt unter der aktuellen Login-E-Mail,
            getrennt von der Passwortänderung (eigener State/Fehler/Busy). */}
        <EmailChangeSection user={user} />
        <div className="profile-hint">
          <div className="profile-hint-text"><p>{PROFILE_TEXT.securityHint}</p></div>
        </div>
      </div>

      <PasswordChangeSection />
    </SettingsSection>
  );

  return (
    <div className="page-body">
        <PageHeader
          title={<>Kontoeinstellungen</>}
          subtitle="Unternehmensdaten, Anmeldung und Abrechnung Ihres Kontos."
          utility={utility}
          className="profile-page-head"
        />

        {/* Premium UX 4.0 (A5): EIN Rahmen für Kontokopf, Speicherhinweis und Abschnitte. Auf breiten Flächen steht
            der Kontokopf als klebende Spalte rechts neben den Abschnitten, sonst darüber (premium-editorial.css §19).
            Die DOM-Reihenfolge bleibt: erst der Kopf, dann die Abschnitte. */}
        <div className="profile-layout">
        {/* Kompakter Identitätskopf: Firmenmarke (Initiale aus derselben Quelle
            wie Benutzerchip), Firmenname, Login-E-Mail, Kundennummer und der
            Kontostatus — genau EINMAL. Zahlungsziel und Zahlungsweise stehen im
            Abschnitt „Konto & Zahlungsbedingungen", nicht zusätzlich hier. */}
        <div className="ce-card profile-account-header">
          <div className="profile-account-identity">
            <div className="profile-avatar-lg" aria-hidden="true">{accountInitials(user)}</div>
            <div className="profile-account-info">
              <div className="profile-account-name">{accountDisplayName(user, "Nicht angegeben")}</div>
              <div className="profile-account-email">{user?.email || "Nicht angegeben"}</div>
              {/* Kundennummer (CE-K-…) — rein lesend, nicht editierbar und bewusst NICHT an
                  users.id gekoppelt. Bestandskonten ohne Nummer zeigen einen neutralen
                  Hinweis statt eines technischen Leerwerts. */}
              <div className="profile-account-customer-number">
                <span className="profile-account-number-label">{NUMBER_LABELS.customer}:</span>
                {customerNumber
                  ? <CopyableNumber value={customerNumber} label={NUMBER_LABELS.customer} />
                  : <span className="profile-account-number-empty">{NOT_ASSIGNED_TEXT}</span>}
              </div>
            </div>
          </div>
          <div className="profile-meta-row">
            <StatusBadge status={user?.status} />
          </div>
        </div>

        {savedCard && editCard === null && (
          <div className="alert alert-success mb-16" role="status">
            Profil erfolgreich gespeichert.
          </div>
        )}

        {/* Einspaltige Abschnitte in der Reihenfolge der Kontopflege:
            Unternehmensdaten → Ansprechpartner → Logo → Versanddokumente →
            Abrechnung → Sicherheit → App. Jeder Abschnitt ist eine Karte mit
            integriertem Kopf (Titel, Erklärung, Aktion), darunter Daten bzw.
            Bedienelemente (ProfileCardHead.jsx). */}
        <div className="profile-sections">
          {renderCompanyCard()}
          {renderContactCard()}
          {/* Das Logo gehört zu den Unternehmensdaten und steht deshalb
              direkt nach ihnen. */}
          <CompanyLogoCard user={user} />
          <DeliveryNoteCard user={user} />
          {/* Empfängerdaten: direkt nach den Versanddokumenten; ohne Vereinbarung keine Karte. */}
          <AvvKarte />
          {renderAccountCard()}
          <BillingModeCard user={user} />
          {renderSecurityCard()}
          {/* „ConfidaraExpress als App" — der dauerhafte Ort für die
              Installation, direkt nach „Sicherheit" (dieses Gerät). */}
          <AppInstallCard />
        </div>
        </div>
    </div>
  );
}
