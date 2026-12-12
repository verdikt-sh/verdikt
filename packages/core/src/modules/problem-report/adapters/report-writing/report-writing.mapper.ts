import {
  COMPARING_REQUEST,
  WRITING_REQUEST,
} from "@repo/core/modules/problem-report/adapters/report-writing/report-writing.constants";
import {
  duplicatesSchema,
  type WrittenAnswer,
  writtenSchema,
} from "@repo/core/modules/problem-report/adapters/report-writing/report-writing.schema";
import type { IssueCandidate } from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";

const WORDS_LENGTH = 20_000;
const CANDIDATE_LENGTH = 2000;
const JSON_OBJECT = /\{.*\}/su;

export interface ReportSources {
  words: string;
  diagnostics: string;
}

export function writingRequestOf({
  words,
  diagnostics,
}: ReportSources): string {
  return [
    tagged("words", words.slice(0, WORDS_LENGTH)),
    tagged("diagnostics", diagnostics),
    WRITING_REQUEST,
  ].join("\n\n");
}

export function comparingRequestOf(
  words: string,
  candidates: readonly IssueCandidate[],
): string {
  return [
    tagged("report", words.slice(0, WORDS_LENGTH)),
    ...candidates.map(({ number, title, body }) =>
      tagged(
        "issue",
        `#${number} ${title}\n\n${body.slice(0, CANDIDATE_LENGTH)}`,
      ),
    ),
    COMPARING_REQUEST,
  ].join("\n\n");
}

export function writtenIn(printed: string): WrittenAnswer | null {
  return writtenSchema.safeParse(objectIn(printed)).data ?? null;
}

export function duplicatesIn(printed: string): readonly number[] | null {
  return duplicatesSchema.safeParse(objectIn(printed)).data?.duplicates ?? null;
}

function tagged(tag: string, text: string): string {
  return `<${tag}>\n${text.replaceAll("<", "&lt;")}\n</${tag}>`;
}

function objectIn(printed: string): unknown {
  try {
    const parsed: unknown = JSON.parse(JSON_OBJECT.exec(printed)?.[0] ?? "");
    return parsed;
  } catch {
    return null;
  }
}
