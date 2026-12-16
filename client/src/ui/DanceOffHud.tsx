import { useCallback, useEffect, useRef, useState } from "react";
import { DISCO_FLOOR } from "@shared/constants";
import { DANCE_DIRECTIONS, DANCE_MOVES, DANCE_OFF, type DanceDirection, type DanceOffParticipant } from "@shared/danceOff";
import { mountForRider } from "@shared/personalMounts";
import { net } from "../game/net";
import { bus } from "../game/bus";
import { useGame } from "../store";
import "./danceOff.css";

const ARROWS: Record<DanceDirection, string> = { left: "←", down: "↓", up: "↑", right: "→" };
const KEYS: Record<string, DanceDirection> = { ArrowLeft: "left", ArrowDown: "down", ArrowUp: "up", ArrowRight: "right" };
const seconds = (remaining: number) => Math.max(0, Math.ceil(remaining / 1000));

function Leaderboard({ participants, selfId, winnerId }: {
  participants: DanceOffParticipant[]; selfId: string | null; winnerId: string | null;
}) {
  const sorted = [...participants].sort((a, b) => Number(b.id === winnerId) - Number(a.id === winnerId) ||
    Number(a.forfeited) - Number(b.forfeited) || b.score - a.score || b.hits - a.hits || b.bestCombo - a.bestCombo);
  return <ol className="dance-leaderboard" aria-label="Dance-off scores">
    {sorted.map((player, index) => <li key={player.id} className={player.id === selfId ? "is-you" : undefined}>
      <span className="dance-place" aria-hidden="true">{player.id === winnerId ? "♛" : index + 1}</span>
      <span className="dance-player">{player.name}{player.id === selfId && <small> you</small>}</span>
      <span className="dance-player-score">{player.forfeited ? "Left round" : `${player.score} pts${player.coins ? ` · +${player.coins} coins` : ""}`}</span>
    </li>)}
  </ol>;
}

