import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { AvatarAppearance } from "@shared/avatar";
import { Avatar3D } from "../game/three/Avatar3D";
import { lookForPlayer } from "../game/three/avatarConfigs";

export function AvatarPreview({ appearance }: { appearance: AvatarAppearance }) {
  const container = useRef<HTMLDivElement>(null);
  const preview = useRef<{ scene: THREE.Scene; render: () => void } | null>(null);
  const [unavailable, setUnavailable] = useState(false);

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
    } catch {
      setUnavailable(true);
      return;
    }

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1.2, -1.2, 0.1, 12);
    camera.position.set(0.72, 1.37, 4);
    camera.lookAt(0, 0.87, 0);
    scene.add(new THREE.HemisphereLight("#fff3dd", "#64746b", 2.15));
    const key = new THREE.DirectionalLight("#ffe0bd", 2.6);
    key.position.set(-3, 4, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight("#a6dacb", 1.65);
    rim.position.set(3, 2, -4);
    scene.add(rim);

    const plinthGeometry = new THREE.CylinderGeometry(0.62, 0.68, 0.1, 64);
    const plinthMaterial = new THREE.MeshStandardMaterial({ color: "#29382e", roughness: 0.7 });
    const plinth = new THREE.Mesh(plinthGeometry, plinthMaterial);
    plinth.position.y = -0.05;
    scene.add(plinth);

    renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio || 1));
    renderer.setClearColor(0, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.91;
    renderer.domElement.setAttribute("aria-hidden", "true");
    element.appendChild(renderer.domElement);
    const render = () => renderer.render(scene, camera);
    const resize = () => {
      const { clientWidth, clientHeight } = element;
      if (!clientWidth || !clientHeight) return;
      const halfWidth = camera.top * clientWidth / clientHeight;
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.updateProjectionMatrix();
      renderer.setSize(clientWidth, clientHeight, false);
      render();
    };
    const observer = new ResizeObserver(resize);
    preview.current = { scene, render };
    observer.observe(element);
    resize();
    return () => {
      preview.current = null;
      observer.disconnect();
      plinthGeometry.dispose();
      plinthMaterial.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, []);

  useEffect(() => {
    if (!preview.current) return;
    const { scene, render } = preview.current;
    const avatar = new Avatar3D({ look: lookForPlayer("custom", appearance), name: "Preview" });
    avatar.setTargetAngle(-0.12);
    avatar.tick(0.5, 0);
    scene.add(avatar.root);
    render();
    return () => avatar.destroy();
  }, [appearance]);

  return (
    <div ref={container} className="avatar-preview" role="img" aria-label="Avatar preview">
      {unavailable && <span>3D preview unavailable</span>}
    </div>
  );
}
