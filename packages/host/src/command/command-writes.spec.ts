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

  it("keeps what became outdated while nobody watched for the first watcher alone", async () => {
    const writes = new CommandWrites();
    writes.outdated("shellEnvironment");

    const first = writes.watch({});
    const second = writes.watch({});
    writes.wrote(["task"]);

    await expect(first.next()).resolves.toEqual({
      done: false,
      value: { modules: ["shellEnvironment", "task"] },
    });
    await expect(second.next()).resolves.toEqual({
      done: false,
      value: { modules: ["task"] },
    });
    await first.return(undefined);
    await second.return(undefined);
  });

  it("tells whoever watches what became outdated", async () => {
    const writes = new CommandWrites();
    const watched = writes.watch({});

    writes.outdated("shellEnvironment");

    await expect(watched.next()).resolves.toEqual({
      done: false,
      value: { modules: ["shellEnvironment"] },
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
