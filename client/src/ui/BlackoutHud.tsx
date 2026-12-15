import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { type Blackout, blackoutActive, elapsed } from "@shared/blackout";
import { BASEMENT_FLOOR } from "@shared/constants";
import { audioMuted, subscribeAudioMuted } from "../game/audio";
import { blackoutCue, createBlackoutMusic } from "../game/blackoutMusic";
import { net } from "../game/net";
import { useGame } from "../store";
import "./blackout.css";
import { Postmortem } from "./Defense";

function useEmergencyHum(active: boolean) {
  const muted = useSyncExternalStore(subscribeAudioMuted, audioMuted);
  useEffect(() => {
    if (!active || muted || !window.AudioContext) return;
    const ctx = new AudioContext();
    const gain = ctx.createGain();
    gain.connect(ctx.destination);
    gain.gain.value = 0;
    gain.gain.linearRampToValueAtTime(0.026, ctx.currentTime + 1.5);
    for (const frequency of [72, 73.5, 144]) {
      const tone = ctx.createOscillator();
      tone.frequency.value = frequency;
      tone.connect(gain);
      tone.start();
    }
    const resume = () => {
      if (ctx.state === "suspended") void ctx.resume();
    };
    window.addEventListener("pointerdown", resume);
    return () => {
      window.removeEventListener("pointerdown", resume);
      void ctx.close();
    };
  }, [active, muted]);
}

export function BlackoutHud() {
  const b = useGame((s) => s.view?.blackout);
  const own = useGame((s) => s.view?.operator);
  const inRoom = useGame((s) => s.view?.players.find((p) => p.id === s.selfId)?.floor === BASEMENT_FLOOR);
  const busy = useGame(
    (s) => !!(s.worldPanel || s.elevatorOpen || s.scoreboard || s.rosterOpen || s.emoteWheel || s.paperPlaneMode),
  );
  const fp = useGame((s) => s.firstPerson);
  const [clock, setClock] = useState(net.serverNow());
  const active = !!b && blackoutActive(b);
  useEmergencyHum(b?.phase === "briefing" && !inRoom);
  const music = useRef<ReturnType<typeof createBlackoutMusic> | null>(null);
  const run = active ? b.runId : null;
  const cue = b?.phase === "running" ? blackoutCue(own, b.endsAt - clock) : null;
  useEffect(() => {
    if (!run || !window.AudioContext) return;
    const score = createBlackoutMusic();
    music.current = score;
    return () => {
      score.dispose();
      music.current = null;
    };
  }, [run]);
  useEffect(() => {
    if (cue && b) music.current?.play(b.startedAt, cue);
  }, [run, b?.startedAt, cue]);
  useEffect(() => {
    if (!b) return;
    if (b.phase !== "running") return;
    setClock(net.serverNow());
    const timer = window.setInterval(() => setClock(net.serverNow()), 500);
    return () => window.clearInterval(timer);
  }, [b?.phase, b?.runId]);
  if (!b) return null;
  return (
    <>
      {inRoom && !busy && (
        <div className="bo-camera">
          {b.phase === "results" && <b>Results at any DOT-9 console</b>}
          {b.phase === "running" && (
            <b>{own?.time ? "Verified · " + elapsed(own.time) : elapsed(b.endsAt - clock, false)}</b>
          )}
          <button type="button" onClick={() => useGame.getState().setFirstPerson(!fp)}>
            {fp ? "Exit first person · V" : "Enter first person · V"}
          </button>
        </div>
      )}
    </>
  );
}

export function BlackoutReport({ b, onReturn }: { b: Blackout; onReturn: () => void }) {
  if (b.report) return <Postmortem round={b} onReturn={onReturn}/>;
  return (
    <section className="bo-results" aria-label="Operation Blackout results">
      <small>DOT-9 / SERVICE RESTORED · {b.scored ? "SCORED" : "PRACTICE"}</small>
      <h2>Operation Blackout</h2>
      {b.results.some((r) => r.place === 1) ? (
        <p>
          {b.results[0].name} restored the office first{b.unicornAwarded && " and won a personal unicorn"}.
          {b.scored && " Their total includes a 1-coin bonus."}
        </p>
      ) : (
        <p>No verified recoveries this round.</p>
      )}
      <div className="bo-scroll">
        <table>
          <thead>
            <tr>
              <th>Rank</th>
              <th>Engineer</th>
              <th>Time</th>
              <th>Coins</th>
            </tr>
          </thead>
          <tbody>
            {b.results.map((r, i) => (
              <tr key={i}>
                <td>{r.place ?? "—"}</td>
                <td>{r.name}</td>
                <td>{r.time === null ? "DNF · " + r.progress + "/6" : elapsed(r.time)}</td>
                <td>+{r.coins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={onReturn}>
        Return to sign-in
      </button>
    </section>
  );
}
