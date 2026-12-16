import type { FloorId } from "../../shared/constants";
import { isWalkable } from "../../shared/world";
import {
  RC_CHECKPOINTS, RC_COUNTDOWN_MS, RC_FINISH, RC_FINISH_REACH, RC_FLOOR,
  RC_GATE_REACH, RC_GRID, RC_INPUT_TIMEOUT_MS, RC_LAPS, RC_ROUND_MS, driveRcCar, rcCleanPerformance,
  type GroupRcAction, type GroupRcRacer, type GroupRcSummary, type GroupRcView, type RcInput,
  type RcRaceResults,
} from "../../shared/rcRace";
import type { PlayerState } from "./state";
import type { RecordGame } from "./EventStandings";

interface Entry {
  car: GroupRcRacer;
  returnFloor: FloorId;
  profileId?: string;
  lastBumpAt?: number;
  steppedAt?: number;
  drove?: boolean;
}

interface Race {
  id: string;
  scored?: boolean;
  startsAt: number;
  endsAt: number;
  /** Present only in a saved race from before results were published on return. */
  resultsUntil?: number;
  entries: Map<string, Entry>;
}

interface SavedRcRace {
  active: Race | null;
  results: RcRaceResults | null;
  /** Older snapshots stored balances on the race instead of the event. */
  coins?: Map<string, number>;
}

const NEUTRAL: RcInput = { throttle: 0, steer: 0 };
const MAX_CATCH_UP_MS = 300;
const BUMP_COOLDOWN = 650;
const GRID_OFFSETS = [0, -0.28, 0.28, -0.56, 0.56];

export class GroupRcRace {
  private race: Race | null = null;
  private lastResults: RcRaceResults | null = null;
  private inputs = new Map<string, RcInput & { at: number }>();

  constructor(
    private place: (id: string, floor: FloorId) => void,
    private profileForPlayer: (id: string) => string | undefined,
    private recordGame: RecordGame,
  ) {}

  prepare(id: string, scored: boolean): void {
    this.race = {
      id, scored, startsAt: 0, endsAt: 0, entries: new Map(),
    };
  }

  start(now: number): boolean {
    const race = this.race;
    if (!race || race.startsAt || !race.entries.size) return false;
    race.startsAt = now + RC_COUNTDOWN_MS;
    race.endsAt = race.startsAt + RC_ROUND_MS;
    return true;
  }

  join(id: string, player: PlayerState): void {
    const race = this.race;
    if (!race || race.entries.has(id)) return;
    const profileId = this.profileForPlayer(id);
    if (profileId && [...race.entries.values()].some((entry) => entry.profileId === profileId)) return;
    // Someone may have left the grid while the host was preparing.
    const occupied = new Set([...race.entries.values()].map(({ car }) => car.number));
    let index = 0;
    while (occupied.has(index + 1)) index++;
    const x = RC_GRID.x + Math.floor(index / GRID_OFFSETS.length) % 5 * 0.46;
    const z = RC_GRID.z + GRID_OFFSETS[index % GRID_OFFSETS.length];
    const grid = isWalkable(x, z, 0.15, RC_FLOOR) ? { x, z } : { x: RC_GRID.x, z: RC_GRID.z };
    race.entries.set(id, { returnFloor: player.floor, profileId, car: {
      id, name: player.name, number: index + 1, ...grid, heading: Math.PI / 2,
      speed: 0, steering: 0, slip: 0, lap: 0, gate: 0, bumps: 0, finishedAt: 0, retired: false,
    } });
    this.place(id, RC_FLOOR);
  }

  has(id: string): boolean {
    const car = this.race?.entries.get(id)?.car;
    return Boolean(car && !car.retired);
  }

  bindProfile(id: string, profileId: string): void {
    const entry = this.race?.entries.get(id);
    if (entry) entry.profileId ??= profileId;
  }

  disconnect(id: string): void {
    this.inputs.delete(id);
  }

  leave(id: string): void {
    const race = this.race;
    const entry = race?.entries.get(id);
    if (!race || !entry || entry.car.retired) return;
    if (!race.startsAt) {
      race.entries.delete(id);
      return;
    }
    entry.car.retired = true;
    entry.car.speed = entry.car.slip = 0;
    this.inputs.delete(id);
    const entries = [...race.entries.values()];
    if (entries.every(({ car }) => car.retired || car.finishedAt)) {
      this.complete(entries.some(({ car }) => car.finishedAt) ? "completed" : "abandoned", Date.now());
    }
  }

