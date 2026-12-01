import { useEffect, useRef } from "react";
import type Phaser from "phaser";
import { createGame } from "./config";

export function GameCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const gameRef = useRef<Phaser.Game | null>(null);

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;
    const game = createGame(parent);
    gameRef.current = game;

    return () => {
      gameRef.current = null;
      game.destroy(true);
    };
  }, []);

  return <div className="game-canvas" ref={containerRef} aria-hidden="true" />;
}
