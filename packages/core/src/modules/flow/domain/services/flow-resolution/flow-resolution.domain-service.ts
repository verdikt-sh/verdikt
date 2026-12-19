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
  ScriptPresence,
  ScriptStep,
  SnapshotStep,
  Step,
  StepSession,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { OUTCOME_OUTPUT } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowRouteDomainService } from "@repo/core/modules/flow/domain/services/flow-route/flow-route.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";

const SPACES = /\s+/gu;

const ASK_LABEL = "ask";

function argsOf(step: Step): string | null {
  if (step.kind === "skill") {
    return step.args;
  }
  return step.kind === "ask" ? step.question : null;
}

function rankOf({ file }: FlowFile): number {
  const extension = new FlowFileNameVO({ file }).extension();
  return extension === null
    ? FLOW_FILE_EXTENSIONS.length
    : FLOW_FILE_EXTENSIONS.indexOf(extension);
}

function contentOf({ definition, problem }: FlowFile): string {
  return JSON.stringify({ definition, problem });
}

export type ScriptPresences = ReadonlyMap<string, ScriptPresence>;

export interface FolderSources {
  level: FlowLevel;
  repoPath: string | null;
  files: readonly FlowFile[];
  skills: readonly string[];
  scripts: ScriptPresences;
  namespace: string | null;
}

export interface FlowFolderAt {
  files: readonly FlowFile[];
  skills: readonly string[];
  scripts: ScriptPresences;
}

interface KnownSources {
  known: ReadonlySet<string>;
  scripts: ScriptPresences;
  level: FlowLevel;
}

export function scriptPathsOf(files: readonly FlowFile[]): string[] {
  return [
    ...new Set(
      files.flatMap(({ definition }) =>
        (definition?.steps ?? []).flatMap((step) =>
          step.kind === "script" ? [step.path] : [],
        ),
      ),
    ),
  ];
}

export function stepLabelOf(step: Step): string {
  if (step.kind === "skill") {
    return step.skill;
  }
  if (step.kind === "ask") {
    return ASK_LABEL;
  }
  return step.kind === "script" ? `./${step.path}` : step.type;
}

function scriptReason(
  step: ScriptStep,
  { index, presence }: { index: number; presence: ScriptPresence | null },
): string | null {
  const runs = `Step ${String(index + 1)} runs ./${step.path}`;
  switch (presence) {
    case "file":
      return null;
    case "link":
      return `${runs}, a symbolic link; a run: step runs a regular file.`;
    case "other":
      return `${runs}, which is not a regular file.`;
    case "missing":
    case null:
      break;
  }
  return `${runs}, which does not exist.`;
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
  public constructor(
    private readonly ids: StepIdDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly routes: FlowRouteDomainService,
  ) {}

  public snapshotLabelOf(step: SnapshotStep): string {
    if (step.kind === "skill") {
      return step.skill;
    }
    return step.kind === "script" ? `./${step.script.path}` : ASK_LABEL;
  }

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
    scripts,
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
          this.problemOf(file.definition, { known, scripts, level }),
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
      scripts: base.scripts,
    });
    const local = this.inFolder({
      ...place,
      files: workingTree.files.filter((file) => drafts.has(file.name)),
      skills: [...base.skills, ...workingTree.skills],
      scripts: workingTree.scripts,
    }).map((flow) => ({ ...flow, draft: true }));
    return [...merged, ...local].toSorted((a, b) =>
      a.ref.name.localeCompare(b.ref.name, "en"),
    );
  }

  public stepProblem({ step, index, skills, level }: StepCheck): string | null {
    if (step.kind === "unknown") {
      return `Step ${index + 1} has an unknown type, "${step.type}".`;
    }
    if (step.kind !== "skill" || skills.has(step.skill)) {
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
    { known, scripts, level }: KnownSources,
  ): FlowProblem | null {
    if (definition === null) {
      return FlowProblemVO.ofReason(NOT_READ);
    }
    if (definition.steps.length === 0) {
      return FlowProblemVO.ofReason(NO_STEP);
    }
    for (const [index, step] of definition.steps.entries()) {
      const problem =
        step.kind === "script"
          ? this.scriptProblem(step, { index, scripts })
          : this.stepProblem({ step, index, skills: known, level });
      if (problem !== null) {
        return typeof problem === "string"
          ? FlowProblemVO.ofStep(problem, index)
          : problem;
      }
    }
    const sources = definition.steps.map((step) => this.ids.sourceOf(step));
    const clash = this.ids.clash(sources);
    if (clash !== null) {
      return FlowProblemVO.ofStep(this.ids.clashReason(clash), clash.step);
    }
    const ids = this.ids.idsOf(sources);
    const wrong = this.references.problem({
      inputs: definition.inputs,
      steps: definition.steps.map((step, index) => ({
        id: ids[index] ?? "",
        args: argsOf(step),
        foreach:
          step.kind === "skill" || step.kind === "script" ? step.foreach : null,
        outputs:
          step.kind === "skill" || step.kind === "script" ? step.outputs : null,
        answers:
          step.kind === "ask"
            ? [...step.fields.map(({ name }) => name), OUTCOME_OUTPUT]
            : null,
      })),
    });
    if (wrong !== null) {
      return FlowProblemVO.ofStep(wrong.reason, wrong.step);
    }
    const routed = definition.steps.map((step, index) => ({
      id: ids[index] ?? "",
      place: step.kind === "unknown" ? null : step.place,
      route: step.kind === "unknown" ? null : step.route,
      outputs:
        step.kind === "skill" || step.kind === "script"
          ? (step.outputs ?? []).map(({ key }) => key)
          : [],
    }));
    const unrouted = this.routes.problem(routed);
    if (unrouted !== null) {
      return {
        ...FlowProblemVO.ofStep(unrouted.reason, unrouted.step),
        place: unrouted.place,
      };
    }
    return this.sessionProblem(definition.steps, this.routes.before(routed));
  }

  private sessionProblem(
    steps: readonly Step[],
    before: readonly ReadonlySet<number>[],
  ): FlowProblem | null {
    for (const [index, step] of steps.entries()) {
      if (step.kind !== "skill" || step.session === "new") {
        continue;
      }
      const reason = this.sessionReason(step.session, {
        index,
        steps,
        before: before[index] ?? new Set(),
      });
      if (reason !== null) {
        return { ...FlowProblemVO.ofStep(reason, index), place: step.place };
      }
    }
    return null;
  }

  private sessionReason(
    session: Exclude<StepSession, "new">,
    {
      index,
      steps,
      before,
    }: { index: number; steps: readonly Step[]; before: ReadonlySet<number> },
  ): string | null {
    const at = `Step ${String(index + 1)} has session: ${session}`;
    if (index === 0) {
      return `${at}, but no step runs before it to go on from.`;
    }
    const runBefore = [...before].find(
      (earlier) => steps[earlier]?.kind !== "skill",
    );
    if (runBefore === undefined) {
      return null;
    }
    const kind = steps[runBefore]?.kind === "ask" ? "an ask:" : "a run:";
    return `${at}, but step ${String(runBefore + 1)}, ${kind} step, may run right before it and has no conversation.`;
  }

  private scriptProblem(
    step: ScriptStep,
    { index, scripts }: { index: number; scripts: ScriptPresences },
  ): FlowProblem | null {
    const reason = scriptReason(step, {
      index,
      presence: scripts.get(step.path) ?? null,
    });
    return reason === null
      ? null
      : { ...FlowProblemVO.ofStep(reason, index), place: step.place };
  }
}
