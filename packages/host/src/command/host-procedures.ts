import {
  type AnyProcedure,
  call,
  createRouterClient,
  isProcedure,
} from "@orpc/server";
import { type Actor, AT_THE_WINDOW } from "@repo/host/command/actor";
import {
  type AppRequests,
  askTheApp,
  isAppPath,
} from "@repo/host/command/app-calls";
import type {
  CallAnswer,
  CallPath,
  OutputAt,
  PlannedCall,
  ProcedurePath,
  ReadingHost,
} from "@repo/host/command/command-plan";
import { CommandRefusal, mistyped } from "@repo/host/command/command-refusal";
import type { CommandTree } from "@repo/host/command/command-tree";
import { type FieldIssue, inputIssue } from "@repo/host/command/input-issue";
import type { SpaceBoundary } from "@repo/host/command/space-boundary";
import type { HostRouter, HostServices } from "@repo/host/rpc/host.router";
import {
  type CommandCard,
  effectsOf,
  type ProcedureEffect,
  wordedCardsOf,
} from "@repo/sdk/commands";

const STREAM = /^(?:watch|on)(?=[A-Z]|$)/u;

function isOutputOf<Path extends CallPath>(
  _path: Path,
  output: unknown,
): output is OutputAt<Path> {
  return output !== undefined;
}

function matches(fixed: object, input: unknown): boolean {
  return Object.entries(fixed).every(
    ([name, value]) => Reflect.get(Object(input), name) === value,
  );
}

export function effectOfCall(
  card: CommandCard,
  input: unknown,
): ProcedureEffect | null {
  const several = wordedCardsOf(card);
  return (
    several.find(({ fixed }) => fixed !== undefined && matches(fixed, input)) ??
    effectsOf(card)[0] ??
    null
  );
}

async function issuesOf(
  schema: unknown,
  input: unknown,
): Promise<FieldIssue[]> {
  const standard: unknown = Reflect.get(Object(schema), "~standard");
  const validate: unknown = Reflect.get(Object(standard), "validate");
  if (typeof validate !== "function") {
    return [];
  }
  const checked: unknown = await Reflect.apply(validate, standard, [input]);
  const issues: unknown = Reflect.get(Object(checked), "issues");
  return Array.isArray(issues)
    ? issues.map((issue) => inputIssue(issue, input))
    : [];
}

interface CalledRead {
  readonly path: readonly string[];
  readonly input: unknown;
  readonly next: () => Promise<unknown>;
}

class SharedReads {
  private readonly going = new Map<string, Promise<unknown>>();

  public read({ path, input, next }: CalledRead): Promise<unknown> {
    if (STREAM.test(path.at(-1) ?? "")) {
      return next();
    }
    const key = JSON.stringify([path, input]);
    const known = this.going.get(key);
    if (known !== undefined) {
      return known;
    }
    const reading = next().finally(() => {
      this.going.delete(key);
    });
    this.going.set(key, reading);
    return reading;
  }
}

interface RunningCall {
  readonly actor: Actor;
  readonly signal: AbortSignal;
  readonly boundary: SpaceBoundary;
}

export class HostProcedures {
  public constructor(
    private readonly router: HostRouter,
    private readonly services: HostServices,
    private readonly tree: CommandTree,
    private readonly app: AppRequests,
  ) {}

  public reading(boundary: SpaceBoundary): ReadingHost {
    const shared = new SharedReads();
    return createRouterClient(this.router, {
      context: { ...this.services, actor: AT_THE_WINDOW },
      interceptors: [
        async (called) => {
          const name = called.path.join(".");
          const card = this.tree.cardAt(name);
          const effects = card === null ? [] : effectsOf(card);
          if (
            effects.length === 0 ||
            effects.some(({ effect }) => effect !== "read")
          ) {
            throw new Error(`a plan only reads: it called ${name}`);
          }
          const input = await boundary.enter({
            path: name,
            input: called.input,
            asksForAudience: false,
          });
          const output = await shared.read({
            path: called.path,
            input,
            next: () => called.next({ ...called, input }),
          });
          return boundary.leave(output, { path: name });
        },
      ],
    });
  }

  public effectOf({ path, input }: PlannedCall): ProcedureEffect {
    const card = this.tree.cardAt(path);
    const effect = card === null ? null : effectOfCall(card, input);
    if (effect === null) {
      throw new Error(`${path} has no command: nothing can plan it`);
    }
    return effect;
  }

  public async refuseIfWrong(
    planned: PlannedCall,
    help: string,
  ): Promise<void> {
    if (isAppPath(planned.path)) {
      return;
    }
    const schema: unknown = this.at(planned.path)["~orpc"].inputSchema;
    const issues = await issuesOf(schema, planned.input);
    const wrong = issues.find(
      ({ field }) => field !== planned.about.hidden?.field,
    );
    if (wrong !== undefined) {
      throw mistyped(wrong.text, help);
    }
  }

  public inputShapeOf(path: ProcedurePath): ReadonlyMap<string, unknown> {
    const schema: unknown = this.at(path)["~orpc"].inputSchema;
    const shape: unknown = Reflect.get(Object(schema), "shape");
    return new Map(
      typeof shape === "object" && shape !== null ? Object.entries(shape) : [],
    );
  }

  public async run(
    planned: PlannedCall,
    { actor, signal, boundary }: RunningCall,
  ): Promise<CallAnswer> {
    const { path } = planned;
    const input = isAppPath(path)
      ? planned.input
      : await boundary.enter({
          path,
          input: planned.input,
          asksForAudience:
            this.effectOf(planned).asksWhen?.includes("new-audience") ?? false,
        });
    const answered: unknown = isAppPath(path)
      ? await askTheApp(this.app, input)
      : await call(this.at(path), input, {
          context: {
            ...this.services,
            actor: { ...actor, writesWith: await this.writesWithOf(actor) },
          },
          path: path.split("."),
          signal,
        });
    const output = await boundary.leave(answered, {
      path,
      refuseWhole: false,
    });
    if (!isOutputOf(path, output)) {
      throw new CommandRefusal({
        code: "COMMAND.NO_RESULT",
        message: "Verdikt gave no result.",
      });
    }
    return { path, output };
  }

  private async writesWithOf(actor: Actor): Promise<string | null> {
    return actor.kind === "session"
      ? ((await this.services.sessions.rightsOf(actor.sessionId))?.agentLabel ??
          null)
      : null;
  }

  private at(path: ProcedurePath): AnyProcedure {
    let found: unknown = this.router;
    for (const name of path.split(".")) {
      found = Reflect.get(Object(found), name);
    }
    if (!isProcedure(found)) {
      throw new Error(`there is no procedure ${path}`);
    }
    return found;
  }
}
