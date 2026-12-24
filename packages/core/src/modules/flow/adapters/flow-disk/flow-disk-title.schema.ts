import { LAUNCH_TEXT_PLACEHOLDER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowDefinition,
  FlowProblem,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type { ProblemPlace } from "@repo/core/modules/flow/domain/flow/problem-place.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";

const references = new FlowReferenceDomainService();

const REFERENCE_START = "${{";

function unreadIn(title: string): string | null {
  const rest = references
    .referencesOf(title)
    .reduce((text, { written }) => text.replace(written, () => ""), title);
  if (rest.includes(LAUNCH_TEXT_PLACEHOLDER)) {
    return LAUNCH_TEXT_PLACEHOLDER;
  }
  const start = rest.indexOf(REFERENCE_START);
  return start === -1 ? null : rest.slice(start).trim();
}

function onlyInputs(written: string): string {
  return `The title: reads ${written}, but it takes only \${{ inputs.<name> }}: the task is titled before any step runs.`;
}

function reasonOf({
  title,
  inputs,
}: Pick<FlowDefinition, "title" | "inputs">): string | null {
  if (title === null) {
    return null;
  }
  for (const { written, ref } of references.referencesOf(title)) {
    if (ref?.kind !== "input" || ref.part !== "value") {
      return onlyInputs(written);
    }
    const input = inputs.find(({ name }) => name === ref.name);
    if (input === undefined) {
      return `The title: reads ${written}, but the flow has no input "${ref.name}".`;
    }
    if (input.secret) {
      return `The title: reads ${written}, but ${ref.name} is secret and a task's title is shown.`;
    }
  }
  const unread = unreadIn(title);
  return unread === null ? null : onlyInputs(unread);
}

export function titleProblem(
  definition: FlowDefinition,
  place: () => ProblemPlace | null,
): FlowProblem | null {
  const reason = reasonOf(definition);
  return reason === null
    ? null
    : { reason, cause: null, place: place(), step: null, files: null };
}
