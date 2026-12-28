import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { WriteIdentity } from "@repo/core/modules/preference/preference.service";
import type {
  DocumentContent,
  PokeClosure,
  PokeListener,
  PokeWatch,
  PullResult,
  PullWindowInput,
  PushAnswer,
  PushBatch,
  SentDocument,
  ServerDocument,
  DocumentUpload,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import {
  ServerAppTooOldException,
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import type {
  ServerConnection,
  ServerIncompatibility,
  ServerLink,
  ServerService,
} from "@repo/core/modules/server/server.service";
import {
  type FakeSyncScriptInput,
  FakeSyncSessionService,
} from "@repo/core/modules/sync/services/sync-session/fake-sync-session.service";
import {
  type SyncLogging,
  type SyncPreferences,
  type SyncServer,
  SyncSessionService,
  UNREADABLE_SESSION_RETRY,
} from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import type { SyncPushInput } from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import { FakeClockAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ServerMembership = Awaited<ReturnType<ServerService["membership"]>>;

interface ServerState {
  session: boolean | "unreadable";
  link: ServerLink;
  incompatibility: ServerIncompatibility | null;
  membership: ServerMembership | null;
  disconnectsOnRead?: boolean;
  sessionReads?: number;
  push?: (batch: PushBatch) => Promise<PushAnswer>;
  pull?: (window: PullWindowInput) => Promise<PullResult>;
  watch?: (listener: PokeListener) => Promise<PokeWatch | null>;
  put?: (upload: DocumentUpload) => Promise<SentDocument>;
  read?: (id: string) => Promise<DocumentContent | null>;
}

const warnings: { message: string; fields: unknown }[] = [];

function nothingAfter(window: PullWindowInput): Promise<PullResult> {
  return Promise.resolve({
    changes: [],
    cursor: window.after,
    reached: window.after,
    more: false,
    directory: null,
    storage: null,
    history: null,
  });
}

const CHANGED: PullResult = {
  changes: [
    { seq: 6, table: "task", row: { id: "task-1", owner: "someone-else" } },
  ],
  cursor: 6,
  reached: 6,
  more: false,
  directory: null,
  storage: null,
  history: null,
};

const MEMBERSHIP = {
  organisationId: "0193f5a0-7c1e-7a00-8000-000000000001",
  memberId: "0193f5a0-7c1e-7a00-8000-0000000000a1",
};

const LOCAL: WriteIdentity = {
  orgId: "0193f5a0-7c1e-7a00-8000-0000000000b1",
  owner: "0193f5a0-7c1e-7a00-8000-0000000000b2",
};

const MEMBER: WriteIdentity = {
  orgId: MEMBERSHIP.organisationId,
  owner: MEMBERSHIP.memberId,
};

const CONNECTED: ServerState = {
  session: true,
  link: "reachable",
  incompatibility: null,
  membership: MEMBERSHIP,
};

interface SessionParts {
  server: SyncServer;
  preferences: SyncPreferences;
  clock: ClockService;
  logging: SyncLogging;
}

function connectionOf(state: ServerState): ServerConnection | null {
  const session = state.session;
  if (session === "unreadable") {
    return null;
  }
  state.session = session && state.disconnectsOnRead !== true;
  return session
    ? {
        orgId: MEMBER.orgId,
        session: {
          origin: "https://verdikt.northwind.dev",
          host: "verdikt.northwind.dev",
          token: "token",
          organisation: "Northwind",
          organisationId: MEMBER.orgId,
          documents: null,
          memberId: MEMBER.owner,
          email: "alex@northwind.dev",
          role: "member",
        },
        link: state.link,
        incompatibility: state.incompatibility,
      }
    : null;
}

function partsOf(state: ServerState): SessionParts {
  return {
    server: {
      connections: async () => {
        const connection = connectionOf(state);
        return connection === null ? [] : [connection];
      },
      connection: (orgId) =>
        Promise.resolve(orgId === MEMBER.orgId ? connectionOf(state) : null),
      sessionState: () => {
        state.sessionReads = (state.sessionReads ?? 0) + 1;
        const session = state.session;
        if (session === "unreadable") {
          return Promise.resolve("unreadable");
        }
        state.session = session && state.disconnectsOnRead !== true;
        return Promise.resolve(session ? "signed-in" : "signed-out");
      },
      shownOrganisation: () =>
        Promise.resolve(state.session === true ? MEMBER.orgId : null),
      membership: () =>
        Promise.resolve(state.session === true ? state.membership : null),
      pushMutations: ({ batch }) => (state.push ?? appliedByServer)(batch),
      pullChanges: ({ window }) => (state.pull ?? nothingAfter)(window),
      watchPokes: ({ listener }) =>
        state.watch === undefined
          ? Promise.resolve(null)
          : state.watch(listener),
      putDocument: ({ upload }) => (state.put ?? storedByServer)(upload),
      listDocuments: ({ taskId }) =>
        Promise.resolve(taskId === TASK_ID ? [SERVER_DOCUMENT] : []),
      readDocument: ({ id }) =>
        (state.read ?? (() => Promise.resolve(PLAN)))(id),
    },
    preferences: {
      localIdentity: () => Promise.resolve(LOCAL),
    },
    clock: new ClockService(new FakeClockAdapter()),
    logging: {
      child: () => ({
        warn: (message, fields) => warnings.push({ message, fields }),
      }),
    },
  };
}

function sessionOf(state: ServerState): SyncSessionService {
  const { server, preferences, clock, logging } = partsOf(state);
  return new SyncSessionService(server, preferences, clock, logging);
}

function fakeOf(state: ServerState): FakeSyncSessionService {
  return new FakeSyncSessionService({ ...partsOf(state), scriptFile });
}

function storedByServer(_upload: DocumentUpload): Promise<SentDocument> {
  return Promise.resolve("stored");
}

const TASK_ID = "0193f5a0-7c1e-7a00-8000-0000000000d1";

const SERVER_DOCUMENT: ServerDocument = {
  id: "0193f5a0-7c1e-7a00-8000-0000000000e1",
  path: ".verdikt/tasks/fix-login/plan.md",
  contentHash: "a".repeat(64),
  size: 7,
  updatedAt: "2026-11-20T09:00:00.000Z",
};

const PLAN: DocumentContent = {
  kind: "markdown",
  bytes: new TextEncoder().encode("# Plan\n"),
};

const UPLOADED = {
  hash: "a".repeat(64),
  kind: "markdown" as const,
  bytes: PLAN.bytes,
};

function appliedByServer(batch: PushBatch): Promise<PushAnswer> {
  return Promise.resolve({
    kind: "pushed",
    lastMutationId: batch.mutations.at(-1)?.id ?? 0,
    reached: 0,
    results: batch.mutations.map(({ id }) => ({
      id,
      outcome: "applied",
      code: null,
    })),
  });
}

const BATCH: PushBatch = {
  clientId: "0193f5a0-7c1e-7a00-8000-0000000000c1",
  mutations: [
    { id: 7, name: "task.save", args: { id: "task-1" } },
    { id: 8, name: "comment.save", args: { id: "comment-1" } },
  ],
};

const PUSH: SyncPushInput = { identity: MEMBER, batch: BATCH };

const UPLOAD: FakeSyncScriptInput = {
  upload: {
    tasks: { sent: 18, total: 42 },
    documents: { sent: 12, total: 37 },
  },
};

let directory: string;
let scriptFile: string;

beforeEach(async () => {
  warnings.length = 0;
  directory = await mkdtemp(join(tmpdir(), "verdikt-sync-"));
  scriptFile = join(directory, "test-sync.json");
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

describe.each([
  { name: "SyncSessionService", create: sessionOf },
  {
    name: "FakeSyncSessionService with a script that plays nothing",
    create: fakeOf,
  },
])("$name keeps the sync session's contract", ({ create }) => {
  it("runs solo when no server is connected", async () => {
    const sync = create({ ...CONNECTED, session: false });

    await expect(sync.organisations()).resolves.toEqual([]);
    await expect(sync.status(MEMBER.orgId)).resolves.toMatchObject({
      connected: false,
    });
  });

  it("shares with the organisation once a server is connected", async () => {
    const sync = create(CONNECTED);

    await expect(sync.organisations()).resolves.toEqual([MEMBER.orgId]);
    await expect(sync.status(MEMBER.orgId)).resolves.toEqual({
      connected: true,
      link: "reachable",
      compatible: true,
      played: null,
    });
  });

  it("pauses sharing while the server names no organisation or member id", async () => {
    await expect(
      create({ ...CONNECTED, membership: null }).status(MEMBER.orgId),
    ).resolves.toMatchObject({ connected: true, compatible: false });
  });

  it.each([
    ["no server is connected", { ...CONNECTED, session: false }],
    ["the server names no ids", { ...CONNECTED, membership: null }],
    [
      "the session is another organisation's",
      {
        ...CONNECTED,
        membership: { ...MEMBERSHIP, organisationId: LOCAL.orgId },
      },
    ],
    [
      "the session is another member's",
      { ...CONNECTED, membership: { ...MEMBERSHIP, memberId: LOCAL.owner } },
    ],
  ])(
    "says detached and sends nothing when %s",
    async (_name, state: ServerState) => {
      const pushed: PushBatch[] = [];
      const sync = create({
        ...state,
        push: (batch) => {
          pushed.push(batch);
          return appliedByServer(batch);
        },
      });

      await expect(sync.push(PUSH)).resolves.toEqual({
        ok: false,
        failure: "detached",
      });
      expect(pushed).toEqual([]);
    },
  );

  it("hands the server's answer back once connected", async () => {
    const refused: PushAnswer = {
      kind: "pushed",
      lastMutationId: 8,
      reached: 12,
      results: [
        { id: 7, outcome: "already-applied", code: null },
        { id: 8, outcome: "refused", code: "SYNC.PARENT_NOT_FOUND" },
      ],
    };

    await expect(
      create({ ...CONNECTED, push: () => Promise.resolve(refused) }).push(PUSH),
    ).resolves.toEqual({
      ok: true,
      value: { lastMutationId: 8, reached: 12, results: refused.results },
    });
  });

  it("says out of order with the last mutation the server applied", async () => {
    await expect(
      create({
        ...CONNECTED,
        push: () =>
          Promise.resolve({ kind: "out-of-order", lastMutationId: 3 }),
      }).push(PUSH),
    ).resolves.toEqual({
      ok: false,
      failure: "out-of-order",
      lastMutationId: 3,
    });
  });

  it.each([
    ["unreachable", new ServerUnreachableException("down")],
    ["unauthorized", new ServerSessionEndedException("ended")],
    ["unreachable", new ServerAppTooOldException("too old")],
  ])("says %s when the server call fails so", async (failure, error) => {
    await expect(
      create({ ...CONNECTED, push: () => Promise.reject(error) }).push(PUSH),
    ).resolves.toEqual({ ok: false, failure });
  });

  it.each([
    { said: 3_000, retryAfterMs: 3_000 },
    { said: null, retryAfterMs: null },
  ])(
    "says busy, with the wait the server asked for ($said), when it refuses too many attempts",
    async ({ said, retryAfterMs }) => {
      const error = new ServerTooManyAttemptsException("slow down", said);

      await expect(
        create({ ...CONNECTED, push: () => Promise.reject(error) }).push(PUSH),
      ).resolves.toEqual({ ok: false, failure: "busy", retryAfterMs });
    },
  );

  it.each([
    {
      mode: "solo",
      state: { ...CONNECTED, session: false },
      identity: LOCAL,
      reached: 0,
    },
    {
      mode: "sharing with the organisation",
      state: CONNECTED,
      identity: MEMBER,
      reached: 5,
    },
  ] as const)(
    "pulls nothing past what the server reached while $mode",
    async ({ state, identity, reached }) => {
      await expect(
        create(state).pull({ identity, window: { after: reached, limit: 10 } }),
      ).resolves.toEqual({
        ok: true,
        value: {
          changes: [],
          cursor: reached,
          reached,
          more: false,
          directory: null,
          storage: null,
          history: null,
        },
      });
    },
  );

  it("hands the others' changes back only while sharing with the organisation", async () => {
    const sync = create({ ...CONNECTED, pull: () => Promise.resolve(CHANGED) });

    await expect(sync.organisations()).resolves.toEqual([MEMBER.orgId]);
    await expect(
      sync.pull({ identity: MEMBER, window: { after: 5, limit: 10 } }),
    ).resolves.toEqual({ ok: true, value: CHANGED });
  });

  it("says detached and pulls nothing when the session is another member's", async () => {
    const pulled: PullWindowInput[] = [];
    const sync = create({
      ...CONNECTED,
      membership: { ...MEMBERSHIP, memberId: LOCAL.owner },
      pull: (window) => {
        pulled.push(window);
        return nothingAfter(window);
      },
    });

    await expect(
      sync.pull({ identity: MEMBER, window: { after: 0, limit: 10 } }),
    ).resolves.toEqual({ ok: false, failure: "detached" });
    expect(pulled).toEqual([]);
  });

  it("hands the server's documents back once connected", async () => {
    const uploads: DocumentUpload[] = [];
    const sync = create({
      ...CONNECTED,
      put: (upload) => {
        uploads.push(upload);
        return Promise.resolve("stored");
      },
    });

    await expect(
      sync.putDocument({ identity: MEMBER, upload: UPLOADED }),
    ).resolves.toEqual({ ok: true, value: "stored" });
    await expect(
      sync.documents({ identity: MEMBER, taskId: TASK_ID }),
    ).resolves.toEqual({ ok: true, value: [SERVER_DOCUMENT] });
    await expect(
      sync.readDocument({ identity: MEMBER, id: SERVER_DOCUMENT.id }),
    ).resolves.toEqual({ ok: true, value: PLAN });
    expect(uploads).toEqual([UPLOADED]);
  });

  it("says when the server refused a content or lost a document", async () => {
    const sync = create({
      ...CONNECTED,
      put: () => Promise.resolve("not-text"),
      read: () => Promise.resolve(null),
    });

    await expect(
      sync.putDocument({ identity: MEMBER, upload: UPLOADED }),
    ).resolves.toEqual({
      ok: true,
      value: "not-text",
    });
    await expect(
      sync.readDocument({ identity: MEMBER, id: SERVER_DOCUMENT.id }),
    ).resolves.toEqual({ ok: true, value: null });
  });

  it("says detached and sends no content when the session is another member's", async () => {
    const uploads: DocumentUpload[] = [];
    const sync = create({
      ...CONNECTED,
      membership: { ...MEMBERSHIP, memberId: LOCAL.owner },
      put: (upload) => {
        uploads.push(upload);
        return Promise.resolve("stored");
      },
    });

    await expect(
      sync.putDocument({ identity: MEMBER, upload: UPLOADED }),
    ).resolves.toEqual({ ok: false, failure: "detached" });
    await expect(
      sync.documents({ identity: MEMBER, taskId: TASK_ID }),
    ).resolves.toEqual({ ok: false, failure: "detached" });
    await expect(
      sync.readDocument({ identity: MEMBER, id: SERVER_DOCUMENT.id }),
    ).resolves.toEqual({ ok: false, failure: "detached" });
    expect(uploads).toEqual([]);
  });

  it("reads no document from a server while solo", async () => {
    const sync = create({ ...CONNECTED, session: false });

    await expect(
      sync.documents({ identity: LOCAL, taskId: TASK_ID }),
    ).resolves.toEqual({ ok: true, value: [] });
    await expect(
      sync.readDocument({ identity: LOCAL, id: SERVER_DOCUMENT.id }),
    ).resolves.toEqual({ ok: true, value: null });
  });

  it("says busy or unreachable when the server call for a document fails so", async () => {
    const sync = create({
      ...CONNECTED,
      put: () => Promise.reject(new ServerTooManyAttemptsException("busy")),
      read: () => Promise.reject(new ServerUnreachableException("down")),
    });

    await expect(
      sync.putDocument({ identity: MEMBER, upload: UPLOADED }),
    ).resolves.toEqual({ ok: false, failure: "busy", retryAfterMs: null });
    await expect(
      sync.readDocument({ identity: MEMBER, id: SERVER_DOCUMENT.id }),
    ).resolves.toEqual({ ok: false, failure: "unreachable" });
  });

  it("says unauthorized when the server call to pull fails so", async () => {
    const error = new ServerSessionEndedException("ended");

    await expect(
      create({ ...CONNECTED, pull: () => Promise.reject(error) }).pull({
        identity: MEMBER,
        window: { after: 0, limit: 10 },
      }),
    ).resolves.toEqual({ ok: false, failure: "unauthorized" });
  });

  it("relays the server's pokes, and closes its watch when closed", async () => {
    const closed: string[] = [];
    const seqs: number[] = [];
    const sync = create({
      ...CONNECTED,
      watch: (listener) => {
        listener.poke(4);
        return Promise.resolve({ close: () => closed.push("server") });
      },
    });

    const watch = sync.watch({
      orgId: MEMBER.orgId,
      listener: { poke: (seq) => seqs.push(seq), closed: () => undefined },
    });
    await expect.poll(() => seqs).toEqual([4]);
    watch.close();

    expect(closed).toEqual(["server"]);
  });

  it("closes the server's watch when closed before the server answered", async () => {
    const closed: string[] = [];
    const sync = create({
      ...CONNECTED,
      watch: () => Promise.resolve({ close: () => closed.push("server") }),
    });

    sync
      .watch({
        orgId: MEMBER.orgId,
        listener: { poke: () => undefined, closed: () => undefined },
      })
      .close();

    await expect.poll(() => closed).toEqual(["server"]);
  });

  it("says unreachable when no session is kept", async () => {
    const closings: PokeClosure[] = [];
    create(CONNECTED).watch({
      orgId: MEMBER.orgId,
      listener: { poke: () => undefined, closed: (why) => closings.push(why) },
    });

    await expect.poll(() => closings).toEqual(["unreachable"]);
    expect(warnings).toEqual([]);
  });

  it("says unreachable when the server cannot be watched, and logs why", async () => {
    const closings: PokeClosure[] = [];
    const down = new Error("down");
    create({ ...CONNECTED, watch: () => Promise.reject(down) }).watch({
      orgId: MEMBER.orgId,
      listener: { poke: () => undefined, closed: (why) => closings.push(why) },
    });

    await expect.poll(() => closings).toEqual(["unreachable"]);
    expect(warnings).toEqual([
      {
        message: "the server could not be watched for pokes",
        fields: { err: down },
      },
    ]);
  });

  it("counts a link not checked yet as reachable", async () => {
    await expect(
      create({ ...CONNECTED, link: "unchecked" }).status(MEMBER.orgId),
    ).resolves.toMatchObject({ link: "reachable" });
  });

  it("says the server is unreachable while its link is", async () => {
    await expect(
      create({ ...CONNECTED, link: "unreachable" }).status(MEMBER.orgId),
    ).resolves.toMatchObject({ link: "unreachable" });
  });

  it("says the versions do not go together while the server found so", async () => {
    await expect(
      create({
        ...CONNECTED,
        incompatibility: {
          outdated: "app",
          version: "0.1.0",
          neededVersion: "0.4.0",
        },
      }).status(MEMBER.orgId),
    ).resolves.toMatchObject({ compatible: false });
  });

  it("gives the same answer every time it is asked", async () => {
    const sync = create(CONNECTED);

    await expect(sync.organisations()).resolves.toEqual(
      await sync.organisations(),
    );
    await expect(sync.status(MEMBER.orgId)).resolves.toEqual(
      await sync.status(MEMBER.orgId),
    );
    await expect(sync.memberIdentity(MEMBER.orgId)).resolves.toEqual(
      await sync.memberIdentity(MEMBER.orgId),
    );
  });

  it("answers the local identity whatever is connected", async () => {
    await expect(
      create({ ...CONNECTED, session: false }).localIdentity(),
    ).resolves.toEqual(LOCAL);
  });

  it("answers the organisation and the member the server names once connected", async () => {
    await expect(
      create(CONNECTED).memberIdentity(MEMBER.orgId),
    ).resolves.toEqual(MEMBER);
  });

  it("names no identity while the server named no ids", async () => {
    await expect(
      create({ ...CONNECTED, membership: null }).memberIdentity(MEMBER.orgId),
    ).resolves.toBeNull();
  });

  it("lists the connected organisations and shows the one connected", async () => {
    const sync = create(CONNECTED);

    await expect(sync.organisations()).resolves.toEqual([MEMBER.orgId]);
    await expect(sync.shown()).resolves.toBe(MEMBER.orgId);
  });

  describe("while the keychain cannot read the session", () => {
    const UNREADABLE_SESSION: ServerState = {
      ...CONNECTED,
      session: "unreadable",
    };

    it("says it cannot read the session, and lists no organisation to detach", async () => {
      const sync = create(UNREADABLE_SESSION);

      await expect(sync.unreadable()).resolves.toBe(true);
      await expect(sync.organisations()).resolves.toEqual([]);
    });

    it("reads the session again later, waiting twice as long each time, and stops once it reads it", async () => {
      vi.useFakeTimers();
      try {
        const state: ServerState = { ...UNREADABLE_SESSION, sessionReads: 0 };
        await create(state).unreadable();
        expect(state.sessionReads).toBe(1);

        await vi.advanceTimersByTimeAsync(UNREADABLE_SESSION_RETRY.firstMs);
        expect(state.sessionReads).toBe(2);
        await vi.advanceTimersByTimeAsync(UNREADABLE_SESSION_RETRY.firstMs);
        expect(state.sessionReads).toBe(2);
        await vi.advanceTimersByTimeAsync(UNREADABLE_SESSION_RETRY.firstMs);
        expect(state.sessionReads).toBe(3);

        state.session = true;
        await vi.advanceTimersByTimeAsync(UNREADABLE_SESSION_RETRY.ceilingMs);
        expect(state.sessionReads).toBe(4);
        await vi.advanceTimersByTimeAsync(UNREADABLE_SESSION_RETRY.ceilingMs);
        expect(state.sessionReads).toBe(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it("says the server is unreachable, so the sync status shows offline", async () => {
      await expect(
        create(UNREADABLE_SESSION).status(MEMBER.orgId),
      ).resolves.toMatchObject({
        connected: true,
        link: "unreachable",
        compatible: true,
      });
    });

    it("says unreachable, not solo, when asked to pull or to list or read documents", async () => {
      const sync = create(UNREADABLE_SESSION);
      const unreachable = { ok: false, failure: "unreachable" };

      await expect(
        sync.pull({ identity: MEMBER, window: { after: 0, limit: 10 } }),
      ).resolves.toEqual(unreachable);
      await expect(
        sync.documents({ identity: MEMBER, taskId: TASK_ID }),
      ).resolves.toEqual(unreachable);
      await expect(
        sync.readDocument({ identity: MEMBER, id: SERVER_DOCUMENT.id }),
      ).resolves.toEqual(unreachable);
    });
  });
});

describe("FakeSyncSessionService", () => {
  it("plays the upload its script describes, read again at every question", async () => {
    const sync = fakeOf(CONNECTED);
    await writeFile(scriptFile, JSON.stringify(UPLOAD));

    await expect(sync.status(MEMBER.orgId)).resolves.toMatchObject({
      played: { upload: UPLOAD.upload, waiting: 0, lastSyncedAt: null },
    });

    await writeFile(
      scriptFile,
      JSON.stringify({
        upload: null,
        waiting: 4,
        lastSyncedAt: "2026-11-20T09:00:00.000Z",
      }),
    );

    await expect(sync.status(MEMBER.orgId)).resolves.toMatchObject({
      played: {
        upload: null,
        waiting: 4,
        lastSyncedAt: "2026-11-20T09:00:00.000Z",
      },
    });
  });

  it("plays an upload that sent everything as no upload, as the engine says once it finished", async () => {
    await writeFile(
      scriptFile,
      JSON.stringify({
        upload: {
          tasks: { sent: 65, total: 65 },
          documents: { sent: 236, total: 236 },
        },
      }),
    );

    await expect(fakeOf(CONNECTED).status(MEMBER.orgId)).resolves.toMatchObject(
      {
        played: { upload: null },
      },
    );
  });

  it.each([
    ["is missing", null],
    ["is not JSON", "{"],
    ["does not describe an upload", JSON.stringify({ upload: "half" })],
  ])("plays nothing when its script %s", async (_name, text) => {
    if (text !== null) {
      await writeFile(scriptFile, text);
    }

    await expect(fakeOf(CONNECTED).status(MEMBER.orgId)).resolves.toEqual({
      connected: true,
      link: "reachable",
      compatible: true,
      played: null,
    });
  });
});
