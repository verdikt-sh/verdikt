import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowVariantEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-ended.event";
import { FlowVariantKeepRequestedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-keep-requested.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowService,
  type VariantKept,
  type VariantSetAside,
  type VariantsReady,
} from "@repo/core/modules/flow/flow.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import { VariantPlaceDomainService } from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { LaneWorkspaceService } from "@repo/core/modules/variant/services/lane-workspace/lane-workspace.service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import {
  VariantWorkFailed,
  VariantWorkService,
} from "@repo/core/modules/variant/services/variant-work/variant-work.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { VARIANT_START_FOLDER } from "@repo/sdk/variant-path";

type VariantEvent =
  | FlowVariantsStartingEvent
  | FlowVariantEndedEvent
  | FlowVariantKeepRequestedEvent
  | TaskStateChangedEvent
  | FlowRunStoppedEvent;

type VariantsStart = FlowVariantsStartingEvent["props"];

interface StartWait {
  taskId: string;
  runId: string;
  drop: AbortController;
}

const NO_WORKTREE = {
  kind: "failed",
  reason: "The task's worktree could not be made, so no variant started.",
} as const;

const TASK_OFF = {
  kind: "failed",
  reason:
    "The task was turned off before its worktree was ready, so no variant started.",
} as const;

@EventsHandler(
  FlowVariantsStartingEvent,
  FlowVariantEndedEvent,
  FlowVariantKeepRequestedEvent,
  TaskStateChangedEvent,
  FlowRunStoppedEvent,
)
@Injectable()
export class VariantWorkspaceService implements IEventHandler<VariantEvent> {
  private readonly logger: LoggerPort;
  private readonly waits = new Map<string, StartWait>();

