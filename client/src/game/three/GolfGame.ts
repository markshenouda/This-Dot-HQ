import * as THREE from "three";
import { DESK_GOLF } from "@shared/soloGames";
import { GOLF_MAX_STROKES, GOLF_POWER, GOLF_STEP_MS, beginGolfPutt, golfStrokes, golfTee, stepGolfPutt,
  type GolfBall, type GroupGolfAction, type GroupGolfPlayer, type RollingGolfBall } from "@shared/deskGolf";
import { net } from "../net";
import type { HoldPhase } from "../bus";

const CHARGE_SECONDS = 1.25;

export interface GolfRound {
  hole: number;
  strokes: number;
  totalStrokes: number;
  sunk: number;
  power: number;
  charging: boolean;
  outcome: "sunk" | "limit" | null;
  rolling: boolean;
  busy?: boolean;
  finished?: boolean;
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
  private readonly teeView = new THREE.Vector2();
  private yaw = 0;
  private motion: RollingGolfBall | null = null;
  private elapsed = 0;
  private chargeTime = 0;
  private pendingPutt: Extract<GroupGolfAction, { action: "putt" }> | null = null;
  private synced: GroupGolfPlayer | null = null;
  private retryAt = 0;
  private round: GolfRound = { hole: 0, strokes: 0, totalStrokes: 0, sunk: 0, power: GOLF_POWER.min, charging: false, outcome: null, rolling: false };

  constructor(scene: THREE.Scene, private readonly onRound: (round: GolfRound) => void, readonly tournamentId?: string) {
    this.cup.rotation.x = -Math.PI / 2;
    this.marker.rotation.z = -Math.PI / 2;
    this.ball.castShadow = true;
    this.guideGeometry.setAttribute("position", this.guidePoints);
    this.guide.frustumCulled = false;
    this.group.add(this.ball, this.cup, this.marker, this.flagpole, this.guide, ...this.bumpers);
    scene.add(this.group);
    this.loadHole();
    if (tournamentId) this.syncTournament();
    else this.publish();
  }

  private get layout() {
    return DESK_GOLF.holes[this.round.hole];
  }

  private loadHole(): void {
    const { cup, bumpers } = this.layout;
    const x = DESK_GOLF.x;
    this.moveBall(golfTee(this.round.hole));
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
  }

  private moveBall(ball: GolfBall): void {
    this.ball.position.set(DESK_GOLF.x + ball.x, 0.021 + DESK_GOLF.ballRadius, ball.z);
  }

  aim(delta: number): void {
    if (!this.round.rolling && !this.round.outcome && !this.round.busy) this.yaw += delta;
  }

  hold(phase: HoldPhase): void {
    if (phase === "start") {
      if (this.round.charging || this.round.rolling || this.round.outcome || this.round.busy) return;
      if (this.tournamentId) {
        const tournament = net.latest?.groupGolf;
        const now = net.serverNow();
        if (tournament?.id !== this.tournamentId || !this.synced || now < tournament.startsAt || now >= tournament.endsAt) return;
      }
      this.chargeTime = 0;
      this.round.power = GOLF_POWER.min;
      this.round.charging = true;
    } else {
      if (!this.round.charging) return;
      this.round.charging = false;
      if (phase === "release") this.putt();
      else this.round.power = GOLF_POWER.min;
    }
    this.publish();
  }

  private putt(): void {
    const angle = Math.atan2(Math.sin(this.yaw), Math.cos(this.yaw));
    if (this.tournamentId) {
      this.sendTournament({ action: "putt", golfId: this.tournamentId, hole: this.round.hole,
        stroke: this.round.strokes, angle, power: this.round.power });
      return;
    }
    this.motion = beginGolfPutt({ x: this.ball.position.x - DESK_GOLF.x, z: this.ball.position.z }, angle, this.round.power);
    this.elapsed = 0;
    this.round.strokes += 1;
    this.round.totalStrokes += 1;
    this.round.rolling = true;
  }

  advance(): void {
    if (!this.round.outcome || this.round.busy || this.round.finished) return;
    if (this.tournamentId) {
      this.sendTournament({ action: "next", golfId: this.tournamentId, hole: this.round.hole });
      return;
    }
    if (this.round.hole === DESK_GOLF.holes.length - 1) {
      this.round = { hole: 0, strokes: 0, totalStrokes: 0, sunk: 0, power: GOLF_POWER.min, charging: false, outcome: null, rolling: false };
    } else {
      this.round.hole += 1;
      this.round.strokes = 0;
      this.round.outcome = null;
      this.round.power = GOLF_POWER.min;
    }
    this.loadHole();
    this.publish();
  }

