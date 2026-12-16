import { runShell } from "./Unix";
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
import { createCluster, advanceCluster, worker, operateSoftware, progress, recoveryChecks, sample } from "./Operations";
import { createDotOS, advanceSystem, partitionLoad, type DotOS, type Operator } from "./DotOS";
import { createMainframe, readMainframe, measureLoad, type MainframeState } from "./Mainframe";
import type { RecordGame } from "./EventStandings";
import { cases, type Scenario } from "../../shared/defense";
import { createIncident, incidentCommand, record as audit, report, seedFor, tickIncident } from "./Incident";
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
  // Stored with the shared machine, never exposed in the client-side cluster.
  defense?: { initialChecks: boolean[]; operators: Operator[] };
}
export function idle(): Blackout {
  return { phase: "idle", runId: "", startedAt: 0, endsAt: 0, scored: false, results: [] };
}

const privateLoad = measureLoad([{ floor: 0, connected: true, usingComputer: true }]);

export function updateSession(s: Session, now: number) {
  if (s.cluster.incident && s.time === null) {
    while (s.machine.sampledAt + 1000 <= now) {
      const at = s.machine.sampledAt + 1000;
      advanceCluster(s.cluster, s.os, s.machine, at);
      advanceSystem(s.machine, s.os, at, privateLoad);
      tickIncident(s);
    }
  } else if (s.time === null && now >= s.machine.sampledAt + 1000) {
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

function defenseObjectives(team: Session) {
  const initial = team.defense?.initialChecks;
  if (!initial) return;
  // Each scenario starts with different faults. Only count repairs it needed,
  // plus finding and containing the source and verifying live service.
  const checks = recoveryChecks(team.cluster, team.os).filter((_, i) => !initial[i]);
  checks.push(team.cluster.incident!.containedAt !== undefined, team.time !== null);
  return { completed: checks.filter(Boolean).length, total: checks.length };
}

export class BlackoutRace {
  constructor(private readonly awardUnicorn?: (profileId: string) => boolean) {}

  view = idle();
  entries = new Map<string, Session>();
  get active() {
    return blackoutActive(this.view);
  }
  get deadline() {
    return this.view.phase === "running" ? this.view.endsAt : 0;
  }

  get team() {
    return this.view.scenario ? this.entries.get("team") : undefined;
  }
  session(id: string) {
    return this.team ?? this.entries.get(id);
  }

  advance(now: number) {
    const s = this.team;
    if (!s || !s.cluster.incident) return;
    updateSession(s, Math.min(now, this.view.endsAt));
  }

  host(input: HostBlackout, now: number, record: RecordGame, nextId: () => string) {
    const b = this.view;
    if (input.action === "trigger-blackout") {
      if (this.active) return false;
      if (
        input.scenario !== undefined &&
        (typeof input.scenario !== "string" ||
          (input.scenario !== "random" && !Object.hasOwn(cases, input.scenario)))
      )
        return false;
      this.entries.clear();
      const runId = nextId();
      const options = Object.keys(cases) as Scenario[];
      const scenario = input.scenario === "random" ? options[seedFor(runId) % options.length] : input.scenario;
      this.view = { ...idle(), phase: "briefing", runId, startedAt: now, scored: input.scored === true, scenario };
      return true;
    }
    if (!this.active || input.runId !== b.runId) return false;
    if (input.action === "cancel-blackout") {
      this.view = idle();
      this.entries.clear();
      return true;
    }
    if (input.action === "start-blackout" && b.phase === "briefing") {
      this.view = {
        ...b,
        phase: "running",
        startedAt: now,
        endsAt: now + BLACKOUT_MS,
      };
      if (b.scenario) {
        const team = privateSession({ id: "team", name: "This Dot HQ" }, now);
        team.cluster = createIncident(now, b.scenario, seedFor(b.runId));
        team.defense = { initialChecks: recoveryChecks(team.cluster, team.os), operators: [] };
        this.entries.set(team.id, team);
        this.advance(now);
      }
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
    if (this.team) return this.team;
    if (!this.entries.has(actor.id)) this.entries.set(actor.id, privateSession(actor, this.view.startedAt));
    return this.entries.get(actor.id);
  }

  recordOperator(actor: Operator) {
    const operators = this.team?.defense?.operators;
    if (operators && !operators.some(operator => operator.id === actor.id)) operators.push(actor);
  }

  verify(s: Session, now: number) {
    if (this.view.phase !== "running" || s.time !== null || now >= this.view.endsAt) return;
    s.time = Math.max(1, now - this.view.startedAt);
    s.order = 1 + Array.from(this.entries.values()).filter((x) => x.order > 0).length;
  }

  admin(online: Map<string, { name: string; ready: boolean }>): BlackoutAdmin {
    const team = this.team;
    const objectives = team ? defenseObjectives(team) : this.view.objectives;
    const participants = new Map(team?.defense?.operators.map(({ id, name }) => [id, name]));
    const operators = [...new Set([...online.keys(), ...(team ? participants.keys() : this.entries.keys())])].map((id) => {
      const player = online.get(id),
        s = this.session(id);
      return {
        name: player?.name ?? participants.get(id) ?? s!.name,
        online: !!player,
        ready: !!player?.ready,
        time: s?.time ?? null,
        progress: objectives?.completed ?? (s ? progress(s.cluster, s.os) : 0),
        participating: team ? participants.has(id) : undefined,
      };
    });
    return { ...this.view, operators, objectives };
  }

  finish(now: number, record: RecordGame) {
    const b = this.view;
    if (b.phase !== "running") return;
    const team = this.team;
    if (team) {
      this.advance(now);
      const duration = team.time ?? Math.min(now, b.endsAt) - b.startedAt;
      audit(
        team.cluster,
        "HQ",
        team.time ? "Recovery verified · office online" : "Round closed without verification",
      );
      const summary = report(team.cluster, team.time !== null, duration);
      const objectives = defenseObjectives(team);
      const operators = team.defense?.operators ?? [];
      const awards = b.scored && objectives?.completed && operators.length
        ? record("blackout-defense", b.runId, now, true, operators.map(({ id, name }) => ({
            id, profileId: id, name, place: team.time === null ? null : 1,
            score: summary.total, performance: objectives.completed / objectives.total,
            detail: cases[b.scenario!].title + " · " + objectives.completed + "/" + objectives.total + " objectives",
          })))
        : undefined;
      const restored = progress(team.cluster, team.os);
      this.view = {
        ...b,
        phase: "results",
        endsAt: now,
        scored: awards?.scored ?? false,
        report: summary,
        objectives,
        results: (awards?.scored ? operators : [team]).map(({ id, name }) => ({
          name, time: team.time, place: team.time ? 1 : null, progress: restored,
          coins: awards?.coins.get(id) ?? 0,
        })),
      };
      this.entries.clear();
      return;
    }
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
    const winner = rows[0];
    const unicornAwarded = awards.scored && winner?.place === 1 && this.awardUnicorn?.(winner.profileId);
    this.view = {
      ...b,
      phase: "results",
      endsAt: now,
      scored: awards.scored,
      unicornAwarded,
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

/** API sessions see the same service state and a separate bounded scratch volume.
 * Host administration and job submission stay on DOT-9. */
export function shellGuest(os: DotOS, node: unknown) {
  if (node !== "api-01") return os;
  os.apiFiles ??= [];
  return { ...os, appNode: true, files: os.apiFiles, jobs: [], backup: null, catalog: null };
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
  building = os.system,
): DotReply & { verified?: boolean } {
  const cwd = typeof input?.cwd === "string" && /^\/[a-z0-9._/-]{0,95}$/i.test(input.cwd) ? input.cwd : "/work";
  const fail = (text: string) => ({ cwd, input: "", error: true, text });
  if (typeof input?.line !== "string" || !input.line.trim() || input.line.length > DOT_COMMAND_LIMIT)
    return fail("Invalid command.");
  const line = redactConsoleText(input.line.replace(/[\u0000-\u001f]/g, " ").trim());
  if (
    os.phase !== "online" &&
    !/^(?:boot|status|help|hardware|logs|building|partitions|diagnose|whoami|hint)\b/.test(line)
  )
    return fail("OPS " + os.phase + " · use boot after halt.");
  const guest = shellGuest(os, input.node);
  return runShell(cluster, guest, reading, actor, cwd, line, now, (base) => {
    if (
      guest.appNode &&
      /^(?:shutdown|boot|reboot|submit|jobs|backup|restore|find|config|service|hold|release|cancel|output)\b/.test(
        base,
      )
    )
      return fail("This is the booking node. Use connect dot-9 for OPS administration.");
    const operator = redactConsoleText(actor.name);
    const incident = incidentCommand(cluster, operator, base);
    const app = incident ?? operateSoftware(cluster, os, machine, reading, base, hints);
    if (!incident && app && !app.error && /^(queue|deploy|monitor|scale|journal|reconcile)\b/.test(base))
      audit(cluster, operator, app.text);
    const result = app
      ? { ...app, input: line, cwd }
      : runDotCommand(guest, reading, actor, { cwd, line: base }, now, cluster, building);
    if (base.startsWith("service ") && !result.error) audit(cluster, operator, result.text);
    if (base === "ps" || base === "processes") {
      if (guest.appNode) result.text = result.text.split("\n")[0];
      result.text += "\n4100  booking-api     128   root  · " + cluster.release;
      if (worker(cluster, os))
        for (let i = 0; i < cluster.replicas; i++)
          result.text += "\n" + (4101 + i) + "  booking-worker   64   root";
    }
    if (base === "services" && guest.appNode) result.text = "API services";
    if (base === "services" && os.phase === "online")
      result.text +=
        "\nbooking-api   running · PID 4100 · " +
        cluster.release +
        "\nzeus          " +
        (worker(cluster, os) ? "online" : "offline") +
        " · B06";
    if (base === "whoami") result.text = "root · " + redactConsoleText(actor.name) + " · simulated OPS";
    if (base === "help")
      result.text +=
        "\nProduction: cloud · scale · queue · ledger · journal · reconcile · probe · monitor · trace · deploy · releases · verify-live\nFilters: | grep TEXT · head N · tail N · wc -l";
    if (base === "help") result.text += "\nHosts: connect dot-9 · connect api-01 · systemctl status zeus";
    if (base === "help" && cluster.incident) result.text += "\nTeam: incident · role NAME · contain ID";
    return result;
  });
}
