import { MAINFRAME, REDACTED, type MainframeView } from "@shared/mainframe";
import "./mainframe.css";

function elapsed(ms: number) {
  const seconds = Math.floor(ms / 1000);
  const time = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60];
  return (seconds >= 86400 ? `${Math.floor(seconds / 86400)}d ` : "") +
    time.map((n) => String(n).padStart(2, "0")).join(":");
}

function Meter({ label, fraction, value }: { label: string; fraction: number; value: string }) {
  const used = Math.round(Math.min(1, Math.max(0, fraction)) * 20);
  return <div className="machine-meter">
    <dt>{label}</dt>
    <dd><span aria-hidden="true">[{"▮".repeat(used)}{"·".repeat(20-used)}]</span>{value}</dd>
  </div>;
}

export function MainframeMonitor({ machine: m }: { machine?: MainframeView | null }) {
  if (!m) return <p className="machine-wait" role="status">Connecting to the mainframe…</p>;
  return <section className="machine" aria-label="Mainframe hardware">
    <header>
      <strong>A01 / System activity</strong>
      <span>UP {elapsed(m.sampledAt - m.startedAt)}</span>
    </header>
    <dl>
      <Meter label={`CPU · ${MAINFRAME.cores} cores`} fraction={m.cpuPercent / 100}
        value={m.throttled ? `${m.cpuPercent}% · limited` : `${m.cpuPercent}%`} />
      <Meter label="Memory" fraction={m.usedMiB / m.memoryMiB}
        value={`${(m.usedMiB / 1024).toFixed(1)} / ${m.memoryMiB / 1024} GiB`} />
      <Meter label="Disk array" fraction={m.diskUsedMiB / MAINFRAME.diskMiB}
        value={`${(m.diskUsedMiB / 1024).toFixed(1)} / ${MAINFRAME.diskMiB / 1024} GiB`} />
      <Meter label="Network" fraction={m.networkMbps / MAINFRAME.networkMbps}
        value={`${m.networkMbps} Mbps`} />
    </dl>
    <dl>
      <div><dt>Cooling</dt><dd>{m.temperatureC} °C · Fans {m.fanPercent}%</dd></div>
      <div><dt>Power</dt><dd>{m.watts} W · {m.power}</dd></div>
      <div><dt>UPS</dt><dd>{m.batteryPercent}% · {Math.floor(m.batterySeconds / 60)} min</dd></div>
      <div><dt>I/O</dt><dd>{m.channels}/2 channels · {m.ioMiBps} MiB/s</dd></div>
      <div><dt>Tape</dt><dd>{m.tapeMounted ? `${(m.tapeUsedMiB / 1024).toFixed(1)} GiB · ${m.tapeMiBps} MiB/s` : "Not mounted"}</dd></div>
    </dl>
    <dl>
      <div><dt>Sessions</dt><dd>{m.sessions} online · {m.desktops} at desks</dd></div>
      <div><dt>Transactions</dt><dd>{m.completed.toLocaleString()} done · {m.pending} queued</dd></div>
    </dl>
    <div className="machine-ports" aria-label="Sessions by link">
      {Object.entries(m.ports).map(([port, count]) =>
        <span key={port} className={port === REDACTED ? "private-link" : undefined}>{port} <b>{count}</b></span>)}
    </div>
  </section>;
}
