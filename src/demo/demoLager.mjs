// Lager und Aufträge der Kundendemo: Beispielartikel, Bestand, Bewegungen und Aufträge im Arbeitsspeicher.
//
// Suche, Filter und Buchungen folgen dem Vertrag der echten API (Parameter, Fehlercodes, Antwortform), damit die
// Lagerseiten unverändert arbeiten: Einbuchen, Korrigieren, Sperren, Freigeben, Aufträge anlegen und stornieren wirken
// hier wie dort — nur in dieser Seitenladung. Jede Funktion liefert { status, body }; die Antwort baut demoBackend.mjs.
import { isoDatum, werktagStempel, zeitstempel } from "./demoZeit.mjs";

const LAGER_ID = "10";
const HOECHSTMENGE = 1000000;
const BEWEGUNGSTYPEN = ["RECEIPT", "SHIPMENT", "ADJUSTMENT_IN", "ADJUSTMENT_OUT", "DAMAGE", "RETURN", "TRANSFER_IN", "TRANSFER_OUT"];
const KORREKTURGRUENDE = ["stocktake", "damaged", "shrinkage", "other"];
const SPERRGRUENDE = ["damaged", "inspection", "on_hold", "other"];
const AUFTRAGSSTATUS = {
  open: ["open"], partially_shipped: ["partially_shipped"], shipped: ["shipped"], cancelled: ["cancelled"],
  shippable: ["open", "partially_shipped"],
};

const ok = (body, status = 200) => ({ status, body });
const fehler = (status, code, error, details) => ({ status, body: { error, code, ...(details ? { details } : {}) } });
const ungueltig = (text) => fehler(400, "INVENTORY_INVALID", text);

