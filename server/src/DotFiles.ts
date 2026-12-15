import { clusterClock, type Cluster } from "../../shared/blackout";
import { MAINFRAME, type MainframeView } from "../../shared/mainframe";
import { hardwareReport, MAX_FILES, MAX_TEXT, processes, type DotFile, type DotOS, type Operator } from "./DotOS";

export const MANUAL = [
  "DOT/OS   Operator reference",
  "status   uptime   whoami   hardware   diagnose   network   volumes   partitions",
  "building   ps   memory   services   service NAME start|stop|restart",
  "jobs   submit report|verify|backup|index|update [delay in seconds]",
  "hold ID   release ID   cancel ID   output ID   logs   config slots N",
  "pwd   cd PATH   ls [PATH]   cat FILE   mkdir DIR   rm PATH",
  "write FILE TEXT   append FILE TEXT   cp FROM TO   backup   restore FILE   find NAME",
  "shutdown confirm   boot   reboot confirm   clear",
  "ls -la /var/log   tail -f /var/log/booking-api.log   grep WARN /var/log/audit.log",
  "systemctl status zeus   systemctl status booking-api   journalctl -u booking-api -f   top   df -h   free -m",
  "Read /sys/guide for a guided session. Use ↑ ↓ for history, Tab to complete.",
].join("\n");

const GUIDE = [
  "WORK is visible to all operators. Only the owner may change a file.",
  "Try these commands in order",
  "  cd /work",
  "  write note Backup completed",
  "  cat note",
  "  submit backup",
  "  jobs",
  "After completion, check /tape and read output ID.",
  "Restore your own files with restore /work/note.",
  "Submit index to rebuild the searchable path catalog.",
  "Submit update to stage DOT/OS 1.1 and enable a third worker after reboot.",
  "Shutdown and reboot affect the shared OPS partition. Jobs resume after boot.",
  "Use building to inspect the board, DotNet, elevator, access and announcements.",
  "All elevator stops remain online during a blackout. DotNet reads a saved snapshot.",
].join("\n");

export function resolvePath(cwd: string, input: string): string {
  const names: string[] = [];
  for (const part of (input.startsWith("/") ? input : cwd + "/" + input).split("/")) {
    if (part === "..") names.pop();
    else if (part && part !== ".") names.push(part);
  }
  return "/" + names.join("/");
}

const parent = (path: string) => path.slice(0, path.lastIndexOf("/")) || "/";

export function systemLog(os: DotOS, cluster?:Cluster) {
  return os.events.map((e) => (cluster ? clusterClock(cluster,e.at) : new Date(e.at).toISOString().slice(11, 19)) + "  " + e.text).join("\n");
}

export function volumes(os: DotOS, machine: MainframeView) {
  return [
    "SYS    /sys     ro    DOT/OS " + os.release,
    `WORK   /work    rw    ${os.files.length}/${MAX_FILES} entries   ${machine.diskUsedMiB}/${MAINFRAME.diskMiB} MiB on disk`,
    `TAPE   /tape    ro    ${!machine.tapeMounted ? "offline" : os.backup ? os.backup.length + " saved entries" : "no snapshot"}`,
    "SPOOL  /spool   ro    " + os.jobs.filter((j) => j.output).length + " reports",
  ].join("\n");
}

/** Everything, including the device and process trees, is virtual. The shell
 * never opens a host file or runs a host command. */
export function filesystem(os: DotOS, machine: MainframeView, cluster?: Cluster) {
  const tree = new Map<string, string | null>();
  for (const dir of ["/", "/sys", "/etc", "/dev", "/proc", "/log", "/spool", "/tape", "/work"]) tree.set(dir, null);
  tree.set("/sys/guide", GUIDE);
  tree.set("/etc/hostname",os.appNode ? "api-01" : "dot-9");
  tree.set("/sys/help", MANUAL);
  tree.set("/sys/version", `DOT/OS ${os.release} · OPS on DOT-9`);
  tree.set("/etc/scheduler.conf", `slots=${os.slots}\npolicy=FIFO\nqueue_limit=8`);
  tree.set("/dev/hardware", hardwareReport(machine));
  tree.set("/dev/volumes", volumes(os, machine));
  tree.set("/log/system", systemLog(os,cluster));
  if (cluster) {
    tree.set("/var",null);
    tree.set("/var/log",null);
    tree.set("/var/log/syslog",systemLog(os,cluster));
    tree.set("/var/log/booking-api.log",cluster.logs.join("\n"));
    tree.set("/var/log/audit.log",cluster.incident?.audit.join("\n") ?? cluster.logs.filter(row=>row.includes("deploy")).join("\n"));
    tree.set("/log/bookings",cluster.logs.join("\n"));
    tree.set("/etc/booking.conf",["build="+cluster.release,"replicas="+cluster.replicas,
      "monitor="+cluster.source,"intake="+(cluster.paused ? "paused" : "open")].join("\n"));
    tree.set("/dev/journal","B05 · " + (cluster.cabinet.powerOff ? "isolated" : cluster.cabinet.drive));
    tree.set("/proc/4100","booking-api · " + cluster.release + " · leader");
    if (!cluster.cabinet.isolated && !cluster.cabinet.trip && os.services.spooler)
      for (let i=0;i<cluster.replicas;i++) tree.set("/proc/"+(4101+i),"booking-worker · queued " + cluster.queue);
  }
  if (!os.appNode) for (const row of processes(os)) tree.set("/proc/" + row.pid, `${row.name} · ${row.owner} · ${row.memory} MiB`);
  for (const j of os.jobs) if (j.output) tree.set("/spool/" + j.id, j.output);
  for (const f of os.files) tree.set(f.path, f.text);
  if (machine.tapeMounted)
    for (const f of os.backup ?? []) tree.set("/tape" + f.path.slice("/work".length), f.text);
  return tree;
}

