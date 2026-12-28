import {
  appendFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { DoorOutcome } from "@repo/cli/command-door";
import { MailboxDoor } from "@repo/cli/mailbox-door";
import {
  COMMAND_PROTOCOL,
  type CommandFrame,
  type CommandRequest,
  readRequest,
} from "@repo/host/command/command-frames";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REQUEST: CommandRequest = {
  v: COMMAND_PROTOCOL,
  token: null,
  argv: ["task", "list"],
  cwd: "/work",
  pid: 1,
  stdin: null,
  tty: false,
  width: 80,
  name: "verdikt",
};

describe("MailboxDoor", () => {
  let root: string;
  let requestsFolder: string;
  let answersFolder: string;
  let frames: CommandFrame[];
  let interrupted: AbortController;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "verdikt-mailbox-door-"));
    requestsFolder = join(root, "requests");
    answersFolder = join(root, "answers");
    await mkdir(requestsFolder);
    await mkdir(answersFolder);
    frames = [];
    interrupted = new AbortController();
  });

  afterEach(async () => {
    interrupted.abort();
    await rm(root, { recursive: true, force: true });
  });

  function call(takenWithinMs: number | null = null): Promise<DoorOutcome> {
    return new MailboxDoor({
      requestsFolder,
      answersFolder,
      takenWithinMs,
    }).call({
      request: REQUEST,
      signal: interrupted.signal,
      heard: (frame) => {
        frames.push(frame);
        return Promise.resolve(null);
      },
    });
  }

  async function taken(): Promise<{ id: string; text: string }> {
    const name = await vi.waitFor(async () => {
      const [found] = (await readdir(requestsFolder)).filter((one) =>
        one.endsWith(".json"),
      );
      if (found === undefined) {
        throw new Error("no request yet");
      }
      return found;
    });
    const text = await readFile(join(requestsFolder, name), "utf8");
    await rm(join(requestsFolder, name));
    return { id: name.replace(".json", ""), text };
  }

  const say = (id: string, text: string): Promise<void> =>
    appendFile(join(answersFolder, `${id}.ndjson`), text);

  it("sends the request and hears each frame up to the exit, a frame written in two pieces included", async () => {
    const outcome = call();
    const { id, text } = await taken();
    const long = `é${"x".repeat(70_000)}é`;
    const first = JSON.stringify({ kind: "out", text: long });

    await say(id, first.slice(0, 40));
    await vi.waitFor(async () => {
      await expect(readdir(requestsFolder)).resolves.toEqual([]);
    });
    await say(id, `${first.slice(40)}\n`);
    await say(id, `${JSON.stringify({ kind: "exit", code: 0 })}\n`);

    await expect(outcome).resolves.toEqual({ kind: "ended" });
    expect(readRequest(text)).toEqual(REQUEST);
    expect(frames).toEqual([
      { kind: "out", text: long },
      { kind: "exit", code: 0 },
    ]);
  });

  it("says the door is closed when nobody takes the request, and leaves none behind", async () => {
    await expect(call(100)).resolves.toEqual({ kind: "closed" });
    await expect(readdir(requestsFolder)).resolves.toEqual([]);
  });

  it("says the door is closed when the mailbox is gone", async () => {
    await rm(root, { recursive: true });

    await expect(call()).resolves.toEqual({ kind: "closed" });
  });

  it("is cut when the mailbox goes before the command ends", async () => {
    const outcome = call();
    const { id } = await taken();
    await say(id, `${JSON.stringify({ kind: "out", text: "a start" })}\n`);
    await vi.waitFor(() => {
      expect(frames).toHaveLength(1);
    });

    await rm(root, { recursive: true });

    await expect(outcome).resolves.toEqual({ kind: "cut" });
  });

  it("tells the host when the agent stops the command", async () => {
    const outcome = call();
    const { id } = await taken();
    await say(id, `${JSON.stringify({ kind: "out", text: "a start" })}\n`);
    await vi.waitFor(() => {
      expect(frames).toHaveLength(1);
    });

    interrupted.abort();

    await expect(outcome).resolves.toEqual({ kind: "cut" });
    await expect(readdir(requestsFolder)).resolves.toEqual([`${id}.left`]);
  });
});
