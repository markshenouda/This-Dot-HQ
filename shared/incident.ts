import { redactConsoleText } from "./mainframe";

export type IncidentScenario = "bad-deploy" | "disk-full" | "db-config" | "connection-pool" | "runaway-worker";
export type IncidentServiceStatus = "online" | "degraded" | "down";
export type TerminalLineKind = "input" | "output" | "error" | "success" | "system";

export interface IncidentService {
  id: "api" | "db" | "worker";
  name: string;
  status: IncidentServiceStatus;
  version: string;
}

export interface IncidentMetrics {
  cpu: number;
  memory: number;
  disk: number;
  connections: number;
  latency: number;
}

export interface IncidentProcess {
  pid: number;
  name: string;
  cpu: number;
}

export interface TerminalLine {
  seq: number;
  kind: TerminalLineKind;
  text: string;
}

export interface Incident {
  runId: string;
  scenario: IncidentScenario;
  title: string;
  summary: string;
  rackId: string;
  rackLabel: string;
  startedAt: number;
  phase: "active" | "resolved";
  services: IncidentService[];
  metrics: IncidentMetrics;
  config: Record<string, string>;
  logs: Record<string, string[]>;
  processes: IncidentProcess[];
  terminal: TerminalLine[];
  commands: number;
  hints: number;
  resolvedBy: string;
  resolvedAt: number;
  durationMs: number;
}

export interface IncidentResult {
  runId: string;
  scenario: IncidentScenario;
  title: string;
  rackLabel: string;
  resolvedBy: string;
  resolvedAt: number;
  durationMs: number;
  commands: number;
  hints: number;
}

export interface IncidentState {
  current: Incident | null;
  nextIncidentAt: number;
  recent: IncidentResult[];
}

export type IncidentPayload = {
  action: "incident-command";
  command: string;
} | {
  action: "new-incident";
};

const SCENARIOS: IncidentScenario[] = ["bad-deploy", "disk-full", "db-config", "connection-pool", "runaway-worker"];
const RACKS = [
  { id: "server-rack-0-2", label: "A03" },
  { id: "server-rack-0-5", label: "A06" },
  { id: "server-rack-1-1", label: "B02" },
  { id: "server-rack-1-4", label: "B05" },
  { id: "server-rack-1-6", label: "B07" },
] as const;

const HINTS: Record<IncidentScenario, string[]> = {
  "bad-deploy": [
    "Start with `status`. The unhealthy service also shows the release currently running.",
    "Read `logs api`. The errors began with the newest checkout-api release.",
    "Use `rollback api` to restore the last good release, then run `healthcheck`.",
  ],
  "disk-full": [
    "Run `metrics`. One resource is completely exhausted.",
    "Read `logs db`; the database cannot start until there is free space.",
    "Use `clean logs`, then `restart db`, then `healthcheck`.",
  ],
  "db-config": [
    "Read `logs db`; PostgreSQL is rejecting its configuration.",
    "Use `cat /etc/dot/db.conf`, then correct the bad port with `set db.port 5432`.",
    "Restart `db` after changing its config, then run `healthcheck`.",
  ],
  "connection-pool": [
    "The API is running, but `metrics` shows database connections at the limit.",
    "Read `/etc/dot/api.conf`. A larger pool is not always a healthier pool.",
    "Use `set api.pool 20`, `restart api`, then `healthcheck`.",
  ],
  "runaway-worker": [
    "Run `metrics`, then use `ps` to find the process consuming the host.",
    "The worker is stuck in a retry loop. `kill <pid>` is the targeted fix; restarting it also works.",
    "Run `healthcheck` once CPU and the worker heartbeat return to normal.",
  ],
};

function randomItem<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

function append(incident: Incident, kind: TerminalLineKind, text: string): void {
  let seq = incident.terminal.length ? incident.terminal[incident.terminal.length - 1].seq + 1 : 1;
  for (const line of text.split("\n")) incident.terminal.push({ seq: seq++, kind, text: redactConsoleText(line) });
  if (incident.terminal.length > 140) incident.terminal.splice(0, incident.terminal.length - 140);
}