// ── Beispieldaten ────────────────────────────────────────────────────────────────────────────────────────────
/** @param {(id: number) => object} empfaenger Empfänger aus dem Adressbuch der Demo. */
export function lagerAnlegen(empfaenger) {
  const lager = { id: LAGER_ID, name: "Hauptlager Stuttgart", code: "STR", status: "active", isDefault: true, notes: null,
    createdAt: zeitstempel(-90), updatedAt: zeitstempel(-90) };
  const produkt = (id, sku, name, gewicht, wert, bestand, reserviert, mindest, bewegt) => ({
    id, sku, name, description: null, ean: null, weightKg: gewicht, lengthCm: 30, widthCm: 20, heightCm: 10, unitValue: wert,
    hsCode: "84719000", countryOfOrigin: "DE", customsDescription: name, defaultWarehouseId: LAGER_ID, defaultLocationId: null,
    minStock: mindest, status: "active", createdAt: zeitstempel(-80), updatedAt: bewegt,
    stock: { onHand: bestand, reserved: reserviert, blocked: 0, available: bestand - reserviert },
  });
  const produkte = [
    produkt("101", "ML-1001", "Barcode-Scanner Pro", 0.4, 129, 64, 10, 20, werktagStempel(4, 16)),
    produkt("102", "ML-1002", "Etikettendrucker 4 Zoll", 2.1, 289, 12, 2, 15, werktagStempel(8, 14)),
    produkt("103", "ML-1003", "Thermoetiketten 100 × 150 mm", 1.2, 18.5, 340, 40, 100, werktagStempel(2, 9)),
    produkt("104", "ML-1004", "Versandkarton M (Bündel)", 3.5, 24, 48, 0, 30, werktagStempel(5, 11)),
  ];
  const position = (id, artikel, menge, versendet = 0) => {
    const p = produkte.find((x) => x.id === artikel);
    return { id, productId: p.id, quantity: menge, reserved: menge - versendet, shipped: versendet, released: 0 };
  };
  const auftrag = (id, nummer, status, referenz, an, positionen, angelegt, geaendert, sendungen = []) => ({
    id, orderNumber: nummer, status, warehouseId: LAGER_ID, warehouseName: lager.name, customerReference: referenz,
    recipient: empfaenger(an), notes: null, positionen, sendungen, createdAt: angelegt, updatedAt: geaendert, cancelledAt: null,
  });
  const auftraege = [
    auftrag("501", "SIM-AU26-00007", "open", "WEB-4471", 2, [position("5011", "101", 10), position("5012", "102", 2)],
      werktagStempel(1, 11), werktagStempel(1, 11)),
    auftrag("499", "SIM-AU26-00005", "partially_shipped", "WEB-4452", 5, [position("4991", "103", 42, 2)],
      werktagStempel(12, 9), werktagStempel(11, 9), [{ id: 7001, inhalt: { 4991: 2 } }]),
    auftrag("500", "SIM-AU26-00006", "shipped", "WEB-4459", 4, [position("5001", "102", 2, 2)],
      werktagStempel(9, 15), werktagStempel(8, 14), [{ id: 7002, inhalt: { 5001: 2 } }]),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const bewegung = (id, type, menge, danach, artikel, wann, extra = {}) => {
    const p = produkte.find((x) => x.id === artikel);
    return { id, type, quantity: menge, onHandAfter: danach, productId: p.id, productDeleted: false, sku: p.sku, productName: p.name,
      warehouseId: LAGER_ID, warehouseName: lager.name, referenceType: null, referenceId: null, referenceNumber: null, note: null, reason: null,
      createdBy: "9001", createdByName: "Muster Logistik GmbH", createdAt: wann, ...extra };
  };
  const bewegungen = [
    bewegung("9005", "RECEIPT", 200, 340, "103", werktagStempel(2, 9), { note: "Lieferung Etikettenpartner" }),
    bewegung("9004", "ADJUSTMENT_OUT", -1, 64, "101", werktagStempel(4, 16), { note: "Jahresinventur", reason: "stocktake" }),
    bewegung("9003", "RECEIPT", 24, 48, "104", werktagStempel(5, 11), { note: "Nachlieferung Kartons" }),
    bewegung("9002", "SHIPMENT", -2, 12, "102", werktagStempel(8, 14), { referenceType: "shipment", referenceId: "7002", referenceNumber: "SIM-AB26-00042" }),
    bewegung("9001", "SHIPMENT", -2, 140, "103", werktagStempel(11, 9), { referenceType: "shipment", referenceId: "7001", referenceNumber: "SIM-AB26-00041" }),
  ];
  return { warehouses: [lager], produkte, auftraege, bewegungen, naechsteBewegung: 9006, naechsterAuftrag: 502, naechsteAuftragsnummer: 8, naechstePosition: 5021 };
}

// ── Lesen ────────────────────────────────────────────────────────────────────────────────────────────────────
const suchtext = (query) => String(query.get("q") || "").trim().toLowerCase();
const trifft = (q, ...felder) => !q || felder.some((f) => typeof f === "string" && f.toLowerCase().includes(q));
const unterMindestbestand = (p) => p.minStock !== null && p.stock.available < p.minStock;
const istKennung = (v) => /^[1-9][0-9]{0,14}$/.test(v);

/** GET /api/kunde/products — q (SKU, Name), status, lowStock. */
export function artikelListe(lg, query) {
  const q = suchtext(query);
  const status = query.get("status") || "";
  if (status && status !== "active" && status !== "inactive") return ungueltig("status: 'active' oder 'inactive' erwartet");
  return ok({
    products: lg.produkte.filter((p) => trifft(q, p.sku, p.name) && (!status || p.status === status)
      && (query.get("lowStock") !== "true" || unterMindestbestand(p))),
    nextCursor: null,
  });
}

const bestandszeile = (lg, p) => ({
  productId: p.id, warehouseId: LAGER_ID, sku: p.sku, productName: p.name, productStatus: p.status, warehouseName: lg.warehouses[0].name,
  ...p.stock, minStock: p.minStock, lowStock: unterMindestbestand(p), updatedAt: p.updatedAt,
});

/** GET /api/kunde/inventory/balances — q, lowStock, warehouseId. */
export function bestandsListe(lg, query) {
  const lager = query.get("warehouseId") || "";
  if (lager && !istKennung(lager)) return ungueltig("warehouseId: ungültige ID");
  const treffer = lager && lager !== LAGER_ID ? [] : artikelListe(lg, query).body.products || [];
  return ok({ balances: treffer.map((p) => bestandszeile(lg, p)), nextCursor: null });
}

/** GET /api/kunde/inventory/movements — productId, warehouseId, type, from, to („bis“ schließt den Tag ein). */
export function bewegungsListe(lg, query) {
  const wert = (name) => query.get(name) || "";
  for (const name of ["productId", "warehouseId"]) if (wert(name) && !istKennung(wert(name))) return ungueltig(`${name}: ungültige ID`);
  if (wert("type") && !BEWEGUNGSTYPEN.includes(wert("type"))) return ungueltig("type: unbekannter Bewegungstyp");
  for (const name of ["from", "to"]) if (wert(name) && !/^\d{4}-\d{2}-\d{2}$/.test(wert(name))) return ungueltig("from/to: Datum im Format JJJJ-MM-TT erwartet");
  const gilt = (m) => (!wert("productId") || m.productId === wert("productId"))
    && (!wert("warehouseId") || m.warehouseId === wert("warehouseId"))
    && (!wert("type") || m.type === wert("type"))
    && (!wert("from") || isoDatum(new Date(m.createdAt)) >= wert("from"))
    && (!wert("to") || isoDatum(new Date(m.createdAt)) <= wert("to"));
  return ok({ movements: lg.bewegungen.filter(gilt), nextCursor: null });
}

/** Kopf eines Auftrags wie in der Serverantwort (Mengen aus den Positionen). */
function auftragsKopf(a) {
  const summe = (feld) => a.positionen.reduce((s, p) => s + p[feld], 0);
  const { positionen, sendungen, ...kopf } = a;
  return { ...kopf, itemCount: positionen.length, totalQuantity: summe("quantity"), openQuantity: summe("reserved"), shippedQuantity: summe("shipped") };
}

/** GET /api/kunde/orders — q (Nummer, Referenz, Empfänger), status einschließlich „shippable“. */
export function auftragsListe(lg, query) {
  const status = query.get("status") || "";
  if (status && !Object.hasOwn(AUFTRAGSSTATUS, status)) return ungueltig("status: unbekannter Auftragsstatus");
  const q = suchtext(query);
  const treffer = lg.auftraege.filter((a) => (!status || AUFTRAGSSTATUS[status].includes(a.status))
    && trifft(q, a.orderNumber, a.customerReference, a.recipient.company, a.recipient.fullName));
  return ok({ orders: treffer.map(auftragsKopf), nextCursor: null });
}

const positionsZeile = (lg, pos) => {
  const p = lg.produkte.find((x) => x.id === pos.productId);
  return { id: pos.id, productId: p.id, productDeleted: false, productStatus: p.status, quantity: pos.quantity, sku: p.sku, name: p.name,
    unitWeightKg: p.weightKg, unitValue: p.unitValue, hsCode: p.hsCode, countryOfOrigin: p.countryOfOrigin, customsDescription: p.customsDescription,
    reservedQuantity: pos.reserved, shippedQuantity: pos.shipped, releasedQuantity: pos.released, inBooking: false };
};

export const auftragZu = (lg, id) => lg.auftraege.find((a) => a.id === String(id)) || null;

/** GET /api/kunde/orders/:id — mit Positionen und den verknüpften Sendungen samt Inhalt. */
export function auftragsDetail(lg, auftrag, sendungZu, lieferscheinZu) {
  const items = auftrag.positionen.map((p) => positionsZeile(lg, p));
  const shipments = auftrag.sendungen.map(({ id, inhalt }) => ({ s: sendungZu(id), inhalt })).filter(({ s }) => s).map(({ s, inhalt }) => {
    const ls = lieferscheinZu(s);
    return {
      id: String(s.id), status: s.status, carrier: s.selected_carrier, trackingNumber: s.tracking_number, trackingReferences: s.tracking_references,
      trackingStatus: s.tracking_status, customerStatus: s.customer_status, cancellationStatus: s.cancellation_status, isDelayed: s.is_delayed,
      trackingStale: s.tracking_stale, isTestBooking: s.is_test_booking, businessOrderNumber: null, orderConfirmationNumber: s.order_confirmation_number,
      createdAt: s.created_at, bookedAt: s.booked_at,
      items: items.filter((p) => inhalt[p.id]).map((p) => ({ sku: p.sku, name: p.name, quantity: inhalt[p.id] })),
      deliveryNote: ls ? { number: ls.number, issuedAt: ls.date, source: ls.source, origin: ls.origin } : null,
      externalDeliveryNoteNumber: null,
    };
  });
  return ok({ partialSelection: true, order: auftragsKopf(auftrag), items, shipments });
}

const runde = (n) => Math.round(n * 1000) / 1000;

/** GET /api/kunde/orders/:id/shipping-prefill — Empfänger und offene Positionen für „Neue Sendung“. */
export function versandVorlage(lg, auftrag) {
  const offen = auftrag.positionen.filter((p) => p.reserved > 0).map((p) => positionsZeile(lg, p));
  if (offen.length === 0) return fehler(409, "ORDER_NOT_SHIPPABLE", "Dieser Auftrag hat keine offenen Positionen.");
  return ok({
    order: { id: auftrag.id, orderNumber: auftrag.orderNumber, customerReference: auftrag.customerReference }, recipient: auftrag.recipient, warehouseId: LAGER_ID,
    suggestedWeightKg: runde(offen.reduce((s, p) => s + p.reservedQuantity * p.unitWeightKg, 0)), weightComplete: true, partialSelection: true,
    items: offen.map((p) => ({ orderItemId: p.id, productId: p.productId, quantity: p.reservedQuantity, orderedQuantity: p.quantity,
      shippedQuantity: p.shippedQuantity, inBooking: false, sku: p.sku, name: p.name, unitWeightKg: p.unitWeightKg,
      unitValue: p.unitValue, hsCode: p.hsCode, countryOfOrigin: p.countryOfOrigin, customsDescription: p.customsDescription })),
  });
}

/** GET /api/kunde/inventory/overview — Kennzahlen und Vorschauzeilen aus denselben Regeln wie die Ziellisten. */
export function lagerUebersicht(lg) {
  const summe = (feld) => lg.produkte.reduce((s, p) => s + p.stock[feld], 0);
  const offene = lg.auftraege.filter((a) => AUFTRAGSSTATUS.shippable.includes(a.status)).map(auftragsKopf);
  const knapp = lg.produkte.filter(unterMindestbestand);
  const artikel = (p) => ({ productId: p.id, sku: p.sku, name: p.name, available: p.stock.available });
  return ok({
    activeProducts: lg.produkte.length, activeWarehouses: lg.warehouses.length, onHandUnits: summe("onHand"), availableUnits: summe("available"),
    reservedUnits: summe("reserved"), lowStockCount: knapp.length, openOrders: offene.length, shippedToday: 0, previewLimit: 6,
    previews: {
      activeProducts: lg.produkte.map(artikel),
      availableProducts: lg.produkte.filter((p) => p.stock.available > 0).map(artikel).sort((a, b) => b.available - a.available),
      reservedItems: lg.auftraege.flatMap((a) => a.positionen.filter((p) => p.reserved > 0).map((p) => {
        const zeile = positionsZeile(lg, p);
        return { reservationId: p.id, productId: p.productId, sku: zeile.sku, name: zeile.name, quantity: p.reserved, orderNumber: a.orderNumber };
      })).sort((a, b) => b.quantity - a.quantity),
      lowStockProducts: knapp.map((p) => ({ ...artikel(p), warehouseName: lg.warehouses[0].name, minStock: p.minStock, missing: p.minStock - p.stock.available })),
      openOrders: offene.map((a) => ({ orderId: a.id, orderNumber: a.orderNumber, status: a.status, recipientCompany: a.recipient.company,
        recipientName: a.recipient.fullName, createdAt: a.createdAt, itemCount: a.itemCount })),
      shippedToday: [],
    },
  });
}

// ── Schreiben ────────────────────────────────────────────────────────────────────────────────────────────────
function menge(roh, mindestens = 1) {
  const n = typeof roh === "number" ? roh : typeof roh === "string" && /^[0-9]{1,7}$/.test(roh.trim()) ? Number(roh.trim()) : NaN;
  return Number.isInteger(n) && n >= mindestens && n <= HOECHSTMENGE ? n : null;
}
const notizAus = (body) => (typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 500) : null);
const jetzt = () => new Date().toISOString();

