// Die 3D-Symbolfamilie: eigene räumliche Zeichnungen in einer gemeinsamen Isometrie mit Licht von oben links.
//
// Jedes Motiv nennt je Detailstufe (0 klein 16–20 px, 1 mittel 24–32 px, 2 groß 40–64 px) seinen Bildausschnitt und
// seine Flächen [rolle, pfad, teil?]. Die Rolle bestimmt die Farbe (styles/symbole.css, je Bereich eigene Werte),
// `teil` fasst Flächen zusammen, die sich gemeinsam bewegen dürfen. Keine Verläufe und damit keine IDs, die sich bei
// mehrfachem Vorkommen in die Quere kämen. Einzeln exportiert: der öffentliche Preisrechner lädt nur, was er zeigt.

const COS = 0.8660254;
const r2 = (n) => String(Math.round(n * 100) / 100);

// Raum: x nach rechts vorn, y nach links vorn, z nach oben. `ox/oy` ist der Bildpunkt des Ursprungs.
export function raum(ox, oy, k = 1) {
  const pkt = (x, y, z) => [ox + (x - y) * COS * k, oy + (x + y) * 0.5 * k - z * k];
  const pfad = (punkte) => `M${punkte.map(([x, y]) => `${r2(x)} ${r2(y)}`).join("L")}Z`;
  const linie = (punkte) => `M${punkte.map(([x, y]) => `${r2(x)} ${r2(y)}`).join("L")}`;
  // Vieleck in einer der drei Ebenen: oben (z fest), links (y fest, sichtbare Vorderseite links), rechts (x fest).
  const oben = (z, ps) => pfad(ps.map(([x, y]) => pkt(x, y, z)));
  const links = (y, ps) => pfad(ps.map(([x, z]) => pkt(x, y, z)));
  const rechts = (x, ps) => pfad(ps.map(([y, z]) => pkt(x, y, z)));
  // Kreis in einer Ebene: vier Bézierbögen, die Abbildung ist affin und erhält sie.
  const kreis = (abb, a, b, r) => {
    const q = r * 0.5523;
    const s = (u, v) => { const [x, y] = abb(a + u, b + v); return `${r2(x)} ${r2(y)}`; };
    return `M${s(r, 0)}C${s(r, q)} ${s(q, r)} ${s(0, r)}C${s(-q, r)} ${s(-r, q)} ${s(-r, 0)}C${s(-r, -q)} ${s(-q, -r)} ${s(0, -r)}C${s(q, -r)} ${s(r, -q)} ${s(r, 0)}Z`;
  };
  return {
    pkt, oben, links, rechts,
    zug: (ebene, fest, ps) => linie(ps.map(([a, b]) => (ebene === "oben" ? pkt(a, b, fest) : ebene === "links" ? pkt(a, fest, b) : pkt(fest, a, b)))),
    kreisOben: (z, x, y, r) => kreis((a, b) => pkt(a, b, z), x, y, r),
    kreisLinks: (y, x, z, r) => kreis((a, b) => pkt(a, y, b), x, z, r),
    kreisRechts: (x, y, z, r) => kreis((a, b) => pkt(x, a, b), y, z, r),
    // Quader mit drei sichtbaren Flächen; `art` wählt die Farbfamilie ("" blau, "p" Karton, "w" Papier).
    quader(x, y, z, b, t, h, art = "", teil) {
      return [
        [`${art}l`, links(y + t, [[x, z], [x + b, z], [x + b, z + h], [x, z + h]]), teil],
        [`${art}r`, rechts(x + b, [[y, z], [y + t, z], [y + t, z + h], [y, z + h]]), teil],
        [`${art}o`, oben(z + h, [[x, y], [x + b, y], [x + b, y + t], [x, y + t]]), teil],
      ];
    },
    // Stehender Zylinder (Münze, Figur): Mantel aus zwei Ellipsen und dem Rechteck dazwischen.
    zylinder(x, y, z, r, h, art = "", teil) {
      const [mx, my] = pkt(x, y, z);
      const rx = r * 1.2247 * k, ry = r * 0.7071 * k;
      const mantel = `M${r2(mx - rx)} ${r2(my - h * k)}V${r2(my)}A${r2(rx)} ${r2(ry)} 0 0 0 ${r2(mx + rx)} ${r2(my)}V${r2(my - h * k)}Z`;
      const schatten = `M${r2(mx)} ${r2(my - h * k + ry)}V${r2(my + ry)}A${r2(rx)} ${r2(ry)} 0 0 0 ${r2(mx + rx)} ${r2(my)}V${r2(my - h * k)}Z`;
      return [[`${art}l`, mantel, teil], [`${art}r`, schatten, teil], [`${art}o`, kreis((a, b) => pkt(a, b, z + h), x, y, r), teil]];
    },
  };
}

const punkt = (x, y, r) => `M${r2(x - r)} ${r2(y)}a${r2(r)} ${r2(r)} 0 1 0 ${r2(2 * r)} 0a${r2(r)} ${r2(r)} 0 1 0 ${r2(-2 * r)} 0Z`;
const boden = (s, x, y, b, h) => (s === 2 ? [["s", `M${r2(x - b)} ${r2(y)}a${r2(b)} ${r2(h)} 0 1 0 ${r2(2 * b)} 0a${r2(b)} ${r2(h)} 0 1 0 ${r2(-2 * b)} 0Z`]] : []);
// Rundes Abzeichen vorn rechts (Haken, Plus, Kreuz) — eine Kugel mit Glanzlicht statt eines flachen Punktes.
const abzeichen = (s, zeichen, x = 36.5, y = 35.5) => {
  const r = s === 0 ? 9.5 : 8.5;
  return [
    ["k", punkt(x, y, r + (s === 0 ? 2 : 1.6)), 2],
    ["ar", punkt(x, y, r), 2],
    ["a", punkt(x - 0.7, y - 0.9, r - 1.1), 2],
    ...(s === 2 ? [["g", `M${r2(x - 5.6)} ${r2(y - 2.4)}a6.4 6.4 0 0 1 6.2 -4.2a9 9 0 0 0 -6.2 4.2Z`, 2]] : []),
    ["zw", zeichen(x, y, s === 0 ? 1.12 : 1), 2],
  ];
};
const HAKEN = (x, y, f) => `M${r2(x - 4 * f)} ${r2(y + 0.2 * f)}L${r2(x - 1.1 * f)} ${r2(y + 3 * f)}L${r2(x + 4 * f)} ${r2(y - 3 * f)}`;
const PLUS = (x, y, f) => `M${r2(x)} ${r2(y - 4 * f)}V${r2(y + 4 * f)}M${r2(x - 4 * f)} ${r2(y)}H${r2(x + 4 * f)}`;
const KREUZ = (x, y, f) => `M${r2(x - 3 * f)} ${r2(y - 3 * f)}L${r2(x + 3 * f)} ${r2(y + 3 * f)}M${r2(x + 3 * f)} ${r2(y - 3 * f)}L${r2(x - 3 * f)} ${r2(y + 3 * f)}`;

