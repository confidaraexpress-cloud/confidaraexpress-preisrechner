// Tests für die Betriebssicht des Admin-Sendungsdetails (Package C): Rückwärts-
// kompatibilität ohne `operations`, kanonische Versuche, Belege, Mails, Stornierung
// und die Hinweise zur Buchungsklärung.
// Läuft über Node's eingebauten Test-Runner:
//   node --test src/utils/adminShipmentOperations.test.mjs   (bzw. `npm test`)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  selectOperations,
  documentsSummary,
  reconciliationNotices,
  documentTypeLabel,
  mailStatusMeta,
  invoiceDocumentStatusMeta,
  portalLabelStatusMeta,
  labelAvailabilityMeta,
  labelDownloadHint,
  LABEL_DOWNLOAD_HINT_NEUTRAL,
} from "./adminShipmentOperations.mjs";

const OPS = (over = {}) => ({
  operations: {
    provider: "jumingo", providerServiceId: "SVC-9", providerBookingReference: "ORD-77",
    trackingReferences: ["1Z999", "", 7, "1Z998"], bookedAt: "2026-09-12T08:00:00Z",
    latestAttemptId: 501, attemptsTotal: 2, attemptsLimited: false, legacyWithoutAttempt: false,
    reconciliation: { open: false, attemptId: null, provider: null, state: null, actionable: false,
      actionableAt: null, overdue: false, bookingWithoutOpenAttempt: false },
    bookingAttempts: [
      { id: 501, provider: "jumingo", attempt: 2, state: "booked", createdAt: "t2", resolution: null, isLatest: true,
        expectedProviderCostNet: "20.00", actualProviderCostNet: "22.52",
        invoiceDrift: { kind: "provider_charged_more", expectedNet: "20.00", actualNet: "22.52", deltaNet: "2.52",
          detectedAt: "t3", reviewedAt: null, reviewedBy: null } },
      { id: "500", provider: "jumingo", attempt: 1, state: "not_booked", createdAt: "t1", resolution: null, isLatest: false },
      { provider: "jumingo" },
    ],
    documents: { storedLabel: false, providerDocuments: [
      { id: 1, documentType: "LABEL", ordinal: 1, format: "PDF", sizeBytes: 1024, bookingAttemptId: 501 },
      { id: 2, documentType: "COLLECTION_LABEL", ordinal: 1 },
      { id: 3 },
    ] },
    invoice: { id: 3, invoiceNumber: "CE-RE-1", documentStatus: "ready", emailStatus: "failed", emailAttempts: 2, emailSentAt: null },
    orderConfirmation: { id: 8, confirmationNumber: "CE-AB-1", emailStatus: "sent", emailAttempts: 1, emailSentAt: "t" },
    emailDeliveries: [{ id: 11, notificationType: "not_booked_notice", status: "failed", attemptNumber: 2, errorCode: "provider_failed" }],
    cancellation: { id: 12, status: "in_review", createdAt: "t", resolvedAt: null },
    ...over,
  },
});

test("ohne `operations` (älteres Backend) gibt es keine Betriebssicht — nichts wird geraten", () => {
  for (const s of [null, undefined, {}, { operations: null }, { operations: [] }, { operations: "x" }]) {
    assert.equal(selectOperations(s), null, JSON.stringify(s));
  }
  assert.deepEqual(reconciliationNotices(null), []);
  assert.deepEqual(documentsSummary(null), { hasLabel: false, storedLabel: false, providerLabelCount: 0, providerDocumentCount: 0 });
});

