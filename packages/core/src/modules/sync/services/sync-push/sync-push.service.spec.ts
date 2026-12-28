import type { SyncRow } from "@repo/core/libs/sync/sync-outbox";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { SyncPushService } from "@repo/core/modules/sync/services/sync-push/sync-push.service";
import { SyncSessionService } from "@repo/core/modules/sync/services/sync-session/sync-session.service";
import type {
  SyncAnswer,
  SyncPushed,
} from "@repo/core/modules/sync/services/sync-session/sync-session.types";
import {
  bootSyncDelivery,
  type SyncDeliveryBed,
} from "@repo/core/test-utils/sync-delivery-testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Outcome = SyncPushed["results"][number]["outcome"];

const LOST: SyncAnswer<SyncPushed> = { ok: false, failure: "unreachable" };

function answerOf(
  firstId: number,
  outcomes: readonly Outcome[],
): SyncAnswer<SyncPushed> {
  return {
    ok: true,
    value: {
      lastMutationId: firstId + outcomes.length - 1,
      reached: 0,
      results: outcomes.map((outcome, index) => ({
        id: firstId + index,
        outcome,
        code: outcome === "refused" ? "SYNC.INVALID_ARGUMENTS" : null,
      })),
    },
  };
}

function rowsAt(versions: Readonly<Record<string, number>>): SyncRow[] {
  return Object.entries(versions).map(([id, version]) => ({
    id,
    updatedAt: new Date(version).toISOString(),
  }));
}

