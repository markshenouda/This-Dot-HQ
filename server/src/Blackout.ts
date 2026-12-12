import {
  BLACKOUT_MS,
  blackoutActive,
  type Blackout,
  type BlackoutAdmin,
  type Cluster,
  type HostBlackout,
} from "../../shared/blackout";
import { DOT_COMMAND_LIMIT, type DotCommand, type DotReply } from "../../shared/dotOS";
import { redactConsoleText, type MainframeView } from "../../shared/mainframe";
import { createCluster, advanceCluster, operateSoftware, progress, sample } from "./Operations";
import { createDotOS, advanceSystem, partitionLoad, type DotOS, type Operator } from "./DotOS";
import { createMainframe, readMainframe, measureLoad, type MainframeState } from "./Mainframe";
import type { RecordGame } from "./EventStandings";
import { runDotCommand } from "./DotShell";

export const B1_PASSWORD = "admin1234";
export interface Session {
  name: string;
  id: string;
  machine: MainframeState;
  os: DotOS;
  cluster: Cluster;
  hints: string[];
  time: number | null;
  order: number;
}
export function idle(): Blackout {
  return { phase: "idle", runId: "", startedAt: 0, endsAt: 0, scored: false, results: [] };
}

const privateLoad = measureLoad([{ floor: 0, connected: true, usingComputer: true }]);

export function updateSession(s: Session, now: number) {
  if (s.time === null && now >= s.machine.sampledAt + 1000) {
    advanceCluster(s.cluster, s.os, s.machine, now);
    advanceSystem(s.machine, s.os, now, privateLoad);
  }
  const reading = readMainframe(s.machine, privateLoad, partitionLoad(s.os));
  sample(s.cluster, reading);
  return reading;
}

function privateSession(actor: Operator, now: number): Session {
  const machine = createMainframe(now - 5000);
  const os = createDotOS(machine.sampledAt);
  advanceSystem(machine, os, now, privateLoad);
  return { ...actor, machine, os, cluster: createCluster(now, true), hints: [], time: null, order: 0 };
}

export class BlackoutRace {
  view = idle();
  entries = new Map<string, Session>();
  get active() {
    return blackoutActive(this.view);
  }
  get deadline() {
    return this.view.phase === "running" ? this.view.endsAt : 0;
  }

  host(input: HostBlackout, now: number, record: RecordGame, nextId: () => string) {
    const b = this.view;
    if (input.action === "trigger-blackout") {
      if (this.active) return false;
      this.entries.clear();
      this.view = { ...idle(), phase: "briefing", runId: nextId(), scored: input.scored === true, startedAt: now };
      return true;
    }
    if (!this.active || input.runId !== b.runId) return false;
    if (input.action === "cancel-blackout") {
      this.view = idle();
      this.entries.clear();
      return true;
    }
    if (input.action === "start-blackout" && b.phase === "briefing") {
      this.view = { ...b, phase: "running", startedAt: now, endsAt: now + BLACKOUT_MS };
      return true;
    }
    if (b.phase !== "running") return false;
    if (input.action === "extend-blackout") this.view = { ...b, endsAt: b.endsAt + 300000 };
    else if (input.action === "end-blackout") this.finish(now, record);
    else return false;
    return true;
  }

  enter(actor: Operator) {
    if (this.view.phase !== "running") return;
    if (!this.entries.has(actor.id)) this.entries.set(actor.id, privateSession(actor, this.view.startedAt));
    return this.entries.get(actor.id);
  }

  verify(s: Session, now: number) {
    if (this.view.phase !== "running" || s.time !== null || now >= this.view.endsAt) return;
    s.time = Math.max(1, now - this.view.startedAt);
    s.order = 1 + Array.from(this.entries.values()).filter((x) => x.order > 0).length;
  }

  admin(online: Map<string, { name: string; ready: boolean }>): BlackoutAdmin {
    const operators = [...new Set([...online.keys(), ...this.entries.keys()])].map((id) => {
      const player = online.get(id),
        s = this.entries.get(id);
      return {
        name: player?.name ?? s!.name,
        online: !!player,
        ready: !!player?.ready,
        time: s?.time ?? null,
        progress: s ? progress(s.cluster, s.os) : 0,
      };
    });
    return { ...this.view, operators };
  }