// Karton mit Klebeband; ab der mittleren Stufe mit Etikett.
function karton(R, x, y, z, b, t, h, s, teil) {
  const m = b / 2, w = Math.max(1.5, b * 0.1);
  return [
    ...R.quader(x, y, z, b, t, h, "p", teil),
    ["pb", R.oben(z + h, [[x + m - w, y], [x + m + w, y], [x + m + w, y + t], [x + m - w, y + t]]), teil],
    ["pb", R.links(y + t, [[x + m - w, z + h * 0.62], [x + m + w, z + h * 0.62], [x + m + w, z + h], [x + m - w, z + h]]), teil],
    ...(s > 0 && b >= 13 ? [["wo", R.rechts(x + b, [[y + t * 0.14, z + h * 0.18], [y + t * 0.6, z + h * 0.18], [y + t * 0.6, z + h * 0.6], [y + t * 0.14, z + h * 0.6]]), teil]] : []),
    ...(s === 2 && b >= 13 ? [["d", R.zug("rechts", x + b, [[y + t * 0.22, z + h * 0.46], [y + t * 0.52, z + h * 0.46]]), teil], ["d", R.zug("rechts", x + b, [[y + t * 0.22, z + h * 0.32], [y + t * 0.42, z + h * 0.32]]), teil]] : []),
  ];
}

// Pritschenwagen: Rahmen, Fahrerhaus mit Scheibe, Räder. Die Ladung kommt vom Motiv.
function wagen(R, s, ladung) {
  const rad = (x) => [["rd", R.kreisLinks(15.2, x, 2.6, 4.1), 1], ...(s > 0 ? [["wo", R.kreisLinks(15.4, x, 2.6, 1.7), 1]] : [])];
  return [
    ...R.quader(-1, 0, 2.6, 30, 15, 3.8, "", 1),
    ...ladung,
    ...R.quader(19.5, 0, 6.4, 9.5, 15, 11.6, "", 1),
    ["gl", R.rechts(29, [[2, 11.4], [13, 11.4], [13, 16.4], [2, 16.4]]), 1],
    ["gl", R.links(15, [[21.6, 11.4], [27.2, 11.4], [27.2, 16.4], [21.6, 16.4]]), 1],
    ...(s === 2 ? [["g", R.oben(18, [[20.5, 1], [28, 1], [20.5, 8.5]]), 1], ["a", R.rechts(29, [[2.2, 7.6], [4.8, 7.6], [4.8, 9.2], [2.2, 9.2]]), 1], ["a", R.rechts(29, [[10.2, 7.6], [12.8, 7.6], [12.8, 9.2], [10.2, 9.2]]), 1]] : []),
    ...rad(5), ...rad(23.5),
  ];
}

// Stehende Tafel (Blatt, Karte, Gerät) mit sichtbarer Dicke; Inhalt liegt auf der linken Vorderseite.
function tafel(R, x, y, z, b, d, h, art, teil) { return R.quader(x, y, z, b, d, h, art, teil); }
const zeilen = (R, y, x, b, zs, teil, rolle = "d") => zs.map(([z, anteil]) => [rolle, R.zug("links", y, [[x, z], [x + b * anteil, z]]), teil]);

// Spielfigur für Personen: Kegelkörper mit Kopf, von links beleuchtet.
function figur(x, y, f, s, teil, art = "") {
  const kr = 5.4 * f, b = 8.6 * f, h = 13 * f;
  const koerper = `M${r2(x - b)} ${r2(y)}C${r2(x - b)} ${r2(y - h * 0.62)} ${r2(x - b * 0.62)} ${r2(y - h)} ${r2(x)} ${r2(y - h)}C${r2(x + b * 0.62)} ${r2(y - h)} ${r2(x + b)} ${r2(y - h * 0.62)} ${r2(x + b)} ${r2(y)}A${r2(b)} ${r2(b * 0.38)} 0 0 1 ${r2(x - b)} ${r2(y)}Z`;
  const seite = `M${r2(x + b * 0.18)} ${r2(y - h)}C${r2(x + b * 0.7)} ${r2(y - h * 0.94)} ${r2(x + b)} ${r2(y - h * 0.6)} ${r2(x + b)} ${r2(y)}A${r2(b)} ${r2(b * 0.38)} 0 0 1 ${r2(x + b * 0.22)} ${r2(y + b * 0.37)}C${r2(x + b * 0.5)} ${r2(y - h * 0.3)} ${r2(x + b * 0.5)} ${r2(y - h * 0.7)} ${r2(x + b * 0.18)} ${r2(y - h)}Z`;
  const ky = y - h - kr * 0.72;
  return [
    [`${art}l`, koerper, teil], [`${art}r`, seite, teil],
    [`${art}r`, punkt(x, ky, kr), teil], [`${art}o`, punkt(x - kr * 0.16, ky - kr * 0.16, kr * 0.84), teil],
    ...(s === 2 ? [["g", punkt(x - kr * 0.36, ky - kr * 0.4, kr * 0.24), teil]] : []),
  ];
}

/* ── Versand ─────────────────────────────────────────────────────────────────────────────── */

