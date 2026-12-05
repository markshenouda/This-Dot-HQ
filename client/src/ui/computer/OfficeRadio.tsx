import { useEffect, useRef, useState } from "react";
import { RadioAudio, RADIO_STATIONS } from "./radioAudio";

export function OfficeRadio({ playerName }: { playerName: string }) {
  const key = `clocked-in:branch-os:radio:${playerName.toLowerCase()}`;
  const [initial] = useState(() => { try { const data = JSON.parse(localStorage.getItem(key) ?? "{}"); return data && typeof data === "object" ? data : {}; } catch { return {}; } });
  const [station, setStation] = useState(Number.isInteger(initial.station) && initial.station >= 0 && initial.station < 3 ? initial.station : 0);
  const [volume, setVolume] = useState(typeof initial.volume === "number" ? Math.max(0, Math.min(100, initial.volume)) : 35);
  const [muted, setMuted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const engine = useRef<RadioAudio | null>(null);
  const meter = useRef<HTMLCanvasElement>(null);
  const request = useRef(0);
  useEffect(() => () => { ++request.current; engine.current?.dispose(); }, []);
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify({ station, volume })); } catch { /* Audio still works without saved preferences. */ }
    engine.current?.setVolume(muted ? 0 : volume / 100);
  }, [station, volume, muted, key]);
  useEffect(() => {
    const canvas = meter.current, context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const data = new Uint8Array(64);
    let frame = 0;
    const draw = () => {
      context.clearRect(0, 0, canvas.width, canvas.height);
      if (playing && !document.hidden && canvas.getClientRects().length) engine.current?.analyser?.getByteFrequencyData(data);
      else data.fill(0);
      for (let index = 0; index < 32; index++) {
        const height = Math.max(2, data[index] / 255 * 45);
        context.fillStyle = index > 23 ? "#d3ad72" : "#9fbd87";
        context.fillRect(index * 15, 48 - height, 10, height);
      }
      if (playing) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  async function play(next = station) {
    const id = ++request.current;
    setBusy(true); setError("");
    try {
      if (!window.AudioContext) throw new Error("Audio is not supported in this browser.");
      engine.current ??= new RadioAudio();
      const started = await engine.current.play(next, muted ? 0 : volume / 100);
      if (id === request.current) setPlaying(started);
    } catch { if (id === request.current) { setPlaying(false); setError("Couldn’t start audio. Try Play again, or use another browser."); } }
    finally { if (id === request.current) setBusy(false); }
  }
  function pause() { ++request.current; engine.current?.pause(); setPlaying(false); setBusy(false); }
  return <div className="os-app radio-app">
    <div className="os-app-heading"><span>THIS DOT BROADCASTING</span><h3>A soundtrack for your desk.</h3></div>
    <div className={`radio-deck${playing ? " is-playing" : ""}`}>
      <div className="radio-display"><span>{playing ? "ON AIR" : "STANDBY"}</span><strong>{RADIO_STATIONS[station].dial}<small>FM</small></strong><h4>{RADIO_STATIONS[station].name}</h4><p>{RADIO_STATIONS[station].tagline}</p><canvas ref={meter} width={480} height={50} aria-label="Live audio spectrum" /></div>
      <div className="radio-cassette" aria-hidden="true"><i /><span>THIS DOT · SIDE A</span><i /></div>
    </div>
    <nav className="radio-stations" aria-label="Radio stations">{RADIO_STATIONS.map((entry, index) => <button type="button" key={entry.name} aria-pressed={station === index} onClick={() => { setStation(index); if (playing || busy) void play(index); }}><small>{entry.dial}</small>{entry.name}</button>)}</nav>
    <div className="radio-controls"><button type="button" className="os-primary" disabled={busy} onClick={() => playing ? pause() : void play()}>{busy ? "Tuning…" : playing ? "Pause radio" : "Play radio"}</button><button type="button" aria-pressed={muted} onClick={() => setMuted(!muted)}>{muted ? "Unmute" : "Mute"}</button><label>Volume<input aria-label="Radio volume" type="range" min="0" max="100" value={volume} onChange={(event) => setVolume(Number(event.target.value))} /><output>{volume}%</output></label></div>
    <p className="os-status" role="status">{error || (playing ? "Playing for you · keeps playing while minimized." : "Press Play to tune in. Audio stops when you close the radio or computer.")}</p>
  </div>;
}
