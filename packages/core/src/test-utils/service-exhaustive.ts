import type { Law } from "@repo/core/test-utils/oracle";
import type { Limits } from "@repo/core/test-utils/oracle-exhaustive";
import type { Step } from "@repo/core/test-utils/port-orders";
import type {
  Mode,
  Outcomes,
  PlayedPlan,
} from "@repo/core/test-utils/service-player";

export interface ServiceFailure {
  law: Law;
  offence: string;
  plan: readonly string[];
  outcomes: Outcomes;
  trace: readonly string[];
  met: number;
  otherPlans: readonly string[];
  replays: { run: number; broken: number };
}

interface DepthCount {
  depth: number;
  histories: number;
  milliseconds: number;
}

export type ServiceStop =
  | "failure"
  | "depth"
  | "histories"
  | "time"
  | "every plan played";

export interface ServiceExploration {
  status: "running" | "passed" | "failed";
  stoppedBy: ServiceStop | null;
  coveredEverything: boolean;
  completedDepth: number | null;
  histories: number;
  calls: number;
  notRepeatable: readonly string[];
  milliseconds: number;
  depths: readonly DepthCount[];
  cut: DepthCount | null;
  failures: readonly ServiceFailure[];
}

export interface ServiceSettings {
  limits: Limits;
  stopsAtLaws: readonly string[];
  now: () => number;
  onDepth: (soFar: ServiceExploration) => Promise<void>;
}

export interface PlanPlayer {
  mode: Mode;
  play: (plan: readonly string[]) => Promise<PlayedPlan>;
  nextOf: (played: PlayedPlan, plan: readonly string[]) => readonly string[];
}

interface Family {
  plan: readonly string[];
  next: readonly string[];
}

const REPLAYS = 3;
const MAX_FAILURES = 50;
const MAX_HELD_SHOWN = 3;
const MAX_TRACE = 400;
const MAX_OTHER_PLANS = 30;

export function traceOf(steps: readonly Step[], mode: Mode): string[] {
  const lines = steps.map(({ call, options, statements }, index) => {
    const others = options.filter((option) => option !== call);
    const inside = statements.length === 0 ? "" : ` [${statements.join(", ")}]`;
    if (mode === "faults") return `${call}${inside}`;
    const held =
      others.length === 0 || others.length > MAX_HELD_SHOWN
        ? ""
        : ` (held: ${others.join(", ")})`;
    return `${String(index + 1)} ${call}${inside}${held}`;
  });
  return lines.length <= MAX_TRACE
    ? lines
    : [
        ...lines.slice(0, MAX_TRACE),
        `and ${String(lines.length - MAX_TRACE)} more calls`,
      ];
}

class ServiceExplorer {
  readonly #player: PlanPlayer;
  readonly #settings: ServiceSettings;
  readonly #failures = new Map<string, ServiceFailure>();
  readonly #depths: DepthCount[] = [];
  readonly #notRepeatable: string[] = [];
  readonly #started: number;
  #frontier: Family[] = [];
  #current: DepthCount = { depth: 0, histories: 0, milliseconds: 0 };
  #depthStarted: number;
  #histories = 0;
  #calls = 0;

  public constructor(player: PlanPlayer, settings: ServiceSettings) {
    this.#player = player;
    this.#settings = settings;
    this.#started = settings.now();
    this.#depthStarted = this.#started;
  }

