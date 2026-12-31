import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import {
  TRIGGER_EVENT_REPOSITORY,
  type TriggerEventRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-event/trigger-event.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import { AutomationCheckService } from "@repo/core/modules/automation/services/automation-check/automation-check.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { RepoAddedEvent } from "@repo/core/modules/repo/domain/repo/repo-added.event";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import { RepoDisconnectedEvent } from "@repo/core/modules/repo/domain/repo/repo-disconnected.event";
import { RepoStartBranchChosenEvent } from "@repo/core/modules/repo/domain/repo/repo-start-branch-chosen.event";
import { RepoService } from "@repo/core/modules/repo/repo.service";

type RepoEvent =
  | RepoAddedEvent
  | RepoBaseMovedEvent
  | RepoDisconnectedEvent
  | RepoStartBranchChosenEvent;

@EventsHandler(
  RepoAddedEvent,
  RepoBaseMovedEvent,
  RepoDisconnectedEvent,
  RepoStartBranchChosenEvent,
)
@Injectable()
export class AutomationRecheckService implements IEventHandler<RepoEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    @Inject(TRIGGER_EVENT_REPOSITORY)
    private readonly events: TriggerEventRepositoryPort,
    private readonly checks: AutomationCheckService,
    private readonly turns: AutomationTurnService,
    private readonly repos: RepoService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "automation" });
  }

  public async handle(event: RepoEvent): Promise<void> {
    const { repoId } = event;
    await this.logged(async () => {
      if (event instanceof RepoAddedEvent) {
        await this.link(repoId);
      }
      await this.recheck(await this.automations.findOfRepo(repoId));
    });
  }

  public async recheckOne(id: string): Promise<void> {
    await this.logged(async () => {
      await this.recheck([await this.turns.live(id)]);
    });
  }

  public async recheckDue(id: string): Promise<void> {
    await this.logged(async () => {
      const { repo } = await this.turns.live(id);
      const found = await this.checks.repoOf(repo.id);
      if (found !== null) {
        await this.repos.freshStart(found, null);
      }
      await this.recheck([await this.turns.live(id)]);
    });
  }

  private async link(repoId: string): Promise<void> {
    const added = await this.checks.repoOf(repoId);
    const remote = added === null ? null : await this.repos.remoteOf(added);
    if (remote === null) {
      return;
    }
    const connected = new Set(
      (await this.repos.connected()).map(({ id }) => id),
    );
    const isLeft = ({ repo }: AutomationAggregate): boolean =>
      repo.remote === remote && (repo.id === null || !connected.has(repo.id));
    const automations = await this.automations.findAll();
    for (const { id } of automations.filter(isLeft)) {
      await this.turns.change(
        id,
        (automation) => isLeft(automation) && automation.linked(repoId),
      );
    }
  }

  private async recheck(found: readonly AutomationAggregate[]): Promise<void> {
    const automations = found.filter(({ runsHere }) => runsHere);
    const [first] = automations;
    if (first === undefined) {
      return;
    }
    const pauses = await this.checks.pausesOf(
      await this.checks.repoOf(first.repo.id),
      await Promise.all(
        automations.map(async (automation) => ({
          automation,
          event: await this.nextEventOf(automation),
        })),
      ),
    );
    for (const [index, checked] of automations.entries()) {
      await this.logged(async () => {
        await this.turns.change(checked.id, (automation) =>
          automation.runsHere && automation.isAsRead(checked)
            ? automation.paused(pauses[index] ?? null, this.clock.now())
            : false,
        );
      });
    }
  }

  private async nextEventOf({
    id,
    pause,
    followedTrigger,
  }: AutomationAggregate): Promise<TriggerEventAggregate | null> {
    if (pause === null || followedTrigger === null) {
      return null;
    }
    const next = await this.occurrences.findNextQueued(id);
    const eventId = next?.eventId ?? null;
    return eventId === null ? null : this.events.getById(eventId);
  }

  private async logged(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn("the automations of a repo could not be checked again", {
        err: error,
      });
    }
  }
}