test("Versuche: Zahlen als Zahlen, übersetzte Anzeige, kennungslose Einträge fallen weg", () => {
  const o = selectOperations(OPS());
  assert.equal(o.attempts.length, 2);
  const [neu, alt] = o.attempts;
  assert.deepEqual([neu.id, neu.attempt, neu.isLatest, neu.providerText], [501, 2, true, "JUMiNGO"]);
  assert.deepEqual([neu.expectedProviderCostNet, neu.actualProviderCostNet], [20, 22.52]);
  assert.deepEqual(neu.stateMeta, ["badge-blue", "Anbieter: gebucht"]);
  assert.equal(neu.invoiceDrift.kindText, "Anbieter berechnet mehr als erwartet");
  assert.deepEqual([neu.invoiceDrift.deltaNet, neu.invoiceDrift.reviewed], [2.52, false]);
  assert.deepEqual([alt.id, alt.isLatest, alt.invoiceDrift], [500, false, null]);
  assert.deepEqual([neu.invoiceMatchedAt, alt.invoiceMatchedAt], [null, null]);
  const abgeglichen = (extra) => selectOperations({ operations: { bookingAttempts: [{ id: 1, invoiceCheckedAt: "2026-12-29T10:00:00.000Z", ...extra }] } }).attempts[0].invoiceMatchedAt;
  assert.equal(abgeglichen({}), "2026-12-29T10:00:00.000Z");
  assert.equal(abgeglichen({ invoiceDrift: { kind: "unknown" } }), null, "mit Befund steht nie „ohne Abweichung“");
  assert.deepEqual(o.trackingReferences, ["1Z999", "1Z998"], "nur echte Referenzen");
  assert.deepEqual([o.attemptsTotal, o.attemptsLimited, o.latestAttemptId], [2, false, 501]);
  assert.equal(o.providerText, "JUMiNGO");
  assert.equal(selectOperations(OPS({ provider: null })).providerText, "Noch kein gebuchter Anbieter");
});

test("Belege, Rechnungs- und Mailstatus: übersetzt, unbekannte Werte über den Fallback", () => {
  const o = selectOperations(OPS());
  assert.deepEqual(o.documents.providerDocuments.map((d) => d.typeText), ["Versandlabel", "Abholetikett"]);
  assert.deepEqual(documentsSummary(o), { hasLabel: true, storedLabel: false, providerLabelCount: 1, providerDocumentCount: 2 });
  assert.equal(documentsSummary(selectOperations(OPS({ documents: { storedLabel: true, providerDocuments: [] } }))).hasLabel, true);
  assert.equal(documentsSummary(selectOperations(OPS({ documents: { storedLabel: false, providerDocuments: [{ id: 5, documentType: "COLLECTION_LABEL" }] } }))).hasLabel,
    false, "ein Abholetikett ist kein Versandlabel");
  assert.equal(documentTypeLabel("PACKING_LIST"), "Packliste");
  assert.equal(documentTypeLabel("RAW_PROVIDER_TYPE"), "Unbekannter Beleg");
  assert.deepEqual(o.invoice.documentMeta, ["badge-green", "Bereit"]);
  assert.deepEqual(o.invoice.emailMeta, ["badge-red", "Fehlgeschlagen"]);
  assert.deepEqual(o.orderConfirmation.emailMeta, ["badge-green", "Gesendet"]);
  assert.equal(mailStatusMeta("weird")[1], "Unbekannter Status");
  assert.equal(invoiceDocumentStatusMeta("weird")[1], "Unbekannter Status");
  assert.equal(o.emailDeliveries[0].notificationType, "not_booked_notice");
});

test("Stornierung verlinkt auf die Anfrage", () => {
  const o = selectOperations(OPS());
  assert.deepEqual([o.cancellation.id, o.cancellation.to, o.cancellation.statusMeta[1]],
    [12, "/admin/cancellation-requests/12", "In Prüfung"]);
  assert.equal(selectOperations(OPS({ cancellation: null })).cancellation, null);
  assert.equal(selectOperations(OPS({ cancellation: { status: "pending" } })).cancellation, null, "ohne Kennung kein Link");
});

