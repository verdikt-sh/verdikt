import { Injectable } from "@nestjs/common";
import type { WrittenFlowLabel } from "@repo/core/modules/flow/domain/flow/flow-label.types";
import type {
  FlowProblem,
  FlowSnapshot,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import type { ReferringStep } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.types";
import { filledLabels, type Label, LABEL_REFUSALS } from "@repo/sdk/label";

export type LabelledStep = Pick<
  ReferringStep,
  "id" | "foreach" | "outputs" | "answers" | "anyOutput"
>;

export interface StartLabels {
  labels: Label[];
  refused: string | null;
  refusedInput: string | null;
}

interface OutputRead {
  step: string;
  key: string;
}

@Injectable()
export class FlowLabelDomainService {
  public constructor(private readonly references: FlowReferenceDomainService) {}

  public problem(
    labels: readonly WrittenFlowLabel[],
    steps: readonly LabelledStep[],
  ): FlowProblem | null {
    for (const { key, value, place } of labels) {
      const reason =
        value.kind === "output" ? this.outputReason(value, steps) : null;
      if (reason !== null) {
        return {
          reason: `The label ${key} ${reason}`,
          cause: null,
          place,
          step: null,
          files: null,
        };
      }
    }
    return null;
  }

  public started({
    labels: templates,
    inputs,
    steps,
  }: Pick<FlowSnapshot, "labels" | "inputs" | "steps">): StartLabels {
    const filled = filledLabels(
      templates,
      Object.fromEntries(inputs.map(({ name, value }) => [name, value])),
    );
    const [wrong] = filled.refused;
    const written = templates.find(({ key }) => key === wrong?.key)?.value;
    const secret = templates.find(
      ({ value }) =>
        value.kind === "output" && this.references.isSecretOutput(value, steps),
    );
    return {
      labels: filled.labels,
      refused:
        wrong !== undefined
          ? `The label ${wrong.key} cannot take this value. ${LABEL_REFUSALS[wrong.reason]}`
          : secret?.value.kind === "output"
            ? `The label ${secret.key} ${this.secretReason(secret.value)}`
            : null,
      refusedInput: written?.kind === "input" ? written.name : null,
    };
  }

  private outputReason(
    { step, key }: OutputRead,
    steps: readonly LabelledStep[],
  ): string | null {
    const read = steps.find(({ id }) => id === step) ?? null;
    if (read === null) {
      return `reads step "${step}", but the flow has no such step.`;
    }
    if (read.foreach !== null) {
      return `reads step "${step}", which runs several times: a key has one value.`;
    }
    if (read.answers !== null) {
      return read.answers.includes(key)
        ? null
        : `reads "${key}", but the answer of step "${step}" has no such field.`;
    }
    if (read.anyOutput) {
      return null;
    }
    const output = read.outputs?.find((one) => one.key === key) ?? null;
    if (output === null) {
      return `reads "${key}", but step "${step}" declares no such output.`;
    }
    return output.secret ? this.secretReason({ step, key }) : null;
  }

  private secretReason({ step, key }: OutputRead): string {
    return `reads "${key}" of step "${step}", but it is secret and a label is shown.`;
  }
}
