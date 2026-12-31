import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { titleOf } from "@repo/core/libs/text/title";
import type { ExpandedLaunch } from "@repo/core/modules/flow/domain/flow/expanded-launch.types";
import {
  FLOW_TOKEN,
  OUTPUTS_INTRO,
  STEP_DONE_INSTRUCTION,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowChoices,
  FlowDefinition,
  FlowSnapshot,
  ItemValue,
  SnapshotSkillStep,
  StepStart,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { OutsideValues } from "@repo/core/modules/flow/domain/flow/outside-values.types";
import type { VariantValues } from "@repo/core/modules/flow/domain/flow/variant.types";
import type { WorkflowStartAt } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import {
  FlowReferenceDomainService,
  MASK,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import type {
  OutputData,
  OutputValues,
} from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.types";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { PromptDataDomainService } from "@repo/core/modules/flow/domain/services/prompt-data/prompt-data.domain-service";
import {
  SnapshotStepsDomainService,
  type SnapshotStepsInput,
} from "@repo/core/modules/flow/domain/services/snapshot-steps/snapshot-steps.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { workflowNameOf } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import { ToolStepDomainService } from "@repo/core/modules/flow/domain/services/tool-step/tool-step.domain-service";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { StepTextVO } from "@repo/core/modules/flow/domain/step-text/step-text.vo";
import type {
  SessionPermissionMode,
  StepConversation,
} from "@repo/core/modules/session/domain/session/session.types";

export interface FlowChoiceInput {
  prompt: string;
  flows: readonly Flow[];
}

export interface StepAt {
  index: number;
  round: number;
  outputs: OutputValues;
  masked: boolean;
  item: ItemValue | null;
  args: string | null;
  variants: VariantValues;
}

interface StepCommand {
  line: string;
  title: string | null;
  inputs: readonly { name: string; value: string }[];
  data: readonly OutputData[];
  secret: (one: OutputData) => boolean;
}

export interface StepAddition {
  instruction: string;
  prompt: string;
}

export interface FlowExpansionInput
  extends FlowChoiceInput, SnapshotStepsInput {
  filled: Readonly<Record<string, string>> | null;
  skills: readonly string[];
  outside?: OutsideValues | null | undefined;
}

const MARKERS_NOTE =
  "The args above hold names in square brackets: in place of each one, pass the exact value given for that key below, and do nothing else with it.";

@Injectable()
export class FlowExpansionDomainService {
  public constructor(
    private readonly inputs: FlowInputDomainService,
    private readonly references: FlowReferenceDomainService,
    private readonly snapshotSteps: SnapshotStepsDomainService,
    private readonly overrides: ItemOverrideDomainService,
    private readonly agents: StepAgentDomainService,
    private readonly workflowSteps: WorkflowStepDomainService,
    private readonly toolSteps: ToolStepDomainService,
    private readonly promptData: PromptDataDomainService,
  ) {}

  public chosen({ prompt, flows }: FlowChoiceInput): Flow | null {
    const name = FLOW_TOKEN.exec(prompt.trim())?.groups?.name ?? null;
    const flow = flows.find((candidate) => candidate.ref.name === name) ?? null;
    return flow?.definition === null || flow?.problem !== null ? null : flow;
  }

  public expanded({
    prompt,
    flows,
    choices,
    scripts,
    servers,
    tools,
    subFlows,
    filled,
    skills,
    outside = null,
  }: FlowExpansionInput): ExpandedLaunch | null {
    const flow = this.chosen({ prompt, flows });
    const definition = flow?.definition ?? null;
    if (flow === null || definition === null) {
      return null;
    }
    const groups = FLOW_TOKEN.exec(prompt.trim())?.groups ?? null;
    const argument = (groups?.argument ?? "").trim();
    const named = { flow: flow.ref.name, argument };
    const binding = this.inputs.bound(definition.inputs, {
      ...named,
      argumentSecret: false,
      filled,
    });
    const values = binding.kind === "bound" ? binding.values : [];
    const given = { argument, filled, outside };
    const permissionMode = this.permissionOf(definition, choices);
    const snapshot: FlowSnapshot = {
      name: flow.ref.name,
      argument,
      argumentSecret: binding.kind === "bound" && binding.argumentSecret,
      inputs: values,
      labels: definition.labels.map(({ key, value }) => ({ key, value })),
      steps: this.snapshotSteps.stepsOf(definition, {
        choices,
        scripts,
        servers,
        tools,
        subFlows,
        level: flow.ref.level,
      }),
      launch: {
        agent: null,
        model: choices.model,
        effort: choices.effort,
        serverCode: [],
        permissionMode,
        permissionCap: null,
        fastMode: choices.fastMode,
      },
      skills: [...skills],
      brought: [],
      skillVersions: [],
      toolTrust: null,
      outside: this.inputs.outsideIn(definition.inputs, given),
    };
    return {
      flow: snapshot,
      ref: flow.ref,
      argument,
      title: this.inputs.titleOf(
        named,
        definition.inputs.length === 0 ? null : values,
      ),
      taskTitle: this.taskTitleOf(definition.title, values),
      permissionMode,
      onCheckout: definition.onCheckout,
      requires: definition.requires,
      refused:
        binding.kind === "refused"
          ? binding.reason
          : this.inputs.outsideRefusal(definition.inputs, {
              flow: flow.ref.name,
              ...given,
            }),
    };
  }

  private taskTitleOf(
    title: string | null,
    inputs: FlowSnapshot["inputs"],
  ): string | null {
    const text = this.references
      .inlined(title ?? "", {
        values: { inputs, outputs: {}, round: 0, item: null, variants: {} },
        secret: () => true,
      })
      .replace(/\s+/gu, " ")
      .trim();
    return text === "" ? null : text;
  }

  public firstStart(snapshot: FlowSnapshot): StepStart {
    return this.startOf(snapshot, {
      index: 0,
      seq: 0,
      round: 0,
      outputs: {},
      masked: false,
      item: null,
      args: null,
      variants: {},
      sessionBefore: null,
    });
  }

  public startOf(
    snapshot: FlowSnapshot,
    {
      seq,
      sessionBefore,
      ...at
    }: StepAt & { seq: number; sessionBefore: string | null },
  ): StepStart {
    const step = this.skillStep(snapshot, at);
    return {
      seq,
      title: this.commandOf(snapshot, at).title,
      prompt: this.promptOf(snapshot, at),
      agent: this.agents.agentOf(step.agent),
      model: step.model,
      effort: step.effort,
      instruction: this.instructionOf(step),
      conversation: this.conversationOf(step, sessionBefore),
      environment: {},
    };
  }

  public workflowStartOf(
    snapshot: FlowSnapshot,
    { seq, copy, resume, ...at }: StepAt & WorkflowStartAt,
  ): StepStart {
    const step = snapshot.steps[at.index];
    if (step?.kind !== "workflow") {
      throw new ArgumentInvalidException(
        `flow ${snapshot.name} has no workflow step ${at.index}`,
      );
    }
    const item = at.item === null ? null : { step: step.id, value: at.item };
    const text = at.args ?? step.args;
    const apart = this.promptData.apart(
      {
        text: text ?? "",
        foreach: step.foreach,
        item,
        variants: at.variants,
        masked: true,
      },
      snapshot,
    );
    const args =
      text === null
        ? null
        : new StepTextVO({
            args: apart.text,
            argument: snapshot.argument,
          }).resolved((written) =>
            this.references.inlined(written, {
              values: {
                inputs: snapshot.inputs,
                outputs: at.outputs,
                round: at.round,
                item,
                variants: at.variants,
              },
              secret: (one) =>
                this.references.isSecretOutput(one, snapshot.steps),
            }),
          );
    return {
      seq,
      title: workflowNameOf(step),
      prompt: this.promptData.after({
        line: this.workflowSteps.instructionOf({
          workflow: step.workflow,
          copy,
          args,
          resumeFromRunId: resume?.runId ?? null,
        }),
        data: apart.data,
        note: MARKERS_NOTE,
      }),
      agent: this.agents.agentOf(step.agent),
      model: step.model,
      effort: step.effort,
      instruction: null,
      conversation: this.workflowSteps.conversationOf(resume),
      environment: {},
    };
  }

  public promptOf(snapshot: FlowSnapshot, at: StepAt): string {
    return this.promptData.after(this.commandOf(snapshot, at));
  }

  public addition(): StepAddition {
    return {
      instruction: this.joinedInstruction([
        `{only when the step names tools}\n${this.toolSteps.toolsLine("{tools}")}`,
        `{only when the step goes on by itself}\n${STEP_DONE_INSTRUCTION}`,
        `{only when the step returns values}\n${this.outputsLine("{outputs}")}`,
      ]),
      prompt: this.promptData.after({
        line: "/{skill} {arguments}",
        data: [{ step: "{step}", key: "{key}", value: "{value}" }],
        note: "{only when earlier steps returned values}",
      }),
    };
  }

  public questionOf(
    snapshot: FlowSnapshot,
    {
      index,
      round,
      outputs,
      variants,
    }: Omit<StepAt, "masked" | "item" | "args">,
  ): string {
    const step = snapshot.steps[index] ?? null;
    if (step?.kind !== "ask") {
      throw new ArgumentInvalidException(
        `flow ${snapshot.name} has no ask step ${index}`,
      );
    }
    return this.references.inlined(step.question, {
      values: { inputs: snapshot.inputs, outputs, round, item: null, variants },
      secret: (one) => this.references.isSecretOutput(one, snapshot.steps),
    });
  }

  public payloadOf(snapshot: FlowSnapshot, at: StepAt): string {
    const step = snapshot.steps[at.index];
    if (step?.kind === "tool") {
      return this.toolSteps.payloadOf(step, { snapshot, at });
    }
    const { line, inputs, data, secret } = this.confirmedOf(snapshot, at);
    const values = [
      ...inputs.map(({ name, value }) => `${name}: ${value}`),
      ...data.map(
        (one) =>
          `${one.step === null ? "" : `${one.step}.`}${one.key}: ${secret(one) ? MASK : one.value}`,
      ),
    ];
    return values.length === 0 ? line : [line, "", ...values].join("\n");
  }

  private confirmedOf(snapshot: FlowSnapshot, at: StepAt): StepCommand {
    const step = snapshot.steps[at.index] ?? null;
    if (step?.kind === "skill") {
      return this.commandOf(snapshot, { ...at, masked: true });
    }
    if (step?.kind !== "script") {
      throw new ArgumentInvalidException(
        `flow ${snapshot.name} has no step ${at.index} to confirm`,
      );
    }
    return {
      line: `./${step.script.path}`,
      title: null,
      inputs: this.references.shownInputs(snapshot),
      data: Object.entries(at.outputs).flatMap(([id, { outputs }]) =>
        Object.entries(outputs).map(([key, value]) => ({
          step: id,
          key,
          value,
        })),
      ),
      secret: ({ step: from, key }) =>
        from !== null &&
        this.references.isSecretOutput({ step: from, key }, snapshot.steps),
    };
  }

  private commandOf(
    snapshot: FlowSnapshot,
    { index, round, outputs, masked, item, args, variants }: StepAt,
  ): StepCommand {
    const step = this.skillStep(snapshot, { index, item });
    const played = item === null ? null : { step: step.id, value: item };
    const { data, ...apart } = this.promptData.apart(
      {
        text: args ?? step.args,
        foreach: step.foreach,
        item: played,
        variants,
        masked,
      },
      snapshot,
    );
    const argument = masked
      ? this.references.shownArgument(snapshot)
      : snapshot.argument;
    const values = {
      inputs: snapshot.inputs,
      outputs,
      round,
      masked,
      item: played,
      variants,
    };
    const text = new StepTextVO({ args: apart.text, argument }).resolved(
      (written) => {
        const read = this.references.substituted(written, values);
        data.push(
          ...read.data.filter(
            (one) =>
              !data.some(
                (known) => known.step === one.step && known.key === one.key,
              ),
          ),
        );
        return read.text;
      },
    );
    const shown = new StepTextVO({ args: apart.shown, argument }).resolved(
      (written) =>
        this.references.substituted(
          this.references.withoutData(written),
          values,
        ).text,
    );
    const secretOf = this.references.secretOf(step.id, snapshot);
    return {
      line: text === "" ? `/${step.skill}` : `/${step.skill} ${text}`,
      title: data.length === 0 ? null : titleOf(`/${step.skill} ${shown}`),
      inputs: [],
      data,
      secret: ({ step: from, key }) =>
        masked && from !== null && secretOf({ step: from, key }),
    };
  }

  private skillStep(
    snapshot: FlowSnapshot,
    { index, item }: Pick<StepAt, "index" | "item">,
  ): SnapshotSkillStep {
    const step = snapshot.steps[index] ?? null;
    if (step?.kind !== "skill") {
      throw new ArgumentInvalidException(
        `flow ${snapshot.name} has no skill step ${index}`,
      );
    }
    return this.overrides.applied(step, item);
  }

  private conversationOf(
    step: SnapshotSkillStep,
    sessionBefore: string | null,
  ): StepConversation {
    if (step.session === "new") {
      return { kind: "new" };
    }
    if (sessionBefore === null) {
      throw new ArgumentInvalidException(
        `step ${step.id} has session: ${step.session} but no session before it to go on from`,
      );
    }
    return { kind: step.session, sessionId: sessionBefore };
  }

  private instructionOf(step: SnapshotSkillStep): string | null {
    const outputs = (step.outputs ?? []).map(
      ({ key, type, required }) =>
        `${key} (${type}${required ? ", required" : ""})`,
    );
    const lines = [
      this.toolSteps.namedLine(step.tools),
      step.transition === "goes-on" ? STEP_DONE_INSTRUCTION : null,
      outputs.length === 0 ? null : this.outputsLine(outputs.join(" and ")),
    ];
    const instruction = this.joinedInstruction(lines);
    return instruction === "" ? null : instruction;
  }

  private joinedInstruction(lines: (string | null)[]): string {
    return lines.filter((line) => line !== null).join("\n\n");
  }

  private outputsLine(outputs: string): string {
    return `${OUTPUTS_INTRO} It returns ${outputs}. The step does not end while a required one is missing.`;
  }

  private permissionOf(
    definition: FlowDefinition,
    choices: FlowChoices,
  ): SessionPermissionMode {
    const { permissions } = definition;
    return permissions === "default"
      ? "own"
      : (permissions ?? choices.permissionMode);
  }
}