test("Hinweise: offen mit Link, überfällig benannt, gesperrt ohne offenen Versuch ohne Link, Altbestand", () => {
  const offen = selectOperations(OPS({ reconciliation: { open: true, attemptId: 501, provider: "jumingo", state: "ambiguous",
    actionable: false, actionableAt: "t", overdue: false, bookingWithoutOpenAttempt: false } }));
  assert.deepEqual(reconciliationNotices(offen).map((n) => [n.kind, n.tone, n.to]), [["open", "warning", "/admin/reconciliation/501"]]);
  const ueberfaellig = selectOperations(OPS({ reconciliation: { open: true, attemptId: 501, overdue: true } }));
  assert.equal(reconciliationNotices(ueberfaellig)[0].kind, "overdue");
  assert.match(reconciliationNotices(ueberfaellig)[0].text, /überfällig/);

  const gesperrt = selectOperations(OPS({ legacyWithoutAttempt: true, bookingAttempts: [],
    reconciliation: { open: false, attemptId: null, bookingWithoutOpenAttempt: true } }));
  assert.deepEqual(reconciliationNotices(gesperrt).map((n) => [n.kind, n.to]),
    [["booking_without_open_attempt", "/admin/reconciliation#adm-stuck-claims"], ["legacy", null]]);
  assert.match(reconciliationNotices(gesperrt)[0].text, /ohne offenen Buchungsversuch.*Gesperrte Sendungen/);
  assert.equal(reconciliationNotices(gesperrt)[1].text, "Altbestand – kein Booking Attempt vorhanden.");

  assert.deepEqual(reconciliationNotices(selectOperations(OPS())), [], "eine normal gebuchte Sendung hat keinen Hinweis");
  // Kein Hinweistext nennt einen Einkaufsanbieter oder einen technischen Code.
  for (const n of [...reconciliationNotices(offen), ...reconciliationNotices(gesperrt)]) {
    assert.doesNotMatch(n.text, /jumingo|transglobal|_/i);
  }
});

/* ══════════ MF-03: der Etikettenstand eines Portalvorgangs ══════════════════════════ */

const PORTAL = {
  portalService: "tg124", portalServiceId: 124, state: "completed",
  orderReference: "DE0052605", carrierReference: "01234567890123",
  errorReason: "label_pending", labelStatus: "pending",
  lastCheckedAt: "2026-09-20T09:15:00Z", startedAt: "2026-09-20T09:03:00Z",
};

test("ohne Portalvorgang bleibt `portal` null — nichts wird erfunden", () => {
  assert.equal(selectOperations(OPS()).portal, null, "eine JUMiNGO-Sendung zeigt einen Portalvorgang");
  for (const v of [null, undefined, [], "x", {}, { portalService: "" }, { portalServiceId: 124 }]) {
    assert.equal(selectOperations(OPS({ portal: v })).portal, null, JSON.stringify(v));
  }
});

test("mit Portalvorgang: die vier Anzeigegroessen stehen normalisiert bereit", () => {
  const p = selectOperations(OPS({ portal: { ...PORTAL, portalServiceId: "124" } })).portal;
  assert.equal(p.portalService, "tg124");
  assert.equal(p.portalServiceId, 124, "die ServiceID wird nicht als Text weitergereicht");
  assert.equal(p.orderReference, "DE0052605");
  assert.equal(p.labelStatus, "pending");
  assert.deepEqual(p.labelStatusMeta, ["badge-yellow", "Wird beim Anbieter erzeugt"]);
  assert.equal(p.lastCheckedAt, PORTAL.lastCheckedAt);
  assert.equal(p.startedAt, PORTAL.startedAt);
});