export const paket = {
  name: "paket",
  rahmen: ["4.3 -0.2 39.4 39.4","4.3 -0.2 39.4 39.4","0.5 -0.2 46.9 46.9"],
  flaechen(s) {
    const R = raum(24, 19.5);
    return [...boden(s, 24, 41, 18, 5), ...karton(R, -10, -10, -9, 20, 20, 18, s, 1)];
  },
};
export const neueSendung = {
  name: "neueSendung",
  rahmen: ["2.1 -0.7 48.4 48.4","2.1 -0.7 47 47","2.1 -0.7 47 47"],
  flaechen(s) {
    const R = raum(21, 17.5);
    return [...boden(s, 22, 38.5, 17, 5), ...karton(R, -9.5, -9.5, -9, 19, 19, 17, 0, 1), ...abzeichen(s, PLUS)];
  },
};
export const buchung = {
  name: "buchung",
  rahmen: ["2.1 -0.7 48.4 48.4","2.1 -0.7 47 47","2.1 -0.7 47 47"],
  flaechen(s) {
    const R = raum(21, 17.5);
    return [...boden(s, 22, 38.5, 17, 5), ...karton(R, -9.5, -9.5, -9, 19, 19, 17, 0, 1), ...abzeichen(s, HAKEN)];
  },
};
export const storno = {
  name: "storno",
  rahmen: ["2.1 -0.7 48.4 48.4","2.1 -0.7 47 47","2.1 -0.7 47 47"],
  flaechen(s) {
    const R = raum(21, 17.5);
    return [...boden(s, 22, 38.5, 17, 5), ...karton(R, -9.5, -9.5, -9, 19, 19, 17, 0, 1), ...abzeichen(s, KREUZ)];
  },
};
export const paketgruppe = {
  name: "paketgruppe",
  rahmen: ["2.1 -3.8 46 46","2.1 -3.8 46 46","2.1 0.9 46 46"],
  flaechen(s) {
    const R = raum(24, 22.5);
    return [
      ...boden(s, 24, 40.5, 20, 5.5),
      ...karton(R, -12.5, -13, -5, 13, 13, 13, 0, 1),
      ...karton(R, 3, -12, -5, 12, 12, 9, 0, 2),
      ...karton(R, -10, 2.5, -5, 14, 12, 10.5, s === 0 ? 0 : 1, 3),
    ];
  },
};
export const abholung = {
  name: "abholung",
  rahmen: ["5.8 1.8 40.3 40.3","5.8 1.8 40.3 40.3","4.1 1.8 41.9 41.9"],
  flaechen(s) {
    const R = raum(20.5, 20.5, 0.98);
    return [...boden(s, 25, 37, 20, 6), ...wagen(R, s, karton(R, 1.5, 1.5, 6.4, 14.5, 12, 13.5, 0, 2))];
  },
};
export const tagesabholung = {
  name: "tagesabholung",
  rahmen: ["5.5 1 41.1 41.1","5.5 1 41.1 41.1","3.7 1 42.7 42.7"],
  flaechen(s) {
    const R = raum(20.5, 20.5, 0.98);
    const kalender = [
      ...R.quader(0.5, 8, 6.4, 16, 3.2, 17, "w", 2),
      ["a", R.links(11.2, [[0.5, 18], [16.5, 18], [16.5, 23.4], [0.5, 23.4]]), 2],
      ...(s === 0
        ? [["zb", R.zug("links", 11.3, [[4.4, 12.2], [7.4, 9.2], [13, 15.2]]), 2]]
        : [[5, 14.4], [8.5, 14.4], [12, 14.4], [5, 10.4], [8.5, 10.4]].map(([x, z]) => ["l", R.links(11.3, [[x - 1.1, z - 1.1], [x + 1.1, z - 1.1], [x + 1.1, z + 1.1], [x - 1.1, z + 1.1]]), 2])),
      ...(s > 0 ? [["a", R.links(11.3, [[10.6, 9], [13.6, 9], [13.6, 12], [10.6, 12]]), 2]] : []),
    ];
    return [...boden(s, 25, 37, 20, 6), ...wagen(R, s, kalender)];
  },
};
export const paketshop = {
  name: "paketshop",
  rahmen: ["-4.1 -3.4 53.4 53.4","-4.1 -3.4 53.4 53.4","-3 -3.4 53.4 53.4"],
  flaechen(s) {
    const R = raum(25, 18.5);
    const streifen = s === 0 ? 4 : 6, b = 25 / streifen;
    const markise = Array.from({ length: streifen }, (_, i) => {
      const x0 = -12.5 + i * b, x1 = x0 + b;
      const [p, q] = [R.pkt(x0, 7.5, 9.5), R.pkt(x1, 7.5, 9.5)], [u, v] = [R.pkt(x1, 13.5, 3.6), R.pkt(x0, 13.5, 3.6)];
      const n = ([x, y]) => `${r2(x)} ${r2(y)}`;
      const m = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2 + 2.2];
      return [i % 2 ? "wo" : "a", `M${n(p)}L${n(q)}L${n(u)}Q${n(m)} ${n(v)}Z`, 1];
    });
    return [
      ...boden(s, 25, 37.5, 20, 6),
      ...R.quader(-12.5, -8, -11, 25, 15.5, 22, "w", 1),
      ["l", R.oben(11, [[-12.5, -8], [12.5, -8], [12.5, 7.5], [-12.5, 7.5]]), 1],
      ["gl", R.links(7.6, [[-10, -8], [-1.5, -8], [-1.5, 3], [-10, 3]]), 1],
      ["r", R.links(7.6, [[1.5, -11], [9.5, -11], [9.5, 3], [1.5, 3]]), 1],
      ...(s > 0 ? [["gl", R.rechts(12.6, [[-5, -5], [4, -5], [4, 4], [-5, 4]]), 1]] : []),
      ...markise,
      ...karton(R, 7, 10.5, -11, 11.5, 10.5, 9.5, 0, 2),
    ];
  },
};
export const express = {
  name: "express",
  rahmen: ["0.1 1.4 43.8 43.8","0.1 1.4 43.8 43.8","0.1 3.3 43.8 43.8"],
  flaechen(s) {
    const x = 27, y = 26.5, r = 14.5;
    return [
      ...boden(s, 27, 43, 14, 3.2),
      ["zb", s === 0 ? "M3 21H9M2 29H8" : "M4 18.5H10.5M2 26H9M5 33.5H11.5", 2],
      ["r", `M${x - 3} 6.5h6v7h-6Z`, 1], ["o", `M${x - 4.6} 4.2h9.2a1.4 1.4 0 0 1 1.4 1.4v1.8a1.4 1.4 0 0 1 -1.4 1.4h-9.2a1.4 1.4 0 0 1 -1.4 -1.4v-1.8a1.4 1.4 0 0 1 1.4 -1.4Z`, 1],
      ["r", punkt(x + 1.7, y + 1.4, r), 1], ["l", punkt(x, y, r), 1], ["wo", punkt(x, y, r - 3.6), 1],
      ...(s === 2 ? [["g", `M${x - 13} ${y - 3}a13.4 13.4 0 0 1 9.4 -9.9a16 16 0 0 0 -9.4 9.9Z`, 1], ["d", `M${x} ${y - 9.2}v1.8M${x + 9.2} ${y}h-1.8M${x} ${y + 9.2}v-1.8M${x - 9.2} ${y}h1.8`, 1]] : []),
      ["zd", `M${x} ${y - 6.6}V${y}L${x + 5} ${y + 3}`, 1],
    ];
  },
};
export const versandweg = {
  name: "versandweg",
  rahmen: ["-0.9 3 49.9 49.9","-0.9 3 49.9 49.9","-0.9 3.5 49.9 49.9"],
  flaechen(s) {
    const R = raum(24, 24);
    return [
      ...boden(s, 24, 40, 20, 5),
      ...R.quader(-15, -13, -6, 30, 26, 3.4, "", 1),
      ["zw", R.zug("oben", -2.5, s === 0 ? [[-9, 7], [2, 7], [2, -6]] : [[-10.5, 8], [-2, 8], [-2, -1], [6, -1], [6, -7]]), 1],
      ["wo", R.kreisOben(-2.5, s === 0 ? -9 : -10.5, s === 0 ? 7 : 8, 2.6), 1],
      ...karton(R, 1.5, -12, -2.6, 11, 10, 9.5, 0, 2),
    ];
  },
};
export const sendungsverfolgung = {
  name: "sendungsverfolgung",
  rahmen: ["0.3 1.6 46.4 46.4","0.3 1.6 46.4 46.4","0.3 1.7 46.4 46.4"],
  flaechen(s) {
    const R = raum(23.5, 27);
    const [px, py] = R.pkt(3.5, -4.5, -2.6);
    const nadel = `M${r2(px)} ${r2(py)}C${r2(px - 2.6)} ${r2(py - 6.4)} ${r2(px - 9)} ${r2(py - 9.8)} ${r2(px - 9)} ${r2(py - 16.4)}A9 9 0 0 1 ${r2(px + 9)} ${r2(py - 16.4)}C${r2(px + 9)} ${r2(py - 9.8)} ${r2(px + 2.6)} ${r2(py - 6.4)} ${r2(px)} ${r2(py)}Z`;
    const schatten = `M${r2(px)} ${r2(py)}C${r2(px + 2.6)} ${r2(py - 6.4)} ${r2(px + 9)} ${r2(py - 9.8)} ${r2(px + 9)} ${r2(py - 16.4)}A9 9 0 0 0 ${r2(px + 2)} ${r2(py - 25.1)}C${r2(px + 6.4)} ${r2(py - 19)} ${r2(px + 4.4)} ${r2(py - 11)} ${r2(px)} ${r2(py)}Z`;
    return [
      ...boden(s, 24, 41.5, 20, 4.6),
      ...R.quader(-14, -12, -6, 28, 24, 3.2, "", 1),
      ["zw", R.zug("oben", -2.7, s === 0 ? [[-9, 6], [-2, 6], [3.5, -4.5]] : [[-10.5, 7.5], [-3, 7.5], [-3, 1], [3.5, -4.5]]), 1],
      ...(s > 0 ? [["wo", R.kreisOben(-2.7, -10.5, 7.5, 1.9), 1], ["o", R.oben(-2.7, [[6.5, 2], [12, 2], [12, 9.5], [6.5, 9.5]]), 1]] : []),
      ["pl", nadel, 2], ["pr", schatten, 2], ["wo", punkt(px, py - 16.6, 3.9), 2],
      ...(s === 2 ? [["g", `M${r2(px - 7)} ${r2(py - 17.6)}a7.2 7.2 0 0 1 5 -5.8a9 9 0 0 0 -5 5.8Z`, 2]] : []),
    ];
  },
};
export const tarifvergleich = {
  name: "tarifvergleich",
  rahmen: ["6.3 -2.3 40.8 40.8","6.3 -2.3 40.8 40.8","1.7 -1.2 47.9 47.9"],
  flaechen(s) {
    const R = raum(23, 23.5);
    return [
      ...boden(s, 24, 41, 19, 5),
      ...tafel(R, -2, -12, -8, 17, 3.4, 25, "", 1),
      ...(s > 0 ? zeilen(R, -8.5, 1, 11, [[12, 1], [8, 0.6]], 1, "dh") : []),
      ...tafel(R, -13.5, 1.5, -9, 17, 3.4, 25, "w", 2),
      ["a", R.links(5, [[-13.5, 9.8], [3.5, 9.8], [3.5, 16], [-13.5, 16]]), 2],
      ...(s === 0 ? [["zb", R.zug("links", 5, [[-9.4, 0.6], [-6, -3], [0, 4.6]]), 2]]
        : [...zeilen(R, 5, -10.8, 11.6, [[5.8, 1], [2.2, 0.62]], 2), ["zb", R.zug("links", 5, [[-8.4, -3], [-5.8, -5.6], [-0.8, -0.2]]), 2]]),
    ];
  },
};

