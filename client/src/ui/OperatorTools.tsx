import { useState } from "react";
import { MANUAL, RELEASES, type Cluster } from "@shared/blackout";
import type { Destination } from "@shared/tanner";
import { useGame } from "../store";
import { net } from "../game/net";

const send = (command: string) => net.b1({ action: "execute", command });

export function Tools({ tab, c, hints, race }: { tab: Destination; c: Cluster; hints: string[]; race: boolean }) {
  const { dotOS: os, serverRoom: room } = useGame(s => s.view)!;
  const [query, setQuery] = useState("");
  const matches = (v: string) => v.toLowerCase().includes(query.toLowerCase());
  const filter = (placeholder: string) => (
    <input
      type="search"
      aria-label={placeholder}
      placeholder={placeholder}
      value={query}
      onChange={(e) => setQuery(e.target.value)}
    />
  );
  const cmd = (line: string, title: string) => (
    <button type="button" key={line} aria-label={title} onClick={() => send(line)}>
      {title}
    </button>
  );
  if (!os || !room) return <p className="machine-wait">Reading system counters…</p>;
  const m = room.machine;
  return (
    <section className="bo-tools" aria-label={tab}>
      {tab === "Jobs" && (
        <>
          <h3>
            B06 / Delivery queue <small>Booking workers</small>
          </h3>
          <div className="bo-metrics">
            <span>
              Intake<b>{c.paused ? "Paused" : "Open"}</b>
            </span>
            <span>
              Waiting<b>{c.queue}</b>
            </span>
            <span>
              Controller B06<b>{c.cabinet.isolated ? "Isolated" : c.cabinet.trip ? "Tripped" : "Online"}</b>
            </span>
          </div>
          <p>
            Worker pool · {c.replicas} replicas · up to {c.replicas * 5} deliveries per second
          </p>
          <div>
            {[1, 2, 3, 4].map((n) => (
              <button key={n} aria-pressed={c.replicas === n} onClick={() => send("scale " + n)}>
                {n}×
              </button>
            ))}
          </div>

          {c.paused ? cmd("queue resume", "Resume intake") : cmd("queue pause", "Pause intake")}
          {cmd("queue replay", "Replay by request ID")}
          <h4>Batch spool · {room.running}/{room.slots} active · {room.held} held</h4>
          {cmd("submit verify", "Submit verify")}
          {cmd("submit report", "Submit report")}
          {!os.jobs.length && !os.spool.length && <p>No batch jobs in spool.</p>}
          {[...os.jobs.slice().reverse(), ...os.spool].map(j => (
            <div className="bo-row" key={j.id}>
              <b>JOB{String(j.id).padStart(4,"0")}</b>
              <span>{j.program} · {j.status} {j.percent}%</span>
              <div>{j.status === "done" || j.status === "cancelled"
                ? cmd("output " + j.id, "Output")
                : j.status === "held" ? cmd("release " + j.id, "Release") : cmd("hold " + j.id, "Hold")}
              </div>
            </div>
          ))}
        </>
      )}
      {tab === "Logs" && (
        <>
          <h3>
            Application events <small>UTC · newest first</small>
          </h3>
          {filter("Filter by request ID, release or host")}
          <div className="bo-log">
            {[...c.logs]
              .reverse()
              .filter(matches)
              .map((l, i) => (
                <div key={i}>{l}</div>
              ))}
          </div>
        </>
      )}
      {tab === "Deployments" && (
        <>
          <h3>
            Release history <small>booking-api</small>
          </h3>
          {[...RELEASES].reverse().map((r) => (
            <div key={r.tag} className="bo-row">
              <b>{r.tag}</b>
              <span>
                {r.api}
                <small>
                  {r.schema} · {r.notes}
                </small>
              </span>
              {c.release === r.tag ? <strong>Active</strong> : cmd("deploy " + r.tag, "Deploy " + r.tag)}
            </div>
          ))}
        </>
      )}
      {tab === "Storage" && (
        <>
          <h3>A05 / Volume status <small>{(m.diskUsedMiB / 1024).toFixed(1)} GiB used</small></h3>
          <p>B05 JOURNAL · {c.cabinet.powerOff ? "POWER OFF" : c.cabinet.drive.toUpperCase()} · A07 TAPE {m.tapeMounted ? "MOUNTED" : "EJECTED"}</p>
          {cmd("volumes", "List volumes")}
          {cmd("journal restore", "Restore missing rows from A05")}
          <h3>
            Bookings <small>R3 · {c.accepted} accepted</small>
          </h3>
          {filter("Filter ledger")}
          {c.receipts
            .filter((r) => matches(Object.values(r).join(" ")))
            .map((r) => (
              <div key={r.id} className="bo-row">
                <b>{r.id}</b>
                <span>
                  {r.request}
                  <small>
                    {r.client} · {r.units} seats
                  </small>
                </span>
                {cmd("reconcile " + r.id, "Keep " + r.id)}
              </div>
            ))}
          {c.bookings?.map((r) => (
            <div className="bo-row" key={r.id}>
              <b>{r.id}</b>
              <span>
                {r.request}
                <small>Verified · {r.client}</small>
              </span>
            </div>
          ))}
          <p>Keep the committed receipt for each request. Check the B05 commit strip before reconciling.</p>
        </>
      )}
      {tab === "Network" && (
        <>
          <h3>A06 / Network paths <small>{room.links} uplinks · {m.sessions} sessions</small></h3>
          <div className="bo-metrics">
            <span>A03 / CH A<b>{room.channelA ? "LINKED" : "DOWN"}</b></span>
            <span>A04 / CH B<b>{room.channelB ? "LINKED" : "DOWN"}</b></span>
            <span>Traffic<b>{m.networkMbps} Mbps</b></span>
          </div>
          {cmd("network", "List links")}
          <h3>
            Client probes <small>HQ booking service</small>
          </h3>
          <p>
            Send the same request from both deployed clients. Each expects a unique acknowledgement in the
            response.
          </p>
          {["web", "mobile"].map((k) => (
            <div className="bo-row" key={k}>
              <b>POST</b>
              <span>
                /{k === "web" ? "v2" : "v1"}/bookings<small>Expected · HTTP 201 with ack_id</small>
              </span>
              {cmd("probe " + k, "Probe " + k)}
            </div>
          ))}
        </>
      )}
      {tab === "Manual" && (
        <>
          <h3>
            Operator handbook <small>DOT-9 / R3</small>
          </h3>
          <p>Drag a border or corner to resize. Drag a title bar to the left or right edge to snap the window. Drag the shared border to adjust the split. Tile keeps TannerCyber beside a tool.</p>
          <p>Start lists the function keys. F3 returns to the room. Use F2 for Terminal, then type =5 for Jobs or =9 for the rack map.</p>
          {filter("Search the manual")}
          {MANUAL.filter((row) => matches(row.join(" "))).map(([title, body]) => (
            <article key={title}>
              <h4>{title}</h4>
              <p>{body}</p>
            </article>
          ))}
          {race && (
            <>
              <h4>Private clues · no time penalty</h4>
              {hints.map((h) => (
                <p key={h}>{h}</p>
              ))}
              {hints.length < 5 && cmd("hint", "Reveal next hint")}
            </>
          )}
        </>
      )}
    </section>
  );
}