function bestandAendern(p, aenderung) {
  p.stock = { ...p.stock, ...aenderung };
  p.stock.available = p.stock.onHand - p.stock.reserved - p.stock.blocked;
  p.updatedAt = jetzt();
}

function bewegungEintragen(lg, p, type, anzahl, extra = {}) {
  const id = String(lg.naechsteBewegung++);
  lg.bewegungen.unshift({ id, type, quantity: anzahl, onHandAfter: p.stock.onHand, productId: p.id, productDeleted: false, sku: p.sku, productName: p.name,
    warehouseId: LAGER_ID, warehouseName: lg.warehouses[0].name, referenceType: null, referenceId: null, referenceNumber: null, note: null, reason: null,
    createdBy: "9001", createdByName: "Muster Logistik GmbH", createdAt: jetzt(), ...extra });
  return id;
}

/** POST /api/kunde/inventory/{receipt|adjustment|block|unblock}. */
export function bestandBuchen(lg, art, body) {
  const p = lg.produkte.find((x) => x.id === String(body.productId));
  if (!p) return fehler(404, "PRODUCT_NOT_FOUND", "Artikel nicht gefunden");
  if (body.warehouseId && String(body.warehouseId) !== LAGER_ID) return fehler(404, "WAREHOUSE_NOT_FOUND", "Lager nicht gefunden");
  const note = notizAus(body);
  const bestand = () => ({ ...p.stock });

  if (art === "adjustment") {
    const reason = body.reason ? String(body.reason) : null;
    if (reason && !KORREKTURGRUENDE.includes(reason)) return ungueltig("reason: unbekannter Korrekturgrund");
    const gezaehlt = menge(body.countedQuantity, 0);
    if (gezaehlt === null) return fehler(400, "INVALID_QUANTITY", "countedQuantity: ganze Zahl ab null erforderlich");
    const delta = gezaehlt - p.stock.onHand;
    if (delta === 0) return ok({ unchanged: true, balance: bestand(), movementId: null });
    if (p.stock.available + delta < 0) return fehler(409, "INSUFFICIENT_STOCK", "Nicht genügend verfügbarer Bestand für diese Korrektur", { available: p.stock.available });
    bestandAendern(p, { onHand: gezaehlt });
    const typ = delta > 0 ? "ADJUSTMENT_IN" : reason === "damaged" || reason === "shrinkage" ? "DAMAGE" : "ADJUSTMENT_OUT";
    return ok({ unchanged: false, balance: bestand(), movementId: bewegungEintragen(lg, p, typ, delta, { note, reason }) }, 201);
  }

  const n = menge(body.quantity);
  if (n === null) return fehler(400, "INVALID_QUANTITY", "quantity: ganze Zahl größer null erforderlich");
  if (art === "receipt") {
    bestandAendern(p, { onHand: p.stock.onHand + n });
    return ok({ balance: bestand(), movementId: bewegungEintragen(lg, p, "RECEIPT", n, { note }) }, 201);
  }
  if (art === "block") {
    if (!SPERRGRUENDE.includes(body.reason)) return fehler(400, "INVALID_QUANTITY", "reason: gültiger Sperrgrund erforderlich");
    if (n > p.stock.available) return fehler(409, "INSUFFICIENT_STOCK", "Nicht genügend verfügbarer Bestand zum Sperren", { available: p.stock.available });
    bestandAendern(p, { blocked: p.stock.blocked + n });
  } else {
    if (n > p.stock.blocked) return fehler(409, "INSUFFICIENT_BLOCKED_STOCK", "Es ist weniger Bestand gesperrt als freigegeben werden soll", { blocked: p.stock.blocked });
    bestandAendern(p, { blocked: p.stock.blocked - n });
  }
  return ok({ balance: bestand(), entry: { id: String(lg.naechsteBewegung++), action: art, quantity: n, blockedAfter: p.stock.blocked,
    reason: art === "block" ? body.reason : null, note, createdAt: jetzt() } }, 201);
}

