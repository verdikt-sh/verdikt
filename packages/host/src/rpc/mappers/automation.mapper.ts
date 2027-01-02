import type { SchedulePreview as SchedulePreviewDto } from "@repo/core/modules/automation/automation.service";
import type { AnswerBurstResponseDto } from "@repo/core/modules/automation/commands/answer-burst/answer-burst.response.dto";
import { ApproveOccurrenceCommand } from "@repo/core/modules/automation/commands/approve-occurrence/approve-occurrence.command";
import { CreateAutomationCommand } from "@repo/core/modules/automation/commands/create-automation/create-automation.command";
import type { SavedAutomationResponseDto } from "@repo/core/modules/automation/commands/create-automation/create-automation.response.dto";
import { RemoveAutomationCommand } from "@repo/core/modules/automation/commands/remove-automation/remove-automation.command";
import type { RemovedAutomationResponseDto } from "@repo/core/modules/automation/commands/remove-automation/remove-automation.response.dto";
import { RunAutomationCommand } from "@repo/core/modules/automation/commands/run-automation/run-automation.command";
import { SkipOccurrenceCommand } from "@repo/core/modules/automation/commands/skip-occurrence/skip-occurrence.command";
import { TurnAutomationCommand } from "@repo/core/modules/automation/commands/turn-automation/turn-automation.command";
import { UpdateAutomationCommand } from "@repo/core/modules/automation/commands/update-automation/update-automation.command";
import { GetAutomationQuery } from "@repo/core/modules/automation/queries/get-automation/get-automation.query";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";
import { GetFlowAsksQuery } from "@repo/core/modules/automation/queries/get-flow-asks/get-flow-asks.query";
import { GetOccurrenceQuery } from "@repo/core/modules/automation/queries/get-occurrence/get-occurrence.query";
import type { OccurrenceDetailResponseDto } from "@repo/core/modules/automation/queries/get-occurrence/get-occurrence.response.dto";
import { ListArchivedAutomationsQuery } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.query";
import type { ListArchivedAutomationsResponseDto } from "@repo/core/modules/automation/queries/list-archived-automations/list-archived-automations.response.dto";
import { ListArchivedRunsQuery } from "@repo/core/modules/automation/queries/list-archived-runs/list-archived-runs.query";
import type { ArchivedRunResponseDto } from "@repo/core/modules/automation/queries/list-archived-runs/list-archived-runs.response.dto";
import { ListAutomationsQuery } from "@repo/core/modules/automation/queries/list-automations/list-automations.query";
import type { AutomationResponseDto } from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";
import { ListOccurrencesQuery } from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.query";
import type {
  OccurrencePageResponseDto,
  OccurrenceResponseDto,
} from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import { ListRunsOfTasksQuery } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.query";
import type { RunOfTaskResponseDto } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.response.dto";
import { PreviewScheduleQuery } from "@repo/core/modules/automation/queries/preview-schedule/preview-schedule.query";
import {
  toStartFlowTrust,
  toStartQuestion,
  toStartTool,
} from "@repo/host/rpc/mappers/start-check.mapper";
import {
  toTriggerEvent,
  toTriggerReading,
} from "@repo/host/rpc/mappers/trigger-reading.mapper";
import type {
  ApproveOccurrenceInput,
  ArchivedAutomations,
  ArchivedAutomationsInput,
  ArchivedRunPage,
  ArchivedRunsInput,
  Automation,
  AutomationDetail,
  AutomationInput,
  AutomationList,
  AutomationListInput,
  AutomationRemoved,
  AutomationSaved,
  AutomationTrigger,
  BurstAnswered,
  CreateAutomationInput,
  FlowAsks,
  FlowAsksInput,
  FoundAutomation,
  FoundOccurrence,
  ListOccurrencesInput,
  Occurrence,
  OccurrenceDetail,
  OccurrenceInput,
  OccurrencePage,
  PreviewScheduleInput,
  RunsOfTasks,
  RunsOfTasksInput,
  SchedulePreview,
  TurnAutomationInput,
  UpdateAutomationInput,
} from "@repo/sdk";

