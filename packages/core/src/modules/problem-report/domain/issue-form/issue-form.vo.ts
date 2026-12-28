import { ValueObject } from "@repo/core/libs/ddd/value-object.base";
import type {
  IssueFormLink,
  ProblemReportFields,
  ReportSection,
  ReportType,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";
import {
  authorOf,
  FROM_APP_MARKER,
  sectionText,
  WORDS_HEADINGS,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.vo";

const NEW_ISSUE = "https://github.com/verdikt-sh/verdikt/issues/new";
const URL_LENGTH = 6000;

const FORMS: Readonly<
  Record<
    ReportType,
    { template: string; words: string; added: string; pasteAddedUnder: string }
  >
> = {
  Bug: {
    template: "bug.yml",
    words: "what-happened",
    added: "logs",
    pasteAddedUnder: "Logs or screenshots",
  },
  Feature: {
    template: "feature.yml",
    words: "problem",
    added: "problem",
    pasteAddedUnder: WORDS_HEADINGS.Feature,
  },
};

export class IssueFormVO extends ValueObject<ProblemReportFields> {
  public get link(): IssueFormLink {
    const { sections, type } = this.props;
    const words = sections.filter((section) => authorOf(section) === "user");
    const added = sections.filter((section) => authorOf(section) !== "user");
    const whole = this.urlWith({ words, added });
    if (whole.length <= URL_LENGTH) {
      return { url: whole, overflow: null, pasteUnder: null };
    }
    const withoutAdded = this.urlWith({ words, added: [] });
    if (withoutAdded.length <= URL_LENGTH) {
      return {
        url: withoutAdded,
        overflow: textOf(added, this.props),
        pasteUnder: FORMS[type].pasteAddedUnder,
      };
    }
    return {
      url: this.urlWith({ words: [], added: [] }),
      overflow: textOf(sections, this.props),
      pasteUnder: WORDS_HEADINGS[type],
    };
  }

  protected validate(_props: ProblemReportFields): void {}

  private urlWith({
    words,
    added,
  }: {
    words: readonly ReportSection[];
    added: readonly ReportSection[];
  }): string {
    const form = FORMS[this.props.type];
    const url = new URL(NEW_ISSUE);
    url.searchParams.set("template", form.template);
    url.searchParams.set("title", this.props.title);
    const fields = new Map<string, string[]>();
    for (const [field, texts] of [
      [form.words, words.map(({ text }) => text)] as const,
      [
        form.added,
        [
          ...added.map((section) => sectionText(section, this.props)),
          FROM_APP_MARKER,
        ],
      ] as const,
    ]) {
      fields.set(field, [...(fields.get(field) ?? []), ...texts]);
    }
    for (const [field, texts] of fields) {
      if (texts.length > 0) {
        url.searchParams.set(field, texts.join("\n\n"));
      }
    }
    return url.href;
  }
}

function textOf(
  sections: readonly ReportSection[],
  report: Pick<ProblemReportFields, "type" | "writer">,
): string {
  return sections.map((section) => sectionText(section, report)).join("\n\n");
}
