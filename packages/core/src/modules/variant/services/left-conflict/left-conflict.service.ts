import { Injectable } from "@nestjs/common";
import {
  FlowService,
  type TaskLeftConflict,
} from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ConflictMarkerDomainService } from "@repo/core/modules/variant/domain/services/conflict-marker/conflict-marker.domain-service";
import { VariantPlaceDomainService } from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import {
  type MergeOver,
  MergeNoteService,
} from "@repo/core/modules/variant/services/merge-note/merge-note.service";
import { VariantWorkService } from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import {
  type UncommittedConflict,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface LeftConflictView {
  files: string[];
  restorable: boolean;
}

export interface MergePutBack {
  outcome: "put-back" | "playing" | "failed";
  kept: UncommittedConflict | null;
}

interface NotedMerge {
  merge: MergeOver;
  wrote: string;
}

interface LeftConflictRead {
  files: string[];
  noted: NotedMerge | null;
}

const FAILED: MergePutBack = { outcome: "failed", kept: null };

const PLAYING: MergePutBack = { outcome: "playing", kept: null };

const CONFLICT_FILE_MAX_BYTES = 16 * 1024 * 1024;

@Injectable()
export class LeftConflictService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly work: VariantWorkService,
    private readonly places: VariantPlaceDomainService,
    private readonly markers: ConflictMarkerDomainService,
    private readonly notes: MergeNoteService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public async of(taskId: string): Promise<LeftConflictView | null> {
    const read = await this.read(taskId);
    return read === null
      ? null
      : { files: read.files, restorable: read.noted !== null };
  }

  public async putBack(taskId: string): Promise<MergePutBack> {
    try {
      const runId = (await this.read(taskId))?.noted?.merge.runId ?? null;
      const inTurn = (): Promise<MergePutBack | null> =>
        this.flows.whileNothingPlays({ taskId, runId }, () =>
          this.puts(taskId),
        );
      const answer =
        runId === null
          ? await inTurn()
          : await this.notes.queued(runId, inTurn);
      return answer ?? PLAYING;
    } catch (error) {
      this.logger.error("the files of a merge could not be put back", {
        taskId,
        err: error,
      });
      return FAILED;
    }
  }

  private async puts(taskId: string): Promise<MergePutBack> {
    const undone = new Set<string>();
    let kept: UncommittedConflict | null = null;
    let read = await this.read(taskId);
    if (read?.noted === null) {
      return FAILED;
    }
    while (read !== null && read.noted !== null) {
      const { merge, wrote } = read.noted;
      if (undone.has(wrote)) {
        break;
      }
      const back = await this.worktrees.undoWrite({ taskId, wrote });
      if (back.kind === "failed") {
        return FAILED;
      }
      undone.add(wrote);
      kept ??= back.conflict;
      await this.notes.dropped(merge);
      read = await this.read(taskId);
    }
    return { outcome: "put-back", kept };
  }

  private async read(taskId: string): Promise<LeftConflictRead | null> {
    const conflicts = await this.flows.leftConflicts(taskId);
    const workspace =
      conflicts.length === 0 ? null : await this.work.workspaceOf(taskId);
    if (workspace === null) {
      return null;
    }
    const task = { taskId, worktree: workspace.worktree };
    const marked = await this.withMarkers(taskId, [
      ...new Set(conflicts.flatMap(({ paths }) => paths)),
    ]);
    const held: TaskLeftConflict[] = [];
    const files = new Set(marked);
    for (const conflict of conflicts) {
      const unchosen = await this.unchosenOf(conflict, task);
      for (const name of unchosen) {
        files.add(name);
      }
      if (
        unchosen.length > 0 ||
        conflict.paths.some((path) => marked.includes(path))
      ) {
        held.push(conflict);
      }
    }
    return files.size === 0
      ? null
      : { files: [...files], noted: await this.notedOf(held, task) };
  }

  private async unchosenOf(
    { unmarked, place, seq, latest, playedSince }: TaskLeftConflict,
    task: { taskId: string; worktree: string },
  ): Promise<string[]> {
    if (unmarked.length === 0 || place === null || !latest || playedSince) {
      return [];
    }
    const kept = await this.notes.asWritten(
      { step: this.places.stepOf(task, place), seq },
      unmarked.flatMap(({ paths }) => paths),
    );
    return unmarked
      .filter(({ paths }) => paths.every((path) => kept.has(path)))
      .flatMap(({ names }) => names);
  }

  private async withMarkers(
    taskId: string,
    paths: string[],
  ): Promise<string[]> {
    const read = await this.worktrees.probeFiles(taskId, {
      paths,
      sniffBytes: CONFLICT_FILE_MAX_BYTES,
    });
    return paths.filter(
      (_, index) => this.markers.hunksIn(read[index] ?? null) > 0,
    );
  }

  private async notedOf(
    conflicts: readonly TaskLeftConflict[],
    task: { taskId: string; worktree: string },
  ): Promise<NotedMerge | null> {
    for (const conflict of conflicts) {
      const { place, runId, seq, lanes } = conflict;
      if (place !== null && conflict.latest && !conflict.playedSince) {
        const step = this.places.stepOf(task, place);
        const wrote = await this.notes.of({ step, seq });
        if (wrote !== null) {
          return { merge: { step, seq, runId, lanes }, wrote };
        }
      }
    }
    return null;
  }
}
