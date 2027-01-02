// Gemocktes Backend der Vereinbarung zur Auftragsverarbeitung und der Löschfrist (derselbe Vertrag wie
// routes/dataProcessingAgreement.js und routes/admin/retention.js im Backend; die Datenbankseite misst dort
// data-processing-agreement-pg und retention-check-pg).
const BASIS = "/api/kunde/data-processing-agreement";
export const SHA = { "1.0": "a".repeat(64), "2.0": "b".repeat(64), "0.1": "c".repeat(64) };
export const PDF = Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n", "latin1");

export const KUNDE = {
  id: 7, email: "einkauf@muster-logistik.example", company_name: "Muster Logistik GmbH", name: "Max Mustermann", role: "customer",
  status: "approved", country: "DE", zip: "10115", customer_number: "CE-K-10031", delivery_note_mode: "own",
};
export const ADMIN = { id: 1, email: "admin@confidaraexpress.example", company_name: "ConfidaraExpress", name: "Anna Admin", role: "admin", status: "approved", country: "DE" };

export const WORTLAUT = `## Vereinbarung zur Auftragsverarbeitung\n\n### § 1 Gegenstand\n\n(1) ConfidaraExpress verarbeitet Angaben zu Empfängern im Auftrag des Kunden.\n\n${
  Array.from({ length: 14 }, (_, i) => `### § ${i + 2} Abschnitt\n\n(1) ${"Der Kunde bleibt für die Angaben verantwortlich und erteilt Weisungen. ".repeat(6)}`).join("\n\n")}\n`;

export const angebot = (version = "1.0", test = version.startsWith("0.")) => ({
  title: "Vereinbarung zur Auftragsverarbeitung", version, test, effectiveFrom: "2027-02-01", documentSha256: SHA[version],
  contentPath: `${BASIS}/${version}`, pdfPath: `${BASIS}/${version}/pdf`,
});
export const abschluss = (version = "1.0", acceptedAt = "2027-02-02T09:00:00.000Z") => ({
  version, test: version.startsWith("0."), acceptedAt, pdfPath: `${BASIS}/${version}/pdf`,
});
const FREI = { orders: null, deliveryNotes: null, contacts: null };
const NOETIG = { orders: "DPA_REQUIRED", deliveryNotes: "DPA_REQUIRED", contacts: "DPA_REQUIRED" };
export const FEHLT = { orders: "DPA_NOT_AVAILABLE", deliveryNotes: "DPA_NOT_AVAILABLE", contacts: null };

/** Zustand eines Kontos: `offered` Version oder null, `bestaetigt` Versionen (neueste zuerst). */
export function avvZustand({ offered = "1.0", bestaetigt = [], blocked, wortlaut = WORTLAUT, accept = null, standStatus = 200 } = {}) {
  return { offered, history: bestaetigt.map((v) => abschluss(v)), blocked: blocked ?? (offered ? NOETIG : FREI), wortlaut, accept, standStatus, abfragen: 0, accepts: [], schreibend: [] };
}
export const avvAntwort = (z) => ({ offered: z.offered ? angebot(z.offered) : null, inForce: z.history[0] || null, history: z.history, blocked: z.blocked });

