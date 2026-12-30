// „Zusätzliche Optionen“ im ersten Buchungsschritt. Bis 860 px liegen sie unter einem Kopf (Betreiberauftrag 2026-12-29),
// darüber stehen sie offen da: Suiten mit schmalen Bildschirmen öffnen die Gruppe wie ein Kunde.
export async function optionenOeffnen(page) {
  await page.waitForSelector(".addopt-panel", { timeout: 20000 });
  const kopf = page.locator(".addopt-panel .ce-optgruppe-kopf");
  if ((await kopf.isVisible()) && (await kopf.getAttribute("aria-expanded")) === "false") await kopf.click();
}
