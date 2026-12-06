import * as THREE from "three";
import { CREATURE_IDS, CREATURES } from "@shared/creatures";
import type { PropDef } from "@shared/world";
import type { OfficeMaterials } from "./officeAssets";

/** A separate palette keeps the club lighting out of the working office. */
export function discoMaterials(source: OfficeMaterials, owned: THREE.Material[]): OfficeMaterials {
  const themed = { ...source };
  const colors = {
    carpetFloor: "#181726", woodFloor: "#181726", wall: "#282238", wallWarm: "#403354",
    wallSage: "#211d31", trim: "#191827", woodDark: "#1c172a",
    fabricTeal: "#684c87", fabricGreen: "#54436d", woodLight: "#66546f",
  } as const;
  for (const [key, color] of Object.entries(colors)) {
    const name = key as keyof typeof colors;
    const material = source[name].clone();
    material.color.set(color);
    material.map = null;
    if (name === "carpetFloor" || name === "woodFloor") { material.roughness = 0.5; material.metalness = 0.22; }
    themed[name] = material;
    owned.push(material);
  }
  return themed;
}

const PALETTE = ["#e84da6", "#45bdda", "#9869db", "#e4a15e", "#59c5b4", "#667ed9"];

/** All furniture footprints come from the shared floor; everything else is overhead or flush. */
export class DiscoScene {
  readonly group = new THREE.Group();
  readonly shadowLight: THREE.DirectionalLight;
  private readonly ball = new THREE.Group();
  private readonly reflections = new THREE.Group();
  private facets: THREE.InstancedMesh | null = null;
  private readonly tiles: THREE.MeshStandardMaterial[] = [];
  private readonly beams: Array<{ mesh: THREE.Mesh; source: THREE.Vector3; phase: number }> = [];
  private readonly motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  private reducedMotion = this.motion.matches;
  private readonly onMotion = () => { this.reducedMotion = this.motion.matches; };
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly direction = new THREE.Vector3();
  private readonly target = new THREE.Vector3();