function service(incident: Incident, id: IncidentService["id"]): IncidentService {
  return incident.services.find((entry) => entry.id === id)!;
}

function config(incident: Incident, key: string): string {
  return incident.config[key] ?? "";
}

function makeServices(): IncidentService[] {
  return [
    { id: "api", name: "checkout-api", status: "online", version: "2.4.1" },
    { id: "db", name: "postgres", status: "online", version: "16.2" },
    { id: "worker", name: "image-worker", status: "online", version: "1.8.0" },
  ];
}

function createScenario(scenario: IncidentScenario, now: number): Omit<Incident,
  "runId" | "scenario" | "title" | "summary" | "rackId" | "rackLabel" | "startedAt" | "phase" |
  "terminal" | "commands" | "hints" | "resolvedBy" | "resolvedAt" | "durationMs"
> {
  const services = makeServices();
  const metrics: IncidentMetrics = { cpu: 24, memory: 46, disk: 42, connections: 18, latency: 48 };
  const config: Record<string, string> = {
    "api.release": "2.4.1",
    "api.port": "8080",
    "api.pool": "20",
    "db.port": "5432",
    "worker.concurrency": "4",
  };
  const logs: Record<string, string[]> = {
    api: ["INFO listening on :8080", "INFO health probe passed"],
    db: ["INFO database system is ready to accept connections"],
    worker: ["INFO worker heartbeat ok", "INFO queue depth 3"],
  };
  const processes: IncidentProcess[] = [
    { pid: 118, name: "checkout-api", cpu: 4 },
    { pid: 221, name: "postgres", cpu: 2 },
    { pid: 337, name: "image-worker", cpu: 3 },
  ];

  if (scenario === "bad-deploy") {
    const badRelease = `2.4.${1 + Math.floor(Math.random() * 3)}`;
    config["api.release"] = badRelease;
    services[0].version = badRelease;
    services[0].status = "degraded";
    metrics.latency = 4800;
    logs.api = [
      `INFO starting checkout-api ${badRelease}`,
      "INFO listening on :8080",
      "WARN release health probe failed: checksum mismatch",
      "ERROR GET /checkout 502 upstream response: broken pipe",
      "ERROR GET /checkout 502 upstream response: broken pipe",
    ];
    logs.db = ["INFO database system is ready", "LOG checkpoint complete"];
  } else if (scenario === "disk-full") {
    services[0].status = "degraded";
    services[1].status = "down";
    metrics.disk = 97 + Math.floor(Math.random() * 3);
    metrics.latency = 5100;
    metrics.connections = 0;
    logs.db = [
      "PANIC: could not write to log file: No space left on device",
      "FATAL: database system is shut down",
      "HINT: free disk space before restarting PostgreSQL",
    ];
    logs.api = [
      "ERROR connect ECONNREFUSED 127.0.0.1:5432",
      "ERROR GET /checkout 503 database unavailable",
    ];
  } else if (scenario === "db-config") {
    config["db.port"] = randomItem(["postgres", "0", "5432x"]);
    services[0].status = "degraded";
    services[1].status = "down";
    metrics.latency = 3900;
    metrics.connections = 0;
    logs.db = [
      `FATAL: invalid value for parameter "port": "${config["db.port"]}"`,
      "HINT: port must be an integer between 1 and 65535",
      "LOG database system is shut down",
    ];
    logs.api = ["ERROR connect ECONNREFUSED 127.0.0.1:5432", "WARN retrying database connection"];
  } else if (scenario === "connection-pool") {
    config["api.pool"] = "100";
    services[0].status = "degraded";
    metrics.connections = 100;
    metrics.latency = 2400;
    logs.api = [
      "WARN remaining connection slots are reserved",
      "ERROR timeout acquiring database connection after 5000ms",
      "INFO local pool max=100",
      "WARN GET /checkout 504 upstream timeout",
    ];
    logs.db = ["LOG connection received", "WARNING connection slots exhausted"];
  } else {
    const pid = 4200 + Math.floor(Math.random() * 700);
    services[0].status = "degraded";
    services[2].status = "degraded";
    metrics.cpu = 99;
    metrics.memory = 84;
    metrics.latency = 1300;
    processes[2] = { pid, name: "image-worker --retry-loop", cpu: 98 };
    logs.worker = [
      "WARN job thumbnail-9182 exceeded deadline",
      "ERROR retry loop detected; worker heartbeat missed",
      "WARN queue depth 1842",
      "ERROR worker heartbeat timeout",
    ];
    logs.api = ["WARN worker heartbeat missing", "WARN GET /checkout degraded: job queue unavailable"];
  }

  return { services, metrics, config, logs, processes };
}

