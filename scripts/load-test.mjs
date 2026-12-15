#!/usr/bin/env node
/**
 * Load-test the office event server with simulated walkers.
 *
 *   node scripts/load-test.mjs --players 20 --hz 10 --seconds 30
 *   node scripts/load-test.mjs --url https://preview.example.workers.dev --players 20
 *
 * Every simulated player activates as an independent guest (separate cookie
 * jar), joins, opens a WebSocket and walks back and forth at reception. It reports
 * the packet rate, server delta cadence, ping RTT and any corrections/errors.
 *
 * Run this against `wrangler dev` or a preview deployment, never the live
 * event while people are using it: the bots appear in the office and stay in
 * the saved roster as guests.
 */
import WebSocket from "ws";

const argv = process.argv.slice(2);
const arg = (name, fallback) => {
  const index = argv.indexOf(`--${name}`);
  const value = index >= 0 ? argv[index + 1] : undefined;
  return value && !value.startsWith("--") ? value : fallback;
};

const base = arg("url", "http://localhost:8787").replace(/\/$/, "");
const playerCount = Math.max(1, Number(arg("players", "20")));
const hz = Math.max(1, Number(arg("hz", "10")));
const seconds = Math.max(2, Number(arg("seconds", "30")));
const code = arg("code", "dot18");
const intervalMs = Math.round(1000 / hz);

class CookieJar {
  cookies = new Map();

  absorb(response) {
    const headers = response.headers.getSetCookie?.() ?? [];
    const single = response.headers.get("set-cookie");
    if (single) headers.push(single);
    for (const header of headers) {
      const [pair] = header.split(";");
      const equals = pair.indexOf("=");
      if (equals > 0) this.cookies.set(pair.slice(0, equals).trim(), pair.slice(equals + 1).trim());
    }
  }

  get header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  }
}

async function post(jar, path, body) {
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(jar.header ? { Cookie: jar.header } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  jar.absorb(response);
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`${path} ${response.status}: ${data?.error ?? response.statusText}`);
  }
  return data;
}

const median = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const percentile = (values, fraction) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))];
};
const ms = (value) => `${value.toFixed(1)} ms`;

async function connectBot(index) {
  const jar = new CookieJar();
  const activation = await post(jar, "/api/activate", { activationCode: code });
  const employee = activation.employee;
  const joined = await post(jar, "/api/join", {
    employeeId: employee.id,
    name: `Bot${String(index + 1).padStart(2, "0")}`,
    preset: "custom",
    appearance: employee.appearance,
  });

  const url = new URL("/api/play", base);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.searchParams.set("selfId", joined.selfId);
  url.searchParams.set("updates", "delta");

  const socket = new WebSocket(url, { headers: { Cookie: jar.header } });
  const stats = {
    name: employee.name ?? `Bot${index + 1}`,
    selfId: joined.selfId,
    connectedAt: 0,
    snapshots: 0,
    deltas: 0,
    deltaBytes: 0,
    motionEntries: 0,
    pongs: 0,
    corrections: 0,
    sentMoves: 0,
    sentPings: 0,
    rtts: [],
    close: null,
    error: null,
  };

  let snapshot;
  let timer;
  const pendingPings = new Map();
  let seq = 0;
  let tick = 0;

  const snapshotReady = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error("timed out waiting for snapshot"));
      socket.terminate();
    }, 15_000);
    socket.on("error", (error) => {
      stats.error = error.message;
      clearTimeout(timeout);
      reject(error);
    });
    socket.on("close", (closeCode, reason) => {
      clearInterval(timer);
      stats.close = { code: closeCode, reason: reason?.toString() ?? "" };
      if (!snapshot) {
        clearTimeout(timeout);
        reject(new Error(`closed before snapshot (${closeCode})`));
      }
    });
    socket.on("message", (raw) => {
      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (message.type === "snapshot") {
        const self = message.payload.players.find((player) => player.id === joined.selfId);
        if (!self) return;
        stats.snapshots++;
        stats.connectedAt = Date.now();
        snapshot = { floor: self.floor, x: self.x, z: self.y };
        clearTimeout(timeout);
        resolve(snapshot);
      } else if (message.type === "office:delta") {
        stats.deltas++;
        stats.deltaBytes += raw.length;
        stats.motionEntries += message.payload.motion?.length ?? 0;
      } else if (message.type === "pong") {
        stats.pongs++;
        const sentAt = pendingPings.get(message.payload.seq);
        pendingPings.delete(message.payload.seq);
        if (sentAt) stats.rtts.push(Date.now() - sentAt);
      } else if (message.type === "correction") {
        stats.corrections++;
      }
    });
  });

  await snapshotReady;

  const send = (type, payload) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type, payload }));
  };

  timer = setInterval(() => {
    if (!snapshot) return;
    // Stay on the walkable strip through every spawn, including the one
    // just 8 cm from the reception desk. Use the browser's coordinate precision.
    tick++;
    const steps = Math.max(1, Math.ceil(hz / 5));
    const phase = (tick + steps) % (4 * steps);
    const x = snapshot.x + 0.6 * (1 - Math.abs(phase / steps - 2));
    send("move", { floor: snapshot.floor, x: Number(x.toFixed(3)), y: snapshot.z,
      dir: phase > 2 * steps || phase === 0 ? "left" : "right", moving: true });
    stats.sentMoves++;
    if (tick === 1 || tick % Math.max(1, Math.round(4 * hz)) === 0) {
      const next = ++seq;
      pendingPings.set(next, Date.now());
      send("ping", { seq: next, at: Date.now() });
      stats.sentPings++;
    }
  }, intervalMs);

  return new Promise((resolve) => {
    socket.on("close", () => {
      clearTimeout(stop);
      resolve(stats);
    });
    const stop = setTimeout(() => {
      clearInterval(timer);
      send("leave", {});
      socket.close();
      // Give the close handshake a moment, then report anyway.
      setTimeout(() => resolve(stats), 500);
    }, seconds * 1000);
  });
}

