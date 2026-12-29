import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FlowSecretService,
  type SecretAddResult,
  type SecretInput,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import type {
  ToolAskAnswer,
  ToolAskInput,
  ToolAskPlace,
  ToolAskPort,
} from "@repo/core/modules/tool/adapters/tool-ask/tool-ask.port";
import type { AnswerToolQuestionProps } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.command";
import type { AnswerToolQuestionResponseDto } from "@repo/core/modules/tool/commands/answer-tool-question/answer-tool-question.response.dto";
import type {
  ToolFlowCaller,
  ToolGiven,
  ToolQuestion,
} from "@repo/core/modules/tool/domain/tool-call/tool-call.types";
import { ToolQuestionClosedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-closed.event";
import { ToolQuestionOpenedEvent } from "@repo/core/modules/tool/domain/tool-call/tool-question-opened.event";
import type {
  ToolQuestionResponseDto,
  ToolQuestionsResponseDto,
} from "@repo/core/modules/tool/mappers/tool-question.response.dto";
import {
  type PlacedTool,
  ToolCatalogService,
  type WatchToolsOptions,
} from "@repo/core/modules/tool/services/tool-catalog/tool-catalog.service";
import { ToolQuestionViewService } from "@repo/core/modules/tool/services/tool-question-view/tool-question-view.service";

export interface OpenFlowQuestion {
  questionId: string;
  caller: ToolFlowCaller;
  kind: ToolQuestion["kind"];
  request: string;
}

export interface AskedConfirm {
  given: ToolGiven;
  defaults: string[];
}

interface OpenQuestion {
  request: string;
  shown: ToolQuestionResponseDto;
  place: ToolAskPlace;
  answered: PromiseWithResolvers<ToolAskAnswer>;
  isAnswering: boolean;
}

@Injectable()
export class ToolQuestionDeskService implements ToolAskPort {
  private readonly open = new Map<string, OpenQuestion>();
  private readonly changes = new VersionedStream<ToolQuestionsResponseDto>({
    same: () => false,
  });

  public constructor(
    private readonly views: ToolQuestionViewService,
    private readonly catalog: ToolCatalogService,
    private readonly secrets: FlowSecretService,
    private readonly events: EventBus,
    private readonly clock: ClockService,
  ) {
    this.changes.publish({ questions: [] });
  }

  public async ask(input: ToolAskInput): Promise<ToolAskAnswer> {
    const { place, signal } = input;
    const view = await this.views.of(input);
    if (signal.aborted) {
      return { kind: "no" };
    }
    if (view === null) {
      return { kind: "again" };
    }
    const at = this.clock.now();
    const question: OpenQuestion = {
      request: this.views.requestOf(view),
      shown: { id: uuidV7(at), askedAt: at.toISOString(), ...view },
      place,
      answered: Promise.withResolvers<ToolAskAnswer>(),
      isAnswering: false,
    };
    const { shown, answered } = question;
    this.open.set(shown.id, question);
    const withdraw = (): void => {
      this.close(question, { kind: "no" });
    };
    signal.addEventListener("abort", withdraw, { once: true });
    this.told();
    this.events.publish(
      new ToolQuestionOpenedEvent({
        questionId: shown.id,
        caller: shown.caller,
        request: question.request,
      }),
    );
    void this.nameAuthor(question);
    try {
      return await answered.promise;
    } finally {
      signal.removeEventListener("abort", withdraw);
    }
  }

  public async answer({
    questionId,
    answer,
    keepWhileEditing,
    secret,
  }: AnswerToolQuestionProps): Promise<AnswerToolQuestionResponseDto> {
    const question = this.open.get(questionId) ?? null;
    if (question === null || question.isAnswering) {
      return { outcome: "gone" };
    }
    if (answer === "no") {
      this.close(question, { kind: "no" });
      return { outcome: "denied" };
    }
    question.isAnswering = true;
    try {
      return await this.accepted(question, { keepWhileEditing, secret });
    } finally {
      question.isAnswering = false;
    }
  }

  public isAskingFor(callId: string): boolean {
    return [...this.open.values()].some(({ shown }) => shown.callId === callId);
  }

  public confirmAsked(questionId: string): AskedConfirm | null {
    const ask = this.open.get(questionId)?.shown.ask ?? null;
    return ask?.kind === "confirm"
      ? { given: ask.given, defaults: ask.defaults }
      : null;
  }

  public tasksAskedByAFlow(): Set<string> {
    return new Set(this.flowQuestions().map(({ caller }) => caller.taskId));
  }

  public flowQuestions(): OpenFlowQuestion[] {
    return [...this.open.values()].flatMap(
      ({ request, shown: { id, caller, ask } }) =>
        caller.kind === "flow"
          ? [{ questionId: id, caller, kind: ask.kind, request }]
          : [],
    );
  }

  public async *watch({
    signal,
  }: WatchToolsOptions): AsyncGenerator<ToolQuestionsResponseDto> {
    for await (const { value } of this.changes.changes({ after: 0, signal })) {
      yield value;
    }
  }

  private async accepted(
    question: OpenQuestion,
    {
      keepWhileEditing,
      secret,
    }: Pick<AnswerToolQuestionProps, "keepWhileEditing" | "secret">,
  ): Promise<AnswerToolQuestionResponseDto> {
    const { shown, place } = question;
    const now = await this.catalog.toRun(place);
    if (now?.tool.fingerprint !== shown.fingerprint) {
      return this.close(question, { kind: "again" })
        ? { outcome: "changed" }
        : { outcome: "gone" };
    }
    if (!this.open.has(shown.id)) {
      return { outcome: "gone" };
    }
    if (shown.ask.kind === "secret") {
      const kept = await this.keptFor(now, {
        name: shown.ask.secret,
        value: secret ?? "",
        flows: null,
        tools: [],
      });
      if (kept.state === "exists") {
        this.close(question, { kind: "again" });
        return { outcome: "gone" };
      }
      if (kept.state !== "set") {
        return { outcome: "not-saved", notSaved: kept };
      }
    }
    const keeps =
      keepWhileEditing && shown.ask.kind === "trust" && shown.ask.mayKeep;
    return this.close(question, { kind: "yes", keeps })
      ? { outcome: "done" }
      : { outcome: "gone" };
  }

  public askAgainFor(secret: string): void {
    for (const question of this.open.values()) {
      const { ask } = question.shown;
      if (
        !question.isAnswering &&
        ask.kind === "secret" &&
        ask.secret === secret
      ) {
        this.close(question, { kind: "again" });
      }
    }
  }

  private async nameAuthor(question: OpenQuestion): Promise<void> {
    const author = await this.views
      .authorOf(question.shown, question.place)
      .catch(() => null);
    if (author !== null) {
      this.showAuthor(question, author);
    }
  }

  private showAuthor(question: OpenQuestion, changedBy: string): void {
    const { shown } = question;
    if (shown.ask.kind === "trust" && this.open.has(shown.id)) {
      question.shown = { ...shown, ask: { ...shown.ask, changedBy } };
      this.told();
    }
  }

  private async keptFor(
    { tool, repoRoot }: PlacedTool,
    typed: SecretInput,
  ): Promise<SecretAddResult> {
    const { secrets } = await this.secrets.lookupForTool({
      tool: tool.name,
      repoRoot,
      names: [typed.name],
    });
    return secrets.some(({ ready }) => ready)
      ? { state: "exists" }
      : this.secrets.add(typed);
  }

  private close(question: OpenQuestion, answer: ToolAskAnswer): boolean {
    const { shown, answered } = question;
    if (!this.open.delete(shown.id)) {
      return false;
    }
    this.told();
    this.events.publish(
      new ToolQuestionClosedEvent({
        questionId: shown.id,
        caller: shown.caller,
      }),
    );
    answered.resolve(answer);
    return true;
  }

  private told(): void {
    this.changes.publish({
      questions: [...this.open.values()].map(({ shown }) => shown),
    });
  }
}
