import type {
  ScriptLog,
  ScriptLogLine,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import {
  type LogPiece,
  type ScriptLogBuffer,
  ScriptLogDomainService,
  type ScriptLogLimits,
} from "@repo/core/modules/script/domain/services/script-log/script-log.domain-service";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";

type LimitsName = "roomy" | "tight" | "short lines";

interface Piece {
  stream: ScriptLogLine["stream"];
  tokens: string[];
  cut: number | null;
}

interface History {
  limits: LimitsName;
  pieces: Piece[];
}

const LIMITS: Record<LimitsName, ScriptLogLimits> = {
  roomy: { lines: 5000, chars: 1024 * 1024, lineChars: 16 * 1024 },
  tight: { lines: 3, chars: 6, lineChars: 1000 },
  "short lines": { lines: 100, chars: 1000, lineChars: 4 },
};

const PLAIN = ["a", "bc", "é", "✔", "😀", "\t", " "];
const HIDDEN = [
  "\u001B[1m",
  "\u001B[1;32m",
  "\u001B[2K",
  "\u001B[@",
  "\u001B[~",
  "\u001B]0;title\u0007",
  "\u001B]8;;link\u001B\\",
  "\u001B(B",
  "\u001B(/B",
  "\u001B7",
  "\u001B0",
  "\u001B F",
  "\u0008",
  "\u0000",
  "\u001F",
  "\u007F",
];
const RETURN = "\r";
const NEWLINE = "\n";

const LAWS: Law[] = [
  {
    id: "line-by-line",
    statement:
      "a log holds what each stream wrote, line by line, numbered in the order the lines ended, wherever the bytes were cut",
    authority:
      'script GLOSSARY "Log": "What a script wrote while it ran, line by line"; script-log.domain-service.spec "joins a line cut between two pieces, and keeps each stream apart" and "decodes a character cut between two pieces"',
  },
  {
    id: "shows-what-a-terminal-shows",
    statement:
      "a line drops escape sequences and control characters, keeps its tabs, and shows what a carriage return wrote last",
    authority:
      'script-log.domain-service.spec "drops escape sequences and control characters, and keeps tabs" and "keeps what a carriage return wrote last on a line"',
  },
  {
    id: "keeps-its-last-lines",
    statement:
      "past its limits a log keeps its last lines, never fewer than one, and counts those it dropped",
    authority:
      'script GLOSSARY "Log": "its last lines kept when it writes too much"; script-log.domain-service.spec "drops the oldest lines past the characters it keeps, never the last one"',
  },
  {
    id: "gives-the-lines-after-a-cursor",
    statement:
      "the lines after a cursor are the kept ones numbered from it, all of them for a cursor on a dropped line",
    authority:
      'script-log.domain-service.spec "drops the oldest lines past the line count it keeps, and counts them"',
  },
];

function shownOf(tokens: readonly string[]): string {
  const written = tokens.at(-1) === RETURN ? tokens.slice(0, -1) : tokens;
  return written
    .slice(written.lastIndexOf(RETURN) + 1)
    .filter((token) => PLAIN.includes(token))
    .join("");
}

function linesOf({ limits, pieces }: History): ScriptLogLine[] {
  const pending: Record<ScriptLogLine["stream"], string[]> = {
    out: [],
    err: [],
  };
  const lines: ScriptLogLine[] = [];
  const end = (stream: ScriptLogLine["stream"]): void => {
    lines.push({ n: lines.length, stream, text: shownOf(pending[stream]) });
    pending[stream] = [];
  };
  for (const { stream, tokens } of pieces) {
    for (const token of tokens) {
      if (token === NEWLINE) end(stream);
      else pending[stream].push(token);
    }
    if (pending[stream].join("").length > LIMITS[limits].lineChars) end(stream);
  }
  for (const stream of ["out", "err"] as const) {
    if (pending[stream].length > 0) end(stream);
  }
  return lines;
}

function keptOf(
  lines: readonly ScriptLogLine[],
  limits: LimitsName,
): ScriptLog {
  const most = LIMITS[limits];
  const kept = lines.filter((_line, index) => {
    const after = lines.slice(index);
    const chars = after.map(({ text }) => text).join("").length;
    return (
      after.length === 1 || (after.length <= most.lines && chars <= most.chars)
    );
  });
  return { lines: kept, dropped: lines.length - kept.length };
}

function simulate(history: History): {
  observations: Observation[];
  states: string[];
} {
  const lines = linesOf(history);
  const log = keptOf(lines, history.limits);
  const tokens = history.pieces.flatMap((piece) => piece.tokens);
  const states = [`${history.limits} limits`];
  if (log.dropped > 0) states.push("lines dropped");
  if (tokens.includes(RETURN)) states.push("a carriage return");
  if (tokens.some((token) => HIDDEN.includes(token))) states.push("an escape");
  if (new Set(lines.map(({ stream }) => stream)).size > 1) {
    states.push("two streams");
  }
  return {
    states,
    observations: [
      {
        checkpoint: "lines",
        value: log.lines.map(({ n, stream }) => ({ n, stream })),
      },
      { checkpoint: "texts", value: log.lines.map(({ text }) => text) },
      { checkpoint: "dropped", value: log.dropped },
      {
        checkpoint: "after",
        value: [0, 1, log.dropped, log.dropped + 1, lines.length].map(
          (cursor) => log.lines.filter(({ n }) => n >= cursor),
        ),
      },
    ],
  };
}

const encoder = new TextEncoder();

function bytesOf({ tokens, cut }: Piece): Uint8Array[] {
  const bytes = encoder.encode(tokens.join(""));
  return cut === null ? [bytes] : [bytes.slice(0, cut), bytes.slice(cut)];
}

type Take = (buffer: ScriptLogBuffer, piece: LogPiece) => void;

const logs = new ScriptLogDomainService();

function driverWith(take: Take): Driver<History> {
  return ({ limits, pieces }, observe) => {
    const buffer =
      limits === "roomy" ? logs.buffer() : logs.buffer(LIMITS[limits]);
    for (const piece of pieces) {
      for (const bytes of bytesOf(piece)) {
        take(buffer, { stream: piece.stream, bytes });
      }
    }
    logs.flush(buffer);
    const { lines, dropped } = logs.log(buffer);
    observe(
      "lines",
      lines.map(({ n, stream }) => ({ n, stream })),
    );
    observe(
      "texts",
      lines.map(({ text }) => text),
    );
    observe("dropped", dropped);
    observe(
      "after",
      [0, 1, dropped, dropped + 1, dropped + lines.length].map((cursor) =>
        logs.after(buffer, cursor),
      ),
    );
  };
}

const token = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...PLAIN) },
  { weight: 2, arbitrary: fc.constant(NEWLINE) },
  { weight: 1, arbitrary: fc.constant(RETURN) },
  { weight: 1, arbitrary: fc.constantFrom(...HIDDEN) },
);

