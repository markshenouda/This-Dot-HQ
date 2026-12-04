import { EventEngine } from "./EventEngine";
import type { JoinOptions } from "../../shared/protocol";
import type { OffsiteCommand } from "../../shared/offsite";

interface Env {
  ASSETS: Fetcher;
  EVENT: DurableObjectNamespace;
  EVENT_CAPACITY?: string;
  ADMIN_PASSWORD?: string;
}

// Fixed event password, exclusively in the server bundle. A Cloudflare
// ADMIN_PASSWORD secret can override it without rebuilding either interface.
const ADMIN_PASSWORD = "DotHQ-Event-2026!";
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;
const EVENT_ID = "this-dot-single-event";
interface Attachment {
  id: string;
  windowAt: number;
  messages: number;
}

function cookie(request: Request, name: string): string | null {
  return (
    request.headers
      .get("Cookie")
      ?.split(";")
      .map((s) => s.trim())
      .find((s) => s.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? null
  );
}
function setCookie(
  request: Request,
  name: string,
  value: string,
  maxAge: number,
): string {
  return `${name}=${value}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${new URL(request.url).protocol === "https:" ? "; Secure" : ""}`;
}
function json(
  data: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store", ...headers },
  });
}
async function readBody(request: Request): Promise<any> {
  const text = await request.text();
  if (text.length > 8192) throw new Error("Request is too large.");
  return JSON.parse(text);
}
async function equalPassword(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all(
    [a, b].map((s) => crypto.subtle.digest("SHA-256", encoder.encode(s))),
  );
  const x = new Uint8Array(left),
    y = new Uint8Array(right);
  let difference = 0;
  for (let i = 0; i < x.length; i++) difference |= x[i] ^ y[i];
  return difference === 0;
}

/** Every game and admin request reaches the same event instance. */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health")
      return json({ ok: true, service: "this-dot-event" });
    if (url.pathname.startsWith("/api/")) {
      const origin = request.headers.get("Origin");
      if (origin && origin !== url.origin)
        return json({ error: "Origin is not allowed." }, 403);
      return env.EVENT.get(env.EVENT.idFromName(EVENT_ID)).fetch(request);
    }
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;

