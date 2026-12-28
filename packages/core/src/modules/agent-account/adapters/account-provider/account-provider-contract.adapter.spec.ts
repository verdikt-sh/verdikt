import { lstat, mkdir, readFile, readlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type {
  AccountProviderPort,
  ProviderAccount,
  SignInLink,
} from "@repo/core/modules/agent-account/adapters/account-provider/account-provider.port";
import { FakeAccountProviderAdapter } from "@repo/core/modules/agent-account/adapters/account-provider/fake-account-provider.adapter";
import { OUTSIDE_SIGN_INS } from "@repo/core/modules/claude-code/claude-code.service";
import type { AccountDisk } from "@repo/core/test-utils/account-disk-testing";
import { claudeAccountOnDisk } from "@repo/core/test-utils/claude-account-testing";
import {
  CODEX_SIGN_IN_URL,
  codexAccountOnDisk,
} from "@repo/core/test-utils/codex-account-testing";
import {
  GROK_SIGN_IN_URL,
  grokAccountOnDisk,
} from "@repo/core/test-utils/grok-account-testing";
import { afterEach, describe, expect, it } from "vitest";

const ACCOUNT: ProviderAccount = {
  id: "0193f5a0-7c1e-7a00-8000-0000000000a1",
  own: false,
};
const OWN: ProviderAccount = { id: "own", own: true };
const EMAIL = "alex@example.com";
const CODE = "spec-code";

interface Bench {
  port: AccountProviderPort;
  close(): Promise<void>;
}

interface Disk extends Bench {
  base: string;
  home: string;
}

async function diskOf(
  created: Promise<AccountDisk<{ accounts(): AccountProviderPort }>>,
): Promise<Disk> {
  const { service, ...disk } = await created;
  return { ...disk, port: service.accounts() };
}

function claudeOnDisk(): Promise<Disk> {
  return diskOf(claudeAccountOnDisk({ email: EMAIL, code: CODE }));
}

function codexOnDisk(): Promise<Disk> {
  return diskOf(codexAccountOnDisk({ email: EMAIL, code: CODE }));
}

function grokOnDisk(): Promise<Disk> {
  return diskOf(grokAccountOnDisk({ email: EMAIL, code: CODE }));
}

function inMemory(): Promise<Bench> {
  const port = new FakeAccountProviderAdapter();
  port.signsInAs({ email: EMAIL, code: CODE });
  return Promise.resolve({ port, close: () => Promise.resolve() });
}

async function signedIn(
  port: AccountProviderPort,
  account: ProviderAccount,
): Promise<SignInLink[]> {
  const links: SignInLink[] = [];
  const run = await port.signIn(account, {
    onLink: (link) => links.push(link),
  });
  await expect.poll(() => links.length, { timeout: 10_000 }).toBe(1);
  run.write(CODE);
  await expect(run.ended).resolves.toStrictEqual({
    exitCode: 0,
    timedOut: false,
  });
  return links;
}

const opened: Bench[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((bench) => bench.close()));
});

describe.each([
  {
    name: "Claude Code",
    create: claudeOnDisk,
    plan: "max",
    link: { manualUrl: expect.stringMatching(/^https:/u), opened: false },
  },
  {
    name: "Codex",
    create: codexOnDisk,
    plan: "plus",
    link: { url: CODEX_SIGN_IN_URL, manualUrl: null, opened: false },
  },
  {
    name: "Grok",
    create: grokOnDisk,
    plan: null,
    link: { url: GROK_SIGN_IN_URL, manualUrl: null, opened: true },
  },
  {
    name: "FakeAccountProviderAdapter",
    create: inMemory,
    plan: "max",
    link: { manualUrl: expect.stringMatching(/^https:/u), opened: false },
  },
])("$name keeps the account provider port's contract", (provider) => {
  async function open(): Promise<AccountProviderPort> {
    const bench = await provider.create();
    opened.push(bench);
    return bench.port;
  }

  it.each([ACCOUNT, OWN])("signs $id in and reads it", async (account) => {
    const port = await open();
    await expect(port.read(account)).resolves.toStrictEqual({
      kind: "read",
      signedIn: false,
      email: null,
      plan: null,
    });

    const [link] = await signedIn(port, account);

    expect(link).toMatchObject(provider.link);
    await expect(port.read(account)).resolves.toStrictEqual({
      kind: "read",
      signedIn: true,
      email: EMAIL,
      plan: provider.plan,
    });
  });

  it("gives an added account an environment once it has a folder, and the own one none", async () => {
    const port = await open();
    await expect(port.environmentOf(ACCOUNT)).resolves.toBeNull();
    await signedIn(port, ACCOUNT);

    expect(Object.keys((await port.environmentOf(ACCOUNT)) ?? {})).not.toEqual(
      [],
    );
    await expect(port.environmentOf(OWN)).resolves.toStrictEqual({});
  });

  it("keeps the conversations of two accounts apart", async () => {
    const port = await open();
    const [added, own] = await Promise.all([
      port.conversationsOf(ACCOUNT),
      port.conversationsOf(OWN),
    ]);

    expect(added.folder).not.toBe(own.folder);
  });

  it("says where the conversations of every account are, those of a removed one included", async () => {
    const port = await open();
    const [added, own] = await Promise.all([
      port.conversationsOf(ACCOUNT),
      port.conversationsOf(OWN),
    ]);
    await expect(port.everyConversations()).resolves.toStrictEqual([own]);
    await signedIn(port, ACCOUNT);

    await expect(port.everyConversations()).resolves.toStrictEqual([
      own,
      added,
    ]);
    await port.remove(ACCOUNT);
    await expect(port.everyConversations()).resolves.toStrictEqual([
      own,
      added,
    ]);
  });

  it("signs an added account out and removes it, never the own one", async () => {
    const port = await open();
    await signedIn(port, ACCOUNT);
    await signedIn(port, OWN);

    await expect(port.signOut(OWN)).resolves.toBe(false);
    await expect(port.signOut(ACCOUNT)).resolves.toBe(true);
    await port.remove(ACCOUNT);
    await port.remove(OWN);

    await expect(port.environmentOf(ACCOUNT)).resolves.toBeNull();
    await expect(port.read(OWN)).resolves.toMatchObject({ signedIn: true });
  });
});

