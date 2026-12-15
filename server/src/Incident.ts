import type { Cluster } from "../../shared/blackout";
import { cases, roles, type Incident, type IncidentReport, type Scenario } from "../../shared/defense";
import { compatible, consistent, createCluster, log } from "./Operations";
import type { DotOS } from "./DotOS";
export function seedFor(id: string) {
  let seed = 7;
  for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  return seed;
}
export function createIncident(now: number, scenario: Scenario, seed: number) {
  const c = createCluster(now);
  const fault = createCluster(now, true);
  const def = cases[scenario];
  const subjects = [0, 1, 2].map((i) => def.subject + "-" + (100 + ((seed + i * 37) % 899)));
  const suspect = subjects[(seed >>> 8) % 3];
  const audit = subjects.map((s, i) =>
    s === suspect
      ? "09:00:0" + i + " WARN " + s + " " + def.risk + " / no approval"
      : "09:00:0" + i + " INFO " + s + " approved / change " + (731 + i),
  );
  const d: Incident = {
    scenario,
    subjects,
    suspect,
    audit,
    stage: 1,
    mistakes: 0,
    surgeAt: (scenario === "total" ? 40 : 75) + (seed % 20),
    offlineSeconds: 0,
    actions: [],
    team: [],
    lastSample: 0,
  };
  c.incident = d;
  c.incidentAt = now;
  c.logs = ["08:58:00 INFO booking-api 4.7 ready / R3", ...audit];
  c.source = "edge";
  c.queue = 45 + (seed % 60);
  if (["release", "total", "insider"].includes(scenario)) {
    c.release = "4.8";
    c.logs.push("09:01:13 WARN build 4.8 / mobile v1 ack_id missing");
  }
  if (["ghost", "total", "locked"].includes(scenario)) {
    c.receipts = fault.receipts;
    c.logs.push("09:02:21 ERROR journal mismatch / HQ-815 repeated / HQ-816 missing");
  }
  if (scenario === "ghost") {
    c.paused = true;
    c.logs.push("09:02:53 WARN session guard suspended new bookings");
  }
  if (scenario === "total") c.cabinet = fault.cabinet;
  if (scenario === "locked") c.cabinet = { ...fault.cabinet, trip: false };
  if (scenario === "silent") c.cabinet.trip = true;
  if (scenario === "insider") c.replicas = 1;
  if (c.cabinet.trip) c.logs.push("09:03:05 ERROR B06 controller tripped");
  if (c.cabinet.drive === "fault") c.logs.push("09:03:42 ERROR B05 journal read failure");
  c.logs.push("09:04:00 WARN edge /health 200 / sample 08:58");
  record(c, "HQ", def.symptom);
  return c;
}

const seconds = (c: Cluster) => Math.floor((c.last - c.incidentAt!) / 1000);
export function record(c: Cluster, by: string, text: string) {
  const d = c.incident;
  if (!d) return;
  d.actions.push({ at: seconds(c), by, text });
  if (d.actions.length > 80) d.actions.splice(1, 1);
}

// Run once per simulated second, including catch-up after every operator leaves B1.
export function tickIncident(s: { cluster: Cluster; os: DotOS }) {
  const { cluster: c, os } = s;
  const d = c.incident!,
    t = seconds(c);
  if (
    !consistent(c) ||
    c.paused ||
    c.cabinet.trip ||
    c.cabinet.drive !== "ready" ||
    c.cabinet.isolated ||
    c.cabinet.powerOff ||
    !os.services.spooler ||
    !compatible(c, "mobile") ||
    c.queue
  )
    d.offlineSeconds++;
  if (d.containedAt === undefined) {
    // The hostile change keeps recurring until its source has been contained.
    if (t % 30 === 0) {
      const event = {
        release: "Unsigned release reapplied",
        ghost: "Unauthorized booking edits detected",
        locked: "Archive lock reapplied",
        insider: "Worker disabled by an unapproved change",
        silent: "Live readings replaced by a stale feed",
        total: "Untrusted rollout restarted",
      }[d.scenario];
      switch (d.scenario) {
        case "release":
        case "total":
          c.release = "4.8";
          break;
        case "silent":
          c.source = "edge";
          break;
        case "insider":
          os.services.spooler = null;
          break;
        case "ghost":
          c.receipts = createCluster(c.last, true).receipts;
          break;
        case "locked":
          os.services.archive = null;
          break;
      }
      log(c, "WARN " + d.suspect + " · " + event);
      record(c, "HQ", event + ". Contain the source before restoring services.");
    }
    if (t === d.surgeAt) {
      d.stage = 2;
      if (!c.paused) {
        c.cabinet.trip = true;
        c.queue = Math.min(4096, c.queue + 120);
        record(c, "HQ", "Traffic surge tripped B06. A physical reset is required.");
      } else record(c, "HQ", "Paused intake protected B06 from a traffic surge.");
      c.source = "edge";
    }
    if (t === d.surgeAt * 2) {
      d.stage = 3;
      if (!c.paused) {
        c.cabinet.drive = "fault";
        record(c, "HQ", "Storage overload. Replace the journal at B05.");
      } else record(c, "HQ", "Intake remains paused. Storage was protected.");
    }
  }
  if (t - d.lastSample >= 4) {
    d.lastSample = t;
    log(
      c,
      (d.containedAt === undefined ? "WARN" : "INFO") +
        " booking-api queue=" +
        c.queue +
        " intake=" +
        (c.paused ? "paused" : "open") +
        " build=" +
        c.release,
    );
  }
}

