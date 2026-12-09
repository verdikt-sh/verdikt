import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  LOAD_DB,
  type LoadDb,
} from "@repo/core/modules/load/database/load.tables";
import { readGroupKey } from "@repo/core/modules/load/domain/load.types";
import {
  type HourToSend,
  LoadUploadDomainService,
  type SentAnnotation,
  type SentRepo,
} from "@repo/core/modules/load/domain/services/load-upload/load-upload.domain-service";
import {
  LOAD_TIMINGS,
  type LoadTimings,
} from "@repo/core/modules/load/load.config";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SystemService } from "@repo/core/modules/system/system.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { LOAD_HOURS_LARGEST_BATCH } from "@repo/server-contract/load.contract";
import { LOAD_FEATURE } from "@repo/server-contract/protocol";

const HOUR_MS = 3_600_000;

const SHUTDOWN_WAIT_MS = 5000;

type UploadEvent = ServerStateChangedEvent | ServerCheckedEvent;

interface Sharer {
  organisationId: string;
  memberId: string;
  since: Date;
}

interface HourRow {
  hour: Date;
  subject: string;
  subject_id: string;
  part: string;
  minutes: number;
  cpu_median: number;
  cpu_peak: number;
  memory_median: number;
  memory_peak: number;
}

function startOfHour(at: Date): Date {
  return new Date(Math.floor(at.getTime() / HOUR_MS) * HOUR_MS);
}

