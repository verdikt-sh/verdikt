import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FlowLanesClosingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-lanes-closing.event";
import { FlowLanesEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-lanes-ended.event";
import type { FlowVariantKeepRequestedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variant-keep-requested.event";
import type { FlowVariantsStartingEvent } from "@repo/core/modules/flow/domain/flow-run/flow-variants-starting.event";
import {
  FlowService,
  type LaneFailure,
  type LanesToMake,
  type VariantPlace,
  type VariantSetAside,
  type VariantsReady,
} from "@repo/core/modules/flow/flow.service";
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
import {
  type LanePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

type LaneEvent = FlowLanesEndedEvent | FlowLanesClosingEvent;

type LanesEnded = FlowLanesEndedEvent["props"];

const SET_ASIDE_FAILED = "The lanes could not be set aside.";
const NO_START =
  "The step's start commit is unknown, so its lanes were not kept.";
const LANE_GONE = "The worktree of a lane is gone, so its work was not kept.";
const NO_WORK = "The task's worktree is gone, so the lanes were not kept.";

const NO_TASK_WORKTREE =
  "The task's worktree is gone, so this lane could not get one.";

function laneSeqOf(playSeq: number, index: number): number {
  return playSeq + 1 + index;
}

function laneIndexOf(playSeq: number, laneSeq: number): number {
  return laneSeq - playSeq - 1;
}

@EventsHandler(FlowLanesEndedEvent, FlowLanesClosingEvent)
@Injectable()
export class LaneWorkspaceService
  implements IEventHandler<LaneEvent>, OnModuleInit, OnApplicationBootstrap
{
  private readonly logger: LoggerPort;

  public constructor(
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly work: VariantWorkService,
    private readonly places: VariantPlaceDomainService,
    @Inject(VARIANT_DISK_PORT) private readonly disk: VariantDiskPort,
    private readonly artifacts: VariantArtifactsService,
    private readonly config: CoreConfigService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "variant" });
  }

  public onModuleInit(): void {
    this.flows.makesLanesWith((lanes) => this.madeAgain(lanes));
  }

  public onApplicationBootstrap(): void {
    void this.leftRemoved();
  }

  public async handle(event: LaneEvent): Promise<void> {
    if (event instanceof FlowLanesClosingEvent) {
      await this.lanesClosed(event.props);
      return;
    }
    const { runId, seq } = event.props;
    const outcome = await this.setAside(event.props).catch(
      (error: unknown): VariantSetAside => {
        this.logger.warn("the lanes of a step stayed out", {
          runId,
          seq: event.props.seq,
          err: error,
        });
        return {
          kind: "failed",
          reason:
            error instanceof VariantWorkFailed
              ? error.message
              : SET_ASIDE_FAILED,
        };
      },
    );
    await this.flows.variantSetAside({ runId, seq, outcome });
  }

  public async started(
    props: FlowVariantsStartingEvent["props"],
    { work, commit }: { work: StepWork; commit: string },
  ): Promise<VariantsReady> {
    const failed = await this.made(work, {
      ...props,
      start: commit,
      lanes: props.places.map((place, index) => ({ index, place })),
    });
    return { kind: "lanes", commit, failed };
  }

  private async madeAgain(lanes: LanesToMake): Promise<LaneFailure[]> {
    const [first] = lanes.lanes;
    const work =
      first === undefined ? null : await this.work.workOf(lanes, first.place);
    return work === null
      ? lanes.lanes.map(({ index }) => ({ index, reason: NO_TASK_WORKTREE }))
      : this.made(work, lanes);
  }

  private async made(
    work: StepWork,
    { taskId, runId, seq, variantStep, start, lanes }: LanesToMake,
  ): Promise<LaneFailure[]> {
    const added = await this.worktrees.addLanes(
      lanes.map(({ index, place }) => ({
        taskId,
        runId,
        parentSeq: seq,
        seq: laneSeqOf(seq, index),
        name: `${place.folder}-${place.slug}`,
        state: variantStep.state,
        commit: start,
        fill: async ({ path }) =>
          (await this.filled(work, path)) ??
          (await this.folderMade({ taskId, lane: path, variant: place })),
      })),
    );
    const failed = added.flatMap(({ place, failure }) =>
      failure === null
        ? []
        : [{ index: laneIndexOf(seq, place.seq), reason: failure }],
    );
    if (failed.length > 0) {
      await this.worktrees.removeLanesOfSteps({
        taskId,
        runId,
        seqs: failed.map(({ index }) => laneSeqOf(seq, index)),
      });
    }
    return failed;
  }

  public unused({
    runId,
    taskId,
    seq,
    places,
  }: FlowVariantsStartingEvent["props"]): Promise<void> {
    return this.lanesClosed({
      runId,
      taskId,
      seqs: places.map((_, index) => laneSeqOf(seq, index)),
    });
  }

  public async kept({
    runId,
    taskId,
    laneSeqs,
    variantStep,
  }: FlowVariantKeepRequestedEvent["props"]): Promise<void> {
    if (variantStep.workspace === "own") {
      await this.lanesClosed({ runId, taskId, seqs: laneSeqs });
    }
  }

  private async lanesClosed(
    lanes: FlowLanesClosingEvent["props"],
  ): Promise<void> {
    try {
      await this.flows.endLaneSessions(lanes);
      await this.worktrees.removeLanesOfSteps(lanes);
    } catch (error) {
      this.logger.error("the lanes of a flow run stay", {
        runId: lanes.runId,
        err: error,
      });
    }
  }

  private async leftRemoved(): Promise<void> {
    try {
      await this.worktrees.removeLanesLeft((runId) => this.flows.isOver(runId));
    } catch (error) {
      this.logger.error("the lanes left by an earlier start stay", {
        err: error,
      });
    }
  }

  private async filled(work: StepWork, lane: string): Promise<string | null> {
    const { worktree, taskFolder } = work.workspace;
    const paths = [
      ...(taskFolder === null ? [] : [taskFolder.slice(worktree.length + 1)]),
      ...work.variantStep.state,
    ];
    for (const path of paths) {
      const cloned = await this.disk.clone({
        from: `${worktree}/${path}`,
        to: `${lane}/${path}`,
        platform: this.config.getHostPlatform(),
      });
      if (!cloned) {
        return `${path} could not be cloned into the lane's worktree.`;
      }
    }
    return null;
  }

  private async folderMade({
    taskId,
    lane,
    variant,
  }: {
    taskId: string;
    lane: string;
    variant: VariantPlace;
  }): Promise<string | null> {
    const ignored = await this.disk.ignoreAll(this.places.runsFolder(lane));
    const made = await this.disk.createFolder(
      this.places.folderOf(
        this.places.stepOf({ worktree: lane, taskId }, variant),
        variant.slug,
      ),
    );
    return ignored && made
      ? null
      : "The artifacts folder could not be made in the lane's worktree.";
  }

  private async setAside(props: LanesEnded): Promise<VariantSetAside> {
    const { start, taskId, runId } = props;
    if (start === null) {
      return { kind: "failed", reason: NO_START };
    }
    for (const { seq, place, failed } of props.lanes) {
      const lane = await this.worktrees.laneAt({ taskId, runId, seq });
      if (lane === null && failed) {
        continue;
      }
      if (lane === null) {
        return { kind: "failed", reason: LANE_GONE };
      }
      const work = await this.work.workOf(props, place);
      if (work === null) {
        return { kind: "failed", reason: NO_WORK };
      }
      await this.laneSetAside(this.inLane(work, lane), { start, place });
      await this.artifactsCopied(work, { lane: lane.path, place });
    }
    return { kind: "set-aside" };
  }

  private async laneSetAside(
    work: StepWork,
    { start, place }: { start: string; place: VariantPlace },
  ): Promise<void> {
    const { worktree } = work.workspace;
    const commit = await this.work.snapshot(worktree, {
      parent: start,
      name: place.slug,
    });
    await this.work.reffed(worktree, {
      ref: this.places.refOf(work.step, place.slug),
      commit,
    });
    await this.work.keptAside(work, { place, start, commit });
  }

  private async artifactsCopied(
    work: StepWork,
    { lane, place }: { lane: string; place: VariantPlace },
  ): Promise<void> {
    const to = this.places.folderOf(work.step, place.slug);
    const written = await this.artifacts.writtenBy(
      { ...work.step, worktree: lane },
      place.slug,
    );
    for (const { name, path } of written) {
      if (!(await this.disk.copyFile({ from: path, to: `${to}/${name}` }))) {
        throw new VariantWorkFailed(
          "The artifacts of a lane could not be copied to the task.",
        );
      }
    }
  }

  private inLane(work: StepWork, lane: LanePlace): StepWork {
    const { worktree, taskFolder } = work.workspace;
    return {
      ...work,
      workspace: {
        worktree: lane.path,
        taskFolder:
          taskFolder === null
            ? null
            : `${lane.path}${taskFolder.slice(worktree.length)}`,
      },
    };
  }
}
