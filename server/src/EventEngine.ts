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
  BLUFF_TABLE,
  CARD_FLOOR,
  CARD_TABLES,
  CLASH_TABLE,
  OFFICE_LEVELS,
  cardTableForSeat,
  type CardTableDef,
  ELEVATOR,
  SEAT_RADIUS,
  seatDistance,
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
import { isDotId } from "../../shared/dots";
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
import { advanceVisit, answerTraining, createVisit, TRAINING, type SecurityVisit, type TimeoutSeconds } from "../../shared/security";
import { escortPath } from "./SecurityRoute";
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
import {
  CAMEL_CROSSING,
  MOUNT_REWARDS,
  PERSONAL_MOUNT,
  PERSONAL_MOUNT_SADDLES,
  PERSONAL_MOUNT_SOURCES,
  PERSONAL_MOUNTS,
  isPersonalMountKind,
  isPersonalMountSource,
  isPersonalMountVisible,
  mountForRider,
  personalMountDirection,
  personalMountHome,
  personalMountKey,
  personalMountLabel,
  personalMountPose,
  safePersonalMountSpot,
  type PersonalMountAction,
  type PersonalMountKind,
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
  beforeGame?: Pick<PlayerState, "floor" | "x" | "y" | "dir"> & { food?: PlayerState["food"] };
  atConsole?: boolean;
  lastTap?: number;
  root?: boolean;
  b1Reply?: string;
}
export interface EventTransport {
  cardsChanged(id: string): void;
  send(id: string, type: string, payload: unknown): void;
  broadcast(type: string, payload: unknown): void;
}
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
  readonly blackout = new BlackoutRace((profileId) => this.awardScoredMount(profileId, "blackout"));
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
  readonly danceOff = new DanceOff(this.state, (id, text) => this.toast(this.client(id), text), this.recordGame,
    () => this.eventStandings.takeArmed("dance-off"),
    (id) => this.awardScoredMount(this.profileIds.get(id), "dance-off"),
    (id, floor, spot) => this.relocate(id, floor, spot));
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
  // Explicit exits release capacity. A new player ID on the same profile still serves the remainder.
  private absentVisits = new Map<string, { visit: SecurityVisit; floor: FloorId; x: number; y: number }>();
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
    if (this.danceOff.has(id)) return EVENT_GAMES["dance-off"];
    if (this.golf.has(id)) return GOLF_TITLE;
    if (this.cards.inDuel(id)) return DUEL_TITLE;
    if (this.cards.inEvent(id)) return this.cards.inLongTable(id) ? LONG_TABLE_TITLE : CARD_EVENT_TITLE;
    return null;
  }

  get hostedGameRunning(): boolean {
    return this.blackout.active || this.rcRace.running || this.shootout.running ||
      this.swagSprint.running || this.danceOff.running || this.cards.eventRunning || this.golf.running;
  }

  get positioningPlayers(): boolean {
    return !!this.waitingGame || this.cards.seating;
  }

  get hostedLobby(): HostedGameLobby | null {
    return this.waitingGame;
  }

  prepareHostedGame(game: HostedGameId, scored: boolean, format?: CardEventFormat, duel?: DuelSettings): HostedGameLobby | null {
    if (this.waitingGame || this.hostedGameRunning) return null;
    const resolvedFormat = game === "dot-bluff" ? format ?? "tables" : undefined;
    if (game === "dot-clash" && !duel) return null;
    const lobby: HostedGameLobby = {
      id: crypto.randomUUID(),
      game,
      scored: scored && this.eventStandings.canScore(game),
      ...(resolvedFormat ? { format: resolvedFormat } : {}),
      ...(duel ? { duel } : {}),
      title: game === "dot-clash" ? DUEL_TITLE : game === "dot-bluff" ? cardEventTitle(resolvedFormat) : EVENT_GAMES[game],
    };
    this.positionPlayers(lobby);
    return lobby;
  }

  private readonly hostedGames = {
    "rc-race": this.rcRace,
    [SHOOTOUT_ID]: this.shootout,
    "swag-sprint": this.swagSprint,
    "dance-off": this.danceOff,
    "dot-bluff": this.cards,
    "dot-clash": this.cards,
    [GOLF_ID]: this.golf,
  } satisfies Record<HostedGameId, { start(now: number): boolean }>;

  private positionPlayers(lobby: HostedGameLobby) {
    // Release any previous activities before taking the players' return positions.
    this.interruptGames();
    this.waitingGame = lobby;
    const game = this.hostedGames[lobby.game];
    if (game instanceof CardGames) {
      this.cards.prepare(lobby);
    } else {
      game.prepare(lobby.id, lobby.scored);
      for (const [id, player] of this.state.players)
        if (player.connected && !player.security) game.join(id, player);
    }
  }

  startHostedGame(lobbyId: string): boolean {
    const lobby = this.waitingGame;
    if (!lobby || lobby.id !== lobbyId || this.blackout.active ||
        this.onlineCount(true) < HOSTED_GAME_MIN_PLAYERS[lobby.game]) return false;
    if (!this.hostedGames[lobby.game].start(Date.now())) return false;
    this.waitingGame = null;
    return true;
  }

  cancelHostedGame(lobbyId: string): boolean {
    if (!this.waitingGame || this.waitingGame.id !== lobbyId) return false;
    this.interruptGames();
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
    const connected = [...this.state.players].filter(([, player]) => player.connected && !player.security);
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
    if (action.action === "trigger-blackout" && action.scored &&
        !this.eventStandings.canScore(action.scenario ? "blackout-defense" : "blackout")) return false;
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
      if (player?.floor === BASEMENT_FLOOR && !player.security && player.connected && this.blackout.view.phase === "running")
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
    if (!p || p.security || p.floor !== BASEMENT_FLOOR || !presence) return empty;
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
        !nearOperations(player.x, player.y, 0.4) || this.positioningPlayers || this.hostedActivity(id) ||
        player.seatId || player.drinking || player.eatingUntil || mountForRider(this.state, id) || b.runId !== runId || b.phase === "briefing") return;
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
        player.seatId || player.drinking || player.eatingUntil || mountForRider(this.state, id))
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
      if (presence.b1Reply.endsWith("changed")) {
        this.blackout.recordOperator(actor);
        incidentRecord(c,player.name,presence.b1Reply);
      }
      return;
    }
    if (type === "b1" && payload?.action !== "execute") return;
    const command = type === "dot-os" ? payload : {cwd:"/work",line:payload.command};
    const reply = execute(c,os,machine,reading,actor,command,now,session?.hints ?? [],this.dotOS.system);
    if (!reply.error) this.blackout.recordOperator(actor);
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
    const absent = this.absentVisits.get(profileId);
    if (player && absent) {
      this.absentVisits.delete(profileId);
      const security = advanceVisit(absent.visit, Date.now());
      if (security) Object.assign(player, { security, floor: absent.floor, x: absent.x, y: absent.y });
    }
  }
  allowEntry(id: string, authenticatedProfile: string) {
    return checkAccess(this.dotOS.system, this.mainframe,
      this.state.players.has(id) && this.profileIds.get(id) === authenticatedProfile);
  }
  private joinHostedGame(id: string, player: PlayerState) {
    if (!player.connected || player.security) return;
    this.rcRace.join(id, player);
    this.shootout.join(id, player);
    this.swagSprint.join(id, player);
    this.danceOff.join(id, player);
    this.golf.join(id, player);
    this.cards.syncSeats(this.waitingGame);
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
    this.joinHostedGame(id, player);
    this.lastMove.set(id, { x: player.x, y: player.y, at: Date.now() });
    this.peak = Math.max(this.peak, this.onlineCount());
    if (!player.security && player.floor === BASEMENT_FLOOR) this.blackout.enter({id:this.profileIds.get(id) ?? id, name:player.name});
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
    if (this.positioningPlayers && presence.beforeGame) {
      this.withdraw(id);
      this.relocate(id, presence.beforeGame.floor);
    }
    if (!this.danceOff.running) this.danceOff.release(id);
    this.photoBooth.release(id);
    this.paperPlanes.release(id);
    this.releasePersonalMount(id);
    this.maintenance.release(id);
    // Keep card seats and private games during the existing reconnect grace period.
    if (leave || player.floor !== CARD_FLOOR || !isCardTableSeat(player.seatId)) {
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
    this.withdraw(id);
    this.photoBooth.release(id);
    this.paperPlanes.release(id, true);
    this.releasePersonalMount(id);
    this.maintenance.release(id);
    this.kitchen.release(id);
    this.cards.remove(id);
    const player = this.state.players.get(id), profile = this.profileIds.get(id);
    if (player?.security && profile) {
      const { floor, x, y, security: visit } = player;
      this.absentVisits.set(profile, { visit, floor, x, y });
    }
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
    if (player.security) {
      // Even stale messages from a previous seat or a modified client cannot escape.
      if (type === "training" && payload?.startedAt === player.security.startedAt &&
          answerTraining(player.security, payload.question, payload.answer, presence.lastSeenAt)) {
        presence.lastActiveAt = presence.lastSeenAt;
        return "training-progress";
      }
      return;
    }
    if (type === "elevator") {
      this.handleElevator(client, payload);
      return;
    }
    // Everyone can still ping and reconnect, but no game or office input
    // is accepted before the host starts or while the tables await the deal.
    if (this.positioningPlayers) return;
    if (type === "personal-mount" || type === "camel") {
      if (this.hostedActivity(id) || (this.blackout.active && payload?.action === "claim")) return;
      this.handlePersonalMount(client, player, payload);
      return;
    }
    if (type === "activity") {
      const activity = payload?.activity === "card-table"
        ? cardTableForSeat(player.seatId)?.stationId : payload?.activity;
      if (this.blackout.active && isGameStation(activity)) return;
      presence.atConsole = activity === "server-console" && player.floor === BASEMENT_FLOOR;
      // Input updates repeat the active station. Only a new visit clears the display.
      if (!payload?.input && (presence.atConsole || activity === "rack-inspection")) presence.b1Reply = "";
      if (presence.atConsole) this.advanceMachine(presence.lastSeenAt);
      const personal = mountForRider(this.state, id);
      presence.activity = this.hostedActivity(id) ?? (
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
    if (type === "dance-off" && this.danceOff.has(id)) {
      this.danceOff.handle(id, payload, presence.lastSeenAt);
      return;
    }
    if (this.hostedActivity(id)) return;
    if (this.danceOff.isDancing(id) &&
      ["interact", "food", "maintenance", "cards", "computer", "board:write", "plane:throw", "emote"].includes(type)) {
      this.toast(client, "Finish the dance-off or leave the round before starting another activity.");
      return;
    }
    const personalRiding = mountForRider(this.state, id);
    if (personalRiding &&
      ["food", "maintenance", "cards", "computer", "board:write"].includes(type)) {
      this.toast(client, `Hop off ${personalMountLabel(personalRiding.ownerName, personalRiding.kind)} before starting another activity.`);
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
      case "cards": {
        // Hosted games were routed above. Office and practice games belong to the physical seat.
        const table = cardTableForSeat(player.seatId);
        if (player.floor === CARD_FLOOR && table && payload?.game === table.game) this.cards.handle(id, payload);
        break;
      }
      case "computer":
        this.handleComputer(client, payload);
        break;
      case "board:write":
        this.writeBoard(client, payload);
        break;
      case "dot:pin": {
        const board = stationById("dots", player.floor);
        if (board && this.nearStation(player, board) && (payload?.id === null || isDotId(payload?.id))) {
          player.dotPin = payload.id;
        }
        break;
      }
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
    for (const p of this.state.players.values()) if (p.connected && !p.security && p.floor === BASEMENT_FLOOR) return true;
    return false;
  }
  tick(now = Date.now()) {
    for (const [profile, { visit }] of this.absentVisits)
      if (now >= visit.endsAt) this.absentVisits.delete(profile);
    for (const [id, player] of this.state.players) {
      if (!player.security) continue;
      const next = advanceVisit(player.security, now);
      if (next) player.security = next;
      else this.releaseSecurity(id, player.security.startedAt, now);
    }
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
      ...[...this.absentVisits.values()].map(({ visit }) => visit.endsAt),
      ...[...this.state.players.values()].flatMap(({ security }) =>
        security ? [security.escort ? security.arrivesAt : security.endsAt] : []),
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
      paperPlanes: this.paperPlanes.view,
      danceOff: this.danceOff.view,
      danceResults: this.danceOff.results,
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
  private onlineCount(eligibleOnly = false) {
    let count = 0;
    for (const player of this.state.players.values()) if (player.connected && (!eligibleOnly || !player.security)) count++;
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
        security: p.security && { startedAt: p.security.startedAt, escorting: !!p.security.escort,
          endsAt: p.security.endsAt, completed: p.security.completed },
        activity: p.security ? (p.security.escort ? "Security escort" :
          p.security.completed === TRAINING.length ? "Training complete" : "Conduct training") :
          this.danceOff.isDancing(id) ? "Dance-off" :
          this.hostedActivity(id) ?? (seatById(p.seatId, p.floor)?.kind === "capsule" ? "Sleeping" : presence.activity),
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
      danceOff: this.danceOff.summary,
      localDanceEnabled: this.danceOff.localEnabled,
      danceResults: this.danceOff.results,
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
          gatheringBlocked: this.hostedGameRunning,
          positioningPlayers: this.positioningPlayers,
        };
      case "blackout":
        return {
          view, updatedAt, online: this.onlineCount(),
          blackout: this.blackout.active ? this.adminBlackout() : { ...this.blackout.view, operators: [] },
          scoredRoundUsed: !this.eventStandings.canScore("blackout"),
          defenseRoundUsed: !this.eventStandings.canScore("blackout-defense"),
          canPrepare: !this.blackout.active,
        };
      case "group-games":
        return {
          view, updatedAt, capacity: this.capacity, online: this.onlineCount(true),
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
      paperPlanes: this.paperPlanes.serialize(),
      danceOff: this.danceOff.serialize(),
      photoBooth: this.photoBooth.view,
      hostedLobby: this.waitingGame,
      rcRace: this.rcRace.serialize(),
      shootout: this.shootout.serialize(),
      swagSprint: this.swagSprint.serialize(),
      golf: this.golf.serialize(),
      eventStandings: this.eventStandings.serialize(),
      absentVisits: this.absentVisits,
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
  restore(saved: Omit<ReturnType<EventEngine["serialize"]>, "absentVisits" | "personalMounts" | "danceOff" | "photoBooth" | "hostedLobby" | "rcRace" | "shootout" | "swagSprint" | "golf" | "eventStandings" | "profileIds" | "blackout" | "cluster" | "entries" | "mainframe" | "dotOS"> & {
    personalMounts?: Map<string, PersonalMountState> | PersonalMountState[];
    /** Legacy camel-only saves from before prestige mounts. */
    personalCamels?: Map<string, PersonalMountState> | PersonalMountState[];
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
    absentVisits?: EventEngine["absentVisits"];
    profileIds?: Map<string, string>;
  }) {
    this.waitingGame = saved.hostedLobby ?? null;
    this.absentVisits = saved.absentVisits ?? new Map();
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
      if (!isDotId(player.dotPin)) delete player.dotPin;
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
      // A saved nap can predate the move from the elevator lobby to the northwest corner.
      const seat = seatById(player.seatId, player.floor);
      if (seat?.kind === "capsule" && (player.x !== seat.x || player.y !== seat.z)) {
        player.x = seat.x;
        player.y = seat.z;
        saved.chairApproaches.set(id, { x: seat.x, y: seat.z + 1.9 });
      }
      // Floor 2 furniture can cover a saved standing position.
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
      if (player.floor !== CARD_FLOOR) continue;
      // Before the room split, Bluff players also occupied Room 1's chairs.
      const oldIndex = CLASH_TABLE.seatIds.indexOf(player.seatId);
      if (oldIndex >= 0 && (saved.cards?.bluff.players.some(p => p.id === id) ||
        saved.cards?.solo?.some(match => match.ownerId === id && match.game === "dot-bluff"))) {
        player.seatId = BLUFF_TABLE.seatIds[oldIndex];
        this.chairApproaches.delete(id);
      }
      const seat = seatById(player.seatId, CARD_FLOOR);
      // Move visitors off the removed sofa or out of newly placed furniture.
      if (!seat && (player.seatId || !isWalkable(player.x, player.y, PLAYER_RADIUS, CARD_FLOOR))) {
        player.seatId = "";
        player.x = BLUFF_TABLE.entranceX;
        player.y = -1.5;
        player.moving = false;
        this.chairApproaches.delete(id);
      }
      if (!seat || !isCardTableSeat(seat.id)) continue;
      player.x = seat.x;
      player.y = seat.z;
      const approach = this.chairApproaches.get(id);
      if (!approach || !isWalkable(approach.x, approach.y, PLAYER_RADIUS, CARD_FLOOR)) {
        const fallback = this.cardSeatApproach(seat);
        if (fallback) this.chairApproaches.set(id, fallback);
      }
    }
    this.waterUntil = saved.waterUntil;
    this.lastWaterAt = saved.lastWaterAt;
    this.lastEmoteAt = saved.lastEmoteAt;
    this.lastBoardAt = saved.lastBoardAt;
    const restoredRiders = new Set<string>();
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
      // Older saves predate Blackout prizes and the switch to reindeer for Dance-offs.
      const source = isPersonalMountSource(savedMount.source)
        ? savedMount.source
        : kind === "camel" ? "camel-crossing" : kind === "unicorn" ? "dance-off" : "scavenger-hunt";
      const floor = isFloorId(savedMount.floor) ? savedMount.floor : GROUND_FLOOR;
      const savedHome = Number.isFinite(savedMount.homeX) && Number.isFinite(savedMount.homeZ) &&
        isWalkable(savedMount.homeX, savedMount.homeZ, PERSONAL_MOUNT.radius, floor)
        ? { homeX: savedMount.homeX, homeZ: savedMount.homeZ, wanderRadius: savedMount.wanderRadius }
        : personalMountHome(kind, floor, savedMount.ownerId);
      const rider = savedMount.riderId ? this.state.players.get(savedMount.riderId) : undefined;
      const validRider = Boolean(rider?.connected && !restoredRiders.has(savedMount.riderId) &&
        this.profileIds.get(savedMount.riderId) === savedMount.ownerId &&
        !rider.seatId && !rider.usingComputer && !rider.drinking && !rider.eatingUntil && !rider.food &&
        isFloorId(rider.floor) && isWalkable(rider.x, rider.y, PERSONAL_MOUNT.radius, rider.floor));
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
    // Older saves held a waiting room without the game itself.
    else if (this.waitingGame && !this.hostedGameRunning) this.positionPlayers(this.waitingGame);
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
    const personalRiding = mountForRider(this.state, client.sessionId);
    const radius = personalRiding ? PERSONAL_MOUNT.radius : PLAYER_RADIUS;
    // Mounts are wider than a coworker; validate the full short movement segment
    // so a delayed packet cannot jump it through a desk or partition.
    const steps = personalRiding ? Math.max(1, Math.ceil(moved / (radius * 0.6))) : 1;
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
    const mount = mountForRider(this.state, riderId);
    if (!mount) return;
    const player = this.state.players.get(riderId);
    const now = Date.now();
    const spot = safePersonalMountSpot(mount.floor, player?.x ?? mount.x, player?.y ?? mount.y);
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
    const byStanding = new Map<string, PersonalMountKind[]>();
    for (const mount of this.state.personalMounts.values()) {
      const standingId = this.eventStandings.profile(mount.ownerId)?.id;
      if (!standingId) continue;
      const trophies = byStanding.get(standingId) ?? [];
      if (!trophies.includes(mount.kind)) trophies.push(mount.kind);
      byStanding.set(standingId, trophies);
    }
    const owners = JSON.stringify([...byStanding]);
    const cache = this.trophyCache;
    if (cache?.standings === standings && cache.owners === owners) return cache.rows;
    const rows = standings.map((standing) => {
      const trophies = byStanding.get(standing.id);
      return trophies ? { ...standing, trophies } : standing;
    });
    this.trophyCache = { standings, owners, rows };
    return rows;
  }

  /** A race winner may have left before settlement. Their mount starts away until recalled. */
  private spawnPersonalMount(
    ownerId: string,
    source: keyof typeof MOUNT_REWARDS,
    player?: PlayerState,
  ): PersonalMountState | null {
    const kind = MOUNT_REWARDS[source];
    const ownerName = player?.name ?? this.eventStandings.profile(ownerId)?.name;
    const key = personalMountKey(kind, ownerId);
    if (!ownerName || this.state.personalMounts.has(key)) return null;
    const now = Date.now();
    const floor = player?.floor ?? GROUND_FLOOR;
    const home = personalMountHome(kind, floor, ownerId);
    const near = player ? safePersonalMountSpot(floor, player.x, player.y, 0.8) : home;
    const saddle = player?.appearance
      ? (OUTFIT_COLORS[player.appearance.outfit]?.color ?? PERSONAL_MOUNT_SADDLES[kind])
      : PERSONAL_MOUNT_SADDLES[kind];
    const mount: PersonalMountState = {
      kind,
      source,
      ownerId,
      ownerName,
      saddle,
      awardedAt: now,
      activeUntil: player ? now + PERSONAL_MOUNT.activeMs : 0,
      floor,
      riderId: "",
      mode: player ? "called" : "wander",
      homeX: near.homeX,
      homeZ: near.homeZ,
      wanderRadius: near.wanderRadius,
      phase: now / 1000,
      x: home.homeX,
      y: home.homeZ,
      dir: "down",
      calledAt: player ? now : 0,
      callUntil: player ? now + 2_800 : 0,
      callFromX: home.homeX,
      callFromZ: home.homeZ,
      callToX: near.homeX,
      callToZ: near.homeZ,
      lastCallAt: 0,
    };
    this.state.personalMounts.set(key, mount);
    return mount;
  }

  private awardScoredMount(ownerId: string | undefined, source: "blackout" | "dance-off"): boolean {
    if (!ownerId) return false;
    const [sessionId, player] = [...this.state.players].find(([id, p]) =>
      p.connected && this.profileIds.get(id) === ownerId) ?? [];
    const mount = this.spawnPersonalMount(ownerId, source, player);
    if (!mount) return false;
    this.broadcast("toast", {
      text: source === "dance-off"
        ? `${mount.ownerName} wins the Dance-off, the crown for two minutes and a ${mount.kind} to keep!`
        : `${mount.ownerName} wins ${PERSONAL_MOUNT_SOURCES[source]} and earns a ${mount.kind} of their own!`,
      tone: "success",
    });
    if (sessionId) this.toast(this.client(sessionId), `Your ${mount.kind} is on the way. You can recall it anytime.`, "success");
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
    if (!this.spawnPersonalMount(ownerId, "camel-crossing", player)) return;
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
    const spot = safePersonalMountSpot(player.floor, player.x, player.y, 0.8);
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
    const riding = mountForRider(this.state, client.sessionId);
    if (riding) {
      this.toast(client, `Hop off your ${riding.kind} before hopping on your ${kind}.`);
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
    const now = Date.now();
    if (!isPersonalMountVisible(mount, now)) {
      this.toast(client, `${label} is away. Recall it from the HUD card.`, "info");
      return;
    }
    const pose = personalMountPose(mount, now);
    if (distance(player.x, player.y, pose.x, pose.y) > PERSONAL_MOUNT.interactRadius) {
      this.toast(client, `Walk closer to your ${kind} to hop on.`, "info");
      return;
    }
    if (!isWalkable(pose.x, pose.y, PERSONAL_MOUNT.radius, mount.floor)) return;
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
        const clearOfPersonal = [...this.state.personalMounts.values()].every((other) => {
          if (other === mount || other.floor !== player.floor || !isPersonalMountVisible(other, now)) return true;
          const pose = personalMountPose(other, now);
          return distance(x, y, pose.x, pose.y) >= PERSONAL_MOUNT.radius + PLAYER_RADIUS;
        });
        if (clearOfPersonal && [0.25, 0.5, 0.75, 1].every((t) =>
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
    const spot = safePersonalMountSpot(player.floor, mountX, mountY);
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
    const personalRiding = mountForRider(this.state, client.sessionId);
    if (personalRiding) {
      this.toast(client, `Hop off ${personalMountLabel(personalRiding.ownerName, personalRiding.kind)} before starting another activity.`);
      return;
    }
    if (player.seatId) {
      if (payload.stationId === "stand" && !this.standUp(client.sessionId, player))
        this.rejectInteract(client, player, payload.stationId, "unavailable");
      return;
    }
    if (payload.stationId.startsWith("tap:")) {
      const pod = seatById(payload.stationId.slice(4), player.floor);
      if (pod?.kind !== "capsule" || seatDistance(player.x, player.y, pod) > SEAT_RADIUS + 0.24) return;
      const sleeper = [...this.state.players].find(([, p]) => p.connected && p.seatId === pod.id);
      if (!sleeper) return;
      const [id, coworker] = sleeper;
      const presence = this.presence.get(id)!;
      const now = Date.now();
      if (now - (presence.lastTap ?? 0) < 5_000) return;
      presence.lastTap = now;
      this.toast(client, `${coworker.name} snores louder.`);
      this.toast(this.client(id), `${player.name} tapped on the glass. You dream of a doorbell.`);
      this.broadcast("emote", { id, emote: "shrug" });
      return;
    }
    const seat = seatById(payload.stationId, player.floor);
    if (seat) {
      this.sitDown(client, player, seat);
      return;
    }
    const station = stationById(payload.stationId, player.floor);
    const table = CARD_TABLES.find(t => t.stationId === payload.stationId);
    if (table) {
      if (!station || !this.nearStation(player, station))
        return this.rejectInteract(client, player, payload.stationId, "too-far");
      return this.sitAtCardTable(client, player, table);
    }
    if (!station?.network) return;

    if (station.id === "water") {
      this.drinkWater(client, player, station);
    }
  }

  private sitDown(client: Client, player: PlayerState, seat: SeatDef) {
    if (seatDistance(player.x, player.y, seat) > SEAT_RADIUS + 0.24) {
      // The client may have predicted the sit from a slightly newer position.
      this.toast(client, "Step closer to that seat.", "warn");
      this.rejectInteract(client, player, seat.id, "too-far");
      return;
    }
    for (const coworker of this.state.players.values()) {
      if (coworker.floor === player.floor && coworker.seatId === seat.id) {
        this.toast(client, seat.kind === "capsule" ? "Someone is already asleep here." : "Someone is already sitting there.");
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
    const table = cardTableForSeat(seat.id)!;
    const backX = -Math.sin(seat.angle);
    const backZ = -Math.cos(seat.angle);
    const candidates = [
      { x: seat.x + backX * 0.68, y: seat.z + backZ * 0.68 },
      { x: seat.x + backX * 0.68 + backZ * 0.5, y: seat.z + backZ * 0.68 - backX * 0.5 },
      { x: seat.x + backX * 0.68 - backZ * 0.5, y: seat.z + backZ * 0.68 + backX * 0.5 },
      { x: table.entranceX, y: table.entranceZ },
    ];
    return candidates.find(({ x, y }) => isWalkable(x, y, PLAYER_RADIUS, CARD_FLOOR));
  }

  private sitAtCardTable(client: Client, player: PlayerState, table: CardTableDef) {
    const order = [table.seatIds[1], ...table.seatIds.filter((_, i) => i !== 1)];
    const seat = order.map((id) => seatById(id, CARD_FLOOR)).find((candidate) =>
      candidate && ![...this.state.players.values()].some((coworker) =>
        coworker.floor === CARD_FLOOR && coworker.seatId === candidate.id));
    if (!seat) {
      this.toast(client, "All eight card-table seats are occupied. Try again when a seat is free.", "warn");
      this.rejectInteract(client, player, table.stationId, "occupied");
      return;
    }
    const approach = this.cardSeatApproach(seat);
    if (!approach) {
      this.rejectInteract(client, player, table.stationId, "unavailable");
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
    const cardSeat = player.floor === CARD_FLOOR && isCardTableSeat(player.seatId)
      ? seatById(player.seatId, CARD_FLOOR) : undefined;
    let approach = this.chairApproaches.get(sessionId);
    if (cardSeat && (!approach || !isWalkable(approach.x, approach.y, PLAYER_RADIUS, CARD_FLOOR))) {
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
    const reject = (error = "The elevator is unavailable. Try again.") =>
      client.send("elevator:rejected", { error });
    if (this.positioningPlayers || this.hostedActivity(client.sessionId)) return reject();
    if (
      !player?.connected ||
      player.seatId ||
      player.drinking ||
      player.eatingUntil ||
      !isFloorId(payload?.from) ||
      !isFloorId(payload.to)
    )
      return reject();
    if (player.floor !== payload.from || payload.from === payload.to) return reject();
    const presence = this.presence.get(client.sessionId)!;
    presence.lastActiveAt = Date.now();
    const station = stationById("elevator", player.floor);
    if (
      !station ||
      distance(player.x, player.y, station.x, station.z) > station.radius + 0.4
    ) {
      return reject("Step closer to the elevator.");
    }
    const personalRiding = mountForRider(this.state, client.sessionId);
    const radius = personalRiding ? PERSONAL_MOUNT.radius : PLAYER_RADIUS;
    if (!isWalkable(ELEVATOR.landingX, ELEVATOR.z, radius, payload.to))
      return reject();

    const basement = payload.to === BASEMENT_FLOOR;
    const authorized = this.profileIds.has(client.sessionId) && (!basement || payload.password === B1_PASSWORD);
    const trip = dispatchElevator(this.dotOS.system, this.mainframe, authorized, player.floor, payload.to);
    if (basement) client.send("b1:access", {target:"elevator",ok:!!trip,error:trip ? undefined : "Incorrect B1 password."});
    if (!trip) {
      if (!basement) reject();
      return;
    }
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
    if (personalRiding) personalRiding.floor = trip.destination;
    this.lastMove.set(client.sessionId, {
      x: player.x,
      y: player.y,
      at: Date.now(),
    });
  }

  callSecurity(id: string, seconds: TimeoutSeconds) {
    const player = this.state.players.get(id);
    if (!player?.connected || player.security) return false;
    const floor = player.floor;
    this.withdraw(id);
    this.cards.remove(id);
    this.relocate(id, floor);
    const path = escortPath(floor, player.x, player.y);
    const pickup = path[path.length - 1];
    player.x = pickup.x;
    player.y = pickup.z;
    player.security = createVisit(path, seconds, Date.now());
    return true;
  }

  releaseSecurity(id: string, startedAt: number, now = Date.now()) {
    const player = this.state.players.get(id);
    if (!player?.security || player.security.startedAt !== startedAt) return false;
    delete player.security;
    this.relocate(id, GROUND_FLOOR);
    player.x = ELEVATOR.landingX;
    player.y = ELEVATOR.z;
    player.dir = "left";
    player.releasedAt = now;
    this.lastMove.set(id, { x: player.x, y: player.y, at: now });
    if (this.positioningPlayers) this.joinHostedGame(id, player);
    this.toast(this.client(id), "Security cleared you. Welcome back to reception!", "success");
    return true;
  }

  private withdraw(id: string) {
    this.rcRace.leave(id);
    this.shootout.leave(id);
    this.swagSprint.leave(id);
    this.danceOff.release(id);
    this.golf.leave(id);
    if (this.positioningPlayers) this.cards.syncSeats(this.waitingGame, id);
    else this.cards.leaveEvent(id);
  }

  movePlayers(from: FloorId, to: FloorId, playerId?: string): number {
    if (this.blackout.active) return 0;
    const moving = [...this.state.players].filter(([id, player]) => !player.security && player.floor === from &&
      (playerId === undefined || id === playerId));
    for (const [id] of moving) {
      this.withdraw(id);
      this.relocate(id, to);
      this.toast(this.client(id), `The event host moved you to ${floorLabel(to)}.`);
    }
    return moving.length;
  }

  private relocate(id: string, floor: FloorId, danceSpot?: { x: number; y: number }): void {
    const player = this.state.players.get(id);
    if (!player || player.security) return;
    const cardSeat = player.floor === CARD_FLOOR && isCardTableSeat(player.seatId);
    this.standUp(id, player);
    if (cardSeat && player.seatId) this.cards.remove(id);
    this.chairApproaches.delete(id);
    this.paperPlanes.release(id);
    if (!this.danceOff.running) this.danceOff.release(id);
    this.photoBooth.release(id);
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
    if (danceSpot) {
      if (presence.beforeGame) presence.beforeGame.food = player.food;
      player.food = null;
      player.floor = floor;
      player.x = danceSpot.x;
      player.y = danceSpot.y;
      player.dir = "down";
    } else if (!game && origin?.floor === floor && isWalkable(origin.x, origin.y, PLAYER_RADIUS, floor)) {
      Object.assign(player, origin);
    } else if (floor !== player.floor) {
      player.floor = floor;
      player.x = ELEVATOR.landingX;
      player.y = ELEVATOR.z;
      player.dir = "left";
    }
    if (!game && origin?.food) player.food = origin.food;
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
    const text = cleanBoardNote(payload?.text);
    const now = Date.now();
    if (!text || !OFFICE_LEVELS[player.floor].stations.some(station =>
      station.id === "whiteboard" && this.nearStation(player, station))) return;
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
