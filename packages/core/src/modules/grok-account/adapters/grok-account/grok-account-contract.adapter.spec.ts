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

import { FakeGrokAccountAdapter } from "@repo/core/modules/grok-account/adapters/grok-account/fake-grok-account.adapter";
import type {
  AccountProgramInput,
  GrokAccountPort,
  SignInListener,
} from "@repo/core/modules/grok-account/adapters/grok-account/grok-account.port";
import { NodeGrokAccountAdapter } from "@repo/core/modules/grok-account/adapters/grok-account/node-grok-account.adapter";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import {
  GROK_SIGN_IN_URL,
  FAKE_GROK_ACCOUNT,
} from "@repo/core/test-utils/grok-account-testing";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const ACCOUNT = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const EMAIL = "test@verdikt.invalid";
const SIGNED_IN = {
  kind: "read",
  signedIn: true,
  email: EMAIL,
  plan: null,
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
  port: GrokAccountPort;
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
  const base = await mkdtemp(join(tmpdir(), "verdikt grok account "));
  const folder = join(base, "app data", "grok-accounts", ACCOUNT);
  await mkdir(folder, { recursive: true });
  const executable = join(base, "grok");
  await writeFile(executable, FAKE_GROK_ACCOUNT);
  await chmod(executable, 0o755);
  const launchEnv = {
    PATH: "/usr/bin:/bin",
    HOME: base,
    FAKE_EMAIL: EMAIL,
    ...env,
  };
  const bed = await bootRealProcessService({ launchEnv });
  const disk: Disk = {
    port: new NodeGrokAccountAdapter({
      processes: bed.service,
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
    port: new FakeGrokAccountAdapter(),
    input: {
      accountId: ACCOUNT,
      executable: "/usr/local/bin/grok",
      folder: `/verdikt/grok-accounts/${ACCOUNT}`,
      own: false,
    },
    close: () => Promise.resolve(),
  });
}

const NOBODY: SignInListener = { onLink: () => undefined };

describe.each([
  {
    name: "NodeGrokAccountAdapter",
    create: () => onDisk(),
    url: GROK_SIGN_IN_URL,
  },
  {
    name: "FakeGrokAccountAdapter",
    create: inMemory,
    url: "https://example.com/sign-in",
  },
])("$name keeps the Grok account port's contract", ({ create, url }) => {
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

    expect(links).toStrictEqual([{ url, manualUrl: null, opened: true }]);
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

describe("NodeGrokAccountAdapter", () => {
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

  it("answers unreadable when there is no grok to run", async () => {
    const { port, input } = await onDisk();

    await expect(
      port.status({ ...input, executable: "/nowhere/grok" }),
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

  it("hides the keys of the terminal's environment from an added account and signs in through the browser", async () => {
    const { port, input, seen } = await onDisk({
      env: { XAI_API_KEY: "key", GROK_LOGIN_DEVICE_FLOW: "true" },
    });

    await port.status(input);
    await (
      await port.signIn(input, NOBODY)
    ).ended;

    await expect(seen("whoami")).resolves.toMatch(/\|\|true$/u);
    await expect(seen("login")).resolves.toMatch(/\|\|false$/u);
  });

  it("reads the person's own account with the environment of the terminal, untouched", async () => {
    const elsewhere = await onDisk();
    const { port, input } = await onDisk({
      env: { XAI_API_KEY: "key", GROK_HOME: elsewhere.input.folder },
    });

    await port.status({ ...input, own: true });

    await expect(elsewhere.seen("whoami")).resolves.toMatch(/\|key\|$/u);
  });
});
