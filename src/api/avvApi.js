import { apiFetch } from "./client";
import { isAvvCode } from "../utils/avvView.mjs";

// Vereinbarung zur Auftragsverarbeitung (Kundenbereich). Den Wortlaut und das PDF adressiert ausschließlich der vom Server
// gelieferte, geprüfte Pfad (utils/avvView.mjs).
const PFAD = "/api/kunde/data-processing-agreement";

export const getAvvStand = ({ signal, timeoutMs } = {}) => apiFetch(PFAD, { auth: true, signal, ...(timeoutMs ? { timeoutMs } : {}) });
export const getAvvWortlaut = (contentPath, { signal } = {}) => apiFetch(contentPath, { auth: true, signal });
export const bestaetigeAvv = (body) => apiFetch(`${PFAD}/accept`, { method: "POST", auth: true, body: JSON.stringify(body) });

// ── Schranke vor neuen Angaben zu Empfängern ────────────────────────────────
// Der Kundenbereich registriert einen Handler (components/avv/AvvSchranke.jsx). Ohne Handler ist die Schranke offen; der
// Server schützt in jedem Fall.
let handler = null;
export const setAvvHandler = (fn) => { handler = typeof fn === "function" ? fn : null; };

/** Vor dem Öffnen eines Formulars: true, wenn die Eingabe beginnen kann. */
export const avvVorher = async (scope) => (handler ? (await handler({ scope })) === true : true);

/** Die angebotene Fassung aus dem Konto heraus öffnen: true bestätigt, false geschlossen, null ließ sich nicht öffnen. */
export const avvOeffnen = async () => (handler ? handler({ ansehen: true }) : null);

/**
 * Sendet und wiederholt nach einer Bestätigung GENAU EINMAL. Das kann nichts doppelt anlegen: Der Server hat die erste
 * Anfrage vor jedem Schreiben abgelehnt. Ohne Bestätigung geht die Ablehnung unverändert an den Aufrufer.
 */
export async function mitAvv(scope, senden) {
  const r = await senden();
  if (!handler || !r || r.status !== 409) return r;
  let code = null;
  try { code = (await r.clone().json())?.code; } catch { return r; }
  if (!isAvvCode(code)) return r;
  return (await handler({ scope, code })) === true ? senden() : r;
}