describe("the accounts of Claude Code", () => {
  it("never takes an added account for signed in when Claude Code signs in another way there", async () => {
    const disk = await claudeOnDisk();
    opened.push(disk);
    await signedIn(disk.port, ACCOUNT);
    const env = await disk.port.environmentOf(ACCOUNT);
    await writeFile(join(env?.CLAUDE_CONFIG_DIR ?? "", "managed"), "");

    await expect(disk.port.read(ACCOUNT)).resolves.toMatchObject({
      kind: "read",
      signedIn: false,
    });
  });

  it("points Claude Code at the account's folder, whose projects are kept apart from it", async () => {
    const disk = await claudeOnDisk();
    opened.push(disk);
    await signedIn(disk.port, ACCOUNT);

    const env = await disk.port.environmentOf(ACCOUNT);
    const { folder, seenAs } = await disk.port.conversationsOf(ACCOUNT);
    const account = join(disk.base, "app data", "claude-accounts", ACCOUNT.id);

    expect(env).toStrictEqual({
      CLAUDE_CONFIG_DIR: account,
      ...OUTSIDE_SIGN_INS,
    });
    expect(seenAs).toBe(join(account, "projects"));
    await expect(readlink(seenAs)).resolves.toBe(folder);
    await disk.port.remove(ACCOUNT);
    expect((await lstat(folder)).isDirectory()).toBe(true);
    await expect(disk.port.conversationsOf(OWN)).resolves.toStrictEqual({
      folder: join(disk.home, ".claude", "projects"),
      seenAs: join(disk.home, ".claude", "projects"),
    });
  });
});

describe("the accounts of Codex", () => {
  it("points Codex at the account's folder, with the settings of the person's own", async () => {
    const disk = await codexOnDisk();
    opened.push(disk);
    const own = join(disk.home, ".codex");
    await writeFile(join(own, "config.toml"), 'model = "one"\n');
    await signedIn(disk.port, ACCOUNT);

    const env = await disk.port.environmentOf(ACCOUNT);
    const { folder, seenAs } = await disk.port.conversationsOf(ACCOUNT);
    const account = join(disk.base, "app data", "codex-accounts", ACCOUNT.id);

    expect(env).toStrictEqual({
      CODEX_HOME: account,
      CODEX_ACCESS_TOKEN: "",
      CODEX_API_KEY: "",
    });
    await expect(readlink(join(account, "config.toml"))).resolves.toBe(
      join(own, "config.toml"),
    );
    expect(seenAs).toBe(join(account, "sessions"));
    await expect(readlink(seenAs)).resolves.toBe(folder);
    await expect(disk.port.read(OWN)).resolves.toMatchObject({
      signedIn: false,
    });
  });

  it("never takes an added account for signed in when its settings name another provider", async () => {
    const disk = await codexOnDisk();
    opened.push(disk);
    await signedIn(disk.port, ACCOUNT);
    const env = await disk.port.environmentOf(ACCOUNT);
    await writeFile(join(env?.CODEX_HOME ?? "", "other-provider"), "");

    await expect(disk.port.read(ACCOUNT)).resolves.toMatchObject({
      kind: "read",
      signedIn: false,
    });
  });
});

describe("the accounts of Grok", () => {
  it("points Grok at the account's folder, with the trust and the hooks of the person's own", async () => {
    const disk = await grokOnDisk();
    opened.push(disk);
    const own = join(disk.home, ".grok");
    const trust = '[folders."/work"]\ntrusted = true\ndecided_at = 5\n';
    await writeFile(join(own, "config.toml"), "one = 1\n");
    await writeFile(join(own, "trusted_folders.toml"), trust);
    await mkdir(join(own, "skills"));
    await signedIn(disk.port, ACCOUNT);

    const env = await disk.port.environmentOf(ACCOUNT);
    const { folder, seenAs } = await disk.port.conversationsOf(ACCOUNT);
    const account = join(disk.base, "app data", "grok-accounts", ACCOUNT.id);

    expect(env).toMatchObject({ GROK_HOME: account, XAI_API_KEY: "" });
    await expect(
      readFile(join(account, "trusted_folders.toml"), "utf8"),
    ).resolves.toBe(trust);
    expect((await lstat(join(account, "config.toml"))).isFile()).toBe(true);
    await expect(readlink(join(account, "skills"))).resolves.toBe(
      join(own, "skills"),
    );
    expect(seenAs).toBe(join(account, "agent-host/projects"));
    await expect(readlink(seenAs)).resolves.toBe(folder);
  });
});
