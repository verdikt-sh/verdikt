import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import {
  type PlayedStep,
  RunPathVO,
} from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { KeptItem } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import {
  END_TARGET,
  type FlowSnapshot,
  type ItemValue,
  type SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { InputReachDomainService } from "@repo/core/modules/flow/domain/services/input-reach/input-reach.domain-service";
import type {
  AbInput,
  AbPlan,
  AbTarget,
  AgainReason,
  AgainRow,
  AgainStart,
  ModifiedPlan,
  NextFlowInput,
} from "@repo/core/modules/flow/domain/services/run-again/run-again.types";
import {
  type FlowsCompared,
  StepComparisonDomainService,
} from "@repo/core/modules/flow/domain/services/step-comparison/step-comparison.domain-service";

const KEPT_REASONS: ReadonlySet<AgainReason> = new Set([
  "unchanged",
  "skipped",
]);

interface Compared extends FlowsCompared {
  reached: ReadonlySet<string>;
}

@Injectable()
export class RunAgainDomainService {
  public constructor(
    private readonly references: FlowReferenceDomainService,
    private readonly comparison: StepComparisonDomainService,
    private readonly reach: InputReachDomainService,
  ) {}

  public modified(run: FlowRunAggregate, input: NextFlowInput): ModifiedPlan {
    const { next } = input;
    const compared = this.compared(run, input);
    const plan = this.planned(compared);
    return plan.start === null && compared.reached.size > 0
      ? this.planned({
          run,
          next,
          reached: new Set(next.steps.map(({ id }) => id)),
        })
      : plan;
  }

  private compared(run: FlowRunAggregate, input: NextFlowInput): Compared {
    return {
      run,
      next: input.next,
      reached: this.reach.stepsReached(run.snapshot, input),
    };
  }

  private planned(compared: Compared): ModifiedPlan {
    const { run, next } = compared;
    const plays = this.playsOf(run);
    let count = plays.findIndex((play) => !this.canKeep(compared, play));
    count = count === -1 ? plays.length : count;
    let start = this.startAfter(compared, count);
    let conversation: string | null = null;
    if (
      start !== null &&
      count > 0 &&
      this.goesOnFromBefore(next, start.index)
    ) {
      count -= 1;
      conversation = plays[count]?.stepId ?? null;
      start = this.startAfter(compared, count);
    }
    const kept = new Map(
      plays
        .slice(0, count)
        .map((play) => [play.stepId, this.reasonOf(compared, play)]),
    );
    return {
      rows: next.steps.map((step): AgainRow => {
        const reason = kept.get(step.id);
        if (reason !== undefined) {
          return { stepId: step.id, kept: true, reason };
        }
        return {
          stepId: step.id,
          kept: false,
          reason:
            step.id === conversation
              ? "conversation"
              : this.rowReason(compared, step),
        };
      }),
      start,
    };
  }

  public isChanged(run: FlowRunAggregate, next: FlowSnapshot): boolean {
    const { steps } = run.snapshot;
    return (
      steps.length !== next.steps.length ||
      steps.some((before, index) => {
        const after = next.steps[index];
        return (
          after === undefined ||
          !this.comparison.isSame({ run, next }, { before, after })
        );
      })
    );
  }

  public runsOfRepo({ skillVersions, steps }: FlowSnapshot): boolean {
    return (
      skillVersions.some(({ level }) => level === "project") ||
      steps.some(
        (step) =>
          (step.kind === "skill" &&
            (step.mcp.some(({ origin }) => origin === "project") ||
              step.tools.some(({ versions }) =>
                versions.some(({ level }) => level === "project"),
              ))) ||
          (step.kind === "tool" && step.tool.level === "project") ||
          (step.kind === "flow" && step.flow.ref.level === "project"),
      )
    );
  }

  public abOf(run: FlowRunAggregate): AbTarget | null {
    const steps = run.snapshot.steps;
    const index = steps.findIndex(
      (step) => this.listInputOf(step.foreach) !== null,
    );
    const step = steps[index];
    const input = this.listInputOf(step?.foreach ?? null);
    if (step === undefined || input === null) {
      return null;
    }
    const plays = this.playsOf(run);
    const last = plays.findLast(({ stepId }) => stepId === step.id) ?? null;
    if (last === null) {
      return null;
    }
    const starts = steps
      .slice(0, index + 1)
      .filter(
        (one, at) =>
          plays.some(({ stepId }) => stepId === one.id) &&
          (at === 0 || !this.goesOnFromBefore(run.snapshot, at)),
      )
      .map(({ id }) => id);
    return {
      stepId: step.id,
      input,
      starts,
      variants: this.itemsOf(run, last).map((item) => ({
        value: item.item?.value ?? "",
        label: this.references.labelOf(item.item?.value ?? ""),
        ran: item.isIn("success"),
      })),
    };
  }

  public abWith(run: FlowRunAggregate, input: NextFlowInput): AbTarget | null {
    const compared = this.compared(run, input);
    const target = this.abOf(run);
    const starts =
      target?.starts.filter(
        (from) => this.startRefusal(compared, from) === null,
      ) ?? [];
    if (target === null || starts.length === 0) {
      return null;
    }
    const keeps = this.ranItemsOf(compared, target.stepId).length > 0;
    return {
      ...target,
      starts,
      variants: target.variants.map((variant) => ({
        ...variant,
        ran: variant.ran && keeps,
      })),
    };
  }

  public ab(run: FlowRunAggregate, input: AbInput): AbPlan {
    const { next } = input;
    const compared = this.compared(run, input);
    const target = this.abOf(run);
    if (target === null || !target.starts.includes(input.from)) {
      throw new ArgumentInvalidException(
        `the earlier run cannot start again from ${input.from}`,
      );
    }
    if (!input.variants.some(({ checked }) => checked)) {
      throw new ArgumentInvalidException("no variant is checked");
    }
    const plays = this.playsOf(run);
    const count = plays.findIndex(({ stepId }) => stepId === input.from);
    const refusal = this.startRefusal(compared, input.from);
    if (refusal !== null) {
      throw new ArgumentInvalidException(refusal);
    }
    const index = next.steps.findIndex(({ id }) => id === input.from);
    const ran = this.ranItemsOf(compared, target.stepId);
    const list: ItemValue[] = [];
    const items: KeptItem[] = [];
    for (const { value, checked } of input.variants) {
      const found = checked ? null : this.takeRan(ran, value);
      if (!checked && found === null) {
        continue;
      }
      list.push(value);
      if (found !== null) {
        items.push({
          index: list.length - 1,
          value,
          from: found.id,
          outputs: found.outputs,
          startedAt: found.lastStartedAt,
          endedAt: found.endedAt ?? found.lastStartedAt,
        });
      }
    }
    return {
      snapshot: this.listedIn(next, { input: target.input, list }),
      start: {
        kept: this.keptThrough(run, plays[count - 1]),
        index,
        keptResults:
          items.length === 0 ? null : { stepId: target.stepId, items },
      },
    };
  }

  private startRefusal(compared: Compared, from: string): string | null {
    const { run, next } = compared;
    const plays = this.playsOf(run);
    const count = plays.findIndex(({ stepId }) => stepId === from);
    const changed = plays
      .slice(0, count)
      .find((play) => !this.canKeep(compared, play));
    if (changed !== undefined) {
      return `${changed.stepId} changed since the earlier run`;
    }
    const index = next.steps.findIndex(({ id }) => id === from);
    return index === -1 || (count > 0 && this.goesOnFromBefore(next, index))
      ? `the flow cannot start again from ${from}`
      : null;
  }

  private takeRan(
    ran: StepRunEntity[],
    value: ItemValue,
  ): StepRunEntity | null {
    const at = ran.findIndex(
      ({ item }) =>
        item !== null && JSON.stringify(item.value) === JSON.stringify(value),
    );
    return at === -1 ? null : (ran.splice(at, 1)[0] ?? null);
  }

  private listedIn(
    next: FlowSnapshot,
    { input, list }: { input: string; list: ItemValue[] },
  ): FlowSnapshot {
    const value = JSON.stringify(list);
    const named = next.inputs.some(({ name }) => name === input);
    return {
      ...next,
      inputs: named
        ? next.inputs.map((one) =>
            one.name === input ? { ...one, value } : one,
          )
        : [...next.inputs, { name: input, value, type: "list", secret: false }],
    };
  }

  private listInputOf(foreach: string | null): string | null {
    const references = this.references.referencesOf(foreach ?? "");
    const ref = references[0]?.ref ?? null;
    return references.length === 1 &&
      references[0]?.written === foreach?.trim() &&
      ref?.kind === "input" &&
      ref.part === "value"
      ? ref.name
      : null;
  }

  private playsOf(run: FlowRunAggregate): StepRunEntity[] {
    const standing = new Set(
      run
        .path()
        .standingPlays()
        .map(({ seq }) => seq),
    );
    return run.steps.filter(({ seq }) => standing.has(seq));
  }

  private itemsOf(run: FlowRunAggregate, play: StepRunEntity): StepRunEntity[] {
    return run.steps.filter(({ parentSeq }) => parentSeq === play.seq);
  }

  private ranItemsOf(
    { run, next, reached }: Compared,
    stepId: string,
  ): StepRunEntity[] {
    const before = run.snapshot.steps.find(({ id }) => id === stepId);
    const after = next.steps.find(({ id }) => id === stepId);
    const last = this.playsOf(run).findLast((play) => play.stepId === stepId);
    if (
      before === undefined ||
      after === undefined ||
      last === undefined ||
      reached.has(stepId) ||
      !this.comparison.isSame({ run, next }, { before, after })
    ) {
      return [];
    }
    return this.itemsOf(run, last).filter((item) => item.isIn("success"));
  }

  private canKeep(compared: Compared, play: StepRunEntity): boolean {
    return KEPT_REASONS.has(this.reasonOf(compared, play));
  }

  private reasonOf(
    { run, next, reached }: Compared,
    play: StepRunEntity,
  ): AgainReason {
    const index = run.snapshot.steps.findIndex(({ id }) => id === play.stepId);
    const before = run.snapshot.steps[index];
    const after = next.steps[index];
    if (
      before === undefined ||
      after === undefined ||
      !this.comparison.isSame({ run, next }, { before, after })
    ) {
      return "changed";
    }
    if (reached.has(play.stepId)) {
      return "input";
    }
    if (play.isIn("success")) {
      return "unchanged";
    }
    return this.staysSkipped(next, play) ? "skipped" : "unfinished";
  }

  private staysSkipped(next: FlowSnapshot, play: StepRunEntity): boolean {
    if (play.skippedAt === null || play.skippedTo === null) {
      return false;
    }
    return !next.steps.some(
      (step) =>
        step.id !== play.stepId &&
        this.reach.stepsNamedBy(step).has(play.stepId),
    );
  }

  private pathIn(next: FlowSnapshot, played: readonly PlayedStep[]): RunPathVO {
    return new RunPathVO({
      steps: next.steps,
      played,
      runStatus: "running",
      paused: false,
    });
  }

  private rowReason(
    { run, next, reached }: Compared,
    step: SnapshotStep,
  ): AgainReason {
    const before = run.snapshot.steps.find(({ id }) => id === step.id);
    if (before === undefined) {
      return "new";
    }
    if (!this.comparison.isSame({ run, next }, { before, after: step })) {
      return "changed";
    }
    if (reached.has(step.id)) {
      return "input";
    }
    const last = this.playsOf(run).findLast(({ stepId }) => stepId === step.id);
    return last === undefined || last.isIn("success") ? "after" : "unfinished";
  }

  private keptThrough(
    run: FlowRunAggregate,
    last: StepRunEntity | undefined,
  ): StepRunEntity[] {
    if (last === undefined) {
      return [];
    }
    const plays = new Set(
      this.playsOf(run).flatMap(({ seq }) => (seq <= last.seq ? [seq] : [])),
    );
    return run.steps.filter(({ seq, parentSeq }) =>
      plays.has(parentSeq ?? seq),
    );
  }

  private startAfter(
    { run, next }: Compared,
    count: number,
  ): AgainStart | null {
    const last = this.playsOf(run)[count - 1];
    const kept = this.keptThrough(run, last);
    if (last === undefined) {
      return { kept, index: 0, keptResults: null };
    }
    const played = kept.map((step) =>
      step === last
        ? { ...step.played(), skippedTo: this.skippedToIn(next, { run, last }) }
        : step.played(),
    );
    const routed = this.pathIn(next, played).routeOf(last.seq, {
      status: "success",
    });
    return routed.kind === "step"
      ? { kept, index: routed.index, keptResults: null }
      : null;
  }

  private skippedToIn(
    next: FlowSnapshot,
    { run, last }: { run: FlowRunAggregate; last: StepRunEntity },
  ): string | null {
    const taken = run
      .path()
      .edgesOf(last.stepId)
      .findIndex(({ to }) => (to ?? END_TARGET) === last.skippedTo);
    const edge = this.pathIn(next, []).edgesOf(last.stepId)[taken];
    return edge === undefined ? null : (edge.to ?? END_TARGET);
  }

  private goesOnFromBefore(snapshot: FlowSnapshot, index: number): boolean {
    const step = snapshot.steps[index];
    return step?.kind === "skill" && step.session !== "new";
  }
}
