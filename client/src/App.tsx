import { Component, lazy, Suspense, useEffect, useMemo, type ReactNode } from "react";
import { useGame } from "./store";
import { Hud } from "./ui/Hud";
import { Lobby } from "./ui/Lobby";
import { SystemLogin } from "./ui/SystemLogin";

const AdminDashboard = lazy(() => import("./admin/AdminDashboard"));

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
    useGame.setState({ bootPhase: "error", gameReady: false });
  }

  render() {
    if (this.state.failed) return <div className="scene-fallback" />;
    return this.props.children;
  }
}

export function App() {
  const screen = useGame((state) => state.screen);
  const bootPhase = useGame((state) => state.bootPhase);
  const bootAttempt = useGame((state) => state.bootAttempt);
  const powerOn = useGame((state) => state.powerOn);
  const OfficeCanvas = useMemo(() => lazy(() =>
    import("./game/OfficeCanvas").then((module) => ({ default: module.OfficeCanvas })),
  ), [bootAttempt]);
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
      {(bootPhase === "loading" || bootPhase === "ready") && (
        <SceneBoundary key={bootAttempt}>
          <Suspense fallback={<div className="scene-fallback" />}>
            <OfficeCanvas />
          </Suspense>
        </SceneBoundary>
      )}
      {screen === "lobby" ? <Lobby /> : bootPhase === "ready" ? <Hud /> : (
        <div className="lobby is-office-entry"><SystemLogin onPower={powerOn} requireActivation={false} /></div>
      )}
    </div>
  );
}
