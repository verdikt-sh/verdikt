import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  stat,
  utimes,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FakeGrokAdapter } from "@repo/core/modules/grok/adapters/grok/fake-grok.adapter";
import type {
  GrokConversationPlace,
  GrokHook,
  GrokPort,
} from "@repo/core/modules/grok/adapters/grok/grok.port";
import { NodeGrokAdapter } from "@repo/core/modules/grok/adapters/grok/node-grok.adapter";
import { shellOver } from "@repo/core/test-utils/codex-testing";
import { FakeShellEnvironmentAdapter } from "@repo/core/test-utils/fake-adapters";
import { grokProjectsIn } from "@repo/core/test-utils/grok-usage-testing";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

type Told = "in" | "out" | "nothing" | "failure";

interface Opened {
  grok: GrokPort;
  executable: string;
  home: string;
  wrote: (conversationId: string, lines: readonly string[]) => Promise<void>;
  untrusted: (name: string) => Promise<string>;
  held: (conversationId: string, place: GrokConversationPlace) => Promise<void>;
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
if (args.join(" ") === "inspect --json") {
  const { basename } = require("node:path");
  const trusted = process.env.GROK_FOLDER_TRUST === "0" || basename(process.cwd()) === "trusted";
  const projectInstructions = [{ scope: "global" }, ...(trusted && basename(process.cwd()) !== "bare" ? [{ scope: "project" }] : [])];
  console.error("a warning");
  console.log(JSON.stringify({ cwd: process.cwd(), skills: ${JSON.stringify(SKILLS)}, projectTrusted: trusted, projectInstructions }));
}
if (args[0] === "sessions") require("node:fs").appendFileSync(__filename + ".deleted", args.slice(1).join(" "));
if (args.includes("--single")) {
  const asked = require("node:fs").readFileSync(0, "utf8");
  if (asked === "fail") process.exit(1);
  console.error("a warning");
  console.log(JSON.stringify({ text: "Answer to " + asked, is_error: asked === "refuse" }));
}
if (args[0] === "whoami") console.log(${JSON.stringify(SAID[told])});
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
      printFolder: join(root, "print"),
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
    untrusted: async (name) => {
      const folder = join(root, name);
      await mkdir(folder, { recursive: true });
      return folder;
    },
    held: async (id, { folder, addedFolders, sandbox }) => {
      const kept = join(home, "agent-host/sessions", id);
      await mkdir(kept, { recursive: true });
      await writeFile(
        join(kept, "meta.json"),
        JSON.stringify({ workspacePaths: [folder, ...addedFolders] }),
      );
      await writeFile(join(kept, "grok-sandbox-profile"), `${sandbox ?? ""}\n`);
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
    untrusted: (name) => {
      if (name === "repo") {
        grok.untrusted.add(`/work/${name}`);
      }
      return Promise.resolve(`/work/${name}`);
    },
    held: (id, place) => {
      grok.heldIn(id, place);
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
      grok.conversationLines(grokProjectsIn(home), CONVERSATION),
    ).resolves.toBeNull();

    await wrote(CONVERSATION, LINES);

    await expect(
      grok.conversationLines(grokProjectsIn(home), CONVERSATION),
    ).resolves.toEqual(LINES);
    await expect(
      grok.conversationLines(grokProjectsIn(home), "other"),
    ).resolves.toBeNull();
  });

  it.each([
    { folder: "repo", skips: true },
    { folder: "trusted", skips: false },
    { folder: "bare", skips: false },
  ])(
    "says whether Grok leaves out the instructions of the project in the folder $folder: $skips",
    async ({ folder, skips }) => {
      const { grok, executable, untrusted } = await open();

      await expect(
        grok.skipsInstructions(executable, {
          folder: await untrusted(folder),
          env: {},
        }),
      ).resolves.toBe(skips);
    },
  );

  it("says whether Grok trusts a folder", async () => {
    const { grok, executable, untrusted } = await open();

    await expect(
      grok.isTrusted(executable, { folder: await untrusted("repo"), env: {} }),
    ).resolves.toBe(false);
    await expect(
      grok.isTrusted(executable, {
        folder: await untrusted("trusted"),
        env: {},
      }),
    ).resolves.toBe(true);
  });

  it("reads where a conversation started, the folders added to it and its sandbox", async () => {
    const { grok, home, held } = await open();
    const place = {
      folder: "/work/repo",
      addedFolders: ["/work/servers"],
      sandbox: "read-only",
    };
    await held(CONVERSATION, place);

    await expect(grok.conversationPlace(home, CONVERSATION)).resolves.toEqual(
      place,
    );
    await expect(grok.conversationPlace(home, "other")).resolves.toBeNull();
  });

  it("gives the folder of the plugin that holds the hooks", async () => {
    const { grok } = await open();

    const folder = await grok.keepHooks(HOOKS);

    await expect(grok.keepHooks(HOOKS)).resolves.toBe(folder);
  });
});

describe("NodeGrokAdapter", () => {
  it("prints an answer in a conversation it is given, and nothing when Grok fails, refuses or says too much", async () => {
    const { grok, executable, close } = await onDisk("in");
    const printed = (prompt: string, given = {}) =>
      grok.printed(executable, {
        conversationId: CONVERSATION,
        prompt,
        env: {},
        timeoutMs: 10_000,
        maxBytes: 100,
        signal: null,
        ...given,
      });
    try {
      await expect(printed("this")).resolves.toBe("Answer to this");
      await expect(printed("fail")).resolves.toBeNull();
      await expect(printed("refuse")).resolves.toBeNull();
      await expect(printed("this", { maxBytes: 3 })).resolves.toBeNull();
      await expect(
        printed("this", { signal: AbortSignal.abort() }),
      ).resolves.toBeNull();
      await grok.deleteConversation(executable, {
        conversationId: CONVERSATION,
        env: {},
      });
      await expect(readFile(`${executable}.deleted`, "utf8")).resolves.toBe(
        `delete ${CONVERSATION}`,
      );
    } finally {
      await close();
    }
  });

  it("keeps the servers of each step in its own folder of one repository, and drops the ones of a month ago", async () => {
    const { grok, home, close } = await onDisk("in");
    const root = join(home, "workspaces/verdikt");
    try {
      const old = await grok.keepServers({ root, name: "old", config: "{}" });
      const past = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
      await utimes(join(old, ".mcp.json"), past, past);

      const folder = await grok.keepServers({ root, name: "one", config: "1" });
      await grok.keepServers({ root, name: "one", config: "2" });

      await expect(readFile(join(folder, ".mcp.json"), "utf8")).resolves.toBe(
        "2",
      );
      await expect(readFile(join(root, ".git/HEAD"), "utf8")).resolves.toBe(
        "ref: refs/heads/main\n",
      );
      await expect(stat(old)).rejects.toThrow("ENOENT");
    } finally {
      await close();
    }
  });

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
