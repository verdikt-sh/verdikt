import { posix } from "node:path";

import { Injectable } from "@nestjs/common";
import type { Step } from "@repo/core/modules/flow/domain/flow/flow.types";

export interface StepIdSource {
  id: string | null;
  skill: string;
}

export interface StepIdClash {
  step: number;
  of: number;
  id: string;
}

const FIRST_SUFFIX = 2;

export const ASK_STEP_ID = "ask";

export const CHOOSE_STEP_ID = "choose";

export const MERGE_STEP_ID = "merge";

export function workflowNameOf({ workflow }: { workflow: string }): string {
  return `workflow ${workflow}`;
}

export function stepLabelOf(step: Step): string {
  if (step.kind === "skill") {
    return step.skill;
  }
  if (step.kind === "ask") {
    return ASK_STEP_ID;
  }
  if (step.kind === "choose") {
    return CHOOSE_STEP_ID;
  }
  if (step.kind === "merge") {
    return MERGE_STEP_ID;
  }
  if (step.kind === "flow") {
    return `/${step.flow}`;
  }
  if (step.kind === "workflow") {
    return step.workflow;
  }
  if (step.kind === "tool") {
    return step.tool;
  }
  return step.kind === "script" ? `./${step.path}` : step.type;
}

@Injectable()
export class StepIdDomainService {
  public sourceOf(step: Step): StepIdSource {
    if (step.kind === "skill") {
      return { id: step.id, skill: step.skill };
    }
    if (step.kind === "unknown") {
      return { id: null, skill: step.type };
    }
    if (step.kind === "ask") {
      return { id: step.id, skill: ASK_STEP_ID };
    }
    if (step.kind === "choose") {
      return { id: step.id, skill: CHOOSE_STEP_ID };
    }
    if (step.kind === "merge") {
      return { id: step.id, skill: MERGE_STEP_ID };
    }
    if (step.kind === "flow") {
      return {
        id: step.id,
        skill: step.flow.slice(step.flow.indexOf(":") + 1),
      };
    }
    if (step.kind === "workflow") {
      return { id: step.id, skill: step.workflow };
    }
    if (step.kind === "tool") {
      return { id: step.id, skill: posix.basename(step.tool) };
    }
    const name = posix.basename(step.path);
    const dot = name.lastIndexOf(".");
    return { id: step.id, skill: dot > 0 ? name.slice(0, dot) : name };
  }

  public idsOf(steps: readonly StepIdSource[]): string[] {
    const taken = new Set(steps.flatMap(({ id }) => (id === null ? [] : [id])));
    return steps.map(({ id, skill }) => {
      if (id !== null) {
        return id;
      }
      let free = skill;
      for (let suffix = FIRST_SUFFIX; taken.has(free); suffix += 1) {
        free = `${skill}-${String(suffix)}`;
      }
      taken.add(free);
      return free;
    });
  }

  public clash(steps: readonly StepIdSource[]): StepIdClash | null {
    const firstOf = new Map<string, number>();
    for (const [step, { id }] of steps.entries()) {
      if (id === null) {
        continue;
      }
      const of = firstOf.get(id);
      if (of !== undefined) {
        return { step, of, id };
      }
      firstOf.set(id, step);
    }
    return null;
  }

  public clashReason({ step, of, id }: StepIdClash): string {
    return `Step ${String(step + 1)} has the id "${id}" of step ${String(of + 1)}.`;
  }
}
