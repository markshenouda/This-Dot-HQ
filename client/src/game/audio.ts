const STORAGE_KEY = "clockedIn.audioMuted";

const listeners = new Set<() => void>();

function readMuted(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

let muted = readMuted();

/** One master switch for every synthesized office sound. */
export function audioMuted(): boolean {
  return muted;
}

export function setAudioMuted(value: boolean): void {
  if (muted === value) return;
  muted = value;
  try {
    localStorage.setItem(STORAGE_KEY, value ? "1" : "0");
  } catch {
    /* The switch still works without browser storage. */
  }
  for (const listener of listeners) listener();
}

export function subscribeAudioMuted(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
