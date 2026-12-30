// Ziel einer Navigation aus den Routen-Seiten des Kundenbereichs (/calculator, /booking, Lagerdetails) in den
// page-State der Übersicht (F1, Premium-Redesign Etappe 1).
//
// Mit in die Adresse kommen nur geprüfte Angaben, die DashboardPage liest und danach aus der Adresse entfernt: der
// Supportvorgang (`ticket`), Statusfilter und Rechnung einer Benachrichtigung (`status`, `invoice`), eine Sendung (`id`).
import { isInvoiceFilter } from "./customerInvoiceView.mjs";
import { shipmentIdOf } from "./shipmentIdFilter.mjs";

export function dashboardRouteTarget(id, filter = null) {
  if (id === "calculator") return "/calculator";
  const ziel = `/dashboard?page=${id}`;
  if (id === "support") {
    const ticket = shipmentIdOf(filter?.ticket);
    return ticket ? `${ziel}&ticket=${ticket}` : ziel;
  }
  if (id === "invoices") {
    const rechnung = shipmentIdOf(filter?.invoice);
    return `${ziel}${isInvoiceFilter(filter?.status) ? `&status=${filter.status}` : ""}${rechnung ? `&invoice=${rechnung}` : ""}`;
  }
  if (id === "shipments") {
    const sendung = shipmentIdOf(filter?.id);
    return sendung ? `${ziel}&id=${sendung}` : ziel;
  }
  return ziel;
}
