import {
  COMMENT_ANCHOR_UNITS,
  type CommentAnchorProps,
  type CommentAnchorUnit,
  CommentAnchorVO,
} from "@repo/core/modules/comment/domain/comment-thread/comment-anchor.vo";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

interface History {
  anchors: readonly CommentAnchorProps[];
}

const UNITS: CommentAnchorUnit[] = [
  "block",
  "list-item",
  "table-cell",
  "code",
  "change",
];
const QUOTES = ["", "the plan", "a\nb", "é😀"];
const SIDES = [null, "", "before ", " after"];

const EVERY_ANCHOR: CommentAnchorProps[] = UNITS.flatMap((unit) =>
  QUOTES.flatMap((exact) =>
    SIDES.flatMap((prefix) =>
      SIDES.map((suffix) => ({ unit, exact, prefix, suffix })),
    ),
  ),
);

const REFUSAL = "a comment anchor quotes some text";

function model({ anchors }: History): Observation[] {
  return [
    { checkpoint: "units", value: UNITS },
    ...anchors.map((props) =>
      props.exact === ""
        ? { checkpoint: "refused", value: REFUSAL }
        : { checkpoint: "held", value: { ...props } },
    ),
  ];
}

type Read = (props: CommentAnchorProps) => CommentAnchorProps;

function driverWith(read: Read): Driver<History> {
  return ({ anchors }, observe) => {
    observe("units", [...COMMENT_ANCHOR_UNITS]);
    for (const props of anchors) {
      try {
        observe("held", read(props));
      } catch (error) {
        observe("refused", error instanceof Error ? error.message : error);
      }
    }
  };
}

function readBack(props: CommentAnchorProps): CommentAnchorProps {
  const { unit, exact, prefix, suffix } = new CommentAnchorVO(props);
  return { unit, exact, prefix, suffix };
}

const ORACLE: Oracle<History> = {
  name: "comment anchor",
  owns: [
    "packages/core/src/modules/comment/domain/comment-thread/comment-anchor.vo.ts",
  ],
  laws: [
    {
      id: "in-one-of-five-units",
      statement:
        "an anchor lies in a block, a list item, a table cell, a code block or a change",
      authority:
        'ADR-0085: "A unit is a paragraph or heading, a list item that holds its own text [...], a table cell, a code block, or the diff of a change card"',
    },
    {
      id: "quotes-some-text",
      statement: "an anchor with no quoted text is refused",
      authority:
        'comment GLOSSARY: "A comment anchor holds the quoted text"; ADR-0085: "A comment anchors to a quote inside one unit"',
    },
    {
      id: "keeps-its-quote-and-its-context",
      statement:
        "an anchor keeps its unit, its exact quote and each side of its context, an empty side apart from a side it does not keep",
      authority:
        'ADR-0085: "The anchor holds the unit kind, the exact quoted text, and the context on each side of it, or `null` for a side it does not keep", "A side at the edge of the unit is the empty string"',
    },
  ],
  limits:
    "Whether a quote of blanks alone is refused is a design question the oracle leaves out: the page never captures one.",
  checkpoints: {
    units: "in-one-of-five-units",
    refused: "quotes-some-text",
    held: "keeps-its-quote-and-its-context",
  },
  histories: fc.record({
    anchors: fc.array(
      fc.record({
        unit: fc.constantFrom(...UNITS),
        exact: fc.string().filter((text) => text === "" || text.trim() !== ""),
        prefix: fc.option(fc.string({ maxLength: 32 })),
        suffix: fc.option(fc.string({ maxLength: 32 })),
      }),
      { maxLength: 5 },
    ),
  }),
  constructed: { "every chosen anchor": { anchors: EVERY_ANCHOR } },
  model,
  driver: driverWith(readBack),
  reach: {
    states: ["refused", "held"],
    classify: (history) =>
      ["none", ...model(history).map(({ checkpoint }) => checkpoint)].filter(
        (state) => state !== "none" && state !== "units",
      ),
  },
  calibrations: [
    {
      name: "an empty side read as a side not kept",
      laws: ["keeps-its-quote-and-its-context"],
      driver: driverWith((props) => {
        const read = readBack(props);
        return { ...read, prefix: read.prefix === "" ? null : read.prefix };
      }),
    },
    {
      name: "an anchor that quotes nothing",
      laws: ["quotes-some-text"],
      driver: driverWith((props) => ({ ...props })),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, null, CommentAnchorProps>(ORACLE, {
  starts: { "no anchor": null },
  actions: Object.fromEntries(
    EVERY_ANCHOR.map((props) => [JSON.stringify(props), props]),
  ),
  history: ({ actions }) => ({ anchors: actions }),
  admissible: ({ actions }) => actions.length <= 1,
  state: null,
});
