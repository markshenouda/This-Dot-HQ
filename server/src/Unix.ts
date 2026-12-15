import { clusterClock, type Cluster } from "../../shared/blackout";
import type { DotReply } from "../../shared/dotOS";
import { MAINFRAME, redactConsoleText, type MainframeView } from "../../shared/mainframe";
import { fileCommand, filesystem, resolvePath } from "./DotFiles";
import type { DotOS, Operator } from "./DotOS";
import { compatible, worker } from "./Operations";

const filters = ["grep", "head", "tail", "wc", "sort", "uniq"];
// Tokenize only the virtual shell's grammar. No expansion, host paths or subprocesses.
function parse(line: string) {
  const commands: string[][] = [[]];
  let word = "",
    quoted = "",
    escaped = false,
    pending = false;
  const push = () => {
    if (pending) commands.at(-1)!.push(word);
    word = "";
    pending = false;
  };
  let redirect = "",
    target = "";
  for (const ch of line) {
    if (escaped) {
      word += ch;
      pending = true;
      escaped = false;
    } else if (ch === "\\" && quoted !== "'") escaped = true;
    else if (quoted) {
      if (ch === quoted) quoted = "";
      else word += ch;
    } else if (ch === '"' || ch === "'") {
      quoted = ch;
      pending = true;
    } else if (ch === "|") {
      if (redirect) return;
      push();
      commands.push([]);
    } else if (ch === ">") {
      if (redirect && (redirect === ">>" || pending || commands.at(-1)!.length)) return;
      push();
      if (!redirect) commands.push([]);
      redirect += ">";
    } else if (/\s/.test(ch)) push();
    else {
      word += ch;
      pending = true;
    }
  }
  push();
  if (redirect) {
    const out = commands.pop()!;
    if (out.length !== 1 || !out[0]) return;
    target = out[0];
  }
  if (
    escaped ||
    quoted ||
    commands.length > 6 ||
    commands.some((args, i) => !args[0] || (i && !filters.includes(args[0])))
  )
    return;
  return { commands, target, redirect };
}

function filter(args: string[], text: string) {
  const [name, ...opts] = args;
  let rows = text ? text.split("\n") : [];
  if (name === "grep") {
    const pattern = opts.at(-1);
    const flags = opts.slice(0, -1);
    if (!pattern || flags.some((f) => !/^-[invcF]+$/.test(f))) return;
    const has = (key: string) => flags.join("").includes(key);
    const norm = (v: string) => (has("i") ? v.toLowerCase() : v);
    rows = rows.flatMap((row, i) =>
      norm(row).includes(norm(pattern)) !== has("v") ? [has("n") ? i + 1 + ":" + row : row] : [],
    );
    if (has("c")) return String(rows.length);
  } else if (name === "head" || name === "tail") {
    const n = opts.join(" ").match(/^(?:-n\s*|-)?(\d{1,4})$/);
    if (opts.length && !n) return;
    const count = n ? Number(n[1]) : 10;
    rows = name === "head" ? rows.slice(0, count) : rows.slice(Math.max(0, rows.length - count));
  } else if (name === "wc") {
    if (opts.length !== 1 || !["-l", "-w", "-c"].includes(opts[0])) return;
    return String(
      opts[0] === "-l"
        ? rows.length
        : opts[0] === "-w"
          ? (text.match(/\S+/g) ?? []).length
          : new TextEncoder().encode(text).length,
    );
  } else if (name === "sort") {
    if (opts.some((s) => !/^-[run]+$/.test(s))) return;
    const flags = opts.join("");
    rows.sort(flags.includes("n") ? (a, b) => parseFloat(a) - parseFloat(b) : undefined);
    if (flags.includes("r")) rows.reverse();
    if (flags.includes("u")) rows = [...new Set(rows)];
  } else if (name === "uniq") {
    if (opts.length && opts.join("") !== "-c") return;
    const out: string[] = [];
    for (let i = 0; i < rows.length; ) {
      const start = i++;
      while (i < rows.length && rows[i] === rows[start]) i++;
      out.push((opts.length ? i - start + " " : "") + rows[start]);
    }
    rows = out;
  }
  return rows.join("\n");
}