console.log(
  `Connecting ${playerCount} guests to ${base} at ${hz} Hz for ${seconds}s...`,
);

const launchAt = Date.now();
const results = (
  await Promise.all(
    Array.from({ length: playerCount }, (_, index) =>
      connectBot(index).catch((error) => {
        console.error(`Bot ${index + 1} failed:`, error.message);
        return null;
      }),
    ),
  )
).filter(Boolean);
const duration = seconds;
const connectElapsed = Math.max(...results.map((bot) => bot.connectedAt - launchAt), 0);
const totalSentMoves = results.reduce((sum, bot) => sum + bot.sentMoves, 0);
const totalSentPings = results.reduce((sum, bot) => sum + bot.sentPings, 0);
const receivedPongs = results.reduce((sum, bot) => sum + bot.pongs, 0);
const rtts = results.flatMap((bot) => bot.rtts);
const failed = results.filter((bot) => bot.error || (bot.close && bot.close.code !== 1000 && bot.close.code !== 1005));
const corrections = results.reduce((sum, bot) => sum + bot.corrections, 0);
const deltas = results.reduce((sum, bot) => sum + bot.deltas, 0);
const deltaBytes = results.reduce((sum, bot) => sum + bot.deltaBytes, 0);
const motionEntries = results.reduce((sum, bot) => sum + bot.motionEntries, 0);
const rttMin = rtts.length ? Math.min(...rtts) : 0;

console.log("\n--- load test summary ---");
if (base.includes("localhost") || base.includes("127.0.0.1")) {
  console.log("Note: this RTT is local loopback. Run against a preview deployment for real network latency.");
}
console.log(`Connected: ${results.length}/${playerCount} (last snapshot after ${ms(connectElapsed)})`);
console.log(`Window: ${duration}s at ${hz} Hz`);
console.log(`Walk packets: ${totalSentMoves} (${(totalSentMoves / duration).toFixed(1)}/s total, ${(totalSentMoves / duration / Math.max(1, results.length)).toFixed(1)}/s per player)`);
console.log(`Pings answered: ${receivedPongs}/${totalSentPings}`);
console.log(`Server deltas: ${deltas} total, ${(deltas / Math.max(1, results.length) / duration).toFixed(1)}/s per player`);
console.log(`Motion entries per delta: ${(motionEntries / Math.max(1, deltas)).toFixed(1)}`);
console.log(`Ping RTT: min ${ms(rttMin)}, median ${ms(median(rtts))}, p95 ${ms(percentile(rtts, 0.95))}`);
console.log(`Delta traffic: ${(deltaBytes / Math.max(1, results.length) / duration / 1024).toFixed(1)} KiB/s per player`);
console.log(`Corrections: ${corrections}`);
console.log(`Failed sockets: ${failed.length}`);
for (const bot of failed) console.log(`  ${bot.name}: ${bot.error ?? `close ${bot.close?.code} ${bot.close?.reason ?? ""}`}`);
if (results.length < playerCount) {
  console.log(`  ${playerCount - results.length} bot(s) did not join; check the server log for activation/rate-limit errors.`);
}
if (results.length !== playerCount || failed.length || corrections ||
    results.some(bot => !bot.motionEntries || !bot.pongs || bot.sentPings - bot.pongs > 1 || bot.sentMoves < 0.9 * seconds * hz)) {
  console.error("Failed to sustain the requested walking load with responsive players.");
  process.exitCode = 1;
}
