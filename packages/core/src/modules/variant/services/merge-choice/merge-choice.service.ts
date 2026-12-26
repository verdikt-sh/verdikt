import { Injectable } from "@nestjs/common";
import {
  FlowService,
  type OpenVersionChoice,
  type VersionChoice,
  type VersionChoiceOutcome,
  type VersionWritten,
} from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { VariantPlaceDomainService } from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { MergeNoteService } from "@repo/core/modules/variant/services/merge-note/merge-note.service";
import { UnmarkedConflictService } from "@repo/core/modules/variant/services/unmarked-conflict/unmarked-conflict.service";
import {
  VariantWorkFailed,
  VariantWorkService,
} from "@repo/core/modules/variant/services/variant-work/variant-work.service";

@Injectable()
export class MergeChoiceService {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly flows: FlowService,
    private readonly git: GitService,
    private readonly work: VariantWorkService,
    private readonly places: VariantPlaceDomainService,
    private readonly notes: MergeNoteService,
    private readonly unmarked: UnmarkedConflictService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public choose(asked: VersionChoice): Promise<VersionChoiceOutcome> {
    const { runId, version } = asked;
    return this.notes.queued(runId, () =>
      this.flows.chooseVersion(asked, async (choice) => {
        if (version === "as-is") {
          return "written";
        }
        try {
          return await this.written(choice, version);
        } catch (error) {
          this.logger.error("the version chosen for a file was not written", {
            runId,
            lane: choice.lane,
            err: error,
          });
          return "failed";
        }
      }),
    );
  }

  private async written(
    { taskId, seq, place, lane, before, conflict }: OpenVersionChoice,
    version: "before" | "lane",
  ): Promise<VersionWritten> {
    const workspace = await this.work.workspaceOf(taskId);
    if (workspace === null) {
      return VariantWorkFailed.because("The task has no worktree.");
    }
    const root = workspace.worktree;
    const step = this.places.stepOf({ worktree: root, taskId }, place);
    const noted = await this.notes.of({ step, seq });
    const theirs = await this.git.commitOf({
      root,
      revision: this.places.refOf(step, lane),
    });
    const now = await this.work.snapshot(root, {
      parent: noted ?? before,
      name: "choose a version",
    });
    const [read] = await this.unmarked.withEdits(root, {
      unmarked: [conflict],
      now,
      noted,
      before,
      theirs,
    });
    if (!conflict.edited && read?.edited === true) {
      return "edited";
    }
    const from = version === "before" ? before : theirs;
    const tree =
      from === null
        ? null
        : await this.git.takePaths({
            root,
            tree: now,
            from,
            paths: [conflict.path],
          });
    const to =
      tree === null
        ? null
        : await this.git.commitTree({
            root,
            tree,
            parent: now,
            message: "Verdikt lane merge: a chosen version",
          });
    if (to === null) {
      return VariantWorkFailed.because("Git could not read the version.");
    }
    await this.notes.noteChoice({ step, seq }, { from: now, to, noted });
    if (await this.git.writeTree({ root, from: now, to })) {
      return "written";
    }
    if (noted !== null) {
      await this.notes.notedAgain({ step, seq }, noted);
    }
    return VariantWorkFailed.because("Git could not write the version.");
  }
}
