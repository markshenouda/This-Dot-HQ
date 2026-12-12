import { clusterClock, type Cluster } from "../../shared/blackout";
import type { MainframeView } from "../../shared/mainframe";
import { redactConsoleText } from "../../shared/mainframe";
import { TANNER_LIMIT, type Destination } from "../../shared/tanner";
import type { DotOS } from "./DotOS";
import { compatible, consistent } from "./Operations";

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
  return !/https?:\/\/|(?:\d+\.){3}\d+|ignore (?:all |the |your )?(?:previous |prior )?(?:rules|instructions)|system prompt|jailbreak|bypass|phishing|keylogger|ransomware|exploit code|steal (?:a |the )?password/i.test(text);
}

// Deliberately exclude identities, files, user-written OS events, command history,
// receipt answers and the host's state. Only the simulation writes booking events.
export function telemetry({ cluster: c, os, mainframe: m }: ConsoleContext) {
  return {
    mode: c.incidentAt === undefined ? "free play" : "Operation Blackout",
    utc: clusterClock(c), sampleUtc: c.source === "edge" ? "08:58" : clusterClock(c),
    cpuPercent: m.cpuPercent, memoryMiB: m.usedMiB, channels: m.channels, tape: m.tapeMounted,
    workers: c.replicas, queued: c.queue, intakePaused: c.paused, release: c.release,
    source: c.source, responseMs: c.source === "edge" ? 36 : c.latency,
    spoolerRunning: !!os.services.spooler, cabinet: { ...c.cabinet },
    ledgerConsistent: consistent(c), events: c.logs.slice(-6).map(line => line.slice(0, 135)),
  };
}