describe("SyncPushService", () => {
  let bed: SyncDeliveryBed;
  let pushes: SyncPushService;
  let organisation: SyncOrganisationAggregate;
  let organisations: SyncOrganisationRepositoryPort;
  let answers: SyncAnswer<SyncPushed>[];
  let sent: [number, string][][];
  let onServer: Record<string, number> | null;
  let pulledFrom: number[];

  beforeEach(async () => {
    bed = await bootSyncDelivery({ restarts: false });
    const member = await bed.connect();
    pushes = bed.core.module.get(SyncPushService);
    organisations = bed.core.module.get<symbol, SyncOrganisationRepositoryPort>(
      SYNC_ORGANISATION_REPOSITORY,
    );
    const attached = await organisations.find(member);
    if (attached === null) throw new Error("nothing is attached");
    organisation = attached;
    answers = [];
    sent = [];
    onServer = {};
    pulledFrom = [];
    vi.spyOn(
      bed.core.module.get(SyncSessionService),
      "pull",
    ).mockImplementation(({ window }) => {
      pulledFrom.push(window.after);
      return Promise.resolve(
        onServer === null
          ? { ok: false, failure: "unreachable" }
          : {
              ok: true,
              value: {
                changes: rowsAt(onServer).map((row, index) => ({
                  seq: window.after + index + 1,
                  table: "task",
                  row,
                })),
                cursor: window.after + 10,
                reached: window.after + 10,
                more: false,
                directory: null,
                storage: null,
                history: null,
              },
            },
      );
    });
    vi.spyOn(
      bed.core.module.get(SyncSessionService),
      "push",
    ).mockImplementation(({ batch }) => {
      sent.push(batch.mutations.map(({ id, args }) => [id, String(args.id)]));
      return Promise.resolve(answers.shift() ?? LOST);
    });
  });

  afterEach(async () => {
    await bed.close();
  });

  async function push(versions: Readonly<Record<string, number>>) {
    const pushed = await pushes.push(organisation, {
      name: "task.save",
      rows: rowsAt(versions),
    });
    return pushed.ok
      ? {
          lastMutationId: pushed.lastMutationId,
          outcomes: pushed.answers.map(({ outcome }) => outcome),
          answers: pushed.answers,
        }
      : pushed;
  }

  it("sends again, under new numbers, only the rows whose number carried another write, and answers each row with its own outcome", async () => {
    await push({ a: 1, b: 1, c: 1, d: 1 });
    onServer = { a: 1 };
    answers = [
      answerOf(1, ["already-applied", "refused", "already-applied", "refused"]),
      answerOf(5, ["refused", "applied"]),
    ];

    const pushed = await push({ a: 1, b: 1, c: 2, d: 2 });

    expect(sent.slice(1)).toEqual([
      [
        [1, "a"],
        [2, "b"],
        [3, "c"],
        [4, "d"],
      ],
      [
        [5, "c"],
        [6, "d"],
      ],
    ]);
    expect(pushed).toMatchObject({
      lastMutationId: 6,
      outcomes: ["already-applied", "refused", "refused", "applied"],
    });
  });

  it("sends again each new write whose number the server had already seen, and only those", async () => {
    answers = [
      answerOf(1, ["already-applied", "refused", "already-applied", "applied"]),
      answerOf(5, ["applied", "applied", "refused"]),
    ];

    await expect(push({ a: 1, b: 1, c: 1, d: 1 })).resolves.toMatchObject({
      lastMutationId: 7,
      outcomes: ["applied", "applied", "refused", "applied"],
    });

    expect(sent.at(-1)).toEqual([
      [5, "a"],
      [6, "b"],
      [7, "c"],
    ]);
  });

  it("sends a new write once when the server refuses it and had seen no further", async () => {
    answers = [answerOf(1, ["refused"])];

    await expect(push({ a: 1 })).resolves.toMatchObject({
      outcomes: ["refused"],
    });

    expect(sent).toHaveLength(1);
  });

  it("settles nothing, rather than taking a new write as applied or trying for ever, when the server had seen its second number too", async () => {
    answers = [
      answerOf(1, ["already-applied"]),
      answerOf(2, ["already-applied"]),
      answerOf(3, ["applied"]),
    ];

    await expect(push({ a: 1 })).resolves.toMatchObject({
      failure: "unsettled",
    });
    expect(sent).toHaveLength(2);

    await expect(push({ a: 1 })).resolves.toMatchObject({
      lastMutationId: 3,
      outcomes: ["applied"],
    });
  });

  it.each([
    ["the same", 1],
    ["a newer", 2],
  ])(
    "takes a write as applied when the server holds %s version of its row",
    async (_name, version) => {
      onServer = { a: version };
      answers = [answerOf(1, ["already-applied"])];

      await expect(push({ a: 1 })).resolves.toMatchObject({
        outcomes: ["already-applied"],
      });
      expect(sent).toHaveLength(1);
    },
  );

  it("sends a write again when the server holds an older version of its row, even when an earlier push had not been answered", async () => {
    await push({ a: 2 });
    onServer = { a: 1 };
    answers = [answerOf(1, ["already-applied"]), answerOf(2, ["applied"])];

    await expect(push({ a: 2 })).resolves.toMatchObject({
      outcomes: ["applied"],
    });
  });

  it("says the push is lost and gives the same number again when it cannot read what the server holds", async () => {
    onServer = null;
    answers = [answerOf(1, ["already-applied"])];

    await expect(push({ a: 1 })).resolves.toMatchObject({ failure: "lost" });
    await push({ a: 1 });

    expect(sent).toEqual([[[1, "a"]], [[1, "a"]]]);
  });

  it("keeps what the first of the two pushes applied beside the answers of the second", async () => {
    await push({ a: 1 });
    answers = [
      answerOf(1, ["already-applied", "applied"]),
      answerOf(3, ["refused"]),
    ];

    await expect(push({ a: 2, b: 1 })).resolves.toMatchObject({
      outcomes: ["refused", "applied"],
    });
  });

  it("says the push is lost when the second one is, and keeps the number the server reached", async () => {
    await push({ a: 1 });
    answers = [answerOf(1, ["already-applied"])];

    await expect(push({ a: 2 })).resolves.toMatchObject({ failure: "lost" });

    const kept = await organisations.getById(organisation.clientId);
    expect(kept?.lastMutationId).toBe(1);
  });

  it("answers each refusal with the number of the write itself, not of another one sent under it", async () => {
    await push({ a: 1, b: 1, c: 1 });
    answers = [
      answerOf(1, ["refused", "refused", "refused"]),
      answerOf(4, ["applied", "refused"]),
    ];

    const pushed = await push({ a: 1, b: 2, c: 2 });

    expect(
      "answers" in pushed
        ? pushed.answers.map(({ id, args, outcome }) => [id, args.id, outcome])
        : pushed,
    ).toEqual([
      [1, "a", "refused"],
      [4, "b", "applied"],
      [5, "c", "refused"],
    ]);
  });

  it("proves an already applied write from before the pulls made since it left, so it is not sent twice", async () => {
    organisation.pulled(3, bed.core.clock.now());
    await push({ a: 1 });
    organisation.pulled(40, bed.core.clock.now());
    onServer = { a: 1 };
    answers = [answerOf(1, ["already-applied"])];

    await expect(push({ a: 1 })).resolves.toMatchObject({
      outcomes: ["already-applied"],
    });

    expect(sent).toHaveLength(2);
    expect(pulledFrom).toEqual([3]);
  });

  it("says a write the server left without an answer failed, and one it was too slow for", async () => {
    answers = [
      { ok: true, value: { lastMutationId: 1, reached: 0, results: [] } },
      { ok: false, failure: "failed", cause: "timeout" },
      { ok: false, failure: "busy", retryAfterMs: 3_000 },
    ];

    await expect(push({ a: 1 })).resolves.toEqual({
      ok: false,
      failure: "failed",
      cause: "error",
    });
    await expect(push({ a: 1 })).resolves.toEqual({
      ok: false,
      failure: "failed",
      cause: "timeout",
    });
    await expect(push({ a: 1 })).resolves.toEqual({
      ok: false,
      failure: "busy",
      retryAfterMs: 3_000,
    });
  });
});
