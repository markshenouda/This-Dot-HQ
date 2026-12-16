import { clusterClock, CONTROLS, RELEASES, type BlackoutInput, type Cluster, type Receipt } from "../../shared/blackout";
import { type MainframeView } from "../../shared/mainframe";
import type { DotOS } from "./DotOS";
import { queueSystemWork, type MainframeState } from "./Mainframe";

// The independent commit log survives a failed drive. It is readable at B05.
const originals: Receipt[] = [
  { id: "J41", request: "HQ-814", client: "web", units: 3 },
  { id: "J42", request: "HQ-815", client: "mobile", units: 2 },
  { id: "J43", request: "HQ-816", client: "web", units: 5 },
  { id: "J44", request: "HQ-817", client: "mobile", units: 1 },
];
export const commitLog = originals.map((r) => r.request + " / " + r.id + " / " + r.units).join(" · ");

export function createCluster(now: number, fault = false): Cluster {
  return {
    release: fault ? "4.8" : "4.7",
    source: fault ? "edge" : "origin",
    paused: false,
    replicas: fault ? 4 : 2,
    queue: fault ? 384 : 0,
    accepted: 4,
    last: now,
    sequence: 0,
    latency: fault ? 5040 : 36,
    cabinet: {
      door: false,
      isolated: false,
      powerOff: false,
      spare: false,
      drive: fault ? "fault" : "ready",
      trip: fault,
    },
    receipts: fault
      ? [...originals.slice(0, 2), originals[3], { ...originals[1], id: "J45" }, { ...originals[3], id: "J46" }]
      : [...originals],
    samples: [],
    incidentAt: fault ? now : undefined,
    logs: fault
      ? [
          "08:58 · release 4.7 · contract suite passed · R3",
          "09:00 · deploy 4.8 · publisher Northstar Digital · vendor signature mismatch",
          "09:01 · mobile/v1 HQ-815 · 202 · receipt missing · retry delivered as J45",
          "09:01 · mobile/v1 HQ-817 · 202 · receipt missing · retry delivered as J46",
          "09:02 · B05 · uncorrectable read at offset 43 · mirror A05 available",
          "09:03 · B06 · retry limit exceeded · controller tripped",
          "09:04 · edge /health · 200 OK · sample from 08:58",
        ]
      : ["Production · booking API ready · ledger R3"],
  };
}

export const log = (c: Cluster, text: string) => {
  c.logs.push(clusterClock(c) + " · " + text);
  // Keep the original incident evidence even after many probes and repairs.
  if (c.logs.length > 40) c.logs.splice(c.incidentAt === undefined ? 0 : 7, 1);
};
export function compatible(c: Cluster, client: "web" | "mobile") {
  const build = RELEASES.find((r) => r.tag === c.release)!;
  return build.schema === "R3" && build.api.includes(client === "web" ? "web v2" : "mobile v1");
}
function storage(c: Cluster) {
  return !c.cabinet.powerOff && c.cabinet.drive === "ready";
}
export function worker(c: Cluster, os: DotOS) {
  return (
    os.phase === "online" && os.services.spooler !== null && !c.cabinet.isolated && !c.cabinet.trip && storage(c)
  );
}
export function consistent(c: Cluster) {
  return (
    c.receipts.length === originals.length &&
    originals.every((r) => c.receipts.some((t) => t.id === r.id && t.request === r.request && t.units === r.units))
  );
}

export function recoveryChecks(c: Cluster, os: DotOS) {
  return [
    compatible(c, "mobile") && compatible(c, "web"),
    c.source === "origin",
    storage(c),
    worker(c, os),
    consistent(c),
    !c.paused && !c.queue,
  ];
}

export function progress(c: Cluster, os: DotOS) {
  return recoveryChecks(c, os).filter(Boolean).length;
}

// Integrate elapsed time in one pass even when a player reconnects after a long absence.
export function advanceCluster(c: Cluster, os: DotOS, machine: MainframeState, now: number) {
  const steps = Math.floor((now - c.last) / 1000);
  if (steps < 1) return;
  c.last += steps * 1000;
  const retries = !c.paused && os.phase === "online" && !compatible(c, "mobile");
  const capacity = worker(c, os) ? c.replicas * 5 : 0;
  const processed = Math.min(c.queue + (retries ? steps * 24 : 0), capacity * steps);
  c.queue = Math.min(4096, c.queue + (retries ? steps * 24 : 0) - processed);
  if (!c.incident && c.queue >= 320 && !c.cabinet.trip && !c.cabinet.isolated && retries) {
    c.cabinet.trip = true;
    log(c, "B06 · overload · worker latched");
  }
  const load = Math.min(180, (retries ? 24 * c.replicas : 0) + Math.ceil(c.queue / 48) + Math.min(20, processed));
  if (load) queueSystemWork(machine, load * Math.min(steps, 10));
  c.latency = worker(c, os) ? 36 + Math.ceil(c.queue / c.replicas) : 5040;
}

