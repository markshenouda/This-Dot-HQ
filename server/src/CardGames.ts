import { CARD_CATALOG, CARD_BY_ID, type CardFamily, type CardId } from "../../shared/cardCatalog";
import {
  BLUFF_RULES, CARD_GAMES, CLASH_RULES, clashStats, isCardGame,
  type BluffReveal, type BluffView, type CardGameId, type CardGamesView,
  type ClashChoice, type ClashReveal, type ClashView,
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
interface CardRoomSaved { clash: ClashState; bluff: BluffState; computerActions?: ComputerAction[]; }
export interface CardGamesSaved extends CardRoomSaved {
  solo?: Array<{ ownerId: string; game: CardGameId; state: CardRoomSaved }>;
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

  constructor(
    private officePlayers: () => ReadonlyMap<string, OfficePlayer>,
    private send: (id: string, view: CardGamesView) => void,
    private warn: (id: string, message: string) => void,
    private computerRoom = false,
  ) {}

  get deadlines(): number[] {
    return [this.clash.deadline, this.bluff.deadline, ...this.computerActions.map((action) => action.at)]
      .filter((deadline) => deadline > 0);
  }

  private playerName(id: string): string { return this.officePlayers().get(id)?.name ?? "Coworker"; }
  private playerView(player: Seat) {
    const office = this.officePlayers().get(player.id);
    return { id: player.id, name: office?.name ?? "Coworker", connected: office?.connected === true, score: player.score,
      ...(office?.isComputer ? { isComputer: true } : {}) };
  }

  viewFor(viewerId: string, now = Date.now()): CardGamesView {
    const clash = this.clash;
    const bluff = this.bluff;
    return {
      serverTime: now,
      mode: this.computerRoom ? "solo" : "office",
      clash: {
        phase: clash.phase, hostId: clash.hostId, round: clash.round, roundKey: clash.roundKey,
        deadline: clash.deadline, winners: [...clash.winners],
        players: clash.players.map((player) => ({
          ...this.playerView(player), family: player.family, stage: player.stage, hp: player.hp,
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
          ...this.playerView(player),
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
      if (player.connected && !player.isComputer) this.send(id, this.viewFor(id, now));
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
      if (owner && this.computerRoom && this.officePlayers().get(owner.id)?.isComputer) {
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
    if (table.players.some((player) => player.score >= CLASH_RULES.winScore) || table.round >= CLASH_RULES.maxRounds) table.winners = leaders(table.players);
  }

  private handleBluff(id: string, payload: Record<string, unknown>, now: number) {
    const table = this.bluff;
    if (payload.roundKey !== table.roundKey) return;
    if (payload.action === "claim" && table.phase === "claiming" && table.speakerId === id && cardId(payload.cardId)) {
      table.claimId = payload.cardId;
      table.phase = "voting";
      table.deadline = now + BLUFF_RULES.voteMs;
      this.publish();
    } else if (payload.action === "vote" && table.phase === "voting" && table.speakerId !== id && typeof payload.believe === "boolean" && !Object.hasOwn(table.votes, id)) {
      table.votes[id] = payload.believe;
      if (table.players.filter((player) => player.id !== table.speakerId).every((player) => Object.hasOwn(table.votes, player.id))) this.resolveBluff(now);
      this.publish();
    }
  }
  private startBluff(now: number) {
    const table = this.bluff;
    for (const player of table.players) player.score = 0;
    table.round = 1;
    table.order = Array.from({ length: BLUFF_RULES.turnsEach }, () => table.players.map((player) => player.id)).flat();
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
    table.deadline = now + BLUFF_RULES.claimMs;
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
    table.deadline = now + BLUFF_RULES.revealMs;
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
    if (!this.computerRoom) return;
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
        bluff.deadline = now + BLUFF_RULES.voteMs;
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
    if (!table.players.some((player) => player.id === id)) return false;
    const wasSpeaker = game === "dot-bluff" && this.bluff.speakerId === id;
    if (game === "dot-clash") this.clash.players = this.clash.players.filter((player) => player.id !== id);
    else this.bluff.players = this.bluff.players.filter((player) => player.id !== id);
    if (table.hostId === id) table.hostId = table.players.find((player) => this.officePlayers().get(player.id)?.connected)?.id ?? table.players[0]?.id ?? null;
    if (!table.players.length) {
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

  serialize(): CardRoomSaved { return { clash: this.clash, bluff: this.bluff, computerActions: this.computerActions }; }
  restore(saved: CardRoomSaved | undefined) {
    this.clash = saved?.clash ?? emptyClash();
    this.bluff = saved?.bluff ?? emptyBluff();
    this.computerActions = saved?.computerActions ?? [];
    const missing = new Set([...this.clash.players, ...this.bluff.players].filter((player) => !this.officePlayers().has(player.id)).map((player) => player.id));
    for (const id of missing) this.remove(id);
    this.scheduleComputers(Date.now());
  }
}

/** Office tables and isolated practice matches share the same authoritative rules. */
export class CardGames {
  private readonly office: CardRoom;
  private readonly solo = new Map<string, { game: CardGameId; room: CardRoom }>();

  constructor(
    private officePlayers: () => ReadonlyMap<string, OfficePlayer>,
    private send: (id: string, view: CardGamesView) => void,
    private warn: (id: string, message: string) => void,
  ) {
    this.office = new CardRoom(officePlayers, (id, view) => {
      if (!this.solo.has(id)) this.send(id, view);
    }, warn);
  }

  get deadlines(): number[] {
    return [...this.office.deadlines, ...[...this.solo.values()].flatMap(({ room }) => room.deadlines)];
  }

  viewFor(id: string, now = Date.now()): CardGamesView {
    return (this.solo.get(id)?.room ?? this.office).viewFor(id, now);
  }

  publish() {
    this.office.publish();
    for (const { room } of this.solo.values()) room.publish();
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
    }, (id, view) => {
      if (id === ownerId) this.send(ownerId, view);
    }, (id, message) => {
      if (id === ownerId) this.warn(ownerId, message);
    }, true);
  }

  handle(id: string, payload: unknown, now = Date.now()) {
    // Only real office connections can send commands; synthetic IDs are server-only.
    if (!this.officePlayers().get(id)?.connected || !object(payload) || !isCardGame(payload.game)) return;
    const game = payload.game;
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
      this.send(id, this.office.viewFor(id, now));
      return;
    }
    (this.solo.get(id)?.room ?? this.office).handle(id, payload, now);
  }

  tick(now = Date.now()) {
    this.office.tick(now);
    for (const { room } of this.solo.values()) room.tick(now);
  }

  remove(id: string, now = Date.now()) {
    const leftSolo = this.solo.delete(id);
    this.office.remove(id, now);
    if (leftSolo && this.officePlayers().get(id)?.connected) this.send(id, this.office.viewFor(id, now));
  }

  serialize(): CardGamesSaved {
    return { ...this.office.serialize(), solo: [...this.solo].map(([ownerId, { game, room }]) =>
      ({ ownerId, game, state: room.serialize() })) };
  }

  restore(saved: CardGamesSaved | undefined) {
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
