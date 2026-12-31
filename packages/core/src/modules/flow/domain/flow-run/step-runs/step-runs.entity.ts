import { Entity } from "@repo/core/libs/ddd/entity.base";
import { ArgumentOutOfRangeException } from "@repo/core/libs/exceptions/exception";
import type {
  KeptResults,
  MarkInput,
  OutputsByStep,
  StepStartInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import { MergeChoiceVO } from "@repo/core/modules/flow/domain/flow-run/merge-choice/merge-choice.vo";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  KeptItem,
  StepOutputs,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import {
  type FlowSnapshot,
  JUDGE_CHOICE_OUTPUT,
  JUDGE_REASONS_OUTPUT,
  type RunStatus,
  type SnapshotChooseStep,
  type StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import type { VariantValues } from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import {
  type Choice,
  type RuledOut,
  StepChoiceDomainService,
  type VariantKind,
  type JudgePick,
} from "@repo/core/modules/flow/domain/services/step-choice/step-choice.domain-service";
import { StepSuspensionDomainService } from "@repo/core/modules/flow/domain/services/step-suspension/step-suspension.domain-service";
import {
  type VariantPlaces,
  VariantStepDomainService,
} from "@repo/core/modules/flow/domain/services/variant-step/variant-step.domain-service";
import { variantDirOf, variantStepDirOf } from "@repo/sdk/variant-path";

export interface StepRunsProps {
  snapshot: FlowSnapshot;
  steps: readonly StepRunEntity[];
  kept: KeptResults | null;
}

export interface StartedStep {
  step: StepRunEntity;
  first: StepRunEntity | null;
}

export interface NextItemInput {
  sessionId: string | null;
  at: Date;
}

const references = new FlowReferenceDomainService();

const suspension = new StepSuspensionDomainService();

const choices = new StepChoiceDomainService();

const overrides = new ItemOverrideDomainService(
  references,
  new VariantStepDomainService(),
  new StepAgentDomainService(),
);

function ruledOutOf(variant: StepRunEntity): RuledOut | null {
  if (variant.isIn("failed")) {
    return "failed";
  }
  return variant.isIn("canceled") ? "skipped" : null;
}

export interface VariantsOfInput {
  key: string | null;
  roundOf: (seq: number) => number;
  variantSteps: VariantStepDomainService;
}

export interface PlacesOfInput {
  key: string;
  round: number;
  variantSteps: VariantStepDomainService;
}

export class StepRunsEntity extends Entity<StepRunsProps> {
  public sessionIds(): string[] {
    return this.props.steps.flatMap((step) => step.sessionIds());
  }

  public playedIn(sessionId: string): StepRunEntity | null {
    return this.props.steps.find((step) => step.plays(sessionId)) ?? null;
  }

  public stepOf(sessionId: string): StepRunEntity | null {
    return (
      this.props.steps.find((step) => step.sessionId === sessionId) ?? null
    );
  }

  public outputsById(): OutputsByStep {
    return this.outputsBefore(Number.POSITIVE_INFINITY);
  }

  public outputsBefore(seq: number): OutputsByStep {
    const play = this.stepAt(seq)?.parentSeq ?? seq;
    return Object.fromEntries(
      this.props.steps
        .filter((step) => step.seq < play && step.parentSeq === null)
        .map((step) => [step.stepId, { outputs: step.outputs }]),
    );
  }

  public variantsOf(
    seq: number,
    { key, roundOf, variantSteps }: VariantsOfInput,
  ): VariantValues {
    if (key === null) {
      return {};
    }
    const play = this.stepAt(seq)?.parentSeq ?? seq;
    const parents = this.props.steps.filter(
      (step) =>
        step.seq < play &&
        step.parentSeq === null &&
        variantSteps.variantStepOf(
          this.props.snapshot.steps.find(({ id }) => id === step.stepId) ??
            null,
        ) !== null,
    );
    return Object.fromEntries(
      parents.map((parent) => {
        const folder = variantSteps.folderOf(
          parent.stepId,
          roundOf(parent.seq),
        );
        const dir = variantStepDirOf({ key, folder });
        const variants = this.props.steps.flatMap((one) => {
          if (one.parentSeq !== parent.seq || one.item === null) {
            return [];
          }
          const label = references.labelOf(one.item.value);
          return [
            {
              label,
              status: one.status,
              budgetReached: one.budgetReachedAt !== null,
              dir: variantDirOf({
                key,
                folder,
                slug: variantSteps.slugOf(label),
              }),
              outputs: one.outputs,
            },
          ];
        });
        return [parent.stepId, { dir, variants }];
      }),
    );
  }

  public placesOf(
    parent: StepRunEntity,
    { key, round, variantSteps }: PlacesOfInput,
  ): VariantPlaces {
    return variantSteps.placesOf({
      key,
      stepId: parent.stepId,
      round,
      labels: (parent.items ?? []).map((item) => references.labelOf(item)),
    });
  }

  public lastPlay(): StepRunEntity | null {
    return this.props.steps.findLast((step) => step.parentSeq === null) ?? null;
  }

  public lastPlayOf(stepId: string): StepRunEntity | null {
    return (
      this.props.steps.findLast(
        (step) => step.parentSeq === null && step.stepId === stepId,
      ) ?? null
    );
  }

  public lastOutputs(): StepOutputs {
    return this.lastPlay()?.outputs ?? {};
  }

  public stepBefore(seq: number): StepRunEntity | null {
    const step = this.stepAt(seq);
    const before =
      step?.item?.index === 0 && step.parentSeq !== null
        ? step.parentSeq - 1
        : seq - 1;
    return this.stepAt(before);
  }

  public sessionBefore(seq: number): string | null {
    const play = this.stepAt(seq)?.parentSeq ?? seq;
    const before = this.stepAt(play - 1);
    if (before === null) {
      return null;
    }
    return before.items === null
      ? before.sessionId
      : this.sessionBefore(before.seq);
  }

  public targetAt(seq: number): StepTarget | null {
    const step = this.stepAt(seq);
    if (step === null) {
      return null;
    }
    if (step.parentSeq !== null && MergeChoiceVO.of(step).hasNoSession()) {
      return this.targetAt(step.parentSeq);
    }
    return step.sessionId === null
      ? { kind: "step", runId: this.id, seq }
      : { kind: "session", sessionId: step.sessionId };
  }

  public targetAfter(seq: number): StepTarget | null {
    const next = this.stepAt(seq + 1);
    return next !== null && MergeChoiceVO.of(next).hasNoSession()
      ? this.targetAfter(seq + 1)
      : this.targetAt(seq + 1);
  }

  public parentOf(step: StepRunEntity): StepRunEntity | null {
    return step.parentSeq === null ? null : this.stepAt(step.parentSeq);
  }

  public marks({ step, status, at }: MarkInput): void {
    step.becomes(status, at);
    const parent = this.parentOf(step);
    if (parent?.endedAt === null) {
      parent.becomes(status, at);
    }
  }

  public takenBack(current: StepRunEntity): StepRunEntity[] {
    const parent = current.item?.index === 0 ? this.parentOf(current) : null;
    return parent === null ? [current] : [parent, current];
  }

  public lastIn(seq: number, status: RunStatus): StepRunEntity | null {
    const current = this.props.steps.at(-1) ?? null;
    return current?.seq === seq && current.isIn(status) ? current : null;
  }

  public isLastOfPlay(step: StepRunEntity): boolean {
    const parent = this.parentOf(step);
    if (parent === null || step.item === null) {
      return true;
    }
    return parent.items === null || step.item.index === parent.items.length - 1;
  }

  public collected(parent: StepRunEntity): StepOutputs {
    const items = this.props.steps.filter(
      (step) => step.parentSeq === parent.seq,
    );
    const declared =
      this.props.snapshot.steps.find(({ id }) => id === parent.stepId)
        ?.outputs ?? null;
    const keys =
      declared === null
        ? [...new Set(items.flatMap((step) => Object.keys(step.outputs)))]
        : declared.map(({ key }) => key);
    return Object.fromEntries(
      keys.map((key) => [
        key,
        JSON.stringify(items.map((step) => step.outputs[key] ?? null)),
      ]),
    );
  }

  public choiceOf(step: SnapshotChooseStep, seq: number): Choice {
    const play = this.props.steps.findLast(
      (one) =>
        one.parentSeq === null && one.stepId === step.variants && one.seq < seq,
    );
    const played = this.props.snapshot.steps.find(
      ({ id }) => id === play?.stepId,
    );
    const kind: VariantKind =
      played?.kind === "script" ||
      played?.kind === "tool" ||
      played?.kind === "flow" ||
      played?.kind === "workflow"
        ? played.kind
        : "skill";
    const flow = played?.kind === "flow" ? played.flow : null;
    const variants = this.props.steps
      .filter((one) => play !== undefined && one.parentSeq === play.seq)
      .flatMap((one) =>
        one.item === null
          ? []
          : [
              {
                label: references.labelOf(one.item.value),
                ruledOut: ruledOutOf(one),
                kind,
                agent:
                  played?.kind === "skill"
                    ? overrides.applied(played, one.item.value).agent
                    : runsInSession(played)
                      ? played.agent
                      : null,
                flow: flow?.ref.name ?? null,
                stepCount: flow?.steps.length ?? null,
                durationMs: one.durationMs(),
                outputs: one.outputs,
              },
            ],
      );
    return choices.choiceOf({ variants, pick: this.pickOf(step, seq) });
  }

  public started({
    index,
    sessionId,
    args = null,
    replaces = false,
    at,
  }: StepStartInput): StartedStep {
    const { snapshot, steps } = this.props;
    const runId = this.id;
    const snapshotStep = snapshot.steps[index] ?? null;
    if (snapshotStep === null) {
      throw new ArgumentOutOfRangeException(
        "a flow run starts no step its flow does not have",
        { metadata: { runId, index } },
      );
    }
    const { id: stepId, foreach } = snapshotStep;
    const suspended = suspension.suspends(snapshotStep);
    const opened = runsInSession(snapshotStep) && !suspended ? sessionId : null;
    const seq = (steps.at(-1)?.seq ?? -1) + 1;
    const round = this.roundOf(stepId);
    const items =
      foreach === null
        ? null
        : references.listed(foreach, {
            inputs: snapshot.inputs,
            outputs: this.outputsBefore(seq),
            round,
          });
    const step = StepRunEntity.start({
      runId,
      seq,
      stepId,
      round,
      sessionId: items === null ? opened : null,
      args,
      items,
      suspended,
      replaces,
      at,
    });
    return {
      step,
      first: step.itemRun({
        runId,
        index: 0,
        sessionId: opened,
        kept: this.keptItemOf(step, 0),
        at,
      }),
    };
  }

  public needing({
    index,
    replaces = false,
    at,
  }: StepStartInput): StepRunEntity {
    const stepId = this.props.snapshot.steps[index]?.id;
    if (stepId === undefined) {
      throw new ArgumentOutOfRangeException(
        "a flow run starts no step its flow does not have",
        { metadata: { runId: this.id, index } },
      );
    }
    return StepRunEntity.start({
      runId: this.id,
      seq: (this.props.steps.at(-1)?.seq ?? -1) + 1,
      stepId,
      round: this.roundOf(stepId),
      sessionId: null,
      args: null,
      items: null,
      suspended: false,
      replaces,
      at,
    });
  }

  public nextItem(
    current: StepRunEntity,
    { sessionId, at }: NextItemInput,
  ): StepRunEntity | null {
    const parent = this.parentOf(current);
    if (parent === null) {
      return null;
    }
    return this.itemOf(parent, {
      index: (current.item?.index ?? 0) + 1,
      sessionId,
      at,
    });
  }

  public itemOf(
    parent: StepRunEntity,
    { index, sessionId, at }: NextItemInput & { index: number },
  ): StepRunEntity | null {
    const step = this.props.snapshot.steps.find(
      ({ id }) => id === parent.stepId,
    );
    const opens =
      runsInSession(step) && !suspension.suspends(step) ? sessionId : null;
    return parent.itemRun({
      runId: this.id,
      index,
      sessionId: opens,
      kept: this.keptItemOf(parent, index),
      at,
    });
  }

  private keptItemOf(play: StepRunEntity, index: number): KeptItem | null {
    const { kept } = this.props;
    if (kept === null || kept.stepId !== play.stepId) {
      return null;
    }
    return kept.items.find((one) => one.index === index) ?? null;
  }

  private pickOf(step: SnapshotChooseStep, seq: number): JudgePick | null {
    if (step.judge === null) {
      return null;
    }
    const outputs = this.outputsBefore(seq)[step.judge.step]?.outputs ?? {};
    const choice = outputs[step.judge.key ?? JUDGE_CHOICE_OUTPUT];
    return choice === undefined
      ? null
      : { choice, reasons: outputs[JUDGE_REASONS_OUTPUT] ?? null };
  }

  private roundOf(stepId: string): number {
    return this.props.steps.filter(
      (step) => step.parentSeq === null && step.stepId === stepId,
    ).length;
  }

  private stepAt(seq: number): StepRunEntity | null {
    return this.props.steps.find((step) => step.seq === seq) ?? null;
  }
}
