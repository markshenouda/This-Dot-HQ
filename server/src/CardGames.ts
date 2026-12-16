import { CARD_CATALOG, CARD_BY_ID, type CardFamily, type CardId } from "../../shared/cardCatalog";
import type { SecurityVisit } from "../../shared/security";
import type { FloorId } from "../../shared/constants";
import { CARD_FLOOR } from "../../shared/world";
import type { GamePerformance, RecordGame } from "./EventStandings";
import { DUEL_TITLE } from "../../shared/duel";
import type { HostedGameLobby } from "../../shared/event";
import {
  prepareTournament, startTournament, duelStandings, lockDuel, pauseDuel, tickDuel, tournamentView, withdraw, type Tournament,
} from "./DuelTournament";
import {
  BLUFF_RULES, CARD_EVENT_COUNTDOWN_MS, CARD_EVENT_DURATION_MS, CARD_EVENT_TITLE, CARD_GAMES, CLASH_RULES,
  EVENT_BLUFF_RULES, LONG_TABLE_COUNTDOWN_MS, LONG_TABLE_DURATION_MS, LONG_TABLE_RULES, LONG_TABLE_TITLE,
  clashStats, isCardGame,
  type BluffReveal, type BluffView, type CardEventFormat, type CardEventResults, type CardEventView,
  type CardGameId, type CardGamesView, type ClashChoice, type ClashReveal, type ClashView,
} from "../../shared/cardGames";

interface OfficePlayer { name: string; connected: boolean; isComputer?: boolean; }
interface Seat { id: string; score: number; }
interface ClashSeat extends Seat { family: CardFamily; stage: number; hp: number; energy: number; weakened: boolean; }
interface ClashState {
  phase: ClashView["phase"];
  hostId: string | null;
  players: ClashSeat[];
  round: number;
  roundKey: string;
  deadline: number;
  choices: Record<string, ClashChoice>;
  reveal: ClashReveal | null;
  winners: string[];
}
interface BluffState {
  phase: BluffView["phase"];
  hostId: string | null;
  players: Seat[];
  round: number;
  totalRounds: number;
  roundKey: string;
  deadline: number;
  speakerId: string | null;
  order: string[];
  deck: CardId[];
  cardId: CardId | null;
  claimId: CardId | null;
  votes: Record<string, boolean>;
  reveal: BluffReveal | null;
  winners: string[];
}
interface ComputerAction {
  id: string;
  game: CardGameId;
  roundKey: string;
  phase: "choosing" | "claiming" | "voting";
  at: number;
}
interface CardCompetition {
  id: string;
  scored?: boolean;
  played: string[];
  withdrawn: Array<Seat & { name: string }>;
}
interface CardRoomSaved {
  clash: ClashState;
  bluff: BluffState;
  computerActions?: ComputerAction[];
  competitions?: Partial<Record<CardGameId, CardCompetition>>;
}
interface CardEventSeat {
  id: string;
  name: string;
  profileId?: string;
  returnFloor: FloorId;
  left: boolean;
}
interface EventTable { seats: CardEventSeat[]; room: CardRoom; }
interface ActiveCardEvent<T> {
  id: string;
  format: CardEventFormat;
  scored?: boolean;
  startsAt: number;
  endsAt: number;
  tables: T[] | null;
  dealt: boolean;
}
export interface CardGamesSaved extends CardRoomSaved {
  duel?: Tournament | null;
  solo?: Array<{ ownerId: string; game: CardGameId; state: CardRoomSaved }>;
  event?: ActiveCardEvent<{ seats: CardEventSeat[]; state: CardRoomSaved }> | null;
  eventResults?: CardEventResults | null;
}

