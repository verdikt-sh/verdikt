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
import type { SessionPermissionMode } from "@repo/core/modules/session/session.service";

const FLOW_TOKEN = /^\/(?<name>\S+)(?:\s+(?<argument>[\s\S]*))?$/u;

export interface FlowExpansionInput {
  prompt: string;
  flows: readonly Flow[];
  choices: FlowChoices;
}

@Injectable()
export class FlowExpansionDomainService {
  public expanded({
    prompt,
    flows,
    choices,
  }: FlowExpansionInput): FlowLaunch | null {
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
    return {
      index,
      prompt:
        snapshot.argument === ""
          ? `/${step.skill}`
          : `/${step.skill} ${snapshot.argument}`,
      model: step.model,
      effort: step.effort,
      instruction: step.transition === "goes-on" ? STEP_DONE_INSTRUCTION : null,
    };
  }

  private stepsOf(
    definition: FlowDefinition,
    choices: FlowChoices,
  ): SnapshotStep[] {
    return definition.steps.flatMap((step) =>
      step.kind === "skill"
        ? [
            {
              skill: step.skill,
              transition: step.transition,
              model: step.model ?? definition.model ?? choices.model,
              effort: step.effort ?? definition.effort ?? choices.effort,
            },
          ]
        : [],
    );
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
