import type { FloorId } from "../../shared/constants";
import { MAINFRAME as spec, REDACTED, mainframePort, type MainframeLoad, type MainframeView } from "../../shared/mainframe";

export const MAINFRAME_STEP_MS = 1000;
const BATTERY_CAPACITY = spec.batteryWh * 3600; // watt-seconds
const BUFFER_SLOTS = 4096;
const WORK_PER_CORE = 30;

/** The guest gets up to a quarter of available throughput. When the hardware
 * is steady, it can advance to its next scheduling boundary in one pass. */
export interface PartitionLoad { memoryMiB: number; work: number }
export interface MainframeGuest {
  load(): PartitionLoad;
  advance(at: number, online: boolean, credits: number, maxSeconds: number): number;
}

/** Meter real SYSTEM I/O through the same bounded transaction buffer as
 * background traffic. Saturation affects the meters, never the office data. */
export function queueSystemWork(state: MainframeState, transactions: number) {
  const waiting = state.pending + transactions;
  state.pending = Math.min(waiting, BUFFER_SLOTS);
  state.overflow += Math.max(0, waiting - BUFFER_SLOTS);
}

/** Only physical state and cumulative meters survive a checkpoint. Workload comes
 * from the current office, never from a client or a previously connected user. */
export interface MainframeState {
  version: 1;
  startedAt: number;
  sampledAt: number;
  hardware: {
    mains: boolean;
    fans: 0 | 1 | 2;
    memoryBanks: 1 | 2 | 3 | 4;
    channelA: boolean;
    channelB: boolean;
    networkLinks: 0 | 1 | 2;
    tapeMounted: boolean;
  };
  batteryWs: number;
  temperatureC: number;
  journalMiB: number;
  pending: number;
  completed: number;
  overflow: number;
  archivedMiB: number;
}

export function createMainframe(now: number): MainframeState {
  return {
    version: 1, startedAt: now, sampledAt: now,
    hardware: { mains: true, fans: 2, memoryBanks: 4, channelA: true, channelB: true, networkLinks: 2, tapeMounted: true },
    batteryWs: BATTERY_CAPACITY, temperatureC: 32,
    journalMiB: 0, pending: 0, completed: 0, overflow: 0, archivedMiB: 0,
  };
}

type Connection = { connected: boolean; floor: FloorId; usingComputer: boolean };

export function measureLoad(players: Iterable<Connection>): MainframeLoad {
  const load: MainframeLoad = {
    ports: { B1: 0, F1: 0, F2: 0, F3: 0, [REDACTED]: 0 },
    sessions: 0, desktops: 0,
  };
  for (const player of players) {
    if (!player.connected) continue;
    load.ports[mainframePort(player.floor)]++;
    load.sessions++;
    if (player.usingComputer) load.desktops++;
  }
  return load;
}

/** One unit is a synthetic transaction, consuming a CPU slot, 128 MiB of
 * working memory, 4 Mbit of traffic and a 1 MiB journal write. The journal
 * is reclaimed only after the tape drive copies the data over the same bus.
 * These are game balance parameters, never gates on real office actions. */
