import { create } from "zustand";
import type { OperatorDesk } from "@shared/serverLayout";
import type {
  JoinOptions,
  OfficeView,
  PlayerView,
  ToastTone,
} from "@shared/protocol";
import { BASEMENT_FLOOR, GROUND_FLOOR, type FloorId } from "@shared/constants";
import { isKitchenStation, type KitchenStation } from "@shared/food";
import { BASKETBALL, SHOOTOUT_ID } from "@shared/basketball";
import { isGameStation, isSoloGame, SOLO_GAMES, type SoloGameId } from "@shared/soloGames";
import { bus } from "./game/bus";
import type { BasketballRound } from "./game/three/BasketballGame";
import type { GolfRound } from "./game/three/GolfGame";
import type { StationRound } from "./game/three/activities/StationActivity";
import { net } from "./game/net";
import type { StartupProgress } from "./game/startupAssets";
import type { WhiteboardView } from "./game/whiteboardView";
import { CARD_EVENT_PANEL, CARD_LONG_TABLE_PANEL, type CardGamesView } from "@shared/cardGames";
import { DUEL_PANEL } from "@shared/duel";
import { PHOTO_BOOTH } from "@shared/photoBooth";
import { GROUP_RC_PANEL } from "@shared/rcRace";
import { GROUP_SWAG_PANEL } from "@shared/swagSprint";
import { GROUP_GOLF_PANEL } from "@shared/deskGolf";

export interface ToastItem {
  id: string;
  text: string;
  tone: ToastTone;
}

export interface Prompt {
  id: string;
  kind: "station";
  label: string;
  icon: string;
}

export interface CardTableControl { id: string; label: string; disabled?: boolean; }

type Screen = "lobby" | "game";
type WorldPanel =
  | "conduct"
  | "reception"
  | "whiteboard"
  | "dots"
  | "computer"
  | "copier"
  | "exit"
  | "basketball"
  | "dance-off"
  | typeof SHOOTOUT_ID
  | KitchenStation
  | "server-console"
  | "rack-inspection"
  | "card-table"
  | typeof CARD_EVENT_PANEL
  | typeof CARD_LONG_TABLE_PANEL
  | typeof DUEL_PANEL
  | typeof GROUP_RC_PANEL
  | typeof GROUP_SWAG_PANEL
  | typeof GROUP_GOLF_PANEL
  | typeof PHOTO_BOOTH.id
  | SoloGameId;

interface GameState {
  screen: Screen;
  connecting: boolean;
  error: string | null;
  gameReady: boolean;
  bootPhase: "off" | "loading" | "ready" | "error";
  bootProgress: StartupProgress;
  bootAttempt: number;
  selfId: string | null;
  view: OfficeView | null;
  cards: CardGamesView | null;
  cardTableStatus: string;
  cardTableControls: CardTableControl[];
  toasts: ToastItem[];
  prompt: Prompt | null;
  paperPlaneMode: boolean;
  paperPlaneReadyAt: number;
  paperPlaneHitAt: number;
  paperPlaneNotice: string;
  emoteWheel: boolean;
  elevatorOpen: boolean;
  elevatorTrip: { to: FloorId; sessionVersion: number } | null;
  elevatorError: string | null;
  /** Eye-level walking mode, currently limited to B1. */
  firstPerson: boolean;
  worldPanel: WorldPanel | null;
  scoreboard: "event" | "race" | "shootout" | "swag" | "dance-off" | "card-event" | "golf" | null;
  blackoutReport: string | null;
  inspectedRackId: string | null;
  operatorDesk: OperatorDesk | null;
  basketballRound: BasketballRound | null;
  golfRound: GolfRound | null;
  stationRound: StationRound | null;
  computerViewReady: boolean;
  copierViewReady: boolean;
  whiteboardView: WhiteboardView | null;
  touchMode: boolean;
  powerOn: () => void;
  powerOff: () => void;
  join: (options: JoinOptions) => Promise<void>;
  resume: () => Promise<void>;
  leave: () => Promise<void>;
  sendEmote: (emote: Parameters<typeof net.sendEmote>[0]) => void;
  interact: () => void;
  standUp: () => void;
  setPrompt: (prompt: Prompt | null) => void;
  setPaperPlaneMode: (active: boolean) => void;
  toggleEmoteWheel: (open?: boolean) => void;
  setElevatorOpen: (open: boolean) => void;
  setFirstPerson: (open: boolean) => void;
  setWorldPanel: (panel: WorldPanel | null) => void;
  setScoreboard: (panel: GameState["scoreboard"]) => void;
  takeElevator: (floor: FloorId, password?: string) => void;
  addToast: (text: string, tone?: ToastTone) => void;
  dismissError: () => void;
}

