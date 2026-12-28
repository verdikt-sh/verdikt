import type { CommandActor } from "@repo/core/modules/session/domain/session/command-actor.types";

export type CommandQuestionReview = "scripts" | "step" | "report";

export interface CommandQuestionCall {
  readonly procedure: string;
  readonly input: unknown;
}

export interface CommandQuestionHidden {
  readonly label: string;
  readonly atLeast: number;
}

export interface CommandQuestionWords {
  readonly owner: CommandActor;
  readonly asker: string;
  readonly action: string;
  readonly subjects: readonly string[];
  readonly details: readonly string[];
  readonly cannotUndo: boolean;
  readonly lasting: string | null;
  readonly review: CommandQuestionReview | null;
  readonly calls: readonly CommandQuestionCall[];
  readonly hidden: CommandQuestionHidden | null;
}

export interface OpenCommandQuestion extends CommandQuestionWords {
  readonly id: string;
  readonly askedAt: Date;
}

export interface OpenCommandQuestionView {
  id: string;
  owner: CommandActor;
  asker: string;
  action: string;
  subjects: string[];
  details: string[];
  cannotUndo: boolean;
  lasting: string | null;
  review: CommandQuestionReview | null;
  calls: CommandQuestionCall[];
  hidden: CommandQuestionHidden | null;
  askedAt: string;
}

export interface OpenCommandQuestions {
  questions: OpenCommandQuestionView[];
}

export type CommandQuestionOutcome = "done" | "denied" | "failed" | "gone";

export interface CommandQuestionSettlement {
  readonly outcome: CommandQuestionOutcome;
  readonly message: string | null;
  readonly data: unknown;
}

export interface CommandQuestionAnswer {
  readonly allowed: boolean;
  readonly hidden: string | null;
  readonly settled: boolean;
  readonly published: string | null;
}

export function viewOf(question: OpenCommandQuestion): OpenCommandQuestionView {
  return {
    ...question,
    subjects: [...question.subjects],
    details: [...question.details],
    calls: [...question.calls],
    askedAt: question.askedAt.toISOString(),
  };
}
