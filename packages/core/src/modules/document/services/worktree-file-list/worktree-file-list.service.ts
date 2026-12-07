import { Injectable, type OnModuleInit } from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import {
  type VersionedChange,
  VersionedStream,
} from "@repo/core/libs/async/versioned-stream";
import type { WorktreeFileListResponseDto } from "@repo/core/modules/document/queries/list-worktree-files/list-worktree-files.response.dto";
import {
  type TaskRescanHandler,
  TaskFolderSignalService,
} from "@repo/core/modules/document/services/task-folder-signal/task-folder-signal.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type WorktreeFileListing,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface WatchWorktreeFilesInput {
  taskId: string;
  after: number;
}

export interface WatchWorktreeFilesOptions {
  signal?: AbortSignal | undefined;
}

type ListOutcome = "listed" | "unready" | "failed";

interface Scanned {
  outcome: ListOutcome;
  listing: WorktreeFileListing | null;
}

interface Listed {
  taskId: string;
  viewers: number;
  files: VersionedStream<WorktreeFileListing>;
  scans: CoalescedRun;
  outcome: ListOutcome | null;
}

const MAX_UNVIEWED_LISTS = 8;
const NO_FILES: WorktreeFileListing = { files: [], truncated: false };
const NOT_READY: WorktreeFileListResponseDto = {
  files: [],
  truncated: false,
  next: 0,
};

function sameListing(
  shown: WorktreeFileListing,
  listing: WorktreeFileListing,
): boolean {
  return (
    shown.truncated === listing.truncated &&
    shown.files.length === listing.files.length &&
    shown.files.every((file, index) => file === listing.files[index])
  );
}

function responseOf({
  value,
  next,
}: VersionedChange<WorktreeFileListing>): WorktreeFileListResponseDto {
  return { files: value.files, truncated: value.truncated, next };
}

@Injectable()
export class WorktreeFileListService
  implements TaskRescanHandler, OnModuleInit
{
  private readonly listed = new Map<string, Listed>();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly signals: TaskFolderSignalService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "document" });
  }

  public onModuleInit(): void {
    this.signals.handleOnAndOff(this);
  }

  public async listFiles(taskId: string): Promise<WorktreeFileListResponseDto> {
    const listed = this.use(taskId);
    const known = listed.files.latest;
    if (known !== null) {
      this.signals.runBehind(() => listed.scans.run());
      return responseOf(known);
    }
    await listed.scans.run();
    const scanned = listed.files.latest;
    if (scanned !== null) {
      return responseOf(scanned);
    }
    if (listed.outcome === "failed") {
      throw new Error("the files of the worktree could not be listed");
    }
    return NOT_READY;
  }

  public async *watchFiles(
    { taskId, after }: WatchWorktreeFilesInput,
    { signal }: WatchWorktreeFilesOptions,
  ): AsyncGenerator<WorktreeFileListResponseDto> {
    const listed = this.use(taskId);
    listed.viewers += 1;
    this.signals.runBehind(() => listed.scans.run());
    try {
      for await (const change of listed.files.changes({ after, signal })) {
        yield responseOf(change);
      }
    } finally {
      listed.viewers -= 1;
      this.evict();
    }
  }

  public async rescan(taskId: string): Promise<void> {
    await this.listed.get(taskId)?.scans.run();
  }

  private use(taskId: string): Listed {
    const listed = this.listed.get(taskId) ?? this.unlisted(taskId);
    this.listed.delete(taskId);
    this.listed.set(taskId, listed);
    this.evict();
    return listed;
  }

  private unlisted(taskId: string): Listed {
    const listed: Listed = {
      taskId,
      viewers: 0,
      files: new VersionedStream({ same: sameListing }),
      scans: new CoalescedRun(() => this.scanAndRecord(listed)),
      outcome: null,
    };
    return listed;
  }

  private async scanAndRecord(listed: Listed): Promise<void> {
    this.record(listed, await this.scan(listed.taskId));
  }

  private evict(): void {
    const unviewed = [...this.listed.values()].filter(
      (listed) => listed.viewers === 0,
    );
    for (const listed of unviewed.slice(
      0,
      Math.max(0, unviewed.length - MAX_UNVIEWED_LISTS),
    )) {
      this.listed.delete(listed.taskId);
    }
  }

  private record(listed: Listed, { outcome, listing }: Scanned): void {
    listed.outcome = outcome;
    if (listing !== null) {
      listed.files.publish(listing);
    } else if (outcome === "unready" && listed.files.latest !== null) {
      listed.files.publish(NO_FILES);
    }
  }

  private async scan(taskId: string): Promise<Scanned> {
    try {
      const listing = await this.worktrees.listFiles(taskId);
      if (listing !== null) {
        return { outcome: "listed", listing };
      }
      if ((await this.worktrees.placeOf(taskId)) === null) {
        return { outcome: "unready", listing: null };
      }
      this.logger.warn("the files of a worktree could not be listed");
    } catch (error) {
      this.logger.error("the files of a worktree could not be listed", {
        err: error,
      });
    }
    return { outcome: "failed", listing: null };
  }
}