/* ── Dokumente und Geld ──────────────────────────────────────────────────────────────────── */

export const dokumente = {
  name: "dokumente",
  rahmen: ["5.7 -1.9 41.1 41.1","5.7 -1.9 41.1 41.1","0.2 -1.9 48.7 48.7"],
  flaechen(s) {
    const R = raum(23.5, 23);
    return [
      ...boden(s, 24, 41, 18, 5),
      ...tafel(R, -5, -9.5, -8, 18, 2.8, 25, "", 1),
      ...tafel(R, -11.5, 2, -9.5, 18.5, 2.8, 26, "w", 2),
      ...(s === 0 ? zeilen(R, 4.8, -8.4, 12, [[10.4, 1], [5.4, 1]], 2, "zb") : zeilen(R, 4.8, -8.8, 13, [[12.4, 0.55], [8.6, 1], [5, 0.8]], 2)),
      ...[0, 2.6, 4.4, 7.4, 9.6, 12.2].slice(0, s === 0 ? 0 : 6).map((x) => ["zdf", R.zug("links", 4.8, [[-8.8 + x, -6], [-8.8 + x, 1]]), 2]),
    ];
  },
};
export const rechnung = {
  name: "rechnung",
  rahmen: ["4.7 -2.2 46.4 46.4","4.7 -2.2 46.4 46.4","-0.2 -2.2 48.9 48.9"],
  flaechen(s) {
    const R = raum(21.5, 23);
    const M = raum(36, 38.5);
    return [
      ...boden(s, 23, 41, 19, 5),
      ...tafel(R, -10.5, -1.5, -9.5, 20, 3, 28, "w", 1),
      ["a", R.links(1.5, [[-10.5, 13], [9.5, 13], [9.5, 18.5], [-10.5, 18.5]]), 1],
      ...(s === 0 ? zeilen(R, 1.6, -7.4, 13, [[7.4, 1], [2.4, 0.6]], 1, "zb") : zeilen(R, 1.6, -7.6, 14, [[8.6, 1], [5, 0.75], [1.4, 0.9]], 1)),
      ...M.zylinder(0, 0, 0, 7, 3.2, "p", 2), ...(s > 0 ? M.zylinder(-0.8, 0.8, 3.2, 7, 3.2, "p", 2) : []),
      ...(s === 2 ? [["pb", M.kreisOben(6.4, -0.8, 0.8, 4.4), 2]] : []),
    ];
  },
};
export const sammelrechnung = {
  name: "sammelrechnung",
  rahmen: ["2.4 5.3 43 43","2.4 4.6 43 43","2.4 4.6 43 43"],
  flaechen(s) {
    const R = raum(24, 25);
    const lagen = s === 0 ? [[-8, "w"], [1.5, "w"]] : [[-9, "w"], [-2.6, "w"], [3.8, "w"]];
    return [
      ...boden(s, 24, 41, 19, 5),
      ...lagen.flatMap(([z, art], i) => [
        ...R.quader(-13, -11, z, 26, 22, 3, art, i + 1),
        ["a", R.links(11.1, [[-13, z], [13, z], [13, z + 1.4], [-13, z + 1.4]]), i + 1],
      ]),
      ["a", R.oben(s === 0 ? 4.5 : 6.8, [[-13, -11], [-7.5, -11], [-7.5, 11], [-13, 11]]), lagen.length],
      ...[-5.5, 0, 5.5].slice(0, s === 0 ? 2 : 3).map((y) => [s === 0 ? "zb" : "d", R.zug("oben", s === 0 ? 4.5 : 6.8, [[-3.6, y], [9.4, y]]), lagen.length]),
    ];
  },
};
export const provision = {
  name: "provision",
  rahmen: ["6 11.3 39 39","6 8.8 39 39","4.3 8.2 41.4 41.4"],
  flaechen(s) {
    const R = raum(17.5, 38), Q = raum(33.5, 37);
    const stapel = (T, n, teil, r) => Array.from({ length: n }, (_, i) => T.zylinder(0, 0, i * 5, r, 4.4, "p", teil)).flat();
    return [
      ...boden(s, 25, 40.5, 20, 5),
      ...stapel(R, s === 0 ? 3 : 4, 1, 8.8), ...stapel(Q, 2, 2, 8.8),
      ...(s > 0 ? [["pb", R.kreisOben(19.4, 0, 0, 5.6), 1], ["pb", Q.kreisOben(9.4, 0, 0, 5.6), 2]] : []),
      ...(s === 2 ? [["g", R.kreisOben(19.4, -2.4, -2.4, 1.8), 1]] : []),
    ];
  },
};
export const auftraege = {
  name: "auftraege",
  rahmen: ["1.3 -0.9 43.1 43.1","1.3 -0.9 43.1 43.1","1.2 -0.9 47.6 47.6"],
  flaechen(s) {
    const R = raum(24, 23.5);
    const reihe = (z) => (s === 0 ? [["zb", R.zug("links", 3.6, [[-6.6, z], [7.4, z]]), 1]] : [
      ["a", R.links(3.6, [[-8.4, z - 1.7], [-5, z - 1.7], [-5, z + 1.7], [-8.4, z + 1.7]]), 1],
      ["d", R.zug("links", 3.6, [[-2, z], [8, z]]), 1]]);
    return [
      ...boden(s, 25, 41, 18, 5),
      ...tafel(R, -12, -0.4, -10.5, 24, 3.4, 28, "", 1),
      ["wo", R.links(3.2, [[-10, -8.5], [10, -8.5], [10, 14.4], [-10, 14.4]]), 1],
      ...(s === 0 ? [7.4, -0.6] : [9, 3, -3]).flatMap(reihe),
      ...R.quader(-5, 1, 14.4, 10, 4.4, 5, "p", 2),
    ];
  },
};
export const drucken = {
  name: "drucken",
  rahmen: ["-1.4 -3.2 47.4 47.4","-1.4 -3.2 47.4 47.4","-2.5 -3.2 50.4 50.4"],
  flaechen(s) {
    const R = raum(24, 23);
    return [
      ...boden(s, 24, 41, 20, 5.5),
      ...R.quader(-7, -10, 4, 14, 2.4, 13, "w", 2),
      ...R.quader(-13, -9, -9, 26, 19, 13, "", 1),
      ["d1", R.oben(4, [[-8.5, -3], [8.5, -3], [8.5, 1], [-8.5, 1]]), 1],
      ["wo", R.links(10.1, [[-9, -2.5], [9, -2.5], [9, 0.4], [-9, 0.4]]), 1],
      ["wo", R.oben(-6.4, [[-9, 10], [9, 10], [9, 17], [-9, 17]]), 2],
      ...(s > 0 ? [["a", R.kreisOben(4, 9.6, 6, 1.5), 1]] : []),
    ];
  },
};
export const protokoll = {
  name: "protokoll",
  rahmen: ["5.3 -1.7 47.4 47.4","5.3 -1.7 47.4 47.4","1.7 -1.7 48.4 48.4"],
  flaechen(s) {
    const R = raum(21.5, 22.5);
    return [
      ...boden(s, 23, 41, 18, 5),
      ...tafel(R, -10.5, -1.5, -9.5, 20, 3, 27, "w", 1),
      ...(s === 0 ? zeilen(R, 1.6, -7.4, 13, [[11.4, 1], [5.6, 0.7]], 1, "zb") : zeilen(R, 1.6, -7.6, 14, [[13, 0.7], [9.2, 1], [5.4, 0.8], [1.6, 0.55]], 1)),
      ["k", punkt(35.8, 34, 11), 2], ["r", punkt(36.6, 34.8, 9.2), 2], ["l", punkt(35.8, 34, 9.2), 2], ["wo", punkt(35.8, 34, 6.4), 2],
      ["zd", "M35.8 30V34L38.8 35.8", 2],
    ];
  },
};