export function toListAutomationsQuery(
  input: AutomationListInput,
): ListAutomationsQuery {
  return new ListAutomationsQuery({ orgId: input.orgId });
}

export function toGetAutomationQuery(
  input: AutomationInput,
): GetAutomationQuery {
  return new GetAutomationQuery({ id: input.id });
}

export function toCreateAutomationCommand(
  input: CreateAutomationInput,
): CreateAutomationCommand {
  return new CreateAutomationCommand({
    orgId: input.orgId,
    name: input.name,
    flow: { level: input.flow.level, name: input.flow.name },
    repoId: input.repoId,
    launchText: input.launchText,
    agent: input.agent ?? null,
    inputs: input.inputs,
    starts: input.starts,
  });
}

export function toUpdateAutomationCommand(
  input: UpdateAutomationInput,
): UpdateAutomationCommand {
  return new UpdateAutomationCommand({
    id: input.id,
    name: input.name,
    flow: { level: input.flow.level, name: input.flow.name },
    repoId: input.repoId,
    launchText: input.launchText,
    agent: input.agent ?? null,
    inputs: input.inputs,
    starts: input.starts,
  });
}

export function toTurnAutomationCommand(
  input: TurnAutomationInput,
): TurnAutomationCommand {
  return new TurnAutomationCommand({ id: input.id, enabled: input.enabled });
}

export function toRemoveAutomationCommand(
  input: AutomationInput,
): RemoveAutomationCommand {
  return new RemoveAutomationCommand({ id: input.id });
}

export function toAutomationRemoved(
  removed: RemovedAutomationResponseDto,
): AutomationRemoved {
  return { id: removed.id };
}

export function toRunAutomationCommand(
  input: AutomationInput,
): RunAutomationCommand {
  return new RunAutomationCommand({ id: input.id });
}

export function toListOccurrencesQuery(
  input: ListOccurrencesInput,
): ListOccurrencesQuery {
  return new ListOccurrencesQuery({
    automationId: input.automationId,
    after:
      input.after === null
        ? null
        : { namedAt: new Date(input.after.namedAt), id: input.after.id },
    limit: input.limit,
  });
}

export function toGetOccurrenceQuery(
  input: OccurrenceInput,
): GetOccurrenceQuery {
  return new GetOccurrenceQuery({ id: input.id });
}

export function toApproveOccurrenceCommand(
  input: ApproveOccurrenceInput,
): ApproveOccurrenceCommand {
  return new ApproveOccurrenceCommand({
    id: input.id,
    shown: input.shown.map(({ root, script, fingerprint }) => ({
      root,
      script,
      fingerprint,
    })),
    shownTools: input.shownTools,
    shownFlowTrusts: input.shownFlowTrusts,
  });
}

export function toSkipOccurrenceCommand(
  input: OccurrenceInput,
): SkipOccurrenceCommand {
  return new SkipOccurrenceCommand({ id: input.id });
}

export function toListArchivedAutomationsQuery(
  input: ArchivedAutomationsInput,
): ListArchivedAutomationsQuery {
  return new ListArchivedAutomationsQuery({ search: input.search });
}

export function toListArchivedRunsQuery(
  input: ArchivedRunsInput,
): ListArchivedRunsQuery {
  return new ListArchivedRunsQuery({
    automationId: input.automationId,
    search: input.search,
    skip: input.skip,
    limit: input.limit,
  });
}

export function toListRunsOfTasksQuery(
  input: RunsOfTasksInput,
): ListRunsOfTasksQuery {
  return new ListRunsOfTasksQuery({ taskIds: [...input.taskIds] });
}

export function toPreviewScheduleQuery(
  input: PreviewScheduleInput,
): PreviewScheduleQuery {
  return new PreviewScheduleQuery({ cron: input.cron });
}

export function toGetFlowAsksQuery(input: FlowAsksInput): GetFlowAsksQuery {
  return new GetFlowAsksQuery({
    repoId: input.repoId,
    level: input.level,
    name: input.name,
  });
}

