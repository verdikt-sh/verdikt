import { eventIterator, oc } from "@orpc/contract";
import { z } from "zod";

import { agentIdSchema } from "./preference.contract.js";

export const hiddenKindSchema = z.enum([
  "secret",
  "home",
  "user",
  "device",
  "repo",
  "remote",
  "branch",
  "title",
  "member",
  "organisation",
  "email",
  "path",
]);

export const hiddenValueSchema = z.strictObject({
  kind: hiddenKindSchema,
  value: z.string().nullable(),
});

export const reportedFailureSchema = z.strictObject({
  code: z.string(),
  requestId: z.string().nullable(),
  procedure: z.string().nullable(),
  at: z.iso.datetime(),
});

export const diagnosticsInputSchema = z.strictObject({
  sessionId: z.uuid().nullable(),
  failure: reportedFailureSchema.nullable(),
  screen: z.string(),
});

export const diagnosticsSchema = z.strictObject({
  text: z.string(),
  hidden: z.array(hiddenValueSchema),
});

export const reportTypeSchema = z.enum(["Bug", "Feature"]);

export const reportAuthorSchema = z.enum(["user", "agent", "verdikt"]);

export const reportSectionKindSchema = z.enum([
  "words",
  "writing",
  "duplicates",
  "diagnostics",
]);

export const reportHeadingsSchema = z.strictObject({
  Bug: z.string(),
  Feature: z.string(),
});

export const reportSectionSchema = z.strictObject({
  kind: reportSectionKindSchema,
  text: z.string(),
});

export const renderedSectionSchema = z.strictObject({
  kind: reportSectionKindSchema,
  author: reportAuthorSchema,
  headings: reportHeadingsSchema,
  note: z.string().nullable(),
  text: z.string(),
});

export const renderedReportSchema = z.strictObject({
  title: z.string(),
  type: reportTypeSchema,
  writer: z.string().nullable(),
  sections: z.array(renderedSectionSchema),
  marker: z.string(),
});

export const reportSchema = z.strictObject({
  title: z.string().max(256).regex(/\S/u),
  type: reportTypeSchema,
  writer: z.string().nullable(),
  sections: z.array(reportSectionSchema),
});

export const reportDraftInputSchema = z.strictObject({
  words: z.string().regex(/\S/u),
  diagnostics: z.string().nullable(),
});

export const reportDraftSchema = renderedReportSchema.extend({
  writingHeadings: reportHeadingsSchema,
  hidden: z.array(hiddenValueSchema),
});

export const reportTrackerSchema = z.strictObject({ signedIn: z.boolean() });

export const reportWriterAgentSchema = z.strictObject({
  agent: agentIdSchema.nullable(),
});

export const createdIssueSchema = z.strictObject({
  number: z.number().int(),
  url: z.url(),
});

export const issueFormLinkSchema = z.strictObject({
  url: z.url(),
  overflow: z.string().nullable(),
  pasteUnder: z.string().nullable(),
});

export const searchedPlaceSchema = z.enum([
  "open-issues",
  "closed-issues",
  "open-pull-requests",
]);

export const duplicateIssueSchema = z.strictObject({
  number: z.number().int(),
  title: z.string(),
  url: z.url(),
  among: searchedPlaceSchema,
});

export const reportWritingInputSchema = z.strictObject({ draft: reportSchema });

export const reportWritingSchema = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("written"),
    draft: renderedReportSchema,
    duplicates: z.array(duplicateIssueSchema),
    searched: z.boolean(),
    hidden: z.array(hiddenValueSchema),
  }),
  z.strictObject({ kind: z.literal("unavailable") }),
]);

export const problemReportContract = {
  diagnostics: oc.input(diagnosticsInputSchema).output(diagnosticsSchema),
  draft: oc.input(reportDraftInputSchema).output(reportDraftSchema),
  tracker: oc.output(reportTrackerSchema),
  writer: oc.output(reportWriterAgentSchema),
  watchWriting: oc
    .input(reportWritingInputSchema)
    .output(eventIterator(reportWritingSchema)),
  create: oc.input(reportSchema).output(createdIssueSchema),
  browserUrl: oc.input(reportSchema).output(issueFormLinkSchema),
};

export type HiddenValue = z.infer<typeof hiddenValueSchema>;
export type ReportedFailure = z.infer<typeof reportedFailureSchema>;
export type DiagnosticsInput = z.infer<typeof diagnosticsInputSchema>;
export type Diagnostics = z.infer<typeof diagnosticsSchema>;
export type ReportType = z.infer<typeof reportTypeSchema>;
export type ReportAuthor = z.infer<typeof reportAuthorSchema>;
export type ReportHeadings = z.infer<typeof reportHeadingsSchema>;
export type RenderedSection = z.infer<typeof renderedSectionSchema>;
export type RenderedReport = z.infer<typeof renderedReportSchema>;
export type ReportSection = z.infer<typeof reportSectionSchema>;
export type Report = z.infer<typeof reportSchema>;
export type ReportDraftInput = z.infer<typeof reportDraftInputSchema>;
export type ReportDraft = z.infer<typeof reportDraftSchema>;
export type ReportTracker = z.infer<typeof reportTrackerSchema>;
export type ReportWriterAgent = z.infer<typeof reportWriterAgentSchema>;
export type DuplicateIssue = z.infer<typeof duplicateIssueSchema>;
export type ReportWriting = z.infer<typeof reportWritingSchema>;
export type CreatedIssue = z.infer<typeof createdIssueSchema>;
export type IssueFormLink = z.infer<typeof issueFormLinkSchema>;