const TITLES: Record<IncidentScenario, { title: string; summary: string }> = {
  "bad-deploy": { title: "Checkout is returning 502s", summary: "checkout-api is online but its latest release is failing health probes." },
  "disk-full": { title: "Database unavailable", summary: "checkout-api cannot reach PostgreSQL. The host is reporting storage pressure." },
  "db-config": { title: "Database failed to boot", summary: "PostgreSQL stopped during startup and checkout-api is retrying connections." },
  "connection-pool": { title: "Checkout latency is climbing", summary: "The API is timing out while acquiring database connections." },
  "runaway-worker": { title: "Worker heartbeat missed", summary: "The host is saturated and checkout-api reports a growing job queue." },
};

export function createIncidentState(): IncidentState {
  return { current: null, nextIncidentAt: 0, recent: [] };
}

export function startIncident(state: IncidentState, now: number): void {
  const scenario = randomItem(SCENARIOS);
  const rack = randomItem(RACKS);
  const copy = TITLES[scenario];
  const incident: Incident = {
    runId: crypto.randomUUID(),
    scenario,
    title: copy.title,
    summary: copy.summary,
    rackId: rack.id,
    rackLabel: rack.label,
    startedAt: now,
    phase: "active",
    ...createScenario(scenario, now),
    terminal: [],
    commands: 0,
    hints: 0,
    resolvedBy: "",
    resolvedAt: 0,
    durationMs: 0,
  };
  append(incident, "system", `[ALERT] ${incident.title}\n${incident.summary}`);
  append(incident, "system", `Connected to b1-oncall-01 as the on-call engineer. Rack ${incident.rackLabel} is reporting the fault.`);
  append(incident, "output", "Type `help` for commands, or start with `status` and `logs api`.");
  state.current = incident;
  state.nextIncidentAt = 0;
}

export function ensureIncident(state: IncidentState, now: number): void {
  if (!state.current) {
    startIncident(state, now);
    return;
  }
  if (state.current.phase === "resolved" && state.nextIncidentAt > 0 && now >= state.nextIncidentAt) {
    startIncident(state, now);
  }
}

function sync(incident: Incident): void {
  const api = service(incident, "api");
  const db = service(incident, "db");
  const worker = service(incident, "worker");
  if (incident.scenario === "bad-deploy") {
    api.version = config(incident, "api.release");
    api.status = api.version === "2.4.0" ? "online" : "degraded";
    db.status = "online";
    worker.status = "online";
    incident.metrics.latency = api.status === "online" ? 46 : 4800;
  } else if (incident.scenario === "disk-full") {
    if (incident.metrics.disk >= 90) db.status = "down";
    api.status = db.status === "online" ? "online" : "degraded";
    incident.metrics.latency = api.status === "online" ? 52 : 5100;
    incident.metrics.connections = db.status === "online" ? 12 : 0;
  } else if (incident.scenario === "db-config") {
    api.status = db.status === "online" ? "online" : "degraded";
    incident.metrics.latency = api.status === "online" ? 51 : 3900;
    incident.metrics.connections = db.status === "online" ? 10 : 0;
  } else if (incident.scenario === "connection-pool") {
    db.status = "online";
    incident.metrics.latency = api.status === "online" ? 45 : 2400;
    incident.metrics.connections = api.status === "online" ? Number(config(incident, "api.pool")) : 100;
  } else {
    api.status = worker.status === "online" ? "online" : "degraded";
    incident.metrics.cpu = worker.status === "online" ? 18 : 99;
    incident.metrics.latency = api.status === "online" ? 58 : 1300;
  }
}

