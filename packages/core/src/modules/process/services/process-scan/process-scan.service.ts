import { Inject, Injectable } from "@nestjs/common";
import {
  expandTree,
  protectedProcesses,
  type ProcessIdentity,
  type ProcessTree,
} from "@repo/core/libs/process/process-tree";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  PROCESS_PORT,
  type ProcessPort,
} from "@repo/core/modules/process/adapters/process/process.port";
import type {
  ProcessRecord,
  ProcessSnapshot,
} from "@repo/core/modules/process/services/process-launch/process-launch.types";
import type { ReapOutcome } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";

export interface ScannedProcess {
  id: string;
  tree: ProcessTree;
  rootExited: boolean;
  adoptedAt: number | null;
  reaping: Promise<ReapOutcome> | null;
}

export interface ScanResult {
  gone: string[];
  changed: boolean;
}

const START_READ_ATTEMPTS = 3;
const TABLE_CLOCK_LAG_SECONDS = 1;

const NOTHING_CHANGED: ScanResult = { gone: [], changed: false };

function isSameMembers(a: ProcessTree, b: ProcessTree): boolean {
  if (a.members.length !== b.members.length) {
    return false;
  }
  const known = new Set(a.members.map((member) => member.pid));
  return b.members.every((member) => known.has(member.pid));
}

@Injectable()
export class ProcessScanService {
  private logicalTime = 0;

  public constructor(
    @Inject(PROCESS_PORT) private readonly port: ProcessPort,
    private readonly logger: LoggingService,
  ) {}

  public nextLogicalTime(): number {
    this.logicalTime += 1;
    return this.logicalTime;
  }

  public markAdopted(record: ProcessRecord): void {
    record.adoptedAt = this.nextLogicalTime();
  }

  public async scan(
    records: () => Iterable<ScannedProcess>,
  ): Promise<ScanResult> {
    const readAt = this.nextLogicalTime();
    try {
      const rows = await this.port.readTable();
      const protection = protectedProcesses(rows, this.port.selfPid());
      const result: ScanResult = { gone: [], changed: false };
      for (const record of records()) {
        if (
          record.reaping !== null ||
          (record.rootExited &&
            (record.adoptedAt === null || record.adoptedAt >= readAt))
        ) {
          continue;
        }
        const expanded = expandTree({ rows, tree: record.tree, protection });
        if (expanded.rows.length === 0 && record.rootExited) {
          result.gone.push(record.id);
          result.changed = true;
        } else if (!isSameMembers(record.tree, expanded.tree)) {
          record.tree = expanded.tree;
          result.changed = true;
        }
      }
      return result;
    } catch (error) {
      this.logger.warn("process scan failed", { err: error });
      return NOTHING_CHANGED;
    }
  }

  public async snapshot(
    records: Iterable<ProcessRecord>,
  ): Promise<ProcessSnapshot> {
    const rows = await this.port.readTable();
    const protection = protectedProcesses(rows, this.port.selfPid());
    return {
      rows: rows.filter((row) => !row.isZombie),
      owned: [...records].map(({ owner, tree }) => ({
        owner,
        members: expandTree({ rows, tree, protection }).rows.map((row) => ({
          pid: row.pid,
          startedAtSeconds: row.startedAtSeconds,
        })),
      })),
    };
  }

  public async readStart({
    pid,
    spawnedAt,
    pollMs,
  }: {
    pid: number;
    spawnedAt: number;
    pollMs: number;
  }): Promise<number | null> {
    for (let attempt = 0; attempt < START_READ_ATTEMPTS; attempt += 1) {
      try {
        const rows = await this.port.readTable();
        return (
          rows.find((row) => row.pid === pid)?.startedAtSeconds ??
          spawnedAt - TABLE_CLOCK_LAG_SECONDS
        );
      } catch {
        await new Promise((resolve) => {
          setTimeout(resolve, pollMs);
        });
      }
    }
    return null;
  }

  public async adoptExitedGroup(record: ScannedProcess): Promise<boolean> {
    if (record.reaping !== null) {
      return false;
    }
    const { root } = record.tree;
    const group = await this.groupOf(root);
    const known = new Set(record.tree.members.map((member) => member.pid));
    const stayed = group.filter((member) => !known.has(member.pid));
    if (stayed.length === 0) {
      return false;
    }
    record.tree = { root, members: [...record.tree.members, ...stayed] };
    return true;
  }

  private async groupOf(root: ProcessIdentity): Promise<ProcessIdentity[]> {
    try {
      const rows = await this.port.readTable();
      return rows
        .filter(
          (row) =>
            row.pgid === root.pid &&
            row.pid !== root.pid &&
            !row.isZombie &&
            row.startedAtSeconds >= root.startedAtSeconds,
        )
        .map((row) => ({
          pid: row.pid,
          startedAtSeconds: row.startedAtSeconds,
        }));
    } catch (error) {
      this.logger.warn("process scan failed", { err: error });
      return [];
    }
  }
}