export function sample(c: Cluster, reading: MainframeView) {
  if (c.samples.at(-1)?.at === reading.sampledAt) return;
  c.samples.push({ cpu: reading.cpuPercent, queue: c.queue, at: reading.sampledAt });
  if (c.samples.length > 32) c.samples.shift();
}

export function operate(
  c: Cluster,
  machine: MainframeState,
  input: Extract<BlackoutInput, { action: "hardware" }>,
): string {
  const { device, control } = input;
  if (!Object.hasOwn(CONTROLS, device) || !(CONTROLS[device] as readonly string[]).includes(control))
    return "Unknown control.";
  const h = c.cabinet,
    hw = machine.hardware;
  switch (control) {
    case "feed":
      h.isolated = !h.isolated;
      break;
    case "reset":
      if (!h.isolated || !storage(c)) return "Reset denied. Isolate the B06 feed and restore journal power first.";
      h.trip = false;
      break;
    case "power":
      if (!h.isolated && !h.powerOff)
        return "B06 is still connected. Isolate the feed before cutting journal power.";
      h.powerOff = !h.powerOff;
      break;
    case "door":
      h.door = !h.door;
      break;
    case "drive":
      if (!h.door || !h.powerOff || !h.isolated)
        return "Open B05 and isolate both the feed and circuit 4 before exchanging modules.";
      if (h.drive === "ready") return "The installed journal is healthy.";
      if (h.drive === "fault") h.drive = "empty";
      else if (h.spare) {
        h.drive = "ready";
        h.spare = false;
      } else return "Empty bay. Collect an R3 cartridge at A05.";
      break;
    case "spare":
      if (h.drive === "ready") return "A working module is installed.";
      h.spare = !h.spare;
      break;
    case "tape":
      hw.tapeMounted = !hw.tapeMounted;
      break;
    case "channelA":
    case "channelB":
      hw[control] = !hw[control];
      break;
    case "links":
      hw.networkLinks = hw.networkLinks === 2 ? 1 : 2;
      break;
    case "fan":
      hw.fans = hw.fans === 2 ? 1 : 2;
      break;
  }
  const note = device + " · " + control + " changed";
  log(c, note);
  return note;
}

// Apply a booking and its retry to the same bounded ledger that the database
// inspector and the command line read. Only the eight most recent test bookings are retained.
function deliver(c: Cluster, os: DotOS, request: string) {
  if (!worker(c, os) || c.paused || c.queue || !compatible(c, "mobile")) return;
  const previous = c.bookings?.find((r) => r.request === request);
  if (previous) return previous.id;
  const receipt: Receipt = { id: "R-" + ++c.sequence, request, client: "mobile", units: 1 };
  c.bookings = [...(c.bookings ?? []).slice(-7), receipt];
  c.accepted++;
  return receipt.id;
}

function probe(c: Cluster, os: DotOS, m: MainframeView, client: "web" | "mobile") {
  const request = "P-" + ++c.sequence;
  const api = client === "web" ? "v2" : "v1";
  const status =
    m.power === "offline" || os.phase !== "online" || c.paused || !m.channels
      ? "503 unavailable"
      : c.release === "4.6"
        ? "409 schema mismatch"
        : !compatible(c, client)
          ? "202 · ack_id absent · retry pending"
          : !worker(c, os) || c.queue > 0
            ? "504 · waiting for B06"
            : "201 · ack_id=" + request;
  if (status.startsWith("202")) c.queue = Math.min(4096, c.queue + 1);
  log(c, request + " " + client + " " + status);
  return "POST /" + api + "/bookings · " + client + "\nX-Request-ID " + request + "\nHTTP " + status;
}

