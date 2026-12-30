/* Dev-Server der E2E-Suiten plattformgerecht starten und beenden.
 *
 * Jede Suite startet ihren Server mit
 *
 *     server = spawn("npx", ["vite", …], { ...DEV_SERVER_SPAWN, stdio: "ignore" });
 *
 * und beendet ihn im `after`-Haken mit `stopDevServer(server, …)`.
 *
 * ── POSIX (CI) ────────────────────────────────────────────────────────────
 * Unveraendert: `detached` macht das Kind zum Anfuehrer einer eigenen
 * Prozessgruppe, `process.kill(-pid)` beendet die ganze Gruppe — also auch
 * `sh -c vite` und den node-Enkel, der den Port haelt (siehe
 * `devServerTeardown.test.mjs`).
 *
 * ── Windows ───────────────────────────────────────────────────────────────
 * Hier ist `detached` schaedlich: das Kind laeuft dann OHNE Konsole. Die
 * Volta-Shims `npx.exe`/`npm.exe` starten intern `cmd.exe /C …`, und dieses
 * holt sich mangels geerbter Konsole eine NEUE, sichtbare — unter Windows 11
 * ein Windows-Terminal-Fenster pro Suite, das den Fokus stiehlt und den
 * virtuellen Desktop wechselt. Gemessen: jedes `npx vite` einer Suite erzeugte
 * genau ein `OpenConsole.exe -Embedding` (die Uebergabe an Windows Terminal).
 * `windowsHide` gibt dem Kind stattdessen eine unsichtbare Konsole, die Kind
 * und Enkel erben.
 * Prozessgruppen-Signale gibt es unter Windows nicht — `process.kill(-pid)`
 * wirft dort immer, und `server.kill()` traf nur den npx-Prozess: Vite blieb
 * samt Port und Fenster stehen. Deshalb `taskkill /T` auf den Prozessbaum.
 *
 * ── Fremder Server auf dem Port ───────────────────────────────────────────
 * Die Suiten warten nur darauf, dass ihre Adresse antwortet. Das tut auch ein
 * vergessener Server aus einem ANDEREN Arbeitsbaum: Der eigene beendet sich dann
 * still wegen `--strictPort`, und die Suite prueft fremden Code (gemessen am
 * 2026-12-30: ein Server, der seit zehn Stunden auf dem Port einer Suite stand).
 * Beim Laden dieses Helfers muss deshalb jeder Port der laufenden Suite frei
 * sein; sonst bricht sie vor dem ersten Test ab.
 *
 * ── Dateiaenderungen waehrend des Laufs ───────────────────────────────────
 * Vite laedt die Seite neu, sobald sich eine Quelldatei aendert. Ein ausgefuelltes
 * Formular ist dann leer, und die Suite wartet bis zum Zeitlimit auf eine Antwort,
 * die niemand angefordert hat (nachgestellt an salesPartnerRegistration 6 und
 * deliveryFilterPortalClick P4). Unter CE_E2E_SERVER beobachtet Vite keine Dateien.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";

const WINDOWS = process.platform === "win32";

process.env.CE_E2E_SERVER = "1"; // erbt jeder Server der Suite, gelesen in vite.config.js

/** Spawn-Optionen fuer jeden Dev-Server einer Suite (per Spread ins Optionsobjekt). */
export const DEV_SERVER_SPAWN = Object.freeze({ detached: !WINDOWS, windowsHide: true });

/** Die Portliterale einer Suite (dieselbe Schreibweise wie in portUniqueness.test.mjs). */
export const portsAus = (quelle) => [...quelle.matchAll(/\bPORT\w*\s*=\s*(\d{4,5})\b/g)].map((m) => Number(m[1]));

const antwortet = (port) => new Promise((fertig) => {
  const s = net.connect({ host: "127.0.0.1", port, timeout: 1000 });
  const ende = (belegt) => { s.destroy(); fertig(belegt); };
  s.once("connect", () => ende(true)).once("error", () => ende(false)).once("timeout", () => ende(false));
});

/** Wartet kurz, bis die Ports frei sind (der Server der vorigen Suite darf nachhaengen), und wirft sonst. */
export async function portsFrei(ports, fristMs = 10000) {
  for (const port of ports) {
    const ende = Date.now() + fristMs;
    while (await antwortet(port)) {
      if (Date.now() > ende) {
        throw new Error(`Port ${port} ist belegt: Dort laeuft bereits ein Server, vermutlich aus einem anderen Arbeitsbaum. `
          + "Die Suite wuerde dessen Code pruefen. Den Prozess suchen und von seinem Besitzer beenden lassen.");
      }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
}

const suite = process.argv[1] || "";
if (/\.test\.mjs$/.test(suite) && path.basename(path.dirname(suite)) === "e2e") await portsFrei(portsAus(readFileSync(suite, "utf8")));

/** true, solange der gestartete Prozess laut Node noch laeuft (weder Exitcode noch Signal).
 *  Unter Windows ist das die Voraussetzung fuer `taskkill`: nach dem Ende kann die PID
 *  bereits an einen FREMDEN Prozess vergeben sein — `/T` beendete dann dessen ganzen Baum
 *  (eine andere Suite, ein anderes Projekt, eine laufende Claude-Sitzung). */
export function isStillRunning(server) {
  return Boolean(server?.pid) && server.exitCode === null && server.signalCode === null;
}

/** Beendet den Dev-Server samt Kind und Enkel. Ein bereits beendeter Server ist
 *  kein Testfehler — nichts hiervon wirft. */
export function stopDevServer(server, signal = "SIGKILL") {
  if (!server?.pid) return;
  if (WINDOWS) {
    // Nur den EIGENEN, noch laufenden Prozessbaum — nie eine moeglicherweise neu vergebene PID.
    if (isStillRunning(server)) {
      spawnSync("taskkill", ["/PID", String(server.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    }
  } else {
    try { process.kill(-server.pid, signal); } catch { /* schon beendet */ }
  }
  // Rueckfallebene: ist die Gruppe bereits weg, raeumt das einen etwaigen Rest ab.
  try { server.kill(signal); } catch { /* schon beendet */ }
}
