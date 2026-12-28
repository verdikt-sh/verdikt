import {
  type ChildProcess,
  spawn,
  type SpawnOptions,
} from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

type FloodOptions = {
  bytes: number;
  from?: number;
  done?: (written: number) => void;
};

const [roleArgument, stateArgument, ...kinds] = process.argv.slice(2);
if (roleArgument === undefined || stateArgument === undefined) {
  throw new Error("usage: fake-agent <role> <state file> [kinds...]");
}
const role = roleArgument;
const stateFile = stateArgument;
const self = fileURLToPath(import.meta.url);
const HOUR_MS = 3_600_000;
const PTY_EXIT_CODE = 3;
const PTY_EXIT_AFTER_MS = 200;
const FLOOD_RECORD_CHARS = 32;
const FLOOD_SEQUENCE_DIGITS = 10;
const FLOOD_RECORDS_PER_WRITE = 2048;
const BURST_PAUSE_MS = 500;
const LINES_COMMAND = /^lines (\d+)$/;
const FLOOD_COMMAND = /^flood (\d+)$/;
const FLOOD_WHEN_COMMAND = /^flood-when (\d+) (.+)$/;
const FLOOD_WHEN_POLL_MS = 100;
const LATER_COMMAND = /^later (\d+) (\S+)$/;
const FAIL_LATER_COMMAND = /^fail-later (\d+)$/;
const LINK_COMMAND = /^link (\S+)$/;
const HOOK_COMMAND = /^hook ([A-Za-z]+)(?: (.+))?$/;
const HOOK_BIG_COMMAND = /^hook-big ([A-Za-z]+) (\d+)$/;
const HOOK_FLOOD_COMMAND = /^hook-flood (\d+) (\d+)$/;
const HOOK_LATER_COMMAND = /^hook-later (\d+) ([A-Za-z]+)$/;
const HEADER_VARIABLE = /\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?/g;
const CRASH_EXIT_CODE = 1;
const PLAIN_COMMAND = /^plain (\S+)$/;
const WRITE_COMMAND = /^write (\S+)$/;
const TOOL_WRITE_COMMAND = /^tool-write (\S+)$/;
const COPY_COMMAND = /^copy (.+)$/;
const WORKFLOW_START_COMMAND = /^workflow-start (\S+) (\S+)$/;
const WORKFLOW_AGENT_DONE_COMMAND = /^workflow-agent-done (\S+) (\S+)$/;
const WORKFLOW_END_COMMAND = /^workflow-end (\S+)(?: (.+))?$/;
const WORKFLOW_SCRIPT_PATH = /scriptPath "([^"]+)"/;
const STEP_DONE_MARKER = "<verdikt-step-done/>";
const SHELL_COMMAND = /^shell (.+)$/;
const CLIPBOARD_READ_MS = 500;
const BACKGROUND_READ_MS = 2000;
const clipboardRead: { answer: string[] | null } = { answer: null };
const STATUS_COMMAND = /^status (working|blocked|done|idle)$/;
const STATUS_SUBAGENT_COMMAND = /^status-subagent (\S+)$/;
const STATUS_PROBE = "\u001B[>0q\u001B[?u\u001B]7501;?\u0007\u001B[c";
const STATUS_ANSWER = "\u001B]7501;?:states=";
const DEVICE_ATTRIBUTES_OPENING = "\u001B[?";
const DEVICE_ATTRIBUTES_ANSWER = /^[\d;]*c/;
const STATUS_PROBE_MS = 2000;
const statusProbe: {
  input: string | null;
  answered: boolean;
  timer: NodeJS.Timeout | null;
} = { input: null, answered: false, timer: null };
const LINK_TEXT = "open-the-link";
const BRACKETED_COMMAND = "bracketed";
const BRACKETED_PASTE_ON = "\u001B[?2004h";
const PASTE_OPENS = "\u001B[200~";
const PASTE_CLOSES = "\u001B[201~";
const MOUSE_COMMAND = "mouse-reports";
const MOUSE_CLICKS_ON = "\u001B[?1000h\u001B[?1006h";
const MOUSE_REPORTS_ON = `\u001B[?1049h${MOUSE_CLICKS_ON}`;
const FULL_SCREEN_ON =
  "\u001B[?1049h\u001B[2J\u001B[H\u001B[?1004h\u001B[?2004h\u001B[?1000h\u001B[?1006h";