export class EventServer implements DurableObject {
  private engine: EventEngine;
  private adminSessions = new Map<string, number>();
  private attempts = new Map<string, { count: number; until: number }>();
  private flushTimer: ReturnType<typeof setTimeout> | undefined;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    const configuredCapacity = Number(env.EVENT_CAPACITY ?? 100);
    const capacity =
      Number.isInteger(configuredCapacity) && configuredCapacity > 0
        ? configuredCapacity
        : 100;
    this.engine = new EventEngine(capacity, {
      send: (id, type, payload) => {
        for (const socket of this.sockets(id)) this.send(socket, type, payload);
      },
      broadcast: (type, payload) => {
        for (const socket of this.sockets()) this.send(socket, type, payload);
      },
    });
    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<{
        event: ReturnType<EventEngine["serialize"]>;
        admins: Map<string, number>;
      }>("state");
      if (saved) {
        this.engine.restore(saved.event);
        this.adminSessions = saved.admins;
      }
      this.engine.reconcileConnections(
        new Set(
          this.sockets().map(
            (s) => (s.deserializeAttachment() as Attachment).id,
          ),
        ),
      );
      this.engine.tick();
      await this.scheduleAlarm();
    });
  }
  private sockets(id?: string): WebSocket[] {
    return this.ctx
      .getWebSockets(id)
      .filter((s) => s.readyState === WebSocket.OPEN);
  }
  private send(socket: WebSocket, type: string, payload: unknown) {
    try {
      socket.send(JSON.stringify({ type, payload }));
    } catch {
      /* Close handler updates presence. */
    }
  }
  private authenticated(request: Request): boolean {
    const token = cookie(request, "event_admin");
    return !!token && (this.adminSessions.get(token) ?? 0) > Date.now();
  }
  private async scheduleAlarm() {
    const deadline = this.engine.nextDeadline;
    if (deadline) await this.ctx.storage.setAlarm(deadline);
    else await this.ctx.storage.deleteAlarm();
  }
  private async checkpoint() {
    if (this.saveTimer !== undefined) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    const now = Date.now();
    for (const [token, until] of this.adminSessions)
      if (until <= now) this.adminSessions.delete(token);
    await this.ctx.storage.put("state", {
      event: this.engine.serialize(),
      admins: this.adminSessions,
    });
    await this.scheduleAlarm();
  }
  private changed(immediate = false) {
    if (this.flushTimer === undefined)
      this.flushTimer = setTimeout(() => {
        this.flushTimer = undefined;
        const snapshot = this.engine.view();
        for (const socket of this.sockets())
          this.send(socket, "snapshot", snapshot);
      }, 66);
    if (immediate) this.ctx.waitUntil(this.checkpoint());
    else if (this.saveTimer === undefined)
      this.saveTimer = setTimeout(() => {
        this.saveTimer = undefined;
        this.ctx.waitUntil(this.checkpoint());
      }, 1000);
  }
  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    this.engine.tick();
    try {
      if (pathname === "/api/admin/login" && request.method === "POST") {
        const ip = request.headers.get("CF-Connecting-IP") ?? "local";
        const now = Date.now();
        for (const [key, attempt] of this.attempts)
          if (attempt.until <= now) this.attempts.delete(key);
        const attempt = this.attempts.get(ip) ?? {
          count: 0,
          until: now + 60_000,
        };
        if (attempt.count >= 8)
          return json(
            { error: "Too many attempts. Try again in a minute." },
            429,
          );
        attempt.count++;
        this.attempts.set(ip, attempt);
        const body = await readBody(request);
        if (
          typeof body?.password !== "string" ||
          !(await equalPassword(
            body.password,
            this.env.ADMIN_PASSWORD ?? ADMIN_PASSWORD,
          ))
        )
          return json({ error: "Incorrect password." }, 401);
        this.attempts.delete(ip);
        const token = crypto.randomUUID();
        if (this.adminSessions.size >= 32)
          this.adminSessions.delete(this.adminSessions.keys().next().value!);
        this.adminSessions.set(token, now + ADMIN_SESSION_MS);
        await this.checkpoint();
        return json({ ok: true }, 200, {
          "Set-Cookie": setCookie(
            request,
            "event_admin",
            token,
            ADMIN_SESSION_MS / 1000,
          ),
        });
      }
      if (pathname.startsWith("/api/admin/")) {
        if (!this.authenticated(request))
          return json({ error: "Please sign in." }, 401);
        if (pathname === "/api/admin/state" && request.method === "GET")
          return json(this.engine.stats());
        if (pathname === "/api/admin/logout" && request.method === "POST") {
          this.adminSessions.delete(cookie(request, "event_admin")!);
          await this.checkpoint();
          return json({ ok: true }, 200, {
            "Set-Cookie": setCookie(request, "event_admin", "", 0),
          });
        }
        if (pathname === "/api/admin/command" && request.method === "POST") {
          const command = (await readBody(request)) as OffsiteCommand;
          if (!this.engine.adminCommand(command))
            return json(
              {
                error:
                  "Could not start or advance. Starting needs at least two online players and an idle event game.",
              },
              409,
            );
          this.changed();
          await this.checkpoint();
          return json(this.engine.stats());
        }
        return json({ error: "Not found." }, 404);
      }
      if (pathname === "/api/session" && request.method === "GET") {
        const id = this.engine.session(cookie(request, "event_player"));
        const player = id ? this.engine.state.players.get(id) : undefined;
        return player
          ? json({ selfId: id })
          : new Response(null, {
              status: 204,
              headers: { "Cache-Control": "no-store" },
            });
      }
      if (pathname === "/api/join" && request.method === "POST") {
        const options = (await readBody(request)) as JoinOptions;
        if (
          !options ||
          typeof options.name !== "string" ||
          options.name.trim().length < 2
        )
          return json(
            { error: "Enter a name with at least two characters." },
            400,
          );
        const session = this.engine.join(
          cookie(request, "event_player"),
          options,
        );
        await this.checkpoint();
        return json({ selfId: session.id }, 200, {
          "Set-Cookie": setCookie(
            request,
            "event_player",
            session.token,
            24 * 60 * 60,
          ),
        });
      }
      if (pathname === "/api/leave" && request.method === "POST") {
        const id = this.engine.session(cookie(request, "event_player"));
        if (id) {
          this.engine.disconnect(id, true);
          for (const socket of this.sockets(id))
            socket.close(1000, "Left event");
          this.changed();
          await this.checkpoint();
        }
        return json({ ok: true });
      }
      if (pathname === "/api/play" && request.method === "GET") {
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
          return json({ error: "WebSocket upgrade required." }, 426);
        const id = this.engine.session(cookie(request, "event_player"));
        if (!id || !this.engine.state.players.has(id))
          return json({ error: "Join the event first." }, 401);
        const [client, server] = Object.values(new WebSocketPair());
        const oldSockets = this.sockets(id);
        server.serializeAttachment({
          id,
          windowAt: Date.now(),
          messages: 0,
        } satisfies Attachment);
        this.ctx.acceptWebSocket(server, [id]);
        for (const old of oldSockets) old.close(4009, "Opened in another tab");
        this.engine.connect(id);
        this.changed();
        await this.checkpoint();
        return new Response(null, { status: 101, webSocket: client });
      }
      return json({ error: "Not found." }, 404);
    } catch (error) {
      if (error instanceof SyntaxError)
        return json({ error: "Invalid JSON." }, 400);
      if (error instanceof Error && /event is full/.test(error.message))
        return json({ error: error.message }, 409);
      if (error instanceof Error && /too large/.test(error.message))
        return json({ error: error.message }, 413);
      console.error("[event] request failed", error);
      return json(
        { error: "The event server could not complete that request." },
        500,
      );
    }
  }
  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const attachment = socket.deserializeAttachment() as Attachment;
    if (typeof message !== "string" || message.length > 8192) {
      socket.close(1009, "Message too large");
      return;
    }
    const now = Date.now();
    if (now - attachment.windowAt >= 1000) {
      attachment.windowAt = now;
      attachment.messages = 0;
    }
    if (++attachment.messages > 80) {
      socket.close(4008, "Too many messages");
      return;
    }
    socket.serializeAttachment(attachment);
    let packet: { type: string; payload: unknown };
    try {
      packet = JSON.parse(message);
    } catch {
      socket.close(1003, "Invalid message");
      return;
    }
    if (!packet || typeof packet.type !== "string") return;
    if (packet.type === "leave") {
      this.engine.disconnect(attachment.id, true);
      socket.close(1000, "Left event");
      this.changed();
      await this.checkpoint();
      return;
    }
    this.engine.tick();
    this.engine.handle(attachment.id, packet.type, packet.payload);
    this.changed(
      packet.type !== "move" &&
        packet.type !== "ping" &&
        packet.type !== "activity",
    );
  }
  async webSocketClose(socket: WebSocket, code: number, reason: string) {
    try {
      socket.close(code === 1006 ? 1000 : code, reason);
    } catch {
      /* Already closed. */
    }
    const attachment = socket.deserializeAttachment() as Attachment;
    if (!this.sockets(attachment.id).length)
      this.engine.disconnect(attachment.id);
    this.changed();
    await this.checkpoint();
  }
  async webSocketError(socket: WebSocket) {
    await this.webSocketClose(socket, 1011, "Connection interrupted");
  }
  async alarm() {
    this.engine.tick();
    for (const socket of this.sockets()) {
      const { id } = socket.deserializeAttachment() as Attachment;
      if (!this.engine.state.players.get(id)?.connected)
        socket.close(4000, "Heartbeat expired");
    }
    this.changed();
    await this.checkpoint();
  }
}
