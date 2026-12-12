import { BOARD_CAPACITY } from "./activities";
import { MAX_FILES, type BuildingStatus, type DotPhase } from "./dotOS";
import { MAINFRAME as spec, type MainframeView } from "./mainframe";
import { SERVER_RACKS } from "./maintenance";
import { AUXILIARIES } from "./serverLayout";
import type { Cabinet } from "./blackout";

/** The equipment bus carries counters only. No shell history, paths, routes or operators. */
export interface ServerRoomView {
  machine: Omit<MainframeView, "ports">;
  channelA: boolean;
  channelB: boolean;
  links: number;
  fans: number;
  phase: DotPhase;
  release: string;
  processes: number;
  services: Record<"archive" | "spooler" | "catalog", number | null>;
  slots: number;
  running: number;
  waiting: number;
  held: number;
  files: number;
  catalog: number | null;
  backup: number | null;
}

export const EQUIPMENT = [...SERVER_RACKS, ...AUXILIARIES] as const;
export type Device = typeof EQUIPMENT[number];

export const SIGNAL = { normal: "#64e5b5", watch: "#ffbe58", fault: "#ff705f", off: "#99acb9" };
type State = keyof typeof SIGNAL;
export interface Reading {
  device: Device;
  state: State;
  status: string;
  value: string;
  fraction: number;
  meter: string;
  details: [string, string | number][];
}

