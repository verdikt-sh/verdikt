import { sep } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import {
  expandTree,
  isSameProcess,
  orphanParents,
  PROCESS_MARKER,
  protectedProcesses,
  type ProcessIdentity,
  type ProcessRow,
  type ProcessTree,
  type ProtectedProcesses,
} from "@repo/core/libs/process/process-tree";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type ProcessIntent,
  PROCESS_REGISTRY_PORT,
  type ProcessRegistryPort,
  type ProcessRegistryState,
  type RegisteredProcess,
  type SuspectProcess,
} from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import { withGroupMembers } from "@repo/core/modules/process/adapters/process/process-table.mapper";
import {
  PROCESS_PORT,
  type ProcessPort,
} from "@repo/core/modules/process/adapters/process/process.port";
import { BOOT_TIME_TOLERANCE_SECONDS } from "@repo/core/modules/process/services/process-launch/process-launch.config";
import {
  ProcessReaperService,
  type ReapOptions,
  type ReapResult,
} from "@repo/core/modules/process/services/process-reaper/process-reaper.service";

export interface CleanupInput {
  processes: RegisteredProcess[];
  intents: ProcessIntent[];
  suspects: SuspectProcess[];
  reap: ReapOptions;
}

export interface CleanupResult {
  unconfirmed: RegisteredProcess[];
  intents: ProcessIntent[];
  suspects: SuspectProcess[];
}

const ROOT_DIRECTORY = "/";
const ESCAPEE_READ_ATTEMPTS = 3;

@Injectable()
export class ProcessCleanupService {
  public constructor(
    @Inject(PROCESS_PORT) private readonly port: ProcessPort,
    @Inject(PROCESS_REGISTRY_PORT)
    private readonly registry: ProcessRegistryPort,
    private readonly reaper: ProcessReaperService,
    private readonly logger: LoggingService,
  ) {}

  public previousRegistry(): ProcessRegistryState | null {
    const { state, problem } = this.registry.read();
    if (problem !== null) {
      this.logger.warn("process registry could not be read", {
        reason: problem,
      });
    }
    if (
      state === null ||
      Math.abs(state.bootTimeSeconds - this.port.bootTimeSeconds()) <=
        BOOT_TIME_TOLERANCE_SECONDS
    ) {
      return state;
    }
    return { ...state, processes: [], intents: [], suspects: [] };
  }

  public async clean(input: CleanupInput): Promise<CleanupResult> {
    if (
      input.processes.length + input.intents.length + input.suspects.length ===
      0
    ) {
      return { unconfirmed: [], intents: [], suspects: [] };
    }
    let rows: ProcessRow[];
    try {
      rows = await this.port.readTable();
    } catch (error) {
      this.logger.warn("process cleanup could not read the process table", {
        err: error,
      });
      return {
        unconfirmed: input.processes,
        intents: input.intents,
        suspects: input.suspects,
      };
    }
    const protection = protectedProcesses(rows, this.port.selfPid());
    const proven = this.addMarkerProof({
      rows,
      processes: input.processes,
      intents: input.intents,
      protection,
    });
    const unconfirmed: RegisteredProcess[] = [];
    await Promise.all(
      proven.map(async (entry) => {
        const { outcome, tree } = await this.reaper.reap(
          entry.tree,
          input.reap,
        );
        if (outcome === "unconfirmed") {
          unconfirmed.push({ ...entry, tree });
          this.logger.warn("process cleanup could not confirm a process gone", {
            id: entry.id,
            pid: tree.root.pid,
          });
        } else if (outcome === "killed") {
          this.logger.info("process cleanup stopped a leftover process", {
            id: entry.id,
            pid: tree.root.pid,
            members: tree.members.length,
          });
        }
      }),
    );
    return {
      unconfirmed,
      intents: [],
      suspects: await this.reviewSuspects({
        input,
        proven,
        rowsBefore: rows,
        protection,
      }),
    };
  }

  public async reapWithEscapees(
    entry: RegisteredProcess & { groups: number[] },
    options: ReapOptions,
  ): Promise<ReapResult> {
    const found = await this.withEscapees(entry, options.pollMs);
    const reaped = await this.reaper.reap(found ?? entry.tree, options);
    return found === null ? { ...reaped, outcome: "unconfirmed" } : reaped;
  }

  public adoptMarked(
    entry: RegisteredProcess,
    rows: readonly ProcessRow[],
  ): RegisteredProcess {
    const protection = protectedProcesses(rows, this.port.selfPid());
    const parents = orphanParents(protection, this.port.selfPid());
    const [adopted] = this.addMarkerProof({
      rows: rows.filter((row) => parents.has(row.ppid)),
      processes: [entry],
      intents: [],
      protection,
    });
    return adopted ?? entry;
  }

  private async withEscapees(
    entry: RegisteredProcess & { groups: number[] },
    pollMs: number,
  ): Promise<ProcessTree | null> {
    for (let attempt = 1; attempt <= ESCAPEE_READ_ATTEMPTS; attempt += 1) {
      try {
        const rows = await this.port.readTable();
        const { tree } = this.adoptMarked(entry, rows);
        return withGroupMembers({ rows, tree, groups: entry.groups });
      } catch (error) {
        this.logger.warn("process escapees could not be looked for", {
          id: entry.id,
          attempt,
          err: error,
        });
      }
      if (attempt < ESCAPEE_READ_ATTEMPTS) {
        await new Promise((resolve) => {
          setTimeout(resolve, pollMs);
        });
      }
    }
    return null;
  }

