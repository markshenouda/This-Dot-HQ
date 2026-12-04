import { PRESETS, floorLabel } from "@shared/constants";
import { useGame } from "../store";
import { CloseIcon } from "./icons";
import { PresetPortrait } from "./Portrait";

function roleName(preset: string): string {
  return PRESETS.find((item) => item.id === preset)?.name ?? "Coworker";
}

export function RosterPanel() {
  const open = useGame((state) => state.rosterOpen);
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const close = useGame((state) => state.toggleRoster);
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
            <span className="eyebrow">THIS DOT HQ</span>
            <h2>
              In the office
              <span className="drawer-count">
                {online} online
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
            return (
              <div
                key={player.id}
                className={`roster-row${isSelf ? " is-self" : ""}${
                  player.connected ? "" : " is-away"
                }`}
              >
                <PresetPortrait preset={player.preset} appearance={player.appearance} name={player.name} className="roster-avatar" />
                <div className="roster-info">
                  <div className="roster-name-row">
                    <strong>{player.name}</strong>
                    {isSelf && <span className="you-tag">YOU</span>}
                    {!player.connected && <span className="away-tag">AWAY</span>}
                  </div>
                  <span className="roster-role">{player.appearance ? floorLabel(player.floor) : `${roleName(player.preset)} · ${floorLabel(player.floor)}`}</span>
                </div>
              </div>
            );
          })}
        </div>

        <footer className="drawer-foot"><p>Everyone at this event shares the same office.</p></footer>
      </aside>
    </>
  );
}