/** POST /api/kunde/orders — legt an und reserviert; ist eine Position nicht gedeckt, entsteht kein Auftrag. */
export function auftragAnlegen(lg, body) {
  const r = body.recipient && typeof body.recipient === "object" ? body.recipient : null;
  if (!r || !r.streetAndNumber || !r.city || !r.country) return fehler(400, "INVALID_QUANTITY", "recipient: Adressobjekt erforderlich");
  const gewuenscht = new Map();
  for (const zeile of Array.isArray(body.items) ? body.items : []) {
    const p = lg.produkte.find((x) => x.id === String(zeile && zeile.productId));
    if (!p) return fehler(404, "PRODUCT_NOT_FOUND", "Artikel nicht gefunden");
    const n = menge(zeile.quantity);
    if (n === null) return fehler(400, "INVALID_QUANTITY", "quantity: ganze Zahl größer null erforderlich");
    gewuenscht.set(p, (gewuenscht.get(p) || 0) + n);
  }
  if (gewuenscht.size === 0) return fehler(400, "INVALID_QUANTITY", "items: mindestens eine Position erforderlich");
  for (const [p, n] of gewuenscht) {
    if (n > p.stock.available) return fehler(409, "INSUFFICIENT_STOCK", "Nicht genügend verfügbarer Bestand", { productId: p.id, requested: n, available: p.stock.available });
  }
  const zeit = jetzt();
  const auftrag = {
    id: String(lg.naechsterAuftrag++), orderNumber: `SIM-AU26-${String(lg.naechsteAuftragsnummer++).padStart(5, "0")}`, status: "open",
    warehouseId: LAGER_ID, warehouseName: lg.warehouses[0].name, customerReference: body.customerReference || null,
    recipient: { ...r, fullName: [r.firstName, r.lastName].filter(Boolean).join(" ") || r.fullName || null }, notes: body.notes || null,
    positionen: [...gewuenscht].map(([p, n]) => ({ id: String(lg.naechstePosition++), productId: p.id, quantity: n, reserved: n, shipped: 0, released: 0 })),
    sendungen: [], createdAt: zeit, updatedAt: zeit, cancelledAt: null,
  };
  for (const [p, n] of gewuenscht) bestandAendern(p, { reserved: p.stock.reserved + n });
  lg.auftraege.unshift(auftrag);
  return ok({ order: auftragsKopf(auftrag), items: auftrag.positionen.map((p) => positionsZeile(lg, p)) }, 201);
}

