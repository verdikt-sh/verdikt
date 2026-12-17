import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { STEP_DONE_INSTRUCTION } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowChoices,
  FlowDefinition,
  FlowLaunch,
  FlowSnapshot,
  SnapshotStep,
  StepStart,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { StepIdDomainService } from "@repo/core/modules/flow/domain/services/step-id/step-id.domain-service";
import type { SessionPermissionMode } from "@repo/core/modules/session/domain/session/session.types";

const FLOW_TOKEN = /^\/(?<name>\S+)(?:\s+(?<argument>[\s\S]*))?$/u;

const ARGUMENTS_PLACEHOLDER = /[ \t]*\$ARGUMENTS[ \t]*/gu;
const BETWEEN_WORDS = /^[ \t].*[ \t]$/u;

export interface FlowExpansionInput {
  prompt: string;
  flows: readonly Flow[];
  choices: FlowChoices;
}

@Injectable()
export class FlowExpansionDomainService {
  public constructor(private readonly ids: StepIdDomainService) {}

  public expanded({
    prompt,
    flows,
    choices,
  }: FlowExpansionInput): Omit<FlowLaunch, "source"> | null {
    const groups = FLOW_TOKEN.exec(prompt.trim())?.groups ?? null;
    const name = groups?.name ?? null;
    const flow = flows.find((candidate) => candidate.ref.name === name) ?? null;
    const definition = flow?.definition ?? null;
    if (flow === null || definition === null || flow.problem !== null) {
      return null;
    }
    const argument = (groups?.argument ?? "").trim();
    const snapshot: FlowSnapshot = {
      name: flow.ref.name,
      argument,
      steps: this.stepsOf(definition, choices),
    };
    return {
      flow: snapshot,
      ref: flow.ref,
      argument,
      title: argument === "" ? `/${flow.ref.name}` : argument,
      permissionMode: this.permissionOf(definition, choices),
      first: this.stepStart(snapshot, 0),
    };
  }

  public stepStart(snapshot: FlowSnapshot, index: number): StepStart {
    const step = snapshot.steps[index];
    if (step === undefined) {
      throw new ArgumentInvalidException(
        `flow ${snapshot.name} has no step ${index}`,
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

  private textOf(step: SnapshotStep, argument: string): string {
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
    choices: FlowChoices,
  ): SnapshotStep[] {
    const skills = definition.steps.flatMap((step) =>
      step.kind === "skill" ? [step] : [],
    );
    const ids = this.ids.idsOf(skills);
    return skills.map((step, index) => ({
      kind: "skill",
      id: ids[index] ?? step.skill,
      skill: step.skill,
      args: step.args,
      transition: step.transition,
      model: step.model ?? definition.model ?? choices.model,
      effort: step.effort ?? definition.effort ?? choices.effort,
    }));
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
