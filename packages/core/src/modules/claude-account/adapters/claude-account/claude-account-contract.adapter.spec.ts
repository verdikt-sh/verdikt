import {
  access,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import type {
  AccountProgramInput,
  ClaudeAccountPort,
  SignInLink,
  SignInRun,
} from "@repo/core/modules/claude-account/adapters/claude-account/claude-account.port";
import { FakeClaudeAccountAdapter } from "@repo/core/modules/claude-account/adapters/claude-account/fake-claude-account.adapter";
import { NodeClaudeAccountAdapter } from "@repo/core/modules/claude-account/adapters/claude-account/node-claude-account.adapter";
import type { ProcessOwner } from "@repo/core/modules/process/adapters/process-registry/process-registry.port";
import type { ProcessService } from "@repo/core/modules/process/process.service";
import {
  bootRealProcessService,
  type RealProcessBed,
} from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it, vi } from "vitest";

const ACCOUNT = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const EMAIL = "test@verdikt.invalid";
const LONG_CALL_MS = 60_000;
const SHORT_CALL_MS = 400;

const BROWSER_URL =
  "https://claude.com/cai/oauth/authorize?code=true&state=spec";
const MANUAL_URL = "https://claude.ai/oauth/authorize?spec";
const CODE = "spec-code";

const SKIPS_SETTINGS = `if [ "$1" = "--settings" ]; then shift 2; fi`;

const FAKE_CLAUDE = `#!/bin/sh
${SKIPS_SETTINGS}
if [ "$1 $2" = "auth login" ]; then
  printf '%s\\n%s\\n%s\\n' "$CLAUDE_CONFIG_DIR" "$BROWSER" "$VERDIKT_SIGN_IN_LINK_FILE" > "$CLAUDE_CONFIG_DIR/login-env"
  echo $$ > "$CLAUDE_CONFIG_DIR/login-pid"
  printf 'Opening browser to sign in\\nIf the browser did not open, visit:\\n'
  printf '%s\\nPaste code here if prompted > ' "${MANUAL_URL}"
  [ -f "$CLAUDE_CONFIG_DIR/login-no-browser" ] || "$BROWSER" "${BROWSER_URL}"
  if [ -f "$CLAUDE_CONFIG_DIR/login-hangs" ]; then exec /bin/sleep 30; fi
  if [ -f "$CLAUDE_CONFIG_DIR/login-fails" ]; then exit 1; fi
  if [ -f "$CLAUDE_CONFIG_DIR/login-code" ]; then
    read -r line
    [ "$line" = "${CODE}" ] || exit 1
  fi
  printf '%s' "${EMAIL}" > "$CLAUDE_CONFIG_DIR/signed-in"
  exit 0
fi
if [ "$1 $2" = "auth logout" ]; then
  printf '%s' "$CLAUDE_CONFIG_DIR" > "$CLAUDE_CONFIG_DIR/logout-env"
  if [ -f "$CLAUDE_CONFIG_DIR/logout-fails" ]; then exit 1; fi
  /bin/rm -f "$CLAUDE_CONFIG_DIR/signed-in"
  echo "Successfully logged out from your Anthropic account."
  exit 0
fi
[ "$1 $2 $3" = "auth status --json" ] || exit 64
if [ -f "$CLAUDE_CONFIG_DIR/slow" ]; then /bin/sleep 10; fi
if [ -f "$CLAUDE_CONFIG_DIR/garbage" ]; then echo "not json"; exit 0; fi
if [ -f "$CLAUDE_CONFIG_DIR/other-shape" ]; then echo '{"status":"ok"}'; exit 0; fi
if [ -f "$CLAUDE_CONFIG_DIR/echo-folder" ]; then
  printf '{"loggedIn":true,"email":"%s","subscriptionType":null}\\n' "$CLAUDE_CONFIG_DIR"
  exit 0
fi
if [ -f "$CLAUDE_CONFIG_DIR/signed-in" ]; then
  printf '{"loggedIn":true,"authMethod":"claude.ai","email":"%s","subscriptionType":"max"}\\n' "$(/bin/cat "$CLAUDE_CONFIG_DIR/signed-in")"
  exit 0
fi
echo "Not logged in" >&2
printf '{"loggedIn":false,"authMethod":"none","configDirectory":"%s"}\\n' "$CLAUDE_CONFIG_DIR"
exit 1
`;

