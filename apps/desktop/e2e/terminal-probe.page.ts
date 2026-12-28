import { exceptionCodeOf } from "@repo/sdk/electron-client";
import {
  attachTerminal,
  openTerminal,
  type TerminalExit,
  type TerminalHandle,
} from "@repo/sdk/terminal-channel";

import { connectProbe } from "./probe-connection.page.js";

type ProbedTerminal = {
  handle: TerminalHandle;
  output: string;
  snapshots: string[];
  exit: TerminalExit | null;
  lost: boolean;
  waiters: { text: string; resolve: () => void }[];
};

export type TerminalSnapshot = {
  output: string;
  snapshots: string[];
  exit: TerminalExit | null;
  lost: boolean;
};

export type FloodReading = {
  received: number;
  records: number;
  broken: string | null;
  exit: TerminalExit | null;
  receivedAtExit: number | null;
};

export type InterruptReading = {
  received: number;
  stoppedAfterMs: number | null;
  charsAfterInterrupt: number | null;
  afterStop: string;
};

type ProbedInterrupt = InterruptReading & {
  handle: TerminalHandle;
  parseCharsPerMs: number | null;
  parsed: number;
  parsedBy: number;
  tail: string;
  interruptedAt: number | null;
  parsedAtInterrupt: number;
};

type ProbedFlood = FloodReading & {
  handle: TerminalHandle;
  acknowledging: boolean;
  acknowledged: number;
  carry: string;
};

export type TerminalProbe = {
  open(): Promise<string>;
  refusalToOpen(): Promise<string | null>;
  refusalToOpenShell(taskId: string): Promise<string | null>;
  attach(terminalId: string): Promise<string | null>;
  openFlood(acknowledging: boolean): Promise<string>;
  readFlood(terminalId: string): FloodReading;
  acknowledgeFlood(terminalId: string): void;
  openInterruptible(parseCharsPerMs: number | null): Promise<string>;
  interrupt(terminalId: string): void;
  readInterrupt(terminalId: string): InterruptReading;
  input(terminalId: string, text: string): void;
  setVisible(terminalId: string, visible: boolean): void;
  read(terminalId: string): TerminalSnapshot;
  close(terminalId: string): Promise<void>;
  echoLatencies(terminalId: string, count: number): Promise<number[]>;
  watchScreenEcho(): void;
  screenEchoLatency(): Promise<number>;
  pingHost(): Promise<number>;
};

const ECHO_GAP_MS = 20;
const FLOOD_RECORD_CHARS = 32;
const FLOOD_SEQUENCE_DIGITS = 10;
const STOPPED_MARKER = "stopped-by-ctrl-c";
const CTRL_C = "\u0003";
const TERMINAL_SCREEN = ".xterm-accessibility-tree";

const connection = connectProbe();
const terminals = new Map<string, ProbedTerminal>();
const floods = new Map<string, ProbedFlood>();
const interrupts = new Map<string, ProbedInterrupt>();
let echoRounds = 0;
let screenEcho: Promise<number> | null = null;

function find(terminalId: string): ProbedTerminal {
  const terminal = terminals.get(terminalId);
  if (terminal === undefined) {
    throw new Error(`no terminal ${terminalId}`);
  }
  return terminal;
}

function track(handle: TerminalHandle): string {
  const terminal: ProbedTerminal = {
    handle,
    output: "",
    snapshots: [],
    exit: null,
    lost: false,
    waiters: [],
  };
  handle.onOutput((text) => {
    terminal.output += text;
    terminal.waiters = terminal.waiters.filter((waiter) => {
      if (!terminal.output.includes(waiter.text)) {
        return true;
      }
      waiter.resolve();
      return false;
    });
  });
  handle.onSnapshot((snapshot) => {
    terminal.snapshots.push(snapshot);
  });
  handle.onExit((exit) => {
    terminal.exit = exit;
  });
  handle.onLost(() => {
    terminal.lost = true;
  });
  terminals.set(handle.terminalId, terminal);
  return handle.terminalId;
}

async function open(): Promise<string> {
  return track(
    await openTerminal(connection, {
      program: "agent",
      cols: 100,
      rows: 30,
      cwd: null,
    }),
  );
}

async function refusalToOpen(): Promise<string | null> {
  try {
    await open();
    return null;
  } catch (error) {
    return exceptionCodeOf(error) ?? String(error);
  }
}

