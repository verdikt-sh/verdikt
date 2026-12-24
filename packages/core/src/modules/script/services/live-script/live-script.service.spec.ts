import { LiveScriptService } from "@repo/core/modules/script/services/live-script/live-script.service";
import { describe, expect, it } from "vitest";

const SLOW = { id: "run-1/0/0", taskId: "task-1", script: "slow.sh" };
const LAUNCH = {
  id: "task-2:launch",
  taskId: "task-2",
  script: ".verdikt/launch.sh",
};

describe("LiveScriptService", () => {
  it("tells the scripts running now, then each time one starts or ends", async () => {
    const live = new LiveScriptService();
    live.started(SLOW);
    const stop = new AbortController();
    const seen = live.watchLive({ signal: stop.signal });

    await expect(seen.next()).resolves.toMatchObject({
      value: { scripts: [SLOW] },
    });
    const both = seen.next();
    live.started(LAUNCH);
    await expect(both).resolves.toMatchObject({
      value: { scripts: [SLOW, LAUNCH] },
    });
    const one = seen.next();
    live.ended(SLOW.id);
    await expect(one).resolves.toMatchObject({ value: { scripts: [LAUNCH] } });

    const last = seen.next();
    stop.abort();
    await expect(last).resolves.toMatchObject({ done: true });
  });

  it("says nothing when a script it does not know ends", async () => {
    const live = new LiveScriptService();
    const stop = new AbortController();
    const seen = live.watchLive({ signal: stop.signal });
    await seen.next();
    const next = seen.next();

    live.ended("unknown");
    stop.abort();

    await expect(next).resolves.toMatchObject({ done: true });
  });
});