const FULL_SCREEN_OFF =
  "\u001B[?1006l\u001B[?1000l\u001B[?25h\u001B[?1004l\u001B[?1049l\u001B[?2004l";
const FULL_SCREEN_ANSWER = "the answer of the fake claude";
const EXIT_LINES_AFTER_MS = 250;
const END_HOOK_AFTER_MS = 600;
const END_AFTER_HOOK_MS = 250;
const END_POLL_MS = 20;
const HANGUP_EXIT_CODE = 129;
const TERMINATED_EXIT_CODE = 143;
const LINE_DIGITS = 6;
const YES_LINES_PER_WRITE = 4096;
const STOPPED_MARKER = "stopped-by-ctrl-c";

function report(name: string, pid: number | undefined = process.pid): void {
  appendFileSync(stateFile, `${JSON.stringify({ name, pid })}\n`);
}

function child(name: string, options: SpawnOptions = {}): ChildProcess {
  return spawn(process.execPath, [self, name, stateFile], {
    stdio: "ignore",
    ...options,
  });
}

function sleeper(name: string, options: SpawnOptions = {}): ChildProcess {
  const started = spawn("/bin/sleep", ["3600"], {
    stdio: "ignore",
    ...options,
  });
  report(name, started.pid);
  return started;
}

const CASES: Record<string, () => ChildProcess> = {
  normal: () => sleeper("normal"),
  group: () => child("leaf-group", { detached: false }),
  detached: () => child("leaf-detached", { detached: true }),
  "detached-apple": () => sleeper("detached-apple", { detached: true }),
  stubborn: () => child("leaf-stubborn", { detached: true }),
  "double-fork": () => child("double-fork", { detached: true }),
};

function floodRecord(sequence: number): string {
  const number = String(sequence).padStart(FLOOD_SEQUENCE_DIGITS, "0");
  return number.padEnd(FLOOD_RECORD_CHARS - 1, "-") + "|";
}

function flood({ bytes, from = 0, done = () => {} }: FloodOptions): void {
  const records = from + Math.floor(bytes / FLOOD_RECORD_CHARS);
  let next = from;
  const writeNext = (): void => {
    if (next >= records) {
      done(next);
      return;
    }
    const last = Math.min(records, next + FLOOD_RECORDS_PER_WRITE);
    let chunk = "";
    for (let sequence = next; sequence < last; sequence += 1) {
      chunk += floodRecord(sequence);
    }
    next = last;
    process.stdout.write(chunk, () => {
      appendFileSync(
        stateFile,
        `${JSON.stringify({ name: "flood", pid: process.pid, written: next * FLOOD_RECORD_CHARS })}\n`,
      );
      writeNext();
    });
  };
  writeNext();
}

function floodWhen(path: string, bytes: number): void {
  const timer = setInterval(() => {
    if (existsSync(path)) {
      clearInterval(timer);
      flood({ bytes });
    }
  }, FLOOD_WHEN_POLL_MS);
}

function exitWith(code: number): void {
  process.exit(code);
}

function exitAsPty(): void {
  exitWith(PTY_EXIT_CODE);
}

function writeLines(count: number): void {
  let text = "";
  for (let line = 1; line <= count; line += 1) {
    text += `line ${String(line).padStart(LINE_DIGITS, "0")}\r\n`;
  }
  process.stdout.write(text, () => {
    appendFileSync(
      stateFile,
      `${JSON.stringify({ name: "lines", pid: process.pid, written: count })}\n`,
    );
  });
}