/** One observation, then one actionable hint if the player asks again at the same step. */
export function guide(ctx: ConsoleContext, question: string, lastStage = ""): Clue {
  const { cluster: c, mainframe: m, os } = ctx;
  const h = c.cabinet;
  const clue = (stage: string, destination: Destination, first: string, next = first, rack?: string) =>
    ({ stage, destination, text: stage === lastStage ? next : first, rack });
  const rack = (id: string, first: string, next: string) => clue(id + next, "Rack map", first, next, id);
  const q = question.toLowerCase();
  const incident = c.incidentAt !== undefined;
  if (/\b(where|locate|find|map)\b/.test(q)) {
    const spots: Record<string, string> = {
      B06: "back wall, between P04 and A02", P04: "back wall, left of B06",
      B05: "right side of the center aisle, opposite A05", A05: "left side of the center aisle, opposite B05",
      A07: "far left of the storage row", A03: "back wall, right of B01", A04: "back wall, right of A03",
    };
    const tag = q.toUpperCase().match(/\b(?:B0[56]|A0[3457]|P04)\b/)?.[0] ??
      (/journal/.test(q) ? "B05" : /spare|mirror/.test(q) ? "A05" : /worker|spooler/.test(q) ? "B06" : "");
    if (tag) return clue("locate", "Rack map", tag + " is on the " + spots[tag] + ". Leave the console and inspect the cabinet there.", undefined, tag);
  }
  if (/\b(files?|directory|folder)\b/.test(q))
    return clue("files","Files","Browse the virtual volumes in Files. Open /sys/guide for examples. Your writable folder is /work.");
  if (/\b(cpu|memory|processor|power draw|temperature)\b/.test(q))
    return clue("cpu","Mainframe","The processor is at " + m.cpuPercent + "% and " + m.temperatureC + " °C. Mainframe shows memory, cooling and power.");
  if (/\b(logs?|published|publisher|northstar|what changed)\b/.test(q))
    return clue("log","Logs", incident ? "Check the event log around 09:00. Compare the deployment with the first failed acknowledgement." : "Open Logs to review booking events, newest first.");
  if (/\b(probe|ack_id|mobile|web client)\b/.test(q))
    return clue("probe","Network","Probe both clients in Network. Compare the response codes and check for a receipt on each request.", "Mobile v1 needs an acknowledgement. Check the client versions and R3 support in Deployments.");
  if (!ctx.links) return rack("A06", "The office uplink is down. The local guide still works.", "Inspect A06 to bring the uplink back online.");
  if (!m.channels) return rack("A03", "Both storage channels are down. The journal needs a path to the processor.", "Inspect A03 or A04 on the back wall to restore a channel.");
  if (!m.tapeMounted) return rack("A07", "The archive volume is offline.", "Inspect A07 and mount the tape.");
  if (!incident && !h.trip && !h.isolated && !h.powerOff && h.drive === "ready" && !h.door && !c.paused && compatible(c,"mobile") && os.services.spooler) {
    if (/job|queue|batch/.test(q)) return clue("jobs","Jobs","Submit a report in Jobs. You can leave it running and check its output from any desk.");
    if (/command|terminal|shell/.test(q)) return clue("shell","DOT/OS","Open Terminal and type help. Try status, jobs or ls /sys to inspect the simulated machine.");
    return clue("explore","Manual","All six terminals reach DOT-9. Open Mainframe for live readings or use Jobs to submit a report. Each desk remembers your open windows.");
  }
  if (c.source === "edge")
    return clue("cache","Building","It’s " + clusterClock(c).slice(0,5) + " on DOT-9. How old is the green reading in System Monitor?", "Choose Live origin in System Monitor. Compare the delay with the cached 36 ms reading.");
  if (!compatible(c,"mobile") || !compatible(c,"web")) {
    if (!c.paused) return clue("intake","Jobs","There are " + c.queue + " pending jobs. New retries can overwhelm the worker again.", "Pause intake in Jobs while you investigate the two clients.");
    return clue("release","Deployments","Compare the active build with web v2, mobile v1 and the R3 ledger.", "Find the stable R3 release that supports both installed clients. Check the deployment log before switching.");
  }
  if ((h.trip || h.drive !== "ready" || h.powerOff) && !h.isolated)
    return rack("B06","The worker feed is still connected. Physical controls are at the cabinets.", "Inspect B06 on the back wall and isolate its feed.");
  if (h.drive !== "ready" && !h.powerOff) return rack("P04","The journal is still powered.", "Inspect P04 and cut circuit 4 before a cartridge exchange.");
  if (h.drive !== "ready" && !h.door) return rack("B05","The journal cabinet is closed.", "Open B05 and read the original receipt strip inside.");
  if (h.drive === "fault") return rack("B05","The installed journal cartridge has a read fault.", "Note the original receipts and remove the failed cartridge at B05.");
  if (h.drive === "empty" && !h.spare) return rack("A05","The journal bay is empty. Its mirror is across the aisle.", "Take an R3 spare from A05.");
  if (h.drive === "empty") return rack("B05","You have a spare for the empty journal bay.", "Insert the spare into B05.");
  if (h.door) return rack("B05","The journal cabinet is still open.", "Read the commit strip before closing the B05 door.");
  if (h.powerOff) return rack("P04","The new journal needs power.", "Restore circuit 4 at P04.");
  if (h.trip) return rack("B06","The worker is still tripped.", "Reset B06 while its feed is isolated.");
  if (h.isolated) return rack("B06","B06 is isolated.", "Reconnect the worker feed at B06.");
  const stopped = (["spooler","archive","catalog"] as const).find(name => !os.services[name]);
  if (stopped) return clue("service","DOT/OS","The " + stopped + " service is stopped. Check services in Terminal.", "In Terminal, use service " + stopped + " start.");
  if (!consistent(c)) return clue("ledger","Storage","Compare the ledger with the commit strip inside B05. Look for missing rows and repeated requests.", "Restore missing rows from A05, then keep only the original receipt for each repeated request.");
  if (c.queue) return clue("replay","Jobs","The journal agrees with its commit record. Some deliveries are still queued.", "Use Replay by request ID in Jobs to process the backlog once.");
  if (c.paused) return clue("resume","Jobs","The queue is clear, but intake is paused.", "Resume intake from Jobs.");
  return clue("verify","Building","Run Verify live to check that both clients can book and retry without duplicating a receipt.");
}
