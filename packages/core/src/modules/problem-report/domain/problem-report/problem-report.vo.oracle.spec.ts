import { ArgumentNotProvidedException } from "@repo/core/libs/exceptions/exception";
import type {
  ReportSectionKind,
  ReportType,
  WrittenFields,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";
import { ProblemReportVO } from "@repo/core/modules/problem-report/domain/problem-report/problem-report.vo";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

interface Words {
  text: string;
  title: string | null;
}

interface Input {
  words: Words;
  diagnostics: string | null;
  written: WrittenFields | null;
  duplicates: number[] | null;
  as: ReportType | null;
}

type History = readonly Input[];

const MARKER = "<!-- verdikt:from-app -->";

const LAWS: Law[] = [
  {
    id: "titled-by-its-first-sentence",
    statement:
      "a draft is titled by the first sentence of the words, without its dot, cut at a word within 80 characters, until Claude titles it, and never blank",
    authority:
      'problem-report.vo.spec "takes %s as the title", "cuts a long title at a word" and "refuses a blank title"',
  },
  {
    id: "never-rewrites-the-words",
    statement:
      "the user's words stay the first section, as they wrote them, whatever Claude adds",
    authority:
      'ADR-0198: "their own words are never rewritten"; problem-report.vo.spec "under the user\'s words"',
  },
  {
    id: "says-who-wrote-each-part",
    statement:
      "each section names its author, Claude's come before Verdikt's diagnostics, a blank one is left out, and a duplicate is named by its number alone",
    authority:
      'problem-report GLOSSARY "Draft": "each marked with who wrote it"; ADR-0198: "names a possible duplicate by its number alone"',
  },
  {
    id: "the-body-is-what-is-shown",
    statement:
      "the body holds each section shown, under its heading for the type and with its author's note, then the mark of the app",
    authority:
      'ADR-0197: "What the last click sends is the text the user read and edited, marks included"',
  },
];

const HEADINGS: Record<ReportSectionKind, Record<ReportType, string>> = {
  words: { Bug: "What happened", Feature: "What you are trying to do" },
  writing: { Bug: "Steps to reproduce", Feature: "What you propose" },
  duplicates: { Bug: "Possible duplicates", Feature: "Possible duplicates" },
  diagnostics: { Bug: "Diagnostics", Feature: "Diagnostics" },
};
const AUTHORS = {
  words: { author: "user", note: null },
  writing: { author: "agent", note: "_Added by an agent._" },
  duplicates: { author: "agent", note: "_Added by an agent._" },
  diagnostics: { author: "verdikt", note: "_Added by Verdikt._" },
} as const;

interface Section {
  kind: ReportSectionKind;
  text: string;
}

function writingOf({ steps, expected, lead }: WrittenFields): string {
  return [
    { label: "", text: steps.trim() },
    { label: "Expected: ", text: expected.trim() },
    { label: "Lead: ", text: lead.trim() },
  ]
    .filter(({ text }) => text !== "")
    .map(({ label, text }) => label + text)
    .join("\n\n");
}

function sectionsOf(input: Input): Section[] {
  const { words, diagnostics, written, duplicates } = input;
  return [
    { kind: "words" as const, text: words.text.trim() },
    {
      kind: "writing" as const,
      text: written === null ? "" : writingOf(written),
    },
    {
      kind: "duplicates" as const,
      text: (duplicates ?? []).map((number) => `- #${number}`).join("\n"),
    },
    ...(diagnostics === null
      ? []
      : [{ kind: "diagnostics" as const, text: diagnostics.trim() }]),
  ].filter(({ kind, text }) => kind === "diagnostics" || text !== "");
}

function titleOf({ words, written }: Input): string | null {
  const title = written === null ? words.title : written.title.trim();
  return words.title === null || title === "" ? null : title;
}

function observationsOf(input: Input): Observation[] {
  const name = JSON.stringify(input);
  const title = titleOf(input);
  if (title === null) return [{ checkpoint: `title ${name}`, value: null }];
  const type = input.as ?? input.written?.type ?? "Bug";
  const sections = sectionsOf(input);
  const body = sections.flatMap(({ kind, text }) => [
    `### ${HEADINGS[kind][type]}`,
    AUTHORS[kind].note,
    text,
  ]);
  return [
    { checkpoint: `title ${name}`, value: title },
    { checkpoint: `words ${name}`, value: sections[0] },
    {
      checkpoint: `sections ${name}`,
      value: {
        type,
        sections: sections.map(({ kind, text }) => ({
          kind,
          text,
          headings: HEADINGS[kind],
          ...AUTHORS[kind],
        })),
      },
    },
    {
      checkpoint: `body ${name}`,
      value: `${[...body, MARKER].filter((part) => part !== null).join("\n\n")}\n`,
    },
  ];
}

type Draft = typeof ProblemReportVO.draft;

function reportOf(input: Input, draft: Draft): ProblemReportVO | null {
  const { words, diagnostics, written, duplicates, as } = input;
  try {
    let report = draft({ words: words.text, diagnostics });
    if (written !== null) report = report.written(written);
    if (duplicates !== null) report = report.withDuplicates(duplicates);
    return as === null ? report : report.as(as);
  } catch (error) {
    if (error instanceof ArgumentNotProvidedException) return null;
    throw error;
  }
}

function driverWith(draft: Draft): Driver<History> {
  return (inputs, observe) => {
    for (const input of inputs) {
      const name = JSON.stringify(input);
      const report = reportOf(input, draft);
      observe(`title ${name}`, report?.title ?? null);
      if (report === null) continue;
      const { rendered } = report;
      observe(`words ${name}`, report.sections[0]);
      observe(`sections ${name}`, {
        type: rendered.type,
        sections: rendered.sections,
      });
      observe(`body ${name}`, report.body);
    }
  };
}

class TitledByEverything extends ProblemReportVO {
  public override get title(): string {
    return this.sections[0]?.text ?? "";
  }
}

class TrimsNothing extends ProblemReportVO {
  public override get sections(): ProblemReportVO["sections"] {
    return super.sections.map(({ kind, text }) => ({
      kind,
      text: kind === "words" ? `${text} ` : text,
    }));
  }
}

class ForgetsItsMark extends ProblemReportVO {
  public override get body(): string {
    return super.body.replace(MARKER, "");
  }
}

class SignsAsTheUser extends ProblemReportVO {
  public override get rendered(): ProblemReportVO["rendered"] {
    const { sections, ...report } = super.rendered;
    return {
      ...report,
      sections: sections.map((section) => ({ ...section, author: "user" })),
    };
  }
}

function draftAs(
  Report:
    | typeof TitledByEverything
    | typeof TrimsNothing
    | typeof ForgetsItsMark
    | typeof SignsAsTheUser,
): Draft {
  return (sources) => {
    const { title, type, sections } = ProblemReportVO.draft(sources);
    return new Report({ title, type, writer: null, sections });
  };
}

const EIGHTY = `${"seven c ".repeat(9)}eight ch`;

const WORDS: Words[] = [
  { text: "The app froze. I had to quit.", title: "The app froze" },
  { text: "  Why is it slow? It is.\n", title: "Why is it slow?" },
  { text: "It broke!\nTwice.", title: "It broke!" },
  { text: "0.3.0 froze. Help.", title: "0.3.0 froze" },
  { text: "The app froze\nI quit.", title: "The app froze" },
  { text: ".", title: "." },
  { text: "\n\nIt broke", title: "It broke" },
  { text: "It broke .", title: "It broke" },
  { text: "", title: null },
  { text: " \n\t", title: null },
  { text: "x".repeat(80), title: "x".repeat(80) },
  { text: "x".repeat(81), title: `${"x".repeat(79)}…` },
  { text: `${"x".repeat(80)}.`, title: "x".repeat(80) },
  { text: EIGHTY, title: EIGHTY },
  { text: `${EIGHTY}s`, title: `${"seven c ".repeat(9).trim()} eight…` },
];

const WRITTEN: (WrittenFields | null)[] = [
  null,
  {
    title: " Terminal freezes ",
    type: "Feature",
    steps: " Open a task ",
    expected: " It shows ",
    lead: " The host died ",
    writer: null,
  },
  {
    title: "A title",
    type: "Bug",
    steps: " ",
    expected: "",
    lead: "\n",
    writer: null,
  },
  {
    title: "A title",
    type: "Bug",
    steps: "",
    expected: "It shows",
    lead: "",
    writer: null,
  },
  {
    title: " ",
    type: "Bug",
    steps: "Open",
    expected: "",
    lead: "",
    writer: null,
  },
];
const DIAGNOSTICS = [null, "```text\nVersions\n```\n", "### Diagnostics"];
const DUPLICATES = [null, [], [12], [12, 40]];
const TYPES: (ReportType | null)[] = [null, "Bug", "Feature"];

const EVERY_REPORT: Input[] = WRITTEN.flatMap((written) =>
  DIAGNOSTICS.flatMap((diagnostics) =>
    DUPLICATES.flatMap((duplicates) =>
      TYPES.map((as) => ({
        words: { text: " It broke. Twice ", title: "It broke" },
        diagnostics,
        written,
        duplicates,
        as,
      })),
    ),
  ),
);

const EVERY_TITLE: Input[] = WORDS.map((words) => ({
  words,
  diagnostics: null,
  written: null,
  duplicates: null,
  as: null,
}));

const sentence = fc.stringMatching(/^[a-z#`<*-][a-z ,;:#`<*-]{0,40}[a-z]$/u);

const ORACLE: Oracle<History> = {
  name: "problem report",
  owns: [
    "packages/core/src/modules/problem-report/domain/problem-report/problem-report.vo.ts",
  ],
  laws: LAWS,
  limits:
    "Claude writes once, then names the duplicates once, as the report service does. A title cut inside an emoji is not played. The cleaning of the text is the cleaner's.",
  checkpoints: {
    "title *": "titled-by-its-first-sentence",
    "words *": "never-rewrites-the-words",
    "sections *": "says-who-wrote-each-part",
    "body *": "the-body-is-what-is-shown",
  },
  histories: fc
    .record({
      words: fc
        .tuple(sentence, fc.constantFrom("", ".", ". ", "\n", " \n"), sentence)
        .map(([title, end, rest]) =>
          end === "" || end === "."
            ? { text: `${title}${end}`, title }
            : { text: `${title}${end}${rest}`, title },
        ),
      diagnostics: fc.option(fc.string()),
      written: fc.option(
        fc.record({
          title: fc.string(),
          type: fc.constantFrom<ReportType>("Bug", "Feature"),
          steps: fc.string(),
          expected: fc.string(),
          lead: fc.string(),
          writer: fc.constant(null),
        }),
      ),
      duplicates: fc.option(fc.array(fc.nat(500), { maxLength: 4 })),
      as: fc.constantFrom(...TYPES),
    })
    .map((input) => [input]),
  constructed: {
    "every chosen title": EVERY_TITLE,
    "every chosen report": EVERY_REPORT,
  },
  model: (inputs) => inputs.flatMap((input) => observationsOf(input)),
  driver: driverWith((sources) => ProblemReportVO.draft(sources)),
  reach: {
    states: ["refused", "raw draft", "written by an agent"],
    classify: (inputs) =>
      inputs.map((input) => {
        if (titleOf(input) === null) return "refused";
        return input.written === null ? "raw draft" : "written by an agent";
      }),
  },
  calibrations: [
    {
      name: "a draft titled by all the words",
      laws: ["titled-by-its-first-sentence"],
      driver: driverWith(draftAs(TitledByEverything)),
    },
    {
      name: "words changed on the way",
      laws: ["never-rewrites-the-words"],
      driver: driverWith(draftAs(TrimsNothing)),
    },
    {
      name: "every section signed by the user",
      laws: ["says-who-wrote-each-part"],
      driver: driverWith(draftAs(SignsAsTheUser)),
    },
    {
      name: "a body without the mark of the app",
      laws: ["the-body-is-what-is-shown"],
      driver: driverWith(draftAs(ForgetsItsMark)),
    },
  ],
};

oracleSuite(ORACLE);