async function refusalToOpenShell(taskId: string): Promise<string | null> {
  try {
    track(
      await openTerminal(connection, {
        program: "shell",
        taskId,
        cols: 100,
        rows: 30,
        cwd: null,
      }),
    );
    return null;
  } catch (error) {
    return exceptionCodeOf(error) ?? String(error);
  }
}

async function attach(terminalId: string): Promise<string | null> {
  try {
    track(await attachTerminal(connection, terminalId));
    return null;
  } catch (error) {
    return exceptionCodeOf(error) ?? String(error);
  }
}

function floodRecord(sequence: number): string {
  const number = String(sequence).padStart(FLOOD_SEQUENCE_DIGITS, "0");
  return `${number.padEnd(FLOOD_RECORD_CHARS - 1, "-")}|`;
}

function checkFlood(flood: ProbedFlood, text: string): void {
  flood.received += text.length;
  const buffer = flood.carry + text;
  const whole = Math.floor(buffer.length / FLOOD_RECORD_CHARS);
  for (let index = 0; index < whole && flood.broken === null; index += 1) {
    const start = index * FLOOD_RECORD_CHARS;
    const record = buffer.slice(start, start + FLOOD_RECORD_CHARS);
    if (record !== floodRecord(flood.records)) {
      flood.broken = `record ${String(flood.records)} reads ${record}`;
    }
    flood.records += 1;
  }
  flood.carry = buffer.slice(whole * FLOOD_RECORD_CHARS);
}

function acknowledgeFlood(flood: ProbedFlood): void {
  flood.handle.acknowledge(flood.received - flood.acknowledged);
  flood.acknowledged = flood.received;
}

async function openFlood(acknowledging: boolean): Promise<string> {
  const handle = await openTerminal(connection, {
    program: "agent",
    cols: 100,
    rows: 30,
    cwd: null,
  });
  const flood: ProbedFlood = {
    handle,
    acknowledging,
    acknowledged: 0,
    carry: "",
    received: 0,
    records: 0,
    broken: null,
    exit: null,
    receivedAtExit: null,
  };
  handle.onOutput((text) => {
    checkFlood(flood, text);
    if (flood.acknowledging) {
      acknowledgeFlood(flood);
    }
  });
  handle.onExit((exit) => {
    flood.exit = exit;
    flood.receivedAtExit = flood.received;
  });
  floods.set(handle.terminalId, flood);
  return handle.terminalId;
}

function parse(probed: ProbedInterrupt, text: string): void {
  const done = () => {
    probed.parsed += text.length;
    probed.handle.acknowledge(text.length);
  };
  if (probed.parseCharsPerMs === null) {
    done();
    return;
  }
  const now = performance.now();
  probed.parsedBy =
    Math.max(now, probed.parsedBy) + text.length / probed.parseCharsPerMs;
  setTimeout(done, probed.parsedBy - now);
}

function readInterruptible(probed: ProbedInterrupt, text: string): void {
  const start = probed.received - probed.tail.length;
  probed.received += text.length;
  parse(probed, text);
  if (probed.stoppedAfterMs !== null) {
    probed.afterStop += text;
    return;
  }
  const buffer = probed.tail + text;
  const found = buffer.indexOf(STOPPED_MARKER);
  if (found === -1 || probed.interruptedAt === null) {
    probed.tail = buffer.slice(-STOPPED_MARKER.length);
    return;
  }
  probed.stoppedAfterMs =
    Math.max(performance.now(), probed.parsedBy) - probed.interruptedAt;
  probed.charsAfterInterrupt = start + found - probed.parsedAtInterrupt;
  probed.afterStop = buffer.slice(found + STOPPED_MARKER.length);
}

async function openInterruptible(
  parseCharsPerMs: number | null,
): Promise<string> {
  const handle = await openTerminal(connection, {
    program: "agent",
    cols: 100,
    rows: 30,
    cwd: null,
  });
  const probed: ProbedInterrupt = {
    handle,
    parseCharsPerMs,
    received: 0,
    parsed: 0,
    parsedBy: 0,
    tail: "",
    interruptedAt: null,
    parsedAtInterrupt: 0,
    stoppedAfterMs: null,
    charsAfterInterrupt: null,
    afterStop: "",
  };
  handle.onOutput((text) => {
    readInterruptible(probed, text);
  });
  interrupts.set(handle.terminalId, probed);
  return handle.terminalId;
}

