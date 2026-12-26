import { SuggestFlowInputCommand } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.command";
import type { SuggestFlowInputResponseDto } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.response.dto";
import type {
  FailedAnswer,
  FlowSuggested,
  SuggestedAnswer,
  SuggestInput,
} from "@repo/sdk";

export function toSuggestFlowInputCommand(
  input: SuggestInput,
): SuggestFlowInputCommand {
  return new SuggestFlowInputCommand({
    repoId: input.repoId,
    startRef: input.startRef,
    flow: input.flow,
    input: input.input,
    query: input.query,
  });
}

type AnswerOf<K extends SuggestFlowInputResponseDto["kind"]> = Extract<
  SuggestFlowInputResponseDto,
  { kind: K }
>;

function toSuggestedAnswer(answer: AnswerOf<"suggestions">): SuggestedAnswer {
  return {
    kind: "suggestions",
    suggestions: answer.suggestions.map((suggestion) => ({
      value: suggestion.value,
      label: suggestion.label,
      url: suggestion.url,
    })),
  };
}

function toFailedAnswer(answer: AnswerOf<"failed">): FailedAnswer {
  return { kind: "failed", reason: answer.reason };
}

export function toFlowSuggested(
  answer: SuggestFlowInputResponseDto | null,
): FlowSuggested {
  return {
    answer:
      answer === null
        ? null
        : answer.kind === "suggestions"
          ? toSuggestedAnswer(answer)
          : answer.kind === "untrusted"
            ? { kind: "untrusted" }
            : toFailedAnswer(answer),
  };
}
