import type { ServerRoomView } from "../../shared/serverRoom";
import type { DotJobStatus, DotLog, DotOSView, DotPhase, DotProgram } from "../../shared/dotOS";
import { MAINFRAME, redactConsoleText, type MainframeLoad, type MainframeView } from "../../shared/mainframe";
import { advanceMainframe, readMainframe, type MainframeState } from "./Mainframe";
import { createBuilding, type BuildingSystem } from "./Building";

export interface Operator { id: string; name: string }
export interface DotFile {
  path: string;
  owner: Operator;
  text: string | null; // null denotes a directory
  modified: number;
}

export const PROGRAMS = {
  report: { work: 240, memory: 256 },
  verify: { work: 480, memory: 512 },
  backup: { work: 720, memory: 768 },
  index: { work: 360, memory: 384 },
  update: { work: 600, memory: 512 },
} as const;
export const SERVICES = ["spooler", "archive", "catalog"] as const;
export type Service = typeof SERVICES[number];
export { MAX_FILES } from "../../shared/dotOS";
export const MAX_TEXT = 512;

interface DotJob {
  id: number;
  owner: Operator;
  program: DotProgram;
  status: DotJobStatus;
  readyAt: number;
  remaining: number;
  pid: number | null;
  output: string;
}

export interface DotOS {
  /** The booking node has a separate WORK volume. Its read-only logs mirror the shared deployment. */
  apiFiles?: DotFile[];
  appNode?: boolean;
  version: 1;
  system: BuildingSystem;
  phase: DotPhase;
  bootedAt: number;
  restart: boolean;
  release: "1.0" | "1.1";
  updateReady: boolean;
  slots: number;
  services: Record<Service, number | null>;
  tapeMounted: boolean;
  nextPid: number;
  nextJob: number;
  jobs: DotJob[];
  files: DotFile[];
  backup: DotFile[] | null;
  catalog: string[] | null;
  events: DotLog[];
}

export function createDotOS(now: number): DotOS {
  return {
    version: 1, system: createBuilding(), phase: "post", bootedAt: now, restart: false,
    release: "1.0", updateReady: false, slots: 2,
    services: { spooler: null, archive: null, catalog: null }, tapeMounted: true,
    nextPid: 3, nextJob: 1, jobs: [], files: [], backup: null, catalog: null,
    events: [{ seq: 1, at: now, text: "IPL   Testing processor, memory and channels" }],
  };
}

export function logOS(os: DotOS, at: number, text: string) {
  os.events.push({ seq: (os.events.at(-1)?.seq ?? 0) + 1, at, text: redactConsoleText(text) });
  if (os.events.length > 48) os.events.shift();
}

export function beginBoot(os: DotOS, at: number) {
  os.phase = "post";
  os.bootedAt = at;
  os.restart = false;
  logOS(os, at, "IPL   Testing processor, memory and channels");
}

export function unfinished(job: DotJob) {
  return job.status !== "done" && job.status !== "cancelled";
}

export function percent(job: DotJob) {
  const total = PROGRAMS[job.program].work;
  return Math.floor(100 * (total - job.remaining) / total);
}

function canRun(os: DotOS, job: DotJob) {
  return os.phase === "online" && os.services.spooler !== null &&
    (job.program !== "backup" || (os.services.archive !== null && os.tapeMounted)) &&
    (job.program !== "index" || os.services.catalog !== null);
}

/** Existing workers keep their slots. Lowering the limit preempts the newest
 * workers without discarding progress. Held jobs never resume implicitly. */
export function dispatch(os: DotOS, now: number) {
  let free = os.slots;
  for (const job of os.jobs) {
    if (job.status === "scheduled" && job.readyAt <= now) job.status = "queued";
    if (job.status !== "running") {
      job.pid = null;
    } else if (!canRun(os, job) || !free) {
      job.pid = null;
      job.status = "queued";
    } else free--;
  }
  for (const job of os.jobs) {
    if (!free) break;
    if (job.status !== "queued" || !canRun(os, job)) continue;
    job.status = "running";
    job.pid = os.nextPid++;
    free--;
    logOS(os, now, `JOB   #${job.id} ${job.program} started as PID ${job.pid}`);
  }
}

