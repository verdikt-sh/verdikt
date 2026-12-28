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
  NewFlowLevel,
  FlowProblem,
  ScriptPresence,
  ScriptStep,
  SnapshotStep,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LocalFileChange,
  LocalFlow,
} from "@repo/core/modules/flow/domain/flow/local-flow.types";
import {
  answersOf,
  argsOf,
  declaredOf,
  foreachOf,
  FlowJoinDomainService,
} from "@repo/core/modules/flow/domain/services/flow-join/flow-join.domain-service";
import { FlowLabelDomainService } from "@repo/core/modules/flow/domain/services/flow-label/flow-label.domain-service";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowRouteDomainService } from "@repo/core/modules/flow/domain/services/flow-route/flow-route.domain-service";
import { ForkNestingDomainService } from "@repo/core/modules/flow/domain/services/fork-nesting/fork-nesting.domain-service";
import { LocalCopyDomainService } from "@repo/core/modules/flow/domain/services/local-copy/local-copy.domain-service";
import {
  type SkillStepCheck,
  SkillStepDomainService,
} from "@repo/core/modules/flow/domain/services/skill-step/skill-step.domain-service";
import {
  ASK_STEP_ID,
  CHOOSE_STEP_ID,
  MERGE_STEP_ID,
  StepIdDomainService,
  workflowNameOf,
} from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import type { McpDeclarations } from "@repo/core/modules/mcp-server/domain/mcp-server/mcp-server.types";
import type { OfferedTool } from "@repo/core/modules/tool/domain/tool/tool.types";

const SPACES = /\s+/gu;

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
  tools: readonly OfferedTool[];
}

export interface FolderSources extends FlowFolderAt {
  level: NewFlowLevel;
  repoPath: string | null;
}

interface KnownSources {
  known: ReadonlySet<string>;
  scripts: ScriptPresences;
  level: FlowLevel;
  servers: McpDeclarations;
  tools: readonly OfferedTool[];
}

export interface BaseSources {
  level: NewFlowLevel;
  repoPath: string | null;
  base: FlowFolderAt;
  workingTree: FlowFolderAt;
  changedScripts: ReadonlyMap<string, LocalFileChange>;
  changedSkills: ReadonlyMap<string, readonly LocalFileChange[]>;
}

export interface FlowsAtBase {
  flows: Flow[];
  locals: Map<string, LocalFlow>;
}

export type StepCheck = Omit<SkillStepCheck, "step"> & {
  step: Step;
  tools: readonly OfferedTool[];
};

@Injectable()
export class FlowResolutionDomainService {
  public constructor(
    private readonly ids: StepIdDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly routes: FlowRouteDomainService,
    private readonly copies: LocalCopyDomainService,
    private readonly skillSteps: SkillStepDomainService,
    private readonly joins: FlowJoinDomainService,
    private readonly forks: ForkNestingDomainService,
    private readonly workflowSteps: WorkflowStepDomainService,
    private readonly toolSteps: ToolStepDomainService,
    private readonly labels: FlowLabelDomainService,
  ) {}

  public doesOf(step: SnapshotStep): string {
    if (
      step.kind === "script" ||
      step.kind === "tool" ||
      step.kind === "ask" ||
      step.kind === "choose"
    ) {
      return step.id;
    }
    return step.kind === "workflow"
      ? workflowNameOf(step)
      : this.snapshotLabelOf(step);
  }

  public scriptPathsOf(files: readonly FlowFile[], level: FlowLevel): string[] {
    return [
      ...new Set(
        files.flatMap(({ definition }) =>
          (definition?.steps ?? []).flatMap((step) => {
            if (step.kind === "workflow") {
              return [
                this.workflowSteps.pathOf({ workflow: step.workflow, level }),
              ];
            }
            return step.kind === "script" ? [step.path] : [];
          }),
        ),
      ),
    ];
  }