const hints = [
  "Compare a mobile v1 request with a web v2 request. Is the green sample from before or after the deploy?",
  "Check the release matrix against BOTH clients and R3. More replicas cannot fix a missing acknowledgement.",
  "Pause new work. Check the B06 latch, P04 branch and B05 bay. A05 has a spare and the last good mirror.",
  "Compare the B05 commit strip with the ledger. Restore missing entries and keep the original ID for each duplicate.",
  "Reset B06 while isolated, reconnect the feed, replay and resume. Sample the origin and validate a fresh write.",
];
export function operateSoftware(
  c: Cluster,
  os: DotOS,
  machine: MainframeState,
  m: MainframeView,
  line: string,
  opened: string[],
) {
  const [verb, arg] = line.trim().split(/\s+/);
  const ok = (text: string, verified = false) => ({ text, verified, error: false });
  const fail = (text: string) => ({ text, verified: false, error: true });
  const change = (text: string) => {
    log(c, text);
    queueSystemWork(machine, 3);
    return ok(text);
  };
  switch (verb) {
    case "hint":
      if (opened.length < hints.length) opened.push(hints[opened.length]);
      return ok(opened.at(-1)!);
    case "cloud":
      return ok(
        c.replicas +
          " replicas · " +
          c.queue +
          " waiting · " +
          (c.paused ? "paused" : "accepting") +
          " · B06 " +
          (worker(c, os) ? "online" : "offline"),
      );
    case "trace":
      return ok(
        c.logs.filter((l) => !arg || l.toLowerCase().includes(arg.toLowerCase())).join("\n") || "No events",
      );
    case "releases":
      return ok(
        RELEASES.map(
          (r) => (c.release === r.tag ? "* " : "  ") + [r.tag, r.api, r.schema, r.notes].join(" · "),
        ).join("\n"),
      );
    case "ledger":
      return ok(
        [...c.receipts, ...(c.bookings ?? [])]
          .map((r) => [r.id, r.request, r.client, r.units].join("  "))
          .filter((l) => !arg || l.includes(arg))
          .join("\n") || "No matches",
      );
    case "probe":
      if (arg !== "web" && arg !== "mobile") return fail("Use probe web or probe mobile.");
      queueSystemWork(machine, 2);
      return ok(probe(c, os, m, arg));
    case "deploy":
      if (!RELEASES.some((r) => r.tag === arg)) return fail("Unknown tag. Run releases.");
      c.release = arg;
      return change("Rollout complete · " + arg + " · run client probes");
    case "scale":
      if (!/^[1-4]$/.test(arg)) return fail("Use scale 1..4.");
      c.replicas = Number(arg);
      return change("Replica count " + arg);
    case "monitor":
      if (arg !== "origin" && arg !== "edge") return fail("Choose monitor origin or monitor edge.");
      c.source = arg;
      return change("Health sample source · " + arg);
    case "queue":
      if (arg === "pause" || arg === "resume") {
        c.paused = arg === "pause";
        return change(c.paused ? "Intake paused" : "Intake open");
      }
      if (arg !== "replay") return fail("Use queue pause, replay or resume.");
      if (!worker(c, os) || !consistent(c) || !compatible(c, "mobile"))
        return fail("Replay requires healthy B06, a consistent ledger and mobile acknowledgements.");
      c.queue = 0;
      return change("Replayed unique requests. Repeated deliveries acknowledged once.");
    case "journal":
      if (arg !== "restore" || !storage(c) || !m.channels)
        return fail("journal restore requires powered B05 and a connected channel.");
      for (const entry of originals) if (!c.receipts.some((r) => r.id === entry.id)) c.receipts.push(entry);
      return change("A05 mirror applied. Compare repeated request IDs with B05.");
    case "reconcile": {
      const entry = c.receipts.find((r) => r.id === arg);
      if (!entry || !storage(c) || !m.channels) return fail("Select a live row on a working journal.");
      if (!originals.some((r) => r.id === arg))
        return fail("Checksum rejected. Read the committed IDs inside B05.");
      c.receipts = c.receipts.filter((r) => r.request !== entry.request || r.id === arg);
      return change("Retained " + entry.request + " · " + arg);
    }
    case "verify-live": {
      if (c.incident && c.incident.containedAt === undefined)
        return fail("Source still active. Check /var/log/audit.log and contain the unapproved source.");
      const checks = ["web", "mobile"].map((k) => probe(c, os, m, k as "web" | "mobile"));
      const errors = [
        checks.some((t) => !t.includes("HTTP 201")) && "Client contract or dispatch failure",
        !consistent(c) && "R3 ledger disagrees with the commit strip",
        c.source !== "origin" && "Monitoring is serving an edge sample",
        (!m.channels || !m.tapeMounted || m.power === "offline" || !os.services.archive || !os.services.catalog) &&
          "Storage path or archive unavailable",
        (c.cabinet.door || !worker(c, os)) && "Cabinet interlock or worker offline",
        (c.queue || c.paused) && "Queue not flowing",
      ].filter(Boolean);
      if (errors.length) return fail(errors.join("\n"));
      const id = "LIVE-" + ++c.sequence;
      const before = c.accepted;
      const initial = deliver(c, os, id);
      const retried = deliver(c, os, id);
      const readBack = compatible(c, "web") && c.bookings?.filter((r) => r.request === id);
      if (
        !initial ||
        initial !== retried ||
        !readBack ||
        readBack.length !== 1 ||
        readBack[0].id !== initial ||
        c.accepted !== before + 1
      )
        return fail("Write verification failed");
      queueSystemWork(machine, 8);
      log(c, id + " · accepted once · read back on web · verification passed");
      return ok(id + " · verified · web and mobile in sync", true);
    }
    default:
      return null;
  }
}
