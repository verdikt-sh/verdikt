import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toDeclineScriptCommand,
  toGetScriptRunQuery,
  toGetStepScriptRunQuery,
  toGetStepTestQuery,
  toListStepScriptRunsQuery,
  toListTrustedReposQuery,
  toOutputRefreshed,
  toRefreshStepOutputCommand,
  toRevokeTrustCommand,
  toRunScriptCommand,
  toScriptDone,
  toScriptRun,
  toStepScriptRun,
  toStepScriptRuns,
  toStepTest,
  toStepTestRead,
  toStopScriptCommand,
  toTestStepCommand,
  toTrustedRepos,
  toTrustScriptCommand,
} from "@repo/host/rpc/mappers/script.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const scriptRouter = {
  get: os.script.get.handler(async ({ context, input }) =>
    toScriptRun(await context.queryBus.execute(toGetScriptRunQuery(input))),
  ),
  watchRun: os.script.watchRun.handler(({ context, input }) =>
    context.scripts.watchRun(input),
  ),
  run: os.script.run.handler(async ({ context, input }) =>
    toScriptRun(await context.commandBus.execute(toRunScriptCommand(input))),
  ),
  trust: os.script.trust.handler(async ({ context, input }) =>
    toScriptRun(await context.commandBus.execute(toTrustScriptCommand(input))),
  ),
  decline: os.script.decline.handler(async ({ context, input }) =>
    toScriptRun(
      await context.commandBus.execute(toDeclineScriptCommand(input)),
    ),
  ),
  stop: os.script.stop.handler(async ({ context, input }) =>
    toScriptRun(await context.commandBus.execute(toStopScriptCommand(input))),
  ),
  watchLive: os.script.watchLive.handler(({ context, signal }) =>
    context.scripts.watchLive({ signal }),
  ),
  trusted: os.script.trusted.handler(async ({ context }) =>
    toTrustedRepos(await context.queryBus.execute(toListTrustedReposQuery())),
  ),
  revoke: os.script.revoke.handler(async ({ context, input }) =>
    toScriptDone(await context.commandBus.execute(toRevokeTrustCommand(input))),
  ),
  step: os.script.step.handler(async ({ context, input }) =>
    toStepScriptRun(
      await context.queryBus.execute(toGetStepScriptRunQuery(input)),
    ),
  ),
  watchStep: os.script.watchStep.handler(({ context, input, signal }) =>
    context.scripts.watchStep(input, { signal }),
  ),

  testStep: os.script.testStep.handler(async ({ context, input }) =>
    toStepTest(await context.commandBus.execute(toTestStepCommand(input))),
  ),
  stepTest: os.script.stepTest.handler(async ({ context, input }) =>
    toStepTestRead(await context.queryBus.execute(toGetStepTestQuery(input))),
  ),
  watchStepTest: os.script.watchStepTest.handler(({ context, input, signal }) =>
    context.scripts.watchStepTest(input, { signal }),
  ),

  runs: os.script.runs.handler(async ({ context, input }) =>
    toStepScriptRuns(
      await context.queryBus.execute(toListStepScriptRunsQuery(input)),
    ),
  ),
  refreshOutput: os.script.refreshOutput.handler(async ({ context, input }) =>
    toOutputRefreshed(
      await context.commandBus.execute(toRefreshStepOutputCommand(input)),
    ),
  ),
};
