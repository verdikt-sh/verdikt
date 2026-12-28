import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  AccountProgramInput,
  CodexAccountPort,
  SignInListener,
} from "@repo/core/modules/codex-account/adapters/codex-account/codex-account.port";
import { FakeCodexAccountAdapter } from "@repo/core/modules/codex-account/adapters/codex-account/fake-codex-account.adapter";
import { NodeCodexAccountAdapter } from "@repo/core/modules/codex-account/adapters/codex-account/node-codex-account.adapter";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import {
  CODEX_SIGN_IN_URL,
  FAKE_CODEX_ACCOUNT,
} from "@repo/core/test-utils/codex-account-testing";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const ACCOUNT = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const EMAIL = "test@verdikt.invalid";
const SIGNED_IN = {
  kind: "read",
  signedIn: true,
  email: EMAIL,
  plan: "plus",
} as const;
const SIGNED_OUT = {
  kind: "read",
  signedIn: false,
  email: null,
  plan: null,
} as const;

interface BenchOptions {
  env?: Record<string, string>;
  timeoutMs?: number;
  signInTimeoutMs?: number;
}

interface Bench {
  port: CodexAccountPort;
  input: AccountProgramInput;
  close(): Promise<void>;
}

interface Disk extends Bench {
  service: ProcessService;
  mark(...markers: string[]): Promise<void>;
  seen(command: string): Promise<string>;
}

const opened: Bench[] = [];

afterEach(async () => {
  await Promise.all(opened.splice(0).map((bench) => bench.close()));
});

async function onDisk({
  env = {},
  timeoutMs = 5000,
  signInTimeoutMs = 60_000,
}: BenchOptions = {}): Promise<Disk> {
  const base = await mkdtemp(join(tmpdir(), "verdikt codex account "));
  const folder = join(base, "app data", "codex-accounts", ACCOUNT);
  await mkdir(folder, { recursive: true });
  const executable = join(base, "codex");
  await writeFile(executable, FAKE_CODEX_ACCOUNT);
  await chmod(executable, 0o755);
  const launchEnv = {
    PATH: "/usr/bin:/bin",
    HOME: base,
    FAKE_EMAIL: EMAIL,
    ...env,
  };
  const bed = await bootRealProcessService({ launchEnv });
  const disk: Disk = {
    port: new NodeCodexAccountAdapter({
      processes: bed.service,
      shell: { agentEnvironment: () => launchEnv },
      timeoutMs,
      signInTimeoutMs,
    }),
    input: { accountId: ACCOUNT, executable, folder, own: false },
    service: bed.service,
    mark: async (...markers) => {
      await Promise.all(
        markers.map((marker) => writeFile(join(folder, marker), EMAIL)),
      );
    },
    seen: (command) => readFile(join(folder, `seen-${command}`), "utf8"),
    close: async () => {
      await bed.close();
      await rm(base, { recursive: true, force: true });
    },
  };
  opened.push(disk);
  return disk;
}

function inMemory(): Promise<Bench> {
  return Promise.resolve({
    port: new FakeCodexAccountAdapter(),
    input: {
      accountId: ACCOUNT,
      executable: "/usr/local/bin/codex",
      folder: `/verdikt/codex-accounts/${ACCOUNT}`,
      own: false,
    },
    close: () => Promise.resolve(),
  });
}

const NOBODY: SignInListener = { onLink: () => undefined };

describe.each([
  {
    name: "NodeCodexAccountAdapter",
    create: () => onDisk(),
    url: CODEX_SIGN_IN_URL,
  },
  {
    name: "FakeCodexAccountAdapter",
    create: inMemory,
    url: "https://example.com/sign-in",
  },
])("$name keeps the Codex account port's contract", ({ create, url }) => {
  it("signs a folder in from its link, reads it, then signs it out", async () => {
    const { port, input } = await create();
    await expect(port.status(input)).resolves.toStrictEqual(SIGNED_OUT);

    const links: unknown[] = [];
    const run = await port.signIn(input, {
      onLink: (link) => links.push(link),
    });
    await expect(run.ended).resolves.toStrictEqual({
      exitCode: 0,
      timedOut: false,
    });

    expect(links).toStrictEqual([{ url, manualUrl: null, opened: false }]);
    await expect(port.status(input)).resolves.toStrictEqual(SIGNED_IN);
    await expect(port.signOut(input)).resolves.toStrictEqual({ exitCode: 0 });
    await expect(port.status(input)).resolves.toStrictEqual(SIGNED_OUT);
  });

  it("keeps two folders apart", async () => {
    const { port, input } = await create();
    const run = await port.signIn(input, NOBODY);
    await run.ended;
    const other = join(input.folder, "..", "other");
    if (input.executable.startsWith(tmpdir())) {
      await mkdir(other);
    }

    await expect(
      port.status({ ...input, folder: other }),
    ).resolves.toStrictEqual(SIGNED_OUT);
  });
});

