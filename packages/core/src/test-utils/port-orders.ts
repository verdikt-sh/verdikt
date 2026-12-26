import { setImmediate, setTimeout as delay } from "node:timers/promises";

import type { PortCall, PortCalls } from "@repo/core/test-utils/port-calls";
import { hasThreadPoolWork } from "@repo/core/test-utils/thread-pool-work";
import { vi } from "vitest";

export type Operations = Readonly<Record<string, () => Promise<unknown>>>;

export interface Step {
  operation: string;
  call: string;
  options: readonly string[];
  statements: readonly string[];
}

export type Ending =
  | "ended"
  | "never ended"
  | "too many steps"
  | "not repeatable";

export interface PlayedOperations {
  ending: Ending;
  steps: readonly Step[];
  outcomes: Readonly<Record<string, string>>;
}

interface Held {
  call: PortCall;
  release: () => void;
}

export const ENDED = "ended";
export const RUNNING = "still running";

const QUIET_TURNS = 2;
const MAX_STEPS = 5000;
const MAX_TIMERS = 1000;
const REAL_TIMER_MS = 5;
const MAX_REAL_WAITS = 6000;
const IO = /^(?:FSReq|FileHandle|CloseReq|GetAddrInfo|GetNameInfo|Zlib)/u;

function isWorking(): boolean {
  return (
    hasThreadPoolWork() ||
    process.getActiveResourcesInfo().some((name) => IO.test(name))
  );
}

function awaitsARealTimer(): boolean {
  return process.getActiveResourcesInfo().includes("Timeout");
}

export async function quiet(changes: () => number): Promise<void> {
  let idle = 0;
  while (idle < QUIET_TURNS) {
    const before = changes();
    await setImmediate();
    idle = changes() === before && !isWorking() ? idle + 1 : 0;
  }
}

class Waits {
  #timers = 0;
  #real = 0;

  public async next(): Promise<boolean> {
    if (vi.getTimerCount() > 0 && this.#timers < MAX_TIMERS) {
      this.#timers += 1;
      vi.advanceTimersToNextTimer();
      return true;
    }
    if (!awaitsARealTimer()) return false;
    this.#real += 1;
    await delay(REAL_TIMER_MS);
    return this.#real < MAX_REAL_WAITS;
  }
}

export async function pumped<Result>(
  work: Promise<Result>,
): Promise<{ value: Result } | null> {
  const state = { ended: false };
  const end = (): void => {
    state.ended = true;
  };
  work.then(end, end);
  const waits = new Waits();
  do {
    await quiet(() => Number(state.ended));
    if (state.ended) return { value: await work };
  } while (await waits.next());
  return null;
}

export async function pumpedOrThrow<Result>(
  work: Promise<Result>,
): Promise<Result> {
  const done = await pumped(work);
  if (done === null) throw new Error("The host never ended what it was asked");
  return done.value;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function outcomeOf(work: () => Promise<unknown>): Promise<string> {
  try {
    await work();
    return ENDED;
  } catch (error) {
    return `rejected: ${messageOf(error)}`;
  }
}

function switchesOf(plan: readonly string[]): Map<number, string> {
  return new Map(
    plan.map((entry) => {
      const [step = "", ...call] = entry.split(" ");
      return [Number(step), call.join(" ")];
    }),
  );
}

class Scheduler {
  readonly #ports: PortCalls;
  readonly #operations: Operations;
  readonly #switches: Map<number, string>;
  readonly #held: Held[] = [];
  readonly #steps: Step[] = [];
  readonly #outcomes: Record<string, string> = {};
  #changes = 0;
  #running = 0;

  public constructor(
    ports: PortCalls,
    { operations, plan }: { operations: Operations; plan: readonly string[] },
  ) {
    this.#ports = ports;
    this.#operations = operations;
    this.#switches = switchesOf(plan);
  }

  public async play(): Promise<PlayedOperations> {
    this.#ports.control(async (call) => {
      const { promise, resolve } = Promise.withResolvers<void>();
      this.#held.push({ call, release: resolve });
      this.#changes += 1;
      await promise;
      return { kind: "run" };
    });
    for (const [name, work] of Object.entries(this.#operations)) {
      this.#start(name, work);
    }
    const ending = await this.#releaseAll();
    this.#ports.release();
    for (const { release } of this.#held.splice(0)) release();
    return { ending, steps: this.#steps, outcomes: { ...this.#outcomes } };
  }

  #start(name: string, work: () => Promise<unknown>): void {
    this.#running += 1;
    this.#outcomes[name] = RUNNING;
    void this.#ports
      .inOperation(name, () => outcomeOf(work))
      .then((outcome) => {
        this.#outcomes[name] = outcome;
        this.#running -= 1;
        this.#changes += 1;
      });
  }

  async #releaseAll(): Promise<Ending> {
    const waits = new Waits();
    while (this.#steps.length < MAX_STEPS) {
      await quiet(() => this.#changes);
      const options = this.#options();
      if (options.length === 0) {
        if (this.#running === 0) return "ended";
        if (!(await waits.next())) return "never ended";
        continue;
      }
      if (!this.#release(options)) return "not repeatable";
    }
    return "too many steps";
  }

  #options(): { key: string; held: Held }[] {
    const names = Object.keys(this.#operations);
    const rank = ({ call }: Held): number => {
      const at = names.indexOf(call.operation);
      return at === -1 ? names.length : at;
    };
    const seen = new Map<string, number>();
    return this.#held
      .toSorted(
        (left, right) =>
          rank(left) - rank(right) || left.call.number - right.call.number,
      )
      .map((held) => {
        const { operation, name } = held.call;
        const key = `${operation}>${name}`;
        const count = (seen.get(key) ?? 0) + 1;
        seen.set(key, count);
        return { key: count === 1 ? key : `${key}#${String(count)}`, held };
      });
  }

  #release(options: { key: string; held: Held }[]): boolean {
    const current = this.#steps.at(-1)?.operation;
    const asked = this.#switches.get(this.#steps.length + 1);
    const chosen =
      asked === undefined
        ? (options.find(({ held }) => held.call.operation === current) ??
          options[0])
        : options.find(({ key }) => key === asked);
    if (chosen === undefined) return false;
    const { key, held } = chosen;
    this.#steps.push({
      operation: held.call.operation,
      call: key,
      options: options.map((option) => option.key),
      statements: held.call.statements,
    });
    this.#held.splice(this.#held.indexOf(held), 1);
    held.release();
    return true;
  }
}

export function playOrder(
  ports: PortCalls,
  input: { operations: Operations; plan: readonly string[] },
): Promise<PlayedOperations> {
  return new Scheduler(ports, input).play();
}

export function switchesAfter(
  steps: readonly Step[],
  plan: readonly string[],
): string[] {
  const last = Math.max(0, ...switchesOf(plan).keys());
  return steps.flatMap(({ call, options }, index) =>
    index < last
      ? []
      : options
          .filter((option) => option !== call)
          .map((option) => `${String(index + 1)} ${option}`),
  );
}
