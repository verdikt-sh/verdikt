import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toAnswerBurstCommand,
  toBurstAnswered,
  toLookAtTriggerCommand,
  toResumeTriggerCommand,
  toTriggerToolTrusted,
  toTrustTriggerToolCommand,
  toApproveOccurrenceCommand,
  toArchivedAutomations,
  toArchivedRunPage,
  toListArchivedAutomationsQuery,
  toListArchivedRunsQuery,
  toFoundAutomation,
  toAutomationList,
  toAutomationRemoved,
  toAutomationSaved,
  toCreateAutomationCommand,
  toFlowAsks,
  toGetAutomationQuery,
  toGetFlowAsksQuery,
  toGetOccurrenceQuery,
  toListAutomationsQuery,
  toListOccurrencesQuery,
  toListRunsOfTasksQuery,
  toOccurrenceDetail,
  toFoundOccurrence,
  toOccurrencePage,
  toPreviewScheduleQuery,
  toRemoveAutomationCommand,
  toRunAutomationCommand,
  toRunsOfTasks,
  toSchedulePreview,
  toSkipOccurrenceCommand,
  toTurnAutomationCommand,
  toUpdateAutomationCommand,
} from "@repo/host/rpc/mappers/automation.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const automationRouter = {
  list: os.automation.list.handler(async ({ context, input }) =>
    toAutomationList(
      await context.queryBus.execute(toListAutomationsQuery(input)),
    ),
  ),
  get: os.automation.get.handler(async ({ context, input }) =>
    toFoundAutomation(
      await context.queryBus.execute(toGetAutomationQuery(input)),
    ),
  ),
  create: os.automation.create.handler(async ({ context, input }) =>
    toAutomationSaved(
      await context.commandBus.execute(toCreateAutomationCommand(input)),
    ),
  ),
  update: os.automation.update.handler(async ({ context, input }) =>
    toAutomationSaved(
      await context.commandBus.execute(toUpdateAutomationCommand(input)),
    ),
  ),
  turn: os.automation.turn.handler(async ({ context, input }) =>
    toFoundAutomation(
      await context.commandBus.execute(toTurnAutomationCommand(input)),
    ),
  ),
  runNow: os.automation.runNow.handler(async ({ context, input }) =>
    toFoundOccurrence(
      await context.commandBus.execute(toRunAutomationCommand(input)),
    ),
  ),
  occurrences: os.automation.occurrences.handler(async ({ context, input }) =>
    toOccurrencePage(
      await context.queryBus.execute(toListOccurrencesQuery(input)),
    ),
  ),
  occurrence: os.automation.occurrence.handler(async ({ context, input }) =>
    toOccurrenceDetail(
      await context.queryBus.execute(toGetOccurrenceQuery(input)),
    ),
  ),
  approve: os.automation.approve.handler(async ({ context, input }) =>
    toFoundOccurrence(
      await context.commandBus.execute(toApproveOccurrenceCommand(input)),
    ),
  ),
  skip: os.automation.skip.handler(async ({ context, input }) =>
    toFoundOccurrence(
      await context.commandBus.execute(toSkipOccurrenceCommand(input)),
    ),
  ),
  look: os.automation.look.handler(async ({ context, input }) =>
    toFoundAutomation(
      await context.commandBus.execute(toLookAtTriggerCommand(input)),
    ),
  ),
  resume: os.automation.resume.handler(async ({ context, input }) =>
    toFoundAutomation(
      await context.commandBus.execute(toResumeTriggerCommand(input)),
    ),
  ),
  answerBurst: os.automation.answerBurst.handler(async ({ context, input }) =>
    toBurstAnswered(
      await context.commandBus.execute(toAnswerBurstCommand(input)),
    ),
  ),
  trustTool: os.automation.trustTool.handler(async ({ context, input }) =>
    toTriggerToolTrusted(
      await context.commandBus.execute(toTrustTriggerToolCommand(input)),
    ),
  ),
  runsOfTasks: os.automation.runsOfTasks.handler(async ({ context, input }) =>
    toRunsOfTasks(
      await context.queryBus.execute(toListRunsOfTasksQuery(input)),
    ),
  ),
  preview: os.automation.preview.handler(async ({ context, input }) =>
    toSchedulePreview(
      await context.queryBus.execute(toPreviewScheduleQuery(input)),
    ),
  ),
  flowAsks: os.automation.flowAsks.handler(async ({ context, input }) =>
    toFlowAsks(await context.queryBus.execute(toGetFlowAsksQuery(input))),
  ),
  remove: os.automation.remove.handler(async ({ context, input }) =>
    toAutomationRemoved(
      await context.commandBus.execute(toRemoveAutomationCommand(input)),
    ),
  ),
  archived: os.automation.archived.handler(async ({ context, input }) =>
    toArchivedAutomations(
      await context.queryBus.execute(toListArchivedAutomationsQuery(input)),
    ),
  ),
  archivedRuns: os.automation.archivedRuns.handler(async ({ context, input }) =>
    toArchivedRunPage(
      await context.queryBus.execute(toListArchivedRunsQuery(input)),
    ),
  ),
  watchShownTask: os.automation.watchShownTask.handler(
    ({ context, input, signal }) =>
      context.automations.watchShownTask(input, { signal }),
  ),
  watchChanges: os.automation.watchChanges.handler(({ context, signal }) =>
    context.automations.watch({ signal }),
  ),
};
