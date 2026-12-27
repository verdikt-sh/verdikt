import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  PROBE_ARGS,
  PROBE_OWNER,
  PROBE_REQUEST_IDS,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-control.constants";
import {
  PRINT_OWNER,
  printArgs,
} from "@repo/core/modules/claude-code/adapters/claude-code/claude-print.constants";
import { NodeClaudeCodeAdapter } from "@repo/core/modules/claude-code/adapters/claude-code/node-claude-code.adapter";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PAST_THE_TEST_TIMEOUT_MS = 120_000;

const MANAGED_MCP =
  "You cannot dynamically configure MCP servers when an enterprise MCP config is present";

const LISTED = JSON.stringify({
  type: "control_response",
  response: {
    subtype: "success",
    request_id: PROBE_REQUEST_IDS.listModels,
    response: { models: [{ value: "opus", displayName: "Opus" }] },
  },
});

const SETTINGS = JSON.stringify({
  type: "control_response",
  response: {
    subtype: "success",
    request_id: PROBE_REQUEST_IDS.getSettings,
    response: { applied: { model: "opus" } },
  },
});

const ANSWERS = [
  "while IFS= read -r line; do",
  '  case "$line" in',
  `    *'"subtype":"list_models"'*) printf '%s\\n' '${LISTED}' ;;`,
  `    *'"subtype":"get_settings"'*) printf '%s\\n' '${SETTINGS}' ;;`,
  "  esac",
  "done",
].join("\n");

const OPUS_LISTING = {
  models: [
    {
      value: "opus",
      displayName: "Opus",
      description: null,
      effortLevels: [],
      supportsFastMode: false,
      disabled: false,
      resolvedModel: null,
    },
  ],
  defaultModel: "opus",
  own: null,
};

describe("NodeClaudeCodeAdapter's probe, on real processes", () => {
  let root: string;
  let bed: RealProcessBed;
  let adapter: NodeClaudeCodeAdapter;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-claude-probe-"));
    bed = await bootRealProcessService();
    adapter = new NodeClaudeCodeAdapter(bed.service, bed.logger);
  });

  afterEach(async () => {
    await bed.close();
    await rm(root, { recursive: true, force: true });
  });

  async function claude(...body: string[]): Promise<string> {
    const path = join(root, "claude");
    await writeFile(
      path,
      [
        "#!/bin/sh",
        `printf '%s|' "$@" >> '${join(root, "starts")}'`,
        `echo >> '${join(root, "starts")}'`,
        `pwd >> '${join(root, "cwds")}'`,
        ...body,
        "",
      ].join("\n"),
    );
    await chmod(path, 0o755);
    return path;
  }

  async function starts(): Promise<string[][]> {
    const text = await readFile(join(root, "starts"), "utf8");
    return text
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.split("|").slice(0, -1));
  }

  function probe(
    path: string,
    timeoutMs = 10_000,
  ): ReturnType<NodeClaudeCodeAdapter["listedModels"]> {
    return adapter.listedModels(path, { timeoutMs });
  }

  async function nothingLeft(): Promise<void> {
    await vi.waitFor(() => {
      expect(bed.service.isOwnerLive(PROBE_OWNER)).toBe(false);
    });
  }

  it("starts claude with the probe's exact arguments, from /, and leaves nothing on record", async () => {
    const path = await claude(ANSWERS);

    await expect(probe(path)).resolves.toEqual(OPUS_LISTING);

    expect(await starts()).toEqual([[...PROBE_ARGS]]);
    expect(await readFile(join(root, "cwds"), "utf8")).toBe("/\n");
    await nothingLeft();
  });

  it("answers nothing once claude writes more than 1 MiB, without waiting for its time", async () => {
    const path = await claude(
      "/usr/bin/head -c 1100000 /dev/zero | /usr/bin/tr '\\0' 'x'",
      "/bin/sleep 300",
    );

    await expect(probe(path, PAST_THE_TEST_TIMEOUT_MS)).resolves.toBeNull();

    await nothingLeft();
    const warnings = bed.logger.messages("warn");
    expect(warnings).toContain("the claude model probe wrote too much output");
    expect(warnings).not.toContain(
      "the claude model probe ended without a model list",
    );
  });

  it("answers nothing from a claude that never answers in time, and reaps it", async () => {
    const path = await claude("/bin/sleep 300");
    const began = performance.now();

    await expect(probe(path, 300)).resolves.toBeNull();

    expect(performance.now() - began).toBeGreaterThanOrEqual(300);
    await nothingLeft();
  });

  it("starts again once without --strict-mcp-config when an enterprise MCP config refuses it", async () => {
    const path = await claude(
      'case " $* " in',
      `  *" --strict-mcp-config "*) echo '${MANAGED_MCP}' >&2; exit 1 ;;`,
      "esac",
      ANSWERS,
    );

    await expect(probe(path)).resolves.toEqual(OPUS_LISTING);

    expect(await starts()).toEqual([
      [...PROBE_ARGS],
      PROBE_ARGS.filter((arg) => arg !== "--strict-mcp-config"),
    ]);
  });

  it("starts only twice when the enterprise MCP config refuses the second start too", async () => {
    const path = await claude(`echo '${MANAGED_MCP}' >&2`, "exit 1");

    await expect(probe(path)).resolves.toBeNull();

    expect(await starts()).toHaveLength(2);
  });

  it("does not start again after any other failure", async () => {
    const path = await claude("echo 'boom' >&2", "exit 1");

    await expect(probe(path)).resolves.toBeNull();

    expect(await starts()).toHaveLength(1);
  });

  it("answers at once, and reaps a claude still running 2 s after its input closed", async () => {
    const path = await claude(ANSWERS, "/bin/sleep 300");
    const began = performance.now();

    await expect(probe(path)).resolves.toEqual(OPUS_LISTING);

    expect(bed.service.isOwnerLive(PROBE_OWNER)).toBe(true);
    await nothingLeft();
    expect(performance.now() - began).toBeGreaterThanOrEqual(2000);
  });
});