/** POST /api/kunde/orders/:id/cancel — gibt die offene Reservierung frei; Versendetes bleibt versendet. */
export function auftragStornieren(lg, auftrag) {
  if (auftrag.status === "shipped") return fehler(409, "ORDER_ALREADY_SHIPPED", "Ein vollständig versendeter Auftrag kann nicht storniert werden");
  if (auftrag.status === "cancelled") return ok({ alreadyCancelled: true, releasedQuantity: 0 });
  let frei = 0;
  for (const pos of auftrag.positionen) {
    const p = lg.produkte.find((x) => x.id === pos.productId);
    bestandAendern(p, { reserved: p.stock.reserved - pos.reserved });
    pos.released += pos.reserved;
    frei += pos.reserved;
    pos.reserved = 0;
  }
  auftrag.status = "cancelled";
  auftrag.cancelledAt = jetzt();
  auftrag.updatedAt = auftrag.cancelledAt;
  return ok({ alreadyCancelled: false, releasedQuantity: frei });
}

const AUFTRAG_GEAENDERT = "Der Auftrag hat sich seit Ihrer Auswahl geändert. Bitte wählen Sie die Mengen erneut.";

/**
 * Prüft den Lagerbezug eines Auftrags wie der Server: ohne `items` der ganze offene Rest, sonst genau die Auswahl.
 * Liefert `{ mengen: Map(Position → Menge) }` oder `{ ablehnung: { status, body } }`; für andere Sendungen `{ mengen: null }`.
 */
