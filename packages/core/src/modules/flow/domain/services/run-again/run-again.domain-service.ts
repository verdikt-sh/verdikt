import { Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { RunPathVO } from "@repo/core/modules/flow/domain/flow-run/run-path/run-path.vo";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { KeptItem } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import type {
  FlowSnapshot,
  ItemValue,
  SnapshotSkillStep,
  SnapshotStep,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { InputReachDomainService } from "@repo/core/modules/flow/domain/services/input-reach/input-reach.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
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
import { StepDefinitionVO } from "@repo/core/modules/flow/domain/step-definition/step-definition.vo";
import type { SkillVersion } from "@repo/core/modules/skill/domain/skill/skill-version.types";

function digestOf(
  versions: readonly SkillVersion[],
  skill: string,
): string | null {
  return versions.find((version) => version.skill === skill)?.digest ?? null;
}

interface VersionPair {
  before: readonly SkillVersion[];
  after: readonly SkillVersion[];
}

function sameSkill({ before, after }: VersionPair, skill: string): boolean {
  const one = digestOf(before, skill);
  const other = digestOf(after, skill);
  return one === null || other === null || one === other;
}

interface Compared {
  run: FlowRunAggregate;
  next: FlowSnapshot;
  reached: ReadonlySet<string>;
}

function serversOf(step: SnapshotStep): ReadonlySet<string> {
  const steps = step.kind === "flow" ? step.flow.steps : [step];
  return new Set(
    steps.flatMap((one) =>
      one.kind === "skill" ? one.mcp.map(({ name }) => name) : [],
    ),
  );
}

function sameCode(
  { run, next }: Pick<Compared, "run" | "next">,
  servers: ReadonlySet<string>,
): boolean {
  const after = next.launch?.serverCode ?? [];
  return (run.snapshot.launch?.serverCode ?? [])
    .filter(({ server }) => servers.has(server))
    .every(({ server, path, fingerprint }) =>
      after.every(
        (code) =>
          code.server !== server ||
          code.path !== path ||
          code.fingerprint === fingerprint,
      ),
    );
}

@Injectable()
export class RunAgainDomainService {
  public constructor(
    private readonly references: FlowReferenceDomainService,
    private readonly overrides: ItemOverrideDomainService,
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
    let count = plays.findIndex(
      (play) => this.reasonOf(compared, play) !== "unchanged",
    );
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
    const kept = new Set(plays.slice(0, count).map(({ stepId }) => stepId));
    return {
      rows: next.steps.map((step): AgainRow => {
        if (kept.has(step.id)) {
          return { stepId: step.id, kept: true, reason: "unchanged" };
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
          after === undefined || !this.isSame({ run, next }, { before, after })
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
        kept: this.keptBefore(run, plays[count]?.seq ?? null),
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
      .find((play) => this.reasonOf(compared, play) !== "unchanged");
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
    return run.steps.filter(({ parentSeq }) => parentSeq === null);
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
      !this.isSame({ run, next }, { before, after })
    ) {
      return [];
    }
    return this.itemsOf(run, last).filter((item) => item.isIn("success"));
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
      !this.isSame({ run, next }, { before, after })
    ) {
      return "changed";
    }
    if (reached.has(play.stepId)) {
      return "input";
    }
    return play.isIn("success") ? "unchanged" : "unfinished";
  }

  private isSame(
    { run, next }: Pick<Compared, "run" | "next">,
    { before, after }: { before: SnapshotStep; after: SnapshotStep },
  ): boolean {
    if (
      !new StepDefinitionVO({ step: before }).isSameAs(
        new StepDefinitionVO({ step: after }),
      ) ||
      !sameCode({ run, next }, serversOf(before))
    ) {
      return false;
    }
    if (before.kind === "flow" && after.kind === "flow") {
      const versions = {
        before: before.flow.skillVersions,
        after: after.flow.skillVersions,
      };
      return before.flow.steps.every(
        (step) =>
          step.kind !== "skill" ||
          this.skillsOfAnyItem(step, versions).every((skill) =>
            sameSkill(versions, skill),
          ),
      );
    }
    return (
      before.kind !== "skill" ||
      this.skillsPlayed(run, before).every((skill) =>
        sameSkill(
          { before: run.snapshot.skillVersions, after: next.skillVersions },
          skill,
        ),
      )
    );
  }

  private skillsPlayed(
    run: FlowRunAggregate,
    step: SnapshotSkillStep,
  ): string[] {
    const items = run.steps.filter(
      ({ stepId, item }) => stepId === step.id && item !== null,
    );
    if (items.length === 0) {
      return this.skillsOfAnyItem(step, {
        before: run.snapshot.skillVersions,
        after: [],
      });
    }
    return items.map(
      ({ item }) => this.overrides.applied(step, item?.value ?? null).skill,
    );
  }

  private skillsOfAnyItem(
    step: SnapshotSkillStep,
    { before }: VersionPair,
  ): string[] {
    return step.foreach === null
      ? [step.skill]
      : before.map(({ skill }) => skill);
  }

  private rowReason(
    { run, next, reached }: Compared,
    step: SnapshotStep,
  ): AgainReason {
    const before = run.snapshot.steps.find(({ id }) => id === step.id);
    if (before === undefined) {
      return "new";
    }
    if (!this.isSame({ run, next }, { before, after: step })) {
      return "changed";
    }
    if (reached.has(step.id)) {
      return "input";
    }
    const last = this.playsOf(run).findLast(({ stepId }) => stepId === step.id);
    return last === undefined || last.isIn("success") ? "after" : "unfinished";
  }

  private keptBefore(
    run: FlowRunAggregate,
    seq: number | null,
  ): StepRunEntity[] {
    return run.steps.filter((step) => seq === null || step.seq < seq);
  }

  private startAfter(
    { run, next }: Compared,
    count: number,
  ): AgainStart | null {
    const plays = this.playsOf(run);
    const kept = this.keptBefore(run, plays[count]?.seq ?? null);
    const last = plays[count - 1];
    if (last === undefined) {
      return { kept, index: 0, keptResults: null };
    }
    const routed = new RunPathVO({
      steps: next.steps,
      played: kept.map((step) => step.played()),
      runStatus: "running",
      paused: false,
    }).routeOf(last.seq, { status: "success" });
    return routed.kind === "step"
      ? { kept, index: routed.index, keptResults: null }
      : null;
  }

  private goesOnFromBefore(snapshot: FlowSnapshot, index: number): boolean {
    const step = snapshot.steps[index];
    return step?.kind === "skill" && step.session !== "new";
  }
}