export function toOccurrence(run: OccurrenceResponseDto): Occurrence {
  return {
    id: run.id,
    automationId: run.automationId,
    automationName: run.automationName,
    trigger: run.trigger,
    event: run.event === null ? null : toTriggerEvent(run.event),
    scheduledFor: run.scheduledFor?.toISOString() ?? null,
    namedAt: run.namedAt.toISOString(),
    status: run.status,
    skipReason: run.skipReason,
    lateReason: run.lateReason,
    missed:
      run.missed === null
        ? null
        : { count: run.missed.count, to: run.missed.to.toISOString() },
    hold:
      run.hold === null
        ? null
        : {
            reason: run.hold.reason,
            scripts: run.hold.scripts.map(({ script, reason }) => ({
              script,
              reason,
            })),
            commands: [...run.hold.commands],
            secrets: [...run.hold.secrets],
            servers: [...run.hold.servers],
            problem: run.hold.problem,
          },
    task: run.task === null ? null : { id: run.task.id, place: run.task.place },
    step: run.step,
    steps: run.steps,
    question: run.question,
    failedStep:
      run.failedStep === null
        ? null
        : { number: run.failedStep.number, name: run.failedStep.name },
    startedAt: run.startedAt?.toISOString() ?? null,
    endedAt: run.endedAt?.toISOString() ?? null,
  };
}

export function toFoundOccurrence(
  run: OccurrenceResponseDto | null,
): FoundOccurrence {
  return { occurrence: run === null ? null : toOccurrence(run) };
}

export function toOccurrenceDetail(
  detail: OccurrenceDetailResponseDto | null,
): OccurrenceDetail {
  return {
    occurrence: detail === null ? null : toOccurrence(detail),
    questions: (detail?.questions ?? []).map(toStartQuestion),
    tools: (detail?.tools ?? []).map(toStartTool),
    flowTrusts: (detail?.flowTrusts ?? []).map(toStartFlowTrust),
  };
}

export function toOccurrencePage(
  page: OccurrencePageResponseDto,
): OccurrencePage {
  return {
    occurrences: page.occurrences.map(toOccurrence),
    total: page.total,
    next:
      page.next === null
        ? null
        : { namedAt: page.next.namedAt.toISOString(), id: page.next.id },
  };
}

export function toArchivedAutomations(
  archived: ListArchivedAutomationsResponseDto,
): ArchivedAutomations {
  return {
    search: archived.search,
    automations: archived.automations.map((automation) => ({
      automationId: automation.automationId,
      name: automation.name,
      flowName: automation.flowName,
      repoName: automation.repoName,
      removed: automation.removed,
      runs: automation.runs,
      runsFound: automation.runsFound,
      lastRunAt: automation.lastRunAt.toISOString(),
    })),
  };
}

export function toArchivedRunPage(
  runs: ArchivedRunResponseDto[],
): ArchivedRunPage {
  return {
    runs: runs.map(({ occurrence, documentCount }) => ({
      occurrence: toOccurrence(occurrence),
      documentCount,
    })),
  };
}

type StartDto = AutomationResponseDto["starts"];

type ToolStartDto = Extract<StartDto, { kind: "tool" }>;

function toToolStart(starts: ToolStartDto): AutomationTrigger {
  return {
    kind: starts.kind,
    tool: { level: starts.tool.level, name: starts.tool.name },
    values: { ...starts.values },
    whose:
      starts.whose.kind === "chosen"
        ? { kind: starts.whose.kind, people: [...starts.whose.people] }
        : { kind: starts.whose.kind },
    fills: {
      inputs: { ...starts.fills.inputs },
      launchText: starts.fills.launchText,
    },
    everyMinutes: starts.everyMinutes,
  };
}

