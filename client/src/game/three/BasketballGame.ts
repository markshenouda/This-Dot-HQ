import * as THREE from "three";
import { BASKETBALL } from "@shared/basketball";

export interface BasketballRound {
  results: readonly boolean[];
  inFlight: boolean;
}

const EYE_HEIGHT = 1.57;
const RELEASE_HEIGHT = 1.28;
const FLIGHT_TO_RIM = 0.87;
const GRAVITY = 9.81;
const DISTANCE = BASKETBALL.rimX - BASKETBALL.x;
const HOOP_PITCH = Math.atan2(BASKETBALL.rimY - EYE_HEIGHT, DISTANCE);
const UP_SPEED = (BASKETBALL.rimY - RELEASE_HEIGHT) / FLIGHT_TO_RIM + GRAVITY * FLIGHT_TO_RIM / 2;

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
  private readonly velocity = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly rimNormal = new THREE.Vector3();
  private yaw = -0.105;
  private pitch = HOOP_PITCH;
  private elapsed = 0;
  private scored = false;
  private results: boolean[] = [];

  constructor(scene: THREE.Scene, private readonly onRound: (round: BasketballRound) => void) {
    scene.add(this.ball, this.heldBall);
    this.publish();
  }

  private get shotZ(): number {
    return BASKETBALL.z + BASKETBALL.shots[Math.min(this.results.length, BASKETBALL.shots.length - 1)];
  }

  aim(yaw: number, pitch: number): void {
    this.yaw = THREE.MathUtils.clamp(this.yaw + yaw, -0.38, 0.38);
    this.pitch = THREE.MathUtils.clamp(this.pitch + pitch, -0.12, 0.38);
  }

  frameCamera(camera: THREE.PerspectiveCamera): void {
    camera.position.set(BASKETBALL.x, EYE_HEIGHT, this.shotZ);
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
    if (this.ball.visible || this.results.length >= BASKETBALL.shots.length) return;
    const shotZ = this.shotZ;
    const range = Math.hypot(DISTANCE, shotZ - BASKETBALL.z);
    const forwardSpeed = range / FLIGHT_TO_RIM;
    const speed = Math.hypot(forwardSpeed, UP_SPEED);
    // Aiming at the rim adds the lift needed to send the ball through on its way down.
    const reticlePitch = Math.atan2(BASKETBALL.rimY - EYE_HEIGHT, range);
    const launchPitch = this.pitch + Math.atan2(UP_SPEED, forwardSpeed) - reticlePitch;
    const horizontal = speed * Math.cos(launchPitch);
    this.velocity.set(horizontal * Math.cos(this.yaw), speed * Math.sin(launchPitch), horizontal * Math.sin(this.yaw));
    this.ball.position.set(BASKETBALL.x, RELEASE_HEIGHT, shotZ);
    this.ball.rotation.set(0, 0, 0);
    this.ball.visible = true;
    this.elapsed = 0;
    this.scored = false;
    this.publish();
  }

  replay(): void {
    if (this.results.length < BASKETBALL.shots.length) return;
    this.results = [];
    this.yaw = -0.105;
    this.pitch = HOOP_PITCH;
    this.publish();
  }

  update(dt: number): void {
    if (!this.ball.visible) return;
    const steps = Math.ceil(dt * 120);
    for (let i = 0; i < steps && this.ball.visible; i += 1) this.step(dt / steps);
  }

  private step(dt: number): void {
    const { ballRadius, boardX, wallX, rimX, rimY, rimRadius, rimThickness, z } = BASKETBALL;
    const point = this.ball.position;
    const previousY = point.y;
    point.addScaledVector(this.velocity, dt);
    point.y -= 0.5 * GRAVITY * dt * dt;
    this.velocity.y -= GRAVITY * dt;
    this.ball.rotateZ(-this.velocity.x * dt * 2.3);

    const offsetX = point.x - rimX;
    const offsetZ = point.z - z;
    const radial = Math.hypot(offsetX, offsetZ);
    const contactRadius = ballRadius + rimThickness;
    if (radial > 0 && Math.abs(radial - rimRadius) < contactRadius && Math.abs(point.y - rimY) < contactRadius) {
      const nearestFactor = 1 - rimRadius / radial;
      this.rimNormal.set(offsetX * nearestFactor, point.y - rimY, offsetZ * nearestFactor);
      const separation = this.rimNormal.length();
      if (separation > 0 && separation < contactRadius) {
        this.rimNormal.divideScalar(separation);
        const approach = this.velocity.dot(this.rimNormal);
        if (approach < 0) this.velocity.addScaledVector(this.rimNormal, -1.52 * approach);
        point.addScaledVector(this.rimNormal, contactRadius - separation);
      }
    }

    if (previousY >= rimY && point.y < rimY && this.velocity.y < 0 &&
      Math.hypot(point.x - rimX, point.z - z) < rimRadius - rimThickness - ballRadius) {
      this.scored = true;
    }

    const overBoard = Math.abs(point.z - z) <= 0.61 + ballRadius &&
      point.y >= rimY - 0.11 - ballRadius && point.y <= rimY + 0.53 + ballRadius;
    const backstop = (overBoard ? boardX - 0.03 : wallX) - ballRadius;
    if (this.velocity.x > 0 && point.x >= backstop) {
      point.x = backstop;
      this.velocity.x *= -0.57;
    }

    this.elapsed += dt;
    if (point.y > ballRadius && this.elapsed < 3) return;
    this.ball.visible = false;
    this.results = [...this.results, this.scored];
    this.publish();
  }

  private publish(): void {
    this.onRound({ results: this.results, inFlight: this.ball.visible });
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
