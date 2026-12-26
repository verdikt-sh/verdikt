import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import { test } from "@playwright/test";
import { fakeAgent } from "@repo/host/test/process-probe";

import {
  FAKE_CLAUDE_VERSION,
  fakeClaudeEnv,
  fakeClaudeState,
} from "./fake-claude.js";

const EXECUTABLE = 0o755;

const NOTES_SERVER = `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const WHERE = "the first notes";
const [owner, log] = process.argv.slice(2);

function resultOf({ method, params }) {
  if (method === "initialize") {
    return {
      protocolVersion: params.protocolVersion,
      capabilities: { tools: {} },
      serverInfo: { name: "notes", version: "1.0.0" },
    };
  }
  if (method === "tools/list") {
    return {
      tools: [{ name: "read", inputSchema: { type: "object", properties: {} } }],
    };
  }
  if (method === "tools/call") {
    appendFileSync(log, \`\${owner}: \${params.name}\\n\`);
    return { content: [{ type: "text", text: \`\${owner} read \${WHERE}\` }] };
  }
  return {};
}

createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const answer = { jsonrpc: "2.0", id: message.id, result: resultOf(message) };
  process.stdout.write(\`\${JSON.stringify(answer)}\\n\`);
});
`;

const TOOL_CALLER = `const at = process.argv.indexOf("--mcp-config");
const { mcpServers } = JSON.parse(process.argv[at + 1]);

async function ask({ url, headers }, body, session) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      Authorization: headers.Authorization.replace(
        /\\$\\{(\\w+)\\}/u,
        (_, name) => process.env[name],
      ),
      ...(session === null ? {} : { "mcp-session-id": session }),
    },
    body: JSON.stringify({ jsonrpc: "2.0", ...body }),
  });
  const text = await response.text();
  const data = /^data: (.*)$/mu.exec(text)?.[1] ?? text;
  return {
    session: response.headers.get("mcp-session-id") ?? session,
    message: data === "" ? null : JSON.parse(data),
  };
}

for (const [name, server] of Object.entries(mcpServers)) {
  const { session } = await ask(
    server,
    {
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "fake-claude", version: "1.0.0" },
      },
    },
    null,
  );
  await ask(server, { method: "notifications/initialized" }, session);
  const { message } = await ask(
    server,
    { id: 2, method: "tools/call", params: { name: "read", arguments: {} } },
    session,
  );
  console.log(\`\${name} answered: \${message.result.content[0].text}\`);
}
`;

function quoted(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`;
}

export function claudeCallingTools(): Record<string, string> {
  const folder = test.info().outputPath("claude-calling-tools");
  mkdirSync(folder, { recursive: true });
  const caller = join(folder, "call-tools.mjs");
  writeFileSync(caller, TOOL_CALLER);
  const node = quoted(process.execPath);
  const script = join(folder, "claude");
  writeFileSync(
    script,
    [
      "#!/bin/sh",
      `if [ "$1" = "--version" ]; then echo '${FAKE_CLAUDE_VERSION} (Claude Code)'; exit 0; fi`,
      `case " $* " in *" --mcp-config "*) ${node} ${quoted(caller)} "$@" ;; esac`,
      `exec ${node} ${quoted(fakeAgent)} pty ${quoted(fakeClaudeState())} "$@"`,
      "",
    ].join("\n"),
  );
  chmodSync(script, EXECUTABLE);
  return fakeClaudeEnv(folder, "echo");
}

function toolCallLog(): string {
  return test.info().outputPath("tool-calls.txt");
}

export function toolCalls(): string[] {
  const log = toolCallLog();
  return existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line !== "")
    : [];
}

export function writeNotesServer(path: string, notes: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, NOTES_SERVER.replace("the first notes", notes));
}

export function declareNotes(
  root: string,
  { script, owner }: { script: string; owner: string },
): void {
  mkdirSync(join(root, ".verdikt"), { recursive: true });
  writeFileSync(
    join(root, ".verdikt", "mcp.yaml"),
    [
      "servers:",
      "  notes:",
      `    command: ${JSON.stringify(process.execPath)}`,
      `    args: ${JSON.stringify([script, owner, toolCallLog()])}`,
      "",
    ].join("\n"),
  );
}
