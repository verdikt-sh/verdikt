import { STEP_DONE_MARKER } from "@repo/core/modules/flow/domain/flow/flow.catalog";
import { StepDoneMarkerVO } from "@repo/core/modules/flow/domain/step-done-marker/step-done-marker.vo";
import {
  type Driver,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type Kind = "item" | "left open" | "text";

type Truth = "in an item" | "never" | "outside code";

interface Block {
  kind: Kind;
  markdown: string;
}

interface End {
  markdown: string;
  signals: Truth;
  newline: "\n" | "\r\n";
}

interface History {
  blocks: readonly Block[];
  end: End;
}

const EVERY_BLOCK: Block[] = [
  { kind: "text", markdown: "Research written." },
  { kind: "text", markdown: "# Done" },
  { kind: "text", markdown: "> quoted" },
  { kind: "text", markdown: "---" },
  { kind: "text", markdown: STEP_DONE_MARKER },
  { kind: "text", markdown: "```ts\nconst a = 1;\n```" },
  { kind: "text", markdown: `~~~\n${STEP_DONE_MARKER}\n~~~~` },
  { kind: "text", markdown: "````md\n```\nshown\n````" },
  { kind: "text", markdown: "```pnpm test``` passes." },
  { kind: "text", markdown: "> ```\n> left open in the quote" },
  { kind: "text", markdown: "-" },
  { kind: "item", markdown: "- moved the check" },
  { kind: "item", markdown: "10. moved the check" },
  { kind: "item", markdown: "- Run:\n\n  ```sh\n  ls\n  ```" },
  { kind: "left open", markdown: "``````md\nshown" },
  { kind: "left open", markdown: "~~~~~~\nshown" },
];

const EVERY_END: End[] = (["\n", "\r\n"] as const).flatMap((newline) => [
  { markdown: STEP_DONE_MARKER, signals: "outside code", newline },
  { markdown: `   ${STEP_DONE_MARKER}`, signals: "outside code", newline },
  {
    markdown: `${STEP_DONE_MARKER} \t\n\n  \n`,
    signals: "outside code",
    newline,
  },
  { markdown: `    ${STEP_DONE_MARKER}`, signals: "in an item", newline },
  { markdown: `Done: ${STEP_DONE_MARKER}`, signals: "never", newline },
  { markdown: `${STEP_DONE_MARKER} is next`, signals: "never", newline },
  { markdown: `\`${STEP_DONE_MARKER}\``, signals: "never", newline },
  { markdown: `${STEP_DONE_MARKER}\nNow the rest.`, signals: "never", newline },
  { markdown: "<verdikt-step-done>", signals: "never", newline },
  { markdown: "", signals: "never", newline },
]);

function closesEarly(blocks: readonly Block[]): boolean {
  return blocks.filter(({ kind }) => kind === "left open").length > 1;
}

function endsOnAMarker({ blocks, end }: History): boolean {
  return end.markdown === "" && blocks.at(-1)?.markdown === STEP_DONE_MARKER;
}

function admissible(history: History): boolean {
  return !closesEarly(history.blocks) && !endsOnAMarker(history);
}

function placeOf({ blocks }: History): string {
  if (blocks.some(({ kind }) => kind === "left open")) return "in code";
  return blocks.at(-1)?.kind === "item" ? "after an item" : "after a text";
}

function model(history: History): Observation[] {
  const { signals } = history.end;
  const place = placeOf(history);
  return [
    {
      checkpoint: "signalled",
      value:
        (signals === "outside code" && place !== "in code") ||
        (signals === "in an item" && place === "after an item"),
    },
    { checkpoint: "no message", value: false },
  ];
}

function messageOf({ blocks, end }: History): string {
  return [...blocks, end]
    .map(({ markdown }) => markdown)
    .join("\n\n")
    .replaceAll("\n", end.newline);
}

type Reads = (message: string | null) => boolean;

function driverWith(reads: Reads): Driver<History> {
  return (history, observe) => {
    observe("signalled", reads(messageOf(history)));
    observe("no message", reads(null));
  };
}

const ORACLE: Oracle<History> = {
  name: "step-done marker",
  owns: [
    "packages/core/src/modules/flow/domain/step-done-marker/step-done-marker.vo.ts",
  ],
  laws: [
    {
      id: "alone-on-the-last-line-outside-code",
      statement:
        "a step is done when the last non-empty line of its reply is the marker alone, outside a code block, whatever the reply holds before",
      authority:
        'ADR-0161: "never inside a code block"; step-done-marker.spec "is signalled by the marker alone on the last non-empty line", "is not signalled by a marker in the middle of the reply", "is not signalled by a marker that shares its line with other text", "is signalled by an indented marker that goes on from a list item\'s text"',
    },
  ],
  limits:
    "Blocks set apart by a blank line, one code block left open at most. The spec has the blocks that follow each other with no blank line.",
  checkpoints: {
    signalled: "alone-on-the-last-line-outside-code",
    "no message": "alone-on-the-last-line-outside-code",
  },
  histories: fc
    .record({
      blocks: fc.array(fc.constantFrom(...EVERY_BLOCK), { maxLength: 8 }),
      end: fc.constantFrom(...EVERY_END),
    })
    .map((history) =>
      admissible(history)
        ? history
        : {
            ...history,
            blocks: history.blocks.filter(
              ({ kind, markdown }) =>
                kind !== "left open" && markdown !== STEP_DONE_MARKER,
            ),
          },
    ),
  constructed: {
    "every block, then the marker": {
      blocks: EVERY_BLOCK.filter(({ kind }) => kind !== "left open"),
      end: {
        markdown: STEP_DONE_MARKER,
        signals: "outside code",
        newline: "\n",
      },
    },
  },
  model,
  driver: driverWith((message) =>
    new StepDoneMarkerVO({ message }).isSignalled(),
  ),
  reach: {
    states: ["in code", "after an item", "after a text"],
    classify: (history) => [placeOf(history)],
  },
  calibrations: [
    {
      name: "a last line read without what is before",
      laws: ["alone-on-the-last-line-outside-code"],
      driver: driverWith(
        (message) =>
          message?.trimEnd().split("\n").at(-1)?.trim() === STEP_DONE_MARKER,
      ),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, End, Block>(ORACLE, {
  starts: Object.fromEntries(
    EVERY_END.map((end) => [JSON.stringify(end), end]),
  ),
  actions: Object.fromEntries(
    EVERY_BLOCK.map((block) => [JSON.stringify(block), block]),
  ),
  history: ({ start, actions }) => ({ blocks: actions, end: start }),
  admissible: ({ start, actions }) =>
    !closesEarly(actions) &&
    (actions.length === 0 || !endsOnAMarker({ blocks: actions, end: start })),
  state: null,
});
