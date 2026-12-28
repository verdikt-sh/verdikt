import { IssueFormVO } from "@repo/core/modules/problem-report/domain/issue-form/issue-form.vo";
import type {
  IssueFormLink,
  ProblemReportFields,
  ReportSection,
  ReportType,
} from "@repo/core/modules/problem-report/domain/problem-report/problem-report.types";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

interface Input {
  type: ReportType;
  hasWriting: boolean;
  filled: "words" | "diagnostics" | null;
  letter: string;
  over: number;
}

type History = readonly Input[];

type Overflow = "nothing" | "added" | "everything";

const LONGEST = 6000;
const TITLE = "It broke & froze";
const MARKER = "<!-- verdikt:from-app -->";
const LONG = "x".repeat(LONGEST);

const LAWS: Law[] = [
  {
    id: "carries-the-draft",
    statement:
      "the link opens the form of the report's type with its title, the user's words in the first field and what was added, then the mark of the app, in the logs of a bug or after the words of a feature",
    authority:
      'problem-report GLOSSARY "Issue form link": "A link to GitHub\'s new issue form that carries a Draft"; issue-form.vo.spec "fills the bug form, the marker and the diagnostics in its logs" and "puts everything in the first field of the feature form, which has no logs"',
  },
  {
    id: "hands-over-what-does-not-fit",
    statement:
      "a link past 6000 characters leaves out what was added, then the words too, and hands over all it left out with the field it goes under",
    authority:
      'issue-form.vo.spec "keeps the diagnostics in the address up to the limit, and hands them over past it" and "hands the words of a %s over too when they alone are too long"',
  },
];

const ADDED = {
  writing: {
    Bug: "### Steps to reproduce\n\n_Added by an agent._",
    Feature: "### What you propose\n\n_Added by an agent._",
  },
  diagnostics: {
    Bug: "### Diagnostics\n\n_Added by Verdikt._",
    Feature: "### Diagnostics\n\n_Added by Verdikt._",
  },
};
const WORDS_LABEL = {
  Bug: "What happened",
  Feature: "What you are trying to do",
};

function addedOf(report: ProblemReportFields): string[] {
  return report.sections.flatMap(({ kind, text }) =>
    kind === "writing" || kind === "diagnostics"
      ? [`${ADDED[kind][report.type]}\n\n${text}`]
      : [],
  );
}

function wordsOf({ sections }: ProblemReportFields): string {
  return sections.find(({ kind }) => kind === "words")?.text ?? "";
}

function fieldsWith(
  report: ProblemReportFields,
  left: Overflow,
): [string, string][] {
  const words = left === "everything" ? [] : [wordsOf(report)];
  const added = [...(left === "nothing" ? addedOf(report) : []), MARKER];
  const texts: [string, string[]][] =
    report.type === "Bug"
      ? [
          ["what-happened", words],
          ["logs", added],
        ]
      : [["problem", [...words, ...added]]];
  return [
    ["template", report.type === "Bug" ? "bug.yml" : "feature.yml"],
    ["title", report.title],
    ...texts
      .filter(([, parts]) => parts.length > 0)
      .map(([field, parts]): [string, string] => [field, parts.join("\n\n")]),
  ];
}

function urlWith(report: ProblemReportFields, left: Overflow): string {
  const fields = new URLSearchParams(fieldsWith(report, left));
  return `https://github.com/verdikt-sh/verdikt/issues/new?${fields.toString()}`;
}

function reportOf({
  type,
  hasWriting,
  filled,
  letter,
  over,
}: Input): ProblemReportFields {
  const withTexts = (
    words: string,
    diagnostics: string,
  ): ProblemReportFields => {
    const sections: ReportSection[] = [
      { kind: "words", text: words },
      ...(hasWriting
        ? [{ kind: "writing" as const, text: "Open a task + wait" }]
        : []),
      { kind: "diagnostics", text: diagnostics },
    ];
    return { title: TITLE, type, writer: null, sections };
  };
  if (filled === null) return withTexts("It broke. Twice", "Versions");
  const isWords = filled === "words";
  const empty = isWords ? withTexts("", LONG) : withTexts("It broke", "");
  const room =
    LONGEST - urlWith(empty, isWords ? "added" : "nothing").length + over;
  const size = new URLSearchParams([["", letter]]).toString().length - 1;
  const count = Math.max(0, Math.floor(room / size));
  const text =
    letter.repeat(count) + "x".repeat(Math.max(0, room - count * size));
  return isWords ? withTexts(text, LONG) : withTexts("It broke", text);
}

