import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowVariantEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-ended.event";
import { FlowVariantKeepRequestedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-keep-requested.event";
import { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowService,
  type VariantStep,
  type VariantKept,
  type VariantPlace,
  type VariantSetAside,
  type VariantsReady,
} from "@repo/core/modules/flow/flow.service";
import { type GitChange, GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import {
  VARIANT_DISK_PORT,
  type VariantDiskPort,
} from "@repo/core/modules/variant/adapters/variant-disk/variant-disk.port";
import {
  VariantPlaceDomainService,
  type VariantStepPlace,
} from "@repo/core/modules/variant/domain/services/variant-place/variant-place.domain-service";
import { VariantArtifactsService } from "@repo/core/modules/variant/services/variant-artifacts/variant-artifacts.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";
import { VARIANT_START_FOLDER } from "@repo/sdk/variant-path";
import { variantDocumentsOf } from "@repo/server-contract/document-path";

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

interface Workspace {
  worktree: string;
  taskFolder: string | null;
}

interface StepWork {
  workspace: Workspace;
  step: VariantStepPlace;
  variantStep: VariantStep;
}

const KEPT_FILE_MAX_BYTES = 16 * 1024 * 1024;

const NO_WORKTREE = {
  kind: "failed",
  reason: "The task's worktree could not be made, so no variant started.",
} as const;

const TASK_OFF = {
  kind: "failed",
  reason:
    "The task was turned off before its worktree was ready, so no variant started.",
} as const;

class VariantWorkFailed extends Error {}

function failure(reason: string): never {
  throw new VariantWorkFailed(reason);
}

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
    const [first] = props.places;
    const work = first === undefined ? null : await this.workOf(props, first);
    if (work === null) {
      return { kind: "shared" };
    }
    const { worktree } = work.workspace;
    const head =
      (await this.git.head(worktree)) ??
      failure("Git could not read the commit the worktree is on.");
    const commit = await this.snapshot(worktree, {
      parent: head,
      name: VARIANT_START_FOLDER,
    });
    await this.reffed(worktree, {
      ref: this.places.startRef(work.step),
      commit,
    });
    await this.copiedOut(work, this.places.startFolder(work.step));
    return { kind: "start", commit };
  }

  private async setAside(
    props: FlowVariantEndedEvent["props"],
  ): Promise<VariantSetAside> {
    const { start } = props;
    const work = start === null ? null : await this.workOf(props, props.place);
    if (work === null || start === null) {
      return { kind: "set-aside" };
    }
    const { worktree } = work.workspace;
    const head =
      (await this.git.commitOf({ root: worktree, revision: `${start}^` })) ??
      failure("Git could not read the commit the start snapshot was made on.");
    const now = await this.snapshot(worktree, {
      parent: start,
      name: props.place.slug,
    });
    const ref = this.places.refOf(work.step, props.place.slug);
    const kept = await this.git.commitOf({ root: worktree, revision: ref });
    const changed =
      (await this.changes(worktree, { from: start, to: now })).length > 0;
    if (!changed && kept !== null) {
      await this.backToStart(work, { now, start, head });
      return { kind: "set-aside" };
    }
    await this.reffed(worktree, { ref, commit: now });
    const aside = await this.settled(() =>
      this.keptAside(work, { place: props.place, start, commit: now }),
    );
    await this.backToStart(work, { now, start, head });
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
      failure("The answer names none of the variants of this step.");
    }
    const work = await this.workOf(props, winner);
    if (work === null) {
      return { kind: "kept" };
    }
    const { worktree } = work.workspace;
    const ref = this.places.refOf(work.step, winner.slug);
    const theirs = await this.git.commitOf({ root: worktree, revision: ref });
    if (theirs === null) {
      if (!props.keptResult) {
        failure(`The kept variant ${winner.label} has no snapshot to merge.`);
      }
      return { kind: "kept" };
    }
    const head =
      (await this.git.head(worktree)) ??
      failure("Git could not read the commit the worktree is on.");
    const now = await this.snapshot(worktree, { parent: head, name: "keep" });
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
      failure("Git could not merge the kept variant into the worktree.");
    }
    if (
      !(await this.git.writeTree({ root: worktree, from: now, to: merge.tree }))
    ) {
      failure("Git could not write the kept variant into the worktree.");
    }
    await this.copiedIn(work, this.places.folderOf(work.step, winner.slug));
    for (const loser of props.losers) {
      await this.setLoserAside(work, loser);
    }
    return { kind: "kept" };
  }

  private async workOf(
    props: { taskId: string; variantStep: VariantStep },
    place: VariantPlace,
  ): Promise<StepWork | null> {
    const workspace = await this.workspaceOf(props.taskId);
    return workspace === null
      ? null
      : {
          workspace,
          step: this.places.stepOf(
            { worktree: workspace.worktree, taskId: props.taskId },
            place,
          ),
          variantStep: props.variantStep,
        };
  }

  private async workspaceOf(taskId: string): Promise<Workspace | null> {
    if (!(await this.worktrees.ownsFolder(taskId))) {
      return null;
    }
    const place = await this.worktrees.placeOf(taskId);
    if (place === null) {
      return null;
    }
    const folder = await this.worktrees.taskFolderOf(taskId);
    return {
      worktree: place.path,
      taskFolder: folder === null ? null : `${place.path}/${folder}`,
    };
  }

  private async settled(work: () => Promise<void>): Promise<unknown> {
    try {
      await work();
      return null;
    } catch (error) {
      return error;
    }
  }

  private async snapshot(
    worktree: string,
    { parent, name }: { parent: string; name: string },
  ): Promise<string> {
    return (
      (await this.git.snapshot({
        root: worktree,
        parent,
        message: `Verdikt variant snapshot: ${name}`,
      })) ?? failure("Git could not snapshot the worktree.")
    );
  }

  private async reffed(
    worktree: string,
    { ref, commit }: { ref: string; commit: string },
  ): Promise<void> {
    if (!(await this.git.setRef({ root: worktree, ref, commit }))) {
      failure(`Git could not write the ref ${ref}.`);
    }
  }

  private async changes(
    worktree: string,
    { from, to }: { from: string; to: string },
  ): Promise<GitChange[]> {
    return (
      (await this.git.changesBetween({ root: worktree, from, to })) ??
      failure("Git could not list what the variant changed.")
    );
  }

  private async keptAside(
    work: StepWork,
    {
      place,
      ...commits
    }: { place: VariantPlace; start: string; commit: string },
  ): Promise<void> {
    const { worktree } = work.workspace;
    const folder = this.places.folderOf(work.step, place.slug);
    const files = this.places.filesOf(folder);
    await this.disk.remove(files);
    const changes = await this.changes(worktree, {
      from: commits.start,
      to: commits.commit,
    });
    for (const { path, change } of changes) {
      const blob =
        change === "deleted"
          ? null
          : await this.git.treeFile({
              root: worktree,
              commit: commits.commit,
              path,
              maxBytes: KEPT_FILE_MAX_BYTES,
            });
      if (
        blob?.mode === "file" &&
        blob.bytes !== null &&
        !(await this.disk.write({
          path: `${files}/${path}`,
          bytes: blob.bytes,
        }))
      ) {
        failure("The files of the variant could not be set aside.");
      }
    }
    await this.copiedOut(work, folder);
  }

  private async backToStart(
    work: StepWork,
    commits: { now: string; start: string; head: string },
  ): Promise<void> {
    const { worktree } = work.workspace;
    const reset = await this.git.resetHead({
      root: worktree,
      commit: commits.head,
    });
    const written = await this.git.writeTree({
      root: worktree,
      from: commits.now,
      to: commits.start,
    });
    if (!reset || !written) {
      failure("Git could not put the worktree back to the start snapshot.");
    }
    await this.copiedIn(work, this.places.startFolder(work.step));
  }

  private async copiedOut(work: StepWork, folder: string): Promise<void> {
    const { worktree, taskFolder } = work.workspace;
    await this.disk.ignoreAll(this.places.runsFolder(worktree));
    if (taskFolder !== null) {
      await this.disk.replace({
        from: taskFolder,
        to: this.places.documentsOf(folder),
      });
    }
    for (const path of work.variantStep.state) {
      await this.disk.replace({
        from: `${worktree}/${path}`,
        to: this.places.stateOf(folder, path),
      });
    }
  }

  private async copiedIn(work: StepWork, folder: string): Promise<void> {
    const { worktree, taskFolder } = work.workspace;
    const documents = this.places.documentsOf(folder);
    if (taskFolder !== null && (await this.disk.exists(documents))) {
      await this.disk.replace({ from: documents, to: taskFolder });
    }
    for (const path of work.variantStep.state) {
      await this.disk.replace({
        from: this.places.stateOf(folder, path),
        to: `${worktree}/${path}`,
      });
    }
  }

  private async setLoserAside(
    work: StepWork,
    loser: VariantPlace,
  ): Promise<void> {
    const { worktree, taskFolder } = work.workspace;
    const folder = this.places.folderOf(work.step, loser.slug);
    if (work.variantStep.keep === "artifacts" && taskFolder !== null) {
      const into = `${taskFolder}/${variantDocumentsOf(loser.slug)}`;
      for (const { name, path } of await this.artifacts.artifactsOf(
        work.step,
        loser.slug,
      )) {
        await this.disk.copyFile({ from: path, to: `${into}/${name}` });
      }
    }
    await this.disk.remove(this.places.filesOf(folder));
    const ref = this.places.refOf(work.step, loser.slug);
    if (!(await this.git.deleteRefs({ root: worktree, prefix: ref }))) {
      this.logger.warn("the run ref of a variant set aside stayed", { ref });
    }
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