const FAMILIES: readonly CardFamily[] = ["plant", "fire", "water", "electric"];
const emptyClash = (): ClashState => ({
  phase: "lobby", hostId: null, players: [], round: 0, roundKey: "", deadline: 0,
  choices: {}, reveal: null, winners: [],
});
const emptyBluff = (): BluffState => ({
  phase: "lobby", hostId: null, players: [], round: 0, totalRounds: 0, roundKey: "", deadline: 0,
  speakerId: null, order: [], deck: [], cardId: null, claimId: null, votes: {}, reveal: null, winners: [],
});
function shuffle<T>(items: readonly T[]): T[] {
  const values = [...items];
  for (let i = values.length - 1; i > 0; i--) {
    const random = crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000;
    const j = Math.floor(random * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}
function leaders(players: Seat[]): string[] {
  const best = Math.max(...players.map((player) => player.score));
  return players.filter((player) => player.score === best).map((player) => player.id);
}
function cardId(value: unknown): value is CardId {
  return typeof value === "string" && Object.hasOwn(CARD_BY_ID, value);
}
function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function random(): number { return crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000; }

/** Private authoritative state. Never include serialize() in an office snapshot. */
class CardRoom {
  private clash = emptyClash();
  private bluff = emptyBluff();
  private computerActions: ComputerAction[] = [];
  private competitions: Partial<Record<CardGameId, CardCompetition>> = {};

  constructor(
    private officePlayers: () => ReadonlyMap<string, OfficePlayer>,
    private notify: (id: string) => void,
    private warn: (id: string, message: string) => void,
    private mode: CardGamesView["mode"] = "office",
    private recordGame?: RecordGame,
    private scoreClash?: () => boolean,
  ) {}

  private get bluffRules() {
    if (this.mode === "long-table") return LONG_TABLE_RULES;
    return this.mode === "event" ? EVENT_BLUFF_RULES : BLUFF_RULES;
  }

  get eventBluffTurn(): { turn: number; turns: number } {
    return { turn: this.bluff.round, turns: this.bluff.totalRounds };
  }

  seatEventTable(ids: string[]): void {
    this.bluff = { ...emptyBluff(), players: ids.map((id) => ({ id, score: 0 })) };
  }

  startEventTable(now: number): void {
    this.competitions["dot-bluff"] = { id: crypto.randomUUID(), played: [], withdrawn: [] };
    this.startBluff(now);
    this.publish();
  }

  get eventBluffFinished(): boolean { return this.bluff.phase === "finished"; }

  eventBluffOutcome() {
    return {
      finished: this.eventBluffFinished || (this.bluff.phase === "reveal" && this.bluff.order.length === 1),
      scores: new Map(this.bluff.players.map(({ id, score }) => [id, score])),
      played: new Set(this.competitions["dot-bluff"]?.played),
    };
  }

  get deadlines(): number[] {
    return [this.clash.deadline, this.bluff.deadline, ...this.computerActions.map((action) => action.at)]
      .filter((deadline) => deadline > 0);
  }

  private playerName(id: string): string { return this.officePlayers().get(id)?.name ?? "Coworker"; }
  private playerView(player: Seat, office: OfficePlayer | undefined) {
    return { id: player.id, name: office?.name ?? "Coworker", connected: office?.connected === true, score: player.score,
      ...(office?.isComputer ? { isComputer: true } : {}) };
  }

  viewFor(viewerId: string, now = Date.now()): CardGamesView {
    const players = this.officePlayers();
    const clash = this.clash;
    const bluff = this.bluff;
    return {
      serverTime: now,
      mode: this.mode,
      clash: {
        phase: clash.phase, hostId: clash.hostId, round: clash.round, roundKey: clash.roundKey,
        deadline: clash.deadline, winners: [...clash.winners],
        players: clash.players.map((player) => ({
          ...this.playerView(player, players.get(player.id)), family: player.family, stage: player.stage, hp: player.hp,
          maxHp: clashStats(player.stage).maxHp, energy: player.energy, weakened: player.weakened,
          ready: Object.hasOwn(clash.choices, player.id),
        })),
        myChoice: clash.choices[viewerId] ? { ...clash.choices[viewerId] } : null,
        reveal: clash.reveal ? { ...clash.reveal, actions: clash.reveal.actions.map((action) => ({ ...action })), events: [...clash.reveal.events], knockouts: [...clash.reveal.knockouts] } : null,
      },
      bluff: {
        phase: bluff.phase, hostId: bluff.hostId, round: bluff.round, totalRounds: bluff.totalRounds,
        roundKey: bluff.roundKey, deadline: bluff.deadline, speakerId: bluff.speakerId,
        claimId: bluff.claimId, winners: [...bluff.winners],
        players: bluff.players.map((player) => ({
          ...this.playerView(player, players.get(player.id)),
          ready: player.id === bluff.speakerId ? bluff.claimId !== null : Object.hasOwn(bluff.votes, player.id),
        })),
        // The draw and other players' votes never leave the server before the reveal.
        privateCardId: viewerId === bluff.speakerId ? bluff.cardId : null,
        myVote: Object.hasOwn(bluff.votes, viewerId) ? bluff.votes[viewerId] : null,
        reveal: bluff.reveal ? { ...bluff.reveal, votes: bluff.reveal.votes.map((vote) => ({ ...vote })) } : null,
      },
    };
  }

  publish() {
    const now = Date.now();
    this.scheduleComputers(now);
    for (const [id, player] of this.officePlayers()) {
      if (player.connected && !player.isComputer) this.notify(id);
    }
  }

  hasPlayer(id: string): boolean {
    return this.clash.players.some((player) => player.id === id) || this.bluff.players.some((player) => player.id === id);
  }

  seatComputers(ownerId: string, game: CardGameId) {
    this.join(ownerId, game);
    for (const [id, player] of this.officePlayers()) if (player.isComputer) this.join(id, game);
    this.publish();
  }

  handle(id: string, payload: unknown, now = Date.now()) {
    if (!this.officePlayers().get(id)?.connected || !object(payload) || !isCardGame(payload.game)) return;
    this.tick(now);
    const game = payload.game;
    if (payload.action === "join") {
      if (this.join(id, game)) this.publish();
      return;
    }
    if (payload.action === "leave") {
      if (this.removeFrom(id, game, now)) this.publish();
      return;
    }
    const table = game === "dot-clash" ? this.clash : this.bluff;
    if (!table.players.some((player) => player.id === id)) return;
    if (payload.action === "start" || payload.action === "rematch") {
      if (table.hostId !== id || (table.phase !== "lobby" && table.phase !== "finished")) return;
      const rules = CARD_GAMES[game];
      if (table.players.length < rules.minPlayers) {
        this.warn(id, `${rules.title} needs at least ${rules.minPlayers} players.`);
        return;
      }
      if (table.players.some((player) => !this.officePlayers().get(player.id)?.connected)) {
        this.warn(id, "Wait for everyone to reconnect before starting.");
        return;
      }
      if (this.recordGame) this.competitions[game] = { id: crypto.randomUUID(),
        scored: game === "dot-clash" && this.scoreClash?.() === true, played: [], withdrawn: [] };
      if (game === "dot-clash") this.startClash(now);
      else this.startBluff(now);
      this.publish();
      return;
    }
    if (game === "dot-clash") this.handleClash(id, payload, now);
    else this.handleBluff(id, payload, now);
  }

  private join(id: string, game: CardGameId): boolean {
    const table = game === "dot-clash" ? this.clash : this.bluff;
    if (table.players.some((player) => player.id === id)) return false;
    const other = game === "dot-clash" ? this.bluff : this.clash;
    if (other.players.some((player) => player.id === id)) {
      this.warn(id, "Leave your current card table before joining the other game.");
      return false;
    }
    if (table.phase !== "lobby" && table.phase !== "finished") {
      this.warn(id, "This round is already underway. You can watch and join the next game.");
      return false;
    }
    if (table.players.length >= CARD_GAMES[game].maxPlayers) {
      this.warn(id, "This table is full. You can stay and watch.");
      return false;
    }
    if (game === "dot-clash") {
      const family = FAMILIES.find((value) => !this.clash.players.some((player) => player.family === value))!;
      this.clash.players.push({ id, family, stage: 0, hp: 10, energy: 1, score: 0, weakened: false });
    } else this.bluff.players.push({ id, score: 0 });
    table.hostId ??= id;
    return true;
  }

  private handleClash(id: string, payload: Record<string, unknown>, now: number) {
    const table = this.clash;
    const player = table.players.find((entry) => entry.id === id)!;
    if (payload.action === "family" && (table.phase === "lobby" || table.phase === "finished")) {
      if (!FAMILIES.includes(payload.family as CardFamily)) return;
      const owner = table.players.find((entry) => entry.id !== id && entry.family === payload.family);
      if (owner && this.mode === "solo" && this.officePlayers().get(owner.id)?.isComputer) {
        owner.family = player.family;
      } else if (owner) {
        this.warn(id, "That family is already taken. Choose another one.");
        return;
      }
      player.family = payload.family as CardFamily;
      this.publish();
      return;
    }
    if (payload.action !== "choose" || table.phase !== "choosing" || payload.roundKey !== table.roundKey || Object.hasOwn(table.choices, id)) return;
    const move = payload.move;
    if (move !== "attack" && move !== "guard" && move !== "charge" && move !== "special") return;
    if (move === "special" && player.energy < CLASH_RULES.specialCost) {
      this.warn(id, "Your special needs 2 energy. Charge first.");
      return;
    }
    const needsTarget = move === "attack" || (move === "special" && player.family !== "plant");
    let targetId: string | undefined;
    if (needsTarget) {
      if (typeof payload.targetId !== "string" || payload.targetId === id || !table.players.some((entry) => entry.id === payload.targetId)) {
        this.warn(id, "Choose another player as your target.");
        return;
      }
      targetId = payload.targetId;
    }
    table.choices[id] = { move, ...(targetId ? { targetId } : {}) };
    this.markPlayed("dot-clash", id);
    if (table.players.every((entry) => Object.hasOwn(table.choices, entry.id))) this.resolveClash(now);
    this.publish();
  }

  private startClash(now: number) {
    for (const player of this.clash.players) Object.assign(player, { stage: 0, hp: 10, energy: 1, score: 0, weakened: false });
    this.clash.round = 0;
    this.clash.winners = [];
    this.nextClashRound(now);
  }
  private nextClashRound(now: number) {
    this.clash.round++;
    this.clash.phase = "choosing";
    this.clash.roundKey = crypto.randomUUID();
    this.clash.deadline = now + CLASH_RULES.choiceMs;
    this.clash.choices = {};
    this.clash.reveal = null;
  }

  private resolveClash(now: number) {
    const table = this.clash;
    const events: string[] = [];
    const blocks = new Map<string, number>();
    const hits: Array<{ from: string; to: string; damage: number; electric: boolean }> = [];
    const actions: ClashReveal["actions"] = [];
    const nextWeak = new Set<string>();
    const startingStats = new Map(table.players.map((player) => [player.id, clashStats(player.stage)]));
    for (const player of table.players) {
      let choice = table.choices[player.id] ?? { move: "guard" as const };
      if (choice.targetId && !table.players.some((target) => target.id === choice.targetId)) choice = { move: "guard" };
      table.choices[player.id] = choice;
      actions.push({ id: player.id, ...choice });
      const name = this.playerName(player.id);
      const stats = startingStats.get(player.id)!;
      const attack = Math.max(0, stats.attack - (player.weakened ? CLASH_RULES.electricWeakness : 0));
      if (choice.move === "guard") {
        blocks.set(player.id, CLASH_RULES.guardBlock);
        events.push(`${name} guards against ${CLASH_RULES.guardBlock} damage.`);
      } else if (choice.move === "charge") {
        player.energy = Math.min(CLASH_RULES.evolveEnergy, player.energy + 1);
        if (player.stage < 2 && player.energy >= CLASH_RULES.evolveEnergy) {
          player.energy -= CLASH_RULES.evolveEnergy;
          player.stage++;
          player.hp += 4;
          events.push(`${name} evolves to Stage ${player.stage} and gains 4 HP.`);
        } else events.push(`${name} charges to ${player.energy} energy.`);
      } else if (choice.move === "special") {
        player.energy -= CLASH_RULES.specialCost;
        if (player.family === "plant") {
          const before = player.hp;
          player.hp = Math.min(stats.maxHp, player.hp + stats.specialHeal);
          events.push(`${name} restores ${player.hp - before} HP.`);
        } else {
          if (player.family === "water") blocks.set(player.id, CLASH_RULES.waterBlock);
          hits.push({ from: player.id, to: choice.targetId!, damage: attack + (player.family === "fire" ? CLASH_RULES.fireBonus : 0), electric: player.family === "electric" });
        }
      } else hits.push({ from: player.id, to: choice.targetId!, damage: attack, electric: false });
      player.weakened = false;
    }
    // Blocks apply to total incoming damage, not once per attacker. Proportional
    // allocation keeps knockout credit independent of player/iteration order.
    const dealt = new Map<string, Array<{ from: string; damage: number }>>();
    for (const target of table.players) {
      const incoming = hits.filter((hit) => hit.to === target.id);
      const total = incoming.reduce((sum, hit) => sum + hit.damage, 0);
      const damage = Math.max(0, total - (blocks.get(target.id) ?? 0));
      target.hp = Math.max(0, target.hp - damage);
      const contributions = incoming.map((hit) => ({ from: hit.from, damage: total > 0 ? damage * hit.damage / total : 0 }));
      dealt.set(target.id, contributions);
      if (incoming.length) events.push(`${this.playerName(target.id)} takes ${damage} damage${damage < total ? ` (${total - damage} blocked)` : ""}.`);
      if (damage > 0 && incoming.some((hit) => hit.electric && hit.damage > 0)) nextWeak.add(target.id);
    }
    const knockouts: string[] = [];
    for (const player of table.players) {
      if (player.hp <= 0) {
        knockouts.push(player.id);
        for (const hit of dealt.get(player.id) ?? []) {
          if (hit.damage > 0) {
            const scorer = table.players.find((entry) => entry.id === hit.from)!;
            scorer.score++;
            events.push(`${this.playerName(scorer.id)} earns a knockout point.`);
          }
        }
        Object.assign(player, { stage: 0, hp: 10, energy: 1, weakened: false });
        events.push(`${this.playerName(player.id)} returns with their basic creature.`);
      } else player.weakened = nextWeak.has(player.id);
    }
    table.reveal = { round: table.round, actions, events, knockouts };
    table.phase = "reveal";
    table.deadline = now + CLASH_RULES.revealMs;
    if (table.players.some((player) => player.score >= CLASH_RULES.winScore) || table.round >= CLASH_RULES.maxRounds) {
      table.winners = leaders(table.players);
      this.recordCompetition("dot-clash", now);
    }
  }

  private handleBluff(id: string, payload: Record<string, unknown>, now: number) {
    const table = this.bluff;
    if (payload.roundKey !== table.roundKey) return;
    if (payload.action === "claim" && table.phase === "claiming" && table.speakerId === id && cardId(payload.cardId)) {
      table.claimId = payload.cardId;
      this.markPlayed("dot-bluff", id);
      table.phase = "voting";
      table.deadline = now + this.bluffRules.voteMs;
      this.publish();
    } else if (payload.action === "vote" && table.phase === "voting" && table.speakerId !== id && typeof payload.believe === "boolean" && !Object.hasOwn(table.votes, id)) {
      table.votes[id] = payload.believe;
      this.markPlayed("dot-bluff", id);
      if (table.players.filter((player) => player.id !== table.speakerId).every((player) => Object.hasOwn(table.votes, player.id))) this.resolveBluff(now);
      this.publish();
    }
  }
  private startBluff(now: number) {
    const table = this.bluff;
    for (const player of table.players) player.score = 0;
    table.round = 1;
    table.order = Array.from({ length: this.bluffRules.turnsEach }, () => table.players.map((player) => player.id)).flat();
    table.totalRounds = table.order.length;
    table.deck = shuffle(CARD_CATALOG.map((card) => card.id));
    table.winners = [];
    this.beginBluffTurn(now);
  }
  private beginBluffTurn(now: number) {
    const table = this.bluff;
    if (!table.order.length) {
      table.phase = "finished";
      table.deadline = 0;
      table.winners = leaders(table.players);
      this.recordCompetition("dot-bluff", now);
      return;
    }
    if (!table.deck.length) table.deck = shuffle(CARD_CATALOG.map((card) => card.id));
    table.speakerId = table.order[0];
    table.cardId = table.deck.pop()!;
    table.claimId = null;
    table.votes = {};
    table.reveal = null;
    table.phase = "claiming";
    table.roundKey = crypto.randomUUID();
    table.deadline = now + this.bluffRules.claimMs;
  }
  private resolveBluff(now: number) {
    const table = this.bluff;
    if (!table.cardId || !table.claimId || !table.speakerId) return;
    const truthful = table.cardId === table.claimId;
    const speaker = table.players.find((player) => player.id === table.speakerId)!;
    const votes: BluffReveal["votes"] = [];
    for (const player of table.players) {
      if (player.id === table.speakerId) continue;
      const vote = Object.hasOwn(table.votes, player.id) ? table.votes[player.id] : null;
      const correct = vote === null ? null : vote === truthful;
      if (correct === true) player.score++;
      else if (correct === false) speaker.score++;
      votes.push({ id: player.id, vote, correct });
    }
    table.reveal = { speakerId: table.speakerId, cardId: table.cardId, claimId: table.claimId, truthful, votes };
    table.phase = "reveal";
    table.deadline = now + this.bluffRules.revealMs;
    if (table.order.length === 1) this.recordCompetition("dot-bluff", now);
  }

  private markPlayed(game: CardGameId, id: string): void {
    const match = this.competitions[game];
    if (match && !match.played.includes(id)) match.played.push(id);
  }

  private recordCompetition(game: CardGameId, now: number, abandoned = false): void {
    const match = this.competitions[game];
    if (!match || !this.recordGame) return;
    delete this.competitions[game];
    if (match.played.length < CARD_GAMES[game].minPlayers) return;
    const table = game === "dot-clash" ? this.clash : this.bluff;
    const eligible = table.players.filter(({ id }) => match.played.includes(id));
    const sorted = [...table.players].sort((a, b) => b.score - a.score);
    const ranked = !abandoned && eligible.length >= CARD_GAMES[game].minPlayers && (sorted[0]?.score ?? 0) > 0;
    let place = 0;
    this.recordGame(game, match.id, now, match.scored === true, [
      ...sorted.flatMap((player, index) => {
        if (!index || player.score !== sorted[index - 1].score) place = index + 1;
        if (!match.played.includes(player.id)) return [];
        return [{ id: player.id, name: this.playerName(player.id), place: ranked ? place : null, score: player.score,
          detail: abandoned ? "Match abandoned" : "Finished",
          performance: game === "dot-clash" ? player.score / CLASH_RULES.winScore : 0 }];
      }),
      ...match.withdrawn.filter(({ id }) => match.played.includes(id)).map((player) =>
        ({ ...player, place: null, detail: "Withdrew" })),
    ]);
  }

  private computerActionIsCurrent(action: ComputerAction): boolean {
    if (!this.officePlayers().get(action.id)?.isComputer) return false;
    if (action.game === "dot-clash") {
      return this.clash.phase === "choosing" && action.phase === "choosing" &&
        this.clash.roundKey === action.roundKey && this.clash.players.some((player) => player.id === action.id) &&
        !Object.hasOwn(this.clash.choices, action.id);
    }
    const table = this.bluff;
    if (table.roundKey !== action.roundKey || table.phase !== action.phase ||
      !table.players.some((player) => player.id === action.id)) return false;
    return action.phase === "claiming" ? table.speakerId === action.id && table.claimId === null
      : action.phase === "voting" && table.speakerId !== action.id && !Object.hasOwn(table.votes, action.id);
  }

  private scheduleComputers(now: number) {
    if (![...this.officePlayers().values()].some((player) => player.isComputer)) return;
    this.computerActions = this.computerActions.filter((action) => this.computerActionIsCurrent(action));
    const schedule = (id: string, game: CardGameId, roundKey: string, phase: ComputerAction["phase"]) => {
      if (!this.officePlayers().get(id)?.isComputer || this.computerActions.some((action) =>
        action.id === id && action.game === game && action.roundKey === roundKey && action.phase === phase)) return;
      const action = { id, game, roundKey, phase, at: now + 900 + Math.floor(random() * 1000) };
      if (this.computerActionIsCurrent(action)) this.computerActions.push(action);
    };
    if (this.clash.phase === "choosing") {
      for (const player of this.clash.players) schedule(player.id, "dot-clash", this.clash.roundKey, "choosing");
    }
    if (this.bluff.phase === "claiming" && this.bluff.speakerId) {
      schedule(this.bluff.speakerId, "dot-bluff", this.bluff.roundKey, "claiming");
    } else if (this.bluff.phase === "voting") {
      for (const player of this.bluff.players) schedule(player.id, "dot-bluff", this.bluff.roundKey, "voting");
    }
  }

  /** Uses only public health, energy and evolution; never reads opponents' choices. */
  private computerClashChoice(player: ClashSeat): ClashChoice {
    const opponents = this.clash.players.filter((other) => other.id !== player.id);
    if (!opponents.length) return { move: "guard" };
    const target = [...opponents].sort((a, b) => a.hp - b.hp)[0];
    const stats = clashStats(player.stage);
    const damage = Math.max(0, stats.attack - (player.weakened ? CLASH_RULES.electricWeakness : 0));
    if (player.energy >= CLASH_RULES.specialCost) {
      if (player.family === "plant" && player.hp <= stats.maxHp - 3 && random() < 0.85) return { move: "special" };
      if (player.family !== "plant" && (player.energy >= 3 || random() < 0.65)) return { move: "special", targetId: target.id };
    }
    if (target.hp <= damage && random() < 0.85) return { move: "attack", targetId: target.id };
    if (player.stage < 2 && player.energy === 2 && random() < 0.8) return { move: "charge" };
    if (player.energy < 2 && random() < 0.48) return { move: "charge" };
    if (player.hp <= 4 && random() < 0.2) return { move: "guard" };
    return { move: "attack", targetId: target.id };
  }

  private runComputers(now: number) {
    this.scheduleComputers(now);
    const ready = this.computerActions.filter((action) => action.at <= now);
    for (const action of ready) {
      this.computerActions = this.computerActions.filter((candidate) => candidate !== action);
      if (!this.computerActionIsCurrent(action)) continue;
      if (action.game === "dot-clash") {
        const player = this.clash.players.find((entry) => entry.id === action.id)!;
        this.handleClash(action.id, { action: "choose", roundKey: action.roundKey, ...this.computerClashChoice(player) }, now);
      } else if (action.phase === "claiming") {
        // As speaker the computer is allowed to see its own draw.
        const alternatives = CARD_CATALOG.filter((card) => card.id !== this.bluff.cardId);
        const claim = random() < 0.55 ? this.bluff.cardId : alternatives[Math.floor(random() * alternatives.length)].id;
        this.handleBluff(action.id, { action: "claim", roundKey: action.roundKey, cardId: claim }, now);
      } else {
        // A voter cannot know the secret card. Its vote is an independent guess.
        this.handleBluff(action.id, { action: "vote", roundKey: action.roundKey, believe: random() < 0.52 }, now);
      }
    }
  }

  tick(now = Date.now()) {
    let changed = false;
    const clash = this.clash;
    if (clash.deadline && now >= clash.deadline) {
      if (clash.phase === "choosing") this.resolveClash(now);
      else if (clash.phase === "reveal") {
        if (clash.winners.length) { clash.phase = "finished"; clash.deadline = 0; }
        else this.nextClashRound(now);
      }
      changed = true;
    }
    const bluff = this.bluff;
    if (bluff.deadline && now >= bluff.deadline) {
      if (bluff.phase === "claiming") {
        bluff.claimId = bluff.cardId;
        bluff.phase = "voting";
        bluff.deadline = now + this.bluffRules.voteMs;
      } else if (bluff.phase === "voting") this.resolveBluff(now);
      else if (bluff.phase === "reveal") {
        bluff.order.shift();
        if (bluff.order.length) bluff.round++;
        this.beginBluffTurn(now);
      }
      changed = true;
    }
    if (changed) this.publish();
    this.runComputers(now);
  }

  remove(id: string, now = Date.now()) {
    const clashChanged = this.removeFrom(id, "dot-clash", now);
    const bluffChanged = this.removeFrom(id, "dot-bluff", now);
    if (clashChanged || bluffChanged) this.publish();
  }
  private removeFrom(id: string, game: CardGameId, now: number): boolean {
    const table = game === "dot-clash" ? this.clash : this.bluff;
    const leaving = table.players.find((player) => player.id === id);
    if (!leaving) return false;
    this.competitions[game]?.withdrawn.push({ id, name: this.playerName(id), score: leaving.score });
    const wasSpeaker = game === "dot-bluff" && this.bluff.speakerId === id;
    if (game === "dot-clash") this.clash.players = this.clash.players.filter((player) => player.id !== id);
    else this.bluff.players = this.bluff.players.filter((player) => player.id !== id);
    if (table.hostId === id) table.hostId = table.players.find((player) => this.officePlayers().get(player.id)?.connected)?.id ?? table.players[0]?.id ?? null;
    if (!table.players.length) {
      this.recordCompetition(game, now, true);
      if (game === "dot-clash") this.clash = emptyClash();
      else this.bluff = emptyBluff();
      return true;
    }
    const decided = table.phase === "finished" ||
      (game === "dot-clash" && this.clash.winners.length > 0) ||
      (game === "dot-bluff" && this.bluff.phase === "reveal" && this.bluff.order.length === 1);
    if (decided) {
      // A departure after the deciding round must not reopen a completed match.
      table.phase = "finished";
      table.deadline = 0;
      table.winners = leaders(table.players);
      if (game === "dot-clash") delete this.clash.choices[id];
      else delete this.bluff.votes[id];
      return true;
    }
    const running = table.phase !== "lobby" && table.phase !== "finished";
    if (running && table.players.length < CARD_GAMES[game].minPlayers) {
      this.recordCompetition(game, now, true);
      for (const player of table.players) this.warn(player.id, "A player left. The table is back in the lobby until more coworkers join.");
      if (game === "dot-clash") {
        this.clash = { ...emptyClash(), players: this.clash.players, hostId: table.hostId };
        for (const player of this.clash.players) Object.assign(player, { score: 0, stage: 0, hp: 10, energy: 1, weakened: false });
      } else {
        this.bluff = { ...emptyBluff(), players: this.bluff.players, hostId: table.hostId };
        for (const player of this.bluff.players) player.score = 0;
      }
      return true;
    }
    if (game === "dot-clash") {
      delete this.clash.choices[id];
      if (this.clash.phase === "choosing" && this.clash.players.every((player) => Object.hasOwn(this.clash.choices, player.id))) this.resolveClash(now);
    } else {
      const bluff = this.bluff;
      delete bluff.votes[id];
      // Keep the completed reveal's current slot until the usual advance step.
      if (bluff.phase === "reveal") bluff.order = bluff.order.filter((speaker, index) => index === 0 || speaker !== id);
      else bluff.order = bluff.order.filter((speaker) => speaker !== id);
      bluff.totalRounds = Math.max(0, bluff.round - 1 + bluff.order.length);
      if (running && wasSpeaker && bluff.phase !== "reveal") this.beginBluffTurn(now);
      else if (bluff.phase === "voting" && bluff.players.filter((player) => player.id !== bluff.speakerId).every((player) => Object.hasOwn(bluff.votes, player.id))) this.resolveBluff(now);
    }
    return true;
  }

  serialize(): CardRoomSaved {
    return { clash: this.clash, bluff: this.bluff, computerActions: this.computerActions, competitions: this.competitions };
  }
  restore(saved: CardRoomSaved | undefined) {
    this.clash = saved?.clash ?? emptyClash();
    this.bluff = saved?.bluff ?? emptyBluff();
    this.computerActions = saved?.computerActions ?? [];
    this.competitions = saved?.competitions ?? {};
    const missing = new Set([...this.clash.players, ...this.bluff.players].filter((player) => !this.officePlayers().has(player.id)).map((player) => player.id));
    for (const id of missing) this.remove(id);
    this.scheduleComputers(Date.now());
  }
}

/** Office tables and isolated practice matches share the same authoritative rules. */
export class CardGames {
  private duel: Tournament | null = null;
  private readonly office: CardRoom;
  private readonly solo = new Map<string, { game: CardGameId; room: CardRoom }>();
  private event: ActiveCardEvent<EventTable> | null = null;
  private lastEventResults: CardEventResults | null = null;

  constructor(
    private officePlayers: () => ReadonlyMap<string, OfficePlayer & { floor: FloorId; security?: SecurityVisit }>,
    private notify: (id: string) => void,
    private warn: (id: string, message: string) => void,
    private recordGame: RecordGame,
    private place: (id: string, floor: FloorId) => void,
    private profileFor: (id: string) => string | undefined,
    scoreClash: () => boolean,
  ) {
    this.office = new CardRoom(officePlayers, id => {
      if (!this.solo.has(id) && !this.eventTableFor(id)) this.notify(id);
    }, warn, "office", recordGame, scoreClash);
  }

  get deadlines(): number[] {
    const event = this.event;
    return [...this.office.deadlines, ...[...this.solo.values()].flatMap(({ room }) => room.deadlines),
      ...(this.duel?.pausedAt === null ? [this.duel.deadline] : []),
      ...(event?.dealt ? [event.endsAt, ...(event.tables ?? []).flatMap(({ room }) => room.deadlines)] : event ? [event.startsAt] : [])];
  }

  viewFor(id: string, now = Date.now()): CardGamesView {
    if (this.inDuel(id)) return { ...this.office.viewFor(id, now), duelLock: this.duel!.locks.get(id) };
    return (this.eventTableFor(id)?.room ?? this.solo.get(id)?.room ?? this.office).viewFor(id, now);
  }

  publish() {
    this.office.publish();
    for (const { room } of this.solo.values()) room.publish();
    for (const { room } of this.event?.tables ?? []) room.publish();
  }

  private eventTableFor(id: string): EventTable | undefined {
    return this.event?.tables?.find(({ seats }) => seats.some((seat) => !seat.left && seat.id === id));
  }

  inDuel(id: string): boolean { return this.duel?.players.get(id)?.left === false; }
  inEvent(id: string): boolean { return this.inDuel(id) || Boolean(this.eventTableFor(id)); }
  inLongTable(id: string): boolean { return this.event?.format === "long-table" && Boolean(this.eventTableFor(id)); }
  get seating(): boolean { return !!this.event && !this.event.dealt; }
  get eventRunning(): boolean { return this.event !== null || this.duel !== null; }
  get eventResults(): CardEventResults | null { return this.lastEventResults; }

  cancelAll() {
    this.duel = null;
    this.event = null;
    this.solo.clear();
    this.office.restore(undefined);
    this.office.publish();
  }

  get eventView(): CardEventView | null {
    if (this.duel) return tournamentView(this.duel);
    const event = this.event;
    if (!event) return null;
    const format = event.format ?? "tables";
    const tables = event.tables ?? [];
    const progress = format === "long-table" ? tables[0]?.room.eventBluffTurn : undefined;
    return {
      id: event.id, format, phase: !event.startsAt ? "prepared" : event.dealt ? "playing" : "countdown",
      startsAt: event.startsAt, endsAt: event.endsAt,
      seats: tables.flatMap(({ seats }, table) => seats.flatMap(({ id, left }, index) => left ? [] : [{ id, table: table + 1, index }])),
      tableCount: tables.length, finishedTables: tables.filter(({ room }) => room.eventBluffFinished).length,
      turn: progress?.turn ?? 0, turns: progress?.turns ?? 0,
    };
  }

  prepare(lobby: HostedGameLobby): void {
    if (!lobby.duel) this.event = {
      id: lobby.id, format: lobby.format ?? "tables", scored: lobby.scored,
      startsAt: 0, endsAt: 0, tables: [], dealt: false,
    };
    this.syncSeats(lobby);
  }

  start(now: number): boolean {
    if (this.duel) return startTournament(this.duel, now);
    const event = this.event;
    if (!event || event.startsAt || !event.tables?.length) return false;
    const long = event.format === "long-table";
    event.startsAt = now + (long ? LONG_TABLE_COUNTDOWN_MS : CARD_EVENT_COUNTDOWN_MS);
    event.endsAt = event.startsAt + (long ? LONG_TABLE_DURATION_MS : CARD_EVENT_DURATION_MS);
    return true;
  }

  endEvent(id: string, now = Date.now()): boolean {
    if (this.duel?.deadline && this.duel.id === id) {
      this.finishDuel(this.duel, "host-ended", now);
      return true;
    }
    if (!this.event?.startsAt || this.event.id !== id) return false;
    this.finishEvent("host-ended", now);
    return true;
  }

  pauseTournament(id: string, paused: boolean, now = Date.now()): boolean {
    return !!this.duel && this.duel.id === id && pauseDuel(this.duel, paused, now);
  }

  private finishDuel(t: Tournament, reason: CardEventResults["reason"], now: number) {
    const ranked = duelStandings(t, true);
    const active = ranked.filter(row => !row.left && t.players.get(row.id)!.played);
    const performances: GamePerformance[] = active.map(({ id, name, score, place, wins, draws, losses }) => ({
      id, name, score, place, profileId: t.players.get(id)!.profileId,
      performance: score / (2 * t.completed), detail: `${DUEL_TITLE} · ${wins}W ${draws}D ${losses}L`,
    }));
    const awards = this.recordGame("dot-clash", t.id, now, t.scored && active.length >= 2, performances);
    this.lastEventResults = {
      id: t.id, title: DUEL_TITLE, format: "duel", reason, scored: awards.scored, duelRounds: t.completed,
      tables: [{ number: 1, finished: t.completed === t.rounds, standings: ranked.map(
        ({ id, name, score, place, left, ...duel }) => ({ id, name, score, place, left, duel, coins: awards.coins.get(id) ?? 0 })) }],
    };
    this.duel = null;
    for (const p of t.players.values()) if (!p.left) this.place(p.id, p.returnFloor);
    this.publish();
  }

  private makeEventTable(seats: CardEventSeat[], format: CardEventFormat): CardRoom {
    return new CardRoom(() => new Map(seats.map(({ id, name, left }) =>
      [id, { name, connected: !left && this.officePlayers().get(id)?.connected === true }])), this.notify, this.warn,
      format === "long-table" ? "long-table" : "event");
  }

  // Only a roster change can alter the assignments. Start keeps the same
  // seats and opponents, and no private card is drawn until the countdown ends.
  syncSeats(lobby: HostedGameLobby | null, leaving?: string): void {
    if (!lobby?.duel && !this.seating) return;
    const previous = new Map<string, FloorId>();
    for (const p of this.duel?.players.values() ?? []) previous.set(p.id, p.returnFloor);
    for (const { seats } of this.event?.tables ?? [])
      for (const p of seats) previous.set(p.id, p.returnFloor);
    const online = [...this.officePlayers()].filter(([id, p]) => id !== leaving && p.connected && !p.security);
    if ((this.duel || this.event?.tables) && previous.size === online.length && online.every(([id]) => previous.has(id))) return;
    const entrants = shuffle(online).map(([id, p]) => ({
      id, name: p.name, profileId: this.profileFor(id), returnFloor: previous.get(id) ?? p.floor, left: false,
    }));
    if (lobby?.duel) {
      this.duel = prepareTournament(lobby.id, entrants, lobby.duel, lobby.scored);
    } else if (this.event) {
      const format = this.event.format;
      const count = format === "long-table" ? 1 : Math.ceil(entrants.length / CARD_GAMES["dot-bluff"].maxPlayers);
      const groups = Array.from({ length: count }, (): CardEventSeat[] => []);
      entrants.forEach((p, i) => groups[i % count].push(p));
      this.event.tables = groups.map(seats => {
        const room = this.makeEventTable(seats, format);
        room.seatEventTable(seats.map(p => p.id));
        return { seats, room };
      });
    }
    for (const { id } of entrants) if (!previous.has(id)) this.place(id, CARD_FLOOR);
    this.publish();
  }

  leaveEvent(id: string, now = Date.now()): void {
    if (this.duel && this.inDuel(id)) {
      const t = this.duel;
      withdraw(t, id, now);
      if (this.officePlayers().get(id)?.connected) this.notify(id);
      const reason = tickDuel(t, now);
      if (reason) this.finishDuel(t, reason, now);
      return;
    }
    const table = this.eventTableFor(id);
    const seat = table?.seats.find((seat) => seat.id === id);
    if (!table || !seat) return;
    seat.left = true;
    // Remove the seat from the turn order instead of waiting out a claim/vote timeout.
    table.room.remove(id, now);
    if (this.officePlayers().get(id)?.connected) this.notify(id);
    table.room.publish();
  }

  private finishEvent(reason: CardEventResults["reason"], now: number): void {
    const event = this.event;
    if (!event) return;
    const format = event.format ?? "tables";
    const longTable = format === "long-table";
    const performances: GamePerformance[] = [];
    const tables = (event.tables ?? []).map(({ seats, room }, index) => {
      const { finished, scores, played } = room.eventBluffOutcome();
      const ranked = seats.filter(({ id, left }) => !left && played.has(id))
        .sort((a, b) => scores.get(b.id)! - scores.get(a.id)! || a.name.localeCompare(b.name));
      const best = ranked.length ? scores.get(ranked[0].id) ?? 0 : 0;
      // A Long Table that hits the 15-minute cap still has a meaningful score.
      const competitive = (finished || longTable) && ranked.length >= CARD_GAMES["dot-bluff"].minPlayers && best > 0;
      const places = new Map<string, number>();
      if (competitive) {
        let place = 0;
        ranked.forEach(({ id }, index) => {
          if (!index || scores.get(id) !== scores.get(ranked[index - 1].id)) place = index + 1;
          places.set(id, place);
        });
      }
      const tableLabel = longTable ? "The Long Table" : `Table ${index + 1}`;
      const standings = seats.map(({ id, name, profileId, left }) => {
        const place = places.get(id) ?? null;
        const score = scores.get(id) ?? 0;
        if (played.has(id)) performances.push({ id, name, profileId, place, score, performance: best ? score / best : 0,
          detail: `This.Cards · ${tableLabel} · ${left ? "Withdrew" : finished ? "Finished" : "Time limit"}` });
        return { id, name, left, place, score };
      }).sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || b.score - a.score || a.name.localeCompare(b.name));
      return { number: index + 1, finished, standings };
    });
    this.event = null;
    const awards = this.recordGame("dot-bluff", event.id, Math.min(now, event.endsAt), event.scored === true, performances);
    this.lastEventResults = {
      id: event.id, format, title: longTable ? LONG_TABLE_TITLE : CARD_EVENT_TITLE, reason, scored: awards.scored,
      tables: tables.map((table) => ({ ...table,
        standings: table.standings.map((row) => ({ ...row, coins: awards.coins.get(row.id) ?? 0 })) })),
    };
    for (const { seats } of event.tables ?? []) {
      for (const { id, left, returnFloor } of seats) if (!left) this.place(id, returnFloor);
    }
    this.publish();
  }

  private makeSoloRoom(ownerId: string, game: CardGameId): CardRoom {
    const names = game === "dot-clash" ? ["Pip · Computer"] : ["Pip · Computer", "Byte · Computer"];
    const computers = names.map((name, index): [string, OfficePlayer] =>
      [`computer:${ownerId}:${game}:${index}`, { name, connected: true, isComputer: true }]);
    return new CardRoom(() => {
      const players = new Map<string, OfficePlayer>(computers);
      const owner = this.officePlayers().get(ownerId);
      if (owner) players.set(ownerId, owner);
      return players;
    }, id => {
      if (id === ownerId) this.notify(ownerId);
    }, (id, message) => {
      if (id === ownerId) this.warn(ownerId, message);
    }, "solo");
  }

  handle(id: string, payload: unknown, now = Date.now()) {
    // Only real office connections can send commands; synthetic IDs are server-only.
    if (!this.officePlayers().get(id)?.connected || !object(payload) || !isCardGame(payload.game)) return;
    const game = payload.game;
    if (this.duel && this.inDuel(id)) {
      if (game !== "dot-clash" || payload.eventId !== this.duel.id) return;
      if (payload.action === "duel" && lockDuel(this.duel, id, payload, now))
        this.notify(id);
      return;
    }
    if (payload.action === "duel" || payload.action === "leave-duel") return;
    const table = this.eventTableFor(id);
    if (table) {
      if (game !== "dot-bluff") return;
      if (payload.action === "claim" || payload.action === "vote") table.room.handle(id, payload, now);
      return;
    }
    if (payload.action === "solo") {
      if (this.office.hasPlayer(id)) {
        this.warn(id, "Leave your multiplayer game before starting computer practice.");
        return;
      }
      const existing = this.solo.get(id);
      if (existing?.game === game) { existing.room.publish(); return; }
      const room = this.makeSoloRoom(id, game);
      this.solo.set(id, { game, room });
      room.seatComputers(id, game);
      return;
    }
    if (payload.action === "office" || (payload.action === "leave" && this.solo.has(id))) {
      this.solo.delete(id);
      this.notify(id);
      return;
    }
    (this.solo.get(id)?.room ?? this.office).handle(id, payload, now);
  }

  tick(now = Date.now()) {
    this.office.tick(now);
    for (const { room } of this.solo.values()) room.tick(now);
    if (this.duel) {
      const reason = tickDuel(this.duel, now);
      if (reason) this.finishDuel(this.duel, reason, now);
    }
    const event = this.event;
    if (!event?.startsAt || now < event.startsAt) return;
    if (now >= event.endsAt) { this.finishEvent("time-limit", now); return; }
    if (!event.tables) this.syncSeats(null); // Countdown saved before seats were assigned at Prepare.
    if (!event.tables) return;
    if (!event.dealt) {
      if (event.tables.reduce((n, table) => n + table.seats.length, 0) < CARD_GAMES["dot-bluff"].minPlayers) {
        this.finishEvent("not-enough-players", now);
        return;
      }
      event.dealt = true;
      for (const { room } of event.tables) room.startEventTable(now);
    }
    for (const { room } of event.tables) room.tick(now);
    if (event.tables.every(({ room, seats }) => room.eventBluffFinished || seats.every(({ left }) => left)))
      this.finishEvent("complete", now);
  }

  remove(id: string, now = Date.now()) {
    const leftSolo = this.solo.delete(id);
    this.office.remove(id, now);
    if (leftSolo && this.officePlayers().get(id)?.connected) this.notify(id);
  }

  serialize(): CardGamesSaved {
    return { ...this.office.serialize(), duel: this.duel, solo: [...this.solo].map(([ownerId, { game, room }]) =>
      ({ ownerId, game, state: room.serialize() })), eventResults: this.lastEventResults,
      event: this.event && { ...this.event, tables: this.event.tables?.map(({ seats, room }) => ({ seats, state: room.serialize() })) ?? null } };
  }

  restore(saved: CardGamesSaved | undefined) {
    this.duel = saved?.duel ?? null;
    this.lastEventResults = saved?.eventResults
      ? {
        ...saved.eventResults,
        format: saved.eventResults.format ?? "tables",
        title: saved.eventResults.title ?? CARD_EVENT_TITLE,
      }
      : null;
    this.event = saved?.event ? {
      ...saved.event,
      dealt: saved.event.dealt ?? saved.event.tables !== null,
      format: saved.event.format ?? "tables",
      tables: saved.event.tables?.map(({ seats, state }) => {
        for (const seat of seats) if (!this.officePlayers().has(seat.id)) seat.left = true;
        const room = this.makeEventTable(seats, saved.event!.format ?? "tables");
        room.restore(state);
        return { seats, room };
      }) ?? null,
    } : null;
    this.solo.clear();
    this.office.restore(saved);
    for (const entry of saved?.solo ?? []) {
      if (!this.officePlayers().has(entry.ownerId) || !isCardGame(entry.game) || this.office.hasPlayer(entry.ownerId)) continue;
      const room = this.makeSoloRoom(entry.ownerId, entry.game);
      this.solo.set(entry.ownerId, { game: entry.game, room });
      room.restore(entry.state);
    }
  }
}
