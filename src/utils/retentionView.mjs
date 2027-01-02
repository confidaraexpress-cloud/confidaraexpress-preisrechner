// ── Löschfrist eines Kundenkontos (Verwaltung) ──────────────────────────────
//
// GET/PUT /admin/users/:id/retention →
//   { retention: { contractEndedOn, holdUntil, holdReason, dueOn, latestOn, due, basis, editable }, holdReasons: [{ value, label }] }
// GET /admin/retention-checks → { runs: [{ month, checkedAt, contractEndedDue, pendingDue, onHold, blockedWithoutEnd, partnerApplicationsOpen }] }
//
// Die Frist rechnet allein der Server. Hier wird nichts gelöscht: Löschen und Anonymisieren bleiben die bestätigten Aktionen
// im Kundendetail.

const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
const TAG = /^(\d{4})-(\d{2})-(\d{2})$/;
const tag = (v) => (typeof v === "string" && TAG.test(v) ? v : null);
const text = (v) => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

export const RETENTION_TEXTE = Object.freeze({
  titel: "Löschfrist",
  laden: "Löschfrist wird geladen …",
  ladeFehler: "Die Löschfrist konnte nicht geladen werden.",
  ende: "Vertragsende",
  bis: "Zurückgestellt bis",
  grund: "Grund der Zurückstellung",
  grundLeer: "Keine Zurückstellung",
  speichern: "Löschfrist speichern",
  speichert: "Wird gespeichert …",
  gespeichert: "Löschfrist gespeichert.",
  fehler: "Die Löschfrist konnte nicht gespeichert werden.",
  hilfe: "Gelöscht wird hier nichts. Ist die Frist abgelaufen, erscheint das Konto in der Übersicht. Löschen oder anonymisieren Sie es dann auf dieser Seite, oder stellen Sie es mit Grund zurück.",
  beendet: "Das Konto ist bereits anonymisiert.",
  monate: "Monatliche Prüfungen",
  monateText: "Am ersten Arbeitstag jedes Monats zählt das System abgelaufene Löschfristen. Jede Zeile ist der Nachweis einer Prüfung.",
  monateLeer: "Noch keine Prüfung durchgeführt.",
  monateFehler: "Die Nachweise konnten nicht geladen werden.",
});

/** "2027-06-25" → "25.06.2027"; sonst null. */
export function tagText(v) {
  const m = TAG.exec(tag(v) || "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
}

export function normalizeRetention(raw) {
  const r = obj(obj(raw).retention);
  if (typeof r.editable !== "boolean") return null;
  return {
    contractEndedOn: tag(r.contractEndedOn), holdUntil: tag(r.holdUntil), holdReason: text(r.holdReason), dueOn: tag(r.dueOn), latestOn: tag(r.latestOn),
    due: r.due === true, basis: r.basis === "contract_ended" || r.basis === "not_approved" ? r.basis : null, editable: r.editable,
    holdReasons: (Array.isArray(raw.holdReasons) ? raw.holdReasons : []).map(obj)
      .filter((h) => text(h.value) && text(h.label)).map((h) => ({ value: h.value, label: h.label })),
  };
}

/** Kurzfassung im Kopf der Karte: [Badgeklasse, Text]. */
export function retentionMeta(r) {
  if (!r.editable) return ["badge-gray", "Konto anonymisiert"];
  if (r.due) return ["badge-red", r.latestOn ? "Löschung fällig" : "Frist abgelaufen"];
  if (!r.dueOn) return ["badge-gray", "Keine Frist"];
  if (r.holdUntil) return ["badge-yellow", `Zurückgestellt bis ${tagText(r.holdUntil)}`];
  return ["badge-gray", `Fällig am ${tagText(r.dueOn)}`];
}

/** Ein Satz, der die Frist erklärt. */
export function retentionSatz(r) {
  if (!r.editable) return RETENTION_TEXTE.beendet;
  if (!r.dueOn) return "Es läuft keine Löschfrist. Sie beginnt, sobald Sie ein Vertragsende eintragen.";
  const grund = r.basis === "not_approved" ? "Das Konto wurde nie freigeschaltet" : `Der Vertrag endete am ${tagText(r.contractEndedOn)}`;
  return `${grund}. Zu löschen oder zu anonymisieren ${r.due ? "seit" : "ab"} ${tagText(r.dueOn)}${r.latestOn ? `, spätestens am ${tagText(r.latestOn)}` : ""}.`;
}

export const retentionForm = (r) => ({ contractEndedOn: r.contractEndedOn || "", holdUntil: r.holdUntil || "", holdReason: r.holdReason || "" });

/** Formular → { ok, body } | { ok: false, field, error }. Alle drei Felder gehen immer mit. */
export function parseRetentionForm(f) {
  const body = { contractEndedOn: f.contractEndedOn || null, holdUntil: f.holdUntil || null, holdReason: f.holdReason || null };
  if (body.holdReason && !body.holdUntil) return { ok: false, field: "holdUntil", error: "Bitte geben Sie an, bis wann das Konto zurückgestellt ist." };
  if (body.holdUntil && !body.holdReason) return { ok: false, field: "holdReason", error: "Bitte wählen Sie einen Grund für die Zurückstellung." };
  return { ok: true, body };
}
export const RETENTION_FELDER = Object.freeze(["contractEndedOn", "holdUntil", "holdReason"]);

const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const zahl = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);

/** Monatsnachweise; null ohne verwertbare Antwort. */
export function normalizeRetentionRuns(raw) {
  const runs = obj(raw).runs;
  if (!Array.isArray(runs)) return null;
  return runs.map(obj).map((r) => {
    const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(r.month || "");
    if (!m) return null;
    return {
      month: r.month, label: `${MONATE[Number(m[2]) - 1]} ${m[1]}`, checkedAt: text(r.checkedAt),
      werte: [
        ["Vertrag beendet, Frist abgelaufen", zahl(r.contractEndedDue)],
        ["Nie freigeschaltet, Frist abgelaufen", zahl(r.pendingDue)],
        ["Zurückgestellt", zahl(r.onHold)],
        ["Gesperrt ohne Vertragsende", zahl(r.blockedWithoutEnd)],
        ["Offene Partnerbewerbungen", zahl(r.partnerApplicationsOpen)],
      ],
    };
  }).filter(Boolean);
}
