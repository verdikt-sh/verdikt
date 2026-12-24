import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { FlowMergeCheckEvent } from "@repo/core/modules/flow/domain/flow-run/flow-merge-check.event";
import {
  FlowMergeRequestedEvent,
  type LaneMergeOutcome,
  type MergeReport,
} from "@repo/core/modules/flow/domain/flow-run/flow-merge-requested.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { VariantPlaceDomainService } from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import {
  type StepWork,
  VariantWorkFailed,
  VariantWorkService,
} from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { variantDocumentsOf } from "@repo/server-contract/document-path";

type MergeRequest = FlowMergeRequestedEvent["props"];

type MergeCheck = FlowMergeCheckEvent["props"];

interface MergeFrom {
  props: MergeRequest;
  start: string;
  checked: LaneMergeOutcome[];
  commit: string;
  now: string;
}

interface LeftOutLane {
  ref: string;
  leftOut: string;
  now: string;
  before: string;
}

const CONFLICT_FILE_MAX_BYTES = 16 * 1024 * 1024;

const CONFLICT_MARKER = "<<<<<<<";

const GIT_FAILED: MergeReport = { checked: [], commit: null, failure: "git" };

@EventsHandler(FlowMergeRequestedEvent, FlowMergeCheckEvent)
@Injectable()
export class LaneMergeService implements IEventHandler<
  FlowMergeRequestedEvent | FlowMergeCheckEvent
