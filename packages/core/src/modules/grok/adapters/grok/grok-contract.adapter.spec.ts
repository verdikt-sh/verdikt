import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FakeGrokAdapter } from "@repo/core/modules/grok/adapters/grok/fake-grok.adapter";
import type {
  GrokHook,
  GrokPort,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import { NodeGrokAdapter } from "@repo/core/modules/grok/adapters/grok/node-grok.adapter";
import { shellOver } from "@repo/core/test-utils/codex-testing";
import { FakeShellEnvironmentAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

type Told = "in" | "out" | "nothing" | "failure";

interface Opened {
  grok: GrokPort;
  executable: string;
  home: string;
  wrote: (conversationId: string, lines: readonly string[]) => Promise<void>;
  close: () => Promise<void>;
}

const VERSION = "grok 2.0.25 (d45bc0d81417) [unified]";
const CONVERSATION = "4b1f6c1e-2c4d-4e5f-8a9b-0c1d2e3f4a5b";
const LINES = ['{"role":"user"}', '{"role":"assistant"}'];

const HOOKS: readonly GrokHook[] = ["SessionStart", "Stop"].map((event) => ({
  event,
  command: `"$VERDIKT_COMMAND" hook ${event}`,
  timeoutSeconds: 2,
}));

const MODELS = [
  {
    id: "grok-4.7",
    name: "Grok 4.7",
    description: "Built for complex coding.",
    efforts: ["low", "medium", "high", "xhigh"],
  },
  { id: "composer-2.5", name: "Composer 2.5", description: null, efforts: [] },
];

const AVAILABLE = [
  {
    modelId: "grok-4.7",
    name: "Grok 4.7",
    description: "Built for complex coding.",
    _meta: {
      reasoningEfforts: ["low", "medium", "high", "xhigh"].map((value) => ({
        value,
      })),
    },
  },
  { modelId: "composer-2.5", name: "Composer 2.5" },
];

const SKILLS = [
  {
    name: "review",
    description: "Read a diff.",
    source: { type: "project", path: "/work/repo/.claude/skills/review" },
    userInvocable: true,
  },
  {
    name: "docs",
    description: null,
    source: { type: "plugin", path: null },
    userInvocable: true,
    invocableAs: "tools:docs",
  },
  {
    name: "hidden",
    description: null,
    source: { type: "user", path: null },
    userInvocable: false,
  },
];

const CALLED = [
  {
    name: "review",
    description: "Read a diff.",
    source: "project",
    file: "/work/repo/.claude/skills/review",
  },
  { name: "tools:docs", description: null, source: "plugin", file: null },
];

const SAID: Readonly<Record<Told, string>> = {
  in: "Logged in as ada@example.com",
  out: "Not logged in",
  nothing: "?",
  failure: "",
};

const SIGNED_IN: Readonly<Record<Told, boolean | null>> = {
  in: true,
  out: false,
  nothing: null,
  failure: null,
};

function programOf(told: Told): string {
  return `#!${process.execPath}
const { createInterface } = require("node:readline");
const args = process.argv.slice(2);
if (${String(told === "failure")}) process.exit(3);
if (args[0] === "--version") console.log(${JSON.stringify(VERSION)});
if (args[0] === "whoami") console.log(${JSON.stringify(SAID[told])});
if (args.join(" ") === "inspect --json") {
  console.error("a notice");
  console.log(JSON.stringify({ cwd: process.cwd(), skills: ${JSON.stringify(SKILLS)} }));
}
if (args.join(" ") === "agent --no-leader stdio") {
  createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, method } = JSON.parse(line);
    if (method !== "initialize") return;
    console.log(JSON.stringify({ jsonrpc: "2.0", method: "_x.ai/notice", params: {} }));
    console.log(JSON.stringify({ jsonrpc: "2.0", id, result: { _meta: { modelState: { availableModels: ${JSON.stringify(AVAILABLE)} } } } }));
  });
}
`;
}

async function onDisk(told: Told): Promise<Opened> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-grok-"));
  const executable = join(root, "grok");
  const home = join(root, "home");
  const bed = await bootRealProcessService();
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = { PATH: "/usr/bin:/bin" };
  await writeFile(executable, programOf(told), { mode: 0o755 });
  return {
    grok: new NodeGrokAdapter({
      pluginFolder: join(root, "plugin"),
      processes: bed.service,
      shell: shellOver(shell),
      logger: bed.logger,
    }),
    executable,
    home,
    wrote: async (id, lines) => {
      const folder = join(
        home,
        "agent-host/projects/work-repo/agent-transcripts",
        id,
      );
      await mkdir(folder, { recursive: true });
      await writeFile(join(home, "agent-host/projects/.cleanup"), "");
      await writeFile(join(folder, `${id}.jsonl`), `${lines.join("\n")}\n`);
    },
    close: async () => {
      await bed.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function inMemory(told: Told): Promise<Opened> {
  const grok = new FakeGrokAdapter();
  grok.signedIn = SIGNED_IN[told];
  grok.skills = CALLED;
  if (told === "failure") {
    grok.models = null;
    grok.skills = null;
    grok.version = null;
  }
  return Promise.resolve({
    grok,
    executable: "/fake/bin/grok",
    home: "/home/ada/.grok",
    wrote: (id, lines) => {
      grok.wrote(id, lines);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "NodeGrokAdapter", create: onDisk },
  { name: "FakeGrokAdapter", create: inMemory },
])("$name keeps the Grok port's contract", ({ create }) => {
  const opened: Opened[] = [];

  async function open(told: Told = "in"): Promise<Opened> {
    const created = await create(told);
    opened.push(created);
    return created;
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((created) => created.close()));
  });

  it("reads the version, and a stamp that stays the same for one file", async () => {
    const { grok, executable } = await open();

    await expect(grok.printedVersion(executable)).resolves.toBe(VERSION);
    const stamp = await grok.stamp(executable);
    expect(stamp).not.toBeNull();
    await expect(grok.stamp(executable)).resolves.toBe(stamp);
  });

  it("reads the models Grok offers, with their efforts", async () => {
    const { grok, executable } = await open();

    await expect(grok.listedModels(executable)).resolves.toEqual(MODELS);
  });

  it("reads the skills Grok finds in a folder, by the name that calls each", async () => {
    const { grok, executable } = await open();

    await expect(grok.listedSkills(executable, tmpdir())).resolves.toEqual(
      CALLED,
    );
  });

  it.each(["in", "out", "nothing"] as const)(
    "says whether the user is signed in: %s",
    async (told) => {
      const { grok, executable } = await open(told);

      await expect(grok.isSignedIn(executable)).resolves.toBe(SIGNED_IN[told]);
    },
  );

  it("answers nothing when the program fails", async () => {
    const { grok, executable } = await open("failure");

    await expect(grok.printedVersion(executable)).resolves.toBeNull();
    await expect(grok.listedModels(executable)).resolves.toBeNull();
    await expect(grok.isSignedIn(executable)).resolves.toBeNull();
    await expect(grok.listedSkills(executable, tmpdir())).resolves.toBeNull();
  });

  it("reads the lines of a conversation, and nothing for one it does not know", async () => {
    const { grok, home, wrote } = await open();
    await expect(
      grok.conversationLines(home, CONVERSATION),
    ).resolves.toBeNull();

    await wrote(CONVERSATION, LINES);

    await expect(grok.conversationLines(home, CONVERSATION)).resolves.toEqual(
      LINES,
    );
    await expect(grok.conversationLines(home, "other")).resolves.toBeNull();
  });

  it("gives the folder of the plugin that holds the hooks", async () => {
    const { grok } = await open();

    const folder = await grok.keepHooks(HOOKS);

    await expect(grok.keepHooks(HOOKS)).resolves.toBe(folder);
  });
});

describe("NodeGrokAdapter", () => {
  it("writes the plugin once, and again only when a hook changes", async () => {
    const { grok, executable, close } = await onDisk("in");
    try {
      const folder = await grok.keepHooks(HOOKS);
      const file = join(folder, "hooks/hooks.json");
      const written = await stat(file);
      await grok.keepHooks(HOOKS);

      expect((await stat(file)).mtimeMs).toBe(written.mtimeMs);
      expect(JSON.parse(await readFile(file, "utf8"))).toMatchObject({
        hooks: {
          Stop: [
            {
              hooks: [
                {
                  type: "command",
                  command: '"$VERDIKT_COMMAND" hook Stop',
                  timeout: 2,
                },
              ],
            },
          ],
        },
      });
      await grok.keepHooks(HOOKS.slice(0, 1));
      await expect(readFile(file, "utf8")).resolves.not.toContain("Stop");
      await expect(grok.stamp(`${executable}-gone`)).resolves.toBeNull();
    } finally {
      await close();
    }
  });
});