function isHealthy(incident: Incident): boolean {
  const api = service(incident, "api");
  const db = service(incident, "db");
  const worker = service(incident, "worker");
  if (api.status !== "online" || db.status !== "online" || worker.status !== "online") return false;
  if (incident.scenario === "bad-deploy") return config(incident, "api.release") === "2.4.0";
  if (incident.scenario === "disk-full") return incident.metrics.disk < 90;
  if (incident.scenario === "db-config") return config(incident, "db.port") === "5432";
  if (incident.scenario === "connection-pool") return Number(config(incident, "api.pool")) <= 25;
  return incident.metrics.cpu < 80;
}

function resolve(state: IncidentState, incident: Incident, actor: string, now: number): void {
  incident.phase = "resolved";
  incident.resolvedBy = actor;
  incident.resolvedAt = now;
  incident.durationMs = Math.max(0, now - incident.startedAt);
  const result: IncidentResult = {
    runId: incident.runId,
    scenario: incident.scenario,
    title: incident.title,
    rackLabel: incident.rackLabel,
    resolvedBy: actor,
    resolvedAt: now,
    durationMs: incident.durationMs,
    commands: incident.commands,
    hints: incident.hints,
  };
  state.recent = [result, ...state.recent].slice(0, 5);
  state.nextIncidentAt = now + 45_000;
  append(incident, "success", `HEALTHCHECK PASSED · incident resolved by ${actor} in ${Math.ceil(incident.durationMs / 1000)}s`);
  append(incident, "success", "All services are healthy. Rack telemetry is green; the next incident can be started from this terminal.");
}

function showStatus(incident: Incident): void {
  append(incident, "output", `INCIDENT · ${incident.title}\nRACK · ${incident.rackLabel}`);
  for (const entry of incident.services) {
    append(incident, "output", `${entry.name.padEnd(16)} ${entry.status.toUpperCase().padEnd(9)} ${entry.version}`);
  }
}

function showMetrics(incident: Incident): void {
  const { cpu, memory, disk, connections, latency } = incident.metrics;
  append(incident, "output", `cpu ${cpu}%  ·  memory ${memory}%  ·  disk ${disk}%`);
  append(incident, "output", `db connections ${connections}  ·  api p95 ${latency}ms`);
}

function showLogs(incident: Incident, id: string): void {
  const entries = incident.logs[id];
  if (!entries) {
    append(incident, "error", `logs: unknown service "${id}". Try api, db, or worker.`);
    return;
  }
  append(incident, "output", entries.join("\n"));
}

function showProcesses(incident: Incident): void {
  append(incident, "output", "PID    CPU  COMMAND");
  for (const process of incident.processes) {
    append(incident, "output", `${String(process.pid).padEnd(6)} ${String(process.cpu).padStart(3)}%  ${process.name}`);
  }
}

function showFile(incident: Incident, path: string): void {
  if (path === "/etc/dot/api.conf" || path === "api.conf") {
    append(incident, "output", `release=${config(incident, "api.release")}\nport=${config(incident, "api.port")}\npool=${config(incident, "api.pool")}`);
  } else if (path === "/etc/dot/db.conf" || path === "db.conf") {
    append(incident, "output", `port=${config(incident, "db.port")}\nmax_connections=100`);
  } else if (path === "/etc/dot/worker.conf" || path === "worker.conf") {
    append(incident, "output", `concurrency=${config(incident, "worker.concurrency")}\nretry_loop=false`);
  } else if (path.startsWith("/var/log/")) {
    showLogs(incident, path.slice("/var/log/".length).replace(/\.log$/, ""));
  } else {
    append(incident, "error", `cat: ${path || "missing file"}: No such file or directory`);
  }
}

