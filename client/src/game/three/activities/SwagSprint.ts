import * as THREE from "three";
import { shuffle, type BuildActivity, type StationActivity } from "./StationActivity";

const ITEMS = [
  { name: "Cream Yeti", kind: "mug", color: "#cabb9a" },
  { name: "Green Yeti", kind: "mug", color: "#639581" },
  { name: "Coral tee", kind: "shirt", color: "#be7081" },
  { name: "Blue tee", kind: "shirt", color: "#7299bd" },
  { name: "Dot stickers", kind: "sticker", color: "#e18266" },
  { name: "Pizza stickers", kind: "sticker", color: "#e4b16c" },
] as const;
const SPOTS = [-0.47, -0.28, -0.09, 0.10, 0.30, 0.49];
const RECIPIENTS = ["Morgan", "Harbor Studio", "Riley"];
const SECONDS = 17;

function model(station: StationActivity, item: (typeof ITEMS)[number]) {
  const object = new THREE.Group();
  station.group.add(object);
  const paint = station.color(item.color);
  const trim = station.color("#393c34", { roughness: 0.42, metalness: 0.28 });
  if (item.kind === "mug") {
    station.cylinder(0.057, 0.046, 0.15, paint, 0, 0.075, 0, object);
    station.cylinder(0.06, 0.06, 0.017, trim, 0, 0.153, 0, object);
    station.torus(0.033, 0.008, paint, 0.049, 0.085, 0, object);
  } else if (item.kind === "shirt") {
    station.box(0.15, 0.03, 0.14, paint, 0, 0.017, 0, object);
    station.box(0.092, 0.016, 0.134, paint, 0.013, 0.036, 0, object);
    station.torus(0.023, 0.006, trim, 0, 0.047, -0.04, object).rotation.x = -Math.PI / 2;
  } else {
    station.box(0.117, 0.015, 0.12, paint, 0, 0.014, 0, object).rotation.y = 0.1;
    station.box(0.10, 0.009, 0.105, paint, 0.009, 0.025, 0.006, object).rotation.y = -0.1;
    station.cylinder(0.025, 0.025, 0.002, trim, 0.009, 0.031, 0.006, object, item.name === "Pizza stickers" ? 3 : 18);
  }
  return object;
}

export const swagSprint: BuildActivity = (station) => {
  const box = station.color("#ad8052");
  const interior = station.color("#7e5b3e");
  const rim = station.color("#cda777");
  const shelf = station.color("#44544b");
  station.box(1.25, 0.06, 0.27, shelf, 0, 0.041, -0.15);
  const parcel = new THREE.Group();
  parcel.position.set(0, 0, 0.144);
  station.group.add(parcel);
  const bottom = station.box(0.49, 0.027, 0.226, interior, 0, 0.020, 0, parcel);
  for (const x of [-0.24, 0.24]) station.box(0.018, 0.105, 0.232, box, x, 0.071, 0, parcel);
  for (const z of [-0.109, 0.109]) station.box(0.485, 0.105, 0.014, box, 0, 0.071, z, parcel);
  station.box(0.48, 0.031, 0.138, rim, 0, 0.137, -0.17, parcel).rotation.x = -0.26;
  const lid = station.box(0.496, 0.024, 0.23, rim, 0, 0.133, 0, parcel);
  lid.visible = false;
  station.label(["PACK HERE"], 0.20, 0.049, 0, 0.068, 0.119, { parent: parcel, background: "#694b32" });

  const models = ITEMS.map((item, index) => {
    const object = model(station, item);
    station.label([item.name], 0.171, 0.043, SPOTS[index], 0.055, -0.005);
    return object;
  });
  const requests = RECIPIENTS.map(() => shuffle([0, 1, 2, 3, 4, 5]).slice(0, 3));
  const orderCards = requests.map((request, index) => {
    const memo = new THREE.Group();
    memo.position.set(0, 0.317, -0.235);
    station.group.add(memo);
    station.box(0.49, 0.19, 0.031, shelf, 0, 0, 0, memo);
    station.label([RECIPIENTS[index], request.map((id) => ITEMS[id].name).join(" · ")], 0.469, 0.168, 0, 0, 0.017, { parent: memo });
    return memo;
  });
  const trayLight = station.color("#91daa7", { emissive: "#4b927a" });
  const led = station.box(0.056, 0.015, 0.009, trayLight, 0.186, 0.07, 0.12, parcel);
  led.visible = false;

  let round = 0, held = -1, score = 0, elapsed = 0, transition = 0;
  let finished = false, feedback = "";
  const packed: number[] = [];
  const destinations = models.map(() => new THREE.Vector3());

  function locate() {
    for (const [index, item] of models.entries()) {
      const slot = packed.indexOf(index);
      if (slot >= 0) destinations[index].set((slot - 1) * 0.142, 0.046, 0.142);
      else if (index === held) destinations[index].set(0.30, 0.235, 0.30);
      else destinations[index].set(SPOTS[index], 0.079, -0.16);
      item.visible = !lid.visible || slot < 0;
    }
    led.visible = held !== -1;
  }

  function readout() {
    station.publish({ progress: `Gift ${Math.min(round + 1, 3)} / 3 · ${Math.max(0, SECONDS - Math.floor(elapsed))}s`,
      score: String(score), action: held !== -1 ? "Pack item" : "Seal box", busy: transition > 0,
      hint: held !== -1 ? "Tap the box or press Pack item." : "Read the gift list on the bench. Pick up the matching swag.",
      feedback });
  }

  function take(id: number) {
    if (finished || transition > 0) return;
    const alreadyPacked = packed.indexOf(id);
    if (alreadyPacked !== -1) packed.splice(alreadyPacked, 1);
    held = held === id ? -1 : id;
    locate();
    readout();
  }

  function pack() {
    if (held === -1 || transition > 0 || finished) return;
    if (packed.length >= 3) { feedback = "Box is full"; readout(); return; }
    packed.push(held);
    held = -1;
    locate();
    readout();
  }

  function seal() {
    if (transition > 0 || finished) return;
    const correct = packed.filter((id) => requests[round].includes(id)).length;
    score += correct;
    feedback = `${correct} of 3 correct`;
    transition = 0.88;
    held = -1;
    lid.visible = true;
    locate();
    readout();
  }

  station.choose(bottom, pack);
  models.forEach((object, index) => station.choose(object, () => take(index)));
  orderCards.forEach((card, index) => { card.visible = index === round; });
  locate();
  models.forEach((object, index) => object.position.copy(destinations[index]));
  readout();
  return {
    primary() { if (held !== -1) pack(); else seal(); },
    update(dt) {
      if (finished) return;
      if (transition > 0) {
        transition = Math.max(0, transition - dt);
        if (transition === 0) {
          round++;
          if (round === requests.length) {
            finished = true;
            station.finish(`${score} / 9`, "Gifts packed");
            return;
          }
          packed.length = 0;
          elapsed = 0;
          lid.visible = false;
          orderCards.forEach((card, index) => { card.visible = index === round; });
          locate();
        }
      } else {
        elapsed += dt;
        if (elapsed >= SECONDS) seal();
      }
      for (const [i, object] of models.entries()) object.position.lerp(destinations[i], 1 - Math.exp(-dt * 16));
      readout();
    },
  };
};
