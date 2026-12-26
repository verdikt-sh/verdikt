import { escapeTail } from "@repo/core/libs/process/escape-tail";
import {
  type Driver,
  type Law,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import { Terminal } from "@xterm/headless";
import * as fc from "fast-check";

interface History {
  before: readonly string[];
  after: string;
}

type Tail = (text: string, carried: string) => string;

const LAWS: Law[] = [
  {
    id: "any-split-gives-the-same-tail",
    statement:
      "an output read in pieces, each after the tail of the ones before, leaves the tail of the whole output",
    authority:
      'escape-tail.spec.ts: "keeps a sequence cut across several outputs whole"',
  },
  {
    id: "a-screen-that-starts-from-the-tail-shows-what-follows",
    statement:
      "a terminal given the tail and then the rest of the output prints exactly what the rest adds to a terminal that read it all",
    authority:
      'pty-runner.service.spec.ts: "answers a show with the snapshot, then sends what the program prints, without losing or doubling any of it" and "never shows a sequence cut between two outputs as text"',
  },
];

const LIMITS =
  "Outputs are ASCII and C1 characters, stay under the 4,096 characters a tail may hold, on one line, with final bytes that move no cursor and pick no character set. Only the text printed is compared, not the bells rung.";

const COLUMNS = 400;

const PIECES = [
  "q",
  "w ",
  "1;",
  "m",
  "\\",
  "\u001B",
  "\u001B[",
  "\u001B[1;3",
  "\u001B[1m",
  "\u001B]",
  "\u001B]1;t",
  "\u001BP",
  "\u001BP1q",
  "\u001B_",
  "\u001B(",
  "\u001B\\",
  "\u0007",
  "\u0018",
  "\u001A",
  "\u009B",
  "\u009D",
  "\u0090",
  "\u009C",
  "\u0080",
] as const;

const piece = fc.constantFrom<string>(...PIECES);

const histories: fc.Arbitrary<History> = fc.record({
  before: fc.array(piece, { maxLength: 10 }),
  after: fc
    .array(piece, { maxLength: 6 })
    .map((pieces) => `${pieces.join("")}\u0018shown`),
});

function printed(texts: readonly string[]): Promise<string> {
  const terminal = new Terminal({
    cols: COLUMNS,
    rows: 2,
    allowProposedApi: true,
  });
  return new Promise((resolve) => {
    for (const text of texts) terminal.write(text);
    terminal.write("", () => {
      const { active } = terminal.buffer;
      const line = active.getLine(0)?.translateToString(false) ?? "";
      resolve(line.slice(0, active.cursorX));
      terminal.dispose();
    });
  });
}

function driverWith(tailOf: Tail): Driver<History> {
  return async ({ before, after }, observe) => {
    const whole = before.join("");
    const carried = before.reduce((tail, text) => tailOf(text, tail), "");
    observe("split", carried === tailOf(whole, ""));
    const [shown, all, resumed] = await Promise.all([
      printed([whole]),
      printed([whole, after]),
      printed([carried, after]),
    ]);
    observe(
      "resumed",
      resumed === all.slice(shown.length)
        ? null
        : { tail: carried, resumed, wanted: all.slice(shown.length) },
    );
  };
}

function statesOf({ before }: History): string[] {
  return [escapeTail(before.join("")) === "" ? "nothing open" : "cut inside"];
}

const ORACLE: Oracle<History> = {
  name: "escape tail",
  owns: ["packages/core/src/libs/process/escape-tail.ts"],
  laws: LAWS,
  limits: LIMITS,
  checkpoints: {
    split: "any-split-gives-the-same-tail",
    resumed: "a-screen-that-starts-from-the-tail-shows-what-follows",
  },
  histories,
  constructed: {
    "a colour cut in two": {
      before: ["q", "\u001B[1;3"],
      after: "mshown",
    },
    "an escape cut after a bell that comes inside it": {
      before: ["\u001B", "(", "(", "\u0007"],
      after: "mq\u0018shown",
    },
    "a title cut before the end of its terminator": {
      before: ["\u001B]1;t", "\u001B"],
      after: "\\shown",
    },
  },
  model: () => [
    { checkpoint: "split", value: true },
    { checkpoint: "resumed", value: null },
  ],
  driver: driverWith((text, carried) => escapeTail(`${carried}${text}`)),
  reach: { states: ["nothing open", "cut inside"], classify: statesOf },
  calibrations: [
    {
      name: "that keeps no tail",
      laws: ["a-screen-that-starts-from-the-tail-shows-what-follows"],
      driver: driverWith(() => ""),
    },
    {
      name: "that forgets the tail of the piece before",
      laws: ["any-split-gives-the-same-tail"],
      driver: driverWith((text) => escapeTail(text)),
    },
    {
      name: "that keeps everything",
      laws: ["a-screen-that-starts-from-the-tail-shows-what-follows"],
      driver: driverWith((text, carried) => `${carried}${text}`),
    },
  ],
};

oracleSuite(ORACLE);

const CHARACTERS: Readonly<Record<string, string>> = {
  "a letter": "q",
  "a digit": "1",
  "a semicolon": ";",
  ESC: "\u001B",
  "[": "[",
  "]": "]",
  P: "P",
  "(": "(",
  "a backslash": "\\",
  BEL: "\u0007",
  CAN: "\u0018",
  "C1 CSI": "\u009B",
  "C1 OSC": "\u009D",
  "C1 DCS": "\u0090",
  "C1 ST": "\u009C",
  "C1 PAD": "\u0080",
};

exhaustiveSuite<History, string, string>(ORACLE, {
  starts: {
    "then the end of a sequence": "mq\u0018shown",
    "then the end of a string": "\\q\u0018shown",
    "then a bell": "1;\u0007q\u0018shown",
  },
  actions: CHARACTERS,
  history: ({ start, actions }) => ({ before: actions, after: start }),
  admissible: null,
  state: null,
});
