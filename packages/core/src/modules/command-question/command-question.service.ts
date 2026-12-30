import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import {
  leftOf,
  VersionedStream,
} from "@repo/core/libs/async/versioned-stream";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type CommandQuestionAnswer,
  type CommandQuestionSettlement,
  type CommandQuestionWords,
  type OpenCommandQuestion,
  type OpenCommandQuestions,
  viewOf,
} from "@repo/core/modules/command-question/domain/command-question/command-question.types";
import { StepQuestionAskedEvent } from "@repo/core/modules/command-question/domain/command-question/step-question-asked.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type CommandActor,
  commandActorKeyOf,
  SessionService,
} from "@repo/core/modules/session/session.service";

export type {
  CommandQuestionAnswer,
  CommandQuestionCall,
  CommandQuestionHidden,
  CommandQuestionOutcome,
  CommandQuestionReview,
  CommandQuestionSettlement,
  CommandQuestionWords,
  OpenCommandQuestion,
  OpenCommandQuestionView,
} from "@repo/core/modules/command-question/domain/command-question/command-question.types";

export const OPEN_QUESTIONS_AT_MOST = 5;

const GONE: CommandQuestionSettlement = {
  outcome: "gone",
  message: null,
  data: null,
};

export interface AskCommandQuestionInput extends CommandQuestionWords {
  readonly key: string;
  readonly run: (hidden: string | null) => Promise<CommandQuestionSettlement>;
}

export interface AnsweredElsewhereInput {
  readonly procedure: string;
  readonly allowed: boolean;
  readonly input: Readonly<Record<string, string>>;
}

export interface AskedCommandQuestion {
  readonly id: string;
  readonly isKnown: boolean;
  readonly settlement: Promise<CommandQuestionSettlement>;
}

interface KeptQuestion {
  readonly question: OpenCommandQuestion;
  readonly key: string;
  readonly run: AskCommandQuestionInput["run"];
  readonly closed: PromiseWithResolvers<void>;
  readonly settled: PromiseWithResolvers<CommandQuestionSettlement>;
  state: "open" | "running" | "settled";
}

@Injectable()
export class CommandQuestionService {
  private readonly logger: LoggerPort;
  private readonly kept = new Map<string, KeptQuestion>();
  private readonly opened = new VersionedStream<readonly OpenCommandQuestion[]>(
    { same: () => false },
  );

