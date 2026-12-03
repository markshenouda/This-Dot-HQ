import { create } from "zustand";
import type {
  JoinOptions,
  OfficeView,
  PlayerView,
  ToastTone,
} from "@shared/protocol";
import type { FloorId } from "@shared/constants";
import { BASKETBALL } from "@shared/basketball";
import { isSoloGame, SOLO_GAMES, type SoloGameId } from "@shared/soloGames";
import type { OffsiteView } from "@shared/offsite";
import { bus } from "./game/bus";
import type { BasketballRound } from "./game/three/BasketballGame";
import type { GolfRound } from "./game/three/GolfGame";
import type { StationRound } from "./game/three/activities/StationActivity";
import { net, type JoinMode } from "./game/net";

export interface ToastItem {
  id: string;
  text: string;
  tone: ToastTone;
}

export interface Prompt {
  id: string;
  kind: "station" | "npc";
  label: string;
  icon: string;
}

type Screen = "lobby" | "game";
type WorldPanel = "whiteboard" | "dots" | "computer" | "offsite" | "swag-store" | "menu" | "basketball" | SoloGameId;

interface GameState {
  screen: Screen;
  connecting: boolean;
  error: string | null;
  gameReady: boolean;
  roomId: string | null;
  isPrivate: boolean;
  isOffsite: boolean;
  offsite: OffsiteView | null;
  selfId: string | null;
  view: OfficeView | null;
  toasts: ToastItem[];
  prompt: Prompt | null;
  emoteWheel: boolean;
  inviteOpen: boolean;
  rosterOpen: boolean;
  elevatorOpen: boolean;
  worldPanel: WorldPanel | null;
  basketballRound: BasketballRound | null;
  golfRound: GolfRound | null;
  stationRound: StationRound | null;
  computerViewReady: boolean;
  touchMode: boolean;
  join: (mode: JoinMode, options: JoinOptions, code?: string) => Promise<void>;
  leave: () => Promise<void>;
  sendEmote: (emote: Parameters<typeof net.sendEmote>[0]) => void;
  interact: () => void;
  standUp: () => void;
  setPrompt: (prompt: Prompt | null) => void;
  toggleEmoteWheel: (open?: boolean) => void;
  toggleInvite: (open?: boolean) => void;
  toggleRoster: (open?: boolean) => void;
  setElevatorOpen: (open: boolean) => void;
  setWorldPanel: (panel: WorldPanel | null) => void;
  takeElevator: (floor: FloorId) => void;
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
    return "That office is full. Try another room in a moment.";
  }
  if (/not found|no rooms|room.*does not exist|expired/i.test(message)) {
    return "That invite has expired. Ask for a fresh link.";
  }
  if (/failed to fetch|networkerror|econnrefused|fetch failed/i.test(message)) {
    return "Can't reach the office server. Is it running on port 2567?";
  }
  if (/invalid|options/i.test(message)) {
    return "That join request was rejected. Double-check your name and invite code.";
  }
  return "Could not join the office. Please try again.";
}

const initialTouch =
  typeof window !== "undefined" &&
  (window.matchMedia?.("(pointer: coarse)").matches || navigator.maxTouchPoints > 0);

