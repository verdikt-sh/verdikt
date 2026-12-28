import { runOn } from "@repo/core/test-utils/system-testing";
import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("the shortcut commands", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    runOn(bed.app, "darwin");
  });

  afterEach(async () => {
    const { errors } = bed;
    await bed.close();
    if (errors.length > 0) {
      throw new AggregateError(errors);
    }
  });

  it("gives a shortcut other keys, says it, and puts them back", async () => {
    const set = await bed.run(["shortcut", "set", "command-menu", "cmd+j"]);
    expect(set).toMatchObject({
      exit: 0,
      out: expect.stringContaining("Undo: verdikt shortcut reset command-menu"),
    });
    const listed = await bed.run(["shortcut", "list", "--json"]);
    expect(JSON.parse(listed.out)).toMatchObject({
      shortcuts: expect.arrayContaining([
        expect.objectContaining({ id: "command-menu", changed: true }),
      ]),
    });
    await expect(
      bed.run(["shortcut", "reset", "command-menu"]),
    ).resolves.toMatchObject({ exit: 0 });
    const after = await bed.run(["shortcut", "list", "--json"]);
    expect(after.out).not.toContain('"changed":true');
  });

  it("names the shortcut that has the keys, and takes nothing from it", async () => {
    await expect(
      bed.run(["shortcut", "set", "command-menu", "cmd+n"]),
    ).resolves.toMatchObject({
      exit: 1,
      err: expect.stringContaining("(new-task)"),
    });
  });

  it.each([
    { id: "nothing", keys: "cmd+j", exit: 1, err: "No shortcut is named" },
    { id: "confirm", keys: "cmd+j", exit: 1, err: "cannot be changed" },
    { id: "find", keys: "banana", exit: 2, err: "names no keys" },
    { id: "find", keys: "j", exit: 2, err: "cannot be used" },
  ])("refuses $id with $keys", async ({ id, keys, exit, err }) => {
    await expect(bed.run(["shortcut", "set", id, keys])).resolves.toMatchObject(
      { exit, err: expect.stringContaining(err) },
    );
  });
});
