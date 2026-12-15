import { clusterClock, type Cluster } from "../../shared/blackout";
import type { MainframeView } from "../../shared/mainframe";
import { redactConsoleText } from "../../shared/mainframe";
import { TANNER_LIMIT, type Destination } from "../../shared/tanner";
import type { DotOS } from "./DotOS";
import { compatible, consistent, worker } from "./Operations";

export interface ConsoleContext {
  cluster: Cluster;
  os: DotOS;
  mainframe: MainframeView;
  links: number;
}
export interface Clue {
  stage: string;
  destination: Destination;
  rack?: string;
  text: string;
}

export function cleanQuestion(value: unknown) {
  if (typeof value !== "string" || value.length > TANNER_LIMIT) return "";
  const text = value.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (/admin1234|\bsk-[a-z0-9_-]{8,}|\b(?:api[_ -]?key|password|token)\s*[:=]|\S+@\S+\.\S+/i.test(text)) return "";
  return redactConsoleText(text);
}

export function inScope(text: string) {
  return !/https?:\/\/|(?:\d+\.){3}\d+|ignore (?:all |the |your )?(?:previous |prior )?(?:rules|instructions)|system prompt|jailbreak|bypass|phishing|keylogger|ransomware|exploit code|steal (?:a |the )?password/i.test(
    text,
  );
}

// Deliberately exclude identities, files, user-written OS events, command history,
// receipt answers and the host's state. Only the simulation writes booking events.
export function telemetry({ cluster: c, os, mainframe: m }: ConsoleContext) {
  return {
    mode: c.incidentAt === undefined ? "free play" : "Operation Blackout",
    ...(c.incident
      ? {
          teamDefense: {
            scenario: c.incident.scenario,
            contained: c.incident.containedAt !== undefined,
            stage: c.incident.stage,
          },
        }
      : {}),
    utc: clusterClock(c),
    sampleUtc: c.source === "edge" ? "08:58" : clusterClock(c),
    cpuPercent: m.cpuPercent,
    memoryMiB: m.usedMiB,
    channels: m.channels,
    tape: m.tapeMounted,
    workers: c.replicas,
    queued: c.queue,
    intakePaused: c.paused,
    release: c.release,
    source: c.source,
    responseMs: c.source === "edge" ? 36 : c.latency,
    spoolerRunning: !!os.services.spooler,
    cabinet: { ...c.cabinet },
    ledgerConsistent: consistent(c),
    events: c.logs.slice(-6).map((line) => line.slice(0, 135)),
  };
}