export const useGame = create<GameState>((set, get) => ({
  screen: "lobby",
  connecting: false,
  error: null,
  gameReady: false,
  roomId: null,
  isPrivate: false,
  isOffsite: false,
  offsite: null,
  selfId: null,
  view: null,
  toasts: [],
  prompt: null,
  emoteWheel: false,
  inviteOpen: false,
  rosterOpen: false,
  elevatorOpen: false,
  worldPanel: null,
  basketballRound: null,
  golfRound: null,
  stationRound: null,
  computerViewReady: false,
  touchMode: initialTouch,

  join: async (mode, options, code) => {
    if (get().connecting) return;
    resetSnapshotBuffer();
    set({ connecting: true, error: null, offsite: null });
    try {
      const result = await net.connect(mode, options, code);
      const url = new URL(window.location.href);
      if (mode === "public") url.searchParams.delete("room");
      else url.searchParams.set("room", result.roomId);
      if (result.isOffsite) url.searchParams.set("offsite", "1");
      else url.searchParams.delete("offsite");
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);

      set({
        screen: "game",
        connecting: false,
        roomId: result.roomId,
        isPrivate: result.isPrivate,
        isOffsite: result.isOffsite,
        selfId: net.selfId,
        prompt: null,
        emoteWheel: false,
        inviteOpen: false,
        rosterOpen: false,
        elevatorOpen: false,
        worldPanel: null,
      });
    } catch (error) {
      console.error("[join]", error);
      set({ connecting: false, error: friendlyError(error) });
    }
  },

  leave: async () => {
    await net.leave();
    resetSnapshotBuffer();
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    url.searchParams.delete("offsite");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    set({
      screen: "lobby",
      connecting: false,
      roomId: null,
      isPrivate: false,
      isOffsite: false,
      offsite: null,
      selfId: null,
      view: null,
      toasts: [],
      prompt: null,
      emoteWheel: false,
      inviteOpen: false,
      rosterOpen: false,
      elevatorOpen: false,
      worldPanel: null,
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

  toggleEmoteWheel: (open) => set((state) => ({ emoteWheel: open ?? !state.emoteWheel })),
  toggleInvite: (open) => set((state) => ({ inviteOpen: open ?? !state.inviteOpen })),
  toggleRoster: (open) => set((state) => ({ rosterOpen: open ?? !state.rosterOpen })),
  setElevatorOpen: (open) => set({ elevatorOpen: open, prompt: null }),
  standUp: () => net.interact("stand"),
  setWorldPanel: (panel) => {
    const wasComputer = get().worldPanel === "computer";
    const isComputer = panel === "computer";
    if (wasComputer !== isComputer) net.computer({ action: isComputer ? "open" : "close" });
    set({ worldPanel: panel, computerViewReady: false, prompt: null });
  },
  takeElevator: (floor) => {
    if (!get().elevatorOpen) return;
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    set({ elevatorOpen: false, prompt: null });
    if (self && self.floor !== floor) net.takeElevator({ from: self.floor, to: floor });
  },

  addToast: (text, tone = "info") => {
    const toast: ToastItem = { id: randomId(), text, tone };
    set((state) => ({
      toasts: [...state.toasts.slice(-3), toast],
    }));
    window.setTimeout(() => {
      set((state) => ({ toasts: state.toasts.filter((item) => item.id !== toast.id) }));
    }, 4200);
  },

  dismissError: () => set({ error: null }),
}));

export function selectSelf(state: GameState): PlayerView | null {
  if (!state.view || !state.selfId) return null;
  return state.view.players.find((player) => player.id === state.selfId) ?? null;
}

// ---------------------------------------------------------------------------
// Network -> UI bridge
// ---------------------------------------------------------------------------

let lastSnapshotAt = 0;
let pendingSnapshot: OfficeView | null = null;
let snapshotTimer: number | undefined;

function resetSnapshotBuffer() {
  pendingSnapshot = null;
  lastSnapshotAt = 0;
  if (snapshotTimer !== undefined) {
    window.clearTimeout(snapshotTimer);
    snapshotTimer = undefined;
  }
}

function applySnapshot() {
  if (!pendingSnapshot) return;
  const view = pendingSnapshot;
  pendingSnapshot = null;
  lastSnapshotAt = performance.now();
  const self = view.players.find((player) => player.id === net.selfId);
  const panel = useGame.getState().worldPanel;
  const gameFloor = panel === "basketball" ? BASKETBALL.floor : isSoloGame(panel) ? SOLO_GAMES[panel].floor : null;
  const closePanel = (panel === "computer" && (!self?.connected || !self.seatId)) ||
    (gameFloor !== null && (!self?.connected || self.floor !== gameFloor));
  useGame.setState({ view, selfId: net.selfId, ...(closePanel && { worldPanel: null }) });
}

function scheduleSnapshot(view: OfficeView) {
  pendingSnapshot = view;
  const elapsed = performance.now() - lastSnapshotAt;
  const wait = Math.max(0, 190 - elapsed);
  if (wait === 0) {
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

bus.on("offsite", (offsite) => {
  const state = useGame.getState();
  useGame.setState({ offsite });
  if (state.offsite && state.offsite.gameId !== offsite.gameId && offsite.game) {
    state.toggleInvite(false);
    state.toggleRoster(false);
    state.toggleEmoteWheel(false);
    state.setElevatorOpen(false);
    state.setWorldPanel("offsite");
  }
});

bus.on("welcome", (payload) => {
  useGame.setState({ roomId: payload.roomId, isPrivate: payload.isPrivate });
});

bus.on("toast", (payload) => {
  useGame.getState().addToast(payload.text, payload.tone ?? "info");
});

bus.on("ready", () => {
  useGame.setState({ gameReady: true });
});

bus.on("left", () => {
  resetSnapshotBuffer();
  if (useGame.getState().screen !== "game") return;
  useGame.setState({
    screen: "lobby",
    view: null,
    selfId: null,
    roomId: null,
    isPrivate: false,
    isOffsite: false,
    offsite: null,
    prompt: null,
    emoteWheel: false,
    inviteOpen: false,
    rosterOpen: false,
    elevatorOpen: false,
    worldPanel: null,
    error: "The office line went dead. Rejoin when you're ready.",
  });
  void net.leave();
});