  finish(now: number, record: RecordGame) {
    const b = this.view;
    if (b.phase !== "running") return;
    const ranked = [...this.entries.values()]
      .map((s) => {
        updateSession(s, Math.min(now, b.endsAt));
        return { id: s.id, name: s.name, time: s.time, order: s.order, progress: progress(s.cluster, s.os) };
      })
      .sort(
        (a, b) =>
          (a.time ?? Infinity) - (b.time ?? Infinity) ||
          a.order - b.order ||
          b.progress - a.progress ||
          a.name.localeCompare(b.name),
      );
    const fastest = ranked[0]?.time ?? 0;
    const rows = ranked.map((s, i) => ({
      id: s.id,
      profileId: s.id,
      name: s.name,
      place: s.time === null ? null : i + 1,
      score: s.time,
      performance: s.time ? fastest / s.time : 0,
      detail: s.time ? "Recovery verified" : "Unfinished · " + s.progress + "/6",
    }));
    const awards = record("blackout", b.runId, now, b.scored, rows);
    this.view = {
      ...b,
      phase: "results",
      endsAt: now,
      scored: awards.scored,
      results: rows.map((r, i) => ({
        name: r.name,
        time: r.score,
        place: r.place,
        progress: ranked[i].progress,
        coins: awards.coins.get(r.id) ?? 0,
      })),
    };
    this.entries.clear();
  }
}

export function execute(
  cluster: Cluster,
  os: DotOS,
  machine: MainframeState,
  reading: MainframeView,
  actor: Operator,
  input: DotCommand,
  now: number,
  hints: string[],
): DotReply & { verified?: boolean } {
  const cwd = typeof input?.cwd === "string" && /^\/[a-z0-9._/-]{0,95}$/i.test(input.cwd) ? input.cwd : "/work";
  const fail = (text: string) => ({ cwd, input: "", error: true, text });
  if (typeof input?.line !== "string" || !input.line.trim() || input.line.length > DOT_COMMAND_LIMIT)
    return fail("Invalid command.");
  const line = redactConsoleText(input.line.replace(/[\u0000-\u001f]/g, " ").trim());
  const [base, ...filters] = line.split("|").map((s) => s.trim());
  if (filters.length > 5 || filters.some((f) => !/^(?:grep .+|(?:head|tail)(?: \d{1,3})?|wc -l)$/.test(f)))
    return fail("Filters: grep TEXT, head N, tail N, wc -l");
  if (
    os.phase !== "online" &&
    !/^(?:boot|status|help|hardware|logs|building|partitions|diagnose|whoami|hint)\b/.test(base)
  )
    return fail("OPS " + os.phase + " · use boot after halt.");
  const app = operateSoftware(cluster, os, machine, reading, base, hints);
  const result = app
    ? { ...app, input: line, cwd }
    : runDotCommand(os, reading, actor, { cwd, line: base }, now, cluster);
  if (base === "ps" || base === "processes") {
    result.text += "\n4100  booking-api     128   root  · " + cluster.release;
    if (!cluster.cabinet.isolated && !cluster.cabinet.trip && os.services.spooler)
      for (let i = 0; i < cluster.replicas; i++) result.text += "\n" + (4101 + i) + "  booking-worker   64   root";
  }
  if (base === "whoami") result.text = "root · " + redactConsoleText(actor.name) + " · simulated OPS";
  if (base === "help")
    result.text +=
      "\nProduction: cloud · scale · queue · ledger · journal · reconcile · probe · monitor · trace · deploy · releases · verify-live\nFilters: | grep TEXT · head N · tail N · wc -l";
  if (result.error) return result;
  for (const f of filters) {
    const rows = result.text.split("\n"),
      n = Number(f.split(" ")[1] ?? 10);
    result.text =
      f === "wc -l"
        ? String(rows.length)
        : (f.startsWith("grep ")
            ? rows.filter((r) => r.includes(f.slice(5)))
            : f.startsWith("head")
              ? rows.slice(0, n)
              : rows.slice(Math.max(0, rows.length - n))
          ).join("\n");
  }
  return { ...result, input: line };
}
