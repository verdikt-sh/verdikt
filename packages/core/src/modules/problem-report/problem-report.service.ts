import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  ISSUE_TRACKER_PORT,
  type IssueTrackerPort,
} from "@repo/core/modules/problem-report/adapters/issue-tracker/issue-tracker.port";
import { IssueFormVO } from "@repo/core/modules/problem-report/domain/issue-form/issue-form.vo";
import type {
  CreatedIssue,
  DraftSources,
  IssueFormLink,
  ProblemReportFields,
  RenderedReport,
  ReportHeadings,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";
import {
  ProblemReportVO,
  sectionText,
  WRITING_HEADINGS,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.vo";
import { CleanerService } from "@repo/core/modules/problem-report/services/cleaner/cleaner.service";
import {
  type Diagnostics,
  type DiagnosticsRequest,
  DiagnosticsService,
} from "@repo/core/modules/problem-report/services/diagnostics/diagnostics.service";
import {
  type ReportWriting,
  WriteReportService,
} from "@repo/core/modules/problem-report/services/write-report/write-report.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import type { HiddenValue } from "@repo/logging/scrub";

export type {
  CreatedIssue,
  Diagnostics,
  DiagnosticsRequest,
  DraftSources,
  IssueFormLink,
  ProblemReportFields,
  ReportWriting,
};

export { sectionText as reportSectionText };

export interface ReportDraft extends RenderedReport {
  writingHeadings: ReportHeadings;
  hidden: readonly HiddenValue[];
}

export interface WatchWritingInput {
  draft: ProblemReportFields;
}

export interface WatchWritingOptions {
  signal?: AbortSignal | undefined;
}

const SESSION_SCREEN = "session";

@Injectable()
export class ProblemReportService implements OnModuleInit {
  public constructor(
    private readonly diagnostics: DiagnosticsService,
    private readonly cleaners: CleanerService,
    private readonly writer: WriteReportService,
    private readonly sessions: SessionService,
    @Inject(ISSUE_TRACKER_PORT) private readonly tracker: IssueTrackerPort,
  ) {}

  public onModuleInit(): void {
    this.sessions.answerHooksWith({
      diagnostics: async (sessionId) => {
        const { text } = await this.diagnostics.gather({
          sessionId,
          failure: null,
          screen: SESSION_SCREEN,
        });
        return text;
      },
    });
  }

  public gatherDiagnostics(request: DiagnosticsRequest): Promise<Diagnostics> {
    return this.diagnostics.gather(request);
  }

  public async draft({
    words,
    diagnostics,
  }: DraftSources): Promise<ReportDraft> {
    const { cleaner, complete } = await this.cleaners.openForWords();
    const { rendered } = ProblemReportVO.draft({
      words: cleaner.clean(words),
      diagnostics: complete ? diagnostics : null,
    });
    return {
      ...rendered,
      writingHeadings: WRITING_HEADINGS,
      hidden: cleaner.hidden,
    };
  }

  public async *watchWriting(
    { draft }: WatchWritingInput,
    { signal }: WatchWritingOptions,
  ): AsyncGenerator<ReportWriting> {
    const writing = await this.writer.write(draft, signal ?? null);
    if (signal?.aborted !== true) {
      yield writing;
    }
  }

  public writerAgent(): Promise<string | null> {
    return this.writer.agent();
  }

  public signedIn(): Promise<boolean> {
    return this.tracker.signedIn();
  }

  public createIssue(report: ProblemReportFields): Promise<CreatedIssue> {
    const { title, body } = new ProblemReportVO(report);
    return this.tracker.create({ title, body });
  }

  public formLink(report: ProblemReportFields): IssueFormLink {
    return new IssueFormVO(report).link;
  }
}