function chunksOf<Item>(items: readonly Item[], size: number): Item[][] {
  const chunks: Item[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

function toSend(row: HourRow): HourToSend | null {
  const group = readGroupKey({
    subject: row.subject,
    subjectId: row.subject_id,
    part: row.part,
  });
  return group === null
    ? null
    : {
        hour: row.hour,
        ...group,
        minutes: row.minutes,
        cpuMedian: row.cpu_median,
        cpuPeak: row.cpu_peak,
        memoryMedian: row.memory_median,
        memoryPeak: row.memory_peak,
      };
}

@EventsHandler(ServerStateChangedEvent, ServerCheckedEvent)
@Injectable()
export class LoadUploadService
  implements
    IEventHandler<UploadEvent>,
    OnApplicationBootstrap,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly rounds = new CoalescedRun(() => this.drain());
  private timer: NodeJS.Timeout | null = null;
  private closed = false;
  private latest: Promise<void> = Promise.resolve();

  public constructor(
    @Inject(LOAD_DB) private readonly db: LoadDb,
    private readonly rows: LoadUploadDomainService,
    private readonly server: ServerService,
    private readonly preferences: PreferenceService,
    private readonly repos: RepoService,
    private readonly tasks: TaskService,
    private readonly system: SystemService,
    private readonly clock: ClockService,
    @Inject(LOAD_TIMINGS) private readonly timings: LoadTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "load-upload" });
  }

  public onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.upload();
    }, this.timings.uploadMs);
    this.timer.unref();
  }

  public handle(): Promise<void> {
    return this.upload();
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    const { promise: late, resolve } = Promise.withResolvers<void>();
    const wait = setTimeout(resolve, SHUTDOWN_WAIT_MS);
    try {
      await Promise.race([this.latest, late]);
    } finally {
      clearTimeout(wait);
    }
  }

  private upload(): Promise<void> {
    if (this.closed) {
      return Promise.resolve();
    }
    this.latest = this.rounds.run().catch((error: unknown) => {
      this.logger.warn("the load could not be sent to the server", {
        err: error,
      });
    });
    return this.latest;
  }

  private async drain(): Promise<void> {
    const sharer = await this.sharer();
    if (sharer === null) {
      return;
    }
    const before = startOfHour(this.clock.now());
    let after = await this.sentThrough(sharer);
    while (await this.mayUpload(sharer.organisationId)) {
      const batch = await this.nextBatch(after, before);
      const last = batch.at(-1)?.hour;
      if (last === undefined) {
        return;
      }
      const rows = await this.wireRowsOf(batch);
      for (const chunk of chunksOf(rows, LOAD_HOURS_LARGEST_BATCH)) {
        await this.server.putLoadHours({
          orgId: sharer.organisationId,
          rows: chunk,
        });
      }
      await this.advance(sharer, last);
      after = last;
    }
  }

  private async nextBatch(after: Date, before: Date): Promise<HourRow[]> {
    const rows = await this.hoursBetween(
      { after, before },
      LOAD_HOURS_LARGEST_BATCH,
    );
    const first = rows.at(0)?.hour;
    const last = rows.at(-1)?.hour;
    if (
      rows.length < LOAD_HOURS_LARGEST_BATCH ||
      first === undefined ||
      last === undefined
    ) {
      return rows;
    }
    if (first.getTime() === last.getTime()) {
      const end = new Date(last.getTime() + HOUR_MS);
      return this.hoursBetween({ after, before: end }, null);
    }
    return rows.filter((row) => row.hour.getTime() !== last.getTime());
  }

  private hoursBetween(
    { after, before }: { after: Date; before: Date },
    limit: number | null,
  ): Promise<HourRow[]> {
    const query = this.db
      .selectFrom("load_hour")
      .selectAll()
      .where("hour", ">", after)
      .where("hour", "<", before)
      .orderBy("hour")
      .orderBy("subject")
      .orderBy("subject_id")
      .orderBy("part");
    return (limit === null ? query : query.limit(limit)).execute();
  }

  private async wireRowsOf(batch: readonly HourRow[]) {
    const hours = batch.flatMap((row) => toSend(row) ?? []);
    const start = hours.at(0)?.hour ?? new Date(0);
    const end = new Date((hours.at(-1)?.hour ?? start).getTime() + HOUR_MS);
    const [annotations, { repos, taskRepos }] = await Promise.all([
      this.annotationsFor(start, end),
      this.reposOf(),
    ]);
    return this.rows.rowsOf({
      hours,
      annotations,
      repos,
      taskRepos,
      machine: this.system.machine(),
    });
  }

  private async annotationsFor(
    start: Date,
    end: Date,
  ): Promise<SentAnnotation[]> {
    const rows = await this.db
      .selectFrom("load_annotation as a")
      .select(["a.at", "a.task_id", "a.kind", "a.value"])
      .where("a.at", "<", end)
      .where((eb) =>
        eb.or([
          eb("a.at", ">=", start),
          eb(
            "a.at",
            "=",
            eb
              .selectFrom("load_annotation as b")
              .select((inner) => inner.fn.max("b.at").as("at"))
              .whereRef("b.kind", "=", "a.kind")
              .whereRef("b.task_id", "is", "a.task_id")
              .where("b.at", "<", start),
          ),
        ]),
      )
      .execute();
    return rows.map((row) => ({
      at: row.at,
      taskId: row.task_id,
      kind: row.kind,
      value: row.value,
    }));
  }

  private async reposOf(): Promise<{
    repos: Map<string, SentRepo>;
    taskRepos: Map<string, string>;
  }> {
    const [all, tasks] = await Promise.all([
      this.repos.all(),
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

  private async sharer(): Promise<Sharer | null> {
    const sharing = await this.preferences.get("loadSharing");
    if (sharing === null || this.closed) {
      return null;
    }
    const membership = await this.server.membership(sharing.organisationId);
    return membership !== null &&
      sharing.memberId === membership.memberId &&
      (await this.mayUpload(membership.organisationId))
      ? { ...membership, since: new Date(sharing.since) }
      : null;
  }

  private async sentThrough(sharer: Sharer): Promise<Date> {
    const row = await this.db
      .selectFrom("load_upload")
      .select("sent_through")
      .where("organisation_id", "=", sharer.organisationId)
      .where("member_id", "=", sharer.memberId)
      .executeTakeFirst();
    const sent = row?.sent_through ?? sharer.since;
    return sent > sharer.since ? sent : sharer.since;
  }

  private async advance(sharer: Sharer, hour: Date): Promise<void> {
    await this.db
      .insertInto("load_upload")
      .values({
        organisation_id: sharer.organisationId,
        member_id: sharer.memberId,
        sent_through: hour,
      })
      .onConflict((conflict) =>
        conflict
          .columns(["organisation_id", "member_id"])
          .doUpdateSet({ sent_through: hour }),
      )
      .execute();
  }

  private async mayUpload(orgId: string): Promise<boolean> {
    return (
      !this.closed &&
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, LOAD_FEATURE)
    );
  }
}
