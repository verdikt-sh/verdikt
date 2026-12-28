import { Injectable } from "@nestjs/common";
import { FLOW_TOKEN } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type { Flow } from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowInputDomainService } from "@repo/core/modules/flow/domain/services/flow-input/flow-input.domain-service";
import {
  filledLabels,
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

@Injectable()
export class FlowTaskLabelDomainService {
  public constructor(private readonly inputs: FlowInputDomainService) {}

  public refusal(flow: Flow, taskLabels: readonly Label[]): string | null {
    const fixed = (flow.definition?.labels ?? []).filter(
      ({ value }) => value.kind === "text",
    );
    const others = filledLabels(fixed, {}).labels.flatMap((label) => {
      const known = taskLabels.find(({ key }) => key === label.key);
      return known === undefined || sameLabel(known, label)
        ? []
        : [{ known, label }];
    });
    return others.length === 0
      ? null
      : `/${flow.ref.name} sets ${others.map(({ label }) => labelText(label)).join(", ")}, but this task has ${others.map(({ known }) => labelText(known)).join(", ")}: the flow needs a task of its own`;
  }

  public prefilled(flow: Flow, taskLabels: readonly Label[]): Flow {
    const { definition } = flow;
    if (definition === null || taskLabels.length === 0) {
      return flow;
    }
    const inputs = definition.inputs.map((input) => {
      const value =
        definition.labels
          .filter((label) => this.feeds(input.name, label.value))
          .map(({ key }) => taskLabels.find((label) => label.key === key))
          .find((label) => typeof label?.value === "string")?.value ?? null;
      return value !== null && this.inputs.takes(input, value)
        ? { ...input, default: value }
        : input;
    });
    return { ...flow, definition: { ...definition, inputs } };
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
    const argument = FLOW_TOKEN.exec(prompt.trim())?.groups?.argument ?? "";
    const chosen = inputs.filter(({ name }, index) =>
      filled === null
        ? index === 0 && argument.trim() !== ""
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

  private feeds(input: string, value: FlowLabelValue): boolean {
    return value.kind === "input" && value.name === input;
  }
}