  public constructor(
    private readonly clock: ClockService,
    private readonly sessions: SessionService,
    private readonly eventBus: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "command-question" });
  }

  public async ask({
    key,
    run,
    ...words
  }: AskCommandQuestionInput): Promise<AskedCommandQuestion | null> {
    const ownerKey = commandActorKeyOf(words.owner);
    const live = this.ofOwner(ownerKey).filter(
      ({ state }) => state !== "settled",
    );
    const same = live.find((other) => other.key === key) ?? null;
    if (same !== null) {
      return {
        id: same.question.id,
        isKnown: true,
        settlement: same.settled.promise,
      };
    }
    if (live.length >= OPEN_QUESTIONS_AT_MOST) {
      return null;
    }
    const askedAt = this.clock.now();
    const question = { ...words, id: uuidV7(askedAt), askedAt };
    const settled = Promise.withResolvers<CommandQuestionSettlement>();
    this.kept.set(question.id, {
      question,
      key,
      run,
      settled,
      closed: Promise.withResolvers<void>(),
      state: "open",
    });
    this.told();
    await this.showNeed(question);
    return {
      id: question.id,
      isKnown: false,
      settlement: settled.promise,
    };
  }

  public open(): OpenCommandQuestion[] {
    return [...this.kept.values()].flatMap(({ question, state }) =>
      state === "open" ? [question] : [],
    );
  }

  public requestOf({
    asker,
    action,
    subjects,
  }: Pick<CommandQuestionWords, "asker" | "action" | "subjects">): string {
    return `${asker} wants to ${action} ${subjects.join(", ")}`.trim();
  }

  public find(id: string): {
    question: OpenCommandQuestion;
    settlement: Promise<CommandQuestionSettlement>;
    closed: Promise<void>;
    isOpen: boolean;
    isSettled: boolean;
  } | null {
    const found = this.kept.get(id) ?? null;
    return (
      found && {
        question: found.question,
        settlement: found.settled.promise,
        closed: found.closed.promise,
        isOpen: found.state === "open",
        isSettled: found.state === "settled",
      }
    );
  }

  public everyId(): string[] {
    return [...this.kept.keys()];
  }

  public async answer(
    id: string,
    { allowed, hidden, settled, published }: CommandQuestionAnswer,
  ): Promise<CommandQuestionSettlement> {
    const found = this.kept.get(id) ?? null;
    if (found === null) {
      return GONE;
    }
    if (found.state !== "open") {
      return found.settled.promise;
    }
    if (!allowed || settled) {
      return this.settle(found, {
        outcome: allowed ? "done" : "denied",
        message: published === null ? null : `Published: ${published}`,
        data: published === null ? null : { url: published },
      });
    }
    found.state = "running";
    found.closed.resolve();
    this.told();
    await this.hideNeed(found.question.owner);
    const settlement = await found.run(hidden).catch((error: unknown) => {
      this.logger.error("a command the user allowed failed", {
        questionId: id,
        err: error,
      });
      return { outcome: "failed", message: null, data: null } as const;
    });
    return this.settle(found, settlement);
  }

  public async answeredElsewhere({
    procedure,
    allowed,
    input,
  }: AnsweredElsewhereInput): Promise<void> {
    for (const found of this.kept.values()) {
      const { calls } = found.question;
      if (
        found.state === "open" &&
        calls.length > 0 &&
        calls.every(
          (call) =>
            call.procedure === procedure &&
            Object.entries(input).every(
              ([name, value]) =>
                Reflect.get(Object(call.input), name) === value,
            ),
        )
      ) {
        await this.settle(found, {
          outcome: allowed ? "done" : "denied",
          message: null,
          data: null,
        });
      }
    }
  }

  public async withdraw(owner: CommandActor): Promise<void> {
    const ownerKey = commandActorKeyOf(owner);
    for (const found of this.ofOwner(ownerKey)) {
      if (found.state === "open") {
        await this.settle(found, GONE);
      }
      this.kept.delete(found.question.id);
    }
  }

  public async *watchOpen({
    signal,
  }: {
    signal?: AbortSignal | undefined;
  }): AsyncGenerator<OpenCommandQuestions> {
    const after = this.opened.latest?.next ?? 0;
    yield { questions: this.open().map(viewOf) };
    for await (const { value } of this.opened.changes({
      after,
      signal,
    })) {
      yield { questions: value.map(viewOf) };
    }
  }

  public waitFor(
    settlement: Promise<CommandQuestionSettlement>,
    signal: AbortSignal,
  ): Promise<CommandQuestionSettlement | null> {
    return Promise.race([settlement, leftOf(signal).then(() => null)]);
  }

  private ofOwner(ownerKey: string): KeptQuestion[] {
    return [...this.kept.values()].filter(
      ({ question }) => commandActorKeyOf(question.owner) === ownerKey,
    );
  }

  private async settle(
    found: KeptQuestion,
    settlement: CommandQuestionSettlement,
  ): Promise<CommandQuestionSettlement> {
    found.state = "settled";
    found.closed.resolve();
    found.settled.resolve(settlement);
    this.told();
    await this.hideNeed(found.question.owner);
    return settlement;
  }

  private told(): void {
    this.opened.publish(this.open());
  }

  private async showNeed(question: OpenCommandQuestion): Promise<void> {
    const { id: questionId, owner } = question;
    const request = this.requestOf(question);
    if (owner.kind === "session") {
      await this.sessions.awaitPerson({
        taskId: owner.taskId,
        sessionId: owner.sessionId,
        questionId,
        request,
      });
      return;
    }
    const { taskId, runId, seq } = owner;
    this.eventBus.publish(
      new StepQuestionAskedEvent({ taskId, runId, seq, questionId, request }),
    );
  }

  private async hideNeed(owner: CommandActor): Promise<void> {
    if (
      owner.kind === "session" &&
      !this.ofOwner(commandActorKeyOf(owner)).some(
        ({ state }) => state === "open",
      )
    ) {
      await this.sessions.personAnswered(owner.sessionId);
    }
  }
}
