import type { ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";

import type {
  ProcessSignal,
  SignalTarget,
} from "@repo/core/libs/process/process-tree";
import { NodeShellEnvironmentAdapter } from "@repo/core/modules/shell-environment/adapters/shell-environment/node-shell-environment.adapter";
import {
  type Driver,
  type Law,
  type Observation,
  type Oracle,
  oracleSuite,
} from "@repo/core/test-utils/oracle";
import { exhaustiveSuite } from "@repo/core/test-utils/oracle-exhaustive-suite";
import * as fc from "fast-check";
import { vi } from "vitest";

interface History {
  noise: string;
  answer: "a PATH" | "no PATH" | null;
  answersAt: number;
  pieces: number;
  exitsAt: number | null;
  isOutputHeld: boolean;
  abortedAt: number | null;
  isDeafToTerm: boolean;
}

type Watch = (shell: FakeShell) => void;

const SHELL_PID = 6001;

class FakeShell extends EventEmitter {
  public readonly pid = SHELL_PID;
  public readonly stdout = new PassThrough();
  public readonly stderr = new PassThrough();
  public readonly signals: string[] = [];
  public hasExited = false;
  public isDeafToTerm = false;
  public isOutputHeld = false;

  public unref(): void {}

  public exit(signal: ProcessSignal | null): void {
    if (this.hasExited) return;
    this.hasExited = true;
    this.emit("exit", signal === null ? 3 : null, signal);
    if (!this.isOutputHeld) this.emit("close");
  }

  public receive(target: SignalTarget, signal: ProcessSignal): void {
    if (this.hasExited) {
      if ("pid" in target) this.signals.push(`${signal} reused pid`);
      return;
    }
    this.signals.push(`${signal} ${"pid" in target ? "shell" : "group"}`);
    if (signal === "SIGKILL" || !this.isDeafToTerm) this.exit(signal);
  }
}

const system = vi.hoisted(() => ({
  shell: null as FakeShell | null,
  command: "",
}));

vi.mock("node:child_process", () => ({
  spawn: (_shell: string, args: readonly string[]) => {
    system.command = args.at(-1) ?? "";
    return system.shell as unknown as ChildProcess;
  },
}));

vi.mock("node:timers/promises", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:timers/promises")>()),
  setTimeout: (ms: number) =>
    new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, ms);
    }),
}));

vi.mock("@repo/core/libs/process/process-signal", () => ({
  sendSignal: (target: SignalTarget, signal: ProcessSignal) => {
    system.shell?.receive(target, signal);
    return "sent";
  },
}));

const LAWS: Law[] = [
  {
    id: "the-first-end-decides",
    statement:
      "a read gives the environment as soon as both marks are out, whatever is printed around them and however it arrives, and otherwise why there is none: no usable PATH, an exit without output, the time out or the stop",
    authority:
      'ADR-0008: "Nothing else in the output counts, and output is read before the exit code"; shell-environment GLOSSARY "Read attempt": "kept with its reason when it fails"',
  },
  {
    id: "no-shell-outlives-its-read",
    statement:
      "a shell that did not answer is asked to stop with its group, then killed; one that answered has a while to end, then only it is killed, never a program that took its pid, so what a .zshrc started lives on",
    authority:
      'ADR-0008: "On a timeout the group gets SIGTERM, then SIGKILL 1 s later", "tracking it would adopt the daemons a .zshrc starts"; node-shell-environment.adapter.spec.ts: "does not wait for or kill a daemon started by the .zshrc"',
  },
];

const TIMEOUT_MS = 1000;
const GRACE_MS = 105;
const LINGER_MS = 503;
const DRAIN_MS = 51;
const OVER_MS = 5000;
const ENVIRONMENTS = {
  "a PATH": "PATH=/custom/bin\0TOKEN=a=b\0",
  "no PATH": "TOKEN=a=b\0PATH=\0",
};

const histories: fc.Arbitrary<History> = fc.record({
  noise: fc.constantFrom("", "Welcome\n", "PATH=/evil\0"),
  answer: fc.constantFrom("a PATH", "no PATH", null),
  answersAt: fc.constantFrom(10, 400, 1300),
  pieces: fc.integer({ min: 1, max: 5 }),
  exitsAt: fc.constantFrom(null, 20, 420, 700, 1320),
  isOutputHeld: fc.boolean(),
  abortedAt: fc.constantFrom(null, null, 0, 30, 440),
  isDeafToTerm: fc.boolean(),
});