  constructor(parent: THREE.Group, props: readonly PropDef[]) {
    this.group.name = "hump-day-disco";
    parent.add(this.group);
    this.motion.addEventListener("change", this.onMotion);
    this.buildDanceFloor();
    this.buildMirrorball();
    this.shadowLight = this.buildLights();
    this.buildSigns();
    for (const prop of props) {
      if (prop.id === "disco-dj-booth") this.buildBooth(prop);
      if (prop.id === "disco-speaker-left" || prop.id === "disco-speaker-right") this.buildSpeaker(prop);
    }
    this.update(0);
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number,
    parent: THREE.Object3D = this.group): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number,
    parent: THREE.Object3D = this.group): THREE.Mesh {
    const mesh = this.mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z, parent);
    mesh.castShadow = true; mesh.receiveShadow = true;
    return mesh;
  }

  private neon(color: string): THREE.MeshBasicMaterial {
    return new THREE.MeshBasicMaterial({ color, toneMapped: false });
  }

  private buildDanceFloor(): void {
    const edge = new THREE.MeshStandardMaterial({ color: "#080d1c", metalness: 0.5, roughness: 0.32 });
    this.box(10.26, 0.022, 9.26, edge, -1, 0.014, -1);
    const tileGeometry = new THREE.BoxGeometry(0.94, 0.022, 0.94);
    for (const color of PALETTE) {
      this.tiles.push(new THREE.MeshStandardMaterial({
        color, emissive: color, emissiveIntensity: 0.42, roughness: 0.4, metalness: 0.12,
      }));
    }
    for (let row = 0; row < 9; row++) {
      for (let column = 0; column < 10; column++) {
        const tile = this.mesh(tileGeometry, this.tiles[(column + row * 2) % this.tiles.length],
          column - 5.5, 0.034, row - 5);
        tile.receiveShadow = true;
      }
    }
    const rim = this.neon("#8b8de2");
    for (const z of [-5.61, 3.61]) this.box(10.2, 0.024, 0.035, rim, -1, 0.03, z);
    for (const x of [-6.11, 4.11]) this.box(0.035, 0.024, 9.2, rim, x, 0.03, -1);

    // Flush parking halos leave the mount area and the elevator approach clear.
    const padColors = { camel: "#edb763", unicorn: "#ba8df2", reindeer: "#7bcfa8" };
    for (const id of CREATURE_IDS) {
      const { homeX, homeZ } = CREATURES[id];
      const pad = this.mesh(new THREE.RingGeometry(0.99, 1.04, 48), this.neon(padColors[id]), homeX, 0.023, homeZ);
      pad.rotation.x = -Math.PI / 2;
    }
  }

  private buildMirrorball(): void {
    this.ball.position.set(-1, 4.15, -2.7);
    this.group.add(this.ball);
    const dark = new THREE.MeshStandardMaterial({ color: "#45495d", metalness: 0.85, roughness: 0.19 });
    this.mesh(new THREE.SphereGeometry(0.49, 24, 16), dark, 0, 0, 0, this.ball);
    const count = 11 * 24;
    const facets = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.092, 0.012),
      new THREE.MeshStandardMaterial({ color: "#ffffff", metalness: 0.65, roughness: 0.22, emissive: "#b5bbd8", emissiveIntensity: 0.2 }), count);
    this.facets = facets;
    const transform = new THREE.Object3D();
    const normal = new THREE.Vector3();
    const forward = new THREE.Vector3(0, 0, 1);
    const silver = [new THREE.Color("#d2e4ed"), new THREE.Color("#b7a4df"), new THREE.Color("#eff2e8")];
    for (let row = 0; row < 11; row++) {
      const latitude = (row + 1) / 12 * Math.PI;
      for (let column = 0; column < 24; column++) {
        const longitude = column / 24 * Math.PI * 2;
        normal.set(Math.sin(latitude) * Math.cos(longitude), Math.cos(latitude), Math.sin(latitude) * Math.sin(longitude));
        transform.position.copy(normal).multiplyScalar(0.495);
        transform.quaternion.setFromUnitVectors(forward, normal);
        transform.updateMatrix();
        const index = row * 24 + column;
        facets.setMatrixAt(index, transform.matrix);
        facets.setColorAt(index, silver[(row + column) % silver.length]);
      }
    }
    this.ball.add(facets);
    this.mesh(new THREE.CylinderGeometry(0.014, 0.014, 1, 6), dark, -1, 5.14, -2.7);
    this.reflections.position.set(-1, 0.065, -1);
    this.group.add(this.reflections);
    const dotGeometry = new THREE.CircleGeometry(0.033, 6);
    const dotMaterial = new THREE.MeshBasicMaterial({ color: "#cdeeff", transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
    for (let i = 0; i < 36; i++) {
      const angle = i * 2.39996;
      const radius = 0.6 + Math.sqrt(i / 36) * 4.8;
      const dot = this.mesh(dotGeometry, dotMaterial, Math.cos(angle) * radius, 0, Math.sin(angle) * radius * 0.77, this.reflections);
      dot.rotation.x = -Math.PI / 2;
    }
  }

  private buildLights(): THREE.DirectionalLight {
    const key = new THREE.DirectionalLight("#e6e4ff", 1.45);
    key.position.set(-5, 9, 5); key.target.position.set(0, 0, -1);
    key.castShadow = true;
    Object.assign(key.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 0.5, far: 40 });
    key.shadow.bias = -0.00035; key.shadow.normalBias = 0.025;
    this.group.add(key, key.target);
    this.group.add(new THREE.HemisphereLight("#b6c9ff", "#33233f", 0.95));
    const fill = new THREE.DirectionalLight("#f0d6ed", 0.65);
    fill.position.set(6, 7, 12); this.group.add(fill);
    for (const [x, z, color] of [[-5, -2.8, "#ff4eae"], [4.6, -1.5, "#41cde8"], [6.8, 5, "#d6b3ff"]] as const) {
      const light = new THREE.PointLight(color, 25, 13, 2);
      light.position.set(x, 3.4, z); this.group.add(light);
    }
    const mount = new THREE.MeshStandardMaterial({ color: "#181923", metalness: 0.5, roughness: 0.4 });
    for (const [index, x] of [-4.6, 4.6].entries()) {
      this.box(0.42, 0.24, 0.42, mount, x, 2.55, -7.9);
      const glow = this.mesh(new THREE.CircleGeometry(0.13, 16), this.neon(index ? "#62d5ed" : "#ed68c3"), x, 2.54, -7.68);
      glow.rotation.x = -0.4;
      const beam = this.mesh(new THREE.ConeGeometry(1.4, 1, 24, 1, true),
        new THREE.MeshBasicMaterial({ color: index ? "#61c7f0" : "#e466c2", transparent: true, opacity: 0.035,
          side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }), 0, 0, 0);
      this.beams.push({ mesh: beam, source: new THREE.Vector3(x, 2.55, -7.68), phase: index * Math.PI });
    }
    const trimPink = this.neon("#d851a7"), trimBlue = this.neon("#5aaecf");
    this.box(21.6, 0.035, 0.025, trimPink, 0, 2.45, -8.88);
    this.box(0.025, 0.035, 16.4, trimBlue, -10.88, 2.45, -0.5);
    this.box(0.025, 0.035, 12.9, trimPink, 10.88, 2.45, -2.2);
    return key;
  }

  private label(lines: readonly [string, string, number][]): THREE.MeshBasicMaterial {
    const canvas = document.createElement("canvas"); canvas.width = 1024; canvas.height = 256;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#171322"; context.fillRect(0, 0, 1024, 256);
    context.strokeStyle = "#a65ec5"; context.lineWidth = 5; context.strokeRect(8, 8, 1008, 240);
    context.textAlign = "center"; context.textBaseline = "middle";
    for (const [text, color, y] of lines) {
      context.font = `bold ${y === 132 ? 78 : y === 59 ? 48 : 25}px sans-serif`;
      context.fillStyle = color; context.shadowColor = color; context.shadowBlur = 10;
      context.fillText(text, 512, y, 965);
    }
    const texture = new THREE.CanvasTexture(canvas); texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return new THREE.MeshBasicMaterial({ map: texture, toneMapped: false });
  }

  private buildSigns(): void {
    const sign = this.mesh(new THREE.PlaneGeometry(7.2, 1.8), this.label([
      ["HUMP DAY", "#f18bc8", 59], ["DISCO", "#8de4e4", 132], ["FLOOR 9  /  OFF THE CLOCK", "#d4c0e3", 211],
    ]), 0, 1.42, -8.86);
    sign.name = "hump-day-disco-sign";
  }

  private buildBooth(prop: PropDef): void {
    const w = prop.w ?? 3.8, d = prop.d ?? 1.2, h = prop.h ?? 1.05;
    const black = new THREE.MeshStandardMaterial({ color: "#181b2a", metalness: 0.35, roughness: 0.38 });
    const metal = new THREE.MeshStandardMaterial({ color: "#85879d", metalness: 0.7, roughness: 0.2 });
    this.box(w, h, d, black, prop.x, h / 2, prop.z);
    this.box(w + 0.03, 0.045, d + 0.03, metal, prop.x, h, prop.z);
    this.box(w - 0.06, 0.028, 0.028, this.neon("#76d9e0"), prop.x, h - 0.055, prop.z + d / 2 + 0.015);
    for (const side of [-1, 1]) {
      this.box(0.87, 0.055, 0.82, black, prop.x + side * 1.05, h + 0.05, prop.z);
      this.mesh(new THREE.CylinderGeometry(0.31, 0.31, 0.025, 32), metal, prop.x + side * 1.05, h + 0.095, prop.z);
      this.mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.03, 32), black, prop.x + side * 1.05, h + 0.11, prop.z);
      this.mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.032, 20), this.neon(side < 0 ? "#ec77c0" : "#77e0db"), prop.x + side * 1.05, h + 0.125, prop.z);
    }
    this.box(0.65, 0.06, 0.75, black, prop.x, h + 0.05, prop.z);
    for (let i = 0; i < 5; i++) {
      this.box(0.025, 0.015, 0.35, metal, prop.x - 0.24 + i * 0.12, h + 0.095, prop.z + 0.08);
      this.box(0.07, 0.026, 0.055, this.neon(PALETTE[i]), prop.x - 0.24 + i * 0.12, h + 0.11, prop.z + (i % 3 - 1) * 0.1);
    }
    for (let i = 0; i < 15; i++) {
      const height = 0.14 + Math.sin(i * 1.4) ** 2 * 0.27;
      this.box(0.1, height, 0.025, this.neon(PALETTE[i % PALETTE.length]), prop.x + (i - 7) * 0.19,
        0.25 + height / 2, prop.z + d / 2 + 0.018);
    }
  }

  private buildSpeaker(prop: PropDef): void {
    const w = prop.w ?? 1, d = prop.d ?? 0.9, h = prop.h ?? 1.8;
    const shell = new THREE.MeshStandardMaterial({ color: "#171825", metalness: 0.2, roughness: 0.7 });
    const cone = new THREE.MeshStandardMaterial({ color: "#303449", metalness: 0.4, roughness: 0.5 });
    this.box(w, h, d, shell, prop.x, h / 2, prop.z);
    for (const [y, radius] of [[0.5, 0.32], [1.22, 0.25]] as const) {
      this.mesh(new THREE.CircleGeometry(radius, 24), cone, prop.x, y, prop.z + d / 2 + 0.005);
      this.mesh(new THREE.CircleGeometry(radius * 0.35, 20), shell, prop.x, y, prop.z + d / 2 + 0.012);
    }
    this.box(w * 0.62, 0.03, 0.018, this.neon("#b493d8"), prop.x, 1.64, prop.z + d / 2 + 0.015);
  }

  update(serverTime: number): void {
    // Shared time gives coworkers the same slow light choreography.
    const time = this.reducedMotion ? 0 : (serverTime % 120_000) / 1000;
    this.ball.rotation.y = time * Math.PI / 30;
    this.reflections.rotation.y = -time * Math.PI / 60;
    for (let i = 0; i < this.tiles.length; i++) {
      this.tiles[i].emissiveIntensity = 0.42 + Math.sin(time * Math.PI / 6 + i * 0.7) * 0.09;
    }
    for (const beam of this.beams) {
      this.target.set(-1 + Math.sin(time * Math.PI / 30 + beam.phase) * 3, 0.08, -1 + Math.cos(time * Math.PI / 30 + beam.phase) * 2);
      this.direction.subVectors(beam.source, this.target);
      beam.mesh.scale.y = this.direction.length();
      beam.mesh.position.copy(beam.source).add(this.target).multiplyScalar(0.5);
      beam.mesh.quaternion.setFromUnitVectors(this.up, this.direction.normalize());
    }
  }

  dispose(): void {
    this.motion.removeEventListener("change", this.onMotion);
    this.facets?.dispose();
    this.facets = null;
    // The floor disposer releases the remaining geometry, materials, and textures.
  }
}