/* ── Lager ───────────────────────────────────────────────────────────────────────────────── */

export const lager = {
  name: "lager",
  rahmen: ["-1.2 -5.2 50.4 50.4","-1.2 -5.2 50.4 50.4","-2.2 -5.2 52.4 52.4"],
  flaechen(s) {
    const R = raum(24, 21.5);
    const boden1 = R.quader(-14, -6, -13, 28, 12, 2.6, "", 1), boden2 = R.quader(-14, -6, 1, 28, 12, 2.6, "", 1);
    const pfosten = (x, y) => R.quader(x, y, -13, 2.2, 2.2, 29, "", 1);
    return [
      ...boden(s, 24, 41.5, 20, 5),
      ...pfosten(-14, -6), ...pfosten(11.8, -6),
      ...boden1, ...karton(R, -11, -4.5, -10.4, 10, 9.5, 8.6, 0, 2), ...(s === 0 ? [] : karton(R, 1.4, -4.5, -10.4, 9, 9.5, 7, 0, 2)),
      ...boden2, ...karton(R, 0.4, -4.5, 3.6, 10.6, 9.5, 9.6, 0, 3), ...(s === 0 ? [] : karton(R, -11, -4.5, 3.6, 8.6, 9.5, 7, 0, 3)),
      ...pfosten(-14, 3.8), ...pfosten(11.8, 3.8),
    ];
  },
};
export const bestand = {
  name: "bestand",
  rahmen: ["0.8 2.7 46.4 46.4","0.8 2.7 46.4 46.4","0.8 2.7 46.4 46.4"],
  flaechen(s) {
    const R = raum(24, 24.5);
    return [
      ...boden(s, 24, 41.5, 20, 5),
      ...R.quader(-14, -12, -9, 28, 24, 2.6, "", 1),
      ...karton(R, -12, -10.5, -6.4, 11.5, 11, 10, 0, 2), ...karton(R, 0.8, -10.5, -6.4, 11.5, 11, 10, 0, 2),
      ...karton(R, -12, 0.8, -6.4, 11.5, 10.6, 10, 0, 2), ...karton(R, 0.8, 0.8, -6.4, 11.5, 10.6, 10, 0, 2),
      ...karton(R, -5.8, -5.2, 3.6, 12, 11, 10, 0, 3),
    ];
  },
};
export const wareneingang = {
  name: "wareneingang",
  rahmen: ["3.3 4.3 41.4 41.4","3.3 4.3 41.4 41.4","2.1 4.3 43.8 43.8"],
  flaechen(s) {
    const R = raum(24, 27.5);
    const pfeil = (x, y, auf) => { const v = auf ? -1 : 1; return `M${x - 2.4} ${y - v * 6}h4.8v${v * 6}h4L${x} ${y + v * 7}L${x - 6.4} ${y}h4Z`; };
    return [
      ...boden(s, 24, 43, 19, 4.4),
      ...karton(R, -9.5, -9.5, -8, 19, 19, 14, 0, 1),
      ["k", pfeil(s === 0 ? 24 : 17, 11.5, false), 2], ["a", pfeil(s === 0 ? 24 : 17, 11, false), 2],
      ...(s === 0 ? [] : [["r", pfeil(33, 12, true), 3]]),
    ];
  },
};

