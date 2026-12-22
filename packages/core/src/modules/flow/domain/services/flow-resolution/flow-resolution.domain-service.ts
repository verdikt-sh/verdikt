import { Injectable } from "@nestjs/common";
import { FlowFileNameVO } from "@repo/core/modules/flow/domain/flow-file-name/flow-file-name.vo";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import {
  FLOW_FILE_EXTENSIONS,
  NO_STEP,
  NOT_READ,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  ChooseStep,
  Flow,
  FlowDefinition,
  FlowFile,
  FlowLevel,
  FlowProblem,
  LocalFileChange,
  LocalFlow,
  ScriptPresence,
  ScriptStep,
  SnapshotStep,
  Step,
  StepSession,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  JUDGE_CHOICE_OUTPUT,
  OUTCOME_OUTPUT,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowRouteDomainService } from "@repo/core/modules/flow/domain/services/flow-route/flow-route.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import {
  type SkillStepCheck,
  SkillStepDomainService,
} from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";

const SPACES = /\s+/gu;

const ASK_LABEL = "ask";

const CHOOSE_LABEL = "choose";

function argsOf(step: Step): string | null {
  if (step.kind === "skill") {
    return step.args;
  }
  if (step.kind === "choose") {
    return step.question;
  }
  return step.kind === "ask" ? step.question : null;
}

const KIND_NAMES: Readonly<Record<Step["kind"], string>> = {
  skill: "a skill:",
  script: "a run:",
  ask: "an ask:",
  choose: "a choose:",
  unknown: "a run:",
};

function answersOf(
  step: Step,
  { steps, ids }: { steps: readonly Step[]; ids: readonly string[] },
): string[] | null {
  if (step.kind === "ask") {
    return [...step.fields.map(({ name }) => name), OUTCOME_OUTPUT];
  }
  if (step.kind !== "choose") {
    return null;
  }
  const variants = steps[ids.indexOf(step.variants)];
  const declared =
    variants?.kind === "skill" || variants?.kind === "script"
      ? (variants.outputs ?? [])
      : [];
  return [...declared.map(({ key }) => key), OUTCOME_OUTPUT];
}

function rankOf({ file }: FlowFile): number {
  const extension = new FlowFileNameVO({ file }).extension();
  return extension === null
    ? FLOW_FILE_EXTENSIONS.length
    : FLOW_FILE_EXTENSIONS.indexOf(extension);
}

export type ScriptPresences = ReadonlyMap<string, ScriptPresence>;

export interface FlowFolderAt {
  files: readonly FlowFile[];
  skills: readonly string[];
  scripts: ScriptPresences;
  servers: McpDeclarations;
}

export interface FolderSources extends FlowFolderAt {
  level: FlowLevel;
  repoPath: string | null;
  namespace: string | null;
}

interface KnownSources {
  known: ReadonlySet<string>;
  scripts: ScriptPresences;
  level: FlowLevel;
  servers: McpDeclarations;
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
  if (step.kind === "choose") {
    return CHOOSE_LABEL;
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
  changedScripts: ReadonlyMap<string, LocalFileChange["change"]>;
}

export interface FlowsAtBase {
  flows: Flow[];
  locals: Map<string, LocalFlow>;
}

export type StepCheck = Omit<SkillStepCheck, "step"> & { step: Step };

@Injectable()
export class FlowResolutionDomainService {
  public constructor(
    private readonly ids: StepIdDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly routes: FlowRouteDomainService,
    private readonly copies: LocalCopyDomainService,
    private readonly skillSteps: SkillStepDomainService,
  ) {}

