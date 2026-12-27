import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toFindLaunchScriptQuery,
  toLaunchScriptFound,
  toPauseRunCommand,
  toRestartRunCommand,
  toGetRunAgainQuery,
  toRunAgainView,
  toRunFlowAgainCommand,
  toResumeRunCommand,
  toContinueStepCommand,
  toSkipStepCommand,
  toStopRunCommand,
  toLeaveLaneOutCommand,
  toAnswerStepCommand,
  toApproveStepCommand,
  toRejectStepCommand,
  toCreateFlowFileCommand,
  toAddFlowExampleCommand,
  toFlowExampleAdded,
  toFlowExampleList,
  toListFlowExamplesQuery,
  toDiscardLocalCommand,
  toDeleteFlowCommand,
  toFlowDeletionRead,
  toGetFlowDeletionQuery,
  toFlowFileCreated,
  toFlowChangesRead,
  toGetFlowChangesQuery,
  toFlowDetailRead,
  toLocalDiscarded,
  toFlowGroups,
  toFlowList,
  toFlowOpened,
  toFlowRun,
  toFlowRunRead,
  toFlowRunStepRead,
  toFlowSuggested,
  toSuggestFlowInputCommand,
  toFlowTrusted,
  toGetFlowQuery,
  toGetFlowRunQuery,
  toGetFlowRunStepQuery,
  toGetStepsOfRunQuery,
  toGetWorkflowPhasesQuery,
  toStepsOfRun,
  toListFlowGroupsQuery,
  toListFlowsQuery,
  toListTaskRunsQuery,
  toTaskRuns,
  toNextStepCommand,
  toEnterStepOutputCommand,
  toOneMoreRoundCommand,
  toRerunStepCommand,
  toOpenFlowCommand,
  toPrepareFlowQuery,
  toPrepareStepTestQuery,
  toStepTestPreparedRead,
  toTrustStepTestCommand,
  toPrepareRunAgainQuery,
  toPrepareStepQuery,
  toStartCheck,
  toStepHandled,
  toStepRerun,
  toTrustFlowScriptsCommand,
  toTrustRunAgainCommand,
  toTrustStepCommand,
  toWorkflowPhases,
} from "@repo/host/rpc/mappers/flow.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const flowRouter = {
  list: os.flow.list.handler(async ({ context, input }) =>
    toFlowList(await context.queryBus.execute(toListFlowsQuery(input))),
  ),
  run: os.flow.run.handler(async ({ context, input }) =>
    toFlowRunRead(await context.queryBus.execute(toGetFlowRunQuery(input))),
  ),
  taskRuns: os.flow.taskRuns.handler(async ({ context, input }) =>
    toTaskRuns(await context.queryBus.execute(toListTaskRunsQuery(input))),
  ),
  next: os.flow.next.handler(async ({ context, input }) =>
    toFlowRun(await context.commandBus.execute(toNextStepCommand(input))),
  ),
  runStep: os.flow.runStep.handler(async ({ context, input }) =>
    toFlowRunStepRead(
      await context.queryBus.execute(toGetFlowRunStepQuery(input)),
    ),
  ),
  stepsOfRun: os.flow.stepsOfRun.handler(async ({ context, input }) =>
    toStepsOfRun(await context.queryBus.execute(toGetStepsOfRunQuery(input))),
  ),
  workflowPhases: os.flow.workflowPhases.handler(async ({ context, input }) =>
    toWorkflowPhases(
      await context.queryBus.execute(toGetWorkflowPhasesQuery(input)),
    ),
  ),
  enterOutput: os.flow.enterOutput.handler(async ({ context, input }) =>
    toStepHandled(
      await context.commandBus.execute(toEnterStepOutputCommand(input)),
    ),
  ),
  rerunStep: os.flow.rerunStep.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toRerunStepCommand(input))),
  ),
  oneMoreRound: os.flow.oneMoreRound.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toOneMoreRoundCommand(input))),
  ),
  answerStep: os.flow.answerStep.handler(async ({ context, input }) =>
    toStepHandled(await context.commandBus.execute(toAnswerStepCommand(input))),
  ),
  approveStep: os.flow.approveStep.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toApproveStepCommand(input))),
  ),
  rejectStep: os.flow.rejectStep.handler(async ({ context, input }) =>
    toStepHandled(await context.commandBus.execute(toRejectStepCommand(input))),
  ),
  continueStep: os.flow.continueStep.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toContinueStepCommand(input))),
  ),
  skipStep: os.flow.skipStep.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toSkipStepCommand(input))),
  ),
  restartRun: os.flow.restartRun.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toRestartRunCommand(input))),
  ),
  pauseRun: os.flow.pauseRun.handler(async ({ context, input }) =>
    toStepHandled(await context.commandBus.execute(toPauseRunCommand(input))),
  ),
  resumeRun: os.flow.resumeRun.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toResumeRunCommand(input))),
  ),
  runAgainView: os.flow.runAgainView.handler(async ({ context, input }) =>
    toRunAgainView(await context.queryBus.execute(toGetRunAgainQuery(input))),
  ),
  runAgain: os.flow.runAgain.handler(async ({ context, input }) =>
    toStepRerun(await context.commandBus.execute(toRunFlowAgainCommand(input))),
  ),
  prepareAgain: os.flow.prepareAgain.handler(async ({ context, input }) =>
    toStartCheck(await context.queryBus.execute(toPrepareRunAgainQuery(input))),
  ),
  trustAgain: os.flow.trustAgain.handler(async ({ context, input }) =>
    toFlowTrusted(
      await context.commandBus.execute(toTrustRunAgainCommand(input)),
    ),
  ),
  prepareStep: os.flow.prepareStep.handler(async ({ context, input }) =>
    toStartCheck(await context.queryBus.execute(toPrepareStepQuery(input))),
  ),
  trustStep: os.flow.trustStep.handler(async ({ context, input }) =>
    toFlowTrusted(await context.commandBus.execute(toTrustStepCommand(input))),
  ),
  prepareStepTest: os.flow.prepareStepTest.handler(async ({ context, input }) =>
    toStepTestPreparedRead(
      await context.queryBus.execute(toPrepareStepTestQuery(input)),
    ),
  ),
  trustStepTest: os.flow.trustStepTest.handler(async ({ context, input }) =>
    toFlowTrusted(
      await context.commandBus.execute(toTrustStepTestCommand(input)),
    ),
  ),
  stopRun: os.flow.stopRun.handler(async ({ context, input }) =>
    toStepHandled(await context.commandBus.execute(toStopRunCommand(input))),
  ),
  leaveLaneOut: os.flow.leaveLaneOut.handler(async ({ context, input }) =>
    toStepHandled(
      await context.commandBus.execute(toLeaveLaneOutCommand(input)),
    ),
  ),
  watchRuns: os.flow.watchRuns.handler(({ context, signal }) =>
    context.flows.watchRuns({ signal }),
  ),
  groups: os.flow.groups.handler(async ({ context }) =>
    toFlowGroups(await context.queryBus.execute(toListFlowGroupsQuery())),
  ),
  get: os.flow.get.handler(async ({ context, input }) =>
    toFlowDetailRead(await context.queryBus.execute(toGetFlowQuery(input))),
  ),
  open: os.flow.open.handler(async ({ context, input }) =>
    toFlowOpened(await context.commandBus.execute(toOpenFlowCommand(input))),
  ),
  watchCatalog: os.flow.watchCatalog.handler(({ context, signal }) =>
    context.flows.watchCatalog({ signal }),
  ),
  prepare: os.flow.prepare.handler(async ({ context, input }) =>
    toStartCheck(await context.queryBus.execute(toPrepareFlowQuery(input))),
  ),
  findLaunchScript: os.flow.findLaunchScript.handler(
    async ({ context, input }) =>
      toLaunchScriptFound(
        await context.queryBus.execute(toFindLaunchScriptQuery(input)),
      ),
  ),
  discardLocal: os.flow.discardLocal.handler(async ({ context, input }) =>
    toLocalDiscarded(
      await context.commandBus.execute(toDiscardLocalCommand(input)),
    ),
  ),
  createFile: os.flow.createFile.handler(async ({ context, input }) =>
    toFlowFileCreated(
      await context.commandBus.execute(toCreateFlowFileCommand(input)),
    ),
  ),
  examples: os.flow.examples.handler(async ({ context, input }) =>
    toFlowExampleList(
      await context.queryBus.execute(toListFlowExamplesQuery(input)),
    ),
  ),
  addExample: os.flow.addExample.handler(async ({ context, input }) =>
    toFlowExampleAdded(
      await context.commandBus.execute(toAddFlowExampleCommand(input)),
    ),
  ),
  changes: os.flow.changes.handler(async ({ context, input }) =>
    toFlowChangesRead(
      await context.queryBus.execute(toGetFlowChangesQuery(input)),
    ),
  ),
  deletion: os.flow.deletion.handler(async ({ context, input }) =>
    toFlowDeletionRead(
      await context.queryBus.execute(toGetFlowDeletionQuery(input)),
    ),
  ),
  delete: os.flow.delete.handler(async ({ context, input }) =>
    toLocalDiscarded(
      await context.commandBus.execute(toDeleteFlowCommand(input)),
    ),
  ),
  trust: os.flow.trust.handler(async ({ context, input }) =>
    toFlowTrusted(
      await context.commandBus.execute(toTrustFlowScriptsCommand(input)),
    ),
  ),
  suggest: os.flow.suggest.handler(async ({ context, input }) =>
    toFlowSuggested(
      await context.commandBus.execute(toSuggestFlowInputCommand(input)),
    ),
  ),
};
