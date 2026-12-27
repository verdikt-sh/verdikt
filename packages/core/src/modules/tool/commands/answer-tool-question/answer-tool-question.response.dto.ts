import type { SecretSetResult } from "@repo/core/modules/flow-secret/flow-secret.service";

export type AnswerToolQuestionResponseDto =
  | { outcome: "done" | "denied" | "changed" | "gone" }
  | { outcome: "not-saved"; notSaved: SecretSetResult };