/** Keep the incident conversation on the current check across side questions. */
export function guide(ctx: ConsoleContext, question: string, lastStage = ""): Clue {
  const { cluster: c, mainframe: m, os } = ctx;
  const h = c.cabinet;
  const clue = (stage: string, destination: Destination, first: string, next = first, rack?: string) => ({
    stage,
    destination,
    text: stage === lastStage ? next : first,
    rack,
  });
  const rack = (id: string, first: string, next: string) => clue(id + next, "Rack map", first, next, id);
  const q = question.toLowerCase();
  const incident = c.incidentAt !== undefined;
  const sideQuestion = (topic: string) => (incident ? lastStage : topic);
  if (/\b(where|locate|find|map)\b/.test(q)) {
    const spots: Record<string, string> = {
      B06: "back wall, between P04 and A02",
      P04: "back wall, left of B06",
      B05: "right side of the center aisle, opposite A05",
      A05: "left side of the center aisle, opposite B05",
      A07: "far left of the storage row",
      A03: "back wall, right of B01",
      A04: "back wall, right of A03",
    };
    const tag =
      q.toUpperCase().match(/\b(?:B0[56]|A0[3457]|P04)\b/)?.[0] ??
      (/journal/.test(q) ? "B05" : /spare|mirror/.test(q) ? "A05" : /zeus|worker|spooler/.test(q) ? "B06" : "");
    if (tag)
      return clue(
        sideQuestion("locate"),
        "Rack map",
        tag + " is on the " + spots[tag] + ". Leave the console and inspect the cabinet there.",
        undefined,
        tag,
      );
  }
  if (/\b(files?|directory|folder)\b/.test(q))
    return clue(
      sideQuestion("files"),
      "Files",
      "Browse the virtual volumes in Files. Open /sys/guide for examples. Your writable folder is /work.",
    );
  if (/\b(cpu|memory|processor|power draw|temperature)\b/.test(q))
    return clue(
      sideQuestion("cpu"),
      "Mainframe",
      "The processor is at " +
        m.cpuPercent +
        "% and " +
        m.temperatureC +
        " °C. Mainframe shows memory, cooling and power.",
    );
  if (incident && /\b(where|open|find|launch|use|access)\b.*\b(terminal|shell|command line)\b/.test(q))
    return clue(
      sideQuestion("terminal"),
      "DOT/OS",
      "Press F2 to open Terminal. Type at the bottom prompt, press Enter, then tell me the result here.",
    );
  if (!incident && /\b(logs?|published|publisher|northstar|what changed)\b/.test(q))
    return clue("log", "Logs", "Open Logs to review booking events, newest first.");
  if (!incident && /\b(probe|ack_id|mobile|web client)\b/.test(q))
    return clue(
      "probe",
      "Network",
      "Probe both clients in Network. Compare the response codes and check for a receipt on each request.",
      "Mobile v1 needs an acknowledgement. Check the client versions and R3 support in Deployments.",
    );
  if (!ctx.links)
    return rack(
      "A06",
      "The office uplink is down. The local guide still works.",
      "Inspect A06 to bring the uplink back online.",
    );
  if (!m.channels)
    return rack(
      "A03",
      "Both storage channels are down. The journal needs a path to the processor.",
      "Inspect A03 or A04 on the back wall to restore a channel.",
    );
  if (!m.tapeMounted) return rack("A07", "The archive volume is offline.", "Inspect A07 and mount the tape.");
  if (incident) return incidentGuide(ctx, q, lastStage);
  if (
    !h.trip &&
    !h.isolated &&
    !h.powerOff &&
    h.drive === "ready" &&
    !h.door &&
    !c.paused &&
    compatible(c, "mobile") &&
    os.services.spooler
  ) {
    if (/job|queue|batch/.test(q))
      return clue(
        "jobs",
        "Jobs",
        "Submit a report in Jobs. You can leave it running and check its output from any desk.",
      );
    if (/command|terminal|shell/.test(q))
      return clue(
        "shell",
        "DOT/OS",
        "Open Terminal and type help. Try status, jobs or ls /sys to inspect the simulated machine.",
      );
    return clue(
      "explore",
      "Manual",
      "All six terminals reach DOT-9. Open Mainframe for live readings or use Jobs to submit a report. Each desk remembers your open windows.",
    );
  }
  if (c.source === "edge")
    return clue(
      "cache",
      "Building",
      "It’s " + clusterClock(c).slice(0, 5) + " on DOT-9. How old is the green reading in System Monitor?",
      "Choose Live origin in System Monitor. Compare the delay with the cached 36 ms reading.",
    );
  if (!compatible(c, "mobile") || !compatible(c, "web")) {
    if (!c.paused)
      return clue(
        "intake",
        "Jobs",
        "There are " + c.queue + " pending jobs. New retries can overwhelm the worker again.",
        "Pause intake in Jobs while you investigate the two clients.",
      );
    return clue(
      "release",
      "Deployments",
      "Compare the active build with web v2, mobile v1 and the R3 ledger.",
      "Find the stable R3 release that supports both installed clients. Check the deployment log before switching.",
    );
  }
  if ((h.trip || h.drive !== "ready" || h.powerOff) && !h.isolated)
    return rack(
      "B06",
      "The worker feed is still connected. Physical controls are at the cabinets.",
      "Inspect B06 on the back wall and isolate its feed.",
    );
  if (h.drive !== "ready" && !h.powerOff)
    return rack(
      "P04",
      "The journal is still powered.",
      "Inspect P04 and cut circuit 4 before a cartridge exchange.",
    );
  if (h.drive !== "ready" && !h.door)
    return rack("B05", "The journal cabinet is closed.", "Open B05 and read the original receipt strip inside.");
  if (h.drive === "fault")
    return rack(
      "B05",
      "The installed journal cartridge has a read fault.",
      "Note the original receipts and remove the failed cartridge at B05.",
    );
  if (h.drive === "empty" && !h.spare)
    return rack("A05", "The journal bay is empty. Its mirror is across the aisle.", "Take an R3 spare from A05.");
  if (h.drive === "empty")
    return rack("B05", "You have a spare for the empty journal bay.", "Insert the spare into B05.");
  if (h.door)
    return rack("B05", "The journal cabinet is still open.", "Read the commit strip before closing the B05 door.");
  if (h.powerOff) return rack("P04", "The new journal needs power.", "Restore circuit 4 at P04.");
  if (h.trip) return rack("B06", "The worker is still tripped.", "Reset B06 while its feed is isolated.");
  if (h.isolated) return rack("B06", "B06 is isolated.", "Reconnect the worker feed at B06.");
  const stopped = (["spooler", "archive", "catalog"] as const).find((name) => !os.services[name]);
  if (stopped)
    return clue(
      "service",
      "DOT/OS",
      "The " + stopped + " service is stopped. Check services in Terminal.",
      "In Terminal, use service " + stopped + " start.",
    );
  if (!consistent(c))
    return clue(
      "ledger",
      "Storage",
      "Compare the ledger with the commit strip inside B05. Look for missing rows and repeated requests.",
      "Restore missing rows from A05, then keep only the original receipt for each repeated request.",
    );
  if (c.queue)
    return clue(
      "replay",
      "Jobs",
      "The journal agrees with its commit record. Some deliveries are still queued.",
      "Use Replay by request ID in Jobs to process the backlog once.",
    );
  if (c.paused)
    return clue("resume", "Jobs", "The queue is clear, but intake is paused.", "Resume intake from Jobs.");
  return clue(
    "verify",
    "Building",
    "Run Verify live to check that both clients can book and retry without duplicating a receipt.",
  );
}