test("die drei Etikettenstaende sind unterscheidbar — und ein unbekannter faellt nicht durch", () => {
  const stand = (v) => selectOperations(OPS({ portal: { ...PORTAL, labelStatus: v } })).portal;
  assert.deepEqual(stand("pending").labelStatusMeta[0], "badge-yellow");
  assert.deepEqual(stand("ready").labelStatusMeta, ["badge-green", "Liegt vor"]);
  assert.deepEqual(stand("recovery_timeout").labelStatusMeta,
    ["badge-red", "Nachlauf abgelaufen — bitte prüfen"]);
  // TG110 Final Closure: der Carrier bringt das Label bei der Abholung an — ein GESCHLOSSENER Stand, eigene Beschriftung.
  assert.deepEqual(stand("carrier_applied").labelStatusMeta, ["badge-green", "Versanddienstleister bringt Label bei Abholung an"]);
  // Ohne Stand gibt es keine Zusage — und kein erfundenes Abzeichen.
  assert.equal(stand(null).labelStatus, null);
  assert.equal(stand(null).labelStatusMeta, null);
  // Ein unbekannter Stand landet im gemeinsamen Rueckfall statt unbeschriftet zu bleiben.
  assert.ok(Array.isArray(portalLabelStatusMeta("etwas_neues")));
  assert.equal(portalLabelStatusMeta("ready")[1], "Liegt vor");
});

test("kein Etikettenstand erzeugt einen Hinweis in der Buchungsklaerung", () => {
  // Ein nachlaufendes Etikett ist KEINE ungeklaerte Buchung: die Sendung ist gebucht.
  for (const v of ["pending", "ready", "recovery_timeout", "carrier_applied"]) {
    assert.deepEqual(reconciliationNotices(selectOperations(OPS({ portal: { ...PORTAL, labelStatus: v } }))), [],
      `der Stand ${v} hat die Buchungsklaerung geoeffnet`);
  }
});

/* ── INTERNAL-01: was CE über das Versandlabel weiß ─────────────────────────── */

test("INTERNAL-01: ohne `labelAvailability` (älteres Backend, nicht gebucht) bleibt es null — nichts wird erfunden", () => {
  assert.equal(selectOperations(OPS()).labelAvailability, null);
  for (const v of [null, undefined, [], "x", {}, { state: "" }, { lastError: "http_502" }]) {
    assert.equal(selectOperations(OPS({ labelAvailability: v })).labelAvailability, null, JSON.stringify(v));
  }
  assert.equal(labelDownloadHint(null), LABEL_DOWNLOAD_HINT_NEUTRAL);
  assert.equal(labelDownloadHint(selectOperations(OPS())), LABEL_DOWNLOAD_HINT_NEUTRAL);
});

test("INTERNAL-01: die fünf Labelzustände sind unterscheidbar — keiner behauptet, der Anbieter habe kein Label", () => {
  const stand = (state, over = {}) => selectOperations(OPS({ labelAvailability: { state, ...over } })).labelAvailability;
  assert.deepEqual(stand("available").meta, ["badge-green", "Gespeichert"]);
  assert.deepEqual(stand("delivered_outside_ce").meta, ["badge-blue", "Außerhalb des Systems zugestellt"]);
  assert.deepEqual(stand("fetch_failed").meta, ["badge-red", "Letzter Abruf gescheitert"]);
  assert.deepEqual(stand("provider_not_ready").meta, ["badge-yellow", "Beim Anbieter noch nicht bereit"]);
  assert.deepEqual(stand("not_in_ce_yet").meta, ["badge-gray", "Noch nicht abgerufen"]);
  // TG110 Final Closure: geschlossen, eigener Hinweis — kein „fehlt", keine Einkaufsquelle.
  assert.deepEqual(stand("carrier_applied").meta, ["badge-green", "Versanddienstleister bringt Label bei Abholung an"]);
  assert.match(labelDownloadHint({ labelAvailability: { state: "carrier_applied" } }), /bei der Abholung am Paket an/);
  const texte = ["available", "delivered_outside_ce", "carrier_applied", "fetch_failed", "provider_not_ready", "not_in_ce_yet"]
    .map((s) => `${labelAvailabilityMeta(s)[1]} ${labelDownloadHint({ labelAvailability: { state: s } })}`);
  for (const t of texte) assert.doesNotMatch(t, /fehlt|jumingo|transglobal/i, t);
  // Ein unbekannter Zustand landet im gemeinsamen Rückfall, der Hinweis bleibt neutral.
  assert.ok(Array.isArray(labelAvailabilityMeta("etwas_neues")));
  assert.equal(labelDownloadHint({ labelAvailability: { state: "etwas_neues" } }), LABEL_DOWNLOAD_HINT_NEUTRAL);
  // Zeitpunkte und der kurze Servercode werden durchgereicht, sonst nichts.
  const g = stand("fetch_failed", { lastFailedAt: "2026-09-26T08:00:00Z", lastError: "http_502", roh: "x" });
  assert.deepEqual(Object.keys(g).sort(), ["lastError", "lastFailedAt", "lastNotReadyAt", "meta", "state"]);
  assert.deepEqual([g.lastFailedAt, g.lastError, g.lastNotReadyAt], ["2026-09-26T08:00:00Z", "http_502", null]);
});