interface Expected {
  result: unknown;
  signals: string[];
}

function expectedOf(history: History): Expected {
  const { answer, answersAt, abortedAt, isDeafToTerm, isOutputHeld } = history;
  if (abortedAt === 0) return { result: "stopped", signals: [] };
  const exitsAt = history.exitsAt ?? Number.POSITIVE_INFINITY;
  const ends = [
    {
      at:
        answer !== null && answersAt < exitsAt
          ? answersAt
          : Number.POSITIVE_INFINITY,
      result:
        answer === "a PATH" ? { PATH: "/custom/bin", TOKEN: "a=b" } : "no-path",
      isAnswer: true,
      isStop: false,
    },
    {
      at: exitsAt + (isOutputHeld ? DRAIN_MS : 0),
      result: "exited-without-output",
      isAnswer: false,
      isStop: false,
    },
    {
      at: abortedAt ?? Number.POSITIVE_INFINITY,
      result: "stopped",
      isAnswer: false,
      isStop: true,
    },
    { at: TIMEOUT_MS, result: "timed-out", isAnswer: false, isStop: true },
  ].toSorted((a, b) => a.at - b.at);
  const [first] = ends;
  if (first === undefined) return { result: null, signals: [] };
  if (first.isAnswer) {
    return {
      result: first.result,
      signals: exitsAt > first.at + LINGER_MS ? ["SIGKILL shell"] : [],
    };
  }
  if (!first.isStop || exitsAt < first.at) {
    return { result: first.result, signals: [] };
  }
  const isKilled = isDeafToTerm && exitsAt > first.at + GRACE_MS;
  return {
    result: first.result,
    signals: ["SIGTERM group", ...(isKilled ? ["SIGKILL group"] : [])],
  };
}

function printOn(shell: FakeShell, { noise, answer, pieces }: History): void {
  const mark = /printf %s ([0-9a-f]+)/u.exec(system.command)?.[1] ?? "";
  if (answer === null) {
    shell.stdout.write(`${noise}${mark}`);
    return;
  }
  const text = `${noise}${mark}${ENVIRONMENTS[answer]}${mark}bye`;
  const size = Math.ceil(text.length / pieces);
  for (let at = 0; at < text.length; at += size) {
    shell.stdout.write(text.slice(at, at + size));
  }
}

function driverWith(watch: Watch): Driver<History> {
  return async (history, observe) => {
    vi.useFakeTimers();
    const shell = new FakeShell();
    const isGroupAlive = vi.spyOn(process, "kill").mockImplementation(() => {
      if (shell.hasExited) throw new Error("ESRCH");
      return true;
    });
    try {
      shell.isDeafToTerm = history.isDeafToTerm;
      shell.isOutputHeld = history.isOutputHeld;
      system.shell = shell;
      watch(shell);
      const abort = new AbortController();
      if (history.abortedAt === 0) abort.abort();
      const reading = new NodeShellEnvironmentAdapter({
        launchEnv: { HOME: "/", SHELL: "/bin/sh", PATH: "/usr/bin" },
        lastResortShell: "/bin/sh",
        killGraceMs: GRACE_MS,
        lingerMs: LINGER_MS,
        drainMs: DRAIN_MS,
      }).read({
        mode: "interactive",
        timeoutMs: TIMEOUT_MS,
        signal: abort.signal,
      });
      setTimeout(() => {
        if (!shell.hasExited) printOn(shell, history);
      }, history.answersAt);
      if (history.exitsAt !== null) {
        setTimeout(() => {
          shell.exit(null);
        }, history.exitsAt);
      }
      if (history.abortedAt !== null) {
        setTimeout(() => {
          abort.abort();
        }, history.abortedAt);
      }
      await vi.advanceTimersByTimeAsync(OVER_MS);
      const result = await reading;
      observe("result", result.ok ? result.env : result.reason);
      observe("signals", shell.signals);
    } finally {
      isGroupAlive.mockRestore();
      vi.useRealTimers();
    }
  };
}