const randomId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2);

function friendlyError(error: unknown): string {
  const candidate = error as { message?: unknown; code?: unknown };
  const message =
    (typeof candidate?.message === "string" && candidate.message) ||
    (typeof candidate?.code === "string" && candidate.code) ||
    String(error ?? "");
  if (/full|seat reservation|max clients/i.test(message)) {
    return "The event is full. Please try again shortly.";
  }
  if (/failed to fetch|networkerror|econnrefused|fetch failed/i.test(message)) {
    return "Can't reach the event server. Please try again.";
  }
  if (/access|activation|activate/i.test(message)) return message;
  if (/invalid|options/i.test(message)) {
    return "That join request was rejected. Double-check your name.";
  }
  return "Could not join the office. Please try again.";
}

const initialTouch =
  typeof window !== "undefined" &&
  (window.matchMedia?.("(pointer: coarse)").matches ||
    navigator.maxTouchPoints > 0);

const initialPaperPlanes = {
  paperPlaneMode: false,
  paperPlaneReadyAt: 0,
  paperPlaneHitAt: 0,
  paperPlaneNotice: "",
};

const closedElevator = { elevatorOpen: false, elevatorTrip: null, elevatorError: null };

const poweredOff = {
  whiteboardView: null,
  gameReady: false,
  bootPhase: "off" as const,
  bootProgress: { completed: 0, total: 0, label: "Starting the office system…" },
};

