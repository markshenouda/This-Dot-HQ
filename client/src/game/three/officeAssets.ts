import * as THREE from "three";
import type { BoardNote } from "@shared/protocol";

/**
 * Loads the generated material swatches and builds the small procedural
 * textures the office needs (signage, clocks, rugs, screens). Everything else
 * is low-poly geometry.
 */

function canvasTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas unavailable");
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

async function loadTexture(
  loader: THREE.TextureLoader,
  url: string,
  repeatX = 1,
  repeatY = 1,
): Promise<THREE.Texture> {
  const texture = await loader.loadAsync(url);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 8;
  return texture;
}

function makeClockTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#f2eadb";
    ctx.beginPath();
    ctx.arc(128, 128, 118, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#4a4034";
    ctx.lineWidth = 9;
    ctx.stroke();
    ctx.strokeStyle = "#40372c";
    for (let i = 0; i < 12; i += 1) {
      const angle = (i / 12) * Math.PI * 2;
      const inner = i % 3 === 0 ? 82 : 94;
      ctx.lineWidth = i % 3 === 0 ? 6 : 3;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(angle) * inner, 128 + Math.sin(angle) * inner);
      ctx.lineTo(128 + Math.cos(angle) * 104, 128 + Math.sin(angle) * 104);
      ctx.stroke();
    }
    ctx.strokeStyle = "#2f2921";
    ctx.lineCap = "round";
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(-0.6) * 52, 128 + Math.sin(-0.6) * 52);
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.lineTo(128 + Math.cos(2.3) * 76, 128 + Math.sin(2.3) * 76);
    ctx.stroke();
    ctx.fillStyle = "#a44336";
    ctx.beginPath();
    ctx.arc(128, 128, 9, 0, Math.PI * 2);
    ctx.fill();
  });
}

function drawBlankWhiteboard(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = "#f2f0e9";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#c8c4b8";
  ctx.lineWidth = 12;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.strokeStyle = "#3f6e8c";
  ctx.lineWidth = 7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(100, 140);
  ctx.lineTo(280, 90);
  ctx.lineTo(420, 155);
  ctx.stroke();
  ctx.strokeStyle = "#a44336";
  ctx.beginPath();
  ctx.moveTo(100, 190);
  ctx.lineTo(340, 190);
  ctx.lineTo(340, 300);
  ctx.lineTo(160, 300);
  ctx.closePath();
  ctx.stroke();
  ctx.strokeStyle = "#4f6e4a";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(590, 120);
  ctx.lineTo(860, 120);
  ctx.moveTo(590, 180);
  ctx.lineTo(800, 180);
  ctx.moveTo(590, 240);
  ctx.lineTo(900, 240);
  ctx.stroke();
  ctx.fillStyle = "#3f6e8c";
  ctx.font = "700 52px Arial, sans-serif";
  ctx.fillText("BUILD HEALTH", 560, 90);
  ctx.fillStyle = "#a44336";
  ctx.font = "700 40px Arial, sans-serif";
  ctx.fillText("SHIP IT!", 170, 380);
  ctx.strokeStyle = "#b08a3e";
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(560, 320);
  ctx.lineTo(700, 280);
  ctx.lineTo(840, 340);
  ctx.lineTo(930, 300);
  ctx.stroke();
}

function makeWhiteboardTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 512, drawBlankWhiteboard);
}

export function drawBoardNotes(texture: THREE.Texture, notes: BoardNote[]): void {
  const canvas = texture.image as HTMLCanvasElement;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  if (!notes.length) {
    drawBlankWhiteboard(ctx, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = "#f2f0e9";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#303d3a";
    ctx.font = "bold 44px Arial, sans-serif";
    ctx.fillText("OFFICE NOTES", 36, 63);
    notes.forEach((note, i) => {
      const x = 36 + (i % 2) * 483;
      const y = 95 + Math.floor(i / 2) * 126;
      ctx.fillStyle = ["#e4d7a4", "#c9dfd5", "#e3c7b0"][i % 3];
      ctx.fillRect(x, y, 445, 106);
      ctx.fillStyle = "#334540";
      ctx.font = "bold 23px Arial, sans-serif";
      ctx.fillText(note.author, x + 14, y + 29, 417);
      ctx.font = "26px Arial, sans-serif";
      const words = note.text.split(" ");
      let line = "";
      let row = 0;
      for (const word of words) {
        const next = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(next).width > 410 && row === 0) {
          ctx.fillText(line, x + 14, y + 59, 417);
          line = word;
          row += 1;
        } else {
          line = next;
        }
      }
      ctx.fillText(line, x + 14, y + 59 + row * 29, 417);
    });
  }
  texture.needsUpdate = true;
}