function writeLater(delayMs: number, text: string): void {
  setTimeout(() => {
    process.stdout.write(`later:${text}\r\n`, () => {
      appendFileSync(
        stateFile,
        `${JSON.stringify({ name: "later", pid: process.pid, written: 1 })}\n`,
      );
    });
  }, delayMs);
}

function failLater(delayMs: number): void {
  setTimeout(() => {
    process.stdout.write("exiting\r\n", () => {
      appendFileSync(
        stateFile,
        `${JSON.stringify({ name: "fail-later", pid: process.pid, written: 1 })}\n`,
      );
      exitAsPty();
    });
  }, delayMs);
}

function burstThenExit(bytes: number, tailBytes: number): void {
  flood({
    bytes,
    done: (written) => {
      setTimeout(() => {
        flood({ bytes: tailBytes, from: written, done: exitAsPty });
      }, BURST_PAUSE_MS);
    },
  });
}

function yesUntilInterrupted(): void {
  const chunk = "y\r\n".repeat(YES_LINES_PER_WRITE);
  let interrupted = false;
  process.on("SIGINT", () => {
    if (interrupted) {
      return;
    }
    interrupted = true;
    process.stdout.write(`\r\n${STOPPED_MARKER}\r\n`);
  });
  const writeNext = (): void => {
    if (!interrupted) {
      process.stdout.write(chunk, () => setImmediate(writeNext));
    }
  };
  writeNext();
}

type HookHandler = {
  url: string;
  headers: Record<string, string>;
  allowedEnvVars: string[];
};

function flagValue(flag: string): string | null {
  const at = kinds.indexOf(flag);
  return at === -1 ? null : (kinds[at + 1] ?? null);
}

function conversationId(): string | null {
  return flagValue("--session-id") ?? flagValue("--resume");
}

function conversationFile(): string | null {
  const id = conversationId();
  if (process.env.FAKE_AGENT_CONVERSATION !== "keep" || id === null) {
    return null;
  }
  const configured = process.env.CLAUDE_CONFIG_DIR ?? "";
  const config =
    configured === ""
      ? join(process.env.HOME ?? homedir(), ".claude")
      : configured;
  const project = process.cwd().replaceAll(/[^a-zA-Z0-9]/gu, "-");
  return join(config, "projects", project, `${id}.jsonl`);
}

