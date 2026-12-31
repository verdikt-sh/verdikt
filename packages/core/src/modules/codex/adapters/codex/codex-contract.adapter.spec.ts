import {
  access,
  mkdir,
  mkdtemp,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  CodexPort,
  CodexTrustPlaces,
} from "@repo/core/modules/codex/adapters/codex/codex.port";
import { FakeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/fake-codex.adapter";
import { NodeCodexAdapter } from "@repo/core/modules/codex/adapters/codex/node-codex.adapter";
import { bootRealProcessService } from "@repo/core/test-utils/process-testing";
import { afterEach, describe, expect, it } from "vitest";

const CONVERSATION = "019b6d2f-7c00-7000-8000-000000000001";

interface Repository {
  root: string;
  inside: string;
  worktree: string;
  outside: string;
}

interface Machine {
  port: CodexPort;
  prints: (script: string) => Promise<string>;
  repository: () => Promise<Repository>;
  asks: (places: CodexTrustPlaces) => void;
  leftovers: () => Promise<{ isLeft: () => Promise<boolean> }>;
  conversation: (originator: string) => Promise<string>;
  close: () => Promise<void>;
}

async function realMachine(): Promise<Machine> {
  const root = await realpath(await mkdtemp(join(tmpdir(), "verdikt-codex-")));
  const left = join(root, "codex-sessions");
  const bed = await bootRealProcessService();
  return {
    port: new NodeCodexAdapter({
      processes: bed.service,
      leftoverFolder: left,
    }),
    prints: async (printed) => {
      const executable = join(root, "codex-program");
      await writeFile(executable, `#!/bin/sh\necho "${printed}"\n`, {
        mode: 0o755,
      });
      return executable;
    },
    repository: async () => {
      const places = {
        root: join(root, "repo"),
        inside: join(root, "repo/docs"),
        worktree: join(root, "lane"),
        outside: join(root, "bare"),
      };
      const kept = join(places.root, ".git/worktrees/lane");
      for (const folder of [...Object.values(places), kept]) {
        await mkdir(folder, { recursive: true });
      }
      await writeFile(join(places.worktree, ".git"), `gitdir: ${kept}\n`);
      await writeFile(join(kept, "commondir"), "../..\n");
      return places;
    },
    asks: () => undefined,
    leftovers: async () => {
      await mkdir(left);
      await writeFile(join(left, "s1.message.json"), "{}");
      return {
        isLeft: () =>
          access(left).then(
            () => true,
            () => false,
          ),
      };
    },
    conversation: async (originator) => {
      const day = join(root, "sessions/2025/12/29");
      await mkdir(day, { recursive: true });
      await writeFile(
        join(day, `rollout-2025-12-29T23-30-00-${CONVERSATION}.jsonl`),
        `${JSON.stringify({ type: "session_meta", payload: { id: CONVERSATION, originator } })}\n{"type":"event_msg"}\n`,
      );
      return join(root, "sessions");
    },
    close: async () => {
      await bed.close();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function fakeMachine(): Promise<Machine> {
  const port = new FakeCodexAdapter();
  return Promise.resolve({
    port,
    prints: (printed) => {
      port.answersVersion(printed);
      return Promise.resolve("/fake/bin/codex");
    },
    repository: () =>
      Promise.resolve({
        root: "/repo",
        inside: "/repo/docs",
        worktree: "/lane",
        outside: "/bare",
      }),
    asks: (places) => {
      port.trusts(places);
    },
    leftovers: () => {
      port.hasLeftovers = true;
      return Promise.resolve({
        isLeft: () => Promise.resolve(port.hasLeftovers),
      });
    },
    conversation: (originator) => {
      port.ranOnce = originator === "codex_exec" ? [CONVERSATION] : [];
      return Promise.resolve("/home/ada/.codex/sessions");
    },
    close: () => Promise.resolve(),
  });
}

const MACHINES = [
  { name: "NodeCodexAdapter", open: realMachine },
  { name: "FakeCodexAdapter", open: fakeMachine },
];

describe.each(MACHINES)("CodexPort contract ($name)", ({ open }) => {
  const machines: Machine[] = [];

  afterEach(async () => {
    await Promise.all(machines.splice(0).map((each) => each.close()));
  });

  async function opened(): Promise<Machine> {
    const machine = await open();
    machines.push(machine);
    return machine;
  }

  it("gives what the program prints as its version", async () => {
    const machine = await opened();
    const executable = await machine.prints("codex-cli 0.154.0");

    await expect(
      machine.port.printedVersion(executable, { timeoutMs: 5000 }),
    ).resolves.toBe("codex-cli 0.154.0");
    await expect(machine.port.stamp(executable)).resolves.not.toBeNull();
  });

  it("names the folders whose trust holds for one: itself, its repository, and the main folder of a worktree", async () => {
    const machine = await opened();
    const { root, inside, worktree, outside } = await machine.repository();

    for (const [folder, folders, mainFolder] of [
      [root, [root], root],
      [inside, [inside, root], root],
      [worktree, [worktree, root], root],
      [outside, [outside], outside],
    ] as const) {
      const places = { folders, mainFolder };
      machine.asks(places);
      await expect(machine.port.foldersTrustedAs(folder)).resolves.toEqual(
        places,
      );
    }
  });

  it.each([
    ["codex_exec", true],
    ["codex-tui", false],
  ])(
    "says whether a conversation began in a run with nobody there, from its originator %s",
    async (originator, ranOnce) => {
      const machine = await opened();
      const sessions = await machine.conversation(originator);

      await expect(
        machine.port.ranWithNobodyThere(CONVERSATION, ["/nowhere", sessions]),
      ).resolves.toBe(ranOnce);
    },
  );

  it("takes a conversation it does not find, or cannot date, as one held in a session", async () => {
    const machine = await opened();
    const sessions = await machine.conversation("codex-tui");

    for (const id of ["019b6d2f-7c00-7000-8000-000000000002", "undated"]) {
      await expect(
        machine.port.ranWithNobodyThere(id, [sessions]),
      ).resolves.toBe(false);
    }
  });

  it("removes the files an earlier version left of its steps, and minds none", async () => {
    const machine = await opened();
    await machine.port.discardLeftovers();
    const { isLeft } = await machine.leftovers();

    await machine.port.discardLeftovers();

    await expect(isLeft()).resolves.toBe(false);
  });
});
