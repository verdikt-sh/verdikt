import type {
  RenderedReport,
  Report,
  ReportSection,
  ReportType,
} from "@repo/sdk";

import type { ReportEdit, ReportEdits } from "~/hooks/use-problem-report";

export type DraftedReport = {
  draft: RenderedReport;
  written: RenderedReport | null;
};

type SectionKind = ReportSection["kind"];

function textOf({ sections }: RenderedReport, of: SectionKind): string[] {
  return sections.flatMap(({ kind, text }) => (kind === of ? [text] : []));
}

function isLive<T>(
  edit: ReportEdit<T> | null | undefined,
  rendered: readonly string[],
): edit is ReportEdit<T> {
  return (
    edit !== null && edit !== undefined && rendered.includes(edit.renderedText)
  );
}

export function hasDiagnostics({
  sections,
}: Pick<Report, "sections">): boolean {
  return sections.some(({ kind }) => kind === "diagnostics");
}

export function editableReport(
  { draft, written }: DraftedReport,
  edits: ReportEdits,
) {
  const shown = written ?? draft;
  const titles = [draft.title, shown.title];
  const textsOf = (kind: SectionKind) => [
    ...textOf(draft, kind),
    ...textOf(shown, kind),
  ];
  const wordsShown = textsOf("words");
  const report: RenderedReport = {
    title: isLive(edits.title, titles) ? edits.title.value : shown.title,
    type: isLive(edits.type, wordsShown) ? edits.type.value : shown.type,
    writer: shown.writer,
    sections: shown.sections
      .map((section) => {
        const edit = edits.texts[section.kind];
        return isLive(edit, textsOf(section.kind))
          ? { ...section, text: edit.value }
          : section;
      })
      .filter(({ kind, text }) => kind !== "duplicates" || text !== ""),
    marker: shown.marker,
  };

  return {
    report,
    withTitle: (value: string): Partial<ReportEdits> => ({
      title: {
        renderedText: isLive(edits.title, titles)
          ? edits.title.renderedText
          : shown.title,
        value,
      },
    }),
    withType: (value: ReportType): Partial<ReportEdits> => ({
      type: { renderedText: textOf(shown, "words").join("\n"), value },
    }),
    withText: (kind: SectionKind, value: string): Partial<ReportEdits> => {
      const edit = edits.texts[kind];
      const renderedText = isLive(edit, textsOf(kind))
        ? edit.renderedText
        : textOf(shown, kind).join("\n");
      return { texts: { ...edits.texts, [kind]: { renderedText, value } } };
    },
  };
}

export function postedReport({
  title,
  type,
  writer,
  sections,
}: RenderedReport): Report {
  return {
    title,
    type,
    writer,
    sections: sections.map(({ kind, text }) => ({ kind, text })),
  };
}
