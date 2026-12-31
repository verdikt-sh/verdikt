import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import type { TrustTriggerToolResponseDto } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.response.dto";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import {
  TRIGGER_READING_REPOSITORY,
  type TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { AutomationToolLevel } from "@repo/core/modules/automation/domain/automation/automation.types";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import {
  TRIGGER_STOPS,
  type TriggerStop,
} from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationProblemService } from "@repo/core/modules/automation/services/automation-problem/automation-problem.service";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { TriggerFollowService } from "@repo/core/modules/automation/services/trigger-follow/trigger-follow.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

const RESUMED: ReadonlySet<TriggerStop> = new Set(
  TRIGGER_STOPS.filter((stop) => stop !== "burst"),
);

const SETTLED_BY_TRUST: ReadonlySet<TriggerStop> = new Set([
  "tool-changed",
  "tool-untrusted",
]);

export type BurstStart =
  | { kind: "all" }
  | { kind: "chosen"; eventIds: readonly string[] }
  | { kind: "none" };

export interface AnswerBurstInput {
  id: string;
  burstAt: Date;
  start: BurstStart;
}

export interface TrustTriggerToolInput {
  level: AutomationToolLevel;
  repoId: string | null;
  name: string;
  fingerprint: string;
}

@Injectable()
export class TriggerAnswerService {
  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(TRIGGER_EVENT_REPOSITORY)
    private readonly events: TriggerEventRepositoryPort,
    @Inject(TRIGGER_READING_REPOSITORY)
    private readonly readings: TriggerReadingRepositoryPort,
    private readonly turns: AutomationTurnService,
    private readonly rechecks: AutomationRecheckService,
    private readonly follow: TriggerFollowService,
    private readonly tools: ToolService,
    private readonly problems: AutomationProblemService,
    private readonly notice: AutomationNoticeService,
    private readonly clock: ClockService,
  ) {}

  public async resume(id: string): Promise<void> {
    await this.turns.live(id);
    await this.resumeFrom(id, RESUMED);
    void this.follow.lookNow(id);
  }

  public async answerBurst(input: AnswerBurstInput): Promise<number | null> {
    const { id } = input;
    const automation = await this.turns.live(id);
    const queued = await this.turns.alone(id, () => this.answered(input));
    if (queued === null) {
      return null;
    }
    this.notice.changed(id);
    await this.problems.triggerResumed(id, "burst");
    if (queued > 0 && automation.pause !== null) {
      void this.rechecks.recheckDue(id);
    }
    void this.follow.lookNow(id);
    return queued;
  }

  public async trustTool({
    level,
    name,
    fingerprint,
  }: TrustTriggerToolInput): Promise<TrustTriggerToolResponseDto> {
    if (level !== "personal") {
      return { outcome: "not-personal", tool: null };
    }
    const ref = { level, name };
    if ((await this.tools.triggerTool(ref)) === null) {
      return { outcome: "missing", tool: null };
    }
    const isTrusted = await this.tools.trustTrigger(ref, fingerprint);
    if (isTrusted) {
      await this.resumeStartedBy(name);
    }
    return {
      outcome: isTrusted ? "trusted" : "changed",
      tool: await this.tools.triggerTool(ref),
    };
  }

  private async resumeStartedBy(name: string): Promise<void> {
    const automations = await this.automations.findTriggered();
    const started = automations.filter(
      ({ followedTrigger }) =>
        followedTrigger?.tool.level === "personal" &&
        followedTrigger.tool.name === name,
    );
    await Promise.all(
      started.map(async ({ id }) => {
        if (await this.resumeFrom(id, SETTLED_BY_TRUST)) {
          void this.follow.lookNow(id);
        }
      }),
    );
  }

  private async resumeFrom(
    id: string,
    stops: ReadonlySet<TriggerStop>,
  ): Promise<boolean> {
    const settled = await this.turns.alone(id, async () => {
      const reading = await this.readings.getById(id);
      const stop = reading?.stop ?? null;
      if (reading === null || stop === null || !stops.has(stop)) {
        return null;
      }
      reading.resume(this.clock.now());
      await this.readings.save(reading);
      return stop;
    });
    if (settled === null) {
      return false;
    }
    this.notice.changed(id);
    await this.problems.triggerResumed(id, settled);
    return true;
  }

  private async answered({
    id,
    burstAt,
    start,
  }: AnswerBurstInput): Promise<number | null> {
    const [automation, reading, asked] = await Promise.all([
      this.automations.getById(id),
      this.readings.getById(id),
      this.events.findAsked(id, { limit: null }),
    ]);
    const chosen = this.chosenIn(asked, start);
    if (automation === null || reading === null || chosen === null) {
      return null;
    }
    const at = this.clock.now();
    reading.resume(at);
    const isKept = await this.automations.insertAnswered(automation, {
      reading,
      burstAt,
      occurrences: chosen.map((event) => this.runOf(event, { automation, at })),
    });
    return isKept ? chosen.length : null;
  }

  private chosenIn(
    asked: readonly TriggerEventAggregate[],
    start: BurstStart,
  ): TriggerEventAggregate[] | null {
    switch (start.kind) {
      case "all":
        return [...asked];
      case "chosen": {
        const ids = new Set(start.eventIds);
        const chosen = asked.filter(({ id }) => ids.has(id));
        return chosen.length === ids.size ? chosen : null;
      }
      case "none":
      default:
        return [];
    }
  }

  private runOf(
    event: TriggerEventAggregate,
    { automation, at }: { automation: AutomationAggregate; at: Date },
  ): OccurrenceAggregate {
    return OccurrenceAggregate.queue({
      id: uuidV7(at),
      taskId: uuidV7(at),
      automation,
      eventId: event.id,
      at,
    });
  }
}
