import type {
  CorrectionPayload,
  EmoteEventPayload,
  FxPayload,
  OfficeView,
  ToastPayload,
  WelcomePayload,
} from "@shared/protocol";
import type { EmoteId } from "@shared/constants";
import type { CardGamesView } from "@shared/cardGames";
import type { PaperPlaneView, PaperPlaneImpact } from "@shared/paperPlanes";

export interface GameBusEvents {
  welcome: WelcomePayload;
  snapshot: OfficeView;
  "cards:state": CardGamesView;
  "cards:control": string;
  toast: ToastPayload;
  emote: EmoteEventPayload;
  fx: FxPayload;
  correction: CorrectionPayload;
  "plane:launched": PaperPlaneView;
  "plane:impact": PaperPlaneImpact;
  "plane:control": { action: "exit" } | { action: "throw"; targetId: string };
  left: { code?: number };
  ready: undefined;
  interact: undefined;
  basketball: "shoot" | "replay";
  golf: { action: "putt" | "advance" } | { action: "power"; value: number };
  activity: { action: "primary" } | { action: "power"; value: number } | { action: "drive"; key: string; down: boolean };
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
