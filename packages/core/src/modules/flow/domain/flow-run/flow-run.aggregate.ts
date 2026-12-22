/* oxlint-disable max-lines -- every command of a flow run changes its private state and pending events, and verdikt-ddd forbids a base class to split it; a split waits for its own design */
import { Entity } from "@repo/core/libs/ddd/entity.base";
import type { FlowEventVO } from "@repo/core/modules/flow/domain/flow-run/flow-event/flow-event.vo";
import type {
  AdvanceInput,
  Answered,
  AnswerInput,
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
  ResumeInput,
  BudgetReachedInput,
  ScriptEnd,
  ScriptEndInput,
  SkipInput,
  StartAgainInput,
  StartFlowRunInput,
  StepStartInput,
  TakenBackStep,
  VariantAnswered,
  VariantAnswerInput,
  VariantList,
  VariantRequest,
  WorkStartInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import { PendingEventsVO } from "@repo/core/modules/flow/domain/flow-run/pending-events/pending-events.vo";
import { RunPathVO } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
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
  VariantKept,
  VariantPlace,
  VariantSetAside,
  VariantsReady,
  VariantStep,
  VariantValues,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import {
  type Choice,
  StepChoiceDomainService,
} from "@repo/core/modules/flow/domain/services/step-choice/step-choice.domain-service";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import {
  type VariantPlaces,
  VariantStepDomainService,
} from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";

const OVER: ReadonlySet<RunStatus> = new Set(OVER_RUN_STATUSES);

const suspension = new StepSuspensionDomainService();

const choices = new StepChoiceDomainService();

const variantSteps = new VariantStepDomainService();

function phaseStepOf(step: StepRunEntity): PhaseStep {
  return {
    seq: step.seq,
    stepId: step.stepId,
    status: step.status,
    ended: step.endedAt !== null,
    held: step.isHeld(),
    kept: step.isKept(),
    answered: step.answer !== null,
    items: step.items?.length ?? null,
  };
}

export class FlowRunAggregate extends Entity<FlowRunProps> {
  #pending = PendingEventsVO.none();

  public static start(input: StartFlowRunInput): FlowRunAggregate {
    const run = new FlowRunAggregate({
      id: input.id,
      props: {
        taskId: input.taskId,
        key: input.key ?? null,
        ref: input.ref,
        source: input.source,
        snapshot: input.snapshot,
        status: "running",
        steps: [],
        kept: null,
        startedAt: input.at,
        endedAt: null,
        pausedAt: null,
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
        ref: input.ref,
        source: input.source,
        snapshot: input.snapshot,
        status: "running",
        steps: input.kept.map((step) => step.keptIn(input.id)),
        kept: input.keptResults,
        startedAt: input.at,
        endedAt: null,
        pausedAt: null,
      },
      createdAt: input.at,
      updatedAt: input.at,
    });
    run.entersStep({
      index: input.index,
      sessionId: run.sessionFor(input.index, input.sessionId),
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
    if (phase === null || phase.kind === "playing" || current === null) {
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
      const place = places[current.item?.index ?? -1] ?? null;
      return place === null
        ? null
        : { kind: "setting-aside", seq, variantStep, start, place, places };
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
    };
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

  public keptLabel(seq: number): string | null {
    return this.stepAt(seq)?.outputs[OUTCOME_OUTPUT] ?? null;
  }

  public variantsReady({
    seq,
    outcome,
    nextSessionId,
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
    const status = current.isIn("success") ? "success" : "failed";
    if (outcome.kind === "failed") {
      current.fails(outcome.reason, at);
    }
    if (
      outcome.kind === "failed" ||
      (status === "failed" && !this.path().decides(seq))
    ) {
      this.endsParent({ current, status: "failed", at });
      this.settles("waiting", at);
      return { kind: "held" };
    }
    return this.goesOn({ current, status, setAside: true, nextSessionId, at });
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
    const target = step?.kind === "choose" ? step.variants : null;
    return (
      this.props.steps.findLast(
        (one) =>
          one.parentSeq === null && one.stepId === target && one.seq < seq,
      ) ?? null
    );
  }

  private isIn(kind: VariantPhaseKind, seq: number): boolean {
    const phase = this.variantPhase();
    return phase?.kind === kind && phase.seq === seq;
  }

  private phases(): VariantPhaseVO {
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
      variantStepIds: this.props.snapshot.steps
        .filter((step) => variantSteps.variantStepOf(step) !== null)
        .map(({ id }) => id),
    });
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
    return this.props.pausedAt !== null;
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

  public choiceAt(seq: number): Choice | null {
    const step = this.path().snapshotStep(seq);
    return step?.kind === "choose" ? this.runs().choiceOf(step, seq) : null;
  }

  public heldFor(seq: number): string[] {
    return this.stepAt(seq)?.isHeld() === true
      ? this.path().missingOf(seq)
      : [];
  }

  public get pendingEvents(): readonly FlowEventVO[] {
    return this.#pending.events;
  }

  public get takenBack(): readonly TakenBackStep[] {
    return this.#pending.takenBack;
  }

  public saved(): void {
    this.#pending = PendingEventsVO.none();
  }

  public advance({
    fromSeq,
    nextSessionId,
    at,
  }: AdvanceInput): StepRunEntity | null {
    const current = this.currentStep();
    if (
      current?.seq !== fromSeq ||
      current.isIn("suspended") ||
      this.isOver() ||
      this.path().isHeldOnRoute()
    ) {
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

  public scriptEnded({
    seq,
    status,
    nextSessionId,
    outputs,
    at,
  }: ScriptEndInput): ScriptEnd {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      this.path().snapshotStep(seq)?.kind !== "script" ||
      !current.isIn("running") ||
      this.isOver()
    ) {
      return { kind: "ignored" };
    }
    current.records(outputs, at);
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
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      current.item === null ||
      !current.isIn("running") ||
      this.isOver()
    ) {
      return { kind: "ignored" };
    }
    current.reachesBudget(at);
    this.#pending = this.#pending.budgetReached(seq, at);
    return this.goesOn({ current, status: "success", nextSessionId, at });
  }

  public itemRefused(seq: number, at: Date): boolean {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      current.item === null ||
      current.endedAt !== null ||
      this.isOver()
    ) {
      return false;
    }
    current.startsNoSession(at);
    this.stops(current, at);
    return true;
  }

  public replyEnded({ seq, marker, at }: ReplyEndInput): boolean {
    const current = this.currentStep();
    const step = this.path().snapshotStep(seq);
    if (
      current?.seq !== seq ||
      step === null ||
      this.isOver() ||
      this.path().isHeldOnRoute()
    ) {
      return false;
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
    const current = this.currentStep();
    if (current?.seq !== seq || this.isOver()) {
      return false;
    }
    current.adds(output, at);
    this.touch(at);
    return true;
  }

  public entered({ seq, output, nextSessionId, at }: EnterInput): Entered {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      !current.isHeld() ||
      !this.path().missingOf(seq).includes(output.key) ||
      !this.recordOutput({ seq, output, at })
    ) {
      return { kind: "ignored" };
    }
    if (this.path().missingOf(seq).length > 0) {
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

  public rerun({ seq, sessionId, at }: RerunInput): StepRunEntity | null {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      !this.standsStill() ||
      this.path().stop()?.kind === "needs"
    ) {
      return null;
    }
    current.reruns(sessionId, at);
    this.runs().parentOf(current)?.becomes("running", at);
    this.#pending = this.#pending.started(current, at);
    this.settles("running", at);
    return current;
  }

  public workStarted({ seq, at }: WorkStartInput): boolean {
    const current = this.currentStep();
    if (
      current?.seq !== seq ||
      this.isOver() ||
      (this.props.status === "running" && current.isIn("running"))
    ) {
      return false;
    }
    this.runs().marks({ step: current, status: "running", at });
    this.settles("running", at);
    return true;
  }

  public interrupt(at: Date): boolean {
    const current = this.currentStep();
    if (current === null || this.props.status !== "running") {
      return false;
    }
    this.runs().marks({ step: current, status: "interrupted", at });
    this.settles("interrupted", at);
    return true;
  }

  public skip({ seq, nextSessionId, at }: SkipInput): GoneOn | null {
    const current = this.currentStep();
    const stop = this.path().stop();
    if (
      current?.seq !== seq ||
      !(
        this.props.status === "interrupted" ||
        stop?.kind === "failed" ||
        stop?.kind === "needs"
      )
    ) {
      return null;
    }
    const play = this.runs().parentOf(current) ?? current;
    for (const step of new Set([current, play])) {
      step.records({}, at);
      this.ends({ current: step, status: "canceled", at });
    }
    const below = this.path().below(play.seq);
    if (below.kind === "end") {
      this.closes("success", at);
      return { kind: "over", status: "success" };
    }
    this.props.status = "running";
    return this.entersStep({
      index: below.index,
      sessionId: this.sessionFor(below.index, nextSessionId),
      at,
    });
  }

  public restart({
    index,
    args,
    nextSessionId,
    at,
  }: RestartInput): GoneOn | null {
    if (
      this.props.status === "running" ||
      !this.props.steps.some(
        ({ stepId }) => this.path().indexOf(stepId) === index,
      )
    ) {
      return null;
    }
    this.endsUnfinished(at);
    this.props.endedAt = null;
    this.props.pausedAt = null;
    this.props.status = "running";
    const skill = this.props.snapshot.steps[index]?.kind === "skill";
    return this.entersStep({
      index,
      sessionId: this.sessionFor(index, nextSessionId),
      args: skill ? args : null,
      at,
    });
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
    this.props.status = "running";
    return this.entersStep({
      index: routed.index,
      sessionId: this.sessionFor(routed.index, nextSessionId),
      at,
    });
  }

  public cancel(at: Date): boolean {
    if (this.isOver()) {
      return false;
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
    this.#pending = this.#pending.resumed(seq, at);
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
    current.reruns(step?.kind === "skill" ? sessionId : null, at);
    this.#pending = this.#pending.resumed(seq, at);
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
    this.#pending = this.#pending.suspended(seq, at);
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

  public takeBack(seq: number, at: Date): boolean {
    const current = this.currentStep();
    const before = this.runs().stepBefore(seq);
    if (current?.seq !== seq || current.isIn("suspended") || before === null) {
      return false;
    }
    for (const step of this.runs().takenBack(current, before)) {
      this.props.steps = this.props.steps.filter((one) => one.seq !== step.seq);
      this.#pending = this.#pending.without(step);
    }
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
      this.props.status = "suspended";
      this.#pending = this.#pending.suspended(step.seq, at);
      return { kind: "next", step };
    }
    if (this.isIn("starting", step.seq)) {
      return this.placesAt(step).kind === "failed"
        ? this.stops(step, at)
        : { kind: "held" };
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
    this.#pending = this.#pending.started(step, at);
    this.touch(at);
    return step;
  }

  private goesOn({
    current,
    status,
    beyondLimit = false,
    setAside = false,
    nextSessionId,
    at,
  }: GoOnInput): GoneOn {
    const parent = this.runs().parentOf(current);
    if (parent !== null && !this.path().isHeldOnRoute()) {
      if (!setAside) {
        this.ends({ current, status, at });
      }
      if (!setAside && this.isIn("setting-aside", current.seq)) {
        return { kind: "held" };
      }
      const item =
        status === "success"
          ? this.runs().nextItem(current, { sessionId: nextSessionId, at })
          : null;
      if (item !== null) {
        this.props.status = "running";
        return this.itemEntered(item, { nextSessionId, at });
      }
      parent.records(this.runs().collected(parent), at);
    }
    const play = parent ?? current;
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
    this.props.status = "running";
    return this.entersStep({
      index: routed.index,
      sessionId: this.sessionFor(routed.index, nextSessionId),
      at,
    });
  }

  private sessionFor(index: number, sessionId: string | null): string | null {
    const step = this.props.snapshot.steps[index];
    return step?.kind === "skill" || (step?.kind === "choose" && step.decides)
      ? sessionId
      : null;
  }

  private standsStill(): boolean {
    return (
      this.props.status === "waiting" || this.props.status === "interrupted"
    );
  }

  private stops(current: StepRunEntity, at: Date): { kind: "held" } {
    this.ends({ current, status: "failed", at });
    if (this.isIn("setting-aside", current.seq)) {
      return { kind: "held" };
    }
    this.endsParent({ current, status: "failed", at });
    this.settles("waiting", at);
    return { kind: "held" };
  }

  private endsUnfinished(at: Date): void {
    const current = this.currentStep();
    if (current === null) {
      return;
    }
    if (current.endedAt === null || current.isHeld()) {
      this.ends({ current, status: "canceled", at });
    }
    this.endsParent({ current, status: "canceled", at });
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
    this.runs().parentOf(current)?.becomes("waiting", at);
    this.settles("waiting", at);
  }

  private ends({ current, status, at }: FinishInput): void {
    if (current.isKept()) {
      return;
    }
    current.ends(status, at);
    this.#pending = this.#pending.ended({ seq: current.seq, status, at });
  }

  private finish({ current, status, at }: FinishInput): void {
    this.ends({ current, status, at });
    this.endsParent({ current, status, at });
    this.closes(status, at);
  }

  private closes(status: RunStatus, at: Date): void {
    this.props.endedAt = at;
    this.#pending = this.#pending.finished(status, at);
    this.settles(status, at);
  }

  private settles(status: RunStatus, at: Date): void {
    this.props.status = status;
    this.touch(at);
  }
}
