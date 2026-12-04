import {
  OFFSITE_GAME_IDS, PROMPT_PROP_IDS, PROMPT_WORD_LIMIT, RAID_FAMILIES, RAID_WAVES, WATER_QUESTIONS,
  type OffsiteCommand, type OffsiteGame, type OffsiteRoundView, type OffsiteScore, type OffsiteView,
  type PromptCell, type PromptReveal, type RaidFamily, type WaterReveal,
} from "../../../shared/offsite";

const TEAM_SIZE = 6;
const RAID_MINUTES = [3, 3, 4] as const;
const RAID_TARGETS = [1, 1.15, 1.65] as const;
const MINUTE = 60_000;
const PROMPT_TARGETS: PromptCell[][] = [
  ["pizza", null, "plant", null, "mug", null, "box", "sticker", null],
  ["laptop", null, "sticker", "mug", null, "box", null, "plant", null],
  [null, "pizza", "mug", "plant", null, null, "laptop", null, "sticker"],
];

interface Participant {
  id: string;
  name: string;
}

interface Team {
  name: string;
  members: Participant[];
  raid: Map<string, { family: RaidFamily; level: number; move: "ability" | "evolve" | null }>;
  waves: { power: number; target: number }[];
  prompt: { describer: string; description: string; board: PromptCell[] };
  correct: number;
}

function counts(values: Iterable<number>): number[] {
  const totals = [0, 0, 0];
  for (const value of values) totals[value]++;
  return totals;
}

function mostPopular(totals: number[]): number[] {
  const highest = Math.max(...totals);
  return highest ? totals.flatMap((total, index) => total === highest ? [index] : []) : [];
}

export class Offsite {
  hostId = "";
  private game: OffsiteGame | null = null;
  private gameId = 0;
  private stageId = 0;
  private endsAt = 0;
  private step = 0;
  private teams: Team[] = [];
  private scores: OffsiteScore[] | null = null;
  private prompts: PromptReveal[] = [];
  private target: PromptCell[] = PROMPT_TARGETS[0];
  private ballots = new Map<string, number>();
  private predictions = new Map<string, number>();
  private water: WaterReveal[] = [];
  private promptCount = 0;

  get deadline(): number { return this.endsAt; }

  serialize() {
    return {
      hostId: this.hostId, game: this.game, gameId: this.gameId, stageId: this.stageId,
      endsAt: this.endsAt, step: this.step, teams: this.teams, scores: this.scores,
      prompts: this.prompts, target: this.target, ballots: this.ballots,
      predictions: this.predictions, water: this.water, promptCount: this.promptCount,
    };
  }

  restore(saved: ReturnType<Offsite["serialize"]>) { Object.assign(this, saved); }

  handle(id: string, command: OffsiteCommand, participants: Participant[], now: number): boolean {
    if (!command || (id !== this.hostId && !participants.some((member) => member.id === id))) return false;
    if (command.action === "sync") return true;
    if (command.stageId !== this.stageId) return false;
    if (this.endsAt && now >= this.endsAt) return this.tick(now);

    if (command.action === "start") {
      if (id !== this.hostId || this.endsAt || !OFFSITE_GAME_IDS.includes(command.game)) return false;
      this.start(command.game, participants, now);
      return true;
    }
    if (command.action === "advance") {
      if (id !== this.hostId || !this.endsAt) return false;
      this.advance(now);
      return true;
    }

    const team = this.teamFor(id);
    if (!team || !this.endsAt) return false;
    if (this.game === "raid") {
      const card = team.raid.get(id)!;
      if (command.action === "raid:family" && this.step === 0 && RAID_FAMILIES.includes(command.family)) {
        card.family = command.family;
        return true;
      }
      if (command.action === "raid:move" && (command.move === "ability" || (command.move === "evolve" && card.level < 2 && this.step < 2))) {
        card.move = command.move;
        this.maybeShorten(participants, now);
        return true;
      }
    }
    if (this.game === "prompt") {
      if (command.action === "prompt:describe" && this.step === 0 && id === team.prompt.describer && typeof command.text === "string") {
        const words = command.text.slice(0, 160).trim().split(/\s+/);
        if (!words[0] || words.length > PROMPT_WORD_LIMIT) return false;
        team.prompt.description = words.join(" ");
        return true;
      }
      if (command.action === "prompt:place" && this.step === 1 && (id !== team.prompt.describer || team.members.length === 1) &&
          Number.isInteger(command.index) && command.index >= 0 && command.index < 9 &&
          (command.prop === null || PROMPT_PROP_IDS.includes(command.prop))) {
        team.prompt.board[command.index] = command.prop;
        return true;
      }
    }
    if (this.game === "water" && command.action === "water:choose" &&
        Number.isInteger(command.choice) && command.choice >= 0 && command.choice < WATER_QUESTIONS[Math.floor(this.step / 2)].options.length) {
      (this.step % 2 === 0 ? this.ballots : this.predictions).set(id, command.choice);
      this.maybeShorten(participants, now);
      return true;
    }
    return false;
  }

