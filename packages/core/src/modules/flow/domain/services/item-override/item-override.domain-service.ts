import { Injectable } from "@nestjs/common";
import type {
  ItemValue,
  SnapshotSkillStep,
  SnapshotStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  type Budget,
  type ItemOverride,
  type VariantStep,
  budgetSchema,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { VariantStepDomainService } from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import {
  SESSION_EFFORTS,
  isSessionEffort,
} from "@repo/core/modules/session/domain/session/session.types";

export interface BudgetedStep {
  kind: Step["kind"] | SnapshotStep["kind"];
  variantStep: VariantStep | null;
}

export interface ItemCheck {
  item: ItemValue | null;
  skills: readonly string[] | null;
}

@Injectable()
export class ItemOverrideDomainService {
  public constructor(
    private readonly references: FlowReferenceDomainService,
    private readonly variantSteps: VariantStepDomainService,
  ) {}

  public overrideOf(item: ItemValue | null): ItemOverride {
    const effort = this.textOf(item, "effort");
    return {
      skill: this.textOf(item, "skill"),
      model: this.textOf(item, "model"),
      effort: effort !== null && isSessionEffort(effort) ? effort : null,
      args: this.textOf(item, "args"),
      budget: this.budgetFieldOf(item).data,
    };
  }

  public budgetOf(step: SnapshotStep, item: ItemValue | null): Budget | null {
    return this.declaredBudgetOf(
      { kind: step.kind, variantStep: this.variantSteps.variantStepOf(step) },
      item,
    );
  }

  public declaredBudgetOf(
    { kind, variantStep }: BudgetedStep,
    item: ItemValue | null,
  ): Budget | null {
    if (variantStep === null) {
      return null;
    }
    const budget = this.overrideOf(item).budget ?? variantStep.budget;
    if (budget === null) {
      return null;
    }
    const tokens = kind === "script" ? null : budget.tokens;
    return budget.minutes === null && tokens === null
      ? null
      : { minutes: budget.minutes, tokens };
  }

  public applied(
    step: SnapshotSkillStep,
    item: ItemValue | null,
  ): SnapshotSkillStep {
    const override = this.overrideOf(item);
    return {
      ...step,
      skill: override.skill ?? step.skill,
      model: override.model ?? step.model,
      effort: override.effort ?? step.effort,
      args: override.args ?? step.args,
    };
  }

  public problemOf({ item, skills }: ItemCheck): string | null {
    if (item === null) {
      return null;
    }
    const label = this.references.labelOf(item);
    const skill = this.textOf(item, "skill");
    if (skill !== null && skills !== null && !skills.includes(skill)) {
      return `The item ${label} calls /${skill}, a skill this repo does not have.`;
    }
    const effort = this.textOf(item, "effort");
    if (effort !== null && !isSessionEffort(effort)) {
      return `The item ${label} asks for the effort ${effort}, which is none of ${SESSION_EFFORTS.join(", ")}.`;
    }
    const budget = this.budgetFieldOf(item);
    return budget.error === null
      ? null
      : `The item ${label} has a wrong budget: ${budget.error}.`;
  }

  private budgetFieldOf(item: ItemValue | null): {
    data: Budget | null;
    error: string | null;
  } {
    if (item === null || typeof item === "string" || !("budget" in item)) {
      return { data: null, error: null };
    }
    const parsed = budgetSchema.safeParse(item.budget);
    return parsed.success
      ? { data: parsed.data, error: null }
      : { data: null, error: parsed.error.issues[0]?.message ?? "invalid" };
  }

  private textOf(
    item: ItemValue | null,
    key: Exclude<keyof ItemOverride, "budget">,
  ): string | null {
    if (item === null || typeof item === "string") {
      return null;
    }
    const value = item[key];
    return typeof value === "string" && value.trim() !== ""
      ? value.trim()
      : null;
  }
}