export function toAutomation(automation: AutomationResponseDto): Automation {
  return {
    id: automation.id,
    name: automation.name,
    flow: {
      id: automation.flow.id,
      level: automation.flow.level,
      name: automation.flow.name,
    },
    repo: {
      id: automation.repo.id,
      name: automation.repo.name,
      remote: automation.repo.remote,
    },
    starts:
      automation.starts.kind === "schedule"
        ? { kind: automation.starts.kind, cron: automation.starts.cron }
        : toToolStart(automation.starts),
    enabled: automation.enabled,
    pause:
      automation.pause === null
        ? null
        : {
            reason: automation.pause.reason,
            inputs: automation.pause.inputs.map(({ name, label, kind }) => ({
              name,
              label,
              kind,
            })),
            problem: automation.pause.problem,
          },
    nextRunAt: automation.nextRunAt?.toISOString() ?? null,
    runsHere: automation.runsHere,
    repoMissing: automation.repoMissing,
    missingSecrets: [...automation.missingSecrets],
    reading:
      automation.reading === null ? null : toTriggerReading(automation.reading),
    lastRun:
      automation.lastRun === null ? null : toOccurrence(automation.lastRun),
    runs: automation.runs.map(toOccurrence),
  };
}

export function toAutomationList(
  automations: AutomationResponseDto[],
): AutomationList {
  return { automations: automations.map(toAutomation) };
}

export function toAutomationDetail(
  detail: AutomationDetailResponseDto,
): AutomationDetail {
  return {
    automation: toAutomation(detail),
    launchText: detail.launchText,
    agent: detail.agent,
    inputs: Object.fromEntries(Object.entries(detail.inputs)),
    secretInputs: detail.secretInputs.map(({ name, kept }) => ({
      name,
      kept,
    })),
    needsEvent: detail.needsEvent,
    askedEvents: detail.askedEvents.map(toTriggerEvent),
    queued: detail.queued.map(toOccurrence),
  };
}

export function toFoundAutomation(
  detail: AutomationDetailResponseDto | null,
): FoundAutomation {
  return { automation: detail === null ? null : toAutomationDetail(detail) };
}

export function toBurstAnswered(answer: AnswerBurstResponseDto): BurstAnswered {
  return {
    outcome: answer.outcome,
    queued: answer.queued,
    automation:
      answer.automation === null ? null : toAutomationDetail(answer.automation),
  };
}

export function toAutomationSaved(
  saved: SavedAutomationResponseDto,
): AutomationSaved {
  return {
    automation:
      saved.automation === null ? null : toAutomationDetail(saved.automation),
    errors:
      saved.errors === null
        ? null
        : {
            name: saved.errors.name,
            repo: saved.errors.repo,
            flow: saved.errors.flow,
            flowProblem: saved.errors.flowProblem,
            launchText: saved.errors.launchText,
            inputs: saved.errors.inputs.map(({ name, label, kind }) => ({
              name,
              label,
              kind,
            })),
            secrets: saved.errors.secrets,
            tool: saved.errors.tool,
            cron:
              saved.errors.cron === null
                ? null
                : {
                    reason: saved.errors.cron.reason,
                    part: saved.errors.cron.part,
                    value: saved.errors.cron.value,
                  },
          },
  };
}

export function toRunsOfTasks(runs: RunOfTaskResponseDto[]): RunsOfTasks {
  return {
    runs: runs.map((run) => ({
      taskId: run.taskId,
      occurrenceId: run.occurrenceId,
      automationId: run.automationId,
      automationName: run.automationName,
      eventTitle: run.eventTitle,
      namedAt: run.namedAt.toISOString(),
      automationRemoved: run.automationRemoved,
    })),
  };
}

export function toSchedulePreview(
  preview: SchedulePreviewDto,
): SchedulePreview {
  return {
    problem:
      preview.problem === null
        ? null
        : {
            reason: preview.problem.reason,
            part: preview.problem.part,
            value: preview.problem.value,
          },
    next: preview.next.map((at) => at.toISOString()),
  };
}

export function toFlowAsks(step: number | null): FlowAsks {
  return { step };
}

export {
  toAnswerBurstCommand,
  toLookAtTriggerCommand,
  toResumeTriggerCommand,
  toTriggerToolTrusted,
  toTrustTriggerToolCommand,
} from "@repo/host/rpc/mappers/trigger-reading.mapper";
