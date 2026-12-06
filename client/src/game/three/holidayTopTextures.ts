import * as THREE from "three";
import { isHolidaySweater, type HolidayTop } from "@shared/avatar";

const MOTIFS: Record<HolidayTop, readonly string[]> = {
  snowflakeSweater: [
    "......*......",
    "..*...*...*..",
    "...*..*..*...",
    "....*.*.*....",
    ".*...***...*.",
    "..*..***..*..",
    "*************",
    "..*..***..*..",
    ".*...***...*.",
    "....*.*.*....",
    "...*..*..*...",
    "..*...*...*..",
    "......*......",
  ],
  reindeerSweater: [
    ".*.........*.",
    ".*.*.....*.*.",
    "..**.....**..",
    "...**...**...",
    ".bb.*****.bb.",
    "..bbBBBBBbb..",
    "...BBBBBBB...",
    "...BDBBBDB...",
    "...BBBBBBB...",
    "....BRRRB....",
    "....BRRRB....",
    ".....BBB.....",
    ".............",
  ],
  candyCaneSweater: [
    ".....*****...",
    "....**RR***..",
    "...*RR**RR**.",
    "...***...RR*.",
    "...*R*...***.",
    ".........RR*.",
    "........*RR..",
    ".......***...",
    "......RR*....",
    ".....*RR.....",
    "....***......",
    "...*RR.......",
    "...**........",
  ],
  snowmanSweater: [
    ".....DDD.....",
    ".....DDD.....",
    "....DDDDD....",
    ".....***.....",
    "....*D*D*....",
    "....***OO....",
    ".....***.....",
    "....RRRRR....",
    "...b**D*R.b..",
    "..b.****R.b..",
    "....**D**....",
    "....*****....",
    ".....***.....",
  ],
  gingerbreadSweater: [
    ".....BBB.....",
    "....BBBBB....",
    "....BDBDB....",
    "....B***B....",
    "..BBBRRRBBB..",
    ".B*BBBRBBB*B.",
    ".BBBBBBBBBBB.",
    "...BBB*BBB...",
    "....BBBBB....",
    "....BB*BB....",
    "...BBB.BBB...",
    "..B**B.B**B..",
    "..BBBB.BBBB..",
  ],
  giftSweater: [
    "..****.****..",
    "..*..***..*..",
    "...*******...",
    ".RRRR***RRRR.",
    ".RRRR***RRRR.",
    ".***********.",
    "..RRRR*RRRR..",
    "..RRRR*RRRR..",
    "..RRRR*RRRR..",
    "..RRRR*RRRR..",
    "..RRRR*RRRR..",
    "..RRRR*RRRR..",
    "..RRRR*RRRR..",
  ],
  pumpkinSweater: [
    ".......G.....",
    "......GG.....",
    "...**.G.**...",
    "..*********..",
    ".O*********O.",
    "OO*D*****D*OO",
    "OO*DD***DD*OO",
    "OO*********OO",
    "OO*D**D**D*OO",
    ".O**DDDDD**O.",
    "..O*******O..",
    "...OO***OO...",
    ".............",
  ],
  skeletonShirt: [
    "......*......",
    "..***.*.***..",
    ".**.*****.**.",
    "......*......",
    "..***.*.***..",
    "....*****....",
    "......*......",
    "..***.*.***..",
    "....*****....",
    "......*......",
    "...**.*.**...",
    "....*****....",
    "......*......",
  ],
  ghostHoodie: [
    ".....****....",
    "....******...",
    "...********..",
    "...**D**D**..",
    "..***D**D**..",
    ".****D**D***.",
    "******D******",
    ".*****D*****.",
    "..********...",
    "...*******...",
    "..****.****..",
    ".****...****.",
    "..**.....**..",
  ],
  batSweater: [
    "..........MMM..",
    "..M......MM....",
    ".........MM....",
    "..........MMM..",
    "......M........",
    "**...*...*...**",
    "***..**.**..***",
    "***************",
    ".*****D*D*****.",
    "..***.***.***..",
    "...*..***..*...",
    "......***......",
    ".......*.......",
  ],
  spiderwebTee: [
    "***********....",
    "*....*...*.....",
    "*.*******......",
    "*.*..*.*.......",
    "*.*****........",
    "**.***.........",
    "*.***...O...O..",
    "**.*.....OOO...",
    "***.....OOOOO..",
    "**....OO.OOO.OO",
    "*.......OOOOO..",
    ".......O.OOO.O.",
    ".......O.....O.",
  ],
};

const SPINE = [
  "...*...",
  "..***..",
  "...*...",
  "..***..",
  "...*...",
  "..***..",
  "...*...",
  "..***..",
  "...*...",
  "..***..",
  "...*...",
  ".*****.",
  "..***..",
];

export function holidayTopTexture(style: HolidayTop, yarn: THREE.Color): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  const stitch = 8;
  const size = 20;
  canvas.height = size * stitch;
  canvas.width = canvas.height * 2;
  const ctx = canvas.getContext("2d")!;
  const colors: Record<string, string> = {
    "*": yarn.getStyle(), b: "#925a3a", B: "#ca945e", D: "#301f21", R: "#e14343", O: "#f38a37", G: "#69874a", M: "#f4bc62",
  };

  if (isHolidaySweater(style)) {
    ctx.fillStyle = colors["*"];
    for (const panel of [0, size]) {
      for (const y of [1, 18]) {
        ctx.fillRect((panel + 1) * stitch, y * stitch, (size - 2) * stitch, stitch / 2);
        for (let x = 2; x < size - 1; x += 2) {
          ctx.fillRect((panel + x) * stitch, (y === 1 ? 2.25 : 16.75) * stitch, stitch / 2, stitch / 2);
        }
      }
    }

    for (const x of [1.5, 18.5, 25, 30, 35]) {
      ctx.fillRect((x - 0.75) * stitch, 9.75 * stitch, 1.5 * stitch, stitch / 2);
      ctx.fillRect((x - 0.25) * stitch, 9.25 * stitch, stitch / 2, 1.5 * stitch);
    }
  }

  const paintMotif = (rows: readonly string[], offset: number, scale = 1) => {
    const top = (size - rows.length * scale) / 2;
    for (const [y, row] of rows.entries()) {
      const left = offset + (size - row.length * scale) / 2;
      for (const [x, symbol] of Array.from(row).entries()) {
        if (symbol === ".") continue;
        ctx.fillStyle = colors[symbol];
        ctx.fillRect((left + x * scale) * stitch, (top + y * scale) * stitch, scale * stitch, scale * stitch);
      }
    }
  };
  paintMotif(MOTIFS[style], 0, style === "skeletonShirt" || style === "spiderwebTee" ? 1.25 : 1);
  if (style === "skeletonShirt") paintMotif(SPINE, size, 1.25);
  if (style === "ghostHoodie") paintMotif(MOTIFS[style], size, 0.75);
  if (style === "spiderwebTee") paintMotif(MOTIFS[style], size, 0.8);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  return texture;
}