  update(dt: number): void {
    if (this.tournamentId) this.syncTournament();
    if (this.round.charging) {
      this.chargeTime += dt;
      const power = Math.round(THREE.MathUtils.lerp(GOLF_POWER.min, GOLF_POWER.max, Math.min(1, this.chargeTime / CHARGE_SECONDS)));
      if (power !== this.round.power) {
        this.round.power = power;
        this.publish();
      }
    }
    const motion = this.motion;
    if (!motion) return;
    const shot = this.synced?.shot;
    this.elapsed += dt * 1000;
    if (shot) this.elapsed = Math.max(this.elapsed, Math.min(shot.endsAt, net.serverNow()) - shot.startsAt);
    while (!motion.outcome && motion.elapsed + GOLF_STEP_MS <= this.elapsed) stepGolfPutt(this.round.hole, motion);
    this.moveBall(motion);
    if (!motion.outcome || this.tournamentId) return;
    this.motion = null;
    this.round.rolling = false;
    if (motion.outcome === "sunk") {
      this.ball.visible = false;
      this.round.sunk += 1;
      this.round.outcome = "sunk";
    } else {
      if (this.round.strokes >= GOLF_MAX_STROKES) this.round.outcome = "limit";
      this.restView();
    }
    this.publish();
  }

  private sendTournament(action: GroupGolfAction): void {
    const tournament = net.latest?.groupGolf;
    const now = net.serverNow();
    if (!tournament || tournament.id !== action.golfId || !this.synced || now < tournament.startsAt || now >= tournament.endsAt) return;
    if (net.groupGolf(action)) {
      if (action.action === "putt") {
        this.pendingPutt = action;
        this.motion = beginGolfPutt(this.synced.ball, action.angle, action.power);
        this.elapsed = 0;
        this.round.rolling = true;
      }
      this.retryAt = performance.now() + 2000;
      this.round.busy = true;
      this.publish();
    }
  }

  private syncTournament(): void {
    const tournament = net.latest?.groupGolf;
    const player = tournament?.id === this.tournamentId ? tournament?.players.find(({ id }) => id === net.selfId) : undefined;
    if (!player) return;
    const previous = this.synced;
    if (player.hole === previous?.hole && player.strokes === previous.strokes && player.shot?.endsAt === previous.shot?.endsAt) {
      if (this.round.busy && performance.now() >= this.retryAt) {
        if (this.pendingPutt) {
          this.pendingPutt = null;
          this.motion = null;
          this.round.rolling = false;
          this.moveBall(player.ball);
        }
        this.round.busy = false;
        this.publish();
      }
      return;
    }
    this.synced = player;
    this.round.charging = false;
    if (player.hole !== previous?.hole) {
      this.round.hole = player.hole;
      this.round.power = GOLF_POWER.min;
      this.loadHole();
    }
    const score = player.scorecard[player.hole];
    const shot = player.shot;
    this.round.strokes = player.strokes;
    this.round.totalStrokes = golfStrokes(player.scorecard) + (score ? 0 : player.strokes);
    this.round.sunk = player.scorecard.filter(({ sunk }) => sunk).length;
    this.round.outcome = score ? score.sunk ? "sunk" : "limit" : null;
    this.round.rolling = Boolean(shot);
    this.round.busy = false;
    this.round.finished = player.finishedAt !== null;
    const pending = this.pendingPutt;
    this.pendingPutt = null;
    // Keep the rolling ball where the player sees it when our putt is
    // accepted. A different shot or the final lie always comes from the host.
    if (!shot || !pending || player.hole !== pending.hole || player.strokes !== pending.stroke + 1 ||
        shot.angle !== pending.angle || shot.power !== pending.power) {
      this.motion = shot ? beginGolfPutt(player.ball, shot.angle, shot.power) : null;
      this.elapsed = 0;
      this.moveBall(player.ball);
    }
    this.ball.visible = !score?.sunk;
    if (shot) {
      this.yaw = shot.angle;
      this.teeView.set(DESK_GOLF.x + player.ball.x, player.ball.z);
    } else if (player.strokes && !score?.sunk) this.restView();
    this.publish();
  }

  /**
   * After a putt the ball can rest north of the cup, where the old camera
   * kept aiming into the room. Face the hole for the next tap-in.
   */
  private restView(): void {
    const { x, z } = this.ball.position;
    this.teeView.set(x, z);
    const dx = this.cup.position.x - x;
    const dz = this.cup.position.z - z;
    if (Math.hypot(dx, dz) > 0.001) this.yaw = Math.atan2(dx, -dz);
  }

  frameCamera(camera: THREE.PerspectiveCamera): void {
    const dx = Math.sin(this.yaw);
    const dz = -Math.cos(this.yaw);
    const eyeX = THREE.MathUtils.clamp(this.teeView.x - dx * 0.83, 3.99, 6.09);
    camera.position.set(eyeX, 0.68, this.teeView.y - dz * 0.83);
    camera.lookAt(camera.position.x + dx, 0.32, camera.position.z + dz);
    this.guide.visible = !this.round.rolling && !this.round.outcome && !this.round.busy;
    this.guidePoints.setXYZ(0, this.teeView.x, 0.053, this.teeView.y);
    const length = this.round.charging ? 0.32 + this.round.power * 0.012 : 0.63;
    this.guidePoints.setXYZ(1, this.teeView.x + dx * length, 0.053, this.teeView.y + dz * length);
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
