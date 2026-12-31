import { Injectable } from "@nestjs/common";
import {
  type AutomationAggregate,
  fillsOf,
} from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type {
  AutomationFlow,
  AutomationInputFault,
  AutomationPause,
  EventFills,
  PauseReason,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import {
  EventFillDomainService,
  type FilledByEvent,
} from "@repo/core/modules/automation/domain/services/event-fill/event-fill.domain-service";
import type { KeptInputs } from "@repo/core/modules/flow-secret/flow-secret.service";
import type {
  NamedFlow,
  OutsideValues,
} from "@repo/core/modules/flow/flow.service";
import { PROMPT_MAX_LENGTH } from "@repo/sdk/task-title";

export interface Paused {
  kind: "paused";
  pause: AutomationPause;
}

export interface Unfit {
  kind: "unfit";
}

interface Fitting {
  kind: "fine";
  prompt: string;
  inputs: Record<string, string> | null;
  outside: OutsideValues | null;
  nowSecret: string[];
}

export type AutomationFit =
  | Paused
  | Unfit
  | { kind: "unreadable"; secrets: readonly string[] }
  | Fitting;

interface FitInput {
  flow: NamedFlow;
  kept: KeptInputs;
  inputs: Record<string, string>;
  filled: FilledByEvent | null;
}

type FoundFlow = Extract<NamedFlow, { kind: "found" }>;

type FoundInput = FitInput & { flow: FoundFlow };

export const UNFIT: Unfit = { kind: "unfit" };

export function pausedFor(
  reason: PauseReason,
  details: Partial<Omit<AutomationPause, "reason">> = {},
): Paused {
  return {
    kind: "paused",
    pause: { reason, inputs: [], problem: null, ...details },
  };
}

function isTooLong(text: string): boolean {
  return text.length > PROMPT_MAX_LENGTH;
}

export function launchPromptOf(
  { name }: Pick<AutomationFlow, "name">,
  text: string | null,
): string {
  return text === null ? `/${name}` : `/${name} ${text}`;
}

@Injectable()
export class AutomationFitService {
  public constructor(private readonly fills: EventFillDomainService) {}

  public of(automation: AutomationAggregate, read: FitInput): AutomationFit {
    const { flow, kept, inputs } = read;
    if (flow.kind === "missing") {
      return pausedFor("flow-missing");
    }
    if (flow.kind === "broken") {
      return pausedFor("flow-broken", { problem: flow.problem });
    }
    if (flow.onCheckout) {
      return pausedFor("flow-on-checkout");
    }
    const { secrets, values } = automation.inputs;
    const faults = this.faultsOf(automation, { ...read, flow });
    if (faults.length > 0) {
      return pausedFor("input-missing", { inputs: faults });
    }
    const takesText = flow.launchAsk === "text";
    if (
      takesText &&
      automation.launchText === null &&
      fillsOf(automation.starts).launchText === null
    ) {
      return pausedFor("launch-text-missing");
    }
    if (kept.state === "unreadable") {
      return { kind: "unreadable", secrets };
    }
    const given = this.givenOf(automation, { ...read, flow });
    return given === null
      ? UNFIT
      : {
          kind: "fine",
          ...given,
          inputs: takesText ? null : inputs,
          nowSecret: flow.inputs
            .filter(({ name, secret }) => secret && name in values)
            .map(({ name }) => name),
        };
  }

  private faultsOf(
    { inputs: { secrets }, starts }: AutomationAggregate,
    { flow, kept, inputs, filled }: FoundInput,
  ): AutomationInputFault[] {
    const lost = flow.inputs
      .filter(({ name }) => secrets.includes(name) && !(name in inputs))
      .map(({ name, label }): AutomationInputFault => ({
        name,
        label,
        kind: "missing",
      }));
    const fills = fillsOf(starts).inputs;
    const others = [
      ...flow.faults.filter(({ kind }) => kind !== "unknown"),
      ...this.undeclaredOf(flow, [
        ...Object.keys(inputs),
        ...Object.keys(fills),
      ]),
    ].filter(
      (fault) =>
        !lost.some(({ name }) => name === fault.name) &&
        !this.isOfTheEvent(fault, { fills, filled }),
    );
    return kept.state === "unreadable" ? others : [...lost, ...others];
  }

  private givenOf(
    { flow: named, launchText, starts }: AutomationAggregate,
    { flow, filled }: FoundInput,
  ): Pick<Fitting, "outside" | "prompt"> | null {
    const fills = fillsOf(starts).inputs;
    const text =
      flow.launchAsk === "text" ? (filled?.launchText ?? launchText) : null;
    const prompt = launchPromptOf(named, text);
    if (
      (flow.launchAsk === "text" && text === null) ||
      flow.faults.some((fault) =>
        this.isOfTheEvent(fault, { fills, filled }),
      ) ||
      flow.inputs.some(
        (input) =>
          Object.hasOwn(fills, input.name) && !this.fills.canFill(input),
      )
    ) {
      return null;
    }
    if (filled === null) {
      return { prompt, outside: null };
    }
    const brought = [prompt, ...Object.values(filled.inputs)];
    return filled.lacks.length > 0 || brought.some(isTooLong)
      ? null
      : {
          prompt,
          outside: {
            inputs: flow.launchAsk === "text" ? [] : Object.keys(filled.inputs),
            launchText: text !== null && filled.launchText !== null,
          },
        };
  }

  private isOfTheEvent(
    { name, kind }: AutomationInputFault,
    {
      fills,
      filled,
    }: { fills: EventFills["inputs"]; filled: FilledByEvent | null },
  ): boolean {
    return (
      Object.hasOwn(fills, name) &&
      (kind === "missing" ||
        (kind === "invalid" &&
          filled !== null &&
          Object.hasOwn(filled.inputs, name)))
    );
  }

  private undeclaredOf(
    { inputs }: FoundFlow,
    names: readonly string[],
  ): AutomationInputFault[] {
    return [...new Set(names)]
      .filter((name) => !inputs.some((input) => input.name === name))
      .map((name) => ({ name, label: null, kind: "unknown" }));
  }
}
