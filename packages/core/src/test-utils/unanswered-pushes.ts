import {
  SERVER_API_PORT,
  type ServerApiPort,
  type ServerCallFailure,
} from "@repo/core/modules/server/adapters/server-api/server-api.port";
import type { SyncDeliveryBed } from "@repo/core/test-utils/sync-delivery-testing";
import { vi } from "vitest";

export function leavePushesUnanswered(
  { core, server }: SyncDeliveryBed,
  failure: { cause: ServerCallFailure } | null,
): () => string[] {
  vi.mocked(server).pushMutations.mockRestore();
  const push = vi
    .spyOn(
      core.module.get<symbol, ServerApiPort>(SERVER_API_PORT),
      "pushMutations",
    )
    .mockResolvedValue({ ok: false, failure: "unreachable", ...failure });
  return () =>
    push.mock.calls.flatMap(([_key, { mutations }]) =>
      mutations.slice(0, 1).map(({ name }) => name),
    );
}
