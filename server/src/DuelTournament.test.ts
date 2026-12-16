import assert from "node:assert/strict";
import test from "node:test";
import { DUEL, duelTurn, maxDuelRounds, type DuelFighter, type DuelMove } from "../../shared/duel";
import {
  prepareTournament, startTournament, duelStandings, lockDuel, pairRound, pauseDuel, tickDuel, tournamentView, withdraw, type Tournament,
} from "./DuelTournament";

function prepared(n = 2, rounds = 6) {
  return prepareTournament("cup", Array.from({ length: n }, (_, i) => ({
    id: String(i), name: "Player " + i, returnFloor: 1 as const,
  })), { rounds, seconds: 50 }, true);
}

function tournament(n = 2, rounds = 6) {
  const t = prepared(n, rounds);
  assert.ok(startTournament(t, 100));
  return t;
}
const submit = (t: Tournament, id: string, choice: string, now = t.deadline - 1) =>
  lockDuel(t, id, { eventId: t.id, round: t.round, turn: t.turn, choice }, now);
const ready = (t: Tournament, first: string, second: string) => {
  assert.ok(submit(t, "0", first));
  assert.ok(submit(t, "1", second));
};

test("prepared matches stay assigned without a pick clock until the host starts once", () => {
  const t = prepared(5);
  const opening = structuredClone(tournamentView(t));
  assert.equal(opening.phase, "prepared");
  assert.equal(opening.seats.length, 5);
  assert.equal(opening.duel?.matches.length, 2);
  assert.equal(opening.duel?.deadline, 0);
  assert.equal(tickDuel(t, 1_000_000), null);
  assert.equal(submit(t, "0", "fire", 1_000_000), false);
  assert.equal(pauseDuel(t, true, 1_000_000), false);
  assert.deepEqual(tournamentView(t), opening);
  assert.ok(startTournament(t, 1_000_000));
  assert.equal(startTournament(t, 1_000_500), false);
  assert.equal(t.deadline, 1_000_000 + DUEL.pickMs);
  assert.deepEqual(tournamentView(t).seats, opening.seats);
});

test("round robin never repeats a pair or gives someone a second bye", () => {
  for (let n = 2; n <= 100; n++) {
    const players = Array.from({ length:n }, (_,i) => String(i));
    const seen = new Set<string>();
    for (let r = 1; r <= maxDuelRounds(n); r++) {
      const pairs = pairRound(players, r);
      assert.equal(new Set(pairs.flat()).size, n + n % 2);
      for (const pair of pairs) {
        const key = pair.sort().join("/");
        assert.ok(!seen.has(key));
        seen.add(key);
      }
    }
    assert.equal(seen.size, n * (n-1) / 2 + (n % 2 ? n : 0));
  }
});

test("specials, counters, evolution and energy are simultaneous", () => {
  const f = (family: DuelFighter["family"], energy=3): DuelFighter => ({id: family, hp: 8, energy, family});
  for (const [first, second, expected] of [
    ["plant","fire",[4,4]], ["fire","water",[3,3]], ["electric","plant",[4,6]],
  ] as const) {
    const { fighters } = duelTurn([f(first),f(second)],["special","special"]);
    assert.deepEqual(fighters.map(p=>p.hp),expected);
    assert.ok(fighters.every(p=>p.energy===0));
  }
  const drain = duelTurn([f("electric"), f("plant",1)],["special","charge"]);
  assert.equal(drain.fighters[1].energy,1);
  assert.equal(drain.last.drained[1],2);
  const caught = duelTurn([f("water"), f("fire")],["guard","special"]);
  assert.deepEqual(caught.fighters.map(p=>[p.hp,p.energy]),[[8,3],[6,0]]);
  const feint = duelTurn([f("electric"), f("fire")],["guard","feint"]);
  assert.deepEqual(feint.fighters.map(p=>[p.hp,p.energy]),[[3,3],[8,3]]);
});

