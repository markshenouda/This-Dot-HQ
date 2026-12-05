import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { CSS2DRenderer } from "three/addons/renderers/CSS2DRenderer.js";
import type { EmoteId } from "@shared/constants";
import type { AvatarAppearance } from "@shared/avatar";
import { Avatar3D } from "../game/three/Avatar3D";
import { lookForPlayer } from "../game/three/avatarConfigs";

export function AvatarPreview({ appearance, preset = "custom", captureRef }: { appearance: AvatarAppearance | null; preset?: string; captureRef?: { current: (() => string | null) | null } }) {
  const container = useRef<HTMLDivElement>(null);
  const preview = useRef<{ scene: THREE.Scene; avatar: Avatar3D | null; angle: number; render: () => void } | null>(null);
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
    const camera = new THREE.OrthographicCamera(-1, 1, 1.4, -1.4, 0.1, 12);
    camera.position.set(0.72, 1.6, 4);
    camera.lookAt(0, 1.04, 0);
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
    const labels = new CSS2DRenderer();
    labels.domElement.className = "avatar-preview-labels";
    element.appendChild(labels.domElement);
    const render = () => {
      renderer.render(scene, camera);
      labels.render(scene, camera);
    };
    if (captureRef) captureRef.current = () => { try { render(); return renderer.domElement.toDataURL("image/png"); } catch { return null; } };
    const resize = () => {
      const { clientWidth, clientHeight } = element;
      if (!clientWidth || !clientHeight) return;
      const halfWidth = camera.top * clientWidth / clientHeight;
      camera.left = -halfWidth;
      camera.right = halfWidth;
      camera.updateProjectionMatrix();
      renderer.setSize(clientWidth, clientHeight, false);
      labels.setSize(clientWidth, clientHeight);
      render();
    };
    const observer = new ResizeObserver(resize);
    preview.current = { scene, avatar: null, angle: -0.12, render };
    observer.observe(element);
    resize();
    let frame = 0;
    let lastTime = performance.now();
    const animate = (time: number) => {
      frame = requestAnimationFrame(animate);
      const dt = Math.min((time - lastTime) / 1000, 0.05);
      lastTime = time;
      if (document.hidden || !element.getClientRects().length) return;
      preview.current?.avatar?.tick(dt, time);
      render();
    };
    frame = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(frame);
      preview.current = null;
      if (captureRef) captureRef.current = null;
      observer.disconnect();
      plinthGeometry.dispose();
      plinthMaterial.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      labels.domElement.remove();
    };
  }, [captureRef]);

  useEffect(() => {
    if (!preview.current) return;
    const controller = preview.current;
    const { scene, render } = controller;
    const avatar = new Avatar3D({ look: lookForPlayer(preset, appearance), name: "Preview" });
    avatar.setTargetAngle(controller.angle);
    avatar.tick(0.5, 0);
    scene.add(avatar.root);
    controller.avatar = avatar;
    render();
    return () => {
      controller.avatar = null;
      avatar.destroy();
    };
  }, [appearance, preset]);

  const react = (emote: EmoteId) => preview.current?.avatar?.showEmote(emote);

  return (<>
    <div ref={container} className="avatar-preview" role="img" aria-label="Avatar preview">
      {unavailable && <span>3D preview unavailable</span>}
    </div>
    <div className="avatar-preview-actions" role="group" aria-label="Try your avatar">
      <button className="secondary-button" type="button" disabled={unavailable} onClick={() => {
        const controller = preview.current;
        if (!controller) return;
        controller.angle += Math.PI / 2;
        controller.avatar?.setTargetAngle(controller.angle);
      }}>Rotate</button>
      <button className="secondary-button" type="button" disabled={unavailable} onClick={() => react("wave")} aria-label="Preview wave">👋 Wave</button>
      <button className="secondary-button" type="button" disabled={unavailable} onClick={() => react("dance")} aria-label="Preview dance">🕺 Dance</button>
    </div>
  </>);
}
