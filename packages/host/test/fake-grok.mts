import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { fakeSignIn } from "./fake-sign-in.mts";

type HookFile = { hooks: Record<string, { hooks: { command: string }[] }[]> };

const [stateFile, answerFile, ...args] = process.argv.slice(2);
if (stateFile === undefined || answerFile === undefined) {
  throw new Error("usage: fake-grok <state file> <answer file> [grok args]");
}
const state = stateFile;
const answer = answerFile;
const account = fakeSignIn({
  state,
  home: process.env.GROK_HOME ?? null,
  ownSignedOut: process.env.FAKE_GROK_SIGNED_OUT === "1",
});

const THINKS_FOR_MS = Number(process.env.FAKE_GROK_THINKS_MS ?? "600");

const MODELS = [
  {
    modelId: "grok-4.7",
    name: "Grok 4.7",
    description: "Built for complex coding.",
    _meta: {
      reasoningEfforts: ["low", "medium", "high"].map((value) => ({ value })),
    },
  },
  { modelId: "composer-2.5", name: "Composer 2.5", description: null },
];

function valueOf(option: string): string | null {
  const at = args.indexOf(option);
  return at === -1 ? null : (args[at + 1] ?? null);
}

function record(id: string): void {
  const line = {
    args,
    cwd: process.cwd(),
    conversation: id,
    config: process.env.GROK_CONFIG ?? null,
    account: account.email(),
  };
  appendFileSync(state, `${JSON.stringify(line)}\n`);
}

function home(): string {
  return process.env.GROK_HOME ?? join(homedir(), ".grok");
}

function sessionFolderOf(id: string): string {
  return join(home(), "agent-host/sessions", id);
}

function countTurn(id: string): void {
  const counts = {
    inputTokens: 100_000,
    outputTokens: 10_000,
    cachedReadTokens: 0,
    cacheCreationTokens: 0,
    reasoningTokens: 0,
    modelCalls: 1,
  };
  const turn = {
    turnId: randomUUID(),
    endedAt: new Date().toISOString(),
    ...counts,
    primaryModelId: "grok-4.7",
    modelUsage: { "grok-4.7": counts },
  };
  mkdirSync(sessionFolderOf(id), { recursive: true });
  writeFileSync(
    join(sessionFolderOf(id), "usage.json"),
    JSON.stringify({ sessionId: id, turns: [turn] }),
  );
}

function printAnswer(): void {
  readFileSync(process.stdin.fd);
  countTurn(valueOf("--session-id") ?? randomUUID());
  process.stdout.write(
    JSON.stringify({ text: readFileSync(answer, "utf8"), is_error: false }),
  );
}

function transcriptOf(id: string): string {
  const folder = join(
    home(),
    "agent-host/projects",
    process.cwd().slice(1).replaceAll("/", "-"),
    "agent-transcripts",
    id,
  );
  mkdirSync(folder, { recursive: true });
  return join(folder, `${id}.jsonl`);
}

function write(
  file: string,
  { role, text }: { role: "user" | "assistant"; text: string },
): void {
  const shown = role === "user" ? `<user_query>\n${text}\n</user_query>` : text;
  const message = { content: [{ type: "text", text: shown }] };
  appendFileSync(file, `${JSON.stringify({ role, message })}\n`);
}

function hooksGiven(): HookFile["hooks"] {
  const folder = valueOf("--plugin-dir");
  return folder === null
    ? {}
    : (
        JSON.parse(
          readFileSync(join(folder, "hooks/hooks.json"), "utf8"),
        ) as HookFile
      ).hooks;
}

function tellerOf(
  id: string,
  file: string,
): (event: string, fields?: Record<string, unknown>) => void {
  const hooks = hooksGiven();
  return (event, fields = {}) => {
    for (const { hooks: commands } of hooks[event] ?? []) {
      for (const { command } of commands) {
        spawnSync("/bin/sh", ["-c", command], {
          input: JSON.stringify({
            session_id: id,
            transcript_path: file,
            hook_event_name: event,
            ...fields,
          }),
          stdio: ["pipe", "ignore", "ignore"],
        });
      }
    }
  };
}

function resumedId(): string | null {
  return args.includes("--fork-session") ? null : valueOf("--resume");
}

function keepPlace(id: string): void {
  const added = valueOf("--add-dir");
  mkdirSync(sessionFolderOf(id), { recursive: true });
  writeFileSync(
    join(sessionFolderOf(id), "meta.json"),
    JSON.stringify({
      workspacePaths: [process.cwd(), ...(added === null ? [] : [added])],
    }),
  );
  writeFileSync(
    join(sessionFolderOf(id), "grok-sandbox-profile"),
    valueOf("--sandbox") ?? "off",
  );
}

