import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { ArgumentOutOfRangeException } from "@repo/core/libs/exceptions/exception";
import {
  END_TARGET,
  FAILED_ANSWER,
  OK_ANSWER,
  OUTCOME_OUTPUT,
  type RouteTarget,
  type RunStatus,
  type SnapshotStep,
  type StepRoute,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import {
  type StepEdge,
  StepOrderVO,
} from "@repo/core/modules/flow/domain/step-order/step-order.vo";

const references = new FlowReferenceDomainService();

export type RouteStop =
  | { kind: "answer"; answer: string | null }
  | { kind: "limit"; max: number; target: string }
  | { kind: "failed" }
  | { kind: "needs"; steps: string[] }
  | { kind: "paused" };

export type RouteAfter = { kind: "end" } | { kind: "step"; index: number };

export type Routed = RouteAfter | { kind: "stop"; stop: RouteStop };

export type StepStatus = RunStatus | "skipped" | null;

export interface RouteInput {
  status: "success" | "failed";
  beyondLimit: boolean;
}

export interface PlayedStep {
  stepId: string;
  seq: number;
  round: number;
  parentSeq: number | null;
  status: RunStatus;
  outputs: Readonly<Record<string, string>>;
  ended: boolean;
  skipped: boolean;
  skippedTo: string | null;
  replaces: boolean | null;
}

export interface SkipTarget {
  to: string;
  answers: string[];
}

export interface RunPathProps {
  steps: readonly SnapshotStep[];
  played: readonly PlayedStep[];
  runStatus: RunStatus;
  paused: boolean;
}

export class RunPathVO extends ValueObject<RunPathProps> {
  public indexOf(stepId: string): number | null {
    const index = this.props.steps.findIndex(({ id }) => id === stepId);
    return index === -1 ? null : index;
  }

  public roundOf(stepId: string): number {
    return this.plays().filter((step) => step.stepId === stepId).length;
  }

  public indexAt(seq: number): number | null {
    const played = this.props.played.find((step) => step.seq === seq);
    return played === undefined ? null : this.indexOf(played.stepId);
  }

  public playAt(seq: number): PlayedStep {
    const played = this.props.played.find((step) => step.seq === seq);
    if (played === undefined) {
      throw new ArgumentOutOfRangeException(
        "this flow run played no such step",
        { metadata: { seq } },
      );
    }
    return played;
  }

  public placeOf(seq: number): number {
    const index = this.indexOf(this.playAt(seq).stepId);
    if (index === null) {
      throw new ArgumentOutOfRangeException(
        "a played step is a step of its flow",
        { metadata: { seq } },
      );
    }
    return index;
  }

  public snapshotStep(seq: number): SnapshotStep | null {
    const index = this.indexAt(seq);
    return index === null ? null : (this.props.steps[index] ?? null);
  }

  public missingOf(seq: number): string[] {
    const recorded =
      this.props.played.find((step) => step.seq === seq)?.outputs ?? {};
    return (this.snapshotStep(seq)?.outputs ?? []).flatMap(
      ({ key, required }) =>
        required && !Object.hasOwn(recorded, key) ? [key] : [],
    );
  }

  public decides(seq: number): boolean {
    return this.snapshotStep(seq)?.route?.next.kind === "table";
  }

  public isHeldOnRoute(): boolean {
    const current = this.plays().at(-1);
    return (
      this.props.runStatus === "waiting" &&
      current !== undefined &&
      current.ended &&
      current.status !== "waiting"
    );
  }

  public stop(): RouteStop | null {
    const current = this.plays().at(-1);
    if (current === undefined || !this.isHeldOnRoute()) {
      return null;
    }
    const needed =
      current.status === "failed" ? this.skippedFor(current.seq) : [];
    if (needed.length > 0) {
      return { kind: "needs", steps: needed };
    }
    const routed = this.routeOf(current.seq);
    if (routed.kind === "stop" && routed.stop.kind === "limit") {
      return routed.stop;
    }
    if (current.status === "failed") {
      return { kind: "failed" };
    }
    if (routed.kind === "stop") {
      return routed.stop;
    }
    return this.props.paused && routed.kind === "step"
      ? { kind: "paused" }
      : null;
  }

  public skipTargets(seq: number): SkipTarget[] {
    const { stepId } = this.playOf(seq);
    const from = this.indexOf(stepId) ?? 0;
    const route = this.props.steps[from]?.route ?? null;
    const known = this.answerKnown(route, { stepId, seq });
    const targets = new Map<string, string[]>();
    for (const { answer, to } of this.order().edgesFrom(from, route)) {
      if (known !== null && answer !== known) {
        continue;
      }
      const target = to ?? END_TARGET;
      targets.set(target, [
        ...(targets.get(target) ?? []),
        ...(answer === null ? [] : [answer]),
      ]);
    }
    return [...targets].map(([to, answers]) => ({ to, answers }));
  }

  public skipTo(seq: number, asked: string | null): string | null {
    const targets = this.skipTargets(seq);
    if (asked !== null) {
      return targets.find(({ to }) => to === asked)?.to ?? null;
    }
    return targets.length === 1 ? (targets[0]?.to ?? null) : null;
  }

  public targetAfter(to: string): RouteAfter {
    const index = to === END_TARGET ? null : this.indexOf(to);
    return index === null ? { kind: "end" } : { kind: "step", index };
  }

  public skippedFor(seq: number): string[] {
    const index = this.indexAt(seq);
    return index === null ? [] : this.skippedBefore(index, seq);
  }

  public skippedBefore(index: number, seq: number): string[] {
    const step = this.props.steps[index];
    if (step === undefined) {
      return [];
    }
    const texts = [
      runsInSession(step) ? step.args : null,
      step.kind === "ask" || step.kind === "choose" ? step.question : null,
      step.foreach,
    ];
    const read = new Set([
      ...texts.flatMap((text) => references.stepsIn(text ?? "")),
      ...(step.route?.answer === null || step.route === null
        ? []
        : [step.route.answer.step]),
      ...(step.kind === "choose"
        ? [step.variants, ...(step.judge === null ? [] : [step.judge.step])]
        : []),
    ]);
    const { runStatus } = this.props;
    return [...read].filter((stepId) => {
      const last = this.plays().findLast(
        (one) => one.stepId === stepId && one.seq < seq,
      );
      return last?.status === "canceled" && runStatus !== "canceled";
    });
  }

  public edgesOf(stepId: string): StepEdge[] {
    const index = this.indexOf(stepId);
    return index === null
      ? []
      : this.order().edgesFrom(index, this.props.steps[index]?.route ?? null);
  }

  public routeAfter(seq: number): RouteAfter | null {
    const play = this.playOf(seq);
    const after = this.plays().find((step) => step.seq > play.seq);
    if (after !== undefined) {
      const index = this.indexOf(after.stepId);
      return index === null ? null : { kind: "step", index };
    }
    if (this.plays().at(-1)?.seq !== play.seq) {
      return null;
    }
    const routed = this.routeOf(play.seq);
    return routed.kind === "stop" ? null : routed;
  }

  public answerAt(seq: number): string | null {
    const play = this.playAt(seq);
    const index = this.indexOf(play.stepId);
    const route =
      index === null ? null : (this.props.steps[index]?.route ?? null);
    if (
      play.parentSeq !== null ||
      !play.ended ||
      play.skipped ||
      route === null ||
      route.next.kind === "jump"
    ) {
      return null;
    }
    return this.answerOf(play, {
      route,
      status: play.status === "failed" ? "failed" : "success",
    });
  }

  public statuses(): StepStatus[] {
    const { runStatus } = this.props;
    const current = this.plays().at(-1);
    const at = current === undefined ? null : this.indexOf(current.stepId);
    const needs = this.stop()?.kind === "needs";
    return this.props.steps.map(({ id }, index): StepStatus => {
      const played = this.plays().findLast((step) => step.stepId === id);
      if (played !== undefined && played === current && needs) {
        return "waiting";
      }
      if (played !== undefined) {
        return played.skipped ? "skipped" : played.status;
      }
      const passed = at !== null && index < at;
      return passed || runStatus === "success" ? "skipped" : null;
    });
  }

  public routeOf(
    seq: number,
    { status, beyondLimit = false }: Partial<RouteInput> = {},
  ): Routed {
    const current = this.playOf(seq);
    if (current.skippedTo !== null) {
      return this.targetAfter(current.skippedTo);
    }
    status ??= current.status === "failed" ? "failed" : "success";
    const from = this.indexOf(current.stepId);
    if (from === null) {
      throw new ArgumentOutOfRangeException(
        "a played step is a step of its flow",
        { metadata: { stepId: current.stepId, seq } },
      );
    }
    const route = this.props.steps[from]?.route ?? null;
    const target = this.targetOf(current, { route, status });
    if (target.kind === "stop") {
      return target;
    }
    const index = this.order().indexOf(target, from);
    if (index === null) {
      return { kind: "end" };
    }
    const max = route?.max ?? null;
    if (
      target.kind !== "step" ||
      index > from ||
      max === null ||
      beyondLimit ||
      this.timesBack(from, index) < max
    ) {
      return { kind: "step", index };
    }
    return { kind: "stop", stop: { kind: "limit", max, target: target.id } };
  }

  public standingPlays(): PlayedStep[] {
    const plays = this.plays();
    const standing: PlayedStep[][] = [];
    for (const [at, play] of plays.entries()) {
      const before = this.isReplacementAt(at)
        ? (standing[this.replacedBy(at)] ?? []).slice(0, -1)
        : (standing[at - 1] ?? []);
      standing.push([...before, play]);
    }
    return standing.at(-1) ?? [];
  }

  public playOf(seq: number): PlayedStep {
    const played = this.playAt(seq);
    return played.parentSeq === null ? played : this.playAt(played.parentSeq);
  }

  protected validate(): void {
    return undefined;
  }

  private replacedBy(place: number): number {
    const plays = this.plays();
    return plays
      .slice(0, place)
      .findLastIndex(({ stepId }) => stepId === plays[place]?.stepId);
  }

  private isReplacementAt(place: number): boolean {
    const play = this.plays()[place];
    const previous = this.plays()[place - 1];
    if (
      play === undefined ||
      previous === undefined ||
      this.replacedBy(place) === -1
    ) {
      return false;
    }
    return play.replaces ?? !this.leadsTo(previous, play);
  }

  private leadsTo(play: PlayedStep, next: PlayedStep): boolean {
    if (play.skippedTo === null) {
      if (play.skipped) {
        return true;
      }
      const isStopped =
        this.indexOf(play.stepId) === null ||
        play.status === "canceled" ||
        (play.status === "failed" && !this.decides(play.seq));
      if (isStopped) {
        return false;
      }
    }
    const routed = this.routeOf(play.seq, { beyondLimit: true });
    return routed.kind === "step" && routed.index === this.indexOf(next.stepId);
  }

  private order(): StepOrderVO {
    return new StepOrderVO({ ids: this.props.steps.map(({ id }) => id) });
  }

  private answerKnown(
    route: StepRoute | null,
    { stepId, seq }: { stepId: string; seq: number },
  ): string | null {
    const source = route?.answer ?? null;
    if (route?.next.kind !== "table" || source === null) {
      return null;
    }
    const answer =
      source.step === stepId
        ? null
        : (this.plays().findLast(
            (one) => one.stepId === source.step && one.seq < seq,
          )?.outputs[source.key] ?? null);
    return route.next.edges.some((edge) => edge.answer === answer)
      ? answer
      : null;
  }

  private plays(): PlayedStep[] {
    return this.props.played.filter(({ parentSeq }) => parentSeq === null);
  }

  private targetOf(
    current: PlayedStep,
    {
      route,
      status,
    }: { route: StepRoute | null; status: "success" | "failed" },
  ): RouteTarget | Extract<Routed, { kind: "stop" }> {
    if (route === null) {
      return { kind: "below" };
    }
    if (route.next.kind === "jump") {
      return route.next.to;
    }
    const answer = this.answerOf(current, { route, status });
    const edge = route.next.edges.find((one) => one.answer === answer);
    return edge === undefined
      ? { kind: "stop", stop: { kind: "answer", answer } }
      : edge.to;
  }

  private answerOf(
    current: PlayedStep,
    { route, status }: { route: StepRoute; status: "success" | "failed" },
  ): string | null {
    if (route.answer !== null) {
      const { step, key } = route.answer;
      const played = this.plays().findLast(
        (one) => one.stepId === step && one.seq <= current.seq,
      );
      return played?.outputs[key] ?? null;
    }
    if (Object.hasOwn(current.outputs, OUTCOME_OUTPUT)) {
      return current.outputs[OUTCOME_OUTPUT] ?? null;
    }
    return status === "success" ? OK_ANSWER : FAILED_ANSWER;
  }

  private timesBack(from: number, to: number): number {
    const path = this.plays().map(({ stepId }) => this.indexOf(stepId));
    const inLoop = (index: number | null | undefined): boolean =>
      index !== null && index !== undefined && index >= to && index <= from;
    let times = 0;
    for (let k = path.length - 2; k >= 0; k -= 1) {
      const left = path[k];
      const reached = path[k + 1];
      if (left === from && reached === to) {
        times += 1;
      } else if (reached === to && !inLoop(left)) {
        break;
      }
    }
    return times;
  }
}