export function makeRugTexture(variant: string): THREE.CanvasTexture {
  const palette: Record<string, [string, string, string]> = {
    reception: ["#3f6663", "#d1b270", "#2c4644"],
    office: ["#6b483e", "#c39c68", "#4b342d"],
    conference: ["#4d6470", "#b6a276", "#354852"],
    mat: ["#3b423a", "#807b65", "#2b3029"],
  };
  const [base, accent, edge] = palette[variant] ?? palette.reception;
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 10;
    ctx.strokeRect(16, 16, w - 32, h - 32);
    ctx.strokeStyle = edge;
    ctx.lineWidth = 4;
    ctx.strokeRect(34, 34, w - 68, h - 68);
    ctx.globalAlpha = 0.28;
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2;
    for (let x = 70; x < w - 40; x += 56) {
      ctx.beginPath();
      ctx.moveTo(x, 60);
      ctx.lineTo(x + 38, h - 60);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

function makePosterTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 384, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#6c8aa0");
    sky.addColorStop(0.55, "#d9b47e");
    sky.addColorStop(1, "#8a6c52");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#3e5548";
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 250);
    ctx.lineTo(110, 160);
    ctx.lineTo(210, 250);
    ctx.lineTo(320, 130);
    ctx.lineTo(w, 280);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#26332b";
    ctx.beginPath();
    ctx.moveTo(0, h);
    ctx.lineTo(0, 300);
    ctx.lineTo(150, 230);
    ctx.lineTo(300, 320);
    ctx.lineTo(w, 250);
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f7f0df";
    ctx.font = "700 42px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("HANG IN THERE", w / 2, h - 38);
    ctx.font = "600 18px Arial, sans-serif";
    ctx.fillStyle = "rgba(247,240,223,0.7)";
    ctx.fillText("OR DON'T. SEE IF I CARE.", w / 2, h - 12);
  });
}

export function makeLinoFloor(): THREE.MeshStandardMaterial {
  const texture = canvasTexture(512, 512, (ctx, w, h) => {
    const size = 64;
    for (let y = 0; y < h; y += size) {
      for (let x = 0; x < w; x += size) {
        const light = ((x / size + y / size) | 0) % 2 === 0;
        ctx.fillStyle = light ? "#d9d5c1" : "#b8c0ae";
        ctx.fillRect(x, y, size, size);
      }
    }
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = "#49463d";
    for (let i = 0; i < 2500; i += 1) {
      ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
    }
    ctx.globalAlpha = 1;
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 4);
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.55 });
}

export function makeBasementFloor(): THREE.MeshStandardMaterial {
  const texture = canvasTexture(512, 512, (ctx, w, h) => {
    ctx.fillStyle = "#232d35";
    ctx.fillRect(0, 0, w, h);
    for (let row = 0; row < 2; row++) for (let col = 0; col < 2; col++) {
      const x = col * 256, y = row * 256;
      ctx.fillStyle = row === col ? "#495660" : "#4e5b65";
      ctx.beginPath();
      ctx.roundRect(x + 2, y + 2, 252, 252, 6);
      ctx.fill();
      ctx.strokeStyle = "#73808a";
      ctx.lineWidth = 1.5;
      ctx.stroke();
      for (const sx of [10, 246]) for (const sy of [10, 246]) {
        ctx.fillStyle = "#293742";
        ctx.beginPath();
        ctx.arc(x + sx, y + sy, 2.5, 0, 2 * Math.PI);
        ctx.fill();
      }
    }
    let seed = 47;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (const color of ["#bdcee01c", "#0d161f24"]) {
      ctx.fillStyle = color;
      for (let i = 0; i < 8200; i++) ctx.fillRect(random() * w, random() * h, 2, 2);
    }
  });
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(10, 8);
  texture.anisotropy = 4;
  return new THREE.MeshStandardMaterial({ map: texture, roughness: 0.74, metalness: 0.12 });
}

function makeScreenTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 192, (ctx, w, h) => {
    ctx.fillStyle = "#102725";
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#2b5a50";
    ctx.fillRect(0, 0, w, 30);
    ctx.fillStyle = "#1e4a45";
    for (let y = 48; y < h - 20; y += 22) {
      ctx.fillRect(16, y, w - 32, 10);
    }
    ctx.fillStyle = "#c9a55d";
    ctx.fillRect(16, 42, 70, 4);
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.globalAlpha = 1;
  });
}

