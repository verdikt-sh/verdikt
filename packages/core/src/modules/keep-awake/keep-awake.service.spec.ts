import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { FakeKeepAwakeAdapter } from "@repo/core/modules/keep-awake/adapters/keep-awake/fake-keep-awake.adapter";
import { KEEP_AWAKE_PORT } from "@repo/core/modules/keep-awake/adapters/keep-awake/keep-awake.port";
import { CoreKeepAwakeModule } from "@repo/core/modules/keep-awake/keep-awake.module";
import { AWAKE_AFTER_WORK_MS } from "@repo/core/modules/keep-awake/keep-awake.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import type { SessionStatus } from "@repo/core/modules/session/session.service";
import { USUAL_RULES } from "@repo/core/modules/tool/tool.service";
import {
  type KeepAwakeBed,
  keepAwakeBed,
} from "@repo/core/test-utils/keep-awake-testing";
import { fakeNotifications } from "@repo/core/test-utils/notification-testing";
import {
  bootRealTools,
  type RealToolBed,
  realToolsFolder,
} from "@repo/core/test-utils/real-tool-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SLOW_MS = 30_000;
const WAIT = { interval: 10 };

type RunInput = Parameters<RealToolBed["tools"]["run"]>[0];

const SCRIPT = { id: "run-1/0/0", taskId: "task-1", script: "slow.sh" };