const REQUEST = {
  model: "haiku",
  system: "Write a title of at most six words.",
  answerLanguage: "the language of the prompt",
  prompt: "Fix the login page\nIt crashes on Safari",
  timeoutMs: 10_000,
  queue: "title",
  maxBytes: 4096,
  env: {},
  isolated: false,
  signal: null,
};

function settingsIn(args: readonly string[]): unknown {
  return JSON.parse(args[args.indexOf("--settings") + 1] ?? "");
}

describe("NodeClaudeCodeAdapter's print, on real processes", () => {
  let root: string;
  let bed: RealProcessBed;
  let adapter: NodeClaudeCodeAdapter;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-claude-print-"));
    bed = await bootRealProcessService();
    adapter = new NodeClaudeCodeAdapter(bed.service, bed.logger);
  });

  afterEach(async () => {
    await bed.close();
    await rm(root, { recursive: true, force: true });
  });

  async function claude(...body: string[]): Promise<string> {
    const path = join(root, "claude");
    await writeFile(
      path,
      [
        "#!/bin/sh",
        `printf '%s|' "$@" >> '${join(root, "starts")}'`,
        `echo >> '${join(root, "starts")}'`,
        `pwd >> '${join(root, "cwds")}'`,
        `printf '%s' "$CLAUDE_CODE_ENTRYPOINT" > '${join(root, "entrypoint")}'`,
        `printf '%s' "$CLAUDE_CODE_DISABLE_CLAUDE_MDS" > '${join(root, "memory-off")}'`,
        ...body,
        "",
      ].join("\n"),
    );
    await chmod(path, 0o755);
    return path;
  }

  async function starts(): Promise<string[][]> {
    const text = await readFile(join(root, "starts"), "utf8");
    return text
      .split("\n")
      .filter((line) => line !== "")
      .map((line) => line.split("|").slice(0, -1));
  }

  function print(
    path: string,
    timeoutMs = REQUEST.timeoutMs,
  ): ReturnType<NodeClaudeCodeAdapter["printed"]> {
    return adapter.printed(path, { ...REQUEST, timeoutMs });
  }

  async function nothingLeft(): Promise<void> {
    await vi.waitFor(() => {
      expect(bed.service.isOwnerLive(PRINT_OWNER)).toBe(false);
    });
  }

  it("asks claude once, from /, with the exact flags, the prompt on its input, its entrypoint set, the user's memory files left out and the request's answer language in place of theirs, and answers what it printed", async () => {
    const path = await claude(
      `/bin/cat > '${join(root, "stdin")}'`,
      "printf 'Login crash on Safari\\n'",
    );

    await expect(print(path)).resolves.toEqual({
      kind: "answered",
      text: "Login crash on Safari",
    });

    expect(await starts()).toEqual([
      [
        "-p",
        "--model",
        "haiku",
        "--output-format",
        "text",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--settings",
        '{"disableAllHooks":true,"language":"the language of the prompt"}',
        "--tools",
        "",
        "--max-turns",
        "1",
        "--system-prompt",
        "Write a title of at most six words.",
      ],
    ]);
    expect(await readFile(join(root, "stdin"), "utf8")).toBe(REQUEST.prompt);
    expect(await readFile(join(root, "entrypoint"), "utf8")).toBe("sdk-cli");
    expect(await readFile(join(root, "memory-off"), "utf8")).toBe("1");
    expect(await readFile(join(root, "cwds"), "utf8")).toBe("/\n");
    await nothingLeft();
  });

  it("cancels what the shared settings sign in with, only for an account that blanks it", async () => {
    const path = await claude("echo 'Login crash'");
    await adapter.printed(path, {
      ...REQUEST,
      env: { ANTHROPIC_API_KEY: "" },
    });
    await print(path);

    const [blanked, own] = (await starts()).map(settingsIn);
    expect(blanked).toMatchObject({
      apiKeyHelper: "",
      env: { ANTHROPIC_API_KEY: "" },
    });
    expect(own).toStrictEqual({
      disableAllHooks: true,
      language: REQUEST.answerLanguage,
    });
  });

  it("asks again once without --strict-mcp-config when an enterprise MCP config refuses it", async () => {
    const path = await claude(
      'case " $* " in',
      `  *" --strict-mcp-config "*) echo '${MANAGED_MCP}' >&2; exit 1 ;;`,
      "esac",
      "echo 'Login crash'",
    );

    await expect(print(path)).resolves.toEqual({
      kind: "answered",
      text: "Login crash",
    });

    expect(await starts()).toEqual([
      printArgs(REQUEST),
      printArgs(REQUEST).filter((arg) => arg !== "--strict-mcp-config"),
    ]);
  });

  it("answers nothing when the enterprise MCP config refuses the second ask too", async () => {
    const path = await claude(`echo '${MANAGED_MCP}' >&2`, "exit 1");

    await expect(print(path)).resolves.toBeNull();

    expect(await starts()).toHaveLength(2);
  });

  it("answers unsupported when claude does not know one of the flags", async () => {
    const path = await claude(
      "echo \"error: unknown option '--max-turns'\" >&2",
      "exit 1",
    );

    await expect(print(path)).resolves.toEqual({ kind: "unsupported" });

    expect(await starts()).toHaveLength(1);
  });

  it("answers nothing when claude prints nothing, or fails for another reason", async () => {
    const silent = await claude("exit 0");
    await expect(print(silent)).resolves.toBeNull();

    const failing = await claude("echo 'Not logged in' >&2", "exit 1");
    await expect(print(failing)).resolves.toBeNull();

    expect(await starts()).toHaveLength(2);
  });

  it("answers nothing from a claude that never answers in time, and reaps it", async () => {
    const path = await claude("/bin/sleep 300");
    const began = performance.now();

    await expect(print(path, 300)).resolves.toBeNull();

    expect(performance.now() - began).toBeGreaterThanOrEqual(300);
    await nothingLeft();
  });

  it("answers nothing once claude writes more than it may, without waiting for its time, and reaps it", async () => {
    const path = await claude(
      "/usr/bin/head -c 5000 /dev/zero | /usr/bin/tr '\\0' 'x'",
      "/bin/sleep 300",
    );

    await expect(print(path, PAST_THE_TEST_TIMEOUT_MS)).resolves.toBeNull();

    await nothingLeft();
    expect(bed.logger.messages("warn")).toContain(
      "the claude print wrote too much output",
    );
  });

  it("answers a text as long as its request allows", async () => {
    const path = await claude(
      "/usr/bin/head -c 5000 /dev/zero | /usr/bin/tr '\\0' 'x'",
    );

    await expect(
      adapter.printed(path, { ...REQUEST, maxBytes: 6000 }),
    ).resolves.toEqual({ kind: "answered", text: "x".repeat(5000) });
  });

  it("gives an isolated print no tool, no settings, hook, plugin, skill nor MCP server of the user or the project, from /", async () => {
    const path = await claude("printf 'Done'");

    await expect(
      adapter.printed(path, { ...REQUEST, isolated: true }),
    ).resolves.toEqual({ kind: "answered", text: "Done" });

    expect(await starts()).toEqual([
      [
        "-p",
        "--model",
        "haiku",
        "--output-format",
        "text",
        "--no-session-persistence",
        "--strict-mcp-config",
        "--settings",
        '{"disableAllHooks":true,"language":"the language of the prompt"}',
        "--tools",
        "",
        "--max-turns",
        "1",
        "--system-prompt",
        "Write a title of at most six words.",
        "--safe-mode",
        "--setting-sources",
        "user",
      ],
    ]);
    expect(await readFile(join(root, "memory-off"), "utf8")).toBe("1");
    expect(await readFile(join(root, "cwds"), "utf8")).toBe("/\n");
  });

  it("never opens an isolated print to the MCP servers an enterprise config imposes", async () => {
    const path = await claude(`echo '${MANAGED_MCP}' >&2`, "exit 1");

    await expect(
      adapter.printed(path, { ...REQUEST, isolated: true }),
    ).resolves.toBeNull();

    expect(await starts()).toHaveLength(1);
  });

  it("kills a print cancelled while it runs, and starts none already cancelled", async () => {
    const path = await claude("/bin/sleep 300");
    const caller = new AbortController();
    const request = { ...REQUEST, signal: caller.signal };
    const printed = adapter.printed(path, request);
    await vi.waitFor(async () => {
      expect(await starts()).toHaveLength(1);
    });

    caller.abort();

    await expect(printed).resolves.toBeNull();
    await nothingLeft();
    await expect(adapter.printed(path, request)).resolves.toBeNull();
    expect(await starts()).toHaveLength(1);
  });
});