function makeDesktopTexture(showPrompt = false): THREE.CanvasTexture {
  return canvasTexture(512, 340, (ctx, w, h) => {
    const background = ctx.createLinearGradient(0, 0, w, h);
    background.addColorStop(0, "#172c43");
    background.addColorStop(0.57, "#205562");
    background.addColorStop(1, "#4e9787");
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = "#101f3533";
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    ctx.font = "15px sans-serif";
    for (const [i, [name, color, glyph]] of [
      ["Inbox", "#aed1c3", "✉"], ["Projects", "#e4c38d", "▤"], ["Notepad", "#ccd5eb", "≡"],
    ].entries()) {
      const y = 20 + i * 77;
      ctx.fillStyle = color;
      ctx.fillRect(31, y, 33, 31);
      ctx.fillStyle = "#1b2d3a";
      ctx.textAlign = "center";
      ctx.fillText(glyph, 47, y + 21);
      ctx.fillStyle = "#fffbe9";
      ctx.fillText(name, 47, y + 49);
    }
    ctx.fillStyle = "#bec8d0";
    ctx.fillRect(0, h - 35, w, 35);
    ctx.fillStyle = "#f0f2e9";
    ctx.fillRect(6, h - 29, 110, 23);
    ctx.fillStyle = "#1b2d3a";
    ctx.font = "bold 16px sans-serif";
    ctx.fillText("This Dot OS", 61, h - 12);

    if (showPrompt) {
      ctx.fillStyle = "#142838";
      ctx.fillRect(98, 100, 389, 112);
      ctx.fillStyle = "#e1ebe6";
      ctx.fillRect(104, 106, 377, 100);
      ctx.fillStyle = "#1b2d3a";
      ctx.font = "bold 35px sans-serif";
      ctx.fillText("Open This Dot OS", 293, 149);
      ctx.font = "22px sans-serif";
      ctx.fillText("Select the screen or press E", 293, 181);
    }
  });
}

// Only the glass on the office CRTs uses these frames. Prepaint the
// displaced rows once so a power fault never needs a canvas upload per tick.
function makeSignalFault(desktop: THREE.CanvasTexture, frame: number) {
  const map = canvasTexture(256, 170, (ctx, w, h) => {
    ctx.drawImage(desktop.image, 0, 0, w, h);
    ctx.fillStyle = "#0409188c";
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 13; i++) {
      const y = (frame * 41 + i * 73) % (h - 15);
      const offset = ((i + frame) % 5 - 2) * 26;
      const height = 2 + (i * 7 + frame) % 13;
      ctx.drawImage(desktop.image, 0, y * 2, w * 2, height * 2, offset, y, w, height);
      ctx.fillStyle = ["#67e6dc", "#ed737a", "#a9bed1"][(frame + i) % 3];
      ctx.fillRect(Math.max(0, offset), y, w - Math.abs(offset), i % 4 === 0 ? 5 : 1);
    }
  });
  return new THREE.MeshBasicMaterial({ map, toneMapped: false, name: "CRT signal loss" });
}

function makeFabricTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = "#dfdcce";
    ctx.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 4) {
      ctx.fillStyle = y % 8 === 0 ? "#bebbad" : "#cccabd";
      ctx.fillRect(0, y, w, 1);
      for (let x = (y % 8) / 2; x < w; x += 4) {
        ctx.fillStyle = "#ece9dc";
        ctx.fillRect(x, y + 1, 1, 2);
      }
    }
  });
}

function makeCoffeeSignTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = "#2a2118";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "#d8b46a";
    ctx.lineWidth = 5;
    ctx.strokeRect(7, 7, w - 14, h - 14);
    ctx.fillStyle = "#f1e7d2";
    ctx.textAlign = "center";
    ctx.font = "700 34px Georgia, serif";
    ctx.fillText("COFFEE", w / 2, 58);
    ctx.font = "600 18px Arial, sans-serif";
    ctx.fillStyle = "#d8b46a";
    ctx.fillText("CORNER", w / 2, 88);
  });
}

