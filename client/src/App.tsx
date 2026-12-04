import { Component, lazy, Suspense, useEffect, type ReactNode } from "react";
import { useGame } from "./store";
import { Hud } from "./ui/Hud";
import { Lobby } from "./ui/Lobby";

const AdminDashboard = lazy(() => import("./admin/AdminDashboard"));

const OfficeCanvas = lazy(() =>
  import("./game/OfficeCanvas").then((module) => ({
    default: module.OfficeCanvas,
  })),
);

class SceneBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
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
  useEffect(() => {
    if (!window.location.pathname.startsWith("/admin"))
      void useGame.getState().resume();
  }, []);

  if (
    window.location.pathname === "/admin" ||
    window.location.pathname.startsWith("/admin/")
  ) {
    return (
      <Suspense
        fallback={
          <div className="admin-loading" role="status">
            Loading dashboard…
          </div>
        }
      >
        <AdminDashboard />
      </Suspense>
    );
  }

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
