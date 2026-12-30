import React from "react";
import { Link, useLocation } from "react-router-dom";
import { returnState } from "../../utils/adminBackLink.mjs";

/* Link in eine Detailseite: gibt die aktuelle Adminseite samt Filter, Suche und Seite als Rückweg mit (AdminBackLink). */
export function AdminDetailLink({ state, ...rest }) {
  const location = useLocation();
  return <Link {...rest} state={{ ...state, ...returnState(location) }} />;
}