export interface OfficeMaterials {
  carpetFloor: THREE.MeshStandardMaterial;
  operationsFloor: THREE.MeshStandardMaterial;
  basementWall: THREE.MeshStandardMaterial;
  woodFloor: THREE.MeshStandardMaterial;
  wall: THREE.MeshStandardMaterial;
  wallWarm: THREE.MeshStandardMaterial;
  wallSage: THREE.MeshStandardMaterial;
  cork: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  glass: THREE.MeshPhysicalMaterial;
  frame: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  woodLight: THREE.MeshStandardMaterial;
  woodDark: THREE.MeshStandardMaterial;
  receptionTop: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  darkMetal: THREE.MeshStandardMaterial;
  black: THREE.MeshStandardMaterial;
  stage: THREE.MeshBasicMaterial;
  ceiling: THREE.MeshBasicMaterial;
  paper: THREE.MeshStandardMaterial;
  fabricGray: THREE.MeshStandardMaterial;
  fabricTeal: THREE.MeshStandardMaterial;
  fabricGreen: THREE.MeshStandardMaterial;
  leather: THREE.MeshStandardMaterial;
  pitMat: THREE.MeshStandardMaterial;
  plant: THREE.MeshStandardMaterial;
  plantDark: THREE.MeshStandardMaterial;
  pot: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  screen: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  red: THREE.MeshStandardMaterial;
  brandRed: THREE.MeshBasicMaterial;
  brandBracket: THREE.MeshBasicMaterial;
  blue: THREE.MeshStandardMaterial;
  orange: THREE.MeshStandardMaterial;
  serverLed: THREE.MeshBasicMaterial;
  amberLed: THREE.MeshBasicMaterial;
  utilityLight: THREE.MeshBasicMaterial;
  mug: THREE.MeshStandardMaterial;
  water: THREE.MeshPhysicalMaterial;
  sky: THREE.MeshBasicMaterial;
  poster: THREE.MeshBasicMaterial;
  whiteboard: THREE.MeshBasicMaterial;
  clock: THREE.MeshBasicMaterial;
  coffeeSign: THREE.MeshBasicMaterial;
  screenTexture: THREE.MeshBasicMaterial;
  desktop: THREE.MeshBasicMaterial;
  desktopPrompt: THREE.MeshBasicMaterial;
  desktopFaults: THREE.MeshBasicMaterial[];
  allTextures: THREE.Texture[];
  allMaterials: THREE.Material[];
}

