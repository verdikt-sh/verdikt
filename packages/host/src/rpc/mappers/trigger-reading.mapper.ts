import { AnswerBurstCommand } from "@repo/core/modules/automation/commands/answer-burst/answer-burst.command";
import { LookAtTriggerCommand } from "@repo/core/modules/automation/commands/look-at-trigger/look-at-trigger.command";
import { ResumeTriggerCommand } from "@repo/core/modules/automation/commands/resume-trigger/resume-trigger.command";
import { TrustTriggerToolCommand } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.command";
import type { TrustTriggerToolResponseDto } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.response.dto";
import type { TriggerReadingResponseDto } from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";
import type { TriggerEventResponseDto } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import { toTriggerTool } from "@repo/host/rpc/mappers/tool.mapper";
import type {
  AnswerBurstInput,
  AutomationInput,
  TriggerEvent,
  TriggerFailure,
  TriggerReading,
  TriggerStop,
  ToolTrusted,
  TrustToolInput,
} from "@repo/sdk";

export function toTriggerEvent(event: TriggerEventResponseDto): TriggerEvent {
  return {
    id: event.id,
    title: event.title,
    by: event.by === null ? null : { id: event.by.id, name: event.by.name },
    at: event.at.toISOString(),
  };
}

function toFailure(
  failure: NonNullable<TriggerReadingResponseDto["failure"]>,
): TriggerFailure {
  return {
    reason: failure.reason,
    since: failure.since.toISOString(),
    problem: failure.problem,
  };
}

function toStop(
  stop: NonNullable<TriggerReadingResponseDto["stop"]>,
): TriggerStop {
  return {
    reason: stop.reason,
    since: stop.since.toISOString(),
    problem: stop.problem,
  };
}

export function toTriggerReading(
  reading: TriggerReadingResponseDto,
): TriggerReading {
  return {
    lookedAt: reading.lookedAt?.toISOString() ?? null,
    nextLookAt: reading.nextLookAt?.toISOString() ?? null,
    failure: reading.failure === null ? null : toFailure(reading.failure),
    stop: reading.stop === null ? null : toStop(reading.stop),
    queued: reading.queued,
    asked: reading.asked,
  };
}

export function toLookAtTriggerCommand(
  input: AutomationInput,
): LookAtTriggerCommand {
  return new LookAtTriggerCommand({ id: input.id });
}

export function toResumeTriggerCommand(
  input: AutomationInput,
): ResumeTriggerCommand {
  return new ResumeTriggerCommand({ id: input.id });
}

export function toAnswerBurstCommand(
  input: AnswerBurstInput,
): AnswerBurstCommand {
  return new AnswerBurstCommand({
    id: input.id,
    burstAt: new Date(input.burstAt),
    start: input.start,
  });
}

export function toTrustTriggerToolCommand(
  input: TrustToolInput,
): TrustTriggerToolCommand {
  return new TrustTriggerToolCommand({
    level: input.level,
    repoId: input.repoId,
    name: input.name,
    fingerprint: input.fingerprint,
  });
}

export function toTriggerToolTrusted(
  trusted: TrustTriggerToolResponseDto,
): ToolTrusted {
  return {
    outcome: trusted.outcome,
    tool: trusted.tool === null ? null : toTriggerTool(trusted.tool),
  };
}
