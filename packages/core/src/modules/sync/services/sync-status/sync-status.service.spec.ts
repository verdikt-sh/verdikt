import { tmpdir } from "node:os";
import { join } from "node:path";

import { CqrsModule, EventBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { CorePreferenceModule } from "@repo/core/modules/preference/preference.module";
import { CoreProcessModule } from "@repo/core/modules/process/process.module";
import { CoreRepoModule } from "@repo/core/modules/repo/repo.module";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import { MemberDirectoryChangedEvent } from "@repo/core/modules/server/domain/member-directory/member-directory-changed.event";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { DocumentHeldBackEvent } from "@repo/core/modules/shareable-document/shareable-document.service";
import type {
  SyncFacts,
  SyncLinkFacts,
  SyncProgress,
} from "@repo/core/modules/sync/domain/sync-status/sync-status.types";
import type { GetSyncStatusResponseDto } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.response.dto";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncProgressService } from "@repo/core/modules/sync/services/sync-progress/sync-progress.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import type { SyncSessionStatus } from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { PickedUpTaskChangedEvent } from "@repo/core/modules/task/domain/picked-up-task/picked-up-task-changed.event";
import {
  type CoreTestingModule,
  createCoreTestingModule,
} from "@repo/core/test-utils/core-testing";
import { InMemoryDatabaseDialectAdapter } from "@repo/core/test-utils/fake-adapters";
import {
  CONNECTED_ORGANISATION_ID,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const OTHER_ORGANISATION_ID = "0193f5a0-7c1e-7a00-8000-0000000000b2";

const MUTED = {
  encrypt: () => Promise.resolve(null),
  decrypt: () => Promise.resolve(null),
};

const SYNCED: SyncFacts = {
  connected: true,
  link: "reachable",
  compatible: true,
  upload: null,
  waiting: 0,
  pending: false,
  behind: false,
  lastSyncedAt: null,
  unsent: { count: 0, waiting: 0, version: 0, trouble: false },
  unsentElsewhere: [],
  live: true,
  restored: null,
};

function sending(tasks: number, total = 100): SyncFacts {
  return {
    ...SYNCED,
    upload: {
      again: false,
      tasks: { sent: tasks, total },
      documents: { sent: 0, total: 0 },
    },
  };
}

const NO_PROGRESS: SyncProgress = {
  upload: null,
  waiting: 0,
  pending: false,
  behind: false,
  lastSyncedAt: null,
  unsent: { count: 0, waiting: 0, version: 0, trouble: false },
  unsentElsewhere: [],
  live: true,
  restored: null,
};

class ScriptedProgress {
  public progress: SyncProgress = NO_PROGRESS;
}

function playedBy(facts: SyncLinkFacts | SyncFacts): SyncSessionStatus {
  const { connected, link, compatible } = facts;
  return {
    connected,
    link,
    compatible,
    played:
      "waiting" in facts
        ? {
            upload: facts.upload,
            waiting: facts.waiting,
            pending: facts.pending,
            behind: facts.behind,
            live: facts.live,
            lastSyncedAt: facts.lastSyncedAt,
            unsent: facts.unsent,
            unsentElsewhere: facts.unsentElsewhere,
            restored: facts.restored,
          }
        : null,
  };
}

class ScriptedSyncSession {
  public facts: SyncLinkFacts | SyncFacts = SYNCED;
  public fails = false;
  public reads = 0;

  public organisation: string | null = null;

  public shown(): Promise<string | null> {
    return Promise.resolve(this.organisation);
  }

  public status(): Promise<SyncSessionStatus> {
    this.reads += 1;
    return this.fails
      ? Promise.reject(new Error("the keychain did not answer"))
      : Promise.resolve(playedBy(this.facts));
  }
}

describe("SyncStatusService", () => {
  let module: TestingModule;
  let clock: CoreTestingModule["clock"];
  let logger: CoreTestingModule["logger"];
  let port: ScriptedSyncSession;
  let engine: ScriptedProgress;
  let statuses: SyncStatusService;
  let left: AbortController;

  beforeEach(async () => {
    port = new ScriptedSyncSession();
    engine = new ScriptedProgress();
    ({ module, clock, logger } = await createCoreTestingModule({
      dialect: new InMemoryDatabaseDialectAdapter(),
      env: {
        VERDIKT_HOST_ADAPTERS: "native",
        VERDIKT_DB_PATH: join(tmpdir(), "verdikt-no-such-folder", "app.db"),
      },
      imports: [
        CqrsModule.forRoot(),
        CoreProcessModule.forRoot({ watchdogArgs: [] }),
        CorePreferenceModule,
        CoreRepoModule.forRoot({ pickFolder: () => Promise.resolve(null) }),
        CoreSecretStoreModule.forRoot({ cipher: MUTED }),
        CoreServerModule.forRoot({ scriptFile: null }),
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
      overrides: [
        ...withoutComputerName(),
        { provide: SyncSessionService, useValue: port },
        { provide: SyncEngineService, useValue: {} },
        {
          provide: SyncProgressService,
          useValue: { progress: () => Promise.resolve(engine.progress) },
        },
      ],
    }));
    await module.init();
    statuses = module.get(SyncStatusService);
    left = new AbortController();
  });

  afterEach(async () => {
    left.abort();
    await module.close();
  });

  function watchFrom(after: number): AsyncGenerator<GetSyncStatusResponseDto> {
    return statuses.watch({ after }, { signal: left.signal });
  }

  async function shown(): Promise<GetSyncStatusResponseDto> {
    return statuses.current();
  }

  it("reads the status the first time it is asked, then answers from memory", async () => {
    const first = await shown();

    expect(first.status).toEqual({ state: "synced" });
    expect(first.next).toBeGreaterThan(0);
    await expect(shown()).resolves.toEqual(first);
    expect(port.reads).toBe(1);
  });

  it("publishes nothing when the status it reads again has not changed", async () => {
    const { next } = await shown();

    await statuses.refresh();

    await expect(shown()).resolves.toEqual({
      orgId: null,
      status: { state: "synced" },
      unsent: { count: 0, waiting: 0, version: 0, trouble: false },
      unsentElsewhere: [],
      live: true,
      restored: null,
      pulled: 0,
      next,
    });
  });

  it("names the organisation the status is of, and streams another one at once", async () => {
    port.organisation = CONNECTED_ORGANISATION_ID;
    port.facts = sending(10);
    const { orgId, next } = await shown();
    const changes = watchFrom(next);

    port.organisation = OTHER_ORGANISATION_ID;
    port.facts = sending(20);
    await statuses.refresh();

    expect(orgId).toBe(CONNECTED_ORGANISATION_ID);
    await expect(changes.next()).resolves.toMatchObject({
      value: { orgId: OTHER_ORGANISATION_ID },
    });
  });

  it("reads the status twice at most for a burst of changes, the last read after them all", async () => {
    await shown();
    port.reads = 0;

    const first = statuses.refresh();
    const others = Array.from({ length: 20 }, () => statuses.refresh());
    port.facts = { ...SYNCED, connected: false };
    await Promise.all([first, ...others]);

    expect(port.reads).toBe(2);
    await expect(shown()).resolves.toMatchObject({ status: { state: "solo" } });
  });

  it("streams each pull that brought rows as a count that grows, under the same status", async () => {
    const { next } = await shown();
    const changes = watchFrom(next);

    statuses.notePulled();
    statuses.notePulled();
    await statuses.refresh();

    await expect(changes.next()).resolves.toMatchObject({
      value: { status: { state: "synced" }, pulled: 2 },
    });
  });

  it.each([
    [
      "a change of the server's state",
      new ServerStateChangedEvent(CONNECTED_ORGANISATION_ID, false),
    ],
    ["the end of a check", new ServerCheckedEvent(CONNECTED_ORGANISATION_ID)],
  ])("reads the status again on %s, and streams it", async (_name, event) => {
    const { next } = await shown();
    const changes = watchFrom(next);
    port.facts = { ...SYNCED, connected: false };

    module.get(EventBus).publish(event);

    await expect(changes.next()).resolves.toMatchObject({
      value: { status: { state: "solo" } },
    });
  });

  it("counts a change of the member directory as a pull, for the page to name the authors again", async () => {
    const { next } = await shown();
    const changes = watchFrom(next);

    module.get(EventBus).publish(new MemberDirectoryChangedEvent("org"));

    await expect(changes.next()).resolves.toMatchObject({
      value: { status: { state: "synced" }, pulled: 1 },
    });
  });

  it("counts a picked-up task that followed its member task as a pull, for the page to read the tasks again", async () => {
    const { next } = await shown();
    const changes = watchFrom(next);

    module.get(EventBus).publish(new PickedUpTaskChangedEvent("task-1"));

    await expect(changes.next()).resolves.toMatchObject({
      value: { status: { state: "synced" }, pulled: 1 },
    });
  });

  it("reads the status again once an organisation holds a document back", async () => {
    const { next } = await shown();
    const changes = watchFrom(next);
    port.facts = { ...SYNCED, unsent: { ...SYNCED.unsent, count: 1 } };

    module
      .get(EventBus)
      .publish(new DocumentHeldBackEvent(CONNECTED_ORGANISATION_ID));

    await expect(changes.next()).resolves.toMatchObject({
      value: { unsent: { count: 1 } },
    });
  });

  it("streams the current status to a reader that never read it", async () => {
    await expect(watchFrom(0).next()).resolves.toMatchObject({
      value: { status: { state: "synced" } },
    });
  });

  it("skips a progress that comes less than 250 ms after the last one shown", async () => {
    port.facts = sending(10);
    await statuses.refresh();

    clock.advance(249);
    port.facts = sending(20);
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: { state: "uploading", percent: 10 },
    });

    clock.advance(1);
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: { state: "uploading", percent: 20 },
    });
  });

  it("measures the 250 ms from the last progress shown, not the last one read", async () => {
    port.facts = sending(10);
    await statuses.refresh();
    for (const tasks of [11, 12, 13]) {
      clock.advance(100);
      port.facts = sending(tasks);
      await statuses.refresh();
    }

    await expect(shown()).resolves.toMatchObject({
      status: { state: "uploading", percent: 13 },
    });
  });

  it("shows at once the first progress after another state", async () => {
    await shown();
    port.facts = sending(10);

    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: { state: "uploading", percent: 10 },
    });
  });

  it.each([
    {
      name: "the end of the upload",
      facts: SYNCED,
      status: { state: "synced" },
    },
    {
      name: "a lost link",
      facts: { ...sending(20), link: "unreachable" as const, waiting: 3 },
      status: { state: "offline", waiting: 3, lastSyncedAt: null },
    },
  ])("never skips $name, however soon it comes", async ({ facts, status }) => {
    port.facts = sending(10);
    await statuses.refresh();

    port.facts = facts;
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({ status });
  });

  it("never skips the totals counted after the first progress, however soon they come", async () => {
    port.facts = sending(0, 0);
    await statuses.refresh();

    clock.advance(10);
    port.facts = {
      ...SYNCED,
      upload: {
        again: false,
        tasks: { sent: 0, total: 1 },
        documents: { sent: 0, total: 3 },
      },
    };
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: {
        state: "uploading",
        again: false,
        tasks: { sent: 0, total: 1 },
        documents: { sent: 0, total: 3 },
      },
    });
  });

  it("follows the engine's progress under the adapter's link, and never skips the syncing nor the synced that end it", async () => {
    port.facts = { connected: true, link: "reachable", compatible: true };
    const { upload } = sending(30);
    engine.progress = { ...NO_PROGRESS, upload, waiting: 2 };
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: { state: "uploading", percent: 30 },
    });

    clock.advance(10);
    engine.progress = { ...NO_PROGRESS, behind: true };
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: { state: "syncing" },
    });

    clock.advance(10);
    engine.progress = NO_PROGRESS;
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: { state: "synced" },
    });

    port.facts = { ...port.facts, link: "unreachable" };
    engine.progress = {
      ...NO_PROGRESS,
      waiting: 2,
      lastSyncedAt: "2026-11-20T09:00:00.000Z",
    };
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: {
        state: "offline",
        waiting: 2,
        lastSyncedAt: "2026-11-20T09:00:00.000Z",
      },
    });
  });

  it("reads one status at a time, in the order they were asked", async () => {
    await shown();
    port.facts = { ...SYNCED, connected: false };
    const first = statuses.refresh();
    port.facts = { ...SYNCED, link: "unreachable" };
    const second = statuses.refresh();

    await Promise.all([first, second]);

    await expect(shown()).resolves.toMatchObject({
      status: { state: "offline" },
    });
  });

  it("ends the stream when its reader leaves", async () => {
    const { next } = await shown();
    const changes = watchFrom(next);
    const waiting = changes.next();

    left.abort();

    await expect(waiting).resolves.toEqual({ done: true, value: undefined });
  });

  it("logs a status it cannot read on an event, and keeps the last one shown", async () => {
    const before = await shown();
    port.fails = true;

    await statuses.handle(new ServerCheckedEvent(CONNECTED_ORGANISATION_ID));

    expect(logger.messages("warn")).toContain(
      "the sync status could not be read",
    );
    await expect(shown()).resolves.toEqual(before);
  });

  it("streams the status of the organisation shown once another one is", async () => {
    const { next } = await shown();
    port.facts = { ...SYNCED, connected: false };
    const changed = watchFrom(next).next();

    module
      .get(EventBus)
      .publish(new PreferenceChangedEvent("currentOrganisation"));

    await expect(changed).resolves.toMatchObject({
      value: { status: { state: "solo" } },
    });
  });

  it("reads nothing when a preference other than the organisation shown changes", async () => {
    await shown();
    const { reads } = port;

    module.get(EventBus).publish(new PreferenceChangedEvent("theme"));
    await statuses.refresh();

    expect(port.reads).toBe(reads + 1);
  });

  it("reads again after a status it could not read", async () => {
    await shown();
    port.fails = true;
    await expect(statuses.refresh()).rejects.toThrow("the keychain");

    port.fails = false;
    port.facts = { ...SYNCED, connected: false };
    await statuses.refresh();

    await expect(shown()).resolves.toMatchObject({
      status: { state: "solo" },
    });
  });
});
