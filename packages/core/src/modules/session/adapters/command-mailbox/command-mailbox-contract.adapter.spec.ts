import { existsSync } from "node:fs";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type {
  CommandMailbox,
  CommandMailboxPort,
} from "@repo/core/modules/session/adapters/command-mailbox/command-mailbox.port";
import { FakeCommandMailboxAdapter } from "@repo/core/modules/session/adapters/command-mailbox/fake-command-mailbox.adapter";
import { FileCommandMailboxAdapter } from "@repo/core/modules/session/adapters/command-mailbox/file-command-mailbox.adapter";
import type { CommandArrival } from "@repo/core/modules/session/adapters/hook-receiver/hook-receiver.port";
import { afterEach, describe, expect, it, vi } from "vitest";

const SESSION = "0190a3c2-7b1e-7c00-9000-000000000001";
const OTHER = "0190a3c2-7b1e-7c00-9000-000000000002";
const REQUEST = "0190a3c2-7b1e-7c00-a000-000000000001";

interface Asked {
  sessionId: string;
  mailbox: CommandMailbox;
  text: string;
}

interface Machine {
  port: CommandMailboxPort;
  ask: (asked: Asked) => Promise<string[] | null>;
  close: () => Promise<void>;
}

async function realMachine(): Promise<Machine> {
  const root = await mkdtemp(join(tmpdir(), "verdikt-mailbox-"));
  const port = new FileCommandMailboxAdapter({ folder: join(root, "boxes") });
  return {
    port,
    ask: async ({ mailbox, text }) => {
      const draft = join(mailbox.requestsFolder, `${REQUEST}.part`);
      try {
        await writeFile(draft, text);
      } catch {
        return null;
      }
      await rename(draft, join(mailbox.requestsFolder, `${REQUEST}.json`));
      return vi.waitFor(async () => {
        if (!existsSync(mailbox.answersFolder)) {
          return null;
        }
        const said = await readFile(
          join(mailbox.answersFolder, `${REQUEST}.ndjson`),
          "utf8",
        );
        expect(said).toContain("last");
        return said.trimEnd().split("\n");
      });
    },
    close: async () => {
      await port.discardLeftovers();
      await rm(root, { recursive: true, force: true });
    },
  };
}

function fakeMachine(): Promise<Machine> {
  const port = new FakeCommandMailboxAdapter();
  return Promise.resolve({
    port,
    ask: ({ sessionId, text }) => port.ask(sessionId, text),
    close: () => Promise.resolve(),
  });
}

const MACHINES = [
  { name: "FileCommandMailboxAdapter", open: realMachine },
  { name: "FakeCommandMailboxAdapter", open: fakeMachine },
];

function echo({ text, write }: CommandArrival): Promise<void> {
  write(`heard ${text}`);
  write("last");
  return Promise.resolve();
}

describe.each(MACHINES)("CommandMailboxPort contract ($name)", ({ open }) => {
  const machines: Machine[] = [];

  afterEach(async () => {
    await Promise.all(machines.splice(0).map((each) => each.close()));
  });

  async function opened(): Promise<Machine> {
    const machine = await open();
    machines.push(machine);
    return machine;
  }

  it("answers a request in the order it was said", async () => {
    const { port, ask } = await opened();
    const mailbox = await port.open(SESSION, echo);

    await expect(
      ask({ sessionId: SESSION, mailbox, text: "task list" }),
    ).resolves.toEqual(["heard task list", "last"]);
  });

  it("keeps the requests of each session apart, in folders that differ from those of the answers", async () => {
    const { port, ask } = await opened();
    const other = vi.fn(echo);
    const mailbox = await port.open(SESSION, echo);
    const second = await port.open(OTHER, other);

    await ask({ sessionId: SESSION, mailbox, text: "mine" });

    expect(other).not.toHaveBeenCalled();
    expect(
      new Set([
        mailbox.requestsFolder,
        mailbox.answersFolder,
        second.requestsFolder,
        second.answersFolder,
      ]).size,
    ).toBe(4);
  });

  it("takes nothing more once closed, quietly when closed twice", async () => {
    const { port, ask } = await opened();
    const mailbox = await port.open(SESSION, echo);

    await port.close(SESSION);
    await port.close(SESSION);

    await expect(
      ask({ sessionId: SESSION, mailbox, text: "late" }),
    ).resolves.toBeNull();
  });

  it("tells a command that still runs that its session is closed", async () => {
    const { port, ask } = await opened();
    const heard = Promise.withResolvers<AbortSignal>();
    const mailbox = await port.open(SESSION, async ({ write, signal }) => {
      write("last");
      heard.resolve(signal);
      await new Promise((resolve) => {
        signal.addEventListener("abort", resolve);
      });
    });
    const asked = ask({ sessionId: SESSION, mailbox, text: "slow" });
    const signal = await heard.promise;

    await port.close(SESSION);
    await asked;

    expect(signal.aborted).toBe(true);
  });
});