export async function loadOfficeMaterials(onTextureLoaded?: () => void): Promise<OfficeMaterials> {
  const loader = new THREE.TextureLoader();
  const textures = await Promise.allSettled([
    loadTexture(loader, "/assets/textures/carpet.webp", 10, 8),
    loadTexture(loader, "/assets/textures/wood.webp", 1, 1),
    loadTexture(loader, "/assets/textures/wall.webp", 2.5, 1.4),
    loadTexture(loader, "/assets/textures/sky.webp", 1, 1),
  ].map((texture) => texture.then((loaded) => {
    onTextureLoaded?.();
    return loaded;
  })));
  const failed = textures.find((texture) => texture.status === "rejected");
  if (failed) {
    for (const texture of textures) {
      if (texture.status === "fulfilled") texture.value.dispose();
    }
    throw failed.reason;
  }
  const [carpet, wood, wall, sky] = textures.map((texture) => (texture as PromiseFulfilledResult<THREE.Texture>).value);

  const clockTexture = makeClockTexture();
  const whiteboardTexture = makeWhiteboardTexture();
  const posterTexture = makePosterTexture();
  const screenTexture = makeScreenTexture();
  const desktop = makeDesktopTexture();
  const desktopPrompt = makeDesktopTexture(true);
  const desktopFaults = [0, 1, 2].map(frame => makeSignalFault(desktop, frame));
  const fabric = makeFabricTexture();
  fabric.wrapS = fabric.wrapT = THREE.RepeatWrapping;
  fabric.repeat.set(3, 2);
  const coffeeSignTexture = makeCoffeeSignTexture();
  const standard = (
    options: THREE.MeshStandardMaterialParameters,
  ): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial(options);

  const materials: OfficeMaterials = {
    carpetFloor: standard({ map: carpet, color: 0xb6beb8, roughness: 0.96 }),
    operationsFloor: standard({ map: carpet, color: 0xa3b4c5, roughness: 0.96 }),
    basementWall: standard({ color: 0xede0ca, roughness: 0.86 }),
    woodFloor: standard({ map: wood, color: 0xc7a06b, roughness: 0.62 }),
    wall: standard({ map: wall, color: 0xe7ddc8, roughness: 0.95 }),
    wallWarm: standard({ map: wall, color: 0xf0e6d3, roughness: 0.94 }),
    wallSage: standard({ map: wall, color: 0x8d9c85, roughness: 0.94 }),
    cork: standard({ map: fabric, color: 0xbc9463, roughness: 1 }),
    trim: standard({ color: 0x4d463c, roughness: 0.78 }),
    glass: new THREE.MeshPhysicalMaterial({
      color: 0xa9d1d1,
      transparent: true,
      opacity: 0.11,
      roughness: 0.08,
      metalness: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
    frame: standard({ color: 0x303531, roughness: 0.45, metalness: 0.5 }),
    wood: standard({ map: wood, color: 0xcbb49a, roughness: 0.74 }),
    woodLight: standard({ map: wood, color: 0xf0d9ae, roughness: 0.75 }),
    woodDark: standard({ map: wood, color: 0x7d6953, roughness: 0.73 }),
    receptionTop: standard({ color: 0x485950, roughness: 0.53 }),
    metal: standard({ color: 0x9aa0a1, roughness: 0.35, metalness: 0.7 }),
    darkMetal: standard({ color: 0x3b4342, roughness: 0.45, metalness: 0.55 }),
    black: standard({ color: 0x181b19, roughness: 0.55 }),
    stage: new THREE.MeshBasicMaterial({ color: 0x0b0c09 }),
    ceiling: new THREE.MeshBasicMaterial({ map: wall, color: 0xd9d0bf }),
    paper: standard({ color: 0xf1e8d6, roughness: 0.9 }),
    fabricGray: standard({ map: fabric, color: 0x858279, roughness: 0.95 }),
    fabricTeal: standard({ map: fabric, color: 0x507b76, roughness: 0.92 }),
    fabricGreen: standard({ map: fabric, color: 0x788c73, roughness: 0.93 }),
    leather: standard({ color: 0x6b4a3b, roughness: 0.78 }),
    pitMat: standard({ color: 0x2b3d41, roughness: 0.94, metalness: 0.02 }),
    plant: standard({ color: 0x628852, roughness: 0.74, side: THREE.DoubleSide }),
    plantDark: standard({ color: 0x3a6348, roughness: 0.83, side: THREE.DoubleSide }),
    pot: standard({ color: 0x7a4d39, roughness: 0.9 }),
    terracotta: standard({ color: 0x9b5e42, roughness: 0.9 }),
    screen: standard({
      color: 0x132824,
      emissive: 0x1f4b45,
      emissiveIntensity: 0.7,
      roughness: 0.4,
    }),
    gold: standard({ color: 0xd6b264, roughness: 0.32, metalness: 0.7 }),
    white: standard({ color: 0xf2eee3, roughness: 0.75 }),
    red: standard({ color: 0x9e4336, roughness: 0.8 }),
    brandRed: new THREE.MeshBasicMaterial({ color: 0xf46562, toneMapped: false }),
    brandBracket: new THREE.MeshBasicMaterial({ color: 0xa2b4cf, toneMapped: false }),
    blue: standard({ color: 0x365b7e, roughness: 0.8 }),
    orange: standard({ color: 0xc47a3b, roughness: 0.85 }),
    serverLed: new THREE.MeshBasicMaterial({ color: 0x6fe9d8, toneMapped: false }),
    amberLed: new THREE.MeshBasicMaterial({ color: 0xf4bf65, toneMapped: false }),
    utilityLight: new THREE.MeshBasicMaterial({ color: 0xd1eaff, toneMapped: false }),
    mug: standard({ color: 0xf0e8d8, roughness: 0.45 }),
    water: new THREE.MeshPhysicalMaterial({
      color: 0x8fc6d5,
      transparent: true,
      opacity: 0.55,
      roughness: 0.08,
      transmission: 0.2,
    }),
    sky: new THREE.MeshBasicMaterial({ map: sky, color: 0xbfb3a1, toneMapped: true }),
    poster: new THREE.MeshBasicMaterial({ map: posterTexture, toneMapped: false }),
    whiteboard: new THREE.MeshBasicMaterial({ map: whiteboardTexture, toneMapped: false }),
    clock: new THREE.MeshBasicMaterial({ map: clockTexture, transparent: true, toneMapped: false }),
    coffeeSign: new THREE.MeshBasicMaterial({ map: coffeeSignTexture, toneMapped: false }),
    screenTexture: new THREE.MeshBasicMaterial({ map: screenTexture, toneMapped: false }),
    desktop: new THREE.MeshBasicMaterial({ map: desktop, toneMapped: false }),
    desktopFaults,
    desktopPrompt: new THREE.MeshBasicMaterial({ map: desktopPrompt, toneMapped: false }),
    allTextures: [
      carpet,
      wood,
      wall,
      sky,
      clockTexture,
      whiteboardTexture,
      posterTexture,
      screenTexture,
      desktop,
      desktopPrompt,
      ...desktopFaults.map(material => material.map!),
      fabric,
      coffeeSignTexture,
    ],
    allMaterials: [],
  };

  materials.allMaterials = Object.values(materials).filter(
    (value): value is THREE.Material => value instanceof THREE.Material,
  );

  materials.allMaterials.push(...desktopFaults);
  return materials;
}
