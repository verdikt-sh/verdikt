import { Module } from "@nestjs/common";
import { CoreAgentAccountModule } from "@repo/core/modules/agent-account/agent-account.module";
import { CoreAgentProviderModule } from "@repo/core/modules/agent-provider/agent-provider.module";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import {
  DIAGNOSTIC_FILE_PORT,
  type DiagnosticFilePort,
} from "@repo/core/modules/problem-report/adapters/diagnostic-file/diagnostic-file.port";
import { FakeDiagnosticFileAdapter } from "@repo/core/modules/problem-report/adapters/diagnostic-file/fake-diagnostic-file.adapter";
import { NodeDiagnosticFileAdapter } from "@repo/core/modules/problem-report/adapters/diagnostic-file/node-diagnostic-file.adapter";
import { FakeIssueTrackerAdapter } from "@repo/core/modules/problem-report/adapters/issue-tracker/fake-issue-tracker.adapter";
import { GhIssueTrackerAdapter } from "@repo/core/modules/problem-report/adapters/issue-tracker/gh-issue-tracker.adapter";
import {
  ISSUE_TRACKER_PORT,
  type IssueTrackerPort,
} from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import { CreateIssueCommandHandler } from "@repo/core/modules/problem-report/commands/create-issue/create-issue.command-handler";
import { ProblemReportService } from "@repo/core/modules/problem-report/problem-report.service";
import { BuildBrowserUrlQueryHandler } from "@repo/core/modules/problem-report/queries/build-browser-url/build-browser-url.query-handler";
import { DraftReportQueryHandler } from "@repo/core/modules/problem-report/queries/draft-report/draft-report.query-handler";
import { GatherDiagnosticsQueryHandler } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.query-handler";
import { ReadTrackerQueryHandler } from "@repo/core/modules/problem-report/queries/read-tracker/read-tracker.query-handler";
import { ReadWriterQueryHandler } from "@repo/core/modules/problem-report/queries/read-writer/read-writer.query-handler";
import { CleanerService } from "@repo/core/modules/problem-report/services/cleaner/cleaner.service";
import { DiagnosticsService } from "@repo/core/modules/problem-report/services/diagnostics/diagnostics.service";
import { LogDigestService } from "@repo/core/modules/problem-report/services/log-digest/log-digest.service";
import { WriteReportService } from "@repo/core/modules/problem-report/services/write-report/write-report.service";
import { ProcessService } from "@repo/core/modules/process/process.service";
import { CoreSessionModule } from "@repo/core/modules/session/session.module";
import { CoreTaskModule } from "@repo/core/modules/task/task.module";
import { CoreWorktreeModule } from "@repo/core/modules/worktree/worktree.module";

@Module({
  imports: [
    CoreAgentAccountModule,
    CoreAgentProviderModule,
    CorePreferenceModule,
    CoreSessionModule,
    CoreTaskModule,
    CoreWorktreeModule,
  ],
  providers: [
    {
      provide: DIAGNOSTIC_FILE_PORT,
      useFactory: (config: CoreConfigService): DiagnosticFilePort =>
        config.getAdapterMode() === "fake"
          ? new FakeDiagnosticFileAdapter()
          : new NodeDiagnosticFileAdapter({ logsDir: config.getLogsDir() }),
      inject: [CoreConfigService],
    },
    {
      provide: ISSUE_TRACKER_PORT,
      useFactory: (
        config: CoreConfigService,
        processes: ProcessService,
        logging: LoggingService,
      ): IssueTrackerPort =>
        config.getAdapterMode() === "fake"
          ? new FakeIssueTrackerAdapter()
          : new GhIssueTrackerAdapter({
              processes,
              logger: logging.child({ context: "issue-tracker" }),
            }),
      inject: [CoreConfigService, ProcessService, LoggingService],
    },
    CleanerService,
    LogDigestService,
    DiagnosticsService,
    WriteReportService,
    ProblemReportService,
    GatherDiagnosticsQueryHandler,
    DraftReportQueryHandler,
    ReadTrackerQueryHandler,
    ReadWriterQueryHandler,
    BuildBrowserUrlQueryHandler,
    CreateIssueCommandHandler,
  ],
  exports: [ProblemReportService],
})
export class CoreProblemReportModule {}