  /**
   * Party rounds should not sit on a full one-minute timer once every player
   * has answered. Keep a short grace window so the host can still talk over
   * the last answer, then let the normal deadline advance the stage.
   */
  private maybeShorten(participants: Participant[], now: number): void {
    if (!this.endsAt) return;
    const round = this.step % 2 === 0 ? this.ballots : this.predictions;
    const complete = this.game === "water"
      ? participants.every(({ id }) => round.has(id))
      : this.game === "raid"
        ? participants.every(({ id }) => Boolean(this.teamFor(id)?.raid.get(id)?.move))
        : false;
    if (!complete) return;
    const grace = now + 4_000;
    if (grace < this.endsAt) this.endsAt = grace;
  }

  tick(now: number): boolean {
    if (!this.endsAt || now < this.endsAt) return false;
    this.advance(now);
    return true;
  }

  viewFor(id: string): OffsiteView {
    const team = this.teamFor(id);
    const card = team?.raid.get(id);
    const active = Boolean(this.endsAt);
    let round: OffsiteRoundView | null = null;
    let submitted = 0;
    if (active && team && this.game === "raid" && card) {
      submitted = [...team.raid.values()].filter((entry) => entry.move).length;
      round = { kind: "raid", wave: this.step, ...card, target: this.raidTarget(team), history: team.waves };
    }
    if (active && team && this.game === "prompt") {
      const phase = this.step === 0 ? "describe" : "build";
      const isDescriber = team.prompt.describer === id;
      const role = team.members.length === 1 ? "both" : isDescriber ? "describe" : "build";
      const describer = team.members.find((member) => member.id === team.prompt.describer)!.name;
      round = {
        kind: "prompt", phase, role, describer, board: team.prompt.board,
        description: phase === "build" || isDescriber ? team.prompt.description : "",
        ...(phase === "describe" && isDescriber ? { target: this.target } : {}),
      };
    }
    if (active && team && this.game === "water") {
      const phase = this.step % 2 === 0 ? "vote" : "predict";
      const choices = phase === "vote" ? this.ballots : this.predictions;
      submitted = team.members.filter((member) => choices.has(member.id)).length;
      round = { kind: "water", phase, index: Math.floor(this.step / 2), choice: choices.get(id) ?? null, previous: this.water.at(-1) ?? null };
    }
    return {
      host: id === this.hostId, game: this.game, gameId: this.gameId, stageId: this.stageId, endsAt: this.endsAt,
      progress: active && id === this.hostId ? this.hostProgress() : null,
      team: team ? { name: team.name, members: team.members.map(({ name }) => name), submitted, total: team.members.length } : null,
      round,
      results: this.scores ? { scores: this.scores, prompts: this.prompts, water: this.water } : null,
    };
  }

  private teamFor(id: string): Team | undefined {
    return this.teams.find((team) => team.raid.has(id));
  }

  private hostProgress(): OffsiteView["progress"] {
    const total = this.teams.reduce((sum, team) => sum + team.members.length, 0);
    if (this.game === "raid") {
      const done = this.teams.reduce((sum, team) => sum + [...team.raid.values()].filter((card) => card.move).length, 0);
      return { done, total, label: "players ready" };
    }
    if (this.game === "water") {
      const choices = this.step % 2 === 0 ? this.ballots : this.predictions;
      return { done: choices.size, total, label: "players responded" };
    }
    if (this.game === "prompt" && this.step === 0) {
      return { done: this.teams.filter((team) => team.prompt.description).length, total: this.teams.length, label: "prompts saved" };
    }
    return null;
  }