/* ── Menschen und Kontakt ────────────────────────────────────────────────────────────────── */

export const adressbuch = {
  name: "adressbuch",
  rahmen: ["1.4 -2.7 44 44","1.4 -2.7 44 44","-0.9 -2.7 49.9 49.9"],
  flaechen(s) {
    const R = raum(23, 23.5);
    const register = s === 0 ? [[7, "a"], [-3, "pb"]] : [[10.5, "a"], [4, "pb"], [-2.5, "a"]];
    return [
      ...boden(s, 24, 41.5, 18, 5),
      ...register.map(([z, rolle]) => [rolle, R.links(0, [[9, z], [16.6, z], [16.6, z + 4.8], [9, z + 4.8]]), 2]),
      ...R.quader(-11.5, -4.6, -9.6, 22.6, 1.8, 27, "", 1),
      ...R.quader(-10.5, -2.8, -8.6, 20.6, 5, 25, "w", 1),
      ...register.map(([z, rolle]) => [rolle, R.links(0.4, [[10.1, z], [16.6, z], [16.6, z + 4.8], [10.1, z + 4.8]]), 2]),
      ...R.quader(-11.5, 2.2, -9.6, 22.6, 1.8, 27, "", 1),
      ["r", R.links(4.1, [[-11.5, -9.6], [-8, -9.6], [-8, 17.4], [-11.5, 17.4]]), 1],
      ["wo", R.kreisLinks(4.1, 1.4, 8.4, 3.4), 1],
      ["wo", (() => { const p = (x, z) => R.pkt(x, 4.1, z).map(r2).join(" "); return `M${p(-4.6, -2.6)}C${p(-4.6, 3.4)} ${p(7.4, 3.4)} ${p(7.4, -2.6)}Z`; })(), 1],
    ];
  },
};
export const konto = {
  name: "konto",
  rahmen: ["2.6 3.2 42.8 42.8","2.8 5.6 42.4 42.4","2.8 5.6 42.4 42.4"],
  flaechen(s) {
    const R = raum(24, 37);
    return [
      ...boden(s, 24, 42.5, 17, 4),
      ...(s === 0 ? [] : R.zylinder(0, 0, -1.4, 12.6, 3, "", 1)),
      ...figur(24, s === 0 ? 40 : 36.4, s === 0 ? 1.62 : 1.34, s, 2, s === 0 ? "" : "h"),
    ];
  },
};
export const team = {
  name: "team",
  rahmen: ["3.5 7.8 41.1 41.1","3.7 8.6 40.6 40.6","2.3 7.2 43.4 43.4"],
  flaechen(s) {
    if (s === 0) return [...figur(12.6, 32, 0.98, s, 1), ...figur(35.4, 32, 0.98, s, 1), ["k", figur(24, 42, 1.42, s)[0][1], 2], ...figur(24, 42, 1.3, s, 2, "h")];
    const R = raum(24, 33);
    return [
      ...boden(s, 24, 42.5, 21, 4.4),
      ...R.zylinder(0, 0, -3, 16, 3.2, "", 1),
      ["zw", "M12.6 29.5L24 38.4L35.4 29.5Z", 1],
      ...figur(12.8, 29.4, 0.84, s, 2), ...figur(35.2, 29.4, 0.84, s, 3), ...figur(24, 38.6, 1.04, s, 4, "h"),
    ];
  },
};
export const kunden = {
  name: "kunden",
  rahmen: ["-0.5 -5.4 51.6 51.6","-1 -5.4 50.9 50.9","-2.6 -5.4 52.2 52.2"],
  flaechen(s) {
    const R = raum(20, 22);
    const fenster = s === 0 ? [[-6, 7], [2, 7], [-6, -1], [2, -1]] : [[-7, 11], [-1.2, 11], [4.6, 11], [-7, 5], [-1.2, 5], [4.6, 5], [-7, -1], [-1.2, -1], [4.6, -1]];
    const g = s === 0 ? 4.4 : 3;
    return [
      ...boden(s, 23, 41, 20, 5),
      ...R.quader(-9.5, -9, -10.5, 19, 17, 28, "", 1),
      ...fenster.map(([x, z]) => ["wo", R.links(8.1, [[x, z], [x + g, z], [x + g, z + g], [x, z + g]]), 1]),
      ...(s === 0 ? [] : [[-6, 11], [0, 11], [-6, 5], [0, 5]].map(([y, z]) => ["l", R.rechts(9.6, [[y, z], [y + 3, z], [y + 3, z + 3], [y, z + 3]]), 1])),
      ["k", figur(35.6, 41.6, s === 0 ? 1.18 : 0.98, s)[0][1], 2],
      ...figur(35.6, 41.6, s === 0 ? 1.06 : 0.9, s, 2, "h"),
    ];
  },
};
// Der Umschlag steht fast frontal: In der vollen Isometrie wäre er unter 32 px nicht mehr als Brief zu erkennen.
export const email = {
  name: "email",
  rahmen: ["1.6 3.6 41.8 41.8","1.6 3.6 41.8 41.8","0.4 1.6 46.4 46.4"],
  flaechen(s) {
    const v = (...ps) => `M${ps.map(([x, y]) => `${r2(x)} ${r2(y)}`).join("L")}Z`;
    const f = (u, w) => [3.4 + 34 * u, 12.6 + 4.6 * u + 24 * w]; // Vorderseite: u nach rechts, w nach unten
    const h = ([x, y]) => [x + 4.4, y - 3.6];
    const [ol, or, ur, ul] = [f(0, 0), f(1, 0), f(1, 1), f(0, 1)];
    return [
      ...boden(s, 24, 42.4, 19, 3.6),
      ["o", v(ol, h(ol), h(or), or), 1], ["r", v(or, h(or), h(ur), ur), 1],
      ["wl", v(ol, or, ur, ul), 1],
      ...(s === 0 ? [] : [["wr", v(ul, f(0.4, 0.46), f(0.6, 0.46), ur), 1]]),
      ["ar", v(ol, or, f(0.5, 0.66)), 2], ["a", v(ol, or, f(0.5, 0.58)), 2],
      ...(s === 2 ? [["g", v(f(0.07, 0.03), f(0.62, 0.03), f(0.36, 0.33)), 2]] : []),
    ];
  },
};
export const rueckruf = {
  name: "rueckruf",
  rahmen: ["8.9 0.3 41.4 41.4","8.5 0.3 41.4 41.4","2.9 0.3 46.8 46.8"],
  flaechen(s) {
    const R = raum(21.5, 24);
    return [
      ...boden(s, 23, 42, 16, 4.4),
      ...R.quader(-8, -2, -12, 16, 4, 30, "", 1),
      ["gl", R.links(2.1, [[-6, -7.5], [6, -7.5], [6, 14.6], [-6, 14.6]]), 1],
      ...(s === 0 ? [] : [["wo", R.kreisLinks(2.1, 0, -9.8, 1.3), 1], ["dh", R.zug("links", 2.1, [[-1.8, 16.4], [1.8, 16.4]]), 1]]),
      ["k", punkt(35.4, 16.6, s === 0 ? 11 : 10.2), 2], ["ar", punkt(35.4, 16.6, s === 0 ? 9.4 : 8.8), 2], ["a", punkt(34.8, 15.8, s === 0 ? 8.2 : 7.6), 2],
      ["zw", "M39 12.8L32.4 19.6M32.2 14.6V20H37.6", 2],
    ];
  },
};
export const support = {
  name: "support",
  rahmen: ["5.7 5.1 38.2 38.2","5.7 5.1 38.2 38.2","4.7 6.9 40.2 40.2"],
  flaechen(s) {
    const blase = (x, y, b, h) => `M${x + 4} ${y}h${b - 8}a4 4 0 0 1 4 4v${h - 8}a4 4 0 0 1 -4 4h${-(b - 20)}l-7 7v-7h-1a4 4 0 0 1 -4 -4v${-(h - 8)}a4 4 0 0 1 4 -4Z`;
    return [
      ...boden(s, 25, 43, 16, 3.4),
      ["r", blase(8.2, 9.8, 35, 24), 1], ["l", blase(6.4, 7.6, 35, 24), 1], ["o", "M10.4 7.6h27a4 4 0 0 1 4 4v1.4a4 4 0 0 0 -4 -3.4h-27a4 4 0 0 0 -4 3.4v-1.4a4 4 0 0 1 4 -4Z", 1],
      ...[15, 24, 33].map((x) => ["wo", punkt(x, 20.4, s === 0 ? 2.9 : 2.4), 2]),
    ];
  },
};

