import { Injectable } from "@nestjs/common";
import {
  OK_ANSWER,
  OUTCOME_OUTPUT,
  type SnapshotAskStep,
  type SnapshotStep,
  type Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { hasConfirm } from "@repo/core/modules/flow/domain/flow/tool-step.types";

export interface StepAnswer {
  answer: string;
  fields: Readonly<Record<string, string>>;
}

@Injectable()
export class StepSuspensionDomainService {
  public suspends(step: SnapshotStep | Step): boolean {
    return (
      step.kind === "ask" ||
      (step.kind === "choose" && !step.decides) ||
      this.asksApproval(step)
    );
  }

  public asksApproval(step: SnapshotStep | Step | null): boolean {
    return hasConfirm(step) && step.kind !== "tool" && step.confirm;
  }

  public buttonsOf(step: SnapshotAskStep): string[] {
    const next = step.route?.next ?? null;
    return next?.kind === "table"
      ? next.edges.map(({ answer }) => answer)
      : [OK_ANSWER];
  }

  public continues(step: SnapshotAskStep): boolean {
    return step.route?.next.kind !== "table";
  }

  public outputsOf(
    step: SnapshotStep | null,
    { answer, fields }: StepAnswer,
  ): Record<string, string> | null {
    if (step?.kind !== "ask" || !this.buttonsOf(step).includes(answer)) {
      return null;
    }
    const names = new Set(step.fields.map(({ name }) => name));
    if (Object.keys(fields).some((name) => !names.has(name))) {
      return null;
    }
    const outputs: Record<string, string> = {};
    for (const field of step.fields) {
      const value = (fields[field.name] ?? "").trim();
      if (value === "") {
        if (field.required) {
          return null;
        }
        continue;
      }
      if (field.type === "choice" && !field.options.includes(value)) {
        return null;
      }
      outputs[field.name] = value;
    }
    return { ...outputs, [OUTCOME_OUTPUT]: answer };
  }
}