function setConfig(incident: Incident, key: string, value: string): void {
  if (!key || !value || !Object.hasOwn(incident.config, key)) {
    append(incident, "error", "Usage: set <key> <value>. Keys: " + Object.keys(incident.config).join(", "));
    return;
  }
  incident.config[key] = value;
  append(incident, "output", `${key}=${value}\nRestart the affected service to apply the change.`);
}

function restart(incident: Incident, id: string): void {
  const target = incident.services.find((entry) => entry.id === id);
  if (!target) {
    append(incident, "error", `restart: unknown service "${id}". Try api, db, or worker.`);
    return;
  }
  if (incident.scenario === "disk-full" && id === "db" && incident.metrics.disk >= 90) {
    target.status = "down";
    append(incident, "error", "postgres failed to start: No space left on device.");
    sync(incident);
    return;
  }
  if (incident.scenario === "db-config" && id === "db" && config(incident, "db.port") !== "5432") {
    target.status = "down";
    append(incident, "error", `postgres failed to start: invalid port "${config(incident, "db.port")}".`);
    sync(incident);
    return;
  }
  target.status = "online";
  if (incident.scenario === "bad-deploy" && id === "api") {
    append(incident, "output", `checkout-api restarted on release ${config(incident, "api.release")}.`);
  } else if (incident.scenario === "connection-pool" && id === "api") {
    const pool = Number(config(incident, "api.pool"));
    if (!Number.isFinite(pool) || pool < 1) {
      target.status = "degraded";
      append(incident, "error", "checkout-api rejected api.pool; expected a positive integer.");
    } else if (pool > 25) {
      target.status = "degraded";
      append(incident, "error", `checkout-api started with pool=${pool}, but database connections are still exhausted.`);
    } else {
      append(incident, "output", `checkout-api restarted with pool=${pool}.`);
    }
  } else if (incident.scenario === "runaway-worker" && id === "worker") {
    incident.processes = incident.processes.map((process) => process.name.startsWith("image-worker")
      ? { pid: process.pid, name: "image-worker", cpu: 3 } : process);
    append(incident, "output", "image-worker restarted cleanly; retry loop cleared.");
  } else {
    append(incident, "output", `${target.name} restarted.`);
  }
  sync(incident);
}

function rollback(incident: Incident, id: string): void {
  if (incident.scenario !== "bad-deploy" || id !== "api") {
    append(incident, "error", `rollback: no previous release is available for ${id || "that service"}.`);
    return;
  }
  incident.config["api.release"] = "2.4.0";
  sync(incident);
  append(incident, "success", "checkout-api rolled back to release 2.4.0. Run `healthcheck` to verify.");
}

function cleanLogs(incident: Incident): void {
  if (incident.scenario !== "disk-full") {
    append(incident, "output", "No reclaimable incident logs found. Disk usage is unchanged.");
    return;
  }
  incident.metrics.disk = 38;
  append(incident, "success", "Removed rotated crash dumps and old log segments. 59 GB reclaimed.");
  append(incident, "output", "PostgreSQL is still stopped. Start it with `restart db`.");
  sync(incident);
}

function killProcess(incident: Incident, rawPid: string): void {
  const pid = Number(rawPid);
  const process = incident.processes.find((entry) => entry.pid === pid);
  if (!process) {
    append(incident, "error", `kill: ${rawPid || "missing pid"}: no such process.`);
    return;
  }
  if (!process.name.startsWith("image-worker")) {
    append(incident, "error", `Refusing to kill ${process.name}; that would drop the incident shell.`);
    return;
  }
  incident.processes = incident.processes.map((entry) => entry.pid === pid
    ? { ...entry, name: "image-worker", cpu: 3 } : entry);
  service(incident, "worker").status = "online";
  sync(incident);
  append(incident, "success", `PID ${pid} terminated. image-worker heartbeat recovered. Run \`healthcheck\`.`);
}