/* ── Verwaltung ──────────────────────────────────────────────────────────────────────────── */

export const uebersicht = {
  name: "uebersicht",
  rahmen: ["-0.1 -0.1 48.2 48.2","-0.1 -0.1 48.2 48.2","-0.1 0.7 48.2 48.2"],
  flaechen(s) {
    const R = raum(24, 24);
    const h = [14, 8.5, 8.5, 4];
    return [
      ...boden(s, 24, 41, 19, 5),
      ...R.quader(-13.5, -13.5, -7, 12, 12, h[0], "", 1), ...R.quader(1.5, -13.5, -7, 12, 12, h[1], "h", 2),
      ...R.quader(-13.5, 1.5, -7, 12, 12, h[2], "h", 3), ...R.quader(1.5, 1.5, -7, 12, 12, h[3], "", 4),
    ];
  },
};
export const aufgaben = {
  name: "aufgaben",
  rahmen: ["1.3 -1.7 45.4 45.4","1.3 -1.7 45.4 45.4","-0.7 -1.7 49.4 49.4"],
  flaechen(s) {
    const R = raum(24, 21);
    return [
      ...boden(s, 24, 42, 18, 5),
      ...R.quader(-11, -11, -11, 22, 22, 22, "", 1),
      ["wo", R.links(11.1, [[-8, -8], [8, -8], [8, 8], [-8, 8]]), 1],
      ["zb", R.zug("links", 11.2, [[-4.6, 0.4], [-1, -3.8], [5, 4.6]]), 2],
      ...(s === 0 ? [] : zeilen({ zug: (_, x, ps) => R.zug("rechts", x, ps) }, 11.1, -6, 12, [[4.6, 1], [0, 0.7], [-4.6, 0.9]], 1, "dh")),
      ...(s === 2 ? [["g", R.oben(11, [[-9.5, -9.5], [4, -9.5], [-9.5, 4]]), 1]] : []),
    ];
  },
};
export const administration = {
  name: "administration",
  rahmen: ["2.4 -0.7 42.4 42.4","2.4 -0.7 42.4 42.4","1.3 -0.7 47.4 47.4"],
  flaechen(s) {
    const R = raum(24, 23.5);
    const regler = (x, z) => [["dh", R.zug("links", 3.1, [[x, -5], [x, 11.6]]), 1], ["wo", R.links(3.2, [[x - 2.6, z - 1.8], [x + 2.6, z - 1.8], [x + 2.6, z + 1.8], [x - 2.6, z + 1.8]]), 2]];
    return [
      ...boden(s, 25, 41, 18, 5),
      ...tafel(R, -13, -2, -9.5, 26, 5, 25.5, "", 1),
      ...(s === 0 ? [[-6, 7], [6, -1]] : [[-7.6, 7], [0, -1], [7.6, 4]]).flatMap(([x, z]) => regler(x, z)),
    ];
  },
};
export const partner = {
  name: "partner",
  rahmen: ["3.3 4.3 40.4 40.4","3.3 4.3 40.4 40.4","2.8 4.3 42.4 42.4"],
  flaechen(s) {
    const R = raum(24, 23.5);
    return [
      ...boden(s, 24, 41, 19, 5),
      ["zg", R.zug("links", 0, [[-5.4, 7], [-5.4, 13], [5.4, 13], [5.4, 7]]), 1],
      ...R.quader(-15, -5, -10, 30, 11, 18.5, "", 1),
      ["r", R.links(6.1, [[-15, -1.4], [15, -1.4], [15, 0.8], [-15, 0.8]]), 1],
      ["po", R.links(6.2, [[-2.8, -3.6], [2.8, -3.6], [2.8, 2.6], [-2.8, 2.6]]), 2],
      ...(s === 2 ? [["g", R.oben(8.5, [[-14, -4], [2, -4], [-14, 4]]), 1]] : []),
    ];
  },
};
export const preisrechner = {
  name: "preisrechner",
  rahmen: ["0.9 -1.9 45.6 45.6","0.9 -1.9 45.6 45.6","0.4 -1.9 49.2 49.2"],
  flaechen(s) {
    const R = raum(24, 23);
    const tasten = s === 0 ? [[-4.6, 0], [4.6, 0], [-4.6, -7.4], [4.6, -7.4]] : [-6, 0, 6].flatMap((x) => [[x, 2.4], [x, -2.8], [x, -8]]);
    const g = s === 0 ? 2.6 : 1.8;
    return [
      ...boden(s, 25, 42, 17, 4.6),
      ...tafel(R, -11, -2.4, -13, 22, 5.4, 30.5, "", 1),
      ["gl", R.links(3.1, [[-8.4, 7], [8.4, 7], [8.4, 14.2], [-8.4, 14.2]]), 1],
      ...tasten.map(([x, z], i) => [i === tasten.length - 1 ? "po" : "wo", R.links(3.1, [[x - g, z - g], [x + g, z - g], [x + g, z + g], [x - g, z + g]]), 2]),
    ];
  },
};
export const klaerung = {
  name: "klaerung",
  rahmen: ["5.1 3.9 39 39","5.1 3.9 39 39","2.9 3.9 43.3 43.3"],
  flaechen(s) {
    const schild = (x, y) => `M${x} ${y}C${x + 5} ${y + 3.6} ${x + 10} ${y + 5} ${x + 15} ${y + 5.2}V${y + 18}C${x + 15} ${y + 27.4} ${x + 8} ${y + 33} ${x} ${y + 36}C${x - 8} ${y + 33} ${x - 15} ${y + 27.4} ${x - 15} ${y + 18}V${y + 5.2}C${x - 10} ${y + 5} ${x - 5} ${y + 3.6} ${x} ${y}Z`;
    return [
      ...boden(s, 25, 43.5, 13, 3),
      ["r", schild(25.8, 6.2), 1], ["l", schild(23.4, 4.6), 1],
      ["o", "M23.4 4.6C18.4 8.2 13.4 9.6 8.4 9.8V22.6C8.4 32 15.4 37.6 23.4 40.6Z", 1],
      ["zw", "M23.4 15V25", 2], ["wo", punkt(23.4, 31, 2.1), 2],
    ];
  },
};