function settled(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

describe("KeepAwakeService", () => {
  let bed: KeepAwakeBed;

  beforeEach(() => {
    bed = keepAwakeBed();
  });

  afterEach(() => {
    bed.service.onModuleDestroy();
  });

  async function choose(isWanted: boolean): Promise<void> {
    bed.choice.isWanted = isWanted;
    await bed.service.handle(new PreferenceChangedEvent("keepAwake"));
  }

  it("follows nothing and lets the computer sleep while the preference is off", async () => {
    bed.service.onApplicationBootstrap();
    bed.sessions.report("working");
    await settled();

    expect(bed.sessions.watched).toBe(0);
    expect(bed.computer.told).toEqual([]);
  });

  it("keeps the computer awake from the start when the preference was left on and something works", async () => {
    bed.choice.isWanted = true;
    bed.sessions.report("working");

    bed.service.onApplicationBootstrap();

    await vi.waitFor(() => expect(bed.computer.told).toEqual([true]));
  });

  it("lets the computer sleep when the preference is on and nothing works", async () => {
    await choose(true);
    await settled();

    expect(bed.computer.told).toEqual([]);
  });

  it.each<{ what: string; begin: () => void; end: () => void }>([
    {
      what: "a session works",
      begin: () => bed.sessions.report("working"),
      end: () => bed.sessions.report("idle"),
    },
    {
      what: "a script runs",
      begin: () => bed.scripts.started(SCRIPT),
      end: () => bed.scripts.ended(SCRIPT.id),
    },
    {
      what: "a tool runs",
      begin: () => bed.calls.run(true),
      end: () => bed.calls.run(false),
    },
    {
      what: "a notifier tool waits for an answer",
      begin: () => bed.waits.add("phone"),
      end: () => bed.waits.delete("phone"),
    },
    {
      what: "a notification waits for the user to leave",
      begin: () => bed.held.add("phone"),
      end: () => bed.held.delete("phone"),
    },
  ])(
    "keeps the computer awake while $what, and a little after",
    async ({ begin, end }) => {
      await choose(true);

      begin();
      await vi.waitFor(() => expect(bed.computer.told).toEqual([true]));
      end();
      await settled();
      bed.clock.advance(AWAKE_AFTER_WORK_MS - 1);
      expect(bed.computer.told).toEqual([true]);
      bed.clock.advance(1);

      expect(bed.computer.told).toEqual([true, false]);
    },
  );

  it.each<SessionStatus>(["needs-input", "idle", "unread", "failed"])(
    "lets the computer sleep while a session is %s",
    async (status) => {
      await choose(true);
      bed.sessions.report(status);
      await settled();

      expect(bed.computer.told).toEqual([]);
    },
  );

  it("stays awake between two steps, and sleeps only a while after the last", async () => {
    await choose(true);
    bed.sessions.report("working");
    await vi.waitFor(() => expect(bed.computer.told).toEqual([true]));

    bed.sessions.report("unread");
    await settled();
    bed.clock.advance(AWAKE_AFTER_WORK_MS - 1);
    bed.scripts.started(SCRIPT);
    await settled();
    bed.clock.advance(AWAKE_AFTER_WORK_MS);
    expect(bed.computer.told).toEqual([true]);

    bed.scripts.ended(SCRIPT.id);
    await settled();
    bed.clock.advance(AWAKE_AFTER_WORK_MS);
    expect(bed.computer.told).toEqual([true, false]);
  });

  it("stays awake until the last of what works ends", async () => {
    await choose(true);
    bed.sessions.report("working");
    bed.waits.add("phone");
    await vi.waitFor(() => expect(bed.computer.told).toEqual([true]));

    bed.sessions.report("needs-input");
    await settled();
    bed.clock.advance(AWAKE_AFTER_WORK_MS);

    expect(bed.computer.told).toEqual([true]);
  });

  it("lets the computer sleep at once when the preference is turned off, and follows nothing more", async () => {
    await choose(true);
    bed.sessions.report("working");
    await vi.waitFor(() => expect(bed.computer.told).toEqual([true]));

    await choose(false);
    expect(bed.computer.told).toEqual([true, false]);
    await vi.waitFor(() => expect(bed.sessions.watched).toBe(0));

    await choose(true);
    await vi.waitFor(() =>
      expect(bed.computer.told).toEqual([true, false, true]),
    );
    expect(bed.sessions.watched).toBe(1);
  });

  it("holds to the last choice when an earlier one is read late", async () => {
    bed.choice.isHeld = true;
    bed.sessions.report("working");
    const on = choose(true);
    const off = choose(false);

    bed.choice.reads[1]?.resolve();
    await off;
    bed.choice.reads[0]?.resolve();
    await on;
    await settled();

    expect(bed.computer.told).toEqual([]);
  });

  it("ignores the other preferences", async () => {
    bed.choice.isWanted = true;
    bed.sessions.report("working");
    await bed.service.handle(new PreferenceChangedEvent("theme"));
    await settled();

    expect(bed.computer.told).toEqual([]);
  });

  it("lets the computer sleep once the host stops, with nothing left to fire", async () => {
    await choose(true);
    bed.sessions.report("working");
    await vi.waitFor(() => expect(bed.computer.told).toEqual([true]));
    bed.sessions.report("idle");
    await settled();

    bed.service.onModuleDestroy();
    bed.clock.advance(AWAKE_AFTER_WORK_MS);

    expect(bed.computer.told).toEqual([true, false]);
    await vi.waitFor(() => expect(bed.sessions.watched).toBe(0));
  });

  it("starts nothing when the host stops before the preference is read", async () => {
    bed.choice.isHeld = true;
    bed.sessions.report("working");
    const chosen = choose(true);
    bed.service.onModuleDestroy();
    bed.choice.reads[0]?.resolve();
    await chosen;
    await settled();

    expect(bed.sessions.watched).toBe(0);
    expect(bed.computer.told).toEqual([]);
  });

  it("never holds the computer awake on what it can no longer follow", async () => {
    await choose(true);
    bed.sessions.report("working");
    await vi.waitFor(() => expect(bed.computer.told).toEqual([true]));

    bed.sessions.breakOn(new Error("lost"));

    await vi.waitFor(() => expect(bed.computer.told).toEqual([true, false]));
    expect(bed.logger.entries.some(({ level }) => level === "error")).toBe(
      true,
    );
  });
});

describe(
  "KeepAwakeService among the real services",
  { timeout: SLOW_MS },
  () => {
    let top: string;
    let told: readonly boolean[];
    let bed: RealToolBed;

    beforeEach(async () => {
      top = await realToolsFolder();
      bed = await bootRealTools({
        top,
        imports: [
          fakeNotifications(),
          CoreKeepAwakeModule.forRoot({ keepAwake: () => {} }),
        ],
      });
      ({ told } = bed.module.get<symbol, FakeKeepAwakeAdapter>(
        KEEP_AWAKE_PORT,
        {
          strict: false,
        },
      ));
      await bed.put(
        "a repo/.verdikt/tools/turn.sh",
        "#!/bin/sh\n# Waits.\nwhile [ ! -f go ]; do sleep 0.05; done\n",
      );
    });

    afterEach(async () => {
      await writeFile(join(bed.root, "go"), "");
      await bed.module.close();
      await rm(top, { recursive: true, force: true });
    });

    async function start(caller: RunInput["caller"]): Promise<string> {
      const started = await bed.tools.run({
        repoId: bed.repoId,
        name: "turn",
        worktree: null,
        given: { values: {}, arguments: [] },
        shown: null,
        caller,
        rules: USUAL_RULES,
        trusts: true,
      });
      if (started.kind !== "started") {
        throw new Error("the tool changed");
      }
      return started.callId;
    }

    async function running(callId: string): Promise<void> {
      for await (const { call } of bed.tools.watchCall(
        { callId, after: 0 },
        {},
      )) {
        if (call?.status === "running") {
          return;
        }
      }
      throw new Error("the tool did not run");
    }

    it("holds the computer awake for a tool that runs once the preference is on, and lets it go when it is off or the host stops", async () => {
      const preferences = bed.module.get(PreferenceService, { strict: false });
      await running(await start({ kind: "person" }));
      expect(told).toEqual([]);

      await preferences.set("keepAwake", true);
      await vi.waitFor(() => expect(told).toEqual([true]), WAIT);
      await preferences.set("keepAwake", false);
      await vi.waitFor(() => expect(told).toEqual([true, false]), WAIT);
      await preferences.set("keepAwake", true);
      await vi.waitFor(() => expect(told).toEqual([true, false, true]), WAIT);
      await bed.module.close();

      expect(told).toEqual([true, false, true, false]);
    });

    it("does not count the call that only sends a notification", async () => {
      await running(await start({ kind: "notification", event: "step-ask" }));

      expect(bed.tools.isAnyCallRunning()).toBe(false);
    });
  },
);