export function submitJob(os: DotOS, owner: Operator, program: DotProgram, delay: number, now: number) {
  const active = os.jobs.filter(unfinished);
  if (active.length >= 8 || active.filter((j) => j.owner.id === owner.id).length >= 3)
    return { error: "Queue full. Limit 3 active jobs per operator, 8 total." };
  if (program === "update" && (os.release === "1.1" || os.updateReady || active.some((j) => j.program === "update")))
    return { error: "Release 1.1 is already active, staged or queued." };
  if (os.jobs.length >= 24) os.jobs.splice(os.jobs.findIndex((j) => !unfinished(j)), 1);
  const id = os.nextJob++;
  os.jobs.push({ id, program, owner, pid: null, status: delay ? "scheduled" : "queued",
    remaining: PROGRAMS[program].work, readyAt: now + delay * 1000, output: "" });
  logOS(os, now, `JOB   #${id} ${program} submitted by ${owner.name}`);
  dispatch(os, now);
  return { id };
}

export function processes(os: DotOS) {
  if (os.phase === "halted" || os.phase === "power-off") return [];
  const rows = [{ pid: 1, name: "kernel", memory: 256, owner: "SYS" }];
  if (os.phase === "post") return rows;
  rows.push({ pid: 2, name: "vfs", memory: 128, owner: "SYS" });
  for (const name of SERVICES) {
    const pid = os.services[name];
    if (pid !== null) rows.push({ pid, name, memory: 128, owner: "SYS" });
  }
  for (const job of os.jobs) {
    if (job.pid !== null) rows.push({ pid: job.pid, name: `${job.program}#${job.id}`,
      memory: PROGRAMS[job.program].memory, owner: job.owner.name });
  }
  return rows;
}

export function partitionLoad(os: DotOS, rows = processes(os)) {
  const memoryMiB = rows.reduce((sum, row) => sum + row.memory, 0);
  const work = os.phase === "online" ? 2 + os.jobs.reduce((sum, job) =>
    sum + (job.status === "running" ? Math.min(24, job.remaining) : 0), 0) : rows.length ? 12 : 0;
  return { memoryMiB, work };
}

export function serverRoomView(os: DotOS, hw: MainframeState["hardware"], reading: MainframeView): ServerRoomView {
  const { ports, ...machine } = reading;
  return {
    machine, channelA: hw.channelA, channelB: hw.channelB, fans: hw.fans, links: hw.networkLinks,
    phase: os.phase, release: os.release, processes: processes(os).length, services: { ...os.services },
    slots: os.slots, running: os.jobs.filter(j => j.status === "running").length,
    waiting: os.jobs.filter(j => j.status === "scheduled" || j.status === "queued").length,
    held: os.jobs.filter(j => j.status === "held").length, files: os.files.length,
    catalog: os.catalog?.length ?? null, backup: os.backup?.length ?? null,
  };
}

export function dotOSView(os: DotOS): DotOSView {
  const rows = processes(os);
  // Include the latest closed jobs in the spool, with output fetched on demand.
  const summary = (j: DotJob) => ({ id: j.id, program: j.program, status: j.status, percent: percent(j) });
  return {
    release: os.release, phase: os.phase, bootedAt: os.bootedAt,
    processes: rows.length, memoryMiB: partitionLoad(os, rows).memoryMiB,
    jobs: os.jobs.filter(unfinished).map(summary),
    spool: os.jobs.filter(j => !unfinished(j)).slice(-6).reverse().map(summary),
    events: os.events.slice(-6).map((event) => ({ ...event, text: redactConsoleText(event.text) })),
  };
}

export function hardwareReport(m: MainframeView) {
  return [
    `CPU  ${m.cpuPercent}%   ${m.temperatureC} °C   Fans ${m.fanPercent}%${m.throttled ? "   THROTTLED" : ""}`,
    `RAM  ${m.usedMiB} / ${m.memoryMiB} MiB`,
    `I/O  ${m.channels}/2 channels   ${m.ioMiBps} MiB/s`,
    `NET  ${m.networkMbps} Mbps   ${m.sessions} sessions`,
    `PWR  ${m.watts} W   ${m.power}   UPS ${m.batteryPercent}%`,
  ].join("\n");
}

