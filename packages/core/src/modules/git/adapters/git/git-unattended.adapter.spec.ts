import { existsSync } from "node:fs";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { CliGitAdapter } from "@repo/core/modules/git/adapters/git/cli-git.adapter";
import type {
  ProcessService,
  RunInput,
  RunOutput,
} from "@repo/core/modules/process/process.service";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const encoder = new TextEncoder();

function ran(code: number, printed = ""): RunOutput {
  return {
    exit: { code, signal: null, error: null },
    output: encoder.encode(printed),
    stderr: encoder.encode(""),
    truncated: false,
    timedOut: false,
  };
}

function adapterOn(
  processes: Pick<ProcessService, "run">,
  inherited: Record<string, string>,
): CliGitAdapter {
  return new CliGitAdapter({
    processes,
    shell: {
      whenUsable: () => Promise.resolve(),
      agentEnvironment: (extra) => ({ ...inherited, ...extra }),
    },
    logger: new FakeLoggerAdapter(),
    needsDeveloperTools: false,
  });
}

async function sshCommandOf({
  inherited = {},
  configured = null,
}: {
  inherited?: Record<string, string>;
  configured?: string | null;
}): Promise<string> {
  const runs: RunInput[] = [];
  const run = (input: RunInput): Promise<RunOutput> => {
    runs.push(input);
    const reads = input.args.includes("core.sshCommand");
    return Promise.resolve(
      reads && configured === null ? ran(1) : ran(0, configured ?? ""),
    );
  };
  await adapterOn({ run }, inherited).fetch({
    git: "/usr/bin/git",
    root: "/work/repo",
    remote: "origin",
    unattended: true,
  });
  return runs.at(-1)?.env.GIT_SSH_COMMAND ?? "";
}

describe("CliGitAdapter's unattended fetch", () => {
  it.each([
    { what: "ssh when nothing names one", given: {}, command: "ssh" },
    {
      what: "the one the repo configures",
      given: { configured: "ssh -i work\n" },
      command: "ssh -i work",
    },
    {
      what: "the one of the environment first",
      given: {
        inherited: { GIT_SSH_COMMAND: "ssh -i key" },
        configured: "ssh -i work",
      },
      command: "ssh -i key",
    },
    {
      what: "the program of the environment last",
      given: { inherited: { GIT_SSH: "/opt/my ssh" } },
      command: '"$GIT_SSH"',
    },
  ])(
    "keeps the user's ssh command, $what, and adds what stops it from asking",
    async ({ given, command }) => {
      const used = await sshCommandOf(given);

      expect(used.startsWith(`${command} -o BatchMode=yes `)).toBe(true);
      expect(used).toContain("-o 'PubkeyAcceptedKeyTypes=-*sk-*'");
    },
  );

  describe("with an SSH agent", () => {
    let folder: string;
    let apple: string;

    beforeEach(async () => {
      folder = await realpath(await mkdtemp(join(tmpdir(), "git-agent-")));
      apple = join(folder, "com.apple.launchd.Ab1", "Listeners");
      await mkdir(dirname(apple));
      await writeFile(join(folder, "agent.sock"), "");
    });

    afterEach(async () => {
      await rm(folder, { recursive: true, force: true });
    });

    it("uses the one of macOS, over the one the user's SSH settings name", async () => {
      await writeFile(apple, "");

      const used = await sshCommandOf({ inherited: { SSH_AUTH_SOCK: apple } });

      expect(used.endsWith(" -o IdentityAgent=SSH_AUTH_SOCK")).toBe(true);
    });

    it("uses no other, which may ask before each use, even linked where that of macOS was", async () => {
      const other = join(folder, "agent.sock");
      await symlink(other, apple);

      const used = await Promise.all(
        [{}, { SSH_AUTH_SOCK: other }, { SSH_AUTH_SOCK: apple }].map(
          (inherited) => sshCommandOf({ inherited }),
        ),
      );

      expect(
        used.filter((command) => command.endsWith(" -o IdentityAgent=none")),
      ).toHaveLength(3);
    });
  });

  describe("on a remote that wants a login", () => {
    let folder: string;
    let server: Server;
    let processes: Awaited<ReturnType<typeof bootRealProcessService>>;
    let adapter: CliGitAdapter;
    let asked: string;

    beforeEach(async () => {
      folder = await realpath(await mkdtemp(join(tmpdir(), "git-fetch-")));
      asked = join(folder, "asked");
      const askpass = join(folder, "askpass.sh");
      await writeFile(askpass, `#!/bin/sh\n: > '${asked}'\necho x\n`, {
        mode: 0o755,
      });
      server = createServer((_request, response) => {
        response.writeHead(401, { "WWW-Authenticate": 'Basic realm="x"' });
        response.end();
      });
      const listening = Promise.withResolvers<void>();
      server.listen(0, "127.0.0.1", listening.resolve);
      await listening.promise;
      const address = server.address();
      const port =
        typeof address === "object" && address !== null ? address.port : 0;
      await writeFile(
        join(folder, ".gitconfig"),
        `[remote "origin"]\n url = http://127.0.0.1:${port}/x.git\n[core]\n askPass = ${askpass}\n`,
      );
      processes = await bootRealProcessService();
      adapter = adapterOn(processes.service, {
        PATH: process.env.PATH ?? "",
        HOME: folder,
        GIT_CONFIG_NOSYSTEM: "1",
        SSH_ASKPASS: askpass,
      });
      await processes.service.run({
        owner: { kind: "git", id: "init" },
        command: "git",
        args: ["init", "-q"],
        cwd: folder,
        env: {
          PATH: process.env.PATH ?? "",
          HOME: folder,
          GIT_CONFIG_NOSYSTEM: "1",
        },
        timeoutMs: 30_000,
        maxBytes: 1024,
      });
    });

    afterEach(async () => {
      await processes.close();
      server.close();
      await rm(folder, { recursive: true, force: true });
    });

    it.each([
      { unattended: true, asks: false },
      { unattended: false, asks: true },
    ])(
      "runs the program that asks for it: $asks, when unattended is $unattended",
      async ({ unattended, asks }) => {
        await expect(
          adapter.fetch({
            git: "git",
            root: folder,
            remote: "origin",
            unattended,
          }),
        ).resolves.toBe("unheard");

        expect(existsSync(asked)).toBe(asks);
      },
    );
  });
});
