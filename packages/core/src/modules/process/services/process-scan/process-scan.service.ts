import { Inject, Injectable } from "@nestjs/common";
import {
  expandTree,
  protectedProcesses,
  type ProcessTree,
} from "@repo/core/libs/process/process-tree";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { RegisteredProcess } from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { withGroupMembers } from "@repo/core/modules/process/adapters/process/process-table.mapper";
import {
  PROCESS_PORT,
  type ProcessPort,
} from "@repo/core/modules/process/adapters/process/process.port";
import { ProcessCleanupService } from "@repo/core/modules/process/services/process-cleanup/process-cleanup.service";
import type {
  ProcessRecord,
  ProcessSnapshot,
} from "@repo/core/modules/process/services/process-launch/process-launch.types";
import type { ReapOutcome } from "@repo/core/modules/process/services/process-reaper/process-reaper.service";

export interface ScannedProcess extends RegisteredProcess {
  groups: number[];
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
    private readonly cleanup: ProcessCleanupService,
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
        const expanded = expandTree({
          rows,
          tree: withGroupMembers({ rows, ...record }),
          protection,
        });
        record.groups = record.rootExited
          ? expanded.groups
          : [...new Set([record.tree.root.pid, ...expanded.groups])];
        if (expanded.rows.length === 0 && record.rootExited) {
          const { tree } = this.cleanup.adoptMarked(record, rows);
          if (tree.members.length > record.tree.members.length) {
            record.tree = tree;
          } else {
            result.gone.push(record.id);
          }
          result.changed = true;
        } else if (!isSameMembers(record.tree, expanded.tree)) {
          record.tree = expanded.tree;
          result.changed = true;
        }
      }
      return result;
    } catch (error) {
      this.logger.warn("process scan failed", { err: error });
      for (const record of records()) {
        const isExitHandled = !record.rootExited || record.adoptedAt !== null;
        if (record.reaping === null && isExitHandled) {
          record.groups = record.rootExited ? [] : [record.tree.root.pid];
        }
      }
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
    try {
      const tree = withGroupMembers({
        rows: await this.port.readTable(),
        tree: record.tree,
        groups: [record.tree.root.pid],
      });
      if (tree.members.length === record.tree.members.length) {
        return false;
      }
      record.tree = tree;
      return true;
    } catch (error) {
      this.logger.warn("process scan failed", { err: error });
      return false;
    }
  }
}
