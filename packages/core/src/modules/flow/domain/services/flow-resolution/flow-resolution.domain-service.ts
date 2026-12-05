import { Injectable } from "@nestjs/common";
import type {
  Flow,
  FlowDefinition,
  FlowFile,
  FlowLevel,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";

export interface FolderSources {
  level: FlowLevel;
  repoPath: string | null;
  files: readonly FlowFile[];
  skills: readonly string[];
  namespace: string | null;
}

export interface StepCheck {
  step: Step;
  index: number;
  skills: ReadonlySet<string>;
  level: FlowLevel;
}

@Injectable()
export class FlowResolutionDomainService {
  public offered(byPlace: readonly (readonly Flow[])[]): Flow[] {
    const byName = new Map<string, Flow>();
    for (const flow of byPlace.flat()) {
      byName.set(flow.ref.name, flow);
    }
    return [...byName.values()].toSorted((a, b) =>
      a.ref.name.localeCompare(b.ref.name, "en"),
    );
  }

  public inFolder({
    level,
    repoPath,
    files,
    skills,
    namespace,
  }: FolderSources): Flow[] {
    const known = new Set(skills);
    return files
      .map((file) => ({
        ref: {
          level,
          repoPath,
          name: namespace === null ? file.name : `${namespace}:${file.name}`,
        },
        definition: file.definition,
        problem:
          file.problem ?? this.problemOf(file.definition, { known, level }),
      }))
      .toSorted((a, b) => a.ref.name.localeCompare(b.ref.name, "en"));
  }

  public stepProblem({ step, index, skills, level }: StepCheck): string | null {
    if (step.kind === "unknown") {
      return `Step ${index + 1} has an unknown type, "${step.type}".`;
    }
    if (skills.has(step.skill)) {
      return null;
    }
    return level === "organisation"
      ? `Step ${index + 1} calls /${step.skill}, a skill the organisation plugin does not have.`
      : `Step ${index + 1} calls /${step.skill}, a skill this repo does not have.`;
  }

  private problemOf(
    definition: FlowDefinition | null,
    { known, level }: { known: ReadonlySet<string>; level: FlowLevel },
  ): string | null {
    if (definition === null) {
      return "The flow could not be read.";
    }
    if (definition.steps.length === 0) {
      return "The flow has no step.";
    }
    for (const [index, step] of definition.steps.entries()) {
      const problem = this.stepProblem({ step, index, skills: known, level });
      if (problem !== null) {
        return problem;
      }
    }
    return null;
  }
}
