import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { STEP_DONE_INSTRUCTION } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowChoices,
  FlowDefinition,
  FlowLaunch,
  FlowSnapshot,
  FrozenScript,
  SnapshotSkillStep,
  SnapshotStep,
  StepStart,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import type { SessionPermissionMode } from "@repo/core/modules/session/domain/session/session.types";

const FLOW_TOKEN = /^\/(?<name>\S+)(?:\s+(?<argument>[\s\S]*))?$/u;

const ARGUMENTS_PLACEHOLDER = /[ \t]*\$ARGUMENTS[ \t]*/gu;
const BETWEEN_WORDS = /^[ \t].*[ \t]$/u;

export interface FlowChoiceInput {
  prompt: string;
  flows: readonly Flow[];
}

export interface FlowExpansionInput extends FlowChoiceInput {
  choices: FlowChoices;
  scripts: ReadonlyMap<string, FrozenScript>;
}

@Injectable()
export class FlowExpansionDomainService {
  public constructor(private readonly ids: StepIdDomainService) {}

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
  }: FlowExpansionInput): Omit<FlowLaunch, "source"> | null {
    const flow = this.chosen({ prompt, flows });
    const definition = flow?.definition ?? null;
    if (flow === null || definition === null) {
      return null;
    }
    const groups = FLOW_TOKEN.exec(prompt.trim())?.groups ?? null;
    const argument = (groups?.argument ?? "").trim();
    const permissionMode = this.permissionOf(definition, choices);
    const snapshot: FlowSnapshot = {
      name: flow.ref.name,
      argument,
      steps: this.stepsOf(definition, { choices, scripts }),
      launch: {
        permissionMode,
        fastMode: choices.fastMode,
      },
    };
    return {
      flow: snapshot,
      ref: flow.ref,
      argument,
      title: argument === "" ? `/${flow.ref.name}` : argument,
      permissionMode,
      requires: definition.requires,
      first:
        snapshot.steps[0]?.kind === "skill"
          ? this.stepStart(snapshot, 0)
          : null,
    };
  }

  public stepStart(snapshot: FlowSnapshot, index: number): StepStart {
    const step = snapshot.steps[index];
    if (step?.kind !== "skill") {
      throw new ArgumentInvalidException(
        `flow ${snapshot.name} has no skill step ${index}`,
      );
    }
    const text = this.textOf(step, snapshot.argument);
    return {
      index,
      prompt: text === "" ? `/${step.skill}` : `/${step.skill} ${text}`,
      model: step.model,
      effort: step.effort,
      instruction: step.transition === "goes-on" ? STEP_DONE_INSTRUCTION : null,
    };
  }

  private textOf(step: SnapshotSkillStep, argument: string): string {
    if (step.args === null) {
      return argument;
    }
    return step.args
      .replace(ARGUMENTS_PLACEHOLDER, (placeholder: string) => {
        if (argument !== "") {
          return placeholder.replace("$ARGUMENTS", () => argument);
        }
        return BETWEEN_WORDS.test(placeholder) ? " " : "";
      })
      .trim();
  }

  private stepsOf(
    definition: FlowDefinition,
    { choices, scripts }: Pick<FlowExpansionInput, "choices" | "scripts">,
  ): SnapshotStep[] {
    const steps = definition.steps.flatMap((step) =>
      step.kind === "unknown" ? [] : [step],
    );
    const ids = this.ids.idsOf(steps.map((step) => this.ids.sourceOf(step)));
    return steps.map((step, index): SnapshotStep => {
      const id = ids[index] ?? step.id ?? "";
      if (step.kind === "skill") {
        return {
          kind: "skill",
          id,
          skill: step.skill,
          args: step.args,
          transition: step.transition,
          model: step.model ?? definition.model ?? choices.model,
          effort: step.effort ?? definition.effort ?? choices.effort,
        };
      }
      const script = scripts.get(step.path);
      if (script === undefined) {
        throw new ArgumentInvalidException(
          `the script ./${step.path} of a flow was not read at its launch`,
        );
      }
      return {
        kind: "script",
        id,
        script,
        timeoutMs: step.timeoutMs,
        transition: "goes-on",
      };
    });
  }

  private permissionOf(
    definition: FlowDefinition,
    choices: FlowChoices,
  ): SessionPermissionMode {
    if (definition.permissions === null) {
      return choices.permissionMode;
    }
    return definition.permissions === "default"
      ? "own"
      : definition.permissions;
  }
}
