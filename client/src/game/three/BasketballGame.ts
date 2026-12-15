import * as THREE from "three";
import {
  BASKETBALL, BASKETBALL_AIM, BASKETBALL_EYE_HEIGHT, BASKETBALL_INITIAL_YAW, BASKETBALL_PITCH, BASKETBALL_STEP,
  basketballShotZ, launchBasketball, stepBasketball, type BasketballFlight,
} from "@shared/basketball";
import { net } from "../net";

export interface BasketballRound {
  results: readonly boolean[];
  inFlight: boolean;
  ready: boolean;
  secondsLeft?: number;
  countdown?: string;
}

function makeBall(): THREE.Group {
  const radius = BASKETBALL.ballRadius;
  const ball = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: 0xe47727, roughness: 0.87 });
  const ink = new THREE.MeshStandardMaterial({ color: 0x33201b, roughness: 0.78 });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 18), leather);
  sphere.castShadow = true;
  ball.add(sphere);
  for (const [rx, ry] of [[0, 0], [0, Math.PI / 2], [Math.PI / 2, 0], [Math.PI / 5, Math.PI / 5]]) {
    const seam = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.0016, 4, 36), ink);
    seam.rotation.set(rx, ry, 0);
    ball.add(seam);
  }
  ball.visible = false;
  return ball;
}

export class BasketballGame {
  private readonly ball = makeBall();
  private readonly heldBall = this.ball.clone();
  private readonly direction = new THREE.Vector3();
  private yaw = BASKETBALL_INITIAL_YAW;
  private pitch = BASKETBALL_PITCH;
  private flight: BasketballFlight | null = null;
  private displayTime = 0;
  private launchedAt = 0;
  private pending: { attempt: number; yaw: number; pitch: number; retryAt: number } | null = null;
  private results: readonly boolean[] = [];
  private published: BasketballRound | null = null;

  constructor(
    scene: THREE.Scene,
    private readonly onRound: (round: BasketballRound) => void,
    readonly shootoutId?: string,
  ) {
    scene.add(this.ball, this.heldBall);
    if (shootoutId) this.updateShootout();
    else this.publish({ results: this.results, inFlight: false, ready: true });
  }