function piecesWith(cut: fc.Arbitrary<number | null>): fc.Arbitrary<Piece[]> {
  return fc.array(
    fc.record({
      stream: fc.constantFrom("out" as const, "err" as const),
      tokens: fc.array(token, { maxLength: 10 }),
      cut,
    }),
    { maxLength: 6 },
  );
}

const histories: fc.Arbitrary<History> = fc.oneof(
  fc.record({
    limits: fc.constantFrom<LimitsName>("roomy", "tight"),
    pieces: piecesWith(fc.option(fc.nat(12))),
  }),
  fc.record({
    limits: fc.constant<LimitsName>("short lines"),
    pieces: piecesWith(fc.constant(null)),
  }),
);

function out(...tokens: string[]): Piece {
  return { stream: "out", tokens, cut: null };
}

const ORACLE: Oracle<History> = {
  name: "script log",
  owns: [
    "packages/core/src/modules/script/domain/services/script-log/script-log.domain-service.ts",
  ],
  laws: LAWS,
  limits:
    "Escape sequences are whole on their line, and only the limit on a line's length is played with pieces that cut no character. What a broken sequence shows is not observed.",
  checkpoints: {
    lines: "line-by-line",
    texts: "shows-what-a-terminal-shows",
    dropped: "keeps-its-last-lines",
    after: "gives-the-lines-after-a-cursor",
  },
  histories,
  constructed: {
    "every hidden sequence between two words": {
      limits: "roomy",
      pieces: HIDDEN.map((hidden) => out("a", hidden, "bc", NEWLINE)),
    },
    "a progress bar of a CRLF script, on two streams": {
      limits: "roomy",
      pieces: [
        out("a", RETURN, "bc", RETURN, NEWLINE, "é"),
        { stream: "err", tokens: ["✔", NEWLINE, "😀"], cut: 2 },
        out("bc", NEWLINE, "a"),
      ],
    },
    "exactly the characters kept, then one more, then a longer line": {
      limits: "tight",
      pieces: [
        out("bc", NEWLINE, "bc", NEWLINE, "bc", NEWLINE),
        out("a", NEWLINE),
        out("bc", "bc", "bc", "bc", NEWLINE),
      ],
    },
    "a line of exactly the length kept, then one longer": {
      limits: "short lines",
      pieces: [
        out("bc", "bc"),
        out(NEWLINE),
        out("bc", "bc", "a"),
        out("a", NEWLINE),
      ],
    },
    "more lines than a real log keeps": {
      limits: "roomy",
      pieces: [out(...Array.from({ length: 5001 }, () => NEWLINE))],
    },
  },
  model: (history) => simulate(history).observations,
  driver: driverWith((buffer, piece) => {
    logs.take(buffer, piece);
  }),
  reach: {
    states: [
      "roomy limits",
      "tight limits",
      "short lines limits",
      "lines dropped",
      "a carriage return",
      "an escape",
      "two streams",
    ],
    classify: (history) => simulate(history).states,
  },
  calibrations: [
    {
      name: "a line ended at every piece",
      laws: ["line-by-line"],
      driver: driverWith((buffer, piece) => {
        logs.take(buffer, piece);
        logs.flush(buffer);
      }),
    },
    {
      name: "a log that forgets it dropped lines",
      laws: ["keeps-its-last-lines"],
      driver: driverWith((buffer, piece) => {
        logs.take(buffer, piece);
        buffer.dropped = 0;
      }),
    },
    {
      name: "a log that shows its control characters",
      laws: ["shows-what-a-terminal-shows"],
      driver: driverWith((buffer, { stream, bytes }) => {
        logs.take(buffer, {
          stream,
          bytes: bytes.map((byte) => (byte === 8 ? 63 : byte)),
        });
      }),
    },
  ],
};

oracleSuite(ORACLE);

exhaustiveSuite<History, LimitsName, Piece>(ORACLE, {
  starts: { roomy: "roomy", tight: "tight", "short lines": "short lines" },
  actions: {
    "two letters": out("bc"),
    "a cut character": { stream: "out", tokens: ["✔"], cut: 1 },
    "a line's end": out(NEWLINE),
    "a return": out(RETURN),
    "a control": out("\u0008"),
    "an error line": { stream: "err", tokens: ["a", NEWLINE], cut: null },
    "a long line": out("bc", "bc", "bc", "a", NEWLINE),
  },
  history: ({ start, actions }) => ({ limits: start, pieces: [...actions] }),
  admissible: null,
  state: null,
});