  public snapshotLabelOf(step: SnapshotStep): string {
    if (step.kind === "skill") {
      return step.skill;
    }
    if (step.kind === "choose") {
      return CHOOSE_STEP_ID;
    }
    if (step.kind === "merge") {
      return MERGE_STEP_ID;
    }
    if (step.kind === "flow") {
      return `/${step.flow.ref.name}`;
    }
    if (step.kind === "workflow") {
      return step.workflow;
    }
    if (step.kind === "tool") {
      return step.tool.name;
    }
    return step.kind === "script" ? `./${step.script.path}` : ASK_STEP_ID;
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
    servers,
    tools,
  }: FolderSources): Flow[] {
    const known = new Set(skills);
    return this.oneFileEach(files)
      .map((file) => ({
        ref: { level, repoPath, name: file.name },
        file: file.file,
        definition: file.definition,
        problem:
          file.problem ??
          this.nameProblem(file) ??
          this.problemOf(file.definition, {
            known,
            scripts,
            level,
            servers,
            tools,
          }),
        draft: false,
      }))
      .toSorted((a, b) => a.ref.name.localeCompare(b.ref.name, "en"));
  }

  public atBase({
    base,
    workingTree,
    changedScripts,
    changedSkills,
    ...place
  }: BaseSources): FlowsAtBase {
    const tools = [...base.tools, ...workingTree.tools];
    const drafts = this.copies.changedNamesOf({
      base: base.files,
      workingTree: workingTree.files,
      changedScripts,
      changedSkills,
      tools,
      level: place.level,
    });
    const shared = new Set(base.files.map((file) => file.name));
    const merged = this.inFolder({
      ...place,
      files: base.files,
      skills: base.skills,
      scripts: base.scripts,
      servers: base.servers,
      tools: base.tools,
    });
    const offered = [...base.skills, ...workingTree.skills];
    const here = new Set(workingTree.skills);
    const local = [true, false]
      .flatMap((copy) =>
        this.inFolder({
          ...place,
          files: workingTree.files.filter(
            (file) => drafts.has(file.name) && shared.has(file.name) === copy,
          ),
          skills: copy
            ? offered.filter(
                (skill) => here.has(skill) || !changedSkills.has(skill),
              )
            : offered,
          scripts: workingTree.scripts,
          servers: workingTree.servers,
          tools: workingTree.tools,
        }),
      )
      .map((flow) => ({ ...flow, draft: true }));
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
              changedSkills,
              tools,
              level: place.level,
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
    if (step.kind === "workflow") {
      return this.workflowSteps.problemOf({ index, step });
    }
    if (step.kind === "tool") {
      return this.toolSteps.problemOf({ ...check, step });
    }
    return step.kind === "skill"
      ? (this.skillSteps.problemOf({ ...check, step }) ??
          this.toolSteps.namesProblem({ ...check, step }))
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
    sources: KnownSources,
  ): FlowProblem | null {
    const problem = this.firstProblemOf(definition, sources);
    if (problem === null) {
      return null;
    }
    const step = definition?.steps[problem.step ?? -1] ?? null;
    return { ...problem, place: problem.place ?? step?.place ?? null };
  }

  private firstProblemOf(
    read: FlowDefinition | null,
    { known, scripts, level, servers, tools }: KnownSources,
  ): FlowProblem | null {
    if (read === null) {
      return FlowProblemVO.ofReason(NOT_READ);
    }
    const definition = {
      ...read,
      steps: this.toolSteps.completed(read.steps, tools),
    };
    if (definition.steps.length === 0) {
      return {
        ...FlowProblemVO.ofReason(NO_STEP),
        place: definition.places.steps,
      };
    }
    for (const [index, step] of definition.steps.entries()) {
      const problem =
        step.kind === "script"
          ? this.scriptProblem(step, { index, scripts })
          : (this.workflowSteps.loadProblemOf(step, {
              index,
              level,
              scripts,
            }) ??
            this.stepProblem({
              step,
              index,
              inputs: definition.inputs,
              skills: known,
              servers,
              tools,
            }));
      if (problem !== null) {
        return typeof problem === "string"
          ? FlowProblemVO.ofStep(problem, index)
          : problem;
      }
    }
    const sources = definition.steps.map((step) => this.ids.sourceOf(step));
    const clash = this.ids.clash(sources);
    if (clash !== null) {
      return {
        ...FlowProblemVO.ofStep(this.ids.clashReason(clash), clash.step),
        place: definition.places.ids[clash.step] ?? null,
      };
    }
    const ids = this.ids.idsOf(sources);
    const referring = definition.steps.map((step, index) => ({
      id: ids[index] ?? "",
      args: argsOf(step),
      foreach: foreachOf(step),
      outputs: declaredOf(step),
      answers: answersOf(step, { steps: definition.steps, ids }),
      chooses: step.kind === "choose" ? step.variants : null,
      anyOutput:
        step.kind === "flow" || (step.kind === "tool" && step.outputs === null),
    }));
    const wrong = this.references.problem({
      inputs: definition.inputs,
      steps: referring,
    });
    if (wrong !== null) {
      return {
        ...FlowProblemVO.ofStep(wrong.reason, wrong.step),
        place:
          definition.places.references.find(
            ({ step, written }) =>
              step === wrong.step && written === wrong.written,
          )?.place ?? null,
      };
    }
    const unchosen =
      this.labels.problem(definition.labels, referring) ??
      this.joins.problemOf(definition.steps, ids) ??
      this.forkProblem(definition.steps, ids);
    if (unchosen !== null) {
      return unchosen;
    }
    const routed = definition.steps.map((step, index) => ({
      id: ids[index] ?? "",
      place: step.place,
      route: step.kind === "unknown" ? null : step.route,
      outputs: (declaredOf(step) ?? []).map(({ key }) => key),
    }));
    const unrouted = this.routes.problem(routed);
    if (unrouted !== null) {
      return {
        ...FlowProblemVO.ofStep(unrouted.reason, unrouted.step),
        place: unrouted.place,
      };
    }
    return this.skillSteps.sessionProblem({
      steps: definition.steps,
      before: this.routes.before(routed),
    });
  }

  private forkProblem(
    steps: readonly Step[],
    ids: readonly string[],
  ): FlowProblem | null {
    const problems = this.forks.problemsOf(
      steps.flatMap((step, index) =>
        (step.kind === "skill" || step.kind === "script") &&
        step.foreach !== null
          ? [
              {
                stepId: ids[index] ?? "",
                step: index,
                workspace: step.workspace,
                lanes: step.foreach.includes("${{")
                  ? null
                  : this.references.itemsOf(step.foreach).length,
                forks: [],
              },
            ]
          : [],
      ),
    );
    return problems[0] ?? null;
  }

  private scriptProblem(
    step: ScriptStep,
    { index, scripts }: { index: number; scripts: ScriptPresences },
  ): FlowProblem | null {
    const reason = FlowProblemVO.scriptReason(step.path, {
      index,
      presence: scripts.get(step.path) ?? null,
    });
    return reason === null
      ? null
      : { ...FlowProblemVO.ofStep(reason, index), place: step.place };
  }
}