export const useGame = create<GameState>((set, get) => ({
  screen: "lobby",
  connecting: false,
  error: null,
  ...poweredOff,
  bootAttempt: 0,

  selfId: null,
  view: null,
  cards: null,
  cardTableStatus: "Taking your seat…",
  cardTableControls: [],
  toasts: [],
  prompt: null,
  ...initialPaperPlanes,
  emoteWheel: false,
  ...closedElevator,
  firstPerson: false,
  worldPanel: null,
  scoreboard: null,
  blackoutReport: null,
  inspectedRackId: null,
  operatorDesk: null,
  basketballRound: null,
  golfRound: null,
  stationRound: null,
  computerViewReady: false,
  copierViewReady: false,
  touchMode: initialTouch,

  powerOn: () => {
    if (get().bootPhase === "loading" || get().bootPhase === "ready") return;
    set((state) => ({
      bootPhase: "loading",
      bootProgress: poweredOff.bootProgress,
      bootAttempt: state.bootAttempt + 1,
      gameReady: false,
    }));
  },

  powerOff: () => set(poweredOff),

  resume: async () => {
    if (get().connecting || get().screen === "game") return;
    set({ connecting: true });
    try {
      if (await net.resume()) {
        get().powerOn();
        set({ screen: "game", selfId: net.selfId, error: null, ...initialPaperPlanes });
      }
    } catch {
      /* A fresh join remains available when a saved session expired. */
    } finally {
      set({ connecting: false });
    }
  },

  join: async (options) => {
    if (get().connecting) return;
    resetSnapshotBuffer();
    set({ connecting: true, error: null, cards: null, ...initialPaperPlanes });
    try {
      await net.connect(options);

      set({
        screen: "game",
        connecting: false,

        selfId: net.selfId,
        prompt: null,
        emoteWheel: false,
        ...closedElevator,
        firstPerson: false,
        worldPanel: hostedPanel(net.latest),
        scoreboard: null,
      });
    } catch (error) {
      console.error("[join]", error);
      set({ connecting: false, error: friendlyError(error) });
    }
  },

  leave: async () => {
    await net.leave();
    resetSnapshotBuffer();
    set({
      screen: "lobby",
      connecting: false,
      ...poweredOff,

      selfId: null,
      view: null,
      cards: null,
      toasts: [],
      prompt: null,
      ...initialPaperPlanes,
      emoteWheel: false,
      ...closedElevator,
      firstPerson: false,
      worldPanel: null,
      scoreboard: null,
    });
  },

  sendEmote: (emote) => {
    net.sendEmote(emote);
    set({ emoteWheel: false });
  },

  interact: () => {
    bus.emit("interact", undefined);
  },

  setPrompt: (prompt) => {
    const current = get().prompt;
    if (
      current?.id === prompt?.id &&
      current?.label === prompt?.label &&
      current?.kind === prompt?.kind
    ) {
      return;
    }
    set({ prompt });
  },

  setPaperPlaneMode: (active) => set({
    paperPlaneMode: active,
    paperPlaneNotice: "",
    prompt: null,
    ...(active && net.latest && { view: net.latest }),
  }),

  toggleEmoteWheel: (open) =>
    set((state) => ({ emoteWheel: open ?? !state.emoteWheel })),

  setElevatorOpen: (open) => {
    if (get().elevatorTrip) return;
    set({ elevatorOpen: open, elevatorError: null, prompt: null });
  },
  setFirstPerson: (open) => set({ firstPerson: open, prompt: null }),
  standUp: () => bus.emit("stand", undefined),
  setScoreboard: (scoreboard) => set({ scoreboard }),
  setWorldPanel: (panel) => {
    if (net.latest?.building.mode === "blackout" && isGameStation(panel)) return;
    // Only the server can replace a hosted round, including while it is assigning seats.
    if (waitingForHost(net.latest) || isHostedPanel(get().worldPanel)) return;
    if (get().worldPanel === PHOTO_BOOTH.id && panel !== PHOTO_BOOTH.id) net.photoBooth({ action: "leave" });
    const wasComputer = get().worldPanel === "computer";
    const isComputer = panel === "computer";
    if (wasComputer !== isComputer)
      net.computer({ action: isComputer ? "open" : "close" });
    net.activity(panel);
    set({ worldPanel: panel, computerViewReady: false, copierViewReady: false, whiteboardView: null, prompt: null,
      ...(isKitchenStation(panel) && net.latest && { view: net.latest }) });
  },
  takeElevator: (floor, password) => {
    if (!get().elevatorOpen || get().elevatorTrip) return;
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    if (!net.connected || !self?.connected) {
      set({ elevatorError: "Reconnecting. Try again in a moment." });
      return;
    }
    if (self.floor === floor) return;
    set({ elevatorTrip: { to: floor, sessionVersion: net.sessionVersion }, elevatorError: null });
    net.takeElevator({ from: self.floor, to: floor, password });
  },

  addToast: (text, tone = "info") => {
    const toast: ToastItem = { id: randomId(), text, tone };
    set((state) => ({
      // A snapshot and a delta can carry the same announcement; show it once.
      toasts: state.toasts.some((item) => item.text === text && item.tone === tone)
        ? state.toasts
        : [...state.toasts.slice(-3), toast],
    }));
    window.setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((item) => item.id !== toast.id),
      }));
    }, 4200);
  },

  dismissError: () => set({ error: null }),
}));

export function selectSelf(state: GameState): PlayerView | null {
  if (!state.view || !state.selfId) return null;
  return (
    state.view.players.find((player) => player.id === state.selfId) ?? null
  );
}

// ---------------------------------------------------------------------------
// Network -> UI bridge
// ---------------------------------------------------------------------------

let lastSnapshotAt = 0;
let pendingSnapshot: OfficeView | null = null;
let snapshotTimer: number | undefined;
let noticeTimer: number | undefined;

function resetSnapshotBuffer() {
  pendingSnapshot = null;
  lastSnapshotAt = 0;
  if (snapshotTimer !== undefined) {
    window.clearTimeout(snapshotTimer);
    snapshotTimer = undefined;
  }
  if (noticeTimer !== undefined) {
    window.clearTimeout(noticeTimer);
    noticeTimer = undefined;
    if (document.title.endsWith(" · This Dot HQ")) document.title = "This Dot HQ";
  }
}

export function waitingForHost(view: OfficeView | null) {
  return (!!view?.hostedLobby || view?.cardEvent?.phase === "countdown") &&
    !view.players.find(player => player.id === net.selfId)?.security;
}

