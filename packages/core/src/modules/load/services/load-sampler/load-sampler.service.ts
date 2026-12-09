import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  CONTAINER_PORT,
  type ContainerPort,
  type ContainerUsage,
  type ContainerView,
} from "@repo/core/modules/load/adapters/container/container.port";
import {
  PROCESS_USAGE_PORT,
  type ProcessUsage,
  type ProcessUsagePort,
} from "@repo/core/modules/load/adapters/process-usage/process-usage.port";
import { LoadGroupVO } from "@repo/core/modules/load/domain/load-group/load-group.vo";
import { LoadTime } from "@repo/core/modules/load/domain/load.catalog";
import {
  type LoadGroupKey,
  type LoadGroupSamples,
  type LoadSample,
  type MinuteSamples,
} from "@repo/core/modules/load/domain/load.types";
import {
  type LoadContext,
  LoadGroupDomainService,
} from "@repo/core/modules/load/domain/services/load-group/load-group.domain-service";
import { LoadRollUpDomainService } from "@repo/core/modules/load/domain/services/load-roll-up/load-roll-up.domain-service";
import {
  LOAD_TIMINGS,
  type LoadTimings,
} from "@repo/core/modules/load/load.config";
import { LoadAnnotationService } from "@repo/core/modules/load/services/load-annotation/load-annotation.service";
import { LoadContextService } from "@repo/core/modules/load/services/load-context/load-context.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  ProcessService,
  type ProcessSnapshot,
} from "@repo/core/modules/process/process.service";

type ProcessRow = ProcessSnapshot["rows"][number];

const NS_PER_MS = 1_000_000;
const GAP_PERIODS = 3;

interface Seen {
  startedAtSeconds: number;
  cpuNs: number;
}

interface KnownPlace {
  key: string;
  cwd: string | null;
  container: string | null;
  readAt: number;
}

interface Places {
  cwdOf: (row: ProcessRow) => string | null;
  containerOf: (row: ProcessRow) => string | null;
}

interface Measure {
  group: LoadGroupKey;
  sample: LoadSample;
}

const NO_PLACES: Places = { cwdOf: () => null, containerOf: () => null };

function identityOf(row: ProcessRow): string {
  return `${String(row.pid)}:${String(row.startedAtSeconds)}`;
}

function measuresOf<Id>(
  groups: ReadonlyMap<Id, LoadGroupKey>,
  shares: ReadonlyMap<Id, LoadSample>,
): Measure[] {
  return [...groups].flatMap(([id, group]) => {
    const sample = shares.get(id);
    return sample === undefined ? [] : [{ group, sample }];
  });
}