export function auftragsmengen(lg, bezug) {
  if (!bezug || !bezug.orderId) return { mengen: null };
  const auftrag = auftragZu(lg, bezug.orderId);
  if (!auftrag) return { ablehnung: fehler(404, "ORDER_NOT_FOUND", "Auftrag nicht gefunden") };
  const offen = auftrag.positionen.filter((p) => p.reserved > 0);
  if (bezug.items === undefined) {
    return offen.length > 0 ? { mengen: new Map(offen.map((p) => [p, p.reserved])) }
      : { ablehnung: fehler(404, "ORDER_NOT_FOUND", "Dieser Auftrag hat keine offenen Positionen mehr") };
  }
  if (!Array.isArray(bezug.items) || bezug.items.length === 0) return { ablehnung: fehler(400, "INVALID_QUANTITY", "items: mindestens eine Position erforderlich") };
  const mengen = new Map();
  for (const zeile of bezug.items) {
    const n = menge(zeile && zeile.quantity);
    const pos = auftrag.positionen.find((p) => p.id === String(zeile && zeile.orderItemId));
    if (n === null || mengen.has(pos)) return { ablehnung: fehler(400, "INVALID_QUANTITY", "quantity: ganze Zahl größer null erforderlich") };
    if (!pos || n > pos.reserved || (Number.isInteger(zeile.expectedOpen) && zeile.expectedOpen !== pos.reserved)) {
      return { ablehnung: fehler(409, "ORDER_REMAINDER_CHANGED", AUFTRAG_GEAENDERT, pos ? { orderItemId: pos.id, available: pos.reserved, requested: n } : undefined) };
    }
    mengen.set(pos, n);
  }
  return { mengen };
}

