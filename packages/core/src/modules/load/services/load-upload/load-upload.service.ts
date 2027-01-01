import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClosableRun } from "@repo/core/libs/async/closable-run";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { HeldAmount } from "@repo/core/modules/device-storage/device-storage.service";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import {
  ANNOTATION_REPOSITORY,
  type AnnotationRepositoryPort,
} from "@repo/core/modules/load/database/annotation/annotation.repository.port";
import {
  LOAD_UPLOAD_REPOSITORY,
  type LoadUploadRepositoryPort,
} from "@repo/core/modules/load/database/load-upload/load-upload.repository.port";
import {
  ROLL_UP_REPOSITORY,
  type RollUpRepositoryPort,
} from "@repo/core/modules/load/database/roll-up/roll-up.repository.port";
import { LoadGroupVO } from "@repo/core/modules/load/domain/load-group/load-group.vo";
import {
  LoadUploadAggregate,
  type LoadUploadPosition,
} from "@repo/core/modules/load/domain/load-upload/load-upload.aggregate";
import {
  HOUR_MS,
  LoadMachines,
  LoadTime,
} from "@repo/core/modules/load/domain/load.catalog";
import type { RollUpAggregate } from "@repo/core/modules/load/domain/roll-up/roll-up.aggregate";
import {
  LoadUploadDomainService,
  type LoadUploadLimits,
  type SentRepo,
  type SharedLoadHour,
} from "@repo/core/modules/load/domain/services/load-upload/load-upload.domain-service";
import {
  LOAD_TIMINGS,
  type LoadTimings,
} from "@repo/core/modules/load/load.config";
import {
  type LoadSharer,
  LoadSharerService,
} from "@repo/core/modules/load/services/load-sharer/load-sharer.service";
import { WaitingLoadService } from "@repo/core/modules/load/services/waiting-load/waiting-load.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  LOAD_CHIP_LONGEST,
  LOAD_HOURS_LARGEST_BATCH,
  LOAD_NAME_LONGEST,
  LOAD_NAMES_MOST,
  LOAD_OS_LONGEST,
} from "@repo/server-contract/load.contract";
import { LOAD_FEATURE } from "@repo/server-contract/protocol";

const SHUTDOWN_WAIT_MS = 5000;

const LIMITS: LoadUploadLimits = {
  nameLongest: LOAD_NAME_LONGEST,
  namesMost: LOAD_NAMES_MOST,
  chipLongest: LOAD_CHIP_LONGEST,
  osLongest: LOAD_OS_LONGEST,
};

type UploadEvent =
  | ServerStateChangedEvent
  | ServerCheckedEvent
  | SendingChangedEvent;