type Marker = "signed-out" | "signed-in" | "garbage" | "other-shape" | "slow";

interface Login {
  browser: boolean;
  ending: "signs-in" | "code" | "fails" | "hangs";
}

interface BenchOptions {
  timeoutMs: number;
  signInTimeoutMs: number;
  linkWaitMs: number;
}

interface Bench {
  port: ClaudeAccountPort;
  input: AccountProgramInput;
  mark(marker: Marker): Promise<void>;
  login(login: Login): Promise<void>;
  failSignOut(): Promise<void>;
  close(): Promise<void>;
}

const LONG_LINK_WAIT_MS = 60_000;
const SHORT_LINK_WAIT_MS = 200;
const LONG_SIGN_IN_MS = 60_000;

async function onDisk({
  timeoutMs,
  signInTimeoutMs,
  linkWaitMs,
}: BenchOptions): Promise<Bench> {
  const base = await mkdtemp(join(tmpdir(), "verdikt auth "));
  const root = join(base, "app data", "claude-accounts");
  const folder = join(root, ACCOUNT);
  await mkdir(folder, { recursive: true });
  const executable = join(base, "claude");
  await writeFile(executable, FAKE_CLAUDE);
  await chmod(executable, 0o755);
  const bed = await bootRealProcessService();
  return {
    port: new NodeClaudeAccountAdapter(bed.service, {
      signInFolder: join(root, ".sign-in"),
      timeoutMs,
      signInTimeoutMs,
      linkWaitMs,
    }),
    input: { accountId: ACCOUNT, executable, folder, own: false },
    mark: async (marker) => {
      if (marker !== "signed-out") {
        await writeFile(join(folder, marker), EMAIL);
      }
    },
    login: async ({ browser, ending }) => {
      if (!browser) {
        await writeFile(join(folder, "login-no-browser"), "");
      }
      if (ending !== "signs-in") {
        await writeFile(join(folder, `login-${ending}`), "");
      }
    },
    failSignOut: () => writeFile(join(folder, "logout-fails"), ""),
    close: async () => {
      await bed.close();
      await rm(base, { recursive: true, force: true });
    },
  };
}

function inMemory({ signInTimeoutMs }: BenchOptions): Promise<Bench> {
  const port = new FakeClaudeAccountAdapter({ signInTimeoutMs });
  const folder = `/verdikt/claude-accounts/${ACCOUNT}`;
  return Promise.resolve({
    port,
    input: {
      accountId: ACCOUNT,
      executable: "/usr/local/bin/claude",
      folder,
      own: false,
    },
    mark: (marker) => {
      port.answer(
        folder,
        marker === "signed-in"
          ? { kind: "read", signedIn: true, email: EMAIL, plan: "max" }
          : marker === "signed-out"
            ? { kind: "read", signedIn: false, email: null, plan: null }
            : { kind: "unreadable" },
      );
      return Promise.resolve();
    },
    login: ({ browser, ending }) => {
      port.script(folder, {
        link: browser
          ? { url: BROWSER_URL, manualUrl: MANUAL_URL, opened: false }
          : { url: MANUAL_URL, manualUrl: MANUAL_URL, opened: false },
        code: ending === "code" ? CODE : null,
        exitCode: ending === "fails" ? 1 : 0,
        hangs: ending === "hangs",
        signsIn: true,
        email: EMAIL,
        plan: "max",
      });
      return Promise.resolve();
    },
    failSignOut: () => {
      port.failSignOut(folder, 1);
      return Promise.resolve();
    },
    close: () => Promise.resolve(),
  });
}

const ADAPTERS = [
  { name: "NodeClaudeAccountAdapter", create: onDisk },
  { name: "FakeClaudeAccountAdapter", create: inMemory },
];

