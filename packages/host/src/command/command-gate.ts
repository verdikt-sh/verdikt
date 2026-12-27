import type { Actor } from "@repo/host/command/actor";
import type { AskRule, ProcedureEffect } from "@repo/sdk/commands";

export interface CallFacts {
  readonly ownTask: boolean;
  readonly holds: ReadonlySet<AskRule>;
  readonly reasons: readonly string[];
}

export interface JudgedCall {
  readonly path: string;
  readonly effect: ProcedureEffect;
  readonly facts: CallFacts;
}

export type Verdict =
  | { readonly kind: "go" }
  | { readonly kind: "confirm" }
  | { readonly kind: "ask"; readonly asking: readonly number[] }
  | { readonly kind: "person-only"; readonly path: string };

export const NO_FACTS: CallFacts = {
  ownTask: false,
  holds: new Set(),
  reasons: [],
};

const PERSON_ONLY: ReadonlySet<string> = new Set([
  "commandQuestion.answer",
  "tool.answer",
  "tool.run",
]);

export function rulesHeld({ effect, facts }: JudgedCall): AskRule[] {
  return (effect.asksWhen ?? []).filter((rule) => facts.holds.has(rule));
}

export function cannotBeUndone(call: JudgedCall): boolean {
  return call.effect.asks === "cannot-undo";
}

export function leavesOwnTask(
  kind: Actor["kind"],
  { effect, facts }: JudgedCall,
): boolean {
  return kind === "step" && effect.effect !== "read" && !facts.ownTask;
}

export class CommandGate {
  public verdictOf(actor: Actor, calls: readonly JudgedCall[]): Verdict {
    if (actor.kind === "person") {
      return actor.via === "terminal" && calls.some(cannotBeUndone)
        ? { kind: "confirm" }
        : { kind: "go" };
    }
    const only = calls.find(({ path }) => PERSON_ONLY.has(path));
    if (only !== undefined) {
      return { kind: "person-only", path: only.path };
    }
    const asking = calls.flatMap((call, at) =>
      this.asks(actor.kind, call) ? [at] : [],
    );
    return asking.length === 0 ? { kind: "go" } : { kind: "ask", asking };
  }

  private asks(kind: "session" | "step", call: JudgedCall): boolean {
    if (call.effect.effect === "read") {
      return false;
    }
    return (
      call.effect.effect === "ask" ||
      rulesHeld(call).length > 0 ||
      leavesOwnTask(kind, call)
    );
  }
}
