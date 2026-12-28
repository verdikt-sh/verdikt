import { Injectable } from "@nestjs/common";
import { FLOW_TOKEN } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  Flow,
  FlowInput,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { OtherLabel } from "@repo/core/modules/flow/domain/flow/other-label.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import {
  filledLabels,
  type FlowLabel,
  type FlowLabelValue,
  type Label,
  labelText,
  sameLabel,
} from "@repo/sdk/label";

type LabelledDefinition = Pick<
  NonNullable<Flow["definition"]>,
  "inputs" | "labels"
>;

export interface GivenInputs {
  prompt: string;
  filled: Readonly<Record<string, string>> | null;
}

function argumentOf(prompt: string): string {
  return (FLOW_TOKEN.exec(prompt.trim())?.groups?.argument ?? "").trim();
}

@Injectable()
export class FlowTaskLabelDomainService {
  public constructor(private readonly inputs: FlowInputDomainService) {}

  public others(
    { definition }: Flow,
    {
      ranWith,
      taskLabels,
    }: {
      ranWith: Readonly<Record<string, string>> | null;
      taskLabels: readonly Label[];
    },
  ): OtherLabel[] {
    if (definition === null) {
      return [];
    }
    return definition.labels.flatMap((template) => {
      const [own] = filledLabels([template], ranWith ?? {}).labels;
      const known = taskLabels.find(({ key }) => key === own?.key);
      if (own === undefined || known === undefined || sameLabel(known, own)) {
        return [];
      }
      const input = definition.inputs.find(({ name }) =>
        this.feeds(name, template.value),
      );
      const taken =
        input === undefined
          ? null
          : this.takenBy(input, { labels: definition.labels, taskLabels });
      return [
        {
          key: own.key,
          own: own.value,
          task: known.value,
          needsOwnTask: taken === null || taken !== known.value,
        },
      ];
    });
  }

  public refusal(flow: Flow, others: readonly OtherLabel[]): string | null {
    const kept = others.filter(({ needsOwnTask }) => needsOwnTask);
    return kept.length === 0
      ? null
      : `/${flow.ref.name} sets ${kept.map(({ key, own }) => labelText({ key, value: own })).join(", ")}, but this task has ${kept.map(({ key, task }) => labelText({ key, value: task })).join(", ")}: the flow needs a task of its own`;
  }

  public prefilled(flow: Flow, taskLabels: readonly Label[]): Flow {
    const { definition } = flow;
    if (definition === null || taskLabels.length === 0) {
      return flow;
    }
    const inputs = definition.inputs.map((input) => {
      const value = this.takenBy(input, {
        labels: definition.labels,
        taskLabels,
      });
      return value === null ? input : { ...input, default: value };
    });
    return { ...flow, definition: { ...definition, inputs } };
  }

  public givenAgain(
    { ref, definition }: Flow,
    {
      given: { prompt, filled },
      taskLabels,
    }: { given: GivenInputs; taskLabels: readonly Label[] },
  ): GivenInputs {
    const { labels, inputs } = definition ?? { labels: [], inputs: [] };
    const taken = inputs.flatMap((input, index) => {
      const value = this.takenBy(input, { labels, taskLabels });
      return value === null ? [] : [{ name: input.name, index, value }];
    });
    if (filled !== null) {
      return {
        prompt,
        filled: {
          ...filled,
          ...Object.fromEntries(taken.map(({ name, value }) => [name, value])),
        },
      };
    }
    const first = taken.find(({ index }) => index === 0);
    return first === undefined || argumentOf(prompt) === ""
      ? { prompt, filled }
      : { prompt: `/${ref.name} ${first.value}`, filled };
  }

  public setIn(
    { inputs, labels }: LabelledDefinition,
    {
      started,
      given: { prompt, filled },
      taskLabels,
    }: {
      started: readonly Label[];
      given: GivenInputs;
      taskLabels: readonly Label[];
    },
  ): Label[] {
    const chosen = inputs.filter(({ name }, index) =>
      filled === null
        ? index === 0 && argumentOf(prompt) !== ""
        : (filled[name] ?? "").trim() !== "",
    );
    return started.filter(
      ({ key }) =>
        !taskLabels.some((label) => label.key === key) ||
        labels.some(
          (label) =>
            label.key === key &&
            chosen.some(({ name }) => this.feeds(name, label.value)),
        ),
    );
  }

  private takenBy(
    input: FlowInput,
    {
      labels,
      taskLabels,
    }: { labels: readonly FlowLabel[]; taskLabels: readonly Label[] },
  ): string | null {
    const value =
      labels
        .filter((label) => this.feeds(input.name, label.value))
        .map(({ key }) => taskLabels.find((label) => label.key === key))
        .find((label) => typeof label?.value === "string")?.value ?? null;
    return value !== null && this.inputs.takes(input, value) ? value : null;
  }

  private feeds(input: string, value: FlowLabelValue): boolean {
    return value.kind === "input" && value.name === input;
  }
}