test("private choices lock once and stale, impossible and paused actions fail", () => {
  const t = tournament();
  assert.equal(t.rounds,1);
  assert.ok(!submit(t,"0","guard"));
  assert.ok(submit(t,"0","fire",110));
  assert.ok(!submit(t,"0","water"));
  assert.ok(!JSON.stringify(tournamentView(t)).includes("fire"));
  const restored = structuredClone(t);
  assert.ok(pauseDuel(restored,true,120));
  assert.ok(!submit(restored,"1","plant"));
  assert.equal(tickDuel(restored,100_000),null);
  assert.ok(pauseDuel(restored,false,100_000));
  assert.equal(restored.deadline,107_980);
  assert.equal(tournamentView(restored).endsAt,157_980);
  assert.ok(submit(restored,"1","plant"));
  assert.ok(!submit(restored,"1","special"));
  assert.ok(!submit(restored,"1","feint"));
  assert.ok(!submit(restored,"guest","guard"));
  assert.ok(!submit(restored,"1","guard",restored.deadline));
  for (const stale of [{eventId:"old"}, {round:3}, {turn:0}])
    assert.ok(!lockDuel(restored,"1",{eventId:"cup",round:1,turn:1,choice:"strike",...stale},restored.deadline-1));
  assert.ok(submit(restored,"0","charge"));
  assert.ok(!JSON.stringify(tournamentView(restored)).includes("charge"));
  assert.ok(submit(restored,"1","guard"));
  assert.equal(restored.phase,"reveal");
  assert.ok(restored.matches[0].last?.evolved[0]);
  tickDuel(restored,restored.deadline);
  assert.ok(!submit(restored,"0","strike"));
  ready(restored,"special","guard");
});

test("a five-turn duel reproduces the sample win and settles once", () => {
  const t = tournament();
  ready(t,"plant","fire");
  const turns: [DuelMove,DuelMove][] = [
    ["strike","charge"],["guard","special"],["charge","guard"],["guard","strike"],["feint","guard"],
  ];
  for (const [i,[a,b]] of turns.entries()) {
    ready(t,a,b);
    assert.equal(t.completed, i===4 ? 1 : 0);
    assert.equal(tickDuel(t,t.deadline),i===4?"complete":null);
  }
  assert.deepEqual(t.matches[0].fighters?.map(p=>p.hp), [12,0]);
  assert.deepEqual(duelStandings(t,true).map(row=>[row.place,row.score,row.margin]),[[1,2,12],[2,0,-12]]);
});

test("timeout defaults, no rewards for idle duels, and a rotating rest", () => {
  const t=tournament(3);
  const [a,b]=t.matches[0].ids;
  tickDuel(t,t.deadline);
  assert.equal(t.deadline,100+DUEL.pickMs+8_000);
  assert.ok(submit(t,a,"strike"));
  tickDuel(t,t.deadline);
  assert.deepEqual(t.matches[0].last?.automatic,[false,true]);
  tickDuel(t,100+DUEL.pickMs+50_000);
  assert.equal(t.round,2);
  assert.equal(t.players.get(a)?.score,2);
  assert.equal(t.players.get(b)?.score,0);
  assert.equal(tickDuel(t,1_000_000),"complete");
  assert.ok([...t.players.values()].every(p=>p.rests===1));
  assert.equal(tournament(20).matches.length,10);
  for (const n of [2, 3]) {
    const idle = tournament(n, 1);
    assert.equal(tickDuel(idle, 100_000), "complete");
    assert.ok(duelStandings(idle, true).every(p => p.place === null));
  }
});

test("standings use points, then health difference, then wins and share exact ties", () => {
  const t = tournament(5);
  const results = [[3, -2, 1], [2, 1, 1], [2, 1, 0], [2, 1, 0], [2, 0, 1]];
  for (const [i, [score, margin, wins]] of results.entries()) {
    Object.assign(t.players.get(String(i))!, { score, margin, wins, played: true });
  }
  assert.deepEqual(duelStandings(t, true).map(p => [p.id, p.place]),
    [["0", 1], ["1", 2], ["2", 3], ["3", 3], ["4", 5]]);
});

test("equal HP at the five-turn limit is a draw for two active players", () => {
  const t = tournament();
  ready(t, "water", "electric");
  for (let i = 0; i < DUEL.turns; i++) {
    ready(t, "guard", "guard");
    tickDuel(t, t.deadline);
  }
  assert.equal(t.matches[0].outcome, "health");
  assert.equal(t.matches[0].winner, null);
  assert.ok(duelStandings(t, true).every(p => p.draws === 1 && p.score === 1 && p.place === 1));
});

test("withdrawals settle a forfeit and leave the remaining schedule intact", () => {
  const t=tournament(4);
  const [a,b]=t.matches[0].ids;
  withdraw(t,a,110);
  assert.equal(t.matches[0].winner,b);
  tickDuel(t,58_100);
  assert.equal(t.players.get(b)?.wins,1);
  assert.equal(t.round,2);
  assert.equal(t.matches.length,1);
  assert.ok(!t.matches[0].ids.includes(a));
  assert.equal(duelStandings(t).find(row=>row.id===a)?.place,null);
});