export function incidentCommand(c: Cluster, name: string, command: string) {
  const d = c.incident;
  if (!d) return;
  const [verb, ...args] = command.split(/\s+/);
  const arg = args.join(" ");
  const ok = (text: string) => ({ text, error: false });
  const fail = (text: string) => ({ text, error: true });
  const note = (text: string) => {
    record(c, name, text);
    return ok(text);
  };
  switch (verb) {
    case "incident":
      return ok(
        [
          cases[d.scenario].title,
          ...d.audit,
          d.containedAt !== undefined ? "Source contained" : "Source still active",
          ...d.team.map(({ name, role }) => name + " · " + role),
        ].join("\n"),
      );
    case "role": {
      const role = roles.find((r) => r.toLowerCase() === arg.toLowerCase());
      if (!role) return fail("Roles: " + roles.join(", "));
      const member = d.team.find((p) => p.name === name);
      if (member) member.role = role;
      else d.team.push({ name, role });
      return note("Joined as " + role);
    }
    case "contain":
      if (d.containedAt !== undefined) return fail("Source already contained.");
      if (!d.subjects.includes(arg)) return fail("Check /var/log/audit.log for a source ID.");
      if (arg !== d.suspect) {
        d.mistakes++;
        c.paused = true;
        record(c, name, "Incorrect target " + arg + " · intake stopped");
        return fail("Trusted source. Intake stopped. Check the audit trail.");
      }
      d.containedAt = seconds(c);
      log(c, "Contained " + arg);
      return note(cases[d.scenario].control + " · " + arg);
  }
}

export function report(c: Cluster, verified: boolean, duration: number): IncidentReport {
  const d = c.incident!;
  const contained = d.containedAt !== undefined;
  const metrics = [
    { name: "Containment", points: contained ? 25 - Math.max(0, d.stage - 1) * 5 : 0, max: 25 },
    { name: "Data integrity", points: consistent(c) ? 25 : 0, max: 25 },
    { name: "Availability", points: Math.max(0, 20 - Math.ceil(d.offlineSeconds / 30)), max: 20 },
    { name: "Recovery", points: verified ? Math.max(1, 15 - Math.floor(duration / 100000)) : 0, max: 15 },
    { name: "Investigation", points: contained ? Math.max(0, 10 - 5 * d.mistakes) : 0, max: 10 },
    {
      name: "Coordination",
      points:
        new Set(d.actions.map((e) => e.by).filter((name) => name !== "HQ")).size > 1 ? 5 : d.team.length ? 3 : 0,
      max: 5,
    },
  ];
  return {
    verified,
    metrics,
    total: metrics.reduce((n, m) => n + m.points, 0),
    actions: d.actions,
    summary:
      cases[d.scenario].risk +
      " · " +
      d.suspect +
      ". " +
      d.offlineSeconds +
      "s of disrupted bookings. " +
      (!contained
        ? "Check the unapproved audit entry before restoring service."
        : d.mistakes
          ? "Compare source IDs before containment."
          : d.stage >= 2
            ? "Earlier containment would have prevented escalation."
            : verified
              ? "Containment prevented further spread. The retry produced one receipt."
              : "Run both client checks and verify the ledger before closing."),
  };
}
