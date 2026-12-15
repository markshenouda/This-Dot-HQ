import { useEffect, useRef } from "react";
import { OfficeScene } from "./three/OfficeScene";
import { selectSelf, useGame } from "../store";

/**
 * Powers up the persistent office after the user starts the workstation.
 */
export function OfficeCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<OfficeScene | null>(null);
  const hideVignette = useGame(state => state.worldPanel === "whiteboard" || state.worldPanel === "conduct");
  const inHall = useGame(state => Boolean(state.view?.serverRoom));
  const waiting = useGame((state) => Boolean(state.view?.hostedLobby && !selectSelf(state)?.security));

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let active = true;
    let scene: OfficeScene;
    try {
      scene = new OfficeScene(container);
    } catch (error) {
      console.error("[office3d] failed to create the display", error);
      useGame.setState({ bootPhase: "error", gameReady: false });
      return;
    }
    sceneRef.current = scene;
    void scene.start((bootProgress) => {
      if (active) useGame.setState({ bootProgress });
    }).catch((error: unknown) => {
      if (!active) return;
      console.error("[office3d] failed to start", error);
      useGame.setState({ bootPhase: "error", gameReady: false });
    });
    return () => {
      active = false;
      sceneRef.current = null;
      scene.dispose();
    };
  }, []);

  return (
    <div className="scene-layer" ref={containerRef} aria-hidden="true" inert={waiting}>
      <div className={inHall ? "scene-vignette in-hall" : "scene-vignette"} style={{ opacity: hideVignette ? 0 : undefined }} />
    </div>
  );
}
