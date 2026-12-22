import type { PushBatch } from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { RefusalNotice } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { ACTIVITY_THROTTLE_MS } from "@repo/core/modules/task-activity/task-activity.service";
import {
  bootOrganisations,
  NORTHWIND_ID,
  type OrganisationBed,
} from "@repo/core/test-utils/organisation-testing";
import { TASK_ACTIVITY_FEATURE } from "@repo/server-contract/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const REFUSED = new Set(["task.save", "taskActivity.save"]);

function refusedAsNotOwner({ mutations }: PushBatch) {
  return Promise.resolve({
    kind: "pushed" as const,
    lastMutationId: mutations.at(-1)?.id ?? 0,
    reached: 0,
    results: mutations.map(({ id, name }) => ({
      id,
      outcome: REFUSED.has(name) ? ("refused" as const) : ("applied" as const),
      code: REFUSED.has(name) ? "SYNC.NOT_OWNER" : null,
    })),
  });
}

describe("SyncRefusalService, once the server takes the activity of tasks", () => {
  let bed: OrganisationBed;
  let left: AbortController;

  beforeEach(async () => {
    bed = await bootOrganisations({ features: [TASK_ACTIVITY_FEATURE] });
    left = new AbortController();
    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout"],
      shouldAdvanceTime: true,
    });
  });

  afterEach(async () => {
    left.abort();
    vi.useRealTimers();
    await bed.close();
  });

  function watchRefusalNotices(): RefusalNotice[] {
    const seen: RefusalNotice[] = [];
    void (async () => {
      for await (const notice of bed.module
        .get(SyncService)
        .watchRefusalNotices({ signal: left.signal })) {
        seen.push(notice);
      }
    })();
    return seen;
  }

  it("names the task of a refused activity, so a task refused with its activity reads as one task", async () => {
    await bed.connect();
    const notices = watchRefusalNotices();
    vi.mocked(bed.server.pushMutations).mockImplementation(({ batch }) =>
      refusedAsNotOwner(batch),
    );

    await bed.createTask({
      index: 1,
      title: "Fix the login",
      orgId: NORTHWIND_ID,
    });
    await vi.advanceTimersByTimeAsync(ACTIVITY_THROTTLE_MS);
    await bed.engine.wake(null);

    await vi.waitFor(() => {
      expect(notices).toEqual([
        { orgId: NORTHWIND_ID, title: "Fix the login", refusals: 2 },
      ]);
    });
  });
});