/** One shared round, with inputs judged by the server and visible to spectators. */
export function DanceOffHud({ blocked }: { blocked: boolean }) {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  // net.latest carries the freshest round and player state; the `now` tick
  // re-renders during a round, so this stays current without the UI throttle.
  const live = net.latest ?? view;
  const round = live?.danceOff;
  const self = live?.players.find((player) => player.id === selfId);
  const onFloor = self?.floor === DISCO_FLOOR && self.connected;
  const visible = onFloor && (round?.phase !== "idle" || round.localEnabled);
  const participant = round?.participants.find((player) => player.id === selfId);
  const joined = Boolean(participant && !participant.forfeited);
  const playing = onFloor && joined && round?.phase === "dancing";
  const [now, setNow] = useState(() => net.serverNow());
  const [hint, setHint] = useState({ text: "", until: 0 });
  const attempts = useRef({ roundId: "", notes: new Set<number>() });
  const lastStepAt = useRef(-Infinity);
  const dockRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const dock = dockRef.current;
    if (!playing || blocked || !dock) return;
    let previousHeight = -1;
    const reportLayout = () => {
      // Reserve the actual dock footprint, including safe-area spacing, so the
      // camera can keep the dancer in the clear area above the controls.
      const height = Math.ceil(window.innerHeight - dock.getBoundingClientRect().top + 12);
      if (height === previousHeight) return;
      previousHeight = height;
      bus.emit("dance:layout", { height });
    };
    const observer = new ResizeObserver(reportLayout);
    observer.observe(dock);
    window.addEventListener("resize", reportLayout);
    reportLayout();
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", reportLayout);
      bus.emit("dance:layout", { height: 0 });
    };
  }, [playing, blocked]);

  useEffect(() => {
    if (!visible) return;
    setNow(net.serverNow());
    const interval = round?.phase === "dancing" ? 33 : 200;
    let frame = 0;
    let last = 0;
    const tick = (time: number) => {
      if (time - last >= interval) {
        last = time;
        setNow(net.serverNow());
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [visible, round?.phase]);

  useEffect(() => {
    attempts.current = { roundId: round?.roundId ?? "", notes: new Set() };
    lastStepAt.current = -Infinity;
    setHint({ text: "", until: 0 });
  }, [round?.roundId]);

  const hit = useCallback((direction: DanceDirection) => {
    const state = useGame.getState();
    const live = net.latest?.danceOff;
    const dancer = live?.participants.find((player) => player.id === net.selfId);
    if (blocked || !net.connected || document.hidden || (state.worldPanel && state.worldPanel !== "dance-off") || state.elevatorOpen || state.emoteWheel ||
      live?.phase !== "dancing" || !dancer || dancer.forfeited) return;
    const at = net.serverNow();
    if (at >= live.endsAt || performance.now() - lastStepAt.current < DANCE_OFF.stepCooldownMs) return;
    lastStepAt.current = performance.now();
    if (attempts.current.roundId !== live.roundId) attempts.current = { roundId: live.roundId, notes: new Set() };
    let noteIndex = -1;
    let distance = Infinity;
    live.notes.forEach((note, index) => {
      const delta = Math.abs(note.at - at);
      if (index > (dancer.lastHit?.noteIndex ?? -1) && !attempts.current.notes.has(index) && delta <= DANCE_OFF.hitWindowMs && delta < distance) {
        noteIndex = index;
        distance = delta;
      }
    });
    if (noteIndex < 0) {
      setHint({ text: "Wait for the arrow to reach the line", until: at + 650 });
    } else attempts.current.notes.add(noteIndex);
    // Every arrow is a dance move. Only on-time steps carry a scoring target.
    bus.emit("dance:step", { direction, at });
    net.markInput();
    net.danceOff({ action: "step", roundId: live.roundId, direction, at,
      ...(noteIndex >= 0 ? { noteIndex } : {}) });
    setNow(at);
  }, [blocked]);

  useEffect(() => {
    if (!playing || blocked) return;
    const onKey = (event: KeyboardEvent) => {
      const direction = KEYS[event.key];
      const target = event.target as HTMLElement | null;
      if (!direction || event.isComposing || event.ctrlKey || event.metaKey || event.altKey ||
        (target instanceof HTMLElement && target.closest("input, textarea, select, [contenteditable='true']"))) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) hit(direction);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [playing, blocked, hit]);

  if (!self || !visible || !round || blocked || round.phase === "prepared") return null;
  const mount = mountForRider(live, selfId);
  const canJoin = !self.seatId && !mount && !self.food && !self.drinking && self.eatingUntil <= now;
  const busyReason = mount ? "Hop off your ride to dance." : self.seatId ? "Stand up to join the dance floor." : "Finish or put away your food and drink to dance.";
  const dancers = round.participants.filter((player) => !player.forfeited);
  const champion = round.crown && round.crown.expiresAt > now ? live?.players.find((player) => player.id === round.crown!.playerId) : null;
  const start = () => {
    useGame.getState().setPaperPlaneMode(false);
    net.danceOff({ action: round.phase === "joining" ? "join" : "start" });
  };

  if (round.phase === "idle") return <section className="dance-invite" aria-label="Floor 9 dance-off">
    <span className="dance-emblem" aria-hidden="true">♫</span>
    <div className="dance-invite-copy"><strong>Own the dance floor</strong>
      <span>{champion ? `${champion.name} wears the crown · ${seconds(round.crown!.expiresAt - now)}s` : "Follow the arrows. Win the disco crown."}</span>
      {!canJoin && <span>{busyReason}</span>}
    </div>
    <button type="button" className="dance-primary" disabled={!canJoin || !net.connected} onClick={start}>Start dance-off</button>
  </section>;

  if (round.phase === "joining") return <section className="dance-lobby" aria-label={round.hosted ? "Dance-off countdown" : "Join the dance-off"}>
    <header className="dance-heading"><div><span className="dance-eyebrow">{round.scored ? "SCORED DANCE-OFF" : "PRACTICE DANCE-OFF"}</span><h2>The floor is yours</h2></div>
      <span className="dance-countdown" aria-label={`Starts in ${seconds(round.startsAt - now)} seconds`}>{seconds(round.startsAt - now)}<small>seconds</small></span>
    </header>
    <p>Press the matching arrow key or tap as each arrow reaches the line. Win the disco crown for 2 minutes.
      {round.hosted && round.scored && " If at least two dancers attempt a step, the winner also earns Santa’s reindeer."}</p>
    <div className="dance-join-row"><span role="status">{dancers.length} {dancers.length === 1 ? "dancer" : "dancers"} ready{joined ? " · You're in!" : !round.hosted && " · Everyone here can join"}</span>
      {!round.hosted && (joined ? <button type="button" className="dance-secondary" onClick={() => net.danceOff({ action: "leave" })}>Leave round</button> :
        <button type="button" className="dance-primary" disabled={!canJoin || !net.connected} onClick={start}>Join dance-off</button>)}
    </div>
    {!round.hosted && !joined && !canJoin && <p className="dance-note">{busyReason}</p>}
    <div className="dance-ready-names">{dancers.map((player) => <span key={player.id}>{player.name}</span>)}</div>
  </section>;

  if (round.phase === "results") {
    const winner = round.participants.find((player) => player.id === round.winnerId);
    return <section className="dance-lobby dance-results" aria-label="Dance-off results">
      <header className="dance-heading"><div><span className="dance-eyebrow">{round.scored ? "SCORED ROUND RESULTS" : "DANCE-OFF RESULTS"}</span>
        <h2 role="status">{winner ? `♛ ${winner.name} takes the crown!` : "One more groove?"}</h2></div></header>
      <p>{winner ? "The disco crown is theirs for 2 minutes." : "No scored steps this round. The crown is waiting for its next dancer."}</p>
      <Leaderboard participants={round.participants} selfId={selfId} winnerId={round.winnerId} />
      {round.localEnabled && <span className="dance-note">Next round available in {seconds(round.resultsUntil - now)}s</span>}
    </section>;
  }

  const recent = participant?.lastHit && now - participant.lastHit.at < 750 ? participant.lastHit : null;
  const feedback = recent ? (recent.grade === "perfect" ? "Perfect! +100" : recent.grade === "good" ? "Good! +60" : "Miss — keep grooving!") : hint.until > now ? hint.text : "Press the matching arrow at the line";
  const completed = round.notes.filter((note) => now > note.at + DANCE_OFF.hitWindowMs).length;
  const upcoming = round.notes.find((note, index) => note.at >= now - DANCE_OFF.hitWindowMs && !attempts.current.notes.has(index));

  if (!joined) return <section className="dance-lobby dance-spectator" aria-label="Watch the dance-off">
    <header className="dance-heading"><div><span className="dance-eyebrow">LIVE ON THE DANCE FLOOR</span><h2>{dancers.length} {dancers.length === 1 ? "dancer" : "dancers"} in the groove</h2></div>
      <span className="dance-countdown">{seconds(round.endsAt - now)}<small>seconds</small></span></header>
    <p>{participant?.forfeited ? "You left this round. Cheer on the dancers!" : "This round is underway. Join the next one!"}</p>
    <Leaderboard participants={round.participants} selfId={selfId} winnerId={null} />
  </section>;

  return <section ref={dockRef} className="dance-play" aria-label="Dance-off rhythm game">
    <header className="dance-heading"><div>
      <h2>{participant!.score}<small> points</small><span className="dance-combo">{participant!.combo} combo</span></h2></div>
      <div className="dance-round-meta"><span>{Math.min(completed + 1, round.notes.length)} / {round.notes.length} steps · {seconds(round.endsAt - now)}s</span>
        {!round.hosted && <button type="button" className="dance-secondary" onClick={() => net.danceOff({ action: "leave" })}>Leave round</button>}</div>
    </header>
    <div className="dance-track" aria-hidden="true">
      <div className="dance-hit-zone" /><div className="dance-hit-line" /><span className="dance-hit-label">HIT HERE</span>
      {round.notes.map((note, index) => {
        const offset = note.at - now;
        const position = 25 + offset / 2200 * 75;
        if (position < -8 || position > 108) return null;
        const tried = attempts.current.notes.has(index);
        return <span key={index} className={`dance-note-arrow${Math.abs(offset) <= DANCE_OFF.hitWindowMs ? " is-on-beat" : ""}${tried ? " is-played" : ""}`}
          data-direction={note.direction} style={{ left: `${position}%` }}>{ARROWS[note.direction]}</span>;
      })}
    </div>
    <div className="dance-cue-row">
      <div className="dance-feedback" role="status" data-grade={recent?.grade}>{feedback}</div>
      <div className="dance-next-step">{upcoming ? `${ARROWS[upcoming.direction]} ${DANCE_MOVES[upcoming.direction]}` : "Final beat…"}</div>
    </div>
    <div className="dance-arrow-controls" role="group" aria-label="Dance steps">
      {DANCE_DIRECTIONS.map((direction) => <button key={direction} type="button" aria-label={`Dance ${direction}: ${DANCE_MOVES[direction]}`}
        className={upcoming?.direction === direction ? "is-next" : undefined} disabled={!net.connected}
        onPointerDown={(event) => { event.preventDefault(); hit(direction); }}
        onClick={(event) => { if (event.detail === 0) hit(direction); }}>
        <span aria-hidden="true">{ARROWS[direction]}</span><small>{DANCE_MOVES[direction]}</small>
      </button>)}
    </div>
    <div className="dance-play-footer"><span>Arrow keys or tap · {participant!.hits} hits · Best combo {participant!.bestCombo}</span>
      <details className="dance-live-scores"><summary>Scores · {dancers.length}</summary>
        <div className="dance-score-popover"><Leaderboard participants={round.participants} selfId={selfId} winnerId={null} /></div>
      </details>
    </div>
  </section>;
}