/** Detailstufe aus der Pixelgröße: bis 20 px klein, bis 32 px mittel, darüber groß. */
export const stufeFuer = (px) => (px <= 20 ? 0 : px <= 32 ? 1 : 2);
export const STUFEN_NAME = ["klein", "mittel", "gross"];

/** Benachbarte Flächen desselben Teils als eine Gruppe — Reihenfolge und damit Überdeckung bleiben erhalten. */
export function gruppen(motiv, stufe) {
  const liste = [];
  for (const [rolle, pfad, teil = 0] of motiv.flaechen(stufe)) {
    if (liste.at(-1)?.teil !== teil) liste.push({ teil, flaechen: [] });
    liste.at(-1).flaechen.push([rolle, pfad]);
  }
  return liste;
}

/** Dasselbe Symbol als Markup für statisches HTML (Preisrechner-Seite) — gleiche Klassen wie <RaumSymbol>. */
export function symbolMarkup(motiv, px, { lebt = false } = {}) {
  const stufe = stufeFuer(px);
  const inhalt = gruppen(motiv, stufe)
    .map((g) => `<g class="rs-t rs-t${g.teil}">${g.flaechen.map(([rolle, pfad]) => `<path class="rs-${rolle}" d="${pfad}"/>`).join("")}</g>`)
    .join("");
  return `<svg class="rs rs--${motiv.name}" data-stufe="${STUFEN_NAME[stufe]}"${lebt ? " data-lebt" : ""} width="${px}" height="${px}" viewBox="${motiv.rahmen[stufe]}" aria-hidden="true" focusable="false">${inhalt}</svg>`;
}
