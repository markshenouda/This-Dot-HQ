import { rackById, SERVER_RACKS } from "@shared/maintenance";
import { BASEMENT_FLOOR } from "@shared/constants";
import { SOLO_GAMES } from "@shared/soloGames";
import { net } from "../game/net";
import { useGame } from "../store";
import "./maintenance.css";

export function ServerPanel({ inspect = false }: { inspect?: boolean }) {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const focused = useGame((state) => state.inspectedRackId);
  const close = useGame((state) => state.setWorldPanel);
  const self = view?.players.find((player) => player.id === selfId);
  if (!view?.maintenance || !self?.maintenance) return null;
  const { racks, patch } = view.maintenance;
  if (inspect) {
    const rack = racks.find((rack) => rack.id === focused), spec = rackById(focused ?? "");
    if (!rack || !spec) return null;
    const checked = self.maintenance.inspectedRackId === rack.id;
    return <div className="server-panel-content">
      <div className={`rack-readout ${rack.status}`}><span className="rack-status-light" /><div><small>RACK {spec.label}</small><strong>{rack.status === "online" ? "Online · link healthy" : checked ? rack.fault : "Inspecting connection…"}</strong></div></div>
      <p>{rack.status === "online" ? rack.repairedBy ? `Repaired by ${rack.repairedBy}. All connections are healthy.` : "This rack is running normally." : "The connection needs repatching. Follow the marker to the patch panel in the maintenance area."}</p>
      <button type="button" className="primary-button maintenance-wide" disabled={rack.status === "fault" && !checked} onClick={() => close(null)}>{rack.status === "fault" ? "Go to patch panel" : "Back to server room"}</button>
    </div>;
  }
  const faulty = racks.filter((rack) => rack.status === "fault");
  const owner = view.players.find((player) => player.id === patch.ownerId)?.name;
  return <div className="server-panel-content">
    <div className="server-overview" role="status"><strong>{racks.length - faulty.length} / {racks.length} online</strong><span>{faulty.length ? `${faulty.length} rack${faulty.length === 1 ? "" : "s"} need inspection` : "All racks are healthy"}</span></div>
    <p>Choose a rack with a red light. Inspect it in the server hall, then reconnect its cables at the patch panel.</p>
    <div className="server-rack-grid" aria-label="Server racks">{SERVER_RACKS.map((spec) => {
      const rack = racks.find((rack) => rack.id === spec.id)!;
      return <button type="button" className={`server-rack-card ${rack.status}`} key={rack.id} disabled={rack.status === "online"}
        aria-label={`Rack ${spec.label} · ${rack.status === "fault" ? "needs inspection" : "online"}`} onClick={() => { net.maintenance({ action: "select-rack", rackId: rack.id }); close(null); }}>
        <span className="rack-status-light" /><strong>{spec.label}</strong><small>{rack.status === "fault" ? "Locate rack →" : "Online"}</small>
      </button>;
    })}</div>
    {owner && <p className="maintenance-note">{owner} is repairing {rackById(patch.rackId)?.label} at the patch panel.</p>}
    {faulty.length === 0 && <button type="button" className="secondary-button maintenance-wide" onClick={() => net.maintenance({ action: "new-repair-round" })}>Start another repair round</button>}
    {racks.some((rack) => rack.repairedBy) && <ul className="repair-history" aria-label="Recent repairs">{racks.filter((rack) => rack.repairedBy).sort((a, b) => b.repairedAt - a.repairedAt).slice(0, 3).map((rack) => <li key={rack.id}>Rack {rackById(rack.id)?.label} restored by <strong>{rack.repairedBy}</strong></li>)}</ul>}
  </div>;
}

export function MaintenanceObjective() {
  const view = useGame((state) => state.view);
  const selfId = useGame((state) => state.selfId);
  const self = view?.players.find((player) => player.id === selfId);
  const rack = rackById(self?.maintenance?.targetRackId ?? "");
  if (!self || !rack || view?.maintenance.racks.find((entry) => entry.id === rack.id)?.status !== "fault") return null;
  const inspected = self.maintenance.inspectedRackId === rack.id;
  const target = inspected ? SOLO_GAMES["patch-panel"] : { x: rack.x, z: rack.approachZ };
  const distance = Math.round(Math.hypot(self.x - target.x, self.y - target.z));
  return <section className="maintenance-objective" aria-label="Server repair task"><span aria-hidden="true">◇</span><div><strong>{inspected ? `Repair rack ${rack.label}` : `Inspect rack ${rack.label}`}</strong><small>{self.floor !== BASEMENT_FLOOR ? "B1 Server Room · take the elevator" : `${distance}m · ${inspected ? "Follow the marker to the patch panel" : `Server hall · row ${rack.label[0]}`}`}</small></div><button type="button" aria-label="Cancel server repair task" onClick={() => net.maintenance({ action: "cancel-job" })}>×</button></section>;
}
