import { Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type DeviceKind,
  FAMILY_OF,
  MEASURE_STEPS,
  MEASURED_IN,
  type MeasureStep,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  AgentFolder,
  DeviceStoredKind,
  MeasuredSize,
  RoomLeft,
  StorageOverview,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { LastMeasuresService } from "@repo/core/modules/device-storage/services/last-measures/last-measures.service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const FRESH_MS = 60_000;

const MEASURED_AGAIN_MS = 6 * 3_600_000;

const MEASURED_AT_ONCE = 2;

interface Measure<Size> {
  size: Size;
  at: number;
}

type FolderSize = Awaited<ReturnType<AgentFolder["measure"]>>;

@Injectable()
export class StorageOverviewService {
  private readonly sizes = new Map<DeviceKind, Measure<MeasuredSize>>();
  private readonly folders = new Map<string, Measure<FolderSize>>();
  private readonly unread = new Set<string>();
  private measuring: Promise<void> | null = null;
  private isMeasuringAll = false;
  private recalled: Promise<void> | null = null;
  private lastMeasure: number | null = null;

  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly shown: StorageChangesService,
    private readonly measures: LastMeasuresService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public async overview(): Promise<StorageOverview> {
    await this.recallOnce();
    const kinds = this.kinds.all().map((kind) => {
      const measured = this.sizes.get(kind.name) ?? null;
      return {
        kind: kind.name,
        family: FAMILY_OF[kind.name],
        size: measured?.size ?? null,
        measuredAt: measured?.at ?? null,
        isUnread: this.unread.has(kind.name),
        canRemove: kind.remove !== null,
      };
    });
    return {
      kinds,
      agents: this.kinds.agentFolders().map(({ agent }) => {
        const measured = this.folders.get(agent) ?? null;
        return {
          agent,
          path: measured?.size.path ?? null,
          bytes: measured?.size.bytes ?? null,
          measuredAt: measured?.at ?? null,
          isUnread: this.unread.has(agent),
        };
      }),
      totalBytes: kinds.reduce((sum, { size }) => sum + (size?.bytes ?? 0), 0),
      isMeasuring: this.measuring !== null,
    };
  }

  public measuredBytes(): number {
    return [...this.sizes.values()].reduce(
      (sum, { size }) => sum + size.bytes,
      0,
    );
  }

  public measureAgain(): void {
    if (!this.isFresh()) {
      void this.measure();
    }
  }

  public measure(): Promise<void> {
    if (this.measuring !== null && !this.isMeasuringAll) {
      const all = () => this.measure();
      return this.measuring.then(all, all);
    }
    return this.start(async () => {
      this.isMeasuringAll = true;
      await this.measureAll();
      this.lastMeasure = this.clock.now().getTime();
    });
  }

  public measureShort(needsAll: () => Promise<boolean>): Promise<void> {
    if (this.isFresh()) {
      return Promise.resolve();
    }
    return this.start(async () => {
      await this.recallOnce();
      await this.measureStep("files");
      if (this.hasOldMeasure() || (await needsAll())) {
        await this.measureStep("tables");
        await this.measureStep("walks");
      }
    });
  }

  public measured(): Promise<void> {
    return this.isFresh() ? Promise.resolve() : this.measure();
  }

  public roomUnder(maxBytes: number, kind: DeviceKind): RoomLeft {
    const measured = this.sizes.get(kind) ?? null;
    if (measured === null || this.lastMeasure === null) {
      void this.measure();
      return { bytes: 0, measuredAt: null };
    }
    return {
      bytes: Math.max(0, maxBytes - this.measuredBytes()),
      measuredAt: measured.at,
    };
  }

  public remeasure(name: DeviceKind): void {
    const kind = this.kinds.all().find((one) => one.name === name);
    if (kind !== undefined) {
      void this.measureKind(kind).then(() => {
        this.shown.changed("overview");
        this.shown.changed("items");
      });
    }
  }

  public listedAgain(): void {
    this.shown.changed("items");
  }

  private start(measure: () => Promise<void>): Promise<void> {
    if (this.measuring === null) {
      this.measuring = measure().finally(() => {
        this.measuring = null;
        this.isMeasuringAll = false;
        this.shown.changed("overview");
        this.shown.changed("items");
      });
      this.shown.changed("overview");
    }
    return this.measuring;
  }

  private hasOldMeasure(): boolean {
    const now = this.clock.now().getTime();
    return this.kinds.all().some(({ name }) => {
      const measured = this.sizes.get(name) ?? null;
      return (
        MEASURED_IN[name] !== "files" &&
        (measured === null || Math.abs(now - measured.at) >= MEASURED_AGAIN_MS)
      );
    });
  }

  private recallOnce(): Promise<void> {
    this.recalled ??= this.recall();
    return this.recalled;
  }

  private async recall(): Promise<void> {
    for (const { value, measuredAt } of await this.measures.sizes()) {
      if (value.type === "kind" && !this.sizes.has(value.kind)) {
        this.sizes.set(value.kind, { size: value.size, at: measuredAt });
      }
      if (value.type === "agent" && !this.folders.has(value.agent)) {
        const { path, bytes } = value;
        this.folders.set(value.agent, {
          size: { path, bytes },
          at: measuredAt,
        });
      }
    }
  }

  private isFresh(): boolean {
    return (
      this.lastMeasure !== null &&
      Math.abs(this.clock.now().getTime() - this.lastMeasure) < FRESH_MS
    );
  }

  private async measureAll(): Promise<void> {
    for (const step of MEASURE_STEPS) {
      await this.measureStep(step);
    }
    await inBatches(this.kinds.agentFolders(), {
      size: MEASURED_AT_ONCE,
      map: (folder) => this.measureFolder(folder),
    });
  }

  private async measureStep(step: MeasureStep): Promise<void> {
    await inBatches(
      this.kinds.all().filter(({ name }) => MEASURED_IN[name] === step),
      { size: MEASURED_AT_ONCE, map: (kind) => this.measureKind(kind) },
    );
    this.shown.changed("overview");
  }

  private async measureKind(kind: DeviceStoredKind): Promise<void> {
    try {
      const size = await kind.measure();
      const at = this.clock.now();
      this.sizes.set(kind.name, { size, at: at.getTime() });
      this.unread.delete(kind.name);
      await this.measures.keep({ type: "kind", kind: kind.name, size }, at);
    } catch (error) {
      this.unread.add(kind.name);
      this.logger.warn("a device kind could not be measured", {
        kind: kind.name,
        err: error,
      });
    }
  }

  private async measureFolder(folder: AgentFolder): Promise<void> {
    try {
      const size = await folder.measure();
      const at = this.clock.now();
      this.folders.set(folder.agent, { size, at: at.getTime() });
      this.unread.delete(folder.agent);
      await this.measures.keep(
        { type: "agent", agent: folder.agent, ...size },
        at,
      );
    } catch (error) {
      this.unread.add(folder.agent);
      this.logger.warn("the folder of an agent could not be measured", {
        agent: folder.agent,
        err: error,
      });
    }
  }
}
