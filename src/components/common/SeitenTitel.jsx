import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { titelNachWechsel } from "../../utils/seitenKoepfe.mjs";

// Tab-Titel beim Wechsel innerhalb der Anwendung. Beim ersten Laden trägt das ausgelieferte Dokument den richtigen Titel
// schon (seitenKoepfe.mjs, login.html, register.html); danach blieb er stehen, egal wohin man ging.
export function SeitenTitel() {
  const { pathname } = useLocation();
  const erster = useRef(pathname);
  useEffect(() => {
    if (erster.current === pathname) return;
    erster.current = null;
    document.title = titelNachWechsel(pathname, document.title);
  }, [pathname]);
  return null;
}
