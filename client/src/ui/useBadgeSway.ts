import { useLayoutEffect, useRef, type PointerEvent } from "react";

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const stretch = (value: number, limit: number) => {
  const softLimit = limit * 0.6;
  return Math.min(limit, value <= softLimit ? value : softLimit + (value - softLimit) * 0.5);
};
const unstretch = (value: number, limit: number) => {
  const softLimit = limit * 0.6;
  return value <= softLimit ? value : softLimit + (value - softLimit) / 0.5;
};
// Returning from avatar setup should not replay the page's entrance.
let entranceShown = false;

export function useBadgeSway(paused: boolean) {
  const surfaceRef = useRef<HTMLElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLFormElement>(null);
  const impulse = useRef<(strength: number) => void>(() => {});
  const motion = useRef({ enter: () => {}, begin: () => {}, move: (_dx: number, _dy: number) => {}, end: () => {}, reveal: () => {} });
  const drag = useRef<{ id: number; x: number; y: number; lastX: number } | null>(null);
  const interactive = useRef(!paused);
  const settle = useRef<() => void>(() => {});

  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    const rig = rigRef.current;
    const card = cardRef.current;
    if (!surface || !rig || !card) return;
    const lanyard = rig.querySelector<HTMLElement>(".system-lanyard");
    const straps = Array.from(rig.querySelectorAll<HTMLElement>(".system-strap"));
    if (!lanyard || straps.length !== 2) return;

    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let angle = 0;
    let velocity = 0;
    let offsetX = 0;
    let velocityX = 0;
    let offsetY = 0;
    let velocityY = 0;
    let upperTravel = 0;
    let lowerTravel = 0;
    let entranceTravel = 0;
    let entering = false;
    let falling = false;
    let held = false;
    let startX = 0;
    let startY = 0;
    let lastDragTime = 0;
    let limit = 3;
    let clearance = 0;
    let reach = 0;
    let horizontalTravel = 0;
    let strapReach = 0;
    let strapRise = 0;
    let strapSpread = 0;
    let frame = 0;
    let lastTime = 0;

    const paint = () => {
      surface.style.setProperty("--badge-sway", `${angle.toFixed(4)}deg`);
      surface.style.setProperty("--badge-offset-x", `${offsetX.toFixed(3)}px`);
      surface.style.setProperty("--badge-offset-y", `${offsetY.toFixed(3)}px`);

      // Keep both upper ends anchored while the clasp translates and swings.
      const radians = angle * Math.PI / 180;
      const cos = Math.cos(radians);
      const sin = Math.sin(radians);
      straps.forEach((strap, index) => {
        const x = (index === 0 ? -strapSpread : strapSpread) - offsetX;
        const y = strapReach - strapRise - offsetY;
        const localX = x * cos + y * sin;
        const localY = -x * sin + y * cos - strapReach;
        strap.style.setProperty("--strap-length", `${Math.hypot(localX, localY).toFixed(3)}px`);
        strap.style.setProperty("--strap-angle", `${(Math.atan2(localX, -localY) * 180 / Math.PI).toFixed(4)}deg`);
      });
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      angle = velocity = offsetX = velocityX = offsetY = velocityY = 0;
      entering = falling = held = false;
      drag.current = null;
      delete card.dataset.dragging;
      paint();
    };
    settle.current = stop;
    const measure = () => {
      clearance = Math.max(0, (surface.clientWidth - card.offsetWidth) / 2 - 4);
      reach = rig.offsetTop + card.offsetHeight;
      limit = Math.min(3, Math.atan2(clearance, Math.max(1, reach)) * 180 / Math.PI);
      horizontalTravel = Math.min(240, clearance);
      upperTravel = Math.min(140, Math.max(0, rig.offsetTop - 48));
      lowerTravel = Math.min(220, Math.max(0, window.innerHeight - reach - 8));
      entranceTravel = Math.max(0, window.innerHeight - reach - 16);
      const strapLength = Math.max(166, (rig.offsetTop + 24) / Math.cos(Math.PI / 6));
      strapReach = rig.offsetTop + lanyard.offsetTop + straps[0].offsetTop + straps[0].offsetHeight;
      strapRise = strapLength * Math.cos(Math.PI / 6);
      strapSpread = strapLength * Math.sin(Math.PI / 6);
      angle = clamp(angle, limit);
      offsetX = clamp(offsetX, horizontalTravel);
      if (!entering) offsetY = Math.max(-upperTravel, Math.min(lowerTravel, offsetY));
      paint();
    };
    const animate = (time: number) => {
      const dt = Math.max(0, Math.min((time - lastTime) / 1000, 1 / 30));
      lastTime = time;
      velocity += (-70 * angle - 9 * velocity) * dt;
      angle += velocity * dt;
      if (!held) {
        const stiffness = 100;
        const damping = 9;
        velocityX += (-stiffness * offsetX - damping * velocityX) * dt;
        offsetX += velocityX * dt;
        if (Math.abs(offsetX) > horizontalTravel) {
          offsetX = clamp(offsetX, horizontalTravel);
          velocityX *= -0.2;
        }
        // Fall freely to the bottom before the lanyard catches and springs back.
        velocityY += (falling ? 3200 : -stiffness * offsetY - damping * velocityY) * dt;
        offsetY += velocityY * dt;
        const downwardTravel = entering ? entranceTravel : lowerTravel;
        if (offsetY > downwardTravel) {
          offsetY = downwardTravel;
          velocityY *= falling ? -0.3 : entering ? -0.55 : -0.2;
          // The session check can interrupt the entrance before the badge lands.
          if (falling) entranceShown = true;
          falling = false;
        } else if (!entering && offsetY < -upperTravel) {
          offsetY = -upperTravel;
          velocityY *= -0.2;
        }
        if (Math.abs(offsetY) < 0.05 && Math.abs(velocityY) < 0.5) {
          offsetY = velocityY = 0;
          entering = false;
        }
        if (Math.abs(offsetX) < 0.05 && Math.abs(velocityX) < 0.5) offsetX = velocityX = 0;
      }
      const swayLimit = Math.min(limit, Math.atan2(Math.max(0, clearance - Math.abs(offsetX)), Math.max(1, reach + offsetY)) * 180 / Math.PI);
      if (Math.abs(angle) > swayLimit) {
        angle = clamp(angle, swayLimit);
        velocity *= -0.25;
      }
      if (Math.abs(angle) < 0.003 && Math.abs(velocity) < 0.03 && (held || (offsetX === 0 && velocityX === 0 && offsetY === 0 && velocityY === 0))) {
        frame = 0;
        angle = velocity = 0;
        paint();
        return;
      }
      paint();
      frame = requestAnimationFrame(animate);
    };
    const wake = () => {
      if (frame) return;
      lastTime = performance.now();
      frame = requestAnimationFrame(animate);
    };
    const enter = () => {
      if (entranceShown || entering || !interactive.current || document.hidden) return;
      if (preference.matches) {
        entranceShown = true;
        return;
      }
      entering = falling = true;
      offsetY = -(rig.offsetTop + card.offsetHeight + 80);
      angle = -Math.min(0.6, limit);
      paint();
      wake();
    };
    impulse.current = (strength) => {
      if (!interactive.current || preference.matches || document.hidden || !strength) return;
      velocity = clamp(velocity + strength, 22);
      wake();
    };
    motion.current = {
      enter,
      reveal: () => {
        entranceShown = true;
        if (!entering) return;
        entering = falling = false;
        offsetY = velocityY = 0;
        paint();
      },
      begin: () => {
        if (!interactive.current || preference.matches) return;
        held = true;
        startX = Math.sign(offsetX) * unstretch(Math.abs(offsetX), horizontalTravel);
        startY = offsetY < 0 ? -unstretch(-offsetY, upperTravel) : unstretch(offsetY, lowerTravel);
        velocityX = velocityY = 0;
        lastDragTime = performance.now();
        card.dataset.dragging = "true";
      },
      move: (dx, dy) => {
        if (!interactive.current || !held || preference.matches) return;
        const now = performance.now();
        const desiredX = startX + dx;
        const nextX = Math.sign(desiredX) * stretch(Math.abs(desiredX), horizontalTravel);
        const desired = startY + dy;
        const next = desired < 0 ? -stretch(-desired, upperTravel) : stretch(desired, lowerTravel);
        const elapsed = Math.max((now - lastDragTime) / 1000, 0.008);
        velocityX = clamp((nextX - offsetX) / elapsed, 650);
        velocityY = clamp((next - offsetY) / elapsed, 650);
        lastDragTime = now;
        offsetX = nextX;
        offsetY = next;
        paint();
      },
      end: () => {
        held = false;
        // A pause before release should not fling the badge with an old velocity.
        const release = performance.now() - lastDragTime < 80 ? 0.35 : 0;
        velocityX *= release;
        velocityY *= release;
        delete card.dataset.dragging;
        if (interactive.current && !preference.matches) wake();
      },
    };

    const onPreference = () => {
      if (!preference.matches) return;
      entranceShown = true;
      stop();
    };
    const onVisibility = () => {
      if (document.hidden) stop();
      else enter();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    window.addEventListener("resize", measure);
    window.addEventListener("blur", stop);
    window.addEventListener("focus", enter);
    document.addEventListener("visibilitychange", onVisibility);
    preference.addEventListener("change", onPreference);
    measure();
    return () => {
      stop();
      impulse.current = () => {};
      settle.current = () => {};
      motion.current = { enter: () => {}, begin: () => {}, move: () => {}, end: () => {}, reveal: () => {} };
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("blur", stop);
      window.removeEventListener("focus", enter);
      document.removeEventListener("visibilitychange", onVisibility);
      preference.removeEventListener("change", onPreference);
    };
  }, []);

  useLayoutEffect(() => {
    interactive.current = !paused;
    if (paused) settle.current();
    else motion.current.enter();
  }, [paused]);

  const onPointerDown = (event: PointerEvent<HTMLFormElement>) => {
    if (!event.isPrimary || event.button !== 0) return;
    motion.current.reveal();

    // Editing the code and pressing buttons must not nudge the badge.
    if (event.target instanceof Element && event.target.closest("input, button, label, a")) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const offset = clamp((event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2), 1);
    impulse.current((offset < 0 ? -1 : 1) * (5 + Math.abs(offset) * 5));

    event.preventDefault();
    drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX };
    motion.current.begin();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLFormElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    const dx = event.clientX - drag.current.lastX;
    drag.current.lastX = event.clientX;
    motion.current.move(event.clientX - drag.current.x, event.clientY - drag.current.y);
    impulse.current(-clamp(dx, 24) * 0.35);
  };
  const onPointerEnd = (event: PointerEvent<HTMLFormElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    motion.current.end();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  return {
    surfaceRef,
    rigRef,
    cardRef,
    onFocus: () => {
      entranceShown = true;
      settle.current();
    },
    pointerHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
      onPointerCancel: onPointerEnd,
      onLostPointerCapture: onPointerEnd,
    },
  };
}
