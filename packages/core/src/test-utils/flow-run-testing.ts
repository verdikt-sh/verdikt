import type { INestApplicationContext } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import {
  AnswerStepCommand,
  type AnswerStepProps,
} from "@repo/core/modules/flow/commands/answer-step/answer-step.command";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { FlowRunControlService } from "@repo/core/modules/flow/services/flow-run-control/flow-run-control.service";
import { FlowRunRecoveryService } from "@repo/core/modules/flow/services/flow-run-recovery/flow-run-recovery.service";

const LATER_MS = 60_000;

export interface NextRunInput {
  id: string;
  after: string;
  over: boolean;
  child?: boolean;
}

function repositoryOf(app: INestApplicationContext): FlowRunRepositoryPort {
  return app.get<symbol, FlowRunRepositoryPort>(FLOW_RUN_REPOSITORY, {
    strict: false,
  });
}

export async function storedRunOf(
  app: INestApplicationContext,
  runId: string,
): Promise<FlowRunAggregate> {
  const run = await repositoryOf(app).getById(runId);
  if (run === null) {
    throw new Error("the run is not stored");
  }
  return run;
}

export async function firstPromptOf(
  app: INestApplicationContext,
  runId: string,
): Promise<string> {
  const { snapshot } = await storedRunOf(app, runId);
  return app
    .get(FlowExpansionDomainService, { strict: false })
    .firstStart(snapshot).prompt;
}

export async function seedNextRun(
  app: INestApplicationContext,
  { id, after, over, child = false }: NextRunInput,
): Promise<void> {
  const run = await storedRunOf(app, after);
  const at = new Date(run.startedAt.getTime() + LATER_MS);
  const next = FlowRunAggregate.start({
    id,
    taskId: run.taskId,
    sessionId: null,
    key: child ? null : "r2",
    parent: child ? { runId: run.id, seq: 1 } : null,
    ref: run.ref,
    source: run.source,
    snapshot: run.snapshot,
    at,
  });
  if (over) {
    next.cancel(at);
  }
  await repositoryOf(app).save(next);
}

export function stopRunOf(
  app: INestApplicationContext,
  runId: string,
): Promise<boolean> {
  return app.get(FlowRunControlService, { strict: false }).stop(runId);
}

export async function restartRunOf(
  app: INestApplicationContext,
  { runId, index }: { runId: string; index: number },
): Promise<void> {
  await app
    .get(FlowRunControlService, { strict: false })
    .restart({ runId, index, args: null });
}

export function leaveLaneOutOf(
  app: INestApplicationContext,
  lane: { runId: string; seq: number; lane: string },
): Promise<boolean> {
  return app.get(FlowRunControlService, { strict: false }).leaveLaneOut(lane);
}

export async function recoverRunOf(
  app: INestApplicationContext,
  runId: string,
): Promise<void> {
  await app.get(FlowRunRecoveryService, { strict: false }).recovered(runId);
}

export function answerStepOf(
  app: INestApplicationContext,
  answer: AnswerStepProps,
): Promise<boolean> {
  return app
    .get(CommandBus, { strict: false })
    .execute(new AnswerStepCommand(answer));
}