function keepConversation(): boolean {
  const file = conversationFile();
  if (file === null) {
    return true;
  }
  const id = conversationId() ?? "";
  if (flagValue("--resume") !== null) {
    if (!existsSync(file)) {
      process.stdout.write(
        `No conversation found with session ID: ${id}\r\n`,
        () => {
          exitWith(1);
        },
      );
      return false;
    }
    appendFileSync(file, `${JSON.stringify({ type: "resumed" })}\n`);
    return true;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify({ type: "user", sessionId: id })}\n`);
  const results = join(dirname(file), id, "tool-results");
  mkdirSync(results, { recursive: true });
  writeFileSync(join(results, "fake.txt"), "a fake tool result\n");
  return true;
}

function hookHandler(event: string): HookHandler | null {
  const settings = flagValue("--settings");
  if (settings === null) {
    return null;
  }
  const parsed: unknown = JSON.parse(settings);
  const matchers: unknown = Reflect.get(
    Object(Reflect.get(Object(parsed), "hooks")),
    event,
  );
  const handler: unknown = Array.isArray(matchers)
    ? Reflect.get(Object(Reflect.get(Object(matchers[0]), "hooks")), 0)
    : null;
  const url: unknown = Reflect.get(Object(handler), "url");
  if (typeof url !== "string") {
    return null;
  }
  const headers: unknown = Reflect.get(Object(handler), "headers");
  const allowed: unknown = Reflect.get(Object(handler), "allowedEnvVars");
  return {
    url,
    headers: Object.fromEntries(
      Object.entries(Object(headers)).map(([name, value]) => [
        name,
        String(value),
      ]),
    ),
    allowedEnvVars: Array.isArray(allowed) ? allowed.map(String) : [],
  };
}

function interpolated(value: string, allowed: readonly string[]): string {
  return value.replaceAll(HEADER_VARIABLE, (_match, name: string) =>
    allowed.includes(name) ? (process.env[name] ?? "") : "",
  );
}

async function postHook(
  event: string,
  fields: Record<string, unknown>,
): Promise<string> {
  const handler = hookHandler(event);
  if (handler === null) {
    return "none";
  }
  const headers = Object.fromEntries(
    Object.entries(handler.headers).map(([name, value]) => [
      name,
      interpolated(value, handler.allowedEnvVars),
    ]),
  );
  const file = conversationFile();
  try {
    const response = await fetch(handler.url, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({
        session_id: conversationId(),
        hook_event_name: event,
        ...(file === null ? {} : { transcript_path: file }),
        ...fields,
      }),
    });
    await response.arrayBuffer();
    return String(response.status);
  } catch {
    return "failed";
  }
}

function hook(event: string, fields: Record<string, unknown>): void {
  void postHook(event, fields).then((outcome) => {
    process.stdout.write(`hooked:${event}:${outcome}\r\n`);
  });
}

function hookLater(delayMs: number, event: string): void {
  setTimeout(() => {
    void postHook(event, {}).then((outcome) => {
      appendFileSync(
        stateFile,
        `${JSON.stringify({ name: "hook-later", pid: process.pid, event, outcome })}\n`,
      );
      process.stdout.write(`hooked:${event}:${outcome}\r\n`);
    });
  }, delayMs);
}

function padding(bytes: number): Record<string, unknown> {
  return { padding: "x".repeat(bytes) };
}

async function floodHooks(pairs: number, bytes: number): Promise<void> {
  for (let pair = 0; pair < pairs; pair += 1) {
    const tool = {
      tool_name: "Read",
      tool_use_id: `flood-${String(pair)}`,
      tool_input: padding(bytes),
    };
    await postHook("PreToolUse", tool);
    await postHook("PostToolUse", tool);
  }
  process.stdout.write(`flooded:${String(pairs)}\r\n`);
}

function typedHook(typed: string): boolean {
  const posted = HOOK_COMMAND.exec(typed);
  const big = HOOK_BIG_COMMAND.exec(typed);
  const flooding = HOOK_FLOOD_COMMAND.exec(typed);
  const later = HOOK_LATER_COMMAND.exec(typed);
  if (posted !== null) {
    const fields: unknown =
      posted[2] === undefined ? {} : JSON.parse(posted[2]);
    hook(posted[1] ?? "", Object(fields));
  } else if (big !== null) {
    hook(big[1] ?? "", padding(Number(big[2])));
  } else if (flooding !== null) {
    void floodHooks(Number(flooding[1]), Number(flooding[2]));
  } else if (later !== null) {
    hookLater(Number(later[1]), later[2] ?? "");
  } else if (typed === "crash") {
    exitWith(CRASH_EXIT_CODE);
  } else {
    return false;
  }
  return true;
}

function osc52(payload: string): string {
  return `\u001B]52;c;${payload}\u0007`;
}

function setRaw(raw: boolean): void {
  if (process.stdin.isTTY) {
    process.stdin.setRawMode(raw);
  }
}

function readClipboard(): void {
  const answer: string[] = [];
  clipboardRead.answer = answer;
  process.stdout.write(osc52("?"));
  setRaw(true);
  setTimeout(() => {
    setRaw(false);
    clipboardRead.answer = null;
    const received = answer.join("");
    process.stdout.write(
      `clipboard-answer:${received === "" ? "none" : JSON.stringify(received)}\r\n`,
    );
  }, CLIPBOARD_READ_MS);
}

function askBackground(): void {
  const answer: string[] = [];
  clipboardRead.answer = answer;
  process.stdout.write("\u001B]11;?\u0007");
  setRaw(true);
  setTimeout(() => {
    setRaw(false);
    clipboardRead.answer = null;
    appendFileSync(
      stateFile,
      `${JSON.stringify({ name: "background", pid: process.pid, answer: answer.join("") })}\n`,
    );
  }, BACKGROUND_READ_MS);
}

function clipboardCommand(input: string): boolean {
  if (clipboardRead.answer !== null) {
    clipboardRead.answer.push(input);
    return true;
  }
  const typed = input.trimEnd();
  const copy = COPY_COMMAND.exec(typed);
  if (copy !== null) {
    const words = (copy[1] ?? "").split(" ");
    const sequences = words
      .map((word) => osc52(Buffer.from(word).toString("base64")))
      .join("");
    process.stdout.write(`${sequences}copied:${String(words.length)}\r\n`);
    return true;
  }
  if (typed !== "read-clipboard") {
    return false;
  }
  readClipboard();
  return true;
}

function statusReport(fields: string): string {
  return `\u001B]7501;${fields}\u0007`;
}

function endStatusProbe(answered: boolean): void {
  if (statusProbe.timer !== null) {
    clearTimeout(statusProbe.timer);
  }
  statusProbe.timer = null;
  statusProbe.input = null;
  statusProbe.answered = answered;
  setRaw(false);
  process.stdout.write(
    `status-probe:${answered ? "answered" : "unanswered"}\r\n`,
  );
}

function probeStatus(): void {
  statusProbe.input = "";
  setRaw(true);
  process.stdout.write(STATUS_PROBE);
  statusProbe.timer = setTimeout(() => {
    endStatusProbe((statusProbe.input ?? "").includes(STATUS_ANSWER));
  }, STATUS_PROBE_MS);
}

function deviceAttributesAt(input: string): number {
  let at = input.indexOf(DEVICE_ATTRIBUTES_OPENING);
  while (at !== -1) {
    const after = input.slice(at + DEVICE_ATTRIBUTES_OPENING.length);
    if (DEVICE_ATTRIBUTES_ANSWER.test(after)) {
      return at;
    }
    at = input.indexOf(DEVICE_ATTRIBUTES_OPENING, at + 1);
  }
  return -1;
}

function statusProbeInput(input: string): boolean {
  if (statusProbe.input === null) {
    return false;
  }
  statusProbe.input += input;
  const attributes = deviceAttributesAt(statusProbe.input);
  if (attributes !== -1) {
    const answer = statusProbe.input.indexOf(STATUS_ANSWER);
    endStatusProbe(answer !== -1 && answer < attributes);
  }
  return true;
}

function bracketedCommand(typed: string): boolean {
  if (typed !== BRACKETED_COMMAND) {
    return false;
  }
  process.stdout.write(`${BRACKETED_PASTE_ON}bracketed:on\r\n`);
  return true;
}

function mouseCommand(typed: string): boolean {
  if (typed !== MOUSE_COMMAND) {
    return false;
  }
  process.stdout.write(`${MOUSE_CLICKS_ON}mouse:on\r\n`);
  return true;
}

function statusCommand(typed: string): boolean {
  const state = STATUS_COMMAND.exec(typed);
  const subagent = STATUS_SUBAGENT_COMMAND.exec(typed);
  if (state === null && subagent === null) {
    return false;
  }
  const sequences =
    state === null
      ? `${statusReport(`state=working:app=claude-code:id=${subagent?.[1] ?? ""}:title=${Buffer.from("Explore").toString("base64")}`)}${statusReport(`state=clear:id=${subagent?.[1] ?? ""}`)}`
      : statusReport(`state=${state[1] ?? ""}:app=claude-code`);
  const name = state === null ? "subagent" : (state[1] ?? "");
  process.stdout.write(
    statusProbe.answered
      ? `${sequences}status:${name}:sent\r\n`
      : `status:${name}:off\r\n`,
  );
  return true;
}

function reportArgv(): void {
  appendFileSync(
    stateFile,
    `${JSON.stringify({ name: "argv", pid: process.pid, args: kinds, cwd: process.cwd() })}\n`,
  );
}

function writeFileOf(written: string): { path: string; content: string } {
  const path = join(process.cwd(), written);
  mkdirSync(dirname(path), { recursive: true });
  const title = written.split("/").at(-1) ?? written;
  const content = `# ${title}\n\nWritten by the fake agent.\n`;
  writeFileSync(path, content);
  process.stdout.write(`written:${written}\r\n`);
  return { path, content };
}