  private addMarkerProof({
    rows,
    processes,
    intents,
    protection,
  }: {
    rows: readonly ProcessRow[];
    processes: readonly RegisteredProcess[];
    intents: readonly ProcessIntent[];
    protection: ProtectedProcesses;
  }): RegisteredProcess[] {
    const marked = this.markedRows({
      rows,
      ids: new Set([...processes, ...intents].map((entry) => entry.id)),
      since: intents.length > 0 ? 0 : earliestStart(processes),
      protection,
    });
    const found = (id: string): ProcessRow[] => marked.get(id) ?? [];
    return [
      ...processes.map((entry) => ({
        ...entry,
        tree: {
          root: entry.tree.root,
          members: [
            ...entry.tree.members,
            ...found(entry.id)
              .filter(
                (row) =>
                  row.startedAtSeconds >= entry.tree.root.startedAtSeconds,
              )
              .map((row) => identityOf(row)),
          ],
        },
      })),
      ...intents.flatMap((intent) => intentTree(intent, found(intent.id))),
    ];
  }

  private markedRows({
    rows,
    ids,
    since,
    protection,
  }: {
    rows: readonly ProcessRow[];
    ids: ReadonlySet<string>;
    since: number;
    protection: ProtectedProcesses;
  }): Map<string, ProcessRow[]> {
    const marked = new Map<string, ProcessRow[]>();
    if (ids.size === 0) {
      return marked;
    }
    for (const row of rows) {
      if (
        row.isZombie ||
        row.startedAtSeconds < since ||
        protection.pids.has(row.pid)
      ) {
        continue;
      }
      const { marker, cwd } = this.port.inspect(row.pid, PROCESS_MARKER);
      if (marker !== null && ids.has(marker) && cwd !== ROOT_DIRECTORY) {
        marked.set(marker, [...(marked.get(marker) ?? []), row]);
      }
    }
    return marked;
  }

  private async reviewSuspects({
    input,
    proven,
    rowsBefore,
    protection,
  }: {
    input: CleanupInput;
    proven: readonly RegisteredProcess[];
    rowsBefore: readonly ProcessRow[];
    protection: ProtectedProcesses;
  }): Promise<SuspectProcess[]> {
    const rows = await this.port.readTable().catch(() => rowsBefore);
    const known: SuspectProcess[] = [];
    for (const suspect of input.suspects) {
      const row = rows.find((entry) => entry.pid === suspect.pid);
      if (row !== undefined && !row.isZombie && isSameProcess(row, suspect)) {
        known.push(suspect);
        this.logger.info("orphan process still running", {
          pid: suspect.pid,
          cwd: suspect.cwd,
        });
      }
    }
    const fresh = this.findSuspects({
      rows,
      processes: proven,
      known,
      protection,
    });
    return [...known, ...fresh];
  }

  private findSuspects({
    rows,
    processes,
    known,
    protection,
  }: {
    rows: readonly ProcessRow[];
    processes: readonly RegisteredProcess[];
    known: readonly SuspectProcess[];
    protection: ProtectedProcesses;
  }): SuspectProcess[] {
    if (processes.length === 0) {
      return [];
    }
    const knownPids = new Set(known.map((suspect) => suspect.pid));
    const memberPids = new Set(
      processes.flatMap((entry) =>
        expandTree({ rows, tree: entry.tree, protection }).rows.map(
          (row) => row.pid,
        ),
      ),
    );
    const earliest = earliestStart(processes);
    const parents = orphanParents(protection, this.port.selfPid());
    const suspects: SuspectProcess[] = [];
    for (const row of rows) {
      if (
        !parents.has(row.ppid) ||
        row.isZombie ||
        row.startedAtSeconds < earliest ||
        protection.pids.has(row.pid) ||
        knownPids.has(row.pid) ||
        memberPids.has(row.pid)
      ) {
        continue;
      }
      const { cwd, command } = this.port.inspect(row.pid, PROCESS_MARKER);
      if (
        cwd !== null &&
        processes.some(
          (entry) =>
            row.startedAtSeconds >= entry.tree.root.startedAtSeconds &&
            isInside(cwd, entry.cwd),
        )
      ) {
        suspects.push({
          pid: row.pid,
          startedAtSeconds: row.startedAtSeconds,
          command,
          cwd,
        });
        this.logger.warn("orphan process suspected", {
          pid: row.pid,
          ppid: row.ppid,
          command,
          startedAt: new Date(row.startedAtSeconds * 1000).toISOString(),
          cwd,
        });
      }
    }
    return suspects;
  }
}

function intentTree(
  intent: ProcessIntent,
  found: readonly ProcessRow[],
): RegisteredProcess[] {
  const root = rootOf(found);
  return root === null
    ? []
    : [
        {
          ...intent,
          tree: {
            root: identityOf(root),
            members: found
              .filter((row) => row !== root)
              .map((row) => identityOf(row)),
          },
        },
      ];
}

function rootOf(rows: readonly ProcessRow[]): ProcessRow | null {
  const pids = new Set(rows.map((row) => row.pid));
  const tops = rows.filter((row) => !pids.has(row.ppid));
  return (tops.length === 0 ? rows : tops).reduce<ProcessRow | null>(
    (earliest, row) =>
      earliest === null || row.startedAtSeconds < earliest.startedAtSeconds
        ? row
        : earliest,
    null,
  );
}

function identityOf({ pid, startedAtSeconds }: ProcessRow): ProcessIdentity {
  return { pid, startedAtSeconds };
}

function earliestStart(processes: readonly RegisteredProcess[]): number {
  return Math.min(
    ...processes.map((entry) => entry.tree.root.startedAtSeconds),
  );
}

function isInside(path: string, directory: string): boolean {
  if (directory === ROOT_DIRECTORY) {
    return false;
  }
  return path === directory || path.startsWith(`${directory}${sep}`);
}
