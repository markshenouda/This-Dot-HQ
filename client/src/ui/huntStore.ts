import { create } from "zustand";
import { HUNT_HINT_ATTEMPTS } from "@shared/scavengerHunt";

interface HuntLocalState {
  /** The local player's current stage id. */
  stageId: string;
  /** Clue chips collected in the current stage. */
  chips: string[];
  /** Letter tiles pressed on the finale board. */
  letters: string[];
  /** Rejected attempts at the current stage. */
  attempts: number;
  hintVisible: boolean;
  /** A submission is waiting for the server acknowledgement. */
  pending: boolean;
  /** Server time until the controls accept another answer after a rejection. */
  wrongUntil: number;
  setStage: (stageId: string) => void;
  setChips: (chips: string[]) => void;
  setLetters: (letters: string[]) => void;
  setWrongUntil: (until: number) => void;
  addChip: (chipId: string) => void;
  setPending: (pending: boolean) => void;
  fail: () => void;
  showHint: () => void;
  reset: () => void;
}

export const useHunt = create<HuntLocalState>((set) => ({
  stageId: "",
  chips: [],
  letters: [],
  attempts: 0,
  hintVisible: false,
  pending: false,
  wrongUntil: 0,
  setStage: (stageId) => set((state) => state.stageId === stageId ? state : ({
    stageId, chips: [], letters: [], attempts: 0, hintVisible: false, pending: false, wrongUntil: 0,
  })),
  setChips: (chips) => set({ chips }),
  setLetters: (letters) => set({ letters }),
  setWrongUntil: (wrongUntil) => set({ wrongUntil }),
  addChip: (chipId) => set((state) => state.chips.includes(chipId) ? state : ({
    chips: [...state.chips, chipId],
  })),
  setPending: (pending) => set({ pending }),
  fail: () => set((state) => {
    const attempts = state.attempts + 1;
    return { attempts, hintVisible: state.hintVisible || attempts >= HUNT_HINT_ATTEMPTS, pending: false };
  }),
  showHint: () => set({ hintVisible: true }),
  reset: () => set({ chips: [], letters: [], attempts: 0, hintVisible: false, pending: false, wrongUntil: 0 }),
}));
