import type {
  DiagnosticsFields,
  LogEntry,
} from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.types";
import { DiagnosticsVO } from "@repo/core/modules/problem-report/domain/diagnostics/diagnostics.vo";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import * as fc from "fast-check";

type History = readonly DiagnosticsFields[];

interface Section {
  title: string;
  is: string | null;
  lines: string[];
}

const AT = "2026-12-05T09:12:03.120Z";
const LONGEST = 41_000;

const LAWS: Law[] = [
  {
    id: "tells-each-section",
    statement:
      "the sections come in one order, each with its lines, or saying it is not available, has nothing to tell, or was left out",
    authority:
      'problem-report GLOSSARY "Diagnostics": "versions, screen, session events, environment, recent actions and log lines"; "A source that fails leaves its section \\"not available\\""; diagnostics.vo.spec "says a section has nothing to tell"',
  },
  {
    id: "stays-one-code-block",
    statement:
      "the text is one code block, whose fence is longer than any run of backticks inside",
    authority:
      'problem-report GLOSSARY: "`DiagnosticsVO` renders the text as a code block"; diagnostics.vo.spec "closes its code block only where it ends, whatever the content"',
  },
  {
    id: "drops-the-last-log-lines",
    statement:
      "a text too long for an issue keeps its first log lines whole and drops the last ones, and no other section",
    authority:
      'diagnostics.vo.spec "drops the last log lines beyond what an issue can hold"; problem-report GLOSSARY: "errors first and the lines of a failed request before them"',
  },
];

function shown(label: string, value: string | null): string[] {
  return value === null ? [] : [`${label}=${value}`];
}

function logLineOf(entry: LogEntry): string {
  const error = [entry.errorType, entry.errorCode]
    .filter((part) => part !== null)
    .join(" ");
  return [
    entry.at,
    entry.level,
    entry.service,
    entry.message,
    ...shown("procedure", entry.procedure),
    ...shown("request", entry.requestId),
    ...Object.entries(entry.details).flatMap(([label, value]) =>
      shown(label, value),
    ),
    ...(error === "" ? [] : ["|", error]),
  ].join(" ");
}

function sectionWith(title: string, lines: readonly string[] | null): Section {
  if (lines === null) return { title, is: "not available", lines: [] };
  return lines.length === 0
    ? { title, is: "none", lines: [] }
    : { title, is: null, lines: [...lines] };
}

function sessionSectionOf(session: DiagnosticsFields["session"]): Section {
  if (session === "not-on-screen") {
    return { title: "Session", is: "none on screen", lines: [] };
  }
  if (session?.length === 0) {
    return { title: "Session", is: "no event received yet", lines: [] };
  }
  return sectionWith(
    "Session",
    session?.map(({ at, event, status }) => `${at} ${event} ${status}`) ?? null,
  );
}

function sectionsOf(fields: DiagnosticsFields): Section[] {
  const { versions, screen, failure, session, environment, actions } = fields;
  return [
    sectionWith(
      "Versions",
      versions === null
        ? null
        : [
            `Verdikt: ${versions.app} (${versions.channel})`,
            `Operating system: ${versions.os}`,
            `Machine: ${versions.machine}`,
            ...versions.agents.map(
              ({ label, version }) => `${label}: ${version}`,
            ),
            `Server: ${versions.server}`,
          ],
    ),
    sectionWith("Screen", [
      screen,
      ...(failure === null
        ? []
        : [
            [
              `Failed: ${failure.code}`,
              `at=${failure.at}`,
              ...shown("procedure", failure.procedure),
              ...shown("request", failure.requestId),
            ].join(" "),
          ]),
    ]),
    sessionSectionOf(session),
    sectionWith("Environment", environment),
    ...(actions === "left-out"
      ? []
      : [
          sectionWith(
            "Recent actions",
            actions?.map(({ at, kind, name }) => `${at} ${kind} ${name}`) ??
              null,
          ),
        ]),
  ];
}

