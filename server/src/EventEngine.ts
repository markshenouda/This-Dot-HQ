import {
  WATER_COOLDOWN_MS,
  WATER_DRINK_MS,
  EMOTE_MS,
  EMOTES,
  BASEMENT_FLOOR,
  GROUND_FLOOR,
  MAX_NET_SPEED,
  PLAYER_RADIUS,
  DIRECTIONS,
  floorLabel,
  isFloorId,
  isPreset,
  type Direction,
  type EmoteId,
  type FloorId,
} from "../../shared/constants";
import {
  CARD_TABLE,
  ELEVATOR,
  SEAT_RADIUS,
  SPAWNS,
  distance,
  isWalkable,
  isCardTableSeat,
  seatById,
  stationById,
  type SeatDef,
  type StationDef,
} from "../../shared/world";
import { BOARD_NOTE_LIMIT } from "../../shared/activities";
import { GAME_STATIONS, isGameStation } from "../../shared/soloGames";
import {
  ACTIVE_MS,
  HEARTBEAT_TIMEOUT_MS,
  HOSTED_GAME_MIN_PLAYERS,
  EVENT_NAME,
  type AdminPlayer,
  type AdminSnapshot,
  type AdminView,
  type EventStats,
  type HostedGameId,
  type HostedGameLobby,
} from "../../shared/event";
import type {
  BoardNotePayload,
  ComputerPayload,
  ElevatorPayload,
  EmotePayload,
  InteractPayload,
  InteractRejectedPayload,
  JoinOptions,
  MovePayload,
  OfficeView,
  ToastTone,
} from "../../shared/protocol";
import { OfficeState, PlayerState } from "./state";
import { readAppearance } from "../../shared/avatar";
import { OUTFIT_COLORS } from "../../shared/avatar";
import { createKitchen } from "../../shared/food";
import { Kitchen } from "./Kitchen";
import { createMaintenance, createPlayerMaintenance } from "../../shared/maintenance";
import { createIncidentState } from "../../shared/incident";
import { Maintenance } from "./Maintenance";
import { createMainframe, MAINFRAME_STEP_MS, measureLoad, readMainframe, type MainframeState } from "./Mainframe";
import { nearOperations } from "../../shared/serverLayout";
import { advanceSystem, createDotOS, dotOSView, serverRoomView, logOS, partitionLoad, type DotOS } from "./DotOS";
import { announce, buildingStatus, checkAccess, createBuilding, dispatchElevator, dotNetView, postNote, readPage, syncBuilding } from "./Building";
import { record as incidentRecord } from "./Incident";
import { B1_PASSWORD, BlackoutRace, execute, updateSession, type Session } from "./Blackout";
import { commitLog, advanceCluster, createCluster, operate, sample } from "./Operations";
import type { HostBlackout, Blackout, Cluster } from "../../shared/blackout";
import { EQUIPMENT } from "../../shared/serverRoom";
import { CardGames } from "./CardGames";
import { CARD_EVENT_TITLE, LONG_TABLE_TITLE, cardEventTitle, type CardEventFormat } from "../../shared/cardGames";
import { DUEL_TITLE, type DuelSettings } from "../../shared/duel";
import { EVENT_GAMES } from "../../shared/eventStandings";
import { CREATURE_IDS, CREATURES, createCreature, ridingCreature, type CreatureId } from "../../shared/creatures";
import {
  CAMEL_CROSSING,
  PERSONAL_MOUNT,
  PERSONAL_MOUNT_MOVEMENT,
  PERSONAL_MOUNT_SADDLES,
  PERSONAL_MOUNTS,
  isPersonalMountKind,
  isPersonalMountSource,
  isPersonalMountVisible,
  personalMountDirection,
  personalMountHome,
  personalMountKey,
  personalMountLabel,
  personalMountPose,
  safePersonalMountSpot,
  type PersonalMountAction,
  type PersonalMountKind,
  type PersonalMountSource,
  type PersonalMountState,
} from "../../shared/personalMounts";
import { PaperPlanes } from "./PaperPlanes";
import { DanceOff } from "./DanceOff";
import { PhotoBooth } from "./PhotoBooth";
import { PHOTO_BOOTH } from "../../shared/photoBooth";
import { GroupRcRace } from "./GroupRcRace";
import { EventStandings, type RecordGame } from "./EventStandings";
import { BasketballShootout } from "./BasketballShootout";
import { SHOOTOUT_ID } from "../../shared/basketball";
import { GroupSwagSprint } from "./GroupSwagSprint";
import { GROUP_SWAG_PANEL } from "../../shared/swagSprint";
import { GOLF_ID, GOLF_TITLE, GROUP_GOLF_PANEL } from "../../shared/deskGolf";
import { GroupDeskGolf } from "./GroupDeskGolf";

const GAME_INPUTS = new Set(["cards", "dance-off", "plane:throw", "maintenance",
  "rc-race", SHOOTOUT_ID, GROUP_SWAG_PANEL, GROUP_GOLF_PANEL]);
const GAME_ACTIVITIES = new Set(["Dance-off", ...GAME_STATIONS.values()]);