function isHostedPanel(panel: WorldPanel | null) {
  return panel === GROUP_RC_PANEL || panel === SHOOTOUT_ID || panel === GROUP_SWAG_PANEL || panel === "dance-off" ||
    panel === CARD_EVENT_PANEL || panel === CARD_LONG_TABLE_PANEL || panel === DUEL_PANEL || panel === GROUP_GOLF_PANEL;
}

function hostedPanel(view: OfficeView | null) {
  if (view?.players.find(player => player.id === net.selfId)?.security) return null;
  if (view?.danceOff?.hosted && view.danceOff.participants.some(p => p.id === net.selfId && !p.forfeited)) return "dance-off";
  if (view?.groupGolf?.players.some((player) => player.id === net.selfId)) return GROUP_GOLF_PANEL;
  if (view?.cardEvent?.seats.some((seat) => seat.id === net.selfId))
    return view.cardEvent.format === "duel" ? DUEL_PANEL :
      view.cardEvent.format === "long-table" ? CARD_LONG_TABLE_PANEL : CARD_EVENT_PANEL;
  if (view?.swagSprint?.players.some((player) => player.id === net.selfId)) return GROUP_SWAG_PANEL;
  if (view?.shootout?.players.some((player) => player.id === net.selfId)) return SHOOTOUT_ID;
  return view?.rcRace?.racers.some((car) => car.id === net.selfId && !car.retired) ? GROUP_RC_PANEL : null;
}

function applySnapshot() {
  if (!pendingSnapshot) return;
  const view = pendingSnapshot;
  pendingSnapshot = null;
  lastSnapshotAt = performance.now();
  const self = view.players.find((player) => player.id === net.selfId);
  const state = useGame.getState();
  const panel = state.worldPanel;
  const previousSelf = state.view?.players.find((player) => player.id === net.selfId);
  const notice = view.notice;
  if (notice && notice.id !== state.view?.notice?.id) {
    useGame.getState().addToast(notice.text, "info");
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
    document.title = `${notice.text} · This Dot HQ`;
    noticeTimer = window.setTimeout(() => {
      noticeTimer = undefined;
      document.title = "This Dot HQ";
    }, Math.max(0, notice.until - Date.now()));
  } else if (!notice && state.view?.notice) {
    if (noticeTimer !== undefined) window.clearTimeout(noticeTimer);
    noticeTimer = undefined;
    document.title = "This Dot HQ";
  }
  const moved = Boolean(previousSelf && self && (previousSelf.relocationId ?? 0) !== (self.relocationId ?? 0));
  const hosted = hostedPanel(view);
  const cardEventStarted = Boolean(view.cardEvent && view.cardEvent.id !== state.view?.cardEvent?.id);
  const outage = view.building.mode === "blackout";
  const powerCut = outage && state.view?.building.mode !== "blackout";
  let scoreboard = state.scoreboard;
  if (powerCut || cardEventStarted || (hosted && hosted !== panel)) scoreboard = null;
  else if (state.screen === "game" && state.view) {
    if (view.golfResults && view.golfResults.id !== state.view.golfResults?.id) scoreboard = "golf";
    else if (view.danceResults && view.danceResults.id !== state.view.danceResults?.id) scoreboard = "dance-off";
    else if (view.cardEventResults && view.cardEventResults.id !== state.view.cardEventResults?.id) scoreboard = "card-event";
    else if (view.swagResults && view.swagResults.id !== state.view.swagResults?.id) scoreboard = "swag";
    else if (view.shootoutResults && view.shootoutResults.id !== state.view.shootoutResults?.id) scoreboard = "shootout";
    else if (view.rcResults && view.rcResults.id !== state.view.rcResults?.id) scoreboard = "race";
  }
  const gameFloor =
    panel === "basketball"
      ? BASKETBALL.floor
      : panel === PHOTO_BOOTH.id
        ? PHOTO_BOOTH.floor
        : isSoloGame(panel)
          ? SOLO_GAMES[panel].floor
          : null;
  const closePanel =
    (panel === "reception" && (!self?.connected || self.floor !== GROUND_FLOOR)) ||
    (panel === "computer" && (!self?.connected || !self.seatId)) ||
    (gameFloor !== null && (!self?.connected || self.floor !== gameFloor));
  const resetControls = moved || (cardEventStarted && !self?.security) || hosted !== (isHostedPanel(panel) ? panel : null) ||
    (outage && isGameStation(panel));
  const trip = state.elevatorTrip;
  const interruptedTrip = trip && trip.sessionVersion !== net.sessionVersion && self?.floor !== trip.to;
  if (resetControls) net.activity(hosted);
  useGame.setState({
    view,
    selfId: net.selfId,
    scoreboard: self?.security || previousSelf?.security ? null : scoreboard,
    ...(powerCut && { ...initialPaperPlanes, prompt: null }),
    ...(view.blackout.phase === "results" && state.view?.blackout.phase === "running" &&
      { blackoutReport: view.blackout.runId }),
    ...(closePanel && { worldPanel: null }),
    ...(interruptedTrip && { elevatorTrip: null, elevatorError: "The elevator trip was interrupted. Try again." }),
    ...(resetControls && {
      worldPanel: hosted,
      ...closedElevator,
      firstPerson: false,
      emoteWheel: false,
      computerViewReady: false,
      copierViewReady: false,
      whiteboardView: null,
      inspectedRackId: null,
      operatorDesk: null,
      paperPlaneMode: false,
      prompt: null,
    }),
  });
}