async function released(): Promise<void> {
  const file = process.env.FAKE_GROK_UNTIL;
  if (file === undefined) return;
  while (!existsSync(file)) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

async function runOnce(prompt: string): Promise<void> {
  const resumed = resumedId();
  const id = valueOf("--session-id") ?? resumed ?? randomUUID();
  record(id);
  const file = transcriptOf(id);
  const tell = tellerOf(id, file);
  if (resumed === null) keepPlace(id);
  tell("SessionStart", {
    source: valueOf("--resume") === null ? "new" : "load",
  });
  await released();
  write(file, { role: "user", text: prompt });
  write(file, { role: "assistant", text: "I read the skill first." });
  write(file, { role: "assistant", text: readFileSync(answer, "utf8") });
  countTurn(id);
  tell("Stop");
  tell("SessionEnd");
}

function whoAmI(): void {
  const email = account.email();
  if (valueOf("--format") === "json") {
    const signedIn = { isAuthenticated: true, userInfo: { email } };
    process.stdout.write(
      JSON.stringify(email === null ? { isAuthenticated: false } : signedIn),
    );
    return;
  }
  process.stdout.write(
    email === null ? "Not logged in\n" : `Logged in as ${email}\n`,
  );
}

function inspect(): void {
  const folder = join(process.cwd(), ".claude/skills");
  const names = existsSync(folder) ? readdirSync(folder) : [];
  const skills = names.map((name) => {
    const path = join(folder, name, "SKILL.md");
    const description = /^description: (.*)$/mu.exec(
      readFileSync(path, "utf8"),
    );
    return {
      name,
      description: description?.[1] ?? "",
      source: { type: "project", path },
      userInvocable: true,
    };
  });
  const trusted =
    process.env.FAKE_GROK_UNTRUSTED !== "1" ||
    process.env.GROK_FOLDER_TRUST === "0";
  process.stdout.write(
    JSON.stringify({
      cwd: process.cwd(),
      skills,
      projectTrusted: trusted,
      projectInstructions: trusted ? [{ scope: "project" }] : [],
    }),
  );
}

function serveModels(): void {
  createInterface({ input: process.stdin }).on("line", (line) => {
    const { id } = JSON.parse(line) as { id: number };
    const result = { _meta: { modelState: { availableModels: MODELS } } };
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
  });
}

function say(text: string): void {
  process.stdout.write(`${text}\r\n`);
}

function interact(): void {
  const resumed = resumedId();
  const id = valueOf("--session-id") ?? resumed ?? randomUUID();
  const separator = args.indexOf("--");
  const prompt = separator === -1 ? null : (args[separator + 1] ?? null);
  const file = transcriptOf(id);
  let working: NodeJS.Timeout | null = null;

  const tell = tellerOf(id, file);
  const turn = (text: string): void => {
    say(`> ${text}`);
    tell("UserPromptSubmit", { prompt: text });
    write(file, { role: "user", text });
    working = setTimeout(() => {
      working = null;
      const reply = `fake grok did: ${text}`;
      write(file, { role: "assistant", text: reply });
      say(reply);
      tell("Stop", { last_assistant_message: reply });
    }, THINKS_FOR_MS);
  };
  const ask = (): void => {
    const long = { tool_name: "run_terminal_command", tool_use_id: "long" };
    tell("PreToolUse", long);
    tell("PreToolUse", { ...long, tool_use_id: "asked" });
    tell("Notification", {
      notification_type: "permission_prompt",
      message: "Tool permission requested",
    });
    tell("PostToolUse", long);
    say("Allow Grok to run rm -rf dist?");
  };
  const leave = (code: number): void => {
    if (working !== null) clearTimeout(working);
    tell("SessionEnd", { reason: "shutdown" });
    process.exit(code);
  };

  record(id);
  say("fake grok");
  tell("SessionStart", { source: resumed === null ? "new" : "resume" });
  if (prompt !== null) turn(prompt);

  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    if (line === "ask") ask();
    else if (line === "exit") leave(0);
    else if (line !== "") turn(line);
  });
  lines.on("close", () => leave(0));
  process.on("SIGTERM", () => leave(0));
  process.on("SIGHUP", () => leave(0));
}

const single = valueOf("--single");
if (args[0] === "agent") {
  serveModels();
} else if (args[0] === "whoami") {
  whoAmI();
} else if (args[0] === "login") {
  process.stderr.write(
    "Opening your browser. If it does not open, visit:\n  https://example.com/grok/authorize\n",
  );
  await account.finished();
} else if (args[0] === "logout") {
  account.signOut();
} else if (args[0] === "inspect") {
  inspect();
} else if (args[0] === "sessions" && args[1] === "delete") {
  rmSync(sessionFolderOf(args[2] ?? ""), { recursive: true, force: true });
} else if (single === "-") {
  printAnswer();
} else if (single === null) {
  interact();
} else {
  await runOnce(single);
}
