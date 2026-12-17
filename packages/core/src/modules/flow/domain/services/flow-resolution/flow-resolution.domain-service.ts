import { Injectable } from "@nestjs/common";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import {
  FLOW_FILE_EXTENSIONS,
  NO_STEP,
  NOT_READ,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowDefinition,
  FlowFile,
  FlowLevel,
  FlowProblem,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";

const SPACES = /\s+/gu;

function rankOf({ file }: FlowFile): number {
  const extension = new FlowFileNameVO({ file }).extension();
  return extension === null
    ? FLOW_FILE_EXTENSIONS.length
    : FLOW_FILE_EXTENSIONS.indexOf(extension);
}

function contentOf({ definition, problem }: FlowFile): string {
  return JSON.stringify({ definition, problem });
}

export interface FolderSources {
  level: FlowLevel;
  repoPath: string | null;
  files: readonly FlowFile[];
  skills: readonly string[];
  namespace: string | null;
}

export interface FlowFolderAt {
  files: readonly FlowFile[];
  skills: readonly string[];
}

export interface BaseSources {
  level: FlowLevel;
  repoPath: string | null;
  namespace: string | null;
  base: FlowFolderAt;
  workingTree: FlowFolderAt;
}

export interface StepCheck {
  step: Step;
  index: number;
  skills: ReadonlySet<string>;
  level: FlowLevel;
}

@Injectable()
export class FlowResolutionDomainService {
  public constructor(private readonly ids: StepIdDomainService) {}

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
    return this.oneFileEach(files)
      .map((file) => ({
        ref: {
          level,
          repoPath,
          name: namespace === null ? file.name : `${namespace}:${file.name}`,
        },
        file: file.file,
        definition: file.definition,
        problem:
          file.problem ??
          this.nameProblem(file) ??
          this.problemOf(file.definition, { known, level }),
        draft: false,
      }))
      .toSorted((a, b) => a.ref.name.localeCompare(b.ref.name, "en"));
  }

  public atBase({ base, workingTree, ...place }: BaseSources): Flow[] {
    const drafts = this.draftNames(base.files, workingTree.files);
    const merged = this.inFolder({
      ...place,
      files: base.files.filter((file) => !drafts.has(file.name)),
      skills: base.skills,
    });
    const local = this.inFolder({
      ...place,
      files: workingTree.files.filter((file) => drafts.has(file.name)),
      skills: [...base.skills, ...workingTree.skills],
    }).map((flow) => ({ ...flow, draft: true }));
    return [...merged, ...local].toSorted((a, b) =>
      a.ref.name.localeCompare(b.ref.name, "en"),
    );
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

  private draftNames(
    base: readonly FlowFile[],
    workingTree: readonly FlowFile[],
  ): Set<string> {
    const merged = new Map(base.map((file) => [file.file, contentOf(file)]));
    return new Set(
      workingTree
        .filter((file) => merged.get(file.file) !== contentOf(file))
        .map((file) => file.name),
    );
  }

  private oneFileEach(files: readonly FlowFile[]): FlowFile[] {
    const byName = new Map<string, FlowFile[]>();
    for (const file of files) {
      byName.set(file.name, [...(byName.get(file.name) ?? []), file]);
    }
    return [...byName.values()].flatMap((same) => {
      const sorted = same.toSorted((a, b) => rankOf(a) - rankOf(b));
      const [kept] = sorted;
      if (kept === undefined || sorted.length === 1) {
        return sorted;
      }
      return [
        {
          ...kept,
          definition: null,
          problem: FlowProblemVO.twoFiles(sorted.map((file) => file.file)),
        },
      ];
    });
  }

  private nameProblem({ name, file }: FlowFile): FlowProblem | null {
    if (!/\s/u.test(name)) {
      return null;
    }
    const extension = new FlowFileNameVO({ file }).extension() ?? "";
    return FlowProblemVO.nameWithSpace(
      `${name.trim().replaceAll(SPACES, "-")}${extension}`,
    );
  }

  private problemOf(
    definition: FlowDefinition | null,
    { known, level }: { known: ReadonlySet<string>; level: FlowLevel },
  ): FlowProblem | null {
    if (definition === null) {
      return FlowProblemVO.ofReason(NOT_READ);
    }
    if (definition.steps.length === 0) {
      return FlowProblemVO.ofReason(NO_STEP);
    }
    for (const [index, step] of definition.steps.entries()) {
      const problem = this.stepProblem({ step, index, skills: known, level });
      if (problem !== null) {
        return FlowProblemVO.ofStep(problem, index);
      }
    }
    const clash = this.ids.clash(
      definition.steps.map((step) =>
        step.kind === "skill"
          ? { id: step.id, skill: step.skill }
          : { id: null, skill: step.type },
      ),
    );
    return clash === null
      ? null
      : FlowProblemVO.ofStep(this.ids.clashReason(clash), clash.step);
  }
}