function findInterrupt(terminalId: string): ProbedInterrupt {
  const probed = interrupts.get(terminalId);
  if (probed === undefined) {
    throw new Error(`no interruptible terminal ${terminalId}`);
  }
  return probed;
}

function findFlood(terminalId: string): ProbedFlood {
  const flood = floods.get(terminalId);
  if (flood === undefined) {
    throw new Error(`no flood ${terminalId}`);
  }
  return flood;
}

function handleOf(terminalId: string): TerminalHandle {
  return (
    floods.get(terminalId)?.handle ??
    interrupts.get(terminalId)?.handle ??
    find(terminalId).handle
  );
}

function outputContains(terminal: ProbedTerminal, text: string): Promise<void> {
  if (terminal.output.includes(text)) {
    return Promise.resolve();
  }
  const { promise, resolve } = Promise.withResolvers<void>();
  terminal.waiters.push({ text, resolve });
  return promise;
}

async function echoLatencies(
  terminalId: string,
  count: number,
): Promise<number[]> {
  const terminal = find(terminalId);
  const latencies: number[] = [];
  echoRounds += 1;
  for (let key = 0; key < count; key += 1) {
    const marker = `round${String(echoRounds)}key${String(key)}`;
    const echoed = outputContains(terminal, `echo:${marker}\r`);
    const sentAt = performance.now();
    terminal.handle.input(`${marker}\r`);
    await echoed;
    latencies.push(performance.now() - sentAt);
    await new Promise((resolve) => setTimeout(resolve, ECHO_GAP_MS));
  }
  return latencies;
}

function watchScreenEcho(): void {
  const terminalScreen = document.querySelector(TERMINAL_SCREEN);
  if (terminalScreen === null) {
    throw new Error("no terminal on the page");
  }
  const before = terminalScreen.textContent;
  const { promise, resolve } = Promise.withResolvers<number>();
  let typedAt: number | null = null;
  window.addEventListener(
    "keydown",
    () => {
      typedAt = performance.now();
    },
    { capture: true, once: true },
  );
  const observer = new MutationObserver(() => {
    if (typedAt !== null && terminalScreen.textContent !== before) {
      observer.disconnect();
      resolve(performance.now() - typedAt);
    }
  });
  observer.observe(terminalScreen, {
    subtree: true,
    childList: true,
    characterData: true,
  });
  screenEcho = promise;
}

function screenEchoLatency(): Promise<number> {
  if (screenEcho === null) {
    throw new Error("no screen echo is watched");
  }
  return screenEcho;
}

async function pingHost(): Promise<number> {
  const sentAt = performance.now();
  await connection.client.system.info();
  return performance.now() - sentAt;
}

const probe: TerminalProbe = {
  open,
  refusalToOpen,
  refusalToOpenShell,
  attach,
  openFlood,
  readFlood: (terminalId) => {
    const { received, records, broken, exit, receivedAtExit } =
      findFlood(terminalId);
    return { received, records, broken, exit, receivedAtExit };
  },
  acknowledgeFlood: (terminalId) => {
    const flood = findFlood(terminalId);
    flood.acknowledging = true;
    acknowledgeFlood(flood);
  },
  openInterruptible,
  interrupt: (terminalId) => {
    const probed = findInterrupt(terminalId);
    probed.tail = "";
    probed.interruptedAt = performance.now();
    probed.parsedAtInterrupt = probed.parsed;
    probed.handle.input(CTRL_C);
  },
  readInterrupt: (terminalId) => {
    const { received, stoppedAfterMs, charsAfterInterrupt, afterStop } =
      findInterrupt(terminalId);
    return { received, stoppedAfterMs, charsAfterInterrupt, afterStop };
  },
  input: (terminalId, text) => {
    handleOf(terminalId).input(text);
  },
  setVisible: (terminalId, visible) => {
    handleOf(terminalId).setVisible(visible);
  },
  read: (terminalId) => {
    const { output, snapshots, exit, lost } = find(terminalId);
    return { output, snapshots, exit, lost };
  },
  close: (terminalId) => handleOf(terminalId).close(),
  echoLatencies,
  watchScreenEcho,
  screenEchoLatency,
  pingHost,
};

Reflect.set(globalThis, "terminalProbe", probe);