function parsed(text: string): { fence: string; sections: Section[] } {
  const [opening = "", ...rest] = text.split("\n");
  const fence = opening.replace(/text$/u, "");
  const inside = rest.slice(0, rest.lastIndexOf(fence)).join("\n");
  return {
    fence,
    sections: inside.split("\n\n").map((block) => {
      const [head = "", ...lines] = block.split("\n");
      const at = head.indexOf(":");
      return {
        title: head.slice(0, at),
        is: head.slice(at + 1).trim() || null,
        lines: lines.map((line) => line.slice(2)),
      };
    }),
  };
}

function isLong({ logs }: DiagnosticsFields): boolean {
  return (
    (logs?.map((entry) => logLineOf(entry)).join("\n").length ?? 0) > 35_000
  );
}

function longestRunOf(text: string): number {
  return Math.max(0, ...(text.match(/`+/gu) ?? []).map((run) => run.length));
}

function observationsOf(fields: DiagnosticsFields): Observation[] {
  const logs = sectionWith(
    "Logs",
    fields.logs?.map((entry) => logLineOf(entry)) ?? null,
  );
  const longest = longestRunOf(JSON.stringify(fields));
  return [
    { checkpoint: "sections", value: sectionsOf(fields) },
    {
      checkpoint: "block",
      value: {
        fence: "`".repeat(Math.max(3, longest + 1)),
        isClosedAtTheEnd: true,
      },
    },
    {
      checkpoint: "logs",
      value: isLong(fields)
        ? { isShort: true, areTheFirst: true, isCut: true }
        : logs,
    },
  ];
}

function driverWith(
  render: (fields: DiagnosticsFields) => string,
): Driver<History> {
  return (inputs, observe) => {
    for (const fields of inputs) {
      const text = render(fields);
      const { fence, sections } = parsed(text);
      const logs = sections.at(-1);
      observe("sections", sections.slice(0, -1));
      observe("block", {
        fence,
        isClosedAtTheEnd: text.endsWith(`\n${fence}\n`),
      });
      const all = fields.logs?.map((entry) => logLineOf(entry)) ?? [];
      const kept = logs?.lines ?? [];
      observe(
        "logs",
        isLong(fields)
          ? {
              isShort: text.length < LONGEST,
              areTheFirst:
                kept.length > 0 &&
                kept.every((line, index) => line === all[index]),
              isCut: kept.length < all.length,
            }
          : logs,
      );
    }
  };
}

function textOf(fields: DiagnosticsFields): string {
  return new DiagnosticsVO(fields).text;
}

const LOG: LogEntry = {
  at: AT,
  level: "error",
  service: "host",
  message: "rpc call failed",
  procedure: null,
  requestId: null,
  errorType: null,
  errorCode: null,
  details: {},
};
const FULL_LOG: LogEntry = {
  ...LOG,
  procedure: "task.list",
  requestId: "r-1",
  errorType: "TypeError",
  errorCode: "TASK_LOST",
  details: { code: "1", signal: "SIGKILL" },
};
const VERSIONS = {
  app: "0.3.0",
  channel: "beta",
  os: "macOS 15.1",
  machine: "8 cores, 16 GB",
  agents: [
    { label: "Claude Code", version: "2.4.1" },
    { label: "Codex", version: "not found" },
  ],
  server: "0.2.0",
};
const EMPTY: DiagnosticsFields = {
  versions: null,
  screen: "/tasks/$taskId",
  failure: null,
  session: null,
  environment: null,
  actions: null,
  logs: null,
};
const FAILURE = { code: "TASK_LOST", requestId: null, procedure: null, at: AT };
const EVENT = { at: AT, event: "PreToolUse", status: "working" };
const ACTION = { at: AT, kind: "action", name: "task.create" };

