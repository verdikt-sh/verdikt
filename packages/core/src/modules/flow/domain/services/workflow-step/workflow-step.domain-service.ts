import { Injectable } from "@nestjs/common";
import { FlowProblemVO } from "@repo/core/modules/flow/domain/flow-problem/flow-problem.vo";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import {
  FLOWS_FOLDER,
  ORGANISATION_FLOWS_FOLDER,
  STEP_DONE_MARKER,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowChoices,
  FlowDefinition,
  FlowLevel,
  FlowProblem,
  FrozenScript,
  ScriptPresence,
  Step,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { VariantStep } from "@repo/core/modules/flow/domain/flow/variant.types";
import {
  type FlowWorkflowStep,
  type SnapshotWorkflowStep,
  WORKFLOW_OUTPUT,
  type WorkflowEndSeen,
  type WorkflowOutcome,
  type WorkflowResume,
  type WorkflowResumeTarget,
  type WorkflowStepCheck,
} from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { FrozenStepDomainService } from "@repo/core/modules/flow/domain/services/frozen-step/frozen-step.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { AGENT_DEFAULT_MODEL } from "@repo/core/modules/session/domain/session/agent.catalog";
import type { StepConversation } from "@repo/core/modules/session/domain/session/session.types";

const WORKFLOW_FILE = ".js";

const WORKFLOW_NAME = /^(?!\.|__)[^\s/\\]+$/u;

export interface WorkflowSnapshotInput {
  id: string;
  definition: FlowDefinition;
  choices: FlowChoices;
  scripts: ReadonlyMap<string, FrozenScript>;
  level: FlowLevel;
  variantStep: VariantStep | null;
}

export interface WorkflowInstruction {
  workflow: string;
  copy: string;
  args: string | null;
  resumeFromRunId: string | null;
}

export interface WorkflowLoad {
  index: number;
  level: FlowLevel;
  scripts: ReadonlyMap<string, ScriptPresence>;
}

export interface WorkflowSource {
  workflow: string;
  level: FlowLevel;
}

@Injectable()
export class WorkflowStepDomainService {
  public constructor(
    private readonly agents: StepAgentDomainService,
    private readonly frozen: FrozenStepDomainService,
  ) {}

  public pathOf({ workflow, level }: WorkflowSource): string {
    const folder =
      level === "project" ? FLOWS_FOLDER : ORGANISATION_FLOWS_FOLDER;
    return `${folder}/${workflow}${WORKFLOW_FILE}`;
  }

  public problemOf({ step, index }: WorkflowStepCheck): string | null {
    const at = this.stepAt(step, index);
    if (!WORKFLOW_NAME.test(step.workflow)) {
      return `${at}, but a workflow name is a file name of the flows folder: no space, no /, and it does not start with . or __.`;
    }
    const agent = this.agents.agentOf(step.agent);
    if (!this.agents.has(agent, "workflow")) {
      return `${at}, but ${this.agents.labelOf(agent)} can't run a workflow; only ${this.agents.labelsWith("workflow")} does. Use a sub-flow (flow:), whose steps each pick their agent.`;
    }
    return null;
  }

  public loadProblemOf(
    step: Step,
    { index, level, scripts }: WorkflowLoad,
  ): FlowProblem | null {
    if (step.kind !== "workflow") {
      return null;
    }
    const path = this.pathOf({ workflow: step.workflow, level });
    const reason =
      this.problemOf({ step, index }) ??
      this.presenceProblemOf(this.stepAt(step, index), {
        path,
        presence: scripts.get(path) ?? null,
      });
    return reason === null
      ? null
      : { ...FlowProblemVO.ofStep(reason, index), place: step.place };
  }

  private stepAt(step: FlowWorkflowStep, index: number): string {
    return `Step ${String(index + 1)} runs the workflow ${step.workflow}`;
  }

  private presenceProblemOf(
    at: string,
    { path, presence }: { path: string; presence: ScriptPresence | null },
  ): string | null {
    if (presence === "file") {
      return null;
    }
    if (presence === "link") {
      return `${at}, but ${path} is a symbolic link; a workflow: step runs a regular file.`;
    }
    return presence === "other"
      ? `${at}, but ${path} is not a regular file.`
      : `${at}, but ${path} is missing.`;
  }

  public snapshotOf(
    step: FlowWorkflowStep,
    {
      id,
      definition,
      choices,
      scripts,
      level,
      variantStep,
    }: WorkflowSnapshotInput,
  ): SnapshotWorkflowStep {
    const script = this.frozen.scriptAt(
      this.pathOf({ workflow: step.workflow, level }),
      scripts,
    );
    return {
      kind: "workflow",
      id,
      workflow: step.workflow,
      script,
      args: step.args,
      agent: step.agent,
      model: this.agents.isTaskAgent(step.agent)
        ? (step.model ?? definition.model ?? choices.model)
        : (step.model ?? AGENT_DEFAULT_MODEL),
      effort: step.effort ?? definition.effort ?? choices.effort,
      transition: "goes-on",
      foreach: step.foreach,
      variantStep,
      outputs: [
        {
          key: WORKFLOW_OUTPUT,
          type: "text",
          required: true,
          secret: false,
          refresh: null,
          show: true,
        },
      ],
      route: this.frozen.routeOf(step.route),
      notify: null,
    };
  }

  public instructionOf({
    workflow,
    copy,
    args,
    resumeFromRunId,
  }: WorkflowInstruction): string {
    const call =
      args === null
        ? `scriptPath ${JSON.stringify(copy)} and no args`
        : `scriptPath ${JSON.stringify(copy)} and args ${JSON.stringify(args)}`;
    const run =
      resumeFromRunId === null
        ? `Call the Workflow tool once, with ${call}.`
        : `Call the Workflow tool with ${call} and resumeFromRunId ${JSON.stringify(resumeFromRunId)}: it resumes the run this conversation started earlier, and the agents that finished keep their results. If the Workflow tool answers that there is nothing to resume, call it once more with the same scriptPath and args, without resumeFromRunId.`;
    return [
      `This session runs one step of a Verdikt flow: the Claude Code workflow ${workflow}, and nothing else. ${run} Do not read, change or rewrite the script, and do not do its work yourself.`,
      `The workflow runs in the background: wait for it. Once it has finished, whatever its result, end your reply with a last line that holds exactly ${STEP_DONE_MARKER} and nothing else. Never write that line before the workflow has finished, and never inside a code block.`,
    ].join("\n\n");
  }

  public resumeOf(
    steps: readonly StepRunEntity[],
    target: WorkflowResumeTarget,
  ): WorkflowResume | null {
    const earlier =
      target.kind === "retry"
        ? steps.find(({ seq }) => seq === target.seq)
        : steps.findLast(
            (step) =>
              step.stepId === target.stepId &&
              step.item === null &&
              step.workflowRunId !== null &&
              step.sessionId !== null,
          );
    const sessionId = earlier?.sessionId ?? null;
    const runId = earlier?.workflowRunId ?? null;
    return sessionId === null || runId === null ? null : { sessionId, runId };
  }

  public conversationOf(resume: WorkflowResume | null): StepConversation {
    return resume === null
      ? { kind: "new" }
      : { kind: "reuse", sessionId: resume.sessionId };
  }

  public outputOf({
    workflow,
    end,
    finished,
  }: WorkflowEndSeen): WorkflowOutcome {
    const none = `The workflow ${workflow} returned no result`;
    if (end.kind === "completed") {
      return this.resultOf(none, end.result);
    }
    if (!finished) {
      return { kind: "running" };
    }
    if (end.kind === "running") {
      return { kind: "failed", reason: `${none}: it still runs.` };
    }
    if (end.kind === "unreadable") {
      return { kind: "failed", reason: `${none}: ${end.reason}.` };
    }
    return {
      kind: "failed",
      reason: `${none}: it ended with status ${end.status}.`,
    };
  }

  private resultOf(none: string, result: unknown): WorkflowOutcome {
    if (result === null) {
      return { kind: "failed", reason: `${none}.` };
    }
    return {
      kind: "result",
      value: typeof result === "string" ? result : JSON.stringify(result),
    };
  }
}
