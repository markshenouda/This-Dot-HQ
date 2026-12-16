import { Tanner } from "./Tanner";
import { shellGuest } from "./Blackout";
import { filesystem } from "./DotFiles";
import { redactConsoleText } from "../../shared/mainframe";
import { isTimeoutSeconds } from "../../shared/security";
import { EventEngine } from "./EventEngine";
import { EMPLOYEES } from "./employees";
import { createNewcomer } from "./newcomers";
import { OfficeUpdates } from "./OfficeUpdates";
import { readAppearance } from "../../shared/avatar";
import { BASEMENT_FLOOR, isFloorId } from "../../shared/constants";
import { RC_FRAME_MS } from "../../shared/rcRace";
import type { EmployeeActivationProfile, JoinOptions } from "../../shared/protocol";
import { HOSTED_GAME_MIN_PLAYERS, isAdminView, isHostedGame, type AdminView, type EventStats } from "../../shared/event";
import { EVENT_GAMES } from "../../shared/eventStandings";
import { DUEL_SECONDS, maxDuelRounds, type DuelSettings } from "../../shared/duel";

interface Env {
  ASSETS: Fetcher;
  EVENT: DurableObjectNamespace;
  EVENT_CAPACITY?: string;
  ADMIN_PASSWORD?: string;
  OPENCODE_KEY?: string;
}

// Fixed event password, exclusively in the server bundle. A Cloudflare
// ADMIN_PASSWORD secret can override it without rebuilding either interface.
const ADMIN_PASSWORD = "DotHQ-Event-2026!";
const ADMIN_SESSION_MS = 12 * 60 * 60 * 1000;
const EMPLOYEE_SESSION_MS = 24 * 60 * 60 * 1000;
const EVENT_ID = "this-dot-single-event";
interface ActivationSession {
  employeeId: string;
  until: number;
}
interface EmployeeSession {
  token: string;
  until: number;
}
interface NewcomerSession {
  profile: EmployeeActivationProfile;
  until: number;
}
interface Attachment {
  id: string;
  employeeId: string;
  windowAt: number;
  messages: number;
  lastSeenAt?: number;
  deltas?: boolean;
  rcFrames?: boolean;
}

function normalizeActivationCode(value: string): string {
  return value.trim().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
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
    const page = await env.ASSETS.fetch(request);
    if (url.pathname !== "/" || !page.ok || !page.headers.get("Content-Type")?.startsWith("text/html")) {
      return page;
    }

    return new HTMLRewriter()
      .on("meta[data-absolute-url]", {
        element(meta) {
          const content = meta.getAttribute("content");
          if (content) meta.setAttribute("content", new URL(content, url.origin).href);
          meta.removeAttribute("data-absolute-url");
        },
      })
      .transform(page);
  },
} satisfies ExportedHandler<Env>;

