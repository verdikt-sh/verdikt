import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { settingsIn } from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.mapper";
import type {
  CodexCliPort,
  CodexHook,
  CodexPrintRequest,
  CodexSettings,
} from "@repo/core/modules/codex/adapters/codex-cli/codex-cli.port";
import { FakeCodexCliAdapter } from "@repo/core/modules/codex/adapters/codex-cli/fake-codex-cli.adapter";
import { NodeCodexCliAdapter } from "@repo/core/modules/codex/adapters/codex-cli/node-codex-cli.adapter";
import { shellOver } from "@repo/core/test-utils/codex-testing";
import { FakeShellEnvironmentAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

interface Codex {
  signedIn: boolean;
  ownProvider: boolean;
  trusts: boolean;
  broken: boolean;
}

interface Printed {
  args: string[];
  cwd: string;
  said: string;
}

interface Opened {
  cli: CodexCliPort;
  executable: string;
  homes: () => Promise<Record<string, string>>;
  printed: () => Promise<Printed>;
  close: () => Promise<void>;
}

const SOUND: Codex = {
  signedIn: true,
  ownProvider: false,
  trusts: true,
  broken: false,
};
const SETTINGS: CodexSettings = {
  instructions: "Answer in haiku.",
  model: "gpt-5.5",
  serviceTier: "fast",
  sandboxMode: "read-only",
  permissionProfile: "mine",
  writableRoots: ["/opt/shared"],
  networkAccess: true,
  ownServer: false,
  credentialStore: "keyring",
  shellEnvironment: {
    narrows: true,
    path: "/opt/mine",
    includeOnly: [],
  },
  foldersKnown: ["/work/repo"],
};
const USERS_HOME = "/home/ada/.codex";

const HOOKS: readonly CodexHook[] = ["SessionStart", "Stop"].map((event) => ({
  event,
  matcher: null,
  command: `"$VERDIKT_COMMAND" hook ${event}`,
  timeoutSeconds: 2,
}));

const LISTED = {
  slug: "gpt-5.5",
  display_name: "GPT-5.5",
  description: "Frontier model for complex coding.",
  visibility: "list",
  default_reasoning_level: "medium",
  supported_reasoning_levels: ["low", "medium", "high", "xhigh", "ultra"].map(
    (effort) => ({ effort, description: effort }),
  ),
  service_tiers: [{ id: "priority", name: "Fast" }],
};

const REVIEW = {
  name: "review",
  description: "Read a diff.",
  scope: "repo",
  path: "/work/repo/.agents/skills/review/SKILL.md",
};

const OFF = { ...REVIEW, name: "off", scope: "user" };

function programOf(
  { signedIn, ownProvider, trusts, broken }: Codex,
  homes: string,
): string {
  return `#!${process.execPath}
const { appendFileSync } = require("node:fs");
const { createInterface } = require("node:readline");
const args = process.argv.slice(2);
const asked = !args.includes("app-server") ? args[0] : args.length === 1 ? "home" : "trust";
appendFileSync(${JSON.stringify(homes)}, JSON.stringify([asked, process.env.CODEX_HOME ?? null]) + "\\n");
if (${String(broken)}) process.exit(3);
if (asked === "debug") {
  console.log(JSON.stringify({ models: ${JSON.stringify([LISTED, { ...LISTED, slug: "internal", visibility: "hide" }])} }));
} else if (asked === "exec") {
  const { readFileSync, writeFileSync } = require("node:fs");
  const said = readFileSync(0, "utf8");
  writeFileSync(${JSON.stringify(homes)} + ".print", JSON.stringify({ args, cwd: process.cwd(), said }));
  console.error("a warning");
  if (args.includes("gpt-refused")) process.exit(1);
  if (said === "wait") setTimeout(() => undefined, 60_000);
  else console.log("Answer to " + said);
} else if (asked === "login") {
  console.error(${JSON.stringify(signedIn ? "Logged in using ChatGPT" : "Not logged in")});
  process.exitCode = ${signedIn ? "0" : "1"};
} else if (asked === "home") {
  createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, method, params } = JSON.parse(line);
    if (method === "skills/list") {
      appendFileSync(${JSON.stringify(homes)}, JSON.stringify(["skills", process.env.CODEX_HOME ?? null]) + "\\n");
      console.log(JSON.stringify({ id, result: { data: params.cwds.map((cwd) => ({ cwd, errors: [], skills: [${JSON.stringify({ ...REVIEW, enabled: true })}, ${JSON.stringify({ ...OFF, enabled: false })}] })) } }));
    }
    if (method === "account/read") console.log(JSON.stringify({ id, result: { account: null, requiresOpenaiAuth: ${String(!ownProvider)} } }));
    if (method === "config/read") console.log(JSON.stringify({ id, result: { config: { model: "gpt-5.5", service_tier: "fast", sandbox_mode: "read-only", default_permissions: "mine", model_provider: "openai", cli_auth_credentials_store: "keyring", shell_environment_policy: { inherit: "core", exclude: null, include_only: null, set: { PATH: "/opt/mine" } }, sandbox_workspace_write: { writable_roots: ["/opt/shared"], network_access: true }, developer_instructions: "Answer in haiku.", projects: { "/work/repo": { trust_level: "trusted" }, "/work/other": {} } } } }));
  });
} else if (asked === "trust") {
  const given = args.flatMap((arg) => {
    const read = /^hooks\\.(\\w+)=.*command=("(?:[^"\\\\]|\\\\.)*")/.exec(arg);
    return read === null ? [] : [{ event: read[1], command: JSON.parse(read[2]) }];
  });
  createInterface({ input: process.stdin }).on("line", (line) => {
    const { id, method } = JSON.parse(line);
    if (method === "initialize") console.log(JSON.stringify({ id, result: {} }));
    if (method !== "hooks/list") return;
    console.log(JSON.stringify({ method: "remoteControl/status/changed", params: {} }));
    console.log(JSON.stringify({ id, result: { data: [{ hooks: [
      { key: "/home/ada/.codex/hooks.json:stop:0:0", command: "notify", source: "user", currentHash: "sha256:theirs" },
      ...given.slice(0, ${trusts ? "undefined" : "1"}).map(({ event, command }) => ({ key: "/<session-flags>/config.toml:" + event + ":0:0", command, source: "sessionFlags", currentHash: "sha256:" + event })),
    ] }] } }));
  });
}
`;
}

async function onDisk(codex: Codex): Promise<Opened> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-codex-cli-"));
  const executable = join(root, "bin", "codex");
  const homes = join(root, "homes.ndjson");
  const bed = await bootRealProcessService();
  const shell = new FakeShellEnvironmentAdapter();
  shell.launchEnv = { PATH: "/usr/bin:/bin", CODEX_HOME: USERS_HOME };
  await mkdir(join(root, "bin"));
  await writeFile(homes, "");
  await writeFile(executable, programOf(codex, homes), { mode: 0o755 });
  return {
    cli: new NodeCodexCliAdapter({
      home: join(root, "codex-home"),
      printFolder: join(root, "codex-print"),
      processes: bed.service,
      shell: shellOver(shell),
      logger: bed.logger,
    }),
    executable,
    homes: async () => {
      const told = (await readFile(homes, "utf8")).split("\n").filter(Boolean);
      return Object.fromEntries(
        told.map((line): [string, string] => {
          const [asked, home] = JSON.parse(line) as [string, string];
          return [asked, home.replace(root, "")];
        }),
      );
    },
    printed: async () =>
      JSON.parse(await readFile(`${homes}.print`, "utf8")) as Printed,
    close: async () => {
      await bed.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function inMemory(codex: Codex): Promise<Opened> {
  const cli = new FakeCodexCliAdapter();
  cli.signedIn = codex.broken ? null : codex.signedIn || codex.ownProvider;
  cli.trust = Promise.resolve(
    codex.trusts && !codex.broken ? "given" : "refused",
  );
  cli.settings = codex.broken ? null : SETTINGS;
  cli.skills = [{ ...REVIEW, file: REVIEW.path }].map(
    ({ path: _, ...skill }) => skill,
  );
  if (codex.broken) {
    cli.models = null;
    cli.skills = null;
  }
  return Promise.resolve({
    cli,
    executable: "/fake/bin/codex",
    homes: () => Promise.resolve({}),
    printed: () => Promise.reject(new Error("nothing printed")),
    close: () => Promise.resolve(),
  });
}

describe.each([
  { name: "NodeCodexCliAdapter", create: onDisk },
  { name: "FakeCodexCliAdapter", create: inMemory },
])("$name keeps the Codex CLI port's contract", ({ create }) => {
  const opened: Opened[] = [];

  async function open(change: Partial<Codex> = {}): Promise<Opened> {
    const created = await create({ ...SOUND, ...change });
    opened.push(created);
    return created;
  }

  afterEach(async () => {
    await Promise.all(opened.splice(0).map((created) => created.close()));
  });

  it("reads the models Codex offers, without the hidden ones", async () => {
    const { cli, executable } = await open();

    await expect(cli.listedModels(executable)).resolves.toEqual([
      {
        slug: "gpt-5.5",
        displayName: "GPT-5.5",
        description: "Frontier model for complex coding.",
        efforts: ["low", "medium", "high", "xhigh", "ultra"],
        tiers: ["priority"],
        defaultTier: null,
      },
    ]);
  });

  it.each([true, false])(
    "says whether the user is signed in: %s",
    async (signedIn) => {
      const { cli, executable } = await open({ signedIn });

      await expect(cli.isSignedIn(executable)).resolves.toBe(signedIn);
    },
  );

  it("counts a user whose settings name a provider that needs no sign-in as signed in", async () => {
    const { cli, executable } = await open({
      signedIn: false,
      ownProvider: true,
    });

    await expect(cli.isSignedIn(executable)).resolves.toBe(true);
  });

  it("gives a key and a hash for each hook of Verdikt, never for one of the user", async () => {
    const { cli, executable } = await open();
    const trust = await cli.trustOf(executable, HOOKS);

    expect(trust?.map(({ hash }) => hash)).toEqual([
      "sha256:SessionStart",
      "sha256:Stop",
    ]);
    expect(trust?.every(({ key }) => key.startsWith("/<session-flags>/"))).toBe(
      true,
    );
  });

  it("gives no trust at all when Codex leaves a hook out", async () => {
    const { cli, executable } = await open({ trusts: false });

    await expect(cli.trustOf(executable, HOOKS)).resolves.toBeNull();
  });

  it("reads the settings the user made in Codex", async () => {
    const { cli, executable } = await open();

    await expect(cli.ownSettings(executable)).resolves.toEqual(SETTINGS);
  });

  it("reads the skills Codex finds in a folder, without the ones turned off", async () => {
    const { cli, executable } = await open();

    await expect(cli.listedSkills(executable, "/work/repo")).resolves.toEqual([
      {
        name: "review",
        description: "Read a diff.",
        scope: "repo",
        file: "/work/repo/.agents/skills/review/SKILL.md",
      },
    ]);
  });

  it("answers nothing when the program fails", async () => {
    const { cli, executable } = await open({ broken: true });

    await expect(cli.listedModels(executable)).resolves.toBeNull();
    await expect(cli.isSignedIn(executable)).resolves.toBeNull();
    await expect(cli.trustOf(executable, HOOKS)).resolves.toBeNull();
    await expect(cli.ownSettings(executable)).resolves.toBeNull();
    await expect(
      cli.listedSkills(executable, "/work/repo"),
    ).resolves.toBeNull();
  });
});

const PRINT: CodexPrintRequest = {
  model: "gpt-5.5",
  system: 'Write "one" title.',
  prompt: "Fix the login",
  credentialStore: "keyring",
  timeoutMs: 10_000,
  maxBytes: 100,
  env: {},
  signal: null,
};

describe("NodeCodexCliAdapter", () => {
  it("prints an answer in an empty folder, leaves no session and none of the user's settings in", async () => {
    const { cli, executable, printed, close } = await onDisk(SOUND);
    try {
      await expect(cli.printed(executable, PRINT)).resolves.toEqual({
        kind: "answered",
        text: "Answer to Fix the login",
      });

      const { args, cwd, said } = await printed();
      expect(said).toBe("Fix the login");
      expect(cwd).toMatch(/\/codex-print$/u);
      expect(args).toEqual(
        expect.arrayContaining([
          "--ephemeral",
          "--ignore-user-config",
          "--ignore-rules",
          "read-only",
          "gpt-5.5",
          'instructions="Write \\"one\\" title."',
          'cli_auth_credentials_store="keyring"',
          "features.hooks=false",
          "features.shell_tool=false",
        ]),
      );
      expect(args.at(-1)).toBe("-");
    } finally {
      await close();
    }
  });

  it("tells a print Codex refused from one that was stopped", async () => {
    const { cli, executable, close } = await onDisk(SOUND);
    const printed = (change: Partial<CodexPrintRequest>) =>
      cli.printed(executable, { ...PRINT, ...change });
    try {
      await expect(printed({ model: "gpt-refused" })).resolves.toEqual({
        kind: "refused",
      });
      await expect(printed({ maxBytes: 3 })).resolves.toEqual({
        kind: "refused",
      });
      await expect(
        printed({ prompt: "wait", timeoutMs: 1000 }),
      ).resolves.toEqual({ kind: "stopped" });
      await expect(printed({ signal: AbortSignal.abort() })).resolves.toEqual({
        kind: "stopped",
      });
    } finally {
      await close();
    }
  });

  it.each([
    'model_provider: "gateway"',
    'openai_base_url: "https://gateway.test"',
    'chatgpt_base_url: "https://gateway.test"',
  ])("says when the user has a server of their own: %s", (setting) => {
    const [key = "", value = ""] = setting.split(": ");
    const line = `{"id":2,"result":{"config":{"${key}":${value}}}}`;

    expect(settingsIn(line)?.ownServer).toBe(true);
  });

  it.each([
    'model_provider: "openai"',
    'openai_base_url: "https://api.openai.com/v1"',
    'chatgpt_base_url: "https://chatgpt.com/backend-api/"',
  ])("takes what Codex fills in by default for no server: %s", (setting) => {
    const [key = "", value = ""] = setting.split(": ");
    const line = `{"id":2,"result":{"config":{"${key}":${value}}}}`;

    expect(settingsIn(line)?.ownServer).toBe(false);
  });

  it("opens the Codex home of the user for the sign-in, the settings and the skills alone", async () => {
    const { cli, executable, homes, close } = await onDisk(SOUND);
    try {
      await cli.listedModels(executable);
      await cli.trustOf(executable, HOOKS);
      await cli.isSignedIn(executable);
      await cli.ownSettings(executable);
      await cli.listedSkills(executable, "/work/repo");

      await expect(homes()).resolves.toEqual({
        debug: "/codex-home",
        trust: "/codex-home",
        login: USERS_HOME,
        home: USERS_HOME,
        skills: USERS_HOME,
      });
    } finally {
      await close();
    }
  });
});