function writeCommand(typed: string): boolean {
  const written = WRITE_COMMAND.exec(typed)?.[1];
  const toolWritten = TOOL_WRITE_COMMAND.exec(typed)?.[1];
  if (written !== undefined) {
    writeFileOf(written);
    return true;
  }
  if (toolWritten === undefined) {
    return false;
  }
  const { path, content } = writeFileOf(toolWritten);
  hook("PostToolUse", {
    tool_name: "Write",
    tool_use_id: `tool-write-${toolWritten}`,
    tool_input: { file_path: path, content },
  });
  return true;
}

function workflowFolder(): string {
  const file = conversationFile();
  const id = conversationId() ?? "";
  return file === null ? join(process.cwd(), id) : join(dirname(file), id);
}

function journalOf(runId: string): string {
  const folder = join(workflowFolder(), "subagents", "workflows", runId);
  mkdirSync(folder, { recursive: true });
  return join(folder, "journal.jsonl");
}

function workflowScriptPath(): string {
  return (
    kinds
      .map((kind) => WORKFLOW_SCRIPT_PATH.exec(kind)?.[1])
      .find((path) => path !== undefined) ?? ""
  );
}

async function workflowStarted(runId: string, phases: string): Promise<void> {
  const journal = journalOf(runId);
  let agent = 0;
  for (const phase of phases.split(",")) {
    const [name = "", count = "1"] = phase.split(":");
    for (let index = 1; index <= Number(count); index += 1) {
      agent += 1;
      appendFileSync(
        journal,
        `${JSON.stringify({ type: "started", agentId: `${runId}-${String(agent)}`, label: `${name} ${String(index)}`, phase: name })}\n`,
      );
    }
  }
  await postHook("PostToolUse", {
    tool_name: "Workflow",
    tool_use_id: `workflow-${runId}`,
    tool_input: { scriptPath: workflowScriptPath() },
    tool_response: { status: "async_launched", runId },
  });
  await postHook("Stop", {
    last_assistant_message: "The workflow runs in the background.",
    background_tasks: [{ type: "local_workflow", status: "running" }],
  });
  process.stdout.write(`workflow-started:${runId}\r\n`);
}

