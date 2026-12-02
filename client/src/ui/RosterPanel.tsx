import { MAX_ENERGY, MAX_PLAYERS, PRESETS, money } from "@shared/constants";
import { useGame } from "../store";
import { ClipboardIcon, CloseIcon, LinkIcon } from "./icons";
import { PresetPortrait } from "./Portrait";

function roleName(preset: string): string {
  return PRESETS.find((item) => item.id === preset)?.name ?? "Coworker";
}

export function RosterPanel() {
  const open = useGame((state) => state.rosterOpen);
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const close = useGame((state) => state.toggleRoster);
  const openInvite = useGame((state) => state.toggleInvite);
  if (!open || !view) return null;

  const players = [...view.players].sort((a, b) => {
    if (a.id === selfId) return -1;
    if (b.id === selfId) return 1;
    if (a.connected !== b.connected) return a.connected ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const online = players.filter((player) => player.connected).length;

  return (
    <>
      <div
        className="drawer-scrim"
        role="presentation"
        onClick={() => close(false)}
      />
      <aside className="roster-panel" aria-label="People in the office">
        <header className="drawer-head">
          <div>
            <span className="eyebrow">EMPLOYEE DIRECTORY</span>
            <h2>
              In the office
              <span className="drawer-count">
                {online}/{MAX_PLAYERS}
              </span>
            </h2>
          </div>
          <button
            type="button"
            className="icon-button ghost"
            aria-label="Close directory"
            onClick={() => close(false)}
          >
            <CloseIcon size={18} />
          </button>
        </header>

        <div className="roster-list">
          {players.map((player) => {
            const isSelf = player.id === selfId;
            const energyPct = Math.max(0, Math.min(100, (player.energy / MAX_ENERGY) * 100));
            return (
              <div
                key={player.id}
                className={`roster-row${isSelf ? " is-self" : ""}${
                  player.connected ? "" : " is-away"
                }`}
              >
                <PresetPortrait preset={player.preset} className="roster-avatar" />
                <div className="roster-info">
                  <div className="roster-name-row">
                    <strong>{player.name}</strong>
                    {isSelf && <span className="you-tag">YOU</span>}
                    {!player.connected && <span className="away-tag">AWAY</span>}
                  </div>
                  <span className="roster-role">{roleName(player.preset)} · Floor {player.floor}</span>
                  <div className="roster-meta">
                    <span className="mini-energy">
                      <span style={{ width: `${energyPct}%` }} />
                    </span>
                    <span className="roster-earned">{money(player.earned)}</span>
                    <span className="roster-jobs">
                      <ClipboardIcon size={12} />
                      {player.tasksDone}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <footer className="drawer-foot">
          <p>Need backup? A coworker makes every copier jam more survivable.</p>
          <button
            type="button"
            className="secondary-button full"
            onClick={() => {
              close(false);
              openInvite(true);
            }}
          >
            <LinkIcon size={16} />
            Invite a coworker
          </button>
        </footer>
      </aside>
    </>
  );
}
