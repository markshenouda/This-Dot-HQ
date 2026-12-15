import { BOARD_CAPACITY } from "../../shared/activities";
import { PUBLIC_OFFICE_FLOOR_IDS, type FloorId } from "../../shared/constants";
import { type BuildingStatus } from "../../shared/dotOS";
import { mainframePort } from "../../shared/mainframe";
import type { BoardNote, DotAward, DotNetView, OfficeNotice, PlayerView } from "../../shared/protocol";
import type { Blackout } from "../../shared/blackout";
import { queueSystemWork, type MainframeState } from "./Mainframe";

type Directory = ReadonlyMap<string, Pick<PlayerView, "name" | "floor" | "seatId" | "usingComputer" | "connected" | "security">>;
type Outage = Pick<Blackout, "runId" | "phase" | "startedAt">;
type Announcement = Pick<OfficeNotice, "id" | "text">;

export const BUILDING_SERVICES = ["whiteboard", "dotnet", "elevator", "announcements", "access"] as const;

/** Protected SYSTEM data. OPS shutdown, tape restore and service commands
 * cannot alter the published board or put the building into incident mode. */
export interface BuildingSystem {
  board: BoardNote[];
  published: number;
  pageReads: number;
  cacheHits: number;
  trips: number;
  lastRoute: string | null;
  grants: number;
  denials: number;
  announcements: number;
  notice: OfficeNotice | null;
  incident: {
    runId: string;
    cachedAt: number;
    snapshot: DotNetView;
    queue: BoardNote[];
    announcement?: Announcement;
  } | null;
}

export function createBuilding(board: BoardNote[] = []): BuildingSystem {
  return {
    board: board.slice(-BOARD_CAPACITY), published: board.length, pageReads: 0, cacheHits: 0, incident: null,
    trips: 0, lastRoute: null, grants: 0, denials: 0, announcements: 0, notice: null,
  };
}

export function buildingStatus(system: BuildingSystem): BuildingStatus {
  return {
    mode: system.incident ? "blackout" : "normal",
    cachedAt: system.incident?.cachedAt ?? null, queued: system.incident?.queue.length ?? 0,
    published: system.published, pageReads: system.pageReads, cacheHits: system.cacheHits,
    trips: system.trips, grants: system.grants, denials: system.denials,
    announcements: system.announcements, announcementQueued: !!system.incident?.announcement,
  };
}

/** Blackout never changes lift service. B1 authentication happens at boarding. */
export function checkAccess(system: BuildingSystem, machine: MainframeState, verified: boolean, destination?: FloorId) {
  const allowed = verified;
  queueSystemWork(machine, 1);
  if (allowed) system.grants++;
  else system.denials++;
  return allowed;
}

/** Called after physical boarding and landing checks, never for host moves. */
export function dispatchElevator(system: BuildingSystem, machine: MainframeState, verified: boolean, from: FloorId, to: FloorId) {
  if (!checkAccess(system, machine, verified, to)) return null;
  queueSystemWork(machine, 2);
  system.trips++;
  // Redact before storing the route, including the return leg.
  system.lastRoute = `${mainframePort(from)} → ${mainframePort(to)}`;
  return { destination: to, route: system.lastRoute };
}

function broadcast(system: BuildingSystem, machine: MainframeState, message: Announcement, now: number) {
  system.notice = { ...message, until: now + 60_000 };
  system.announcements++;
  queueSystemWork(machine, 2);
}

/** One live banner and one pending notice. Only a host can use the priority channel. */
export function announce(system: BuildingSystem, machine: MainframeState, message: Announcement, now: number, priority: boolean) {
  if (system.incident && !priority) {
    if (system.incident.announcement) return "full";
    system.incident.announcement = message;
    queueSystemWork(machine, 1);
    return "queued";
  }
  broadcast(system, machine, message, now);
  return "sent";
}

