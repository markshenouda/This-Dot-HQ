import * as THREE from "three";
import { SWAG_CATALOG, SWAG_SPRINT } from "@shared/swagSprint";
import type { StationActivity } from "./StationActivity";
import { group, workshopGeometry } from "./swagGeometry";

type Item = (typeof SWAG_CATALOG)[number];
const ink = "#203633", ivory = "#fff4d8", gold = "#f3b050", coral = "#e06649", green = "#23564c";
const trim = "#77452f", maple = "#d6985c";

function tint(color: string, factor: number) {
  return "#" + new THREE.Color(color).multiplyScalar(factor).getHexString();
}

function fill(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, w: number, h: number, r = 0) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function circle(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, radius: number) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function text(ctx: CanvasRenderingContext2D, label: string, x: number, y: number, size: number, color: string, maxWidth: number) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${size}px Arial, sans-serif`;
  ctx.fillStyle = color;
  ctx.fillText(label, x, y, maxWidth);
}

function star(ctx: CanvasRenderingContext2D, color: string, x: number, y: number, radius: number) {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4, r = i % 2 ? 0.38 * radius : radius;
    ctx.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

function dot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, detail: string) {
  circle(ctx, color, x, y, r);
  for (const sign of [-1, 1]) fill(ctx, detail, x + r * sign * 0.37 - r * 0.09, y - r * 0.29, r * 0.18, r * 0.39, r * 0.1);
  ctx.beginPath();
  ctx.arc(x, y + 0.105 * r, 0.245 * r, 0.14, Math.PI - 0.14);
  ctx.lineWidth = 0.11 * r;
  ctx.strokeStyle = detail;
  ctx.lineCap = "round";
  ctx.stroke();
}

/** Workshop dimensions are in millimetres, including the small details on the merchandise. */
export function buildSwagWorkshop(station: StationActivity) {
  const workshop = group(station.group);
  workshop.scale.setScalar(0.001);
  const { piece, assemble, box, extrude, slab, face, cylinder, disk, ring, cord, decal } = workshopGeometry(station);

  function brand(p: THREE.Group, x: number, y: number, z: number, w: number, color: string, detail: string, flat = false) {
    return decal(p, x, y, z, w, w, (ctx) => {
      dot(ctx, 0.47 * w, 0.535 * w, 0.326 * w, color, detail);
      star(ctx, color, w * 0.81, w * 0.206, w * 0.145);
      star(ctx, color, w * 0.132, w * 0.347, w * 0.075);
    }, flat);
  }

  function tumbler(parent: THREE.Group, color: string, cream: boolean) {
    const metal = "#d8dfdc", dark = "#223133";
    const body = group(parent, -8, 0, 0);
    const h = 112;
    cylinder(body, dark, 0, 3, 0, 34, 32, 5);
    cylinder(body, metal, 0, 7, 0, 35, 33, 6);
    cylinder(body, color, 0, 21, 0, 36, 35, 23);
    cylinder(body, color, 0, 37, 0, 42, 36, 11);
    cylinder(body, color, 0, (h + 42) / 2, 0, 44, 42, h - 42);
    cylinder(body, metal, 0, h + 2, 0, 44, 44, 5);
    cylinder(body, dark, 0, h + 7, 0, 46, 45, 6);
    cylinder(body, "#728283", 0, h + 11, 0, 42, 43, 4);
    cylinder(body, dark, 0, h + 13.3, 0, 37, 37, 2);
    cylinder(body, "#586868", 0, h + 14.7, 0, 31, 32, 1.5);
    ring(body, metal, 0, h + 14, 0, 40, 1.5);
    slab(body, "#15242b", 0, h + 16, 18, 28, 2, 12, 5, 0.4);
    slab(body, dark, 0, h + 18, -6, 23, 6, 33, 4, 1.1);
    for (let i = -1; i < 2; i++) box(body, "#879393", 0, h + 21.2, -7 + 5 * i, 15, 1, 1);
    const profile = [
      [37, 99], [58, 99], [69, 94], [73, 86], [73, 40],
      [67, 30], [57, 27], [34, 27], [34, 37], [55, 37],
      [61, 42], [61, 83], [57, 87], [37, 87],
    ];
    extrude(body, color, profile, 11, 0, 0, 0, 1.6, false);
    const badge = cream ? green : ivory;
    brand(body, 0, 77, 44.3, 38, badge, cream ? ivory : green).rotation.x = -0.025;
    decal(body, 0, 55, 43.2, 36, 8, (ctx) => text(ctx, "THIS DOT", 18, 4.2, 6.7, badge, 34));
    body.rotation.y = 0.075;
  }

  function clothing(parent: THREE.Group, color: string, hoodie: boolean) {
    const fold = group(parent, 0, 0, 60);
    fold.rotation.x = 0.155;
    const body = group(fold, 0, 0, -60);
    const deep = hoodie ? "#262939" : tint(color, 0.54),
      mid = tint(color, 0.8),
      light = tint(color, 1.23);
    const top = hoodie ? 30 : 22;
    const outline = [
      [-50, 61], [-52, -11], [-68, -6], [-77, -33], [-58, -48],
      [-23, -59], [23, -59], [58, -48], [77, -33], [68, -6],
      [52, -11], [50, 61],
    ];
    slab(body, deep, 0, 6, 6, 99, 12, 109, 8, 3.1);
    slab(body, mid, 0, 11, 4, 104, 10, 115, 7, 2.4);
    extrude(body, color, outline, top - 15, 0, (top + 15) / 2, 0, 2.8);
    for (const side of [-1, 1]) {
      const band = box(body, mid, side * 69.4, top + 2.8, -18.5, 4, 0.8, 29);
      band.rotation.y = 0.34 * side;
      cord(body, light, [[side * 61, top + 2.8, -35], [side * 55, top + 3, -28], [side * 51, top + 2.8, -17]], 0.82);
    }
    slab(body, mid, 0, top + 3.1, 56, 99, 1, 7, 2, 0.2);
    box(body, light, 0, top + 3.58, 52, 98, 0.8, 1.6);
    slab(body, ivory, 35, top + 3.9, 57, 11, 1.4, 8, 1, 0.3);
    box(body, coral, 35, top + 4.7, 57, 5, 0.5, 2);
    if (!hoodie) {
      cylinder(body, deep, 0, top + 3.2, -42, 22, 22, 1.6, 18).scale.z = 0.61;
      ring(body, light, 0, top + 4.2, -42, 22, 3, 0.645);
      cord(body, mid, [[-22, top + 4, -40], [-13, top + 4, -29], [0, top + 4, -27], [13, top + 4, -29], [22, top + 4, -40]], 1.3);
      box(body, ivory, 0, top + 4.5, -51, 12, 0.85, 5);
      brand(body, 0, top + 4, 2, 54, ivory, deep, true);
      decal(body, 0, top + 4.2, 31, 55, 12, (a) => text(a, "THIS DOT", 27.5, 6.6, 10.8, ivory, 52), true);
    } else {
      for (const side of [-1, 1]) {
        const pts = [
          [6, 21], [17, 21], [30, 37], [30, 48], [6, 48],
        ].map(([x, z]) => [side * x, z]);
        extrude(body, mid, pts, 2, 0, top + 4, 0, 0.6);
        cord(body, light, [[side * 17, top + 6, 21], [side * 22, top + 6, 29], [side * 30, top + 6, 35]], 1.2);
        const sleeve = group(body, side * 43, top + 7, 5);
        sleeve.rotation.y = -side * 0.21;
        slab(sleeve, color, 0, 0, -4, 24, 14, 81, 8, 3.6);
        slab(sleeve, deep, 0, 1, 32, 23, 14, 14, 4, 2);
        for (let j = -2; j <= 2; j++) box(sleeve, mid, j * 3, 8, 32, 1, 0.5, 9);
      }
      slab(body, deep, 0, top + 4.1, 11, 7, 2, 93, 1, 0.35);
      for (let z = -15; z <= 52; z += 4) box(body, "#ccd2ce", 0, top + 5.3, z, 3.5, 0.65, 2.6);
      slab(body, "#e7b869", 0, top + 7, -10, 6, 3, 13, 2, 0.7);
      const hood = [
        [0, -17], [-18, -20], [-31, -32], [-33, -50], [-23, -64],
        [0, -70], [23, -64], [33, -50], [31, -32], [18, -20],
      ];
      extrude(body, mid, hood, 11, 0, top + 11, 0, 4);
      extrude(
        body,
        "#202534",
        hood.map(([x, z]) => [x * 0.79, (z + 42) * 0.74 - 42]),
        1.7,
        0,
        top + 20.3,
        0,
        0.5,
      );
      cord(
        body,
        light,
        [
          [-3, top + 19, -20], [-23, top + 20, -29], [-29, top + 21, -46], [-21, top + 23, -60], [0, top + 24, -65],
          [21, top + 23, -60], [29, top + 21, -46], [23, top + 20, -29], [3, top + 19, -20],
        ],
        3.3,
      );
      for (const side of [-1, 1]) {
        const z = side > 0 ? 7 : 15;
        cord(
          body,
          ivory,
          [
            [side * 9, top + 24, -22], [side * 10, top + 19, -14], [side * 12, top + 6, -2], [side * 11, top + 6, z],
          ],
          1.55,
        );
        slab(body, gold, side * 11, top + 6, z, 3.5, 3.6, 6, 1, 0.6);
      }
      brand(body, 22, top + 5, 4, 16, ivory, ink, true);
    }
  }

  function cap(parent: THREE.Group, color: string) {
    const body = group(parent, 0, -3, -14);
    body.rotation.y = -0.45;
    const dark = tint(color, 0.55);
    const brim = [
      [-49, 18], [-50, 54], [-41, 77], [-20, 87], [0, 89],
      [20, 87], [41, 77], [50, 54], [49, 18],
    ];
    const brimObj = group(body, 0, 15, 0);
    brimObj.rotation.x = 0.11;
    extrude(brimObj, dark, brim, 5, 0, 0, 0, 1.5);
    extrude(brimObj, color, brim, 3, 0, 3, 0, 1.3);
    cord(
      brimObj,
      tint(color, 1.5),
      [[-44, 6, 49], [-35, 6, 71], [-19, 6, 79], [0, 6, 82], [19, 6, 79], [35, 6, 71], [44, 6, 49]],
      1.15,
    );
    cylinder(body, dark, 0, 11, 0, 54.7, 54.4, 14, 18).rotation.y = Math.PI / 18;
    const alt = tint(color, 1.075);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 - Math.PI / 6;
      let col = i % 2 === 0 ? color : tint(color, 0.87);
      if (i === 0) col = alt;
      const panel = piece(body, new THREE.SphereGeometry(55, 3, 5, a - Math.PI / 2, Math.PI / 3, 0, Math.PI / 2), col, 0, 17, 0);
      panel.rotation.y = Math.PI;
      panel.scale.y = 1.03;
      const seam = [];
      for (let j = 0; j <= 5; j++) {
        const t = (j * Math.PI) / 10;
        seam.push([55 * Math.sin(t) * Math.sin(a), 17 + 56.65 * Math.cos(t), 55 * Math.sin(t) * Math.cos(a)]);
      }
      cord(body, tint(color, 0.74), seam, 1.25);
    }
    cylinder(body, dark, 0, 75, 0, 6, 7, 4, 10);
    for (const side of [-1, 1]) {
      const eyelet = disk(body, dark, side * 34, 52, 26, 2.9, 2, 8);
      eyelet.rotation.set(1, 0.82 * side, 0, "YXZ");
    }
    const badge = group(body, 0, 41, 49);
    badge.rotation.x = -0.4;
    disk(badge, ivory, 0, 0, 0, 16, 2.6, 12);
    brand(badge, 0, 0, 1.55, 27, green, ivory);
  }

  function stickers(parent: THREE.Group, color: string, pizza: boolean) {
    const stand = group(parent, 0, 2, 54);
    stand.rotation.x = 0.3;
    const body = group(stand, 0, 0, -54);
    body.rotation.y = pizza ? -0.09 : 0.09;
    for (let j = 0; j < 3; j++) {
      const sheet = group(body, 0, j * 4.2 + 2, 0);
      sheet.rotation.y = (j - 2) * 0.1 * (pizza ? 1 : -1);
      slab(sheet, ivory, 0, 0, 0, 102, 4, 110, 7, 0.55);
      slab(sheet, j === 2 ? color : tint(color, 0.7), 0, 1.87, 0, 102, 0.95, 110, 7, 0.18);
    }
    const sticker = group(body, 0, 14, 0);
    if (!pizza) {
      cylinder(sticker, green, 0, 0, 0, 43, 43, 3, 24);
      cylinder(sticker, ivory, 0, 2, 0, 43, 43, 2, 24);
      cylinder(sticker, green, 0, 3.4, 0, 38, 38, 1.5, 24);
      decal(sticker, 0, 4.5, 0, 74, 74, (ctx) => {
        dot(ctx, 34, 36, 22, "#ff8056", ink);
        star(ctx, ivory, 57, 16, 9);
        star(ctx, ivory, 61, 44, 5);
        star(ctx, ivory, 14, 54, 5.5);
      }, true);
    } else {
      const pts = [
        [-46, -26], [-47, -32], [-35, -42], [-14, -48], [6, -49],
        [27, -45], [42, -38], [47, -30], [43, -21], [37, -19],
        [9, 40], [4, 45], [-3, 46], [-10, 39], [-39, -19],
      ];
      extrude(sticker, ivory, pts, 4, 0, 1, 0, 1.5);
      const slice = [
        [-37, -26], [-20, -34], [7, -37], [37, -26], [6, 38],
        [1, 41], [-4, 40],
      ];
      extrude(sticker, "#9b3922", slice, 2, 0, 3.8, 0, 1);
      extrude(sticker, "#ffce42", slice.map(([x, z]) => [x * 0.915, z * 0.925]), 1.6, 0, 5, 0, 0.8);
      const crust = [
        [-40, -25], [-40, -32], [-26, -39], [-6, -43], [19, -41],
        [36, -35], [41, -28], [36, -20], [27, -23], [13, -27],
        [-7, -28], [-25, -24], [-33, -20],
      ];
      extrude(sticker, "#92351e", crust, 1.2, 0, 5, 0, 1);
      extrude(sticker, "#e77f27", crust.map(([x, z]) => [x * 0.95, (z + 30) * 0.73 - 30]), 1.9, 0, 7, 0, 0.6);
      for (const [x, z] of [[-15, -12], [13, -10], [-1, 14]])
        cylinder(sticker, "#db3125", x, 6.8, z, 8.3, 8.3, 1.4, 10);
      for (const [x, z] of [[-27, -30], [23, -32], [-7, -37]])
        cylinder(sticker, "#ffbf5e", x, 8.4, z, 3.1, 3.1, 1, 7);
    }
    for (const [x, z, r] of [[-39, 35, 8], [40, 43, 6]])
      decal(sticker, x, 1, z, 2 * r, 2 * r, (a) => star(a, ivory, r, r, r), true);
  }

  function parcel(bench: THREE.Group, x: number, y: number, z: number, w: number, h: number, d: number, ry: number) {
    const parcelBox = group(bench, x, y, z);
    parcelBox.rotation.y = ry;
    slab(parcelBox, "#af7045", 0, h / 2, 0, w, h, d, 4, 2);
    slab(parcelBox, "#d3945c", 0, h - 11, 0, w + 2, 21, d + 2, 4, 1.5);
    box(parcelBox, "#f1bc77", -w * 0.2, h / 2 + 0.6, 0, 24, h + 2, d + 3);
    decal(parcelBox, w * 0.15, h * 0.48, d / 2 + 1.9, w * 0.44, h * 0.55, (ctx, w, h) => {
      fill(ctx, ivory, 0, 0, w, h, 3.5);
      fill(ctx, green, 6, 5, w * 0.48, 4, 1);
      for (let i = 0; i < 10; i++) fill(ctx, ink, 6 + i * w * 0.064, h * 0.51, i % 3 === 0 ? 3.2 : 1.55, h * 0.28);
    });
  }

  function counter(bench: THREE.Group) {
    // Sit just in front of the office placard and its two posts, including in portrait.
    face(bench, "#2d524c", 0, 370, -352, 2200, 1450, 14, 12);
    decal(bench, 0, 370, -344, 2198, 1448, (ctx, w, h) => {
      const wash = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, 1060);
      wash.addColorStop(0, "#53776b");
      wash.addColorStop(1, "#1d3736");
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, h);
      for (let x = 25; x < w; x += 52)
        for (let y = 22; y < h; y += 52) {
          circle(ctx, "#efcb9f26", x, y + 2, 5.2);
          circle(ctx, "#253d3890", x, y, 5);
        }
    });
    slab(bench, trim, 0, -52, -44, 1390, 99, 780, 26, 6);
    slab(bench, maple, 0, -18, -43, 1394, 36, 780, 24, 4);

    for (let i = 0; i < 7; i++) {
      const z = 300 - 110 * i;
      slab(bench, i % 2 ? "#c48854" : "#ce915e", 0, -4, z, 1390, 12, 109, i === 0 ? 14 : 2, 1);
    }
    box(bench, trim, 0, 43, -305, 1380, 87, 76);
    box(bench, "#b47246", 0, 87, -305, 1392, 14, 78);
    for (const sign of [-1, 1]) {
      box(bench, trim, sign * 691, 37, -58, 29, 74, 709);
      slab(bench, maple, sign * 691, 72, -58, 32, 11, 714, 5, 1.5);
    }
    parcel(bench, -489, 92, -305, 188, 82, 65, -0.08);
    parcel(bench, -489, 175, -305, 148, 73, 60, 0.125);
    parcel(bench, -331, 92, -305, 111, 69, 65, -0.1);
    for (const [x, y, col] of [[-360, 186, coral], [-305, 184, "#edaf48"]] as const) {
      disk(bench, col, x, y, -306, 29, 31, 16);
      disk(bench, ivory, x, y, -290, 19, 2, 16);
      disk(bench, "#6c422a", x, y, -288, 13, 3, 16);
    }
    const pot = group(bench, 630, 87, -302);
    pot.scale.z = 0.68;
    cylinder(pot, "#b4573b", 0, 38, 0, 55, 40, 76, 12);
    cylinder(pot, "#e68753", 0, 75, 0, 60, 60, 22, 12);
    cylinder(pot, "#4d3024", 0, 87, 0, 54, 54, 3, 12);
    for (let k = 0; k < 12; k++) {
      const stem = group(pot, 0, 84, 0);
      stem.rotation.y = k * 2.4;
      stem.rotation.z = -0.25 - (k % 5) * 0.25;
      const leaf = piece(stem, new THREE.OctahedronGeometry(1, 0), ["#80ad5c", "#488854", "#639f51"][k % 3], 0, 53, 0);
      leaf.scale.set(23, 56 + (k % 3) * 13, 16);
    }
    const board = group(bench, 0, 277, -282);
    board.rotation.x = -0.26;

    for (const sign of [-1, 1]) box(bench, trim, sign * 180, 159, -302, 22, 165, 21);
    face(board, trim, 0, 0, 0, 525, 127, 36, 15, 4);
    face(board, maple, 0, 0, 15, 522, 121, 14, 15, 2);
    face(board, green, 0, 0, 23, 501, 101, 8, 10, 2);
    decal(board, 0, 0, 28, 492, 101, (ctx) => {
      text(ctx, "THIS DOT", 293, 33, 43, ivory, 313);
      text(ctx, `DISPATCH   •   ${SWAG_SPRINT.recipients.length} ORDERS`, 293, 73, 21, "#ffd987", 308);
      ctx.lineJoin = "round";
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = ivory;
      ctx.beginPath();
      ctx.moveTo(41, 32);
      ctx.lineTo(77, 15);
      ctx.lineTo(112, 32);
      ctx.lineTo(112, 69);
      ctx.lineTo(77, 86);
      ctx.lineTo(41, 69);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(41, 32);
      ctx.lineTo(77, 50);
      ctx.lineTo(112, 32);
      ctx.moveTo(77, 50);
      ctx.lineTo(77, 86);
      ctx.moveTo(59, 24);
      ctx.lineTo(94, 41);
      ctx.lineTo(94, 54);
      ctx.stroke();
      for (const x of [18, 474]) circle(ctx, gold, x, 50, 4);
    });
    box(bench, trim, 420, 117, -285, 135, 190, 34);
    slab(bench, "#7f4930", 0, 19, -155, 1258, 42, 226, 10, 3);
    slab(bench, "#b16e41", 0, 30, -155, 1259, 8, 228, 8, 1);
    slab(bench, trim, 0, 47, -155, 1264, 24, 232, 9, 3);
  }

  function shipButton(done: THREE.Group) {
    face(done, trim, 0, 0, 0, 225, 87, 45, 18, 3);
    face(done, "#81432c", 0, -2, 20, 211, 73, 24, 12, 3);
    face(done, "#ef9945", 0, 6, 31, 210, 66, 18, 11, 3);
    decal(done, 0, 5, 41, 202, 64, (ctx) => {
      text(ctx, "DONE", 78, 34, 36, "#432b1a", 118);
      const arrow = "#432b1a";
      fill(ctx, arrow, 148, 30, 32, 7, 2);
      ctx.beginPath();
      ctx.moveTo(167, 20);
      ctx.lineTo(181, 33.5);
      ctx.lineTo(167, 47);
      ctx.lineWidth = 6;
      ctx.lineJoin = "round";
      ctx.strokeStyle = arrow;
      ctx.stroke();
    });
  }

  function binFront(bin: THREE.Group) {
    const front = group(bin, 0, 51, 88);
    front.rotation.x = -0.33;
    return front;
  }

  function crate(part: THREE.Group) {
    const side = "#cf915e",
      dark = "#7d492c",
      card = "#e9b67e";
    slab(part, dark, 0, 17, -5, 151, 19, 200, 7, 2);
    face(part, dark, 0, 80, -87, 151, 115, 17, 8);
    face(part, side, 0, 80, -78, 145, 108, 7, 7);
    slab(part, side, 0, 134, -88, 151, 9, 20, 3, 1.5);
    for (const sign of [-1, 1]) {
      const wall = group(part, sign * 69, 0, 0);
      wall.rotation.y = -Math.PI / 2;
      extrude(wall, side, [[-85, 21], [-85, 126], [74, 71], [93, 71], [93, 21]], 9, 0, 0, 0, 2, false);
    }
    slab(part, "#af7446", 0, 36, 0, 126, 34, 147, 4, 1);
    const front = binFront(part);
    face(front, dark, 0, 0, 0, 151, 76, 18, 8, 1.5);
    face(front, card, 0, 3, 7, 147, 68, 14, 7, 2);
    box(front, "#f4c893", 0, 36, 8, 138, 5, 14);
  }

  function matAndPlaces(bench: THREE.Group) {
    const mat = group(bench, 0, 4, 152);
    slab(mat, "#4c3d2e", 0, 6, 0, 1208, 14, 305, 24, 2.5);
    slab(mat, "#2e6258", 0, 14, 0, 1203, 14, 300, 21, 2.6);

    decal(mat, 0, 21.3, 0, 1197, 295, (ctx, w, h) => {
      ctx.strokeStyle = "#d2b779";
      ctx.setLineDash([8, 7]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(10, 10, w - 20, h - 20, 16);
      ctx.stroke();
    }, true);
    const border = decal(mat, placeX(0), 29.4, -10, 169, 170, (ctx, w, h) => {
      ctx.strokeStyle = "#bc9f71";
      ctx.lineWidth = 1.65;
      ctx.beginPath();
      ctx.roundRect(6, 6, w - 12, h - 12, 6);
      ctx.stroke();
    }, true);
    for (let j = 0; j < SWAG_SPRINT.capacity; j++) {
      const x = placeX(j);
      const edge = "#21453c",
        tile = "#f3dfb7";
      slab(mat, edge, x, 22, -9, 180, 7, 184, 12, 1);
      slab(mat, tile, x, 26, -10, 172, 6, 175, 9, 1.5);
      if (j > 0) {
        const copy = border.clone();
        copy.position.x = x;
        mat.add(copy);
      }
    }
    decal(mat, 0, 21.9, 112, 1034, 41, (ctx, w, h) => {
      const col = "#efdcae";
      text(ctx, "CLICK AN ITEM TO RETURN IT", w / 2, 22, 23.5, col, 490);
      for (const sign of [-1, 1]) {
        fill(ctx, col, w / 2 + sign * 360 - 110, h / 2, 220, 2, 1);
        star(ctx, "#e2b768", w / 2 + sign * 227, 21, 9);
      }
    }, true);
  }

  const contactMap = station.texture(128, 128, (ctx) => {
    const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "#000c");
    gradient.addColorStop(0.45, "#0007");
    gradient.addColorStop(0.8, "#0002");
    gradient.addColorStop(1, "#0000");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
  });
  const shade = new THREE.MeshBasicMaterial({ map: contactMap, transparent: true, depthWrite: false, opacity: 0.68 });
  station.own(shade);
  function shadow(parent: THREE.Group) {
    const mesh = station.mesh(new THREE.PlaneGeometry(177, 173), shade, 1, 0.6, 0, parent);
    mesh.rotation.x = -Math.PI / 2;
    mesh.castShadow = false;
    mesh.raycast = () => {};
    return mesh;
  }

  function merchandise(item: Item) {
    const { color } = item;
    return assemble((model) => {
      switch (item.kind) {
        case "mug":
          return tumbler(model, color, item.name === "Cream Yeti");
        case "shirt":
        case "hoodie":
          return clothing(model, color, item.kind === "hoodie");
        case "sticker":
          return stickers(model, color, item.name === "Pizza stickers");
        case "cap":
          return cap(model, color);
      }
    });
  }

  workshop.add(
    assemble((bench) => {
      counter(bench);
      matAndPlaces(bench);
    }),
  );
  const ship = assemble(shipButton);
  ship.name = "Done";
  ship.position.set(420, 262, -261);
  ship.rotation.x = -0.3;
  workshop.add(ship);

  // Keep the merchandise and key numbers above the front lip of each supply bin.
  const models = SWAG_CATALOG.map(merchandise);
  const binShape = assemble(crate);
  const bins = SWAG_CATALOG.map((item, i) => {
    const bin = binShape.clone();
    bin.name = "Supply: " + item.name;
    bin.position.set((i - (SWAG_CATALOG.length - 1) / 2) * 154, 52, -155);
    workshop.add(bin);
    decal(binFront(bin), 0, 3, 17.7, 132, 45, (ctx, w, h) => {
      fill(ctx, "#fff2d4", 0, 0, w, h, 5);
      fill(ctx, green, 4.5, 5, 28, h - 10, 12);
      text(ctx, String(i + 1), 18.5, h / 2 + 1, 21, ivory, 23);
      text(ctx, "binLabel" in item ? item.binLabel : item.name, 80, h / 2 + 0.7, 17, ink, 87);
    });
    const display = group(bin, 0, 53, -1);
    const sample = models[i].clone();
    sample.scale.setScalar(0.94);
    if (item.kind === "shirt" || item.kind === "hoodie") {
      sample.rotation.x = 0.7;
      sample.scale.setScalar(0.765);
      sample.position.set(0, 35, 1);
    } else if (item.kind === "sticker") {
      sample.rotation.x = 0.56;
      sample.position.set(0, 24, -3);
    } else if (item.kind === "cap") {
      sample.rotation.x = 0.28;
      sample.position.set(0, 30, -9);
    }
    shadow(display).scale.set(0.76, 0.85, 1);
    display.add(sample);
    return bin;
  });

  // Only occupied places need a copy. All copies share the supply models' geometry and prints.
  const places = Array.from({ length: SWAG_SPRINT.capacity }, (_, index) => {
    const place = group(workshop, placeX(index), 33.6, 143);
    const contact = shadow(place);
    const contents = group(place);
    place.visible = false;
    return {
      place,
      show(id: number) {
        const item = SWAG_CATALOG[id];
        const copy = models[id].clone();
        const mug = item.kind === "mug";
        copy.scale.setScalar(mug ? 0.875 : 1);
        copy.rotation.y = item.kind === "cap" ? 0 : id % 2 ? -0.055 : 0.055;
        contact.scale.setScalar(mug ? 0.68 : 1);
        contents.position.y = 0;
        contents.add(copy);
        place.name = "On desk: " + item.name;
        place.visible = true;
      },
      clear() {
        place.visible = false;
        contents.clear();
      },
      bounce(progress: number) {
        contents.position.y = Math.sin(progress * Math.PI) * 45;
      },
    };
  });
  return { bins, ship, places };
}

function placeX(index: number) {
  return (index - (SWAG_SPRINT.capacity - 1) / 2) * 192;
}
