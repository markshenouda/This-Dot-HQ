import type { ReactNode } from "react";
import { useGame } from "../store";
import "./gameResult.css";

interface GameResultProps {
  title: string;
  score: string;
  scoreLabel?: string;
  detail?: string;
  children?: ReactNode;
  action?: string;
  onPlay: () => void;
  touch: boolean;
}

export function GameResult({ title, score, scoreLabel = "Score", detail, children,
  action = "Play again", onPlay, touch }: GameResultProps) {
  const exit = useGame((state) => state.setWorldPanel);
  return (
    <section className="hud basketball-hud game-result" aria-label={title}>
      <div className="game-result-card">
        <h2>{title}</h2>
        <output aria-label={scoreLabel}>{score}</output>
        {detail && <p>{detail}</p>}
        {children && <div className="game-result-details">{children}</div>}
        <button type="button" className="basketball-shoot" autoFocus onClick={onPlay}>
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" aria-hidden="true">
            <path d="M4 3a1 1 0 0 1 1.5-.86l10 6a1 1 0 0 1 0 1.72l-10 6A1 1 0 0 1 4 15Z" />
          </svg>
          {action}
          {!touch && <kbd className="basketball-key" aria-hidden="true">Space</kbd>}
        </button>
        <button type="button" className="game-result-exit" onClick={() => exit(null)}>
          Back to office {!touch && <kbd className="basketball-key" aria-hidden="true">Esc</kbd>}
        </button>
      </div>
    </section>
  );
}
