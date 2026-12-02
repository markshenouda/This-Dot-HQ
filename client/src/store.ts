import { create } from "zustand";
import type {
  ChatMessage,
  OfficeView,
  PaydaySummary,
  PlayerView,
  ToastTone,
} from "@shared/protocol";
import type { FloorId, PresetId } from "@shared/constants";
import { bus } from "./game/bus";
import { inputState } from "./game/input";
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

export interface WorkingState {
  taskId: string;
  byId: string;
  byName: string;
  endsAt: number;
  duration: number;
  receivedAt: number;
}

type Screen = "lobby" | "game";

interface GameState {
  screen: Screen;
  connecting: boolean;
  error: string | null;
  gameReady: boolean;
  roomId: string | null;
  isPrivate: boolean;
  selfId: string | null;
  view: OfficeView | null;
  chat: ChatMessage[];
  toasts: ToastItem[];
  prompt: Prompt | null;
  working: WorkingState | null;
  payday: PaydaySummary | null;
  emoteWheel: boolean;
  inviteOpen: boolean;
  rosterOpen: boolean;
  elevatorOpen: boolean;
  typing: boolean;
  touchMode: boolean;
  chatOpen: boolean;
  joiningMode: JoinMode;
  setJoiningMode: (mode: JoinMode) => void;
  setChatOpen: (open: boolean) => void;
  join: (mode: JoinMode, name: string, preset: PresetId, code?: string) => Promise<void>;
  leave: () => Promise<void>;
  sendChat: (text: string) => void;
  sendEmote: (emote: Parameters<typeof net.sendEmote>[0]) => void;
  interact: () => void;
  setPrompt: (prompt: Prompt | null) => void;
  setTyping: (typing: boolean) => void;
  toggleEmoteWheel: (open?: boolean) => void;
  toggleInvite: (open?: boolean) => void;
  toggleRoster: (open?: boolean) => void;
  setElevatorOpen: (open: boolean) => void;
  takeElevator: (floor: FloorId) => void;
  dismissPayday: () => void;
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
    return "That join request was rejected. Double-check your name and role.";
  }
  return "Could not clock in. Please try again.";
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
  selfId: null,
  view: null,
  chat: [],
  toasts: [],
  prompt: null,
  working: null,
  payday: null,
  emoteWheel: false,
  inviteOpen: false,
  rosterOpen: false,
  elevatorOpen: false,
  typing: false,
  touchMode: initialTouch,
  chatOpen: !initialTouch,
  joiningMode: "public",

  setJoiningMode: (mode) => set({ joiningMode: mode }),
  setChatOpen: (open) => set({ chatOpen: open }),

  join: async (mode, name, preset, code) => {
    if (get().connecting) return;
    resetSnapshotBuffer();
    set({ connecting: true, error: null, joiningMode: mode, chat: [] });
    try {
      const result = await net.connect(mode, { name, preset }, code);
      const url = new URL(window.location.href);
      if (mode === "public") url.searchParams.delete("room");
      else url.searchParams.set("room", result.roomId);
      window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);

      set({
        screen: "game",
        connecting: false,
        roomId: result.roomId,
        isPrivate: result.isPrivate,
        selfId: net.selfId,
        payday: null,
        working: null,
        prompt: null,
        emoteWheel: false,
        inviteOpen: false,
        rosterOpen: false,
        elevatorOpen: false,
        chatOpen: !get().touchMode,
      });
    } catch (error) {
      console.error("[join]", error);
      set({ connecting: false, error: friendlyError(error) });
    }
  },

  leave: async () => {
    await net.leave();
    resetSnapshotBuffer();
    inputState.typing = false;
    const url = new URL(window.location.href);
    url.searchParams.delete("room");
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
    set({
      screen: "lobby",
      connecting: false,
      roomId: null,
      isPrivate: false,
      selfId: null,
      view: null,
      chat: [],
      toasts: [],
      prompt: null,
      working: null,
      payday: null,
      emoteWheel: false,
      inviteOpen: false,
      rosterOpen: false,
      elevatorOpen: false,
      chatOpen: !get().touchMode,
      typing: false,
    });
  },

  sendChat: (text) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    net.sendChat(trimmed.slice(0, 160));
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

  setTyping: (typing) => {
    inputState.typing = typing;
    set({ typing });
  },

  toggleEmoteWheel: (open) => set((state) => ({ emoteWheel: open ?? !state.emoteWheel })),
  toggleInvite: (open) => set((state) => ({ inviteOpen: open ?? !state.inviteOpen })),
  toggleRoster: (open) => set((state) => ({ rosterOpen: open ?? !state.rosterOpen })),
  setElevatorOpen: (open) => set({ elevatorOpen: open, prompt: null }),
  takeElevator: (floor) => {
    if (!get().elevatorOpen) return;
    const self = net.latest?.players.find((player) => player.id === net.selfId);
    set({ elevatorOpen: false, prompt: null });
    if (self && self.floor !== floor) net.takeElevator({ from: self.floor, to: floor });
  },
  dismissPayday: () => set({ payday: null }),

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
  const previous = useGame.getState().view;
  const quotaJustMet =
    view.quota >= view.quotaGoal && (previous?.quota ?? 0) < view.quotaGoal;
  useGame.setState({ view, selfId: net.selfId });
  if (quotaJustMet) {
    useGame
      .getState()
      .addToast("Daily quota met. Michael will absolutely take the credit.", "success");
  }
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

bus.on("welcome", (payload) => {
  useGame.setState({ roomId: payload.roomId, isPrivate: payload.isPrivate });
});

bus.on("chat", (message) => {
  useGame.setState((state) => ({
    chat: [...state.chat.slice(-79), message],
  }));
});

bus.on("toast", (payload) => {
  useGame.getState().addToast(payload.text, payload.tone ?? "info");
});

bus.on("taskStarted", (payload) => {
  if (payload.byId === useGame.getState().selfId) {
    useGame.setState({
      working: {
        taskId: payload.taskId,
        byId: payload.byId,
        byName: payload.byName,
        endsAt: payload.endsAt,
        duration: payload.duration,
        receivedAt: Date.now(),
      },
    });
    useGame.getState().addToast("Copier jam locked in. Stay close and clear it.", "info");
  }
});

bus.on("taskDone", (payload) => {
  const state = useGame.getState();
  const self = state.view?.players.find((player) => player.id === state.selfId);
  const isSelf = self?.name === payload.byName;
  useGame.setState({ working: null });
  state.addToast(
    isSelf
      ? `Copier cleared. +$${payload.reward} commission.`
      : `${payload.byName} cleared the copier. +$${payload.reward}.`,
    "success",
  );
});

bus.on("taskCancelled", (payload) => {
  const working = useGame.getState().working;
  if (working?.taskId === payload.taskId) {
    useGame.setState({ working: null });
    useGame.getState().addToast(payload.reason, "warn");
  }
});

bus.on("payday", (payload) => {
  useGame.setState({ payday: payload, working: null, emoteWheel: false, elevatorOpen: false });
});

bus.on("dayStart", (payload) => {
  useGame.setState({ payday: null, working: null });
  useGame.getState().addToast(`Day ${payload.day}. Clock in.`, "info");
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
    chat: [],
    working: null,
    payday: null,
    prompt: null,
    emoteWheel: false,
    inviteOpen: false,
    rosterOpen: false,
    elevatorOpen: false,
    chatOpen: !useGame.getState().touchMode,
    error: "The office line went dead. Clock back in when you're ready.",
  });
  void net.leave();
});
