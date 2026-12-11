import { audioMuted, subscribeAudioMuted } from "../../game/audio";

export const RADIO_STATIONS = [
  { name: "Lo-fi Desk", dial: "88.3", tagline: "Soft keys. Steady focus.", bpm: 76, roots: [57, 53, 60, 55], wave: "triangle" as OscillatorType },
  { name: "Pixel FM", dial: "101.8", tagline: "A little more 8-bit energy.", bpm: 112, roots: [60, 57, 65, 67], wave: "square" as OscillatorType },
  { name: "After Hours", dial: "93.6", tagline: "Slow down. Stay a little.", bpm: 56, roots: [48, 56, 51, 58], wave: "sine" as OscillatorType },
] as const;

/** Original, synthesized loops. One context, bounded lookahead, no audio downloads. */
export class RadioAudio {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  analyser: AnalyserNode | null = null;
  private noise: AudioBuffer | null = null;
  private timer: number | undefined;
  private voices = new Set<AudioScheduledSourceNode>();
  private next = 0;
  private step = 0;
  private generation = 0;
  private station = 0;
  private volume = .35;
  private readonly unsubscribeMuted = subscribeAudioMuted(() => this.applyGain());

  async play(station: number, volume: number) {
    const generation = ++this.generation;
    if (!this.context) {
      this.context = new AudioContext();
      const context = this.context;
      this.master = context.createGain();
      this.master.gain.value = 0;
      this.filter = context.createBiquadFilter();
      this.filter.type = "lowpass";
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.ratio.value = 5;
      this.analyser = context.createAnalyser();
      this.analyser.fftSize = 128;
      this.filter.connect(this.master).connect(compressor).connect(this.analyser).connect(context.destination);
      this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let index = 0; index < data.length; index++) data[index] = Math.random() * 2 - 1;
    }
    this.volume = volume;
    this.station = station;
    await this.context.resume();
    if (generation !== this.generation || this.context.state !== "running") return false;
    this.clearVoices();
    this.setVolume(volume);
    this.filter!.frequency.setTargetAtTime(station === 1 ? 6500 : 2400, this.context.currentTime, .1);
    this.step = 0;
    this.next = this.context.currentTime + .04;
    window.clearInterval(this.timer);
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), 40);
    return true;
  }
  setVolume(volume: number) {
    this.volume = Math.max(0, Math.min(1, volume));
    this.applyGain();
  }
  private applyGain() {
    if (this.context && this.master)
      this.master.gain.setTargetAtTime(audioMuted() ? 0 : this.volume * .55, this.context.currentTime, .025);
  }
  pause() {
    const generation = ++this.generation;
    window.clearInterval(this.timer);
    if (!this.context) return;
    const context = this.context;
    this.master!.gain.setTargetAtTime(0, context.currentTime, .012);
    window.setTimeout(() => {
      if (generation !== this.generation) return;
      this.clearVoices();
      void context.suspend().catch(() => {});
    }, 70);
  }
  dispose() {
    ++this.generation;
    this.unsubscribeMuted();
    window.clearInterval(this.timer);
    this.clearVoices();
    void this.context?.close().catch(() => {});
    this.context = null;
    this.analyser = null;
  }
  private clearVoices() {
    for (const voice of this.voices) { try { voice.stop(); } catch { /* Already finished. */ } }
    this.voices.clear();
  }
  private tone(midi: number, when: number, duration: number, level: number, type: OscillatorType) {
    const context = this.context!;
    const source = context.createOscillator(), gain = context.createGain();
    source.type = type;
    source.frequency.value = 440 * 2 ** ((midi - 69) / 12);
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(level, when + .018);
    gain.gain.exponentialRampToValueAtTime(.0001, when + duration);
    source.connect(gain).connect(this.filter!);
    this.voices.add(source);
    source.onended = () => { source.disconnect(); gain.disconnect(); this.voices.delete(source); };
    source.start(when); source.stop(when + duration + .02);
  }
  private hat(when: number, accent: boolean) {
    const context = this.context!, source = context.createBufferSource(), gain = context.createGain(), highpass = context.createBiquadFilter();
    source.buffer = this.noise;
    highpass.type = "highpass"; highpass.frequency.value = 6500;
    gain.gain.setValueAtTime(accent ? .045 : .02, when);
    gain.gain.exponentialRampToValueAtTime(.0001, when + .065);
    source.connect(highpass).connect(gain).connect(this.master!);
    this.voices.add(source);
    source.onended = () => { source.disconnect(); highpass.disconnect(); gain.disconnect(); this.voices.delete(source); };
    source.start(when); source.stop(when + .08);
  }
  private schedule() {
    const context = this.context;
    if (!context || context.state !== "running" || document.hidden) return;
    const station = RADIO_STATIONS[this.station], beat = 60 / station.bpm, interval = beat / 4;
    // Skip missed beats rather than emitting a burst after a background-tab stall.
    if (this.next < context.currentTime) {
      const missed = Math.ceil((context.currentTime - this.next) / interval);
      this.step += missed; this.next += missed * interval;
    }
    while (this.next < context.currentTime + .2) {
      const step = this.step % 16, bar = Math.floor(this.step / 16), root = station.roots[bar % 4];
      if (step === 0) for (const third of [0, this.station === 1 ? 4 : 3, 7, 10]) this.tone(root + third, this.next, beat * 3.8, .055, station.wave);
      if (step % 8 === 0) this.tone(root - 12, this.next, beat * 1.6, .18, "sine");
      if (this.station !== 2 && step % 2 === 0) {
        const melody = [0, 7, 10, 7, 3, 12, 10, 7][(step / 2 + bar) % 8];
        this.tone(root + 12 + melody, this.next, beat * .65, this.station === 1 ? .045 : .065, station.wave);
        this.hat(this.next, step === 4 || step === 12);
      }
      if (this.station === 2 && step === 8) this.tone(root + 19, this.next, beat * 2, .04, "sine");
      ++this.step; this.next += interval;
    }
  }
}
