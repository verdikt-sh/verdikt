import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Actor } from "@repo/host/command/actor";
import {
  bootCommands,
  COMMAND_ROOT,
  type CommandBed,
} from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const TASK = "0190a3c2-7b1e-7c00-8000-00000000a001";
const SESSION = "0190a3c2-7b1e-7c00-9000-00000000c001";
const AGENT: Actor = { kind: "session", taskId: TASK, sessionId: SESSION };

describe("the repo commands", () => {
  let bed: CommandBed;
  let folder: string;

  beforeEach(async () => {
    bed = await bootCommands();
    folder = await realpath(await mkdtemp(join(tmpdir(), "verdikt-repo-")));
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    await rm(folder, { recursive: true, force: true });
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("adds the repo of a folder once, and says how to undo it", async () => {
    bed.fakes.git.addRepository({ root: folder, userName: "Ada" });

    await expect(bed.run(["repo", "add", folder])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(`Undo: verdikt repo disconnect ${folder}`),
    });
    await expect(bed.run(["repo", "add", folder])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("is already there"),
    });
    await expect(
      bed.run(["repo", "disconnect", folder]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(`Undo: verdikt repo add ${folder}`),
    });
  });

  it("tells a missing folder from one without a repository", async () => {
    await expect(
      bed.run(["repo", "add", join(folder, "nowhere")]),
    ).resolves.toMatchObject({ exit: 2 });
    await expect(bed.run(["repo", "add", folder])).resolves.toMatchObject({
      exit: 1,
      err: "The folder is not inside a git repository.",
    });
  });

  it("opens the folder picker for a person only", async () => {
    bed.fakes.picker.answer(COMMAND_ROOT);
    await expect(bed.run(["repo", "add", "--pick"])).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining("is already there"),
    });
    bed.fakes.picker.answer(null);
    await expect(bed.run(["repo", "add", "--pick"])).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("Nothing was added."),
    });
    await bed.createTask({
      id: TASK,
      sessionId: SESSION,
      prompt: "Fix the login",
    });
    await expect(
      bed.run(["repo", "add", "--pick"], { actor: AGENT }),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("Give the folder instead."),
    });
  });

  it("changes the start branch to one that exists", async () => {
    const { out } = await bed.run(["repo", "branches", "platform", "--json"]);
    const { branches }: { branches: { name: string }[] } = JSON.parse(out);
    const [{ name } = { name: "" }] = branches;

    await expect(
      bed.run(["repo", "start-from", "platform", name]),
    ).resolves.toMatchObject({
      exit: 0,
      out: expect.stringContaining(`now start from ${name}.`),
    });
    await expect(
      bed.run(["repo", "start-from", "platform", "nowhere"]),
    ).resolves.toMatchObject({
      exit: 2,
      err: expect.stringContaining("verdikt repo branches platform"),
    });
  });
});