  public snapshotLabelOf(step: SnapshotStep): string {
    if (step.kind === "skill") {
      return step.skill;
    }
    if (step.kind === "choose") {
      return CHOOSE_LABEL;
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
    servers,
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
          this.problemOf(file.definition, { known, scripts, level, servers }),
        draft: false,
      }))
      .toSorted((a, b) => a.ref.name.localeCompare(b.ref.name, "en"));
  }

  public atBase({
    base,
    workingTree,
    changedScripts,
    ...place
  }: BaseSources): FlowsAtBase {
    const drafts = this.copies.changedNamesOf({
      base: base.files,
      workingTree: workingTree.files,
      changedScripts,
    });
    const shared = new Set(base.files.map((file) => file.name));
    const merged = this.inFolder({
      ...place,
      files: base.files,
      skills: base.skills,
      scripts: base.scripts,
      servers: base.servers,
    });
    const local = this.inFolder({
      ...place,
      files: workingTree.files.filter((file) => drafts.has(file.name)),
      skills: [...base.skills, ...workingTree.skills],
      scripts: workingTree.scripts,
      servers: workingTree.servers,
    }).map((flow) => ({ ...flow, draft: true }));
    const onlyLocal = local.filter(
      (flow) => !shared.has(this.copies.fileNameOf(flow)),
    );
    const locals = new Map(
      local.map((flow): [string, LocalFlow] => {
        const name = this.copies.fileNameOf(flow);
        return [
          flow.ref.name,
          {
            flow,
            files: this.copies.localFilesOf({
              base: base.files.filter((file) => file.name === name),
              workingTree: workingTree.files.filter(
                (file) => file.name === name,
              ),
              changedScripts,
            }),
          },
        ];
      }),
    );
    return {
      flows: [...merged, ...onlyLocal].toSorted((a, b) =>
        a.ref.name.localeCompare(b.ref.name, "en"),
      ),
      locals,
    };
  }

  public stepProblem(check: StepCheck): string | null {
    const { step, index } = check;
    if (step.kind === "unknown") {
      return `Step ${index + 1} has an unknown type, "${step.type}".`;
    }
    return step.kind === "skill"
      ? this.skillSteps.problemOf({ ...check, step })
      : null;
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
    { known, scripts, level, servers }: KnownSources,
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
          : this.stepProblem({ step, index, skills: known, level, servers });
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
        answers: answersOf(step, { steps: definition.steps, ids }),
        chooses: step.kind === "choose" ? step.variants : null,
      })),
    });
    if (wrong !== null) {
      return FlowProblemVO.ofStep(wrong.reason, wrong.step);
    }
    const unchosen = this.chooseProblem(definition.steps, ids);
    if (unchosen !== null) {
      return unchosen;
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
    const kind = KIND_NAMES[steps[runBefore]?.kind ?? "script"];
    return `${at}, but step ${String(runBefore + 1)}, ${kind} step, may run right before it and has no conversation.`;
  }

  private chooseProblem(
    steps: readonly Step[],
    ids: readonly string[],
  ): FlowProblem | null {
    for (const [index, step] of steps.entries()) {
      if (step.kind !== "choose") {
        continue;
      }
      const reason = this.chooseReason(step, { index, steps, ids });
      if (reason !== null) {
        return { ...FlowProblemVO.ofStep(reason, index), place: step.place };
      }
    }
    return null;
  }

  private chooseReason(
    step: ChooseStep,
    {
      index,
      steps,
      ids,
    }: { index: number; steps: readonly Step[]; ids: readonly string[] },
  ): string | null {
    const at = `Step ${String(index + 1)} chooses`;
    const variants = ids.indexOf(step.variants);
    const target = steps[variants];
    if (variants < 0 || variants >= index) {
      return `${at} among the variants of ${step.variants}, but no step before it has that id.`;
    }
    if (
      target === undefined ||
      (target.kind !== "skill" && target.kind !== "script") ||
      target.foreach === null
    ) {
      return `${at} among the variants of ${step.variants}, but that step has no foreach:, so it makes no variants.`;
    }
    if (step.judge === null) {
      return null;
    }
    const judge = ids.indexOf(step.judge.step);
    const judging = steps[judge];
    if (judge < 0 || judge >= index || judging === undefined) {
      return `${at} with the pick of ${step.judge.step}, but no step before it has that id.`;
    }
    const key = step.judge.key ?? JUDGE_CHOICE_OUTPUT;
    const declared =
      judging.kind === "skill" || judging.kind === "script"
        ? judging.outputs
        : null;
    if (declared?.some((output) => output.key === key) !== true) {
      return `${at} with the pick of ${step.judge.step}, but that step declares no ${key} output.`;
    }
    return null;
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
