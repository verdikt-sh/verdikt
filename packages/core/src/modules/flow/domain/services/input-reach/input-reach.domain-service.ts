import { Injectable } from "@nestjs/common";
import { LAUNCH_TEXT_PLACEHOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowSnapshot,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";

export interface ReachInput {
  next: Pick<FlowSnapshot, "argument" | "steps">;
  moved?: readonly string[];
}

interface MovedInputs {
  names: readonly string[];
  argument: boolean;
}

const FROZEN_KEYS: ReadonlySet<string> = new Set(["flow", "script", "tool"]);

function writtenOf(step: SnapshotStep): string {
  return JSON.stringify(step, (key, value: unknown) =>
    FROZEN_KEYS.has(key) ? undefined : value,
  );
}

function readsArgument(step: SnapshotStep): boolean {
  switch (step.kind) {
    case "skill":
      return step.args?.includes(LAUNCH_TEXT_PLACEHOLDER) ?? true;
    case "workflow":
      return step.args?.includes(LAUNCH_TEXT_PLACEHOLDER) ?? false;
    case "flow":
      return step.argument === null;
    case "script":
    case "tool":
    case "ask":
    case "choose":
    case "merge":
    default:
      return false;
  }
}

@Injectable()
export class InputReachDomainService {
  public constructor(private readonly references: FlowReferenceDomainService) {}

  public stepsReached(
    before: Pick<FlowSnapshot, "argument">,
    { next: { argument, steps }, moved = [] }: ReachInput,
  ): ReadonlySet<string> {
    if (moved.length === 0) {
      return new Set();
    }
    const inputs = { names: moved, argument: before.argument !== argument };
    const reached = steps.filter((step) => this.reaches(step, inputs));
    return new Set(
      (reached.length === 0 ? steps : reached).map(({ id }) => id),
    );
  }

  public stepsNamedBy(step: SnapshotStep): ReadonlySet<string> {
    const written = this.references
      .referencesOf(writtenOf(step))
      .flatMap(({ ref }) =>
        ref?.kind === "output" || ref?.kind === "variant" ? [ref.step] : [],
      );
    const answer = step.route?.answer ?? null;
    return new Set([
      ...written,
      ...(answer === null ? [] : [answer.step]),
      ...(step.kind === "choose" ? [step.variants] : []),
      ...(step.kind === "choose" && step.judge !== null
        ? [step.judge.step]
        : []),
      ...(step.kind === "merge" ? [step.joins] : []),
    ]);
  }

  private reaches(
    step: SnapshotStep,
    { names, argument }: MovedInputs,
  ): boolean {
    return (
      step.kind === "script" ||
      (argument && readsArgument(step)) ||
      this.references
        .referencesOf(writtenOf(step))
        .some(({ ref }) => ref?.kind === "input" && names.includes(ref.name))
    );
  }
}
