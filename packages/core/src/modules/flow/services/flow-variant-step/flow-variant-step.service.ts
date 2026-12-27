import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  VariantAnswered,
  VariantAnswerInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { MergeReport } from "@repo/core/modules/flow/domain/flow/merge.types";
import type {
  VariantKept,
  VariantSetAside,
  VariantsReady,
} from "@repo/core/modules/flow/domain/flow/variant.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowToolCheckService } from "@repo/core/modules/flow/services/flow-tool-check/flow-tool-check.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";

export interface VariantBudgetInput {
  runId: string;
  seq: number;
}

export interface VariantOutcomeInput<Outcome> {
  runId: string;
  seq: number;
  outcome: Outcome;
}

type Answer<Outcome> = (
  run: FlowRunAggregate,
  input: VariantAnswerInput<Outcome>,
) => VariantAnswered;

@Injectable()
export class FlowVariantStepService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly references: FlowReferenceDomainService,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    private readonly toolChecks: FlowToolCheckService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public ready(input: VariantOutcomeInput<VariantsReady>): Promise<boolean> {
    const { runId, seq, outcome } = input;
    const isWhole = outcome.kind !== "lanes" || outcome.failed.length === 0;
    if (this.isCut(input) || (this.sessions.isQuitting() && !isWhole)) {
      return Promise.resolve(false);
    }
    if (outcome.kind === "failed") {
      this.logger.warn("a variant step stops on its worktree", {
        runId,
        seq,
        reason: outcome.reason,
      });
    }
    return this.answered(input, (run, answer) => run.variantsReady(answer));
  }

  public async setAside(
    input: VariantOutcomeInput<VariantSetAside>,
  ): Promise<void> {
    if (!this.isCut(input)) {
      await this.answered(input, (run, answer) => run.variantSetAside(answer));
    }
  }

  public async kept(input: VariantOutcomeInput<VariantKept>): Promise<void> {
    if (!this.isCut(input)) {
      await this.earlierWorkCame(input);
      await this.answered(input, (run, answer) => run.variantKept(answer));
    }
  }

  public async budgetReached({
    runId,
    seq,
  }: VariantBudgetInput): Promise<void> {
    const run = await this.runs.getById(runId);
    const step = run?.stepAt(seq) ?? null;
    const item = step?.item ?? null;
    if (run === null || step === null || item === null) {
      return;
    }
    const at = this.clock.now();
    const from = run.sessionFrom() ?? null;
    const end = run.budgetReached({ seq, nextSessionId: randomUUID(), at });
    if (end.kind === "ignored") {
      return;
    }
    await this.turnedOff(runId, step.sessionId);
    await this.runs.save(run);
    this.notice.budgetReached(run, {
      seq,
      label: this.references.labelOf(item.value),
    });
    if (end.kind === "next") {
      await this.scriptSteps.opened(run, { from, next: end.step, at });
    }
    this.notice.runChanged(run);
  }

  public async merged(input: VariantOutcomeInput<MergeReport>): Promise<void> {
    await this.earlierWorkCame(input);
    await this.answered(input, (run, answer) => {
      const end = run.lanesMerged(answer);
      this.notice.versionAwaited(run);
      return end;
    });
  }

  private async earlierWorkCame({
    runId,
  }: Pick<VariantBudgetInput, "runId">): Promise<void> {
    const run = await this.runs.getById(runId);
    if (run?.bringsEarlierWork() === true) {
      await this.toolChecks.codeCame(run);
    }
  }

  private isCut({
    runId,
    seq,
    outcome,
  }: VariantOutcomeInput<
    VariantsReady | VariantSetAside | VariantKept
  >): boolean {
    if (outcome.kind !== "failed" || !this.sessions.isQuitting()) {
      return false;
    }
    this.logger.warn("a flow step was cut as Verdikt quit", {
      runId,
      seq,
      reason: outcome.reason,
    });
    return true;
  }

  private async answered<Outcome>(
    { runId, seq, outcome }: VariantOutcomeInput<Outcome>,
    answer: Answer<Outcome>,
  ): Promise<boolean> {
    const run = await this.runs.getById(runId);
    if (run === null) {
      return false;
    }
    const at = this.clock.now();
    const from = run.sessionFrom() ?? null;
    const end = answer(run, {
      seq,
      outcome,
      nextSessionId: randomUUID(),
      laneSessionIds: this.scriptSteps.laneSessionsFor(run, seq),
      at,
    });
    if (end.kind === "ignored") {
      return false;
    }
    await this.runs.save(run);
    const opened = this.openedSteps(end);
    for (const next of opened) {
      await this.scriptSteps.opened(run, { from, next, at });
    }
    this.notice.runChanged(run);
    return true;
  }

  private openedSteps(end: VariantAnswered): StepRunEntity[] {
    if (end.kind === "next") {
      return [end.step];
    }
    return end.kind === "lanes" ? end.steps : [];
  }

  private async turnedOff(
    runId: string,
    sessionId: string | null,
  ): Promise<void> {
    if (sessionId === null) {
      return;
    }
    await this.sessions.turn(sessionId, "off").catch((error: unknown) => {
      this.logger.warn("the session of a variant past its budget stays on", {
        runId,
        sessionId,
        err: error,
      });
    });
  }
}