async function workflowEnded(
  runId: string,
  result: string | null,
): Promise<void> {
  const folder = join(workflowFolder(), "workflows");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, `${runId}.json`),
    JSON.stringify({
      runId,
      status: "completed",
      ...(result === null ? {} : { result }),
      scriptPath: workflowScriptPath(),
    }),
  );
  await postHook("Stop", {
    last_assistant_message: `The workflow finished.\n\n${STEP_DONE_MARKER}`,
  });
  process.stdout.write(`workflow-ended:${runId}\r\n`);
}

const workflowQueue: { last: Promise<void> } = { last: Promise.resolve() };

function queued(work: () => Promise<void>): void {
  workflowQueue.last = workflowQueue.last.then(work);
}

function workflowCommand(typed: string): boolean {
  const started = WORKFLOW_START_COMMAND.exec(typed);
  const done = WORKFLOW_AGENT_DONE_COMMAND.exec(typed);
  const ended = WORKFLOW_END_COMMAND.exec(typed);
  if (started !== null) {
    queued(() => workflowStarted(started[1] ?? "", started[2] ?? ""));
  } else if (done !== null) {
    queued(() => {
      const agentId = done[2] ?? "";
      appendFileSync(
        journalOf(done[1] ?? ""),
        `${JSON.stringify({ type: "result", agentId })}\n`,
      );
      process.stdout.write(`workflow-agent-done:${agentId}\r\n`);
      return Promise.resolve();
    });
  } else if (ended !== null) {
    queued(() => workflowEnded(ended[1] ?? "", ended[2] ?? null));
  }
  return started !== null || done !== null || ended !== null;
}