@Injectable()
export class LoadSamplerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly minutes = new Map<string, MinuteSamples>();
  private readonly places = new Map<number, KnownPlace>();
  private seen = new Map<number, Seen>();
  private containersSeen = new Map<string, number>();
  private dockerReachable: boolean | null = null;
  private dockerRetryAt: number | null = null;
  private lastTickAt: number | null = null;
  private running: Promise<void> | null = null;
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;

  public constructor(
    private readonly processes: ProcessService,
    @Inject(PROCESS_USAGE_PORT) private readonly usage: ProcessUsagePort,
    @Inject(CONTAINER_PORT) private readonly docker: ContainerPort,
    private readonly annotations: LoadAnnotationService,
    private readonly context: LoadContextService,
    private readonly groups: LoadGroupDomainService,
    private readonly rollUps: LoadRollUpDomainService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
    @Inject(LOAD_TIMINGS) private readonly timings: LoadTimings,
  ) {}

  public onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      void this.tick();
    }, this.timings.sampleMs);
    this.timer.unref();
  }

  public async onApplicationShutdown(): Promise<void> {
    await this.stop();
  }

  public async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    await this.running;
  }

  public async tick(): Promise<void> {
    if (this.running !== null || this.stopped) {
      return;
    }
    this.running = this.sample()
      .catch((error: unknown) => {
        this.logger.warn("the load could not be sampled", { err: error });
      })
      .finally(() => {
        this.running = null;
      });
    await this.running;
  }

  public async settled(): Promise<void> {
    await this.running;
  }

  public drain(before?: string): Map<string, MinuteSamples> {
    const drained = new Map(this.minutes);
    for (const minute of drained.keys()) {
      if (before === undefined || minute < before) {
        this.minutes.delete(minute);
      }
    }
    return drained;
  }

  public restore(minutes: Map<string, MinuteSamples>): void {
    for (const [minute, groups] of minutes) {
      const held =
        this.minutes.get(minute) ?? new Map<string, LoadGroupSamples>();
      for (const [key, { group, samples }] of groups) {
        held.set(key, {
          group,
          samples: [...samples, ...(held.get(key)?.samples ?? [])],
        });
      }
      this.minutes.set(minute, held);
    }
  }

  private async sample(): Promise<void> {
    const [snapshot, context] = await Promise.all([
      this.processes.snapshot(),
      this.context.current(),
    ]);
    const now = this.clock.now();
    const [places, containers] =
      context.tasks.length === 0
        ? [NO_PLACES, []]
        : await Promise.all([
            this.placesFor(snapshot, now.getTime()),
            this.containers(now.getTime()),
          ]);
    const groups = this.groups.attribute({
      snapshot,
      context,
      ...places,
      containers,
    });
    const containerGroups = this.groups.containerGroups({
      containers,
      context,
    });
    const [usages, containerUsages] = await Promise.all([
      this.usage.read([...groups.keys()]),
      containerGroups.size === 0
        ? []
        : this.docker.usage([...containerGroups.keys()]),
    ]);
    const rows = new Map(snapshot.rows.map((row) => [row.pid, row]));
    const wallMs =
      this.lastTickAt === null ? null : now.getTime() - this.lastTickAt;
    const kept =
      wallMs !== null &&
      wallMs > 0 &&
      wallMs <= this.timings.sampleMs * GAP_PERIODS;
    if (wallMs !== null && wallMs > this.timings.sampleMs * GAP_PERIODS) {
      this.logger.info("a load sample was dropped, its tick came too late", {
        wallMs,
        sampleMs: this.timings.sampleMs,
      });
    }
    const wallNs = (kept ? wallMs : 0) * NS_PER_MS;
    const shares = this.shares({ usages, rows, wallNs });
    const containerShares = this.containerShares(containerUsages, wallNs);
    this.lastTickAt = now.getTime();
    if (kept) {
      this.record({
        minute: LoadTime.minuteOf(now),
        measures: [
          ...measuresOf(groups, shares),
          ...measuresOf(containerGroups, containerShares),
        ],
        context,
      });
    }
  }

  private async containers(now: number): Promise<ContainerView[]> {
    if (this.dockerRetryAt !== null && now < this.dockerRetryAt) {
      return [];
    }
    const listed = await this.docker.list();
    const reachable = listed !== "unreachable";
    if (reachable !== this.dockerReachable) {
      this.dockerReachable = reachable;
      await this.annotations.dockerChanged(reachable);
    }
    if (!reachable) {
      this.dockerRetryAt = now + this.timings.dockerRetryMs;
      this.containersSeen.clear();
      return [];
    }
    this.dockerRetryAt = null;
    return listed;
  }

  private containerShares(
    usages: readonly ContainerUsage[],
    wallNs: number,
  ): Map<string, LoadSample> {
    const seen = new Map<string, number>();
    const shares = new Map<string, LoadSample>();
    for (const usage of usages) {
      const before = this.containersSeen.get(usage.id);
      shares.set(usage.id, {
        cpu: this.rollUps.cpuShare({
          previous: before === undefined ? null : { cpuNs: before },
          current: usage,
          wallNs,
        }),
        memoryBytes: usage.memoryBytes,
      });
      seen.set(usage.id, usage.cpuNs);
    }
    this.containersSeen = seen;
    return shares;
  }

  private shares({
    usages,
    rows,
    wallNs,
  }: {
    usages: ProcessUsage[];
    rows: Map<number, ProcessRow>;
    wallNs: number;
  }): Map<number, LoadSample> {
    const seen = new Map<number, Seen>();
    const shares = new Map<number, LoadSample>();
    for (const usage of usages) {
      const row = rows.get(usage.pid);
      if (row === undefined) {
        continue;
      }
      const before = this.seen.get(usage.pid);
      const previous =
        before?.startedAtSeconds === row.startedAtSeconds ? before : null;
      shares.set(usage.pid, {
        cpu: this.rollUps.cpuShare({
          previous,
          current: usage,
          wallNs,
        }),
        memoryBytes: usage.memoryBytes,
      });
      seen.set(usage.pid, {
        startedAtSeconds: row.startedAtSeconds,
        cpuNs: usage.cpuNs,
      });
    }
    this.seen = seen;
    return shares;
  }

  private record({
    minute,
    measures,
    context,
  }: {
    minute: string;
    measures: readonly Measure[];
    context: LoadContext;
  }): void {
    const repoOf = new Map(
      context.tasks.map((task) => [task.taskId, task.repoId]),
    );
    const sums = new Map<string, { group: LoadGroupKey; sample: LoadSample }>();
    const add = (group: LoadGroupKey, sample: LoadSample): void => {
      const key = new LoadGroupVO(group).key();
      const sum = sums.get(key) ?? {
        group,
        sample: { cpu: 0, memoryBytes: 0 },
      };
      sum.sample.cpu += sample.cpu;
      sum.sample.memoryBytes += sample.memoryBytes;
      sums.set(key, sum);
    };
    for (const { group, sample } of measures) {
      add(group, sample);
      if (group.subject !== "task") {
        continue;
      }
      add({ ...group, part: "all" }, sample);
      const repoId = repoOf.get(group.subjectId);
      if (repoId !== undefined) {
        add({ subject: "repo", subjectId: repoId, part: "all" }, sample);
      }
    }
    const samples =
      this.minutes.get(minute) ?? new Map<string, LoadGroupSamples>();
    for (const [key, { group, sample }] of sums) {
      const known = samples.get(key) ?? { group, samples: [] };
      known.samples.push(sample);
      samples.set(key, known);
    }
    this.minutes.set(minute, samples);
  }

  private async placesFor(
    snapshot: ProcessSnapshot,
    now: number,
  ): Promise<Places> {
    const claimed = new Set(
      snapshot.owned
        .filter(
          ({ owner }) => owner.kind !== "terminal" && owner.kind !== "open-in",
        )
        .flatMap(({ members }) => members.map((member) => member.pid)),
    );
    const wanted = snapshot.rows.filter((row) => !claimed.has(row.pid));
    await Promise.all(
      wanted.map(async (row) => {
        const known = this.places.get(row.pid);
        if (
          known?.key === identityOf(row) &&
          now - known.readAt < this.timings.cwdTtlMs
        ) {
          return;
        }
        const [cwd, container] = await Promise.all([
          this.usage.cwd(row.pid),
          this.usage.container(row.pid),
        ]);
        this.places.set(row.pid, {
          key: identityOf(row),
          cwd,
          container,
          readAt: now,
        });
      }),
    );
    const alive = new Set(snapshot.rows.map((row) => row.pid));
    for (const pid of this.places.keys()) {
      if (!alive.has(pid)) {
        this.places.delete(pid);
      }
    }
    const placeOf = (row: ProcessRow): KnownPlace | null => {
      const known = this.places.get(row.pid);
      return known?.key === identityOf(row) ? known : null;
    };
    return {
      cwdOf: (row) => placeOf(row)?.cwd ?? null,
      containerOf: (row) => placeOf(row)?.container ?? null,
    };
  }
}