/** Eine gebuchte Sendung mit Lagerbezug: die gewählten Mengen des Auftrags (ohne Auswahl der ganze Rest) oder die gewählten Artikel gehen vom Bestand ab. */
export function versandAbgang(lg, bezug, sendung) {
  const auftrag = bezug.orderId ? auftragZu(lg, bezug.orderId) : null;
  const abgang = (p, n, reserviert) => {
    bestandAendern(p, { onHand: p.stock.onHand - n, reserved: p.stock.reserved - reserviert });
    bewegungEintragen(lg, p, "SHIPMENT", -n, { referenceType: "shipment", referenceId: String(sendung.id), referenceNumber: sendung.order_confirmation_number });
  };
  if (!auftrag) {
    for (const zeile of Array.isArray(bezug.items) ? bezug.items : []) {
      const p = lg.produkte.find((x) => x.id === String(zeile.productId));
      const n = menge(zeile.quantity);
      if (p && n !== null && n <= p.stock.available) abgang(p, n, 0);
    }
    return;
  }
  const { mengen } = auftragsmengen(lg, bezug);
  if (!mengen) return;
  const inhalt = {};
  for (const [pos, n] of mengen) {
    inhalt[pos.id] = n;
    abgang(lg.produkte.find((x) => x.id === pos.productId), n, n);
    pos.shipped += n;
    pos.reserved -= n;
  }
  auftrag.sendungen.unshift({ id: sendung.id, inhalt });
  auftrag.status = auftrag.positionen.some((p) => p.reserved > 0) ? "partially_shipped" : "shipped";
  auftrag.updatedAt = jetzt();
}
