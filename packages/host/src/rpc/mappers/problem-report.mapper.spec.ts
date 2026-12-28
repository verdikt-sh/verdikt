import type { GatherDiagnosticsResponseDto } from "@repo/core/modules/problem-report/queries/gather-diagnostics/gather-diagnostics.response.dto";
import {
  toBuildBrowserUrlQuery,
  toCreatedIssue,
  toCreateIssueCommand,
  toDiagnostics,
  toDraftReportQuery,
  toGatherDiagnosticsQuery,
  toIssueFormLink,
  toReportDraft,
  toReportTracker,
  toReportWriterAgent,
} from "@repo/host/rpc/mappers/problem-report.mapper";
import type { Diagnostics, HiddenValue, Report, ReportDraft } from "@repo/sdk";
import { expect, expectTypeOf, it } from "vitest";

const REPORT: Report = {
  title: "It broke",
  type: "Feature",
  writer: "Codex",
  sections: [
    { kind: "words", text: "It broke." },
    { kind: "diagnostics", text: "Versions" },
  ],
};

it("describes the kinds of hidden values the same way in core and in the contract", () => {
  expectTypeOf<HiddenValue["kind"]>().toEqualTypeOf<
    GatherDiagnosticsResponseDto["hidden"][number]["kind"]
  >();
});

it("asks for the diagnostics with everything the page gave", () => {
  const input = {
    sessionId: "0190a3c2-7b1e-7c00-9000-000000000001",
    failure: {
      code: "TASK.NOT_FOUND",
      requestId: "r-1",
      procedure: "task.get",
      at: "2026-12-11T10:00:00.000Z",
    },
    screen: "/tasks/$taskId",
  };

  expect(toGatherDiagnosticsQuery(input)).toMatchObject({ request: input });
});

it("passes the text and the hidden values through, a secret without its value", () => {
  const diagnostics: Diagnostics = {
    text: "Versions",
    hidden: [
      { kind: "repo", value: "billing" },
      { kind: "secret", value: null },
    ],
  };

  expect(toDiagnostics(diagnostics)).toEqual(diagnostics);
});

it("passes a report through, unchanged, to send it and to fill the form", () => {
  const input = { words: "It broke.", diagnostics: null };

  expect(toDraftReportQuery(input)).toMatchObject({ sources: input });
  expect(toCreateIssueCommand(REPORT)).toMatchObject({ report: REPORT });
  expect(toBuildBrowserUrlQuery(REPORT)).toMatchObject({ report: REPORT });
});

it("gives the page each section as it will be posted, its heading and its note", () => {
  const draft: ReportDraft = {
    title: "It broke",
    type: "Bug",
    writer: "Codex",
    sections: [
      {
        kind: "diagnostics",
        author: "verdikt",
        headings: { Bug: "Diagnostics", Feature: "Diagnostics" },
        note: "_Added by Verdikt._",
        text: "Versions",
      },
    ],
    marker: "<!-- verdikt:from-app -->",
    writingHeadings: { Bug: "Steps to reproduce", Feature: "What you propose" },
    hidden: [{ kind: "user", value: "al" }],
  };

  expect(toReportDraft(draft)).toEqual(draft);
});

it("passes through what the tracker answers", () => {
  const issue = { number: 4, url: "https://github.com/o/r/issues/4" };
  const link = {
    url: "https://github.com/o/r/issues/new",
    overflow: "more",
    pasteUnder: "Logs or screenshots",
  };

  expect(toReportTracker({ signedIn: true })).toEqual({ signedIn: true });
  expect(toReportWriterAgent({ agent: null })).toEqual({ agent: null });
  expect(toCreatedIssue(issue)).toEqual(issue);
  expect(toIssueFormLink(link)).toEqual(link);
});