describe.each(ADAPTERS)(
  "$name keeps the Claude account port's contract",
  ({ create }) => {
    const opened: Bench[] = [];

    async function open(
      marker: Marker,
      {
        timeoutMs = LONG_CALL_MS,
        signInTimeoutMs = LONG_SIGN_IN_MS,
        linkWaitMs = LONG_LINK_WAIT_MS,
      } = {},
    ): Promise<Bench> {
      const bench = await create({ timeoutMs, signInTimeoutMs, linkWaitMs });
      opened.push(bench);
      await bench.mark(marker);
      return bench;
    }

    async function signingIn(
      login: Login,
      limits: { signInTimeoutMs?: number; linkWaitMs?: number } = {},
    ): Promise<{ bench: Bench; run: SignInRun; links: SignInLink[] }> {
      const bench = await open("signed-out", limits);
      await bench.login(login);
      const links: SignInLink[] = [];
      const run = await bench.port.signIn(bench.input, {
        onLink: (link) => links.push(link),
      });
      return { bench, run, links };
    }

    afterEach(async () => {
      await Promise.all(opened.splice(0).map((bench) => bench.close()));
    });

    it("reads a signed-in account folder with its e-mail and plan", async () => {
      const bench = await open("signed-in");

      expect(await bench.port.status(bench.input)).toStrictEqual({
        kind: "read",
        signedIn: true,
        email: EMAIL,
        plan: "max",
      });
    });

    it("reads a signed-out account folder, though claude exits 1 for it", async () => {
      const bench = await open("signed-out");

      expect(await bench.port.status(bench.input)).toStrictEqual({
        kind: "read",
        signedIn: false,
        email: null,
        plan: null,
      });
    });

    it("answers unreadable when the output is not the status", async () => {
      const bench = await open("garbage");

      expect(await bench.port.status(bench.input)).toStrictEqual({
        kind: "unreadable",
      });
    });

    it("answers unreadable when the output is JSON of another shape", async () => {
      const bench = await open("other-shape");

      expect(await bench.port.status(bench.input)).toStrictEqual({
        kind: "unreadable",
      });
    });

    it("hands the link claude gives BROWSER with the manual URL it prints, then signs in", async () => {
      const { bench, run, links } = await signingIn({
        browser: true,
        ending: "signs-in",
      });

      await expect(run.ended).resolves.toStrictEqual({
        exitCode: 0,
        timedOut: false,
      });
      expect(links).toStrictEqual([
        { url: BROWSER_URL, manualUrl: MANUAL_URL, opened: false },
      ]);
      expect(await bench.port.status(bench.input)).toStrictEqual({
        kind: "read",
        signedIn: true,
        email: EMAIL,
        plan: "max",
      });
    });

    it("hands the manual URL alone when claude never calls BROWSER, and takes the pasted code", async () => {
      const { bench, run, links } = await signingIn(
        { browser: false, ending: "code" },
        { linkWaitMs: SHORT_LINK_WAIT_MS },
      );

      await vi.waitFor(() => {
        expect(links).toStrictEqual([
          { url: MANUAL_URL, manualUrl: MANUAL_URL, opened: false },
        ]);
      });
      run.write(CODE);

      await expect(run.ended).resolves.toStrictEqual({
        exitCode: 0,
        timedOut: false,
      });
      expect(await bench.port.status(bench.input)).toMatchObject({
        signedIn: true,
      });
    });

    it("ends with claude's exit code when the sign-in fails, still signed out", async () => {
      const { bench, run } = await signingIn({
        browser: true,
        ending: "fails",
      });

      await expect(run.ended).resolves.toStrictEqual({
        exitCode: 1,
        timedOut: false,
      });
      expect(await bench.port.status(bench.input)).toMatchObject({
        signedIn: false,
      });
    });

    it("ends timed out when nobody finishes the sign-in in time", async () => {
      const { run } = await signingIn(
        { browser: true, ending: "hangs" },
        { signInTimeoutMs: 500 },
      );

      await expect(run.ended).resolves.toStrictEqual({
        exitCode: null,
        timedOut: true,
      });
    });

    it("ends without an exit code once cancelled", async () => {
      const { run, links } = await signingIn({
        browser: true,
        ending: "hangs",
      });
      await vi.waitFor(() => {
        expect(links).toHaveLength(1);
      });

      await run.cancel();

      await expect(run.ended).resolves.toStrictEqual({
        exitCode: null,
        timedOut: false,
      });
    });

    it("signs a signed-in account folder out, after which it reads signed out", async () => {
      const bench = await open("signed-in");

      await expect(bench.port.signOut(bench.input)).resolves.toStrictEqual({
        exitCode: 0,
      });
      expect(await bench.port.status(bench.input)).toMatchObject({
        signedIn: false,
      });
    });

    it("signs out a folder that was never signed in, exiting 0", async () => {
      const bench = await open("signed-out");

      await expect(bench.port.signOut(bench.input)).resolves.toStrictEqual({
        exitCode: 0,
      });
    });

    it("ends with claude's exit code when the sign-out fails, still signed in", async () => {
      const bench = await open("signed-in");
      await bench.failSignOut();

      await expect(bench.port.signOut(bench.input)).resolves.toStrictEqual({
        exitCode: 1,
      });
      expect(await bench.port.status(bench.input)).toMatchObject({
        signedIn: true,
      });
    });

    it("answers unreadable when claude does not answer in time", async () => {
      const bench = await open("slow", { timeoutMs: SHORT_CALL_MS });

      expect(await bench.port.status(bench.input)).toStrictEqual({
        kind: "unreadable",
      });
    });
  },
);

