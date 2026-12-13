import type { FloorId } from "../../shared/constants";
import { isWalkable } from "../../shared/world";
import {
  RC_CHECKPOINTS, RC_COUNTDOWN_MS, RC_FINISH, RC_FINISH_REACH, RC_FLOOR,
  RC_GATE_REACH, RC_GRID, RC_LAPS, RC_ROUND_MS, driveRcCar, rcCleanPerformance,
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
const INPUT_TIMEOUT = 300;
const BUMP_COOLDOWN = 650;
const GRID_OFFSETS = [0, -0.28, 0.28, -0.56, 0.56];

export class GroupRcRace {
  private race: Race | null = null;
  private lastResults: RcRaceResults | null = null;
  private inputs = new Map<string, RcInput & { at: number }>();
  private lastStepAt = 0;

  constructor(
    private place: (id: string, floor: FloorId) => void,
    private profileForPlayer: (id: string) => string | undefined,
    private recordGame: RecordGame,
  ) {}

  start(players: ReadonlyMap<string, PlayerState>, scored: boolean, now = Date.now()): boolean {
    if (this.race || ![...players.values()].some((player) => player.connected)) return false;
    const startsAt = now + RC_COUNTDOWN_MS;
    this.race = { id: crypto.randomUUID(), scored, startsAt, endsAt: startsAt + RC_ROUND_MS, entries: new Map() };
    this.lastStepAt = startsAt;
    for (const [id, player] of players) if (player.connected) this.join(id, player);
    return true;
  }

  join(id: string, player: PlayerState): void {
    const race = this.race;
    if (!race || race.entries.has(id)) return;
    const profileId = this.profileForPlayer(id);
    if (profileId && [...race.entries.values()].some((entry) => entry.profileId === profileId)) return;
    const index = race.entries.size;
    const x = RC_GRID.x + Math.floor(index / GRID_OFFSETS.length) % 2 * 0.42;
    const z = RC_GRID.z + GRID_OFFSETS[index % GRID_OFFSETS.length];
    const grid = isWalkable(x, z, 0.15, RC_FLOOR) ? { x, z } : { x: RC_GRID.x, z: RC_GRID.z };
    race.entries.set(id, { returnFloor: player.floor, profileId, car: {
      id, name: player.name, number: index + 1, ...grid, heading: Math.PI / 2,
      speed: 0, steering: 0, lap: 0, gate: 0, bumps: 0, finishedAt: 0, retired: false,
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

  leave(id: string, returnToOffice: boolean): void {
    const race = this.race;
    const entry = race?.entries.get(id);
    if (!race || !entry || entry.car.retired) return;
    entry.car.retired = true;
    entry.car.speed = 0;
    this.inputs.delete(id);
    if (returnToOffice) this.place(id, entry.returnFloor);
    const entries = [...race.entries.values()];
    if (entries.every(({ car }) => car.retired || car.finishedAt)) {
      this.complete(entries.some(({ car }) => car.finishedAt) ? "completed" : "abandoned", Date.now());
    }
  }

  end(raceId: string): boolean {
    if (!this.race || this.race.id !== raceId) return false;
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
    const car = race?.entries.get(id)?.car;
    if (!race || !car || car.retired || action?.raceId !== race.id) return;
    if (action.action === "leave") {
      this.leave(id, true);
    } else if (action.action === "drive" && now >= race.startsAt && now < race.endsAt && !car.finishedAt &&
      Number.isFinite(action.throttle) && Math.abs(action.throttle) <= 1 &&
      Number.isFinite(action.steer) && Math.abs(action.steer) <= 1) {
      this.inputs.set(id, { throttle: action.throttle, steer: action.steer, at: now });
      car.driveAck = action.inputAt !== undefined && Number.isFinite(action.inputAt)
        ? { inputAt: action.inputAt, simulatedMs: 0 } : undefined;
    }
  }

  tick(now: number): void {
    const race = this.race;
    if (!race || now < race.startsAt) return;
    if (race.resultsUntil) {
      this.complete(now >= race.endsAt ? "time-limit" : "completed", now);
      return;
    }
    const end = Math.min(now, race.endsAt);
    // Subdivide wall-clock time for wall collisions. Discard idle time beyond
    // the input timeout instead of simulating a long pause after a disconnect.
    let at = Math.max(this.lastStepAt, end - INPUT_TIMEOUT);
    if (at < end) {
      const driving = [...race.entries.values()].filter(({ car }) =>
        !car.retired && !car.finishedAt && (car.speed !== 0 || this.inputs.has(car.id)));
      while (at < end) {
        const dt = Math.min(1000 / 60, end - at);
        for (const entry of driving) {
          const { car } = entry;
          if (car.finishedAt) continue;
          const input = this.inputs.get(car.id);
          const control = input && at - input.at <= INPUT_TIMEOUT ? input : NEUTRAL;
          const { bumped, wheelTravel } = driveRcCar(car, control, dt / 1000);
          if (control.throttle && wheelTravel) entry.drove = true;
          if (bumped && at - (entry.lastBumpAt ?? 0) >= BUMP_COOLDOWN) {
            car.bumps++;
            entry.lastBumpAt = at;
          }
          const gate = RC_CHECKPOINTS[car.gate] ?? RC_FINISH;
          if (Math.hypot(car.x - gate.x, car.z - gate.z) >= (gate === RC_FINISH ? RC_FINISH_REACH : RC_GATE_REACH)) continue;
          if (gate !== RC_FINISH) {
            car.gate++;
            continue;
          }
          car.gate = 0;
          if (++car.lap === RC_LAPS) {
            car.finishedAt = at + dt;
            car.speed = 0;
            this.inputs.delete(car.id);
          }
        }
        at += dt;
      }
      for (const { car } of driving) {
        if (car.driveAck) car.driveAck.simulatedMs += end - this.lastStepAt;
      }
      this.lastStepAt = end;
      for (const [id, input] of this.inputs) if (end - input.at > INPUT_TIMEOUT) this.inputs.delete(id);
    }
    if (now >= race.endsAt) this.complete("time-limit", now);
    else if ([...race.entries.values()].every(({ car }) => car.retired || car.finishedAt)) this.complete("completed", now);
  }

  get needsMotionUpdate(): boolean {
    return this.inputs.size > 0 || Boolean(this.race && [...this.race.entries.values()].some(({ car }) =>
      !car.retired && !car.finishedAt && car.speed !== 0));
  }

  get running(): boolean { return this.race !== null; }

  get deadline(): number {
    if (!this.race) return 0;
    const { startsAt, endsAt } = this.race;
    return Date.now() < startsAt ? startsAt : endsAt;
  }

  private phase(race: Race): GroupRcView["phase"] {
    return Date.now() < race.startsAt ? "countdown" : "racing";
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
    this.lastStepAt = Math.max(Date.now(), this.race?.startsAt ?? 0);
    for (const entry of this.race?.entries.values() ?? []) {
      const { car } = entry;
      entry.drove ??= Boolean(car.lap || car.gate || car.speed);
      car.speed = 0;
      car.bumps ??= 0;
      delete car.driveAck;
    }
    return legacyCoins;
  }
}
