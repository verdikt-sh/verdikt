export type ReportType = "Bug" | "Feature";

export type ReportAuthor = "user" | "claude" | "verdikt";

export type ReportSectionKind =
  | "words"
  | "writing"
  | "duplicates"
  | "diagnostics";

export type ReportHeadings = Readonly<Record<ReportType, string>>;

export interface ReportSection {
  kind: ReportSectionKind;
  text: string;
}

export interface RenderedSection extends ReportSection {
  author: ReportAuthor;
  headings: ReportHeadings;
  note: string | null;
}

export interface RenderedReport {
  title: string;
  type: ReportType;
  sections: RenderedSection[];
  marker: string;
}

export interface ProblemReportFields {
  title: string;
  type: ReportType;
  sections: readonly ReportSection[];
}

export interface DraftSources {
  words: string;
  diagnostics: string | null;
}

export interface WrittenFields {
  title: string;
  type: ReportType;
  steps: string;
  expected: string;
  lead: string;
}

export const SEARCHED_PLACES = [
  "open-issues",
  "closed-issues",
  "open-pull-requests",
] as const;

export type SearchedPlace = (typeof SEARCHED_PLACES)[number];

export interface IssueSearch {
  query: string;
  among: SearchedPlace;
}

export interface DuplicateIssue {
  number: number;
  title: string;
  url: string;
  among: SearchedPlace;
}

export interface IssueCandidate extends DuplicateIssue {
  body: string;
}

export interface NewIssue {
  title: string;
  body: string;
}

export interface CreatedIssue {
  number: number;
  url: string;
}

export interface IssueFormLink {
  url: string;
  overflow: string | null;
  pasteUnder: string | null;
}
