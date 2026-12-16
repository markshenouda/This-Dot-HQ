import { CARD_FAMILIES, type CardFamily } from "../../shared/cardCatalog";
import type { CardEventView } from "../../shared/cardGames";
import type { FloorId } from "../../shared/constants";
import {
  DUEL, duelMoves, duelTurn, maxDuelRounds, type DuelFighter, type DuelLock, type DuelMatch,
  type DuelMove, type DuelPhase, type DuelSettings, type DuelStanding, type Pair,
} from "../../shared/duel";

export interface Entrant { id: string; name: string; profileId?: string; returnFloor: FloorId; }
interface Player extends Entrant, Omit<DuelStanding, "place"> {
  moved: boolean;
  played: boolean;
}
export interface Tournament extends DuelSettings {
  id: string;
  scored: boolean;
  startsAt: number;
  deadline: number;
  pausedAt: number | null;
  phase: DuelPhase;
  round: number;
  completed: number;
  turn: number;
  players: Map<string, Player>;
  matches: DuelMatch[];
  locks: Map<string, DuelLock>;
}

// Keep one fixed seat and rotate the rest of the shuffled roster. An empty seat
// gives each player exactly one rest over a full odd-sized tournament.
export function pairRound(ids: string[], round: number): Pair<string | null>[] {
  const ring: (string | null)[] = ids.slice(1);
  if (ids.length % 2) ring.push(null);
  const seats = [ids[0], ...ring.slice(round - 1), ...ring.slice(0, round - 1)];
  const pairs: Pair<string | null>[] = [];
  for (let i = 0; i < seats.length / 2; i++) pairs.push([seats[i], seats[seats.length - i - 1]]);
  return pairs;
}

export function prepareTournament(id: string, entrants: Entrant[], options: DuelSettings, scored: boolean): Tournament {
  const t: Tournament = {
    id, scored, startsAt: 0, deadline: 0, pausedAt: null, phase: "prepared", round: 0, turn: 0, completed: 0,
    seconds: options.seconds, rounds: Math.min(options.rounds, maxDuelRounds(entrants.length)),
    players: new Map(entrants.map(p => [p.id, { ...p, left: false, moved: false, played: false,
      score: 0, wins: 0, draws: 0, losses: 0, rests: 0, margin: 0 }])),
    matches: [], locks: new Map(),
  };
  beginRound(t);
  return t;
}

export function startTournament(t: Tournament, now: number): boolean {
  if (t.phase !== "prepared" || !t.matches.length) return false;
  t.startsAt = now;
  t.phase = "picking";
  t.deadline = now + DUEL.pickMs;
  return true;
}

function beginRound(t: Tournament, now?: number) {
  t.round++;
  t.turn = 0;
  if (now !== undefined) {
    t.phase = "picking";
    t.deadline = now + DUEL.pickMs;
  }
  t.locks.clear();
  t.matches = [];
  for (const p of t.players.values()) p.moved = false;
  for (const [a,b] of pairRound([...t.players.keys()], t.round)) {
    if (!a || !b || t.players.get(a)!.left || t.players.get(b)!.left) continue;
    t.matches.push({ ids: [a,b], fighters: null, last: null, outcome: null, winner: null });
  }
  if (now !== undefined && !t.matches.length) reveal(t, now);
}

function beginTurn(t: Tournament, now: number) {
  t.phase = "choosing";
  t.turn++;
  t.deadline = now + t.seconds * 1000 / DUEL.turns - DUEL.revealMs;
  t.locks.clear();
}

function starter(t: Tournament, id: string): DuelFighter {
  const family = t.locks.get(id)?.choice as CardFamily | undefined;
  return { id, family: family ?? CARD_FAMILIES[(t.round - 1) % CARD_FAMILIES.length], hp: DUEL.hp, energy: 1 };
}

function resolveMatch(t: Tournament, match: DuelMatch) {
  if (!match.fighters) return;
  const [a,b] = match.ids;
  const move = (id: string) => (t.locks.get(id)?.choice ?? "guard") as DuelMove;
  const result = duelTurn(match.fighters, [move(a), move(b)], [!t.locks.has(a), !t.locks.has(b)]);
  Object.assign(match, result);
  const [first,second] = result.fighters;
  const knockout = !first.hp || !second.hp;
  if (!knockout && t.turn < DUEL.turns) return;
  const active = match.ids.filter(id => t.players.get(id)!.moved);
  if (active.length < 2) {
    match.outcome = active.length ? "forfeit" : "idle";
    match.winner = active[0] ?? null;
  } else {
    match.outcome = knockout ? "knockout" : "health";
    match.winner = first.hp === second.hp ? null : first.hp > second.hp ? a : b;
  }
}

// Commit the round as one unit. A host stop cannot score half a draw.
function settle(t: Tournament) {
  const seated = new Set<string>();
  for (const match of t.matches) {
    for (const i of [0,1] as const) {
      const p = t.players.get(match.ids[i])!;
      seated.add(p.id);
      p.played ||= p.moved;
      if (match.outcome === "idle") continue;
      if (match.fighters && match.outcome !== "forfeit")
        p.margin += match.fighters[i].hp - match.fighters[1-i].hp;
      if (match.winner === null) { p.draws++; p.score++; }
      else if (match.winner === p.id) { p.wins++; p.score += 2; }
      else p.losses++;
    }
  }
  for (const p of t.players.values()) {
    if (!p.left && !seated.has(p.id)) { p.rests++; p.score++; }
  }
  t.completed = t.round;
}

