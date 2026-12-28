import type { WrittenFlowLabel } from "@repo/core/modules/flow/domain/flow/flow-label.types";
import { LAUNCH_TEXT_PLACEHOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowInput,
  FlowProblem,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import {
  type FlowLabelValue,
  LABEL_REFUSALS,
  readLabelParts,
} from "@repo/sdk/label";
import { z } from "zod";

const references = new FlowReferenceDomainService();

const REFERENCE_START = "${{";

const labelValueSchema = z
  .union(
    [z.string(), z.number(), z.boolean(), z.null()],
    "a label is a text, ${{ inputs.<name> }} or ${{ steps.<id>.outputs.<key> }}",
  )
  .transform((value) => (value === null ? null : String(value).trim()));

export const writtenLabelsSchema = z
  .record(z.string(), labelValueSchema)
  .nullable()
  .default(null)
  .transform((labels) => labels ?? {});

export type WrittenLabels = z.infer<typeof writtenLabelsSchema>;

type ReadValue =
  | { kind: "value"; value: FlowLabelValue }
  | { kind: "refused"; reason: string };

export type ReadLabels =
  | { kind: "labels"; labels: WrittenFlowLabel[] }
  | { kind: "refused"; problem: FlowProblem };

export interface LabelPlacing {
  inputs: readonly FlowInput[];
  placeOf: (key: string) => ProblemPlace | null;
}

function refused(reason: string): ReadValue {
  return { kind: "refused", reason };
}

function onlyOneReference(key: string, text: string): string {
  return `The label ${key} reads ${text}, but a label takes a text, one \${{ inputs.<name> }} or one \${{ steps.<id>.outputs.<key> }}.`;
}

function valueOf(
  key: string,
  { text, inputs }: { text: string | null; inputs: readonly FlowInput[] },
): ReadValue {
  const [reference] = references.referencesOf(text ?? "");
  if (reference === undefined) {
    if (
      text?.includes(REFERENCE_START) === true ||
      text?.includes(LAUNCH_TEXT_PLACEHOLDER) === true
    ) {
      return refused(onlyOneReference(key, text));
    }
    const read = readLabelParts({ key, value: text });
    return read.kind === "refused"
      ? refused(`The label ${key} is not valid. ${LABEL_REFUSALS[read.reason]}`)
      : { kind: "value", value: { kind: "text", text: read.label.value } };
  }
  const { written, ref } = reference;
  if (written === text && ref?.kind === "output") {
    return {
      kind: "value",
      value: { kind: "output", step: ref.step, key: ref.key },
    };
  }
  if (written !== text || ref?.kind !== "input" || ref.part !== "value") {
    return refused(onlyOneReference(key, text ?? ""));
  }
  const input = inputs.find(({ name }) => name === ref.name) ?? null;
  if (input === null) {
    return refused(
      `The label ${key} reads ${written}, but the flow has no input "${ref.name}".`,
    );
  }
  return input.secret
    ? refused(
        `The label ${key} reads ${written}, but ${ref.name} is secret and a label is shown.`,
      )
    : { kind: "value", value: { kind: "input", name: ref.name } };
}

export function readLabels(
  written: WrittenLabels,
  { inputs, placeOf }: LabelPlacing,
): ReadLabels {
  const problemAt = (key: string, reason: string): ReadLabels => ({
    kind: "refused",
    problem: {
      reason,
      cause: null,
      place: placeOf(key),
      step: null,
      files: null,
    },
  });
  const labels: WrittenFlowLabel[] = [];
  for (const [key, text] of Object.entries(written)) {
    const name = readLabelParts({ key, value: null });
    if (name.kind === "refused") {
      return problemAt(
        key,
        `The label ${key} is not valid. ${LABEL_REFUSALS[name.reason]}`,
      );
    }
    if (labels.some((known) => known.key === name.label.key)) {
      return problemAt(
        key,
        `The label ${name.label.key} is written twice: a key has one value.`,
      );
    }
    const read = valueOf(key, { text, inputs });
    if (read.kind === "refused") {
      return problemAt(key, read.reason);
    }
    labels.push({
      key: name.label.key,
      value: read.value,
      place: placeOf(key),
    });
  }
  return { kind: "labels", labels };
}