export function fileCommand(os: DotOS, machine: MainframeView, actor: Operator, at: number,
  cwd: string, verb: string, args: string[], cluster?: Cluster) {
  const tree = filesystem(os, machine, cluster);
  const fail = (text: string) => ({ cwd, text, error: true });
  const ok = (text: string) => ({ cwd, text });
  if (tree.get(cwd) !== null) cwd = "/work";
  const [arg, dest] = args;
  if (verb === "pwd") return ok(cwd);
  if (!machine.channels) return fail("No active storage channels.");
  if (!arg && verb !== "ls" && verb !== "cd") return fail(`${verb} needs a path. See help.`);
  const src = resolvePath(cwd, arg ?? (verb === "cd" ? "/work" : "."));
  if (!machine.tapeMounted && (src === "/tape" || src.startsWith("/tape/") || verb === "restore"))
    return fail("Tape not mounted.");
  if (verb === "cd") return tree.get(src) === null ? { cwd: src, text: "" } : fail("No such directory.");
  if (verb === "cat") {
    const content = tree.get(src);
    return content == null ? fail("No such file. Use ls to list a directory.") : ok(content);
  }
  if (verb === "ls") {
    if (!tree.has(src)) return fail("Path not found.");
    const list = tree.get(src) === null
      ? [...tree.keys()].filter((path) => path !== "/" && parent(path) === src).sort() : [src];
    return ok(list.map((path) => {
      const file = os.files.find((entry) => entry.path === path);
      const content = tree.get(path);
      const name = path.slice(path.lastIndexOf("/") + 1);
      return `${content === null ? "dir " : "file"}  ${(file?.owner.name ?? "SYS").padEnd(12)}  ${name}${content === null ? "/" : ""}`;
    }).join("\n") || "(empty)");
  }
  if (verb === "cp" && (!dest || tree.get(src) == null)) return fail("Usage  cp SOURCE_FILE DESTINATION");
  const path = verb === "cp" ? resolvePath(cwd, dest) : src;
  if (!path.startsWith("/work/")) return fail("Read-only volume. Write under /work.");
  if (path.length > 96 || !path.split("/").slice(2).every((part) => /^[a-z0-9_.-]{1,32}$/i.test(part)))
    return fail("Use letters, digits, dots, underscores and dashes. Limit 32 characters per name.");
  if (tree.get(parent(path)) !== null) return fail("Parent directory missing. Use mkdir first.");
  const entry = os.files.find((f) => f.path === path);
  if (entry && entry.owner.id !== actor.id) return fail("Permission denied. Only the owner can change this entry.");
  if (verb === "rm") {
    if (!entry) return fail("Path not found.");
    if (os.files.some((f) => parent(f.path) === path)) return fail("Directory is not empty.");
    os.files.splice(os.files.indexOf(entry), 1);
    return { cwd: cwd === path ? parent(path) : cwd, text: "Removed " + path };
  }
  if (!entry && os.files.length >= MAX_FILES) return fail("WORK full. Remove an entry first.");
  if (entry?.text === null || (entry && verb === "mkdir")) return fail("Path already exists.");
  let text: DotFile["text"];
  switch (verb) {
    case "mkdir": text = null; break;
    case "write":
    case "append":
      if (!dest) return fail(`Usage  ${verb} FILE TEXT`);
      text = (verb === "append" && entry ? entry.text + "\n" : "") + args.slice(1).join(" ");
      break;
    case "cp": text = tree.get(src)!; break;
    case "restore": {
      if (os.services.archive === null) return fail("Archive service is stopped.");
      const saved = os.backup?.find((file) => file.path === path);
      if (!saved || saved.owner.id !== actor.id) return fail("No backup owned by you at that path.");
      text = saved.text;
      break;
    }
    default: return fail("Unknown file command.");
  }
  if (text !== null && text.length > MAX_TEXT) return fail(`File limit is ${MAX_TEXT} characters.`);
  const file = { path, text, owner: actor, modified: at };
  if (entry) Object.assign(entry, file);
  else os.files.push(file);
  return ok((verb === "restore" ? "Restored " : "Saved ") + path);
}