function healthcheck(state: IncidentState, incident: Incident, actor: string, now: number): void {
  if (incident.phase === "resolved") {
    append(incident, "output", "All checks already passed. Start the next incident when you are ready.");
    return;
  }
  if (isHealthy(incident)) {
    resolve(state, incident, actor, now);
    return;
  }
  let detail = "One or more services are not healthy.";
  if (incident.scenario === "bad-deploy") detail = `GET /checkout returned 502 on release ${config(incident, "api.release")}.`;
  else if (incident.scenario === "disk-full") detail = incident.metrics.disk >= 90
    ? "Database write check failed: no space left on device."
    : "Database connection failed: PostgreSQL is still stopped.";
  else if (incident.scenario === "db-config") detail = `PostgreSQL cannot bind port ${config(incident, "db.port")}.`;
  else if (incident.scenario === "connection-pool") detail = `API p95 is ${incident.metrics.latency}ms; database connections are exhausted.`;
  else if (incident.scenario === "runaway-worker") detail = `Worker heartbeat missing; host CPU is ${incident.metrics.cpu}%.`;
  append(incident, "error", `HEALTHCHECK FAILED · ${detail}`);
}

function hint(incident: Incident): void {
  const hints = HINTS[incident.scenario];
  const index = Math.min(incident.hints, hints.length - 1);
  incident.hints++;
  append(incident, "system", `HINT ${index + 1}/${hints.length} · ${hints[index]}`);
}

/** Applies a shell command to the authoritative incident simulation. */
export function runIncidentCommand(state: IncidentState, raw: string, actor: string, now: number): boolean {
  const incident = state.current;
  if (!incident) return false;
  const command = raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
  if (!command) return false;
  incident.commands++;
  append(incident, "input", `oncall@b1:~$ ${command}`);
  const [name, ...args] = command.split(/\s+/);
  const verb = name.toLowerCase();
  const argument = args.join(" ");
  const id = (args[0] ?? "").toLowerCase();
  if (verb === "help" || verb === "?") {
    append(incident, "output", "status [service] · logs <api|db|worker> · metrics · ps · ls · cat <file>\nset <key> <value> · restart <service> · rollback api · clean logs · kill <pid> · healthcheck · hint · clear");
  } else if (verb === "status") {
    showStatus(incident);
  } else if (verb === "logs" || verb === "journal") {
    showLogs(incident, id || "api");
  } else if (verb === "metrics" || verb === "top") {
    showMetrics(incident);
  } else if (verb === "ps") {
    showProcesses(incident);
  } else if (verb === "ls") {
    append(incident, "output", argument.startsWith("/var/log")
      ? "api.log  db.log  worker.log"
      : argument.startsWith("/etc/dot") ? "api.conf  db.conf  worker.conf" : "/etc/dot  /var/log");
  } else if (verb === "cat") {
    showFile(incident, args[0] ?? "");
  } else if (verb === "set") {
    setConfig(incident, args[0] ?? "", args[1] ?? "");
  } else if (verb === "restart") {
    restart(incident, id);
  } else if (verb === "rollback") {
    rollback(incident, id);
  } else if (verb === "clean" || verb === "cleanup") {
    cleanLogs(incident);
  } else if (verb === "kill") {
    killProcess(incident, args[0] ?? "");
  } else if (verb === "healthcheck" || verb === "health" || verb === "verify") {
    healthcheck(state, incident, actor, now);
  } else if (verb === "hint") {
    hint(incident);
  } else if (verb === "clear") {
    incident.terminal = [];
  } else if (verb === "whoami") {
    append(incident, "output", actor);
  } else if (verb === "ssh" || verb === "login") {
    append(incident, "output", "Already connected to b1-oncall-01. Investigate the active incident.");
  } else {
    append(incident, "error", `${name}: command not found. Type \`help\`.`);
  }
  return true;
}
