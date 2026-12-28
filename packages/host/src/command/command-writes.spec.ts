import { CommandWrites } from "@repo/host/command/command-writes";
import { describe, expect, it } from "vitest";

describe("CommandWrites", () => {
  it("tells a watcher which modules were written after it came, once each", async () => {
    const writes = new CommandWrites();
    writes.wrote(["flow"]);
    const watched = writes.watch({});

    writes.wrote(["task", "session"]);
    writes.wrote(["task"]);

    await expect(watched.next()).resolves.toEqual({
      done: false,
      value: { modules: ["task", "session"] },
    });
    const next = watched.next();
    writes.wrote(["comment"]);
    await expect(next).resolves.toEqual({
      done: false,
      value: { modules: ["comment"] },
    });
    await watched.return(undefined);
  });

  it("ends when its watcher leaves", async () => {
    const leaving = new AbortController();
    const next = new CommandWrites().watch({ signal: leaving.signal }).next();

    leaving.abort();

    await expect(next).resolves.toMatchObject({ done: true });
  });
});
