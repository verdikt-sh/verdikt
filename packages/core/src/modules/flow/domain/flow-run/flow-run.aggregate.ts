/* oxlint-disable max-lines -- every command of a flow run changes its private state and pending events, and verdikt-ddd forbids a base class to split it; a split waits for its own design */
import { Entity } from "@repo/core/libs/ddd/entity.base";
import {
  FlowLabelsFoundEvent,
  type RunLabel,
} from "@repo/core/modules/flow/domain/flow-run/flow-labels-found.event";
import { FlowRunEndedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-ended.event";
import {
  FlowChildRunOverException,
  FlowStepEndedWellException,
  FlowStepInConflictException,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.exceptions";
import type {
  AdvanceInput,
  Answered,
  AnswerInput,
  ChildEndInput,
  ApproveInput,
  RejectInput,
  Entered,
  EnterInput,
  FinishInput,
  FlowRunProps,
  GoneOn,
  GoOnInput,
  KeptResults,
  OneMoreRoundInput,
  OutputInput,
  ReplyEndInput,
  RerunInput,
  RestartInput,
  RunParent,
  ResumeInput,
  BudgetReachedInput,
  ScriptEnd,
  ScriptEndInput,
  SessionExitInput,
  SkipInput,
  SkipPlace,
  StepFailInput,
  StartAgainInput,
  StartFlowRunInput,
  StepStartInput,
  VariantAnswered,
  VariantAnswerInput,
  VariantList,
  VariantRequest,
  LanesToRemake,
  LaneWithWorktree,
  ChooseVersionInput,
  LeaveLaneOutInput,
  WorkStartInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import { FlowStepFailedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-failed.event";
import { FlowStepHeldEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-held.event";
import { MergeChoiceVO } from "@repo/core/modules/flow/domain/flow-run/merge-choice/merge-choice.vo";
import { MergeLanesVO } from "@repo/core/modules/flow/domain/flow-run/merge-lanes/merge-lanes.vo";
import { PendingEndsVO } from "@repo/core/modules/flow/domain/flow-run/pending-ends/pending-ends.vo";
import {
  type RouteStop,
  RunPathVO,
  type SkipTarget,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { StepRunsEntity } from "@repo/core/modules/flow/domain/flow-run/step-runs/step-runs.entity";
import {
  type PhaseStep,
  type VariantPhase,
  type VariantPhaseKind,
  VariantPhaseVO,
} from "@repo/core/modules/flow/domain/flow-run/variant-phase/variant-phase.vo";
import {
  type FlowRef,
  type FlowSnapshot,
  type FlowSource,
  OUTCOME_OUTPUT,
  OVER_RUN_STATUSES,
  type RunStatus,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import type {
  LaneMergeOutcome,
  LeftConflict,
  MergeReport,
  OpenVersionChoice,
  ResolveTarget,
  UnresolvedConflict,
} from "@repo/core/modules/flow/domain/flow/merge.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import type {
  StepWorkspace,
  VariantKept,
  VariantPlace,
  LaneFailure,
  VariantSetAside,
  VariantsReady,
  VariantStep,
  VariantValues,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { ForkNestingDomainService } from "@repo/core/modules/flow/domain/services/fork-nesting/fork-nesting.domain-service";
import {
  type Choice,
  StepChoiceDomainService,
} from "@repo/core/modules/flow/domain/services/step-choice/step-choice.domain-service";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import {
  type VariantPlaces,
  VariantStepDomainService,
} from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import type { Label } from "@repo/sdk/label";

const RUN_KEY = /^r(\d+)$/u;

const OVER: ReadonlySet<RunStatus> = new Set(OVER_RUN_STATUSES);

const suspension = new StepSuspensionDomainService();

const choices = new StepChoiceDomainService();

const variantSteps = new VariantStepDomainService();

const forkNesting = new ForkNestingDomainService();

const references = new FlowReferenceDomainService();

function phaseStepOf(step: StepRunEntity): PhaseStep {
  return {
    seq: step.seq,
    stepId: step.stepId,
    status: step.status,
    ended: step.endedAt !== null,
    held: step.isHeld(),
    kept: step.isKept(),
    answered: step.answer !== null,
    merged: step.merge?.failure === null,
    resolves: step.resolveTarget()?.kind ?? null,
    items: step.items?.length ?? null,
  };
}

function mergeFailureOf(report: MergeReport): string {
  if (report.failure === "git") {
    return "Git could not merge the lanes, so the merge wrote nothing.";
  }
  if (report.failure === "documents") {
    return "The merge wrote the lanes' files into the task, but some of their documents could not be brought back.";
  }
  return report.checked
    .flatMap((lane) =>
      lane.outcome === "conflict"
        ? [
            `${lane.lane} conflicts with the lanes merged before it in ${lane.paths.join(", ")}, so the merge wrote nothing.`,
          ]
        : [],
    )
    .join(" ");
}

type LanesRequest = Extract<VariantRequest, { kind: "setting-aside-lanes" }>;

interface BudgetEndInput {
  current: StepRunEntity;
  nextSessionId: string | null;
  at: Date;
}

type MergingRequest = Extract<VariantRequest, { kind: "merging" }>;

interface PlayGoOnInput extends Omit<GoOnInput, "current"> {
  play: StepRunEntity;
}

interface PlaySkipInput {
  play: StepRunEntity;
  to: string;
  nextSessionId: string | null;
  at: Date;
}

interface ResolveInput {
  lane: LaneMergeOutcome | null;
  nextSessionId: string | null;
  at: Date;
}

interface LanesStart {
  commit: string;
  failed: LaneFailure[];
  laneSessionIds: readonly string[];
  at: Date;
}

function playOf({ seq, attempt }: StepRunEntity): string {
  return `${String(seq)}/${String(attempt)}`;
}

export class FlowRunAggregate extends Entity<FlowRunProps> {
  #pending = PendingEndsVO.none();
  #endedWell: ReadonlySet<string> = this.playsEndedWell();
  #startLabels: readonly Label[] = [];

  public static keyAfter(last: string | null): string {
    const number = Number(RUN_KEY.exec(last ?? "")?.[1] ?? 0);
    return `r${String(number + 1)}`;
  }

  public static start(input: StartFlowRunInput): FlowRunAggregate {
    const run = new FlowRunAggregate({
      id: input.id,
      props: {
        taskId: input.taskId,
        key: input.key ?? null,
        parent: input.parent,
        ref: input.ref,
        source: input.source,
        snapshot: input.snapshot,
        status: "running",
        steps: [],
        kept: null,
        startedAt: input.at,
        endedAt: null,
        pausedAt: null,
        version: 0,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
    run.entersStep({ index: 0, sessionId: input.sessionId, at: input.at });
    return run;
  }

  public static startAgain(input: StartAgainInput): FlowRunAggregate {
    const run = new FlowRunAggregate({
      id: input.id,
      props: {
        taskId: input.taskId,
        key: input.key ?? null,
        parent: null,
        ref: input.ref,
        source: input.source,
        snapshot: input.snapshot,
        status: "running",
        steps: input.kept.map((step) => step.keptIn(input.id)),
        kept: input.keptResults,
        startedAt: input.at,
        endedAt: null,
        pausedAt: null,
        version: 0,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
    run.#startLabels = input.labels;
    run.entersStep({
      index: input.index,
      sessionId: input.sessionId,
      at: input.at,
    });
    return run;
  }

  public get taskId(): string {
    return this.props.taskId;
  }

  public get key(): string | null {
    return this.props.key;
  }

  public variantPhase(): VariantPhase | null {
    return this.phases().phase();
  }

  public variantsBefore(seq: number): VariantValues {
    return this.runs().variantsOf(seq, {
      key: this.props.key,
      roundOf: (one) => this.path().playAt(one).round,
      variantSteps,
    });
  }

  public variantRequest(): VariantRequest | null {
    const phase = this.variantPhase();
    const current = this.currentStep();
    if (
      phase === null ||
      phase.kind === "playing" ||
      current === null ||
      this.skipWaitsForResume()
    ) {
      return null;
    }
    const parent =
      phase.kind === "starting"
        ? current
        : phase.kind === "setting-aside"
          ? this.runs().parentOf(current)
          : this.playChosenAt(phase.seq);
    const variantStep = parent === null ? null : this.variantStepAt(parent.seq);
    const placed = parent === null ? null : this.placesAt(parent);
    if (parent === null || variantStep === null || placed?.kind !== "places") {
      return null;
    }
    const { seq } = phase;
    const { places } = placed;
    if (phase.kind === "starting") {
      return { kind: "starting", seq, variantStep, places };
    }
    const start = parent.startCommit;
    if (phase.kind === "setting-aside") {
      return this.setAsideRequest(current, {
        seq,
        variantStep,
        start,
        places,
      });
    }
    if (phase.kind === "merging" || phase.kind === "checking") {
      const merging = this.mergingOf(parent, {
        seq,
        variantStep,
        start,
        places,
      });
      return phase.kind === "merging" ? merging : this.checkRequest(merging);
    }
    const index = places.findIndex(
      (place) => place.label === this.keptLabel(seq),
    );
    return {
      kind: "keeping",
      seq,
      variantStep,
      start,
      winner: places[index] ?? null,
      keptResult: this.keptResultAt(parent, index),
      places,
      laneSeqs: this.laneSeqsOf(parent),
    };
  }

  public bringsEarlierWork(): boolean {
    const request = this.variantRequest();
    return request?.kind === "keeping"
      ? request.keptResult
      : (request?.kind === "merging" || request?.kind === "checking") &&
          request.laneSeqs.some((seq) => this.stepAt(seq)?.isKept() === true);
  }

  private mergingOf(
    joined: StepRunEntity,
    request: Omit<LanesRequest, "kind" | "lanes">,
  ): MergingRequest {
    const lanes = request.places.map((place, index) => ({
      place,
      merges:
        this.props.steps
          .findLast(
            (one) => one.parentSeq === joined.seq && one.item?.index === index,
          )
          ?.isIn("success") ?? false,
    }));
    return {
      kind: "merging",
      ...request,
      lanes,
      laneSeqs: this.laneSeqsOf(joined),
      attempt: this.stepAt(request.seq)?.mergeAttempt() ?? null,
    };
  }

  private checkRequest(merging: MergingRequest): VariantRequest | null {
    const child = this.currentStep();
    const report = this.stepAt(merging.seq)?.merge ?? null;
    const target = child?.resolveTarget() ?? null;
    return child === null || report === null || target?.kind !== "resolve"
      ? null
      : {
          ...merging,
          kind: "checking",
          report,
          lane: target.lane,
          leaves: child.isIn("canceled"),
        };
  }

  private setAsideRequest(
    current: StepRunEntity,
    request: Omit<LanesRequest, "kind" | "lanes">,
  ): VariantRequest | null {
    const own = this.ownPlay();
    if (own === null) {
      const place = request.places[current.item?.index ?? -1] ?? null;
      return place === null
        ? null
        : {
            kind: "setting-aside",
            ...request,
            place,
            playedAt: current.lastStartedAt.getTime(),
          };
    }
    const lanes = this.lanesOf(own).flatMap((lane) => {
      const place = request.places[lane.item?.index ?? -1] ?? null;
      return place === null
        ? []
        : [{ seq: lane.seq, place, failed: lane.isIn("failed") }];
    });
    return { kind: "setting-aside-lanes", ...request, lanes };
  }

  private keptResultAt(parent: StepRunEntity, index: number): boolean {
    return (
      this.props.steps
        .findLast(
          (one) => one.parentSeq === parent.seq && one.item?.index === index,
        )
        ?.isKept() ?? false
    );
  }

  public variantOf(seq: number): VariantPlace | null {
    const step = this.stepAt(seq);
    const item = step?.item ?? null;
    const parent = step === null ? null : this.runs().parentOf(step);
    if (
      item === null ||
      parent === null ||
      this.variantStepAt(parent.seq) === null
    ) {
      return null;
    }
    const placed = this.placesAt(parent);
    return placed.kind === "places"
      ? (placed.places[item.index] ?? null)
      : null;
  }

  public variantListAt(seq: number): VariantList | null {
    const step = this.stepAt(seq);
    const parent =
      step?.items === null ? this.runs().parentOf(step) : (step ?? null);
    if (parent === null) {
      return null;
    }
    if (parent.items === null || this.variantStepAt(parent.seq) === null) {
      return null;
    }
    const placed = this.placesAt(parent);
    const choice =
      this.props.steps.find(
        (one) =>
          one.isIn("success") && this.playChosenAt(one.seq)?.seq === parent.seq,
      ) ?? null;
    return {
      kept: choice === null ? null : this.keptLabel(choice.seq),
      variants: parent.items.map((value, index) => ({
        value,
        place: placed.kind === "places" ? (placed.places[index] ?? null) : null,
        played:
          this.props.steps.find(
            (one) => one.parentSeq === parent.seq && one.item?.index === index,
          ) ?? null,
      })),
    };
  }

  public workspaceAt(seq: number): StepWorkspace {
    const step = this.stepAt(seq);
    return this.isOwn(seq) || (step !== null && this.isLane(step))
      ? "own"
      : "shared";
  }

  public variantsNeverStarted(seq: number): boolean {
    const step = this.stepAt(seq);
    return (
      step !== null &&
      step.items !== null &&
      step.failure !== null &&
      this.variantStepAt(seq) !== null &&
      !this.props.steps.some((one) => one.parentSeq === seq)
    );
  }

  public keepsVariantStep(seq: number): boolean {
    const chosen = this.playChosenAt(seq);
    return chosen !== null && this.variantStepAt(chosen.seq) !== null;
  }

  public variantsLeftAt(seq: number): StepRunEntity[] {
    const choice = this.stepAt(seq);
    const play = this.playChosenAt(seq);
    if (choice?.isIn("success") !== true || play === null) {
      return [];
    }
    const kept = this.keptLabel(seq);
    return this.keepsVariantStep(seq)
      ? this.variantsOf(play).filter(
          ({ item }) =>
            item !== null && references.labelOf(item.value) !== kept,
        )
      : [];
  }

  public variantKeptAt(): Date | null {
    return (
      this.props.steps.findLast(
        (step) =>
          step.isIn("success") &&
          !step.isKept() &&
          this.keepsVariantStep(step.seq),
      )?.endedAt ?? null
    );
  }

  public opensAttemptAfterQuit(input: RerunInput): boolean {
    const [seq, ...others] = this.liveSeqs();
    return (
      seq === input.seq &&
      others.length === 0 &&
      !this.isLaneAt(seq) &&
      this.interruptAt(seq, input.at) &&
      this.rerun(input) !== null
    );
  }

  public keptLabel(seq: number): string | null {
    return this.stepAt(seq)?.outputs[OUTCOME_OUTPUT] ?? null;
  }

  public variantsReady({
    seq,
    outcome,
    nextSessionId,
    laneSessionIds = [],
    at,
  }: VariantAnswerInput<VariantsReady>): VariantAnswered {
    const step = this.currentStep();
    if (!this.isIn("starting", seq) || step === null) {
      return { kind: "ignored" };
    }
    if (outcome.kind === "failed") {
      step.fails(outcome.reason, at);
      return this.stops(step, at);
    }
    if (outcome.kind === "lanes") {
      return this.lanesStarted(step, { ...outcome, laneSessionIds, at });
    }
    step.startsFrom(outcome.kind === "start" ? outcome.commit : null, at);
    const first = this.runs().itemOf(step, {
      index: 0,
      sessionId: nextSessionId,
      at,
    });
    if (first === null) {
      return this.stops(step, at);
    }
    return this.itemEntered(first, { nextSessionId, at });
  }

  public variantSetAside({
    seq,
    outcome,
    nextSessionId,
    at,
  }: VariantAnswerInput<VariantSetAside>): VariantAnswered {
    const current = this.currentStep();
    if (!this.isIn("setting-aside", seq) || current === null) {
      return { kind: "ignored" };
    }
    const play = this.ownPlay();
    if (play !== null) {
      return this.lanesSetAside(play, { outcome, nextSessionId, at });
    }
    const parent = this.runs().parentOf(current);
    if (outcome.kind === "failed" || parent === null) {
      if (outcome.kind === "failed") {
        current.fails(outcome.reason, at);
      }
      this.endsParent({ current, status: "failed", at });
      this.settles("waiting", at);
      return { kind: "held" };
    }
    const next = this.runs().nextItem(current, {
      sessionId: nextSessionId,
      at,
    });
    if (next !== null) {
      this.settles("running", at);
      return this.itemEntered(next, { nextSessionId, at });
    }
    return this.variantsEnded(parent, { nextSessionId, at });
  }

  private variantsEnded(
    play: StepRunEntity,
    { nextSessionId, at }: { nextSessionId: string | null; at: Date },
  ): GoneOn {
    const variants = this.variantsOf(play);
    const failed = variants.some((one) => one.isIn("failed"));
    const succeeded = variants.some((one) => one.isIn("success"));
    play.records(this.runs().collected(play), at);
    if (succeeded && (!failed || this.isChosenFrom(play))) {
      return this.playGoesOn({
        play,
        status: "success",
        nextSessionId,
        at,
      });
    }
    const passed = failed ? null : this.path().skipTo(play.seq, play.skippedTo);
    if (passed !== null) {
      return this.skipsPlay({ play, to: passed, nextSessionId, at });
    }
    if (this.path().decides(play.seq)) {
      return this.playGoesOn({ play, status: "failed", nextSessionId, at });
    }
    this.ends({ current: play, status: "failed", at });
    this.settles("waiting", at);
    return { kind: "held" };
  }

  private variantsOf(play: StepRunEntity): StepRunEntity[] {
    return this.props.steps.filter((step) => step.parentSeq === play.seq);
  }

  private isChosenFrom(play: StepRunEntity): boolean {
    return this.props.snapshot.steps.some(
      (step) => step.kind === "choose" && step.variants === play.stepId,
    );
  }

  public variantKept({
    seq,
    outcome,
    nextSessionId,
    at,
  }: VariantAnswerInput<VariantKept>): VariantAnswered {
    const current = this.currentStep();
    if (!this.isIn("keeping", seq) || current === null) {
      return { kind: "ignored" };
    }
    if (outcome.kind !== "kept") {
      current.fails(
        outcome.kind === "conflict"
          ? `The worktree and the kept variant both changed ${outcome.paths.join(", ")}, so Keep wrote nothing.`
          : outcome.reason,
        at,
      );
      return this.stops(current, at);
    }
    return this.goesOn({ current, status: "success", nextSessionId, at });
  }

  public lanesMerged({
    seq,
    outcome,
    nextSessionId,
    at,
  }: VariantAnswerInput<MergeReport>): VariantAnswered {
    const merge = this.stepAt(seq);
    const checking = this.isIn("checking", seq);
    const current = this.currentStep();
    if (
      (!this.isIn("merging", seq) && !checking) ||
      merge === null ||
      current === null
    ) {
      return this.conflictWrittenLate(merge, { outcome, at });
    }
    if (outcome.failure !== null) {
      const wroteNothing = outcome.checked.length === 0;
      if (checking || (wroteNothing && merge.mergedLanes() !== null)) {
        merge.checkFails(outcome.failure, at);
      } else {
        merge.merged(outcome, at);
      }
      merge.fails(mergeFailureOf(outcome), at);
      return this.stops(current.isIn("canceled") ? merge : current, at);
    }
    merge.merged(outcome, at);
    const conflict =
      outcome.checked.find((lane) => lane.outcome === "conflict") ?? null;
    if (checking && !current.isIn("canceled")) {
      if (conflict?.lane === this.resolvedLaneOf(current)) {
        const failure = conflict.hunks > 0 ? "markers" : "choice";
        this.resolveHeld({ step: current, failure, at });
        return { kind: "held" };
      }
      this.ends({ current, status: "success", at });
    }
    if (conflict?.hunks === 0) {
      return this.awaitsAChoice(merge, { lane: conflict, at });
    }
    if (conflict !== null || this.reviews(merge)) {
      return this.resolves(merge, { lane: conflict, nextSessionId, at });
    }
    return this.goesOn({
      current: merge,
      status: "success",
      nextSessionId,
      at,
    });
  }

  public resolvesAt(seq: number): ResolveTarget | null {
    return this.stepAt(seq)?.resolveTarget() ?? null;
  }

  public mergeStartOf(seq: number): string | null {
    const merge = this.stepAt(seq)?.parentSeq ?? null;
    return merge === null
      ? null
      : (this.playChosenAt(merge)?.startCommit ?? null);
  }

  public resolveFailed({ seq, at }: WorkStartInput): boolean {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      current.resolveTarget() === null ||
      current.endedAt !== null ||
      this.isOver()
    ) {
      return false;
    }
    this.resolveHeld({ step: current, failure: "agent", at });
    return true;
  }

  public openChoiceAt({
    seq,
    lane,
    ...asked
  }: ChooseVersionInput): OpenVersionChoice | null {
    const current = this.currentStep();
    const open = this.stepAt(seq)?.mergedLanes()?.openChoice(lane, asked);
    const { place } = this.lanesJoinedAt(seq);
    return open === undefined ||
      open === null ||
      place === null ||
      current === null ||
      !MergeChoiceVO.of(current).isAwaited() ||
      this.unresolvedConflict()?.seq !== seq
      ? null
      : { taskId: this.taskId, seq, place, lane, ...open };
  }

  public choiceFoundEdited({
    seq,
    path,
    at,
  }: Pick<ChooseVersionInput, "seq" | "path"> & { at: Date }): void {
    const merge = this.stepAt(seq);
    const lanes = merge?.mergedLanes() ?? null;
    if (merge !== null && lanes !== null) {
      merge.merged(lanes.withConflictAt(path, { edited: true }), at);
      this.touch(at);
    }
  }

  public versionChosen({
    seq,
    path,
    version,
    at,
  }: Omit<ChooseVersionInput, "lane"> & { at: Date }): boolean {
    const current = this.currentStep();
    const merge = this.stepAt(seq);
    const lanes = merge?.mergedLanes() ?? null;
    if (current === null || merge === null || lanes === null) {
      return false;
    }
    merge.merged(lanes.withConflictAt(path, { chosen: version }), at);
    this.touch(at);
    if (merge.mergedLanes()?.waitingForAChoice().length !== 0) {
      return false;
    }
    current.checkFails(null, at);
    current.becomes("waiting", at);
    merge.becomes("running", at);
    this.settles("running", at);
    return true;
  }

  public leaveLaneOut({ seq, lane, at }: LeaveLaneOutInput): boolean {
    const current = this.currentStep();
    const merge = this.stepAt(seq);
    const conflict = this.unresolvedConflict();
    if (
      current === null ||
      merge === null ||
      conflict?.seq !== seq ||
      conflict.lane !== lane ||
      !conflict.leavable
    ) {
      return false;
    }
    this.ends({ current, status: "canceled", at });
    if ((merge.merge?.failure ?? null) === null) {
      merge.becomes("running", at);
    } else {
      merge.mergeReopens(at);
    }
    this.settles("running", at);
    return true;
  }

  private conflictWrittenLate(
    merge: StepRunEntity | null,
    { outcome, at }: { outcome: MergeReport; at: Date },
  ): VariantAnswered {
    if (
      merge?.parentSeq !== null ||
      !this.isOver() ||
      this.path().snapshotStep(merge.seq)?.kind !== "merge" ||
      new MergeLanesVO(outcome).inConflict() === null
    ) {
      return { kind: "ignored" };
    }
    merge.merged(outcome, at);
    return { kind: "held" };
  }

  public leftConflicts(): LeftConflict[] {
    if (!this.isOver()) {
      return [];
    }
    const plays = this.props.steps.filter((step) => step.parentSeq === null);
    return plays
      .flatMap((play, index) => {
        const lanes = play.mergedLanes();
        const paths = lanes?.conflictPaths() ?? [];
        const unmarked = (lanes?.waitingForAChoice() ?? []).map((conflict) => ({
          paths: conflict.paths,
          names: conflict.names,
        }));
        return paths.length === 0 && unmarked.length === 0
          ? []
          : [
              {
                seq: play.seq,
                paths,
                unmarked,
                ...this.lanesJoinedAt(play.seq),
                playedSince: plays
                  .slice(index + 1)
                  .some(({ stepId }) => stepId !== play.stepId),
              },
            ];
      })
      .toReversed();
  }

  private lanesJoinedAt(seq: number): Pick<LeftConflict, "lanes" | "place"> {
    const joined = this.playChosenAt(seq);
    const placed = joined === null ? null : this.placesAt(joined);
    const places = placed?.kind === "places" ? placed.places : [];
    return {
      lanes: places.map(({ slug }) => slug),
      place: places[0] ?? null,
    };
  }

  public unresolvedConflict(): UnresolvedConflict | null {
    const play = this.currentPlay();
    if (
      play === null ||
      play.isIn("success") ||
      this.isOver() ||
      this.path().snapshotStep(play.seq)?.kind !== "merge"
    ) {
      return null;
    }
    const lane =
      this.props.steps
        .findLast(
          (one) =>
            one.parentSeq === null &&
            one.stepId === play.stepId &&
            one.mergedLanes() !== null,
        )
        ?.mergedLanes()
        ?.inConflict() ?? null;
    return lane === null
      ? null
      : { seq: play.seq, lane, leavable: this.isLeavable(lane) };
  }

  private isLeavable(lane: string): boolean {
    const current = this.currentStep();
    return (
      current !== null &&
      this.standsStill() &&
      !current.isIn("canceled") &&
      this.resolvedLaneOf(current) === lane
    );
  }

  private isResolvedBy(seq: number, current: StepRunEntity | null): boolean {
    return current?.parentSeq === seq && current.resolveTarget() !== null;
  }

  private resolvedLaneOf(step: StepRunEntity): string | null {
    const target = step.resolveTarget();
    return target?.kind === "resolve" ? target.lane : null;
  }

  private reviews(merge: StepRunEntity): boolean {
    const step = this.path().snapshotStep(merge.seq);
    return (
      step?.kind === "merge" &&
      step.resolve.always &&
      !this.props.steps.some(
        (one) =>
          one.parentSeq === merge.seq && one.resolveTarget()?.kind === "review",
      )
    );
  }

  private resolves(
    merge: StepRunEntity,
    { lane, nextSessionId, at }: ResolveInput,
  ): GoneOn {
    const step = merge.resolveRun({
      runId: this.id,
      seq: (this.props.steps.at(-1)?.seq ?? merge.seq) + 1,
      sessionId: nextSessionId,
      lane,
      at,
    });
    this.added(step, at);
    merge.becomes("running", at);
    this.settles("running", at);
    return { kind: "next", step };
  }

  private awaitsAChoice(
    merge: StepRunEntity,
    { lane, at }: Pick<ResolveInput, "lane" | "at">,
  ): VariantAnswered {
    this.resolves(merge, { lane, nextSessionId: null, at });
    const step = this.currentStep() ?? merge;
    this.resolveHeld({ step, failure: "choice", at });
    return { kind: "held" };
  }

  private resolveHeld({
    step,
    failure,
    at,
  }: {
    step: StepRunEntity;
    failure: "markers" | "agent" | "choice";
    at: Date;
  }): void {
    step.checkFails(failure, at);
    step.holds(at);
    this.runs().parentOf(step)?.becomes("waiting", at);
    this.settles("waiting", at);
  }

  private checks(step: StepRunEntity, at: Date): boolean {
    if (step.endedAt !== null || step.isIn("waiting")) {
      return false;
    }
    step.becomes("waiting", at);
    this.settles("running", at);
    return true;
  }

  private placesAt(parent: StepRunEntity): VariantPlaces {
    return this.runs().placesOf(parent, {
      key: this.props.key ?? this.id,
      round: this.path().playAt(parent.seq).round,
      variantSteps,
    });
  }

  private variantStepAt(seq: number): VariantStep | null {
    return variantSteps.variantStepOf(this.path().snapshotStep(seq));
  }

  private playChosenAt(seq: number): StepRunEntity | null {
    const step = this.path().snapshotStep(seq);
    const target =
      step?.kind === "choose"
        ? step.variants
        : step?.kind === "merge"
          ? step.joins
          : null;
    return (
      this.props.steps.findLast(
        (one) =>
          one.parentSeq === null && one.stepId === target && one.seq < seq,
      ) ?? null
    );
  }

  public currentPlay(): StepRunEntity | null {
    return this.props.steps.findLast((step) => step.parentSeq === null) ?? null;
  }

  public liveSeqs(): number[] {
    const lanes = this.liveLanes();
    if (lanes !== null) {
      return lanes.map(({ seq }) => seq);
    }
    const current = this.currentStep();
    return current === null || this.isOver() ? [] : [current.seq];
  }

  public lanesToRemake(seqs: readonly number[]): LanesToRemake | null {
    const play = this.ownPlay();
    const variantStep = play === null ? null : this.variantStepAt(play.seq);
    const placed = play === null ? null : this.placesAt(play);
    const start = play?.startCommit ?? null;
    if (
      play === null ||
      variantStep === null ||
      placed?.kind !== "places" ||
      start === null
    ) {
      return null;
    }
    const lanes = this.lanesOf(play).flatMap(({ seq, item, attempt }) => {
      const index = item?.index ?? -1;
      const place = placed.places[index] ?? null;
      return place === null || !seqs.includes(seq)
        ? []
        : [{ seq, attempt, index, place }];
    });
    return {
      runId: this.id,
      taskId: this.taskId,
      seq: play.seq,
      variantStep,
      start,
      lanes,
    };
  }

  public lanesAwaitWorktree(seqs: readonly number[], at: Date): void {
    for (const lane of this.runningLanes()) {
      if (seqs.includes(lane.seq)) {
        lane.losesSession(at);
      }
    }
  }

  public lanesHaveWorktree(
    lanes: readonly LaneWithWorktree[],
    at: Date,
  ): StepRunEntity[] {
    return this.runningLanes().flatMap((lane) => {
      const made = lanes.find(
        ({ seq, attempt }) => seq === lane.seq && attempt === lane.attempt,
      );
      if (made === undefined) {
        return [];
      }
      lane.resumes(made.sessionId, at);
      return [lane];
    });
  }

  public isLaneAt(seq: number): boolean {
    const step = this.stepAt(seq);
    return step !== null && this.isLane(step);
  }

  public stopAt(seq: number): RouteStop | null {
    const stop = this.path().stop();
    const current = this.currentStep();
    if (current?.seq === seq || this.isResolvedBy(seq, current)) {
      return stop;
    }
    const step = this.stepAt(seq);
    const failedBeside =
      step !== null &&
      step.isIn("failed") &&
      this.isLane(step) &&
      step.parentSeq === this.currentPlay()?.seq;
    return failedBeside && stop?.kind === "failed" ? stop : null;
  }

  public shownStatusOf(seq: number): RunStatus | null {
    return this.stopAt(seq)?.kind === "needs"
      ? "waiting"
      : (this.stepAt(seq)?.status ?? null);
  }

  public sessionFrom(before = Number.POSITIVE_INFINITY): string | null {
    return (
      this.props.steps.findLast(
        (step) =>
          step.seq < before && step.sessionId !== null && !this.isLane(step),
      )?.sessionId ?? null
    );
  }

  public runningLanes(): StepRunEntity[] {
    return (this.liveLanes() ?? []).filter((lane) => lane.isIn("running"));
  }

  public closingLanes(): number[] {
    return this.isOver()
      ? this.props.steps
          .filter((step) => this.isLane(step))
          .map(({ seq }) => seq)
      : [];
  }

  private isOwn(seq: number): boolean {
    return this.variantStepAt(seq)?.workspace === "own";
  }

  private isLane(step: StepRunEntity): boolean {
    return step.parentSeq !== null && this.isOwn(step.parentSeq);
  }

  private laneSeqsOf(play: StepRunEntity): number[] {
    return this.lanesOf(play).map((lane) => lane.seq);
  }

  private lanesOf(play: StepRunEntity): StepRunEntity[] {
    return this.isOwn(play.seq)
      ? this.props.steps.filter((step) => step.parentSeq === play.seq)
      : [];
  }

  private ownPlay(): StepRunEntity | null {
    const play = this.currentPlay();
    return play?.endedAt === null &&
      !this.isOver() &&
      this.lanesOf(play).length > 0
      ? play
      : null;
  }

  private liveLanes(): StepRunEntity[] | null {
    const play = this.ownPlay();
    return play === null
      ? null
      : this.lanesOf(play).filter((lane) => lane.isUnfinished());
  }

  private liveAt(seq: number): StepRunEntity | null {
    const lanes = this.liveLanes();
    if (lanes !== null) {
      return lanes.find((lane) => lane.seq === seq) ?? null;
    }
    const current = this.currentStep();
    return current?.seq === seq && !this.isEndedVariant(current)
      ? current
      : null;
  }

  private laneOrCurrentAt(seq: number): StepRunEntity | null {
    const play = this.currentPlay();
    const lanes = play === null ? [] : this.lanesOf(play);
    if (play !== null && lanes.length > 0) {
      return seq === play.seq
        ? (lanes.at(-1) ?? null)
        : (lanes.find((lane) => lane.seq === seq) ?? null);
    }
    const current = this.currentStep();
    return current?.seq === seq || this.isResolvedBy(seq, current)
      ? current
      : null;
  }

  private laneLimitAt(step: StepRunEntity): string | null {
    if (!this.isOwn(step.seq) || step.items === null) {
      return null;
    }
    const index = this.props.snapshot.steps.findIndex(
      ({ id }) => id === step.stepId,
    );
    return (
      forkNesting.laneLimitOf(
        {
          stepId: step.stepId,
          step: index,
          workspace: "own",
          lanes: null,
          forks: [],
        },
        step.items.length,
      )?.reason ?? null
    );
  }

  private lanesStarted(
    play: StepRunEntity,
    { commit, failed, laneSessionIds, at }: LanesStart,
  ): VariantAnswered {
    play.startsFrom(commit, at);
    const lanes = (play.items ?? []).flatMap((_, index) => {
      const lane = this.runs().itemOf(play, {
        index,
        sessionId: laneSessionIds[index] ?? null,
        at,
      });
      return lane === null ? [] : [this.added(lane, at)];
    });
    for (const { index, reason } of failed) {
      const lane = lanes.find((one) => one.item?.index === index) ?? null;
      if (lane !== null) {
        lane.losesSession(at);
        lane.fails(reason, at);
        this.ends({ current: lane, status: "failed", at });
      }
    }
    return {
      kind: "lanes",
      steps: lanes.filter((lane) => lane.isIn("running")),
    };
  }

  private laneEnded({
    current,
    status,
    at,
  }: {
    current: StepRunEntity;
    status: "success" | "failed";
    at: Date;
  }): { kind: "held" } {
    this.ends({ current, status, at });
    this.lanesSettle(at);
    return { kind: "held" };
  }

  private laneGoesOn(lane: StepRunEntity, at: Date): void {
    if (lane.isIn("suspended") || this.isOver()) {
      return;
    }
    if (this.path().missingOf(lane.seq).length > 0) {
      lane.holds(at);
      this.#pending = this.#pending.stepHeld(lane.seq);
      this.lanesSettle(at);
      return;
    }
    this.laneEnded({ current: lane, status: "success", at });
  }

  private laneWaits(lane: StepRunEntity, at: Date): boolean {
    if (lane.isIn("waiting")) {
      return false;
    }
    lane.becomes("waiting", at);
    this.lanesSettle(at);
    return true;
  }

  public laneSessionsNotCreated(seqs: readonly number[], at: Date): boolean {
    const lost = this.runningLanes().filter(({ seq }) => seqs.includes(seq));
    for (const lane of lost) {
      lane.losesSession(at);
      lane.becomes("interrupted", at);
    }
    if (lost.length > 0) {
      this.lanesSettle(at);
    }
    return lost.length > 0;
  }

  private lanesSettle(at: Date): void {
    const live = this.liveLanes() ?? [];
    const status =
      live.length === 0 || live.some((lane) => lane.isIn("running"))
        ? "running"
        : live.some((lane) => lane.isIn("interrupted"))
          ? "interrupted"
          : "waiting";
    this.ownPlay()?.becomes(status, at);
    this.settles(status, at);
  }

  private lanesSetAside(
    play: StepRunEntity,
    {
      outcome,
      nextSessionId,
      at,
    }: Omit<VariantAnswerInput<VariantSetAside>, "seq">,
  ): VariantAnswered {
    if (outcome.kind === "failed") {
      play.fails(outcome.reason, at);
      play.records(this.runs().collected(play), at);
      this.ends({ current: play, status: "failed", at });
      this.settles("waiting", at);
      return { kind: "held" };
    }
    return this.variantsEnded(play, { nextSessionId, at });
  }

  public rerunVariantsAt(seq: number): StepRunEntity[] {
    const play = this.currentPlay();
    const again =
      play === null || !this.standsStill() || this.isPausedAfterSuccessAt(seq)
        ? []
        : this.lanesToRerun(play, seq);
    return again.some((lane) => lane.seq === seq) ? again : [];
  }

  private lanesToRerun(play: StepRunEntity, seq: number): StepRunEntity[] {
    return this.lanesOf(play).filter(
      (lane) =>
        lane.isIn("failed") ||
        lane.isIn("interrupted") ||
        (lane.isHeld() && (seq === play.seq || seq === lane.seq)),
    );
  }

  private rerunLanes({
    seq,
    laneSessionIds = [],
    at,
  }: RerunInput): StepRunEntity[] | null {
    const play = this.currentPlay();
    const lanes = play === null ? [] : this.lanesOf(play);
    if (
      play === null ||
      lanes.length === 0 ||
      !this.standsStill() ||
      (seq !== play.seq && !lanes.some((lane) => lane.seq === seq))
    ) {
      return null;
    }
    const again = this.lanesToRerun(play, seq);
    if (again.length === 0) {
      return this.setsAsideAgain(play, at);
    }
    for (const lane of again) {
      const index = lane.item?.index ?? -1;
      lane.reruns(
        this.sessionFor(
          this.path().placeOf(play.seq),
          laneSessionIds[index] ?? null,
        ),
        at,
      );
    }
    play.becomes("running", at);
    this.settles("running", at);
    return again;
  }

  private setsAsideAgain(play: StepRunEntity, at: Date): StepRunEntity[] {
    if (!play.isIn("failed")) {
      return [];
    }
    play.becomes("running", at);
    this.settles("running", at);
    return [play];
  }

  private isIn(kind: VariantPhaseKind, seq: number): boolean {
    const phase = this.variantPhase();
    return phase?.kind === kind && phase.seq === seq;
  }

  private phases(): VariantPhaseVO {
    const live = this.liveLanes();
    const current = this.currentStep();
    const parent = current === null ? null : this.runs().parentOf(current);
    return new VariantPhaseVO({
      steps: this.props.snapshot.steps,
      over: this.isOver(),
      current: current === null ? null : phaseStepOf(current),
      parent: parent === null ? null : phaseStepOf(parent),
      children: this.props.steps.filter(
        (step) => current !== null && step.parentSeq === current.seq,
      ).length,
      lanesLive: live === null ? null : live.length,
      variantStepIds: this.props.snapshot.steps
        .filter((step) => variantSteps.variantStepOf(step) !== null)
        .map(({ id }) => id),
    });
  }

  public parent(): RunParent | null {
    return this.props.parent;
  }

  public numberIn(runs: readonly FlowRunAggregate[]): number {
    return runs.filter(
      (other) =>
        this.sameFlowAs(other) &&
        (other.startedAt.getTime() < this.startedAt.getTime() ||
          (other.startedAt.getTime() === this.startedAt.getTime() &&
            other.id <= this.id)),
    ).length;
  }

  public startsAgainAt(now: Date): Date {
    return new Date(Math.max(now.getTime(), this.startedAt.getTime() + 1));
  }

  public isOneOfManyIn(runs: readonly FlowRunAggregate[]): boolean {
    return runs.some((other) => other.id !== this.id && this.sameFlowAs(other));
  }

  public nextNumberIn(runs: readonly FlowRunAggregate[]): number {
    return runs.filter((other) => this.sameFlowAs(other)).length + 1;
  }

  public keptFromNumberIn(runs: readonly FlowRunAggregate[]): number | null {
    const runId = this.steps.find((step) => step.isKept())?.keptRunId() ?? null;
    return runs.find(({ id }) => id === runId)?.numberIn(runs) ?? null;
  }

  private sameFlowAs(other: FlowRunAggregate): boolean {
    return (
      other.taskId === this.taskId && other.snapshot.name === this.snapshot.name
    );
  }

  public get ref(): FlowRef {
    return this.props.ref;
  }

  public get source(): FlowSource | null {
    return this.props.source;
  }

  public toolsCompared(snapshot: FlowSnapshot): void {
    this.props.snapshot = snapshot;
  }

  public get snapshot(): FlowSnapshot {
    return this.props.snapshot;
  }

  public get status(): RunStatus {
    return this.props.status;
  }

  public get steps(): readonly StepRunEntity[] {
    return this.props.steps;
  }

  public get startedAt(): Date {
    return this.props.startedAt;
  }

  public get endedAt(): Date | null {
    return this.props.endedAt;
  }

  public get pausedAt(): Date | null {
    return this.props.pausedAt;
  }

  public isPaused(): boolean {
    return this.props.pausedAt !== null && !this.isOver();
  }

  public endedPaused(): boolean {
    return this.props.pausedAt !== null && this.isOver();
  }

  public stepAt(seq: number): StepRunEntity | null {
    return this.props.steps.find((step) => step.seq === seq) ?? null;
  }

  public get kept(): KeptResults | null {
    return this.props.kept;
  }

  public runs(): StepRunsEntity {
    return new StepRunsEntity({
      id: this.id,
      props: {
        snapshot: this.props.snapshot,
        steps: this.props.steps,
        kept: this.props.kept,
      },
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
    });
  }

  public currentStep(): StepRunEntity | null {
    return this.props.steps.at(-1) ?? null;
  }

  public stepToOpen(): StepRunEntity | null {
    const left = this.liveLanes() ?? [];
    return (
      left.find((lane) => lane.isIn("interrupted")) ??
      left[0] ??
      this.currentStep()
    );
  }

  public path(): RunPathVO {
    return new RunPathVO({
      steps: this.props.snapshot.steps,
      played: this.props.steps.map((step) => step.played()),
      runStatus: this.props.status,
      paused: this.isPaused(),
    });
  }

  public isOver(): boolean {
    return OVER.has(this.props.status);
  }

  public waitsForPerson(): boolean {
    if (this.isOver()) {
      return false;
    }
    const stop = this.path().stop();
    return (
      this.isPaused() ||
      this.props.status === "suspended" ||
      (stop !== null && stop.kind !== "failed") ||
      this.props.steps.some(
        (step) => step.isHeld() || step.isIn("suspended"),
      ) ||
      this.unresolvedConflict() !== null
    );
  }

  public hasOpenLanes(): boolean {
    return !this.isOver() && this.props.steps.some((step) => this.isLane(step));
  }

  public choiceAt(seq: number): Choice | null {
    const step = this.path().snapshotStep(seq);
    return step?.kind === "choose" ? this.runs().choiceOf(step, seq) : null;
  }

  public heldFor(seq: number): string[] {
    return this.stepAt(seq)?.isHeld() === true
      ? this.path().missingOf(seq)
      : [];
  }

  public get takenBack(): readonly number[] {
    return this.#pending.takenBack;
  }

  public get version(): number {
    return this.props.version;
  }

  public saved(): void {
    this.props.version += 1;
    this.#pending = PendingEndsVO.none();
    this.#endedWell = this.playsEndedWell();
    this.#startLabels = [];
  }

  public isPast(sessionId: string): boolean {
    const step = this.runs().stepOf(sessionId);
    return (
      this.isOver() || step === null || this.laneOrCurrentAt(step.seq) === null
    );
  }

  public movedOnFrom(sessionId: string): boolean {
    const step = this.runs().playedIn(sessionId);
    return (
      step !== null &&
      (this.isOver() || step.endedAt !== null || step.sessionId !== sessionId)
    );
  }

  public playedBy(sessionId: string): StepRunEntity | null {
    const step = this.props.steps.findLast(
      (played) => played.sessionId === sessionId,
    );
    return step?.endedAt === null && !this.isOver() ? step : null;
  }

  public endsToTell(): (
    | FlowStepFailedEvent
    | FlowStepHeldEvent
    | FlowRunEndedEvent
  )[] {
    const { failed, held, finished } = this.#pending;
    const said = {
      runId: this.id,
      taskId: this.taskId,
      flow: this.snapshot.name,
    };
    if (finished !== null) {
      const { status, at } = finished;
      const last = this.currentStep();
      return this.props.parent === null &&
        last !== null &&
        (status === "success" || status === "failed")
        ? [new FlowRunEndedEvent({ ...said, seq: last.seq, status, at })]
        : [];
    }
    const heldStep = held === null ? null : this.path().snapshotStep(held);
    if (held !== null && heldStep !== null) {
      const missing = this.heldFor(held);
      return missing.length === 0
        ? []
        : [
            new FlowStepHeldEvent({
              ...said,
              seq: held,
              step: heldStep.id,
              missing,
            }),
          ];
    }
    const step = failed === null ? null : this.path().snapshotStep(failed);
    if (failed === null || step === null || this.props.status !== "waiting") {
      return [];
    }
    const stop = this.path().stop();
    return [
      new FlowStepFailedEvent({
        ...said,
        seq: failed,
        step: step.id,
        failure: this.stepAt(failed)?.failure ?? null,
        limit:
          stop?.kind === "limit"
            ? { max: stop.max, target: stop.target }
            : null,
      }),
    ];
  }

  public labelsFound(): FlowLabelsFoundEvent[] {
    const labels = [
      ...this.#startLabels.map((label) => ({ ...label, step: null })),
      ...this.snapshot.labels.flatMap(({ key, value }): RunLabel[] => {
        if (value.kind !== "output") {
          return [];
        }
        const play = this.runs().lastPlayOf(value.step);
        const found = play?.outputs[value.key]?.trim() ?? "";
        return play?.isIn("success") === true &&
          !this.#endedWell.has(playOf(play)) &&
          found !== ""
          ? [{ key, value: found, step: value.step }]
          : [];
      }),
    ];
    return labels.length === 0
      ? []
      : [
          new FlowLabelsFoundEvent({
            runId: this.id,
            taskId: this.taskId,
            flow: this.snapshot.name,
            labels,
          }),
        ];
  }

  private playsEndedWell(): ReadonlySet<string> {
    return new Set(
      this.props.steps
        .filter((step) => step.parentSeq === null && step.isIn("success"))
        .map(playOf),
    );
  }

  public advance({
    fromSeq,
    nextSessionId,
    at,
  }: AdvanceInput): StepRunEntity | null {
    if (this.ownPlay() !== null) {
      const lane = this.liveAt(fromSeq);
      if (lane !== null) {
        this.laneGoesOn(lane, at);
      }
      return null;
    }
    const current = this.currentStep();
    if (
      current?.seq !== fromSeq ||
      current.isIn("suspended") ||
      this.isEndedVariant(current) ||
      this.isOver() ||
      this.path().isHeldOnRoute()
    ) {
      return null;
    }
    if (this.resolvedLaneOf(current) !== null) {
      this.checks(current, at);
      return null;
    }
    if (
      this.runs().isLastOfPlay(current) &&
      this.path().routeOf(fromSeq).kind === "end"
    ) {
      return null;
    }
    if (this.path().missingOf(fromSeq).length > 0) {
      this.holds(current, at);
      return null;
    }
    const gone = this.goesOn({ current, status: "success", nextSessionId, at });
    return gone.kind === "next" ? gone.step : null;
  }

  public playsAttempt(seq: number, attempt: number | null): boolean {
    return attempt === null || this.stepAt(seq)?.attempt === attempt;
  }

  public scriptEnded({
    seq,
    status,
    failure = null,
    nextSessionId,
    outputs,
    at,
  }: ScriptEndInput): ScriptEnd {
    const current = this.liveAt(seq);
    const kind = this.path().snapshotStep(seq)?.kind;
    if (
      current === null ||
      (kind !== "script" && kind !== "tool" && kind !== "workflow") ||
      !(
        current.isIn("running") ||
        (kind === "workflow" && current.isIn("waiting"))
      ) ||
      this.isOver()
    ) {
      return { kind: "ignored" };
    }
    current.records(outputs, at);
    if (failure !== null) {
      current.fails(failure, at);
    } else if (current.budgetReachedAt !== null) {
      return this.budgetEnded({ current, nextSessionId, at });
    }
    if (this.isLane(current)) {
      if (status === "success") {
        this.laneGoesOn(current, at);
        return { kind: "held" };
      }
      return this.laneEnded({ current, status: "failed", at });
    }
    if (
      status === "error" ||
      (status === "failed" && !this.path().decides(seq))
    ) {
      return this.stops(current, at);
    }
    if (status === "success" && this.path().missingOf(seq).length > 0) {
      this.holds(current, at);
      return { kind: "held" };
    }
    return this.goesOn({ current, status, nextSessionId, at });
  }

  public budgetReached({
    seq,
    nextSessionId,
    at,
  }: BudgetReachedInput): ScriptEnd {
    const current = this.liveAt(seq);
    if (
      !current?.item ||
      !current.isIn("running") ||
      current.budgetReachedAt !== null ||
      this.isOver()
    ) {
      return { kind: "ignored" };
    }
    current.reachesBudget(at);
    const kind = this.path().snapshotStep(seq)?.kind;
    if (kind === "script" || kind === "tool") {
      this.touch(at);
      return { kind: "held" };
    }
    return this.budgetEnded({ current, nextSessionId, at });
  }

  private budgetEnded({
    current,
    nextSessionId,
    at,
  }: BudgetEndInput): ScriptEnd {
    return this.isLane(current)
      ? this.laneEnded({ current, status: "success", at })
      : this.goesOn({ current, status: "success", nextSessionId, at });
  }

  public losesSessionAt(seq: number, at: Date): void {
    this.stepAt(seq)?.losesSession(at);
    this.touch(at);
  }

  public startFailed({ seq, reason, at }: StepFailInput): boolean {
    const current = this.unfinishedAt(seq);
    if (current === null) {
      return false;
    }
    current.losesSession(at);
    if (current.resolveTarget() === null) {
      this.failsNow(current, { reason, at });
      return true;
    }
    current.fails(reason, at);
    this.stops(current, at);
    return true;
  }

  public stepFailed({ seq, reason, at }: StepFailInput): boolean {
    const current = this.unfinishedAt(seq);
    if (current === null) {
      return false;
    }
    this.failsNow(current, { reason, at });
    return true;
  }

  public sessionEnded({ seq, reason, at }: StepFailInput): boolean {
    const current = this.unfinishedAt(seq);
    if (current === null || !this.isWorking(current)) {
      return false;
    }
    this.failsNow(current, { reason, at });
    return true;
  }

  public interruptAt(seq: number, at: Date): boolean {
    const current = this.unfinishedAt(seq);
    if (current === null || !this.isWorking(current)) {
      return false;
    }
    for (const step of this.liveLanes() ?? [current]) {
      if (this.isWorking(step)) {
        this.runs().marks({ step, status: "interrupted", at });
      }
    }
    this.settles("interrupted", at);
    return true;
  }

  public worksAt(seq: number): boolean {
    const current = this.unfinishedAt(seq);
    return current !== null && this.isWorking(current);
  }

  private isWorking(step: StepRunEntity): boolean {
    return (
      step.isIn("running") ||
      (step.isIn("waiting") &&
        this.path().snapshotStep(step.seq)?.kind === "workflow")
    );
  }

  private unfinishedAt(seq: number): StepRunEntity | null {
    const current = this.liveAt(seq);
    const works =
      current?.endedAt === null && !current.isIn("suspended") && !this.isOver();
    return works ? current : null;
  }

  private failsNow(
    current: StepRunEntity,
    { reason, at }: Omit<StepFailInput, "seq">,
  ): void {
    current.fails(reason, at);
    if (current.resolveTarget() !== null) {
      this.resolveHeld({ step: current, failure: "agent", at });
    } else if (this.isLane(current)) {
      this.laneEnded({ current, status: "failed", at });
    } else {
      this.stops(current, at);
    }
  }

  public workflowRunStarted({
    seq,
    runId,
    at,
  }: {
    seq: number;
    runId: string;
    at: Date;
  }): boolean {
    const current = this.liveAt(seq);
    if (
      current === null ||
      this.path().snapshotStep(seq)?.kind !== "workflow" ||
      !current.isIn("running") ||
      this.isOver() ||
      current.workflowRunId === runId
    ) {
      return false;
    }
    current.runsWorkflow(runId, at);
    this.touch(at);
    return true;
  }

  public hasFailedStep(): boolean {
    return !this.isOver() && this.path().stop()?.kind === "failed";
  }

  public givesUp(at: Date): boolean {
    if (!this.hasFailedStep()) {
      return false;
    }
    this.closes("failed", at);
    return true;
  }

  public isVariantAt(seq: number): boolean {
    const step = this.stepAt(seq);
    const play = step === null ? null : this.runs().parentOf(step);
    return play !== null && this.isChosenFrom(play);
  }

  public waitsOnChild(seq: number): boolean {
    const current = this.currentStep();
    return (
      !this.isOver() &&
      current?.seq === seq &&
      current.isIn("running") &&
      !this.isIn("starting", seq) &&
      this.path().snapshotStep(seq)?.kind === "flow"
    );
  }

  public childEnded({
    seq,
    status,
    failure = null,
    nextSessionId,
    outputs,
    at,
  }: ChildEndInput): ScriptEnd {
    const current = this.currentStep();
    if (current === null || !this.waitsOnChild(seq)) {
      return { kind: "ignored" };
    }
    if (status !== "success") {
      if (failure !== null) {
        current.fails(failure, at);
      }
      return this.stops(current, at);
    }
    current.records(outputs, at);
    return this.goesOn({ current, status, nextSessionId, at });
  }

  public replyEnded({ seq, marker, at }: ReplyEndInput): boolean {
    const current = this.liveAt(seq);
    const step = this.path().snapshotStep(seq);
    if (
      current === null ||
      step === null ||
      this.isOver() ||
      this.path().isHeldOnRoute()
    ) {
      return false;
    }
    if (this.isLane(current)) {
      return this.laneWaits(current, at);
    }
    if (this.resolvedLaneOf(current) !== null) {
      return this.checks(current, at);
    }
    const routed = this.path().routeOf(seq);
    if (
      routed.kind === "end" &&
      this.runs().isLastOfPlay(current) &&
      (step.transition === "waits" || marker)
    ) {
      if (this.path().missingOf(seq).length > 0) {
        this.holds(current, at);
        return true;
      }
      this.finish({ current, status: "success", at });
      return true;
    }
    if (this.props.status === "waiting" && current.isIn("waiting")) {
      return false;
    }
    this.runs().marks({ step: current, status: "waiting", at });
    this.settles("waiting", at);
    return true;
  }

  public recordOutput({ seq, output, at }: OutputInput): boolean {
    const current = this.liveAt(seq);
    if (current === null || this.isOver()) {
      return false;
    }
    current.adds(output, at);
    this.touch(at);
    return true;
  }

  public entered({ seq, output, nextSessionId, at }: EnterInput): Entered {
    const current = this.liveAt(seq);
    if (
      current === null ||
      !current.isHeld() ||
      !this.path().missingOf(seq).includes(output.key) ||
      !this.recordOutput({ seq, output, at })
    ) {
      return { kind: "ignored" };
    }
    if (this.path().missingOf(seq).length > 0) {
      return { kind: "recorded" };
    }
    if (this.isLane(current)) {
      this.laneEnded({ current, status: "success", at });
      return { kind: "recorded" };
    }
    const gone = this.goesOn({
      current,
      status: "success",
      nextSessionId,
      at,
    });
    return gone.kind === "held" ? { kind: "recorded" } : gone;
  }

  public oneMoreRound({
    seq,
    nextSessionId,
    at,
  }: OneMoreRoundInput): StepRunEntity | null {
    const current = this.currentStep();
    if (current?.seq !== seq || this.path().stop()?.kind !== "limit") {
      return null;
    }
    const status = current.isIn("failed") ? "failed" : "success";
    const gone = this.goesOn({
      current,
      status,
      beyondLimit: true,
      nextSessionId,
      at,
    });
    return gone.kind === "next" ? gone.step : null;
  }

  public rerun(input: RerunInput): StepRunEntity | null {
    const { seq, sessionId, at } = input;
    this.refusesAfterSuccessAt(seq);
    const lanes = this.rerunLanes(input);
    if (lanes !== null) {
      return lanes[0] ?? null;
    }
    const current = this.laneOrCurrentAt(seq);
    if (
      current === null ||
      !this.standsStill() ||
      this.path().skippedFor(seq).length > 0
    ) {
      return null;
    }
    const play = this.runs().parentOf(current);
    if (play !== null && this.everyVariantFailed(play)) {
      this.settles("running", at);
      this.entersStep({
        index: this.path().placeOf(play.seq),
        sessionId: null,
        at,
      });
      return this.currentPlay();
    }
    if (current.resolveTarget() !== null && play !== null) {
      if ((play.merge?.failure ?? null) !== null) {
        return this.checksAgain(current, { merge: play, at });
      }
      if (
        current.isIn("success") ||
        current.isIn("canceled") ||
        MergeChoiceVO.of(current).isAwaited()
      ) {
        return null;
      }
    }
    current.reruns(current.items === null ? sessionId : null, at);
    play?.becomes("running", at);
    if (this.stopsAtStart(current, at)) {
      return current;
    }
    if (this.asksAgain(current)) {
      current.suspendsAgain(at);
      this.settles("suspended", at);
      return current;
    }
    this.settles("running", at);
    return current;
  }

  private everyVariantFailed(play: StepRunEntity): boolean {
    const variants = this.variantsOf(play);
    return (
      play.isIn("failed") &&
      this.variantStepAt(play.seq) !== null &&
      variants.length === play.items?.length &&
      !variants.some((variant) => variant.isIn("success"))
    );
  }

  public interruptedSessionsAt(seq: number): StepRunEntity[] {
    const lanes = this.liveLanes();
    const steps = (lanes ?? [this.currentStep()]).flatMap((step) =>
      step?.isIn("interrupted") === true && step.sessionId !== null
        ? [step]
        : [],
    );
    const asked =
      steps.some((step) => step.seq === seq) ||
      (steps.length > 0 && this.ownPlay()?.seq === seq);
    return this.props.status === "interrupted" && asked ? steps : [];
  }

  public continues({ seq, at }: WorkStartInput): StepRunEntity[] | null {
    const steps = this.interruptedSessionsAt(seq);
    if (steps.length === 0) {
      return null;
    }
    for (const step of steps) {
      this.runs().marks({ step, status: "running", at });
    }
    this.settles("running", at);
    return steps;
  }

  public exited({ sessionId, exit, at }: SessionExitInput): boolean {
    const step = this.props.steps.find((one) => one.plays(sessionId));
    if (step === undefined) {
      return false;
    }
    step.exits({ sessionId, exit, at });
    this.touch(at);
    return true;
  }

  private refusesAfterSuccessAt(seq: number): void {
    if (this.isPausedAfterSuccessAt(seq)) {
      throw new FlowStepEndedWellException(
        "a step that ended well is not run again while its flow run is paused after it",
        { metadata: { runId: this.id, seq } },
      );
    }
  }

  private isPausedAfterSuccessAt(seq: number): boolean {
    return (
      this.path().stop()?.kind === "paused" &&
      this.laneOrCurrentAt(seq) !== null &&
      this.currentPlay()?.isIn("success") === true
    );
  }

  private checksAgain(
    current: StepRunEntity,
    { merge, at }: { merge: StepRunEntity; at: Date },
  ): StepRunEntity {
    if (!current.isIn("canceled")) {
      current.becomes("waiting", at);
    }
    merge.checksAgain(at);
    this.settles("running", at);
    return current;
  }

  private asksAgain(current: StepRunEntity): boolean {
    const step = this.path().snapshotStep(current.seq);
    return (
      step !== null &&
      suspension.suspends(step) &&
      !suspension.asksApproval(step) &&
      !this.phases().keepsVariant(current.stepId)
    );
  }

  public workStarted({ seq, at }: WorkStartInput): boolean {
    const current = this.liveAt(seq);
    if (
      current === null ||
      this.isOver() ||
      (this.props.status === "running" && current.isIn("running"))
    ) {
      return false;
    }
    const parent = this.runs().parentOf(current);
    if (current.resolveTarget() === null) {
      current.becomes("running", at);
      parent?.becomes("running", at);
    } else {
      current.reopens(at);
      parent?.mergeReopens(at);
    }
    this.settles("running", at);
    return true;
  }

  private isEndedVariant(step: StepRunEntity): boolean {
    return (
      (this.resolvedLaneOf(step) !== null &&
        (step.isIn("success") || step.isIn("canceled"))) ||
      this.isVariantOver(step)
    );
  }

  private isVariantOver(step: StepRunEntity): boolean {
    return (
      step.parentSeq !== null &&
      this.variantStepAt(step.parentSeq) !== null &&
      step.endedAt !== null &&
      !step.isHeld()
    );
  }

  public interrupt(at: Date): boolean {
    const current = this.currentStep();
    if (current === null || this.props.status !== "running") {
      return false;
    }
    const lanes = this.liveLanes()?.filter((lane) => lane.isIn("running"));
    for (const step of lanes ?? [current]) {
      this.runs().marks({ step, status: "interrupted", at });
    }
    this.settles("interrupted", at);
    return true;
  }

  public skip({ seq, to = null, nextSessionId, at }: SkipInput): GoneOn | null {
    const current = this.laneOrCurrentAt(seq);
    if (current !== null && this.unresolvedConflict() !== null) {
      throw new FlowStepInConflictException(
        "a merge step is not skipped while a lane's conflict is not resolved",
        { metadata: { runId: this.id, seq } },
      );
    }
    if (current === null || !this.isSkippable()) {
      return null;
    }
    const play = this.runs().parentOf(current) ?? current;
    const place = this.skipPlaceOf(current, { play, seq });
    if (place === "ended-variant") {
      return null;
    }
    if (place === "variant") {
      return this.skipsVariant({ variant: current, play, at });
    }
    if (place === "stopped-play") {
      this.playsVariantsLeft(play, at);
      return { kind: "held" };
    }
    const target = this.path().skipTo(play.seq, to);
    if (target === null) {
      return null;
    }
    if (place === "last-variant") {
      const gone = this.skipsVariant({ variant: current, play, at });
      play.leadsTo(target, at);
      return gone;
    }
    const unfinished = this.lanesOf(play).filter((lane) => lane.isUnfinished());
    const ended =
      this.variantStepAt(play.seq) === null ? [current] : unfinished;
    for (const step of ended.filter((one) => one.seq !== play.seq)) {
      step.records({}, at);
      this.skips(step, at);
    }
    return this.skipsPlay({ play, to: target, nextSessionId, at });
  }

  public skipTargetsAt(seq: number): SkipTarget[] | null {
    const current = this.laneOrCurrentAt(seq);
    if (current === null || this.unresolvedConflict() !== null) {
      return null;
    }
    if (!this.isSkippable()) {
      return [];
    }
    const play = this.runs().parentOf(current) ?? current;
    const place = this.skipPlaceOf(current, { play, seq });
    if (place === "ended-variant") {
      return null;
    }
    return place === "step" || place === "last-variant"
      ? this.path().skipTargets(play.seq)
      : [];
  }

  private isSkippable(): boolean {
    const stop = this.path().stop()?.kind;
    return (
      this.props.status === "interrupted" ||
      stop === "failed" ||
      stop === "needs"
    );
  }

  private skipPlaceOf(
    step: StepRunEntity,
    { play, seq }: { play: StepRunEntity; seq: number },
  ): SkipPlace {
    if (seq === play.seq || this.variantStepAt(play.seq) === null) {
      return "step";
    }
    if (play.endedAt !== null) {
      return this.stoppedShort(play) ? "stopped-play" : "step";
    }
    if (step.endedAt !== null) {
      return "ended-variant";
    }
    const others = this.variantsOf(play).filter((one) => one.seq !== step.seq);
    const last =
      others.length + 1 === play.items?.length &&
      others.every((one) => one.skippedAt !== null);
    return last ? "last-variant" : "variant";
  }

  private stoppedShort(play: StepRunEntity): boolean {
    const variants = this.variantsOf(play);
    return (
      play.isIn("failed") &&
      this.isChosenFrom(play) &&
      (variants.length < (play.items?.length ?? 0) ||
        variants.some((one) => one.isIn("success")))
    );
  }

  private skipsVariant({
    variant,
    play,
    at,
  }: {
    variant: StepRunEntity;
    play: StepRunEntity;
    at: Date;
  }): GoneOn {
    variant.records({}, at);
    this.skips(variant, at);
    if (this.ownPlay() === null) {
      this.playsVariantsLeft(play, at);
    } else {
      this.lanesSettle(at);
    }
    this.touch(at);
    return { kind: "held" };
  }

  private playsVariantsLeft(play: StepRunEntity, at: Date): void {
    play.becomes("running", at);
    const waits = this.isPaused() && this.ownPlay() === null;
    this.settles(waits ? "waiting" : "running", at);
  }

  private skipWaitsForResume(): boolean {
    return (
      this.isPaused() &&
      this.props.status === "waiting" &&
      this.ownPlay() === null &&
      this.phases().phase()?.kind === "setting-aside"
    );
  }

  private skipsPlay({ play, to, nextSessionId, at }: PlaySkipInput): GoneOn {
    play.records({}, at);
    this.ends({ current: play, status: "canceled", at });
    play.skipsTo(to, at);
    const after = this.path().targetAfter(to);
    if (after.kind === "end") {
      this.closes("success", at);
      return { kind: "over", status: "success" };
    }
    if (this.isPaused()) {
      this.settles("waiting", at);
      return { kind: "held" };
    }
    this.settles("running", at);
    return this.entersStep({
      index: after.index,
      sessionId: nextSessionId,
      at,
    });
  }

  public restart({
    index,
    args,
    workflowRun = null,
    nextSessionId,
    at,
  }: RestartInput): GoneOn | null {
    if (this.isOver() && this.props.parent !== null) {
      throw new FlowChildRunOverException(
        "a child run that is over is played again by its parent's flow step",
        { metadata: { runId: this.id, parentRunId: this.props.parent.runId } },
      );
    }
    if (
      this.props.status === "running" ||
      !this.props.steps.some(
        ({ stepId }) => this.path().indexOf(stepId) === index,
      )
    ) {
      return null;
    }
    this.endsUnfinished(at);
    this.reopens(at);
    const skill = runsInSession(this.props.snapshot.steps[index]);
    const gone = this.entersStep({
      index,
      sessionId: nextSessionId,
      args: skill ? args : null,
      at,
    });
    if (gone.kind === "next" && workflowRun !== null) {
      gone.step.resumesWorkflow(workflowRun, at);
    }
    return gone;
  }

  public pause(at: Date): boolean {
    if (this.isOver() || this.isPaused()) {
      return false;
    }
    this.props.pausedAt = at;
    this.touch(at);
    return true;
  }

  public resume({ nextSessionId, at }: ResumeInput): GoneOn | null {
    if (!this.isPaused()) {
      return null;
    }
    if (this.skipWaitsForResume()) {
      this.props.pausedAt = null;
      this.settles("running", at);
      return { kind: "held" };
    }
    const stopped = this.path().stop()?.kind === "paused";
    this.props.pausedAt = null;
    this.touch(at);
    const play = this.currentStep();
    if (!stopped || play === null) {
      return { kind: "held" };
    }
    const routed = this.path().routeOf(this.path().playOf(play.seq).seq);
    if (routed.kind !== "step") {
      return { kind: "held" };
    }
    this.settles("running", at);
    return this.entersStep({
      index: routed.index,
      sessionId: nextSessionId,
      at,
    });
  }

  public cancel(at: Date, neverCreated: readonly string[] = []): boolean {
    if (this.isOver()) {
      return false;
    }
    for (const step of this.props.steps) {
      if (step.sessionId !== null && neverCreated.includes(step.sessionId)) {
        step.losesSession(at);
      }
    }
    this.endsUnfinished(at);
    this.closes("canceled", at);
    return true;
  }

  public answered(input: AnswerInput): Answered {
    const { seq, answerer, nextSessionId, at } = input;
    const current = this.runs().lastIn(seq, "suspended");
    const outputs = this.answerOutputs(input);
    if (current === null || outputs === null) {
      return { kind: "ignored" };
    }
    current.records(outputs, at);
    current.recordsAnswerer(answerer, at);
    this.settles("running", at);
    if (this.phases().keepsVariant(current.stepId)) {
      current.becomes("running", at);
      return { kind: "held" };
    }
    return this.goesOn({ current, status: "success", nextSessionId, at });
  }

  public approved({ seq, sessionId, answerer, at }: ApproveInput): boolean {
    const current = this.runs().lastIn(seq, "suspended");
    const step = this.path().snapshotStep(seq);
    if (current === null || !suspension.asksApproval(step)) {
      return false;
    }
    current.recordsAnswerer(answerer, at);
    current.resumes(step?.kind === "skill" ? sessionId : null, at);
    this.settles("running", at);
    return true;
  }

  public approvalFailed(seq: number, at: Date): boolean {
    const current = this.runs().lastIn(seq, "running");
    const step = this.path().snapshotStep(seq);
    if (current === null || !suspension.asksApproval(step)) {
      return false;
    }
    current.suspendsAgain(at);
    this.settles("suspended", at);
    return true;
  }

  public rejected({ seq, answerer, at }: RejectInput): boolean {
    const current = this.runs().lastIn(seq, "suspended");
    const step = this.path().snapshotStep(seq);
    if (current === null || !suspension.asksApproval(step)) {
      return false;
    }
    current.recordsAnswerer(answerer, at);
    this.finish({ current, status: "canceled", at });
    return true;
  }

  public notifyFailed(seq: number, at: Date): boolean {
    const current = this.runs().lastIn(seq, "suspended");
    if (current === null) {
      return false;
    }
    current.notifyFails(at);
    this.touch(at);
    return true;
  }

  public sessionNotCreated(seq: number, at: Date): boolean {
    if (this.isLaneAt(seq)) {
      return this.laneSessionsNotCreated([seq], at);
    }
    const current = this.currentStep();
    if (current?.seq !== seq || !current.isIn("running")) {
      return false;
    }
    if (
      current.attempt === 0 &&
      current.answer === null &&
      current.resolveTarget() === null &&
      this.waitsAgain(this.runs().stepBefore(seq))
    ) {
      return this.takeBack(seq, at);
    }
    current.losesSession(at);
    return this.interrupt(at);
  }

  private waitsAgain(before: StepRunEntity | null): boolean {
    const play = before === null ? null : this.runs().parentOf(before);
    const isPlain =
      play !== null &&
      play.items !== null &&
      this.variantStepAt(play.seq) === null;
    return (before?.sessionId ?? null) !== null && (play === null || isPlain);
  }

  public takeBack(seq: number, at: Date): boolean {
    const current = this.currentStep();
    const before = this.runs().stepBefore(seq);
    if (
      current?.seq !== seq ||
      current.endedAt !== null ||
      current.isIn("suspended") ||
      before === null ||
      this.isOver()
    ) {
      return false;
    }
    for (const step of this.runs().takenBack(current)) {
      this.props.steps = this.props.steps.filter((one) => one.seq !== step.seq);
      this.#pending = this.#pending.without(step.seq);
    }
    this.runs().parentOf(before)?.becomes("waiting", at);
    this.runs().marks({ step: before, status: "waiting", at });
    this.settles("waiting", at);
    return true;
  }

  private entersStep(input: StepStartInput): GoneOn {
    const { sessionId, at } = input;
    if (this.path().skippedBefore(input.index, Infinity).length > 0) {
      const needing = this.added(this.runs().needing(input), at);
      this.ends({ current: needing, status: "failed", at });
      this.settles("waiting", at);
      return { kind: "held" };
    }
    const { step, first } = this.runs().started(input);
    this.added(step, at);
    const snapshotStep = this.props.snapshot.steps[input.index];
    if (snapshotStep?.kind === "choose" && snapshotStep.decides) {
      return this.judgeDecides(step, { nextSessionId: sessionId, at });
    }
    if (step.isIn("suspended")) {
      this.settles("suspended", at);
      return { kind: "next", step };
    }
    if (this.mergesNothing(step)) {
      return this.goesOn({
        current: step,
        status: "success",
        nextSessionId: sessionId,
        at,
      });
    }
    if (
      this.stopsAtStart(step, at) ||
      this.isIn("starting", step.seq) ||
      this.isIn("merging", step.seq)
    ) {
      return { kind: "held" };
    }
    if (step.items === null || step.items.length > 0) {
      return first === null
        ? { kind: "next", step }
        : this.itemEntered(first, { nextSessionId: sessionId, at });
    }
    step.records(this.runs().collected(step), at);
    return this.goesOn({
      current: step,
      status: "success",
      nextSessionId: sessionId,
      at,
    });
  }

  private mergesNothing(step: StepRunEntity): boolean {
    const joined = this.isIn("merging", step.seq)
      ? this.playChosenAt(step.seq)
      : null;
    return joined !== null && this.placesAt(joined).kind === "failed";
  }

  private stopsAtStart(step: StepRunEntity, at: Date): boolean {
    const reason = this.startRefusalAt(step);
    if (reason === null && !this.isUndecided(step)) {
      return false;
    }
    if (reason !== null) {
      step.fails(reason, at);
    }
    this.stops(step, at);
    return true;
  }

  private startRefusalAt(step: StepRunEntity): string | null {
    const limit = this.laneLimitAt(step);
    if (limit !== null || !this.isIn("starting", step.seq)) {
      return limit;
    }
    const places = this.placesAt(step);
    return places.kind === "failed" ? places.reason : null;
  }

  private isUndecided(step: StepRunEntity): boolean {
    const snapshotStep = this.path().snapshotStep(step.seq);
    return (
      snapshotStep?.kind === "choose" &&
      snapshotStep.decides &&
      step.answer === null
    );
  }

  private judgeDecides(
    step: StepRunEntity,
    { nextSessionId, at }: { nextSessionId: string | null; at: Date },
  ): GoneOn {
    const choice = this.choiceAt(step.seq);
    const judge = this.path().snapshotStep(step.seq);
    const suggested = choice?.suggested ?? null;
    const outputs =
      choice === null || suggested === null
        ? null
        : choices.outputsOf(choice, suggested);
    if (outputs === null || judge?.kind !== "choose" || judge.judge === null) {
      this.ends({ current: step, status: "failed", at });
      this.settles("waiting", at);
      return { kind: "held" };
    }
    step.records(outputs, at);
    step.recordsAnswerer(
      {
        kind: "step",
        by: judge.judge.step,
        via: null,
        note: null,
        script: null,
      },
      at,
    );
    return (
      this.keeps(step) ??
      this.goesOn({ current: step, status: "success", nextSessionId, at })
    );
  }

  private keeps(step: StepRunEntity): GoneOn | null {
    return this.phases().keepsVariant(step.stepId) ? { kind: "held" } : null;
  }

  private answerOutputs(input: AnswerInput): Record<string, string> | null {
    const choice = this.choiceAt(input.seq);
    if (choice === null) {
      return suspension.outputsOf(this.path().snapshotStep(input.seq), input);
    }
    return Object.keys(input.fields).length > 0
      ? null
      : choices.outputsOf(choice, input.answer);
  }

  private itemEntered(
    item: StepRunEntity,
    { nextSessionId, at }: { nextSessionId: string | null; at: Date },
  ): GoneOn {
    if (!item.isKept()) {
      return { kind: "next", step: this.added(item, at) };
    }
    this.props.steps = [...this.props.steps, item];
    this.touch(at);
    return this.goesOn({ current: item, status: "success", nextSessionId, at });
  }

  private added(step: StepRunEntity, at: Date): StepRunEntity {
    this.props.steps = [...this.props.steps, step];
    this.touch(at);
    return step;
  }

  private goesOn({
    current,
    status,
    beyondLimit = false,
    nextSessionId,
    at,
  }: GoOnInput): GoneOn {
    if (this.isOver()) {
      return { kind: "held" };
    }
    const parent = this.runs().parentOf(current);
    if (parent !== null && !this.path().isHeldOnRoute()) {
      this.ends({ current, status, at });
      if (this.isIn("setting-aside", current.seq)) {
        parent.becomes("running", at);
        this.settles("running", at);
        return { kind: "held" };
      }
      const item =
        status === "success"
          ? this.runs().nextItem(current, { sessionId: nextSessionId, at })
          : null;
      if (item !== null) {
        parent.becomes("running", at);
        this.settles("running", at);
        return this.itemEntered(item, { nextSessionId, at });
      }
      parent.records(this.runs().collected(parent), at);
    }
    return this.playGoesOn({
      play: parent ?? current,
      status,
      beyondLimit,
      nextSessionId,
      at,
    });
  }

  private playGoesOn({
    play,
    status,
    beyondLimit = false,
    nextSessionId,
    at,
  }: PlayGoOnInput): GoneOn {
    const routed = this.path().routeOf(play.seq, { status, beyondLimit });
    if (routed.kind === "end") {
      this.finish({ current: play, status, at });
      return { kind: "over", status };
    }
    if (!this.path().isHeldOnRoute()) {
      this.ends({ current: play, status, at });
    }
    if (routed.kind === "stop" || this.isPaused()) {
      this.settles("waiting", at);
      return { kind: "held" };
    }
    this.settles("running", at);
    return this.entersStep({
      index: routed.index,
      sessionId: nextSessionId,
      at,
    });
  }

  private sessionFor(index: number, sessionId: string | null): string | null {
    return runsInSession(this.props.snapshot.steps[index]) ? sessionId : null;
  }

  private standsStill(): boolean {
    return (
      this.props.status === "waiting" || this.props.status === "interrupted"
    );
  }

  private stops(current: StepRunEntity, at: Date): { kind: "held" } {
    this.ends({ current, status: "failed", at });
    if (this.isIn("setting-aside", current.seq)) {
      this.runs().parentOf(current)?.becomes("running", at);
      this.settles("running", at);
      return { kind: "held" };
    }
    this.endsParent({ current, status: "failed", at });
    this.settles("waiting", at);
    return { kind: "held" };
  }

  private endsUnfinished(at: Date): void {
    const unfinished = this.props.steps.filter((step) => step.isUnfinished());
    for (const current of unfinished.toReversed()) {
      if (this.props.steps.some((step) => step.parentSeq === current.seq)) {
        current.records(this.runs().collected(current), at);
      }
      this.ends({ current, status: "canceled", at });
    }
  }

  private endsParent({ current, status, at }: FinishInput): void {
    const parent = this.runs().parentOf(current);
    if (parent?.endedAt === null) {
      parent.records(this.runs().collected(parent), at);
      this.ends({ current: parent, status, at });
    }
  }

  private holds(current: StepRunEntity, at: Date): void {
    current.holds(at);
    this.#pending = this.#pending.stepHeld(current.seq);
    this.runs().parentOf(current)?.becomes("waiting", at);
    this.settles("waiting", at);
  }

  private skips(current: StepRunEntity, at: Date): void {
    this.ends({ current, status: "canceled", at });
    if (!current.isKept()) {
      current.skips(at);
    }
  }

  private ends({ current, status, at }: FinishInput): void {
    if (current.isKept()) {
      return;
    }
    current.ends(status, at);
    this.#pending = this.#pending.stepEnded(current.seq, status);
  }

  private finish({ current, status, at }: FinishInput): void {
    this.ends({ current, status, at });
    this.endsParent({ current, status, at });
    this.closes(status, at);
  }

  private closes(status: RunStatus, at: Date): void {
    if (this.isOver()) {
      return;
    }
    this.props.endedAt = at;
    if (status !== "success" || this.parent() === null) {
      this.props.pausedAt = null;
    }
    this.#pending = this.#pending.runFinished({ status, at });
    this.settles(status, at);
  }

  private reopens(at: Date): void {
    this.props.endedAt = null;
    this.props.pausedAt = null;
    this.props.status = "running";
    this.touch(at);
  }

  private settles(status: RunStatus, at: Date): void {
    if (this.isOver()) {
      return;
    }
    this.props.status = status;
    this.touch(at);
  }
}
