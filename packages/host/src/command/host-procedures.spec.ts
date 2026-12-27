import { bootCommands, type CommandBed } from "@repo/host/test/command-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const TASKS = [
  { id: "0190a3c2-7b1e-7c00-8000-00000000a001", session: "c001" },
  { id: "0190a3c2-7b1e-7c00-8000-00000000a002", session: "c002" },
  { id: "0190a3c2-7b1e-7c00-8000-00000000a003", session: "c003" },
];

describe("HostProcedures", () => {
  let bed: CommandBed;

  beforeEach(async () => {
    bed = await bootCommands();
    for (const { id, session } of TASKS) {
      await bed.createTask({
        id,
        sessionId: `0190a3c2-7b1e-7c00-9000-00000000${session}`,
        prompt: `Task ${session}`,
      });
    }
  });

  afterEach(async () => {
    await bed.close();
  });

  it("reads a set once, however many words of a command name one of it", async () => {
    const asked = vi.spyOn(bed.services.queryBus, "execute");

    const { exit } = await bed.run([
      "task",
      "archive",
      ...TASKS.map(({ id }) => id),
      "--dry-run",
    ]);

    const lists = asked.mock.calls.filter(
      ([query]) => query.constructor.name === "ListTasksQuery",
    );
    expect([exit, lists.length]).toEqual([0, 1]);
  });
});