const ANSWERED: History = {
  noise: "Welcome\n",
  answer: "a PATH",
  answersAt: 10,
  pieces: 3,
  exitsAt: 20,
  isOutputHeld: false,
  abortedAt: null,
  isDeafToTerm: false,
};

const ORACLE: Oracle<History> = {
  name: "login shell read",
  owns: [
    "packages/core/src/modules/shell-environment/adapters/shell-environment/node-shell-environment.adapter.ts",
  ],
  laws: LAWS,
  limits:
    "The shell, its signals and the clock are fakes: what a real shell does is node-shell-environment.adapter.spec.ts's to prove. A signal to the group of a shell already gone is not observed.",
  checkpoints: {
    result: "the-first-end-decides",
    signals: "no-shell-outlives-its-read",
  },
  histories,
  constructed: {
    "a shell that answers and ends": ANSWERED,
    "a shell that answers and never ends": { ...ANSWERED, exitsAt: null },
    "a shell that gives no PATH and never ends": {
      ...ANSWERED,
      answer: "no PATH",
      exitsAt: null,
    },
    "a silent shell deaf to the polite stop": {
      ...ANSWERED,
      answer: null,
      exitsAt: null,
      isDeafToTerm: true,
    },
  },
  model: (history): Observation[] => {
    const { result, signals } = expectedOf(history);
    return [
      { checkpoint: "result", value: result },
      { checkpoint: "signals", value: signals },
    ];
  },
  driver: driverWith(() => {}),
  reach: {
    states: [
      "an environment",
      "no-path",
      "exited-without-output",
      "stopped",
      "timed-out",
      "a shell killed",
    ],
    classify: (history) => {
      const { result, signals } = expectedOf(history);
      return [
        typeof result === "string" ? result : "an environment",
        ...(signals.some((signal) => signal.startsWith("SIGKILL"))
          ? ["a shell killed"]
          : []),
      ];
    },
  },
  calibrations: [
    {
      name: "whose output is lost",
      laws: ["the-first-end-decides"],
      driver: driverWith((shell) => {
        shell.stdout.write = () => true;
      }),
    },
    {
      name: "that never hears a signal",
      laws: ["no-shell-outlives-its-read"],
      driver: driverWith((shell) => {
        shell.receive = () => {};
      }),
    },
  ],
};

oracleSuite(ORACLE);

interface Choice {
  place: number;
  change: Partial<History>;
}

const CHOICES: readonly Readonly<Record<string, Partial<History>>>[] = [
  { "no noise": { noise: "" }, "a PATH as noise": { noise: "PATH=/evil\0" } },
  { "answers no PATH": { answer: "no PATH" }, silent: { answer: null } },
  { "answers at 400": { answersAt: 400 }, "at 1300": { answersAt: 1300 } },
  {
    "in one piece": { pieces: 1 },
    "in 2 pieces": { pieces: 2 },
    "in 4 pieces": { pieces: 4 },
    "in 5 pieces": { pieces: 5 },
  },
  {
    "never ends": { exitsAt: null },
    "ends at 420": { exitsAt: 420 },
    "ends at 700": { exitsAt: 700 },
    "ends at 1320": { exitsAt: 1320 },
  },
  { "its output held": { isOutputHeld: true } },
  {
    "stopped before it starts": { abortedAt: 0 },
    "stopped at 30": { abortedAt: 30 },
    "stopped at 440": { abortedAt: 440 },
  },
  { "deaf to the polite stop": { isDeafToTerm: true } },
];

exhaustiveSuite<History, History, Choice>(ORACLE, {
  starts: { "a shell that answers and ends": ANSWERED },
  actions: Object.fromEntries(
    CHOICES.flatMap((options, place) =>
      Object.entries(options).map(([name, change]) => [
        name,
        { place, change },
      ]),
    ),
  ),
  history: ({ start, actions }) =>
    actions.reduce<History>(
      (history, { change }) => ({ ...history, ...change }),
      start,
    ),
  admissible: ({ actions }) =>
    actions.every(
      ({ place }, index) =>
        index === 0 || place > (actions[index - 1]?.place ?? place),
    ),
  state: null,
});