describe("NodeCodexAccountAdapter", () => {
  it.each(["garbage", "other-shape", "slow"])(
    "answers unreadable to a status that is %s",
    async (marker) => {
      const disk = await onDisk({ timeoutMs: marker === "slow" ? 400 : 5000 });
      await disk.mark(marker);

      await expect(disk.port.status(disk.input)).resolves.toStrictEqual({
        kind: "unreadable",
      });
    },
  );

  it("answers unreadable when there is no codex to run", async () => {
    const { port, input } = await onDisk();

    await expect(
      port.status({ ...input, executable: "/nowhere/codex" }),
    ).resolves.toStrictEqual({ kind: "unreadable" });
  });

  it.each(["login-fails", "login-refused"])(
    "ends a sign-in that %s with an exit code, still signed out",
    async (marker) => {
      const { port, input, mark } = await onDisk();
      await mark(marker);

      const run = await port.signIn(input, NOBODY);

      await expect(run.ended).resolves.toStrictEqual({
        exitCode: 1,
        timedOut: false,
      });
      await expect(port.status(input)).resolves.toStrictEqual(SIGNED_OUT);
    },
  );

  it("ends timed out when nobody finishes the sign-in in time", async () => {
    const { port, input, mark } = await onDisk({ signInTimeoutMs: 500 });
    await mark("login-hangs");

    const run = await port.signIn(input, NOBODY);

    await expect(run.ended).resolves.toStrictEqual({
      exitCode: null,
      timedOut: true,
    });
  });

  it("leaves no process of the account once the sign-in is cancelled", async () => {
    const { port, input, mark, service } = await onDisk();
    await mark("login-hangs");
    const linked = Promise.withResolvers<void>();
    const run = await port.signIn(input, {
      onLink: () => {
        linked.resolve();
      },
    });
    await linked.promise;
    const pid = Number(await readFile(join(input.folder, "pid"), "utf8"));

    await run.cancel();

    await expect(run.ended).resolves.toMatchObject({ timedOut: false });
    expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    expect(service.isOwnerLive({ kind: "agent-account", id: ACCOUNT })).toBe(
      false,
    );
  });

  it("tells the exit code of a sign-out that fails", async () => {
    const { port, input, mark } = await onDisk();
    await mark("signed-in", "logout-fails");

    await expect(port.signOut(input)).resolves.toStrictEqual({ exitCode: 1 });
    await expect(port.status(input)).resolves.toStrictEqual(SIGNED_IN);
  });

  it("hides the sign-ins of the terminal's environment from an added account, never from the person's own", async () => {
    const env = { CODEX_ACCESS_TOKEN: "a", CODEX_API_KEY: "b" };
    const { port, input, seen } = await onDisk({ env });

    await port.status(input);
    await expect(seen("app-server")).resolves.toMatch(/\|\|$/u);

    const own = await onDisk({
      env: { ...env, CODEX_HOME: input.folder },
    });
    await own.port.status({ ...own.input, own: true });
    await expect(seen("app-server")).resolves.toMatch(/\|a\|b$/u);
  });

  it("tells an added account that Codex would bypass through its settings, never the person's own", async () => {
    const { port, input, mark } = await onDisk();
    await mark("other-provider");

    await expect(port.status(input)).resolves.toStrictEqual({
      kind: "outside-sign-in",
      by: "model_provider",
    });
    const own = await onDisk({ env: { CODEX_HOME: input.folder } });
    await expect(
      own.port.status({ ...own.input, own: true }),
    ).resolves.toMatchObject({ kind: "read", signedIn: true });
  });

  it("tells an added account that Codex would bypass through a workload identity", async () => {
    const { port, input } = await onDisk({
      env: { OPENAI_FEDERATION_RULE_ID: "rule" },
    });

    await expect(port.status(input)).resolves.toStrictEqual({
      kind: "outside-sign-in",
      by: "OPENAI_FEDERATION_RULE_ID",
    });
    await mkdir(join(input.folder, "..", "..", "..", ".codex"));
    await expect(port.status({ ...input, own: true })).resolves.toStrictEqual(
      SIGNED_OUT,
    );
  });
});
