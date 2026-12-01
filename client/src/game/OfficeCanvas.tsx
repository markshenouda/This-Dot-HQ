import { useEffect, useRef } from "react";
import { OfficeScene } from "./three/OfficeScene";

/**
 * Mounts the single persistent Three.js office. The lobby and the HUD both sit
 * above this, so clocking in transitions the camera instead of remounting the
 * renderer.
 */
export function OfficeCanvas() {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<OfficeScene | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scene = new OfficeScene(container);
    sceneRef.current = scene;
    void scene.start();
    return () => {
      sceneRef.current = null;
      scene.dispose();
    };
  }, []);

  return (
    <div className="scene-layer" ref={containerRef} aria-hidden="true">
      <div className="scene-vignette" />
    </div>
  );
}