function chunksOf<Item>(items: readonly Item[], size: number): Item[][] {
  const chunks: Item[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

@EventsHandler(ServerStateChangedEvent, ServerCheckedEvent, SendingChangedEvent)
@Injectable()
export class LoadUploadService
  implements
    IEventHandler<UploadEvent>,
    OnApplicationBootstrap,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly rounds = new ClosableRun({
    work: () => this.drain(),
    onFailure: (error) => {
      this.logger.warn("the load could not be sent to the server", {
        err: error,
      });
    },
  });
  private timer: NodeJS.Timeout | null = null;

  public constructor(
    @Inject(ROLL_UP_REPOSITORY) private readonly hours: RollUpRepositoryPort,
    @Inject(ANNOTATION_REPOSITORY)
    private readonly annotations: AnnotationRepositoryPort,
    @Inject(LOAD_UPLOAD_REPOSITORY)
    private readonly sent: LoadUploadRepositoryPort,
    private readonly rows: LoadUploadDomainService,
    private readonly server: ServerService,
    private readonly sharers: LoadSharerService,
    private readonly waitingLoad: WaitingLoadService,
    private readonly repos: RepoService,
    private readonly tasks: TaskService,
    private readonly system: SystemService,
    private readonly clock: ClockService,
    @Inject(LOAD_TIMINGS) private readonly timings: LoadTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "load-upload" });
    sharers.holdWith((orgId) => this.waiting(orgId));
  }

  public onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.rounds.run();
    }, this.timings.uploadMs);
    this.timer.unref();
  }

  public handle(): Promise<void> {
    return this.rounds.run();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    const closing = this.rounds.close(SHUTDOWN_WAIT_MS);
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await closing;
  }

  private warnUnsent(error: unknown): void {
    this.logger.warn("the load could not be sent to the server", {
      err: error,
    });
  }

  private async drain(): Promise<void> {
    await Promise.all(
      (await this.sharers.sharers()).map(async (sharer) => {
        try {
          await this.drainFor(sharer);
        } catch (error) {
          this.warnUnsent(error);
        }
      }),
    );
  }

  private async drainFor(sharer: LoadSharer): Promise<void> {
    const before = LoadTime.hourOf(this.clock.now());
    const upload = await this.uploadOf(sharer);
    while (await this.maySend(sharer)) {
      const batch = await this.nextBatch(upload.from(sharer.since), before);
      const last = batch.at(-1);
      if (last === undefined) {
        return;
      }
      const hours = batch.filter(
        ({ group }) => new LoadGroupVO(group).known() !== null,
      );
      const rows = await this.rowsOf(hours, sharer);
      const chunks = chunksOf(rows, LOAD_HOURS_LARGEST_BATCH);
      for (const [index, chunk] of chunks.entries()) {
        if (index > 0 && !(await this.maySend(sharer))) {
          return;
        }
        await this.server.callLoad({
          orgId: sharer.organisationId,
          send: (load, session) => load.putHours(session, chunk),
        });
        const end = hours[(index + 1) * LOAD_HOURS_LARGEST_BATCH - 1];
        upload.sentThrough(
          end === undefined || index === chunks.length - 1
            ? { hour: last.hour, group: null }
            : { hour: end.hour, group: end.group },
          this.clock.now(),
        );
        await this.sent.save(upload);
      }
      if (chunks.length === 0) {
        upload.sentThrough({ hour: last.hour, group: null }, this.clock.now());
        await this.sent.save(upload);
      }
    }
  }

  private async uploadOf(sharer: LoadSharer): Promise<LoadUploadAggregate> {
    return (
      (await this.sent.getById(
        LoadUploadAggregate.idOf(sharer.organisationId, sharer.memberId),
      )) ?? LoadUploadAggregate.start(sharer)
    );
  }

  private async waiting(orgId: string): Promise<HeldAmount> {
    const sharer = await this.sharers.sharerWith(orgId);
    if (sharer === null) {
      return { count: 0, bytes: null };
    }
    const upload = await this.uploadOf(sharer);
    const count = await this.waitingLoad.countAfter(
      upload.from(sharer.since),
      LoadTime.hourOf(this.clock.now()),
    );
    return { count, bytes: null };
  }

  private async rowsOf(
    hours: readonly RollUpAggregate[],
    { organisationId }: LoadSharer,
  ): Promise<SharedLoadHour[]> {
    const first = hours.at(0);
    const last = hours.at(-1);
    if (first === undefined || last === undefined) {
      return [];
    }
    const [annotations, { repos, taskRepos }] = await Promise.all([
      this.annotations.findInEffect(
        first.hour,
        new Date(last.hour.getTime() + HOUR_MS),
      ),
      this.reposOf(),
    ]);
    return this.rows.rowsOf({
      hours,
      annotations,
      repos,
      taskRepos,
      machine: LoadMachines.of(this.system.machine()),
      limits: LIMITS,
      namesUsage: await this.sharers.namesUsage(organisationId),
    });
  }

  private async nextBatch(
    after: LoadUploadPosition,
    before: Date,
  ): Promise<RollUpAggregate[]> {
    const rollUps = await this.hours.findAfter({
      after,
      before,
      limit: LOAD_HOURS_LARGEST_BATCH,
    });
    const first = rollUps.at(0)?.hour;
    const last = rollUps.at(-1)?.hour;
    if (
      rollUps.length < LOAD_HOURS_LARGEST_BATCH ||
      first === undefined ||
      last === undefined
    ) {
      return rollUps;
    }
    if (first.getTime() === last.getTime()) {
      const end = new Date(last.getTime() + HOUR_MS);
      return this.hours.findAfter({ after, before: end, limit: null });
    }
    return rollUps.filter((rollUp) => rollUp.hour.getTime() !== last.getTime());
  }

  private async reposOf(): Promise<{
    repos: Map<string, SentRepo>;
    taskRepos: Map<string, string>;
  }> {
    const [all, tasks] = await Promise.all([
      this.repos.known(),
      this.tasks.summaries(),
    ]);
    const known = await Promise.all(
      all.map(async (repo): Promise<[string, SentRepo]> => [
        repo.id,
        {
          name: repo.name,
          remote: await this.repos.remoteOf(repo).catch(() => null),
        },
      ]),
    );
    const byName = new Map(all.map((repo) => [repo.name, repo.id]));
    return {
      repos: new Map(known),
      taskRepos: new Map(
        tasks.flatMap(({ taskId, repoName }): [string, string][] => {
          const repoId = byName.get(repoName);
          return repoId === undefined ? [] : [[taskId, repoId]];
        }),
      ),
    };
  }

  private async maySend(sharer: LoadSharer): Promise<boolean> {
    const current = await this.sharers.sharerWith(sharer.organisationId);
    return (
      current?.memberId === sharer.memberId &&
      current.since.getTime() === sharer.since.getTime() &&
      (await this.mayUpload(sharer.organisationId))
    );
  }

  private async mayUpload(orgId: string): Promise<boolean> {
    return (
      !this.rounds.isClosed &&
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, LOAD_FEATURE) &&
      (await this.sharers.takes(orgId))
    );
  }
}