function pluginDirs(): string[] {
  return kinds.flatMap((kind, index) =>
    kind === "--plugin-dir" && kinds[index + 1] !== undefined
      ? [kinds[index + 1] ?? ""]
      : [],
  );
}

function relayShellOutput(chunk: Buffer): void {
  process.stdout.write(chunk.toString("utf8").replaceAll("\n", "\r\n"));
}

function shellCommand(typed: string): boolean {
  const command = SHELL_COMMAND.exec(typed)?.[1];
  if (command === undefined) {
    return false;
  }
  const path = [
    ...pluginDirs().map((dir) => join(dir, "bin")),
    process.env.PATH ?? "",
  ].join(":");
  const shell = spawn("/bin/sh", ["-c", command], {
    env: { ...process.env, PATH: path },
    stdio: ["ignore", "pipe", "pipe"],
  });
  shell.stdout.on("data", relayShellOutput);
  shell.stderr.on("data", relayShellOutput);
  shell.on("close", (code) => {
    process.stdout.write(`shell-exit:${String(code)}\r\n`);
  });
  return true;
}

function printCommand(typed: string): boolean {
  const link = LINK_COMMAND.exec(typed);
  if (link !== null) {
    process.stdout.write(
      `\u001B]8;;${link[1]}\u0007${LINK_TEXT}\u001B]8;;\u0007\r\n`,
    );
    return true;
  }
  const plain = PLAIN_COMMAND.exec(typed);
  if (plain === null) return false;
  process.stdout.write(`${plain[1]}\r\n`);
  return true;
}

const TYPED_COMMANDS: readonly ((typed: string) => boolean)[] = [
  typedHook,
  printCommand,
  statusCommand,
  writeCommand,
  workflowCommand,
  shellCommand,
  bracketedCommand,
  mouseCommand,
];