describe("NodeClaudeAccountAdapter", () => {
  let base: string | null = null;
  let bed: RealProcessBed | null = null;

  afterEach(async () => {
    const [closing, removing] = [bed, base];
    base = null;
    bed = null;
    await closing?.close();
    if (removing !== null) {
      await rm(removing, { recursive: true, force: true });
    }
  });

  it("runs claude in the account folder, as spelled, under the claude-account owner", async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    const folder = join(base, "app data", "claude-accounts", ACCOUNT);
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "echo-folder"), "");
    const executable = join(base, "claude");
    await writeFile(executable, FAKE_CLAUDE);
    await chmod(executable, 0o755);
    const running = await bootRealProcessService({
      launchEnv: { PATH: "/usr/bin:/bin", CLAUDE_CONFIG_DIR: "/elsewhere" },
    });
    bed = running;
    const owners: ProcessOwner[] = [];
    const port = new NodeClaudeAccountAdapter(
      {
        openDialogue: (
          input: Parameters<ProcessService["openDialogue"]>[0],
        ) => {
          owners.push(input.owner);
          return running.service.openDialogue(input);
        },
        reap: (id: string) => running.service.reap(id),
      },
      {
        signInFolder: join(base, ".sign-in"),
        timeoutMs: LONG_CALL_MS,
        signInTimeoutMs: LONG_SIGN_IN_MS,
        linkWaitMs: LONG_LINK_WAIT_MS,
      },
    );

    const status = await port.status({
      accountId: ACCOUNT,
      executable,
      folder,
      own: false,
    });

    expect(status).toStrictEqual({
      kind: "read",
      signedIn: true,
      email: folder,
      plan: null,
    });
    expect(owners).toStrictEqual([{ kind: "agent-account", id: ACCOUNT }]);
  });

  it("runs claude auth logout with CLAUDE_CONFIG_DIR set to the account folder, as spelled", async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    const folder = join(base, "app data", "claude-accounts", ACCOUNT);
    await mkdir(folder, { recursive: true });
    const executable = join(base, "claude");
    await writeFile(executable, FAKE_CLAUDE);
    await chmod(executable, 0o755);
    const running = await bootRealProcessService({
      launchEnv: { PATH: "/usr/bin:/bin", CLAUDE_CONFIG_DIR: "/elsewhere" },
    });
    bed = running;
    const port = new NodeClaudeAccountAdapter(running.service, {
      signInFolder: join(base, ".sign-in"),
      timeoutMs: LONG_CALL_MS,
      signInTimeoutMs: LONG_SIGN_IN_MS,
      linkWaitMs: LONG_LINK_WAIT_MS,
    });

    await port.signOut({ accountId: ACCOUNT, executable, folder, own: false });

    expect(await readFile(join(folder, "logout-env"), "utf8")).toBe(folder);
  });

  it("reads the own account with the environment of the terminal, untouched", async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    const own = join(base, "own");
    await mkdir(own, { recursive: true });
    await writeFile(join(own, "echo-folder"), "");
    const executable = join(base, "claude");
    await writeFile(executable, FAKE_CLAUDE);
    await chmod(executable, 0o755);
    bed = await bootRealProcessService({
      launchEnv: { PATH: "/usr/bin:/bin", CLAUDE_CONFIG_DIR: own },
    });
    const port = new NodeClaudeAccountAdapter(bed.service, {
      signInFolder: join(base, ".sign-in"),
      timeoutMs: LONG_CALL_MS,
      signInTimeoutMs: LONG_SIGN_IN_MS,
      linkWaitMs: LONG_LINK_WAIT_MS,
    });

    await expect(
      port.status({ accountId: "own", executable, folder: base, own: true }),
    ).resolves.toMatchObject({ email: own });
  });

  it.each([
    { method: "api_key_helper", source: "", by: "api_key_helper" },
    { method: "third_party", source: "", by: "third_party" },
    { method: "oauth_token", source: "", by: "oauth_token" },
    {
      method: "api_key",
      source: "ANTHROPIC_API_KEY",
      by: "ANTHROPIC_API_KEY",
    },
  ])(
    "tells an added account Claude Code would bypass through $method, never the terminal's own",
    async ({ method, source, by }) => {
      base = await mkdtemp(join(tmpdir(), "verdikt auth "));
      const executable = join(base, "claude");
      await writeFile(
        executable,
        `#!/bin/sh
printf '%s' '{"loggedIn":true,"authMethod":"${method}","apiKeySource":"${source}"}'
`,
      );
      await chmod(executable, 0o755);
      bed = await bootRealProcessService({
        launchEnv: { PATH: "/usr/bin:/bin" },
      });
      const port = new NodeClaudeAccountAdapter(bed.service, {
        signInFolder: join(base, ".sign-in"),
        timeoutMs: LONG_CALL_MS,
        signInTimeoutMs: LONG_SIGN_IN_MS,
        linkWaitMs: LONG_LINK_WAIT_MS,
      });
      const input = { accountId: ACCOUNT, executable, folder: base };

      await expect(
        port.status({ ...input, own: false }),
      ).resolves.toStrictEqual({ kind: "outside-sign-in", by });
      await expect(port.status({ ...input, own: true })).resolves.toMatchObject(
        { kind: "read", signedIn: true },
      );
    },
  );

  it("cancels what the shared settings sign in with for an added account, and passes nothing for the terminal's own", async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    const executable = join(base, "claude");
    await writeFile(
      executable,
      `#!/bin/sh
printf '%s\\n' "$@" > "$PWD/args"
printf '{"loggedIn":false}'
`,
    );
    await chmod(executable, 0o755);
    bed = await bootRealProcessService({
      launchEnv: { PATH: "/usr/bin:/bin" },
    });
    const port = new NodeClaudeAccountAdapter(bed.service, {
      signInFolder: join(base, ".sign-in"),
      timeoutMs: LONG_CALL_MS,
      signInTimeoutMs: LONG_SIGN_IN_MS,
      linkWaitMs: LONG_LINK_WAIT_MS,
    });
    const input = { accountId: ACCOUNT, executable, folder: base };

    await port.status({ ...input, own: false });
    const [flag, settings, ...rest] = (
      await readFile(join(base, "args"), "utf8")
    ).split("\n");
    await port.status({ ...input, own: true });

    expect(flag).toBe("--settings");
    expect(JSON.parse(settings ?? "")).toMatchObject({
      apiKeyHelper: "",
      env: {
        ANTHROPIC_API_KEY: "",
        ANTHROPIC_BASE_URL: "",
        CLAUDE_CODE_USE_BEDROCK: "",
        CLAUDE_CODE_USE_VERTEX: "",
      },
    });
    expect(rest).toStrictEqual(["auth", "status", "--json", ""]);
    await expect(readFile(join(base, "args"), "utf8")).resolves.toBe(
      "auth\nstatus\n--json\n",
    );
  });

  it("hides the sign-ins of the terminal's environment from an added account", async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    const executable = join(base, "claude");
    await writeFile(
      executable,
      `#!/bin/sh
printf '{"loggedIn":false,"email":"%s"}' "$ANTHROPIC_API_KEY$ANTHROPIC_AUTH_TOKEN$CLAUDE_CODE_OAUTH_TOKEN"
`,
    );
    await chmod(executable, 0o755);
    bed = await bootRealProcessService({
      launchEnv: {
        PATH: "/usr/bin:/bin",
        ANTHROPIC_API_KEY: "a",
        ANTHROPIC_AUTH_TOKEN: "b",
        CLAUDE_CODE_OAUTH_TOKEN: "c",
      },
    });
    const port = new NodeClaudeAccountAdapter(bed.service, {
      signInFolder: join(base, ".sign-in"),
      timeoutMs: LONG_CALL_MS,
      signInTimeoutMs: LONG_SIGN_IN_MS,
      linkWaitMs: LONG_LINK_WAIT_MS,
    });

    await expect(
      port.status({ accountId: ACCOUNT, executable, folder: base, own: false }),
    ).resolves.toMatchObject({ email: "" });
  });

  it("refuses to sign out when there is no claude to run", async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    bed = await bootRealProcessService();
    const port = new NodeClaudeAccountAdapter(bed.service, {
      signInFolder: join(base, ".sign-in"),
      timeoutMs: LONG_CALL_MS,
      signInTimeoutMs: LONG_SIGN_IN_MS,
      linkWaitMs: LONG_LINK_WAIT_MS,
    });

    await expect(
      port.signOut({
        accountId: ACCOUNT,
        executable: join(base, "no-claude"),
        folder: base,
        own: false,
      }),
    ).rejects.toThrow("ENOENT");
  });

  it("answers unreadable when there is no claude to run", async () => {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    bed = await bootRealProcessService();
    const port = new NodeClaudeAccountAdapter(bed.service, {
      signInFolder: join(base, ".sign-in"),
      timeoutMs: LONG_CALL_MS,
      signInTimeoutMs: LONG_SIGN_IN_MS,
      linkWaitMs: LONG_LINK_WAIT_MS,
    });

    const status = await port.status({
      accountId: ACCOUNT,
      executable: join(base, "no-claude"),
      folder: base,
      own: false,
    });

    expect(status).toStrictEqual({ kind: "unreadable" });
  });

  async function signInBench(login: Login["ending"]): Promise<{
    port: NodeClaudeAccountAdapter;
    input: AccountProgramInput;
    root: string;
    service: ProcessService;
  }> {
    base = await mkdtemp(join(tmpdir(), "verdikt auth "));
    const root = join(base, "app data", "claude-accounts");
    const folder = join(root, ACCOUNT);
    await mkdir(folder, { recursive: true });
    if (login !== "signs-in") {
      await writeFile(join(folder, `login-${login}`), "");
    }
    const executable = join(base, "claude");
    await writeFile(executable, FAKE_CLAUDE);
    await chmod(executable, 0o755);
    const running = await bootRealProcessService();
    bed = running;
    return {
      port: new NodeClaudeAccountAdapter(running.service, {
        signInFolder: join(root, ".sign-in"),
        timeoutMs: LONG_CALL_MS,
        signInTimeoutMs: LONG_SIGN_IN_MS,
        linkWaitMs: LONG_LINK_WAIT_MS,
      }),
      input: { accountId: ACCOUNT, executable, folder, own: false },
      root,
      service: running.service,
    };
  }

  it("runs claude auth login in the account folder, BROWSER pointed at a recorder under a path with a space", async () => {
    const { port, input, root } = await signInBench("signs-in");

    const run = await port.signIn(input, { onLink: () => undefined });
    await run.ended;

    const [folder, browser, linkFile] = (
      await readFile(join(input.folder, "login-env"), "utf8")
    ).split("\n");
    expect(folder).toBe(input.folder);
    expect(browser).toBe(join(root, ".sign-in", "record-link"));
    expect(dirname(linkFile ?? "")).toBe(join(root, ".sign-in"));
    await expect(access(linkFile ?? "")).rejects.toThrow("ENOENT");
  });

  it("reaps claude when the sign-in is cancelled, leaving no process of the account", async () => {
    const { port, input, service } = await signInBench("hangs");
    const run = await port.signIn(input, { onLink: () => undefined });
    const pidFile = join(input.folder, "login-pid");
    await expect
      .poll(async () =>
        (await readFile(pidFile, "utf8").catch(() => "")).trim(),
      )
      .not.toBe("");
    const pid = Number((await readFile(pidFile, "utf8")).trim());

    await run.cancel();

    expect(() => process.kill(pid, 0)).toThrow("ESRCH");
    expect(service.isOwnerLive({ kind: "agent-account", id: ACCOUNT })).toBe(
      false,
    );
  });

  it("refuses to start when there is no claude to run", async () => {
    const { port, input } = await signInBench("signs-in");

    await expect(
      port.signIn(
        { ...input, executable: join(input.folder, "no-claude") },
        { onLink: () => undefined },
      ),
    ).rejects.toThrow("ENOENT");
  });
});