function reveal(t: Tournament, now: number) {
  t.locks.clear();
  t.phase = "reveal";
  t.deadline = now + DUEL.revealMs;
  if (t.completed < t.round && t.matches.every(m => m.outcome)) settle(t);
}

function advance(t: Tournament, now: number) {
  if (t.phase === "picking") {
    for (const match of t.matches) if (!match.outcome)
      match.fighters = [starter(t, match.ids[0]), starter(t, match.ids[1])];
    beginTurn(t, now);
  } else if (t.phase === "choosing") {
    for (const match of t.matches) if (!match.outcome) resolveMatch(t, match);
    reveal(t, now);
  } else if (t.completed === t.round) {
    if (t.completed === t.rounds) return true;
    beginRound(t, now);
  } else beginTurn(t, now);
  return false;
}

function advanceIfReady(t: Tournament, now: number) {
  if (t.pausedAt !== null || t.phase === "reveal") return;
  const open = t.matches.filter(m => !m.outcome);
  if (!open.length) reveal(t, now);
  else if (open.every(m => m.ids.every(id => t.locks.has(id)))) advance(t, now);
}

export function lockDuel(t: Tournament, id: string, data: Record<string, unknown>, now: number): boolean {
  if (t.phase === "prepared" || t.pausedAt !== null || now >= t.deadline || data.eventId !== t.id || data.round !== t.round ||
      data.turn !== t.turn || t.phase === "reveal" || t.locks.has(id)) return false;
  const match = t.matches.find(m => !m.outcome && m.ids.includes(id));
  if (!match) return false;
  const fighter = match.fighters?.find(f => f.id === id);
  const choices: readonly string[] = fighter ? duelMoves(fighter) : CARD_FAMILIES;
  if (typeof data.choice !== "string" || !choices.includes(data.choice)) return false;
  t.locks.set(id, { eventId: t.id, round: t.round, turn: t.turn, choice: data.choice as DuelLock["choice"] });
  if (fighter) t.players.get(id)!.moved = true;
  advanceIfReady(t, now);
  return true;
}

export function withdraw(t: Tournament, id: string, now: number) {
  const p = t.players.get(id);
  if (!p || p.left) return;
  p.left = true;
  t.locks.delete(id);
  const match = t.matches.find(m => !m.outcome && m.ids.includes(id));
  if (match) {
    match.outcome = "forfeit";
    match.winner = match.ids.find(other => other !== id)!;
  }
  if (t.matches.every(m => m.outcome) && t.completed < t.round) reveal(t, t.pausedAt ?? now);
  else advanceIfReady(t, now);
}

export function pauseDuel(t: Tournament, pause: boolean, now: number): boolean {
  if (t.phase === "prepared" || pause === (t.pausedAt !== null)) return false;
  if (pause) t.pausedAt = now;
  else {
    t.deadline += now - t.pausedAt!;
    t.pausedAt = null;
    advanceIfReady(t, now);
  }
  return true;
}

export function tickDuel(t: Tournament, now: number) {
  if (t.phase === "prepared") return null;
  if ([...t.players.values()].filter(p => !p.left).length < 2) return "not-enough-players";
  while (t.pausedAt === null && now >= t.deadline) {
    if (advance(t, t.deadline)) return "complete";
  }
  return null;
}

export function duelStandings(t: Tournament, final = false): DuelStanding[] {
  const list = [...t.players.values()];
  // A rest is worth a point, but it can't make someone champion of an idle room.
  const contested = list.some(p => !p.left && (p.played || p.wins > 0));
  const eligible = (p: Player) => !p.left && (!final || p.played || p.wins > 0 ||
    (contested && p.rests > 0 && p.rests === t.completed));
  const compare = (a: Player, b: Player) => Number(eligible(b)) - Number(eligible(a)) ||
    b.score - a.score || b.margin - a.margin || b.wins - a.wins;
  list.sort((a,b) => compare(a,b) || a.name.localeCompare(b.name));
  let place = 0;
  return list.map((p,i) => {
    if (!i || compare(p, list[i-1])) place = i+1;
    const { id, name, score, wins, losses, draws, rests, margin, left } = p;
    return { id, name, score, wins, losses, draws, rests, margin, left, place: eligible(p) ? place : null };
  });
}

export function tournamentView(t: Tournament): CardEventView {
  const seats: CardEventView["seats"] = [];
  const seated = new Set<string>();
  t.matches.forEach((match,i) => match.ids.forEach((id,index) => {
    if (!t.players.get(id)!.left) { seats.push({ id, table: i+1, index }); seated.add(id); }
  }));
  for (const p of t.players.values()) if (!p.left && !seated.has(p.id)) seats.push({ id:p.id, table:0, index:0 });
  const battleMs = t.seconds * 1000;
  const laterRoundsMs = (t.rounds - t.round) * (DUEL.pickMs + battleMs);
  const laterTurnsMs = t.completed === t.round ? 0 : (DUEL.turns - t.turn) * battleMs / DUEL.turns;
  return {
    id:t.id, format:"duel", phase:t.deadline ? "playing" : "prepared", startsAt:t.startsAt,
    endsAt:t.deadline ? t.deadline + laterRoundsMs + laterTurnsMs + (t.phase === "choosing" ? DUEL.revealMs : 0) : 0,
    seats, tableCount:t.matches.length, finishedTables:t.matches.filter(m => m.outcome).length,
    turn:t.turn, turns:DUEL.turns,
    duel:{ scored:t.scored, rounds:t.rounds, seconds:t.seconds, round:t.round, phase:t.phase,
      deadline:t.deadline, pausedAt:t.pausedAt, matches:t.matches, standings:duelStandings(t) },
  };
}
