import { lazy, Suspense } from "react";
import { useGame } from "./store";
import { Hud } from "./ui/Hud";
import { Lobby } from "./ui/Lobby";

const GameCanvas = lazy(() =>
  import("./game/GameCanvas").then((module) => ({ default: module.GameCanvas })),
);

export function App() {
  const screen = useGame((state) => state.screen);

  if (screen === "lobby") return <Lobby />;

  return (
    <div className="game-root">
      <Suspense fallback={null}>
        <GameCanvas />
      </Suspense>
      <Hud />
    </div>
  );
}