  public constructor(
    private readonly flows: FlowService,
    private readonly git: GitService,
    private readonly worktrees: WorktreeService,
    private readonly places: VariantPlaceDomainService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
    private readonly artifacts: VariantArtifactsService,
    private readonly work: VariantWorkService,
    private readonly lanes: LaneWorkspaceService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public async handle(event: VariantEvent): Promise<void> {
    if (event instanceof TaskStateChangedEvent) {
      if (event.state === "off") {
        this.dropped((wait) => wait.taskId === event.taskId, TASK_OFF);
      }
      return;
    }
    if (event instanceof FlowRunStoppedEvent) {
      this.dropped((wait) => wait.runId === event.props.runId, null);
      return;
    }
    const { runId, seq } = event.props;
    if (event instanceof FlowVariantsStartingEvent) {
      await this.starting(event.props);
    } else if (event instanceof FlowVariantEndedEvent) {
      const outcome = await this.outcomeOf((): Promise<VariantSetAside> =>
        this.setAside(event.props),
      );
      await this.flows.variantSetAside({ runId, seq, outcome });
    } else {
      const outcome = await this.outcomeOf((): Promise<VariantKept> =>
        this.kept(event.props),
      );
      if (outcome.kind === "kept") {
        await this.lanes.kept(event.props);
      }
      await this.flows.variantKept({ runId, seq, outcome });
    }
  }

  private dropped(
    matches: (wait: StartWait) => boolean,
    answer: typeof TASK_OFF | null,
  ): void {
    for (const [key, wait] of this.waits) {
      if (matches(wait)) {
        this.waits.delete(key);
        wait.drop.abort(answer);
      }
    }
  }

  private async starting(props: VariantsStart): Promise<void> {
    const { taskId, runId, seq } = props;
    const key = `${runId}/${String(seq)}`;
    this.waits.get(key)?.drop.abort();
    const wait = { taskId, runId, drop: new AbortController() };
    this.waits.set(key, wait);
    try {
      const outcome = await this.readiness(props, wait);
      if (outcome !== null) {
        await this.flows.variantsReady({ runId, seq, outcome });
      }
    } finally {
      if (this.waits.get(key) === wait) {
        this.waits.delete(key);
      }
    }
  }

  private async readiness(
    props: VariantsStart,
    wait: StartWait,
  ): Promise<VariantsReady | null> {
    const settled = await this.worktrees.settled(
      props.taskId,
      wait.drop.signal,
    );
    if (settled === null) {
      return wait.drop.signal.reason === TASK_OFF ? TASK_OFF : null;
    }
    if (settled.kind === "failed") {
      return NO_WORKTREE;
    }
    const outcome = await this.outcomeOf((): Promise<VariantsReady> =>
      this.started(props),
    );
    if (outcome.kind !== "failed") {
      await this.artifacts.foldersMade({
        worktree: settled.place.path,
        taskId: props.taskId,
        places: props.places,
      });
    }
    return outcome;
  }

  private async started(props: VariantsStart): Promise<VariantsReady> {
    const first = props.places[0] ?? null;
    const work = first === null ? null : await this.work.workOf(props, first);
    if (work === null) {
      return { kind: "shared" };
    }
    const { worktree } = work.workspace;
    const head =
      (await this.git.head(worktree)) ??
      VariantWorkFailed.because(
        "Git could not read the commit the worktree is on.",
      );
    const commit = await this.work.snapshot(worktree, {
      parent: head,
      name: VARIANT_START_FOLDER,
    });
    await this.work.reffed(worktree, {
      ref: this.places.startRef(work.step),
      commit,
    });
    await this.work.copiedOut(work, this.places.startFolder(work.step));
    return props.variantStep.workspace === "own"
      ? this.lanes.started(props, { work, commit })
      : { kind: "start", commit };
  }

  private async setAside(
    props: FlowVariantEndedEvent["props"],
  ): Promise<VariantSetAside> {
    const { start } = props;
    const work =
      start === null ? null : await this.work.workOf(props, props.place);
    if (work === null || start === null) {
      return { kind: "set-aside" };
    }
    const { worktree } = work.workspace;
    const head =
      (await this.git.commitOf({ root: worktree, revision: `${start}^` })) ??
      VariantWorkFailed.because(
        "Git could not read the commit the start snapshot was made on.",
      );
    const now = await this.work.snapshot(worktree, {
      parent: start,
      name: props.place.slug,
    });
    const ref = this.places.refOf(work.step, props.place.slug);
    const kept = await this.git.commitOf({ root: worktree, revision: ref });
    const changed =
      (await this.work.changes(worktree, { from: start, to: now })).length > 0;
    if (!changed && kept !== null) {
      await this.work.backToStart(work, { now, start, head });
      return { kind: "set-aside" };
    }
    await this.work.reffed(worktree, { ref, commit: now });
    const aside = await this.work.settled(() =>
      this.work.keptAside(work, { place: props.place, start, commit: now }),
    );
    await this.work.backToStart(work, { now, start, head });
    if (aside !== null) {
      throw aside;
    }
    return { kind: "set-aside" };
  }

  private async kept(
    props: FlowVariantKeepRequestedEvent["props"],
  ): Promise<VariantKept> {
    const { winner, start } = props;
    if (start === null) {
      return { kind: "kept" };
    }
    if (winner === null) {
      VariantWorkFailed.because(
        "The answer names none of the variants of this step.",
      );
    }
    const work = await this.work.workOf(props, winner);
    if (work === null) {
      return { kind: "kept" };
    }
    const { worktree } = work.workspace;
    const ref = this.places.refOf(work.step, winner.slug);
    const theirs = await this.git.commitOf({ root: worktree, revision: ref });
    if (theirs === null) {
      if (!props.keptResult) {
        VariantWorkFailed.because(
          `The kept variant ${winner.label} has no snapshot to merge.`,
        );
      }
      return { kind: "kept" };
    }
    const head =
      (await this.git.head(worktree)) ??
      VariantWorkFailed.because(
        "Git could not read the commit the worktree is on.",
      );
    const now = await this.work.snapshot(worktree, {
      parent: head,
      name: "keep",
    });
    const merge = await this.git.mergeTrees({
      root: worktree,
      base: start,
      ours: now,
      theirs,
    });
    if (merge.kind === "conflict") {
      return { kind: "conflict", paths: merge.paths };
    }
    if (merge.kind === "failed") {
      VariantWorkFailed.because(
        "Git could not merge the kept variant into the worktree.",
      );
    }
    if (
      !(await this.git.writeTree({ root: worktree, from: now, to: merge.tree }))
    ) {
      VariantWorkFailed.because(
        "Git could not write the kept variant into the worktree.",
      );
    }
    await this.work.copiedIn(
      work,
      this.places.folderOf(work.step, winner.slug),
    );
    for (const loser of props.losers) {
      await this.work.setLoserAside(work, loser);
    }
    return { kind: "kept" };
  }

  private async outcomeOf<Outcome>(
    work: () => Promise<Outcome>,
  ): Promise<Outcome | { kind: "failed"; reason: string }> {
    try {
      return await work();
    } catch (error) {
      if (error instanceof VariantWorkFailed) {
        return { kind: "failed", reason: error.message };
      }
      this.logger.warn("a variant workspace step failed", { err: error });
      return {
        kind: "failed",
        reason: "The variant workspace could not be prepared.",
      };
    }
  }
}