export class EventServer implements DurableObject {
  private engine: EventEngine;
  private readonly tanner = new Tanner();
  private readonly officeUpdates = new OfficeUpdates();
  private adminSessions = new Map<string, number>();
  private standingsVersion?: { rows: EventStats["eventStandings"]; scoring: string; tag: string };
  private activations = new Map<string, ActivationSession>();
  private employeeSessions = new Map<string, EmployeeSession>();
  private newcomers = new Map<string, NewcomerSession>();
  private attempts = new Map<string, { count: number; until: number }>();
  // A separate value per operator keeps a full office's files out of the event checkpoint.
  private savedOperators = new Map<string,string>();
  private b1Sent = new Map<string,string>();
  private privateMode = false;
  private readonly pendingCards = new Set<string>();
  private motionPending = false;
  private raceOnly = false;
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
      // Build each private hand only once per frame, even if a roomful of
      // votes or connections arrives together.
      cardsChanged: id => {
        this.pendingCards.add(id);
        this.scheduleFlush();
      },
      send: (id, type, payload) => {
        const message = JSON.stringify({ type, payload });
        for (const socket of this.sockets(id)) this.send(socket, message);
      },
      broadcast: (type, payload) => {
        const message = JSON.stringify({ type, payload });
        for (const socket of this.sockets()) this.send(socket, message);
      },
    });
    this.ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get<{
        event: ReturnType<EventEngine["serialize"]>;
        admins: Map<string, number>;
        activations?: Map<string, ActivationSession>;
        employeeSessions?: Map<string, EmployeeSession>;
        newcomers?: Map<string, NewcomerSession>;
      }>("state");
      if (saved) {
        if (saved.event.blackout?.phase === "running") {
          const records = await ctx.storage.list<import("./Blackout").Session>({prefix:"b1:"+saved.event.blackout.runId+":"});
          saved.event.entries = new Map([...records.values()].map(s => [s.id,s]));
          for (const [key,value] of records) this.savedOperators.set(key,JSON.stringify(value));
        }
        this.engine.restore(saved.event);
        this.adminSessions = saved.admins;
        this.activations = new Map([...(saved.activations ?? [])].map(([token, activation]) =>
          [token, { ...activation, employeeId: this.canonicalEmployeeId(activation.employeeId) }]));
        for (const [oldId, session] of saved.employeeSessions ?? []) {
          const id = this.canonicalEmployeeId(oldId);
          if ((this.employeeSessions.get(id)?.until ?? 0) < session.until)
            this.employeeSessions.set(id, session);
        }
        this.newcomers = saved.newcomers ?? new Map();
        for (const [profileId, session] of this.employeeSessions) {
          const id = this.engine.session(session.token);
          if (id) this.engine.bindProfile(id, profileId);
        }
      }
      // Sessions created before employee activation was introduced cannot resume.
      const active = new Map<string, number>();
      for (const socket of this.sockets()) {
        const attachment = socket.deserializeAttachment() as Attachment;
        attachment.employeeId = this.canonicalEmployeeId(attachment.employeeId);
        socket.serializeAttachment(attachment);
        if (this.validEmployeeSocket(attachment)) {
          active.set(attachment.id, attachment.lastSeenAt ?? attachment.windowAt);
        } else {
          this.engine.disconnect(attachment.id, true);
          socket.close(4008, "Enter your access code to join");
        }
      }
      this.engine.reconcileConnections(active);
      this.engine.tick();
      const snapshot = this.engine.view();
      this.officeUpdates.collect(snapshot);
      if (active.size) {
        // Sockets can outlive this instance. Rebuild their baseline after waking.
        for (const socket of this.sockets()) {
          const { id } = socket.deserializeAttachment() as Attachment;
          this.send(socket, JSON.stringify({type:"snapshot",payload:this.engine.snapshotFor(id,snapshot)}));
        }
      }
      // Persist legacy identity/name migration and discard expired sessions.
      await this.checkpoint();
    });
  }
  private sockets(id?: string): WebSocket[] {
    return this.ctx
      .getWebSockets(id)
      .filter((s) => s.readyState === WebSocket.OPEN);
  }
  private send(socket: WebSocket, message: string) {
    try {
      socket.send(message);
    } catch {
      /* Close handler updates presence. */
    }
  }
  private authenticated(request: Request): boolean {
    const token = cookie(request, "event_admin");
    return !!token && (this.adminSessions.get(token) ?? 0) > Date.now();
  }
  private canonicalEmployeeId(id: string): string {
    // Legacy roster IDs contained a surname. Retain their sessions under the
    // unique first-name ID without keeping a second roster of old names.
    if (typeof id !== "string" || id.startsWith("guest-")) return id;
    return EMPLOYEES.find((employee) => employee.id === id.split("-")[0])?.id ?? id;
  }
  private profileFor(id: string): EmployeeActivationProfile | undefined {
    const employee = EMPLOYEES.find((entry) => entry.id === id && entry.birthdayDay);
    if (employee) return {
      id: employee.id,
      name: employee.name,
      firstName: employee.firstName,
      appearance: employee.appearance,
      previousAppearance: employee.previousAppearance,
    };
    const newcomer = this.newcomers.get(id);
    return newcomer && newcomer.until > Date.now() ? newcomer.profile : undefined;
  }
  private activatedEmployee(request: Request) {
    const token = cookie(request, "event_activation");
    const activation = token ? this.activations.get(token) : undefined;
    if (!activation || activation.until <= Date.now()) return undefined;
    return this.profileFor(activation.employeeId);
  }
  private playerSession(request: Request): { id: string; employeeId: string } | undefined {
    const token = cookie(request, "event_player");
    if (!token) return undefined;
    const entry = [...this.employeeSessions].find(([, session]) =>
      session.token === token && session.until > Date.now());
    if (!entry) return undefined;
    const [employeeId] = entry;
    const activation = this.activatedEmployee(request);
    if (activation && activation.id !== employeeId) return undefined;
    if (!this.profileFor(employeeId)) return undefined;
    const id = this.engine.session(token);
    return id && this.engine.state.players.has(id) ? { id, employeeId } : undefined;
  }
  private validEmployeeSocket(attachment: Attachment): boolean {
    const employeeId = this.canonicalEmployeeId(attachment.employeeId);
    const session = this.employeeSessions.get(employeeId);
    return !!session && session.until > Date.now() &&
      !!this.profileFor(employeeId) &&
      this.engine.session(session.token) === attachment.id;
  }
  private async scheduleAlarm() {
    let deadline = this.engine.nextDeadline ?? Infinity;
    for (const guest of this.newcomers.values()) deadline = Math.min(deadline, guest.until);
    if (Number.isFinite(deadline)) await this.ctx.storage.setAlarm(deadline);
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
    for (const [token, activation] of this.activations)
      if (activation.until <= now) this.activations.delete(token);
    for (const [employeeId, session] of this.employeeSessions)
      if (session.until <= now) this.employeeSessions.delete(employeeId);
    for (const [id, newcomer] of this.newcomers)
      if (newcomer.until <= now) this.newcomers.delete(id);
    const event = this.engine.serialize();
    const pending: Promise<unknown>[] = [];
    const activeKeys = new Set<string>();
    for (const [id,s] of event.entries) {
      const key = "b1:" + event.blackout.runId + ":" + id;
      activeKeys.add(key);
      const signature = JSON.stringify(s);
      if (this.savedOperators.get(key) !== signature) {
        pending.push(this.ctx.storage.put(key,s));
        this.savedOperators.set(key,signature);
      }
    }
    for (const key of this.savedOperators.keys()) if (!activeKeys.has(key)) {
      pending.push(this.ctx.storage.delete(key));
      this.savedOperators.delete(key);
    }
    pending.push(this.ctx.storage.put("state", {
      event: {...event,entries:undefined},
      admins: this.adminSessions,
      activations: this.activations,
      employeeSessions: this.employeeSessions,
      newcomers: this.newcomers,
    }));
    await Promise.all(pending);
    await this.scheduleAlarm();
  }
  /** These immutable result references change when a round settles. */
  private results() {
    const game = this.engine;
    return [game.blackout.view, game.rcRace.results, game.shootout.results, game.swagSprint.results,
      game.danceOff.results, game.cards.eventResults, game.golf.results, game.eventStandings.view];
  }
  private resultsChanged(previous: ReturnType<EventServer["results"]>) {
    return this.results().some((value, index) => value !== previous[index]);
  }
  private scheduleFlush(raceOnly = false) {
    if (this.flushTimer !== undefined) {
      // Any other pending work takes precedence over a motion-only race frame.
      if (!raceOnly) this.raceOnly = false;
      return;
    }
    this.raceOnly = raceOnly;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = undefined;
      this.flushOfficeUpdates(this.raceOnly);
    }, raceOnly ? RC_FRAME_MS : 66);
  }
  /** Publish office interactions and final results without a batching delay. */
  private flushNow() {
    if (this.flushTimer !== undefined) {
      clearTimeout(this.flushTimer);
      this.flushTimer = undefined;
    }
    this.flushOfficeUpdates();
  }
  private flushOfficeUpdates(raceOnly = false) {
    const sockets = this.sockets();
    if (this.motionPending || this.engine.rcRace.needsMotionUpdate) {
      this.motionPending = false;
      const previous = this.results();
      if (raceOnly) this.engine.rcRace.tick(Date.now());
      else this.engine.tick();
      if (this.resultsChanged(previous)) this.scheduleCheckpoint(true);
      if (sockets.length && this.engine.rcRace.needsMotionUpdate) this.scheduleFlush(true);
    }
    if (!sockets.length) {
      this.pendingCards.clear();
      return;
    }
    // Drive packets share one frame for the whole grid. Roster changes, results
    // and clients without compact frame support still take the full office path.
    const race = raceOnly ? this.engine.rcRace.view : null;
    if (race?.phase === "racing" && sockets.every(socket => {
      const attachment = socket.deserializeAttachment() as Attachment;
      return attachment.deltas && attachment.rcFrames;
    })) {
      const payload = this.officeUpdates.raceMotion(race, Date.now());
      if (payload) {
        const message = JSON.stringify({ type: "office:delta", payload });
        for (const socket of sockets) this.send(socket, message);
        return;
      }
    }
    const snapshot = this.engine.view();
    const { delta, compact, motionByFloor } = this.officeUpdates.collect(snapshot);
    const active = this.engine.blackout.active && !this.engine.blackout.view.scenario;
    const transition = active !== this.privateMode;
    this.privateMode = active;
    const common = new Map<string, string>();
    const connected = new Set<string>();
    for (const socket of sockets) {
      const { id, deltas, rcFrames } = socket.deserializeAttachment() as Attachment;
      const floor = this.engine.state.players.get(id)?.floor;
      if (floor === undefined) continue;
      if (this.pendingCards.has(id)) {
        const payload = this.engine.cards.viewFor(id, snapshot.serverTime);
        this.send(socket, JSON.stringify({ type: "cards:state", payload }));
      }
      connected.add(id);
      const basement = floor === BASEMENT_FLOOR;
      const wasInB1 = this.b1Sent.has(id);
      const personal = basement ? this.engine.b1View(id,snapshot.serverTime) : null;
      const key = personal ? JSON.stringify(personal) : "";
      const change = basement && key !== this.b1Sent.get(id);
      if (basement) this.b1Sent.set(id,key);
      else this.b1Sent.delete(id);
      const motion = motionByFloor.get(floor);
      if (transition || basement !== wasInB1 || !deltas) {
        this.send(socket, JSON.stringify({type:"snapshot",payload:this.engine.snapshotFor(id,snapshot)}));
        continue;
      }
      if (basement) {
        const privateMotion = active ? motion?.filter(p => p.id === id) : motion;
        const players = active ? delta.players?.filter(p => p.floor !== BASEMENT_FLOOR || p.id === id) : delta.players;
        const hidden = active ? delta.players?.filter(p => p.floor === BASEMENT_FLOOR && p.id !== id).map(p => p.id) : undefined;
        const removed = hidden?.length ? [...(delta.removed ?? []), ...hidden] : delta.removed;
        if (!change && !privateMotion?.length && !players?.length && !removed && !delta.world) continue;
        const world = change ? {...delta.world,...personal} : delta.world;
        this.send(socket, JSON.stringify({type:"office:delta",payload:{...delta,players,removed,motion:privateMotion,world}}));
        continue;
      }
      if (!motion && !delta.players && !delta.removed && !delta.world) continue;
      const update = rcFrames && compact ? compact : delta;
      const group = (update === compact ? "rc" : "full") + (motion ? floor : "");
      let message = common.get(group);
      if (!message) {
        message = JSON.stringify({type:"office:delta",payload:{...update,motion}});
        common.set(group,message);
      }
      this.send(socket,message);
    }
    this.pendingCards.clear();
    for (const id of this.b1Sent.keys()) if (!connected.has(id)) this.b1Sent.delete(id);
  }
  private scheduleCheckpoint(immediate = false) {
    if (immediate) this.ctx.waitUntil(this.checkpoint());
    else if (this.saveTimer === undefined)
      this.saveTimer = setTimeout(() => {
        this.saveTimer = undefined;
        this.ctx.waitUntil(this.checkpoint());
      }, 1000);
  }
  private changed(immediate = false, immediateFlush = false) {
    if (immediateFlush) this.flushNow();
    else this.scheduleFlush();
    this.scheduleCheckpoint(immediate);
  }
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      // Alarms and office traffic advance the simulation. Reading a dashboard tab
      // should not tick every game or schedule a broadcast to every office client.
      if (pathname === "/api/admin/state" && request.method === "GET" && url.searchParams.has("view")) {
        if (!this.authenticated(request)) return json({ error: "Please sign in." }, 401);
        const view = url.searchParams.get("view")!;
        if (!isAdminView(view)) return json({ error: "Unknown dashboard view." }, 400);
        const snapshot = this.engine.adminSnapshot(view);
        if (snapshot.view !== "event-standings") return json(snapshot);

        // Standings (including trophies) keep their identity until a row changes.
        // Scoring controls can change independently of the rows.
        const scoring = JSON.stringify(snapshot.eventScoring);
        if (this.standingsVersion?.rows !== snapshot.eventStandings || this.standingsVersion.scoring !== scoring) {
          this.standingsVersion = { rows: snapshot.eventStandings, scoring, tag: `W/"${crypto.randomUUID()}"` };
        }
        const ETag = this.standingsVersion.tag;
        if (request.headers.get("If-None-Match") === ETag)
          return new Response(null, { status: 304, headers: { ETag, "Cache-Control": "no-store" } });
        return json(snapshot, 200, { ETag });
      }
      const previous = this.results();
      this.engine.tick();
      if (this.resultsChanged(previous)) await this.checkpoint();
      this.scheduleFlush();
      if ((pathname === "/api/b1/tanner" || pathname === "/api/b1/files") && request.method === "POST") {
        const body = await readBody(request);
        const player = this.playerSession(request);
        if (!player || body?.selfId !== player.id) return json({ error: "Join the event first." }, 401);
        const ctx = this.engine.consoleContext(player.id, body.runId);
        if (!ctx) return json({ error: "Sign in at an active B1 console." }, 403);
        if (pathname === "/api/b1/files") {
          const path = body.path;
          if (typeof path !== "string" || path.length > 110 || !path.startsWith("/"))
            return json({error: "Invalid path."}, 400);
          if (!ctx.mainframe.channels) return json({error: "No active storage channels."}, 409);
          const tree = filesystem(shellGuest(ctx.os,body.node), ctx.mainframe, ctx.cluster);
          const content = tree.get(path);
          if (content === undefined) return json({error: "Path unavailable. Refresh the parent folder."}, 404);
          if (content !== null) return json({path, text: redactConsoleText(content)});
          const prefix = path === "/" ? "/" : path + "/";
          const entries = [...tree].filter(([name]) => name !== path && name.startsWith(prefix) &&
            !name.slice(prefix.length).includes("/")).map(([name,value]) => ({ path: name, folder: value === null }));
          return json({ path, entries });
        }
        const valid = () => this.playerSession(request)?.id === player.id &&
          this.engine.consoleContext(player.id, body.runId)?.cluster === ctx.cluster;
        const reply = await this.tanner.chat(this.ctx.id.toString() + "/" + player.employeeId,
          player.id + "/" + body.runId + "/" + this.engine.blackout.view.phase, body.question, ctx, this.env.OPENCODE_KEY?.trim(), valid);
        return json(reply, "status" in reply ? reply.status : 200);
      }
      if (pathname === "/api/activate" && request.method === "POST") {
        // Read first so concurrent valid sign-ins from a shared office IP
        // never count as failures while another request body is in flight.
        const body = await readBody(request);
        const key = `activate:${request.headers.get("CF-Connecting-IP") ?? "local"}`;
        const now = Date.now();
        for (const [attemptKey, attempt] of this.attempts)
          if (attempt.until <= now) this.attempts.delete(attemptKey);
        const attempt = this.attempts.get(key) ?? { count: 0, until: now + 60_000 };
        if (attempt.count >= 20)
          return json({ error: "Too many access attempts. Try again in a minute." }, 429);
        const code = typeof body?.activationCode === "string" && body.activationCode.length <= 128
          ? normalizeActivationCode(body.activationCode) : "";
        const isGuestCode = code === "dot10";
        const matches = code ? EMPLOYEES.filter((employee) =>
          employee.birthdayDay && normalizeActivationCode(`${employee.firstName}${employee.birthdayDay}`) === code) : [];
        // Missing birthdays and duplicate codes never grant an arbitrary identity.
        if (!isGuestCode && matches.length !== 1) {
          attempt.count++;
          this.attempts.set(key, attempt);
          return json({ error: "That access code was not recognized. Please try again." }, 401);
        }
        this.attempts.delete(key);
        const previousGuest = isGuestCode ? this.activatedEmployee(request) : undefined;
        const employee = isGuestCode
          ? previousGuest?.isGuest ? previousGuest : createNewcomer()
          : this.profileFor(matches[0].id)!;
        if (employee.isGuest)
          this.newcomers.set(employee.id, { profile: employee, until: now + EMPLOYEE_SESSION_MS });
        const previousToken = cookie(request, "event_activation");
        if (previousToken) this.activations.delete(previousToken);
        const token = crypto.randomUUID();
        this.activations.set(token, { employeeId: employee.id, until: now + EMPLOYEE_SESSION_MS });
        await this.checkpoint();
        return json({ employee }, 200, {
          "Set-Cookie": setCookie(request, "event_activation", token, EMPLOYEE_SESSION_MS / 1000),
        });
      }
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
        if (pathname === "/api/admin/action" && request.method === "POST") {
          const view = url.searchParams.get("view");
          if (view !== null && !isAdminView(view)) return json({ error: "Unknown dashboard view." }, 400);
          return await this.adminAction(request, view);
        }
        if (pathname === "/api/admin/logout" && request.method === "POST") {
          this.adminSessions.delete(cookie(request, "event_admin")!);
          await this.checkpoint();
          return json({ ok: true }, 200, {
            "Set-Cookie": setCookie(request, "event_admin", "", 0),
          });
        }
        return json({ error: "Not found." }, 404);
      }
      if (pathname === "/api/session" && request.method === "GET") {
        const session = this.playerSession(request);
        return session
          ? json({ selfId: session.id })
          : new Response(null, {
              status: 204,
              headers: { "Cache-Control": "no-store" },
            });
      }
      if (pathname === "/api/join" && request.method === "POST") {
        const employee = this.activatedEmployee(request);
        if (!employee)
          return json({ error: "Your access has expired. Go back and enter your access code again." }, 401);
        const options = (await readBody(request)) as JoinOptions;
        if (typeof options?.employeeId !== "string" || this.canonicalEmployeeId(options.employeeId) !== employee.id)
          return json({ error: "Your access changed in another tab. Go back and enter your access code again." }, 401);
        const firstName = typeof options?.name === "string"
          ? options.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().split(/\s+/)[0].slice(0, 18) : "";
        if (
          !options ||
          typeof options.name !== "string" ||
          firstName.length < 2
        )
          return json(
            { error: "Enter a first name with at least two characters." },
            400,
          );
        const appearance = readAppearance(options.appearance);
        if (!appearance)
          return json({ error: "Choose a valid avatar before joining the office." }, 400);
        const previous = this.employeeSessions.get(employee.id);
        const session = this.engine.join(
          previous && previous.until > Date.now() ? previous.token : null,
          { ...options, name: firstName, preset: "custom", appearance },
        );
        this.employeeSessions.set(employee.id, { token: session.token, until: Date.now() + EMPLOYEE_SESSION_MS });
        this.engine.bindProfile(session.id, employee.id);
        const newcomer = this.newcomers.get(employee.id);
        if (newcomer) newcomer.until = Date.now() + EMPLOYEE_SESSION_MS;
        await this.checkpoint();
        return json({ selfId: session.id }, 200, {
          "Set-Cookie": setCookie(
            request,
            "event_player",
            session.token,
            EMPLOYEE_SESSION_MS / 1000,
          ),
        });
      }
      if (pathname === "/api/exit" && request.method === "POST") {
        const id = this.playerSession(request)?.id;
        const body = await readBody(request).catch(() => null);
        if (!id) return json({ ok: true });
        if (body?.selfId !== undefined && body.selfId !== id)
          return json({ error: "Your access changed in another tab." }, 401);
        this.engine.markPageExit(id);
        this.changed(false, true);
        await this.checkpoint();
        return json({ ok: true });
      }
      if (pathname === "/api/leave" && request.method === "POST") {
        const id = this.playerSession(request)?.id;
        const body = await readBody(request).catch(() => null);
        if (!id)
          return json({ error: "Enter the event before leaving it." }, 401);
        if (body?.selfId !== undefined && body.selfId !== id)
          return json({ error: "Your access changed in another tab. This player cannot be signed out here." }, 401);
        this.engine.disconnect(id, true);
        for (const socket of this.sockets(id))
          socket.close(1000, "Left event");
        this.changed(false, true);
        await this.checkpoint();
        return json({ ok: true });
      }
      if (pathname === "/api/play" && request.method === "GET") {
        if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket")
          return json({ error: "WebSocket upgrade required." }, 426);
        const session = this.playerSession(request);
        if (!session)
          return json({ error: "Enter your access code and join the event first." }, 401);
        if (url.searchParams.get("selfId") !== session.id)
          return json({ error: "Your access changed in another tab. Enter your access code again." }, 401);
        const { id, employeeId } = session;
        if (!this.engine.allowEntry(id, employeeId))
          return json({ error: "Your access changed. Enter the office again." }, 401);
        const [client, server] = Object.values(new WebSocketPair());
        const oldSockets = this.sockets(id);
        const now = Date.now();
        server.serializeAttachment({
          id,
          employeeId,
          windowAt: now,
          messages: 0,
          lastSeenAt: now,
          deltas: url.searchParams.get("updates") === "delta",
          rcFrames: url.searchParams.get("rc") === "1",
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
  private async adminAction(request: Request, view: AdminView | null): Promise<Response> {
    const body = await readBody(request).catch(() => null);
    this.engine.tick();
    let message: string;
    switch (body?.action) {
      case "trigger-blackout":
      case "start-blackout":
      case "extend-blackout":
      case "end-blackout":
      case "cancel-blackout":
        if (!this.engine.controlBlackout(body))
          return json({error:"Operation unavailable. Check the current round and remaining scored games."},409);
        message = ({
          "trigger-blackout":"Emergency lighting is on. The clock is stopped.",
          "start-blackout":this.engine.blackout.view.scenario ? "Team defense started. All desks share the same incident." : "Clock started. Private machines released.",
          "extend-blackout":"Added five minutes.",
          "end-blackout":"Services restored. Results published.",
          "cancel-blackout":"Services restored. No results recorded.",
        } as Record<string,string>)[body.action];
        break;
      case "call-security": {
        if (typeof body.playerId !== "string" || !body.playerId || !isTimeoutSeconds(body.seconds))
          return json({ error: "Choose a player and a valid timeout." }, 400);
        if (!this.engine.callSecurity(body.playerId, body.seconds))
          return json({ error: "That player is offline or already with security." }, 409);
        message = "Security dispatched. The timeout starts at the elevator.";
        break;
      }
      case "release-security": {
        if (typeof body.playerId !== "string" || !this.engine.releaseSecurity(body.playerId, body.startedAt))
          return json({ error: "That timeout is no longer active." }, 409);
        message = "Released to reception.";
        break;
      }
      case "move": {
        if (this.engine.positioningPlayers)
          return json({ error: "Players are in position. Wait until play begins to move them." }, 409);
        if (!isFloorId(body.from) || !isFloorId(body.to) || body.from === body.to ||
          (body.playerId !== undefined && (typeof body.playerId !== "string" || !body.playerId))) {
          return json({ error: "Choose two different floors." }, 400);
        }
        const moved = this.engine.movePlayers(body.from, body.to, body.playerId);
        if (!moved) return json({ error: "No matching players are on that floor anymore." }, 409);
        message = `Moved ${moved} ${moved === 1 ? "player" : "players"}.`;
        break;
      }
      case "gather": {
        if (this.engine.blackout.active) return json({error:"Finish Blackout before gathering players."},409);
        if (this.engine.hostedGameRunning)
          return json({ error: "Finish or cancel the group game before gathering everyone." }, 409);
        const gathered = this.engine.gatherAtReception();
        if (!gathered) return json({ error: "No one is connected to gather." }, 409);
        message = `Gathered ${gathered} ${gathered === 1 ? "player" : "players"} at reception.`;
        break;
      }
      case "announce": {
        const result = this.engine.announce(body.text, body.priority === true);
        if (!result) return json({ error: "Write an announcement first." }, 400);
        if (result === "full")
          return json({ error: "An announcement is already queued. Send now or wait until recovery." }, 409);
        message = result === "queued" ? "Announcement queued until recovery." : "Announcement sent to the office.";
        break;
      }
      case "prepare-game": {
        if (!isHostedGame(body.game)) return json({ error: "Choose a hosted group game." }, 400);
        if (body.format !== undefined && body.format !== "tables" && body.format !== "long-table")
          return json({ error: "Choose a card event format." }, 400);
        if (body.format !== undefined && body.game !== "dot-bluff")
          return json({ error: "Card event formats only apply to This.Cards." }, 400);
        let duel: DuelSettings | undefined;
        if (body.game === "dot-clash") {
          const { rounds, seconds } = body.duel ?? {};
          if (!Number.isInteger(rounds) || rounds < 1 || rounds > maxDuelRounds(this.engine.capacity) ||
              !DUEL_SECONDS.includes(seconds))
            return json({ error: "Choose a valid round count and a 30, 40 or 50 second duel." }, 400);
          duel = { rounds, seconds };
        } else if (body.duel !== undefined) return json({ error: "Duel settings only apply to Dot Clash Duel." }, 400);
        const lobby = this.engine.prepareHostedGame(body.game, body.scored !== false, body.format, duel);
        if (!lobby) return json({ error: "A group game is already waiting or running." }, 409);
        message = `${lobby.title ?? EVENT_GAMES[lobby.game]} is set up. Select Start game to begin.`;
        break;
      }
      case "start-game": {
        const lobby = this.engine.hostedLobby;
        if (!lobby || body.lobbyId !== lobby.id)
          return json({ error: "That game is no longer waiting to start." }, 409);
        if (!this.engine.startHostedGame(lobby.id)) {
          const minimum = HOSTED_GAME_MIN_PLAYERS[lobby.game];
          return json({ error: `${lobby.title ?? EVENT_GAMES[lobby.game]} needs at least ${minimum} online ${minimum === 1 ? "player" : "players"}.` }, 409);
        }
        message = `${lobby.title ?? EVENT_GAMES[lobby.game]} is starting as a ${lobby.scored ? "scored" : "practice"} round.`;
        break;
      }
      case "cancel-game":
        if (!this.engine.cancelHostedGame(body.lobbyId))
          return json({ error: "That game is no longer waiting to start." }, 409);
        message = "Game canceled. Players have returned to the office.";
        break;
      case "end-race":
        if (!this.engine.rcRace.end(body.raceId))
          return json({ error: "That race has already ended." }, 409);
        message = "The group race has ended.";
        break;
      case "end-shootout":
        if (!this.engine.shootout.end(body.shootoutId))
          return json({ error: "That shootout has already ended." }, 409);
        message = "The Basketball Shootout has ended.";
        break;
      case "end-swag":
        if (!this.engine.swagSprint.end(body.sprintId))
          return json({ error: "That sprint has already ended." }, 409);
        message = "The Swag Box Sprint has ended.";
        break;
      case "set-local-dance":
        if (typeof body.enabled !== "boolean")
          return json({ error: "Choose whether to allow player-started Dance-offs." }, 400);
        this.engine.danceOff.setLocalEnabled(body.enabled);
        message = body.enabled ? "Player-started Dance-offs are enabled." : "Player-started Dance-offs are disabled.";
        break;
      case "end-dance":
        if (!this.engine.danceOff.end(body.roundId))
          return json({ error: "That Dance-off is no longer running." }, 409);
        message = "The Dance-off has ended.";
        break;
      case "pause-duel":
      case "resume-duel": {
        const pause = body.action === "pause-duel";
        if (!body.eventId || !this.engine.cards.pauseTournament(body.eventId, pause))
          return json({ error: "This tournament has already changed." }, 409);
        message = pause ? "Duels paused." : "Duels resumed.";
        break;
      }
      case "end-card-event":
        if (!this.engine.cards.endEvent(body.eventId))
          return json({ error: "That card event has already ended." }, 409);
        message = `${this.engine.cards.eventResults?.title ?? "This.Cards"} has ended.`;
        break;
      case "end-golf":
        if (!this.engine.golf.end(body.golfId))
          return json({ error: "That tournament has already ended." }, 409);
        message = "The Desk Golf Tournament has ended.";
        break;
      case "score-next":
        if ((body.game !== "dance-off" && body.game !== "dot-clash") || typeof body.enabled !== "boolean")
          return json({ error: "Choose Dance-off or Dot Clash." }, 400);
        if (!this.engine.eventStandings.setArmed(body.game, body.enabled))
          return json({ error: "All scored rounds for that game are complete." }, 409);
        // A host can toggle back to the previous setting between two polls.
        this.standingsVersion = undefined;
        message = body.enabled ? `The next ${EVENT_GAMES[body.game as "dance-off" | "dot-clash"]} will be scored.` : "The next round will be practice.";
        break;
      default:
        return json({ error: "Unknown dashboard action." }, 400);
    }
    await this.checkpoint();
    this.flushNow();
    return json({ message, stats: view ? this.engine.adminSnapshot(view) : this.engine.stats() });
  }

  async webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const attachment = socket.deserializeAttachment() as Attachment;
    if (!this.validEmployeeSocket(attachment)) {
      socket.close(4008, "Your access has expired");
      return;
    }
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
    let packet: { type: string; payload: unknown };
    try {
      packet = JSON.parse(message);
    } catch {
      socket.close(1003, "Invalid message");
      return;
    }
    if (!packet || typeof packet.type !== "string") return;
    attachment.lastSeenAt = now;
    socket.serializeAttachment(attachment);
    if (packet.type === "leave") {
      this.engine.disconnect(attachment.id, true);
      socket.close(1000, "Left event");
      this.changed(false, true);
      await this.checkpoint();
      return;
    }
    if (packet.type === "ping" || packet.type === "activity") {
      this.engine.handle(attachment.id, packet.type, packet.payload);
      if (packet.type === "activity") {
        this.scheduleCheckpoint();
        // Opening or closing the B1 console changes the shared telemetry section.
        if (!(packet.payload as { input?: boolean } | null)?.input) this.scheduleFlush();
      }
      return;
    }
    const action = (packet.payload as { action?: unknown } | null)?.action;
    const drive = packet.type === "rc-race" && action === "drive";
    if (packet.type === "move" || drive) {
      // Validate each move and timestamp each steering change on receipt.
      // Batch simultaneous drivers into the next race frame.
      this.engine.handle(attachment.id, packet.type, packet.payload);
      this.motionPending = true;
      this.scheduleFlush(drive);
      this.scheduleCheckpoint();
      return;
    }
    const previous = this.results();
    this.engine.tick();
    const outcome = this.engine.handle(attachment.id, packet.type, packet.payload);
    const resultsChanged = this.resultsChanged(previous);
    // Simultaneous shots, votes and dance steps need a single shared update.
    const gameInput = packet.type === "basketball-shootout" || packet.type === "group-swag-sprint" ||
      packet.type === "group-desk-golf" || packet.type === "cards" ||
      packet.type === "dance-off" || packet.type === "photo-booth";
    // Console replies go directly to their owner. Coalesce dashboard and telemetry
    // updates from simultaneous operators instead of flushing the whole office per command.
    const consoleInput = packet.type === "b1" || packet.type === "dot-os";
    const privateInput = consoleInput && this.engine.blackout.active;
    const immediate = outcome === "training-progress" || resultsChanged || outcome === "blackout-verified" || (consoleInput && !privateInput);
    this.changed(immediate, resultsChanged || (!gameInput && !privateInput));
  }
  async webSocketClose(socket: WebSocket, code: number, reason: string) {
    try {
      socket.close(code === 1005 || code === 1006 ? 1000 : code, reason);
    } catch {
      /* Already closed. */
    }
    const attachment = socket.deserializeAttachment() as Attachment;
    if (!this.sockets(attachment.id).length)
      this.engine.disconnect(attachment.id);
    this.changed(false, true);
    await this.checkpoint();
  }
  async webSocketError(socket: WebSocket) {
    await this.webSocketClose(socket, 1011, "Connection interrupted");
  }
  async alarm() {
    this.engine.tick();
    for (const socket of this.sockets()) {
      const attachment = socket.deserializeAttachment() as Attachment;
      const { id } = attachment;
      if (!this.validEmployeeSocket(attachment)) {
        this.engine.disconnect(id, true);
        socket.close(4008, "Your access has expired");
      } else if (!this.engine.state.players.get(id)?.connected)
        socket.close(4000, "Heartbeat expired");
    }
    this.changed(false, true);
    await this.checkpoint();
  }
}
