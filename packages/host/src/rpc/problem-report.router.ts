import { implement } from "@orpc/server";
import type { HostContext } from "@repo/host/rpc/host.router";
import {
  toBuildBrowserUrlQuery,
  toCreatedIssue,
  toCreateIssueCommand,
  toDiagnostics,
  toDraftReportQuery,
  toGatherDiagnosticsQuery,
  toIssueFormLink,
  toReadTrackerQuery,
  toReadWriterQuery,
  toReportDraft,
  toReportTracker,
  toReportWriterAgent,
} from "@repo/host/rpc/mappers/problem-report.mapper";
import { hostContract } from "@repo/sdk";

const os = implement(hostContract).$context<HostContext>();

export const problemReportRouter = {
  diagnostics: os.problemReport.diagnostics.handler(
    async ({ context, input }) =>
      toDiagnostics(
        await context.queryBus.execute(toGatherDiagnosticsQuery(input)),
      ),
  ),
  draft: os.problemReport.draft.handler(async ({ context, input }) =>
    toReportDraft(await context.queryBus.execute(toDraftReportQuery(input))),
  ),
  watchWriting: os.problemReport.watchWriting.handler(
    ({ context, input, signal }) =>
      context.problemReports.watchWriting(input, { signal }),
  ),
  tracker: os.problemReport.tracker.handler(async ({ context }) =>
    toReportTracker(await context.queryBus.execute(toReadTrackerQuery())),
  ),
  writer: os.problemReport.writer.handler(async ({ context }) =>
    toReportWriterAgent(await context.queryBus.execute(toReadWriterQuery())),
  ),
  create: os.problemReport.create.handler(async ({ context, input }) =>
    toCreatedIssue(
      await context.commandBus.execute(toCreateIssueCommand(input)),
    ),
  ),
  browserUrl: os.problemReport.browserUrl.handler(async ({ context, input }) =>
    toIssueFormLink(
      await context.queryBus.execute(toBuildBrowserUrlQuery(input)),
    ),
  ),
};