export function runShell(
  c: Cluster,
  os: DotOS,
  m: MainframeView,
  actor: Operator,
  cwd: string,
  line: string,
  now: number,
  dispatch: (base: string) => DotReply & { verified?: boolean },
): DotReply & { verified?: boolean } {
  const reply = (text: string, error = false): DotReply => ({
    input: line,
    cwd,
    text: redactConsoleText(text),
    error,
  });
  const fail = (text: string) => reply(text, true);
  const parsed = parse(line);
  if (!parsed) return fail("Syntax error. Check quotes, pipes and the output path.");
  const { commands, target, redirect } = parsed;
  const [[name, ...args], ...pipes] = commands;
  if (pipes.some((args) => filter(args, "") === undefined)) return fail("Invalid pipeline options.");
  const path = (p: string) => resolvePath(cwd, p);
  function source(): DotReply & { verified?: boolean } {
    if (name === "echo") return reply(args.join(" "));
    if (name === "hostname") return reply(os.appNode ? "api-01" : "dot-9");
    if (name === "date") return reply(clusterClock(c) + " UTC");
    if (name === "ps") return dispatch("ps");
    if (name === "top" || name === "htop") {
      const procs = dispatch("ps");
      return {
        ...procs,
        stream: "top",
        text: "CPU " + m.cpuPercent + "%   RAM " + m.usedMiB + " MiB   Queue " + c.queue + "\n" + procs.text,
      };
    }
    if (name === "free")
      return reply(
        "          total   used   free\nMem (MiB) " + [m.memoryMiB, m.usedMiB, m.memoryMiB - m.usedMiB].join("  "),
      );
    if (name === "df")
      return reply(
        "Filesystem  Size   Used   Avail  Mounted on\njournal     " +
          [MAINFRAME.diskMiB, m.diskUsedMiB, MAINFRAME.diskMiB - m.diskUsedMiB]
            .map((n) => (args.includes("-h") ? (n / 1024).toFixed(1) + "G" : n + "M"))
            .join("  ") +
          "  /work",
      );
    if (name === "systemctl") {
      const [action, service] = args;
      const unit = service?.replace(/\.service$/, "");
      if (!action || action === "list-units") return dispatch("services");
      if (action === "status" && unit === "zeus") {
        const online = worker(c, os);
        const h = c.cabinet;
        return reply(
          [
            "● zeus.service - DOT-9 booking worker (B06)",
            "   Status: " + (online ? "ONLINE" : "OFFLINE"),
            "     Feed: " + (h.isolated ? "isolated" : "connected"),
            "  Control: " + (h.trip ? "tripped" : "ready"),
            "  Spooler: " + (os.services.spooler ? "running" : "stopped"),
          ].join("\n"),
        );
      }
      if (action === "status" && unit === "booking-api") {
        const bad =
          !compatible(c, "mobile") ||
          !compatible(c, "web") ||
          c.cabinet.trip ||
          c.cabinet.drive !== "ready" ||
          c.paused ||
          c.queue ||
          c.cabinet.isolated ||
          c.cabinet.powerOff ||
          !os.services.spooler;
        return reply(
          "● booking-api.service\n   Active: active (running)\n Main PID: 4100   Build: " +
            c.release +
            "\n   Health: " +
            (bad ? "DEGRADED" : "OK") +
            "\n  Pending: " +
            c.queue +
            "\n" +
            c.logs.slice(-3).join("\n"),
        );
      }
      if (action === "status" && unit && Object.hasOwn(os.services, unit)) {
        const pid = os.services[unit as keyof typeof os.services];
        return reply(unit + ".service\nActive: " + (pid ? "active (running) · PID " + pid : "inactive"));
      }
      if (unit && ["start", "stop", "restart"].includes(action)) return dispatch("service " + unit + " " + action);
      return fail("Usage: systemctl status UNIT · systemctl start|stop|restart spooler|archive|catalog");
    }
    if (["ls", "tree", "less", "find"].includes(name) || filters.includes(name) || name === "journalctl") {
      if (!m.channels) return fail("No active storage channels.");
      const tree = filesystem(os, m, c);
      if (name === "ls") {
        const flags = args.filter((x) => x.startsWith("-"));
        if (flags.some((f) => !/^-[alhA]+$/.test(f))) return fail("ls: supported flags -lah");
        const dir = path(args.find((x) => !x.startsWith("-")) ?? ".");
        const listing = dispatch("ls " + dir);
        if (listing.error || !flags.join("").includes("l")) return listing;
        const items =
          tree.get(dir) === null
            ? [...tree.keys()]
                .filter((p) => p.slice(0, p.lastIndexOf("/")) === (dir === "/" ? "" : dir) && p !== "/")
                .sort()
            : [dir];
        return reply(
          items
            .map((p) => {
              const text = tree.get(p),
                owner = os.files.find((f) => f.path === p)?.owner.name ?? "root";
              return (
                (text === null ? "drwxr-xr-x" : p.startsWith("/work/") ? "-rw-r--r--" : "-r--r--r--") +
                " " +
                owner +
                " " +
                String(text?.length ?? 0).padStart(5) +
                " " +
                p.split("/").pop()
              );
            })
            .join("\n"),
        );
      }
      if (name === "tree" || name === "find") {
        if (name === "find" && args.length === 1 && !args[0].includes("/") && args[0] !== ".")
          return dispatch("find " + args[0]);
        const root = path(args[0] ?? ".");
        if (!tree.has(root)) return fail(name + ": no such directory");
        const pattern = args.indexOf("-name");
        const needle = pattern < 0 ? "" : (args[pattern + 1]?.replaceAll("*", "") ?? "");
        return reply(
          [...tree.keys()]
            .filter((p) => (p === root || p.startsWith(root === "/" ? root : root + "/")) && p.includes(needle))
            .map((p) =>
              name === "tree" && p !== root
                ? "  ".repeat(Math.max(0, p.slice(root.length).split("/").length - 2)) + "└─ " + p.split("/").pop()
                : p,
            )
            .join("\n"),
        );
      }
      const following = ["tail", "journalctl"].includes(name) && args.includes("-f");
      const opts = following ? args.filter((a) => a !== "-f") : [...args];
      let file = "";
      if (name === "journalctl") {
        const unit = opts.indexOf("-u");
        if (unit !== -1 && !/^booking-api(\.service)?$/.test(opts[unit + 1]))
          return fail("No entries for this unit.");
        file = unit < 0 ? "/log/system" : "/log/bookings";
        if (unit !== -1) opts.splice(unit, 2);
      } else file = path(opts.pop() ?? "");
      const contents = tree.get(file);
      if (contents == null) return fail(name + ": " + file + ": no such file");
      const result =
        name === "less" ? contents : filter([name === "journalctl" ? "tail" : name, ...opts], contents);
      if (result === undefined) return fail(name + ": check options and filename");
      const output = reply(result);
      if (following) {
        if (redirect || pipes.length > 1) return fail("Live follow supports one grep filter.");
        if (pipes.length) {
          const [cmd, ...options] = pipes[0];
          if (cmd !== "grep" || !(options.length === 1 || (options.length === 2 && options[0] === "-i")))
            return fail("Use grep [-i] TEXT with a live log.");
          output.match = { value: options.at(-1)!, insensitive: options.length === 2 };
        }
        if (["/log/bookings", "/var/log/booking-api.log"].includes(file)) output.stream = "bookings";
        else if (["/log/system", "/var/log/syslog"].includes(file)) output.stream = "system";
        else return fail("Follow booking-api.log or syslog.");
      }
      return output;
    }
    return dispatch([name, ...args].join(" "));
  }
  const result = source();
  if (result.error) return { ...result, input: line };
  for (const args of pipes) {
    const text = filter(args, result.text);
    if (text === undefined) return fail(args[0] + ": invalid arguments");
    result.text = text;
  }
  if (redirect) {
    const saved = fileCommand(
      os,
      m,
      actor,
      now,
      cwd,
      redirect === ">>" ? "append" : "write",
      [target, result.text],
      c,
    );
    if ("error" in saved && saved.error) return fail(saved.text);
    result.text = "";
  }
  return { ...result, input: line, text: redactConsoleText(result.text) };
}
