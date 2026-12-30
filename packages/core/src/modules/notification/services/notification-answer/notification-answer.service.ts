import { Injectable } from "@nestjs/common";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { CommandQuestionService } from "@repo/core/modules/command-question/command-question.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { NotificationAsk } from "@repo/core/modules/notification/domain/notification/notification.types";
import { SessionService } from "@repo/core/modules/session/session.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

export const APPROVE = "approve";
export const REJECT = "reject";
export const CONFIRM_CHOICES: readonly string[] = [APPROVE, REJECT];

export const COMMAND_REPLY =
  "It starts with a sign the agent reads as a command. Type it in Verdikt.";

export const SESSION_NOT_READY =
  "The session could not take it. Open it to go on.";

export interface BroughtAnswer {
  ask: NotificationAsk;
  tool: string;
  choice: string | null;
  reply: string | null;
}

export type TakenAnswer =
  | { kind: "taken" }
  | { kind: "too-late" }
  | { kind: "none" }
  | { kind: "refused"; reason: string };

const TAKEN: TakenAnswer = { kind: "taken" };
const TOO_LATE: TakenAnswer = { kind: "too-late" };
const NONE: TakenAnswer = { kind: "none" };

const COMMAND_START = /^[!/]/u;

function filled(text: string | null): string | null {
  const trimmed = text?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}

@Injectable()
export class NotificationAnswerService {
  public constructor(
    private readonly flows: FlowService,
    private readonly tools: ToolService,
    private readonly commandQuestions: CommandQuestionService,
    private readonly sessions: SessionService,
  ) {}

  public async take({
    ask,
    tool,
    choice,
    reply,
  }: BroughtAnswer): Promise<TakenAnswer> {
    if (ask.kind === "reply") {
      return this.replied(ask.sessionId, filled(reply));
    }
    const given = filled(choice);
    if (given === null) {
      return NONE;
    }
    const chosen = this.offered(ask.choices, given);
    if (chosen === null) {
      return {
        kind: "refused",
        reason: `“${given}” is not one of: ${ask.choices.join(", ")}.`,
      };
    }
    switch (ask.kind) {
      case "step":
        return this.stepAnswered(ask, {
          choice: chosen,
          tool,
          note: filled(reply),
        });
      case "tool-question":
        return this.toolAnswered(ask.questionId, chosen === APPROVE);
      case "command-question":
        return this.commandAnswered(ask.questionId, chosen === APPROVE);
      case "test":
      default:
        return TAKEN;
    }
  }

  private offered(choices: readonly string[], given: string): string | null {
    return (
      choices.find((choice) => choice === given) ??
      choices.find((choice) => choice.toLowerCase() === given.toLowerCase()) ??
      null
    );
  }

  private async stepAnswered(
    { runId, seq }: { runId: string; seq: number },
    {
      choice,
      tool,
      note,
    }: { choice: string; tool: string; note: string | null },
  ): Promise<TakenAnswer> {
    const outcome = await this.flows.relayAnswer({
      runId,
      seq,
      choice,
      answerer: { kind: "person", by: null, via: tool, note, script: null },
    });
    if (outcome === "unknown-choice") {
      return {
        kind: "refused",
        reason: `“${choice}” is no longer offered.`,
      };
    }
    return outcome === "answered" ? TAKEN : TOO_LATE;
  }

  private async toolAnswered(
    questionId: string,
    isApproved: boolean,
  ): Promise<TakenAnswer> {
    if (this.tools.confirmAsked(questionId) === null) {
      return TOO_LATE;
    }
    const { outcome } = await this.tools.answer({
      questionId,
      answer: isApproved ? "yes" : "no",
      keepWhileEditing: false,
      secret: null,
    });
    return outcome === "done" || outcome === "denied" ? TAKEN : TOO_LATE;
  }

  private async commandAnswered(
    questionId: string,
    isApproved: boolean,
  ): Promise<TakenAnswer> {
    if (this.commandQuestions.find(questionId)?.isOpen !== true) {
      return TOO_LATE;
    }
    const { outcome } = await this.commandQuestions.answer(questionId, {
      allowed: isApproved,
      hidden: null,
      settled: false,
      published: null,
    });
    return outcome === "gone" ? TOO_LATE : TAKEN;
  }

  private async replied(
    sessionId: string,
    text: string | null,
  ): Promise<TakenAnswer> {
    if (text === null) {
      return NONE;
    }
    if (COMMAND_START.test(text)) {
      return { kind: "refused", reason: COMMAND_REPLY };
    }
    try {
      await this.sessions.typing().send({ sessionId, text });
      return TAKEN;
    } catch (error) {
      if (!(error instanceof ExceptionBase)) {
        throw error;
      }
      return { kind: "refused", reason: SESSION_NOT_READY };
    }
  }
}
