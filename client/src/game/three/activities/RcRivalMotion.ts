import { RC_FRAME_MS, RC_TOP_SPEED, driveRcCar, type RcCarMotion } from "@shared/rcRace";

const NEUTRAL = { throttle: 0, steer: 0 };
const MAX_CATCH_UP_SPEED = RC_TOP_SPEED * 1.5;

function turn(from: number, to: number): number {
  return Math.atan2(Math.sin(to - from), Math.cos(to - from));
}

/** One broadcast behind the server, independent of when packets reach the renderer. */
export class RcRivalMotion {
  private previous?: { car: RcCarMotion; at: number };
  private projected: RcCarMotion;
  private projectedAt: number;
  private shown: RcCarMotion;

  constructor(private latest: RcCarMotion, private at: number) {
    this.shown = { ...latest };
    this.projected = { ...latest };
    this.projectedAt = at;
  }

  private sample(time: number): RcCarMotion {
    const a = this.previous, b = this.latest;
    if (time <= this.at) {
      if (!a || this.at <= a.at) return b;
      const f = Math.max(0, (time - a.at) / (this.at - a.at));
      return {
        x: a.car.x + (b.x - a.car.x) * f,
        z: a.car.z + (b.z - a.car.z) * f,
        heading: a.car.heading + turn(a.car.heading, b.heading) * f,
        speed: a.car.speed + (b.speed - a.car.speed) * f,
        steering: a.car.steering + (b.steering - a.car.steering) * f,
        slip: a.car.slip + (b.slip - a.car.slip) * f,
      };
    }

    // Bridge late samples with the last wheel angle and speed for one tick.
    // Then let go of the controls. Normal drag and wall collisions stop the car.
    const coastAt = this.at + RC_FRAME_MS;
    while (this.projectedAt < time && this.projected.speed) {
      const coast = this.projectedAt >= coastAt;
      const end = Math.min(time, this.projectedAt + 1000 / 60, coast ? Infinity : coastAt);
      const input = coast ? NEUTRAL : { throttle: b.speed / RC_TOP_SPEED, steer: b.steering };
      driveRcCar(this.projected, input, (end - this.projectedAt) / 1000);
      this.projectedAt = end;
    }
    return this.projected;
  }

  update(car: RcCarMotion, at: number, now: number, dt: number): RcCarMotion {
    if (car !== this.latest && at >= this.at) {
      this.previous = { car: this.latest, at: this.at };
      this.latest = car;
      this.at = this.projectedAt = at;
      Object.assign(this.projected, car);
    }
    const target = this.sample(now - RC_FRAME_MS);
    const shown = this.shown;
    const dx = target.x - shown.x, dz = target.z - shown.z;
    const distance = Math.hypot(dx, dz);
    // Bound both catch-up and yaw. A burst replaces the target, never the visible pose.
    const blend = 1 - Math.exp(-26 * dt);
    const step = distance ? Math.min(blend, MAX_CATCH_UP_SPEED * dt / distance) : 0;
    shown.x += dx * step;
    shown.z += dz * step;
    shown.heading += Math.max(-5 * dt, Math.min(5 * dt, turn(shown.heading, target.heading) * blend));
    shown.speed += (target.speed - shown.speed) * blend;
    shown.steering += (target.steering - shown.steering) * blend;
    shown.slip += (target.slip - shown.slip) * blend;
    return shown;
  }
}