function finish(os: DotOS, job: DotJob, at: number, machine: MainframeView) {
  job.status = "done";
  job.pid = null;
  switch (job.program) {
    case "report":
      job.output = hardwareReport(machine);
      break;
    case "verify": {
      const files = os.files.filter((f) => f.text !== null);
      let sum = 0;
      for (const file of files) {
        for (const c of file.path + file.text) sum = (Math.imul(sum, 31) + c.charCodeAt(0)) >>> 0;
      }
      job.output = `WORK readable · ${files.length} files · checksum ${sum.toString(16).padStart(8, "0")}`;
      break;
    }
    case "backup":
      os.backup = os.files.map((f) => ({ ...f }));
      job.output = `Tape snapshot saved · ${os.files.length} entries. See ls /tape.`;
      break;
    case "index":
      os.catalog = os.files.map((f) => f.path).sort();
      job.output = `Catalog rebuilt · ${os.catalog.length} paths. Use find <name>.`;
      break;
    case "update":
      os.updateReady = true;
      job.output = "Release 1.1 staged. Reboot to enable a third worker slot.";
      break;
  }
  logOS(os, at, `JOB   #${job.id} ${job.program} done · output ${job.id}`);
}

function stop(os: DotOS, at: number, lostPower: boolean) {
  os.phase = lostPower ? "power-off" : "halted";
  for (const name of SERVICES) os.services[name] = null;
  dispatch(os, at);
  logOS(os, at, lostPower ? "PWR   Supply lost" : "HALT  Volumes unmounted");
  if (os.restart && !lostPower) beginBoot(os, at);
}

/** Use the hardware clock even when no console is open. Only transitions and
 * running jobs need a one-second step. Waiting work can jump to its due date. */
export function advanceSystem(machine: MainframeState, os: DotOS, now: number, load: MainframeLoad) {
  if (os.tapeMounted !== machine.hardware.tapeMounted) {
    os.tapeMounted = machine.hardware.tapeMounted;
    logOS(os, machine.sampledAt, os.tapeMounted ? "TAPE  Mounted" : "TAPE  Removed · backup suspended");
    dispatch(os, machine.sampledAt);
  }
  advanceMainframe(machine, now, load, {
    load: () => partitionLoad(os),
    advance(at, online, credits, limit) {
      const next = at + 1000;
      if (!online) {
        if (os.phase !== "power-off" && os.phase !== "halted") stop(os, next, true);
        return limit;
      }
      if (os.phase === "halted") return limit;
      if (os.phase === "power-off") { beginBoot(os, next); return 1; }
      if (os.phase === "stopping") { stop(os, next, false); return 1; }
      if (os.phase !== "online") {
        if (!credits) return limit;
        if (os.phase === "post") {
          os.phase = "mount";
          logOS(os, next, `POST  ${machine.hardware.memoryBanks * MAINFRAME.bankMiB / 1024} GiB detected · mounting SYS and WORK`);
        } else if (os.phase === "mount") {
          os.phase = "starting";
          if (os.updateReady) { os.release = "1.1"; os.updateReady = false; }
          logOS(os, next, `VFS   SYS read only · WORK mounted · starting DOT/OS ${os.release}`);
        } else {
          os.phase = "online";
          for (const name of SERVICES) os.services[name] = os.nextPid++;
          logOS(os, next, "INIT  Spooler, archive and catalog online");
          dispatch(os, next);
        }
        return 1;
      }
      const running = os.jobs.filter((j) => j.status === "running");
      let budget = Math.max(0, credits - 2);
      if (!running.length || !budget) {
        let skip = limit;
        for (const job of os.jobs) {
          if (job.status === "scheduled") skip = Math.min(skip, Math.max(1, Math.ceil((job.readyAt - at) / 1000)));
        }
        dispatch(os, at + skip * 1000);
        return skip;
      }
      // Split hardware credits fairly, even when a channel or RAM bank is down.
      for (const [i, job] of running.entries()) {
        const share = Math.min(24, job.remaining, Math.ceil(budget / (running.length - i)));
        budget -= share;
        job.remaining -= share;
        if (!job.remaining) finish(os, job, next, readMainframe(machine, load, partitionLoad(os)));
      }
      dispatch(os, next);
      return 1;
    },
  });
}