export function readEquipment(room: ServerRoomView, building: BuildingStatus, cabinet?: Cabinet | null): Reading[] {
  const m = room.machine;
  const powered = m.power !== "offline";
  const emergency = building.mode === "blackout";
  const journal = m.diskUsedMiB - spec.systemMiB;
  const gib = (n: number) => (n / 1024).toFixed(1) + " GiB";
  const service = (pid: number | null) => pid === null ? (room.phase === "online" ? "Stopped" : room.phase) : "Running";
  const host = (pid: number | null): Reading["details"] => [["Service PID", pid ?? "—"], ["OPS", room.phase]];
  return EQUIPMENT.map((device): Reading => {
    function meter(status: string, title: string, value: string, fraction: number, details: Reading["details"], state: State = "normal"): Reading {
      // The protected SYSTEM partition has its own host-controlled incident mode.
      const dark = !powered && device.label !== "B03" && device.label !== "B04";
      return { device, state: dark ? "off" : state, status: dark ? "Offline" : status, meter: title, value,
        fraction: Math.min(1, Math.max(0, fraction)), details };
    }
    const { archive, spooler, catalog } = room.services;
    switch (device.label) {
      case "A01":
        return meter(m.throttled ? "Throttled" : "Online", "CPU load", m.cpuPercent + "%", m.cpuPercent / 100,
          [["Cores", spec.cores], ["Die temperature", m.temperatureC + " °C"], ["Transactions", m.completed], ["Pending", m.pending]], m.throttled ? "watch" : "normal");
      case "A02":
        return meter("Online", "Memory used", gib(m.usedMiB), m.usedMiB / m.memoryMiB,
          [["Installed", gib(m.memoryMiB)], ["Banks", m.memoryMiB / spec.bankMiB], ["Free", gib(m.memoryMiB - m.usedMiB)]]);
      case "A03":
      case "A04": {
        const up = device.label === "A03" ? room.channelA : room.channelB;
        const rate = up && m.channels ? m.ioMiBps / m.channels : 0;
        return meter(up ? "Linked" : "No link", "Share of bus I/O", rate + " MiB/s", rate / spec.channelMiBps,
          [["Channel rating", spec.channelMiBps + " MiB/s"], ["Active channels", m.channels], ["Bus total", m.ioMiBps + " MiB/s"]], up ? "normal" : "fault");
      }
      case "A05":
        return meter("Online", "Disk used", gib(m.diskUsedMiB), m.diskUsedMiB / spec.diskMiB,
          [["Capacity", gib(spec.diskMiB)], ["System", gib(spec.systemMiB)], ["Journal", journal + " MiB"]]);
      case "A06":
        return meter(room.links ? "Linked" : "No link", "Traffic", m.networkMbps + " Mb/s", m.networkMbps / spec.networkMbps,
          [["Active links", room.links + " / 2"], ["Sessions", m.sessions], ["Desktops", m.desktops]], room.links === 2 ? "normal" : "watch");
      case "A07":
        return meter(m.tapeMounted ? "Mounted" : "Ejected", "Tape write", m.tapeMiBps + " MiB/s", m.tapeMiBps / spec.tapeMiBps,
          [["Cartridge used", gib(m.tapeUsedMiB)], ["Capacity", gib(spec.cartridgeMiB)], ["Archive", service(archive)]], m.tapeMounted ? "normal" : "watch");
      case "B01": {
        const count = Object.values(room.services).filter(pid => pid !== null).length;
        return meter(room.phase, "OPS services", count + " / 3", count / 3,
          [["DOT/OS", room.release], ["Processes", room.processes], ["SYSTEM", building.mode]], room.phase === "online" && count === 3 ? "normal" : "watch");
      }
      case "B02":
        return meter(service(catalog), "Indexed entries", (room.catalog ?? 0) + " / " + MAX_FILES, (room.catalog ?? 0) / MAX_FILES,
          [...host(catalog), ["WORK entries", room.files], ["Index", room.catalog === null ? "Absent" : "Built"]], catalog === null ? "watch" : "normal");
      case "B03":
        return meter(emergency ? "Cached" : "Live", "Whiteboard queue", building.queued + " / " + BOARD_CAPACITY, building.queued / BOARD_CAPACITY,
          [["Published posts", building.published], ["Whiteboard", emergency ? "Queueing" : "Live"], ["DotNet reads", building.pageReads], ["Cache hits", building.cacheHits]], emergency ? "watch" : "normal");
      case "B04":
        return meter("Live", "Access granted", building.grants + " / " + (building.grants + building.denials), building.grants / Math.max(1, building.grants + building.denials),
          [["Denied", building.denials], ["Elevator trips", building.trips], ["Announcements", building.announcements], ["Notice queue", building.announcementQueued ? "Pending" : "Empty"]]);
      case "B05": {
        if (cabinet && (cabinet.drive !== "ready" || cabinet.powerOff || cabinet.door)) {
          const label = cabinet.drive === "fault" ? "Read fault" : cabinet.drive === "empty" ? "Empty" : cabinet.powerOff ? "Isolated" : "Open";
          return meter(label, "Journal · bay 3", "R3", cabinet.drive === "ready" ? 1 : 0,
            [["Door",cabinet.door ? "Open" : "Closed"],["Circuit 4",cabinet.powerOff ? "Off" : "Live"],["Module",cabinet.drive],["Spare",cabinet.spare ? "In hand" : "A05"]], cabinet.drive === "ready" ? "watch" : "fault");
        }
        return meter(journal >= spec.journalMiB ? "Full" : "Online", "Journal used", journal + " MiB", journal / spec.journalMiB,
          [["Capacity", spec.journalMiB + " MiB"], ["Pending", m.pending], ["Tape write", m.tapeMiBps + " MiB/s"]], journal >= spec.journalMiB ? "fault" : "normal");
      }
      case "B06":
        if (cabinet?.trip || cabinet?.isolated) return meter(cabinet.isolated ? "Isolated" : "Tripped", "Worker feed", "0 / 1", 0,
          [["Controller",cabinet.trip ? "Overload latched" : "Reset"],["Feed",cabinet.isolated ? "Disconnected" : "Connected"]],cabinet.trip ? "fault" : "watch");
        return meter(service(spooler), "Job slots", room.running + " / " + room.slots, room.running / room.slots,
          [...host(spooler), ["Waiting", room.waiting], ["Held", room.held]], spooler === null ? "watch" : "normal");
      case "B07":
        return meter(service(archive), "Snapshot entries", (room.backup ?? 0) + " / " + MAX_FILES, (room.backup ?? 0) / MAX_FILES,
          [...host(archive), ["Snapshot", room.backup === null ? "Absent" : "Saved"], ["Tape", m.tapeMounted ? "Mounted" : "Ejected"]], archive === null || !m.tapeMounted ? "watch" : "normal");
      case "UPS":
        return meter(m.power, "Battery", m.batteryPercent + "%", m.batteryPercent / 100,
          [["Load", m.watts + " W"], ["Rated output", spec.supplyW + " W"], ["Reserve", m.batterySeconds + " s"]], m.power === "mains" ? "normal" : "watch");
      case "C01":
      case "C02": {
        const on = room.fans >= (device.label === "C01" ? 1 : 2);
        const speed = on ? m.fanPercent : 0;
        return meter(on ? "Running" : "Stopped", "Fan speed", speed + "%", speed / 100,
          [["Temperature", m.temperatureC + " °C"], ["Cooling banks", room.fans + " / 2"], ["CPU", m.throttled ? "Throttled" : "Normal"]], on ? "normal" : "fault");
      }
      case "P04":
        return meter(cabinet?.powerOff ? "Isolated" : "Live", "Supply load", m.watts + " W", m.watts / spec.supplyW,
          [["Source", m.power], ["Branch", "B05"], ["Circuit 4", cabinet?.powerOff ? "Off" : "On"]], cabinet?.powerOff ? "watch" : "normal");
      default: throw new Error("Unknown equipment " + device.label);
    }
  });
}
