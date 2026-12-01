import { Component, lazy, Suspense, type ReactNode } from "react";
import { useGame } from "./store";
import { Hud } from "./ui/Hud";
import { Lobby } from "./ui/Lobby";

const OfficeCanvas = lazy(() =>
  import("./game/OfficeCanvas").then((module) => ({ default: module.OfficeCanvas })),
);

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("[office3d] scene crashed", error);
  }

  render() {
    if (this.state.failed) return <div className="scene-fallback" />;
    return this.props.children;
  }
}

export function App() {
  const screen = useGame((state) => state.screen);

  return (
    <div className={`app-root ${screen === "lobby" ? "is-lobby" : "is-game"}`}>
      <SceneBoundary>
        <Suspense fallback={<div className="scene-fallback" />}>
          <OfficeCanvas />
        </Suspense>
      </SceneBoundary>
      {screen === "lobby" ? <Lobby /> : <Hud />}
    </div>
  );
}
