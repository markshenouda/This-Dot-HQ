import { useEffect, useState } from "react";
import {
  PERSONAL_MOUNT,
  PERSONAL_MOUNT_SOURCES,
  PERSONAL_MOUNTS,
  isPersonalMountVisible,
  personalMountLabel,
  type PersonalMountState,
} from "@shared/personalMounts";
import { useGame } from "../store";
import { net } from "../game/net";

/** The owner's personal-mount cards: name, call button and cooldown per animal. */
export function MountHud() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const self = view?.players.find((player) => player.id === selfId);
  const mounts = self?.profileId
    ? (view?.personalMounts ?? []).filter((mount) => mount.ownerId === self.profileId)
    : [];
  const [now, setNow] = useState(() => net.serverNow());

  useEffect(() => {
    if (!mounts.length) return;
    const timer = window.setInterval(() => setNow(net.serverNow()), 500);
    return () => window.clearInterval(timer);
  }, [mounts.length]);

  if (!self || !mounts.length) return null;
  return (
    <div className="mount-companions" aria-label="Your personal mounts">
      {mounts.map((mount) => (
        <MountCard key={mount.kind} mount={mount} selfId={selfId} now={now} />
      ))}
    </div>
  );
}

function MountCard({ mount, selfId, now }: { mount: PersonalMountState; selfId: string | null; now: number }) {
  const riding = mount.riderId === selfId;
  const visible = isPersonalMountVisible(mount, now);
  const activeSeconds = Math.max(0, Math.ceil((mount.activeUntil - now) / 1000));
  const activeClock = `${Math.floor(activeSeconds / 60)}:${String(activeSeconds % 60).padStart(2, "0")}`;
  const remaining = Math.max(0, mount.lastCallAt + PERSONAL_MOUNT.callCooldownMs - now);
  const label = personalMountLabel(mount.ownerName, mount.kind);
  const copy = PERSONAL_MOUNTS[mount.kind];
  return (
    <div className="mount-companion" aria-label={`Your ${mount.kind}`}>
      <span className="mount-companion-name" title={`${label} · won in ${PERSONAL_MOUNT_SOURCES[mount.source]}`}>
        <span aria-hidden="true">{copy.icon}</span> {label}
      </span>
      {riding ? (
        <span className="mount-companion-riding">Riding</span>
      ) : (
        <>
          {visible ? (
            <span className="mount-companion-time" title="Ride or recall before this timer ends">
              {activeClock}
            </span>
          ) : (
            <span className="mount-companion-away">Away</span>
          )}
          <button
            type="button"
            className="mount-call"
            disabled={remaining > 0 || !net.connected}
            onClick={() => net.callMount(mount.kind)}
            aria-label={remaining > 0
              ? `${visible ? "Call" : "Recall"} ${mount.kind} in ${Math.ceil(remaining / 1000)} seconds`
              : visible ? `Call your ${mount.kind}` : `Recall your ${mount.kind}`}
          >
            {remaining > 0 ? `${Math.ceil(remaining / 1000)}s` : visible ? "Call" : "Recall"}
          </button>
        </>
      )}
    </div>
  );
}
