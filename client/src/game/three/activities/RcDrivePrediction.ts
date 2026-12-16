import {
  RC_INPUT_TIMEOUT_MS, RC_TOP_SPEED, driveRcCar, type GroupRcRacer, type RcCarMotion, type RcDriveAck, type RcInput,
} from "@shared/rcRace";

// Retain enough input history to cover a one-second stall plus the normal round trip.
const MAX_REPLAY_MS = 1400;
const NEUTRAL = { throttle: 0, steer: 0 };

interface DriveFrame {
  from: number;
  to: number;
  input: RcInput;
}

function advance(car: RcCarMotion, input: RcInput, seconds: number): void {
  while (seconds > 0) {
    const step = Math.min(seconds, 1 / 60);
    driveRcCar(car, input, step);
    seconds -= step;
  }
}

export class RcDrivePrediction {
  private motion?: RcCarMotion;
  private ack?: RcDriveAck;
  private frames: DriveFrame[] = [];
  private startedAt = 0;
  private aheadMs = 0;
  private offsetX = 0;
  private offsetZ = 0;
  private offsetHeading = 0;

  update(car: GroupRcRacer, input: RcInput, dt: number, now: number, driving: boolean): RcCarMotion {
    if (!driving) {
      this.motion = undefined;
      this.ack = undefined;
      this.frames.length = 0;
      this.aheadMs = 0;
      this.offsetX = this.offsetZ = this.offsetHeading = 0;
      return car;
    }
    if (!this.motion) {
      this.motion = { ...car };
      this.startedAt = performance.timeOrigin + now;
    }

    const elapsedMs = dt * 1000;
    const cutoff = now - MAX_REPLAY_MS;
    while (this.frames.length && this.frames[0].to <= cutoff) this.frames.shift();
    this.frames.push({ from: now - elapsedMs, to: now, input });

    // Once controls may have timed out, coast to a stop under normal drag.
    // Keep recording real controls for replay if the server did receive them.
    const motion = this.motion;
    advance(motion, this.aheadMs < RC_INPUT_TIMEOUT_MS ? input : NEUTRAL, dt);
    this.aheadMs = input.throttle || input.steer || motion.speed ? this.aheadMs + elapsedMs : 0;

    const ack = car.driveAck;
    if (ack && ack.inputAt >= this.startedAt && ack.inputAt <= performance.timeOrigin + now &&
      (ack.inputAt !== this.ack?.inputAt || ack.simulatedMs !== this.ack?.simulatedMs)) {
      this.ack = ack;
      // The server integrated this much time since accepting the echoed input.
      // Reapply newer controls on the browser's timeline, including releases.
      const from = Math.max(cutoff, ack.inputAt - performance.timeOrigin + ack.simulatedMs);
      const corrected = { ...car };
      for (const frame of this.frames) {
        if (frame.to > from) advance(corrected, frame.input, (frame.to - Math.max(from, frame.from)) / 1000);
      }
      this.aheadMs = Math.max(0, now - from);
      this.motion = corrected;
      this.offsetX += motion.x - corrected.x;
      this.offsetZ += motion.z - corrected.z;
      const turn = this.offsetHeading + motion.heading - corrected.heading;
      this.offsetHeading = Math.atan2(Math.sin(turn), Math.cos(turn));
    }

    // Reconcile the simulation immediately, but limit how much the car and
    // chase camera can move in one frame when a batch of replies arrives.
    const blend = 1 - Math.exp(-18 * dt);
    const distance = Math.hypot(this.offsetX, this.offsetZ);
    const correction = distance ? Math.min(blend, RC_TOP_SPEED * 0.65 * dt / distance) : 0;
    this.offsetX *= 1 - correction;
    this.offsetZ *= 1 - correction;
    this.offsetHeading -= Math.max(-3 * dt, Math.min(3 * dt, this.offsetHeading * blend));
    return { ...this.motion, x: this.motion.x + this.offsetX, z: this.motion.z + this.offsetZ,
      heading: this.motion.heading + this.offsetHeading };
  }
}
