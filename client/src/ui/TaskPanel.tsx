import { useCallback, useEffect, useRef, useState } from "react";
import { TASK_DURATION_MS } from "@shared/constants";
import { net } from "../game/net";
import { useGame } from "../store";
import { ClipboardIcon, CloseIcon } from "./icons";

const HIT_ZONE = { min: 0.36, max: 0.66 };

export function TaskPanel() {
  const working = useGame((state) => state.working);
  const [hits, setHits] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [pulse, setPulse] = useState<"hit" | "miss" | null>(null);
  const needleRef = useRef<HTMLDivElement>(null);
  const posRef = useRef(0);
  const dirRef = useRef(1);
  const hitsRef = useRef(0);
  const lastHitRef = useRef(0);
  const lastSentRef = useRef(0);
  const pulseTimer = useRef<number | undefined>(undefined);

  const tryHit = useCallback(() => {
    if (!working) return;
    const now = performance.now();
    if (now - lastHitRef.current < 130) return;
    lastHitRef.current = now;
    if (posRef.current >= HIT_ZONE.min && posRef.current <= HIT_ZONE.max) {
      hitsRef.current = Math.min(3, hitsRef.current + 1);
      setHits(hitsRef.current);
      setPulse("hit");
    } else {
      setPulse("miss");
    }
    window.clearTimeout(pulseTimer.current);
    pulseTimer.current = window.setTimeout(() => setPulse(null), 260);
  }, [working]);

  useEffect(() => {
    if (!working) return;
    hitsRef.current = 0;
    setHits(0);
    setElapsed(0);
    posRef.current = 0.05;
    dirRef.current = 1;
    lastSentRef.current = 0;

    let mounted = true;
    let last = performance.now();
    let frame = 0;
    const loop = (now: number) => {
      if (!mounted) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      posRef.current += dirRef.current * dt * 0.9;
      if (posRef.current >= 1) {
        posRef.current = 1;
        dirRef.current = -1;
      } else if (posRef.current <= 0) {
        posRef.current = 0;
        dirRef.current = 1;
      }
      if (needleRef.current) {
        needleRef.current.style.left = `${posRef.current * 100}%`;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);

    const interval = window.setInterval(() => {
      const actual = Date.now() - working.receivedAt;
      const e = Math.min(working.duration, actual);
      setElapsed(e);
      const ready = hitsRef.current >= 3 && actual >= working.duration + 250;
      if (ready && Date.now() - lastSentRef.current > 1500) {
        lastSentRef.current = Date.now();
        net.completeTask(working.taskId);
      }
    }, 110);

    return () => {
      mounted = false;
      cancelAnimationFrame(frame);
      window.clearInterval(interval);
    };
  }, [working?.receivedAt]);

  useEffect(() => {
    if (!working) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== "Space" && event.key !== "Enter") return;
      const target = document.activeElement;
      if (target && ["INPUT", "TEXTAREA", "BUTTON", "SELECT"].includes(target.tagName)) return;
      event.preventDefault();
      tryHit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [working, tryHit]);

  if (!working) return null;

  const duration = working.duration || TASK_DURATION_MS;
  const progress = Math.min(1, elapsed / duration);
  const readyToFinish = hits >= 3 && progress >= 1;
  const doneHitting = hits >= 3;
  const timeLeft = Math.max(0, Math.ceil((duration - elapsed) / 1000));

  return (
    <section
      className={`task-panel ${pulse ? `is-${pulse}` : ""}`}
      aria-label="Copier repair minigame"
    >
      <header className="task-head">
        <div className="task-heading">
          <span className="service-mark">
            <ClipboardIcon size={15} />
            SERVICE TICKET
          </span>
          <strong>Xerox 914 · Copier jam</strong>
        </div>
        <button
          type="button"
          className="icon-button ghost"
          aria-label="Step away from the copier"
          onClick={() => net.cancelTask(working.taskId)}
        >
          <CloseIcon size={16} />
        </button>
      </header>

      <div className="task-progress" aria-hidden="true">
        <span style={{ width: `${progress * 100}%` }} />
      </div>

      <div className="task-body">
        <div className="jam-meter">
          <div className="jam-zone" />
          <div className="jam-tick jam-tick-a" />
          <div className="jam-tick jam-tick-b" />
          <div className="jam-needle" ref={needleRef} />
          <div className="jam-hit-mark">{hits}</div>
        </div>
        <div className="task-hits" aria-label={`${hits} of 3 jams cleared`}>
          {[0, 1, 2].map((index) => (
            <span key={index} className={index < hits ? "is-filled" : ""} />
          ))}
          <em>
            {doneHitting
              ? timeLeft > 0
                ? `All clear — finishing the last page… ${timeLeft}s`
                : "Sending the repair…"
              : `${3 - hits} more ${3 - hits === 1 ? "jam" : "jams"} to clear`}
          </em>
        </div>
        <button
          type="button"
          className="jam-button"
          onClick={tryHit}
          disabled={doneHitting && readyToFinish}
        >
          {doneHitting ? (readyToFinish ? "Submitting…" : "Nice. Hold on…") : "Clear the jam"}
        </button>
        <p className="task-hint">
          Tap when the needle is in the green. <kbd>Space</kbd> works too.
        </p>
      </div>
    </section>
  );
}
