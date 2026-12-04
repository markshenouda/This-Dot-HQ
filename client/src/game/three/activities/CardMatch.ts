import * as THREE from "three";
import { shuffle, type BuildActivity } from "./StationActivity";

// Illustration bounds in the supplied photo. Each card face uses the team's own creature art.
const CARDS = [
  { name: "Dotsprout", art: [77, 78, 181, 122], color: "#6c9160" },
  { name: "Dotstalk", art: [300, 80, 175, 123], color: "#568366" },
  { name: "Dotcanopy", art: [545, 62, 184, 126], color: "#4d7256" },
  { name: "Dotember", art: [782, 81, 161, 119], color: "#c97354" },
  { name: "Dotflare", art: [63, 380, 183, 123], color: "#b66150" },
  { name: "Dotwrath", art: [301, 409, 179, 112], color: "#a05b49" },
  { name: "Dotdrop", art: [541, 406, 176, 118], color: "#6195bb" },
  { name: "Dotcurrent", art: [800, 405, 179, 114], color: "#5c99ac" },
  { name: "Dotmare", art: [80, 724, 172, 115], color: "#5a76b0" },
  { name: "Dotling", art: [316, 733, 179, 115], color: "#d7a258" },
  { name: "Dotmeteor", art: [545, 726, 172, 121], color: "#b08b54" },
  { name: "Dotterault", art: [800, 757, 174, 110], color: "#bca163" },
];
const COUNT = 6;
let photo: Promise<HTMLImageElement> | undefined;
export function loadCardArt(): Promise<HTMLImageElement> {
  if (!photo) {
    const image = new Image();
    image.src = `${import.meta.env.BASE_URL}this-dot-card-art.jpg`;
    photo = image.decode().then(() => image).catch((error: unknown) => {
      photo = undefined;
      throw error;
    });
  }
  return photo;
}

export const cardMatch: BuildActivity = (station) => {
  const felt = station.color("#375347", { roughness: 0.92 });
  const trim = station.color("#8b7050");
  const paper = station.color("#d8c8a2");
  const pad = station.box(1.48, 0.026, 0.94, felt, 0, 0.02, -0.033);
  for (const x of [-0.733, 0.733]) station.box(0.010, 0.012, 0.932, trim, x, 0.035, -0.033);
  for (const z of [-0.497, 0.431]) station.box(1.47, 0.012, 0.009, trim, 0, 0.035, z);

  const back = station.texture(256, 306, (ctx) => {
    ctx.fillStyle = "#34292d";
    ctx.fillRect(0, 0, 256, 306);
    ctx.strokeStyle = "#4b3b3a";
    ctx.lineWidth = 9;
    for (let i = -306; i < 256; i += 23) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 306, 306);
      ctx.stroke();
    }
    ctx.strokeStyle = "#e4a286";
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 10, 236, 286);
    for (const start of [0, Math.PI]) {
      ctx.beginPath();
      ctx.arc(128, 153, 49, start - 0.93, start + 0.93);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(128, 153, 20, 0, 2 * Math.PI);
    ctx.fillStyle = "#ec745f";
    ctx.fill();
  });
  const cover = station.color("#ffffff", { map: back, emissive: "#332420" });
  const deck = shuffle(shuffle(CARDS).slice(0, COUNT).flatMap((card) => [card, card]));
  const textures: THREE.CanvasTexture[] = [];
  const cards = deck.map((card, index) => {
    const parcel = new THREE.Group();
    parcel.position.set((index % 4 - 1.5) * 0.331, 0.052, -0.32 + Math.floor(index / 4) * 0.279);
    station.group.add(parcel);
    station.box(0.251, 0.013, 0.237, paper, 0, 0, 0, parcel);
    const top = station.mesh(new THREE.PlaneGeometry(0.244, 0.23), cover, 0, 0.007, 0, parcel);
    top.rotation.x = -Math.PI / 2;
    const preview = station.texture(322, 300, (ctx) => paintFace(ctx, card));
    textures.push(preview);
    const face = station.mesh(new THREE.PlaneGeometry(0.244, 0.23), station.color("#ffffff",
      { map: preview, emissive: "#323029" }), 0, -0.007, 0, parcel);
    face.rotation.set(Math.PI / 2, 0, Math.PI);
    return { parcel, angle: 0 };
  });

  function paintFace(ctx: CanvasRenderingContext2D, card: (typeof CARDS)[number], image?: HTMLImageElement) {
    ctx.fillStyle = card.color;
    ctx.fillRect(0, 0, 322, 300);
    ctx.fillStyle = "#fff2cf";
    ctx.fillRect(7, 7, 308, 286);
    ctx.fillStyle = card.color;
    ctx.fillRect(14, 14, 294, 229);
    if (image) {
      const [x, y, w, h] = card.art;
      ctx.drawImage(image, x + 3, y, w - 6, h - 9, 14, 14, 294, 229);
    } else {
      ctx.fillStyle = "#e67c62";
      ctx.beginPath();
      ctx.arc(161, 127, 42, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.font = "800 31px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#2a2824";
    ctx.fillText(card.name, 161, 269, 290);
  }
  void loadCardArt().then((image) => {
    if (!image || pad.parent !== station.group) return;
    textures.forEach((texture, index) => {
      const ctx = texture.image.getContext("2d");
      if (ctx) { paintFace(ctx, deck[index], image); texture.needsUpdate = true; }
    });
  });

  let first = -1, second = -1, moves = 0, hold = 0;
  let feedback = "";
  const matched = new Set<number>();
  function readout() {
    station.publish({ progress: `${moves} turns`, score: `${matched.size / 2} / ${COUNT}`, feedback,
      hint: "Tap two physical cards to find the matching creatures.", action: "Flip card" });
  }
  function flip(index: number) {
    if (matched.has(index) || index === first || hold > 0) return;
    feedback = deck[index].name;
    if (first === -1) first = index;
    else {
      second = index;
      moves++;
      if (deck[first].name === deck[index].name) {
        matched.add(first);
        matched.add(index);
        feedback = `${deck[index].name} matched`;
        first = second = -1;
      } else hold = 1.02;
    }
    readout();
    if (matched.size === deck.length) station.finish(`${COUNT} pairs · ${moves} turns`, "Deck cleared");
  }
  cards.forEach(({ parcel }, index) => station.choose(parcel, () => flip(index)));
  readout();
  return {
    update(dt) {
      if (hold > 0) {
        hold = Math.max(0, hold - dt);
        if (hold === 0) { first = second = -1; feedback = ""; readout(); }
      }
      for (const [index, card] of cards.entries()) {
        const shown = index === first || index === second || matched.has(index);
        card.angle = THREE.MathUtils.lerp(card.angle, shown ? Math.PI : 0, 1 - Math.exp(-dt * 15));
        card.parcel.rotation.z = card.angle;
        card.parcel.position.y = 0.045 + Math.sin(card.angle) * 0.118;
      }
    },
  };
};