export async function avvRouten(page, z, { user = KUNDE, sonst = null } = {}) {
  await page.route("**/api.confidaraexpress.de/**", async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname, m = req.method();
    let beantwortet = false;
    const json = (b, status = 200) => { beantwortet = true; return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(b) }); };
    if (sonst) { await sonst({ p, m, req, json }); if (beantwortet) return undefined; }
    if (p.endsWith("/kundenbereich")) return json({ user, bookingProfile: { complete: true, missingFields: [] } });
    if (p === BASIS) { z.abfragen += 1; return z.standStatus === 200 ? json(avvAntwort(z)) : json({ error: "Fehler" }, z.standStatus); }
    if (p === `${BASIS}/accept` && m === "POST") {
      const body = req.postDataJSON();
      z.accepts.push(body);
      if (z.accept) { const r = z.accept(z, body); if (r) return json(r[1], r[0]); }
      z.history = [abschluss(body.version), ...z.history]; z.offered = null; z.blocked = FREI;
      return json({ accepted: { version: body.version, acceptedAt: z.history[0].acceptedAt }, created: true, state: avvAntwort(z) }, 201);
    }
    if (p.startsWith(`${BASIS}/`) && p.endsWith("/pdf")) return route.fulfill({ status: 200, contentType: "application/pdf", body: PDF });
    if (p.startsWith(`${BASIS}/`)) {
      const version = p.slice(BASIS.length + 1);
      return z.wortlaut === null ? json({ error: "Fehler" }, 500) : json({ ...angebot(version), markdown: z.wortlaut });
    }
    if ((p === "/api/kunde/orders" || p.startsWith("/api/kunde/addresses") || p === "/kunde/profil") && m !== "GET") {
      z.schreibend.push({ p, m, body: req.postDataJSON() });
      const bereich = p === "/api/kunde/orders" ? "orders" : p === "/kunde/profil" ? "deliveryNotes" : "contacts";
      const frei = bereich === "contacts" && req.postDataJSON()?.role === "sender";
      if (z.blocked[bereich] && !frei) return json({ error: "Bitte bestätigen Sie zuerst die Vereinbarung zur Auftragsverarbeitung.", code: z.blocked[bereich] }, 409);
      if (bereich === "deliveryNotes") return json({ user: { ...user, ...req.postDataJSON() } });
      return json({ id: 51, ...req.postDataJSON() }, 201);
    }
    if (p.endsWith("/kunde/shipments")) return json({ shipments: [] });
    if (p.endsWith("/kunde/invoices")) return json({ invoices: [], summary: null });
    if (p.includes("/kunde/notifications")) return json({ notifications: [], unreadCount: 0, snapshotAt: "", pagination: {} });
    if (p === "/api/kunde/orders") return json({ orders: [], items: [], nextCursor: null });
    if (p.includes("/api/kunde/")) return json({ items: [], nextCursor: null, pagination: { total: 0 } });
    return json({});
  });
  await page.addInitScript(() => localStorage.setItem("ce_token", "e2e-token"));
}

export const HOLD_REASONS = [
  { value: "open_claim", label: "Offene Forderung oder Zahlung" }, { value: "open_case", label: "Schadens-, Reklamations- oder Streitfall" },
  { value: "authority", label: "Prüfung oder Auskunft einer Behörde" }, { value: "other", label: "Anderer Grund, in der Ablage vermerkt" },
];
export const fristZustand = (o = {}) => ({ contractEndedOn: null, holdUntil: null, holdReason: null, dueOn: null, latestOn: null, due: false, basis: null, editable: true, ...o });

/** Adminrouten: Kundendetail 7 mit Nachweis und Löschfrist, Fallliste und Monatsnachweise. */
export function adminSonst({ avv = avvZustand({ offered: null }), frist, konto = KUNDE, runs = [], puts = [], putAntwort = null } = {}) {
  const st = { frist: frist || fristZustand(), puts, gets: 0 };
  const sonst = async ({ p, m, req, json }) => {
    if (p === "/admin/users/7") return json({ user: konto, summary: {} });
    if (p === "/admin/users/7/data-processing-agreement") return json(avvAntwort(avv));
    if (p === "/admin/users/7/retention") {
      if (m === "PUT") {
        const body = req.postDataJSON();
        st.puts.push(body);
        if (putAntwort) { const r = putAntwort(body); if (r) return json(r[1], r[0]); }
        st.frist = { ...st.frist, ...body, due: st.frist.due && !body.holdUntil };
      } else st.gets += 1;
      return json({ retention: st.frist, holdReasons: HOLD_REASONS });
    }
    if (p === "/admin/retention-checks") return json({ runs });
    if (p === "/admin/operations/queues/retention_due/cases") {
      return json({ key: "retention_due", target: "user", total: 1, page: 1, pageSize: 25, cases: [{ targetId: 7, since: "2026-12-07T00:00:00.000Z", number: null }] });
    }
    return undefined;
  };
  return { st, sonst };
}
