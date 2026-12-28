import { documentKindsRead } from "@repo/server-contract/document-path";
import type {
  PullInput,
  Pulled,
  PushInput,
  Pushed,
} from "@repo/server-contract/sync.contract";

import type { Viewer } from "~/access/viewer";
import { PushMutationsCommand } from "~/sync/commands/push-mutations/push-mutations.command";
import type { PushMutationsResponseDto } from "~/sync/commands/push-mutations/push-mutations.response.dto";
import { PullChangesQuery } from "~/sync/queries/pull-changes/pull-changes.query";
import type { PullChangesResponseDto } from "~/sync/queries/pull-changes/pull-changes.response.dto";

export function toPushMutationsCommand(
  input: PushInput,
  viewer: Viewer,
): PushMutationsCommand {
  return new PushMutationsCommand({
    memberId: viewer.memberId,
    managesLabels: viewer.permissions.includes("label:manage"),
    clientId: input.clientId,
    mutations: input.mutations.map((mutation) => ({
      id: mutation.id,
      name: mutation.name,
      args: mutation.args,
    })),
  });
}

export function toPushed(pushed: PushMutationsResponseDto): Pushed {
  return {
    results: pushed.results.map((result) => ({
      id: result.id,
      status: result.status,
      code: result.code,
    })),
    lastMutationId: pushed.lastMutationId,
    reached: pushed.reached,
  };
}

export function toPullChangesQuery(
  input: PullInput,
  viewer: Viewer,
): PullChangesQuery {
  return new PullChangesQuery({
    memberId: viewer.memberId,
    after: input.after,
    limit: input.limit,
    kinds: documentKindsRead(input.kinds),
    seen: input.seen ?? null,
  });
}

export function toPulled(pulled: PullChangesResponseDto): Pulled {
  return {
    changes: pulled.changes,
    cursor: pulled.cursor,
    reached: pulled.reached,
    more: pulled.more,
    directory: pulled.directory,
    storage: pulled.storage,
    history: pulled.history,
  };
}