function scheduleSnapshot(view: OfficeView) {
  pendingSnapshot = view;
  const elapsed = performance.now() - lastSnapshotAt;
  const wait = Math.max(0, 190 - elapsed);
  const { view: previous, elevatorTrip } = useGame.getState();
  const arriving = elevatorTrip && view.players.some((player) => player.id === net.selfId && player.floor === elevatorTrip.to);
  if (wait === 0 || arriving ||
      view.players.find(p => p.id === net.selfId)?.security !== previous?.players.find(p => p.id === net.selfId)?.security ||
      view.hostedLobby?.id !== previous?.hostedLobby?.id ||
      hostedPanel(view) !== hostedPanel(previous) || view.building.mode !== previous?.building.mode) {
    if (snapshotTimer !== undefined) {
      window.clearTimeout(snapshotTimer);
      snapshotTimer = undefined;
    }
    applySnapshot();
  } else if (snapshotTimer === undefined) {
    snapshotTimer = window.setTimeout(() => {
      snapshotTimer = undefined;
      applySnapshot();
    }, wait);
  }
}

bus.on("snapshot", scheduleSnapshot);
bus.on("motion", (view) => {
  const { paperPlaneMode, worldPanel } = useGame.getState();
  if (pendingSnapshot || paperPlaneMode || isKitchenStation(worldPanel)) scheduleSnapshot(view);
});
bus.on("cards:state", (cards) => useGame.setState({ cards }));

function rejectElevatorTrip(error: string) {
  if (useGame.getState().elevatorTrip) useGame.setState({ elevatorTrip: null, elevatorError: error });
}

bus.on("elevator:rejected", ({ error }) => rejectElevatorTrip(error));
bus.on("b1:access", (response) => {
  if (response.target === "elevator" && !response.ok && useGame.getState().elevatorTrip?.to === BASEMENT_FLOOR)
    rejectElevatorTrip(response.error ?? "Access denied.");
});

bus.on("welcome", (payload) => {
  useGame.setState({ selfId: payload.selfId });
});

bus.on("toast", (payload) => {
  useGame.getState().addToast(payload.text, payload.tone ?? "info");
});

bus.on("ready", () => {
  useGame.setState({ gameReady: true, bootPhase: "ready" });
});

bus.on("left", ({ code }) => {
  resetSnapshotBuffer();
  if (useGame.getState().screen !== "game") return;
  useGame.setState({
    screen: "lobby",
    ...poweredOff,
    view: null,
    cards: null,
    selfId: null,

    prompt: null,
    ...initialPaperPlanes,
    emoteWheel: false,
    ...closedElevator,
    firstPerson: false,
    worldPanel: null,
    scoreboard: null,
    error:
      code === 4009
        ? "The event was opened in another tab."
        : "Connection lost. Join the event again when you’re ready.",
  });
  void net.leave();
});