function rates(state: MainframeState, load: MainframeLoad, guest?: PartitionLoad) {
  const hw = state.hardware;
  const demand = 8 + load.sessions * 2 + load.desktops * 16;
  const memoryMiB = hw.memoryBanks * spec.bankMiB;
  const reserved = Math.min(memoryMiB, 4096 + BUFFER_SLOTS + load.sessions * 192 + load.desktops * 768 + (guest?.memoryMiB ?? 0));
  const channels = Number(hw.channelA) + Number(hw.channelB);
  const bandwidth = channels * spec.channelMiBps;
  const tapeLimit = hw.tapeMounted ? Math.min(spec.tapeMiBps, bandwidth / 2) : 0;
  const throttled = state.temperatureC >= 80;
  const peak = spec.cores * WORK_PER_CORE;
  const capacity = Math.min(
    throttled ? peak / 2 : peak,
    Math.floor((memoryMiB - reserved) / 128),
    (spec.networkMbps * hw.networkLinks / 2) / 4,
    bandwidth - tapeLimit,
    spec.journalMiB - state.journalMiB + tapeLimit,
  );
  const credits = Math.min(guest?.work ?? 0, Math.floor(capacity / 4));
  const throughput = Math.min(capacity, state.pending + demand + credits);
  const tape = Math.min(tapeLimit, state.journalMiB + throughput);
  const utilization = throughput / peak;
  const fanPercent = hw.fans ? Math.min(100, 20 + Math.round(utilization * 80) + (2 - hw.fans) * 25) : 0;
  const draw = 320 + Math.round(1000 * utilization + (throughput + tape) * 0.8 + hw.fans * fanPercent);
  const online = hw.mains || state.batteryWs >= draw;
  const charge = hw.mains ? Math.min(240, spec.supplyW - draw, BATTERY_CAPACITY - state.batteryWs) : 0;
  const work = online ? throughput : 0;
  const archived = online ? tape : 0;
  const waiting = state.pending + demand - (online ? work - credits : 0);
  // A failed cooling bank raises the thermal equilibrium. With no fans the
  // machine stays hot even after thermal protection halves the CPU budget.
  const targetC = online
    ? Math.round(36 + 48 * utilization + [50, 8, 0][hw.fans] - hw.fans * fanPercent * 0.14)
    : 22;
  return {
    online, draw, charge, targetC, work, archived, channels, memoryMiB,
    credits: online ? credits : 0,
    usedMiB: online ? reserved + work * 128 : 0,
    pending: Math.min(BUFFER_SLOTS, waiting),
    overflow: Math.max(0, waiting - BUFFER_SLOTS),
    cpuPercent: online ? Math.round(utilization * 100) : 0,
    fanPercent: online ? fanPercent : 0,
    throttled: online && throttled,
  };
}

/** Fixed one-second steps preserve sub-second remainder. At equilibrium all
 * rates are constant, so even a multi-month sleep takes a bounded amount of
 * work. Only the meters keep advancing. No timer runs in the sleeping office. */
export function advanceMainframe(state: MainframeState, now: number, load: MainframeLoad, guest?: MainframeGuest): void {
  let steps = Math.floor((now - state.sampledAt) / MAINFRAME_STEP_MS);
  while (steps > 0) {
    const rate = rates(state, load, guest?.load());
    const temp = state.temperatureC + Math.sign(rate.targetC - state.temperatureC);
    const charge = state.hardware.mains ? state.batteryWs + rate.charge : Math.max(0, state.batteryWs - rate.draw);
    const journal = state.journalMiB + rate.work - rate.archived;
    const stable = temp === state.temperatureC && charge === state.batteryWs &&
      journal === state.journalMiB && rate.pending === state.pending;
    const limit = stable ? steps : 1;
    const count = guest?.advance(state.sampledAt, rate.online, rate.credits, limit) ?? limit;
    state.temperatureC = temp;
    state.batteryWs = charge;
    state.journalMiB = journal;
    state.pending = rate.pending;
    state.completed += rate.work * count;
    state.overflow += rate.overflow * count;
    state.archivedMiB += rate.archived * count;
    state.sampledAt += count * MAINFRAME_STEP_MS;
    steps -= count;
  }
}

export function readMainframe(state: MainframeState, load: MainframeLoad, guest?: PartitionLoad): MainframeView {
  const r = rates(state, load, guest);
  return {
    ...load, startedAt: state.startedAt, sampledAt: state.sampledAt,
    power: !r.online ? "offline" : state.hardware.mains ? "mains" : "battery",
    watts: r.online ? r.draw + r.charge : 0,
    batteryPercent: Math.round(100 * state.batteryWs / BATTERY_CAPACITY),
    batterySeconds: Math.floor(state.batteryWs / r.draw),
    temperatureC: state.temperatureC, fanPercent: r.fanPercent, throttled: r.throttled,
    cpuPercent: r.cpuPercent, memoryMiB: r.memoryMiB, usedMiB: r.usedMiB,
    diskUsedMiB: spec.systemMiB + state.journalMiB, channels: r.channels,
    ioMiBps: r.work + r.archived, networkMbps: r.work * 4,
    tapeMounted: state.hardware.tapeMounted, tapeMiBps: r.archived,
    tapeUsedMiB: state.archivedMiB % spec.cartridgeMiB,
    pending: state.pending, completed: state.completed,
  };
}
