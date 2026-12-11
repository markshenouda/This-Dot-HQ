/** A tiny original cartoon boing/pop, synthesized without downloading audio. */
import { audioMuted } from "./audio";

export class PaperPlaneAudio {
  private context: AudioContext | null = null;
  private readonly voices = new Set<() => void>();
  private lastHit = -Infinity;
  private disposed = false;

  // Unlock on ordinary office input, including Enter office. A recipient need
  // not discover the paper-plane shortcut before hearing their first hit.
  unlock = (): void => {
    if (this.disposed) return;
    try {
      this.context ??= new AudioContext();
      if (this.context.state !== "running") void this.context.resume().catch(() => {});
    } catch { /* Browsers without audio keep the existing visual reaction. */ }
  };

  hit(volume = 1, pan = 0): void {
    const context = this.context;
    if (audioMuted() || !context || context.state !== "running" || this.disposed || document.hidden) return;
    const start = context.currentTime;
    if (start - this.lastHit < 0.075 || this.voices.size >= 3) return;
    this.lastHit = start;

    const output = context.createGain();
    output.gain.value = Math.max(0, Math.min(1, volume)) * 0.16;
    const stereo = context.createStereoPanner();
    stereo.pan.value = Math.max(-0.75, Math.min(0.75, pan));
    output.connect(stereo).connect(context.destination);

    // A rubbery pitch drop with a quickly fading wobble.
    const spring = context.createOscillator();
    const springGain = context.createGain();
    spring.type = "triangle";
    spring.frequency.setValueAtTime(460, start);
    spring.frequency.exponentialRampToValueAtTime(155, start + 0.09);
    spring.frequency.exponentialRampToValueAtTime(245, start + 0.19);
    spring.frequency.exponentialRampToValueAtTime(125, start + 0.41);
    springGain.gain.setValueAtTime(0, start);
    springGain.gain.linearRampToValueAtTime(0.8, start + 0.006);
    springGain.gain.exponentialRampToValueAtTime(0.001, start + 0.42);
    spring.connect(springGain).connect(output);

    const wobble = context.createOscillator();
    const wobbleGain = context.createGain();
    wobble.frequency.setValueAtTime(24, start);
    wobble.frequency.linearRampToValueAtTime(12, start + 0.38);
    wobbleGain.gain.setValueAtTime(38, start);
    wobbleGain.gain.exponentialRampToValueAtTime(0.1, start + 0.4);
    wobble.connect(wobbleGain).connect(spring.frequency);

    // The soft, high pop makes the moment of contact easy to hear.
    const pop = context.createOscillator();
    const popGain = context.createGain();
    pop.type = "sine";
    pop.frequency.setValueAtTime(1050, start);
    pop.frequency.exponentialRampToValueAtTime(280, start + 0.075);
    popGain.gain.setValueAtTime(0, start);
    popGain.gain.linearRampToValueAtTime(0.48, start + 0.003);
    popGain.gain.exponentialRampToValueAtTime(0.001, start + 0.085);
    pop.connect(popGain).connect(output);

    let finished = false;
    const cleanup = () => {
      if (finished) return;
      finished = true;
      for (const source of [spring, wobble, pop]) {
        try { source.stop(); } catch { /* Already finished. */ }
        source.disconnect();
      }
      for (const node of [springGain, wobbleGain, popGain, output, stereo]) node.disconnect();
      this.voices.delete(cleanup);
    };
    this.voices.add(cleanup);
    spring.onended = cleanup;
    spring.start(start); spring.stop(start + 0.44);
    wobble.start(start); wobble.stop(start + 0.44);
    pop.start(start); pop.stop(start + 0.1);
  }

  dispose(): void {
    this.disposed = true;
    for (const cleanup of this.voices) cleanup();
    void this.context?.close().catch(() => {});
    this.context = null;
  }
}
