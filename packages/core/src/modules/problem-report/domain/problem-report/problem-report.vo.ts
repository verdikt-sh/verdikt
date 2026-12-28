import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import { ArgumentNotProvidedException } from "@repo/core/libs/exceptions/exception";
import type {
  DraftSources,
  ProblemReportFields,
  RenderedReport,
  RenderedSection,
  ReportAuthor,
  ReportHeadings,
  ReportSection,
  ReportSectionKind,
  ReportType,
  WrittenFields,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";

export const FROM_APP_MARKER = "<!-- verdikt:from-app -->";

interface SectionForm {
  author: ReportAuthor;
  headings: ReportHeadings;
}

const SECTION_FORMS: Readonly<Record<ReportSectionKind, SectionForm>> = {
  words: {
    author: "user",
    headings: { Bug: "What happened", Feature: "What you are trying to do" },
  },
  writing: {
    author: "agent",
    headings: { Bug: "Steps to reproduce", Feature: "What you propose" },
  },
  duplicates: { author: "agent", headings: always("Possible duplicates") },
  diagnostics: { author: "verdikt", headings: always("Diagnostics") },
};

const NAMES: Readonly<Record<Exclude<ReportAuthor, "agent">, string | null>> = {
  user: null,
  verdikt: "Verdikt",
};

const UNNAMED_WRITER = "an agent";

export const WORDS_HEADINGS = SECTION_FORMS.words.headings;

export const WRITING_HEADINGS = SECTION_FORMS.writing.headings;

const TITLE_LENGTH = 80;
const SENTENCE_END = /(?<=[.!?])\s|\n/u;

export class ProblemReportVO extends ValueObject<ProblemReportFields> {
  public static draft({ words, diagnostics }: DraftSources): ProblemReportVO {
    return new ProblemReportVO({
      title: titleOf(words),
      type: "Bug",
      writer: null,
      sections: [
        { kind: "words", text: words.trim() },
        ...(diagnostics === null
          ? []
          : [{ kind: "diagnostics" as const, text: diagnostics.trim() }]),
      ],
    });
  }

  public get title(): string {
    return this.props.title;
  }

  public get type(): ReportType {
    return this.props.type;
  }

  public get sections(): readonly ReportSection[] {
    return this.props.sections;
  }

  public get body(): string {
    const texts = this.sections.map((section) =>
      sectionText(section, this.props),
    );
    return `${[...texts, FROM_APP_MARKER].join("\n\n")}\n`;
  }

  public get rendered(): RenderedReport {
    return {
      title: this.title,
      type: this.type,
      writer: this.props.writer,
      sections: this.sections.map((section) =>
        renderedSection(section, this.props.writer),
      ),
      marker: FROM_APP_MARKER,
    };
  }

  public as(type: ReportType): ProblemReportVO {
    return new ProblemReportVO({ ...this.props, type });
  }

  public withDuplicates(numbers: readonly number[]): ProblemReportVO {
    return this.with({
      kind: "duplicates",
      text: numbers.map((number) => `- #${number}`).join("\n"),
    });
  }

  public written({
    title,
    type,
    steps,
    expected,
    lead,
    writer,
  }: WrittenFields): ProblemReportVO {
    const text = [
      steps.trim(),
      ...labelled("Expected", expected),
      ...labelled("Lead", lead),
    ]
      .filter((part) => part !== "")
      .join("\n\n");
    return new ProblemReportVO({
      ...this.props,
      title: title.trim(),
      type,
      writer,
    }).with({ kind: "writing", text });
  }

  private with(added: ReportSection): ProblemReportVO {
    if (added.text === "") {
      return this;
    }
    return new ProblemReportVO({
      ...this.props,
      sections: [
        ...this.sections.filter(({ kind }) => kind !== "diagnostics"),
        added,
        ...this.sections.filter(({ kind }) => kind === "diagnostics"),
      ],
    });
  }

  protected validate({ title }: ProblemReportFields): void {
    if (title.trim() === "") {
      throw new ArgumentNotProvidedException("A problem report needs a title");
    }
  }
}

export function sectionText(
  section: ReportSection,
  { type, writer }: Pick<ProblemReportFields, "type" | "writer">,
): string {
  const { headings, note, text } = renderedSection(section, writer);
  return [`### ${headings[type]}`, ...(note === null ? [] : [note]), text].join(
    "\n\n",
  );
}

export function authorOf({ kind }: ReportSection): ReportAuthor {
  return SECTION_FORMS[kind].author;
}

function renderedSection(
  { kind, text }: ReportSection,
  writer: string | null,
): RenderedSection {
  const { author, headings } = SECTION_FORMS[kind];
  const by = author === "agent" ? (writer ?? UNNAMED_WRITER) : NAMES[author];
  return {
    kind,
    author,
    headings,
    note: by === null ? null : `_Added by ${by}._`,
    text,
  };
}

function always(heading: string): ReportHeadings {
  return { Bug: heading, Feature: heading };
}

function labelled(label: string, text: string): string[] {
  return text.trim() === "" ? [] : [`${label}: ${text.trim()}`];
}

function titleOf(words: string): string {
  const [sentence = ""] = words.trim().split(SENTENCE_END);
  const title = sentence.replace(/(?<=.)\.$/u, "").trim();
  if (title.length <= TITLE_LENGTH) {
    return title;
  }
  const cut = title.slice(0, TITLE_LENGTH - 1);
  const word = cut.lastIndexOf(" ");
  return `${word === -1 ? cut : cut.slice(0, word)}…`;
}
