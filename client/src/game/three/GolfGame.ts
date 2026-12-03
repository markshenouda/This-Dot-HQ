import * as THREE from "three";
import { DESK_GOLF } from "@shared/soloGames";

const MAX_STROKES = 5;
const DRAG = 1.22;

export interface GolfRound {
  hole: number;
  strokes: number;
  totalStrokes: number;
  sunk: number;
  power: number;
  outcome: "sunk" | "limit" | null;
  rolling: boolean;
}

function makeBumper(kind: number): THREE.Group {
  const group = new THREE.Group();
  const main = new THREE.MeshStandardMaterial({ color: [0xa84b3a, 0x627884, 0x66504b][kind], roughness: 0.49 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x2d302d, roughness: 0.42, metalness: 0.22 });
  const metal = new THREE.MeshStandardMaterial({ color: 0xb9afa0, roughness: 0.33, metalness: 0.4 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  };
  if (kind === 0) {
    add(new THREE.CylinderGeometry(0.94, 0.77, 0.23, 28), main, 0.136);
    add(new THREE.CylinderGeometry(1, 1, 0.033, 28), trim, 0.251);
    add(new THREE.CylinderGeometry(0.79, 0.8, 0.018, 24), metal, 0.03);
    add(new THREE.BoxGeometry(0.43, 0.014, 0.6), metal, 0.273);
  } else if (kind === 1) {
    add(new THREE.CylinderGeometry(0.96, 1, 0.045, 6), trim, 0.045);
    add(new THREE.BoxGeometry(1.13, 0.102, 0.78), main, 0.104);
    const platform = add(new THREE.BoxGeometry(1.55, 0.04, 1.03), metal, 0.17);
    platform.rotation.x = 0.22;
    add(new THREE.BoxGeometry(1.45, 0.06, 0.12), trim, 0.19).position.z = 0.47;
  } else {
    add(new THREE.CylinderGeometry(0.98, 0.98, 0.068, 16), trim, 0.052);
    add(new THREE.CylinderGeometry(0.43, 0.62, 0.155, 18), main, 0.142);
    add(new THREE.CylinderGeometry(0.27, 0.32, 0.088, 12), metal, 0.246);
  }
  return group;
}

export class GolfGame {
  private readonly group = new THREE.Group();
  private readonly ball = new THREE.Mesh(
    new THREE.SphereGeometry(DESK_GOLF.ballRadius, 18, 12),
    new THREE.MeshStandardMaterial({ color: 0xf7f4de, roughness: 0.46 }),
  );
  private readonly cup = new THREE.Mesh(
    new THREE.CircleGeometry(DESK_GOLF.cupRadius, 24),
    new THREE.MeshBasicMaterial({ color: 0x0c1714 }),
  );
  private readonly marker = new THREE.Mesh(
    new THREE.ConeGeometry(0.1, 0.19, 3),
    new THREE.MeshStandardMaterial({ color: 0xf28d54, roughness: 0.58 }),
  );
  private readonly flagpole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.009, 0.009, 0.26, 8),
    new THREE.MeshStandardMaterial({ color: 0xf1deac, roughness: 0.48 }),
  );
  private readonly bumpers = Array.from({ length: 3 }, (_, index) => makeBumper(index));
  private readonly guideGeometry = new THREE.BufferGeometry();
  private readonly guidePoints = new THREE.BufferAttribute(new Float32Array(6), 3);
  private readonly guide = new THREE.Line(this.guideGeometry, new THREE.LineBasicMaterial({ color: 0xf8e5b0 }));
  private readonly velocity = new THREE.Vector2();
  private readonly teeView = new THREE.Vector2();
  private yaw = 0;
  private round: GolfRound = { hole: 0, strokes: 0, totalStrokes: 0, sunk: 0, power: 54, outcome: null, rolling: false };

  constructor(scene: THREE.Scene, private readonly onRound: (round: GolfRound) => void) {
    this.cup.rotation.x = -Math.PI / 2;
    this.marker.rotation.z = -Math.PI / 2;
    this.ball.castShadow = true;
    this.guideGeometry.setAttribute("position", this.guidePoints);
    this.guide.frustumCulled = false;
    this.group.add(this.ball, this.cup, this.marker, this.flagpole, this.guide, ...this.bumpers);
    scene.add(this.group);
    this.loadHole();
  }

  private get layout() {
    return DESK_GOLF.holes[this.round.hole];
  }

  private loadHole(): void {
    const { tee, cup, bumpers } = this.layout;
    const x = DESK_GOLF.x;
    this.ball.position.set(x + tee[0], 0.021 + DESK_GOLF.ballRadius, tee[1]);
    this.ball.visible = true;
    this.cup.position.set(x + cup[0], 0.023, cup[1]);
    this.flagpole.position.set(this.cup.position.x, 0.151, cup[1] - 0.18);
    this.marker.position.set(this.cup.position.x + 0.075, 0.231, cup[1] - 0.18);
    this.bumpers.forEach((mesh, index) => {
      const bumper = bumpers[index];
      mesh.visible = Boolean(bumper);
      if (!bumper) return;
      const [offset, z, radius] = bumper;
      mesh.position.set(x + offset, 0, z);
      mesh.scale.set(radius, 1, radius);
    });
    this.teeView.set(this.ball.position.x, this.ball.position.z);
    this.yaw = 0;
    this.publish();
  }

  aim(delta: number): void {
    if (!this.round.rolling && !this.round.outcome) this.yaw += delta;
  }

  power(value: number): void {
    if (this.round.rolling || this.round.outcome) return;
    this.round.power = THREE.MathUtils.clamp(value, 8, 100);
    this.publish();
  }

  nudgePower(delta: number): void {
    this.power(this.round.power + delta);
  }

  putt(): void {
    if (this.round.rolling || this.round.outcome) return;
    const speed = this.round.power * 0.067 + 0.43;
    this.velocity.set(Math.sin(this.yaw) * speed, -Math.cos(this.yaw) * speed);
    this.round.strokes += 1;
    this.round.totalStrokes += 1;
    this.round.rolling = true;
    this.publish();
  }

  advance(): void {
    if (!this.round.outcome) return;
    if (this.round.hole === DESK_GOLF.holes.length - 1) {
      this.round = { hole: 0, strokes: 0, totalStrokes: 0, sunk: 0, power: 54, outcome: null, rolling: false };
    } else {
      this.round.hole += 1;
      this.round.strokes = 0;
      this.round.outcome = null;
      this.round.power = 54;
    }
    this.loadHole();
  }

  update(dt: number): void {
    if (!this.round.rolling) return;
    const steps = Math.ceil(dt * 160);
    for (let i = 0; i < steps && this.round.rolling; i += 1) this.step(dt / steps);
  }

  private step(dt: number): void {
    const p = this.ball.position;
    const v = this.velocity;
    const ballRadius = DESK_GOLF.ballRadius;
    p.x += v.x * dt;
    p.z += v.y * dt;
    const left = DESK_GOLF.x - DESK_GOLF.halfWidth + ballRadius;
    const right = DESK_GOLF.x + DESK_GOLF.halfWidth - ballRadius;
    if (p.x < left || p.x > right) {
      p.x = THREE.MathUtils.clamp(p.x, left, right);
      v.x *= -0.7;
    }
    if (p.z < DESK_GOLF.farZ + ballRadius || p.z > DESK_GOLF.nearZ - ballRadius) {
      p.z = THREE.MathUtils.clamp(p.z, DESK_GOLF.farZ + ballRadius, DESK_GOLF.nearZ - ballRadius);
      v.y *= -0.7;
    }
    for (const [offset, z, radius] of this.layout.bumpers) {
      const dx = p.x - (DESK_GOLF.x + offset);
      const dz = p.z - z;
      const distance = Math.hypot(dx, dz);
      const edge = ballRadius + radius;
      if (distance === 0 || distance >= edge) continue;
      const nx = dx / distance;
      const nz = dz / distance;
      p.x += nx * (edge - distance);
      p.z += nz * (edge - distance);
      const approach = v.x * nx + v.y * nz;
      if (approach < 0) {
        v.x -= 1.66 * approach * nx;
        v.y -= 1.66 * approach * nz;
      }
    }
    v.multiplyScalar(Math.exp(-DRAG * dt));
    if (Math.hypot(p.x - this.cup.position.x, p.z - this.cup.position.z) < DESK_GOLF.cupRadius * 0.74 && v.length() < 2.1) {
      this.ball.visible = false;
      this.round.sunk += 1;
      this.round.outcome = "sunk";
      this.finishPutt();
    } else if (v.lengthSq() < 0.01) {
      if (this.round.strokes >= MAX_STROKES) this.round.outcome = "limit";
      this.teeView.set(p.x, p.z);
      this.aimAtCup(p.x, p.z);
      this.finishPutt();
    }
  }

  /**
   * After a putt the ball can rest north of the cup, where the old camera
   * kept aiming into the room. Face the hole for the next tap-in.
   */
  private aimAtCup(x: number, z: number): void {
    const dx = this.cup.position.x - x;
    const dz = this.cup.position.z - z;
    if (Math.hypot(dx, dz) > 0.001) this.yaw = Math.atan2(dx, -dz);
  }

  private finishPutt(): void {
    this.round.rolling = false;
    this.publish();
  }

  frameCamera(camera: THREE.PerspectiveCamera): void {
    const dx = Math.sin(this.yaw);
    const dz = -Math.cos(this.yaw);
    const eyeX = THREE.MathUtils.clamp(this.teeView.x - dx * 0.83, 3.99, 6.09);
    camera.position.set(eyeX, 0.68, this.teeView.y - dz * 0.83);
    camera.lookAt(camera.position.x + dx, 0.32, camera.position.z + dz);
    this.guide.visible = !this.round.rolling && !this.round.outcome;
    this.guidePoints.setXYZ(0, this.teeView.x, 0.053, this.teeView.y);
    this.guidePoints.setXYZ(1, this.teeView.x + dx * 0.63, 0.053, this.teeView.y + dz * 0.63);
    this.guidePoints.needsUpdate = true;
  }

  private publish(): void {
    this.onRound({ ...this.round });
  }

  dispose(): void {
    this.group.removeFromParent();
    const materials = new Set<THREE.Material>();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        object.geometry.dispose();
        materials.add(object.material);
      }
    });
    for (const material of materials) material.dispose();
  }
}