  public async run(): Promise<ServiceExploration> {
    for (let depth = 0; ; depth += 1) {
      const { limits, now, onDepth } = this.#settings;
      if (depth > 0 && this.#frontier.length === 0) {
        return this.#report("every plan played");
      }
      if (limits.depth !== null && depth > limits.depth) {
        return this.#report("depth");
      }
      this.#depthStarted = now();
      this.#current = { depth, histories: 0, milliseconds: 0 };
      const plans = depth === 0 ? [[]] : this.#plansBelow(this.#frontier);
      this.#frontier = [];
      for (const plan of plans) {
        const limit = this.#limitReached();
        if (limit !== null) return this.#report(limit);
        await this.#play(plan);
        if (this.#metAnAskedLaw()) return this.#report("failure");
      }
      this.#depths.push(this.#timed());
      this.#current = { ...this.#current, histories: 0 };
      await onDepth(this.#report(null));
    }
  }

  *#plansBelow(families: readonly Family[]): Generator<readonly string[]> {
    for (const { plan, next } of families) {
      for (const point of next) yield [...plan, point];
    }
  }

  #limitReached(): ServiceStop | null {
    const { limits, now } = this.#settings;
    if (limits.histories !== null && this.#histories >= limits.histories) {
      return "histories";
    }
    return limits.milliseconds !== null &&
      now() - this.#started >= limits.milliseconds
      ? "time"
      : null;
  }

  #metAnAskedLaw(): boolean {
    return [...this.#failures.values()].some(({ law }) =>
      this.#settings.stopsAtLaws.includes(law.id),
    );
  }

  async #play(plan: readonly string[]): Promise<void> {
    const played = await this.#player.play(plan);
    this.#histories += 1;
    this.#current.histories += 1;
    if (plan.length === 0) this.#calls = played.steps.length;
    if (!played.repeatable) {
      this.#notRepeatable.push(plan.join(", "));
      return;
    }
    if (played.law !== null) {
      await this.#failed(plan, { played, law: played.law });
      return;
    }
    const next = this.#player.nextOf(played, plan);
    if (next.length > 0) this.#frontier.push({ plan, next });
  }

  async #failed(
    plan: readonly string[],
    { played, law }: { played: PlayedPlan; law: Law },
  ): Promise<void> {
    const key = `${law.id} ${played.offence}`;
    const known = this.#failures.get(key);
    if (known !== undefined) {
      this.#failures.set(key, {
        ...known,
        met: known.met + 1,
        otherPlans: [...known.otherPlans, plan.join(" | ")].slice(
          0,
          MAX_OTHER_PLANS,
        ),
      });
      return;
    }
    if (this.#failures.size >= MAX_FAILURES) return;
    let broken = 0;
    for (let replay = 0; replay < REPLAYS; replay += 1) {
      const again = await this.#player.play(plan);
      if (again.law?.id === law.id) broken += 1;
    }
    this.#failures.set(key, {
      law,
      offence: played.offence,
      plan,
      outcomes: played.outcomes,
      trace: traceOf(played.steps, this.#player.mode),
      met: 1,
      otherPlans: [],
      replays: { run: REPLAYS, broken },
    });
  }

  #timed(): DepthCount {
    return {
      ...this.#current,
      milliseconds: this.#settings.now() - this.#depthStarted,
    };
  }

  #statusOf(stoppedBy: ServiceStop | null): ServiceExploration["status"] {
    if (this.#failures.size > 0) return "failed";
    return stoppedBy === null ? "running" : "passed";
  }

  #report(stoppedBy: ServiceStop | null): ServiceExploration {
    return {
      status: this.#statusOf(stoppedBy),
      stoppedBy,
      coveredEverything:
        stoppedBy === "every plan played" &&
        this.#failures.size === 0 &&
        this.#notRepeatable.length === 0,
      completedDepth: this.#depths.at(-1)?.depth ?? null,
      histories: this.#histories,
      calls: this.#calls,
      notRepeatable: [...this.#notRepeatable],
      milliseconds: this.#settings.now() - this.#started,
      depths: [...this.#depths],
      cut: this.#current.histories === 0 ? null : this.#timed(),
      failures: [...this.#failures.values()],
    };
  }
}

export function exploreService(
  player: PlanPlayer,
  settings: ServiceSettings,
): Promise<ServiceExploration> {
  return new ServiceExplorer(player, settings).run();
}
