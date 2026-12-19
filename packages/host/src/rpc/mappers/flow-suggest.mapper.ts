import { TrustSuggestScriptCommand } from "@repo/core/modules/flow/commands/trust-suggest-script/trust-suggest-script.command";
import { SuggestFlowInputCommand } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.command";
import type { SuggestFlowInputResponseDto } from "@repo/core/modules/script/commands/suggest-flow-input/suggest-flow-input.response.dto";
import type {
  FailedAnswer,
  FlowSuggested,
  SuggestedAnswer,
  SuggestInput,
  SuggestTrusted,
  TrustSuggestInput,
  UntrustedAnswer,
} from "@repo/sdk";

export function toSuggestFlowInputCommand(
  input: SuggestInput,
): SuggestFlowInputCommand {
  return new SuggestFlowInputCommand({
    repoId: input.repoId,
    flow: input.flow,
    input: input.input,
    query: input.query,
  });
}

export function toTrustSuggestScriptCommand(
  input: TrustSuggestInput,
): TrustSuggestScriptCommand {
  return new TrustSuggestScriptCommand({
    repoId: input.repoId,
    flow: input.flow,
    input: input.input,
    fingerprint: input.fingerprint,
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

function toUntrustedAnswer(answer: AnswerOf<"untrusted">): UntrustedAnswer {
  return {
    kind: "untrusted",
    script: answer.script,
    reason: answer.reason,
    fingerprint: answer.fingerprint,
    content: answer.content,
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
            ? toUntrustedAnswer(answer)
            : toFailedAnswer(answer),
  };
}

export function toSuggestTrusted(trusted: boolean): SuggestTrusted {
  return { trusted };
}
