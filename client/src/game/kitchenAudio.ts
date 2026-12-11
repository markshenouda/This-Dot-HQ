import { audioMuted } from "./audio";

let context: AudioContext | undefined;
export function unlockKitchenAudio() {
  try { context ??= new AudioContext(); void context.resume().catch(() => {}); } catch { /* The interaction also has visual feedback. */ }
}
export function kitchenSound(kind: "vend" | "ding" | "door") {
  if (audioMuted() || !context || context.state !== "running") return;
  const notes = kind === "ding" ? [880, 1174, 880] : kind === "vend" ? [160, 105, 75] : [130];
  notes.forEach((frequency, index) => {
    const oscillator = context!.createOscillator(), gain = context!.createGain();
    const start = context!.currentTime + index * 0.13;
    oscillator.type = kind === "ding" ? "sine" : "triangle";
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0, start); gain.gain.linearRampToValueAtTime(kind === "ding" ? 0.07 : 0.035, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
    oscillator.connect(gain).connect(context!.destination);
    oscillator.start(start); oscillator.stop(start + 0.22);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  });
}
