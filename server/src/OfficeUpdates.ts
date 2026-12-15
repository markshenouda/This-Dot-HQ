import { type FloorId } from "../../shared/constants";
import type { OfficeDelta, OfficeView, OfficeWorld, PlayerMotion } from "../../shared/protocol";
import { rcFrame, type GroupRcView } from "../../shared/rcRace";

/** Compare once per broadcast. The live game mutates nested world state in place. */
export class OfficeUpdates {
  private players = new Map<string, { floor: FloorId; profile: string; motion: PlayerMotion }>();
  private readonly sections = new Map<keyof OfficeWorld, string>();
  private eventStandings?: OfficeWorld["eventStandings"];
  private raceId?: string;
  private readonly grid = new Map<number, string>();

  private sameGrid(race: GroupRcView | null) {
    if (race && race.id === this.raceId && this.grid.size === race.racers.length &&
        race.racers.every(car => this.grid.get(car.number) === car.id)) return true;
    this.raceId = race?.id;
    this.grid.clear();
    for (const car of race?.racers ?? []) this.grid.set(car.number, car.id);
    return false;
  }

  collect(view: OfficeView) {
    const { players, serverTime, ...sections } = view;
    const delta: OfficeDelta = { serverTime };
    const motionByFloor = new Map<FloorId, PlayerMotion[]>();
    const arrivals = new Set<FloorId>();
    const next = new Map<string, { floor: FloorId; profile: string; motion: PlayerMotion }>();

    for (const player of players) {
      const { id, x, y, dir, moving, ...profile } = player;
      const motion = { id, x, y, dir, moving };
      const record = { floor: player.floor, profile: JSON.stringify(profile), motion };
      const previous = this.players.get(id);
      next.set(id, record);
      if (!previous || previous.profile !== record.profile) {
        (delta.players ??= []).push(player);
        if (previous && previous.floor !== record.floor) arrivals.add(record.floor);
      } else if (x !== previous.motion.x || y !== previous.motion.y ||
        dir !== previous.motion.dir || moving !== previous.motion.moving) {
        const floorMotion = motionByFloor.get(player.floor) ?? [];
        floorMotion.push(motion);
        motionByFloor.set(player.floor, floorMotion);
      }
    }

    for (const id of this.players.keys()) {
      if (!next.has(id)) (delta.removed ??= []).push(id);
    }
    if (arrivals.size) {
      // Arrivals have not received previous movement on their destination floor.
      for (const floor of arrivals) motionByFloor.set(floor, []);
      for (const { floor, motion } of next.values()) {
        if (arrivals.has(floor)) motionByFloor.get(floor)!.push(motion);
      }
    }
    this.players = next;

    for (const key of Object.keys(sections) as Array<keyof OfficeWorld>) {
      if (key === "serverRoom" || key === "operator" || key === "mainframe" || key === "dotOS") continue;
      if (key === "eventStandings") {
        // The standings view stays immutable between finished games and profile changes.
        if (this.eventStandings !== sections.eventStandings) {
          this.eventStandings = sections.eventStandings;
          (delta.world ??= {}).eventStandings = sections.eventStandings;
        }
        continue;
      }
      this.collectSection(delta, sections, key);
    }
    // A join, withdrawal or new race needs a fresh roster, even if the number
    // of cars didn't change. Older clients still receive the full race.
    let compact: OfficeDelta | undefined;
    if (this.sameGrid(view.rcRace) && delta.world?.rcRace) {
      const { rcRace, ...rest } = delta.world;
      compact = { ...delta, world: Object.keys(rest).length ? rest : undefined, rcFrame: rcFrame(rcRace) };
    }
    return { delta, compact, motionByFloor };
  }

  private collectSection<Key extends keyof OfficeWorld>(delta: OfficeDelta, sections: OfficeWorld, key: Key): void {
    const value = sections[key];
    const signature = JSON.stringify(value);
    if (this.sections.get(key) === signature) return;
    this.sections.set(key, signature);
    (delta.world ??= {})[key] = value;
  }
}
