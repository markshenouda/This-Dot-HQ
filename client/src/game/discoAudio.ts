import { audioMuted, subscribeAudioMuted } from "./audio";

interface DiscoPlayback { active: boolean; serverTime: number; }

const BPM = 116;
const STEP_MS = 60_000 / BPM / 4;
const ROOTS = [45, 45, 50, 50, 43, 43, 48, 52];
const CHORDS = [
  [0, 3, 7, 10, 14], [0, 3, 7, 10, 14],
  [0, 3, 7, 10, 14], [0, 3, 7, 10, 14],
  [0, 4, 7, 10, 14], [0, 4, 7, 10, 14],
  [0, 4, 7, 11, 14], [0, 4, 7, 10, 13],
];

/** An original eight-bar disco groove, aligned to the office's shared clock. */
export class DiscoAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noise: AudioBuffer | null = null;
  private readonly voices = new Set<() => void>();
  private timer: number | undefined;
  private serverAnchor = 0;
  private nextStep = 0;
  private resuming = false;
  private disposed = false;
  private readonly unsubscribeMuted: () => void;

  constructor(private readonly readPlayback: () => DiscoPlayback) {
    document.addEventListener("visibilitychange", this.update);
    this.unsubscribeMuted = subscribeAudioMuted(this.update);
  }

  // Prime audio during normal office input, before the elevator's reply arrives.
  unlock = (): void => {
    if (this.disposed) return;
    try {
      if (!this.context) this.createContext();
      const context = this.context!;
      if (context.state === "running") { this.update(); return; }
      if (this.resuming) return;
      this.resuming = true;
      void context.resume().then(() => {
        // A late autoplay grant must not restart music after leaving the room.
        if (!this.disposed && this.context === context) this.update();
      }).catch(() => {}).finally(() => { this.resuming = false; });
    } catch { /* The office remains usable when browser audio is unavailable. */ }
  };

  update = (): void => {
    if (this.disposed) return;
    const playback = this.readPlayback();
    const context = this.context;
    if (audioMuted() || !playback.active || document.hidden || !context || context.state !== "running") {
      this.stop();
      return;
    }
    if (this.timer !== undefined) return;
    this.align(playback.serverTime);
    const now = context.currentTime;
    this.master!.gain.cancelScheduledValues(now);
    this.master!.gain.setValueAtTime(0, now);
    this.master!.gain.linearRampToValueAtTime(0.32, now + 0.1);
    this.timer = window.setInterval(this.schedule, 40);
    this.schedule();
  };

  private createContext(): void {
    const context = this.context = new AudioContext();
    this.master = context.createGain();
    this.master.gain.value = 0;
    this.compressor = context.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 18;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.008;
    this.compressor.release.value = 0.18;
    this.master.connect(this.compressor).connect(context.destination);
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    let seed = 0x9d15c0;
    for (let i = 0; i < samples.length; i++) {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
      samples[i] = (seed >>> 0) / 0x80000000 - 1;
    }
  }

  private align(serverTime: number): void {
    this.serverAnchor = serverTime - this.context!.currentTime * 1000;
    this.nextStep = Math.ceil((serverTime + 18) / STEP_MS);
  }

  private schedule = (): void => {
    const context = this.context;
    if (this.disposed || !context) return;
    // Read eligibility here as well as in rAF: network/floor changes still stop
    // the loop if rendering pauses, and no background-tab notes accumulate.
    const playback = this.readPlayback();
    if (audioMuted() || !playback.active || document.hidden || context.state !== "running") {
      this.stop();
      return;
    }
    const observedAnchor = playback.serverTime - context.currentTime * 1000;
    if (Math.abs(observedAnchor - this.serverAnchor) > 100) {
      this.clearVoices();
      this.align(playback.serverTime);
    } else {
      this.serverAnchor += (observedAnchor - this.serverAnchor) * 0.12;
    }
    // Never replay missed beats after a long frame or a suspended computer.
    this.nextStep = Math.max(this.nextStep, Math.ceil((playback.serverTime + 12) / STEP_MS));
    const horizon = context.currentTime + 0.18;
    let when = (this.nextStep * STEP_MS - this.serverAnchor) / 1000;
    while (when < horizon) {
      if (when >= context.currentTime + 0.005) this.playStep(this.nextStep, when);
      this.nextStep++;
      when = (this.nextStep * STEP_MS - this.serverAnchor) / 1000;
    }
  };

  private track(source: AudioScheduledSourceNode, nodes: AudioNode[], when: number, end: number): void {
    let finished = false;
    const cleanup = () => {
      if (finished) return;
      finished = true;
      source.onended = null;
      try { source.stop(); } catch { /* Source already finished. */ }
      source.disconnect();
      for (const node of nodes) node.disconnect();
      this.voices.delete(cleanup);
    };
    this.voices.add(cleanup);
    source.onended = cleanup;
    source.start(when);
    source.stop(end);
  }

  private tone(midi: number, when: number, duration: number, level: number,
    wave: OscillatorType = "triangle", cutoff = 1200): void {
    const context = this.context!;
    const source = context.createOscillator(), filter = context.createBiquadFilter(), gain = context.createGain();
    source.type = wave;
    source.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    filter.type = "lowpass";
    filter.Q.value = wave === "sawtooth" ? 2.4 : 0.7;
    filter.frequency.setValueAtTime(cutoff, when);
    filter.frequency.exponentialRampToValueAtTime(cutoff * 0.32, when + duration);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter).connect(gain).connect(this.master!);
    this.track(source, [filter, gain], when, when + duration + 0.02);
  }

  private kick(when: number): void {
    const context = this.context!, source = context.createOscillator(), gain = context.createGain();
    source.frequency.setValueAtTime(145, when);
    source.frequency.exponentialRampToValueAtTime(48, when + 0.07);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(0.72, when + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.27);
    source.connect(gain).connect(this.master!);
    this.track(source, [gain], when, when + 0.29);
  }

  private percussion(when: number, duration: number, level: number, frequency: number, clap = false): void {
    const context = this.context!, source = context.createBufferSource();
    const filter = context.createBiquadFilter(), gain = context.createGain();
    source.buffer = this.noise;
    filter.type = clap ? "bandpass" : "highpass";
    filter.frequency.value = frequency;
    filter.Q.value = clap ? 0.8 : 0.5;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + 0.002);
    if (clap) {
      gain.gain.setValueAtTime(level * 0.25, when + 0.008);
      gain.gain.setValueAtTime(level, when + 0.014);
      gain.gain.setValueAtTime(level * 0.3, when + 0.021);
      gain.gain.setValueAtTime(level * 0.8, when + 0.027);
    }
    gain.gain.exponentialRampToValueAtTime(0.0001, when + duration);
    source.connect(filter).connect(gain).connect(this.master!);
    this.track(source, [filter, gain], when, when + duration + 0.02);
  }

  private playStep(absoluteStep: number, when: number): void {
    const step = absoluteStep % 16, bar = Math.floor(absoluteStep / 16) % 8;
    const root = ROOTS[bar], beat = 60 / BPM;
    if (step % 4 === 0) this.kick(when);
    if (step === 4 || step === 12) {
      this.percussion(when, 0.15, 0.25, 1700, true);
      this.tone(50, when, 0.085, 0.10, "sine");
    }
    if (step % 2 === 0) {
      const offbeat = step % 4 === 2;
      this.percussion(when, offbeat ? 0.13 : 0.045, offbeat ? 0.09 : 0.045, 6800);
    } else this.percussion(when, 0.035, 0.018, 8000);

    const bass: Record<number, number> = { 0: 0, 3: 12, 6: 7, 7: 12, 8: 0, 10: 0, 11: 12, 14: 7 };
    const bassOffset = bass[step];
    if (bassOffset !== undefined) {
      this.tone(root - 12 + bassOffset, when, step === 0 || step === 8 ? beat * 0.6 : beat * 0.29, 0.28, "triangle", 1200);
      this.tone(root - 12 + bassOffset, when, beat * 0.24, 0.055, "sawtooth", 650);
    }
    // Short, filtered chord chops sit between the bass and the backbeat.
    if ([2, 5, 10, 13].includes(step)) {
      for (const note of CHORDS[bar]) this.tone(root + 12 + note, when,
        beat * (step === 13 ? 0.55 : 0.3), 0.026, "sawtooth", step === 5 ? 2400 : 1600);
    }
    // A little answering hook, with space for the groove to breathe.
    if (bar % 2 === 1 && [1, 7, 9, 15].includes(step)) {
      const hook = [7, 10, 12, 7][[1, 7, 9, 15].indexOf(step)];
      this.tone(root + 24 + hook, when, beat * 0.38, 0.055, "triangle", 2800);
    }
    if (bar === 7 && step === 15) this.percussion(when, 0.09, 0.11, 2000, true);
  }

  private clearVoices(): void {
    for (const cleanup of this.voices) cleanup();
  }

  private stop(): void {
    window.clearInterval(this.timer);
    this.timer = undefined;
    if (this.context && this.master) {
      const now = this.context.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(0, now);
    }
    this.clearVoices();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    document.removeEventListener("visibilitychange", this.update);
    this.unsubscribeMuted();
    this.stop();
    this.master?.disconnect();
    this.compressor?.disconnect();
    void this.context?.close().catch(() => {});
    this.context = null;
    this.master = null;
    this.compressor = null;
    this.noise = null;
  }
}