test("INTERNAL-01: der Hinweis unter dem gesperrten Supportabruf folgt dem Serverzustand", () => {
  const hinweis = (state) => labelDownloadHint(selectOperations(OPS({ labelAvailability: { state } })));
  assert.match(hinweis("delivered_outside_ce"), /außerhalb des Systems zugestellt.*keine Datei/);
  assert.match(hinweis("available"), /Anbieterbeleg vor/);
  assert.match(hinweis("fetch_failed"), /technisch gescheitert/);
  assert.match(hinweis("provider_not_ready"), /noch kein nutzbares Versandlabel/);
  assert.equal(hinweis("not_in_ce_yet"), "Es liegt noch kein Versandlabel vor.");
});

test("Paritätsaudit B1 — Versand der Auftragsbestätigung: Aktion aus dem Status, Ergebnis aus dem Server", async () => {
  const {
    orderConfirmationMailAction, orderConfirmationMailOutcome, orderConfirmationMailError, ORDER_CONFIRMATION_MAIL_TEXT: T,
  } = await import("./adminShipmentOperations.mjs");
  const { readFileSync } = await import("node:fs");

  // Aktion: pending/failed → send, sent → bewusstes resend, sending → Übernahme mit Prüfhinweis.
  assert.deepEqual(orderConfirmationMailAction({ emailStatus: "pending" }), { kind: "send", label: "Auftragsbestätigung senden", unclear: false });
  assert.equal(orderConfirmationMailAction({ emailStatus: "failed" }).kind, "send");
  assert.deepEqual(orderConfirmationMailAction({ emailStatus: "sent" }), { kind: "resend", label: "Auftragsbestätigung erneut senden", unclear: false });
  assert.equal(orderConfirmationMailAction({ emailStatus: "sending" }).unclear, true);
  assert.equal(orderConfirmationMailAction({ emailStatus: "sending" }).kind, "send", "eine Übernahme ist nie ein Resend");
  for (const unbekannt of [{ emailStatus: "irgendwas" }, { emailStatus: null }, null, undefined]) {
    assert.equal(orderConfirmationMailAction(unbekannt), null);
  }

  // Ergebnis: nur `sent` ist ein Erfolg.
  assert.deepEqual(orderConfirmationMailOutcome({ outcome: "sent" }, "send"), { type: "success", text: T.sent });
  assert.deepEqual(orderConfirmationMailOutcome({ outcome: "sent" }, "resend"), { type: "success", text: T.resent });
  assert.deepEqual(orderConfirmationMailOutcome({ outcome: "already_sent" }, "send"), { type: "info", text: T.alreadySent });
  assert.deepEqual(orderConfirmationMailOutcome({ outcome: "in_progress" }, "send"), { type: "info", text: T.inProgress });
  assert.deepEqual(orderConfirmationMailOutcome({ outcome: "superseded" }, "send"), { type: "info", text: T.superseded });
  assert.deepEqual(orderConfirmationMailOutcome({ outcome: "failed", errorCode: "finalize_failed" }, "send"), { type: "info", text: T.unclear });
  assert.deepEqual(orderConfirmationMailOutcome({ outcome: "failed", errorCode: "provider_rejected" }, "send"), { type: "error", text: T.failed });
  assert.equal(orderConfirmationMailOutcome({}, "send").type, "error");
  assert.equal(orderConfirmationMailOutcome(null, "send").type, "error");

  // 409: gesperrter Versand nach Code, nie der Code selbst; sonst der Satz des Servers.
  for (const [code, muster] of [
    ["order_confirmation_email_recipient_missing", /keine E-Mail-Adresse hinterlegt/],
    ["order_confirmation_email_recipient_anonymized", /anonymisiert/],
    ["order_confirmation_email_recipient_invalid", /ungültig/],
    ["order_confirmation_email_config_missing", /Absenderkonfiguration/],
    ["order_confirmation_email_not_sent_yet", /noch nicht versendet/],
  ]) {
    const m = orderConfirmationMailError(409, { error: code, message: "Servertext" });
    assert.equal(m.type, "error");
    assert.match(m.text, muster);
    assert.ok(!m.text.includes(code));
  }
  assert.deepEqual(orderConfirmationMailError(409, { error: "x_neu", message: "Ein fertiger Satz." }), { type: "error", text: "Ein fertiger Satz." });
  assert.deepEqual(orderConfirmationMailError(404, { error: "Nicht gefunden" }), { type: "error", text: T.notFound });
  assert.deepEqual(orderConfirmationMailError(429, {}), { type: "error", text: T.rateLimited });
  assert.deepEqual(orderConfirmationMailError(500, { error: "Fehler" }), { type: "error", text: T.generic });

  // Seite: Versand nur nach dem Dialog, Route je nach Art, Neuladen danach, kein Body.
  const roh = readFileSync(new URL("../pages/admin/AdminShipmentDetailPage.jsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const seite = roh.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  const handler = seite.slice(seite.indexOf("const confirmOcMail = async () =>"), seite.indexOf("return (", seite.indexOf("const confirmOcMail = async () =>")));
  assert.ok(handler.length > 0, "confirmOcMail fehlt");
  assert.match(handler, /if \(ocMailBusy\) return;/);
  assert.match(handler, /ocMailKind === "resend"\s*\?\s*await resendAdminOrderConfirmationEmail\(id\)\s*:\s*await sendAdminOrderConfirmationEmail\(id\)/);
  assert.ok(handler.indexOf("await sendAdminOrderConfirmationEmail") < handler.indexOf("setOcMailMsg(orderConfirmationMailOutcome"),
    "die Rückmeldung entsteht erst aus der Antwort");
  assert.match(handler, /setOcMailMsg\(orderConfirmationMailOutcome\(d, ocMailKind\)\);\s*await load\(\);/);
  assert.match(seite, /onClick=\{\(\) => \{ setOcMailMsg\(null\); setOcMailOpen\(true\); \}\}/);
  assert.match(seite, /\{ocMailOpen && ocMail && \(\s*<ConfirmDialog/);
  assert.match(seite, /onConfirm=\{confirmOcMail\}/);
  assert.match(seite, /busy=\{ocMailBusy\}/);
  const api = readFileSync(new URL("../api/adminApi.js", import.meta.url), "utf8");
  assert.match(api, /\/admin\/shipments\/\$\{encodeURIComponent\(shipmentId\)\}\/order-confirmation-email\/send`, \{\s*method: "POST", auth: true,\s*\}\)/);
  assert.match(api, /\/admin\/shipments\/\$\{encodeURIComponent\(shipmentId\)\}\/order-confirmation-email\/resend`, \{\s*method: "POST", auth: true,\s*\}\)/);
});