function leftOutOf(report: ProblemReportFields): Overflow {
  if (urlWith(report, "nothing").length <= LONGEST) return "nothing";
  return urlWith(report, "added").length <= LONGEST ? "added" : "everything";
}

function overflowOf(
  report: ProblemReportFields,
  left: Overflow,
): Omit<IssueFormLink, "url"> {
  const words = `### ${WORDS_LABEL[report.type]}\n\n${wordsOf(report)}`;
  const label = WORDS_LABEL[report.type];
  if (left === "nothing") return { overflow: null, pasteUnder: null };
  return left === "added"
    ? {
        overflow: addedOf(report).join("\n\n"),
        pasteUnder: report.type === "Bug" ? "Logs or screenshots" : label,
      }
    : {
        overflow: [words, ...addedOf(report)].join("\n\n"),
        pasteUnder: label,
      };
}

function observationsOf(input: Input): Observation[] {
  const report = reportOf(input);
  const left = leftOutOf(report);
  const name = JSON.stringify(input);
  return [
    { checkpoint: `form ${name}`, value: fieldsWith(report, left) },
    {
      checkpoint: `overflow ${name}`,
      value: { isShort: true, ...overflowOf(report, left) },
    },
  ];
}

function driverWith(
  link: (report: ProblemReportFields) => IssueFormLink,
): Driver<History> {
  return (inputs, observe) => {
    for (const input of inputs) {
      const { url, overflow, pasteUnder } = link(reportOf(input));
      const name = JSON.stringify(input);
      observe(`form ${name}`, [...new URL(url).searchParams]);
      observe(`overflow ${name}`, {
        isShort: url.length <= LONGEST,
        overflow,
        pasteUnder,
      });
    }
  };
}

function linkOf(report: ProblemReportFields): IssueFormLink {
  return new IssueFormVO(report).link;
}

const TYPES: ReportType[] = ["Bug", "Feature"];
const FILLED = ["words", "diagnostics", null] as const;

const ORACLE: Oracle<History> = {
  name: "issue form",
  owns: [
    "packages/core/src/modules/problem-report/domain/issue-form/issue-form.vo.ts",
  ],
  laws: LAWS,
  limits:
    "The title is short. That the forms on GitHub have these fields is checked by the spec, which reads the templates.",
  checkpoints: {
    "form *": "carries-the-draft",
    "overflow *": "hands-over-what-does-not-fit",
  },
  histories: fc
    .record({
      type: fc.constantFrom(...TYPES),
      hasWriting: fc.boolean(),
      filled: fc.constantFrom(...FILLED),
      letter: fc.constantFrom("x", " ", "é", "&", "\n", "😀"),
      over: fc.integer({ min: -30, max: 30 }),
    })
    .map((input) => [input]),
  constructed: {
    "an address full to the character, one under and one over": TYPES.flatMap(
      (type) =>
        [true, false].flatMap((hasWriting) =>
          FILLED.flatMap((filled) =>
            [-1, 0, 1].map((over) => ({
              type,
              hasWriting,
              filled,
              letter: "x",
              over,
            })),
          ),
        ),
    ),
  },
  model: (inputs) => inputs.flatMap((input) => observationsOf(input)),
  driver: driverWith(linkOf),
  reach: {
    states: ["nothing", "added", "everything"],
    classify: (inputs) => inputs.map((input) => leftOutOf(reportOf(input))),
  },
  calibrations: [
    {
      name: "a link without the mark of the app",
      laws: ["carries-the-draft"],
      driver: driverWith((report) => {
        const link = linkOf(report);
        const mark = encodeURIComponent(MARKER).replaceAll("%20", "+");
        return {
          ...link,
          url: link.url.replace(mark.replaceAll("!", "%21"), ""),
        };
      }),
    },
    {
      name: "an overflow nobody is told of",
      laws: ["hands-over-what-does-not-fit"],
      driver: driverWith((report) => ({
        ...linkOf(report),
        overflow: null,
        pasteUnder: null,
      })),
    },
  ],
};

oracleSuite(ORACLE);
