import { CqrsModule } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { ENV_FILE_PORT } from "@repo/core/modules/flow-secret/adapters/env-file/env-file.port";
import type { InMemoryEnvFileAdapter } from "@repo/core/modules/flow-secret/adapters/env-file/in-memory-env-file.adapter";
import {
  SECRET_FILE_PORT,
  type SecretFilePort,
} from "@repo/core/modules/flow-secret/adapters/secret-file/secret-file.port";
import { CoreFlowSecretModule } from "@repo/core/modules/flow-secret/flow-secret.module";
import {
  FLOW_SECRETS,
  FlowSecretService,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import { SecretMaskService } from "@repo/core/modules/flow-secret/services/secret-mask/secret-mask.service";
import type { SecretRead } from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";
import { CoreShellEnvironmentModule } from "@repo/core/modules/shell-environment/shell-environment.module";
import { ShellEnvironmentService } from "@repo/core/modules/shell-environment/shell-environment.service";
import { createCoreTestingModule } from "@repo/core/test-utils/core-testing";
import {
  FakeShellEnvironmentAdapter,
  InMemoryDatabaseDialectAdapter,
  InMemorySecretStoreAdapter,
  SECRET_STORE_PORT,
  SHELL_ENVIRONMENT_PORT,
} from "@repo/core/test-utils/fake-adapters";
import { afterEach, describe, expect, it, type MockInstance, vi } from "vitest";

const TOKEN = "xoxb-planted-token-value";
const NO_KEYRING = new InMemorySecretStoreAdapter({
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
});

function rekeyed(): {
  store: InMemorySecretStoreAdapter;
  replaced: MockInstance<InMemorySecretStoreAdapter["replace"]>;
} {
  const store = new InMemorySecretStoreAdapter({
    encrypt: (value) => Promise.resolve(`new:${value}`),
    decrypt: (cipher) =>
      Promise.resolve(cipher.startsWith("new:") ? cipher.slice(4) : null),
  });
  const read = vi
    .spyOn(store, "read")
    .mockResolvedValue({ state: "unreadable" });
  const replace = store.replace.bind(store);
  const replaced = vi
    .spyOn(store, "replace")
    .mockImplementation(async (name, write) => {
      const done = await replace(name, write);
      read.mockRestore();
      return done;
    });
  return { store, replaced };
}

describe("FlowSecretService", () => {
  let module: TestingModule;

  afterEach(async () => {
    await module.close();
  });

  async function boot({
    keyring = true,
    store = keyring ? null : NO_KEYRING,
  }: {
    keyring?: boolean;
    store?: InMemorySecretStoreAdapter | null;
  } = {}): Promise<FlowSecretService> {
    ({ module } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      env: { VERDIKT_HOST_ADAPTERS: "fake" },
      imports: [
        CqrsModule.forRoot(),
        CoreShellEnvironmentModule,
        CoreFlowSecretModule,
      ],
      ...(store === null
        ? {}
        : { overrides: [{ provide: SECRET_STORE_PORT, useValue: store }] }),
    }));
    return module.get(FlowSecretService);
  }

  function shell(env: Record<string, string>): void {
    const port = module.get<symbol, FakeShellEnvironmentAdapter>(
      SHELL_ENVIRONMENT_PORT,
      { strict: false },
    );
    port.launchEnv = { ...port.launchEnv, ...env };
  }

  function envFile(): InMemoryEnvFileAdapter {
    return module.get<symbol, InMemoryEnvFileAdapter>(ENV_FILE_PORT, {
      strict: false,
    });
  }

  it("keeps a secret in the keychain and shows only its name and a hidden preview", async () => {
    const secrets = await boot();

    await expect(
      secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "set" });

    const overview = await secrets.overview();
    expect(overview).toMatchObject({ place: "keychain", fileOffered: false });
    expect(overview.secrets).toEqual([
      expect.objectContaining({ name: "SLACK_BOT_TOKEN", preview: "xoxb••••" }),
    ]);
    expect(JSON.stringify(overview)).not.toContain(TOKEN);
  });

  it("gives a step only the secrets it names, looked up on this device then in the shell", async () => {
    const secrets = await boot();
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });
    await secrets.set({
      name: "OTHER_TOKEN",
      value: "other-token-1",
      flows: null,
      tools: [],
    });
    shell({ LINEAR_TOKEN: "lin_from_the_shell" });

    await expect(
      secrets.environmentFor({
        flow: "ship-compare",
        names: ["SLACK_BOT_TOKEN", "LINEAR_TOKEN", "DEPLOY_KEY"],
      }),
    ).resolves.toEqual({
      env: { SLACK_BOT_TOKEN: TOKEN, LINEAR_TOKEN: "lin_from_the_shell" },
      missing: ["DEPLOY_KEY"],
      unreadable: false,
    });
  });

  it("never puts a secret it keeps in the environment an agent starts with", async () => {
    const secrets = await boot();
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });
    await secrets.environmentFor({ flow: "ship", names: ["SLACK_BOT_TOKEN"] });

    const agent = module.get(ShellEnvironmentService).agentEnvironment({});

    expect(agent).not.toHaveProperty("SLACK_BOT_TOKEN");
    expect(Object.values(agent)).not.toContain(TOKEN);
  });

  it("says before launch which secrets are found, where, and which are missing or kept for other flows", async () => {
    const secrets = await boot();
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: ["deploy"],
      tools: [],
    });
    shell({ LINEAR_TOKEN: "lin_from_the_shell" });

    await expect(
      secrets.lookup({
        flow: "ship-compare",
        names: ["SLACK_BOT_TOKEN", "LINEAR_TOKEN", "DEPLOY_KEY"],
      }),
    ).resolves.toEqual([
      { name: "SLACK_BOT_TOKEN", found: "limited", ready: false },
      { name: "LINEAR_TOKEN", found: "shell", ready: true },
      { name: "DEPLOY_KEY", found: "missing", ready: false },
    ]);
  });

  it("masks every secret it keeps, its replaced value, and a shell secret a step got", async () => {
    const secrets = await boot();
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: "xoxb-the-old-one",
      flows: null,
      tools: [],
    });
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });
    shell({ LINEAR_TOKEN: "lin_from_the_shell" });
    await secrets.environmentFor({ flow: "ship", names: ["LINEAR_TOKEN"] });
    const masks = module.get(SecretMaskService);

    expect(masks.text(`${TOKEN} xoxb-the-old-one lin_from_the_shell`)).toBe(
      "•••• SLACK_BOT_TOKEN •••• •••• LINEAR_TOKEN",
    );
  });

  it("masks each line of a secret it keeps on several lines, replaced or not, as a log is masked by line", async () => {
    const secrets = await boot();
    for (const value of [
      "old-first-line\nold-second-line",
      "first-line-1\r\nsecond-line-2",
    ]) {
      await secrets.set({ name: "SIGNING_KEY", value, flows: null, tools: [] });
    }

    expect(
      ["got second-line-2", "got old-second-line"].map((line) =>
        secrets.maskText(line),
      ),
    ).toEqual(["got •••• SIGNING_KEY", "got ••••"]);
  });

  it("stores nothing on Linux without a keyring until the user agrees to the file", async () => {
    const secrets = await boot({ keyring: false });
    vi.spyOn(module.get(CoreConfigService), "getHostPlatform").mockReturnValue(
      "linux",
    );
    const file = module.get<symbol, SecretFilePort>(SECRET_FILE_PORT, {
      strict: false,
    });

    await expect(secrets.overview()).resolves.toMatchObject({
      place: null,
      fileOffered: true,
    });
    await expect(
      secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "no-place" });
    await expect(file.read()).resolves.toBeNull();

    await expect(secrets.keepInFile()).resolves.toBe(true);
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });

    await expect(secrets.overview()).resolves.toMatchObject({ place: "file" });
    await expect(file.read()).resolves.toContain(`SLACK_BOT_TOKEN="${TOKEN}"`);
  });

  it("never offers the plain text file on macOS", async () => {
    const secrets = await boot({ keyring: false });
    vi.spyOn(module.get(CoreConfigService), "getHostPlatform").mockReturnValue(
      "darwin",
    );

    await expect(secrets.overview()).resolves.toMatchObject({
      fileOffered: false,
    });
    await expect(secrets.keepInFile()).resolves.toBe(false);
  });

  it("adds a secret that is not kept yet, and leaves one that is as it was set", async () => {
    const secrets = await boot();
    const typed = { name: "A_KEY", value: TOKEN, flows: null, tools: [] };
    await expect(secrets.add(typed)).resolves.toEqual({ state: "set" });
    await secrets.set({ ...typed, value: `${TOKEN}-new`, flows: ["ship"] });

    await expect(secrets.add(typed)).resolves.toEqual({ state: "exists" });

    expect((await secrets.overview()).secrets).toMatchObject([
      { name: "A_KEY", flows: ["ship"] },
    ]);
    await expect(
      secrets.environmentFor({ flow: "ship", names: ["A_KEY"] }),
    ).resolves.toMatchObject({ env: { A_KEY: `${TOKEN}-new` } });
  });

  it("adds nothing over secrets it cannot read", async () => {
    const { store, replaced } = rekeyed();
    const secrets = await boot({ store });

    await expect(
      secrets.add({ name: "A_KEY", value: TOKEN, flows: null, tools: [] }),
    ).resolves.toEqual({ state: "unreadable" });
    expect(replaced).not.toHaveBeenCalled();
  });

  it("forgets a secret, and a step that names it then misses it", async () => {
    const secrets = await boot();
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });

    await secrets.forget("SLACK_BOT_TOKEN");

    await expect(
      secrets.environmentFor({ flow: "ship", names: ["SLACK_BOT_TOKEN"] }),
    ).resolves.toEqual({
      env: {},
      missing: ["SLACK_BOT_TOKEN"],
      unreadable: false,
    });
  });

  it("gives no secret and no mask while the secrets it keeps cannot be read", async () => {
    const locked = new InMemorySecretStoreAdapter({
      encrypt: (value) => Promise.resolve(value),
      decrypt: () => Promise.resolve(null),
    });
    await locked.write(FLOW_SECRETS, {
      value: "{}",
      signal: new AbortController().signal,
    });
    const secrets = await boot({ store: locked });

    await expect(
      secrets.environmentFor({ flow: "ship", names: ["SLACK_BOT_TOKEN"] }),
    ).resolves.toEqual({
      env: {},
      missing: ["SLACK_BOT_TOKEN"],
      unreadable: true,
    });
    await expect(
      secrets.lookup({ flow: "ship", names: ["SLACK_BOT_TOKEN"] }),
    ).resolves.toEqual([
      { name: "SLACK_BOT_TOKEN", found: "unreadable", ready: false },
    ]);
    await expect(secrets.byteMask()).resolves.toBeNull();
    await expect(
      secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "unreadable" });
    await expect(secrets.overview()).resolves.toMatchObject({
      unreadable: true,
      place: null,
    });
  });

  it("starts a new shelf with a secret entered again, once the keychain works but cannot decrypt the old one", async () => {
    const { store, replaced } = rekeyed();
    const secrets = await boot({ store });

    await expect(secrets.overview()).resolves.toMatchObject({
      unreadable: true,
      place: "keychain",
      secrets: [],
    });
    await expect(
      secrets.set({ name: "slack", value: TOKEN, flows: null, tools: [] }),
    ).resolves.toEqual({ state: "refused", reason: "name" });
    expect(replaced).not.toHaveBeenCalled();
    await expect(
      secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "set" });

    expect(replaced).toHaveBeenCalledTimes(1);
    await expect(secrets.overview()).resolves.toMatchObject({
      unreadable: false,
      place: "keychain",
      secrets: [{ name: "SLACK_BOT_TOKEN" }],
    });
    await expect(
      secrets.environmentFor({ flow: "ship", names: ["SLACK_BOT_TOKEN"] }),
    ).resolves.toEqual({
      env: { SLACK_BOT_TOKEN: TOKEN },
      missing: [],
      unreadable: false,
    });
  });

  it("remembers when the new shelf started, through later changes", async () => {
    const secrets = await boot({ store: rekeyed().store });
    const at = module.get(ClockService).now();

    await secrets.set({
      name: "FIRST_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });
    await secrets.set({
      name: "OTHER_TOKEN",
      value: `${TOKEN}2`,
      flows: null,
      tools: [],
    });
    await secrets.forget("FIRST_TOKEN");

    await expect(secrets.byteMask()).resolves.toMatchObject({ since: at });
  });

  it("stays unreadable when the new shelf cannot be written", async () => {
    const { store, replaced } = rekeyed();
    replaced.mockResolvedValue(false);
    const secrets = await boot({ store });

    await expect(
      secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "unwritable" });

    await expect(secrets.byteMask()).resolves.toBeNull();
    await expect(secrets.overview()).resolves.toMatchObject({
      unreadable: true,
    });
  });

  it("does not let a read that began before a change take the masks back", async () => {
    const { store, replaced } = rekeyed();
    const secrets = await boot({ store });
    const slow = Promise.withResolvers<SecretRead>();
    const early: Promise<unknown>[] = [];
    replaced.mockImplementation(() => {
      vi.mocked(store.read).mockReturnValueOnce(slow.promise);
      early.push(secrets.overview());
      return Promise.resolve(true);
    });

    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });
    slow.resolve({ state: "absent" });
    await Promise.all(early);

    expect(early).toHaveLength(1);
    expect(secrets.maskText(`echo ${TOKEN}`)).not.toContain(TOKEN);
    await expect(secrets.overview()).resolves.toMatchObject({
      secrets: [{ name: "SLACK_BOT_TOKEN" }],
    });
  });

  it("offers the secrets file on a Linux whose keyring is gone, and leaves the old secrets in the store", async () => {
    const gone = new InMemorySecretStoreAdapter({
      encrypt: () => Promise.resolve(null),
      decrypt: () => Promise.resolve(null),
    });
    vi.spyOn(gone, "read").mockResolvedValue({ state: "unreadable" });
    const replaced = vi.spyOn(gone, "replace");
    const secrets = await boot({ store: gone });
    const at = module.get(ClockService).now();
    const platform = vi.spyOn(module.get(CoreConfigService), "getHostPlatform");

    platform.mockReturnValue("darwin");
    await expect(secrets.overview()).resolves.toMatchObject({
      fileOffered: false,
    });
    await expect(secrets.keepInFile()).resolves.toBe(false);
    platform.mockReturnValue("linux");
    await expect(secrets.overview()).resolves.toMatchObject({
      unreadable: true,
      place: null,
      fileOffered: true,
    });
    await expect(secrets.keepInFile()).resolves.toBe(true);

    await expect(secrets.overview()).resolves.toMatchObject({
      unreadable: false,
      place: "file",
      fileOffered: false,
    });
    await expect(secrets.byteMask()).resolves.toMatchObject({ since: at });
    expect(replaced).not.toHaveBeenCalled();
  });

  it("replaces a secrets file it cannot understand when a secret is entered again", async () => {
    const secrets = await boot();
    const file = module.get<symbol, SecretFilePort>(SECRET_FILE_PORT, {
      strict: false,
    });
    await file.write("# verdikt {broken\nSLACK_BOT_TOKEN=xoxb-old-value\n");
    const replaced = vi.spyOn(file, "replace");

    await expect(secrets.overview()).resolves.toMatchObject({
      unreadable: true,
      place: "file",
    });
    await expect(
      secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      }),
    ).resolves.toEqual({ state: "set" });

    expect(replaced).toHaveBeenCalledTimes(1);
    await expect(file.read()).resolves.toContain(TOKEN);
  });

  it("reads the secrets it keeps again once the keychain lets it", async () => {
    let unlocked = true;
    const keychain = new InMemorySecretStoreAdapter({
      encrypt: (value) => Promise.resolve(value),
      decrypt: (value) => Promise.resolve(unlocked ? value : null),
    });
    const secrets = await boot({ store: keychain });
    await secrets.set({
      name: "SLACK_BOT_TOKEN",
      value: TOKEN,
      flows: null,
      tools: [],
    });
    await module.close();
    unlocked = false;
    const again = await boot({ store: keychain });

    await expect(again.overview()).resolves.toMatchObject({
      unreadable: true,
      secrets: [],
    });
    unlocked = true;

    await expect(again.overview()).resolves.toMatchObject({
      unreadable: false,
      secrets: [{ name: "SLACK_BOT_TOKEN" }],
    });
  });

  describe("for a tool", () => {
    const ROOT = "/repo";
    const FROM_FILE = "env-file-planted-value";

    function asked(...names: string[]) {
      return { tool: "videos/search", repoRoot: ROOT, names };
    }

    it("looks on this device, then in the .env of the project, never in the shell", async () => {
      const secrets = await boot();
      await secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      });
      envFile().put(ROOT, {
        SLACK_BOT_TOKEN: "not-this-one",
        API_KEY: FROM_FILE,
        BLANK: "",
      });
      shell({ LINEAR_TOKEN: "lin_from_the_shell" });
      const request = asked(
        "SLACK_BOT_TOKEN",
        "API_KEY",
        "BLANK",
        "LINEAR_TOKEN",
      );

      await expect(secrets.lookupForTool(request)).resolves.toEqual({
        secrets: [
          { name: "SLACK_BOT_TOKEN", found: "device", ready: true },
          { name: "API_KEY", found: "env-file", ready: true },
          { name: "BLANK", found: "missing", ready: false },
          { name: "LINEAR_TOKEN", found: "missing", ready: false },
        ],
        envFileUnreadable: false,
      });
      await expect(secrets.environmentForTool(request)).resolves.toEqual({
        env: { SLACK_BOT_TOKEN: TOKEN, API_KEY: FROM_FILE },
        missing: ["BLANK", "LINEAR_TOKEN"],
        limited: [],
        unreadable: false,
        envFileUnreadable: false,
      });
      await vi.waitFor(async () => {
        const { secrets: kept } = await secrets.overview();
        expect(kept[0]?.usedAt).toEqual(module.get(ClockService).now());
      });
    });

    it("writes the secrets once however often a tool that runs every minute gets one", async () => {
      const store = new InMemorySecretStoreAdapter();
      const secrets = await boot({ store });
      await secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      });
      const write = vi.spyOn(store, "write");

      for (let run = 0; run < 5; run += 1) {
        await secrets.environmentForTool(asked("SLACK_BOT_TOKEN"));
      }
      await secrets.set({
        name: "OTHER_TOKEN",
        value: "written-after-the-uses",
        flows: null,
        tools: [],
      });

      expect(write).toHaveBeenCalledTimes(2);
      const { secrets: kept } = await secrets.overview();
      expect(
        kept.find(({ name }) => name === "SLACK_BOT_TOKEN")?.usedAt,
      ).toEqual(module.get(ClockService).now());
    });

    it("hides a secret limited to flows from a tool it does not name", async () => {
      const secrets = await boot();
      await secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: ["ship"],
        tools: [],
      });
      const request = asked("SLACK_BOT_TOKEN");

      await expect(secrets.lookupForTool(request)).resolves.toMatchObject({
        secrets: [{ found: "limited", ready: false }],
      });
      await expect(secrets.environmentForTool(request)).resolves.toMatchObject({
        env: {},
        missing: ["SLACK_BOT_TOKEN"],
        limited: ["SLACK_BOT_TOKEN"],
      });
      envFile().put(ROOT, { SLACK_BOT_TOKEN: FROM_FILE });
      await expect(secrets.environmentForTool(request)).resolves.toMatchObject({
        env: { SLACK_BOT_TOKEN: FROM_FILE },
        limited: [],
      });

      await secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: ["ship"],
        tools: ["videos/search"],
      });
      await expect(secrets.environmentForTool(request)).resolves.toMatchObject({
        env: { SLACK_BOT_TOKEN: TOKEN },
      });
    });

    it("finds nothing in a .env without a project, and says when the file cannot be read", async () => {
      const secrets = await boot();
      envFile().breakAt(ROOT);
      const missing = [{ name: "API_KEY", found: "missing", ready: false }];

      await expect(secrets.lookupForTool(asked("API_KEY"))).resolves.toEqual({
        secrets: missing,
        envFileUnreadable: true,
      });
      await expect(
        secrets.lookupForTool({ ...asked("API_KEY"), repoRoot: null }),
      ).resolves.toEqual({ secrets: missing, envFileUnreadable: false });
    });

    it("does not fall back on the .env while the secrets of this device cannot be read", async () => {
      const locked = new InMemorySecretStoreAdapter();
      vi.spyOn(locked, "read").mockResolvedValue({ state: "unreadable" });
      const secrets = await boot({ store: locked });
      envFile().put(ROOT, { API_KEY: FROM_FILE });

      await expect(
        secrets.lookupForTool(asked("API_KEY")),
      ).resolves.toMatchObject({
        secrets: [{ name: "API_KEY", found: "unreadable", ready: false }],
      });
      await expect(
        secrets.environmentForTool(asked("API_KEY")),
      ).resolves.toMatchObject({ env: {}, unreadable: true });
    });

    it("never gives a flow step a value of the .env", async () => {
      const secrets = await boot();
      envFile().put(ROOT, { API_KEY: FROM_FILE });
      await secrets.environmentForTool(asked("API_KEY"));

      await expect(
        secrets.environmentFor({ flow: "ship", names: ["API_KEY"] }),
      ).resolves.toMatchObject({ env: {}, missing: ["API_KEY"] });
    });

    it("masks every value a tool got from a .env, in text and bytes, after the file changed and across projects", async () => {
      const secrets = await boot();
      const values = [FROM_FILE, "env-file-second-value", "env-file-elsewhere"];
      envFile().put(ROOT, { API_KEY: FROM_FILE, NODE_ENV: "production" });
      await secrets.environmentForTool(asked("API_KEY"));
      envFile().put(ROOT, { API_KEY: "env-file-second-value" });
      await secrets.environmentForTool(asked("API_KEY"));
      envFile().put("/other", { API_KEY: "env-file-elsewhere" });
      await secrets.environmentForTool({
        ...asked("API_KEY"),
        repoRoot: "/other",
      });
      const encoded = Buffer.from(FROM_FILE).toString("base64");

      expect(
        secrets.maskText(`${values.join(" ")} ${encoded} production`),
      ).toBe("•••• API_KEY •••• API_KEY •••• API_KEY •••• API_KEY production");
      const mask = await secrets.byteMask();
      const sent = Buffer.from(
        mask?.bytes(Buffer.from(values.join(" "))) ?? [],
      ).toString("utf8");
      expect(sent).toBe(
        values.map((value) => "*".repeat(value.length)).join(" "),
      );
    });

    it("masks a value of several lines printed one line at a time", async () => {
      const secrets = await boot();
      envFile().put(ROOT, {
        SIGNING_KEY: "first-line-of-key\nsecond-line-of-key",
      });
      await secrets.environmentForTool(asked("SIGNING_KEY"));

      expect(secrets.maskText("got second-line-of-key")).toBe(
        "got •••• SIGNING_KEY",
      );
    });

    it("keeps no value of the .env in what it stores or shows", async () => {
      const store = new InMemorySecretStoreAdapter();
      const write = vi.spyOn(store, "write");
      const secrets = await boot({ store });
      await secrets.set({
        name: "SLACK_BOT_TOKEN",
        value: TOKEN,
        flows: null,
        tools: [],
      });
      envFile().put(ROOT, { API_KEY: FROM_FILE });
      const request = asked("SLACK_BOT_TOKEN", "API_KEY");
      await secrets.environmentForTool(request);

      const shown = [
        await secrets.lookupForTool(request),
        await secrets.overview(),
      ];

      expect(write).toHaveBeenCalled();
      expect(JSON.stringify([write.mock.calls, shown])).not.toContain(
        FROM_FILE,
      );
    });
  });
});
