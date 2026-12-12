import type {
  ServerMessages,
  CorrectionPayload,
  EmoteEventPayload,
  FxPayload,
  InteractRejectedPayload,
  OfficeView,
  ToastPayload,
  WelcomePayload,
} from "@shared/protocol";
import type { EmoteId } from "@shared/constants";
import type { CardGamesView } from "@shared/cardGames";
import type { PaperPlaneView, PaperPlaneImpact } from "@shared/paperPlanes";
import type { DanceMove } from "@shared/danceOff";
import type { GroupPhoto } from "@shared/photoBooth";
import type { DotReply } from "@shared/dotOS";

export interface GameBusEvents {
  welcome: WelcomePayload;
  snapshot: OfficeView;
  motion: OfficeView;
  "cards:state": CardGamesView;
  "dot-os:reply": DotReply;
  "b1:access": ServerMessages["b1:access"];
  "board:reply": ServerMessages["board:reply"];
  "photo-booth:photo": GroupPhoto;
  "cards:control": string;
  "dance:layout": { height: number };
  "dance:step": DanceMove;
  toast: ToastPayload;
  emote: EmoteEventPayload;
  fx: FxPayload;
  correction: CorrectionPayload;
  "interact:rejected": InteractRejectedPayload;
  "plane:launched": PaperPlaneView;
  "plane:impact": PaperPlaneImpact;
  "plane:control": { action: "exit" } | { action: "throw"; targetId: string };
  left: { code?: number };
  ready: undefined;
  interact: undefined;
  stand: undefined;
  basketball: "shoot" | "replay";
  golf: { action: "putt" | "advance" } | { action: "power"; value: number };
  activity: { action: "primary" } | { action: "power"; value: number } | { action: "key"; key: string; down: boolean }
    | { action: "joystick"; x: number; y: number; active: boolean };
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