function directory(players: Directory, awards: DotAward[]): DotNetView {
  const people: DotNetView["people"] = [];
  for (const [id, player] of players) {
    if (!player.connected || (player.security && !player.security.escort)) continue;
    people.push({
      id, name: player.name, floor: PUBLIC_OFFICE_FLOOR_IDS.find((id) => id === player.floor) ?? null,
      seated: !!player.seatId, usingComputer: player.usingComputer,
    });
  }
  return { people, awards: awards.map((award) => ({ ...award })) };
}

/** Computing a broadcast is side-effect free. Only actual page requests count. */
export function dotNetView(system: BuildingSystem, players: Directory, awards: DotAward[]) {
  for (const player of players.values()) {
    if (player.connected && player.usingComputer) return system.incident?.snapshot ?? directory(players, awards);
  }
  return null;
}

export function readPage(system: BuildingSystem, machine: MainframeState) {
  system.pageReads++;
  if (system.incident) system.cacheHits++;
  else queueSystemWork(machine, 1);
}

function publish(system: BuildingSystem, machine: MainframeState, note: BoardNote) {
  if (system.board.length >= BOARD_CAPACITY) system.board.shift();
  system.board.push(note);
  system.published++;
  queueSystemWork(machine, 2); // journal write and feed update
}

export function postNote(system: BuildingSystem, machine: MainframeState, note: BoardNote) {
  if (!system.incident) {
    publish(system, machine, note);
    return "published";
  }
  // Every accepted draft must fit on the board when the queue drains.
  if (system.incident.queue.length >= BOARD_CAPACITY) return "full";
  system.incident.queue.push(note);
  return "queued";
}

/** The host's physical blackout is the only source of service disruption. Reconcile
 * on transitions and restore so an expired or replaced run cannot strand posts. */
export function syncBuilding(system: BuildingSystem, machine: MainframeState, blackout: Outage,
  players: Directory, awards: DotAward[], now: number): string | null {
  const active = blackout.phase === "briefing" || blackout.phase === "running";
  const incident = system.incident;
  if (incident && active && incident.runId === blackout.runId) return null;
  if (incident) {
    for (const note of incident.queue) publish(system, machine, note);
    if (incident.announcement) broadcast(system, machine, incident.announcement, now);
    system.incident = null;
  }
  if (active) {
    system.incident = { runId: blackout.runId, cachedAt: blackout.startedAt, snapshot: directory(players, awards), queue: [] };
    return "B1 blackout · DotNet cached · queues open · all stops live";
  }
  return incident ? `Building live · replayed ${incident.queue.length} whiteboard posts${incident.announcement ? " · announcement sent" : ""}` : null;
}

export function serviceReport(system: BuildingSystem) {
  const modes = { whiteboard: "queueing", dotnet: "cached", elevator: "running", announcements: "priority only", access: "running" };
  return BUILDING_SERVICES.map((name) =>
    `${name.padEnd(14)}${system.incident ? modes[name] : "running"} · SYSTEM`).join("\n");
}

export function buildingReport(system: BuildingSystem) {
  const status = buildingStatus(system);
  return [
    "SYSTEM  Protected building services",
    serviceReport(system),
    `Board      ${system.board.length}/${BOARD_CAPACITY} visible · ${status.published} published · ${status.queued} queued`,
    `DotNet     ${status.pageReads} page read${status.pageReads === 1 ? "" : "s"} · ${status.cacheHits} cache hit${status.cacheHits === 1 ? "" : "s"}`,
    `Elevator   ${status.trips} trip${status.trips === 1 ? "" : "s"} · last route ${system.lastRoute ?? "none"}`,
    `Access     ${status.grants} granted · ${status.denials} denied`,
    `Notices    ${status.announcements} sent · ${status.announcementQueued ? "1 queued" : "0 queued"}`,
    status.cachedAt === null ? "Live · only a host-started B1 blackout interrupts service."
      : "B1 blackout · queued posts and announcements publish on recovery.",
  ].join("\n");
}