const FAILURES = [
  null,
  FAILURE,
  { ...FAILURE, requestId: "r-1", procedure: "task.list" },
];
const SESSIONS: DiagnosticsFields["session"][] = [
  null,
  "not-on-screen",
  [],
  [EVENT, { ...EVENT, status: "unread" }],
];
const ENVIRONMENTS = [null, [], ["CLAUDE_CONFIG_DIR", "PATH"]];
const ACTIONS: DiagnosticsFields["actions"][] = [
  null,
  "left-out",
  [],
  [ACTION, ACTION],
];
const LOGS: DiagnosticsFields["logs"][] = [
  null,
  [],
  [LOG],
  [FULL_LOG, { ...LOG, errorCode: "TASK_LOST" }],
  [{ ...LOG, message: "a ``` fence" }],
  [{ ...LOG, message: "a ` and a ````` fence" }, LOG],
];

const EVERY_TEXT: DiagnosticsFields[] = FAILURES.flatMap((failure) =>
  SESSIONS.flatMap((session) =>
    ENVIRONMENTS.flatMap((environment) =>
      ACTIONS.flatMap((actions) =>
        LOGS.map((logs) => ({
          ...EMPTY,
          versions: logs === null ? null : VERSIONS,
          failure,
          session,
          environment,
          actions,
          logs,
        })),
      ),
    ),
  ),
);

const word = fc.stringMatching(/^[a-z`][a-z` ]{0,20}[a-z`]$/u);
const log: fc.Arbitrary<LogEntry> = fc.record({
  at: fc.constant(AT),
  level: fc.constantFrom("info", "error"),
  service: fc.constantFrom("host", "app"),
  message: word,
  procedure: fc.option(word),
  requestId: fc.option(word),
  errorType: fc.option(word),
  errorCode: fc.option(word),
  details: fc.constantFrom<Record<string, string>[]>({}, { exit: "1" }),
});

const ORACLE: Oracle<History> = {
  name: "diagnostics",
  owns: [
    "packages/core/src/modules/problem-report/domain/diagnostics/diagnostics.vo.ts",
  ],
  laws: LAWS,
  limits:
    "The exact length at which log lines are dropped is not observed: the glossary says 40,000 characters and the spec under 41,000. No value holds a line break, as the log digest gives none.",
  checkpoints: {
    sections: "tells-each-section",
    block: "stays-one-code-block",
    logs: "drops-the-last-log-lines",
  },
  histories: fc
    .record({
      versions: fc.option(fc.constant(VERSIONS)),
      screen: word,
      failure: fc.constantFrom(...FAILURES),
      session: fc.constantFrom(...SESSIONS),
      environment: fc.option(fc.array(word, { maxLength: 4 })),
      actions: fc.constantFrom(...ACTIONS),
      logs: fc.option(fc.array(log, { maxLength: 8 })),
    })
    .map((fields) => [fields]),
  constructed: {
    "every chosen text": EVERY_TEXT,
    "more log lines than an issue holds": [120, 400].map((size) => ({
      ...EMPTY,
      versions: VERSIONS,
      logs: Array.from({ length: 1000 }, (_log, index) => ({
        ...LOG,
        message: `${index} ${"x".repeat(size)}`,
      })),
    })),
  },
  model: (inputs) => inputs.flatMap((fields) => observationsOf(fields)),
  driver: driverWith(textOf),
  reach: {
    states: ["whole", "cut", "a fence inside"],
    classify: (inputs) =>
      inputs.flatMap((fields) => [
        isLong(fields) ? "cut" : "whole",
        ...(longestRunOf(JSON.stringify(fields)) >= 3
          ? ["a fence inside"]
          : []),
      ]),
  },
  calibrations: [
    {
      name: "a section missing without a word",
      laws: ["tells-each-section"],
      driver: driverWith((fields) =>
        textOf(fields).replace("Environment: not available\n\n", ""),
      ),
    },
    {
      name: "a fence of three backticks always",
      laws: ["stays-one-code-block"],
      driver: driverWith((fields) =>
        textOf(fields).replace(/^`+/u, "```").replace(/`+\n$/u, "```\n"),
      ),
    },
    {
      name: "the first log lines dropped instead of the last",
      laws: ["drops-the-last-log-lines"],
      driver: driverWith((fields) =>
        textOf({ ...fields, logs: fields.logs?.toReversed() ?? null }),
      ),
    },
  ],
};

oracleSuite(ORACLE);
