import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { EventBus, ofType } from "@nestjs/cqrs";
import { BackoffRetry } from "@repo/core/libs/async/backoff-retry";
import {
  PreferenceService,
  type WriteIdentity,
} from "@repo/core/modules/preference/preference.service";
import { CoreSecretStoreModule } from "@repo/core/modules/secret-store/secret-store.module";
import type {
  PushAnswer,
  PushBatch,
  SyncMutation,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { CoreServerModule } from "@repo/core/modules/server/server.module";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import { SyncOrganisationAttachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation-attached.event";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { SyncEngineService } from "@repo/core/modules/sync/services/sync-engine/sync-engine.service";
import { SyncOutboxesService } from "@repo/core/modules/sync/services/sync-outboxes/sync-outboxes.service";
import type { RefusalNotice } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import { SyncRetryService } from "@repo/core/modules/sync/services/sync-retry/sync-retry.service";
import { SyncStatusService } from "@repo/core/modules/sync/services/sync-status/sync-status.service";
import { SyncUnsentService } from "@repo/core/modules/sync/services/sync-unsent/sync-unsent.service";
import { CoreSyncModule } from "@repo/core/modules/sync/sync.module";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import {
  resolveTheirThread,
  writeCommentThread,
} from "@repo/core/test-utils/comment-testing";
import {
  bootDocuments,
  type DocumentBed,
  documentTaskId,
} from "@repo/core/test-utils/document-testing";
import { ruleSending } from "@repo/core/test-utils/sending-testing";
import {
  CONNECTED_ORGANISATION_ID,
  withoutComputerName,
} from "@repo/core/test-utils/server-testing";
import {
  handTaskTo,
  retitleTask,
  seedArchivedTasks,
  writtenIn,
} from "@repo/core/test-utils/sync-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const OPEN = {
  encrypt: (plain: string) => Promise.resolve(plain),
  decrypt: (cipher: string) => Promise.resolve(cipher),
};

const EMAIL = "alex@northwind.dev";
const NORTHWIND_ID = "0193f5a0-7c1e-7a00-8000-000000000001";
const CONTOSO_ID = "0193f5a0-7c1e-7a00-8000-000000000002";
const OTHER_MEMBER_ID = "0193f5a0-7c1e-7a00-8000-0000000000e9";

function scriptOf(organisationId: string | null): string {
  return JSON.stringify({
    answers: "ok",
    organisation: "Northwind",
    organisationId,
    release: "0.1.0",
    protocol: 1,
    appFloor: { protocol: 1, release: "0.1.0" },
    accounts: [{ email: EMAIL, password: "pw", role: "member" }],
  });
}

function identityOf(
  organisation: SyncOrganisationAggregate | null,
): WriteIdentity | null {
  return organisation === null
    ? null
    : { orgId: organisation.orgId, owner: organisation.owner };
}

type Pusher = (
  batch: PushBatch,
  server: (batch: PushBatch) => Promise<PushAnswer>,
) => Promise<PushAnswer>;

const MIB = 1024 * 1024;

function seededTaskId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-00000a${String(index).padStart(6, "0")}`;
}

function rowsOf(batches: readonly PushBatch[], name: string): string[] {
  return batches.flatMap(({ mutations }) =>
    mutations
      .filter((mutation) => mutation.name === name)
      .map(({ args }) => String(args.id)),
  );
}

function idsOf(batches: readonly PushBatch[]): number[][] {
  return batches.map(({ mutations }) => mutations.map(({ id }) => id));
}

function answeredEach(
  outcomeOf: (index: number) => "applied" | "already-applied" | "refused",
): Pusher {
  return ({ mutations }) =>
    Promise.resolve({
      kind: "pushed",
      lastMutationId: mutations.at(-1)?.id ?? 0,
      reached: 0,
      results: mutations.map(({ id }, index) => ({
        id,
        outcome: outcomeOf(index),
        code: outcomeOf(index) === "refused" ? "SYNC.INVALID_ARGUMENTS" : null,
      })),
    });
}

function refusedAsNotOwner(
  refuses: (mutation: SyncMutation) => boolean,
): Pusher {
  return ({ mutations }) =>
    Promise.resolve({
      kind: "pushed",
      lastMutationId: mutations.at(-1)?.id ?? 0,
      reached: 0,
      results: mutations.map((mutation) => ({
        id: mutation.id,
        outcome: refuses(mutation) ? "refused" : "applied",
        code: refuses(mutation) ? "SYNC.NOT_OWNER" : null,
      })),
    });
}

function commentId(index: number): string {
  return `0190a3c2-7b1e-7c00-8000-0000000c${String(index).padStart(4, "0")}`;
}

describe("SyncEngineService", () => {
  let directory: string;
  let scriptFile: string;
  let bed: DocumentBed;
  let engine: SyncEngineService;
  let server: ServerService;
  let outboxes: SyncOutboxesService;
  let preferences: PreferenceService;
  let organisations: SyncOrganisationRepositoryPort;
  let statuses: SyncStatusService;
  let member: WriteIdentity = { orgId: "", owner: "" };
  let pusher: Pusher | null;
  let attempts: PushBatch[];
  let applied: PushBatch[];
  let stopWatching: (() => void)[];

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), "verdikt-sync-engine-"));
    scriptFile = join(directory, "test-server.json");
    await writeFile(scriptFile, scriptOf(NORTHWIND_ID));
    bed = await bootDocuments({
      env: { VERDIKT_APP_VERSION: "0.1.0" },
      imports: [
        CoreSecretStoreModule.forRoot({ cipher: OPEN }),
        CoreServerModule.forRoot({ scriptFile }),
        CoreSyncModule.forRoot({ scriptFile: null }),
      ],
      overrides: withoutComputerName(),
    });
    engine = bed.module.get(SyncEngineService);
    server = bed.module.get(ServerService);
    outboxes = bed.module.get(SyncOutboxesService);
    preferences = bed.module.get(PreferenceService);
    organisations = bed.module.get<symbol, SyncOrganisationRepositoryPort>(
      SYNC_ORGANISATION_REPOSITORY,
    );
    statuses = bed.module.get(SyncStatusService);
    pusher = null;
    attempts = [];
    applied = [];
    stopWatching = [];
    const toServer = server.pushMutations.bind(server);
    vi.spyOn(server, "pushMutations").mockImplementation(({ orgId, batch }) => {
      attempts.push(batch);
      const recorded = async (sent: PushBatch): Promise<PushAnswer> => {
        const answer = await toServer({ orgId, batch: sent });
        if (answer.kind === "pushed") {
          applied.push(sent);
        }
        return answer;
      };
      return pusher === null ? recorded(batch) : pusher(batch, recorded);
    });
  });

  afterEach(async () => {
    for (const stop of stopWatching) {
      stop();
    }
    await bed.module.close();
    await rm(directory, { recursive: true, force: true });
  });

  async function attachedRow(): Promise<SyncOrganisationAggregate | null> {
    return (await organisations.findAttached()).at(0) ?? null;
  }

  async function connect(
    beforeSync: () => Promise<void> = () => Promise.resolve(),
  ): Promise<void> {
    await server.connect({
      server: "https://verdikt.northwind.dev",
      email: EMAIL,
      password: "pw",
    });
    const orgId = (await server.connections()).at(0)?.orgId ?? null;
    const membership = orgId === null ? null : await server.membership(orgId);
    member = {
      orgId: membership?.organisationId ?? "",
      owner: membership?.memberId ?? "",
    };
    await writtenIn(bed.module, member);
    await beforeSync();
    await engine.wake(null);
  }

  async function seedTasks(
    count: number,
    titleOf: (index: number) => string = (index) => `Task ${index}`,
  ): Promise<string[]> {
    const { orgId, owner } = await preferences.writeIdentity(
      bed.clock.now(),
      null,
    );
    const start = bed.clock.now().getTime() - count;
    const ids = Array.from({ length: count }, (_id, index) =>
      seededTaskId(index),
    );
    await seedArchivedTasks(
      bed.module,
      ids.map((id, index) => ({
        id,
        orgId,
        owner,
        title: titleOf(index),
        at: new Date(start + index),
      })),
    );
    return ids;
  }

  async function shownState(): Promise<string> {
    await statuses.refresh();
    const { status } = await statuses.current();
    return status.state;
  }

  function watchRefusalNotices(): RefusalNotice[] {
    const seen: RefusalNotice[] = [];
    const left = new AbortController();
    void (async () => {
      for await (const refusal of bed.module
        .get(SyncService)
        .watchRefusalNotices({ signal: left.signal })) {
        seen.push(refusal);
      }
    })();
    stopWatching.push(() => {
      left.abort();
    });
    return seen;
  }

  function cutTheServer(): () => void {
    pusher = () => Promise.reject(new ServerUnreachableException("down"));
    const pulls = vi
      .spyOn(server, "pullChanges")
      .mockRejectedValue(new ServerUnreachableException("down"));
    return () => {
      pusher = null;
      pulls.mockRestore();
    };
  }

  async function reasonsKept(): Promise<string[]> {
    const kept = await bed.module.get(SyncUnsentService).of(member);
    return kept.map(({ name, reason }) => `${name} ${reason}`);
  }

  async function disconnect(): Promise<void> {
    await server.disconnect(member.orgId);
    await engine.wake(null);
  }

  it("attaches to the organisation once connected, and uploads what was written in it in order: tasks, threads, comments, documents", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await writeCommentThread(bed.commands, {
      threadId: commentId(10),
      taskId: documentTaskId(1),
      path: ".verdikt/tasks/fix-the-login/plan.md",
      commentIds: [commentId(11), commentId(12)],
    });

    await connect();

    const attached = await attachedRow();
    expect(identityOf(attached)).toEqual(member);
    expect(attached?.stage).toBe("live");
    expect(attached?.lastMutationId).toBe(7);
    await expect(
      preferences.writeIdentity(bed.clock.now(), member.orgId),
    ).resolves.toEqual(member);
    expect(
      applied.flatMap(({ mutations }) =>
        mutations.map(({ id, name, args }) => [id, name, args.id]),
      ),
    ).toEqual([
      [1, "task.save", documentTaskId(1)],
      [2, "task.save", documentTaskId(2)],
      [3, "commentThread.save", commentId(10)],
      [4, "comment.save", commentId(11)],
      [5, "comment.save", commentId(12)],
      [6, "document.save", expect.any(String)],
      [7, "document.save", expect.any(String)],
    ]);
    await expect(shownState()).resolves.toBe("synced");
  });

  it("announces it attached once it restamped what was written solo, and answers that organisation from then on", async () => {
    const sync = bed.module.get(SyncService);
    const heard: boolean[] = [];
    const subscription = bed.module
      .get(EventBus)
      .pipe(ofType(SyncOrganisationAttachedEvent))
      .subscribe(() => {
        void sync.isAttached(member.orgId).then((is) => heard.push(is));
      });
    await expect(sync.isAttached(member.orgId)).resolves.toBe(false);

    await connect();
    subscription.unsubscribe();

    expect(heard).toEqual([true]);
    await expect(sync.isAttached(member.orgId)).resolves.toBe(true);
  });

  it("keeps what was written in Personal out of the organisation it attaches to (ADR-0183)", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    const personal = await preferences.writeIdentity(bed.clock.now(), null);

    await server.connect({
      server: "https://verdikt.northwind.dev",
      email: EMAIL,
      password: "pw",
    });
    await engine.wake(null);

    expect((await attachedRow())?.stage).toBe("live");
    expect(applied).toEqual([]);
    await expect(
      bed.module.get(TaskService).ownerOf(documentTaskId(1)),
    ).resolves.toEqual(personal);
  });

  it("sends each write once attached, and empties the outboxes on the server's answer", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await connect();
    applied = [];

    await bed.turnTask({ index: 1, state: "off" });
    await writeCommentThread(bed.commands, {
      threadId: commentId(20),
      taskId: documentTaskId(2),
      path: ".verdikt/tasks/ship-the-export/plan.md",
      commentIds: [commentId(21)],
    });
    await engine.wake(null);

    expect(rowsOf(applied, "task.save")).toContain(documentTaskId(1));
    expect(rowsOf(applied, "commentThread.save")).toEqual([commentId(20)]);
    expect(rowsOf(applied, "comment.save")).toEqual([commentId(21)]);
    await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(0);
    await expect(outboxes.of("threads").waiting(member)).resolves.toBe(0);
    await expect(outboxes.of("comments").waiting(member)).resolves.toBe(0);
  });

  it("sends only the writes of the member signed in, and leaves another member's in the outbox (#334)", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await connect();
    const theirs = { orgId: member.orgId, owner: OTHER_MEMBER_ID };
    await handTaskTo(bed.module, {
      id: documentTaskId(2),
      owner: theirs.owner,
    });
    applied = [];
    attempts = [];

    await bed.turnTask({ index: 1, state: "off" });
    await bed.turnTask({ index: 2, state: "off" });
    await engine.wake(null);

    expect(rowsOf(attempts, "task.save")).not.toContain(documentTaskId(2));
    expect(rowsOf(applied, "task.save")).toEqual([documentTaskId(1)]);
    await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(0);
    await expect(outboxes.of("tasks").waiting(theirs)).resolves.toBe(1);
  });

  it("uploads only the rows of the member signed in when it first attaches (#334)", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await server.connect({
      server: "https://verdikt.northwind.dev",
      email: EMAIL,
      password: "pw",
    });
    const membership = await server.membership(NORTHWIND_ID);
    member = {
      orgId: membership?.organisationId ?? "",
      owner: membership?.memberId ?? "",
    };
    await writtenIn(bed.module, member);
    await handTaskTo(bed.module, {
      id: documentTaskId(2),
      owner: OTHER_MEMBER_ID,
    });

    await engine.wake(null);

    expect((await attachedRow())?.stage).toBe("live");
    expect(rowsOf(attempts, "task.save")).toEqual([documentTaskId(1)]);
    await expect(
      bed.module.get(TaskService).ownerOf(documentTaskId(2)),
    ).resolves.toEqual({ orgId: member.orgId, owner: OTHER_MEMBER_ID });
  });

  it("closes the outboxes on Disconnect, and keeps what waits and the organisation's row", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await bed.createTask({ index: 2, title: "Ship the export" });
    await connect();
    pusher = () => Promise.reject(new ServerUnreachableException("down"));
    await bed.turnTask({ index: 1, state: "off" });
    await engine.wake(null);

    await disconnect();
    await bed.turnTask({ index: 2, state: "off" });

    await expect(attachedRow()).resolves.toBeNull();
    const kept = await organisations.find(member);
    expect(kept?.attached).toBe(false);
    expect(kept?.detachedAt).toEqual(bed.clock.now());
    await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(1);
    await expect(
      preferences.writeIdentity(bed.clock.now(), member.orgId),
    ).resolves.not.toEqual(member);
  });

  it("takes the same row back when it connects again to the same organisation", async () => {
    await connect();
    const first = await attachedRow();
    await disconnect();

    await connect();

    const again = await attachedRow();
    expect(again?.clientId).toBe(first?.clientId);
    expect(again?.attached).toBe(true);
    await expect(organisations.findAll()).resolves.toHaveLength(1);
  });

  it("makes a new row for another organisation", async () => {
    await connect();
    const first = await attachedRow();
    await disconnect();
    await writeFile(scriptFile, scriptOf(CONTOSO_ID));

    await connect();

    const other = await attachedRow();
    expect(identityOf(other)).toEqual({
      orgId: CONTOSO_ID,
      owner: member.owner,
    });
    expect(other?.clientId).not.toBe(first?.clientId);
    await expect(organisations.findAll()).resolves.toHaveLength(2);
  });

  it("detaches from an organisation whose server now answers for another one", async () => {
    await connect();
    const first = member;
    await writeFile(scriptFile, scriptOf(CONTOSO_ID));

    await server.check(CONNECTED_ORGANISATION_ID);
    await engine.wake(null);

    await expect(attachedRow()).resolves.toBeNull();
    const left = await organisations.find(first);
    expect(left?.attached).toBe(false);
  });

  it("says synced once it pulled an organisation whose server is behind the one it left, and pulls no more on the next wake", async () => {
    let reached = 96;
    const pulls = vi.spyOn(server, "pullChanges").mockImplementation(() =>
      Promise.resolve({
        changes: [],
        cursor: reached,
        reached,
        more: false,
        directory: null,
        storage: null,
        history: null,
      }),
    );
    await connect();
    await disconnect();
    await writeFile(scriptFile, scriptOf(CONTOSO_ID));
    reached = 33;

    await connect();

    const attached = await attachedRow();
    expect([attached?.orgId, attached?.cursor]).toEqual([CONTOSO_ID, 33]);
    await expect(shownState()).resolves.toBe("synced");
    const pulled = pulls.mock.calls.length;
    await engine.wake(null);
    expect(pulls).toHaveBeenCalledTimes(pulled);
  });

  it("logs a run that fails, and runs again at the next trigger", async () => {
    const failing = vi
      .spyOn(organisations, "findAttached")
      .mockRejectedValue(new Error("the disk is full"));

    await engine.wake(null);

    expect(bed.logger.messages("warn")).toContain(
      "the sync engine could not run",
    );
    failing.mockRestore();
    await connect();
    await expect(attachedRow()).resolves.not.toBeNull();
  });

  it("attaches nothing while the server names no organisation id", async () => {
    await writeFile(scriptFile, scriptOf(null));

    await expect(connect()).rejects.toThrow(
      "The server did not name its organisation",
    );

    await expect(attachedRow()).resolves.toBeNull();
  });

  it("keeps the organisation attached and shows offline while the keychain cannot read the session, tries again later, then syncs", async () => {
    await bed.createTask({ index: 1, title: "Fix the login" });
    await connect();
    const failed = vi.spyOn(BackoffRetry.prototype, "failed");
    const unreadable = [
      vi.spyOn(server, "sessionState").mockResolvedValue("unreadable"),
      vi.spyOn(server, "connections").mockResolvedValue([]),
      vi.spyOn(server, "connection").mockResolvedValue(null),
    ];
    await bed.turnTask({ index: 1, state: "off" });
    applied = [];

    await engine.wake(null);

    expect(identityOf(await attachedRow())).toEqual(member);
    await expect(
      preferences.writeIdentity(bed.clock.now(), member.orgId),
    ).resolves.toEqual(member);
    await expect(shownState()).resolves.toBe("offline");
    expect(failed).toHaveBeenCalled();
    expect(applied).toEqual([]);
    await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(1);

    for (const spy of unreadable) spy.mockRestore();
    failed.mockRestore();
    await engine.wake(null);

    expect(rowsOf(applied, "task.save")).toEqual([documentTaskId(1)]);
    await expect(shownState()).resolves.toBe("synced");
  });

  it("stays solo while no server is connected", async () => {
    await engine.wake(null);

    await expect(organisations.findAll()).resolves.toEqual([]);
  });

  describe("upload and drain", () => {
    it("uploads by pages of 100 mutations, and resumes after a stop at the page it reached", async () => {
      const seeded = await seedTasks(150);
      let restore: () => void = vi.fn();
      pusher = async (batch, toServer) => {
        const answer = await toServer(batch);
        restore = cutTheServer();
        return answer;
      };

      await connect();

      const stopped = await attachedRow();
      expect(stopped?.stage).toBe("uploading");
      expect(stopped?.upload).toMatchObject({
        phase: "tasks",
        after: { id: seeded[99] },
        tasks: { sent: 100, total: 150 },
      });
      bed.clock.advance(250);
      await statuses.refresh();
      await expect(statuses.current()).resolves.toMatchObject({
        status: { state: "uploading", percent: 66 },
      });

      restore();
      await engine.wake(null);

      expect(applied.map(({ mutations }) => mutations.length)).toEqual([
        100, 50,
      ]);
      expect(rowsOf(applied, "task.save")).toEqual(seeded);
      expect(idsOf(applied).flat()).toEqual(
        Array.from({ length: 150 }, (_id, index) => index + 1),
      );
      await expect(attachedRow()).resolves.toMatchObject({
        stage: "live",
        upload: null,
        lastSyncedAt: bed.clock.now(),
      });
      await expect(shownState()).resolves.toBe("synced");
    });

    it("takes a page the server had already applied as sent once its answer was lost, a row written since waiting in the outbox", async () => {
      const seeded = await seedTasks(2);
      pusher = async (batch, toServer) => {
        const answer = await toServer(batch);
        if (attempts.length === 1) {
          throw new ServerUnreachableException("the answer was lost");
        }
        return answer;
      };

      await connect();

      expect(idsOf(attempts)).toEqual([
        [1, 2],
        [1, 2],
      ]);
      expect(rowsOf(attempts.slice(1), "task.save")).toEqual(seeded);
      await expect(attachedRow()).resolves.toMatchObject({
        stage: "live",
        lastMutationId: 2,
      });
    });

    it("keeps a push under 4 MiB, and sends a row larger than that alone", async () => {
      const titles = ["x".repeat(1.5 * MIB), "y".repeat(1.5 * MIB)];
      await seedTasks(4, (index) => titles[index] ?? "z".repeat(index * MIB));

      await connect();

      expect(applied.map(({ mutations }) => mutations.length)).toEqual([
        2, 1, 1,
      ]);
    });

    it("sends nothing while solo", async () => {
      await seedTasks(2);

      await engine.wake(null);

      expect(attempts).toEqual([]);
    });

    it("sends only what changed since it left when it comes back to the same organisation", async () => {
      await seedTasks(3);
      await connect();
      await disconnect();
      bed.clock.advance(1_000);
      await bed.createTask({ index: 1, title: "Fix the login" });
      applied = [];

      await connect();

      expect(rowsOf(applied, "task.save")).toEqual([documentTaskId(1)]);
    });

    it("sends what changed in solo when it comes back to the same organisation before its first upload was finished", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await writeCommentThread(bed.commands, {
        threadId: commentId(10),
        taskId: documentTaskId(1),
        path: ".verdikt/tasks/fix-the-login/plan.md",
        commentIds: [commentId(11)],
      });
      let restore: () => void = vi.fn();
      pusher = (batch, toServer) => {
        if (batch.mutations.some(({ name }) => name === "comment.save")) {
          restore = cutTheServer();
          return Promise.reject(new ServerUnreachableException("down"));
        }
        return toServer(batch);
      };
      await connect();
      const stopped = await attachedRow();
      expect(stopped?.upload?.phase).toBe("comments");
      await disconnect();
      bed.clock.advance(1_000);
      await bed.createTask({ index: 2, title: "Ship the export" });
      restore();
      applied = [];

      await connect();

      expect(rowsOf(applied, "task.save")).toContain(documentTaskId(2));
      expect(rowsOf(applied, "comment.save")).toEqual([commentId(11)]);
    });

    it("sends everything again to another organisation", async () => {
      const seeded = await seedTasks(3);
      await connect();
      await disconnect();
      await writeFile(scriptFile, scriptOf(CONTOSO_ID));
      applied = [];

      await connect();

      expect(rowsOf(applied, "task.save")).toEqual(seeded);
    });

    it.each([
      ["unreachable", new ServerUnreachableException("down")],
      ["busy", new ServerTooManyAttemptsException("slow down")],
      ["unauthorized", new ServerSessionEndedException("ended")],
    ])(
      "keeps every write in the outbox and stops when the server is %s, until the next trigger",
      async (_failure, error) => {
        await bed.createTask({ index: 1, title: "Fix the login" });
        await connect();
        pusher = () => Promise.reject(error);
        attempts = [];

        await bed.turnTask({ index: 1, state: "off" });
        await engine.wake(null);

        expect(attempts).not.toEqual([]);
        await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(1);

        pusher = null;
        await engine.wake(null);

        await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(0);
      },
    );

    it("holds the sends for the wait a busy server gave", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      const retries = bed.module.get(SyncRetryService);
      pusher = () =>
        Promise.reject(new ServerTooManyAttemptsException("slow", 60_000));

      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);
      const held = [retries.sendsHeld(member.orgId)];
      bed.clock.advance(59_000);
      held.push(retries.sendsHeld(member.orgId));
      bed.clock.advance(1_000);
      held.push(retries.sendsHeld(member.orgId));

      expect(held).toEqual([true, true, false]);
    });

    it("keeps a write the server refuses with its reason, says why in the log, and goes on", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      pusher = ({ mutations }) =>
        Promise.resolve({
          kind: "pushed",
          lastMutationId: mutations.at(-1)?.id ?? 0,
          reached: 0,
          results: mutations.map(({ id }, index) => ({
            id,
            outcome: index === 0 ? "refused" : "applied",
            code: index === 0 ? "SYNC.INVALID_ARGUMENTS" : null,
          })),
        });

      await bed.turnTask({ index: 1, state: "off" });
      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);

      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(1);
      await expect(reasonsKept()).resolves.toEqual(["task.save invalid"]);
      expect(bed.logger.messages("warn")).toContain(
        "the server refused a change",
      );
    });

    it("keeps a write the server refuses as not its owner's, logs an error with its task and the code, and tells it once", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      const notices = watchRefusalNotices();
      pusher = refusedAsNotOwner(({ args }) => args.id === documentTaskId(1));

      await bed.turnTask({ index: 1, state: "off" });
      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);

      await vi.waitFor(() => {
        expect(notices).toEqual([
          { orgId: member.orgId, title: "Fix the login", refusals: 1 },
        ]);
      });
      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(1);
      await expect(reasonsKept()).resolves.toEqual(["task.save not-owner"]);
      expect(
        bed.logger.entries.filter(({ level }) => level === "error"),
      ).toContainEqual(
        expect.objectContaining({
          message: "the server refused a mutation as not this member's",
          fields: expect.objectContaining({
            taskId: documentTaskId(1),
            code: "SYNC.NOT_OWNER",
          }),
        }),
      );
      expect(bed.logger.messages("warn")).not.toContain(
        "the server refused a change",
      );
    });

    it("groups what the server refuses as not its owner's in one run, named by its task, a comment's through its thread", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await writeCommentThread(bed.commands, {
        threadId: commentId(10),
        taskId: documentTaskId(1),
        path: ".verdikt/tasks/fix-the-login/plan.md",
        commentIds: [commentId(11)],
      });
      const notices = watchRefusalNotices();
      pusher = refusedAsNotOwner(
        ({ name, args }) =>
          (name === "task.save" && args.id === documentTaskId(1)) ||
          name === "commentThread.save" ||
          name === "comment.save",
      );

      await connect();

      await vi.waitFor(() => {
        expect(notices).toEqual([
          { orgId: member.orgId, title: "Fix the login", refusals: 3 },
        ]);
      });
      expect(
        bed.logger.entries
          .filter(({ level }) => level === "error")
          .map(({ fields }) => fields.taskId),
      ).toEqual([documentTaskId(1), documentTaskId(1), documentTaskId(1)]);
    });

    it("counts the changes refused as not their owner's when they belong to several tasks", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      const notices = watchRefusalNotices();
      pusher = refusedAsNotOwner(() => true);

      await bed.turnTask({ index: 1, state: "off" });
      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);

      await vi.waitFor(() => {
        expect(notices).toEqual([
          { orgId: member.orgId, title: null, refusals: 2 },
        ]);
      });
    });

    it("joins the refusals of several runs in the notice a page has not read yet", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      pusher = refusedAsNotOwner(() => true);

      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);
      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);
      const notices = watchRefusalNotices();

      await vi.waitFor(() => {
        expect(notices).toEqual([
          { orgId: member.orgId, title: null, refusals: 2 },
        ]);
      });
    });

    it("keeps the title in the notice a page has not read yet when the runs refused the same task", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      pusher = refusedAsNotOwner(() => true);

      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);
      await bed.turnTask({ index: 1, state: "on" });
      await engine.wake(null);
      const notices = watchRefusalNotices();

      await vi.waitFor(() => {
        expect(notices).toEqual([
          { orgId: member.orgId, title: "Fix the login", refusals: 2 },
        ]);
      });
    });

    it("tells nothing of a write refused with another code", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      const notices = watchRefusalNotices();
      pusher = answeredEach(() => "refused");

      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);
      expect(bed.logger.messages("error")).toEqual([]);
      pusher = refusedAsNotOwner(() => true);
      await bed.turnTask({ index: 1, state: "on" });
      await engine.wake(null);

      await vi.waitFor(() => {
        expect(notices).toEqual([
          { orgId: member.orgId, title: "Fix the login", refusals: 1 },
        ]);
      });
    });

    it.each([
      ["applied", []],
      ["refused", ["commentThread.resolve invalid"]],
    ] as const)(
      "sends the resolution of another member's thread apart, and keeps it only once the server answers refused: %s",
      async (outcome, kept) => {
        await bed.createTask({ index: 1, title: "Fix the login" });
        await connect();
        const threadId = commentId(90);
        await resolveTheirThread(bed.module, {
          ...member,
          threadId,
          taskId: documentTaskId(1),
        });
        pusher = answeredEach(() => outcome);
        attempts = [];

        await engine.wake(null);

        expect(rowsOf(attempts, "commentThread.resolve")).toEqual([threadId]);
        await expect(reasonsKept()).resolves.toEqual(kept);
        await expect(
          outboxes.of("resolutions").outboxPage(member, 9),
        ).resolves.toHaveLength(kept.length);
      },
    );

    it("keeps the rule of the resolutions for one refused as not this member's: a warning, and nothing told", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      await resolveTheirThread(bed.module, {
        ...member,
        threadId: commentId(90),
        taskId: documentTaskId(1),
      });
      const notices = watchRefusalNotices();
      pusher = refusedAsNotOwner(() => true);

      await engine.wake(null);
      expect(bed.logger.messages("warn")).toContain(
        "the server refused a change",
      );
      expect(bed.logger.messages("error")).toEqual([]);
      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);

      await vi.waitFor(() => {
        expect(notices).toEqual([
          { orgId: member.orgId, title: "Fix the login", refusals: 1 },
        ]);
      });
    });

    it("realigns on the number the server gives back after a gap, and tries once more", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      const ahead = await attachedRow();
      ahead?.realign(10);
      if (ahead !== null) {
        await organisations.save(ahead);
      }
      attempts = [];

      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);

      expect(idsOf(attempts)).toEqual([[11], [3]]);
      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(0);
    });

    it("stops after one realignment when the server still finds a gap", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      const known = (await attachedRow())?.lastMutationId ?? 0;
      pusher = () =>
        Promise.resolve({ kind: "out-of-order", lastMutationId: known });
      attempts = [];

      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);

      expect(attempts.length % 2).toBe(0);
      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(1);
    });

    it("sends again with the same numbers after a lost answer, and acknowledges what the server had already applied", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      pusher = async (batch, toServer) => {
        await toServer(batch);
        throw new ServerUnreachableException("the answer was lost");
      };
      attempts = [];
      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);
      pusher = null;

      await engine.wake(null);

      expect(idsOf(attempts)).toEqual([[3], [3], [3]]);
      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(0);
    });

    it("sends again a write made while its push was in flight, with one push in flight at a time", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      let inFlight = 0;
      let most = 0;
      pusher = async (batch, toServer) => {
        inFlight += 1;
        most = Math.max(most, inFlight);
        if (attempts.length === 1) {
          await bed.turnTask({ index: 1, state: "on" });
          void engine.wake(null);
        }
        const answer = await toServer(batch);
        inFlight -= 1;
        return answer;
      };
      attempts = [];
      applied = [];

      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);

      expect(most).toBe(1);
      expect(
        applied.flatMap(({ mutations }) =>
          mutations.map(({ args }) => args.state),
        ),
      ).toEqual(["off", "on"]);
      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(0);
    });

    it("acknowledges each write on its own answer in a batch where some were already applied", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      pusher = async (batch, toServer) => {
        await toServer(batch);
        throw new ServerUnreachableException("the answer was lost");
      };
      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);
      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);
      pusher = null;
      attempts = [];

      await engine.wake(null);

      expect(new Set(rowsOf(attempts, "task.save"))).toEqual(
        new Set([documentTaskId(1), documentTaskId(2)]),
      );
      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(0);
    });

    it("acknowledges nothing when the server leaves a write unanswered", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      pusher = ({ mutations }) =>
        Promise.resolve({
          kind: "pushed",
          lastMutationId: mutations.at(-1)?.id ?? 0,
          reached: 0,
          results: [],
        });
      attempts = [];

      await bed.turnTask({ index: 1, state: "off" });
      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);

      await expect(outboxes.of("tasks").waiting(member)).resolves.toBe(2);
      await expect(attachedRow()).resolves.toMatchObject({
        lastMutationId: 4,
      });
      expect(bed.logger.messages("warn")).toContain(
        "the server did not answer every change it was sent",
      );
    });

    it("puts the content of a document on the server before its row", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      const steps: string[] = [];
      const put = server.putDocument.bind(server);
      vi.spyOn(server, "putDocument").mockImplementation((upload) => {
        steps.push("content");
        return put(upload);
      });
      pusher = (batch, toServer) => {
        steps.push(...batch.mutations.map(({ name }) => name));
        return toServer(batch);
      };

      await connect();

      expect(steps).toEqual(["task.save", "content", "document.save"]);
    });

    it("ends the first upload without the documents turned off, and sends them once they are required", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      for (let index = 1; index <= 45; index += 1) {
        bed.disk.writeFile({
          path: `${bed.taskFolderOf("fix-the-login")}/plan-${String(index)}.md`,
          content: `# Plan ${String(index)}`,
        });
      }

      await connect(() =>
        ruleSending(bed.module, {
          orgId: member.orgId,
          rules: { documents: "never" },
        }),
      );

      expect(rowsOf(attempts, "document.save")).toEqual([]);
      await expect(attachedRow()).resolves.toMatchObject({ stage: "live" });
      await expect(shownState()).resolves.toBe("synced");

      await ruleSending(bed.module, {
        orgId: member.orgId,
        rules: { documents: "required" },
      });
      await engine.wake(null);

      const sent = rowsOf(attempts, "document.save");
      expect(new Set(sent).size).toBe(46);
      expect(sent).toHaveLength(46);
    });

    it("counts the documents of the first upload, and waits for the next trigger while their content cannot reach the server", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      bed.disk.writeFile({
        path: `${bed.taskFolderOf("fix-the-login")}/plan.md`,
        content: "# Plan",
      });
      let restore: () => void = vi.fn();
      const putDocument = vi
        .spyOn(server, "putDocument")
        .mockImplementation(() => {
          restore();
          restore = cutTheServer();
          return Promise.reject(new ServerUnreachableException("no answer"));
        });

      await connect();

      expect(rowsOf(attempts, "document.save")).toEqual([]);
      const waiting = await attachedRow();
      expect(waiting?.stage).toBe("uploading");
      expect(waiting?.upload).toMatchObject({
        tasks: { sent: 1, total: 1 },
        documents: { sent: 0, total: 2 },
      });
      putDocument.mockRestore();
      restore();
      await engine.wake(null);
      expect(rowsOf(attempts, "document.save")).toHaveLength(2);
      await expect(attachedRow()).resolves.toMatchObject({
        stage: "live",
      });
    });

    it("leaves out a document rewritten since its scan, and sends its new content", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await connect();
      const plan = `${bed.taskFolderOf("fix-the-login")}/plan.md`;
      bed.disk.writeFile({ path: plan, content: "# Plan" });
      await bed.shareable.scan(documentTaskId(1));
      bed.disk.writeFile({
        path: plan,
        content: "# Plan, rewritten",
        at: new Date(bed.clock.now().getTime() + 1000),
      });
      attempts = [];

      await engine.wake(null);

      const sent = attempts.flatMap(({ mutations }) =>
        mutations.map(({ args }) => args.contentHash),
      );
      expect(sent).toEqual([
        createHash("sha256").update("# Plan, rewritten").digest("hex"),
      ]);
      await expect(
        outboxes.of("displayed").outboxPage(member, 10),
      ).resolves.toEqual([]);
    });

    it("leaves out a document whose content the server refuses, counts it as sent, and tries it again once its file changes", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      const plan = `${bed.taskFolderOf("fix-the-login")}/plan.md`;
      bed.disk.writeFile({ path: plan, content: "# Plan" });
      const put = server.putDocument.bind(server);
      const putDocument = vi
        .spyOn(server, "putDocument")
        .mockResolvedValue("kind-not-kept");
      const progress: unknown[] = [];
      const save = organisations.save.bind(organisations);
      vi.spyOn(organisations, "save").mockImplementation((saved) => {
        for (const organisation of [saved].flat()) {
          progress.push(organisation.upload?.documents ?? null);
        }
        return save(saved);
      });

      await connect();
      putDocument.mockImplementation(put);
      await bed.shareable.scan(documentTaskId(1));
      await engine.wake(null);
      const unchanged = rowsOf(attempts, "document.save");
      bed.disk.writeFile({
        path: plan,
        content: "# Plan, again",
        at: new Date(bed.clock.now().getTime() + 1000),
      });
      await bed.shareable.scan(documentTaskId(1));
      await engine.wake(null);

      expect(progress).toContainEqual({ sent: 2, total: 2 });
      expect(unchanged).toEqual([]);
      expect(rowsOf(attempts, "document.save")).toHaveLength(1);
    });

    it("keeps a document row the server refuses, and sends it again once asked", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      pusher = (batch, toServer) =>
        batch.mutations[0]?.name === "document.save"
          ? answeredEach(() => "refused")(batch, toServer)
          : toServer(batch);
      await connect();
      const refused = new Set(rowsOf(attempts, "document.save"));
      attempts = [];
      await engine.wake(null);
      const unasked = rowsOf(attempts, "document.save");
      pusher = null;
      applied = [];

      await bed.module.get(SyncUnsentService).retry(member, null);
      await engine.wake(null);

      expect(refused.size).toBe(1);
      expect(unasked).toEqual([]);
      expect(new Set(rowsOf(applied, "document.save"))).toEqual(refused);
      await expect(reasonsKept()).resolves.toEqual([]);
    });

    it("keeps on the device a task too large for any push from the first upload, says so in the log, and goes on", async () => {
      const seeded = await seedTasks(2, (index) =>
        index === 0 ? "x".repeat(4 * MIB) : "Ship the export",
      );

      await connect();

      expect(rowsOf(applied, "task.save")).toEqual([seeded[1]]);
      await expect(attachedRow()).resolves.toMatchObject({
        stage: "live",
        upload: null,
      });
      expect(bed.logger.messages("warn")).toContain(
        "a change is too large for the server and stays on this device",
      );
    });

    it("keeps in the outbox a write too large for any push, and sends the rest", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      const restore = cutTheServer();
      await bed.turnTask({ index: 1, state: "off" });
      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);
      await retitleTask(bed.module, {
        id: documentTaskId(1),
        title: "x".repeat(4 * MIB),
      });
      restore();
      applied = [];

      await engine.wake(null);

      expect(rowsOf(applied, "task.save")).toEqual([documentTaskId(2)]);
      await expect(reasonsKept()).resolves.toEqual(["task.save too-large"]);
      expect(bed.logger.messages("warn")).toContain(
        "a change is too large for the server and stays on this device",
      );
    });

    it("says how many writes wait after each run, even one that could not reach the server", async () => {
      await bed.createTask({ index: 1, title: "Fix the login" });
      await bed.createTask({ index: 2, title: "Ship the export" });
      await connect();
      await writeFile(
        scriptFile,
        JSON.stringify({
          ...JSON.parse(scriptOf(NORTHWIND_ID)),
          answers: "unreachable",
        }),
      );
      await bed.turnTask({ index: 1, state: "off" });
      await engine.wake(null);

      await bed.turnTask({ index: 2, state: "off" });
      await engine.wake(null);

      await expect(statuses.current()).resolves.toMatchObject({
        status: { state: "offline", waiting: 2 },
      });
    });

    it("sends nothing more under an organisation the session left during a run, and leaves its row as it was", async () => {
      await seedTasks(150);
      pusher = async (batch, toServer) => {
        const answer = await toServer(batch);
        await writeFile(scriptFile, scriptOf(CONTOSO_ID));
        await server.check(CONNECTED_ORGANISATION_ID);
        return answer;
      };
      const northwind = { orgId: NORTHWIND_ID, owner: "" };

      await connect();

      const left = (await organisations.findAll()).find(
        ({ orgId }) => orgId === northwind.orgId,
      );
      expect(left?.lastMutationId).toBe(100);
      expect(
        attempts.filter(({ clientId }) => clientId === left?.clientId),
      ).toHaveLength(1);
    });

    it("finishes the push in flight when the host shuts down, then runs no more", async () => {
      const seeded = await seedTasks(150);
      const { promise: held, resolve: release } = Promise.withResolvers<void>();
      pusher = async (batch, toServer) => {
        await held;
        return toServer(batch);
      };
      const connecting = connect();
      await vi.waitFor(() => {
        expect(attempts).toHaveLength(1);
      });

      const closing = engine.beforeApplicationShutdown();
      release();
      await Promise.all([connecting, closing]);
      await engine.wake(null);

      expect(attempts).toHaveLength(1);
      await expect(attachedRow()).resolves.toMatchObject({
        stage: "uploading",
        upload: { after: { id: seeded[99] } },
      });
    });
  });
});