> {
  private readonly logger: LoggerPort;
  private readonly queue = new KeyedQueue();

  public constructor(
    private readonly flows: FlowService,
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly work: VariantWorkService,
    private readonly places: VariantPlaceDomainService,
    private readonly artifacts: VariantArtifactsService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public handle(
    event: FlowMergeRequestedEvent | FlowMergeCheckEvent,
  ): Promise<void> {
    return this.queue.run(event.props.runId, () =>
      this.mergedAndReported(event),
    );
  }

  private async mergedAndReported(
    event: FlowMergeRequestedEvent | FlowMergeCheckEvent,
  ): Promise<void> {
    const { runId, taskId, seq, laneSeqs } = event.props;
    const outcome = await (
      event instanceof FlowMergeCheckEvent
        ? this.checked(event.props)
        : this.merged(event.props)
    ).catch((error: unknown): MergeReport => {
      this.logger.warn("the lanes of a step could not be merged", {
        runId,
        seq,
        err: error,
        reason: error instanceof VariantWorkFailed ? error.message : null,
      });
      return GIT_FAILED;
    });
    await this.flows.lanesMerged({ runId, seq, outcome });
    if (
      outcome.failure === null &&
      outcome.checked.every((lane) => lane.outcome !== "conflict")
    ) {
      await this.lanesRemoved({ taskId, runId, seqs: laneSeqs }).catch(
        (error: unknown) => {
          this.logger.warn("the lanes of a merged step stayed", {
            runId,
            seq,
            err: error,
          });
        },
      );
      await this.mergeRefsDropped(event.props);
    }
  }

  private async lanesRemoved(
    lanes: Parameters<WorktreeService["removeLanesOfSteps"]>[0],
  ): Promise<void> {
    await this.flows.endLaneSessions(lanes);
    await this.worktrees.removeLanesOfSteps(lanes);
  }

  private async merged(props: MergeRequest): Promise<MergeReport> {
    const work = await this.workOf(props);
    if (work === null || props.start === null) {
      return GIT_FAILED;
    }
    const { worktree } = work.workspace;
    const head =
      (await this.git.head(worktree)) ??
      VariantWorkFailed.because("Git could not read the task's HEAD.");
    const now = await this.beforeMerge(work, {
      ref: this.places.mergeRef(work.step, {
        seq: props.seq,
        lane: null,
        attempt: props.attempt,
      }),
      snapshot: () =>
        this.work.snapshot(worktree, { parent: head, name: "merge" }),
    });
    return this.mergedFrom(work, {
      props,
      start: props.start,
      checked: [],
      commit: now,
      now,
    });
  }

  private async checked(props: MergeCheck): Promise<MergeReport> {
    const work = await this.workOf(props);
    const index = props.report.checked.findIndex(
      (lane) => lane.lane === props.lane && lane.outcome === "conflict",
    );
    const lane = props.report.checked[index] ?? null;
    if (work === null || props.start === null || lane?.outcome !== "conflict") {
      return GIT_FAILED;
    }
    const root = work.workspace.worktree;
    const ref = this.places.mergeRef(work.step, {
      seq: props.seq,
      lane: lane.lane,
      attempt: props.attempt,
    });
    const now =
      (await this.git.commitOf({ root, revision: ref })) ??
      (await this.work.snapshot(root, {
        parent: lane.before,
        name: `resolve ${lane.lane}`,
      }));
    const conflict = { paths: lane.paths, hunks: lane.hunks };
    const before = props.report.checked.slice(0, index);
    if (props.leaves) {
      await this.work.reffed(root, { ref, commit: now });
      const files = await this.withoutLane(work, {
        ref,
        leftOut: this.places.leftOutRef(work.step, {
          seq: props.seq,
          lane: lane.lane,
        }),
        now,
        before: lane.before,
      });
      return this.mergedFrom(work, {
        props,
        start: props.start,
        checked: [
          ...before,
          { lane: lane.lane, outcome: "left-out", conflict },
        ],
        commit: files,
        now: files,
      });
    }
    const hunks = await this.hunksOf(root, { commit: now, paths: lane.paths });
    if (hunks > 0) {
      return {
        checked: [...before, { ...lane, hunks }],
        commit: null,
        failure: null,
      };
    }
    await this.work.reffed(root, { ref, commit: now });
    return this.mergedFrom(work, {
      props,
      start: props.start,
      checked: [...before, { lane: lane.lane, outcome: "merged", conflict }],
      commit: now,
      now,
    });
  }

  private async withoutLane(
    work: StepWork,
    { ref, leftOut, now, before }: LeftOutLane,
  ): Promise<string> {
    const root = work.workspace.worktree;
    if ((await this.git.commitOf({ root, revision: leftOut })) !== null) {
      return now;
    }
    await this.written(root, { from: now, to: before });
    await this.work.reffed(root, { ref, commit: before });
    await this.work.reffed(root, { ref: leftOut, commit: before });
    return before;
  }

  private async mergeRefsDropped(props: MergeRequest): Promise<void> {
    const work = await this.workOf(props);
    if (work === null) {
      return;
    }
    const refs = this.places.mergeRefs(work.step, {
      seq: props.seq,
      lanes: props.lanes.map(({ place }) => place.slug),
    });
    for (const ref of refs) {
      if (
        !(await this.git.deleteRefs({
          root: work.workspace.worktree,
          prefix: ref,
        }))
      ) {
        this.logger.warn("the start of a merge stayed", {
          runId: props.runId,
          ref,
        });
      }
    }
  }

  private workOf(props: MergeRequest): Promise<StepWork | null> {
    const first = props.lanes[0] ?? null;
    return first === null
      ? Promise.resolve(null)
      : this.work.workOf(props, first.place);
  }

  private async mergedFrom(
    work: StepWork,
    from: MergeFrom,
  ): Promise<MergeReport> {
    const root = work.workspace.worktree;
    const { props, start, now } = from;
    const checked = [...from.checked];
    let commit = from.commit;
    for (const { place, merges } of props.lanes.slice(checked.length)) {
      const lane = place.slug;
      const theirs = merges
        ? await this.git.commitOf({
            root,
            revision: this.places.refOf(work.step, lane),
          })
        : null;
      if (theirs === null) {
        checked.push({ lane, outcome: "left-out", conflict: null });
        continue;
      }
      const merge = await this.git.mergeTrees({
        root,
        base: start,
        ours: commit,
        theirs,
      });
      if (merge.kind === "failed") {
        VariantWorkFailed.because("Git could not merge a lane.");
      }
      const next = await this.committed(root, {
        tree: merge.tree,
        parent: commit,
        lane,
      });
      if (merge.kind === "conflict") {
        const hunks = await this.hunksOf(root, {
          commit: next,
          paths: merge.paths,
        });
        checked.push({
          lane,
          outcome: "conflict",
          paths: merge.paths,
          hunks,
          before: commit,
        });
        const failure = await this.written(root, { from: now, to: next }).then(
          () => null,
          (error: unknown) => {
            this.logger.warn("the conflict of a lane may be half written", {
              runId: props.runId,
              lane,
              err: error,
            });
            return "git" as const;
          },
        );
        return { checked, commit: null, failure };
      }
      checked.push({ lane, outcome: "merged", conflict: null });
      commit = next;
    }
    await this.written(root, { from: now, to: commit });
    const broughtBack = await this.documentsBack(work, {
      runId: props.runId,
      checked,
    });
    const wrote =
      commit !== now || checked.some(({ outcome }) => outcome === "merged");
    return {
      checked,
      commit: wrote ? commit : null,
      failure: broughtBack ? null : "documents",
    };
  }

  private async beforeMerge(
    work: StepWork,
    { ref, snapshot }: { ref: string; snapshot: () => Promise<string> },
  ): Promise<string> {
    const root = work.workspace.worktree;
    const recorded = await this.git.commitOf({ root, revision: ref });
    if (recorded !== null) {
      return recorded;
    }
    const now = await snapshot();
    await this.work.reffed(root, { ref, commit: now });
    return now;
  }

  private async written(
    root: string,
    { from, to }: { from: string; to: string },
  ): Promise<void> {
    if (from !== to && !(await this.git.writeTree({ root, from, to }))) {
      VariantWorkFailed.because(
        "Git could not write the merged lanes into the task.",
      );
    }
  }

  private async committed(
    root: string,
    { tree, parent, lane }: { tree: string; parent: string; lane: string },
  ): Promise<string> {
    return (
      (await this.git.commitTree({
        root,
        tree,
        parent,
        message: `Verdikt lane merge: ${lane}`,
      })) ?? VariantWorkFailed.because("Git could not commit a merged lane.")
    );
  }

  private async hunksOf(
    root: string,
    { commit, paths }: { commit: string; paths: string[] },
  ): Promise<number> {
    let hunks = 0;
    for (const path of paths) {
      const blob = await this.git.treeFile({
        root,
        commit,
        path,
        maxBytes: CONFLICT_FILE_MAX_BYTES,
      });
      const text =
        blob?.bytes === null || blob === null
          ? ""
          : new TextDecoder().decode(blob.bytes);
      hunks += text
        .split("\n")
        .filter((line) => line.startsWith(CONFLICT_MARKER)).length;
    }
    return hunks;
  }

  private async documentsBack(
    work: StepWork,
    { runId, checked }: { runId: string; checked: LaneMergeOutcome[] },
  ): Promise<boolean> {
    const { taskFolder } = work.workspace;
    if (taskFolder === null) {
      return true;
    }
    const taken = new Set<string>();
    let allBack = true;
    for (const { lane, outcome } of checked) {
      if (outcome !== "merged") {
        continue;
      }
      for (const { name, path } of await this.artifacts.changedDocumentsOf(
        work.step,
        lane,
      )) {
        const to = taken.has(name)
          ? `${taskFolder}/${variantDocumentsOf(lane)}/${name}`
          : `${taskFolder}/${name}`;
        taken.add(name);
        if (!(await this.disk.copyFile({ from: path, to }))) {
          this.logger.warn("a document of a merged lane stayed in its lane", {
            runId,
            lane,
            name,
          });
          allBack = false;
        }
      }
    }
    return allBack;
  }
}
