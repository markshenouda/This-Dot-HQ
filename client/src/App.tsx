import { Component, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { GOLF_ID } from "@shared/deskGolf";
import { EVENT_GAMES } from "@shared/eventStandings";
import { CARD_LONG_TABLE_PANEL } from "@shared/cardGames";
import { DUEL_PANEL } from "@shared/duel";
import { selectSelf, useGame } from "./store";
import { Hud } from "./ui/Hud";
import { Lobby } from "./ui/Lobby";
import { SystemLogin } from "./ui/SystemLogin";
import { CardEventResultsDialog, DanceResultsDialog, GolfResultsDialog, RcResultsDialog, ShootoutResultsDialog, SwagResultsDialog } from "./ui/RcResultsDialog";
import { CardCountdown, CardEventNotice } from "./ui/cards/CardEventNotice";
import { EventLeaderboardDialog } from "./ui/EventLeaderboard";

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

function HostedGameWaiting({ title, startsAt, top }: { title: string; startsAt?: number; top: boolean }) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus(); }, []);

  return (
    <div className="hosted-game-waiting" data-top={top}>
      <section ref={panel} className="hosted-game-waiting-panel" tabIndex={-1}
        aria-labelledby="hosted-game-title" aria-describedby="hosted-game-status">
        <h1 id="hosted-game-title">{title}</h1>
        <p id="hosted-game-status" role="status">{startsAt
          ? <CardCountdown startsAt={startsAt} /> : "Waiting for the host to start the game."}</p>
      </section>
    </div>
  );
}

export function App() {
  const isAdmin = window.location.pathname === "/admin" || window.location.pathname.startsWith("/admin/");
  const [restoringSession, setRestoringSession] = useState(true);
  const screen = useGame((state) => state.screen);
  const bootPhase = useGame((state) => state.bootPhase);
  const bootAttempt = useGame((state) => state.bootAttempt);
  const powerOn = useGame((state) => state.powerOn);
  const security = useGame(state => !!selectSelf(state)?.security);
  const hostedLobby = useGame((state) => !security && state.screen === "game" ? state.view?.hostedLobby : null);
  const cardCountdown = useGame(state => !security && state.screen === "game" && state.view?.cardEvent?.phase === "countdown"
    ? state.view.cardEvent.startsAt : undefined);
  const tableScreen = useGame(state => state.worldPanel === DUEL_PANEL || state.worldPanel === CARD_LONG_TABLE_PANEL);
  const OfficeCanvas = useMemo(() => lazy(() =>
    import("./game/OfficeCanvas").then((module) => ({ default: module.OfficeCanvas })),
  ), [bootAttempt]);
  useEffect(() => {
    if (!isAdmin) {
      void useGame.getState().resume().finally(() => setRestoringSession(false));
    }
  }, [isAdmin]);

  if (isAdmin) {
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

  // The Long Table and Duel draw their own waiting state. The other games
  // keep their Three.js scene visible with a small status panel in place of controls.
  const waiting = !tableScreen && (hostedLobby || cardCountdown);
  return (
    <div className={`app-root ${screen === "lobby" ? "is-lobby" : "is-game"}`}>
      {(bootPhase === "loading" || bootPhase === "ready") && (
        <SceneBoundary key={bootAttempt}>
          <Suspense fallback={<div className="scene-fallback" />}>
            <OfficeCanvas />
          </Suspense>
        </SceneBoundary>
      )}
      {waiting ? <HostedGameWaiting title={hostedLobby?.title ?? EVENT_GAMES[hostedLobby?.game ?? "dot-bluff"]}
        top={hostedLobby?.game === GOLF_ID} startsAt={cardCountdown} /> :
        screen === "lobby" ? <Lobby restoringSession={restoringSession} /> : bootPhase === "ready" ? <Hud /> : (
        <div className="lobby is-office-entry"><SystemLogin onPower={powerOn} requireActivation={false} /></div>
      )}
      {!security && !hostedLobby && !cardCountdown && screen === "game" && bootPhase === "ready" && (
        <><CardEventNotice /><RcResultsDialog /><ShootoutResultsDialog /><SwagResultsDialog />
          <DanceResultsDialog /><CardEventResultsDialog /><GolfResultsDialog /><EventLeaderboardDialog /></>
      )}
    </div>
  );
}