export interface Client {
  sessionId: string;
  send(type: string, payload: unknown): void;
}
interface Presence {
  joinedAt: number;
  lastActiveAt: number;
  lastSeenAt: number;
  /** When the player became away. Zero while they are connected. */
  awayAt: number;
  /** A page close is waiting for a short refresh grace before removal. */
  exitAt: number;
  activity: string;
  beforeGame?: Pick<PlayerState, "floor" | "x" | "y" | "dir">;
  atConsole?: boolean;
  root?: boolean;
  b1Reply?: string;
}
export interface EventTransport {
  cardsChanged(id: string): void;
  send(id: string, type: string, payload: unknown): void;
  broadcast(type: string, payload: unknown): void;
}
const CREATURE_HOME_VERSION = 1;
const PHONE_LINES = [
  "Try Cup Catch at the water cooler on Floor 1.",
  "Try basketball or Desk Golf in the lounge on Floor 3.",
  "Try Sticker Flick in the Swag Store on Floor 2.",
];
function cleanName(value: unknown): string {
  if (typeof value !== "string") return "Guest";
  const name = value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")[0]
    .slice(0, 18);
  return name.length >= 2 ? name : "Guest";
}
function cleanBoardNote(value: unknown): string {
  return typeof value === "string"
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, BOARD_NOTE_LIMIT)
    : "";
}
function cleanNotice(value: unknown): string {
  return typeof value === "string"
    ? value
        .replace(/[\u0000-\u001f\u007f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 160)
    : "";
}
function isDirection(value: unknown): value is Direction {
  return (
    typeof value === "string" &&
    (DIRECTIONS as readonly string[]).includes(value)
  );
}
function isEmote(value: unknown): value is EmoteId {
  return (
    typeof value === "string" && (EMOTES as readonly string[]).includes(value)
  );
}

/** The single event's authoritative gameplay and attendance state. */
export class EventEngine {
  readonly state = new OfficeState();
  readonly eventStandings = new EventStandings();
  private profileIds = new Map<string, string>();
  private recordGame: RecordGame = (game, roundId, endedAt, scored, results) => {
    return this.eventStandings.record(game, roundId, endedAt, scored, results.flatMap(({ id, profileId, ...result }) => {
      const profile = profileId ?? this.profileIds.get(id);
      return profile ? [{ ...result, id, profileId: profile }] : [];
    }));
  };
  private kitchen = new Kitchen(this.state, (id, text) => this.toast(this.client(id), text));
  private maintenance = new Maintenance(this.state, (id, text) => this.toast(this.client(id), text));
  private mainframe = createMainframe(Date.now());
  private dotOS = createDotOS(this.mainframe.sampledAt);
  readonly blackout = new BlackoutRace();
  private cluster = createCluster(this.mainframe.sampledAt);
  readonly cards = new CardGames(
    () => this.state.players,
    id => this.transport.cardsChanged(id),
    (id, text) => this.toast(this.client(id), text, "warn"),
    this.recordGame,
    (id, floor) => this.relocate(id, floor),
    (id) => this.profileIds.get(id),
    () => this.eventStandings.takeArmed("dot-clash"),
  );
  private paperPlanes = new PaperPlanes(
    this.state,
    (plane) => this.broadcast("plane:launched", plane),
    (impact) => this.broadcast("plane:impact", impact),
    (id, text) => this.toast(this.client(id), text),
  );
  private danceOff = new DanceOff(this.state, (id, text) => this.toast(this.client(id), text), this.recordGame,
    () => this.eventStandings.takeArmed("dance-off"),
    (id) => this.awardPersonalMount(id, "unicorn", "dance-off"));
  private photoBooth = new PhotoBooth(
    this.state,
    (id, photo) => this.transport.send(id, "photo-booth:photo", photo),
    (id, text) => this.toast(this.client(id), text, "warn"),
  );
  readonly rcRace = new GroupRcRace(
    (id, floor) => this.relocate(id, floor), (id) => this.profileIds.get(id), this.recordGame,
  );
  readonly shootout = new BasketballShootout(
    (id, floor) => this.relocate(id, floor), (id) => this.profileIds.get(id), this.recordGame,
  );
  readonly swagSprint = new GroupSwagSprint(
    (id, floor) => this.relocate(id, floor), (id) => this.profileIds.get(id), this.recordGame,
  );
  readonly golf = new GroupDeskGolf(
    (id, floor) => this.relocate(id, floor), (id) => this.profileIds.get(id), this.recordGame,
  );
  private sessions = new Map<string, string>();
  private presence = new Map<string, Presence>();
  private waitingGame: HostedGameLobby | null = null;
  private peak = 0;
  private lastEmoteAt = new Map<string, number>();
  private lastWaterAt = new Map<string, number>();
  private waterUntil = new Map<string, number>();
  private lastMove = new Map<string, { x: number; y: number; at: number }>();
  private chairApproaches = new Map<string, { x: number; y: number }>();
  private lastBoardAt = new Map<string, number>();

  constructor(
    readonly capacity: number,
    private transport: EventTransport,
  ) {}
  private client(id: string): Client {
    return {
      sessionId: id,
      send: (type, payload) => this.transport.send(id, type, payload),
    };
  }
  private broadcast(type: string, payload: unknown) {
    this.transport.broadcast(type, payload);
  }

  private hostedActivity(id: string): string | null {
    if (this.rcRace.has(id)) return "Group RC race";
    if (this.shootout.has(id)) return "Basketball Shootout";
    if (this.swagSprint.has(id)) return "Swag Box Sprint";
    if (this.golf.has(id)) return GOLF_TITLE;
    if (this.cards.inDuel(id)) return DUEL_TITLE;
    if (this.cards.inEvent(id)) return this.cards.inLongTable(id) ? LONG_TABLE_TITLE : CARD_EVENT_TITLE;
    return null;
  }

  get hostedGameRunning(): boolean {
    return this.blackout.active || this.rcRace.running || this.shootout.running ||
      this.swagSprint.running || this.cards.eventRunning || this.golf.running;
  }

  get hostedLobby(): HostedGameLobby | null {
    return this.waitingGame;
  }

  prepareHostedGame(game: HostedGameId, scored: boolean, format?: CardEventFormat, duel?: DuelSettings): HostedGameLobby | null {
    if (this.waitingGame || this.hostedGameRunning) return null;
    const resolvedFormat = game === "dot-bluff" ? format ?? "tables" : undefined;
    this.waitingGame = {
      id: crypto.randomUUID(),
      game,
      scored: scored && this.eventStandings.canScore(game),
      ...(resolvedFormat ? { format: resolvedFormat } : {}),
      ...(duel ? { duel } : {}),
      title: game === "dot-clash" ? DUEL_TITLE : game === "dot-bluff" ? cardEventTitle(resolvedFormat) : EVENT_GAMES[game],
    };
    for (const player of this.state.players.values()) player.moving = false;
    return this.waitingGame;
  }

  startHostedGame(lobbyId: string): boolean {
    const lobby = this.waitingGame;
    if (!lobby || lobby.id !== lobbyId || this.hostedGameRunning) return false;
    const { game, scored } = lobby;
    const players = this.state.players;
    const start = {
      "rc-race": () => this.rcRace.start(players, scored),
      [SHOOTOUT_ID]: () => this.shootout.start(players, scored),
      "swag-sprint": () => this.swagSprint.start(players, scored),
      "dot-bluff": () => this.cards.startEvent(scored, lobby.format ?? "tables"),
      "dot-clash": () => !!lobby.duel && this.cards.startDuel(scored, lobby.duel),
      [GOLF_ID]: () => this.golf.start(players, scored),
    } satisfies Record<HostedGameId, () => boolean>;
    // A failed Start or canceled waiting room must leave the current games intact.
    if (this.onlineCount() < HOSTED_GAME_MIN_PLAYERS[game] || (game === "dot-clash" && !lobby.duel)) return false;
    this.interruptGames();
    return start[game]();
  }

  cancelHostedGame(lobbyId: string): boolean {
    if (!this.waitingGame || this.waitingGame.id !== lobbyId) return false;
    this.waitingGame = null;
    return true;
  }

  announce(text: unknown, priority: boolean) {
    const clean = cleanNotice(text);
    if (!clean) return null;
    const now = Date.now();
    const result = announce(this.dotOS.system, this.mainframe, { id: crypto.randomUUID(), text: clean }, now, priority);
    if (result !== "full") logOS(this.dotOS, now, "SYS   Office announcement " + result);
    return result;
  }

  /** A closing page gets a short grace so a refresh can reconnect first. */
  markPageExit(id: string, graceMs = 5_000): boolean {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    if (!player || !presence) return false;
    this.disconnect(id);
    presence.exitAt = Date.now() + graceMs;
    return true;
  }

  gatherAtReception(): number {
    const now = Date.now();
    const connected = [...this.state.players].filter(([, player]) => player.connected);
    connected.forEach(([id], index) => {
      this.relocate(id, GROUND_FLOOR);
      const player = this.state.players.get(id);
      if (!player) return;
      const spawn = SPAWNS[index % SPAWNS.length];
      player.x = spawn.x;
      player.y = spawn.z;
      player.dir = "down";
      player.moving = false;
      player.relocationId = (player.relocationId ?? 0) + 1;
      this.lastMove.set(id, { x: player.x, y: player.y, at: now });
    });
    if (connected.length)
      this.broadcast("toast", { text: "The event host gathered everyone at reception.", tone: "info" });
    return connected.length;
  }

  controlBlackout(action: HostBlackout) {
    if (action.action === "trigger-blackout" && action.scored && !this.eventStandings.canScore("blackout")) return false;
    const now = Date.now();
    if (!this.blackout.host(action, now, this.recordGame, () => crypto.randomUUID())) return false;
    if (action.action === "trigger-blackout") this.interruptGames();
    if (action.action !== "extend-blackout") this.transition(now);
    return true;
  }

  private interruptGames() {
    // Clear the rounds before releasing players. A normal leave can settle
    // the last player's match, publish results and award coins.
    this.waitingGame = null;
    this.rcRace.cancel();
    this.shootout.cancel();
    this.swagSprint.cancel();
    this.golf.cancel();
    this.cards.cancelAll();
    this.danceOff.reset();
    for (const [id, player] of this.state.players) {
      const p = this.presence.get(id);
      if (!p) continue;
      if (p.beforeGame) {
        this.relocate(id, p.beforeGame.floor);
        continue;
      }
      this.paperPlanes.release(id);
      this.maintenance.release(id);
      if (isCardTableSeat(player.seatId)) this.standUp(id, player);
      if (GAME_ACTIVITIES.has(p.activity)) p.activity = "Exploring";
    }
  }

  private transition(now: number) {
    for (const [id,p] of this.presence) {
      p.root = false;
      p.b1Reply = "";
      const player = this.state.players.get(id);
      if (player?.floor === BASEMENT_FLOOR && player.connected && this.blackout.view.phase === "running")
        this.blackout.enter({ id:this.profileIds.get(id) ?? id, name:player.name });
    }
    this.syncBuilding(now);
  }

  private syncBuilding(now: number) {
    const event = syncBuilding(this.dotOS.system, this.mainframe, this.blackout.view,
      this.state.players, this.state.dots, now);
    if (event) logOS(this.dotOS, now, "SYS   " + event);
  }

  /** This projection is sent only to the socket owning the profile. */
  b1View(id: string, now = Date.now()) {
    const p = this.state.players.get(id), presence = this.presence.get(id);
    const empty = { operator:null, mainframe:null, dotOS:null, serverRoom:null };
    if (!p || p.floor !== BASEMENT_FLOOR || !presence) return empty;
    const session = this.blackout.session(this.profileIds.get(id) ?? id);
    if (this.blackout.active && !session) return empty;
    const os = session?.os ?? this.dotOS;
    const machine = session?.machine ?? this.mainframe;
    const c = session?.cluster ?? this.cluster;
    const reading = session ? updateSession(session,now) : this.machineReading();
    const authenticated = !!presence.root;
    const consoleOpen = authenticated && presence.atConsole;
    return {
      operator: { strip:authenticated && c.cabinet.door ? commitLog : undefined, authenticated, time:session?.time ?? null, cabinet:authenticated ? c.cabinet : null,
        cluster:consoleOpen ? c : null, reply:presence.b1Reply ?? "", hints:session?.hints ?? [] },
      serverRoom: serverRoomView(os,machine.hardware,reading),
      mainframe: consoleOpen ? reading : null,
      dotOS: consoleOpen ? dotOSView(os) : null,
    };
  }

  snapshotFor(id: string, snapshot = this.view()): OfficeView {
    const privateRoom = this.blackout.active && !this.blackout.view.scenario && this.state.players.get(id)?.floor === BASEMENT_FLOOR;
    const players = privateRoom ? snapshot.players.filter(p => p.id === id || p.floor !== BASEMENT_FLOOR) : snapshot.players;
    return { ...snapshot, players, ...this.b1View(id) };
  }

  /** Only authenticated, connected players standing at a console can read this projection. */
  consoleContext(id: string, runId: string) {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    const b = this.blackout.view;
    if (!player?.connected || player.floor !== BASEMENT_FLOOR || !presence?.root || !presence.atConsole ||
        !nearOperations(player.x, player.y, 0.4) || this.waitingGame || this.cards.seating || this.hostedActivity(id) ||
        player.seatId || player.drinking || player.eatingUntil || ridingCreature(this.state, id) ||
        this.personalMountFor(id) || b.runId !== runId || b.phase === "briefing") return;
    const entry = this.blackout.session(this.profileIds.get(id) ?? id);
    if (b.phase === "running" && (!entry || entry.time !== null || Date.now() >= b.endsAt)) return;
    const { operator, mainframe } = this.b1View(id);
    const os = entry?.os ?? this.dotOS;
    if (!operator?.cluster || !mainframe || os.phase !== "online") return;
    return { cluster: operator.cluster, os, mainframe, links: (entry?.machine ?? this.mainframe).hardware.networkLinks };
  }

  private handleB1(id: string, player: PlayerState, presence: Presence, type:string, payload:any) {
    const now = presence.lastSeenAt;
    const client = this.client(id);
    const physical = type === "b1" && payload?.action === "hardware";
    const deny = (error:string) => {
      if (type === "dot-os") client.send("dot-os:reply",{tab:payload?.tab===1?1:0,cwd:"/work",input:"",text:error,error:true});
      else if (payload?.action === "login") client.send("b1:access",{target:"root",ok:false,error});
      else presence.b1Reply = error;
    };
    if (player.floor !== BASEMENT_FLOOR || this.waitingGame || this.hostedActivity(id) ||
        player.seatId || player.drinking || player.eatingUntil || ridingCreature(this.state,id) || this.personalMountFor(id))
      return deny("Use the B1 console on foot.");
    if (this.blackout.view.phase === "briefing" || (payload?.runId ?? "") !== this.blackout.view.runId)
      return deny("Session changed. Reopen this console.");
    if (!physical && (!presence.atConsole || !nearOperations(player.x,player.y,0.4))) return deny("Move closer to Operations.");
    presence.lastActiveAt = now;
    if (type === "b1" && payload?.action === "login") {
      if (payload.user !== "root" || payload.password !== B1_PASSWORD) return deny("Incorrect user or password.");
      presence.root = true;
      presence.b1Reply = "";
      client.send("b1:access",{target:"root",ok:true});
      return;
    }
    if (!presence.root) return deny("Sign in as root at an Operations desk.");
    const actor = { id:this.profileIds.get(id) ?? id, name:player.name };
    const session = this.blackout.enter(actor);
    if (session && session.time !== null) return deny("Recovery recorded.");
    this.advanceMachine(now);
    const reading = session ? updateSession(session,now) : this.machineReading();
    const c = session?.cluster ?? this.cluster;
    const machine = session?.machine ?? this.mainframe;
    const os = session?.os ?? this.dotOS;
    if (physical) {
      const device = EQUIPMENT.find(d => d.label === payload.device);
      if (!device || distance(device.approachX,device.approachZ,player.x,player.y) > 1.1)
        return deny("Walk to the cabinet to operate it.");
      presence.b1Reply = operate(c,machine,payload);
      if (presence.b1Reply.endsWith("changed")) incidentRecord(c,player.name,presence.b1Reply);
      return;
    }
    if (type === "b1" && payload?.action !== "execute") return;
    const command = type === "dot-os" ? payload : {cwd:"/work",line:payload.command};
    const reply = execute(c,os,machine,reading,actor,command,now,session?.hints ?? [],this.dotOS.system);
    if (reply.verified && session) this.blackout.verify(session,now);
    if (type === "dot-os") client.send("dot-os:reply",{...reply,tab:payload?.tab===1?1:0});
    else presence.b1Reply = reply.text;
    if (session?.time != null) {
      if (this.blackout.team) {
        this.blackout.finish(now,this.recordGame);
        this.transition(now);
      }
      return "blackout-verified" as const;
    }
  }

  join(token: string | null, options: JoinOptions) {
    let id = token ? this.sessions.get(token) : undefined;
    if (!id || !this.state.players.has(id)) {
      if (this.state.players.size >= this.capacity)
        throw new Error("The event is full. Please try again shortly.");
      id ??= crypto.randomUUID();
      if (!token || !this.sessions.has(token)) token = crypto.randomUUID();
      this.sessions.set(token!, id);
      const player = new PlayerState();
      player.name = this.uniqueName(cleanName(options?.name));
      player.preset = isPreset(options?.preset) ? options.preset : "custom";
      player.appearance = readAppearance(options?.appearance);
      // Reserve places for concurrent joins, including guests whose socket
      // handshake is still in progress. Reuse holes left by departing guests.
      const occupants = [...this.state.players.values()].filter(p => p.floor === GROUND_FLOOR);
      const spawn = SPAWNS.find(point => occupants.every(p =>
        distance(point.x, point.z, p.x, p.y) >= PLAYER_RADIUS * 2)) ?? SPAWNS[occupants.length % SPAWNS.length];
      player.x = spawn.x;
      player.y = spawn.z;
      this.state.players.set(id, player);
      const now = Date.now();
      this.presence.set(id, {
        joinedAt: now,
        lastActiveAt: now,
        lastSeenAt: now,
        awayAt: 0,
        exitAt: 0,
        activity: "Exploring",
      });
    } else {
      // Re-entering through the editor applies the employee's latest choices.
      const player = this.state.players.get(id)!;
      player.name = this.uniqueName(cleanName(options?.name), id);
      player.preset = isPreset(options?.preset) ? options.preset : "custom";
      player.appearance = readAppearance(options?.appearance);
    }
    return { id, token: token! };
  }
  session(token: string | null): string | undefined {
    return token ? this.sessions.get(token) : undefined;
  }
  bindProfile(id: string, profileId: string): void {
    this.profileIds.set(id, profileId);
    this.rcRace.bindProfile(id, profileId);
    const player = this.state.players.get(id);
    if (player) this.eventStandings.register(profileId, player.name);
  }
  allowEntry(id: string, authenticatedProfile: string) {
    return checkAccess(this.dotOS.system, this.mainframe,
      this.state.players.has(id) && this.profileIds.get(id) === authenticatedProfile);
  }
  connect(id: string) {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    if (!player || !presence) return false;
    this.photoBooth.release(id);
    player.connected = true;
    presence.lastSeenAt = Date.now();
    presence.awayAt = 0;
    presence.exitAt = 0;
    this.rcRace.join(id, player);
    this.shootout.join(id, player);
    this.swagSprint.join(id, player);
    this.golf.join(id, player);
    this.lastMove.set(id, { x: player.x, y: player.y, at: Date.now() });
    this.peak = Math.max(this.peak, this.onlineCount());
    if (player.floor === BASEMENT_FLOOR) this.blackout.enter({id:this.profileIds.get(id) ?? id, name:player.name});
    this.transport.send(id, "welcome", { selfId: id });
    this.transport.send(id, "snapshot", this.snapshotFor(id));
    this.cards.publish();
    return true;
  }
  disconnect(id: string, leave = false) {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    if (!player || !presence) return;
    this.advanceMachine(Date.now());
    player.connected = false;
    presence.atConsole = false;
    player.moving = false;
    player.drinking = false;
    this.rcRace.disconnect(id);
    this.danceOff.release(id);
    this.photoBooth.release(id);
    this.paperPlanes.release(id);
    this.releaseCreature(id);
    this.releasePersonalMount(id);
    this.maintenance.release(id);
    // Keep card seats and private games during the existing reconnect grace period.
    if (leave || player.floor !== CARD_TABLE.floor || !isCardTableSeat(player.seatId)) {
      this.standUp(id, player);
    }
    presence.awayAt = Date.now();
    if (leave) this.removePlayer(id);
    else this.cards.publish();
  }
  reconcileConnections(active: ReadonlyMap<string, number>) {
    for (const [id, player] of this.state.players) {
      const lastSeenAt = active.get(id);
      if (lastSeenAt !== undefined) {
        const presence = this.presence.get(id)!;
        player.connected = true;
        presence.lastSeenAt = Math.max(presence.lastSeenAt, lastSeenAt);
        presence.awayAt = 0;
        presence.exitAt = 0;
      } else if (player.connected) this.disconnect(id);
    }
  }
  private removePlayer(id: string) {
    this.rcRace.leave(id);
    this.shootout.leave(id);
    this.swagSprint.leave(id);
    this.golf.leave(id);
    this.cards.leaveEvent(id);
    this.danceOff.release(id);
    this.photoBooth.release(id);
    this.paperPlanes.release(id, true);
    this.releaseCreature(id);
    this.releasePersonalMount(id);
    this.maintenance.release(id);
    this.kitchen.release(id);
    this.cards.remove(id);
    this.state.players.delete(id);
    for (const [token, playerId] of this.sessions)
      if (playerId === id) this.sessions.delete(token);
    this.presence.delete(id);
    this.lastMove.delete(id);
    this.lastWaterAt.delete(id);
    this.waterUntil.delete(id);
    this.lastEmoteAt.delete(id);
    this.chairApproaches.delete(id);
    this.lastBoardAt.delete(id);
  }
  handle(id: string, type: string, payload: any) {
    const player = this.state.players.get(id);
    const presence = this.presence.get(id);
    if (!player?.connected || !presence) return;
    presence.lastSeenAt = Date.now();
    const client = this.client(id);
    if (type === "ping") {
      const seq = typeof payload?.seq === "number" && Number.isFinite(payload.seq) ? payload.seq : undefined;
      const at = typeof payload?.at === "number" && Number.isFinite(payload.at) ? payload.at : undefined;
      client.send("pong", { serverTime: presence.lastSeenAt, seq, at });
      return;
    }
    // Dot Bluff assigns seats at the end of the countdown. No side games in the interim.
    if (this.cards.seating) return;
    if (type === "personal-mount" || type === "camel") {
      if (this.waitingGame || this.hostedActivity(id) || (this.blackout.active && payload?.action === "claim")) return;
      this.handlePersonalMount(client, player, payload);
      return;
    }
    if (type === "activity") {
      const activity = payload?.activity;
      if (this.blackout.active && isGameStation(activity)) return;
      presence.atConsole = activity === "server-console" && player.floor === BASEMENT_FLOOR;
      // Input updates repeat the active station. Only a new visit clears the display.
      if (!payload?.input && (presence.atConsole || activity === "rack-inspection")) presence.b1Reply = "";
      if (presence.atConsole) this.advanceMachine(presence.lastSeenAt);
      if (this.waitingGame) return;
      const riding = ridingCreature(this.state, id);
      const personal = this.personalMountFor(id);
      presence.activity = this.hostedActivity(id) ?? (
        this.danceOff.isDancing(id) ? "Dance-off" :
        riding ? `Riding the ${riding}` :
        personal ? `Riding ${personalMountLabel(personal.ownerName, personal.kind)}` :
        activity === "computer" ? "Computer" :
        activity === "photo-booth" ? "Photo Booth" :
        activity === "server-console" || activity === "rack-inspection" ? "Server diagnostics" :
        GAME_STATIONS.get(activity) ?? "Exploring"
      );
      if (payload?.input === true) presence.lastActiveAt = Date.now();
      return;
    }
    if (type === "dot-os" || type === "b1") {
      return this.handleB1(id,player,presence,type,payload);
    }
    if (this.waitingGame) return;
    if (this.blackout.active && GAME_INPUTS.has(type)) return;
    if (type !== "move" || payload?.moving === true)
      presence.lastActiveAt = Date.now();
    if (type === "rc-race") {
      this.rcRace.handle(id, payload, presence.lastSeenAt);
      return;
    }
    if (type === SHOOTOUT_ID) {
      this.shootout.handle(id, payload, presence.lastSeenAt);
      return;
    }
    if (type === GROUP_SWAG_PANEL) {
      this.swagSprint.handle(id, payload, presence.lastSeenAt);
      return;
    }
    if (type === GROUP_GOLF_PANEL) {
      this.golf.handle(id, payload, presence.lastSeenAt);
      return;
    }
    if (type === "cards" && this.cards.inEvent(id)) {
      this.cards.handle(id, payload, presence.lastSeenAt);
      return;
    }
    if (this.hostedActivity(id)) return;
    if (this.danceOff.isDancing(id) &&
      ["interact", "food", "maintenance", "cards", "computer", "board:write", "plane:throw", "emote"].includes(type)) {
      this.toast(client, "Finish the dance-off or leave the round before starting another activity.");
      return;
    }
    const riding = ridingCreature(this.state, id);
    const personalRiding = this.personalMountFor(id);
    if ((riding || personalRiding) &&
      ["food", "maintenance", "cards", "computer", "board:write"].includes(type)) {
      this.toast(client, personalRiding
        ? `Hop off ${personalMountLabel(personalRiding.ownerName, personalRiding.kind)} before starting another activity.`
        : `Hop off the ${riding} before starting another activity.`);
      return;
    }
    switch (type) {
      case "dance-off":
        this.danceOff.handle(id, payload);
        break;
      case "photo-booth":
        this.photoBooth.handle(id, payload);
        break;
      case "plane:throw":
        this.paperPlanes.throw(id, payload);
        break;
      case "move":
        this.handleMove(client, payload);
        break;
      case "emote":
        this.handleEmote(client, payload);
        break;
      case "interact":
        this.handleInteract(client, payload);
        break;
      case "food":
        this.kitchen.handle(id, payload);
        break;
      case "maintenance":
        this.maintenance.handle(id, payload);
        break;
      case "cards":
        this.cards.handle(id, payload);
        break;
      case "elevator":
        this.handleElevator(client, payload);
        break;
      case "computer":
        this.handleComputer(client, payload);
        break;
      case "board:write":
        this.writeBoard(client, payload);
        break;
    }
  }
  private advanceMachine(now: number) {
    if (now >= this.mainframe.sampledAt + MAINFRAME_STEP_MS) {
      advanceCluster(this.cluster,this.dotOS,this.mainframe,now);
      advanceSystem(this.mainframe, this.dotOS, now, measureLoad(this.state.players.values()));
      sample(this.cluster,this.machineReading());
    }
  }
  private machineReading() {
    return readMainframe(this.mainframe, measureLoad(this.state.players.values()), partitionLoad(this.dotOS));
  }
  private get basementOccupied() {
    for (const p of this.state.players.values()) if (p.connected && p.floor === BASEMENT_FLOOR) return true;
    return false;
  }
  tick(now = Date.now()) {
    this.advanceMachine(now);
    const system = this.dotOS.system;
    if (system.notice && now >= system.notice.until) system.notice = null;
    this.rcRace.tick(now);
    this.shootout.tick(now);
    this.swagSprint.tick(now);
    this.golf.tick(now);
    this.maintenance.tick(now);
    this.blackout.advance(now);
    if (this.blackout.deadline && now >= this.blackout.deadline) {
      this.blackout.finish(this.blackout.deadline,this.recordGame);
      this.transition(now);
    }
    this.kitchen.tick(now);
    for (const [id, presence] of this.presence) {
      const player = this.state.players.get(id)!;
      if (player.connected && now - presence.lastSeenAt >= HEARTBEAT_TIMEOUT_MS)
        this.disconnect(id);
    }
    for (const [id, presence] of this.presence) {
      if (!presence.exitAt || now < presence.exitAt) continue;
      if (!this.state.players.get(id)?.connected) this.removePlayer(id);
    }
    this.cards.tick(now);
    this.paperPlanes.tick(now);
    this.danceOff.tick(now);
    this.photoBooth.tick(now);
    for (const [id, until] of this.waterUntil)
      if (now >= until) {
        const player = this.state.players.get(id);
        if (player) {
          player.drinking = false;
          this.lastMove.set(id, { x: player.x, y: player.y, at: now });
        }
        this.waterUntil.delete(id);
      }
  }
  get nextDeadline(): number | null {
    const deadlines = [
      this.dotOS.system.notice?.until ?? 0,
      this.paperPlanes.deadline ?? 0,
      ...this.danceOff.deadlines,
      this.photoBooth.deadline,
      this.rcRace.deadline,
      this.shootout.deadline,
      this.swagSprint.deadline,
      this.golf.deadline,
      ...this.kitchen.deadlines,
      ...this.maintenance.deadlines,
      // Between operator visits the machine catches up on the next office event.
      this.basementOccupied || this.blackout.team ? this.mainframe.sampledAt + MAINFRAME_STEP_MS : 0,
      this.blackout.deadline,
      ...this.cards.deadlines,
      ...this.waterUntil.values(),
      ...[...this.presence.values()].map((presence) => presence.exitAt),
      // Away players hold their place without a timer. Only connected
      // players need a heartbeat deadline, so the Durable Object can sleep.
      ...[...this.state.players].flatMap(([id, player]) => {
        const presence = this.presence.get(id);
        return player.connected && presence
          ? [presence.lastSeenAt + HEARTBEAT_TIMEOUT_MS]
          : [];
      }),
    ].filter((n) => n > 0);
    return deadlines.length
      ? Math.max(Date.now() + 10, Math.min(...deadlines))
      : null;
  }
  view(): OfficeView {
    const now = Date.now();
    const notice = this.dotOS.system.notice;
    return {
      serverTime: now,
      notice: notice && notice.until > now ? notice : null,
      players: [...this.state.players].map(([id, p]) => {
        const profile = this.eventStandings.profile(this.profileIds.get(id));
        return { id, ...p, eventCoins: profile?.prizeCoins ?? 0, eventStandingId: profile?.id, profileId: this.profileIds.get(id) };
      }),
      board: this.dotOS.system.board,
      building: buildingStatus(this.dotOS.system),
      dotNet: dotNetView(this.dotOS.system, this.state.players, this.state.dots),
      dots: this.state.dots,
      kitchen: this.state.kitchen,
      maintenance: this.state.maintenance,
      serverRoom:null, mainframe:null, dotOS:null, operator:null,
      blackout:this.blackout.view,
      personalMounts: [...this.state.personalMounts.values()].map((mount) => ({
        ...mount,
        ownerName: this.personalMountOwnerName(mount.ownerId, mount.ownerName),
      })),
      unicorn: this.state.unicorn,
      reindeer: this.state.reindeer,
      paperPlanes: this.paperPlanes.view,
      danceOff: this.danceOff.view,
      photoBooth: this.photoBooth.view,
      hostedLobby: this.waitingGame,
      rcRace: this.rcRace.view,
      rcResults: this.rcRace.results,
      shootout: this.shootout.view,
      shootoutResults: this.shootout.results,
      swagSprint: this.swagSprint.view,
      swagResults: this.swagSprint.results,
      cardEvent: this.cards.eventView,
      cardEventResults: this.cards.eventResults,
      groupGolf: this.golf.view,
      golfResults: this.golf.results,
      eventStandings: this.standingsWithTrophies(),
      eventScoring: this.eventStandings.scoring,
    };
  }
  private onlineCount() {
    let count = 0;
    for (const player of this.state.players.values()) if (player.connected) count++;
    return count;
  }

  private attendance(now: number) {
    let online = 0, active = 0;
    for (const [id, player] of this.state.players) {
      if (!player.connected) continue;
      online++;
      if (now - this.presence.get(id)!.lastActiveAt < ACTIVE_MS) active++;
    }
    const inOffice = this.state.players.size;
    return { capacity: this.capacity, peak: this.peak, inOffice, online, active, away: inOffice - online };
  }

  private adminPlayers(now: number): AdminPlayer[] {
    return [...this.state.players].map(([id, p]) => {
      const presence = this.presence.get(id)!;
      const status = !p.connected
        ? ("away" as const)
        : now - presence.lastActiveAt < ACTIVE_MS
          ? ("active" as const)
          : ("idle" as const);
      return {
        id,
        name: p.name,
        floor: p.floor,
        activity: this.hostedActivity(id) ?? presence.activity,
        status,
        joinedAt: presence.joinedAt,
        lastActiveAt: presence.lastActiveAt,
      };
    });
  }

  private adminBlackout() {
    const operators = new Map<string, { name: string; ready: boolean }>();
    for (const [id, player] of this.state.players) {
      if (player.connected) operators.set(this.profileIds.get(id) ?? id, {
        name: player.name, ready: player.floor === BASEMENT_FLOOR,
      });
    }
    return this.blackout.admin(operators);
  }

  private groupGames() {
    return {
      hostedLobby: this.waitingGame,
      rcRace: this.rcRace.summary,
      rcResults: this.rcRace.results,
      shootout: this.shootout.summary,
      shootoutResults: this.shootout.results,
      swagSprint: this.swagSprint.summary,
      swagResults: this.swagSprint.results,
      cardEvent: this.cards.eventView,
      cardEventResults: this.cards.eventResults,
      groupGolf: this.golf.summary,
      golfResults: this.golf.results,
    };
  }

  adminSnapshot(view: AdminView): AdminSnapshot {
    const updatedAt = Date.now();
    switch (view) {
      case "overview":
        return { view, updatedAt, ...this.attendance(updatedAt) };
      case "players":
        return {
          view, updatedAt, players: this.adminPlayers(updatedAt),
          blackoutActive: this.blackout.active,
          announcementQueued: !!this.dotOS.system.incident?.announcement,
          gatheringBlocked: !!this.waitingGame || this.hostedGameRunning,
        };
      case "blackout":
        return {
          view, updatedAt, online: this.onlineCount(),
          blackout: this.blackout.active ? this.adminBlackout() : { ...this.blackout.view, operators: [] },
          scoredRoundUsed: !this.eventStandings.canScore("blackout"),
          canPrepare: !this.blackout.active,
        };
      case "group-games":
        return {
          view, updatedAt, capacity: this.capacity, online: this.onlineCount(),
          blackoutActive: this.blackout.active, ...this.groupGames(),
        };
      case "event-standings":
        return { view, updatedAt, eventStandings: this.standingsWithTrophies(), eventScoring: this.eventStandings.scoring };
    }
  }

  stats(): EventStats {
    const now = Date.now();
    return {
      name: EVENT_NAME,
      ...this.attendance(now),
      players: this.adminPlayers(now),
      blackout: this.adminBlackout(),
      building: buildingStatus(this.dotOS.system),
      ...this.groupGames(),
      eventStandings: this.standingsWithTrophies(),
      eventScoring: this.eventStandings.scoring,
      updatedAt: now,
    };
  }
  serialize() {
    return {
      players: this.state.players,
      dots: this.state.dots,
      kitchen: this.state.kitchen,
      maintenance: this.state.maintenance,
      mainframe: this.mainframe,
      dotOS: this.dotOS,
      blackout: this.blackout.view, cluster:this.cluster, entries:this.blackout.entries,
      personalMounts: this.state.personalMounts,
      unicorn: this.state.unicorn,
      reindeer: this.state.reindeer,
      creatureHomeVersion: CREATURE_HOME_VERSION,
      paperPlanes: this.paperPlanes.serialize(),
      danceOff: this.danceOff.serialize(),
      photoBooth: this.photoBooth.view,
      hostedLobby: this.waitingGame,
      rcRace: this.rcRace.serialize(),
      shootout: this.shootout.serialize(),
      swagSprint: this.swagSprint.serialize(),
      golf: this.golf.serialize(),
      eventStandings: this.eventStandings.serialize(),
      profileIds: this.profileIds,
      sessions: this.sessions,
      cards: this.cards.serialize(),
      presence: this.presence,
      peak: this.peak,
      chairApproaches: this.chairApproaches,
      waterUntil: this.waterUntil,
      lastWaterAt: this.lastWaterAt,
      lastEmoteAt: this.lastEmoteAt,
      lastBoardAt: this.lastBoardAt,
    };
  }
  restore(saved: Omit<ReturnType<EventEngine["serialize"]>, CreatureId | "personalMounts" | "creatureHomeVersion" | "danceOff" | "photoBooth" | "hostedLobby" | "rcRace" | "shootout" | "swagSprint" | "golf" | "eventStandings" | "profileIds" | "blackout" | "cluster" | "entries" | "mainframe" | "dotOS"> &
    Partial<Pick<OfficeView, CreatureId>> & {
    personalMounts?: Map<string, PersonalMountState> | PersonalMountState[];
    /** Legacy camel-only saves from before prestige mounts. */
    personalCamels?: Map<string, PersonalMountState> | PersonalMountState[];
    creatureHomeVersion?: number;
    danceOff?: ReturnType<DanceOff["serialize"]>;
    photoBooth?: PhotoBooth["view"];
    hostedLobby?: HostedGameLobby | null;
    mainframe?: MainframeState;
    dotOS?: DotOS;
    board?: OfficeView["board"]; // legacy, before SYSTEM owned the whiteboard
    notice?: OfficeView["notice"];
    blackout?:Blackout;
    cluster?:Cluster;
    entries?:Map<string,Session>;
    rcRace?: Parameters<GroupRcRace["restore"]>[0];
    shootout?: Parameters<BasketballShootout["restore"]>[0];
    swagSprint?: Parameters<GroupSwagSprint["restore"]>[0];
    golf?: Parameters<GroupDeskGolf["restore"]>[0];
    eventStandings?: Parameters<EventStandings["restore"]>[0];
    profileIds?: Map<string, string>;
  }) {
    this.waitingGame = saved.hostedLobby ?? null;
    this.profileIds = saved.profileIds ?? new Map();
    const rebalancePrizes = this.eventStandings.restore(saved.eventStandings);
    const legacyCoins = this.rcRace.restore(saved.rcRace);
    this.shootout.restore(saved.shootout, rebalancePrizes);
    this.swagSprint.restore(saved.swagSprint, rebalancePrizes);
    this.golf.restore(saved.golf);
    if (legacyCoins && !saved.eventStandings) this.eventStandings.importRaceCoins(legacyCoins);
    this.state.players = saved.players;
    for (const [id, player] of this.state.players) {
      player.name = this.uniqueName(cleanName(player.name), id);
      player.appearance = readAppearance(player.appearance);
      player.food ??= null;
      player.eatingUntil ??= 0;
      player.maintenance ??= createPlayerMaintenance();
      // A saved position may now be inside the new racks or operator desks.
      if (player.floor === BASEMENT_FLOOR && (player.seatId ||
        !isWalkable(player.x, player.y, PLAYER_RADIUS, BASEMENT_FLOOR))) {
        player.x = ELEVATOR.landingX;
        player.y = ELEVATOR.z;
        player.seatId = "";
        player.usingComputer = false;
        player.moving = false;
        player.relocationId = (player.relocationId ?? 0) + 1;
        saved.chairApproaches.delete(id);
        const presence = saved.presence.get(id);
        if (presence) presence.atConsole = false;
      }
      // A saved standing position may be covered by the new booth footprint.
      if (player.floor === PHOTO_BOOTH.floor && !player.seatId &&
        !isWalkable(player.x, player.y, PLAYER_RADIUS, player.floor)) {
        player.x = PHOTO_BOOTH.queueX;
        player.y = PHOTO_BOOTH.queueZ;
        player.moving = false;
      }
    }
    this.state.kitchen = saved.kitchen ?? createKitchen();
    this.state.maintenance = saved.maintenance ?? createMaintenance();
    this.state.maintenance.incident ??= createIncidentState();
    this.mainframe = saved.mainframe?.version === 1 ? saved.mainframe : createMainframe(Date.now());
    this.dotOS = saved.dotOS?.version === 1 ? saved.dotOS : createDotOS(this.mainframe.sampledAt);
    // Earlier saves may have a standalone board, or SYSTEM with a standalone notice.
    this.dotOS.system = {
      ...createBuilding(saved.board?.map((note) => ({ ...note, author: cleanName(note.author) }))),
      notice: saved.notice ?? null,
      ...saved.dotOS?.system,
    };
    if (saved.blackout) this.blackout.view = saved.blackout;
    this.blackout.entries = saved.entries ?? new Map();
    this.cluster = saved.cluster ?? createCluster(this.mainframe.sampledAt);
    this.cards.restore(saved.cards);
    this.state.dots = saved.dots;
    this.syncBuilding(Date.now());
    this.sessions = saved.sessions;
    for (const [token, id] of this.sessions)
      if (!this.state.players.has(id)) this.sessions.delete(token);
    this.presence = saved.presence;
    for (const presence of this.presence.values()) {
      presence.awayAt ??= 0;
      presence.exitAt ??= 0;
    }
    this.peak = saved.peak;
    this.chairApproaches = saved.chairApproaches;
    // Chairs can move with the office layout. Resume at their current geometry.
    for (const [id, player] of this.state.players) {
      if (player.floor !== CARD_TABLE.floor || !isCardTableSeat(player.seatId)) continue;
      const seat = seatById(player.seatId, CARD_TABLE.floor);
      if (!seat) continue;
      player.x = seat.x;
      player.y = seat.z;
      const approach = this.chairApproaches.get(id);
      if (!approach || !isWalkable(approach.x, approach.y, PLAYER_RADIUS, CARD_TABLE.floor)) {
        const fallback = this.cardSeatApproach(seat);
        if (fallback) this.chairApproaches.set(id, fallback);
      }
    }
    this.waterUntil = saved.waterUntil;
    this.lastWaterAt = saved.lastWaterAt;
    this.lastEmoteAt = saved.lastEmoteAt;
    this.lastBoardAt = saved.lastBoardAt;
    const restoredRiders = new Set<string>();
    const moveToDisco = (saved.creatureHomeVersion ?? 0) < CREATURE_HOME_VERSION;
    for (const id of CREATURE_IDS) {
      const creature = this.state[id] = saved[id] ?? createCreature(id);
      // Move pre-disco parked mounts once, without interrupting active riders.
      // The persisted version preserves any parking choices made afterward.
      if (moveToDisco && !creature.riderId) {
        this.state[id] = createCreature(id);
        continue;
      }
      const rider = this.state.players.get(creature.riderId);
      const radius = CREATURES[id].radius;
      if (!isFloorId(creature.floor) || !Number.isFinite(creature.x) || !Number.isFinite(creature.y) ||
        !isDirection(creature.dir) || typeof creature.riderId !== "string" ||
        !isWalkable(creature.x, creature.y, radius, creature.floor) ||
        (creature.riderId && (restoredRiders.has(creature.riderId) || !rider?.connected || rider.seatId ||
          rider.usingComputer || rider.drinking || rider.eatingUntil || rider.food ||
          !isFloorId(rider.floor) || !isWalkable(rider.x, rider.y, radius, rider.floor)))) {
        this.state[id] = createCreature(id);
      } else if (rider) {
        // Rider and mount remain one position after hibernation; one rider may own only one mount.
        restoredRiders.add(creature.riderId);
        creature.floor = rider.floor;
        creature.x = rider.x;
        creature.y = rider.y;
        creature.dir = rider.dir;
      }
    }
    this.state.personalMounts.clear();
    const savedMounts = saved.personalMounts instanceof Map
      ? [...saved.personalMounts.values()]
      : Array.isArray(saved.personalMounts) ? saved.personalMounts
      : saved.personalCamels instanceof Map
        ? [...saved.personalCamels.values()]
        : Array.isArray(saved.personalCamels) ? saved.personalCamels : [];
    const now = Date.now();
    for (const savedMount of savedMounts) {
      if (!savedMount || typeof savedMount.ownerId !== "string" || !savedMount.ownerId ||
        typeof savedMount.ownerName !== "string") continue;
      const kind = isPersonalMountKind(savedMount.kind) ? savedMount.kind : "camel";
      // Legacy sources: reindeer mounts earned before the hunt was retired.
      const source = isPersonalMountSource(savedMount.source)
        ? savedMount.source
        : kind === "camel" ? "camel-crossing" : kind === "unicorn" ? "dance-off" : "scavenger-hunt";
      const movement = PERSONAL_MOUNT_MOVEMENT[kind];
      const floor = isFloorId(savedMount.floor) ? savedMount.floor : GROUND_FLOOR;
      const savedHome = Number.isFinite(savedMount.homeX) && Number.isFinite(savedMount.homeZ) &&
        isWalkable(savedMount.homeX, savedMount.homeZ, movement.radius, floor)
        ? { homeX: savedMount.homeX, homeZ: savedMount.homeZ, wanderRadius: savedMount.wanderRadius }
        : personalMountHome(kind, floor, savedMount.ownerId);
      const rider = savedMount.riderId ? this.state.players.get(savedMount.riderId) : undefined;
      const validRider = Boolean(rider?.connected && !restoredRiders.has(savedMount.riderId) &&
        this.profileIds.get(savedMount.riderId) === savedMount.ownerId &&
        !rider.seatId && !rider.usingComputer && !rider.drinking && !rider.eatingUntil && !rider.food &&
        isFloorId(rider.floor) && isWalkable(rider.x, rider.y, movement.radius, rider.floor));
      const mode = validRider ? "riding" : savedMount.mode === "called" && savedMount.callUntil > now ? "called" : "wander";
      const key = personalMountKey(kind, savedMount.ownerId);
      if (this.state.personalMounts.has(key)) continue;
      this.state.personalMounts.set(key, {
        ...savedMount,
        kind,
        source,
        activeUntil: validRider
          ? now + PERSONAL_MOUNT.activeMs
          : Number.isFinite(savedMount.activeUntil) ? savedMount.activeUntil : now + PERSONAL_MOUNT.activeMs,
        ownerName: cleanName(savedMount.ownerName),
        saddle: Number.isFinite(savedMount.saddle) ? savedMount.saddle : PERSONAL_MOUNT_SADDLES[kind],
        floor: validRider ? rider!.floor : floor,
        riderId: validRider ? savedMount.riderId : "",
        mode,
        homeX: savedHome.homeX,
        homeZ: savedHome.homeZ,
        wanderRadius: Math.max(0, Math.min(PERSONAL_MOUNT.wanderRadius,
          Number.isFinite(savedMount.wanderRadius) ? savedMount.wanderRadius : savedHome.wanderRadius)),
        phase: Number.isFinite(savedMount.phase) ? savedMount.phase : now / 1000,
        x: Number.isFinite(savedMount.x) ? savedMount.x : savedHome.homeX,
        y: Number.isFinite(savedMount.y) ? savedMount.y : savedHome.homeZ,
        dir: isDirection(savedMount.dir) ? savedMount.dir : "down",
        calledAt: Number.isFinite(savedMount.calledAt) ? savedMount.calledAt : 0,
        callUntil: Number.isFinite(savedMount.callUntil) ? savedMount.callUntil : 0,
        callFromX: Number.isFinite(savedMount.callFromX) ? savedMount.callFromX : savedHome.homeX,
        callFromZ: Number.isFinite(savedMount.callFromZ) ? savedMount.callFromZ : savedHome.homeZ,
        callToX: Number.isFinite(savedMount.callToX) ? savedMount.callToX : savedHome.homeX,
        callToZ: Number.isFinite(savedMount.callToZ) ? savedMount.callToZ : savedHome.homeZ,
        lastCallAt: Number.isFinite(savedMount.lastCallAt) ? savedMount.lastCallAt : 0,
      });
      if (validRider) restoredRiders.add(savedMount.riderId);
    }
    this.paperPlanes.restore(saved.paperPlanes);
    this.danceOff.restore(saved.danceOff);
    this.photoBooth.restore(saved.photoBooth);
    if (this.blackout.active) this.interruptGames();
  }
  private handleMove(client: Client, payload: MovePayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player?.connected || player.seatId || player.drinking || player.eatingUntil) return;
    if (this.danceOff.isDancing(client.sessionId)) {
      player.moving = false;
      this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: Date.now() });
      if (payload?.moving === true || payload?.x !== player.x || payload?.y !== player.y)
        client.send("correction", { floor: player.floor, x: player.x, y: player.y });
      return;
    }
    if (
      !payload ||
      !isFloorId(payload.floor) ||
      payload.floor !== player.floor ||
      !Number.isFinite(payload.x) ||
      !Number.isFinite(payload.y) ||
      !isDirection(payload.dir)
    ) {
      return;
    }

    const now = Date.now();
    const prev = this.lastMove.get(client.sessionId) ?? {
      x: player.x,
      y: player.y,
      at: now,
    };
    const dtSeconds = Math.max(0.01, (now - prev.at) / 1000);
    const moved = distance(prev.x, prev.y, payload.x, payload.y);
    const allowed = MAX_NET_SPEED * Math.min(dtSeconds, 0.5) + 0.75;
    const riding = ridingCreature(this.state, client.sessionId);
    const personalRiding = this.personalMountFor(client.sessionId);
    const radius = personalRiding ? PERSONAL_MOUNT_MOVEMENT[personalRiding.kind].radius : riding ? CREATURES[riding].radius : PLAYER_RADIUS;
    // Mounts are wider than a coworker; validate the full short movement segment
    // so a delayed packet cannot jump it through a desk or partition.
    const steps = (riding || personalRiding) ? Math.max(1, Math.ceil(moved / (radius * 0.6))) : 1;
    let clearPath = true;
    if (moved <= allowed) {
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        if (!isWalkable(prev.x + (payload.x - prev.x) * t, prev.y + (payload.y - prev.y) * t, radius, payload.floor)) {
          clearPath = false;
          break;
        }
      }
    }

    if (
      moved > allowed ||
      !clearPath
    ) {
      client.send("correction", {
        floor: payload.floor,
        x: player.x,
        y: player.y,
      });
      this.lastMove.set(client.sessionId, {
        x: player.x,
        y: player.y,
        at: now,
      });
      return;
    }

    player.x = payload.x;
    player.y = payload.y;
    player.dir = payload.dir;
    player.moving = payload.moving === true;
    this.syncCreatureToRider(client.sessionId, player);
    this.lastMove.set(client.sessionId, {
      x: payload.x,
      y: payload.y,
      at: now,
    });
  }

  private handleEmote(client: Client, payload: EmotePayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player) return;
    if (!isEmote(payload?.emote)) return;
    const now = Date.now();
    if (now - (this.lastEmoteAt.get(client.sessionId) ?? 0) < EMOTE_MS / 2)
      return;
    this.lastEmoteAt.set(client.sessionId, now);
    this.broadcast("emote", { id: client.sessionId, emote: payload.emote });
  }

  private syncCreatureToRider(riderId: string, player: PlayerState) {
    const id = ridingCreature(this.state, riderId);
    if (!id) return;
    const creature = this.state[id];
    creature.floor = player.floor;
    creature.x = player.x;
    creature.y = player.y;
    creature.dir = player.dir;
  }

  private mountCreature(client: Client, player: PlayerState, id: CreatureId) {
    const creature = this.state[id];
    const config = CREATURES[id];
    const riding = ridingCreature(this.state, client.sessionId);
    if (riding === id) return;
    if (riding) {
      this.toast(client, `Hop off the ${riding} before hopping on the ${id}.`);
      return;
    }
    if (creature.riderId) {
      this.toast(client, `A coworker is riding the ${id}. Wait until they hop off.`);
      return;
    }
    if (player.floor !== creature.floor || distance(player.x, player.y, creature.x, creature.y) > config.interactRadius) {
      this.toast(client, `Walk closer to the ${id} to hop on.`);
      return;
    }
    if (player.seatId || player.usingComputer || player.drinking || player.eatingUntil || player.food) {
      this.toast(client, "Stand up and finish or put down your food before hopping on.");
      return;
    }
    if (!isWalkable(creature.x, creature.y, config.radius, creature.floor)) return;
    const approachSteps = Math.max(1, Math.ceil(distance(player.x, player.y, creature.x, creature.y) / 0.2));
    for (let step = 1; step <= approachSteps; step++) {
      const t = step / approachSteps;
      if (!isWalkable(player.x + (creature.x - player.x) * t, player.y + (creature.y - player.y) * t, PLAYER_RADIUS, player.floor)) {
        this.toast(client, `Walk around to the ${id}'s side to hop on.`);
        return;
      }
    }
    this.maintenance.release(client.sessionId);
    creature.riderId = client.sessionId;
    player.x = creature.x;
    player.y = creature.y;
    player.dir = creature.dir;
    player.moving = false;
    this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: Date.now() });
    const presence = this.presence.get(client.sessionId);
    if (presence) presence.activity = `Riding the ${id}`;
    client.send("correction", { floor: player.floor, x: player.x, y: player.y });
    this.toast(client, "All aboard! Ride with your usual movement controls. Hop off when you're ready.", "success");
  }

  private dismountCreature(client: Client, player: PlayerState, id: CreatureId) {
    const creature = this.state[id];
    if (creature.riderId !== client.sessionId) return;
    const heading = creature.dir === "up" ? Math.PI : creature.dir === "left" ? -Math.PI / 2 : creature.dir === "right" ? Math.PI / 2 : 0;
    let landing: { x: number; y: number } | undefined;
    for (const offset of [1.05, 0.9, 1.3]) {
      for (let step = 0; step < 16; step++) {
        const angle = heading + Math.PI / 2 + step * Math.PI / 8;
        const x = creature.x + Math.sin(angle) * offset;
        const y = creature.y + Math.cos(angle) * offset;
        // The landing and approach must both be clear; never hop through a wall.
        const clearOfOtherMounts = CREATURE_IDS.every((otherId) => otherId === id ||
          this.state[otherId].floor !== creature.floor ||
          distance(x, y, this.state[otherId].x, this.state[otherId].y) >= CREATURES[otherId].radius + PLAYER_RADIUS);
        if (clearOfOtherMounts && [0.25, 0.5, 0.75, 1].every((t) =>
          isWalkable(creature.x + (x - creature.x) * t, creature.y + (y - creature.y) * t, PLAYER_RADIUS, creature.floor))) {
          landing = { x, y };
          break;
        }
      }
      if (landing) break;
    }
    if (!landing) {
      this.toast(client, "Ride into a little more open space to hop off safely.");
      return;
    }
    creature.riderId = "";
    player.x = landing.x;
    player.y = landing.y;
    player.moving = false;
    this.lastMove.set(client.sessionId, { ...landing, at: Date.now() });
    const presence = this.presence.get(client.sessionId);
    if (presence) presence.activity = "Exploring";
    client.send("correction", { floor: player.floor, ...landing });
  }

  /** Return this rider's mount to its home on the disco floor. */
  private releaseCreature(riderId: string) {
    const id = ridingCreature(this.state, riderId);
    if (!id) return;
    this.state[id] = createCreature(id);
    const player = this.state.players.get(riderId);
    if (player) player.moving = false;
    const presence = this.presence.get(riderId);
    if (presence) presence.activity = "Exploring";
  }

  private personalMountFor(riderId: string): PersonalMountState | undefined {
    if (!riderId) return undefined;
    for (const mount of this.state.personalMounts.values()) {
      if (mount.riderId === riderId) return mount;
    }
    return undefined;
  }

  private personalMountForOwner(ownerId: string | undefined, kind: PersonalMountKind): PersonalMountState | undefined {
    return ownerId ? this.state.personalMounts.get(personalMountKey(kind, ownerId)) : undefined;
  }

  private personalMountOwnerName(ownerId: string, fallback: string): string {
    for (const [id, player] of this.state.players) {
      if (this.profileIds.get(id) === ownerId) return player.name;
    }
    return this.eventStandings.profile(ownerId)?.name ?? fallback;
  }

  /** Park a mount beside a disconnected or relocated rider. */
  private releasePersonalMount(riderId: string): void {
    const mount = this.personalMountFor(riderId);
    if (!mount) return;
    const player = this.state.players.get(riderId);
    const now = Date.now();
    const spot = safePersonalMountSpot(mount.kind, mount.floor, player?.x ?? mount.x, player?.y ?? mount.y);
    mount.riderId = "";
    mount.mode = "wander";
    mount.homeX = spot.homeX;
    mount.homeZ = spot.homeZ;
    mount.wanderRadius = spot.wanderRadius;
    mount.x = spot.homeX;
    mount.y = spot.homeZ;
    mount.dir = player?.dir ?? mount.dir;
    mount.phase = now / 1000;
    mount.activeUntil = now + PERSONAL_MOUNT.activeMs;
    mount.calledAt = 0;
    mount.callUntil = 0;
    if (player) player.moving = false;
    const presence = this.presence.get(riderId);
    if (presence) presence.activity = "Exploring";
  }

  /** Attach owned trophies to the public event standings. */
  // OfficeUpdates uses array identity to avoid broadcasting the whole leaderboard on every move.
  private trophyCache?: { standings: EventStandings["view"]; owners: string; rows: EventStandings["view"] };

  private standingsWithTrophies() {
    const standings = this.eventStandings.view;
    if (!this.state.personalMounts.size) return standings;
    const byOwner = new Map<string, PersonalMountKind[]>();
    for (const mount of this.state.personalMounts.values()) {
      const trophies = byOwner.get(mount.ownerId) ?? [];
      if (!trophies.includes(mount.kind)) trophies.push(mount.kind);
      byOwner.set(mount.ownerId, trophies);
    }
    const owners = JSON.stringify([...byOwner]);
    const cache = this.trophyCache;
    if (cache?.standings === standings && cache.owners === owners) return cache.rows;
    const rows = standings.map((standing) => {
      const trophies = byOwner.get(standing.id);
      return trophies ? { ...standing, trophies } : standing;
    });
    this.trophyCache = { standings, owners, rows };
    return rows;
  }

  /** Create a personal mount beside its owner. Returns null when they already own that kind. */
  private spawnPersonalMount(
    sessionId: string,
    kind: PersonalMountKind,
    source: PersonalMountSource,
  ): PersonalMountState | null {
    const ownerId = this.profileIds.get(sessionId);
    const player = this.state.players.get(sessionId);
    if (!ownerId || !player) return null;
    const key = personalMountKey(kind, ownerId);
    if (this.state.personalMounts.has(key)) return null;
    const now = Date.now();
    const home = personalMountHome(kind, player.floor, ownerId);
    const near = safePersonalMountSpot(kind, player.floor, player.x, player.y, 0.8);
    const saddle = player.appearance
      ? (OUTFIT_COLORS[player.appearance.outfit]?.color ?? PERSONAL_MOUNT_SADDLES[kind])
      : PERSONAL_MOUNT_SADDLES[kind];
    const mount: PersonalMountState = {
      kind,
      source,
      ownerId,
      ownerName: player.name,
      saddle,
      awardedAt: now,
      activeUntil: now + PERSONAL_MOUNT.activeMs,
      floor: player.floor,
      riderId: "",
      mode: "called",
      homeX: near.homeX,
      homeZ: near.homeZ,
      wanderRadius: near.wanderRadius,
      phase: now / 1000,
      x: home.homeX,
      y: home.homeZ,
      dir: "down",
      calledAt: now,
      callUntil: now + 2_800,
      callFromX: home.homeX,
      callFromZ: home.homeZ,
      callToX: near.homeX,
      callToZ: near.homeZ,
      lastCallAt: 0,
    };
    this.state.personalMounts.set(key, mount);
    return mount;
  }

  /** Award a scored-game trophy. Only the server grants unicorns and reindeer. */
  private awardPersonalMount(
    sessionId: string,
    kind: PersonalMountKind,
    source: PersonalMountSource,
  ): boolean {
    const player = this.state.players.get(sessionId);
    const mount = this.spawnPersonalMount(sessionId, kind, source);
    if (!mount || !player) return false;
    const label = personalMountLabel(player.name, kind);
    const text = kind === "unicorn"
      ? `${player.name} wins the scored Dance-off and earns a unicorn of their own!`
      : kind === "reindeer"
        ? `${player.name} wins a reindeer of their own!`
        : `${player.name} won a camel! Say hi to ${label}.`;
    this.broadcast("toast", { text, tone: "success" });
    this.toast(this.client(sessionId), `Your ${kind} is on the way. Call or ride it within two minutes.`, "success");
    return true;
  }

  private handlePersonalMount(client: Client, player: PlayerState, payload: PersonalMountAction): void {
    if (payload?.action === "claim") {
      this.claimPersonalCamel(client, player, payload);
    } else if (payload?.action === "call" && isPersonalMountKind(payload.kind)) {
      if (this.waitingGame) return;
      this.callPersonalMount(client, player, payload.kind);
    }
  }

  private claimPersonalCamel(
    client: Client,
    player: PlayerState,
    payload: Extract<PersonalMountAction, { action: "claim" }>,
  ): void {
    const ownerId = this.profileIds.get(client.sessionId);
    if (!ownerId) {
      this.toast(client, "Your employee badge is still loading. Try again in a moment.", "warn");
      return;
    }
    if (this.state.personalMounts.has(personalMountKey("camel", ownerId))) {
      this.toast(client, `You already own ${personalMountLabel(player.name, "camel")}. Recall it from the HUD card.`, "info");
      return;
    }
    const crossings = Math.floor(Number(payload?.crossings));
    const score = Math.floor(Number(payload?.score));
    if (!Number.isFinite(crossings) || crossings < CAMEL_CROSSING.unlockCrossings ||
      crossings > CAMEL_CROSSING.maxClaimCrossings ||
      !Number.isFinite(score) || score < 0 || score > CAMEL_CROSSING.maxClaimScore) {
      this.toast(client, "Reach the water cooler three times in one run to win a camel.", "warn");
      return;
    }
    if (!this.spawnPersonalMount(client.sessionId, "camel", "camel-crossing")) return;
    this.broadcast("toast", {
      text: `${player.name} won a camel! Say hi to ${personalMountLabel(player.name, "camel")}.`,
      tone: "success",
    });
    this.toast(client, "Your camel is on the way. Look for the nameplate.", "success");
  }

  private callPersonalMount(client: Client, player: PlayerState, kind: PersonalMountKind): void {
    const ownerId = this.profileIds.get(client.sessionId);
    const mount = this.personalMountForOwner(ownerId, kind);
    if (!mount) {
      this.toast(client, PERSONAL_MOUNTS[kind].hint, "info");
      return;
    }
    if (mount.riderId) {
      this.toast(client, `You are already riding your ${kind}.`, "info");
      return;
    }
    const now = Date.now();
    if (now - mount.lastCallAt < PERSONAL_MOUNT.callCooldownMs) {
      const seconds = Math.ceil((PERSONAL_MOUNT.callCooldownMs - (now - mount.lastCallAt)) / 1000);
      this.toast(client, `Your ${kind} is still catching its breath. Try again in ${seconds}s.`, "info");
      return;
    }
    const wasVisible = isPersonalMountVisible(mount, now);
    const previous = personalMountPose(mount, now);
    const sameFloor = wasVisible && mount.floor === player.floor;
    const fromX = sameFloor ? previous.x : ELEVATOR.landingX;
    const fromZ = sameFloor ? previous.y : ELEVATOR.z;
    const spot = safePersonalMountSpot(kind, player.floor, player.x, player.y, 0.8);
    const travel = Math.hypot(spot.homeX - fromX, spot.homeZ - fromZ);
    mount.floor = player.floor;
    mount.mode = "called";
    mount.activeUntil = now + PERSONAL_MOUNT.activeMs;
    mount.calledAt = now;
    mount.callUntil = now + Math.max(PERSONAL_MOUNT.callMinMs,
      Math.min(PERSONAL_MOUNT.callMaxMs, travel / PERSONAL_MOUNT.callSpeed * 1000));
    mount.callFromX = fromX;
    mount.callFromZ = fromZ;
    mount.callToX = spot.homeX;
    mount.callToZ = spot.homeZ;
    mount.homeX = spot.homeX;
    mount.homeZ = spot.homeZ;
    mount.wanderRadius = spot.wanderRadius;
    mount.x = spot.homeX;
    mount.y = spot.homeZ;
    mount.dir = personalMountDirection(mount, now);
    mount.phase = now / 1000;
    mount.lastCallAt = now;
    const label = personalMountLabel(mount.ownerName, kind);
    this.toast(client, wasVisible
      ? `${label} is on the way.`
      : `${label} is back and on the way.`, "success");
  }

  private mountPersonalMount(
    client: Client,
    player: PlayerState,
    kind: PersonalMountKind,
    ownerId: string,
  ): void {
    const mount = this.state.personalMounts.get(personalMountKey(kind, ownerId));
    if (!mount) return;
    const profile = this.profileIds.get(client.sessionId);
    const label = personalMountLabel(mount.ownerName, kind);
    if (profile !== ownerId) {
      this.toast(client, `Only ${mount.ownerName} can ride ${label}.`, "info");
      return;
    }
    if (mount.riderId === client.sessionId) return;
    if (mount.riderId) {
      this.toast(client, `${label} is already out for a ride.`, "info");
      return;
    }
    const riding = ridingCreature(this.state, client.sessionId);
    if (riding) {
      this.toast(client, `Hop off the ${riding} before hopping on your ${kind}.`);
      return;
    }
    if (player.floor !== mount.floor) {
      this.toast(client, `${label} is on ${floorLabel(mount.floor)}. Call it first.`, "info");
      return;
    }
    if (player.seatId || player.usingComputer || player.drinking || player.eatingUntil || player.food) {
      this.toast(client, "Stand up and finish or put down your food before hopping on.");
      return;
    }
    const movement = PERSONAL_MOUNT_MOVEMENT[kind];
    const now = Date.now();
    if (!isPersonalMountVisible(mount, now)) {
      this.toast(client, `${label} is away. Recall it from the HUD card.`, "info");
      return;
    }
    const pose = personalMountPose(mount, now);
    if (distance(player.x, player.y, pose.x, pose.y) > movement.interactRadius) {
      this.toast(client, `Walk closer to your ${kind} to hop on.`, "info");
      return;
    }
    if (!isWalkable(pose.x, pose.y, movement.radius, mount.floor)) return;
    const approachSteps = Math.max(1, Math.ceil(distance(player.x, player.y, pose.x, pose.y) / 0.2));
    for (let step = 1; step <= approachSteps; step++) {
      const t = step / approachSteps;
      if (!isWalkable(player.x + (pose.x - player.x) * t, player.y + (pose.y - player.y) * t,
        PLAYER_RADIUS, mount.floor)) {
        this.toast(client, `Walk around to your ${kind}'s side to hop on.`, "info");
        return;
      }
    }
    this.maintenance.release(client.sessionId);
    const dir = personalMountDirection(mount, now);
    mount.riderId = client.sessionId;
    mount.mode = "riding";
    mount.floor = player.floor;
    mount.x = pose.x;
    mount.y = pose.y;
    mount.dir = dir;
    mount.activeUntil = now + PERSONAL_MOUNT.activeMs;
    player.x = pose.x;
    player.y = pose.y;
    player.dir = dir;
    player.moving = false;
    this.lastMove.set(client.sessionId, { x: player.x, y: player.y, at: now });
    const presence = this.presence.get(client.sessionId);
    if (presence) presence.activity = `Riding ${label}`;
    client.send("correction", { floor: player.floor, x: player.x, y: player.y });
    this.toast(client, `All aboard ${label}!`, "success");
  }

  private dismountPersonalMount(
    client: Client,
    player: PlayerState,
    kind: PersonalMountKind,
    ownerId: string,
  ): void {
    const mount = this.state.personalMounts.get(personalMountKey(kind, ownerId));
    if (!mount || mount.riderId !== client.sessionId) return;
    const now = Date.now();
    const mountX = player.x;
    const mountY = player.y;
    const heading = mount.dir === "up" ? Math.PI : mount.dir === "left" ? -Math.PI / 2 : mount.dir === "right" ? Math.PI / 2 : 0;
    let landing: { x: number; y: number } | undefined;
    for (const offset of [1.05, 0.9, 1.3]) {
      for (let step = 0; step < 16; step++) {
        const angle = heading + Math.PI / 2 + step * Math.PI / 8;
        const x = mountX + Math.sin(angle) * offset;
        const y = mountY + Math.cos(angle) * offset;
        const clearOfMounts = CREATURE_IDS.every((otherId) =>
          this.state[otherId].floor !== player.floor ||
          distance(x, y, this.state[otherId].x, this.state[otherId].y) >= CREATURES[otherId].radius + PLAYER_RADIUS);
        const clearOfPersonal = [...this.state.personalMounts.values()].every((other) => {
          if (other === mount || other.floor !== player.floor) return true;
          const pose = personalMountPose(other, now);
          return distance(x, y, pose.x, pose.y) >= PERSONAL_MOUNT_MOVEMENT[other.kind].radius + PLAYER_RADIUS;
        });
        if (clearOfMounts && clearOfPersonal && [0.25, 0.5, 0.75, 1].every((t) =>
          isWalkable(mountX + (x - mountX) * t, mountY + (y - mountY) * t, PLAYER_RADIUS, player.floor))) {
          landing = { x, y };
          break;
        }
      }
      if (landing) break;
    }
    if (!landing) {
      this.toast(client, "Ride into a little more open space to hop off safely.", "info");
      return;
    }
    const spot = safePersonalMountSpot(kind, player.floor, mountX, mountY);
    mount.riderId = "";
    mount.mode = "wander";
    mount.floor = player.floor;
    mount.homeX = spot.homeX;
    mount.homeZ = spot.homeZ;
    mount.wanderRadius = spot.wanderRadius;
    mount.x = spot.homeX;
    mount.y = spot.homeZ;
    mount.dir = player.dir;
    mount.phase = now / 1000;
    mount.activeUntil = now + PERSONAL_MOUNT.activeMs;
    mount.calledAt = 0;
    mount.callUntil = 0;
    player.x = landing.x;
    player.y = landing.y;
    player.moving = false;
    this.lastMove.set(client.sessionId, { ...landing, at: now });
    const presence = this.presence.get(client.sessionId);
    if (presence) presence.activity = "Exploring";
    client.send("correction", { floor: player.floor, ...landing });
  }

  private handleInteract(client: Client, payload: InteractPayload) {
    const player = this.state.players.get(client.sessionId);
    if (
      !player?.connected ||
      !isFloorId(player.floor) ||
      typeof payload?.stationId !== "string"
    )
      return;
    if (player.drinking || player.eatingUntil) return;
    if (this.blackout.active && (isGameStation(payload.stationId) || isCardTableSeat(payload.stationId)))
      return this.rejectInteract(client, player, payload.stationId, "unavailable");
    const personalChoice = /^mount:([^:]+):([^:]+):(mount|dismount)$/.exec(payload.stationId);
    if (personalChoice && isPersonalMountKind(personalChoice[1])) {
      if (personalChoice[3] === "mount") this.mountPersonalMount(client, player, personalChoice[1], personalChoice[2]);
      else this.dismountPersonalMount(client, player, personalChoice[1], personalChoice[2]);
      return;
    }
    // Older clients still address the camel with its original interaction id.
    const legacyCamel = /^camel:([^:]+):(mount|dismount)$/.exec(payload.stationId);
    if (legacyCamel) {
      if (legacyCamel[2] === "mount") this.mountPersonalMount(client, player, "camel", legacyCamel[1]);
      else this.dismountPersonalMount(client, player, "camel", legacyCamel[1]);
      return;
    }
    for (const id of CREATURE_IDS) {
      if (payload.stationId === `${id}:mount`) {
        this.mountCreature(client, player, id);
        return;
      }
      if (payload.stationId === `${id}:dismount`) {
        this.dismountCreature(client, player, id);
        return;
      }
    }
    const riding = ridingCreature(this.state, client.sessionId);
    const personalRiding = this.personalMountFor(client.sessionId);
    if (riding || personalRiding) {
      this.toast(client, personalRiding
        ? `Hop off ${personalMountLabel(personalRiding.ownerName, personalRiding.kind)} before starting another activity.`
        : `Hop off the ${riding} before starting another activity.`);
      return;
    }
    if (player.seatId) {
      if (payload.stationId === "stand" && !this.standUp(client.sessionId, player))
        this.rejectInteract(client, player, payload.stationId, "unavailable");
      return;
    }
    const seat = seatById(payload.stationId, player.floor);
    if (seat) {
      this.sitDown(client, player, seat);
      return;
    }
    const station = stationById(payload.stationId, player.floor);
    if (payload.stationId === "card-table") {
      if (!station || !this.nearStation(player, station))
        return this.rejectInteract(client, player, payload.stationId, "too-far");
      return this.sitAtCardTable(client, player);
    }
    if (!station?.network) return;

    if (station.id === "water") {
      this.drinkWater(client, player, station);
    } else if (this.nearStation(player, station)) {
      const messages: Record<string, string> = {
        "reception-phone":
          PHONE_LINES[Math.floor(Math.random() * PHONE_LINES.length)],
        "desk-phone":
          PHONE_LINES[Math.floor(Math.random() * PHONE_LINES.length)],
        "demo-desk": "The demo setup is ready to use.",
      };
      const message = messages[station.id];
      if (message) this.toast(client, message);
    }
  }

  private sitDown(client: Client, player: PlayerState, seat: SeatDef) {
    if (distance(player.x, player.y, seat.x, seat.z) > SEAT_RADIUS + 0.24) {
      // The client may have predicted the sit from a slightly newer position.
      this.toast(client, "Step closer to that seat.", "warn");
      this.rejectInteract(client, player, seat.id, "too-far");
      return;
    }
    for (const coworker of this.state.players.values()) {
      if (coworker.floor === player.floor && coworker.seatId === seat.id) {
        this.toast(client, "Someone is already sitting there.");
        this.rejectInteract(client, player, seat.id, "occupied");
        return;
      }
    }
    this.chairApproaches.set(client.sessionId, { x: player.x, y: player.y });
    player.seatId = seat.id;
    player.x = seat.x;
    player.y = seat.z;
    player.moving = false;
  }

  private rejectInteract(
    client: Client,
    player: PlayerState,
    stationId: string,
    reason: InteractRejectedPayload["reason"],
  ): void {
    client.send("interact:rejected", {
      stationId,
      floor: player.floor,
      x: player.x,
      y: player.y,
      seatId: player.seatId,
      reason,
    } satisfies InteractRejectedPayload);
  }

  private cardSeatApproach(seat: SeatDef): { x: number; y: number } | undefined {
    const backX = -Math.sin(seat.angle);
    const backZ = -Math.cos(seat.angle);
    const candidates = [
      { x: seat.x + backX * 0.68, y: seat.z + backZ * 0.68 },
      { x: seat.x + backX * 0.68 + backZ * 0.5, y: seat.z + backZ * 0.68 - backX * 0.5 },
      { x: seat.x + backX * 0.68 - backZ * 0.5, y: seat.z + backZ * 0.68 + backX * 0.5 },
      { x: CARD_TABLE.x, y: -3.28 },
    ];
    return candidates.find(({ x, y }) => isWalkable(x, y, PLAYER_RADIUS, CARD_TABLE.floor));
  }

  private sitAtCardTable(client: Client, player: PlayerState) {
    const order = ["conf-chair-2", ...CARD_TABLE.seatIds.filter((id) => id !== "conf-chair-2")];
    const seat = order.map((id) => seatById(id, CARD_TABLE.floor)).find((candidate) =>
      candidate && ![...this.state.players.values()].some((coworker) =>
        coworker.floor === CARD_TABLE.floor && coworker.seatId === candidate.id));
    if (!seat) {
      this.toast(client, "All eight card-table seats are occupied. Try again when a seat is free.", "warn");
      this.rejectInteract(client, player, "card-table", "occupied");
      return;
    }
    const approach = this.cardSeatApproach(seat);
    if (!approach) {
      this.rejectInteract(client, player, "card-table", "unavailable");
      return;
    }
    this.chairApproaches.set(client.sessionId, approach);
    player.seatId = seat.id;
    player.x = seat.x;
    player.y = seat.z;
    player.dir = Math.abs(Math.sin(seat.angle)) > 0.5
      ? Math.sin(seat.angle) > 0 ? "right" : "left"
      : Math.cos(seat.angle) > 0 ? "down" : "up";
    player.usingComputer = false;
    player.moving = false;
    this.lastMove.set(client.sessionId, { x: seat.x, y: seat.z, at: Date.now() });
  }

  private standUp(sessionId: string, player: PlayerState): boolean {
    const cardSeat = player.floor === CARD_TABLE.floor && isCardTableSeat(player.seatId)
      ? seatById(player.seatId, CARD_TABLE.floor) : undefined;
    let approach = this.chairApproaches.get(sessionId);
    if (cardSeat && (!approach || !isWalkable(approach.x, approach.y, PLAYER_RADIUS, CARD_TABLE.floor))) {
      approach = this.cardSeatApproach(cardSeat);
    }
    if (!approach) return false;
    if (cardSeat) this.cards.remove(sessionId);
    this.chairApproaches.delete(sessionId);
    player.seatId = "";
    player.usingComputer = false;
    player.x = approach.x;
    player.y = approach.y;
    player.moving = false;
    this.lastMove.set(sessionId, { ...approach, at: Date.now() });
    return true;
  }

  private handleComputer(client: Client, payload: ComputerPayload) {
    const player = this.state.players.get(client.sessionId);
    if (!player?.connected || !payload) return;
    if (payload.action === "close") {
      player.usingComputer = false;
      return;
    }
    if (
      !isFloorId(player.floor) ||
      !seatById(player.seatId, player.floor)?.computer
    )
      return;
    if (payload.action === "open") player.usingComputer = true;
    if (payload.action === "dotnet" && player.usingComputer && ["home", "people", "floors"].includes(payload.page))
      readPage(this.dotOS.system, this.mainframe);
  }

  private drinkWater(client: Client, player: PlayerState, station: StationDef) {
    if (
      distance(player.x, player.y, station.x, station.z) >
      station.radius + 0.4
    ) {
      this.toast(client, "Step closer to the water cooler.", "warn");
      return;
    }
    const now = Date.now();
    if (
      now - (this.lastWaterAt.get(client.sessionId) ?? 0) <
      WATER_COOLDOWN_MS
    ) {
      this.toast(client, "Give the cooler a moment.");
      return;
    }

    this.lastWaterAt.set(client.sessionId, now);
    player.moving = false;
    player.drinking = true;
    this.toast(client, "You take a drink.");
    this.waterUntil.set(client.sessionId, now + WATER_DRINK_MS);
  }

  private handleElevator(client: Client, payload: ElevatorPayload) {
    const player = this.state.players.get(client.sessionId);
    if (
      !player?.connected ||
      player.seatId ||
      player.drinking ||
      player.eatingUntil ||
      !isFloorId(payload?.from) ||
      !isFloorId(payload.to)
    )
      return;
    if (player.floor !== payload.from || payload.from === payload.to) return;
    const station = stationById("elevator", player.floor);
    if (
      !station ||
      distance(player.x, player.y, station.x, station.z) > station.radius + 0.4
    ) {
      this.toast(client, "Step closer to the elevator.", "warn");
      return;
    }
    const riding = ridingCreature(this.state, client.sessionId);
    const personalRiding = this.personalMountFor(client.sessionId);
    const radius = personalRiding ? PERSONAL_MOUNT_MOVEMENT[personalRiding.kind].radius : riding ? CREATURES[riding].radius : PLAYER_RADIUS;
    if (!isWalkable(ELEVATOR.landingX, ELEVATOR.z, radius, payload.to))
      return;

    const basement = payload.to === BASEMENT_FLOOR;
    const authorized = this.profileIds.has(client.sessionId) && (!basement || payload.password === B1_PASSWORD);
    const trip = dispatchElevator(this.dotOS.system, this.mainframe, authorized, player.floor, payload.to);
    if (basement) client.send("b1:access", {target:"elevator",ok:!!trip,error:trip ? undefined : "Incorrect B1 password."});
    if (!trip) return;
    const presence = this.presence.get(client.sessionId)!;
    presence.root = false;
    presence.atConsole = false;
    presence.b1Reply = "";
    if (basement) this.blackout.enter({id:this.profileIds.get(client.sessionId)!, name:player.name});
    logOS(this.dotOS, Date.now(), "SYS   Elevator " + trip.route);
    this.paperPlanes.release(client.sessionId);
    this.danceOff.release(client.sessionId);
    this.photoBooth.release(client.sessionId);
    player.floor = trip.destination;
    player.x = ELEVATOR.landingX;
    player.y = ELEVATOR.z;
    player.dir = "left";
    player.moving = false;
    this.syncCreatureToRider(client.sessionId, player);
    if (personalRiding) personalRiding.floor = trip.destination;
    this.lastMove.set(client.sessionId, {
      x: player.x,
      y: player.y,
      at: Date.now(),
    });
  }

  movePlayers(from: FloorId, to: FloorId, playerId?: string): number {
    if (this.blackout.active) return 0;
    const moving = [...this.state.players].filter(([id, player]) => player.floor === from &&
      (playerId === undefined || id === playerId));
    for (const [id] of moving) {
      this.rcRace.leave(id);
      this.shootout.leave(id);
      this.swagSprint.leave(id);
      this.golf.leave(id);
      this.cards.leaveEvent(id);
      this.relocate(id, to);
      this.toast(this.client(id), `The event host moved you to ${floorLabel(to)}.`);
    }
    return moving.length;
  }

  private relocate(id: string, floor: FloorId): void {
    const player = this.state.players.get(id);
    if (!player) return;
    const cardSeat = player.floor === CARD_TABLE.floor && isCardTableSeat(player.seatId);
    this.standUp(id, player);
    if (cardSeat && player.seatId) this.cards.remove(id);
    this.chairApproaches.delete(id);
    this.paperPlanes.release(id);
    this.danceOff.release(id);
    this.photoBooth.release(id);
    this.releaseCreature(id);
    this.releasePersonalMount(id);
    this.kitchen.release(id);
    this.maintenance.release(id);
    this.waterUntil.delete(id);
    player.drinking = false;
    if (player.eatingUntil) player.food = null;
    player.eatingUntil = 0;
    player.seatId = "";
    player.usingComputer = false;
    player.moving = false;
    player.relocationId = (player.relocationId ?? 0) + 1;
    const presence = this.presence.get(id)!;
    const game = this.hostedActivity(id);
    const origin = presence.beforeGame;
    // A hosted game temporarily moves the entire room. Restore each safe
    // standing spot on return instead of stacking everyone at the lift.
    if (game) presence.beforeGame ??= { floor: player.floor, x: player.x, y: player.y, dir: player.dir };
    else delete presence.beforeGame;
    if (!game && origin?.floor === floor && isWalkable(origin.x, origin.y, PLAYER_RADIUS, floor)) {
      Object.assign(player, origin);
    } else if (floor !== player.floor) {
      player.floor = floor;
      player.x = ELEVATOR.landingX;
      player.y = ELEVATOR.z;
      player.dir = "left";
    }
    this.lastMove.set(id, { x: player.x, y: player.y, at: Date.now() });
    presence.activity = game ?? "Exploring";
    presence.atConsole = false;
    presence.root = false;
    presence.b1Reply = "";
  }

  private nearStation(player: PlayerState, station: StationDef): boolean {
    return (
      distance(player.x, player.y, station.x, station.z) <= station.radius + 0.4
    );
  }

  private writeBoard(client: Client, payload: BoardNotePayload) {
    const player = this.state.players.get(client.sessionId);
    if (
      !player?.connected ||
      player.seatId ||
      player.drinking ||
      !isFloorId(player.floor)
    )
      return;
    const station = stationById("whiteboard", player.floor);
    const text = cleanBoardNote(payload?.text);
    const now = Date.now();
    if (
      !text ||
      !station ||
      !this.nearStation(player, station)
    )
      return;
    if (now - (this.lastBoardAt.get(client.sessionId) ?? 0) < 900)
      return client.send("board:reply", { error: "Give the board a moment, then try again." });
    const note = { id: crypto.randomUUID(), author: player.name, text };
    const result = postNote(this.dotOS.system, this.mainframe, note);
    if (result === "full") return client.send("board:reply", { error: "Queue full. Post your draft after recovery." });
    this.lastBoardAt.set(client.sessionId, now);
    logOS(this.dotOS, now, "SYS   Whiteboard post " + result);
    client.send("board:reply", { text, queued: result === "queued" });
  }

  private uniqueName(base: string, exceptId?: string): string {
    const names = new Set(
      [...this.state.players].filter(([id]) => id !== exceptId).map(([, player]) => player.name),
    );
    if (!names.has(base)) return base;
    for (let i = 2; i < 100; i += 1) {
      const candidate = `${base} ${i}`;
      if (!names.has(candidate)) return candidate;
    }
    return `${base} ${Math.floor(Math.random() * 900) + 100}`;
  }

  private toast(client: Client, text: string, tone: ToastTone = "info") {
    client.send("toast", { text, tone });
  }
}