function typedLine(line: string): void {
  if (statusProbeInput(line) || clipboardCommand(line)) {
    return;
  }
  const typed = line
    .replaceAll(PASTE_OPENS, "")
    .replaceAll(PASTE_CLOSES, "")
    .trimEnd();
  const lines = LINES_COMMAND.exec(typed);
  const flooding = FLOOD_COMMAND.exec(typed);
  const floodingWhen = FLOOD_WHEN_COMMAND.exec(typed);
  const later = LATER_COMMAND.exec(typed);
  const failing = FAIL_LATER_COMMAND.exec(typed);
  if (TYPED_COMMANDS.some((command) => command(typed))) {
    return;
  }
  if (typed === "yes") {
    yesUntilInterrupted();
  } else if (typed === "detach") {
    const detached = sleeper("pty-detached", { detached: true });
    detached.unref();
    process.stdout.write(`detached:${String(detached.pid)}\r\n`);
  } else if (typed === "size") {
    process.stdout.write(
      `size:${process.stdout.columns}x${process.stdout.rows}\r\n`,
    );
  } else if (failing !== null) {
    failLater(Number(failing[1]));
  } else if (later !== null) {
    writeLater(Number(later[1]), later[2] ?? "");
  } else if (lines !== null) {
    writeLines(Number(lines[1]));
  } else if (flooding !== null) {
    flood({ bytes: Number(flooding[1]) });
  } else if (floodingWhen !== null) {
    floodWhen(floodingWhen[2] ?? "", Number(floodingWhen[1]));
  } else {
    process.stdout.write(`echo:${typed}\r\n`);
  }
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function endFullScreen(code: number): Promise<void> {
  process.stdout.write(FULL_SCREEN_OFF);
  await pause(EXIT_LINES_AFTER_MS);
  setRaw(false);
  process.stdout.write(
    `\r\nResume this session with:\r\nclaude --resume ${conversationId() ?? ""}\r\n`,
  );
  await pause(END_HOOK_AFTER_MS);
  const url = hookHandler("SessionEnd")?.url ?? "";
  if ((await postHook("SessionEnd", { reason: "other" })) === "failed") {
    process.stdout.write(
      `SessionEnd hook [${url}] failed: connect ECONNREFUSED\r\n`,
    );
  }
  await pause(END_AFTER_HOOK_MS);
  while (!existsSync(process.env.FAKE_AGENT_ENDS_ONCE ?? self)) {
    await pause(END_POLL_MS);
  }
  exitWith(code);
}

function runFullScreen(): void {
  let ending = false;
  const end = (code: number): void => {
    if (!ending) {
      ending = true;
      void endFullScreen(code);
    }
  };
  process.on("SIGHUP", () => {
    end(HANGUP_EXIT_CODE);
  });
  process.on("SIGTERM", () => {
    end(TERMINATED_EXIT_CODE);
  });
  setRaw(true);
  process.stdout.write(
    `${FULL_SCREEN_ON}fake claude fullscreen\r\n${FULL_SCREEN_ANSWER}\r\n`,
  );
  let typed = "";
  process.stdin.on("data", (chunk: Buffer) => {
    typed += chunk.toString("latin1");
    if (typed.endsWith("/exit\r")) {
      end(0);
    }
  });
}

function runInPty(): void {
  reportArgv();
  report("pty");
  if (!keepConversation()) {
    return;
  }
  if (process.env.FAKE_AGENT_HUP === "exit") {
    process.on("SIGHUP", () => {
      process.exit(0);
    });
  }
  const mode = process.env.FAKE_AGENT_MODE ?? "echo";
  if (mode === "flood") {
    flood({ bytes: Number(process.env.FAKE_AGENT_FLOOD_BYTES) });
    return;
  }
  if (mode === "burst-exit") {
    burstThenExit(
      Number(process.env.FAKE_AGENT_FLOOD_BYTES),
      Number(process.env.FAKE_AGENT_TAIL_BYTES),
    );
    return;
  }
  if (mode === "fullscreen") {
    runFullScreen();
    return;
  }
  process.stdout.write(`fake claude ${mode}\r\n`);
  if (mode === "bytes") {
    process.stdin.setRawMode(true);
    process.stdin.on("data", (chunk: Buffer) => {
      process.stdout.write(`bytes:${chunk.toString("hex")}\r\n`);
    });
    return;
  }
  if (mode === "mouse") {
    process.stdin.setRawMode(true);
    process.stdout.write(`${MOUSE_REPORTS_ON}fake claude ${mode}\r\n`);
    process.stdin.on("data", (chunk: Buffer) => {
      const shown = chunk.toString("latin1").replaceAll("\u001B", "ESC");
      process.stdout.write(`mouse:${shown}\r\n`);
    });
    return;
  }
  if (mode === "exit-after") {
    setTimeout(exitAsPty, PTY_EXIT_AFTER_MS);
    return;
  }
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", typedLine);
  if (process.env.FAKE_AGENT_ASK_BACKGROUND === "1") {
    askBackground();
  }
  if (process.env.FAKE_AGENT_STATUS_PROBE === "1") {
    probeStatus();
  }
}

if (role === "pty") {
  runInPty();
} else if (role === "agent") {
  report("agent");
  for (const kind of kinds) {
    const start = CASES[kind];
    if (start === undefined) {
      throw new Error(`no fake agent case ${kind}`);
    }
    start();
  }
} else if (role === "double-fork") {
  child("leaf-double-forked", { detached: true }).unref();
  setTimeout(exitWith, 600, 0);
} else {
  report(role);
  if (role === "leaf-stubborn") {
    process.on("SIGTERM", () => {});
    process.on("SIGHUP", () => {});
  }
}

setInterval(() => {}, HOUR_MS);