  aim(yaw: number, pitch: number): void {
    this.yaw = THREE.MathUtils.clamp(this.yaw + yaw, BASKETBALL_AIM.minYaw, BASKETBALL_AIM.maxYaw);
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, BASKETBALL_AIM.minPitch, BASKETBALL_AIM.maxPitch);
  }

  frameCamera(camera: THREE.PerspectiveCamera): void {
    camera.position.set(BASKETBALL.x, BASKETBALL_EYE_HEIGHT, basketballShotZ(this.results.length));
    this.direction.set(Math.cos(this.pitch) * Math.cos(this.yaw), Math.sin(this.pitch),
      Math.cos(this.pitch) * Math.sin(this.yaw));
    camera.lookAt(this.direction.add(camera.position));
    this.heldBall.visible = !this.ball.visible && this.results.length < BASKETBALL.shots.length;
    if (this.heldBall.visible) {
      this.heldBall.position.set(Math.min(0.42, camera.aspect * 0.19), -0.23, -0.72)
        .applyQuaternion(camera.quaternion).add(camera.position);
    }
  }

  shoot(): void {
    if (this.shootoutId) {
      const match = net.latest?.shootout;
      const player = match?.players.find((entry) => entry.id === net.selfId);
      const now = net.serverNow();
      if (!match || match.id !== this.shootoutId || !player || this.pending || player.shot || player.results.length >= BASKETBALL.shots.length ||
        now < match.startsAt || now >= match.endsAt) return;
      const aim = { attempt: player.results.length, yaw: this.yaw, pitch: this.pitch };
      if (net.shootout({ action: "shoot", shootoutId: match.id, ...aim })) {
        this.pending = { ...aim, retryAt: performance.now() + 2000 };
        this.beginFlight(aim.attempt, aim.yaw, aim.pitch);
        this.launchedAt = now;
        this.updateShootout();
      }
      return;
    }
    if (this.flight || this.results.length >= BASKETBALL.shots.length) return;
    this.beginFlight(this.results.length, this.yaw, this.pitch);
    this.publish({ results: this.results, inFlight: true, ready: false });
  }

  replay(): void {
    if (this.shootoutId || this.results.length < BASKETBALL.shots.length) return;
    this.results = [];
    this.yaw = BASKETBALL_INITIAL_YAW;
    this.pitch = BASKETBALL_PITCH;
    this.publish({ results: this.results, inFlight: false, ready: true });
  }

  update(dt: number): void {
    if (this.shootoutId) {
      this.updateShootout(dt);
      return;
    }
    if (!this.flight) return;
    this.displayTime += dt;
    this.drawFlight(this.displayTime);
    if (!this.flight.done) return;
    this.results = [...this.results, this.flight.madeAt !== null];
    this.flight = null;
    this.publish({ results: this.results, inFlight: false, ready: this.results.length < BASKETBALL.shots.length });
  }

  private updateShootout(dt = 0): void {
    const match = net.latest?.shootout;
    const player = match?.players.find((entry) => entry.id === net.selfId);
    if (!match || match.id !== this.shootoutId || !player) return;
    const now = net.serverNow();
    this.results = player.results;
    if (player.shot) {
      const shot = player.shot;
      const predicted = this.pending?.attempt === shot.attempt && this.pending.yaw === shot.yaw &&
        this.pending.pitch === shot.pitch;
      if (!this.flight || (!predicted && this.launchedAt !== shot.launchedAt)) {
        this.beginFlight(shot.attempt, shot.yaw, shot.pitch);
      }
      this.pending = null;
      this.launchedAt = shot.launchedAt;
    } else if (this.pending && (player.results.length !== this.pending.attempt || performance.now() >= this.pending.retryAt)) {
      this.pending = null;
    }
    if (player.shot || this.pending) {
      // Continue the local arc on acknowledgement. Never replay the release
      // or award a basket until the server resolves the attempt.
      this.displayTime = Math.max(this.displayTime + dt, (now - this.launchedAt) / 1000);
      this.drawFlight(this.displayTime);
    } else {
      this.flight = null;
      this.ball.visible = false;
    }
    const elapsed = now - match.startsAt;
    const secondsLeft = Math.max(0, Math.ceil((match.endsAt - Math.max(now, match.startsAt)) / 1000));
    const countdown = elapsed < 0 ? String(Math.ceil(-elapsed / 1000)) : elapsed < 850 ? "GO!" : undefined;
    const inFlight = Boolean(player.shot || this.pending);
    this.publish({ results: this.results, inFlight, secondsLeft, countdown,
      ready: elapsed >= 0 && secondsLeft > 0 && !inFlight && player.results.length < BASKETBALL.shots.length });
  }

  private beginFlight(attempt: number, yaw: number, pitch: number): void {
    this.flight = launchBasketball(attempt, { yaw, pitch });
    this.displayTime = 0;
    this.ball.position.set(this.flight.x, this.flight.y, this.flight.z);
    this.ball.rotation.set(0, 0, 0);
    this.ball.visible = true;
  }

  private drawFlight(seconds: number): void {
    const flight = this.flight;
    if (!flight) return;
    const x = flight.x;
    while (!flight.done && flight.elapsed + BASKETBALL_STEP <= seconds + 1e-6) stepBasketball(flight);
    this.ball.position.set(flight.x, flight.y, flight.z);
    this.ball.rotateZ((x - flight.x) * 2.3);
    this.ball.visible = !flight.done;
  }

  private publish(round: BasketballRound): void {
    const previous = this.published;
    if (previous && previous.results === round.results && previous.inFlight === round.inFlight &&
      previous.ready === round.ready && previous.secondsLeft === round.secondsLeft && previous.countdown === round.countdown) return;
    this.published = round;
    this.onRound(round);
  }

  dispose(): void {
    this.ball.removeFromParent();
    this.heldBall.removeFromParent();
    const materials = new Set<THREE.Material>();
    this.ball.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        materials.add(object.material);
      }
    });
    for (const material of materials) material.dispose();
  }
}
