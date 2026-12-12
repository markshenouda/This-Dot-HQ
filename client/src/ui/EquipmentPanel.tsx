import { CONTROLS, type DeviceLabel, type Control, type Cabinet } from "@shared/blackout";
import { net } from "../game/net";
import { useState, type CSSProperties } from "react";
import { EQUIPMENT, readEquipment, SIGNAL, type Reading } from "@shared/serverRoom";
import { OPERATIONS } from "@shared/serverLayout";
import { useGame } from "../store";
import "./equipment.css";

function signal(r: Reading) {
  return { "--signal": SIGNAL[r.state] } as CSSProperties;
}

export function CabinetDisplay({ id, close }: { id: string; close: () => void }) {
  const { serverRoom: room, building, operator, blackout } = useGame(s => s.view)!;
  const cabinet = operator?.cabinet;
  const device = EQUIPMENT.find(d => d.id === id)!;
  const current = room && readEquipment(room, building, cabinet).find(r => r.device.id === id);
  const tag = device.label as DeviceLabel;
  const controls = CONTROLS[tag] as readonly Control[] | undefined;
  const [acted, setActed] = useState(false);
  return <section className="bo-hardware" aria-label="Cabinet controls" style={current ? signal(current) : undefined}>
    <header>
      <h2 id="world-panel-title">{device.label} · {device.name}</h2>
      <strong>{current?.status ?? "Standby"}</strong>
      <button type="button" onClick={close} aria-label="Close panel">Exit</button>
    </header>
    {!current ? <p>{blackout.phase === "briefing" ? "Awaiting operator release" : "Reading bus…"}</p> : <>
      <div className="cabinet-data" role="region" aria-label="Device readings">
        <div className="cabinet-reading">
          {current.meter}
          <span className="equipment-meter" aria-hidden="true"><span style={{ width: current.fraction * 100 + "%" }}/></span>
          <b>{current.value}</b>
        </div>
        {current.details.map(([key, value]) => <div key={key}>{key} <b>{value}</b></div>)}
      </div>
      {tag === "B05" && cabinet?.door && <p className="commit-strip">R3 / {operator?.strip}</p>}
      {controls && !cabinet && <p>Sign in at an Operations desk to enable controls.</p>}
      {acted && operator?.reply && <p role="status">{operator.reply}</p>}
      {controls && cabinet && <footer>
        {controls.map(control => <button type="button" key={control} disabled={operator?.time != null}
          onClick={() => { setActed(true); net.b1({ action: "hardware", device: tag, control }); }}>
          {controlTitle(control,cabinet)}
        </button>)}
      </footer>}
    </>}
  </section>;
}

const shortName: Record<string, string> = {
  A01: "CPU", A03: "CH A", A04: "CH B", A05: "Disk", A07: "Tape", B02: "Files",
  B03: "Office", B04: "Route", B06: "Spool", C01: "Fan 1", C02: "Fan 2", P04: "Power", UPS: "Batt",
};

export function EquipmentPanel({ focus }: { focus: string }) {
  const { serverRoom: room, building, operator } = useGame(s => s.view)!;
  const [id, select] = useState<string | null>(null);
  if (!room) return <p className="machine-wait">Connecting to the equipment bus…</p>;
  const readings = readEquipment(room, building, operator?.cabinet);
  const current = readings.find(r => id ? r.device.id === id : r.device.label === focus) ?? readings[0];
  const grid = (zone: Reading["device"]["zone"], title: string) => {
    const devices = readings.filter(r => r.device.zone === zone).sort((a, b) => a.device.x - b.device.x);
    return <div className={"equipment-row equipment-" + zone}>
      <h4>{title}</h4>
      <div role="group" aria-label={title}>
        {devices.map(r => <button key={r.device.id} type="button" style={signal(r)}
          aria-label={r.device.label + " " + r.device.name + " · " + r.status}
          title={r.device.name + " · " + r.status} aria-pressed={r === current} onClick={() => select(r.device.id)}>
          <i />{r.device.label}
          <small>{shortName[r.device.label] ?? r.device.name}</small>
        </button>)}
      </div>
    </div>;
  };
  return <section className="equipment" aria-label="B1 equipment">
    <div className="equipment-top"><b>B1 / DEVICE ADDRESSES</b><span>READ ONLY · INSPECT AT RACK</span></div>
    <div className="equipment-plan">
      <div className="equipment-rear">
        {grid("power", "Power")}
        {grid("core", "DOT-9 · " + room.machine.cpuPercent + "% CPU")}
        {grid("cooling", "Cooling")}
      </div>
      <div className="equipment-middle">
        {grid("storage", "Tape & storage")}
        {grid("system", "Journal & network")}
      </div>
      <div className="equipment-south">
        {OPERATIONS.map(d => <span key={d.id}>{d.address}</span>)}
      </div>
    </div>
    <section className="equipment-detail" aria-label="Device readings" style={signal(current)}>
      <div className="equipment-title"><h3>{current.device.label} · {current.device.name}</h3>
        <strong><i />{current.status}</strong></div>
      <div className="equipment-value">{current.meter}<b>{current.value}</b></div>
      <div className="equipment-meter" aria-hidden="true"><div style={{ width: current.fraction * 100 + "%" }} /></div>
      <dl>{current.details.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    </section>
    <footer><span><i />Normal</span><span><i />Check</span><span><i />Fault</span></footer>
  </section>;
}

function controlTitle(key: Control,c: Cabinet) {
  return {
    feed:c.isolated ? "Connect feed" : "Isolate feed", reset:"Reset controller",
    power:c.powerOff ? "Restore circuit 4" : "Cut circuit 4",
    door:c.door ? "Close door" : "Open door",
    drive:c.drive === "empty" ? "Insert cartridge" : "Remove cartridge",
    spare:c.spare ? "Return R3 spare" : "Take R3 spare",
    tape:"Mount / eject tape", channelA:"Toggle channel A",channelB:"Toggle channel B",fan:"Switch cooling bank",links:"Switch uplink",
  }[key];
}
