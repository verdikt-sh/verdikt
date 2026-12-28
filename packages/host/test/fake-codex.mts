import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

import { fakeSignIn } from "./fake-sign-in.mts";

type Hook = {
  event: string;
  matcher: string | null;
  key: string;
  command: string;
  hash: string;
};

const [stateFile, answerFile, ...args] = process.argv.slice(2);
if (stateFile === undefined || answerFile === undefined) {
  throw new Error("usage: fake-codex <state file> <answer file> [codex args]");
}
const state = stateFile;
const answer = answerFile;
const account = fakeSignIn({
  state,
  home: process.env.CODEX_HOME ?? null,
  ownSignedOut: process.env.FAKE_CODEX_SIGNED_OUT === "1",
});

const THINKS_FOR_MS = Number(process.env.FAKE_CODEX_THINKS_MS ?? "600");
const FLAGS_FILE = "/<session-flags>/config.toml";
const HOOK_OPTION =
  /^hooks\.([A-Za-z]+)=\[\{(?:matcher="([\w|]+)",)?hooks=\[\{type="command",command=("(?:[^"\\]|\\.)*"),timeout=\d+\}\]\}\]$/u;
const TRUST_OPTION = "hooks.state=";
const OPTIONS_WITH_A_VALUE = new Set(["-c", "-m", "-s", "-a", "-C", "-o"]);

const MODELS = [
  {
    slug: "gpt-5.5",
    display_name: "GPT-5.5",
    description: "Frontier model for complex coding.",
    visibility: "list",
    default_reasoning_level: "medium",
    supported_reasoning_levels: ["low", "medium", "high", "xhigh"].map(
      (effort) => ({ effort, description: effort }),
    ),
    service_tiers: [{ id: "priority", name: "Fast" }],
    default_service_tier: null,
  },
  {
    slug: "gpt-5.5-mini",
    display_name: "GPT-5.5 mini",
    description: "Smaller and faster.",
    visibility: "list",
    default_reasoning_level: "medium",
    supported_reasoning_levels: ["low", "medium", "high"].map((effort) => ({
      effort,
      description: effort,
    })),
  },
  {
    slug: "codex-internal",
    display_name: "Internal",
    description: null,
    visibility: "hide",
    default_reasoning_level: null,
    supported_reasoning_levels: [],
  },
];

function record(line: Record<string, unknown>): void {
  const run = { ...line, account: account.email() };
  appendFileSync(state, `${JSON.stringify(run)}\n`);
}

function configOptions(): string[] {
  return args.flatMap((arg, at) => (arg === "-c" ? [args[at + 1] ?? ""] : []));
}

function hooksGiven(): Hook[] {
  return configOptions().flatMap((option) => {
    const read = HOOK_OPTION.exec(option);
    if (read === null) return [];
    const event = read[1] ?? "";
    const command = String(JSON.parse(read[3] ?? '""'));
    const name = event.replaceAll(/(?<=[a-z])(?=[A-Z])/gu, "_").toLowerCase();
    return [
      {
        event,
        matcher: read[2] ?? null,
        command,
        key: `${FLAGS_FILE}:${name}:0:0`,
        hash: `sha256:${createHash("sha256").update(command).digest("hex")}`,
      },
    ];
  });
}

function trustedHooks(): Hook[] {
  const trust =
    configOptions().find((option) => option.startsWith(TRUST_OPTION)) ?? "";
  return hooksGiven().filter(({ key, hash }) =>
    trust.includes(
      `${JSON.stringify(key)}={trusted_hash=${JSON.stringify(hash)}}`,
    ),
  );
}

function skillsIn(folder: string): Record<string, unknown>[] {
  const skills = join(folder, ".agents/skills");
  if (!existsSync(skills)) return [];
  return readdirSync(skills).map((name) => {
    const path = join(skills, name, "SKILL.md");
    const description = /^description: (.*)$/mu.exec(
      readFileSync(path, "utf8"),
    );
    return {
      name,
      description: description?.[1] ?? "",
      path,
      scope: "repo",
      enabled: true,
    };
  });
}

function tellClient(message: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function readAccount(): Record<string, unknown> {
  const email = account.email();
  return {
    account:
      email === null ? null : { type: "chatgpt", email, planType: "plus" },
    requiresOpenaiAuth: true,
  };
}

async function signIn(id: number): Promise<void> {
  const loginId = randomUUID();
  const authUrl = "https://example.com/codex/authorize";
  tellClient({ id, result: { type: "chatgpt", loginId, authUrl } });
  await account.finished();
  tellClient({
    method: "account/login/completed",
    params: { loginId, success: true, error: null },
  });
}

function serveApp(): void {
  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    const { id, method, params } = JSON.parse(line) as {
      id?: number;
      method: string;
      params?: { cwds?: string[] };
    };
    if (id === undefined) return;
    if (method === "account/read") {
      tellClient({ id, result: readAccount() });
      return;
    }
    if (method === "account/login/start") {
      void signIn(id);
      return;
    }
    if (method === "skills/list") {
      const data = (params?.cwds ?? []).map((cwd) => ({
        cwd,
        skills: skillsIn(cwd),
        errors: [],
      }));
      process.stdout.write(`${JSON.stringify({ id, result: { data } })}\n`);
      return;
    }
    const result =
      method === "config/read"
        ? {
            config: {
              developer_instructions: null,
              model: null,
              service_tier: null,
            },
          }
        : method === "hooks/list" && process.env.FAKE_CODEX_NO_TRUST !== "1"
          ? {
              data: [
                {
                  cwd: process.cwd(),
                  hooks: hooksGiven().map(({ key, command, hash }) => ({
                    key,
                    command,
                    source: "sessionFlags",
                    currentHash: hash,
                    trustStatus: "untrusted",
                  })),
                  warnings: [],
                  errors: [],
                },
              ],
            }
          : {};
    process.stdout.write(`${JSON.stringify({ id, result })}\n`);
  });
}

function printAnswer(): void {
  const printed = process.env.FAKE_CODEX_PRINTED ?? "";
  if (printed === "") {
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`${printed}\n`);
}

function tellerOf(
  id: string,
  rollout: string,
): (event: string, fields?: Record<string, unknown>) => void {
  const hooks = trustedHooks();
  return (event, fields = {}) => {
    for (const hook of hooks.filter((given) => given.event === event)) {
      spawnSync("/bin/sh", ["-c", hook.command], {
        input: JSON.stringify({
          session_id: id,
          transcript_path: rollout,
          cwd: process.cwd(),
          hook_event_name: event,
          ...fields,
        }),
        stdio: ["pipe", "ignore", "ignore"],
      });
    }
  };
}

function countAnswer(id: string, rollout: string): void {
  const line = {
    timestamp: new Date().toISOString(),
    type: "token_usage_record",
    payload: {
      thread_id: id,
      response_id: randomUUID(),
      model: "gpt-5.5",
      usage: {
        input_tokens: 1000,
        cached_input_tokens: 0,
        cache_write_input_tokens: 0,
        output_tokens: 100,
      },
    },
  };
  appendFileSync(rollout, `${JSON.stringify(line)}\n`);
}

function runOnce(): void {
  const separator = args.indexOf("--");
  const goesOn = separator === -1 ? "" : args[separator - 1];
  const resumed = goesOn === "resume" ? (args[separator + 1] ?? null) : null;
  const id = resumed ?? randomUUID();
  const rollout = rolloutOf(id);
  const tell = tellerOf(id, rollout);
  record({ args, cwd: process.cwd(), conversation: id });
  if (resumed === null) {
    appendFileSync(
      rollout,
      `${JSON.stringify({ timestamp: new Date().toISOString(), type: "session_meta", payload: { id } })}\n`,
    );
  }
  tell("SessionStart", { source: resumed === null ? "startup" : "resume" });
  const shell = process.env.FAKE_CODEX_SHELL ?? "";
  if (shell !== "") {
    spawnSync("/bin/sh", ["-c", shell], { stdio: "inherit" });
  }
  const at = args.indexOf("-o");
  if (at !== -1) {
    writeFileSync(
      args[at + 1] ?? "",
      process.env.FAKE_CODEX_ANSWER ?? readFileSync(answer, "utf8"),
    );
  }
  countAnswer(id, rollout);
  tell("Stop");
  tell("SessionEnd", { reason: "exit" });
}

function positionals(): string[] {
  const separator = args.indexOf("--");
  if (separator !== -1) return args.slice(separator + 1);
  const words = args.slice(1);
  return words.filter(
    (word, at) =>
      !word.startsWith("-") && !OPTIONS_WITH_A_VALUE.has(words[at - 1] ?? ""),
  );
}

function openConversation(): { id: string; prompt: string | null } {
  const given = positionals();
  if (args[0] === "resume") {
    return { id: given[0] ?? randomUUID(), prompt: given[1] ?? null };
  }
  if (args[0] === "fork") {
    return { id: randomUUID(), prompt: given[1] ?? null };
  }
  return { id: randomUUID(), prompt: given[0] ?? null };
}

function rolloutOf(id: string): string {
  const home = process.env.CODEX_HOME ?? join(homedir(), ".codex");
  const folder = join(home, "sessions", "2026", "01", "01");
  mkdirSync(folder, { recursive: true });
  return join(folder, `rollout-2026-01-01T00-00-00-${id}.jsonl`);
}

function say(text: string): void {
  process.stdout.write(`${text}\r\n`);
}

function interact(): void {
  const { id, prompt } = openConversation();
  const rollout = rolloutOf(id);
  let working: NodeJS.Timeout | null = null;
  let question: Record<string, unknown> | null = null;

  const tell = tellerOf(id, rollout);
  const write = (role: "user" | "assistant", text: string): void => {
    const type = role === "user" ? "input_text" : "output_text";
    appendFileSync(
      rollout,
      `${JSON.stringify({ type: "response_item", payload: { type: "message", role, content: [{ type, text }] } })}\n`,
    );
  };
  const fail = (turnId: string): void => {
    appendFileSync(
      rollout,
      `${JSON.stringify({ type: "event_msg", payload: { type: "task_complete", turn_id: turnId, last_agent_message: null, error: { message: "the model refused" } } })}\n`,
    );
    say("■ the model refused");
  };
  const turn = (text: string): void => {
    const turnId = randomUUID();
    say(`› ${text}`);
    tell("UserPromptSubmit", { prompt: text, turn_id: turnId });
    write("user", text);
    if (text === "fail") {
      fail(turnId);
      return;
    }
    say("• Working (esc to interrupt)");
    working = setTimeout(() => {
      working = null;
      const reply = `fake codex did: ${text}`;
      write("assistant", reply);
      say(`• ${reply}`);
      tell("Stop", { last_assistant_message: reply });
    }, THINKS_FOR_MS);
  };
  const leave = (code: number): void => {
    if (working !== null) clearTimeout(working);
    tell("SessionEnd", { reason: "exit" });
    process.exit(code);
  };

  record({ args, cwd: process.cwd(), conversation: id, pid: process.pid });
  appendFileSync(
    rollout,
    `${JSON.stringify({ type: "session_meta", payload: { id } })}\n`,
  );
  say(">_ fake codex");
  tell("SessionStart", { source: args[0] === "resume" ? "resume" : "startup" });
  if (prompt !== null) turn(prompt);

  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    if (line === "ask") {
      tell("PermissionRequest", {
        tool_name: "shell",
        tool_input: { command: ["rm", "-rf", "dist"] },
      });
      say("Allow Codex to run rm -rf dist?");
      return;
    }
    if (line === "question") {
      question = {
        tool_name: "request_user_input",
        tool_use_id: randomUUID(),
        tool_input: { questions: [{ question: "Which login?" }] },
      };
      tell("UserPromptSubmit", { prompt: line, turn_id: randomUUID() });
      tell("PreToolUse", question);
      say("Which login?");
      return;
    }
    if (question !== null) {
      tell("PostToolUse", { ...question, tool_response: line });
      question = null;
      say(`• answered: ${line}`);
      tell("Stop", { last_assistant_message: line });
      return;
    }
    if (line.startsWith("!")) {
      const { stdout, stderr } = spawnSync("/bin/sh", ["-c", line.slice(1)], {
        encoding: "utf8",
      });
      say(`${stdout}${stderr}`.replaceAll("\n", "\r\n"));
      return;
    }
    if (line === "exit") {
      leave(0);
      return;
    }
    if (line !== "") turn(line);
  });
  lines.on("close", () => leave(0));
  process.on("SIGTERM", () => leave(0));
  process.on("SIGHUP", () => leave(0));
}

if (args.includes("app-server")) {
  serveApp();
} else if (args[0] === "debug" && args[1] === "models") {
  process.stdout.write(JSON.stringify({ models: MODELS }));
} else if (args[0] === "login" && args[1] === "status") {
  const signedOut = account.email() === null;
  process.stderr.write(
    signedOut ? "Not logged in\n" : "Logged in using ChatGPT\n",
  );
  process.exitCode = signedOut ? 1 : 0;
} else if (args[0] === "logout") {
  account.signOut();
} else if (args[0] === "exec" && args.includes("--ephemeral")) {
  printAnswer();
} else if (args[0] === "exec") {
  runOnce();
} else {
  interact();
}
