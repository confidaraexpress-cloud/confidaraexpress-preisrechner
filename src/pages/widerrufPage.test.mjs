// /widerruf — „Hinweise für Geschäftskunden“ statt „Widerrufsbelehrung“; die Adresse bleibt.
// Quelltextprüfung wie bei den übrigen Rechtsseiten: Was die Seite sagt, muss zum Code passen, auf den sie verweist.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CUSTOMER_STATUS_VIEW } from "../utils/customerShipmentStatus.mjs";

const lies = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const seite = lies("./WiderrufPage.jsx").replace(/\/\*[\s\S]*?\*\//g, "");
const text = seite.replace(/\{" "\}/g, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("1 — Titel und Abschnitte: Hinweise statt einer Belehrung über ein Recht, das es nicht gibt", () => {
  assert.match(seite, /<h1 className="legal-title">Hinweise für Geschäftskunden<\/h1>/);
  assert.deepEqual([...seite.matchAll(/<h2 className="legal-h2">([^<]+)<\/h2>/g)].map((m) => m[1]), [
    "1. Angebot nur für Unternehmer", "2. Kein gesetzliches Widerrufsrecht", "3. Prüfung der Geschäftskunden",
    "4. Sendung stornieren", "5. Vertrag kündigen", "6. Einwilligung widerrufen",
  ]);
  assert.doesNotMatch(seite, /Widerrufsbelehrung|Confidara Express/);
});

test("2 — Stornierung, Kündigung und Einwilligung bleiben getrennt und verweisen auf die geltenden Texte", () => {
  assert.match(text, /Die Anfrage ist noch keine Stornierung\./);
  assert.match(text, /eine einzelne Sendung stornieren Sie wie unter 4\. beschrieben/);
  assert.match(text, /Der Widerruf storniert keine Sendung und kündigt keinen Vertrag\./);
  assert.equal((seite.match(/<Link to="\/agb">/g) || []).length, 2);
  assert.equal((seite.match(/<Link to="\/datenschutz">/g) || []).length, 1);
  // Kein freiwilliges Rücktrittsrecht, keine Frist und kein Betrag: Das regeln allein die AGB.
  assert.doesNotMatch(text, /kostenlos|kostenfrei|\bTage\b|\d\s*€|EUR/);
  // Kontakt aus der einen Quelle.
  assert.match(seite, /COMPANY_PROFILE\.email/);
  assert.doesNotMatch(seite, /support@/);
});

test("3 — genannte Statusnamen und Schaltflächen gibt es so im Kundenbereich", () => {
  for (const status of ["booked", "label_ready"]) assert.ok(text.includes(`„${CUSTOMER_STATUS_VIEW[status].label}“`), status);
  assert.match(text, /„Stornierung anfragen“/);
  assert.match(lies("../components/dashboard/ShipmentsList.jsx"), /label: "Stornierung anfragen"/);
  // Dieselbe Auskunft wie in der Registrierung: vorab nichts einreichen, ein Nachweis nur auf Nachfrage.
  assert.match(text, /fragen bei Bedarf nach einem Nachweis/);
  assert.match(lies("../utils/vatId.mjs"), /falls wir dafür einen Nachweis benötigen/);
  assert.match(text, /diese Erklärung speichern wir mit Datum und Uhrzeit/);
});

test("4 — jeder Verweis auf /widerruf heißt „Geschäftskunden“; die Adresse bleibt", () => {
  for (const datei of ["../components/layout/Footer.jsx", "../components/layout/LegalLinks.jsx", "./AuthPage.jsx", "./PartnerRegisterPage.jsx",
    "./EmailChangeConfirmPage.jsx", "../../login.html", "../../register.html"]) {
    const verweise = [...lies(datei).matchAll(/(?:to|href)="\/widerruf"[^>]*>([^<]+)</g)].map((m) => m[1]);
    assert.deepEqual(verweise, ["Geschäftskunden"], datei);
  }
  assert.match(lies("../App.jsx"), /<Route path="\/widerruf"\s+element=\{<WiderrufPage \/>\} \/>/);
});