  end(raceId: string): boolean {
    if (!this.race || this.race.id !== raceId || !this.race.startsAt) return false;
    this.complete("host-ended", Date.now());
    return true;
  }

  private complete(reason: RcRaceResults["reason"], now: number): void {
    const race = this.race;
    if (!race) return;
    let place = 0;
    const drivers = [...race.entries.values()].filter((entry) => entry.drove);
    const competitive = new Set(drivers.map(({ profileId, car }) => profileId ?? car.id)).size >= 2;
    const standings = this.standings(race).map((car) => {
      const finish = car.finishedAt ? ++place : null;
      return { id: car.id, name: car.name, place: finish,
        timeMs: car.finishedAt ? Math.round(car.finishedAt - race.startsAt) : null,
        laps: car.lap, bumps: car.bumps, withdrew: car.retired && car.finishedAt === 0 };
    });
    this.race = null;
    this.inputs.clear();
    const endedAt = Math.min(now, race.endsAt);
    const awards = competitive ? this.recordGame("rc-race", race.id, endedAt, race.scored === true,
      standings.flatMap((result) => {
        const entry = race.entries.get(result.id);
        if (!entry?.drove) return [];
        const status = result.withdrew ? "Withdrew" : result.timeMs === null ? "Did not finish" : "Finished";
        return [{
          id: result.id, profileId: entry.profileId, name: result.name, place: result.place, score: result.timeMs,
          detail: `${status} · ${result.laps}/${RC_LAPS} laps · ${result.bumps} ${result.bumps === 1 ? "bump" : "bumps"}`,
          performance: rcCleanPerformance(result.bumps),
        }];
      })) : null;
    this.lastResults = { id: race.id, endedAt, reason, competitive, scored: awards?.scored ?? false,
      standings: standings.map((row) => ({ ...row, coins: awards?.coins.get(row.id) ?? 0 })) };
    for (const [id, { car, returnFloor }] of race.entries) {
      if (!car.retired) this.place(id, returnFloor);
    }
  }

  handle(id: string, action: GroupRcAction, now: number): void {
    const race = this.race;
    const entry = race?.entries.get(id);
    if (!race || !entry || entry.car.retired || action?.raceId !== race.id) return;
    const { car } = entry;
    if (action.action === "drive" && now >= race.startsAt && now < race.endsAt && !car.finishedAt &&
      Number.isFinite(action.throttle) && Math.abs(action.throttle) <= 1 &&
      Number.isFinite(action.steer) && Math.abs(action.steer) <= 1) {
      // Integrate only this driver's previous controls up to the input edge.
      // Other cars advance together at broadcast time.
      this.advance(entry, now);
      if (car.finishedAt) return;
      this.inputs.set(id, { throttle: action.throttle, steer: action.steer, at: now });
      car.driveAck = action.inputAt !== undefined && Number.isFinite(action.inputAt)
        ? { inputAt: action.inputAt, simulatedMs: 0 } : undefined;
    }
  }

  tick(now: number): void {
    const race = this.race;
    if (!race?.startsAt || now < race.startsAt) return;
    if (race.resultsUntil) {
      this.complete(now >= race.endsAt ? "time-limit" : "completed", now);
      return;
    }
    const end = Math.min(now, race.endsAt);
    for (const entry of race.entries.values()) this.advance(entry, end);
    if (now >= race.endsAt) this.complete("time-limit", now);
    else if ([...race.entries.values()].every(({ car }) => car.retired || car.finishedAt)) this.complete("completed", now);
  }

