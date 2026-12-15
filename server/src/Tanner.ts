import type { Conversation, Turn } from "../../shared/tanner";
import { deepSeekAnswer, deepSeekRequest } from "./TannerDeepSeek";
import { cleanQuestion, guide, inScope, telemetry, type Clue, type ConsoleContext } from "./TannerGuide";

interface Thread {
  scope: string;
  sessionId: string;
  stage: string;
  turns: Turn[];
  lastSeen: number;
  requests: number[];
  busy: boolean;
}

async function askDeepSeek(key: string, sessionId: string, question: string, clue: Clue,
    state: ReturnType<typeof telemetry>, history: Turn[]): Promise<string | undefined> {
  const response = await fetch("https://opencode.ai/inference/go/openai/v1/chat/completions", {
    method: "POST", signal: AbortSignal.timeout(12_000), redirect: "manual",
    headers: {
      "Content-Type": "application/json", Authorization: "Bearer " + key,
      "User-Agent": "TannerCyber/1.0", "x-opencode-session": sessionId,
    },
    body: JSON.stringify(deepSeekRequest(question, clue, state, history)),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return;
  }
  return deepSeekAnswer(await response.json());
}

export class Tanner {
  // Private, short-lived event memory. Never included in office broadcasts or checkpoints.
  private threads = new Map<string, Thread>();
  private requests: number[] = [];

  async chat(identity: string, scope: string, input: unknown, ctx: ConsoleContext,
      key: string | undefined, valid: () => boolean): Promise<Conversation | { status: number; error: string }> {
    const now = Date.now();
    for (const [id, t] of this.threads) if (t.lastSeen < now - 30 * 60_000 && !t.busy) this.threads.delete(id);
    const thread: Thread = this.threads.get(identity) ??
      { scope, sessionId: crypto.randomUUID(), turns: [], stage: "", busy: false, lastSeen: now, requests: [] };
    if (thread.scope !== scope) {
      thread.scope = scope;
      thread.sessionId = crypto.randomUUID();
      thread.turns = [];
      thread.stage = "";
    }
    thread.lastSeen = now;
    this.threads.set(identity, thread);
    const available = !!key && ctx.mainframe.channels > 0 && ctx.links > 0;
    const view = () => ({ turns: thread.turns, available });
    if (input === undefined) return view();
    const question = cleanQuestion(input);
    if (!question) return { status: 400, error: "Use a short question without passwords, keys or email addresses." };
    thread.requests = thread.requests.filter(time => now - time < 60_000);
    this.requests = this.requests.filter(time => now - time < 60_000);
    if (thread.busy || thread.requests.length >= 30 || this.requests.length >= 240)
      return { status: 429, error: "TannerCyber is busy. Try again shortly or open the Manual." };
    thread.requests.push(now);
    this.requests.push(now);
    if (!inScope(question)) return { status: 400, error: "Ask about the simulated DOT-9 machine and its equipment." };

    let clue = guide(ctx, question, thread.stage);
    let answer: string | undefined;
    if (key && available) {
      thread.busy = true;
      try {
        answer = await askDeepSeek(key, thread.sessionId, question, clue, telemetry(ctx), thread.turns);
      } catch {
        // Keep the scripted field guide available on timeouts and temporary failures.
      } finally { thread.busy = false; }
    }
    if (thread.scope !== scope || !valid()) return { status: 409, error: "Console session changed. Reopen TannerCyber." };
    // A teammate may have changed the machine while the provider was responding.
    const current = guide(ctx, question, thread.stage);
    if (current.text !== clue.text) {
      clue = current;
      answer = undefined;
    }
    const commands = (text: string) => text.match(/`[^`]+`/g)?.join("\n") ?? "";
    if (answer && (commands(answer) !== commands(clue.text) ||
        (clue.rack && !answer.includes(clue.rack)) ||
        /\bI(?:'ve|’ve| have| already)? (?:ran|paused|fixed|deployed|restarted|contained|isolated|assigned)\b/i.test(answer)))
      answer = undefined;
    thread.stage = clue.stage;
    thread.turns = [...thread.turns.slice(-9), {
      question, answer: answer ?? clue.text, source: answer ? "deepseek" : "guide",
      destination: clue.destination, rack: clue.rack,
    }];
    return view();
  }
}
