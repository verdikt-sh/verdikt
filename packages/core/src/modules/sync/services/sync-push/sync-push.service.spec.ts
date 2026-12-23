import type { SyncRow } from "@repo/core/libs/sync/sync-outbox";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { SyncOrganisationAggregate } from "@repo/core/modules/sync/domain/sync-organisation/sync-organisation.aggregate";
import { SyncPushService } from "@repo/core/modules/sync/services/sync-push/sync-push.service";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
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
    return pushes.push(organisation, {
      name: "task.save",
      rows: rowsAt(versions),
    });
  }

  it("sends again, under new numbers, only the rows whose number carried another write, and answers each row with its own outcome", async () => {
    await push({ a: 1, b: 1, c: 1, d: 1 });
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
      applied: true,
    });
  });

  it("marks a sync when only the first of the two pushes applied something", async () => {
    await push({ a: 1 });
    answers = [
      answerOf(1, ["already-applied", "applied"]),
      answerOf(3, ["refused"]),
    ];

    await expect(push({ a: 2, b: 1 })).resolves.toMatchObject({
      outcomes: ["refused", "applied"],
      applied: true,
    });
  });

  it("answers nothing when the second push is lost, and keeps the number the server reached", async () => {
    await push({ a: 1 });
    answers = [answerOf(1, ["already-applied"])];

    await expect(push({ a: 2 })).resolves.toBeNull();

    const kept = await organisations.getById(organisation.clientId);
    expect(kept?.lastMutationId).toBe(1);
  });

  it("tells a refusal only once it is the answer to the write itself, not to another one sent under its number", async () => {
    const told = vi.spyOn(bed.core.module.get(SyncRefusalService), "answered");
    const refusals = () =>
      told.mock.calls
        .flatMap(([_orgId, mutations]) => mutations)
        .filter(({ outcome }) => outcome === "refused")
        .map(({ id, args }) => [id, args.id]);
    await push({ a: 1, b: 1, c: 1 });
    answers = [
      answerOf(1, ["refused", "refused", "refused"]),
      answerOf(4, ["applied", "refused"]),
    ];

    await push({ a: 1, b: 2, c: 2 });

    expect(refusals()).toEqual([
      [1, "a"],
      [5, "c"],
    ]);
  });
});