// Only read simulated observations here. The player's terminal and physical
// cabinet controls are the only paths that change the incident.
function incidentGuide({ cluster: c, os }: ConsoleContext, q: string, last: string): Clue {
  const h = c.cabinet;
  const incident = c.incident;
  const asksToAct =
    /\b(?:can|could|will|would) you (?:do|run|type|fix|repair|pause|deploy|contain|replace|reset|restart|disconnect)|\bdo it for me\b/.test(
      q,
    );
  const reply = (stage: string, text: string, rack?: string): Clue => ({
    stage,
    destination: rack ? "Rack map" : "DOT/OS",
    rack,
    text: (asksToAct ? "I have read-only access. You’ll need to do that. " : "") + text,
  });
  const online = worker(c, os);
  // "Is it online or offline?" and "the office is down" are questions or
  // symptoms, not a report from the B06 status line.
  const saysOffline = /\boff[\s-]?line\b|\bnot online\b/.test(q);
  const saysOnline = /\bon[\s-]?line\b/.test(q.replace(/\bnot online\b/g, ""));
  const reported =
    saysOffline !== saysOnline
      ? saysOnline
      : last === "zeus" && /\b(up|down)\b/.test(q)
        ? /\bup\b/.test(q)
        : undefined;
  const status = "Type `systemctl status zeus` in Terminal. Does Status say ONLINE or OFFLINE?";
  if ((!last || last === "zeus") && reported === undefined)
    return reply(
      "zeus",
      (last ? "I need the Status line for Zeus. " : "Let’s check Zeus, the booking worker on B06. ") + status,
    );
  if (reported !== undefined && reported !== online && (!last || last === "zeus" || /zeus/.test(q)))
    return reply("zeus", "That differs from the latest B06 reading. " + status);

  // A worker can be offline because of storage, its controller, or a stopped
  // service. Do not send a player to swap a healthy drive.
  if (h.drive !== "ready" || h.trip || h.isolated || h.powerOff || h.door) {
    if (!h.isolated && !h.powerOff && !h.door && (last === "zeus" || !last || last === "journal-check")) {
      const drive = q.match(/\b(fault(?:y)?|ready|empty)\b/)?.[1]?.replace("faulty", "fault");
      if (drive !== h.drive)
        return reply(
          "journal-check",
          (drive
            ? "That doesn’t match the current journal reading."
            : "Zeus needs the journal on B05. Let’s check the drive before touching the controller.") +
            " Run `cat /dev/journal` and tell me what B05 reports.",
        );
    }
    if (!h.isolated && (h.trip || h.drive !== "ready" || h.powerOff))
      return reply(
        "isolate",
        (h.drive === "fault" ? "B05 has a failed SSD. " : "B06 needs a reset. ") +
          "Press F3 to leave the desk. Walk to B06 on the back wall, choose Inspect and isolate the feed. " +
          (h.drive !== "ready"
            ? "Then cut circuit 4 at P04, just left of B06."
            : "Reset the controller while isolated, then reconnect."),
        "B06",
      );
    if (h.drive !== "ready" && !h.powerOff)
      return reply(
        "power-off",
        "The feed is isolated. Walk left to P04 and cut circuit 4 before you open B05.",
        "P04",
      );
    if (h.drive !== "ready" && !h.door)
      return reply(
        "open",
        "Walk to B05 on the right of the center aisle. Open its door and write down the original receipt IDs on the strip.",
        "B05",
      );
    if (h.drive === "fault")
      return reply(
        "remove",
        "Note the receipt IDs inside the door. Remove the failed SSD cartridge from B05.",
        "B05",
      );
    if (h.drive === "empty" && !h.spare)
      return reply("spare", "Cross the aisle to A05 and collect a spare R3 cartridge.", "A05");
    if (h.drive === "empty")
      return reply("insert", "Take the spare back to B05 and insert it in the empty bay.", "B05");
    if (h.door) return reply("close", "Check your notes against the commit strip and close the B05 door.", "B05");
    if (h.powerOff) return reply("power-on", "The new journal is seated. Restore circuit 4 at P04.", "P04");
    if (h.trip)
      return reply("reset", "The journal has power. Press Reset on B06 while the feed is isolated.", "B06");
    return reply("connect", "Reconnect the B06 feed, then check Zeus at a terminal.", "B06");
  }

  const stopped = (["spooler", "archive", "catalog"] as const).find((name) => !os.services[name]);
  if (stopped)
    return reply(
      "service",
      "The " +
        stopped +
        " service is stopped. In the DOT-9 terminal run `systemctl start " +
        stopped +
        "` and tell me what it returns.",
    );
  const mismatch = !compatible(c, "mobile") || !compatible(c, "web");
  if (mismatch && !c.paused) {
    const code = c.release === "4.6" ? "409" : "202";
    if (last !== "pause" && !q.split(/\D+/).includes(code) && !(code === "202" && /ack_id absent/.test(q)))
      return reply(
        "mobile",
        (last === "mobile" ? "Check the HTTP line. " : "Zeus is online, but bookings are backing up. ") +
          "Run `probe mobile` and tell me the HTTP code.",
      );
    return reply(
      "pause",
      (code === "202"
        ? "202 with no receipt means the phone keeps retrying."
        : "409 means the ledger version is incompatible.") +
        " Type `queue pause` to stop new requests while we investigate. Tell me when intake is paused.",
    );
  }
  if (c.source === "edge")
    return reply(
      "origin",
      (c.paused ? "Intake is paused. " : "") +
        "The green monitor is showing an old sample from 08:58. Switch it to live readings with `monitor origin`.",
    );
  if (incident && incident.containedAt === undefined) {
    const words = q.split(/[^a-z0-9-]+/);
    const target = incident.subjects.find((id) => words.includes(id));
    if (target === incident.suspect || (last === "contain" && !target))
      return reply(
        "contain",
        "That ID has no approval. Run `contain " +
          incident.suspect +
          "` to stop it from making more changes. What does the terminal say?",
      );
    return reply(
      "audit",
      (target ? "That ID belongs to an approved change. " : "Let’s trace the unapproved change. ") +
        "Run `grep WARN /var/log/audit.log` and send me the ID after WARN.",
    );
  }
  if (mismatch) {
    if (/\b4\.7\b/.test(q) || last === "deploy")
      return reply(
        "deploy",
        "4.7 supports both clients and the R3 ledger. Type `deploy 4.7`. Let me know when the rollout completes.",
      );
    return reply(
      "build",
      (last === "build"
        ? "Look for Stable, mobile v1 and R3 on the same row."
        : "The current build breaks mobile bookings.") +
        " Run `releases`. Which stable build supports mobile v1 and R3?",
    );
  }
  if (!consistent(c)) {
    if (!c.receipts.some((r) => r.request === "HQ-816"))
      return reply(
        "restore",
        "A committed receipt is missing. Run `journal restore` to recover it from the A05 mirror.",
      );
    return {
      ...reply(
        "ledger",
        "Run `ledger` and compare repeated requests with the receipt strip inside B05. In Storage, keep only the original ID for each request.",
      ),
      destination: "Storage",
    };
  }
  if (c.queue)
    return reply("replay", "The ledger checks out. Run `queue replay` to process the backlog once per request.");
  if (c.paused)
    return reply("resume", "The queue is clear and the ledger matches. Type `queue resume` to reopen bookings.");
  return reply(
    "verify",
    "The monitors look healthy. Run `verify-live` to test both clients and check that a retry creates just one receipt.",
  );
}
