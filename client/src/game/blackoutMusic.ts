import type { OperatorView } from "@shared/blackout";
import { audioMuted, subscribeAudioMuted } from "./audio";
import { net } from "./net";

// Static Pressure. Six original, phase-aligned 16-bar loops at 130 BPM.
// The last two tracks carry the drums and Northstar's distorted synth.
const tracks = ["bed", "room", "wire", "alert", "pressure", "steel"];
// Undo the per-track gain applied before MP3 encoding to preserve the original balance.
const encodingGain = [2.8, 2.8, 2.8, 2.8, 1, 1.8];
const mix = {
  alerted:    [.95, .58, .87, 1.02, .042, .042],
  escalation: [.86, .41, .90, .96,  .34,  .24],
  combat:     [.61, .29, .63, .74,  .64,  .50],
  restored:   [.42, 1.32, .034, .012, 0, 0],
};
const beat = 60 / 130;
const volume = .32;
type Cue = keyof typeof mix;

export function blackoutCue(operator: OperatorView | null | undefined, remaining: number): Cue {
  if (operator?.time != null) return "restored";
  const rack = operator?.cabinet;
  if (remaining <= 120_000 || rack?.isolated || rack?.powerOff || rack?.door) return "combat";
  if (!operator?.authenticated) return "alerted";
  const cluster = operator.cluster;
  return rack?.drive === "ready" && !rack.trip && cluster && !cluster.paused && !cluster.queue
    ? "combat" : "escalation";
}

/** One continuous transport per player and round, independent of the floor or open panel. */
export function createBlackoutMusic() {
  const abort = new AbortController();
  let context: AudioContext | undefined;
  let master: GainNode | undefined;
  let buffers: AudioBuffer[] | undefined;
  let startedAt = 0;
  let cue: Cue = "alerted";
  const gains: GainNode[] = [];
  const sources: AudioBufferSourceNode[] = [];

  function start() {
    const ctx = context;
    if (!ctx || !master || !buffers || !startedAt || sources.length || cue === "restored" ||
        ctx.state !== "running" || abort.signal.aborted) return;
    const when = ctx.currentTime + .04;
    // Late arrivals, including a player unmuting for the first time, join on the current beat.
    const offset = Math.max(0, (net.serverNow() - startedAt) / 1000 + .04) % buffers[0].duration;
    for (const [i, buffer] of buffers.entries()) {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.gain.linearRampToValueAtTime(mix[cue][i] / encodingGain[i], when + .24);
      source.connect(gain).connect(master);
      source.start(when, offset);
      gains.push(gain);
      sources.push(source);
    }
  }

  async function prepare() {
    try {
      const ctx = new AudioContext();
      context = ctx;
      master = ctx.createGain();
      master.gain.value = volume;
      master.connect(ctx.destination);
      ctx.onstatechange = start;
      const decoded = await Promise.all(tracks.map(async name => {
        const res = await fetch("/assets/audio/blackout/" + name + ".mp3", { signal: abort.signal });
        if (!res.ok) throw new Error("Missing Blackout track");
        return ctx.decodeAudioData(await res.arrayBuffer());
      }));
      if (abort.signal.aborted) return;
      buffers = decoded;
      start();
    } catch {
      // Audio is optional. A cancelled round can also interrupt a pending download.
      dispose();
    }
  }

  function sound() {
    const silent = document.hidden || audioMuted();
    if (!context && !silent && !abort.signal.aborted) void prepare();
    if (context && master) master.gain.setTargetAtTime(silent ? 0 : volume, context.currentTime, .012);
  }
  function unlock() {
    if (context?.state === "suspended") void context.resume().catch(() => {});
  }
  function dispose() {
    if (abort.signal.aborted) return;
    abort.abort();
    unsubscribe();
    if (context) {
      context.onstatechange = null;
      void context.close().catch(() => {});
    }
    context = master = buffers = undefined;
    sources.length = gains.length = 0;
  }

  const unsubscribe = subscribeAudioMuted(sound);
  document.addEventListener("visibilitychange", sound, { signal: abort.signal });
  window.addEventListener("pointerdown", unlock, { signal: abort.signal });
  window.addEventListener("keydown", unlock, { signal: abort.signal });
  sound();

  return {
    dispose,
    play(startTime: number, next: Cue) {
      // A verified operator can leave B1, at which point their private view disappears.
      if (cue === "restored" || abort.signal.aborted) return;
      startedAt = startTime;
      cue = next;
      if (!sources.length) {
        if (next === "restored") dispose();
        else start();
        return;
      }
      // Release the decoded loops after the local fade, even if the host keeps the round open.
      if (next === "restored") sources[0].onended = dispose;
      const now = sources[0].context.currentTime;
      gains.forEach((gain, i) => {
        const param = gain.gain;
        param.cancelScheduledValues(now);
        param.setValueAtTime(param.value, now);
        param.linearRampToValueAtTime(mix[next][i] / encodingGain[i], now + beat * 2);
        if (next === "restored") {
          param.linearRampToValueAtTime(0, now + 4);
          sources[i].stop(now + 4);
        }
      });
    },
  };
}
