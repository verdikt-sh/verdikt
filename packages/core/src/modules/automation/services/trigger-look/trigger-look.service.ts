import { Inject, Injectable } from "@nestjs/common";
import { uuidsV7InOrder, uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import { cutOnWord, onOneLine } from "@repo/core/libs/text/short-text";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
  type InsertFoundInput,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { ToolStart } from "@repo/core/modules/automation/domain/automation/automation.types";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import { TriggerLookDomainService } from "@repo/core/modules/automation/domain/services/trigger-look/trigger-look.domain-service";
import { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import type {
  TriggerFailure,
  TriggerStop,
} from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationProblemService } from "@repo/core/modules/automation/services/automation-problem/automation-problem.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { NetworkService } from "@repo/core/modules/network/network.service";
import {
  type FoundEvent,
  ToolService,
  type TriggerNotRun,
} from "@repo/core/modules/tool/tool.service";

const PROBLEM_LENGTH = 300;
const FORGOTTEN_AFTER_MS = 30 * 24 * 60 * 60_000;

const STOPS = {
  missing: "tool-missing",
  changed: "tool-changed",
  untrusted: "tool-untrusted",
  "secret-missing": "secret-missing",
} as const satisfies Record<TriggerNotRun, TriggerStop>;

const NOTHING_FOUND: Omit<InsertFoundInput, "reading"> = {
  events: [],
  occurrences: [],
  forgetsSeenBefore: null,
};

export interface LookedAutomation {
  automation: AutomationAggregate;
  starts: ToolStart;
  reading: TriggerReadingAggregate;
  at: Date;
}

export type LookAnswer =
  | { kind: "found"; keyOwner: string | null; events: readonly FoundEvent[] }
  | { kind: "failed"; failure: TriggerFailure; said: string | null }
  | { kind: "stopped"; stop: TriggerStop; said: string | null }
  | { kind: "cut-short" };

export type KeptAnswer = Exclude<LookAnswer, { kind: "cut-short" }>;

@Injectable()
export class TriggerLookService {
  readonly #logger: LoggerPort;

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(TRIGGER_EVENT_REPOSITORY)
    private readonly events: TriggerEventRepositoryPort,
    private readonly rules: TriggerLookDomainService,
    private readonly tools: ToolService,
    private readonly network: NetworkService,
    private readonly notice: AutomationNoticeService,
    private readonly problems: AutomationProblemService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.#logger = logging.child({ context: "automation" });
  }

  public async ask({
    starts: { tool, values, whose },
    reading,
    at,
  }: LookedAutomation): Promise<LookAnswer> {
    if (!this.network.isOnline()) {
      return { kind: "failed", failure: "offline", said: null };
    }
    const { level, name } = tool;
    if (level !== "personal") {
      return { kind: "stopped", stop: "tool-missing", said: null };
    }
    const answer = await this.tools.readTrigger({
      tool: { level, name },
      values: Object.fromEntries(
        Object.entries(values).map(([input, value]) => [input, [value]]),
      ),
      since: reading.sinceAt(at),
    });
    switch (answer.kind) {
      case "read":
        return this.rules.tellsWhoCounts(whose, answer.me)
          ? { kind: "found", keyOwner: answer.me, events: answer.events }
          : {
              kind: "failed",
              failure: "broken",
              said: "It does not say whose key it uses, in `me`.",
            };
      case "down":
      case "broken":
        return {
          kind: "failed",
          failure: this.network.isOnline() ? answer.kind : "offline",
          said: answer.failure,
        };
      case "key-refused":
        return { kind: "stopped", stop: answer.kind, said: answer.failure };
      case "not-run":
        return {
          kind: "stopped",
          stop: STOPS[answer.reason],
          said: answer.failure,
        };
      case "stopped":
      default:
        return { kind: "cut-short" };
    }
  }

  public async keep(
    looked: LookedAutomation,
    answer: KeptAnswer,
  ): Promise<boolean> {
    const { automation, reading, at } = looked;
    const { failure, stop, problem, nextLookAt, toldAt } = reading;
    const endedAt = this.clock.now();
    let found = NOTHING_FOUND;
    switch (answer.kind) {
      case "failed":
        reading.failed(answer.failure, {
          at,
          endedAt,
          problem: this.problemIn(answer),
        });
        break;
      case "stopped":
        reading.stopped(answer.stop, {
          at,
          endedAt,
          problem: this.problemIn(answer),
        });
        break;
      case "found":
        found = await this.foundIn(looked, { answer, foundAt: endedAt });
        break;
    }
    const isKept = await this.automations.insertFound(automation, {
      ...found,
      reading,
    });
    if (!isKept) {
      return false;
    }
    const isMoved = reading.failure !== failure || reading.stop !== stop;
    if (isMoved) {
      this.tellMoved(looked, answer);
    }
    const queues = found.occurrences.length > 0;
    const isStillOffline =
      failure === "offline" && !isMoved && reading.problem === problem;
    const isAwaited = nextLookAt === null;
    if (
      isMoved ||
      isAwaited ||
      queues ||
      (answer.kind !== "found" && !isStillOffline)
    ) {
      this.notice.changed(automation.id);
    }
    await this.problems.triggerLooked(automation, {
      reading,
      toldBefore: toldAt,
      asked: found.events.filter(({ state }) => state === "asked").length,
    });
    return queues;
  }

  private problemIn({ said }: { said: string | null }): string | null {
    return said === null ? null : cutOnWord(onOneLine(said), PROBLEM_LENGTH);
  }

  private async foundIn(
    { automation, starts, reading, at }: LookedAutomation,
    {
      answer: { keyOwner, events },
      foundAt,
    }: { answer: Extract<LookAnswer, { kind: "found" }>; foundAt: Date },
  ): Promise<Omit<InsertFoundInput, "reading">> {
    const known = await this.events.findKnown(
      automation.id,
      events.map(({ id }) => id),
    );
    const keys = new Set(known.map(({ key }) => key));
    const { everyMinutes, whose } = starts;
    const { found, isBurst } = this.rules.judge({
      events: events.filter(({ id }) => !keys.has(id)),
      whose,
      keyOwner,
      isFirst: reading.isFirst,
      hasGap: reading.hasGap(at, everyMinutes),
      foundAt,
    });
    reading.read({ at, everyMinutes, keyOwner, isBurst });
    const ids = uuidsV7InOrder(found.length, foundAt);
    const fresh = found
      .toReversed()
      .map(({ event, at: happenedAt, state }, index) =>
        TriggerEventAggregate.find({
          id: ids[index] ?? uuidV7(foundAt),
          automationId: automation.id,
          key: event.id,
          title: event.title,
          at: happenedAt,
          by: event.by,
          fields: event.fields,
          state,
          foundAt,
        }),
      );
    const kept = [...fresh, ...known.filter((one) => one.seenAgain(foundAt))];
    return {
      events: kept,
      occurrences: OccurrenceAggregate.queueAll(
        fresh.filter(({ state }) => state === "counted"),
        { automation, at: foundAt },
      ),
      forgetsSeenBefore:
        kept.length === 0
          ? null
          : new Date(foundAt.getTime() - FORGOTTEN_AFTER_MS),
    };
  }

  private tellMoved(
    { automation: { id: automationId }, reading }: LookedAutomation,
    answer: LookAnswer,
  ): void {
    const { failure, stop } = reading;
    const problem = "said" in answer ? answer.said : null;
    if (stop !== null) {
      this.#logger.warn("the trigger of an automation stopped", {
        automationId,
        stop,
        problem,
      });
    } else if (failure !== null) {
      this.#logger.warn("the trigger of an automation could not be read", {
        automationId,
        failure,
        problem,
      });
    }
  }
}