  private advance(entry: Entry, end: number) {
    const { car } = entry;
    if (car.retired || car.finishedAt) return;
    const input = this.inputs.get(car.id);
    const previous = entry.steppedAt ?? end;
    entry.steppedAt = end;
    if ((!input && !car.speed) || end <= previous) return;

    // Subdivide for wall collisions, discarding idle time after an interruption.
    let at = Math.max(previous, end - MAX_CATCH_UP_MS);
    if (car.driveAck) car.driveAck.simulatedMs += end - at;
    while (at < end) {
      const dt = Math.min(1000 / 60, end - at);
      const control = input && at - input.at < RC_INPUT_TIMEOUT_MS ? input : NEUTRAL;
      const { bumped, wheelTravel } = driveRcCar(car, control, dt / 1000);
      if (control.throttle && wheelTravel) entry.drove = true;
      if (bumped && at - (entry.lastBumpAt ?? 0) >= BUMP_COOLDOWN) {
        car.bumps++;
        entry.lastBumpAt = at;
      }
      at += dt;
      const gate = RC_CHECKPOINTS[car.gate] ?? RC_FINISH;
      if (Math.hypot(car.x - gate.x, car.z - gate.z) >= (gate === RC_FINISH ? RC_FINISH_REACH : RC_GATE_REACH)) continue;
      if (gate !== RC_FINISH) {
        car.gate++;
        continue;
      }
      car.gate = 0;
      if (++car.lap === RC_LAPS) {
        car.finishedAt = at;
        car.speed = car.slip = 0;
        this.inputs.delete(car.id);
        break;
      }
    }
    if (input && (end - input.at >= RC_INPUT_TIMEOUT_MS ||
        (!input.throttle && !input.steer && !car.speed && Math.abs(car.steering) < 0.001))) {
      this.inputs.delete(car.id);
    }
  }

  get needsMotionUpdate(): boolean {
    return this.inputs.size > 0 || Boolean(this.race && [...this.race.entries.values()].some(({ car }) =>
      !car.retired && !car.finishedAt && car.speed !== 0));
  }

  cancel() {
    this.race = null;
    this.inputs.clear();
  }

  get running(): boolean { return this.race !== null; }

  get deadline(): number {
    if (!this.race) return 0;
    const { startsAt, endsAt } = this.race;
    return Date.now() < startsAt ? startsAt : endsAt;
  }

  private phase(race: Race): GroupRcView["phase"] {
    return !race.startsAt ? "prepared" : Date.now() < race.startsAt ? "countdown" : "racing";
  }

  get summary(): GroupRcSummary | null {
    const race = this.race;
    if (!race) return null;
    const racers = [...race.entries.values()].map(({ car }) => car);
    return { id: race.id, phase: this.phase(race),
      racing: racers.filter((car) => !car.retired && !car.finishedAt).length,
      finished: racers.filter((car) => car.finishedAt).length };
  }

  get view(): GroupRcView | null {
    const race = this.race;
    if (!race) return null;
    const racers = this.standings(race).filter((car) => !car.retired || car.finishedAt);
    return { id: race.id, phase: this.phase(race), startsAt: race.startsAt, endsAt: race.endsAt, racers };
  }

  get results(): RcRaceResults | null {
    return this.lastResults;
  }

  private standings(race: Race): GroupRcRacer[] {
    const distanceToGate = (car: GroupRcRacer) => {
      const gate = RC_CHECKPOINTS[car.gate] ?? RC_FINISH;
      return Math.hypot(car.x - gate.x, car.z - gate.z);
    };
    return [...race.entries.values()].map(({ car }) => car)
      .sort((a, b) => Number(Boolean(b.finishedAt)) - Number(Boolean(a.finishedAt)) ||
      a.finishedAt - b.finishedAt ||
      b.lap - a.lap || b.gate - a.gate || distanceToGate(a) - distanceToGate(b) || a.number - b.number);
  }

  serialize(): SavedRcRace {
    return { active: this.race, results: this.lastResults };
  }

  restore(saved: SavedRcRace | Race | null = null): Map<string, number> | undefined {
    let legacyCoins: Map<string, number> | undefined;
    if (saved && "active" in saved) {
      this.race = saved.active;
      this.lastResults = saved.results;
      legacyCoins = saved.coins;
    } else {
      this.race = saved;
    }
    for (const entry of this.race?.entries.values() ?? []) {
      const { car } = entry;
      delete entry.steppedAt;
      entry.drove ??= Boolean(car.lap || car.gate || car.speed);
      car.speed = car.slip = 0;
      car.bumps ??= 0;
      delete car.driveAck;
    }
    return legacyCoins;
  }
}
