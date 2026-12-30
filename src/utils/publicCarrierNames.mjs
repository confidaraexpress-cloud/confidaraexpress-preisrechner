// Anzeigename und Leistungsname öffentlicher Angebote — ohne Bilddateien, damit der öffentliche Preisrechner (ohne
// Logos) keine Logodatei in sein Bündel zieht. carrierMap.js legt die Logos darüber; eine zweite Namensliste gibt es
// nicht.
//
// Object.create(null) statt {}: Eine Kennung wie "constructor" oder "__proto__" träfe sonst die Prototype-Chain und
// erschiene als Name, statt auf den generischen Eintrag zurückzufallen.
export const PUBLIC_CARRIER_NAMES = Object.freeze(Object.assign(Object.create(null), {
  ups:            "UPS",
  dhl:            "DHL Express",
  fedex:          "FedEx",
  tnt:            "TNT",
  dpd:            "DPD",
  gls:            "GLS",
  "der-kurier":   "DER KURIER",
  "trans-o-flex": "trans-o-flex",
  other:          "Versandpartner",
}));

// Kundenanzeige eines Tarifs (Teil B): bevorzugt den Backend-publicCarrierName,
// sonst der kanonische Name der publicCarrierId; NIEMALS carrier/tariffName.
export function publicCarrierName(tariff) {
  const name = tariff?.publicCarrierName;
  if (typeof name === "string" && name.trim()) return name.trim();
  return PUBLIC_CARRIER_NAMES[tariff?.publicCarrierId] || PUBLIC_CARRIER_NAMES.other;
}

// Öffentlicher Servicename (Teil B): bevorzugt publicServiceName, sonst ein
// neutraler, vom shippingMode abgeleiteter Text — NIEMALS der Rohwert tariffName.
const PUBLIC_SERVICE_BY_MODE = {
  express:  "Expressversand",
  standard: "Standardversand",
  economy:  "Economyversand",
};
export function publicServiceName(tariff) {
  const s = tariff?.publicServiceName;
  if (typeof s === "string" && s.trim()) return s.trim();
  return PUBLIC_SERVICE_BY_MODE[tariff?.shippingMode] || "Versandservice";
}
