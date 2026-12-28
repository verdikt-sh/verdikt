import { CreateIssueCommand } from "@repo/core/modules/problem-report/commands/create-issue/create-issue.command";
import type { CreateIssueResponseDto } from "@repo/core/modules/problem-report/commands/create-issue/create-issue.response.dto";
import type { ReportDraft as CoreReportDraft } from "@repo/core/modules/problem-report/problem-report.service";
import { BuildBrowserUrlQuery } from "@repo/core/modules/problem-report/queries/build-browser-url/build-browser-url.query";
import type { BuildBrowserUrlResponseDto } from "@repo/core/modules/problem-report/queries/build-browser-url/build-browser-url.response.dto";
import { DraftReportQuery } from "@repo/core/modules/problem-report/queries/draft-report/draft-report.query";
import type { DraftReportResponseDto } from "@repo/core/modules/problem-report/queries/draft-report/draft-report.response.dto";
import { GatherDiagnosticsQuery } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.query";
import type { GatherDiagnosticsResponseDto } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.response.dto";
import { ReadTrackerQuery } from "@repo/core/modules/problem-report/queries/read-tracker/read-tracker.query";
import type { ReadTrackerResponseDto } from "@repo/core/modules/problem-report/queries/read-tracker/read-tracker.response.dto";
import { ReadWriterQuery } from "@repo/core/modules/problem-report/queries/read-writer/read-writer.query";
import type { ReadWriterResponseDto } from "@repo/core/modules/problem-report/queries/read-writer/read-writer.response.dto";
import type {
  CreatedIssue,
  Diagnostics,
  DiagnosticsInput,
  IssueFormLink,
  RenderedSection,
  Report,
  ReportDraft,
  ReportDraftInput,
  ReportTracker,
  ReportWriterAgent,
} from "@repo/sdk";

export function toGatherDiagnosticsQuery(
  input: DiagnosticsInput,
): GatherDiagnosticsQuery {
  return new GatherDiagnosticsQuery({
    sessionId: input.sessionId,
    failure: input.failure,
    screen: input.screen,
  });
}

export function toDiagnostics(
  gathered: GatherDiagnosticsResponseDto,
): Diagnostics {
  return {
    text: gathered.text,
    hidden: gathered.hidden.map(({ kind, value }) => ({ kind, value })),
  };
}

export function toDraftReportQuery(input: ReportDraftInput): DraftReportQuery {
  return new DraftReportQuery({
    words: input.words,
    diagnostics: input.diagnostics,
  });
}

export function toReportDraft(draft: DraftReportResponseDto): ReportDraft {
  return {
    title: draft.title,
    type: draft.type,
    writer: draft.writer,
    sections: draft.sections.map(toRenderedSection),
    marker: draft.marker,
    writingHeadings: draft.writingHeadings,
    hidden: draft.hidden.map(({ kind, value }) => ({ kind, value })),
  };
}

function toRenderedSection(
  section: CoreReportDraft["sections"][number],
): RenderedSection {
  return {
    kind: section.kind,
    author: section.author,
    headings: section.headings,
    note: section.note,
    text: section.text,
  };
}

export function toReadTrackerQuery(): ReadTrackerQuery {
  return new ReadTrackerQuery();
}

export function toReportTracker(
  tracker: ReadTrackerResponseDto,
): ReportTracker {
  return { signedIn: tracker.signedIn };
}

export function toReadWriterQuery(): ReadWriterQuery {
  return new ReadWriterQuery();
}

export function toReportWriterAgent({
  agent,
}: ReadWriterResponseDto): ReportWriterAgent {
  return { agent };
}

export function toCreateIssueCommand(report: Report): CreateIssueCommand {
  return new CreateIssueCommand({
    title: report.title,
    type: report.type,
    writer: report.writer,
    sections: report.sections,
  });
}

export function toCreatedIssue(created: CreateIssueResponseDto): CreatedIssue {
  return { number: created.number, url: created.url };
}

export function toBuildBrowserUrlQuery(report: Report): BuildBrowserUrlQuery {
  return new BuildBrowserUrlQuery({
    title: report.title,
    type: report.type,
    writer: report.writer,
    sections: report.sections,
  });
}

export function toIssueFormLink(
  link: BuildBrowserUrlResponseDto,
): IssueFormLink {
  return {
    url: link.url,
    overflow: link.overflow,
    pasteUnder: link.pasteUnder,
  };
}
