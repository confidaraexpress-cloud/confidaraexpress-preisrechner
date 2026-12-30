import React from "react";
import { Icon, ICON_SIZE } from "../ui/Icon";

/** „Aktualisieren“ im Seitenkopf: am Telefon ein Symbol neben dem Titel, der Name bleibt vorlesbar. */
export function AdminAktualisieren({ onClick, disabled }) {
  return (
    <button type="button" className="btn btn-outline btn-sm adm-aktualisieren" onClick={onClick} disabled={disabled}>
      <Icon n="refresh" s={ICON_SIZE.md} />
      <span className="adm-aktualisieren-text">Aktualisieren</span>
    </button>
  );
}
