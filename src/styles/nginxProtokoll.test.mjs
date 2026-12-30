// Auslieferung: Zugriffsprotokoll mit Pfad, Status und Zeit — nie der Teil der Adresse hinter „?“, nie der Referer —
// und noindex für angemeldete Bereiche. Am laufenden nginx geprüft; hier steht, was dabei nie wegfallen darf.
//
// Run: node --test src/styles/nginxProtokoll.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const NGINX = readFileSync(new URL("../../nginx.conf", import.meta.url), "utf8").replace(/^\s*#.*$/gm, "");
const [vorspann, ...bloecke] = NGINX.split(/^server \{$/m);

test("1 — das Format nennt weder die Anfragezeile noch Abfrage oder Referer", () => {
  const formate = [...NGINX.matchAll(/^log_format\s+(\S+)\s+([\s\S]*?);$/gm)];
  assert.deepEqual(formate.map((m) => m[1]), ["ce_ohne_abfrage"]);
  assert.ok(vorspann.includes("log_format ce_ohne_abfrage"), "das Format steht vor dem ersten server-Block");
  const variablen = formate[0][2].match(/\$\w+/g);
  assert.deepEqual(variablen, ["$remote_addr", "$remote_user", "$time_local", "$request_method", "$ce_log_pfad", "$server_protocol",
    "$status", "$body_bytes_sent", "$http_user_agent", "$http_x_forwarded_for"]);
});

test("2 — der Pfad endet vor dem ersten Fragezeichen", () => {
  const map = vorspann.match(/map \$request_uri \$ce_log_pfad \{\s*default\s+\$request_uri;\s*"~([^"]+)"\s+\$ce_pfad;\s*\}/);
  assert.ok(map, "die Zuordnung des Pfades fehlt");
  const regel = new RegExp(map[1]);
  const pfad = (uri) => { const m = regel.exec(uri); return m ? m.groups.ce_pfad : uri; };
  for (const [uri, soll] of [["/", "/"], ["/admin/suche?q=Muster", "/admin/suche"], ["/partner?page=customers&q=a?b", "/partner"],
    ["/x??q=Muster", "/x"], ["/?q=Muster", "/"], ["/%3Fq?s=Muster", "/%3Fq"]]) assert.equal(pfad(uri), soll, uri);
});

test("3 — jeder server-Block nutzt das Format; fehlende Dateien stehen nur dort", () => {
  assert.equal(bloecke.length, 4);
  for (const block of bloecke) {
    const name = (block.match(/server_name ([^;]+);/) || ["", "default_server"])[1];
    assert.deepEqual(block.match(/^\s*access_log .*$/gm)?.map((z) => z.trim()), ["access_log /var/log/nginx/access.log ce_ohne_abfrage;"], name);
    assert.match(block, /^    log_not_found off;$/m, `${name}: das Fehlerprotokoll schriebe die vollständige Anfragezeile`);
    assert.doesNotMatch(block, /error_log|rewrite_log/, name);
  }
});

test("4 — angemeldete Bereiche tragen noindex ab dem ersten Byte, öffentliche Seiten nicht", () => {
  const map = vorspann.match(/map \$request_uri \$ce_robots \{\s*default "";\s*"~\*([^"]+)" "noindex, nofollow";\s*\}/);
  assert.ok(map, "die Zuordnung fehlt");
  const regel = new RegExp(map[1], "i");
  for (const privat of ["/admin", "/admin/users/7", "/partner", "/partner?page=team", "/partner/login", "/partner/vereinbarung", "/dashboard?page=invoices",
    "/inventory/products/5", "/booking", "/calculator", "/tracking", "/vorschau/rechtstexte/agb", "/confirm-email-change?x=1", "/preisrechner-uebernahme"]) assert.match(privat, regel);
  // Jede Seite der Sitemap und jede öffentliche Leseseite bleibt ohne den Header.
  const sitemap = [...readFileSync(new URL("../../public/sitemap.xml", import.meta.url), "utf8").matchAll(/<loc>https:\/\/confidaraexpress\.de([^<]*)<\/loc>/g)].map((m) => m[1]);
  assert.ok(sitemap.length >= 5);
  for (const offen of [...sitemap, "/partner-registrieren", "/partnervereinbarung", "/registrieren", "/administrator", "/?ref=admin"]) assert.doesNotMatch(offen, regel);
  assert.equal((bloecke[0].match(/add_header X-Robots-Tag \$ce_robots always;/g) || []).length, 1);
  assert.match(bloecke[0], /location = \/index\.html \{\s*add_header Cache-Control "no-cache, must-revalidate" always;\s*add_header X-Robots-Tag \$ce_robots always;/);
});
