import type { Cluster } from "../../shared/blackout";
import { DOT_COMMAND_LIMIT, type DotCommand, type DotProgram, type DotReply } from "../../shared/dotOS";
import { redactConsoleText, type MainframeView } from "../../shared/mainframe";
import {
  beginBoot, dispatch, hardwareReport, logOS, partitionLoad, percent, processes, PROGRAMS,
  SERVICES, submitJob, unfinished, type DotOS, type Operator,
} from "./DotOS";
import { fileCommand, MANUAL, systemLog, volumes } from "./DotFiles";
import { BUILDING_SERVICES, buildingReport, serviceReport } from "./Building";

/** The operator identity, clock and machine readings are supplied by the server.
 * Only a command line and a session-local working directory come from the client. */
export function runDotCommand(os: DotOS, machine: MainframeView, operator: Operator,
  command: DotCommand, now: number, cluster?: Cluster, building = os.system): DotReply {
  const actor = { ...operator, name: redactConsoleText(operator.name) };
  const cwd = typeof command?.cwd === "string" && /^\/[a-z0-9._/-]{0,95}$/i.test(command.cwd)
    && redactConsoleText(command.cwd) === command.cwd ? command.cwd : "/work";
  const raw = command?.line;
  if (typeof raw !== "string" || !raw.trim() || raw.length > DOT_COMMAND_LIMIT)
    return { input: "", cwd, error: true, text: `Enter a command of up to ${DOT_COMMAND_LIMIT} characters.` };
  const input = redactConsoleText(raw.replace(/[\u0000-\u001f\u007f]/g, " ").trim());
  const [name, ...args] = input.split(/\s+/);
  const verb = name.toLowerCase();
  if (verb === "backup") args.unshift("backup");
  const [arg, value] = args;
  const reply = (text: string, error = false): DotReply => ({ cwd, input, text: redactConsoleText(text), error });
  const fail = (text: string) => reply(text, true);
  const audit = (text: string) => {
    logOS(os, now, `OPS   ${actor.name} · ${text}`);
    return reply(text);
  };
  const uptime = Math.max(0, Math.floor((machine.sampledAt - os.bootedAt) / 1000));
  const running = os.jobs.filter(unfinished);
  switch (verb) {
    case "help": case "?": return reply(MANUAL);
    case "whoami": return reply(`${actor.name} · operator · shared OPS partition`);
    case "status": return reply([
      `DOT/OS ${os.release} · ${os.phase.toUpperCase()}${os.updateReady ? " · release 1.1 pending reboot" : ""}`,
      `${processes(os).length} processes · ${running.length} active job${running.length === 1 ? "" : "s"} · ${os.slots} worker slot${os.slots === 1 ? "" : "s"}`,
      `CPU ${machine.cpuPercent}% · ${machine.temperatureC} °C · ${machine.watts} W`,
      building.incident ? "SYSTEM · Blackout · elevators online · priority broadcasts only" : "SYSTEM · all building services live",
    ].join("\n"));
    case "building": return reply(buildingReport(building));
    case "hardware": return reply(hardwareReport(machine));
    case "diagnose": {
      const issues = [];
      if (machine.power !== "mains") issues.push("Power " + machine.power);
      if (machine.throttled) issues.push("Thermal throttling");
      if (machine.channels < 2) issues.push(`${machine.channels}/2 storage channels`);
      if (!machine.tapeMounted) issues.push("Tape not mounted");
      if (machine.pending) issues.push(`${machine.pending} transactions waiting`);
      if (building.incident) issues.push("Blackout\n" + serviceReport(building));
      if (os.phase !== "online") issues.push("OPS " + os.phase);
      else for (const service of SERVICES) if (!os.services[service]) issues.push(service + " stopped");
      return reply(issues.length ? issues.join("\n") : "Power, temperature, storage and services nominal.");
    }
    case "partitions": return reply(`SYSTEM  Protected office workload · ${BUILDING_SERVICES.join(", ")} · ${machine.power}\nOPS     DOT/OS ${os.release} · ${os.phase} · up to 25% of available throughput`);
    case "logs": return reply(systemLog(os,cluster));
    case "boot":
      if (os.phase !== "halted" || machine.power === "offline") return fail("Boot requires a halted partition and available power.");
      beginBoot(os, machine.sampledAt);
      return audit("Initial program load started.");
  }
  if (os.phase !== "online") return fail(os.phase === "halted"
    ? "OPS halted. Type boot to start DOT/OS."
    : `OPS is ${os.phase}. Use status, logs or hardware.`);

  switch (verb) {
    case "reboot": case "shutdown":
      if (arg !== "confirm") return fail(`This pauses shared OPS jobs. Enter ${verb} confirm to proceed.`);
      os.phase = "stopping";
      os.restart = verb === "reboot";
      dispatch(os, now);
      return audit(os.restart ? "Restarting OPS." : "Stopping OPS. Use boot after halt.");
    case "uptime": return reply(`OPS up ${uptime}s · mainframe up ${Math.floor((machine.sampledAt - machine.startedAt) / 1000)}s`);
    case "network": return reply(Object.entries(machine.ports).map(([port, count]) =>
      `${port.padEnd(12)}  ${count} connected`).join("\n") + `\nTotal traffic  ${machine.networkMbps} Mbps`);
    case "volumes": return reply(volumes(os, machine));
    case "memory": return reply(`OPS resident  ${partitionLoad(os).memoryMiB} MiB\nMachine free  ${machine.memoryMiB - machine.usedMiB} MiB`);
    case "processes": case "ps": return reply(["PID   PROCESS           MiB   OWNER", ...processes(os).map((p) =>
      `${String(p.pid).padEnd(6)}${p.name.padEnd(16)}${String(p.memory).padStart(5)}   ${p.owner}`)].join("\n"));
    case "services": return reply(SERVICES.map((service) => {
      const pid = os.services[service];
      return `${service.padEnd(14)}${pid ? "running · PID " + pid : "stopped"}`;
    }).concat(serviceReport(building)).join("\n"));
    case "service": {
      if (BUILDING_SERVICES.some((name) => name === arg?.toLowerCase())) return fail("Protected SYSTEM service. Use building to inspect it.");
      const service = SERVICES.find((s) => s === arg);
      if (!service || !["start", "stop", "restart"].includes(value))
        return fail("Usage  service spooler|archive|catalog start|stop|restart");
      if (value === "start" && os.services[service]) return fail("Service already running.");
      os.services[service] = value === "stop" ? null : os.nextPid++;
      dispatch(os, now);
      return audit(`${service} ${value === "stop" ? "stopped" : "running as PID " + os.services[service]}`);
    }
    case "config": {
      const max = os.release === "1.1" ? 3 : 2;
      if (!arg) return reply(`slots=${os.slots} · maximum ${max} · FIFO`);
      if (arg !== "slots" || !Number.isInteger(Number(value)) || Number(value) < 1 || Number(value) > max)
        return fail(`Usage  config slots 1–${max}`);
      os.slots = Number(value);
      dispatch(os, now);
      return audit(`Worker slots set to ${os.slots}`);
    }
    case "backup": case "submit": {
      const delay = Number(value ?? 0);
      if (!Object.hasOwn(PROGRAMS, arg) || !Number.isInteger(delay) || delay < 0 || delay > 3600 || args.length > 2)
        return fail("Usage  submit report|verify|backup|index|update [delay 0–3600 seconds]");
      const result = submitJob(os, actor, arg as DotProgram, delay, now);
      return result.error ? fail(result.error) : reply(`Job #${result.id} submitted · jobs for progress · output ${result.id} when done`);
    }
    case "jobs": return reply(os.jobs.length ? ["ID    PROGRAM   STATE       DONE   OWNER", ...os.jobs.map((j) =>
      `${String(j.id).padEnd(6)}${j.program.padEnd(10)}${j.status.padEnd(11)}${String(percent(j)).padStart(4)}%   ${j.owner.name}` +
      (j.status === "scheduled" ? ` · in ${Math.ceil((j.readyAt - now) / 1000)}s` : ""))].join("\n") : "Spool empty. Try submit report.");
    case "hold": case "release": case "cancel": case "output": {
      const job = os.jobs.find((j) => j.id === Number(arg?.replace(/^#/, "")));
      if (!job) return fail("Unknown job. Use jobs to list IDs.");
      if (verb === "output") return reply(job.output || `Job #${job.id} · ${job.status} · ${percent(job)}%`);
      if (job.owner.id !== actor.id) return fail("Permission denied. Only the submitter can control this job.");
      if (!unfinished(job)) return fail("Job already closed.");
      if (verb === "release" && job.status !== "held") return fail("Job is not held.");
      job.status = verb === "cancel" ? "cancelled" : verb === "hold" ? "held" : job.readyAt > now ? "scheduled" : "queued";
      dispatch(os, now);
      return audit(`Job #${job.id} ${job.status}`);
    }
    case "find": {
      if (!arg) return fail("Usage  find NAME");
      if (!os.services.catalog) return fail("Catalog service stopped.");
      if (!os.catalog) return fail("Catalog empty. Run submit index first.");
      return reply(os.catalog.filter((name) => name.includes(arg)).join("\n") || "No matches. Run submit index to refresh.");
    }
    case "ls": case "pwd": case "cd": case "mkdir": case "cat":
    case "write": case "append": case "rm": case "cp": case "restore": {
      const result = fileCommand(os, machine, actor, now, cwd, verb, args, cluster);
      return { ...result, input, text: redactConsoleText(result.text) };
    }
    default: return fail("Command not found. Try help.");
  }
}
