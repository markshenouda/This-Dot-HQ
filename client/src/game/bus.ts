import type {
  ChatMessage,
  CorrectionPayload,
  DayStartPayload,
  EmoteEventPayload,
  FxPayload,
  OfficeView,
  PaydaySummary,
  TaskCancelledPayload,
  TaskDonePayload,
  TaskStartedPayload,
  ToastPayload,
  WelcomePayload,
} from "@shared/protocol";
import type { EmoteId } from "@shared/constants";

export interface GameBusEvents {
  welcome: WelcomePayload;
  snapshot: OfficeView;
  chat: ChatMessage;
  toast: ToastPayload;
  emote: EmoteEventPayload;
  fx: FxPayload;
  correction: CorrectionPayload;
  taskStarted: TaskStartedPayload;
  taskDone: TaskDonePayload;
  taskCancelled: TaskCancelledPayload;
  payday: PaydaySummary;
  dayStart: DayStartPayload;
  left: { code?: number };
  ready: undefined;
  interact: undefined;
  emotePicked: EmoteId;
}

type Handler<T> = (payload: T) => void;

class Emitter {
  private handlers = new Map<keyof GameBusEvents, Set<Handler<never>>>();

  on<K extends keyof GameBusEvents>(type: K, handler: Handler<GameBusEvents[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => {
      set?.delete(handler as Handler<never>);
    };
  }

  emit<K extends keyof GameBusEvents>(type: K, payload: GameBusEvents[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const handler of [...set]) {
      try {
        (handler as Handler<GameBusEvents[K]>)(payload);
      } catch (error) {
        console.error(`[bus] ${String(type)} handler failed`, error);
      }
    }
  }
}

export const bus = new Emitter();