  private start(game: OffsiteGame, participants: Participant[], now: number) {
    this.game = game;
    this.gameId++;
    this.stageId++;
    this.step = 0;
    this.scores = null;
    this.prompts = [];
    this.ballots.clear();
    this.predictions.clear();
    this.water = [];
    if (game === "prompt") {
      this.target = PROMPT_TARGETS[this.promptCount % PROMPT_TARGETS.length];
      this.promptCount++;
    }

    const teamCount = Math.ceil(participants.length / TEAM_SIZE);
    this.teams = Array.from({ length: teamCount }, (_, index) => {
      const members = participants.filter((_, position) => position % teamCount === index);
      return {
        name: `Team ${index + 1}`, members, waves: [], correct: 0,
        raid: new Map(members.map(({ id }, position) => [
          id, { family: RAID_FAMILIES[position % RAID_FAMILIES.length], level: 0, move: null },
        ])),
        prompt: { describer: members[(Math.max(1, this.promptCount) - 1) % members.length].id, description: "", board: Array<PromptCell>(9).fill(null) },
      };
    });
    this.setDeadline(now);
  }

  private raidTarget(team: Team): number {
    return Math.ceil(team.members.length * RAID_TARGETS[this.step]);
  }

  private advance(now: number) {
    if (this.game === "raid") {
      const { bonus } = RAID_WAVES[this.step];
      for (const team of this.teams) {
        let power = 0;
        for (const card of team.raid.values()) {
          if (card.move === "ability") power += 1 + card.level + Number(bonus.includes(card.family));
          if (card.move === "evolve") card.level++;
          card.move = null;
        }
        team.waves.push({ power, target: this.raidTarget(team) });
      }
    }

    if (this.game === "water" && this.step % 2 === 1) {
      const totals = counts(this.ballots.values());
      const majority = mostPopular(totals);
      this.water.push({ index: Math.floor(this.step / 2), counts: totals, majority });
      for (const team of this.teams) {
        const guesses = team.members.flatMap(({ id }) => this.predictions.has(id) ? [this.predictions.get(id)!] : []);
        team.correct += Number(mostPopular(counts(guesses)).some((choice) => majority.includes(choice)));
      }
      this.ballots.clear();
      this.predictions.clear();
    }

    this.step++;
    this.stageId++;
    const stages = this.game === "raid" ? RAID_WAVES.length : this.game === "prompt" ? 2 : WATER_QUESTIONS.length * 2;
    if (this.step < stages) {
      this.setDeadline(now);
      return;
    }
    this.endsAt = 0;
    this.finish();
  }

  private setDeadline(now: number) {
    const minutes = this.game === "raid" ? RAID_MINUTES[this.step]
      : this.game === "prompt" ? (this.step === 0 ? 3 : 7)
      : this.step % 2 === 0 ? 1 : 2;
    this.endsAt = now + minutes * MINUTE;
  }

  private finish() {
    if (this.game === "prompt") {
      this.prompts = this.teams.map((team) => ({
        team: team.name, target: this.target, board: team.prompt.board, description: team.prompt.description,
        matches: this.target.filter((prop, i) => prop !== null && team.prompt.board[i] === prop).length,
      }));
    }
    const scores = this.teams.map((team, index) => {
      const roster = { team: team.name, members: team.members.map(({ name }) => name) };
      if (this.game === "raid") {
        const points = team.waves.filter(({ power, target }) => power >= target).length;
        return { ...roster, points, detail: `${points}/${RAID_WAVES.length} waves cleared` };
      }
      if (this.game === "prompt") {
        const points = this.prompts[index].matches;
        return { ...roster, points, detail: `${points}/${this.target.filter(Boolean).length} props matched` };
      }
      return { ...roster, points: team.correct, detail: `${team.correct}/${WATER_QUESTIONS.length} predictions` };
    }).sort((a, b) => b.points - a.points);
    const best = scores[0]?.points ?? 0;
    this.scores = scores.map((score) => ({ ...score, winner: best > 0 && score.points === best }));
  }
}
